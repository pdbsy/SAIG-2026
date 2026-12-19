'use strict';
// 美术底纹与项目文案分离。台面、合影墙和导向牌均从已确认项目绘制。
const StageGraphics=(()=>{
  const images={}, inFlight={}, cache=new Map();
  const assets={sea:'tide',bloom:'flower',park:'park',a:'indoor',b:'garden'};
  function load(id){
    if(!assets[id])return Promise.resolve();
    if(!inFlight[id])inFlight[id]=new Promise(resolve=>{
      const img=new Image();
      img.onload=()=>{images[id]=img;resolve(img);};
      img.onerror=()=>{delete inFlight[id];resolve(null);};
      img.src='art/'+assets[id]+'.png';
    });
    return inFlight[id];
  }
  function ready(s){return !assets[s.theme]||!!images[s.theme];}
  function paper(w,h){
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;
    return cv.getContext('2d',{willReadFrequently:true});
  }
  function gradient(c,x,y,u,v,...colors){
    const g=c.createLinearGradient(x,y,u,v);
    colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));return g;
  }
  function pool(c,x,y,w,h,col){
    c.save();c.translate(x,y);c.scale(w,h);
    const g=c.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');
    c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
  }
  function pattern(c,s,w,h){
    const [,ink,base,mid,gold]=Layout.themes[s.theme];
    const img=images[s.theme];
    if(img){
      // 按比例裁入可变尺寸画幅，避免日轮、花朵和合影墙被横向拉伸。
      const scale=Math.max(w/img.width,h/img.height);
      c.drawImage(img,(w-img.width*scale)/2,(h-img.height*scale)*.59,img.width*scale,img.height*scale);
      return;
    }
    c.fillStyle=gradient(c,0,0,w,h,base,ink,ink,base);c.fillRect(0,0,w,h);
    if(s.theme==='summit'){
      for(const x of [0,w]){
        pool(c,x,h*.6,.31*w,h,'#f0ab564d');
        for(let i=0;i<72;i++){
          c.strokeStyle=gradient(c,0,0,0,h,'#ba945126','#fbdca7cf','#d9ab4d2f');
          c.lineWidth=1+i%3*.5;c.beginPath();
          c.ellipse(x,h,w*(.06+i*.0034),h*(.66+i*.009),0,Math.PI,Math.PI*2);c.stroke();
        }
      }
    }else if(s.theme==='pop'){
      for(const x of [0,w]){
        c.save();c.translate(x,h*.55);
        for(let i=0;i<24;i++){
          c.rotate(Math.PI/12);c.fillStyle=gradient(c,0,0,w*.27,0,'#ffb821','#f3431d','#ec319c30');
          c.beginPath();c.moveTo(0,0);c.lineTo(w*.26,0);c.lineTo(w*.18,h*.23);c.fill();
        }
        c.restore();
      }
    }else if(s.theme==='iris'||s.theme==='bloom'){
      for(const x of [.08*w,.94*w]){
        pool(c,x,h*.52,.3*w,h,'#f7b2fe69');
        c.save();c.translate(x,h*.52);c.scale(w*.26,h*.85);
        for(let i=0;i<27;i++){
          c.rotate(2.4);const r=1-i/32;
          c.fillStyle=gradient(c,0,0,r,r,gold+'d0',mid+'b4',ink+'44');
          c.beginPath();c.ellipse(.50*r,0,r*.52,r*.21,0,0,Math.PI*2);c.fill();
        }
        c.restore();
      }
    }else{
      pool(c,w*.78,h*.31,h*.7,h*.7,gold+'70');
      c.fillStyle=gold;c.beginPath();c.arc(w*.78,h*.31,h*.142,0,Math.PI*2);c.fill();
      for(let i=0;i<13;i++){
        c.beginPath();c.moveTo(0,h);
        for(let j=0;j<=800;j++){
          const t=j/800;
          c.lineTo(w*t,h*(.64+.032*i+.08*Math.sin(16*t+i*.67)+.025*Math.cos(55*t+2*i)
            +.012*Math.sin(147*t+i)-.36*Math.pow(2*t-1,2)));
        }
        c.lineTo(w,h);c.fillStyle=gradient(c,0,.5*h,0,h,mid+'74',ink);c.fill();
        c.lineWidth=.8;c.strokeStyle=gold+'60';c.stroke();
      }
    }
  }
  function panel(s,kind){
    const point=Layout.by(s,kind), stage=kind==='S',ratio=point.w/point.h;
    const key=JSON.stringify([s.theme,s.title,s.subtitle,kind,point.w,point.h,ready(s)]);
    if(cache.has(key))return cache.get(key);
    const w=stage?2048:768,h=Math.min(1536,Math.round(w/ratio));
    const c=paper(w,h), light=s.theme==='bloom'&&ready(s);
    pattern(c,s,w,h);
    const textColor=light?'#173e36':'#fff8e7';
    // 中央标题安全区，保持中英文等比。竖牌和小尺寸牌面使用独立排版。
    pool(c,.5*w,.48*h,.42*w,.64*h,light?'#fff5dedb':'#02142056');
    const type=(str,y,size,maxWidth,spacing,bold=false)=>{
      c.save();c.textAlign='center';c.textBaseline='middle';
      c.fillStyle=textColor;
      const face=bold?'"Songti SC","STSong","SimSun",serif':'"PingFang SC","Microsoft YaHei",sans-serif';
      c.font=(bold?'700 ':'500 ')+size+'px '+face;
      c.letterSpacing=spacing+'px';
      const scale=Math.min(1,maxWidth/c.measureText(str).width);
      c.translate(w/2+spacing*scale*.5,y);c.scale(scale,scale);
      c.shadowBlur=light?0:h*.033;c.shadowColor='#04192dae';
      c.fillText(str,0,0);c.restore();
    };
    if(stage){
      type(s.title,h*.424,h*.29,w*(light?.40:.56),h*.065,true);
      type(s.subtitle,h*.672,h*.095,w*(light?.43:.52),h*.030);
      const lamps=Math.ceil(point.w/20);
      c.globalCompositeOperation='screen';
      for(let j=0;j<lamps;j++){
        const x=(j+.5)*w/lamps;
        pool(c,x,h,h*.24,h*.44,'#ffcc8160');
        pool(c,x,h,h*.082,h*.158,'#fff1b9c9');
      }
    }else if(kind==='G'){
      type('↑',h*.26,h*.33,w*.8,0);
      type('入场',h*.56,h*.17,w*.69,6,true);
      type(s.title,h*.79,h*.081,w*.73,4);
    }else{
      type(kind==='D'?'签到处':s.title,h*.43,h*.26,w*.78,12,true);
      type(kind==='D'?s.subtitle:'合影留念',h*.66,h*.094,w*.76,4);
    }
    if(cache.size>=10)cache.delete(cache.keys().next().value);
    cache.set(key,c.canvas);return c.canvas;
  }
  return {paper,pool,gradient,load,images,panel,ready};
})();
