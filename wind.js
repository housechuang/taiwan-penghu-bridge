(()=>{
const rad=Math.PI/180;
let field=null, strength=0, busy=false, lastOK=0;
const clock=t=>new Date(t*1000+28800000).toISOString().slice(11,19);
const active=()=>strength>0&&!offline&&!document.hidden&&!$('exhibit').classList.contains('hidden');
function label(message,short=message){
  text('windNote',message);text('windCredit',short);
}
async function update(){
  if(!active()||busy)return;
  busy=true;
  try{
    const r=await fetch('/api/wind',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error();
    const data=await r.json();
    if(data.grid?.length!==21||!data.grid.every(v=>v.length===2&&v.every(Number.isFinite)))throw Error();
    field=data;lastOK=performance.now();
    const [u,v]=data.grid[10],speed=Math.hypot(u,v);
    const from=['北','東北','東','東南','南','西南','西','西北'][Math.round(Math.atan2(-u,v)/rad/45+8)%8];
    const desc=(data.old?'前次預報':'風場預報')+' · '+(speed<.1?'靜風':from+'風 '+speed.toFixed(1)+' m/s');
    label(desc+' · 臺澎中心點 10 m 高度 · '+clock(data.from).slice(0,5)+'–'+clock(data.from+3600).slice(0,5)+' 逐秒插值 '+clock(data.at)+' · Open-Meteo',desc+' · Open-Meteo 逐秒插值');
  }catch{
    if(performance.now()-lastOK>60000)field=null;
    label(field?'風場暫停更新 · 沿用 '+clock(field.at)+' 預報插值 · Open-Meteo':'風場待更新 · 原畫天空');
  }finally{busy=false}
}
setInterval(update,1000);
document.addEventListener('visibilitychange',update);
$('skyStrength').oninput=()=>text('skyOut',$('skyStrength').value+'%');
function set(percent){
  const old=strength;strength=percent/100;
  if(!strength)label('風場關閉','');
  else if(!old){label('風場載入中');update()}
  return strength;
}
// Bilinear vector interpolation, positive y points south in the illustration.
function vector(g,x,y){
  const X=Math.min(5.99999,Math.max(0,x/200)),Y=Math.min(1.99999,Math.max(0,y/130));
  const a=Math.floor(X),b=Math.floor(Y),i=7*b+a,f=X-a,h=Y-b;
  const component=k=>(1-h)*((1-f)*g[i][k]+f*g[i+1][k])+h*((1-f)*g[i+7][k]+f*g[i+8][k]);
  return [component(0),component(1)];
}
const colors=[[65,86,160],[43,135,193],[14,176,187],[57,189,137],[183,211,96],[252,191,69],[235,101,64],[175,64,124]];
function colorMap(canvas,g){
  const c=canvas.getContext('2d'),im=c.createImageData(240,52);
  for(let y=0;y<52;y++)for(let x=0;x<240;x++){
    const speed=Math.hypot(...vector(g,x*5,y*5));
    const t=Math.min(6.999,speed/2.6),i=Math.floor(t),p=4*(y*240+x);
    for(let k=0;k<3;k++)im.data[p+k]=colors[i][k]+(t-i)*(colors[i+1][k]-colors[i][k]);
    im.data[p+3]=255-105*(y/52)**3;
  }
  c.putImageData(im,0,0);
}
function mount(svg){
  const sky=[...svg.children].find(p=>p.getAttribute('fill')==='url(#sky)');
  if(!sky)return;
  const layer=document.createElementNS('http://www.w3.org/2000/svg','foreignObject');
  layer.setAttribute('width','1200');layer.setAttribute('height','260');
  const canvas=document.createElement('canvas'),tile=document.createElement('canvas');
  canvas.width=1200;canvas.height=260;tile.width=240;tile.height=52;
  layer.append(canvas);sky.after(layer);
  const c=canvas.getContext('2d');
  const seed=()=>({x:Math.random()*1200,y:Math.random()*260,age:0,life:1.8+Math.random()*3.6,w:.7+Math.random()});
  const streaks=Array.from({length:530},()=>{const p=seed();p.age=p.life*Math.random();return p});
  let prev=0,version=null;
  return ms=>{
    const dt=Math.min(.08,(ms-prev)/1000);prev=ms;
    c.clearRect(0,0,1200,260);
    if(!field||!strength||ms-lastOK>60000)return;
    const g=field.grid;
    if(version!==field.at){colorMap(tile,g);version=field.at}
    c.globalAlpha=strength;c.drawImage(tile,0,0,1200,260);
    c.lineCap='round';
    for(const p of streaks){
      p.age+=dt;
      if(p.age>p.life||p.x< -40||p.x>1240||p.y< -40||p.y>300)Object.assign(p,seed());
      const [u,v]=vector(g,p.x,p.y),speed=Math.hypot(u,v);
      if(speed<.05)continue;
      const scale=8*(.6+p.w*.3);
      p.x+=u*dt*scale;p.y+=v*dt*scale;
      const length=Math.min(50,4+speed*2.2)*p.w/speed;
      const x=p.x-u*length,y=p.y-v*length;
      c.globalAlpha=strength*.95*Math.sin(Math.PI*p.age/p.life);
      c.lineWidth=p.w;
      const paint=c.createLinearGradient(x,y,p.x,p.y);
      paint.addColorStop(0,'rgba(245,255,255,0)');paint.addColorStop(1,'#fffff5');
      c.strokeStyle=paint;c.beginPath();c.moveTo(x,y);c.lineTo(p.x,p.y);c.stroke();
    }
  };
}
window.windLayer={mount,set};
})();
