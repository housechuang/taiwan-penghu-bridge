(()=>{
const places=[
 ['澎湖機場候補櫃檯','zuJ3BwVA_9U','澎湖航空站'],
 ['南海遊客中心碼頭','EhS2ixdDXSY','澎湖國家風景區管理處'],
 ['七美南滬港','CAZ-CbzrIs0','澎湖國家風景區管理處'],
 ['奎壁山摩西分海','YNCc2Xb3Ahk','澎湖國家風景區管理處'],
 ['馬公觀音亭海灣','AFhDLutdwAc','國家海洋研究院']
];
const box=$('liveBox'),normal=places.map(p=>p[1]),status=places.map(()=> '待連線');
const clock=()=>new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' ');
let index=0,session=null,caption,root,retry=0,apiTime=0;
const active=()=>root?.isConnected&&!!(s.config.deck??72)&&!document.hidden&&!$('exhibit').classList.contains('hidden');
function label(){
 const live=session?.live,enabled=s.config.deck??72;
 const [name,id,source]=places[index];
 const detail=live?(session.stamp?'來源更新　'+new Date(session.stamp+28800000).toISOString().slice(0,19).replace('T',' ')+' 臺灣':'直播中　臺灣時間 '+clock()):status[index];
 if(caption){
   caption.style.display=enabled?'':'none';
   caption.firstChild.textContent=String(index+1).padStart(2,'0')+'  /  05　'+name;
   caption.lastChild.textContent=detail;
 }
 box.style.opacity=live?Math.min(1,enabled/85):0;
 box.style.pointerEvents=live?'auto':'none';
 const direct=id.startsWith('https://');
 const credit=enabled?(direct?new URL(id).hostname+' · ':source+' · YouTube · ')+(live?'直播可能有延遲':detail):'橋面直播已關閉';
 text('deckCredit',credit);text('deckNote',credit);
 text('roadStatus',places.map(([n],i)=>n+' '+status[i]).join('　'));
 const url=direct?id:'https://www.youtube.com/watch?v='+id;
 if($('rights').firstChild?.href!==url){
   const link=document.createElement('a');link.textContent='開啟來源';link.href=url;link.target='_blank';link.rel='noopener';
   $('rights').replaceChildren(link);
 }
}
function stop(){
 const old=session;session=null;box.style.opacity=0;
 if(old?.live)status[index]='待連線';
 old?.controller?.abort();if(old?.blob)URL.revokeObjectURL(old.blob);
 try{old?.player?.destroy()}catch{}
 box.replaceChildren();
}
function skip(reason){
 stop();status[index]=reason;retry=Date.now()+1400;label();
}
async function snapshot(rec,url){
 rec.next=Date.now()+10000;
 rec.controller=new AbortController();
 const timer=setTimeout(()=>rec.controller.abort(),8500);
 let blob;
 try{
   const res=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:rec.controller.signal});
   const stamp=Date.parse(res.headers.get('Last-Modified'));
   if(!res.ok||!Number.isFinite(stamp)||stamp>Date.now()+5000||Date.now()-stamp>60000)throw Error();
   if(stamp===rec.stamp)return;
   if(stamp<rec.stamp)throw Error();
   const content=await res.blob();
   if(!/^image\/(jpeg|webp|png)$/.test(content.type)||content.size>10000000)throw Error();
   blob=URL.createObjectURL(content);
   const img=new Image();img.src=blob;img.alt=places[index][0]+'即時快照';await img.decode();
   if(session!==rec||Date.now()-stamp>60000)return;
   if(rec.blob)URL.revokeObjectURL(rec.blob);
   rec.blob=blob;blob=null;rec.stamp=stamp;
   if(!rec.live)rec.show=Date.now();
   rec.live=true;status[index]='即時快照';box.replaceChildren(img);label();
 }catch{if(session===rec)skip('無法驗證快照時間')}
 finally{clearTimeout(timer);if(blob)URL.revokeObjectURL(blob)}
}
function begin(i){
 stop();index=i;retry=0;
 if(!active())return;
 const [name,id]=places[i];
 const rec=session={started:Date.now(),live:false};
 status[i]='檢查直播訊號';label();
 if(id.startsWith('https://')){rec.direct=id;snapshot(rec,id);return}
 if(!window.YT?.Player){session=null;return}
 const frame=document.createElement('iframe');
 frame.title=name+'直播';frame.allow='autoplay; encrypted-media; picture-in-picture';
 frame.referrerPolicy='strict-origin-when-cross-origin';
 frame.src='https://www.youtube.com/embed/'+id+'?enablejsapi=1&mute=1&playsinline=1&rel=0&origin='+encodeURIComponent(location.origin);
 box.replaceChildren(frame);
 rec.player=new YT.Player(frame,{events:{
  onReady:e=>{if(session===rec){e.target.mute();e.target.playVideo()}},
  onError:e=>{if(session===rec)skip([101,150].includes(e.data)?'來源未允許嵌入':'直播無法使用（'+e.data+'）')},
  onStateChange:e=>{if(session===rec&&e.data===0)skip('直播已結束')},
  onAutoplayBlocked:()=>{if(session===rec)skip('瀏覽器未允許自動播放')}
 }});
}
function tick(){
 const t=Date.now();
 if(!active()){if(session){stop();label()}return}
 if(!session&&retry&&t>=retry){index=(index+1)%5;retry=0}
 if(session?.direct){
   if(session.live&&t-session.stamp>60000)return skip('快照已過期');
   if(session.live&&t-session.show>=20000&&(s.config.roads??1))return begin((index+1)%5);
   if(t>=session.next)snapshot(session,session.direct);
   return;
 }
 if(!session&&t>=retry&&places[index][1].startsWith('https://'))return begin(index);
 if(!window.YT?.Player){
   if(t-apiTime>60000){
     apiTime=t;
     const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
     script.referrerPolicy='strict-origin-when-cross-origin';document.head.append(script);
   }
   if(!retry&&t-apiTime>12000)return skip('直播服務暫時無法連線');if(!retry)status[index]='連接直播服務中';label();return;
 }
 const rec=session;
 if(!rec){if(t>=retry)begin(retry?(index+1)%5:index);return}
 const p=rec.player;
 if(!rec.live&&t-rec.started>18000)return skip('未確認即時訊號');
 if(p?.getPlayerState?.()!==1){
   if(rec.live)return skip('訊號中斷');
   return;
 }
 // A live event has a growing duration. A playing recording only advances its playhead.
 const end=p.getDuration(),pos=p.getCurrentTime();
 const near=end>0&&pos>0&&Math.abs(end-pos)<60;
 if(!near){
   if(rec.live||end-pos>90)return skip('未在直播端點');
   return;
 }
 if(!Number.isFinite(end)||!Number.isFinite(pos))return skip('無直播時間資訊');
 if(!rec.first){rec.first={end,pos,t};rec.progress=t;rec.growth=t}
 if(pos>rec.pos+.05)rec.progress=t;
 if(end>rec.end+.05)rec.growth=t;
 rec.pos=pos;rec.end=end;
 if(t-rec.progress>3000||t-rec.growth>12000)return skip('訊號停滯');
 if(!rec.live&&end-rec.first.end>.5&&pos-rec.first.pos>.5&&t-rec.first.t>=1000){
   rec.live=true;rec.show=t;status[index]='直播中';
 }
 if(rec.live&&t-rec.show>=20000&&(s.config.roads??1))return begin((index+1)%5);
 label();
}
places.forEach(([name],i)=>$('place').add(new Option(name,String(i))));
$('addFeed').onclick=()=>{
 const i=+$('place').value;
 try{
   const url=new URL($('feedUrl').value);
   if(url.protocol==='https:'&&!url.username&&!url.password&&$('feedMode').value==='snapshot'){
     stop();places[i][1]=url.href;index=i;retry=0;status[i]='待驗證';label();text('deckStatus','切回展演畫面後檢查快照。');return;
   }
   if(!['www.youtube.com','youtube.com','youtu.be','m.youtube.com'].includes(url.hostname))throw Error();
   const id=url.hostname==='youtu.be'?url.pathname.slice(1):url.searchParams.get('v')||url.pathname.match(/^\/(?:live|embed)\/([\w-]{11})/)?.[1];
   if(!/^[\w-]{11}$/.test(id||''))throw Error();
   stop();places[i][1]=id;index=i;retry=0;status[i]='待驗證';label();text('deckStatus','切回展演畫面後檢查直播。');
 }catch{text('deckStatus','請輸入 YouTube 直播網址。')}
};
$('deckReset').onclick=()=>{stop();places.forEach((p,i)=>p[1]=normal[i]);status.fill('待連線');index=retry=0;label();text('deckStatus','已還原直播來源')};
$('deck').oninput=()=>text('deckOut',$('deck').value+'%');
document.addEventListener('visibilitychange',tick);
setInterval(tick,500);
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
 root=paths[0].parentNode;
 const node=layer();caption=document.createElement('div');caption.style.cssText='position:absolute;bottom:9px;left:18px;color:#fff;background:#0b2229e8;padding:6px 14px;border-left:4px solid #f8ca78;font:16px/1.35 system-ui;letter-spacing:.5px';
 caption.innerHTML='<div style="font-size:21px;font-weight:600"></div><div style="color:#f7dfb0"></div>';
 node.append(caption);root.append(node);label();
}
window.deckLayer={mount,label};
})();
