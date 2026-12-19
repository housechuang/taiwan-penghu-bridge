(()=>{
const clamp=x=>Math.min(1,Math.max(0,x)),rad=Math.PI/180;
let frames=[],offset=0,loading=false;
const taipei=sec=>new Date((sec+28800)*1000).toISOString().slice(11,16);
function sun(date){
  // Solar altitude and local true solar time at Magong.
  const day=(date-Date.UTC(date.getUTCFullYear(),0,1))/86400000;
  const a=2*Math.PI*(day-.5)/365,lat=23.57*rad;
  const dec=.006918-.399912*Math.cos(a)+.070257*Math.sin(a)-.006758*Math.cos(2*a)+.000907*Math.sin(2*a)-.002697*Math.cos(3*a)+.00148*Math.sin(3*a);
  const eq=229.18*(.000075+.001868*Math.cos(a)-.032077*Math.sin(a)-.014615*Math.cos(2*a)-.040849*Math.sin(2*a));
  const hour=(day%1*24+119.57/15+eq/60)%24;
  const alt=Math.asin(Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos((hour-12)*15*rad))/rad;
  return {alt,hour};
}
async function cloud(t){
  const cached=frames.find(f=>f.t===t);
  if(cached)return cached;
  const image=new Image();image.src='/cloud/'+t+'.jpg';await image.decode();
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=160;
  const c=canvas.getContext('2d',{willReadFrequently:true});
  // Tile 5/26/13, center 119.9 E, 23.65 N.
  c.drawImage(image,image.width*.32,image.height*.68,image.width*.66,image.height*.30,0,0,640,160);
  const pixels=c.getImageData(0,0,640,160),d=pixels.data;
  // Enhance low-contrast infrared imagery with robust luminance limits.
  const bins=new Uint32Array(256);
  for(let i=0;i<d.length;i+=4)bins[d[i]]++;
  function percentile(q){
    let n=0;
    for(let i=0;i<256;i++)if((n+=bins[i])>=q*d.length/4)return i;
    return 255;
  }
  const low=percentile(.025),range=Math.max(30,percentile(.975)-low);
  for(let i=0;i<d.length;i+=4){
    const v=clamp((d[i]-low)/range);
    d[i]=24+230*v;d[i+1]=65+188*v;d[i+2]=103+151*v;
    d[i+3]=125+125*Math.abs(2*v-1);
  }
  c.putImageData(pixels,0,0);
  return {t,canvas};
}
async function refresh(){
  if(loading||offline||document.hidden)return;
  loading=true;
  try{
    const r=await fetch('/api/imagery',{signal:AbortSignal.timeout(10000)});
    if(!r.ok)return;
    const data=await r.json();offset=data.now*1000-Date.now();

    const loaded=await Promise.allSettled(data.clouds.slice(-5).map(cloud));
    frames=loaded.filter(e=>e.status==='fulfilled').map(e=>e.value);
  }catch{}finally{loading=false}
}
setInterval(refresh,60000);document.addEventListener('visibilitychange',refresh);
$('cloud').oninput=()=>text('cloudOut',$('cloud').value+'%');
function mount(svg){
  const sky=[...svg.children].find(el=>el.getAttribute('fill')==='url(#sky)');
  for(const el of [...svg.children])if(el.tagName==='circle')el.style.display='none';
  const layer=document.createElementNS('http://www.w3.org/2000/svg','foreignObject');
  layer.setAttribute('width',1200);layer.setAttribute('height',260);
  const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=260;
  layer.append(canvas);
  (sky.nextElementSibling?.localName==='foreignObject'?sky.nextElementSibling:sky).after(layer);
  const c=canvas.getContext('2d');
  const dissolve=document.createElement('canvas');dissolve.width=640;dissolve.height=160;
  const mix=dissolve.getContext('2d');
  let last=-100,note='',current=null,previous=null,changed=0;
  return (ms,indicate)=>{
    if(ms-last<35)return;
    last=ms;
    const now=Date.now()+offset,{alt,hour}=sun(new Date(now));
    const daylight=clamp((alt+9)/20),twilight=clamp(1-Math.abs(alt+1)/12);
    const grad=c.createLinearGradient(0,0,0,260);
    grad.addColorStop(0,'#051532');grad.addColorStop(1,'#264968');
    c.clearRect(0,0,1200,260);c.globalAlpha=.84*(1-daylight);c.fillStyle=grad;c.fillRect(0,0,1200,260);
    const dusk=c.createLinearGradient(0,0,0,260);
    dusk.addColorStop(0,'#70457a');dusk.addColorStop(.73,'#fa8969');dusk.addColorStop(1,'#ffce85');
    c.fillStyle=dusk;c.globalAlpha=twilight*.79;c.fillRect(0,0,1200,260);
    c.fillStyle='#fff9df';
    for(let i=1;i<=85&&daylight<1;i++){
      c.globalAlpha=(1-daylight)*(.46+.29*Math.sin(ms/1800+i));
      c.beginPath();c.arc((i*743.13)%1200,(i*i*9.31)%218,.55+(i%5)*.19,0,2*Math.PI);c.fill();
    }
    if(alt> -5){
      c.globalAlpha=clamp((alt+5)/7)*.83;c.fillStyle='#ffe5a1';c.beginPath();c.arc(600+(hour-12)*78,250-165*Math.sin(Math.max(alt,0)*rad)**.6,32,0,2*Math.PI);c.fill();
    }else{
      c.globalAlpha=clamp((-alt-5)/7)*.86;c.fillStyle='#ffefd1';c.beginPath();c.arc(941,87,24,0,2*Math.PI);c.fill();
    }
    let status=alt< -6?'夜間':alt<8?(hour<12?'晨光':'暮色'):'白晝';
    const opacity=(s.config.cloud??66)/100;
    const valid=frames.filter(f=>now/1000-f.t<10800);
    if(opacity&&valid.length){
      const phase=ms/10000,idx=Math.floor(phase)%valid.length;
      const f=valid[idx];
      if(current!==f){
        previous=valid.includes(current)?current:null;current=f;changed=ms;
      }
      let k=clamp((ms-changed)/2000);k=k*k*(3-2*k);
      c.globalAlpha=Math.sqrt(opacity)*(.63+.37*daylight);
      if(previous&&k<1){
        mix.clearRect(0,0,640,160);
        mix.globalCompositeOperation='lighter';
        mix.globalAlpha=1-k;mix.drawImage(previous.canvas,0,0);
        mix.globalAlpha=k;mix.drawImage(f.canvas,0,0);
        c.drawImage(dissolve,0,0,1200,260);
        if(k<.5)indicate?.(c,0,previous.t,valid.indexOf(previous),valid.length,1,undefined,1-2*k);
        else indicate?.(c,0,f.t,idx,valid.length,phase%1,undefined,2*k-1);
      }else{
        c.drawImage(f.canvas,0,0,1200,260);
        indicate?.(c,0,f.t,idx,valid.length,phase%1);
      }
      status+=' · 日本氣象廳向日葵紅外線雲圖改作 '+taipei(f.t)+'（臺灣） '+(idx+1)+'/'+valid.length;
    }else{current=previous=null;status+=opacity?' · 衛星雲圖待更新':' · 雲圖關閉'}
    if(note!==status){note=status;text('skyNote',status);text('skyCredit',status)}
  };
}
window.skyLayer={mount};refresh();
})();
