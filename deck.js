(()=>{
const original='https://upload.wikimedia.org/wikipedia/commons/2/25/Kaohsiung_Airport_Waiting_Area.jpg';
const photo=new Image();
let media=photo,uri='',ready=false;
const credit='高雄小港機場等候區 · 2008 · Alec @ Taiwan · CC BY 2.0 · 透視改作';
let localSet=[],roads=[],index=0;
function label(){
 const msg=!(s.config.deck??72)?'':media===photo?(ready?credit:'候機室照片載入中'):media.caption;
 text('deckCredit',msg);text('deckNote',msg);
}
photo.onload=()=>{ready=true;label()};
photo.src=original;
function choose(next){
 if(media!==next){media.pause?.();media=next;if(media.play)media.play().catch(()=>{})}
 label();
}
const airport=[['20100','國道2號 1K 大園交流道'],['20190','國道2號 1K+904'],['92010','國道2甲 1K+018']];
let direct=[],attempt=0;
async function browserFrames(){
 if(localSet.length||!(s.config.roads??1)||document.hidden||Date.now()<attempt)return;
 attempt=Date.now()+90000;
 const result=await Promise.allSettled(airport.map(async ([id,name])=>{
   const image=new Image();
   await new Promise((resolve,reject)=>{
     const deadline=setTimeout(()=>{image.removeAttribute('src');reject()},12000);
     image.onload=()=>{clearTimeout(deadline);resolve()};image.onerror=()=>{clearTimeout(deadline);reject()};
     image.src='https://cctvn.freeway.gov.tw/abs2mjpg/jpg?camera='+id+'&t='+Date.now();
   });
   image.time=Date.now()/1000;image.id=id;image.caption='高速公路局 · '+name+' · 快照擷取 '+new Date().toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})+' · 透視改作';
   return image;
 }));
 direct=result.filter(x=>x.status==='fulfilled').map(x=>x.value);
}
function advance(){
 const available=localSet.length?localSet:[photo,...((s.config.roads??1)?roads.filter(x=>Date.now()/1000-x.time<360):[])];
 index=(index+1)%available.length;choose(available[index]);
}
setInterval(advance,20000);
async function cameras(list){
 const loaded=await Promise.allSettled(list.map(async info=>{
   const old=roads.find(x=>x.id===String(info.id)&&x.time===info.time);if(old)return old;
   const img=new Image();img.src='/road/'+info.id+'.jpg?t='+info.time;
   img.id=String(info.id);img.time=info.time;
   img.caption='高速公路局 · '+info.name+' · 快照擷取 '+new Date((info.time+28800)*1000).toISOString().slice(11,19)+' · 透視改作';
   await img.decode();return img;
 }));
 if(!list.length)await browserFrames();
 roads=loaded.filter(r=>r.status==='fulfilled').map(r=>r.value);
 if(!roads.length)roads=direct.filter(img=>Date.now()/1000-img.time<360);
 text('roadStatus','目前可輪播 '+roads.length+' 支路況鏡頭。'+roads.map(i=>i.caption.split(' · 快照')[0]).join('、'));
 if(!localSet.length&&media!==photo)choose((s.config.roads??1)&&roads.find(i=>i.id===media.id)||photo);
}
$('addFeed').onclick=async()=>{
 try{
  const url=new URL($('feedUrl').value);
  if(url.protocol!=='https:'||url.username||url.password)throw Error();
  const video=/[.]mp4$|[.]webm$/i.test(url.pathname);
  const el=video?document.createElement('video'):new Image();
  if(video){el.muted=true;el.loop=true;el.playsInline=true;el.src=url.href;await el.play();el.pause()}
  else{
   await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>{el.removeAttribute('src');reject()},15000);
    el.onload=()=>{clearTimeout(timeout);resolve()};el.onerror=()=>{clearTimeout(timeout);reject()};
    el.referrerPolicy='no-referrer';el.src=url.href;
   });
  }
  el.caption='本機來源 · '+($('feedName').value.trim()||url.hostname);
  localSet.push(el);index=localSet.length-1;choose(el);render();
  $('feedUrl').value='';$('feedName').value='';text('deckStatus','已加入輪播，共 '+localSet.length+' 個本機來源。');
 }catch{text('deckStatus','讀取失敗，請確認 HTTPS 網址直接提供影像，並允許外站顯示。')}
};
function clear(){
 for(const x of localSet){x.pause?.();if(x.src.startsWith("blob:"))URL.revokeObjectURL(x.src);x.removeAttribute("src")}
 localSet=[];index=0;choose(photo);
}
$('deckFile').onchange=async e=>{
 const files=[...e.target.files];if(!files.length)return;
 clear();
 for(const file of files){
   const video=file.type.startsWith('video/');
   const el=video?document.createElement('video'):new Image();
   const url=URL.createObjectURL(file);
   try{
     if(video){el.muted=true;el.loop=true;el.playsInline=true;el.src=url;await el.play();el.pause()}
     else {el.src=url;await el.decode()}
     el.caption='橋面 · 本機試映 '+(localSet.length+1);localSet.push(el);
   }catch{URL.revokeObjectURL(url)}
 }
 choose(localSet[0]||photo);render();text('deckStatus','載入 '+localSet.length+' / '+files.length+' 個檔案，請回展演畫面。');
};
$('deckReset').onclick=()=>{clear();$('deckFile').value='';text('deckStatus','已恢復預設來源');render()};
$('deck').oninput=()=>text('deckOut',$('deck').value+'%');
function mount(paths){
 label();
 const pieces=paths.filter(p=>['#b6a891','#e1cba3'].includes(p.getAttribute('fill'))).map(p=>{
   const layer=document.createElementNS('http://www.w3.org/2000/svg','foreignObject');
   layer.setAttribute('width',1200);layer.setAttribute('height',675);
   const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=675;
   layer.append(canvas);p.after(layer);
   return [p,canvas.getContext('2d'),layer];
 });
 const tile=document.createElement('canvas');tile.width=900;tile.height=450;
 const tc=tile.getContext('2d');let previous=null;
 return ()=>{
   const alpha=(s.config.deck??72)/100;
   for(const [,,layer] of pieces)layer.style.opacity=alpha;
   if(!alpha||(!ready&&media===photo))return;
   const w=media.videoWidth||media.naturalWidth,h=media.videoHeight||media.naturalHeight;
   if(!w||!h)return;
   if(media!==previous||media.videoWidth||localSet.includes(media)){
     tc.drawImage(media,0,0,w,h,0,0,900,450);previous=media;
   }
   for(const [p,c] of pieces){
     const d=p.getAttribute('d'),points=Array.from(d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g),m=>[+m[1],+m[2]]);
     const n=points.length/2-1;
     c.clearRect(0,0,1200,675);c.save();c.clip(new Path2D(d));
     // Map parallel slices to the deck's deformed edges. Repeat at increasing distance.
     const step=pieces.length>1?1:3;
     for(let i=0;i<n;i++){
       const a=points[i],b=points[2*n+1-i],a1=points[i+1],b1=points[2*n-i];
       const count=Math.ceil(Math.max(Math.hypot(a1[0]-a[0],a1[1]-a[1]),Math.hypot(b1[0]-b[0],b1[1]-b[1]))/step);
       for(let j=0;j<count;j++){
         const t=j/count,x=a[0]+(a1[0]-a[0])*t,y=a[1]+(a1[1]-a[1])*t;
         const dx=b[0]+(b1[0]-b[0])*t-x,dy=b[1]+(b1[1]-b[1])*t-y;
         const u=(i+t)/n,offset=pieces.length>1?u:((u-.09)*2.8+1)%1;
         c.setTransform((a1[0]-a[0])/count,(a1[1]-a[1])/count,dx/450,dy/450,x,y);
         c.drawImage(tile,Math.min(896,offset*900),0,4,450,0,0,1.8,450);
       }
     }
     c.restore();
   }
 };
}
window.deckLayer={mount,label,cameras};
})();
