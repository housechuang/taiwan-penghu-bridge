(()=>{
const names=['澎湖機場候補櫃檯','南海遊客中心碼頭','七美南滬港','奎壁山摩西分海','觀音亭親水遊憩區','菓葉觀日樓','隘門沙灘','澎湖青灣','內垵遊憩區','澎湖跨海大橋','東嶼坪嶼','林投1號排水出海口'];
const county='https://tw.live/county/penghucounty/';
const links=[county,county,county,'https://www.youtube.com/watch?v=qH3ov5Wez8c',county,
 'https://www.taiwan.net.tw/m1.aspx?sNo=0042331&keystring=10016','https://tw.live/travel/penghu/','https://tw.live/namr/',county,'https://tw.live/nsa/penghu/',county,'https://www.twipcam.com/cam/wra-001002'];
const remote=new Map();
let cloud={},cloudCheck=0;
let nextPoll=0,polling=false,offlineIndex=-1,liveCount=0,paused=false;
async function refreshShots(){
 polling=true;nextPoll=Date.now()+3000;
 try{
   const res=await fetch('/api/cameras',{cache:'no-store',signal:AbortSignal.timeout(4500)});
   const list=await res.json();
   if(Date.now()>=cloudCheck){
     cloudCheck=Date.now()+10000;
     fetch('/api/cloud-status',{cache:'no-store',signal:AbortSignal.timeout(4000)}).then(r=>r.json()).then(v=>cloud=v).catch(()=>{});
   }
   for(const i of remote.keys())if(!list.some(r=>r.i===i))remote.delete(i);
   await Promise.allSettled(list.map(async({i,at,credit})=>{
     if(remote.get(i)?.at===at||slots[i])return;
     const r=await fetch('/camera/'+i+'/'+at+'.jpg',{cache:'no-store',signal:AbortSignal.timeout(4500)});
     if(!r.ok)return;
     const img=await createImageBitmap(await r.blob());
     try{
       const source=remote.get(i)||{public:true};
       source.credit=credit;source.image=frame(img,img.width,img.height);source.at=at;remote.set(i,source);
     }finally{img.close()}
   }));
 }catch{remote.clear()}finally{polling=false;label()}
}
function publish(slot){
 if(!slot.onAir||slot.upload||!valid(slot,Date.now())||slot.sent===slot.at||slot.modified&&slot.lastStamp===slot.modified)return;
 const at=slot.at,i=slot.i,stamp=slot.modified||at;
 slot.upload=(async()=>{
   const blob=await new Promise(resolve=>slot.image.toBlob(resolve,'image/jpeg',.84));
   if(!slot.onAir||slot.dead||!blob||!valid(slot,Date.now()))return;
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
 if(!(i in cloud))return text('publishStatus','此地點尚未接入雲端');
 try{
   await post('/api/cloud/'+i+'/'+action,'');
   cloudCheck=0;nextPoll=0;
   text('publishStatus',names[i]+(action==='start'?' 已恢復雲端擷取':' 已暫停雲端擷取'));
 }catch(e){text('publishStatus',e.message)}
};
$('publishShot').onclick=()=>{
 const i=+$('place').value,slot=slots[i];
 if(!valid(slot,Date.now()))return text('publishStatus','離線 · 請先加入有效的即時影像');
 if(!confirm('將持續公開「'+names[i]+'」的截圖至所有展演頁。請確認有權公開且畫面無私人資訊。'))return;
 slot.i=i;slot.onAir=true;slot.sent=0;slot.lastStamp=0;publish(slot);
};
$('unpublishShot').onclick=()=>{const i=+$('place').value;withdraw(i,slots[i])};

const extras=new Map();
const slots=names.map(()=>null);
const localTime=t=>new Date(t+28800000).toISOString().slice(0,19).replace('T',' ');
let index=-1,since=0,pending=null,frames=[];
const valid=(slot,t)=>!!slot?.image&&t-slot.at<60000&&slot.at<=t&&(!slot.modified||t-slot.modified<60000)&&(!slot.track||slot.track.readyState==='live'&&!slot.track.muted);
function label(){
 const t=Date.now(),enabled=s.config.deck??72;
 const all=slots.map((v,i)=>v||remote.get(i)).concat($('roadExtras').checked?[...extras.values()]:[]);
 const ready=all.map((x,i)=>valid(x,t)?i:-1).filter(i=>i>=0);
 const rotate=s.config.roads??1;
 const down=names.map((_,i)=>i).filter(i=>!ready.includes(i));
 frames=frames.filter(f=>enabled&&!paused&&t-f.birth<48000&&(f.down?down.includes(f.i):valid(f,t)&&all.includes(f.owner)&&valid(f.owner,t)));
 if(enabled&&!paused&&(!frames.length||t-since>=3000)){
   if(!ready.length||(rotate&&down.length&&liveCount>=3)){
     offlineIndex=rotate?(down.find(i=>i>offlineIndex)??down[0]):down[0];
     frames.unshift({down:true,i:offlineIndex,place:names[offlineIndex],birth:t});
     liveCount=0;
   }else{
     if(!ready.includes(index)||rotate)index=ready.find(i=>i>index)??ready[0];
     const slot=all[index],place=slot.place||names[index];
     const credit=slot.public?(slot.credit||'展演快照'):slot.road?(slot.city?'臺南市政府':'高速公路局')+' · '+slot.road:slot.url?new URL(slot.url).hostname:'分頁截圖';
     frames.unshift({preview:!!slot.credit,owner:slot,image:slot.image,at:slot.at,modified:slot.modified,place,credit,birth:t});
     liveCount++;
   }
   since=t;
 }
 const msg=!enabled||paused?'橋面快照已關閉':frames[0].down?frames[0].place+' · 離線':frames[0].credit+' · '+frames[0].place+' · 截取 '+localTime(frames[0].at)+'（臺灣）';
 text('deckNote',msg);text('deckCredit',msg);
 text('roadStatus','臺灣端有效路況快照 '+[...extras.values()].filter(x=>valid(x,t)).length+' 處\n'+names.map((name,i)=>name+'　'+(all[i]?.credit&&ready.includes(i)?'雲端 '+localTime(all[i].at).slice(11):ready.includes(i)?(all[i].public||all[i].onAir&&all[i].sent?'公開 ':'本機 ')+localTime(all[i].at).slice(11):'離線'+(slots[i]?.state?' · '+slots[i].state:cloud[i]?' · 雲端 '+cloud[i]:' · 未接入雲端'))).join('\n'));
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
       const slot=extras.get(row.i)||{place:row.place,road:row.name,city:row.i>=10};
       slot.place=row.place;slot.road=row.name;
       update(slot,frame(img,img.width,img.height),row.time*1000);slot.at=row.time*1000;
       extras.set(row.i,slot);
     }finally{img.close()}
   }));
 }catch{}finally{busy=false;label()}
}
$('roadExtras').onchange=()=>{extras.clear();nextRoad=0;label()};
function tick(){
 if(!offline&&!paused&&!polling&&!document.hidden&&Date.now()>=nextPoll)refreshShots();
 for(const slot of slots)if(slot?.onAir){
   if(!valid(slot,Date.now())){if(slot.sent&&!slot.offlineSent){slot.offlineSent=true;post('/api/camera/'+slot.i+'/stop','').catch(()=>{});text('publishStatus',names[slot.i]+' 離線 · 等待恢復')}}else{slot.offlineSent=false;publish(slot)}
 }
 if((!document.hidden||slots.some(x=>x?.onAir))&&(s.config.deck??72)){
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
$('place').onchange=()=>{cancel();
 const link=links[+$('place').value];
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
function clearAll(){paused=true;$('roadExtras').checked=false;extras.clear();cancel();slots.forEach((_,i)=>replace(i,null));$('feedUrl').value='';text('deckStatus','已停止所有來源並清除截圖')}
$('deckReset').onclick=clearAll;
$('deck').oninput=()=>text('deckOut',$('deck').value+'%');
// Ending screen sharing must not disable the public sources on navigation.
window.addEventListener('pagehide',()=>{
 cancel();slots.forEach((slot,i)=>{dispose(slot);slots[i]=null});
 extras.clear();frames=[];
});
function startPublicSources(){
 $('roadExtras').checked=true;
 nextRoad=0;nextLocal=0;label();
}
startPublicSources();
window.addEventListener('pageshow',startPublicSources);
document.addEventListener('visibilitychange',tick);setInterval(tick,500);
const ns='http://www.w3.org/2000/svg';
function layer(){
 const node=document.createElementNS(ns,'foreignObject');node.setAttribute('width',1200);node.setAttribute('height',675);return node;
}
function mount(paths,previewFrames=null){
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

 const pieces=parts.map(p=>{
   const node=layer(),canvas=document.createElement('canvas');canvas.width=1200;canvas.height=675;
   node.append(canvas);p.after(node);return [p,canvas.getContext('2d'),node];
 });
 // Stable perspective stations derived once from the boundaries of each bridge section.
 const plan=pieces.map(([p])=>boundaries(p)).sort((a,b)=>a.start-b.start);
 const stations=[];
 for(const section of plan){
   let left=section.start+5;
   while(left<section.end-9){
     let lo=0,hi=Math.min(420,section.end-left);
     for(let i=0;i<10;i++){
       const w=(lo+hi)/2;
       if(fits(section,left,w))lo=w;else hi=w;
     }
     const width=lo*.94;
     if(width<9){left+=10;continue}
     stations.push({x:left+width/2,w:width});
     left+=width+Math.max(3,width*.045);
   }
 }
 const last=stations.at(-1);
 if(last)stations.push({x:plan.at(-1).end,w:1});
 label();
 return ()=>{
   const t=Date.now(),alpha=previewFrames?1:(s.config.deck??72)/100;
   const row=previewFrames||frames;
   for(const [p,c,node] of pieces){
     const show=alpha&&row.length;
     node.style.opacity=show?1:0;
     if(!show)continue;
     c.clearRect(0,0,1200,675);c.save();c.clip(new Path2D(p.getAttribute('d')));
     const path=boundaries(p);
     for(const f of row){
       if(!f.down&&(!valid(f,t)||!valid(f.owner,t)))continue;
       const age=(t-f.birth)/3000;
       if(age<0||age>=stations.length-1)continue;
       const n=Math.floor(age),phase=age-n;
       // Move the entire row together as the next frame slides in from the left.
       const smooth=x=>x*x*(3-2*x);
       const move=smooth(Math.min(1,phase/.32));
       const a=stations[Math.max(0,n-1)],b=stations[n];
       const startX=n?a.x:-b.w/2;
       let x=startX+(b.x-startX)*move,w=a.w+(b.w-a.w)*move;
       if(x+w/2<path.start||x-w/2>path.end)continue;
       if(n>0&&x<path.start||x>path.end)continue;
       if(n===0&&path.start>5)continue;
       const near=Math.max(path.start,Math.min(path.end,n?x:b.x));
       const left=Math.max(path.start,near-w/2),right=Math.min(path.end,near+w/2);
       const [upper,lower]=limits(path,left,right);
       const h=w*9/16,y=(upper+lower-h)/2;
       const fade=Math.min(1,Math.max(0,(stations.length-1-age)*1.8));
       drawCard(c,f,x-w/2,y,w,h,alpha*fade,t);
     }
     c.restore();
   }
 };
}
function boundaries(p){
 const pts=Array.from(p.getAttribute('d').matchAll(/(-?[\d.]+),(-?[\d.]+)/g),m=>[+m[1],+m[2]]);
 const mid=pts.length/2,top=pts.slice(0,mid),bottom=pts.slice(mid).reverse();
 // End caps join the two rails even where the bridge is broken.
 return {top:[...top,bottom.at(-1)],bottom:[top[0],...bottom],start:Math.max(0,top[0][0]),end:bottom.at(-1)[0]};
}
function heightAt(rail,x){
 for(let i=1;i<rail.length;i++){
   const [l,a]=rail[i-1],[r,b]=rail[i];
   if(x<=r)return a+(b-a)*Math.max(0,(x-l)/Math.max(.001,r-l));
 }
 return rail.at(-1)[1];
}
function limits(path,x,r){
 let top=0,low=675;
 for(let i=0;i<=5;i++){
   const pos=x+(r-x)*i/5;
   top=Math.max(top,heightAt(path.top,pos));low=Math.min(low,heightAt(path.bottom,pos));
 }
 return [top,low];
}
function fits(path,x,w){
 const [a,b]=limits(path,x,x+w);
 return b-a>=w*9/16+3;
}
function drawCard(c,f,x,y,w,h,opacity,t){
 c.save();c.translate(x,y);c.globalAlpha=opacity;
 c.fillStyle='#102f36';c.fillRect(0,0,w,h);
 if(f.down){
   c.fillStyle='#143642';c.fillRect(0,0,w,h);
   c.fillStyle='#b1c1bd';c.textAlign='center';c.textBaseline='middle';
   c.font='500 '+w*.074+'px system-ui';c.fillText(f.place,w*.5,h*.32,w*.9);
   c.fillStyle='#ffce92';c.font='600 '+w*.115+'px system-ui';c.fillText('離線',w*.5,h*.68);
   c.restore();return;
 }
 c.drawImage(f.image,0,0,w,h);
 c.strokeStyle='#fff4da';c.lineWidth=Math.min(2,w*.013);c.strokeRect(0,0,w,h);
 const age=t-f.birth;
 const fade=Math.max(0,Math.min(1,(age-450)/550,(w-45)/50));
 if(fade>0){
   const size=Math.min(21,w*.077),band=size*2.9;
   const top=h-band-h*.04+Math.sin(age/640)*size*.11+(1-fade)*size*.3;
   c.globalAlpha=fade*.88;c.fillStyle='#092631';c.fillRect(w*.035,top,w*.93,band);
   c.fillStyle='#ffcb70';c.fillRect(w*.035,top,w*.012,band);
   c.globalAlpha=fade;c.textBaseline='middle';c.fillStyle='#fffff5';c.font='600 '+size+'px system-ui';
   c.fillText(f.place,w*.075,top+size*.85,w*.855);
   c.font='500 '+size*.74+'px system-ui';c.fillStyle='#ffe0a1';
   c.fillText((f.preview?'直播預覽 ':'截取 ')+localTime(f.at),w*.075,top+size*2.05,w*.86);
 }
 c.restore();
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
