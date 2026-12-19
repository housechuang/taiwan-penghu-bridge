/* World axes in metres: x east, y up, z away from the camera.
   A software perspective renderer keeps the wall working without a GPU. */
(()=>{
const {sin,cos,PI,abs,min,max,pow}=Math,clamp=x=>max(0,min(1,x)),ease=x=>clamp(x)**2*(3-2*clamp(x));
const end=168,near=15.8,step=1.41,logStep=Math.log(step);
const shapes=[
 // half width, crest, swell, lateral flex, gap intervals in world z
 [2.80,1.05,1.05,1.55,[[25,60],[86,106]]],
 [3.25,1.30,.90,1.32,[[34,46]]],
 [3.55,1.5,.80,1.15,[[28,29.3],[41,43],[63,65.6]]],
 [3.20,1.55,.67,1.02,[]],
 [4.35,1.40,.53,.84,[]],
 [4.78,1.06,.47,.66,[]],
 [5.25,1.72,.18,.48,[]],
 [5.72,.92,.10,.36,[]],
 [6.18,.56,.06,.23,[]],
 [6.64,.22,.03,.12,[]]
];
function makeModel(level,seconds,weather){
 const [half,crest,swell,flex,gaps]=shapes[level-1],stress=(10-level)/9;
 const force=weather.typhoon?1:clamp(.6*(weather.wind??stress*18)/18+.4*(weather.gust??stress*28)/28);
 const t=seconds*(1.25+force*.9+stress*.7),cameraX=1.32*sin(seconds*.148),cameraY=12+.09*cos(seconds*.19);
 const project=([x,y,z])=>[600+850*((x-cameraX)/z+cameraX/95),216+850*(cameraY-y)/z];
 const intact=z=>z>=12&&z<=end&&!gaps.some(([a,b])=>z>a&&z<b);
 function section(z){
   const u=clamp((z-14)/(end-14)),envelope=sin(PI*u)**.65;
   const arc=sin(PI*clamp((z-14)/100));
   const strength=(.45+.97*force)*envelope;
   const shift=flex*strength*(sin(t-.105*z)+.28*sin(2*t-.14*z));
   const x=.55*z-15-3.65*arc+shift;
   const wave=swell*envelope*sin(z*.19+.52*t);
   const rise=crest*sin(PI*clamp((z-14)/84))+wave;
   const y=3.35+rise+strength*(.13+.89*stress)*sin(t-.12*z);
   const width=half*(1-.055*arc-(level<=5?.15:0)*envelope*(1+.65*sin(.41*z)));
   const bank=strength*(.014+.14*stress)*sin(t+.08*z);
   return {x,y,z,width,bank,at:(side,h=0)=>[x+side*width,y+bank*side*width+h,z]};
 }
 // Same surface for projected visitors and for the deck mesh. Never bridge a gap.
 function walk(z,side=0){
   if(!intact(z))return null;
   const a=section(z),foot=a.at(max(-.8,min(.8,side)));
   return {foot,screen:project(foot),scale:850/z,bank:a.bank};
 }
 return {project,section,walk,intact,gaps,level,seconds,force};
}
function renderer(canvas){
 const ctx=canvas.getContext('2d'),scale=canvas.width/1200;
 const overlay=document.createElement('canvas');
 overlay.width=canvas.width;overlay.height=canvas.height;
 const ink=overlay.getContext('2d');
 let camera;
 function path(pts){
   ctx.beginPath();ctx.moveTo(...pts[0]);
   for(let i=1;i<pts.length;i++)ctx.lineTo(...pts[i]);
 }
 function face(points,color,border=color,w=.64){
   path(points.map(camera.project));ctx.closePath();ctx.fillStyle=color;ctx.fill();
   if(border){ctx.strokeStyle=border;ctx.lineWidth=w;ctx.stroke()}
 }
 function line(points,color,w){
   path(points.map(camera.project));ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke();
 }
 function disk(point,r,color){
   ctx.beginPath();ctx.arc(...camera.project(point),r,0,2*PI);ctx.fillStyle=color;ctx.fill();
 }
 function box(x,y,z,w,h,d,front,side,top){
   const a=[x-w,y,z-d],b=[x+w,y,z-d],c=[x-w,y,z+d],e=[x+w,y,z+d];
   const lift=p=>[p[0],p[1]+h,p[2]],A=lift(a),B=lift(b),C=lift(c),E=lift(e);
   if(x>0)face([c,a,A,C],side);else face([b,e,E,B],side);
   face([a,b,B,A],front);
   if(y+h<12)face([A,B,E,C],top);
 }
 function ring(x,y,z,r,rz,n,offset=0){
   return Array.from({length:n},(_,i)=>{
     const a=i*2*PI/n+offset;
     return [x+r*cos(a),y,z+rz*sin(a)];
   });
 }
 function frustum(x,y,z,r,top,h,colors,n=12){
   const low=ring(x,y,z,r,r,n),high=ring(x,y+h,z,top,top,n);
   for(let i=0;i<n;i++){
     const j=(i+1)%n,a=(i+.5)*2*PI/n;
     if(sin(a)*z+cos(a)*x>0)continue;
     face([low[i],low[j],high[j],high[i]],colors[min(colors.length-1,Math.floor((.5+.49*cos(a))*colors.length))]);
   }
   if(y+h<12)face(high,colors[0]);
 }
 function island(x,z,r,h,seed){
   // Irregular basalt columns, a weathered rim and triangulated ridges.
   const N=24,outer=ring(x,0,z,r,r*.48,N),rim=[],ridge=[];
   for(let i=0;i<N;i++){
     const a=i*PI*2/N,k=1+.08*cos(5*a+seed)+.055*cos(9*a);
     const xx=x+r*k*cos(a),zz=z+r*.48*k*sin(a);
     outer[i]=[xx,0,zz];
     rim.push([xx-.7*cos(a),h*(.18+.09*cos(3*a+seed)+.045*sin(8*a)),zz-.7*sin(a)]);
     ridge.push([x+.6*r*cos(a),h*(.47+.16*sin(3*a+seed)+.14*cos(5*a)),z+.26*r*sin(a)]);
   }
   const peak=[x-.14*r,h,z+.04*r];
   const terrain=[];
   function triangle(a,b,c){
     const u=b.map((v,j)=>v-a[j]),v=c.map((n,j)=>n-a[j]);
     let nx=u[1]*v[2]-u[2]*v[1],ny=u[2]*v[0]-u[0]*v[2],nz=u[0]*v[1]-u[1]*v[0];
     const light=clamp((-.62*nx+.73*ny-.28*nz)*Math.sign(ny)/Math.hypot(nx,ny,nz));
     const palette=['#244750','#35605c','#487362','#658761','#8f9e61','#b4b56e','#d2c782'];
     terrain.push({z:a[2]+b[2]+c[2],points:[a,b,c],color:palette[Math.round(light*6)]});
   }
   for(let i=0;i<N;i++){
     const j=(i+1)%N;
     triangle(rim[i],rim[j],ridge[i]);triangle(ridge[i],rim[j],ridge[j]);triangle(ridge[i],ridge[j],peak);
   }
   terrain.sort((a,b)=>b.z-a.z).forEach(f=>face(f.points,f.color));
   for(let i=0;i<N;i++){
     const j=(i+1)%N,a=(i+.5)*2*PI/N;
     if(sin(a)*z+cos(a)*x>0)continue;
     face([outer[i],outer[j],rim[j],rim[i]],['#233e47','#385359','#536365','#37494e'][i%4]);
     line([outer[i],outer[j]],'#fff5cf',1.7);
   }
 }
 // A miniature coast, composed for the exhibition camera.
 function tiledRoof(x,y,z,w,d,h){
   const tip=(u,s)=>[x+w*u,y+1.65*u**6,z+d*s];
   const ridge=u=>[x+w*u*.71,y+h+1.32*u**6,z];
   for(let i=-6;i<6;i++){
     const a=i/6,b=(i+1)/6;
     face([ridge(a),ridge(b),tip(b,-1),tip(a,-1)],i%2?'#c44830':'#db643b');
     line([tip(a,-1),tip(b,-1)],'#602e2b',2.6);
     line([ridge(a),ridge(b)],'#ffce68',1.8);
   }
   for(const s of [-1,1]){
     face([tip(s,-1),ridge(s),tip(s,1) ],'#863225');
     line([tip(s,-1),ridge(s),[x+w*s*.8,y+h+2.7,z]],'#edaa53',2);
   }
 }
 function hall(x,y,z,w){
   box(x,y,z,w,6,3,'#812b24','#512e28','#e69749');
   for(const u of [-.86,-.33,0,.33,.86]){
     box(x+u*w,y,z-3.3,.35,6,.36,'#ff6136','#9a352c','#ffdd8b');
     box(x+u*w,y,z-3.3,.48,.8,.55,'#ded6b0','#a28463','#fff5da');
   }
   tiledRoof(x,y+6,z,w+1.6,4.2,2.8);
 }
 function magong(){
   // Shuncheng Gate: masonry courses around a vaulted opening and a timber pavilion.
   island(-27,176,20,6,3);
   box(-26,2,167,11,7,3,'#a59674','#6c6854','#d9d4af');
   for(let j=0;j<4;j++){
     const y=2+1.7*j;
     line([[-37,y,164],[-15,y,164]],'#625946',.75);
     for(let i=-36+j%2*2;i<-15;i+=4)line([[i,y,164],[i,y+1.7,164]],'#6c614a',.75);
   }
   const arch=[[-29,2,163.9]];
   for(let j=0;j<=16;j++)arch.push([-26-3*cos(PI*j/16),5+3*sin(PI*j/16),163.9]);
   arch.push([-23,2,163.9]);face(arch,'#152d34','#ecdbaf',2);
   for(let j=-5;j<=5;j++)box(-26+j*2,9,164.5,.69,1.2,.54,'#d5c398','#8f8564','#f4ddac');
   hall(-26,9.7,167,6.5);
   // Tianhou Temple: double sweeping eaves, lanterns and opposing ridge ornaments.
   island(3,175,18,6,8);
   box(3,2,166,14,2,4,'#e1bd8c','#897963','#f5e1c7');
   hall(3,4,166,11);
   box(3,12,166,6,3,2,'#97412d','#713d2c','#eda458');
   tiledRoof(3,15,166,9,3,2.7);
   for(const s of [-1,1]){
     line([[3+6*s,19,166],[3+4*s,22,166],[3+2*s,21,166],[3+2*s,22,166]],'#26746e',3);
     disk([3+s*7,8.5,161],3.6,'#ff5331');
     line([[3+s*7,8,161],[3+s*7,6.5,161]],'#f7c867',1.5);
   }
   disk([3,21,166],3,'#fca435');
   box(3,9,161,2.5,1.5,.12,'#f4c963','#91372b','#663622');
 }
 function rainbow(){
   island(-75,182,8,3.6,1);island(-38,182,7,4,3);
   const bow=(u,z,h=0)=>[-57+19*u,3+11*(1-u*u)+h,z];
   for(const z of [182,178]){
     for(let i=0;i<28;i++){
       const a=i/14-1,b=(i+1)/14-1;
       line([bow(a,z),bow(b,z)],'#244352',5);
       line([bow(a,z),bow(b,z)],['#f55269','#ff9036','#ffdc56','#86df78','#30e3de','#569bff','#c07bff'][i>>2],3.5);
       if(i%2===0)line([bow(a,z),[-57+19*a,3,z]],'#e1f8eb',1);
     }
   }
   box(-57,2.15,180,20,.86,2,'#415564','#284351','#ffda7c');
 }
 function xiyu(){
   island(-96,187,22,11,9);
   for(let i=0;i<17;i++){
     const x=-112+i*1.92,h=6+2.7*cos(i*.4)+1.35*sin(i*2.7);
     frustum(x,0,174+1.6*cos(i),1.26,1.15,h,['#809194','#526477','#364456','#202c39'],6);
   }
   const x=-98,z=179;
   box(x,5,z,7,6,3,'#f2eed8','#bfc5bc','#fffce7');
   frustum(x,11,z,2.75,2,12,['#fffef3','#f4efe4','#b6c8c7','#89a0a2']);
   frustum(x,23,z,3,3,.82,['#354750','#1d343e']);
   frustum(x,23.82,z,1.87,1.87,2.6,['#ffedab','#dd993b','#445c62']);
   frustum(x,26.42,z,2.5,.35,2.1,['#475f65','#1d323d']);
   line([[x,28,z],[x,30,z]],'#283943',1.6);
   disk([x-.8,25,z-1.9],3+sin(camera.seconds*3),'#fffcc2');
 }
 function coast(){
   island(128,240,32,13,2);island(99,207,30,19,1.5);
   island(75,192,22,14,2.4);island(88,188,19,9,4);
   // Kuibishan and Chi Islet with the curving tidal causeway.
   island(59,171,12,12,4);island(28,171,6.8,7,2);
   for(let i=0;i<23;i++){
     const bank=(j,s)=>[28+1.34*j,.38,169-22*sin(PI*j/23)+s*(3.3+1.4*cos(j))];
     face([bank(i,-1),bank(i,1),bank(i+1,1),bank(i+1,-1)],'#c69e72');
     for(const s of [-1,1])line([bank(i,s),bank(i+1,s)],'#f9edca',1.1);
   }
   xiyu();rainbow();magong();
   for(let i=0;i<19;i++)frustum(93+i*1.46,0,179+sin(i),1.1,1,5+2.3*sin(i*.48)+cos(i*3),['#7d8380','#535f68','#344957','#20343f'],6);
 }
 function gateway(){
   const z=22,a=camera.section(z),r=a.width+1.12;
   for(const side of [-1,1]){
     const y=a.y+a.bank*r*side;
     box(a.x+r*side*1.08,0,z+.4,r*.086,y,.52,'#71858b','#455961','#92a5a4');
     face([a.at(side),ptBase(side,0),ptBase(side,-.4),a.at(side,-.4)],'#bdb9a9');
     function ptBase(side,h){return [a.x+side*r*1.08,y+h,z]}
   }
   const pt=(u,h,d=0)=>[a.x+u*r,a.y+h+a.bank*r*u,z+d];
   const arc=(t,k,d=0)=>pt(-cos(t)*(1+k*.16),.14+(5.5+1.14*k)*sin(t),d);
   for(let i=0;i<48;i++){
     const t=i*PI/48,v=(i+1)*PI/48;
     face([arc(t,0),arc(t,0,.76),arc(v,0,.76),arc(v,0)],'#7b9aa3');
     face([arc(t,0),arc(t,1),arc(v,1),arc(v,0)],'#fffaf0');
     line([arc(t,1),arc(v,1)],'#68818a',1);
   }
   for(const s of [-1,1])box(a.x+s*r*1.08,a.y+a.bank*r*s-.44,z+.3,r*.128,1.12,.72,'#e6e8de','#79939a','#fffbed');
   const title='澎湖跨海大橋';
   ctx.save();ctx.fillStyle='#144986';ctx.font='bold 31px "Noto Serif CJK TC", "Songti TC", "Microsoft JhengHei",serif';
   ctx.textAlign='center';ctx.textBaseline='middle';
   for(let i=0;i<6;i++){
     const t=PI/2+(i-2.5)*min(.245,1.28/r),p=camera.project(arc(t,.48)),q=camera.project(arc(t+.001,.48));
     ctx.save();ctx.translate(...p);ctx.rotate(Math.atan2(q[1]-p[1],q[0]-p[0]));
     ctx.fillText(title[i],0,1,29);ctx.restore();
   }
   ctx.restore();
 }
 function pier(z){
   const a=camera.section(z),w=a.width;
   for(const side of [-1,1]){
     const x=a.x+w*side*.69;
     box(x,0,z,.54,max(.1,a.y-.95),.72,'#57727a','#304552','#c7b089');
     box(x,0,z,.84,.38,1,'#35515b','#233940','#769096');
     line([[x-1,0,z-1],[x+.95,.06,z-1],[x+2,0,z-.78]],'#fffae0b0',1.35);
   }
   box(a.x,a.y-1.27,z,w*.92,.57,.79,'#8b8978','#475c60','#ddc59a');
 }
 // Each narrow strip uses the 3-D cross-sections as UV edges. Depth,
 // camber, sway and missing spans are shared with the solid geometry.
 function texture(img,a,b,u0,u1,alpha){
   const P=camera.project,A=P(a.at(-.91)),B=P(a.at(.91)),D=P(b.at(-.91)),C=P(b.at(.91));
   const dy=(A[1]+B[1]-C[1]-D[1])*.5;
   if(dy<=.001||u1<=u0)return;
   ink.save();
   // Overscan the edges shared by two strips to avoid hairline cracks.
   const pad=min(1.5,dy*.45),ex=(A[0]-D[0])*pad/dy,rx=(B[0]-C[0])*pad/dy;
   ink.beginPath();ink.moveTo(D[0]-ex,D[1]-pad);ink.lineTo(C[0]-rx,C[1]-pad);
   ink.lineTo(B[0]+rx,B[1]+pad);ink.lineTo(A[0]+ex,A[1]+pad);
   ink.closePath();ink.clip();
   const sy=u0*img.height,sh=(u1-u0)*img.height;
   const topX=(C[0]+D[0])*.5,topY=(C[1]+D[1])*.5;
   const wx=((C[0]-D[0])+(B[0]-A[0]))*.5,wy=((C[1]-D[1])+(B[1]-A[1]))*.5;
   ink.transform(wx/img.width,wy/img.width,((A[0]+B[0])*.5-topX)/sh,dy/sh,topX-wx/2,topY-wy/2);
   const more=pad/dy*sh,srcY=max(0,sy-more),srcH=min(img.height,sy+sh+more)-srcY;
   ink.drawImage(img,0,srcY,img.width,srcH,-.014*img.width,-more,1.028*img.width,sh+2*more);
   ink.restore();
 }
 function paint(ms,level,row,alpha,weather){
   camera=makeModel(level,ms/1000,weather);
   ink.setTransform(scale,0,0,scale,0,0);ink.clearRect(0,0,1200,675);
   ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,1200,675);
   ctx.lineJoin='round';ctx.lineCap='round';coast();
   const t=Date.now(),P=camera.project,parts=[],breaks=new Set([12,end]);
   for(const [a,b] of camera.gaps){breaks.add(a);breaks.add(b)}
   const push=row.length?ease((t-row[0].birth)/1100):0;
   for(let i=0;alpha&&i<row.length;i++){
     const f=row[i],z0=near*pow(step,i-1+push),z1=z0*step;
     if(z0>=end)break;
     if(!f.down&&t-f.at>=60000)continue;
     const lo=z0+(z1-z0)*.012,hi=z1-(z1-z0)*.012;
     parts.push({f,lo,hi});
     if(lo>12)breaks.add(lo);if(hi<end)breaks.add(hi);
   }
   const piers=new Set(),cracks=[];
   for(let z=19;z<end;z+=10){if(camera.intact(z)){piers.add(z);breaks.add(z)}}
   for(let z=12;z<end;z*=1.021)breaks.add(z);
   const spans=[...breaks].sort((a,b)=>b-a).map(camera.section);
   // Draw from the island towards the spectator.
   for(let i=1;i<spans.length;i++){
     const a=spans[i],b=spans[i-1],z=(a.z+b.z)*.5;
     if(piers.has(b.z))pier(b.z);
     if(!camera.intact(z))continue;
     const panel=parts.find(o=>z>o.lo&&z<o.hi);
     const strip=(l,r,h,color)=>face([a.at(l,h),a.at(r,h),b.at(r,h),b.at(l,h)],color);
     for(const side of [-1,1]){
       face([b.at(side,-.94),a.at(side,-.94),a.at(side),b.at(side)],side>0?'#2b4650':'#5b6a68');
       face([b.at(side,-.31),a.at(side,-.31),a.at(side),b.at(side)],'#a18b6b');
     }
     strip(-1,1,0,level<=4?'#a99a80':'#e3cea5');
     if(panel){
       const {lo,hi,f}=panel;
       if(f.down)strip(-.91,.91,0,'#516a70');
       else texture(f.image,a,b,(hi-b.z)/(hi-lo),(hi-a.z)/(hi-lo),alpha);
     }
     for(const side of [-1,1]){
       strip(.914*side,.945*side,0,'#fff1c8');
       strip(.949*side,side,.06,'#746859');
       strip(.963*side,side,.14,'#f4dca7');
     }
     if(level<=5&&Math.floor(a.z/4)!==Math.floor(b.z/4)){
       const edge=sin(b.z)>0?1:-1,k=level<=3?-.72:level===4?-.26:.12;
       const crack=[a.at(edge*.97),b.at(edge*.54),a.at(edge*.42),b.at(k*edge)];
       cracks.push([crack,max(1.3,62/z)]);
     }
     if(camera.gaps.some(([start,stop])=>a.z===stop||b.z===start)){
       const lip=camera.gaps.some(g=>a.z===g[1])?a:b;
       face([lip.at(-1),lip.at(1),lip.at(1,-.97),lip.at(-1,-.97)],'#473b35');
       for(let k=-4;k<5;k+=2)line([lip.at(k/5,-.12),lip.at((k+.7)/5,-.15)],'#ffc463',max(1,98/z));
     }
   }
   ctx.save();ctx.globalAlpha=alpha;ctx.drawImage(overlay,0,0,1200,675);ctx.restore();
   for(const [crack,weight] of cracks)line(crack,'#503c34',weight);
   // Low metal edge rails. No central obstruction on the walking surface.
   for(let z=end;z>13;z-=3){
     const a=camera.section(z),b=camera.section(z-3);
     if(!camera.intact(z)||!camera.intact(z-3)||camera.gaps.some(([l,r])=>z>l&&z-3<r))continue;
     for(const side of [-.974,.974]){
       const high=.78,w=42/z;
       line([a.at(side,.13),a.at(side,high)],'#254451',max(.7,w*1.6));
       line([a.at(side,high),b.at(side,high)],'#193d49',max(1,w*2));
       line([a.at(side,high+.03),b.at(side,high+.03)],'#f9e5b7',max(.5,w*.76));
       if(z%9===6)disk(a.at(side,high+.07),max(1,w*1.8),'#ffca6b');
     }
   }
   gateway();
   // Each floating caption shares its own texture's depth and surface normal.
   for(const {lo,hi,f} of parts){
     const z=lo+.57*(hi-lo);
     if(!camera.intact(z))continue;
     const section=camera.section(z);
     const [x,y]=P(section.at(-.32));
     const fade=ease((t-f.birth)/500)*ease((676-y)/60)*ease((83-z)/36);
     if(!fade)continue;
     const size=pow(19.5/z,.79);
     const lift=9+1.8*sin(ms*.0026+f.birth*.001);
     const stamp=f.down?'離線':(f.preview?'預覽擷取 ':'擷取 ')+new Date(f.at+28800000).toISOString().slice(5,19).replace('T',' ').replace('-','/');
     ctx.save();ctx.globalAlpha=fade;
     ctx.translate(x,y);ctx.scale(size,size);ctx.rotate(-Math.atan(section.bank));
     ctx.shadowColor='#041d30';ctx.shadowBlur=4*size;ctx.shadowOffsetY=2*size;
     ctx.strokeStyle='#ffdf98';ctx.lineWidth=1.7;
     ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-lift);ctx.stroke();
     ctx.fillStyle='#ffe2a0';ctx.beginPath();ctx.arc(0,0,3,0,2*PI);ctx.fill();
     ctx.translate(0,-lift);ctx.transform(1,-.055,.08,1,0,0);
     ctx.textAlign='center';ctx.strokeStyle='rgba(5,24,36,.88)';
     function caption(str,h,font,color){
       ctx.font=font;ctx.lineWidth=3.6;
       ctx.strokeText(str,0,h,200);
       ctx.fillStyle=color;ctx.fillText(str,0,h,200);
     }
     caption(f.place,-24,'bold 21px system-ui','#fffdf3');
     caption(stamp,-4,'600 16px system-ui','#ffdf99');
     ctx.restore();
   }
   return camera;
 }
 return paint;
}
const posters=new Map();
function poster(level){
 if(posters.has(level))return posters.get(level);
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
 const render=renderer(canvas);
 render(23000,level,[],0,{wind:(10-level)*2,gust:(10-level)*3,typhoon:level===1});
 const c=canvas.getContext('2d');
 c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='destination-over';
 const gradient=c.createLinearGradient(0,0,0,180);
 gradient.addColorStop(0,level<4?'#3f5266':'#89bacb');gradient.addColorStop(.375,'#fff0c5');
 gradient.addColorStop(.376,level<4?'#536d78':'#63b3b6');gradient.addColorStop(1,'#205770');
 c.fillStyle=gradient;c.fillRect(0,0,320,180);
 const src=canvas.toDataURL('image/jpeg',.9);
 posters.set(level,src);
 return src;
}
window.bridge3D={renderer,makeModel,poster};
})();
