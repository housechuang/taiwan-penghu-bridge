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
// Shape C in projected depth, leaving the original island landing intact.
function axis(z){
 const old=.55*z-15;
 if(z>=154)return old;
 const bend=(a,b)=>ease((1/a-1/z)/(1/a-1/b));
 const dx=z<30?-118+294*bend(15,30):
          z<51?176-332*bend(30,51):
          -156+(156+850*old/z)*bend(51,154);
 return z*dx/850;
}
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
   const x=axis(z)+shift;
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
 let ctx=canvas.getContext('2d'),scale=canvas.width/1200;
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
 // Grounded, local model coordinates. The headlands share the same sea level.
 function land(x,z,r,h,seed){
   const N=48,edge=[],top=[],grass=[];
   for(let i=0;i<N;i++){
     const a=2*PI*i/N,k=1+.045*sin(7*a+seed)+.04*cos(11*a);
     const p=x+r*k*cos(a),d=z+r*.46*k*sin(a);
     edge.push([p,0,d]);
     top.push([p-.5*cos(a),h*(.71+.09*sin(a*3)+.09*cos(a*7+seed)),d-.6*sin(a)]);
     grass.push([x+r*.78*cos(a),h*(1+.07*sin(5*a+seed)),z+.33*r*sin(a)]);
   }
   face(grass,'#899451');
   for(let i=0;i<N;i++){
     const j=(i+1)%N;
     if(sin((i+.5)*2*PI/N)*z+cos((i+.5)*2*PI/N)*x>0)continue;
     face([top[i],grass[i],grass[j],top[j]],['#6d8346','#839454','#7a8f48','#8c9b58'][i%4]);
     face([edge[i],edge[j],top[j],top[i]],['#443f38','#555146','#646052','#3f4642','#565245'][i%5]);
     line([edge[i],edge[j]],'#e4f3de',1.15);
   }
 }
 const chalk=['#fffef4','#f4f3e9','#e3e4dc','#becbca','#94a7a6'];
 const iron=['#42545b','#2d393d','#131f24','#233338'];
 function lightStation(){
   land(-100,181,21,6,7);
   const x=-102,z=187;
   // Gallery at 6.3/11 of the lantern tower height.
   frustum(x,5,z,3.65,3.6,.75,chalk,20);
   frustum(x,5.75,z,3.03,2.65,10.4,chalk,24);
   for(let i=0;i<4;i++){
     const h=7+i*2.65,r=3-(h-6)*.036;
     frustum(x,h,z,r+.05,r+.05,.09,['#b1bdb9','#8a9d9b'],20);
   }
   for(const h of [9,13])box(x+1.55,h,z-2.42,.4,1.23,.12,'#475862','#8b9286','#ece8db');
   frustum(x,16.1,z,2.78,3.85,.64,chalk,24);
   frustum(x,16.74,z,3.92,3.92,.28,iron,24);
   frustum(x,17,z,2.45,2.45,1.3,chalk,20);
   frustum(x,18.3,z,2.39,2.39,3.16,['#d9e8dd','#f9db89','#8ea6a8','#516673'],20);
   for(let i=0;i<16;i++){
     const a=i*PI/8;
     for(const [r,y,h] of [[3.77,17,1.85],[2.4,18.3,3.2]]){
       const p=x+r*cos(a),q=z+r*sin(a);
       if(sin(a)*z+cos(a)*x<0)line([[p,y,q],[p,y+h,q]],'#202c32',.94);
     }
   }
   for(const y of [17.84,18.85,21.44]){
     const r=y>20?2.76:3.8;
     line(ring(x,y,z,r,r,32).slice(18,33),'#1f2f37',1.16);
   }
   for(let j=0;j<5;j++)frustum(x,21.42+j*.44,z,2.84*cos(j*.29),2.84*cos((j+1)*.29),.46,iron,20);
   line([[x,23.45,z],[x,25.1,z]],'#22313c',1.35);
   disk([x+1.1,19.9,z-2],1.2+1.8*pow(.5+.5*cos(camera.seconds*2),8),'#fff7b8');
   for(const [cx,cz,w] of [[-91,180,5.5],[-107,179,4.6],[-94,174,6]]){
     box(cx,5,cz,w,4,2.6,'#e8e6db','#afbab5','#fffcef');
     box(cx,9,cz,w+.22,.38,2.85,'#fffdf4','#c9d0c7','#fff');
     for(let i=-1;i<=1;i++){
       box(cx+i*3,5.12+(i?1:0),cz-2.64,.72,i?1.85:3,.05,'#54766f','#334946','#bac7b8');
       if(i)line([[cx+i*3,6,cz-2.73],[cx+i*3,8,cz-2.73]],'#dbdbca',.75);
     }
   }
   box(-98,4.3,168,14,.88,.28,'#fbf7e6','#b3babb','#fff');
 }
 function rainbow(){
   const hour=(new Date(Date.now()+28800000)).getUTCHours(),night=hour>=18||hour<6;
   const colors=['#ff4270','#ff933f','#ffdf65','#6affad','#36ddeb','#479bff','#ba79ff'];
   const p=(u,z,h=0)=>[-65+15.4*u,5.5-2.8*u*u+h,z];
   const rib=(u,z)=>p(u,z,8.9*(1-u*u));
   for(const s of [-1,1]){
     box(-65+s*18,0,178,3.4,1.25,1.8,'#717b78','#484f49','#d7ccae');
     box(-65+s*14.6,0,178,.63,3.1,1.2,'#7b8c88','#445351','#e2dfcb');
     line([[-65+s*20,1.8,177],p(s,177,1)],'#e0ecda',1.9);
   }
   for(const z of [179,176.6]){
     for(let i=0;i<36;i++){
       const a=i/18-1,b=(i+1)/18-1,col=colors[Math.floor(i*7/36)];
       if(z===179)face([p(a,z),p(b,z),p(b,z-2.4),p(a,z-2.4)],'#e0d7be');
       if(!(i%2)){
         line([p(a,z),rib(a,z)],'#c5dce1',1);
         line([rib(a,z),rib(a,z-2.4)],'#265a91',1.3);
       }
       line([p(a,z),p(b,z)],'#174f87',2.8);
       line([p(a,z,.86),p(b,z,.86)],night?col:'#d3e9eb',1);
       line([rib(a,z),rib(b,z)],'#164675',4);
       line([rib(a,z),rib(b,z)],night?col:'#3280b7',2.3);
       if(night&&z<178){
         ctx.save();ctx.globalAlpha=.38;
         line([p(a,z,-5.6),p(b,z,-5.6)],col,1.5);ctx.restore();
       }
     }
   }
 }
 // Hip-and-gable roof: keep Shunchengmen's ridge straight, lift the temple tails.
 function roof(x,y,z,w,d,rise,temple){
   const edge=(u,s)=>[x+w*u,y+(temple?1.44:.46)*u**6,z+d*s];
   const spine=u=>[x+w*u*(temple?.85:.63),y+rise+(temple?1.7:.18)*u**6,z];
   for(const s of [-1,1])face([edge(s,-1),edge(s,1),spine(s)],'#844d39');
   for(let i=-16;i<16;i++){
     const a=i/16,b=(i+1)/16;
     face([spine(a),spine(b),edge(b,-1),edge(a,-1)],i%2?'#b55c3e':'#a74e32');
     line([spine(a),edge(a,-1)],'#e79c69',.52);
     line([edge(a,-1),edge(b,-1)],'#402f29',2.2);
     line([spine(a),spine(b)],temple?'#e9bd77':'#773e2c',1.8);
   }
   if(temple)for(const s of [-1,1]){
     line([edge(s,-1),spine(s),[x+w*s*.94,y+rise+4,z]],'#63332b',2.15);
     line([spine(s),[x+w*s*.94,y+rise+4,z]],'#fbd48f',.9);
   }
 }
 function gate(){
   const x=-29,z=171;
   box(x,0,z,17,7.8,4,'#6d695c','#4b514e','#c6bca8');
   for(let j=0;j<8;j++)for(let i=-8;i<8;i++){
     const a=x+2*i+(j%2)*.83;
     if(a<x-16.9||a>x+15)continue;
     const tone=['#928979','#796f60','#80786c','#aaa08b','#645e55','#848073'][(i*7+61+j*5)%6];
     face([[a,j,166.9],[a+1.89,j,166.9],[a+1.89,j+.9,166.9],[a,j+.9,166.9]],tone,null);
   }
   box(x,7.8,z,17,2.4,4.14,'#e1dbca','#bdb6a1','#eee6d2');
   box(x,7.65,167,17,.34,.25,'#a75c43','#803624','#e18a6c');
   for(let j=-7;j<=7;j++){
     box(x+j*2.25,10,167, .83,1.5,.56,'#e8e2d4','#afa994','#fff7e4');
     box(x+j*2.25,11.45,167,.88,.19,.66,'#a8765f','#92644c','#c18a6b');
   }
   for(const [r,col] of [[3.6,'#ded3bd'],[3.22,'#a9654e'],[2.8,'#493832'],[2.44,'#182529']]){
     const pts=[[x-r,0,166.65]];
     for(let j=0;j<=20;j++)pts.push([x-r*cos(PI*j/20),3.1+r*sin(PI*j/20),166.65]);
     pts.push([x+r,0,166.65]);face(pts,col);
   }
   box(x,7.08,166.65,1.98,1.33,.12,'#ede5cc','#ad9f83','#ffefcd');
   ctx.save();ctx.fillStyle='#483733';ctx.font='bold 6px serif';ctx.textAlign='center';
   for(let i=0;i<3;i++)ctx.fillText('門承順'[i],...camera.project([x+(i-1)*1.14,7.21,166.44]));
   ctx.restore();
   box(x,10.2,172,6.2,4.45,3,'#efebdc','#cbb9aa','#fff4d2');
   for(let i=-2;i<=2;i++)box(x+i*2.46,10.4,168.88,.87,3.65,.1,'#49372c','#55372a','#784732');
   for(const a of [-6.3,-2.32,2.32,6.3])box(x+a,10.35,167.62,.23,4.55,.24,'#b54029','#712918','#ee9b54');
   roof(x,14.82,171,8.8,4.76,3.35,false);
 }
 function temple(){
   const x=7,z=174;
   // Recessed central doors, lateral wings and a projecting stone stair.
   for(const s of [-1,1]){
     box(x+12.6*s,2.1,z,4.4,7,4.3,'#b37b58','#6b4935','#efd3a1');
     roof(x+12.6*s,9.15,z,4.9,4.6,2.1,false);
     for(let j=-1;j<=1;j++)box(x+12.6*s+j*2.2,4,z-4.4,.71,3.6,.09,'#372f24','#514333','#c68958');
   }
   box(x,2,z,9,10,4,'#593e31','#563124','#b0734e');
   for(let j=0;j<8;j++){
     box(x,1.3+j*.38,160+j*.91,9.1-j*.22,.4,.48,'#827868','#5d594c','#c9beab');
   }
   for(const s of [-1,1]){
     line([[x+s*9.2,2.45,160],[x+s*7.7,5.35,166.6]],'#c1b29f',3.5);
     frustum(x+s*9.4,1.2,160,1,1,1.9,['#958978','#766b5f'],8);
     disk([x+s*9.4,3.55,160],3.7,'#afa494');
   }
   for(const a of [-5.2,0,5.2]){
     box(x+a,4.2,169.9,1.87,6,.2,'#201e1a','#954831','#b78b54');
     for(let j=-1;j<=1;j++)line([[x+a+j,4.3,169.55],[x+a+j,10,169.55]],'#94412c',1.4);
   }
   for(const a of [-8.2,-3.02,3.02,8.2]){
     box(x+a,4.25,167.6,.49,7.2,.48,'#877667','#5a514d','#d7c1a1');
     for(let j=0;j<7;j++)line([[x+a-.5,4.8+.77*j,167],[x+a+.5,5.4+.77*j,167]],'#cdbea1',1.35);
     box(x+a,10.72,167.4,1.1,.78,.61,'#ba7846','#794928','#dfa660');
   }
   for(let j=0;j<3;j++)box(x,11.38+j*.52,167,9+j*.35,.52,.4,['#7b2820','#c29253','#456861'][j],'#70442c','#bf793a');
   box(x,9.83,166.42,2.03,1.85,.22,'#422a21','#704234','#e8c48a');
   for(let j=-1;j<=1;j++)disk([x+j,10.77,166.12],1.38,'#efc76f');
   roof(x,12.95,172,10.8,6.14,3.55,true);
   for(const s of [-1,1]){
     const dragon=[[1.3,18.8],[2.25,19.4],[2.8,18.6],[2.6,17.7],[3.4,17],[4.2,17.4],[4.6,18.7],[5.2,19.3],[6,19.1],[6.4,17.6],[7.15,17.3],[8,18.9]].map(([a,h])=>[x+s*a,h,171.5]);
     line(dragon,'#315c52',3.5);line(dragon,'#b6ba7e',1.1);
     disk(dragon[0],1.63,'#eaa052');
     line([dragon[1],[x+3*s,20.18,171]],'#ad642e',1.12);
     for(let i=0;i<7;i++)line([[x+(i+1)*s,16.5,171],[x+(i+1)*s,17.3+.44*sin(i),171]],'#995132',1.8);
   }
   line([[x,16.5,171],[x,19.1,171]],'#ab7344',1.65);
   disk([x,19.1,171],2.5,'#ed7036');
   for(const a of [-12,-9.7,-6.6,-4.5,4.5,6.6,9.7,12]){
     const y=abs(a)>9?7.8:9.72;
     line([[x+a,y+1.5,165],[x+a,y-1.6,165]],'#dfae50',1);
     disk([x+a,y,165],3.75,'#c62d1b');disk([x+a-.21,y+.13,165],1.67,'#ff7940');
   }
 }
 function tidal(){
   // A shallow S of pebbles running out towards the flat crown of Chi Islet.
   land(51,216,13,6.6,9);
   const bank=(t,k)=>{
     const z=210-105*t;
     return [(49+7*sin(2*PI*t)-4*t)*z/200+k*(1.5+1.7*t+.41*cos(23*t)),.24,z];
   };
   for(let i=0;i<35;i++){
     const a=i/35,b=(i+1)/35;
     face([bank(a,-1),bank(b,-1),bank(b,1),bank(a,1)],'#64554a');
     for(const s of [-1,1])line([bank(a,s),bank(b,s)],'#e5f4ea',1.1);
     for(let j=0;j<5;j++)disk(bank(a,sin(44*i+7*j)),.55+a*.75,['#96826a','#3b3931','#a18971','#594942','#443c39'][j]);
   }
   land(19,104,5.7,1.54,4);
 }
 function basalt(){
   land(116,189,18.5,9.2,15);
   for(let i=0;i<34;i++){
     const x=100+i*.84,z=179+sin(i*.55)+.5*cos(3*i);
     const h=6.4+4.1*sin(PI*i/34)+.67*sin(i*2.87)+.42*cos(i*.5);
     const colors=i%3?['#bd9666','#927456','#705139','#473a32']:['#b38958','#846248','#624c39','#463931'];
     frustum(x,.22,z,.59,.55,h,colors,6);
     for(let k=0;k<3;k++){
       const y=h*(.21+.29*k+.075*sin(k*7+i));
       line([[x-.5,y,z-.3],[x+.25,y+.22,z-.5]],'#43362c',.57);
     }
     frustum(x,h+.18,z,.57,.48,.4+.25*cos(i),['#889349','#697c42','#657039'],6);
     disk([x,.32,z-1],2+1.6*sin(i*2.1),'#685545');
   }
 }
 function coast(){
   land(88,208,35,5.7,2);
   land(-10,190,39,4,5);
   lightStation();rainbow();gate();temple();basalt();tidal();
   // Short wind-pruned growth and the rocky waterline.
   for(const [x,z,w,h] of [[-106,169,7,4.45],[-89,174,6,4.5],[-9,167,4,3.2],[23,171,4,3.6],[81,186,17,4.4],[52,215,10,5.4]]){
     for(let i=0;i<27;i++){
       const dx=x+w*(i/27-.5),dy=h+.45*sin(i*.6)+.3*cos(i*2.7);
       disk([dx,dy,z],2.6+1.26*cos(i*.5),['#455a32','#586736','#718449','#7b8841'][i%4]);
     }
   }
   for(const [x,z,w] of [[-98,172,35],[-10,172,61],[113,177,25],[50,211,23]]){
     for(let i=0;i<50;i++){
       const dx=x+w*(i/50-.5);
       disk([dx,.1,z+1.4*cos(i*2)],1.18+.83*cos(i*.47),['#5b5444','#393e3b','#555049','#92836a'][i%4]);
     }
   }
 }
 // Render distant meshes at a lower cadence than the moving deck.
 const horizon=document.createElement('canvas');
 horizon.width=canvas.width;horizon.height=Math.ceil(330*scale);
 let lastCoast=-Infinity;
 function paintCoast(ms){
   if(ms<lastCoast||ms-lastCoast>=100){
     const main=ctx;
     try{
       ctx=horizon.getContext('2d');
       ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,1200,330);
       ctx.lineJoin='round';ctx.lineCap='round';coast();lastCoast=ms;
     }finally{ctx=main}
   }
   ctx.drawImage(horizon,0,0,1200,horizon.height/scale);
 }
 function gateway(){
   // Root the arch at the landing, independently of narrowing in the near spans.
   const z=154,a=camera.section(z),r=10.65;
   const pt=(u,h,d=0)=>[a.x+u*r,a.y+h+a.bank*r*u,z+d];
   const arc=(t,k,d=0)=>pt(-cos(t)*(1+k*.212),.45+(9.6+2.37*k)*sin(t),d);
   face([a.at(-1),a.at(1),camera.section(end).at(1),camera.section(end).at(-1)],'#938f80');
   for(const s of [-1,1]){
     const edge=a.at(s),outer=pt(s*1.54,0);
     face([outer,edge,[edge[0],0,z],[outer[0],0,z]],'#857f70');
     face([outer,edge,camera.section(end).at(s),pt(s*1.54,0,6.4)],'#d6ceb6');
     line([a.at(s*.86,.03),camera.section(end).at(s*.86,.03)],'#fff9d7',1);
     box(a.x+s*r*1.104,0,z+.9,1.52,a.y+.82+a.bank*r*s,1.6,'#b5b6ad','#687e84','#f5f2dc');
     for(let i=0;i<5;i++){

       disk(pt(s*(1.36+.14*cos(i*2*PI/5)),2.25+1.38*sin(i*2*PI/5)),3.4,'#f0c74c');
     }
     disk(pt(s*1.36,2.25),2.7,'#bd7336');
     line([pt(s*1.37,1.6),pt(s*1.42,.1)],'#537647',2);
   }
   for(let i=0;i<48;i++){
     const t=i*PI/48,v=(i+1)*PI/48;
     face([arc(t,0),arc(t,0,1.72),arc(v,0,1.72),arc(v,0)],'#7e9398');
     face([arc(t,0),arc(t,1),arc(v,1),arc(v,0)],'#fffef8');
     line([arc(t,1),arc(v,1)],'#73868b',.74);
   }
   ctx.save();ctx.fillStyle='#245385';ctx.font='bold 10.6px "Noto Serif CJK TC","Songti TC","Microsoft JhengHei",serif';
   ctx.textAlign='center';ctx.textBaseline='middle';
   for(let i=0;i<6;i++){
     const t=PI/2+(i-2.5)*.225,p=camera.project(arc(t,.48)),q=camera.project(arc(t+.001,.48));
     ctx.save();ctx.translate(...p);ctx.rotate(Math.atan2(q[1]-p[1],q[0]-p[0]));
     ctx.fillText('澎湖跨海大橋'[i],0,.55,11);ctx.restore();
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
 const appeared=new WeakMap();
 function paint(ms,level,row,alpha,weather){
   camera=makeModel(level,ms/1000,weather);
   ink.setTransform(scale,0,0,scale,0,0);ink.clearRect(0,0,1200,675);
   ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,1200,675);
   ctx.lineJoin='round';ctx.lineCap='round';paintCoast(ms);
   const t=Date.now(),P=camera.project,parts=[],breaks=new Set([12,end]);
   for(const [a,b] of camera.gaps){breaks.add(a);breaks.add(b)}
   // One full lane advance takes exactly one arrival interval. Linear phase keeps
   // every existing panel moving continuously; the next insertion preserves its depth.
   const push=row.length?clamp((t-row[0].birth)/3000):0;
   for(let i=0;alpha&&i<row.length;i++){
     const f=row[i],z0=near*pow(step,i-1+push),z1=z0*step;
     if(z0>=end)break;
     // The deck queue already validates freshness. Stale grayscale frames stay visible.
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
     const divisions=Math.ceil(105/z);
     const rail=Array.from({length:divisions+1},(_,j)=>camera.section(z-3*j/divisions));
     for(const side of [-.974,.974]){
       const high=.78,w=42/z;
       line([a.at(side,.13),a.at(side,high)],'#254451',max(.7,w*1.6));
       line(rail.map(p=>p.at(side,high)),'#193d49',max(1,w*2));
       line(rail.map(p=>p.at(side,high+.03)),'#f9e5b7',max(.5,w*.76));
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
     const ink=(f.down||f.stale||f.preview)?'#ffdf39':'#45ff87';
     const stamp=f.down?'離線':(f.stale?'非即時 ':f.preview?'預覽取得 ':f.stream?'直播擷取 ':'擷取 ')+new Date(f.at+28800000).toISOString().slice(5,19).replace('T',' ').replace('-','/');
     ctx.save();ctx.globalAlpha=fade;
     ctx.translate(x,y);ctx.scale(size,size);ctx.rotate(-Math.atan(section.bank));
     ctx.shadowColor='#041d30';ctx.shadowBlur=4*size;ctx.shadowOffsetY=2*size;
     ctx.strokeStyle=ink;ctx.lineWidth=1.7;
     ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-lift);ctx.stroke();
     ctx.fillStyle=ink;ctx.beginPath();ctx.arc(0,0,3,0,2*PI);ctx.fill();
     ctx.translate(0,-lift);ctx.transform(1,-.055,.08,1,0,0);
     if(!appeared.has(f))appeared.set(f,ms);
     const age=(ms-appeared.get(f))*1.25;
     ctx.textAlign='center';ctx.strokeStyle='rgba(5,24,36,.88)';
     function caption(str,h,font,color){
       ctx.font=font;ctx.lineWidth=3.6;
       if(window.decodeInk){ctx.fillStyle=color;window.decodeInk(ctx,str,0,h,age,200,true,true);return}
       ctx.strokeText(str,0,h,200);
       ctx.fillStyle=color;ctx.fillText(str,0,h,200);
     }
     caption(f.place+(f.preview?' · YT 預覽':''),-24,'bold 21px system-ui',ink);
     caption(stamp,-4,'600 16px system-ui',ink);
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
