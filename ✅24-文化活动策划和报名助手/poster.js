"use strict";
// Original, offline illustration. Keep the same composition for preview and PNG.
const inks = {
  jade: ["#173f3b","#47867c","#9ed1bd","#e8522a","#c65333","#e89150","#f8bc53"],
  terracotta: ["#562a28","#a64532","#f4cda1","#d64820","#b84125","#ed9256","#f6b14a"],
  indigo: ["#182f4a","#425a82","#a4cbe0","#d54532","#665077","#d58158","#f5ba55"]
};
const paper = "#fff2d3";
const serif = '"Songti SC","STSong","Noto Serif CJK SC",serif';
const sans = '"PingFang SC","Microsoft YaHei",sans-serif';
const scenes = new Map();
const artCache = new Map();

async function loadArt(id) {
  if(!/^[a-f0-9]{32}$/.test(id))throw Error("配图编号无效。");
  if(artCache.has(id))return artCache.get(id);
  const source=new Image();
  source.src="/art/"+id;
  try {
    await source.decode();
  } catch {
    throw Error("配图无法读取，请重新生成或恢复本地插画。");
  }
  const w=source.naturalWidth, h=source.naturalHeight;
  if(!w || !h || w*h>32000000)throw Error("配图尺寸不支持，请更换画面描述。");
  const canvas=document.createElement("canvas");
  canvas.width=1600;
  canvas.height=1040;
  const scale=Math.max(canvas.width/w,canvas.height/h);
  const ctx=canvas.getContext("2d");
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(source,(canvas.width-w*scale)/2,(canvas.height-h*scale)/2,w*scale,h*scale);
  if(artCache.size>=4)artCache.delete(artCache.keys().next().value);
  artCache.set(id,canvas);
  return canvas;
}

function artwork(poster) {
  return artCache.get(poster.image) || streetscape(poster.palette);
}

