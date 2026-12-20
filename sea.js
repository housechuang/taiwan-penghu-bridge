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
    c.drawImage(manual,0,0,600,216);
    return {tile:window.projectTexture(tile,true),h:1.2,dir:45,period:6};
  }
  const cells=feed.cells.map((v,i)=>v&&[i%4,i>>2,...v]).filter(Boolean);
  const mean=f=>cells.reduce((a,v)=>a+f(v),0)/cells.length;
  const h=mean(v=>v[2]),period=mean(v=>v[4]);
  const dir=Math.atan2(mean(v=>Math.sin(v[3]*tau/360)),mean(v=>Math.cos(v[3]*tau/360)))*360/tau;
  const colors=[[28,84,163],[0,164,199],[29,194,169],[150,205,98],[253,197,76],[236,94,58],[160,51,110]];
  const img=c.createImageData(600,216);
  for(let j=0;j<216;j++)for(let i=0;i<600;i++){
    let x=3*i/599,y=3*j/215,sum=0,total=0;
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
  return {tile:window.projectTexture(tile,true,feed.cells),h,dir,period};
}
// The label uses the same canvas, timestamp and horizontal offset as its picture.
function caption(c,dx,stamp,i,n,progress,height,alpha=1,region=""){
  if(window.letterVisible)return;
  const sea=height!==undefined;
  const width=sea?354:366;
  const pos=window.labelPosition(sea?'wave':'satellite',stamp+'|'+region+'|'+i,width,65,sea?'water':'sky');
  const x=pos.x+dx,top=pos.y;
  if(x>=1200||x+width<=0)return;
  const date=new Date((stamp+28800)*1000).toISOString().slice(5,16).replace('T',' ').replace('-','/');
  const accent=sea?'#82f5eb':'#ffdc88';
  c.save();c.translate(x,top);c.globalAlpha=.9*alpha;const age=Math.max(0,progress*10000-(alpha<1&&progress<.25?1000:progress>=.2&&progress<1?1000:0));
  const ink=(str,x,y)=>window.decodeInk?window.decodeInk(c,str,x,y,age):c.fillText(str,x,y);
  c.fillStyle='#0a223070';c.beginPath();c.roundRect(0,0,width,65,8);c.fill();
  c.fillStyle=accent;c.fillRect(0,9,4,29);
  c.save();c.shadowColor='#041724';c.shadowBlur=3;c.shadowOffsetY=1;
  c.font='600 18px system-ui';c.textBaseline='middle';
  ink((sea?'浪況預報':'衛星雲圖')+'   '+region,14,17);
  c.textAlign='right';ink((i+1)+' / '+n,width-14,17);c.textAlign='left';
  c.fillStyle='#ffffff';c.font='500 17px system-ui';
  ink((sea?'預報 ':'觀測 ')+date+'（臺灣）',14,42);
  if(sea){c.textAlign='right';ink('平均 '+height.toFixed(1)+' m',width-14,42)}
  c.restore();c.fillStyle=accent;
  const w=(width-28-5*(n-1))/n;
  for(let j=0;j<n;j++){
    const left=14+j*(w+5);
    c.fillStyle='#ffffff40';c.fillRect(left,55,w,3);
    c.fillStyle=accent;c.globalAlpha=alpha*(j===i?1:.6);
    if(j<=i)c.fillRect(left,55,w*(j<i?1:.1+.9*progress),3);
    c.globalAlpha=.95*alpha;
  }
  c.restore();
}
function mount(svg,level){
  const paths=[...svg.children],deck=paths.findIndex(p=>p.getAttribute('fill')==='#7e7e65');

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
  const paintDeck=window.deckLayer.mount(paths,null,level);
  const waves=[],rain=[],clouds=[];
  paths.forEach((p,i)=>{
    const d=p.getAttribute('d')||'',m=d.match(/^M(-?[\d.]+)\s+(-?[\d.]+)\s+([ql])/);
    if(p.getAttribute('stroke')==='#d9e4df'&&m)rain.push([p,+m[1],+m[2]]);
    else if(i>=deck)return;
    else if(m&&m[3]==='q'&&d.includes(' t'))(+m[2]>260?waves:clouds).push([p,+m[1],+m[2]]);
  });
  const severity=(10-level)/9,good=1-severity;
  svg.style.cssText='display:block;width:100%;height:100%;filter:brightness('+(.82+.22*good)+') saturate('+(.68+good)+')';
  const set=(p,x,y,r=0,o=1)=>{
    p.setAttribute('transform','translate('+x+' '+y+') rotate('+r+')');p.setAttribute('opacity',o);
  };
  let wavePhase=0,prevMs=0;
  function frame(ms){
    paintSky?.(ms);const hasAir=daylight?.(ms,caption);
    if(reel.length&&intensity&&!manual){
      if(Math.floor(ms/10000)!==lastStep)rotateSea(ms);
    }
    const v=window.motionData||{},bad=v.typhoon?1:clamp(.6*(v.wind??severity*18)/18+.4*(v.gust??severity*28)/28);
    const air=v.typhoon?1:clamp(.5*(v.strait??severity*20)/20+.3*(v.delay??severity*100)/100+.2*bad);
    const cancel=clamp((v.cancel??0)/100);
    const q=ms/5760%1,t=q*tau,fade=smooth(q/.13)*smooth((1-q)/.13);
    const blend=smooth((ms-start)/2000);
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
      const a=Math.sqrt(intensity);
      ctx.globalAlpha=a*(1-blend)/(1-a*blend);
      ctx.drawImage(prior.tile,0,240);
      ctx.globalAlpha=a*blend;
      ctx.drawImage(map.tile,0,240);
    }else ctx.drawImage(map.tile,0,240);
    ctx.strokeStyle='#f6ffed';ctx.lineCap='round';
    for(let i=0;i<235;i++){
      const z=((i*.618+ms*.000027*toward)%1+1)%1;
      const x=((i*371+ms*.027*drift*(.6+i%4*.12))%1340+1340)%1340-70;
      const y=255+420*z*z,angle=phase+i*17;
      const dy=(1+h*2)*z*Math.sin(angle),w=(8+i%29)*(1+z);
      ctx.lineWidth=.7+z*1.7;ctx.globalAlpha=intensity*(.38+.28*Math.sin(angle))*Math.sin(Math.PI*z);
      ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x+w*.5,y+dy,x+w,y);ctx.stroke();
    }
    if(intensity&&reel.length&&!manual&&map.stamp){
      if(prior?.stamp&&blend<.5)caption(ctx,0,prior.stamp,prior.i,prior.n,1,prior.h,1-2*blend,prior.region);
      else caption(ctx,0,map.stamp,map.i,map.n,(ms/10000)%1,map.h,prior?.stamp?2*blend-1:1,map.region);
    }
    const hasShips=window.paintTraffic?.(ctx,ms,'sea',!!(!manual&&intensity&&map.region===window.bridgeViewAt(ms).title));
    for(const [p,x,y] of waves)set(p,(10+6*h)*Math.sin(phase+x*.01+y*.02),(1+2*waveHeight)*Math.cos(phase+y*.02),0,.33);
    for(const [p,x] of clouds)set(p,25*Math.sin(t+x*.005),0,0,.28);
    for(const [p,x,y] of rain){let a=(q*2+x*.013+y*.007)%1;set(p,-65*a,145*a,0,.5*Math.sin(Math.PI*a))}
    paintDeck(ms,{...v,wind:v.wind??severity*18,gust:v.gust??severity*28});
    const flight=ms/5760,run=Math.floor(flight);
    const appears=Math.floor((run+1)*(1-cancel)+.99999)>Math.floor(run*(1-cancel)+.99999);
    const px=-90+1380*(q-.07*air*Math.sin(t));
    plane.style.display=hasAir?'none':'';
    boat.style.display=hasShips?'none':'';
    if(!hasAir)set(plane,px,145+(2+27*air**1.35)*Math.sin(2*t+.2)+10*air*Math.sin(5*t),(.8+15*air**1.5)*Math.sin(2*t+.5)+4*air*Math.sin(4*t),appears?1:0);
    const sea=clamp(h/5+.2*Math.max(0,1-(v.short??mix('period'))/8)*Math.min(1,h/2));
    if(!hasShips)set(boat,755+(420*(1-sea)**1.4+45)*(q-.085*sea*Math.sin(t))+15*sea*Math.sin(3*t),540+(2+31*sea)*Math.sin(phase)+5*sea*Math.sin(phase*2), (1+25*sea)*Math.sin(phase+.7),fade);
  }
  frame(performance.now());host.replaceChildren(svg);host.parentElement.classList.add("layered");scene={level,frame};
}
let last=0;
function tick(ms){
  requestAnimationFrame(tick);
  if(scene&&ms-last>=40&&!$('exhibit').classList.contains('hidden')){last=ms;scene.frame(ms)}
}
requestAnimationFrame(tick);
function reset(msg){if(window.bridge3D)window.bridge3D.active=null;pending++;scene=null;host.replaceChildren();host.parentElement.classList.remove("layered");note(msg)}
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
let reel=[],slot=0,lastStep=-1,regional={};const tiles=new Map();
function rotateSea(ms=performance.now()){
  lastStep=Math.floor(ms/10000);
  const view=window.bridgeViewAt(ms);
  const selected=regional[view.id]?.frames;
  const list=selected?.length?selected:reel;
  const region=selected?.length?view.title:'澎湖近海';
  slot=list.length?lastStep%list.length:0;
  const f=list[slot];
  if(!manual&&!f)return;
  const key=manual?'manual':region+f.hour;
  if(key!==stamp){
    prior=stamp&&stamp!=='plain'&&stamp!=='manual'?map:null;
    map=manual?surface(f):tiles.get(key)||surface(f);
    if(!manual){
      tiles.set(key,map);if(tiles.size>16)tiles.delete(tiles.keys().next().value);
    }
    start=ms;stamp=key;
  }
  if(!manual)map={...map,stamp:f.hour,i:slot,n:list.length,region};
  note(manual?'C 模式 · 本機海象圖試映（示意動態）':region+' · 浪況模式預報 '+(slot+1)+'/'+list.length+' · '+new Date(f.hour*1000+28800000).toISOString().slice(5,16).replace('T',' ')+' 臺灣時間 · 平均浪高 '+map.h.toFixed(1)+' m · '+credit);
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
    regional=feed?.routes||{};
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
