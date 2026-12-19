'use strict';
// 三维、照片与 AI 概念图分离。只有已确认的三维或照片视图可进入工程交付。
const sceneCanvas=$('scene');
const graphicsTasks=new Map();
function prepareArt(key){
  if(graphicsTasks.has(key))return graphicsTasks.get(key);
  const pending=StageGraphics.load(key).then(img=>{
    if(!img)return;
    if((s.theme===key||key==='park'&&s.key==='b')&&graphicsLoaded(s))paint();
  });
  graphicsTasks.set(key,pending);return pending;
}
function graphicsLoaded(project){
  return StageGraphics.ready(project)&&(project.key!=='b'||!!StageGraphics.images.park);
}
function loadGraphics(project){
  return Promise.all([prepareArt(project.theme),...(project.key==='b'?[prepareArt('park')]:[])]);
}
function paintView(){
  const mode=Studio.mode(s),rendered=Studio.draw(sceneCanvas,s,current().photo,innerWidth<600?.75:1.2);
  const supported=Studio.available();
  if(!graphicsLoaded(s))loadGraphics(s);
  for(const button of all('[data-view]')){
    button.setAttribute('aria-pressed',button.dataset.view===(supported?mode:'photo'));
    button.disabled=!supported&&button.dataset.view!=='photo';
  }
  $('layoutIdea').textContent=Layout.styles[s.theme][1];
  $('photoHint').hidden=rendered;
  $('cameraOpen').hidden=rendered;
  $('viewHint').textContent=!supported?'设备未启用 WebGL 2，已切换照片合成。':
    issues(s).length?'请先在平面点位处理冲突。':
    !rendered?'按地面边界校准，前景遮挡需复核。':
    mode==='edit'?'拖动点位调整位置，松开时检查通道和重叠。':
    '拖动转向，点击后滚轮缩放。装修和景观仅作示意，不计入报价。';
  $('orbitUndo').hidden=mode!=='edit'||!rendered;
  $('orbitUndo').disabled=!changes().length;
  document.querySelector('.lensTools').hidden=!rendered;
  sceneCanvas.style.touchAction=rendered?'none':'auto';
  sceneCanvas.style.cursor=rendered?(mode==='edit'?'move':'grab'):'auto';
  sceneCanvas.dataset.lens=mode;
}
for(const btn of all('[data-view]'))btn.onclick=()=>{
  s.view=btn.dataset.view;delete s.orbit;stopCompare();render();
};
for(const btn of all('[data-theme]')){
  const title=Studio.presets[btn.dataset.theme];
  btn.title=title+' · '+Layout.themes[btn.dataset.theme][0];
  btn.lastChild.textContent=title;
}
$('previewLayout').onclick=()=>{
  if(unsaved()){notify('请先生成已修改的需求');return;}
  const next=Layout.styledPlan(s),conflicts=issues(next);
  const moved=next.points.filter(p=>p.x!==by(s,p.id).x||p.y!==by(s,p.id).y);
  const msg=conflicts.length?'此建议与当前场地不兼容，未更改点位。'+conflicts.join('。'):
    !moved.length?'当前已采用该排位。':
    '将移动 '+moved.map(p=>Layout.displayName(s,p.id)).join('、')+'。尺寸与总价保持不变，可撤销。';
  show('排位建议 · '+Layout.styles[s.theme][0],'<p>'+Layout.styles[s.theme][1]+
    '</p><canvas id="styleMap" aria-label="建议排位预览"></canvas><p class="'+(conflicts.length?'error':'mini')+'">'+
    esc(msg)+'</p><div class="twins"><button id="keepLayout">保留原位</button><button id="applyLayout" class="primary">应用排位</button></div>',true);
  Drawing.plan($('styleMap'),next,current().plan,'',1.25);
  $('keepLayout').onclick=()=>dialog.close();
  $('applyLayout').disabled=!!conflicts.length||!moved.length;
  $('applyLayout').onclick=()=>{
    record();s.points=next.points;s.planReviewed=false;
    s.view=Studio.available()?'edit':'photo';delete s.orbit;stopCompare();dialog.close();
    if(s.view==='photo')tab='plan';render();notify('排位已应用，可撤销');
  };
};
$('orbitUndo').onclick=()=>$('undo').click();
$('homePose').onclick=()=>{delete s.orbit;stopCompare();paint();};
let animation=0,gesture=null;
function redrawSoon(){
  if(!animation)animation=requestAnimationFrame(()=>{
    animation=0;
    if(tab==='effect'&&!original&&Studio.mode(s)!=='photo')Studio.draw(sceneCanvas,s,current().photo,gesture?.kind==='turn'?.67:1.2);
  });
}
function moveLens(dx,dy,factor=1){
  if(original||sceneCanvas.dataset.engine!=='3d')return;
  const [x,y,z]=Studio.orbit(s),front=Studio.mode(s)==='audience';
  const turn=front?clamp(x+dx,-40,40):((x+dx+540)%360)-180;
  s.orbit=[turn,front?clamp(y+dy,-6,20):clamp(y+dy,12,87),clamp(z*factor,.65,2.5)];
  redrawSoon();
}
$('zoomPlus').onclick=()=>moveLens(0,0,1.12);
$('zoomMinus').onclick=()=>moveLens(0,0,1/1.12);
sceneCanvas.onwheel=e=>{
  if(original||sceneCanvas.dataset.engine!=='3d'||e.ctrlKey||document.activeElement!==sceneCanvas)return;
  e.preventDefault();moveLens(0,0,e.deltaY<0?1.08:1/1.08);
};
sceneCanvas.onkeydown=e=>{
  if(e.metaKey||e.ctrlKey||e.altKey||original||sceneCanvas.dataset.engine!=='3d')return;
  const keys={ArrowLeft:[-4,0],ArrowRight:[4,0],ArrowUp:[0,2],ArrowDown:[0,-2],'+':[0,0,1.12],'-':[0,0,1/1.12]};
  if(Object.hasOwn(keys,e.key)){e.preventDefault();moveLens(...keys[e.key]);}
  if(e.key==='Home'){e.preventDefault();$('homePose').click();}
};
function floorPoint(e){
  const r=sceneCanvas.getBoundingClientRect();
  return Studio.hit((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
}
sceneCanvas.onpointerdown=e=>{
  if(gesture||original||sceneCanvas.dataset.engine!=='3d'||e.button!==0)return;
  sceneCanvas.focus({preventScroll:true});
  const base={pointer:e.pointerId,project:s,view:Studio.mode(s)};
  if(Studio.mode(s)==='edit'){
    if(unsaved()){notify('请先生成已修改的需求');return;}
    const hit=floorPoint(e);
    if(!hit)return;
    const [x,y]=hit;
    const p=s.points.find(p=>x>=p.x&&x<=p.x+p.w&&y>=p.y&&y<=p.y+p.d);
    if(!p){notify('请从点位的地面范围内开始拖动');return;}
    gesture={...base,kind:'move',p,x,y,startX:p.x,startY:p.y,candidate:null};
  }else gesture={...base,kind:'turn',x:e.clientX,y:e.clientY};
  sceneCanvas.setPointerCapture(e.pointerId);
};
sceneCanvas.onpointermove=e=>{
  if(!gesture||e.pointerId!==gesture.pointer||s!==gesture.project||gesture.view!==Studio.mode(s))return;
  const g=gesture;
  if(g.kind==='turn'){
    const k=Studio.mode(s)==='audience'?.075:.28;
    moveLens((g.x-e.clientX)*k,(e.clientY-g.y)*k);
    g.x=e.clientX;g.y=e.clientY;return;
  }
  const hit=floorPoint(e);if(!hit)return;
  const {p}=g;
  const q={...p,x:clamp(Math.round(g.startX+hit[0]-g.x),0,s.w-p.w),
    y:clamp(Math.round(g.startY+hit[1]-g.y),0,s.d-p.d)};
  g.candidate=q;
  const conflict=issues({...s,points:s.points.map(o=>o===p?q:o)})[0];
  const c=sceneCanvas.getContext('2d');
  if(!g.original)g.original=c.getImageData(0,0,sceneCanvas.width,sceneCanvas.height);
  c.putImageData(g.original,0,0);c.beginPath();
  for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
    const [x,y]=Studio.project(q.x+u*q.w,q.y+v*q.d);
    c.lineTo(x*sceneCanvas.width,y*sceneCanvas.height);
  }
  c.closePath();c.lineWidth=3;c.strokeStyle=conflict?'#ff7968':'#56f3ce';
  c.fillStyle=c.strokeStyle+'6a';c.fill();c.stroke();
  $('viewHint').textContent=conflict?conflict+'，松开还原':Layout.displayName(s,p.id)+'　左距 '+q.x/10+' 米　上距 '+q.y/10+' 米';
};
function finishGesture(e){
  if(!gesture||e.pointerId!==gesture.pointer)return;
  const g=gesture;gesture=null;
  if(s!==g.project||g.view!==Studio.mode(s)||tab!=='effect')return;
  if(g.kind==='turn'){redrawSoon();return;}
  const {candidate:q,p}=g;
  if(q&&e.type==='pointerup'&&(q.x!==p.x||q.y!==p.y)){
    const conflict=issues({...s,points:s.points.map(o=>o===p?q:o)})[0];
    if(conflict)notify(conflict+'，位置已还原');
    else{
      record();Object.assign(p,q);selection=p.id;
      if('XY'.includes(p.id))s.planReviewed=false;
      notify('已移动'+Layout.displayName(s,p.id)+'，可撤销');
    }
  }
  render();
}
sceneCanvas.onpointerup=sceneCanvas.onpointercancel=sceneCanvas.onlostpointercapture=finishGesture;
window.addEventListener('stage-context',()=>{if(!document.body.hidden)paint();});

function conceptInputs(project){
  const side=id=>{
    const p=by(project,id);
    return !p?'none':(p.x+p.w/2<project.w/2?'left':'right');
  };
  const stage=by(project,'S');
  return {scene:project.key,theme:project.theme,arrangement:project.standing?'standing':'seated',
    scale:project.people<=60?'small':project.people<=150?'medium':'large',
    aisle:project.aisle>=30?'wide':'normal',desk:side('D'),wall:side('P'),sign:side('G'),
    backdrop:stage.w/stage.h>3.4?'wide':'regular'};
}
function conceptArt(img,generated){
  const cv=$('lookbook');
  const w=img.naturalWidth,h=img.naturalHeight;cv.width=w;cv.height=h;
  const c=cv.getContext('2d');c.drawImage(img,0,0);
  c.fillStyle=StageGraphics.gradient(c,0,h*.917,0,h,'#00000000','#0a0b12ce');
  c.fillRect(0,h*.917,w,h*.083);
  c.font='500 '+Math.round(w*.0135)+'px "PingFang SC",sans-serif';c.fillStyle='white';
  c.fillText('场记    /    AI 生成 · '+(generated?'概念示意':'预设概念样张')+'    ·    不作为点位或报价依据',w*.02,h*.977,w*.95);
  cv.hidden=false;
  $('conceptSave').disabled=false;
  $('conceptSave').onclick=()=>cv.toBlob(file=>{if(file)saveBlob(file,generated?'AI-概念示意.png':'AI-预设概念样张.png');});
}
let conceptBusy=false;
$('concept').onclick=async()=>{
  const scene=s.key,values=conceptInputs(s),canGenerate=config.image&&localMode;
  const title=scene==='a'?'潮起新境 · 室内':'花开在野 · 户外';
  show('AI 概念图','<p id="conceptStatus">'+title+'预设样张，仅供选风格。不会随点位和文字改变。</p>'+
    '<canvas hidden id="lookbook" aria-label="AI 生成概念图"></canvas>'+
    '<p class="mini">AI 可能改变座位、灯具数量或文字。交付包只使用项目的三维或照片效果图。</p>'+
    '<div class="twins"><button disabled id="conceptSave">下载带标识图片</button>'+
    '<button id="createConcept" class="primary" '+(!canGenerate||conceptBusy||unsaved()||issues(s).length?'disabled':'')+'>生成新概念图</button></div>'+
    '<p id="cloudPolicy" class="mini">'+(!canGenerate?'本地预览不调用云端。云端出图仅限本机授权模式。':
      '确认后向比赛服务发送预置风格及概括后的布局标签。不会发送图片、文案、精确尺寸和价格。单次出图可能计费。')+'</p>',true);
  const cv=$('lookbook'),status=$('conceptStatus'),button=$('createConcept');
  let generated=false;
  button.onclick=async()=>{
    if(conceptBusy||!canGenerate)return;
    if(!confirm('将发送场景、舞美风格、人数组别、坐站方式、通道与背板宽度类别、各点位所属侧的预置标签。仅限虚构方案，可能计费。确认生成一张？'))return;
    conceptBusy=true;button.disabled=true;status.textContent='正在生成概念示意，请稍候…';
    try{
      const res=await fetch('/api/concept',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values),signal:AbortSignal.timeout(95000)});
      if(!res.ok)throw Error();
      const img=await loadImage((await res.json()).image);
      if(!cv.isConnected||!dialog.open)return;
      generated=true;conceptArt(img,true);status.textContent='AI 生成 · 依据选定风格和布局标签，仅作氛围参考。';
    }catch{status.textContent='生成失败，已保留原图。请核实授权，稍后手动重试。';}
    finally{conceptBusy=false;button.disabled=false;}
  };
  const img=await StageGraphics.load(scene);
  if(!cv.isConnected||generated)return;
  if(img)conceptArt(img,false);else status.textContent='预设样张加载失败。';
};
loadGraphics(s);
render();Object.values(projects).forEach(loadVenue);