function streetscape(palette) {
  if (scenes.has(palette)) return scenes.get(palette);
  const art = document.createElement("canvas");
  art.width = 1600;
  art.height = 1040;
  const c = art.getContext("2d");
  c.scale(2,2);
  const [dark,green,sky,red,brick,clay,gold] = inks[palette];
  let seed = 24;
  const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
  function rect(x,y,w,h,fill) {
    c.fillStyle = fill;
    c.fillRect(x,y,w,h);
  }
  function circle(x,y,r,color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x,y,r,0,Math.PI*2);
    c.fill();
  }
  function path(color,points,weight=0) {
    c.beginPath();
    for (let i=0; i<points.length; i+=2) c.lineTo(points[i],points[i+1]);
    if (weight) {
      c.strokeStyle = color;
      c.lineWidth = weight;
      c.stroke();
    } else {
      c.fillStyle = color;
      c.fill();
    }
  }
  const wash = c.createLinearGradient(0,0,0,430);
  wash.addColorStop(0,paper);
  wash.addColorStop(.43,sky);
  wash.addColorStop(1,"#f7d29e");
  rect(0,0,800,520,wash);
  circle(556,156,91,red);
  for (const [x,y,w] of [[347,116,165],[493,194,200],[57,87,250],[305,236,198]]) {
    path(paper,[x,y,x+w*.65,y-8,x+w*.9,y-6,x+w,y,x+w*.2,y+1]);
    rect(x+30,y+6,w*.43,2,paper);
  }
  for (const [x,y,r] of [[361,82,15],[395,59,10],[437,81,8],[327,58,6]]) {
    path(dark,[x-r,y-r*.4,x,y,x+r,y-r*.7,x,y+4]);
  }
  for (let x=0;x<820;x+=21) {
    const h=random()*62;
    rect(x,350-h,24,85+h,green);
    rect(x+5,354-h,4,22,sky);
  }
  rect(0,402,800,118,"#e3b16b");
  path(paper,[416,402,456,402,765,520,184,520]);
  for(let i=0;i<20;i++) {
    const y=414+random()*110;
    const x=230+random()*350;
    path("#e3b16b",[x,y,x+22+random()*38,y+1],1.6);
  }
  function facade(x,y,w,h,skew,cols,levels,wall,roof) {
    c.save();
    c.translate(x,y);
    c.transform(1,skew,0,1,0,0);
    rect(0,0,w,h,wall);
    rect(-4,-8,w+8,13,dark);
    rect(-2,0,w+4,5,paper);
    if (roof) {
      path(dark,[-5,-8,w*.16,-50,w*.85,-50,w+5,-8]);
      rect(w*.25,-62,14,35,wall);
      rect(w*.25-3,-64,20,5,dark);
    }
    for(let i=0;i<110;i++){
      rect(random()*(w-12),random()*h,10,2,i%2?"#552a201f":"#ffdfaa55");
    }
    const span=w/cols;
    const floor=h/levels;
    for(let j=0;j<levels;j++){
      rect(0,j*floor+6,w,3,paper);
      for(let i=0;i<cols;i++){
        const x=(i+.5)*span;
        const r=span*.26;
        const y=floor*(j+.3)+r*.42;
        const height=floor*.54;
        circle(x,y,r+4,paper);
        rect(x-r-4,y,r*2+8,height,paper);
        circle(x,y,r,dark);
        rect(x-r,y,r*2,height,dark);
        rect(x-r+3,y+5,r*.74,height*.8,green);
        rect(x-r,y-2,2*r,3,paper);
        rect(x-1.5,y-r,3,height+r,paper);
        rect(x-r-7,y+height,r*2+14,4,dark);
      }
    }
    if(w>90){
      const y=h-floor+5;
      for(let i=0;i<12;i++){
        const l=i*w/12;
        path(i%2?paper:red,[l,y,l+w/12+.5,y,l+w/12+8,y+17,l+7,y+17]);
      }
      rect(6,y+17,w,4,dark);
    }
    c.restore();
  }
  facade(294,310,123,99,.12,5,2,clay,true);
  facade(453,310,85,117,-.18,3,2,brick,true);
  facade(176,242,139,183,.17,4,3,brick,true);
  facade(512,275,129,174,-.22,4,3,clay,true);
  facade(100,162,131,269,.34,3,3,clay,true);
  facade(-55,167,156,295,-.04,3,3,brick,true);
  facade(641,166,190,325,-.18,4,4,brick,true);
  // Octagonal cupola, stone cornices and roof finial.
  rect(198,148,99,290,brick);
  facade(199,158,96,281,.01,2,3,brick,false);
  path(dark,[183,149,201,122,215,92,243,47,249,47,281,92,292,122,312,149]);
  path(green,[197,137,216,113,244,51,233,118,232,137]);
  path(clay,[246,52,259,118,282,137,268,107]);
  rect(244,17,3,41,dark);
  circle(245,39,5,gold);
  rect(191,139,112,5,paper);
  rect(194,149,104,7,gold);
  rect(210,242,72,78,paper);
  circle(246,277,31,dark); circle(246,277,26,paper);
  path(dark,[246,259,246,277,262,283],4);
  for(let i=0;i<12;i++)circle(246+Math.sin(i*Math.PI/6)*22,277+Math.cos(i*Math.PI/6)*22,1.7,dark);
  path(dark,[0,442,390,412,149,520,0,520]);
  path(dark,[490,413,800,450,800,520,698,520]);
  function tree(x,y,r) {
    path(dark,[x,y+2,x-5,y-124,x-r*.45,y-191,x,y-146,x+r*.65,y-199,x+8,y-126,x+14,y+2]);
    for(let i=0;i<114;i++){
      const angle=random()*Math.PI*2;
      const d=Math.sqrt(random())*r;
      const dx=Math.cos(angle)*d,dy=Math.sin(angle)*d;
      circle(x+dx,y-205+dy,r*(.07+random()*.23),
        dy>r*.34 ? dark : [dark,green,green,gold][Math.floor(random()*4)]);
    }
    for(let i=0;i<110;i++){
      const dx=(random()-.5)*1.8*r;
      const dy=(random()-.5)*1.65*r;
      if(dx*dx+dy*dy<r*r)path(paper,[x+dx,y-205+dy,x+dx+3,y-207+dy],1.6);
    }
  }
  tree(7,464,145);tree(762,465,135);tree(610,438,81);
  function lamp(x,y,h) {
    rect(x-3,y-h,6,h,dark);
    rect(x-8,y-10,16,12,dark);
    path(dark,[x-11,y-h,x-18,y-h-35,x,y-h-53,x+18,y-h-35,x+11,y-h]);
    path(gold,[x-7,y-h-4,x-11,y-h-31,x+11,y-h-31,x+7,y-h-4]);
    rect(x-1,y-h-34,2,32,dark);
    circle(x,y-h-55,3,dark);
  }
  lamp(121,495,201);lamp(535,439,95);
  for (const [x,y,h,coat] of [[365,434,42,red],[383,435,46,dark],[474,429,31,dark],[492,430,33,red],[325,468,65,green]]) {
    circle(x,y-h,h*.1,dark);
    path(coat,[x-h*.1,y-h*.88,x+h*.1,y-h*.88,x+h*.19,y-h*.28,x-h*.17,y-h*.28]);
    path(dark,[x-4,y-h*.3,x-6,y,x-3,y,x,y-h*.2,x+6,y,x+8,y,x+4,y-h*.3]);
  }
  // Seeded stipple keeps the exported print texture stable.
  for (let i=0;i<27500;i++) rect(random()*800,random()*520,1.4,1.7,i%2?"#fff8df45":"#4f291522");
  scenes.set(palette,art);
  return art;
}

