(()=>{
const feeds={},names={air:'Flightradar24 航機',sea:'VesselFinder 船舶'};
const states={disabled:'未設定金鑰',waiting:'等待更新',offline:'離線',empty:'暫無近期位置',ok:'已更新'};
const autoNames={air:'ADSB.lol 航機',sea:'Open Waters 船舶'};
const label=k=>feeds[k]?.auto?autoNames[k]:names[k];
const valid=f=>f?.image&&Date.now()/1000-f.at<(f.ttl||22);
let busy=false,lastAir=0,slot=-1,current='';
Object.assign(states,{expired:'已過期',limited:'查詢受限'});
async function decode(f,old){
 if(!f.png)return f;
 if(valid(old)&&old.at===f.at)return old;
 try{
  const image=new Image();image.src='data:image/png;base64,'+f.png;
  await image.decode();f.image=image;
 }catch{f.state='offline'}
 delete f.png;return f;
}
function describe(f,title){
 const good=valid(f),state=f.state==='ok'&&!good?'expired':f.state;
 return (f.source||title)+' · '+(states[state]||'等待更新')+
  (good?' '+clock(f.at*1000)+' · '+(f.regional?'海峽 '+f.counts[0]+' 艘':f.counts.join(' / ')):
   (f.error?' ('+f.error+')':'')+(f.next?' · 預計 '+clock(f.next*1000)+' 再查':''));
}
async function refresh(){
 if(document.hidden||offline||busy)return;
 busy=true;
 try{
  const response=await fetch('/api/traffic',{cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error();
  const data=await response.json();
  await Promise.all(Object.keys(names).map(async k=>{
   const f=data[k]||{state:'offline'};
   if(k==='air'&&Array.isArray(f.sources)){
    const old=feeds.air?.sources||[];
    f.sources=await Promise.all(f.sources.map(item=>decode(item,old.find(p=>p.source===item.source))));
    for(const item of f.sources)if(valid(item))lastAir=Math.max(lastAir,item.at);
   }
   feeds[k]=await decode(f,feeds[k]);
  }));
 }catch{
  for(const k of Object.keys(names))if(!valid(feeds[k])&&!feeds[k]?.sources)feeds[k]={state:'offline',auto:feeds[k]?.auto};
 }finally{
  busy=false;
  text('trafficStatus',Object.keys(names).flatMap(k=>(feeds[k]?.sources||[feeds[k]||{}]).map(f=>describe(f,label(k)))).join('\n'));
 }
}
function chooseAir(ms,list,i){
 const step=Math.floor(ms/10000),index=list.findIndex(f=>f.source===current);
 const usable=f=>valid(f)&&f.counts?.[i]>0;
 if(step===slot&&index>=0&&usable(list[index]))return list[index];
 for(let n=1;n<=list.length;n++){
  const f=list[(index+n)%list.length];
  if(usable(f)){slot=step;current=f.source;return f}
 }
 return null;
}
const charts={},titles={air:'天空 · 航機',sea:'海面 · 船舶'};
let reading=false;
async function readCharts(){
 if(offline||document.hidden||reading)return;
 reading=true;
 try{
  const get=url=>fetch(url,{cache:'no-store',signal:AbortSignal.timeout(4200)});
  const list=await (await get('/api/mapshots')).json();
  await Promise.allSettled(Object.keys(titles).map(async k=>{
   const at=list[k];
   if(!at){delete charts[k];return}
   if(charts[k]?.at===at)return;
   const r=await get('/mapshots/'+k+'/'+at+'.jpg');
   if(!r.ok)return;
   const image=await createImageBitmap(await r.blob());
   try{
    const sea=k==='sea',h=sea?435:260;
    const layer=document.createElement('canvas');layer.width=1200;layer.height=h;
    const c=layer.getContext('2d');
    for(let y=0;y<h;y++){
     const v=(y+.5)/h,w=1200*(1-.16*(sea?1-v:v));
     c.drawImage(image,0,v*719,1280,1,(1200-w)/2,y,w,1);
    }
    charts[k]={at,layer};
   }finally{image.close()}
  }));
 }catch{}finally{
  reading=false;
  for(const k of Object.keys(titles)){
   const item=charts[k];
   if(item&&Date.now()-item.at>=22000)delete charts[k];
   text('shotState'+k,charts[k]?'公開中 · '+clock(charts[k].at):'無公開截圖');
  }
 }
}
const clock=t=>new Date(t+28800000).toISOString().slice(11,19);
function controls(k){
 const host=document.createElement('section');
 host.innerHTML='<h4>'+titles[k]+'　<small id="shotState'+k+'"></small></h4><video muted playsinline hidden style="width:100%;max-width:480px"></video><div class="row"><button type="button">選取分頁預覽</button><button type="button" disabled>開始每 10 秒公開上傳</button><button type="button">停止分享</button><button type="button">撤下公開截圖</button></div><p class="note" role="status"></p>';
 $('mapControls').append(host);
 const [select,start,stop,remove]=host.querySelectorAll('button');
 const video=host.querySelector('video'),status=host.querySelector('p');
 const path='/api/mapshots/'+k+'/';
 let stream,timer,upload,session=0;
 const say=msg=>status.textContent=msg;
 function close(){
  session++;clearInterval(timer);timer=null;
  stream?.getTracks().forEach(t=>t.stop());stream=null;
  video.srcObject=null;video.hidden=true;start.disabled=true;select.disabled=false;
 }
 async function end(withdraw){
  close();
  if(!withdraw)return say('已停止分享');
  select.disabled=true;
  try{await upload;await post(path+'stop','');delete charts[k];say('已撤下');readCharts()}
  catch(e){say(e.message+'，未更新的截圖會在 22 秒後失效')}
  finally{select.disabled=false}
 }
 select.onclick=async()=>{
  if(!confirm('請只選擇已取得自動擷取及公開展示許可的專用圖資分頁。確認已取得許可？'))return;
  if(!navigator.mediaDevices?.getDisplayMedia)return say('請用桌面 Chrome 或 Edge 分享單一分頁');
  close();const id=session;select.disabled=true;
  try{
   const src=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'browser',frameRate:{ideal:2}},audio:false,selfBrowserSurface:'exclude',surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude'});
   if(id!==session){src.getTracks().forEach(t=>t.stop());return}
   stream=src;
   const track=src.getVideoTracks()[0];
   if(track.getSettings().displaySurface!=='browser')throw Error();
   track.onended=()=>end(!!timer);
   video.srcObject=src;video.muted=true;video.hidden=false;
   await video.play();
   if(id!==session)return;
   start.disabled=false;say('僅本機預覽，請核對圖資範圍及授權');
  }catch{if(id===session){close();say('未分享，請選取單一瀏覽器分頁')}}
 };
 async function capture(id){
  const track=stream?.getVideoTracks()[0];
  if(!track||track.readyState!=='live'||track.muted||video.readyState<2)return say('等待有效畫面');
  const at=Date.now(),canvas=document.createElement('canvas');
  canvas.width=1280;canvas.height=720;
  const c=canvas.getContext('2d');
  c.drawImage(video,0,0,1280,720);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));
  if(session!==id)return;
  if(!blob||track.muted||track.readyState!=='live')return say('等待有效畫面');
  await post(path+at,blob,'image/jpeg');
  if(session===id){say('上傳成功 · '+clock(at)+'（臺灣）');readCharts()}
 }
 start.onclick=()=>{
  if(!$('token').value)return say('請先輸入管理金鑰');
  if(!stream||timer||!confirm('確認已取得定時截圖與公開展示授權，並允許向所有觀眾持續公開此分頁的完整畫面？'))return;
  start.disabled=true;
  const id=session;
  const tick=()=>{
   if(upload||session!==id)return;
   upload=capture(id).catch(e=>{if(session===id){clearInterval(timer);timer=null;start.disabled=false;say('上傳停止 · '+e.message)}}).finally(()=>upload=null);
  };
  timer=setInterval(tick,10000);tick();
 };
 stop.onclick=()=>end(!!timer);
 remove.onclick=()=>end(true);
 window.addEventListener('pagehide',close);
}
if(!offline){
 Object.keys(titles).forEach(controls);
 readCharts();setInterval(readCharts,2500);document.addEventListener('visibilitychange',readCharts);
}
window.paintTraffic=(ctx,ms,k,allowAPI=true)=>{
 const chart=charts[k];
 if(chart&&Date.now()-chart.at<22000){
  const sea=k==='sea';
  ctx.save();ctx.globalAlpha=.72;
  ctx.drawImage(chart.layer,0,sea?240:0);
  ctx.globalAlpha=.96;ctx.font='600 15px system-ui';
  ctx.translate(18,sea?282:84);
  ctx.fillStyle='#082232e8';ctx.fillRect(0,0,224,30);
  ctx.fillStyle=sea?'#85ffe3':'#ffdc75';
  ctx.fillText(titles[k]+'  截圖 '+clock(chart.at),10,20);
  ctx.restore();return true;
 }

 let f=feeds[k];
 if(k==='air'&&(!allowAPI||!window.bridgeViewAt))return false;
 if(k==='air'&&f?.sources){
  const list=f.sources,view=window.bridgeViewAt(ms);
  f=chooseAir(ms,list,window.bridgeViews.indexOf(view));
  if(!f){
   const status=list.some(valid)?view.title+' · 視野內暫無航機':
    list.some(x=>x.state==='waiting')?'航機位置更新中':
    list.some(x=>x.state==='empty')?'暫無近期航機位置':'航機訊號中斷';
   const msg=status+(lastAir?' · 最近接收 '+clock(lastAir*1000):'')+' ｜ 示意動畫';
   ctx.save();ctx.globalAlpha=.96;ctx.font='600 15px system-ui';
   ctx.fillStyle='#082232df';ctx.fillRect(18,84,ctx.measureText(msg).width+24,30);
   ctx.fillStyle='#ffdc75';ctx.fillText(msg,30,104);ctx.restore();return false;
  }
 }
 if(!valid(f)||(!allowAPI&&!f.auto)){
  if(k==='sea'&&f?.auto){
   ctx.save();ctx.globalAlpha=.93;ctx.fillStyle='#082232df';ctx.fillRect(850,318,326,28);
   ctx.font='600 15px system-ui';ctx.fillStyle='#acffeb';
   ctx.fillText('臺灣海峽 · AIS '+(states[f.state==='ok'?'waiting':f.state]||'等待更新')+' ｜ 示意動畫',862,337);ctx.restore();
  }
  return false;
 }
 if(k==='sea'&&f.regional){
  ctx.save();ctx.globalAlpha=1;ctx.drawImage(f.image,0,240);
  const stamp=f.reported?'最新回報 '+clock(f.reported*1000):'擷取 '+clock(f.at*1000);
  const msg='Open Waters · 臺灣海峽  '+f.counts[0]+' 艘  '+stamp;
  ctx.font='600 15px system-ui';const width=ctx.measureText(msg).width+24;
  ctx.fillStyle='#052c3be8';ctx.beginPath();ctx.roundRect(1176-width,316,width,31,7);ctx.fill();
  ctx.fillStyle='#99ffeb';ctx.fillText(msg,1188-width,337);
  ctx.restore();return true;
 }
 const sea=k==='sea',h=sea?435:260,y=sea?240:0;
 const view=window.bridgeViewAt(ms),i=window.bridgeViews.indexOf(view);
 if(!f.counts[i])return;
 const t=ms%10000;
 ctx.save();ctx.globalAlpha=.94*Math.min(1,t/1600,(10000-t)/1000);
 ctx.drawImage(f.image,0,i*h,1200,h,0,y,1200,h);
 const stamp=new Date((f.at+28800)*1000).toISOString().slice(11,19);
 const msg=(f.source?f.source+' 航機':label(k))+'  ·  '+view.title+'  ·  '+f.counts[i]+(sea?' 艘':' 架')+'  擷取 '+stamp;
 ctx.translate(18,sea?282:84);ctx.font='600 15px system-ui';
 ctx.fillStyle='#082232dc';ctx.beginPath();ctx.roundRect(0,0,ctx.measureText(msg).width+24,30,6);ctx.fill();
 ctx.fillStyle=sea?'#85ffe3':'#ffdc75';ctx.fillText(msg,12,20);
 ctx.restore();
 return true;
};
if(!offline){refresh();setTimeout(refresh,3000);setInterval(refresh,10000);document.addEventListener('visibilitychange',refresh)}
})();
