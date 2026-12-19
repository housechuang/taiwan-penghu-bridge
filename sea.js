(()=>{
const planeArt=`<g stroke="#35494e" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
<path d="M-57 -1 L-65 -20 L-57 -20 L-38 -4 L-12 -4 L-29 -24 L-18 -26 L14 -5 L41 -5 Q56 -4 61 2 Q59 7 44 9 L15 9 L-15 29 L-26 27 L-13 9 L-45 7 L-62 4 Z" fill="#f7f1da"/>
<path d="M-42 3 Q0 7 44 4" stroke="#3a7885" stroke-width="3.2" fill="none"/>
<path d="M43 -3 L52 0 L45 1 Z" fill="#425f66" stroke="none"/>
<path d="M-4 6 L-25 25 L-16 26 L14 8" fill="#bdc9b7"/>
<path d="M-13 0 h3 M-5 0 h3 M3 0 h3 M11 0 h3 M19 0 h3 M27 0 h3" stroke="#415b63" stroke-width="2.1"/>
</g>`, boatArt=`<g stroke="#314d56" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">
<path d="M-62 6 Q-40 9 -12 8 L59 4 L47 18 Q5 25 -49 19 Z" fill="#e6c792"/>
<path d="M-57 12 Q-10 18 51 10 L47 18 Q5 25 -49 19 Z" fill="#367c88"/>
<path d="M-37 6 L-31 -13 L18 -13 L35 6 Z" fill="#f5ebd4"/>
<path d="M-22 -13 L-15 -25 L8 -25 L17 -13 Z" fill="#e9e6cc"/>
<path d="M-25 -10 H-13 V-1 H-25 Z M-7 -10 H5 V-1 H-7 Z M11 -10 H21 L27 -1 H11 Z" fill="#538b96" stroke-width="1.1"/>
<path d="M-8 -25 V-37 M-8 -36 L12 -32 L-8 -29" fill="#c7754a"/>
<path d="M-43 4 V-4 M42 4 V-5 M-43 -3 H-33 M35 -3 H42" fill="none"/>
</g>`;
const ns='http://www.w3.org/2000/svg',host=$('seascape'),tau=2*Math.PI;
const clamp=x=>Math.max(0,Math.min(1,x)), smooth=x=>clamp(x)**2*(3-2*clamp(x));
let manual=null,scene=null,pending=0,intensity=.55,stamp='',map=null,prior=null,start=0;
const credit='Open-Meteo · Météo-France / Copernicus Marine (10.48670/moi-00017)';
function note(msg){text('marineNote',msg);text('marineCredit',msg)}
function surface(feed){
  const tile=document.createElement('canvas');
  tile.width=600;tile.height=216;
  const c=tile.getContext('2d');
  if(manual){
    for(let j=0;j<216;j++){
      let z=j/216,w=manual.width*(1-.25*z);
      c.drawImage(manual,(manual.width-w)/2,Math.sqrt(z)*(manual.height-1),w,1,0,j,600,1);
    }
    return {tile,h:1.2,dir:45,period:6};
  }
  const cells=feed.cells.map((v,i)=>v&&[i%4,i>>2,...v]).filter(Boolean);
  const mean=f=>cells.reduce((a,v)=>a+f(v),0)/cells.length;
  const h=mean(v=>v[2]),period=mean(v=>v[4]);
  const dir=Math.atan2(mean(v=>Math.sin(v[3]*tau/360)),mean(v=>Math.cos(v[3]*tau/360)))*360/tau;
  const colors=[[28,84,163],[0,164,199],[29,194,169],[150,205,98],[253,197,76],[236,94,58],[160,51,110]];
  const img=c.createImageData(600,216);
  for(let j=0;j<216;j++)for(let i=0;i<600;i++){
    let x=1.5+(i/600-.5)*(3-.75*j/216),y=3*Math.sqrt(j/216),sum=0,total=0;
    for(const [a,b,v] of cells){
      let weight=1/(.06+(a-x)**2+(b-y)**2)**1.6;
      sum+=v*weight;total+=weight;
    }
    let v=sum/total,k=Math.min(5.99,Math.max(0,(v+.45*(v-h))*1.45)),n=Math.floor(k);
    let idx=4*(j*600+i),contour=1-.24*Math.exp(-((v*10-Math.round(v*10))**2)*160);
    for(let a=0;a<3;a++)img.data[idx+a]=contour*(colors[n][a]+(colors[n+1][a]-colors[n][a])*(k-n));
    img.data[idx+3]=255;
  }
  c.putImageData(img,0,0);
  return {tile,h,dir,period};
}
// Keep time stamps anchored to their own layer, including in projection mode.
function indicator(svg,y,accent){
  const node=document.createElementNS(ns,'foreignObject');
  node.setAttribute('x',938);node.setAttribute('y',y);node.setAttribute('width',244);node.setAttribute('height',66);
  const box=document.createElement('div');
  box.style.cssText='background:rgba(7,32,43,.84);color:white;border-radius:8px;padding:9px 12px;font:600 17px/1.3 system-ui;font-variant-numeric:tabular-nums;letter-spacing:.3px';
  const line=document.createElement('div'),bars=document.createElement('div');
  line.style.cssText='display:flex;justify-content:space-between;align-items:center';
  bars.style.cssText='display:flex;gap:5px;margin-top:8px;height:4px';
  const name=document.createElement('span'),clock=document.createElement('span'),count=document.createElement('span');
  count.style.color=accent;line.append(name,clock,count);box.append(line,bars);node.append(box);svg.append(node);
  let fills=[];
  return (title,time,i,n,progress)=>{
    node.style.display=title?'':'none';if(!title)return;
    if(fills.length!==n){
      bars.replaceChildren();fills=Array.from({length:n},()=>{
        const rail=document.createElement('div'),fill=document.createElement('div');
        rail.style.cssText='flex:1;background:#ffffff40;overflow:hidden;border-radius:4px';
        fill.style.cssText='height:100%;transform-origin:left;background:'+accent;
        rail.append(fill);bars.append(rail);return fill;
      });
    }
    if(name.textContent!==title)name.textContent=title;
    if(clock.textContent!==time)clock.textContent=time;
    if(count.textContent!==((i+1)+' / '+n))count.textContent=(i+1)+' / '+n;
    fills.forEach((f,j)=>{f.style.transform='scaleX('+(j<i?1:j===i?.08+.92*progress:0)+')';f.style.opacity=j===i?'1':'.55'});
  };
}
function mount(svg,level){
  const paths=[...svg.children],deck=paths.findIndex(p=>p.getAttribute('fill')==='#7e7e65');
  const paintDeck=window.deckLayer?.mount(paths);
  const paintSky=window.windLayer?.mount(svg);
  const daylight=window.skyLayer?.mount(svg);
  const water=paths.find(p=>p.getAttribute('fill')==='url(#water)');
  const fo=document.createElementNS(ns,'foreignObject'),canvas=document.createElement('canvas');
  fo.setAttribute('width',1200);fo.setAttribute('height',675);
  canvas.width=1200;canvas.height=675;fo.append(canvas);water.after(fo);
  const ctx=canvas.getContext('2d');ctx.clip(new Path2D(water.getAttribute('d')));
  const group=markup=>{
    let g=document.createElementNS(ns,'g');g.innerHTML=markup;paths[deck].before(g);return g;
  };
  const plane=group(planeArt),boat=group(boatArt+'<path d="M-62 14 Q-98 8 -154 20 M-65 19 Q-98 28 -123 23" fill="none" stroke="#f6f8e1" stroke-width="3" opacity=".65"/>');
  const lines=[],waves=[],rain=[],clouds=[];
  paths.forEach((p,i)=>{
    const d=p.getAttribute('d')||'',m=d.match(/^M(-?[\d.]+)\s+(-?[\d.]+)\s+([ql])/);
    if(p.getAttribute('stroke')==='#d9e4df'&&m)rain.push([p,+m[1],+m[2]]);
    else if(i>=deck&&d.includes(','))lines.push([p,d]);
    else if(m&&m[3]==='q'&&d.includes(' t'))(+m[2]>260?waves:clouds).push([p,+m[1],+m[2]]);
  });
  const severity=(10-level)/9,good=1-severity;
  svg.style.cssText='display:block;width:100%;height:100%;filter:brightness('+(.82+.22*good)+') saturate('+(.68+good)+')';
  const set=(p,x,y,r=0,o=1)=>{
    p.setAttribute('transform','translate('+x+' '+y+') rotate('+r+')');p.setAttribute('opacity',o);
  };
  const skyInfo=indicator(svg,17,'#ffdc88'),seaInfo=indicator(svg,316,'#82f5eb');
  let wavePhase=0,prevMs=0;
  function frame(ms){
    paintSky?.(ms);daylight?.(ms,skyInfo);
    if(reel.length&&intensity&&!manual){
      const phase=(ms+1500)/3000,n=reel.length,next=Math.floor(phase)%n;
      if(slot!==next){slot=next;rotateSea()}
      const at=new Date(reel[slot].hour*1000+28800000).toISOString().slice(11,16);
      seaInfo('浪況預報',at,slot,n,phase%1);
    }else seaInfo('');
    const v=window.motionData||{},bad=v.typhoon?1:clamp(.6*(v.wind??severity*18)/18+.4*(v.gust??severity*28)/28);
    const air=v.typhoon?1:clamp(.5*(v.strait??severity*20)/20+.3*(v.delay??severity*100)/100+.2*bad);
    const cancel=clamp((v.cancel??0)/100);
    const q=ms/5760%1,t=q*tau,fade=smooth(q/.13)*smooth((1-q)/.13);
    const blend=smooth((ms-start)/1050);
    const mix=k=>prior?prior[k]+(map[k]-prior[k])*blend:map[k];
    const h=Math.min(5,v.wave??mix('h')),dir=mix('dir')*tau/360;
    const waveHeight=intensity?Math.min(5,mix('h')):h;
    const period=intensity?mix('period'):(v.short??6);
    wavePhase+=Math.min(100,ms-prevMs)*tau/(1000*Math.max(3,period));prevMs=ms;
    const phase=wavePhase;
    const drift=-Math.sin(dir),toward=Math.cos(dir);
    ctx.clearRect(0,240,1200,435);
    ctx.globalAlpha=Math.sqrt(intensity);
    if(prior&&blend<1&&!manual){
      const edge=Math.round(blend*1200);
      ctx.drawImage(prior.tile,edge,244,1200,431);
      ctx.drawImage(map.tile,edge-1200,244,1200,431);
      ctx.fillStyle='#a6ffff';ctx.fillRect(edge-2,244,4,431);
    }else ctx.drawImage(map.tile,0,244,1200,431);
    ctx.strokeStyle='#f6ffed';ctx.lineCap='round';
    for(let i=0;i<235;i++){
      const z=((i*.618+ms*.000027*toward)%1+1)%1;
      const x=((i*371+ms*.027*drift*(.6+i%4*.12))%1340+1340)%1340-70;
      const y=255+420*z*z,angle=phase+i*17;
      const dy=(1+h*2)*z*Math.sin(angle),w=(8+i%29)*(1+z);
      ctx.lineWidth=.7+z*1.7;ctx.globalAlpha=intensity*(.38+.28*Math.sin(angle))*Math.sin(Math.PI*z);
      ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+w*.5,y+dy,x+w,y);ctx.stroke();
    }
    for(const [p,x,y] of waves)set(p,(10+6*h)*Math.sin(phase+x*.01+y*.02),(1+2*waveHeight)*Math.cos(phase+y*.02),0,.33);
    for(const [p,x] of clouds)set(p,25*Math.sin(t+x*.005),0,0,.28);
    for(const [p,x,y] of rain){let a=(q*2+x*.013+y*.007)%1;set(p,-65*a,145*a,0,.5*Math.sin(Math.PI*a))}
    for(const [p,d] of lines)p.setAttribute('d',d.replace(/(-?[\d.]+),(-?[\d.]+)/g,(_,x,y)=>{
      let u=clamp(x/1038),amp=(1.2+36*bad**1.4)*Math.sin(Math.PI*u)**.75;
      return (+x+.22*amp*Math.sin(2*t-4.1*u+.9)).toFixed(2)+','+(+y+amp*(.76*Math.sin(2*t-3.8*u)+.24*Math.sin(4*t+2.2*u))).toFixed(2);
    }));
    paintDeck?.();
    const flight=ms/5760,run=Math.floor(flight);
    const appears=Math.floor((run+1)*(1-cancel)+.99999)>Math.floor(run*(1-cancel)+.99999);
    const px=-90+1380*(q-.07*air*Math.sin(t));
    set(plane,px,145+(2+27*air**1.35)*Math.sin(2*t+.2)+10*air*Math.sin(5*t),(.8+15*air**1.5)*Math.sin(2*t+.5)+4*air*Math.sin(4*t),appears?1:0);
    const sea=clamp(h/5+.2*Math.max(0,1-(v.short??mix('period'))/8)*Math.min(1,h/2));
    set(boat,755+(420*(1-sea)**1.4+45)*(q-.085*sea*Math.sin(t))+15*sea*Math.sin(3*t),486+(2+31*sea)*Math.sin(phase)+5*sea*Math.sin(phase*2), (1+25*sea)*Math.sin(phase+.7),fade);
  }
  frame(performance.now());host.replaceChildren(svg);host.parentElement.classList.add("layered");scene={level,frame};
}
let last=0;
function tick(ms){
  requestAnimationFrame(tick);
  if(scene&&ms-last>=40&&!$('exhibit').classList.contains('hidden')){last=ms;scene.frame(ms)}
}
requestAnimationFrame(tick);
function reset(msg){pending++;scene=null;host.replaceChildren();host.parentElement.classList.remove("layered");note(msg)}
let nextTry=0,localFeed=null;
async function backup(){
  try{
    const r=await fetch('https://marine-api.open-meteo.com/v1/marine?latitude=23.92%2C23.92%2C23.92%2C23.92%2C23.7%2C23.7%2C23.7%2C23.7%2C23.48%2C23.48%2C23.48%2C23.48%2C23.26%2C23.26%2C23.26%2C23.26&longitude=119.48%2C119.66%2C119.84%2C120.02%2C119.48%2C119.66%2C119.84%2C120.02%2C119.48%2C119.66%2C119.84%2C120.02%2C119.48%2C119.66%2C119.84%2C120.02&hourly=wave_height%2Cwave_direction%2Cwave_period&timeformat=unixtime&forecast_days=2&past_days=1&cell_selection=sea',{signal:AbortSignal.timeout(15000)});
    if(!r.ok)return;
    const hour=Math.floor(Date.now()/3600000)*3600;
    const rows=await r.json(),frames=[];
    for(let i=4;i>=0;i--){
    const hour=Math.floor(Date.now()/3600000)*3600-i*3600;
    const cells=rows.map(({hourly:h})=>{
      let i=h.time.indexOf(hour),v=[h.wave_height[i],h.wave_direction[i],h.wave_period[i]];
      return v.every(Number.isFinite)&&v[0]>=0&&v[2]>0?v:null;
    });
    if(cells.length===16&&cells.filter(Boolean).length>=8){
      frames.push({hour,cells});
    }}
    if(frames.at(-1)?.hour===hour){
      localFeed={...frames.at(-1),frames};nextTry=(hour+1)*3600000+30000;render();
    }
  }catch{}
}
let reel=[],slot=0;const tiles=new Map();
function rotateSea(){
  const f=reel[slot%reel.length];
  if(!manual&&!f)return;
  const key=manual?'manual':String(f.hour);
  if(key!==stamp){
    prior=stamp&&stamp!=='plain'&&stamp!=='manual'?map:null;
    map=manual?surface(f):tiles.get(key)||surface(f);
    if(!manual){
      tiles.set(key,map);if(tiles.size>6)tiles.delete(tiles.keys().next().value);
    }
    start=performance.now();stamp=key;
  }
  note(manual?'C 模式 · 本機海象圖試映（示意動態）':'臺澎海域 · 浪況模式預報 '+(slot%reel.length+1)+'/'+reel.length+' · '+new Date(f.hour*1000+28800000).toISOString().slice(5,16).replace('T',' ')+' 臺灣時間 · 平均浪高 '+map.h.toFixed(1)+' m · '+credit);
}

window.seaView=async(level,src,alpha,feed,value)=>{
  intensity=value/100;
  const builtIn=src.startsWith('/assets/bridge-');
  const sky=window.windLayer?.set(builtIn?(s.config.sky??65):0);
  const hasDeck=s.config.deck??72;
  if(!builtIn||(!value&&!sky&&!hasDeck&&!window.skyLayer))return reset(!builtIn?'自訂圖像 · 未套用海面':'原始 GIF');
  if(loaded&&!manual&&(!feed||feed.hour*1000<Date.now()-3600000)){
    if(!offline&&Date.now()>nextTry){
      nextTry=Date.now()+600000;
      backup();
    }
    if(localFeed&&(!feed||localFeed.hour>feed.hour))feed=localFeed;
  }
  const age=Date.now()/1000-feed?.hour;
  const plain=!value||(!manual&&(!feed?.cells||age>21600||age< -600));
  if(plain&&!sky&&!hasDeck&&!window.skyLayer)return reset('海象預報待更新 · 播放原始 GIF');
  if(plain){
    reel=[];
    intensity=0;
    if(stamp!=='plain'){stamp='plain';prior=null;map={tile:document.createElement('canvas'),h:0,dir:0,period:6}}
    note(value?'海象預報待更新 · 原畫海面':'原畫海面');
  }else{
    reel=manual?[]:(feed.frames?.length?feed.frames:[feed]);
    if(reel.length)slot=Math.floor((performance.now()+1500)/3000)%reel.length;
    rotateSea();
  }
  window.deckLayer?.label();host.style.opacity=alpha;
  const id=++pending;
  if(scene?.level===level)return;
  try{
    let res=await fetch('/assets/bridge-'+String(level).padStart(2,'0')+'.svg');
    if(!res.ok)throw Error();
    let svg=new DOMParser().parseFromString(await res.text(),'image/svg+xml').documentElement;
    if(id===pending)mount(document.importNode(svg,true),level);
  }catch(e){if(id===pending)reset('分層圖載入失敗 · 播放原始 GIF')}
};
$('sea').oninput=()=>text('seaOut',$('sea').value+'%');
$('seaFile').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  const image=new Image(),url=URL.createObjectURL(file);
  try{image.src=url;await image.decode();manual=image;stamp='';render();text('fileNote','已載入 '+file.name+'，請切回展演頁。')}
  catch{ text('fileNote','無法載入，請使用 PNG 或 JPG。') }
  finally{URL.revokeObjectURL(url)}
};
$('seaReset').onclick=()=>{manual=null;$('seaFile').value='';text('fileNote','已恢復自動');render()};
})();
