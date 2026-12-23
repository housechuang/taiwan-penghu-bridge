(()=>{
const names=['澎湖機場候補櫃檯', '南海遊客中心碼頭', '七美南滬港碼頭', '北寮奎壁山摩西分海', '澎湖觀音亭海灣 B', '菓葉觀日樓', '隘門沙灘', '澎湖青灣', '內垵遊憩區', '澎湖觀音亭', '澎湖東嶼坪嶼', '隘門沙灘海象', '鎖港海灣', '澎湖觀音亭海灣 A','北寮風景區','澎湖天后宮正殿'];
const links=['RIGDDp48PsU', 'nanhaifloatingpier', 'qimeipier', 'beiliaoscenicarea', 'penghuguanyintingbay', 'guoyesunrise', 'aimenbeach', 'gjhyyjyphqw2', 'neianbeach', 'phgytqj', 'dongyuping', 'penghuaimen', 'gjhyyjysghw', 'gjhyyjyphgythw1'].map(id=>'https://tw.live/cam/?id='+id);
links.push('/live/14','/live/15');
const remote=new Map();
let cloud={},cloudCheck=0;
const daylight=()=>{const h=new Date(Date.now()+28800000).getUTCHours();return h>=6&&h<18};
let nextPoll=0,polling=false,offlineIndex=-1,liveCount=0,paused=false;
async function refreshShots(){
 polling=true;nextPoll=Date.now()+30000;
 try{
   const res=await fetch('/api/cameras',{cache:'no-store',signal:AbortSignal.timeout(4500)});
   const list=await res.json();
   if(Date.now()>=cloudCheck){
     cloudCheck=Date.now()+90000;
     fetch('/api/cloud-status',{cache:'no-store',signal:AbortSignal.timeout(4000)}).then(r=>r.json()).then(v=>cloud=v).catch(()=>{});
   }
   for(const i of remote.keys())if(!list.some(r=>r.i===i)){const v=remote.get(i);if(v.credit)gray(v);else remote.delete(i)}
   await Promise.allSettled(list.map(async({i,at,credit,revision,ttl,source:kind,stale=false})=>{
     // Always fetch the server's MUSE frame; local browser slots must not block it.
     const existing=remote.get(i);
     if(existing?.at===at&&existing.revision===revision&&!!existing.stale===stale)return;
     if(stale&&existing?.at===at&&existing.credit){
       gray(existing);existing.revision=revision;return;
     }
     const r=await fetch('/camera/'+i+'/'+at+'.jpg',{cache:'default',signal:AbortSignal.timeout(4500)});
     if(!r.ok)return;
     const img=await createImageBitmap(await r.blob());
     try{
       const source=remote.get(i)||{public:true};
       source.ttl=ttl;source.kind=kind;source.stale=stale;source.revision=revision;source.credit=credit;source.image=frame(img,img.width,img.height);source.at=at;remote.set(i,source);
     }finally{img.close()}
   }));
 }catch{for(const [i,v] of remote)if(v.credit)gray(v);else remote.delete(i)}finally{polling=false;label()}
}
function gray(slot){
 if(slot.stale)return;
 const canvas=document.createElement('canvas');
 canvas.width=slot.image.width;canvas.height=slot.image.height;
 const ctx=canvas.getContext('2d');
 ctx.drawImage(slot.image,0,0);
 const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),p=pixels.data;
 for(let j=0;j<p.length;j+=4)p[j]=p[j+1]=p[j+2]=.299*p[j]+.587*p[j+1]+.114*p[j+2];
 ctx.putImageData(pixels,0,0);
 slot.stale=true;slot.image=canvas;
}
function publish(slot){
 if(slot.stale||!slot.onAir||slot.upload||!valid(slot,Date.now())||slot.sent===slot.at)return;
 const at=slot.at,i=slot.i,stamp=at;
 slot.upload=(async()=>{
   const blob=await new Promise(resolve=>slot.image.toBlob(resolve,'image/jpeg',.84));
   if(slot.stale||!slot.onAir||slot.dead||!blob||!valid(slot,Date.now()))return;
   await post('/api/camera/'+i+'/'+stamp,blob,'image/jpeg');
   slot.sent=at;slot.lastStamp=stamp;
   if(slot.onAir)text('publishStatus',names[i]+' 已發布 · '+localTime(at));
 })().catch(e=>{slot.onAir=false;text('publishStatus',names[i]+' 發布失敗 · '+e.message)}).finally(()=>slot.upload=null);
}
async function withdraw(i,slot){
 if(slot)slot.onAir=false;
 try{
   await slot?.upload;
   await post('/api/camera/'+i+'/stop','');
   remote.delete(i);text('publishStatus',names[i]+' 已撤下公開截圖');
 }catch(e){text('publishStatus','撤下失敗 · '+e.message)}
}
for(const action of ['start','stop'])$('cloud'+action).onclick=async()=>{
 const i=+$('place').value;
 if(action==='start'&&[14,15].includes(i)&&!confirm('請確認已獲准自動擷取並公開展演「'+names[i]+'」，且畫面無私人資訊。'))return;
 if(!(i in cloud))return text('publishStatus','此地點尚未接入雲端');
 try{
   await post('/api/cloud/'+i+'/'+action,'');
   cloudCheck=0;nextPoll=0;
   text('publishStatus',names[i]+(action==='start'?' 已恢復雲端擷取':' 已暫停雲端擷取'));
 }catch(e){text('publishStatus',e.message)}
};
$('publishShot').onclick=()=>{
 const i=+$('place').value,slot=slots[i];
 if(slot?.stale||!valid(slot,Date.now()))return text('publishStatus','離線 · 請先加入有效的即時影像');
 if(!confirm('將持續公開「'+names[i]+'」的截圖至所有展演頁。請確認有權公開且畫面無私人資訊。'))return;
 slot.i=i;slot.onAir=true;slot.sent=0;slot.lastStamp=0;publish(slot);
};
$('unpublishShot').onclick=()=>{const i=+$('place').value;withdraw(i,slots[i])};


const slots=names.map(()=>null);
const localTime=t=>new Date(t+28800000).toISOString().slice(0,19).replace('T',' ');
let index=-1,since=0,pending=null,frames=[];
const valid=(slot,t)=>!!slot?.image&&(slot.stale||t-slot.at<(slot.ttl||60000))&&slot.at<=t&&(!slot.modified||t-slot.modified<60000)&&(!slot.track||slot.track.readyState==='live'&&(slot.stale||!slot.track.muted));
function label(){
 const t=Date.now(),enabled=s.config.deck??72;
 for(const v of remote.values())if(v.credit&&t-v.at>=(v.ttl||60000))gray(v);
 const all=slots.map((v,i)=>{const cloud=remote.get(i);if(cloud?.credit==='Muse · 接收'&&valid(cloud,t)&&(!v?.onAir||!valid(v,t)||v.stale||cloud.at>=v.at))return cloud;return v||cloud});
 const ready=all.map((x,i)=>valid(x,t)?i:-1).filter(i=>i>=0);
 const rotate=s.config.roads??1;
 const down=names.map((_,i)=>i).filter(i=>!ready.includes(i)&&![14,15].includes(i));
 function makeFrame(i,birth){
   const slot=all[i],place=slot.place||names[i];
   const credit=slot.public?(slot.credit||'展演快照'):slot.url?new URL(slot.url).hostname:'分頁截圖';
   return {i,preview:slot.kind==="preview",stream:!!slot.credit,stale:!!slot.stale,owner:slot,ttl:slot.ttl,image:slot.image,at:slot.at,modified:slot.modified,place,credit,birth};
 }
 // Replace a changing source in place so its slot and caption move together.
 for(let j=0;j<frames.length;j++){
   const f=frames[j];
   if(!f.down&&ready.includes(f.i)&&(f.at!==all[f.i].at||!valid(f,t)||f.owner!==all[f.i]||f.stale!==!!all[f.i].stale))
     frames[j]=makeFrame(f.i,f.birth);
 }
 frames=frames.filter(f=>enabled&&!paused&&t-f.birth<48000&&(f.down?down.includes(f.i):!!f.stale===!!f.owner.stale&&valid(f,t)&&all.includes(f.owner)&&valid(f.owner,t)));
 if(enabled&&!paused&&(!frames.length||t-since>=3000)){
   if(!ready.length||(rotate&&down.length&&liveCount>=Math.min(3,ready.length))){
     offlineIndex=rotate?(down.find(i=>i>offlineIndex)??down[0]):down[0];
     frames.unshift({down:true,i:offlineIndex,place:names[offlineIndex],birth:t});
     liveCount=0;
   }else{
     if(!ready.includes(index)||rotate)index=ready.find(i=>i>index)??ready[0];
     frames.unshift(makeFrame(index,t));
     liveCount++;
   }
   since=t;
 }
 // Fill the visible spans immediately instead of waiting for eight rotations.
 if(enabled&&!paused&&rotate&&ready.length&&frames.length<8){
   const used=new Set(frames.map(f=>f.i));
   for(const i of ready.slice().reverse()){
     if(frames.length>=8)break;
     if(!used.has(i))frames.push(makeFrame(i,t-1500-frames.length*3000));
   }
 }
 const msg=!enabled||paused?'橋面快照已關閉':frames[0].down?frames[0].place+' · 離線':frames[0].credit+' · '+frames[0].place+(frames[0].credit==='Muse · 接收'?(frames[0].stale?' · 非即時 · 最後接收 ':' '):frames[0].stale?' · 非即時 · 最後擷取 ':' · 擷取 ')+localTime(frames[0].at)+'（臺灣）';
 text('deckNote',msg);text('deckCredit',msg);
 text('roadStatus','澎湖影像 · '+ready.filter(i=>!all[i].stale&&all[i].kind!=='preview').length+' 處直播／分享 · '+ready.filter(i=>!all[i].stale&&all[i].kind==='preview').length+' 處更新預覽 · '+ready.filter(i=>all[i].stale).length+' 處灰階\n'+names.map((name,i)=>name+'　'+(all[i]?.stale&&!all[i]?.credit?'灰階 · 最後擷取 '+localTime(all[i].at):all[i]?.credit&&ready.includes(i)?(all[i].kind==='preview'?'YouTube 預覽 · ':'直播單幀 · ')+(all[i].stale?'灰階非即時 · '+(cloud[i]||'未更新')+' · 最後擷取 '+localTime(all[i].at):'雲端 '+localTime(all[i].at).slice(11)):ready.includes(i)?(all[i].public||all[i].onAir&&all[i].sent?'公開 ':'本機 ')+localTime(all[i].at).slice(11):'離線'+(slots[i]?.state?' · '+slots[i].state:cloud[i]?' · 雲端 '+cloud[i]:' · 未接入雲端'))).join('\n'));
}
function dispose(slot){
 if(!slot)return;
 if(slot.onAir)withdraw(slot.i,slot);
 slot.dead=true;slot.controller?.abort();slot.track?.stop();
 if(slot.video)slot.video.srcObject=null;
 slot.image=null;
}
function replace(i,slot){
 dispose(slots[i]);slots[i]=slot;
 if(slot){paused=false;slot.next=0;slot.state='等待第一張截圖'}
 label();
}
function frame(source,w,h){
 const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
 const c=canvas.getContext('2d'),k=Math.max(640/w,360/h);
 c.drawImage(source,(640-w*k)/2,(360-h*k)/2,w*k,h*k);
 return canvas;
}
const probe=document.createElement('canvas');probe.width=160;probe.height=90;
function update(slot,canvas,modified){
 const ctx=probe.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(canvas,0,0,160,90);
 const bytes=ctx.getImageData(0,0,160,90).data;
 if(!bytes.some((v,i)=>i%4!==3&&v>20))throw Error('黑畫面');
 if(slot.video){
   let hash=2166136261;
   for(const value of bytes)hash=Math.imul(hash^value,16777619);
   if(slot.hash===hash&&slot.image){
     if(Date.now()-slot.at>=60000)gray(slot);
     return;
   }
   slot.hash=hash;
 }
 slot.stale=false;slot.holdDue=0;
 slot.image=canvas;slot.modified=modified;slot.at=Date.now();slot.state='畫面已過期';if(slot.onAir)publish(slot);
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
     if(!r.ok)throw Error('讀取失敗');
     const data=await r.blob();
     if(!/^image\/(jpeg|png|webp)$/.test(data.type)||data.size>10000000)throw Error('圖片格式錯誤');
     const img=await createImageBitmap(data);
     try{if(!slot.dead)update(slot,frame(img,img.width,img.height))}finally{img.close()}
   }
 }catch(e){if(slot.image)gray(slot);slot.state=slot.video?'分頁無有效畫面':'快照無法讀取'}
 finally{clearTimeout(timer);slot.busy=false;label()}
}
function tick(){
 if(!offline&&!paused&&!polling&&!document.hidden&&daylight()&&(s.config.deck??72)&&Date.now()>=nextPoll)refreshShots();
 for(const slot of slots)if(slot?.onAir){
   if(slot.stale&&slot.sent&&!slot.upload){
     if(Date.now()>=(slot.holdDue||0)){
       slot.holdDue=Date.now()+15000;
       slot.upload=post('/api/camera/'+slot.i+'/hold/'+slot.sent,'')
         .then(()=>{if(slot.onAir&&slot.stale)text('publishStatus',names[slot.i]+' · 灰階 · 最後擷取 '+localTime(slot.sent))})
         .catch(()=>{slot.holdDue=Date.now()+5000})
         .finally(()=>slot.upload=null);
     }
     continue;
   }
   if(!valid(slot,Date.now())){if(slot.sent&&!slot.offlineSent){slot.offlineSent=true;post('/api/camera/'+slot.i+'/stop','').catch(()=>{});text('publishStatus',names[slot.i]+' 離線 · 等待恢復')}}else{slot.offlineSent=false;publish(slot)}
 }
 if((!document.hidden||slots.some(x=>x?.onAir))&&(s.config.deck??72)){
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
[3,1,6,9,0,2,10,5,13,8,7,11,12,4,14,15].forEach(i=>$('place').add(new Option(names[i],String(i))));
$('place').onchange=()=>{cancel();
 const link=links[+$('place').value];
 $('liveLink').hidden=!link;$('liveLink').href=link?'/live/'+$('place').value:'';
 $('cameraLink').hidden=!link;$('cameraLink').href=link||'';
 $('publishShot').disabled=$('unpublishShot').disabled=!link;
 $('feedUrl').value=slots[+$('place').value]?.url||''};
$('place').onchange();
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
   track.onmute=()=>{if(slot.image)gray(slot);slot.state='分頁暫停';label()};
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
function clearAll(){paused=true;cancel();slots.forEach((_,i)=>replace(i,null));$('feedUrl').value='';text('deckStatus','已停止所有來源並清除截圖')}
$('deckReset').onclick=clearAll;
$('deck').oninput=()=>text('deckOut',$('deck').value+'%');
// Ending screen sharing must not disable the public sources on navigation.
window.addEventListener('pagehide',()=>{
 cancel();slots.forEach((slot,i)=>{dispose(slot);slots[i]=null});
 frames=[];
});
function startPublicSources(){
 label();
}
startPublicSources();
window.addEventListener('pageshow',startPublicSources);
document.addEventListener('visibilitychange',tick);setInterval(tick,500);
const ns='http://www.w3.org/2000/svg';
function mount(paths,previewFrames=null,level=8){
 const first=paths.findIndex(p=>p.getAttribute('fill')==='#7e7e65');
 if(first<0)throw Error('找不到橋面');
 const node=document.createElementNS(ns,'foreignObject');
 node.setAttribute('width',1200);node.setAttribute('height',675);
 const canvas=document.createElement('canvas');
 canvas.width=1200;canvas.height=675;node.append(canvas);
 paths[first].before(node);
 for(const [i,p] of paths.entries()){
   if((i>=first&&p.getAttribute('fill')!=='url(#paper)')||
      ['#8d9c85','#5f8177','#d3b68d'].includes(p.getAttribute('fill')))p.style.display='none';
 }
 const paint=window.bridge3D.renderer(canvas);
 label();
 return (ms=performance.now(),weather=window.motionData||{})=>{
   const t=Date.now(),alpha=previewFrames?1:(s.config.deck??72)/100;
   const row=previewFrames||frames.filter(f=>f.down||!!f.stale===!!f.owner.stale&&valid(f,t)&&valid(f.owner,t));
   const model=paint(ms,level,row,alpha,weather);
   if(!previewFrames)window.bridge3D.active=model;
 };
}
// Separate, explicitly labeled motion proof. No sample frame enters the exhibition queue.
$('showMotion').onclick=async()=>{
 const dialog=$('motionProof'),host=$('motionScene');
 dialog.showModal();host.textContent='載入中…';
 try{
   const res=await fetch('/assets/bridge-08.svg');
   if(!res.ok)throw Error();
   const svg=document.importNode(new DOMParser().parseFromString(await res.text(),'image/svg+xml').documentElement,true);
   if(!dialog.open)return;
   const row=[],paint=mount([...svg.children],row);
   svg.style.cssText='display:block;width:100%;height:auto';host.replaceChildren(svg);
   const insert=birth=>{
     const id=(serial++%5)+1;
     const image=document.createElement('canvas');image.width=640;image.height=360;
     const c=image.getContext('2d');
     c.fillStyle=['#12666b','#b24b2e','#40528b','#885078','#936618'][id-1];c.fillRect(0,0,640,360);
     c.strokeStyle='#ffffff45';c.lineWidth=2;
     for(let i=0;i<640;i+=40)c.strokeRect(i,0,40,360);
     c.fillStyle='white';c.font='bold 130px system-ui';c.fillText('0'+id,32,150);
     c.font='bold 42px system-ui';c.fillText('測試格',425,128);
     const owner={image,at:birth};
     row.unshift({owner,image,at:birth,birth,place:'測試格 '+id});row.length=Math.min(16,row.length);
   };
   let serial=0,last=Date.now()-1500;
   for(let j=7;j>=0;j--)insert(last-j*3000);
   function loop(){
     if(!dialog.open||!svg.isConnected)return;
     const t=Date.now();
     if(t-last>=3000){last=t;insert(t)}
     paint();requestAnimationFrame(loop);
   }
   loop();
 }catch{host.textContent='無法載入橋面測試。'}
};
$('hideMotion').onclick=()=>$('motionProof').close();
window.deckLayer={mount,label};
})();

