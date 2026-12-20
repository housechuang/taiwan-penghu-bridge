// Shared exhibition clock. The bounds and the markers use the same
// normalized Web Mercator coordinates within the JMA tile.
function tileXY(lon,lat){
 return [(lon+180)/360*32-26,(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*16-13];
}
window.bridgeViews=[
 ['taipei','臺北','臺北－澎湖',121.54,25.03,117.1,26.35,123.64,22.60],
 ['kaohsiung','高雄','澎湖－高雄',120.30,22.63,118.24,24.56,121.80,21.97],
 ['tainan','臺南','澎湖－臺南',120.20,22.99,118.50,24.24,121.22,22.43]
].map(([id,city,title,lon,lat,west,north,east,south])=>{
 const [x,y]=tileXY(west,north),[r,b]=tileXY(east,south);
 return {id,city,title,lon,lat,x,y,w:r-x,h:b-y};
});
window.bridgeViewAt=ms=>window.bridgeViews[Math.floor(ms/10000)%3];
// Bake a plane once per source image. Inverse depth maps each screen row
// back to the corresponding texture row. The narrow edge faces the horizon.
window.projectTexture=function(source,sea,cells,view=window.bridgeViews[0]){
 const out=document.createElement('canvas');
 out.width=1200;out.height=sea?435:260;
 const c=out.getContext('2d'),W=out.width,H=out.height;
 // Overscan the near edge, keeping even the narrowest row wider than the scene.
 const top=sea?1204:2030,bottom=sea?1940:1204;
 const center=v=>sea?600+185*v:600-100*(1-v);
 const width=v=>top+(bottom-top)*v;
 function point(u,v){
   const y=v*top/(bottom*(1-v)+v*top);
   return [center(y)+(u-.5)*width(y),H*y];
 }
 for(let y=0;y<H;y++){
   const v=(y+.5)/H,w=width(v),sy=source.height*v*bottom/w;
   c.drawImage(source,0,Math.max(0,Math.min(source.height-1,sy-.5)),source.width,1,center(v)-w/2,y,w,1);
 }
 function line(points,color,thickness){
   c.beginPath();
   points.forEach(([u,v],i)=>c[i?'lineTo':'moveTo'](...point(u,v)));
   c.strokeStyle=color;c.lineWidth=thickness;c.stroke();
 }
 for(let i=1;i<(sea?3:6);i++){
   const u=i/(sea?3:6);
   line([[u,0],[u,1]],'#f0fffa55',1);
 }
 for(let i=1;i<3;i++)line([[0,i/3],[1,i/3]],'#efffff66',1);

 function mark(u,v,label){
   const [x,y]=point(u,v);
   c.fillStyle='#102d40';c.beginPath();c.arc(x,y,4,0,2*Math.PI);c.fill();
   c.strokeStyle='#fffde4';c.lineWidth=1.6;c.stroke();
   c.font='600 17px system-ui';c.lineJoin='round';c.lineWidth=3.5;
   c.strokeStyle='#123143';c.strokeText(label,x+8,y+5);
   c.fillStyle='#ffffed';c.fillText(label,x+8,y+5);
 }
 if(sea&&cells){
   for(const i of [5,6,9,10])if(cells[i])mark(i%4/3,Math.floor(i/4)/3,cells[i][0].toFixed(1)+' m');
 }else if(!sea){
   // The displayed crop of zoom 5 tile (26,13), in Web Mercator.
   const uv=(lon,lat)=>{
     const [x,y]=tileXY(lon,lat);
     return [(x-view.x)/view.w,(y-view.y)/view.h];
   };
   const taiwan=[[121.52,25.29],[121.91,25.12],[121.81,24.85],[121.86,24.59],[121.62,24.06],[121.5,23.5],[121.36,23.1],[121.17,22.75],[120.91,22.36],[120.84,21.91],[120.71,22.02],[120.59,22.37],[120.25,22.62],[120.06,23.08],[120.13,23.62],[120.32,23.99],[120.56,24.4],[120.92,24.85],[121.17,25.08],[121.52,25.29]].map(p=>uv(...p));
   line(taiwan,'#12314bc9',3);line(taiwan,'#fffce5',1.3);
   const islands=uv(119.57,23.57),city=uv(view.lon,view.lat);
   c.save();c.setLineDash([5,5]);line([islands,city],'#fff3b7',2);c.restore();
   mark(...islands,'澎湖');mark(...city,view.city);
 }
 return out;
};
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
  const image=new Image();
  const response=await fetch('/cloud/'+t+'.jpg',{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Cloud tile unavailable');
  const url=URL.createObjectURL(await response.blob());
  try{image.src=url;await image.decode()}finally{URL.revokeObjectURL(url)}
  return {t,image,views:new Map()};
}
function projected(frame,view){
  if(frame.views.has(view.id))return frame.views.get(view.id);
  const {image,t}=frame;
  const canvas=document.createElement('canvas');canvas.width=820;canvas.height=182;
  const c=canvas.getContext('2d',{willReadFrequently:true});

  c.drawImage(image,image.width*view.x,image.height*view.y,image.width*view.w,image.height*view.h,0,0,820,182);
  const pixels=c.getImageData(0,0,820,182),d=pixels.data;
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
    d[i]=48+206*v;d[i+1]=93+160*v;d[i+2]=128+126*v;
    d[i+3]=177+77*Math.abs(2*v-1);
  }
  c.putImageData(pixels,0,0);
  const result={t,view,frame,canvas:window.projectTexture(canvas,false,null,view)};
  frame.views.set(view.id,result);
  return result;
}
async function refresh(){
  if(loading||offline||document.hidden)return;
  loading=true;
  try{
    const r=await fetch('/api/imagery',{signal:AbortSignal.timeout(10000)});
    if(!r.ok)return;
    const data=await r.json();offset=data.now*1000-Date.now();

    // Publish each decoded tile immediately. A slow or failed tile must
    // never block the other four, or discard usable cached observations.
    await Promise.allSettled(data.clouds.slice(-5).reverse().map(async t=>{
      const frame=await cloud(t);
      frames=[...frames.filter(f=>f.t!==t),frame].sort((a,b)=>a.t-b.t).slice(-5);
    }));
  }catch{}finally{loading=false}
}
setInterval(()=>{if(!frames.some(f=>(Date.now()+offset)/1000-f.t<10800))refresh()},12000);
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
  const dissolve=document.createElement('canvas');dissolve.width=1200;dissolve.height=260;
  const mix=dissolve.getContext('2d');
  let last=-100,note='',current=null,previous=null,changed=0,hasAir=false;
  return (ms,indicate)=>{
    if(ms-last<35)return hasAir;
    last=ms;
    const now=Date.now()+offset,{alt,hour}=sun(new Date(now));
    const daylight=clamp((alt+9)/20),twilight=clamp(1-Math.abs(alt+1)/12);
    const grad=c.createLinearGradient(0,0,0,260);
    grad.addColorStop(0,'#203f64');grad.addColorStop(1,'#5485a0');
    c.clearRect(0,0,1200,260);c.globalAlpha=.72*(1-daylight);c.fillStyle=grad;c.fillRect(0,0,1200,260);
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
      let f;
      try{f=projected(valid[idx],window.bridgeViewAt(ms))}
      catch{
        frames=frames.filter(frame=>frame!==valid[idx]);
        current=previous=null;
        text('skyNote',status+' · 雲圖載入失敗，重新整理中');
        return !!window.paintTraffic?.(c,ms,'air');
      }
      if(current!==f){
        previous=valid.includes(current?.frame)?current:null;current=f;changed=ms;
      }
      let k=clamp((ms-changed)/2000);k=k*k*(3-2*k);
      c.globalAlpha=Math.sqrt(opacity)*(.86+.14*daylight);
      if(previous&&k<1){
        mix.clearRect(0,0,1200,260);
        mix.globalCompositeOperation='lighter';
        mix.globalAlpha=1-k;mix.drawImage(previous.canvas,0,0);
        mix.globalAlpha=k;mix.drawImage(f.canvas,0,0);
        c.drawImage(dissolve,0,0);
        if(k<.5)indicate?.(c,0,previous.t,valid.indexOf(previous.frame),valid.length,1,undefined,1-2*k,previous.view.title);
        else indicate?.(c,0,f.t,idx,valid.length,phase%1,undefined,2*k-1,f.view.title);
      }else{
        c.drawImage(f.canvas,0,0);
        indicate?.(c,0,f.t,idx,valid.length,phase%1,undefined,1,f.view.title);
      }
      status+=' · '+f.view.title+' · 日本氣象廳向日葵紅外線雲圖改作 '+taipei(f.t)+'（臺灣） '+(idx+1)+'/'+valid.length;
    }else{current=previous=null;status+=opacity?' · 衛星雲圖待更新':' · 雲圖關閉'}
    hasAir=!!window.paintTraffic?.(c,ms,'air');
    if(note!==status){note=status;text('skyNote',status);text('skyCredit',status)}
    return hasAir;
  };
}
window.skyLayer={mount};refresh();
})();
