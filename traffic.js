(()=>{
const feeds={},names={air:'Flightradar24 航機',sea:'VesselFinder 船舶'};
const states={disabled:'未設定金鑰',waiting:'等待更新',offline:'離線',empty:'暫無近期位置',ok:'已更新'};
let busy=false;
async function refresh(){
 if(document.hidden||offline||busy)return;
 busy=true;
 try{
  const response=await fetch('/api/traffic',{cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error();
  const data=await response.json();
  await Promise.all(Object.keys(names).map(async k=>{
   const f=data[k]||{state:'offline'};
   if(f.png){
    const image=new Image();image.src='data:image/png;base64,'+f.png;
    await image.decode();f.image=image;delete f.png;
   }
   feeds[k]=f;
  }));
 }catch{for(const k of Object.keys(names))feeds[k]={state:'offline'}}
 finally{
  busy=false;
  text('trafficStatus',Object.keys(names).map(k=>names[k]+' · '+states[feeds[k]?.state]).join('　／　'));
 }
}
window.paintTraffic=(ctx,ms,k)=>{
 const f=feeds[k];
 if(!f?.image||Date.now()/1000-f.at>22)return;
 const sea=k==='sea',h=sea?435:260,y=sea?240:0;
 const view=window.bridgeViewAt(ms),i=window.bridgeViews.indexOf(view);
 if(!f.counts[i])return;
 const t=ms%10000;
 ctx.save();ctx.globalAlpha=.94*Math.min(1,t/1600,(10000-t)/1000);
 ctx.drawImage(f.image,0,i*h,1200,h,0,y,1200,h);
 const stamp=new Date((f.at+28800)*1000).toISOString().slice(11,19);
 const msg=names[k]+'  ·  '+view.title+'  '+stamp;
 ctx.translate(18,sea?282:84);ctx.font='600 15px system-ui';
 ctx.fillStyle='#082232dc';ctx.beginPath();ctx.roundRect(0,0,ctx.measureText(msg).width+24,30,6);ctx.fill();
 ctx.fillStyle=sea?'#85ffe3':'#ffdc75';ctx.fillText(msg,12,20);
 ctx.restore();
 return true;
};
if(!offline){refresh();setInterval(refresh,10000);document.addEventListener('visibilitychange',refresh)}
})();
