'use strict';
const Drawing=(()=>{
  const {themes,by,meter,seats,path,clamp,names}=Layout;
  const W=1200,H=760;
  const fonts='"PingFang SC","Microsoft YaHei",sans-serif';
  function init(canvas,scale=2) {
    canvas.width=W*scale;canvas.height=H*scale;
    const c=canvas.getContext('2d');
    c.scale(scale,scale);
    c.imageSmoothingQuality='high';
    return c;
  }
  function box(c,x,y,w,h,color,r=0){
    c.fillStyle=color;c.beginPath();if(r)c.roundRect(x,y,w,h,r);else c.rect(x,y,w,h);c.fill();
  }
  function shape(c,points,color,lineWidth=0) {
    c.beginPath();for(const [x,y] of points)c.lineTo(x,y);
    if(lineWidth){c.lineWidth=lineWidth;c.strokeStyle=color;c.stroke();}
    else {c.closePath();c.fillStyle=color;c.fill();}
  }
  function oval(c,x,y,rx,ry,color,angle=0){
    c.beginPath();c.ellipse(x,y,rx,ry,angle,0,Math.PI*2);c.fillStyle=color;c.fill();
  }
  function txt(c,x,y,value,size,color,weight=500,align='center',maxWidth=1200,serif=false) {
    c.fillStyle=color;c.font=weight+' '+size+'px '+(serif?'"Songti SC",STSong,serif':fonts);
    c.textAlign=align;c.textBaseline='middle';c.fillText(value,x,y,maxWidth);
  }
  function grad(c,x1,y1,x2,y2,...stops) {
    const g=c.createLinearGradient(x1,y1,x2,y2);
    stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));return g;
  }
  function radial(c,x,y,r,color) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color+'ad');g.addColorStop(1,color+'00');oval(c,x,y,r,r,g);
  }
  function camera(s){
    const [cx,top,back,front,bottom,height]=s.camera;
    const factor=back/front;
    return (x,y,z=0)=>{
      const t=y/s.d, q=t*factor/(1-t+t*factor), width=(back+(front-back)*q)*W/100;
      return [cx*12+(x/s.w-.5)*width,(top+(bottom-top)*q)*7.6-(z/s.w)*width*height/100];
    };
  }
  function flower(c,x,y,r,a,b,rot){
    c.save();c.translate(x,y);c.rotate(rot);
    for(let j=0;j<8;j++) {
      c.rotate(Math.PI/4);
      oval(c,0,r*.49,r*.22,r*.51,grad(c,0,0,r*.3,r,a,b));
      shape(c,[[0,r*.2],[0,r*.92]],'#ffffff50',.9);
    }
    oval(c,0,0,r*.22,r*.22,'#ffdf70');
    for(let k=0;k<19;k++)oval(c,Math.cos(k*2.4)*r*.04*Math.sqrt(k),Math.sin(k*2.4)*r*.04*Math.sqrt(k),r*.017,r*.017,'#d9943c');
    c.restore();
  }
  function waves(c,w,h,theme) {
    const [,ink,base,mid,gold]=theme;
    const sun=h*.41;
    radial(c,w*.72,h*.35,h*.63,gold);
    oval(c,w*.72,h*.36,sun*.71,sun*.71,grad(c,0,0,0,h*.68,'#fff9e8',gold,gold+'00'));
    for(let n=0;n<3;n++){
      const y=h*(.45+n*.11),dy=h*(.3-n*.04);
      const curve=(offset)=>{
        c.beginPath();c.moveTo(-2,y+offset);
        c.bezierCurveTo(w*.26,y-dy+offset,w*.35,h*1.22+offset,w*.64,h*.75+offset);
        c.bezierCurveTo(w*.92,h*.41+offset,w*.91,y+offset,w*1.05,y-dy+offset);
      };
      curve(0);c.lineTo(w+10,h+2);c.lineTo(-2,h+2);c.closePath();
      c.fillStyle=grad(c,0,0,w,h,n===0?mid:base,ink,n===1?mid:base);c.fill();
      for(let i=0;i<25;i++) {
        curve(i*h*.012);c.strokeStyle=(n===2?gold:'#ffffff')+(i===0?'d9':'4f');
        c.lineWidth=(i===0?1.6:.5);c.stroke();
      }
    }
    for(let i=0;i<9;i++){
      const x=w*(.07+.019*i),y=h*(.29-.12*Math.cos(i*.75));
      shape(c,[[x-4,y-3],[x,y],[x+6,y-3]],gold,1.1);
    }
  }
  function artwork(c,s,x,y,w,h,kind) {
    const theme=themes[s.theme], [,ink,base,mid,gold]=theme;
    c.save();c.translate(x,y);c.beginPath();c.rect(0,0,w,h);c.clip();
    box(c,0,0,w,h,grad(c,0,0,w,h,mid,base,ink,base));
    radial(c,w*.32,0,h*.86,mid);
    if(s.theme==='sea'||s.theme==='fern') waves(c,w,h,theme);
    else {
      for(let i=0;i<5;i++) {
        oval(c,w*(.15+i*.2),h*1.35,h*.71,h*.69,[base,ink,mid,ink,base][i]+'80');
      }
      flower(c,w*.06,h*.18,h*.48,base,gold,.25);
      flower(c,w*.18,h*.87,h*.33,gold,mid,.12);
      flower(c,w*.96,h*.68,h*.62,mid,gold,.34);
      flower(c,w*.78,h*.15,h*.25,mid,'#fff5e0',.3);
      flower(c,w*.83,h*.74,h*.17,ink,base,.15);
    }
    c.shadowColor='#17151f5a';c.shadowOffsetY=1.5;c.shadowBlur=5;
    if(kind==='S') {
      const size=Math.min(h*.335,w*.48/Array.from(s.title).length);
      txt(c,w*.5,h*.16,s.subtitle.includes('开幕')?'✦   开 幕 盛 典   ✦':'✦   欢 迎 莅 临   ✦',h*.063,gold,600,'center',w*.42);
      txt(c,w*.5,h*.431,s.title,size,'#fffdf4',700,'center',w*.55,true);
      txt(c,w*.5,h*.695,s.subtitle.split('').join(' '),h*.082,'#fff',600,'center',w*.50);
      shape(c,[[w*.437,h*.84],[w*.563,h*.84]],gold,1.4);
      for(let i=1;i<5;i++)radial(c,w*i/5,h*1.04,h*.20,'#fff4ce');
    } else {
      box(c,0,0,w,h,ink+'50');
      if (kind==='G') {
        txt(c,w*.5,h*.23,'↑',Math.min(w*.65,h*.37),'white',600);
        txt(c,w*.5,h*.55,'入场',w*.3,'white',650);
        txt(c,w*.5,h*.80,s.title,w*.14,gold,600,'center',w*.8);
      } else {
        txt(c,w*.5,h*.40,kind==='P'?s.title:'签 到 处',Math.min(w*.145,h*.28),'white',700,'center',w*.77,true);
        txt(c,w*.5,h*.65,kind==='P'?'合 影 留 念':s.subtitle,h*.105,'white',550,'center',w*.75);
      }
    }
    c.restore();
  }
  function chair(c,x,y,w,direction,accent) {
    // 从观众席后方观察。坐面朝远端，近侧可见椅背及交叉钢架。
    c.save();c.translate(x,y);c.scale(w/30,w/30);
    const dx=direction*4;
    for (const u of [-12,12]){
      const tube=[ [u+dx,-5],[u,-23],[u,-42] ];
      shape(c,tube,'#242426',2.3);shape(c,tube,'#b0ada1',.9);
      shape(c,[[u,-1],[u+dx,-25]],'#353436',2.3);
      shape(c,[[u+.4,-2],[u+.4+dx,-25]],'#b5b0a7',.8);
      oval(c,u,0,1.5,1,'#202022');
    }
    shape(c,[[-12,-5],[12,-5]],'#474746',1.4);
    shape(c,[[-15,-23],[15,-23],[15+dx,-28],[-15+dx,-28]],'#fffbee');
    box(c,-15,-24,30,4,grad(c,0,-24,0,-20,'#dbd4c2','#93897a'),1);
    box(c,-14,-45,28,17,grad(c,-14,-45,14,-29,'#a19c8e','#f1eadb','#807869'),3.5);
    box(c,-14,-46,28,16,grad(c,-14,-46,14,-30,'#faf8f1','#dbd5ca','#b7ad9f'),3);
    box(c,-4,-44,8,1.8,'#78736b',.7);
    box(c,-14,-37,28,3,accent);
    box(c,-2,-38,4,5,accent,1);
    c.restore();
  }
  function effect(canvas,s,photo,scale=2,bounds=false) {
    const c=init(canvas,scale), project=camera(s), [,ink,base,,gold]=themes[s.theme];
    if(photo) {
      const scale=Math.max(W/photo.width,H/photo.height);
      c.drawImage(photo,(W-photo.width*scale)/2,(H-photo.height*scale)/2,photo.width*scale,photo.height*scale);
    } else {
      box(c,0,0,W,H,grad(c,0,0,0,H,'#bbcbd2','#f5f2e7','#cec2ac'));
      txt(c,W/2,140,'请添加可用的场地照片',28,'#27353a');
    }
    box(c,0,0,W,H,grad(c,0,0,0,H,'#191b2438','#1822280f','#17142230'));
    const footprint=(p,z=0)=>[[p.x,p.y],[p.x+p.w,p.y],[p.x+p.w,p.y+p.d],[p.x,p.y+p.d]].map(([x,y])=>project(x,y,z));
    // 逐排由远及近绘制。地台、桌面、灯具和背板使用同一投影。
    if(Layout.issues(s).length){
      box(c,0,0,W,H,'#0d18236b');
      txt(c,W*.5,H*.46,'点位存在冲突，请调整平面图',32,'white',650);
      txt(c,W*.5,H*.56,'暂停生成效果示意  ·  AI 生成素材',20,'white',500);
      return;
    }
    const objects=[];
    for(const p of s.points){
      if('XY'.includes(p.id)||(s.standing&&'LR'.includes(p.id)))continue;
      if('LR'.includes(p.id)){
        const cols=Math.floor(p.w/7);
        const count=Math.min(seats(s,p.id),Layout.capacity(p));
        for(let i=0;i<count;i++){
          const row=Math.floor(i/cols),n=Math.min(cols,count-row*cols);
          objects.push({id:'chair',x:p.x+(p.w-n*7)/2+(i%cols+.5)*7,y:p.y+row*9+6,d:0});
        }
      }else objects.push(p);
    }
    c.save();c.beginPath();c.rect(0,0,W,H);c.clip();
    // 阴影先于远近物件绘制，避免在前排椅背上叠加后排脚影。
    c.save();
    for(const p of s.points.filter(p=>!s.standing&&'LR'.includes(p.id))){
      c.shadowColor='#1913119a';c.shadowBlur=27;c.shadowOffsetX=6;c.shadowOffsetY=7;
      shape(c,footprint(p),'#201d1b33');
    }
    c.restore();
    for(const p of objects.filter(p=>p.id==='chair')){
      const [cx,cy]=project(p.x,p.y);
      const width=project(p.x+4.8,p.y)[0]-cx;
      oval(c,cx+width*.15,cy-1,width*.73,width*.19,'#17130f55',-.11);
      oval(c,cx,cy,width*.52,width*.11,'#0b09073a',-.03);
    }
    for(const p of objects.sort((a,b)=>(a.y+a.d)-(b.y+b.d))){
      const {x,y,w,d,h,id}=p;
      if(id==='chair'){
        const [cx,cy]=project(x,y);
        chair(c,cx,cy,project(x+4.8,y)[0]-cx,(s.camera[0]*12-cx)/400,ink);continue;
      }
      c.save();c.shadowColor='#151312d9';c.shadowBlur=22;c.shadowOffsetY=11;c.shadowOffsetX=6;
      shape(c,footprint(p),'#171410b0');c.restore();
      const ground=footprint(p);
      shape(c,[ground[2],ground[3]],'#17120f9c',4);
      const thick=id==='S'?4:id==='D'?h:0;
      if (thick) {
        const [A,B,C,D]=footprint(p), [a,b,f,e]=footprint(p,thick);
        shape(c,[A,D,e,a],ink);shape(c,[B,C,f,b],ink);
        shape(c,[a,b,f,e],grad(c,...a,...f,id==='S'?base:'#fefcf7',id==='S'?ink:'#d6d4c8'));
        if(id==='D'){
          artwork(c,s,e[0],e[1],f[0]-e[0],D[1]-e[1],id);
          const xx=a[0]*.25+b[0]*.75;
          box(c,xx-6,a[1]-17,12,20,'#d3d5c7',4);
          for(let n=0;n<13;n++) oval(c,xx+Math.sin(n*3.9)*n,a[1]-23-Math.cos(n*3.9)*n,5,6,['#bcc49a',gold,'#fcf1da'][n%3]);
          continue;
        }
        shape(c,[e,f,C,D],grad(c,0,e[1],0,C[1],base,ink));
        shape(c,[e,f],gold,2);
        shape(c,[D,C],ink,2);
        for(let j=0;j<w;j+=20){
          const top=project(x+j,y+d,4),bot=project(x+j,y+d);
          shape(c,[top,bot],'#13202547',1.4);
        }
        shape(c,[D,C],'#10132599',3);
        shape(c,[a,b],gold,2);
      }
      const ty=id==='S'?y+3:id==='G'?y+d-1:y+d*.5;
      const [left,bottom]=project(x,ty,thick), right=project(x+w,ty,thick)[0], top=project(x,ty,h+thick)[1];
      const ww=right-left,hh=bottom-top;
      const offset=id==='S'?0:left<600?6:-6, edge=left<600?right:left;
      if(id==='S'){
        const backLeft=project(x,y,h+thick),backRight=project(x+w,y,h+thick);
        shape(c,[backLeft,backRight,[right,top],[left,top]],'#c9c6bd');
        shape(c,[backLeft,backRight],'#f5f3e8',2);
        shape(c,[[left,bottom+4],[right,bottom+4]],'#10142b99',6);
      }
      shape(c,[[edge,top],[edge+offset,top+1],[edge+offset,bottom-1],[edge,bottom]],ink);
      if(id!=='S') {
        shape(c,footprint({...p,d:d*.9},.4),'#444342');
      }
      artwork(c,s,left,top,ww,hh,id);
      shape(c,[[left,top],[right,top]],'#ffffff81',1.7);
      shape(c,[[left,bottom],[right,bottom]],'#16181b75',2);
      if(id==='S'){
        const lamps=Math.ceil(w/20);
        for(let i=0;i<lamps;i++){
          const [lx,ly]=project(x+w*(i+.5)/lamps,y+6,4);
          box(c,lx-6,ly-6,12,7,'#22252b',1.6);
          oval(c,lx,ly-6,5,2,'#ffffdf');
          radial(c,lx,ly-6,17,gold);
        }
      }
    }
    c.restore();
    if(bounds){
      const corners=footprint({x:0,y:0,w:s.w,d:s.d});
      c.setLineDash([9,7]);shape(c,[...corners,corners[0]],'#ffec56',4);c.setLineDash([]);
      for(const p of corners)oval(c,...p,7,7,'#ffec56');
    }
    box(c,0,H-92,W,92,grad(c,0,H-92,0,H,'#080f1800','#080f186e'));
    box(c,23,22,230,39,'#111a25bd',20);
    txt(c,138,42,'效果示意  ·  AI 生成素材',18,'white',600);
    const tag=(s.standing?Layout.countLabel(s)+' · ':'')+'前景遮挡未核实';
    box(c,23,68,s.standing?249:145,31,'#111a25b5',15);
    txt(c,39,84,tag,15,'white',500,'left');
    box(c,0,H-40,W,40,'#080f18b0');
    txt(c,W-26,H-20,s.title+'   /   '+s.subtitle,17,'#fff',550,'right',405);
    const info=Layout.credit(s,'photo').split(' · ');
    txt(c,19,H-28,info.slice(0,2).join(' · '),14,'#fff',480,'left',W-38);
    txt(c,19,H-11,info.slice(2).join(' · '),13,'#eef0ed',430,'left',W-38);
  }
  function frame(s) {
    const k=Math.min(832/s.w,566/s.d);
    return {k,x:492-s.w*k/2,y:368-s.d*k/2,w:s.w*k,h:s.d*k};
  }
  const colors={S:'#2d5496',L:'#167f77',R:'#167f77',D:'#c3582f',G:'#996518',P:'#86569d',X:'#9f443e',Y:'#ad4433'};
  function plan(canvas,s,underlay,chosen='',scale=2,blank=false) {
    const c=init(canvas,scale),{x,y,w,h,k}=frame(s),ink='#263647',muted='#647685';
    box(c,0,0,W,H,'#fafbf9');
    txt(c,33,28,s.title+(blank?'  /  场地原始平面图':'  /  平面点位图'),21,ink,700,'left',430);
    txt(c,923,28,'原点为左上角   ·   米',16,muted,500,'right');
    box(c,x,y,w,h,'#ffffff');
    if(underlay){
      const [sx,sy,sw,sh]=s.planBox;
      c.globalAlpha=.63;
      c.drawImage(underlay,underlay.width*sx/100,underlay.height*sy/100,underlay.width*sw/100,underlay.height*sh/100,x,y,w,h);
      c.globalAlpha=1;
    }
    for(let i=0;i<s.w;i+=10) shape(c,[[x+i*k,y],[x+i*k,y+h]],i%50?'#66758321':'#6675833d',1);
    for(let j=0;j<s.d;j+=10) shape(c,[[x,y+j*k],[x+w,y+j*k]],j%50?'#66758321':'#6675833d',1);
    for(const p of Layout.pillars(s)){
      box(c,x+p.x*k,y+p.y*k,p.w*k,p.d*k,'#5d6872',3);
      txt(c,x+(p.x+6)*k,y+(p.y+6)*k,p.id,12,'white',650,'center',p.w*k-3);
    }
    const lane=path(s), left=x+lane.x*k, mid=left+lane.w*k/2;
    const visible=blank?s.points.filter(p=>'XY'.includes(p.id)):s.points;
    if(blank){lane.y=0;lane.d=s.d;}
    box(c,left,y+lane.y*k,lane.w*k,lane.d*k,'#fbe2ae82');
    c.setLineDash([6,6]);shape(c,[[mid,y+h],[mid,y+lane.y*k+12]],'#c18b34',2);c.setLineDash([]);
    shape(c,[[mid-7,y+lane.y*k+21],[mid,y+lane.y*k+8],[mid+7,y+lane.y*k+21]],'#c18b34',2);
    for(const p of visible) {
      const {id}=p,l=x+p.x*k,t=y+p.y*k,bw=p.w*k,bh=p.d*k,color=colors[id];
      box(c,l,t,bw,bh,color+(id==='S'?'df':'25'));
      if('XY'.includes(id)){
        c.save();c.beginPath();c.rect(l,t,bw,bh);c.clip();
        for(let i=-bh;i<bw;i+=9)shape(c,[[l+i,t],[l+i+bh,t+bh]],'#9f443e48',2);
        c.restore();
      }
      if(!s.standing&&'LR'.includes(id)){
        const cols=Math.floor(p.w/7),count=Math.min(seats(s,id),Layout.capacity(p));
        for(let i=0;i<count;i++) {
          const row=Math.floor(i/cols),n=Math.min(cols,count-row*cols);
          box(c,l+((p.w-n*7)/2+(i%cols)*7+1.1)*k,t+(row*9+2)*k,4.8*k,4.8*k,color+'75',2);
        }
      }
      c.strokeStyle=id===chosen?'#ff6a30':color;c.lineWidth=id===chosen?4:1.7;c.strokeRect(l,t,bw,bh);
      const label=id+(bw>103?' · '+Layout.displayName(s,id):'');
      const lines=bw>=120&&bh>=62;
      const textH=lines?54:24;
      if(id!=='S'&&bw>=40&&bh>=28)box(c,l+bw/2-Math.min(bw-6,138)/2,t+(bh-textH)/2,Math.min(bw-6,138),textH,'#ffffffde',5);
      const textColor=id==='S'?'#fff':color;
      txt(c,l+bw/2,t+bh/2-(lines?10:0),label,17,textColor,650,'center',Math.max(bw-4,14));
      if(lines) txt(c,l+bw/2,t+bh/2+12,meter(p.w)+' × '+meter(p.d)+' m',15,textColor,500);
    }
    shape(c,[[left,y+h],[x,y+h],[x,y],[x+w,y],[x+w,y+h],[left+lane.w*k,y+h]],ink,3);
    for(const d of [0,w])shape(c,[[x+d,y-22],[x+d,y-5]],muted,1);
    shape(c,[[x,y-15],[x+w,y-15]],muted,1);
    box(c,x+w/2-45,y-28,90,25,'#fafbf9');txt(c,x+w/2,y-15,meter(s.w)+' m',17,ink,650);
    c.save();c.translate(x-17,y+h/2);c.rotate(-Math.PI/2);
    shape(c,[[-h/2,0],[h/2,0]],muted,1);
    for(const d of [-h/2,h/2])shape(c,[[d,-8],[d,8]],muted,1);
    box(c,-45,-13,90,25,'#fafbf9');txt(c,0,0,meter(s.d)+' m',17,ink,650);c.restore();
    txt(c,mid,y+h+21,'↑ 入口 · 通道 '+meter(lane.w)+' m',17,'#986528',650);
    shape(c,[[958,54],[958,690]],'#d9e0e5',1);
    txt(c,986,88,blank?'场地限制 / 米':'点位及占地 / 米',19,ink,650,'left');
    visible.forEach((p,i)=>{
      const yy=130+i*63;
      box(c,985,yy-14,30,30,colors[p.id],7);
      txt(c,1000,yy+1,p.id,16,'white',650);txt(c,1026,yy,Layout.displayName(s,p.id)+('LR'.includes(p.id)?' '+seats(s,p.id)+(s.standing?'人':'席'):''),17,ink,650,'left');
      txt(c,1026,yy+24,meter(p.w)+' × '+meter(p.d),16,muted,500,'left');
    });
    if(blank){
      [['可用净高',meter(s.h)+' m'],['中央通道',meter(s.aisle)+' m'],['可用矩形面积',s.w*s.d/100+' ㎡']].forEach(([label,value],i)=>{
        txt(c,986,230+i*81,label,16,muted,500,'left');
        txt(c,986,260+i*81,value,21,ink,650,'left');
      });
      txt(c,986,530,'虚构尺寸 · 入口在下方',16,muted,500,'left');
    }
    if(Layout.pillars(s).length)txt(c,983,612,'柱位估算 · 预留 1.2 × 1.2',14,muted,500,'left',205);
    box(c,988,656,k*20,5,ink);txt(c,988,638,'2 m',14,muted,600,'left');
    txt(c,32,726,(underlay?'已叠加本地底图 · 人工标定':'自绘基准平面 · 每格 1 米')+'    /    布置示意 · AI 生成素材',16,muted,500,'left');
    txt(c,1169,726,'尺寸按录入值，施工前复尺',16,muted,500,'right');
  }
  return {effect,plan,frame,W,H};
})();
