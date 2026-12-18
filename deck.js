(()=>{
const original='https://upload.wikimedia.org/wikipedia/commons/2/25/Kaohsiung_Airport_Waiting_Area.jpg';
const photo=new Image();
let media=photo,uri='',ready=false;
const credit='高雄小港機場等候區 · 2008 · Alec @ Taiwan · CC BY 2.0 · 透視改作';
function label(){
 const msg=!(s.config.deck??72)?'':media===photo?(ready?credit:'候機室照片載入中'):'候機室 · 本機試映';
 text('deckCredit',msg);text('deckNote',msg);
}
photo.onload=()=>{ready=true;label()};
photo.onerror=()=>{if(media===photo){text('deckNote','照片無法載入，可在後台選取本機素材');text('deckCredit','')}};
photo.src=original;
$('deckFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 const video=file.type.startsWith('video/');
 const el=video?document.createElement('video'):new Image();
 const url=URL.createObjectURL(file);
 try{
   if(video){el.muted=true;el.loop=true;el.playsInline=true}
   el.src=url;
   if(video)await el.play();else await el.decode();
   media.pause?.();if(uri)URL.revokeObjectURL(uri);uri=url;media=el;label();render();
   text('deckStatus','已載入 '+file.name+'，請回展演畫面。');
 }catch{URL.revokeObjectURL(url);text('deckStatus','無法播放，請選擇其他檔案。')}
};
$('deckReset').onclick=()=>{media.pause?.();if(uri)URL.revokeObjectURL(uri);uri='';media=photo;$('deckFile').value='';text('deckStatus','已恢復預設照片');label();render()};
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
   if(media!==previous||media!==photo){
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
window.deckLayer={mount,label};
})();