function linesFor(ctx, value, width) {
  const lines=[];
  let line="";
  for(const ch of value) {
    if(line && ctx.measureText(line+ch).width>width) {
      lines.push(line);
      line="";
    }
    line+=ch;
  }
  if(line) lines.push(line);
  return lines;
}

function compose(canvas,event,poster) {
  const c=canvas.getContext("2d");
  c.setTransform(canvas.width/800,0,0,canvas.height/1120,0,0);
  const [ink,, ,accent]=inks[poster.palette];
  c.fillStyle=paper;
  c.fillRect(0,0,800,1120);
  c.drawImage(artwork(poster),0,308,800,520);
  function label(value,x,y,size,color=ink,face=sans,weight=600) {
    c.fillStyle=color;
    c.font=weight+" "+size+"px "+face;
    c.fillText(value,x,y);
  }
  function block(value,y,height,width,maxSize,maxLines,face,weight) {
    let size=maxSize,lines;
    do {
      c.font=weight+" "+size+"px "+face;
      lines=linesFor(c,value,width);
      if(lines.length<=maxLines && lines.length*size*1.1<=height) break;
      size-=1;
    } while(size>10);
    c.fillStyle=ink;
    const baseline=y+(height-size*1.1*lines.length)/2+size*.92;
    lines.forEach((line,i)=>c.fillText(line,51,baseline+i*size*1.1,width));
  }
  label("江  岸  有  约    /    "+event.category,51,59,24);
  c.fillStyle=accent;
  c.fillRect(51,78,698,3);
  c.textAlign="right";
  label("WUHAN   ·   JIANG’AN",749,58,20,accent,"Georgia,serif");
  c.textAlign="left";
  block(poster.headline,87,150,700,82,3,serif,900);
  block(poster.subtitle,239,62,700,31,2,sans,500);
  const [day,time]=event.start.split("T");
  const until=event.end.slice(0,10)===day?"":"次日 ";
  label(day.replaceAll("-","."),51,908,57,ink,"Georgia,serif",700);
  c.textAlign="right";
  label(time+" – "+until+event.end.slice(11),749,905,34);
  c.textAlign="left";
  block(event.venue,920,75,700,29,3,sans,600);
  c.fillStyle=ink;
  c.fillRect(0,1009,800,111);
  label("免费参加  ·  限 "+event.capacity+" 人",51,1058,30,paper);
  c.textAlign="right";
  const hosted=document.documentElement.hasAttribute("data-hosted");
  label(hosted?"受邀参与者请通过活动链接报名":"江岸有约  →  参与者报名",749,1058,hosted?21:25,paper);
  c.textAlign="left";
  const credit=artCache.has(poster.image)?"AI 生成配图 · Qwen Image":"原创程序插画";
  label((hosted?(state.phase==="draft"?"样例草稿":"江岸有约"):"虚构活动")+"   /   "+(event.mode.includes("AI")?"AI 云端文案":"本地规则排版 · AI 辅助设计")+"   /   "+credit,51,1095,18,paper,sans,400);
}

