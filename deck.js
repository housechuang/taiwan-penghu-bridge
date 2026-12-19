(()=>{
const urls=["https://upload.wikimedia.org/wikipedia/commons/3/38/Magong_Airport_IMG_1236_%282947408494%29.jpg","https://upload.wikimedia.org/wikipedia/commons/3/3c/%E9%A6%AC%E5%85%AC%E6%B8%AF_%286%29%E5%8D%97%E6%B5%B7%E9%81%8A%E5%AE%A2%E4%B8%AD%E5%BF%83.jpg","https://upload.wikimedia.org/wikipedia/commons/5/54/%E4%B8%83%E7%BE%8E%E9%84%89%E5%8D%97%E6%BB%AC%E6%B8%AF.jpg","https://upload.wikimedia.org/wikipedia/commons/2/23/%E5%A5%8E%E5%A3%81%E5%B1%B1%E8%B8%8F%E6%B5%AA_02.jpg","https://upload.wikimedia.org/wikipedia/commons/2/2d/Penghu_Guanyin_Temple_with_Xiying_Rainbow_Bridge_and_sunset.jpg"];
const places=[
 ['澎湖機場','2008/10/08 15:32','Jimmy Yao','2.0'],
 ['南海遊客中心碼頭','2020/03/27 14:40:47','舟集 Toadboat','4.0'],
 ['七美南滬港','2020/04/02（時分未註）','許玉河（隘門國小）','4.0'],
 ['奎壁山摩西分海','2009/08/28 11:39:49','舟集 Boattoad','4.0'],
 ['馬公觀音亭海灣','2019/09/14 18:01:43','Jgfhhgf942zo','4.0']
];
let index=0,archive=[],custom=[],jobs=[],caption;
const current=i=>custom[i]||archive[i];
const now=()=>new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' ');
function link(title,url){
 const a=document.createElement('a');a.href=url;a.textContent=title;a.target='_blank';a.rel='noopener';$('rights').append(' ',a);
}
function label(){
 const item=current(index),enabled=s.config.deck??72;
 const [place,date,author,license]=places[index];
 const credits=!enabled?'':!item?'澎湖影像載入中':item.info||author+' · CC BY-SA '+license+' · 橫幅裁切改作';
 text('deckCredit',credits);text('deckNote',credits);
 text('roadStatus','歷史照片已載入 '+archive.filter(Boolean).length+'/5，已替換 '+custom.filter(Boolean).length+' 景。');
 $('rights').replaceChildren();
 if(enabled&&item&&!item.info){
   link('原作','https://commons.wikimedia.org/wiki/File:'+urls[index].split('/').pop());
   link('授權','https://creativecommons.org/licenses/by-sa/'+license+'/');
 }
 if(caption){
   caption.style.display=enabled&&item?'':'none';
   caption.firstChild.textContent=String(index+1).padStart(2,'0')+'  /  05　'+place;
   caption.lastChild.textContent=item?.stamp||'歷史照片　拍攝 '+date;
 }
}
function choose(i){
 if(i!==index)current(index)?.el.pause?.();
 index=i;current(i)?.el.play?.().catch(()=>{});label();
}
function advance(){
 if(!(s.config.roads??1)&&current(index))return;
 for(let i=1;i<=5;i++){const k=(index+i)%5;if(current(k))return choose(k)}
}
setInterval(advance,12000);
async function picture(src){
 const img=new Image();img.referrerPolicy='no-referrer';
 await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{img.removeAttribute('src');reject()},18000);
   img.onload=()=>{clearTimeout(timer);resolve()};img.onerror=()=>{clearTimeout(timer);reject()};img.src=src;
 });
 return img;
}
places.forEach(async ([name],i)=>{
 $('place').add(new Option(name,String(i)));
 const url=urls[i],thumb=url.replace('commons/','commons/thumb/')+'/1280px-'+url.split('/').pop();
 for(const src of (i===4?[thumb,url]:[url,thumb])){
   try{
     archive[i]={el:await picture(src)};
     if(!current(index)||(!custom.some(Boolean)&&!i))choose(i);else label();
     return;
   }catch{}
 }
 if(!archive.some(Boolean))text('deckNote','照片暫時無法讀取');
});
function dispose(i){
 const el=custom[i]?.el;
 if(el){el.pause?.();if(el.src.startsWith('blob:'))URL.revokeObjectURL(el.src);el.removeAttribute('src')}
 custom[i]=null;
}
async function capture(i,job,initial){
 if(job.busy)return;
 job.busy=true;
 try{
   const target=new URL(job.url);target.searchParams.set("_bridge",Date.now());
   const img=await picture(target.href);
   if(jobs[i]!==job)return;
   const el=document.createElement('canvas');el.width=1280;el.height=Math.max(1,Math.round(1280*img.naturalHeight/img.naturalWidth));
   el.getContext('2d').drawImage(img,0,0,el.width,el.height);
   img.removeAttribute('src');dispose(i);
   custom[i]={el,stamp:'快照　截取 '+now()+'（臺灣）',info:job.credit};
   if(initial)choose(i);else label();
   text('deckStatus',places[i][0]+' 已擷取。');
 }catch{
   if(jobs[i]===job){if(!initial)dispose(i);else jobs[i]=null;label();text('deckStatus',places[i][0]+' 無法取得快照，請檢查網址。')}
 }finally{job.busy=false}
}
$('addFeed').onclick=()=>{
 try{
   const url=new URL($('feedUrl').value),i=+$('place').value;
   if(url.protocol!=='https:'||url.username||url.password)throw Error();
   jobs[i]={url:url.href,credit:$('feedName').value.trim()||url.hostname};
   capture(i,jobs[i],true);
 }catch{text('deckStatus','請輸入有效的 HTTPS 影像網址。')}
};
setInterval(()=>jobs.forEach((job,i)=>{if(job&&!document.hidden)capture(i,job,false)}),60000);
$('deckFile').onchange=async e=>{
 const start=+$('place').value,files=[...e.target.files].slice(0,5);
 for(const [k,file] of files.entries()){
   const i=(start+k)%5,url=URL.createObjectURL(file),video=file.type.startsWith('video/');
   try{
     let el;
     if(video){el=document.createElement('video');el.muted=true;el.loop=true;el.playsInline=true;el.src=url;await el.play();el.pause()}
     else el=await picture(url);
     jobs[i]=null;dispose(i);custom[i]={el,stamp:'本機素材　載入 '+now()+'（臺灣）',info:$('feedName').value.trim()||'本機試映'};
     if(k===0)choose(i);
   }catch{URL.revokeObjectURL(url);text('deckStatus','檔案無法讀取')}
 }
 label();e.target.value='';
};
$('deckReset').onclick=()=>{jobs=[];places.forEach((_,i)=>dispose(i));choose(0);if(!current(0))advance();text('deckStatus','已恢復五景照片')};
$('deck').oninput=()=>text('deckOut',$('deck').value+'%');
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
 const pieces=parts.map(p=>{
   const node=layer(),canvas=document.createElement('canvas');canvas.width=1200;canvas.height=675;
   node.append(canvas);p.after(node);return [p,canvas.getContext('2d'),node];
 });
 const node=layer();caption=document.createElement('div');caption.style.cssText='position:absolute;bottom:19px;left:21px;color:#fff;background:#0b2229d9;padding:11px 19px;border-left:4px solid #f8ca78;font:17px/1.5 system-ui;letter-spacing:.6px';
 caption.innerHTML='<div style="font-size:24px;font-weight:600"></div><div style="color:#f7dfb0"></div>';
 node.append(caption);paths[0].parentNode.append(node);label();
 const tile=document.createElement('canvas');tile.width=1200;tile.height=675;
 const tc=tile.getContext('2d');let last;
 return ()=>{
   const alpha=(s.config.deck??72)/100,el=current(index)?.el;
   for(const [,,node] of pieces)node.style.opacity=el?alpha:0;
   if(!alpha||!el)return;
   if(last!==el||el.videoWidth){
     const w=el.videoWidth||el.naturalWidth||el.width,h=el.videoHeight||el.naturalHeight||el.height;
     if(!w||!h)return;
     const scale=Math.max(720/w,510/h),x=(720-w*scale)/2,y=420-h*scale/2;
     tc.clearRect(0,0,1200,675);tc.drawImage(el,x,y,w*scale,h*scale);
     tc.save();tc.translate(1440,0);tc.scale(-1,1);tc.drawImage(el,x,y,w*scale,h*scale);tc.restore();
     const g=tc.createLinearGradient(460,0,1030,0);g.addColorStop(0,'#0000');g.addColorStop(1,'#000');
     tc.globalCompositeOperation='destination-out';tc.fillStyle=g;tc.fillRect(0,0,1200,675);tc.globalCompositeOperation='source-over';last=el;
   }
   for(const [p,c] of pieces){
     c.clearRect(0,0,1200,675);c.save();c.clip(new Path2D(p.getAttribute('d')));c.drawImage(tile,0,0);c.restore();
   }
 };
}
window.deckLayer={mount,label};
})();
