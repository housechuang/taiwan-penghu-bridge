(()=>{
const names=['澎湖機場候補櫃檯','南海遊客中心碼頭','七美南滬港','奎壁山摩西分海','馬公觀音亭海灣'];
const extras=new Map();
const slots=names.map(()=>null);
const localTime=t=>new Date(t+28800000).toISOString().slice(0,19).replace('T',' ');
let index=-1,since=0,caption,pending=null;
const valid=(slot,t)=>!!slot?.image&&t-slot.at<(slot.sat?1800000:60000)&&slot.at<=t&&(!slot.modified||t-slot.modified<60000)&&(!slot.track||slot.track.readyState==='live'&&!slot.track.muted);
let backup=[],selected=null;
const zones=[['澎湖群島',119.55,23.55],['七美至臺南海域',119.86,23.17],['布袋港近海',120.12,23.38],['臺中港近海',120.47,24.28],['高雄港近海',120.26,22.55]];
// JMA Himawari B13, Web Mercator tile z5 / 26 / 13.
function observation(t,img,[place,lon,lat]){
 const x=(lon+180)/360*32-26,y=(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*32-13;
 const w=img.width,h=img.height,W=w*.19,H=W*9/16;
 const c=document.createElement('canvas');c.width=960;c.height=540;
 const g=c.getContext('2d');
 g.drawImage(img,x*w-W/2,y*h-H/2,W,H,0,0,960,540);
 const pixels=g.getImageData(0,0,960,540),a=pixels.data;
 let low=255,high=0;
 for(let i=0;i<a.length;i+=4){low=Math.min(low,a[i]);high=Math.max(high,a[i])}
 for(let i=0;i<a.length;i+=4){
   const v=(a[i]-low)/Math.max(24,high-low);
   a[i]=16+236*v;a[i+1]=58+184*v;a[i+2]=86+133*v;
 }
 g.putImageData(pixels,0,0);
 return {sat:true,place,image:c,at:t*1000};
}
window.latestObservation=(t,img)=>{
 if(!img||!t||backup[0]?.at===t*1000)return;
 backup=zones.map(z=>observation(t,img,z));label();
};

function label(){
 const t=Date.now(),enabled=s.config.deck??72;
 const all=slots.concat($('roadExtras').checked?[...extras.values()]:[]);
 if($('satBackup').checked&&!all.some(x=>valid(x,t)))all.push(...backup);
 const ready=all.map((x,i)=>valid(x,t)?i:-1).filter(i=>i>=0);
 if(!ready.includes(index)||((s.config.roads??1)&&t-since>=3000)){
   index=ready.find(i=>i>index)??ready[0]??-1;since=t;
 }
 const slot=selected=all[index];
 const msg=!enabled?'橋面快照已關閉':!slot?(slots.some(Boolean)||$('roadExtras').checked?'等待有效快照':'尚未設定快照來源'):slot.sat?'無有效監視器截圖 · 衛星備援 · 日本氣象廳向日葵紅外線觀測（局部調色）':slot.road?(slot.city?'臺南市政府 · ':'高速公路局 · ')+slot.road+' · 路況快照':slot.url?'快照 · '+new URL(slot.url).hostname+' · 來源更新 '+localTime(slot.modified):'分頁截圖 · 僅本機顯示';
 text('deckNote',msg);text('deckCredit',msg);
 if(caption){
   caption.style.display=enabled&&slot?'':'none';
   caption.firstChild.textContent=slot?(slot.sat?'衛星備援 · ':'')+(slot.place||names[index]):'';
   caption.lastChild.textContent=slot?(slot.sat?'觀測 ':'截取 ')+localTime(slot.at)+'（臺灣）':'';
 }
 text('roadStatus','臺灣端有效路況快照 '+[...extras.values()].filter(x=>valid(x,t)).length+' 處\n'+names.map((name,i)=>name+'　'+(ready.includes(i)?'已截取 '+localTime(slots[i].at).slice(11):slots[i]?.state||'未設定')).join('\n'));
}
function dispose(slot){
 if(!slot)return;
 slot.dead=true;slot.controller?.abort();slot.track?.stop();
 if(slot.video)slot.video.srcObject=null;
 slot.image=null;
}
function replace(i,slot){
 dispose(slots[i]);slots[i]=slot;
 if(slot){slot.next=0;slot.state='等待第一張截圖'}
 label();
}
function frame(source,w,h){
 const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
 const c=canvas.getContext('2d'),k=Math.max(1280/w,720/h);
 c.drawImage(source,(1280-w*k)/2,(720-h*k)/2,w*k,h*k);
 return canvas;
}
const probe=document.createElement('canvas');probe.width=160;probe.height=90;
function update(slot,canvas,modified){
 const ctx=probe.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(canvas,0,0,160,90);
 const bytes=ctx.getImageData(0,0,160,90).data;
 if(!bytes.some((v,i)=>i%4!==3&&v>20))throw Error('黑畫面');
 if(slot.sample&&!bytes.some((v,i)=>v!==slot.sample[i])){
   if(!valid(slot,Date.now()))slot.state='畫面未更新';
   return;
 }
 slot.sample=bytes;slot.image=canvas;slot.modified=modified;slot.at=Date.now();slot.state='畫面已過期';
}
async function grab(slot){
 slot.next=Date.now()+(slot.video?3000:10000);slot.busy=true;
 let timer;
 try{
   if(slot.video){
     const v=slot.video;
     if(slot.track.muted||v.readyState<2||!v.videoWidth)throw Error('等待影像');
     update(slot,frame(v,v.videoWidth,v.videoHeight));
   }else{
     const controller=slot.controller=new AbortController();
     timer=setTimeout(()=>controller.abort(),8000);
     const r=await fetch(slot.url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
     const modified=Date.parse(r.headers.get('Last-Modified'));
     if(!r.ok||!Number.isFinite(modified)||modified>Date.now()+5000||Date.now()-modified>=60000||modified<slot.modified)throw Error('時間無效或已過期');
     const data=await r.blob();
     if(!/^image\/(jpeg|png|webp)$/.test(data.type)||data.size>10000000)throw Error('圖片格式錯誤');
     const img=await createImageBitmap(data);
     try{if(!slot.dead)update(slot,frame(img,img.width,img.height),modified)}finally{img.close()}
   }
 }catch(e){slot.image=null;slot.state=slot.video?'分頁無有效畫面':'快照無法讀取或時間無效'}
 finally{clearTimeout(timer);slot.busy=false;label()}
}
let nextRoad=0,busy=false,nextLocal=0;
const nearby=[['20100','國道二號大園交流道'],['20190','國道二號 1K+904'],['92010','國道二甲 1K+018']];
async function nearbyFrame([id,place]){
 const url='https://cctvn.freeway.gov.tw/abs2mjpg/jpg?camera='+id+'&t='+Date.now();
 const r=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(7000)});
 if(!r.ok||!/^image\/jpeg/.test(r.headers.get('content-type')||''))return;
 const t=Date.now(),mtime=Date.parse(r.headers.get('Last-Modified')||r.headers.get('Date'));
 if(!Number.isFinite(mtime)||Math.abs(t-mtime)>60000)return;
 const img=await createImageBitmap(await r.blob());
 try{
   if(!$('roadExtras').checked)return;
   const slot=extras.get(id)||{place,road:place};
   update(slot,frame(img,img.width,img.height),mtime);extras.set(id,slot);
 }finally{img.close()}
}
async function refreshRoads(){
 busy=true;nextRoad=Date.now()+6000;
 try{
   const list=await (await fetch('/api/roads',{cache:'no-store',signal:AbortSignal.timeout(5000)})).json();
   if(!list.length&&Date.now()>=nextLocal){
     nextLocal=Date.now()+20000;
     await Promise.allSettled(nearby.map(nearbyFrame));
   }
   await Promise.allSettled(list.map(async row=>{
     if(extras.get(row.i)?.at===row.time*1000)return;
     const r=await fetch('/road/'+row.i+'/'+row.time+'.jpg',{signal:AbortSignal.timeout(6000)});
     if(!r.ok)return;
     const img=await createImageBitmap(await r.blob());
     try{
       if(!$('roadExtras').checked)return;
       const slot={place:row.place,road:row.name,city:row.i>=10};
       update(slot,frame(img,img.width,img.height),row.time*1000);slot.at=row.time*1000;
       extras.set(row.i,slot);
     }finally{img.close()}
   }));
 }catch{}finally{busy=false;label()}
}
$('roadExtras').onchange=()=>{extras.clear();nextRoad=0;label()};
function tick(){
 if(!document.hidden&&(s.config.deck??72)){
   if(!offline&&$('roadExtras').checked&&!busy&&Date.now()>=nextRoad)refreshRoads();
   for(const slot of slots)if(slot&&!slot.busy&&Date.now()>=slot.next)grab(slot);
 }
 label();
}
function cancel(){
 dispose(pending);pending=null;$('preview').replaceChildren();$('review').hidden=true;
}
$('addLocation').onclick=()=>{
 const name=$('extraPlace').value.trim();
 if(!name)return text('deckStatus','請先填寫地點名稱。');
 let i=names.indexOf(name);
 if(i<0){i=names.length;names.push(name);slots.push(null);$('place').add(new Option(name,String(i)))}
 $('place').value=String(i);$('place').onchange();$('extraPlace').value='';label();
 text('deckStatus','已選擇 '+name+'，請分享來源分頁或設定快照網址。');
};
names.forEach((name,i)=>$('place').add(new Option(name,String(i))));
$('place').onchange=()=>{cancel();$('feedUrl').value=slots[+$('place').value]?.url||''};
$('shareTab').onclick=async()=>{
 cancel();
 const i=+$('place').value;
 if(!navigator.mediaDevices?.getDisplayMedia)return text('deckStatus','請使用支援分頁分享的桌面版 Chrome 或 Edge。');
 let stream;
 try{
   stream=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'browser',frameRate:{ideal:2}},audio:false,selfBrowserSurface:'exclude',surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude'});
   const track=stream.getVideoTracks()[0];
   if(track.getSettings().displaySurface!=='browser'||i!==+$('place').value)throw Error();
   const video=document.createElement('video');video.srcObject=stream;video.muted=true;video.playsInline=true;
   const slot=pending={track,video,i};
   track.onended=()=>{if(pending===slot)cancel();if(slots[i]===slot)replace(i,null)};
   track.onmute=()=>{slot.image=null;slot.state='分頁暫停';label()};
   track.onunmute=()=>{slot.next=0};
   await video.play();
   if(pending!==slot)return;
   $('preview').replaceChildren(video);$('review').hidden=false;
   text('deckStatus','請核對 '+names[i]+' 的預覽，確認無私人資訊且可公開使用後再加入。');
 }catch{
   stream?.getTracks().forEach(t=>t.stop());cancel();text('deckStatus','尚未加入。請只選擇單一瀏覽器分頁。');
 }
};
$('acceptTab').onclick=()=>{
 if(!pending||pending.track.readyState!=='live')return;
 const slot=pending;pending=null;cancel();replace(slot.i,slot);tick();
 text('deckStatus',names[slot.i]+' 已加入。請保持來源分頁開啟。');
};
$('cancelTab').onclick=()=>{cancel();text('deckStatus','已取消預覽')};
$('addFeed').onclick=()=>{
 try{
   const url=new URL($('feedUrl').value);
   if(url.protocol!=='https:'||url.username||url.password)throw Error();
   cancel();replace(+$('place').value,{url:url.href});tick();text('deckStatus','已加入網址，請確認上方截圖狀態。');
 }catch{text('deckStatus','請輸入 HTTPS 快照網址。')}
};
$('removeFeed').onclick=()=>{cancel();replace(+$('place').value,null);$('feedUrl').value='';text('deckStatus','已停止這一處來源')};
function clearAll(){$('satBackup').checked=false;$('roadExtras').checked=false;extras.clear();cancel();slots.forEach((_,i)=>replace(i,null));$('feedUrl').value='';text('deckStatus','已停止所有來源並清除截圖')}
$('deckReset').onclick=clearAll;
$('deck').oninput=()=>text('deckOut',$('deck').value+'%');
// Ending screen sharing must not disable the public sources on navigation.
window.addEventListener('pagehide',()=>{
 cancel();slots.forEach((slot,i)=>{dispose(slot);slots[i]=null});
 extras.clear();selected=null;
});
function startPublicSources(){
 $('satBackup').checked=true;$('roadExtras').checked=true;
 nextRoad=0;nextLocal=0;label();
}
startPublicSources();
window.addEventListener('pageshow',startPublicSources);
document.addEventListener('visibilitychange',tick);setInterval(tick,500);
const ns='http://www.w3.org/2000/svg';
function layer(){
 const node=document.createElementNS(ns,'foreignObject');node.setAttribute('width',1200);node.setAttribute('height',675);return node;
}
function mount(paths){
 const top=p=>['#b6a891','#e1cba3'].includes(p.getAttribute('fill'));
 const parts=paths.filter(top);
 const pairs=/(-?[\d.]+),(-?[\d.]+)/g;
 // Project onto the longitudinal axis, then expand each transverse section at its near edge.
 const edge=parts.flatMap(p=>Array.from(p.getAttribute('d').matchAll(pairs),m=>[+m[1]-.705*m[2],+m[2]]).slice(0,36)).sort((a,b)=>a[0]-b[0]);
 for(const p of paths.slice(paths.findIndex(p=>p.getAttribute('fill')==='#7e7e65'))){
   const d=p.getAttribute('d')||'';
   if(!d.includes(',')||p.getAttribute('fill')==='#ad9d83')continue;
   if(['#6b6657','#fff0ca'].includes(p.getAttribute('stroke')))p.style.opacity=.075;
   p.setAttribute('d',d.replace(pairs,(_,x,y)=>{
     x=+x;y=+y;const u=x-.705*y;
     let j=1;while(j<edge.length-1&&edge[j][0]<u)j++;
     const [l,a]=edge[j-1],[r,b]=edge[j],delta=Math.max(0,y-a-(u-l)*(b-a)/(r-l));
     const k=parts.length>1?1:1.24;
     return (x+k*delta-Math.max(0,edge[0][0]+115-u)*.73).toFixed(2)+','+(y+.34*delta).toFixed(2);
   }));
 }
 const root=paths[0].parentNode;
 const pieces=parts.map(p=>{
   const node=layer(),canvas=document.createElement('canvas');canvas.width=1200;canvas.height=675;
   node.append(canvas);p.after(node);return [p,canvas.getContext('2d'),node];
 });
 const node=layer();caption=document.createElement('div');caption.style.cssText='position:absolute;bottom:9px;left:18px;color:#fff;background:#0b2229e8;padding:6px 14px;border-left:4px solid #f8ca78;font:16px/1.35 system-ui;letter-spacing:.5px';
 caption.innerHTML='<div style="font-size:21px;font-weight:600"></div><div style="color:#f7dfb0"></div>';
 node.append(caption);root.append(node);label();
 return ()=>{
   const slot=selected,alpha=(s.config.deck??72)/100;
   const visible=alpha&&valid(slot,Date.now());
   for(const [p,c,node] of pieces){
     node.style.opacity=visible?alpha:0;
     if(!visible){c.clearRect(0,0,1200,675);continue}
     c.clearRect(0,0,1200,675);c.save();c.clip(new Path2D(p.getAttribute('d')));
     c.drawImage(slot.image,0,280,704,396);
     const fade=c.createLinearGradient(470,0,704,0);fade.addColorStop(0,'#0000');fade.addColorStop(1,'#000');
     c.globalCompositeOperation='destination-out';c.fillStyle=fade;c.fillRect(470,280,235,396);c.restore();
   }
 };
}
window.deckLayer={mount,label};
})();
