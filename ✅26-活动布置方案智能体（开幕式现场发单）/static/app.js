'use strict';
const $=id=>document.getElementById(id);
const all=selector=>[...document.querySelectorAll(selector)];
const {defaults,dims,names,themes,by,meter,money,seats,arrange,quote,proposal,issues,clamp,rates}=Layout;
const {esc}=Deliver;
const icons={
  hall:'M3 21h18M5 21V8h14v13M2 8l10-5 10 5zM9 20V12m6 8V12',
  sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  folder:'M3 6h7l2 2h9v12H3zM3 11h18',down:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  settings:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0m7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  reset:'M4 4v6h6M4 10a8 8 0 1 1 1 7',edit:'M4 16l12-12 4 4-12 12H4zM13 7l4 4',
  spark:'M10 3Q10 12 2 13Q10 13 10 22Q10 13 18 13Q10 12 10 3M19 2v6m-3-3h6',
  image:'M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M10 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  grid:'M3 3h18v18H3zM3 12h18M12 3v18',list:'M4 4h16v16H4zM4 10h16M4 15h16M14 10v10',
  doc:'M5 2h10l4 4v16H5zM14 2v5h5M9 12h6M9 16h5',
  zoom:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',close:'M5 5l14 14M5 19L19 5'
};
all('[data-icon]').forEach(i=>i.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[i.dataset.icon]+'"/></svg>');
const projects={a:arrange(defaults('a')),b:arrange(defaults('b'))};
const media={a:{},b:{}}, historyBy={a:[],b:[]};
const backedUp=new WeakMap();
function projectRecord(project){
  const {photo,plan,planReviewed,...details}=project;
  return {photo,plan,content:JSON.stringify(details)};
}
function markSaved(project){backedUp.set(project,projectRecord(project));}
function edited(project){
  const prior=backedUp.get(project),now=projectRecord(project);
  return !prior||prior.photo!==now.photo||prior.plan!==now.plan||prior.content!==now.content;
}
Object.values(projects).forEach(markSaved);
const priceEdits=new WeakMap();
function editHistory(){
  if(!priceEdits.has(s))priceEdits.set(s,{past:[],future:[]});
  return priceEdits.get(s);
}
let s=projects.a,tab='effect',selection='S',saved='',reviewedText='',timer=0,drag=null,original=false;
let config={cloud:false},cloudBusy=false;
const fields=['title','subtitle','people','budget','w','d','h','aisle','note'];
const lengths=['w','d','h','aisle'];
const cameraLimits=[[25,75],[28,64],[40,112],[90,175],[72,105],[50,155]];
const optionKeys=['D','P','G','X','Y'];
const main=$('brief'), dialog=$('dialog'), inside=$('dialogInner');
const field=k=>main.elements.namedItem(k);
const current=()=>media[s.key];
const changes=()=>historyBy[s.key];
const fingerprint=()=>JSON.stringify([...new FormData(main).entries()]);
const unsaved=()=>saved!==fingerprint();
const filename=()=>s.title.replace(/[\\/:*?"<>|]/g,'_');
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
function modelContext(project){return JSON.stringify(conceptInputs(project));}
function modelCurrent(project){return Boolean(project.idea && project.ideaContext===modelContext(project));}
function notify(message) {
  clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=message;
  timer=setTimeout(()=>$('toast').hidden=true,3600);
}
function show(title,html,large=false){
  $('dialogTitle').textContent=title;inside.innerHTML=html;
  dialog.classList.toggle('large',large);if(!dialog.open)dialog.showModal();
}
function ask(title,message,action) {
  show(title,'<p>'+esc(message)+'</p><div class="twins"><button id="cancel">取消</button><button id="confirm" class="primary">确定</button></div>');
  $('cancel').onclick=()=>dialog.close();
  $('confirm').onclick=()=>{dialog.close();action();};
}
$('close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}};
$('options').innerHTML=optionKeys.map(k=>'<label><input type="checkbox" name="'+k+'">'+names[k]+'</label>').join('');
$('themes').innerHTML=Object.entries(themes).map(([k,t])=>'<button data-theme="'+k+'"><span style="background:linear-gradient(135deg,'+t[2]+' 50%,'+t[3]+' 50%)"></span>'+t[0]+'</button>').join('');
function setForm(){
  fields.forEach(k=>{field(k).setCustomValidity("");field(k).value=lengths.includes(k)?s[k]/10:s[k];});
  field('standing').value=s.standing?'yes':'no';
  optionKeys.forEach(k=>field(k).checked=s.options[k]);saved=fingerprint();reviewedText=s.note;
}
function readForm(target){
  for(const k of ['title','subtitle']){
    const el=field(k);
    el.setCustomValidity(el.value.trim()?'':'请填写有效文字');
  }
  if(!main.reportValidity())return false;
  for(const k of fields){
    const el=field(k);
    target[k]=el.type!=='number'?el.value.trim():k==='budget'?Number(el.value):Math.round(Number(el.value)*(lengths.includes(k)?10:1));
  }
  target.standing=field('standing').value==='yes';
  optionKeys.forEach(k=>target.options[k]=field(k).checked);
  return true;
}
function refreshHeader() {
  const {total}=quote(s),rest=Layout.budgetCents(s)-total;
  $('projectName').textContent=s.title;
  $('eventName').textContent=s.subtitle;
  $('capacity').textContent=Layout.countLabel(s);
  $('floorSize').textContent=meter(s.w)+' × '+meter(s.d)+' 米，'+s.w*s.d/100+' ㎡';
  $('amount').textContent='¥'+money(total);
  $('balanceLabel').textContent=rest<0?'超出预算':'预算余量';
  $('balance').textContent='¥'+money(Math.abs(rest));
  $('remaining').classList.toggle('error',rest<0);
  const problems=issues(s);
  $('tryBudget').hidden=rest>=0||unsaved()||problems.length>0;
  $('positionIssues').textContent=problems.join('　·　');
  const limit=Layout.unsupported(field('note').value);
  for(const [key,name] of [['w','场宽'],['d','进深'],['h','净高'],['aisle','通道'],['people','人数']]){
    const el=field(key);
    if(el.validity.rangeUnderflow||el.validity.rangeOverflow)limit.push(name+'须在 '+el.min+'–'+el.max+' 范围内');
  }
  $('briefLimit').textContent=limit.length?'不能自动生成。'+limit.join('。'):'支持场宽 14–44 米、进深 12–32 米，2–400 人。复杂要求请人工核对。';
  $('briefLimit').classList.toggle('error',limit.length>0);
  if(unsaved())problems.unshift(limit.length?'不支持当前需求，仍为上次方案，不能导出。':needsReview()?'客户要求是未确认草稿，未改动表单或报价。请先提取需求并确认。':'表单已修改，当前显示上次结果，请先生成布置方案。');
  else if(Layout.differences(s).length)problems.push('本地提取与表单不同。'+Layout.differences(s).join('，')+'。导出采用确认值。');
  const pending=Layout.unresolved(field('note').value);
  if(pending.length&&needsReview())problems.push(pending.join('、')+'有歧义，请明确选择。');
  $('review').hidden=!s.plan;
  $('reviewCheck').checked=s.planReviewed;
  if(s.plan&&!s.planReviewed)problems.push('上传的底图仅作参照。请在平面点位里标记障碍并核对后勾选确认。');
  if(!current().photo)problems.push('正在读取照片。如未显示，请点「场地照片」更换。');
  $('warning').hidden=problems.length===0;
  $('warning').textContent=problems.join('　·　');
  $('modelOutput').hidden=!modelCurrent(s)||unsaved();
  $('modelOutput').textContent=$('modelOutput').hidden?'':'Qwen3.8-Flash 布置建议 · '+s.idea;
  $('mode').textContent=modelCurrent(s)?'比赛模型方案 · 本地精确排布':config.cloud?'几何预览 · 待模型生成':'几何预览 · 模型待配置';
  $('undo').disabled=!changes().length;
}
function paint() {
  Drawing.plan($('planThumb'),s,current().plan,'',.4,true);
  if(tab==='effect'){
    if(original&&current().photo){
      const cv=$('scene'),img=current().photo;
      cv.width=2400;cv.height=1520;cv.dataset.engine='original';
      document.querySelector('.lensTools').hidden=true;
      $('viewHint').textContent='当前为原始场地照片。点「看效果」返回布置方案。';
      $('photoHint').hidden=false;$('cameraOpen').hidden=false;
      cv.style.touchAction='auto';cv.style.cursor='default';
      const ratio=Math.max(cv.width/img.width,cv.height/img.height);
      cv.getContext('2d').drawImage(img,(cv.width-img.width*ratio)/2,(cv.height-img.height*ratio)/2,img.width*ratio,img.height*ratio);
    }else if(typeof paintView==='function')paintView();
    else Drawing.effect($('scene'),s,current().photo);
  }
  if(tab==='plan')Drawing.plan($('map'),s,current().plan,selection,1.5);
}
function stopCompare(){
  original=false;$('compare').setAttribute('aria-pressed',false);$('compare').textContent='看原图';
}
function render(){
  if(!by(s,selection))selection='S';
  const credit=Layout.credit(s,'photo').split(' · ');
  $('photoHint').innerHTML='照片透视合成，精确位置见平面点位图。　'+(s.photo?'照片由使用者提供，已缩放裁切并叠加布置。':
    credit[0]+' · <a href="'+credit[1]+'" target="_blank" rel="noopener noreferrer">原图</a> · <a href="'+credit[2].split(' ').at(-1)+'" target="_blank" rel="noopener noreferrer">'+credit[2].split(' https')[0]+'</a> · '+credit[3]);
  const img=current().photo;
  if(img&&$('venueThumb').src!==img.src)$('venueThumb').src=img.src;
  all('[data-scene]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.scene===s.key));
  all('[data-theme]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.theme===s.theme));
  all('[data-tab]').forEach(el=>{
    const on=tab===el.dataset.tab;el.setAttribute('aria-pressed',on);$(el.dataset.tab).hidden=!on;
  });
  refreshHeader();paint();
  if(tab==='plan')editPoint();
  if(tab==='quote')priceTable();
  if(tab==='summary')summary();
}
function switchTo(key){
  s=projects[key];selection='S';setForm();stopCompare();render();
}
all('[data-scene]').forEach(el=>el.onclick=()=>{
  const key=el.dataset.scene;
  if(key===s.key)return;
  if(unsaved())ask('切换场地','尚未生成的需求会丢失。已生成的两套方案会分别保留在本页。',()=>switchTo(key));
  else switchTo(key);
});
all('[data-theme]').forEach(el=>el.onclick=()=>{s.theme=el.dataset.theme;stopCompare();render();});
all('[data-tab]').forEach(el=>el.onclick=()=>{tab=el.dataset.tab;stopCompare();render();});
$('mobileToggle').onclick=()=>{
  const el=$('mobileToggle'),on=el.getAttribute('aria-expanded')==='true';el.setAttribute('aria-expanded',!on);el.lastElementChild.textContent=on?'展开 ＋':'收起 －';
};
// 正文是独立草稿。只有确认提取结果才向表单写入数据，生成时才更新当前项目。
function needsReview(){
  const raw=field('note').value.trim();
  return !!raw&&raw!==reviewedText;
}
main.oninput=e=>{e.target.setCustomValidity('');refreshHeader();};
$('reviewCheck').onchange=e=>{s.planReviewed=e.target.checked;refreshHeader();};
$('parse').onclick=()=>{
  const values=Layout.extract(field('note').value),found=Object.entries(values);
  const labels={standing:'观礼方式',people:'到场人数',budget:'预算上限（元）',w:'场宽（米）',d:'进深（米）',h:'净高（米）',aisle:'中央通道（米）',...names};
  const failures=Layout.unsupported(field('note').value);
  if(failures.length){
    show('当前需求无法自动生成','<p class="error">'+esc(failures.join('。'))+'</p><p>仍显示上次方案。请核实适用场地与活动类型后再生成，不会改写原始要求。</p>');return;
  }
  const raw=field('note').value.trim(),pending=Layout.decisions(raw).pending;
  const describe=(id,value)=>id==='standing'?(value?'站立，不设座椅':'坐席，按人数配椅'):
    typeof value==='boolean'?(value?'保留':'取消'):value;
  const inherited=['standing',...optionKeys].filter(k=>!(k in values)&&!pending.includes(k));
  const choices=pending.map(k=>'<label>'+labels[k]+'<select data-resolve="'+k+'" required><option value="">请选择</option><option value="yes">'+
      describe(k,true)+'</option><option value="no">'+describe(k,false)+'</option></select></label>').join('');
  show('提取客户需求','<p>以下为本地提取结果。确认填入后仍需生成方案，报价才会更新。</p>'+
    (found.length?found.map(([k,v])=>'<p>'+labels[k]+'　<b>'+describe(k,v)+'</b></p>').join(''):
      '<p>没有提取到明确的数值或增减项，请人工核对表单。</p>')+
    (pending.length?'<p class="error">以下要求冲突或无法判断，请逐项确认。</p>'+choices:'')+
    (inherited.length?'<p class="hint">未指定的项目沿用当前表单</p><p>'+inherited.map(k=>labels[k]+' · '+describe(k,k==='standing'?field(k).value==='yes':field(k).checked)).join('　')+'</p>':'')+
    '<button class="primary wide" id="applyBrief" '+(pending.length?'disabled':'')+'>确认填入</button>');
  const selects=all('[data-resolve]');
  for(const el of selects)el.onchange=()=>{$('applyBrief').disabled=selects.some(k=>!k.value);};
  $('applyBrief').onclick=()=>{
    if(selects.some(k=>!k.value))return;
    for(const el of selects)values[el.dataset.resolve]=el.value==='yes';
    for(const [k,v] of Object.entries(values)){
      if(k==='standing')field(k).value=v?'yes':'no';
      else if(typeof v==='boolean')field(k).checked=v;
      else field(k).value=v;
    }
    reviewedText=raw;dialog.close();refreshHeader();notify('需求已填入，请核对后生成');
  };
};
main.onsubmit=async e=>{
  e.preventDefault();
  if(cloudBusy)return;
  if(needsReview()||Layout.unsupported(field('note').value).length){$('parse').click();return;}
  const project=s, candidate=structuredClone(s);
  const signature=p=>JSON.stringify([p.people,p.standing,p.w,p.d,p.h,p.aisle,p.options]);
  if(!readForm(candidate))return;
  const changed=signature(candidate)!==signature(project);
  if(changed){arrange(candidate);candidate.planReviewed=false;}
  const commit=()=>{
    Object.assign(project,candidate);
    if(changed){changes().length=0;selection='S';}
    setForm();tab=issues(s).length?'plan':'effect';stopCompare();render();
    if($('mobileToggle').getAttribute('aria-expanded')==='true')$('mobileToggle').click();
    document.querySelector('.workspace').scrollIntoView({block:'start'});
  };
  if(issues(candidate).length){
    candidate.ideaContext='';commit();
    notify('几何草稿存在点位冲突。请在平面图调整后重新请求模型方案。');return;
  }
  const pendingForm=fingerprint(), prior=JSON.stringify(projectRecord(project));
  const labels=conceptInputs(candidate);
  cloudBusy=true;
  const button=$('generate'),originalLabel=button.innerHTML;
  button.disabled=true;button.textContent='比赛模型生成中…';
  try{
    const result=await fetch('/api/inspire',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(labels)});
    const response=await result.json();
    if(!result.ok)throw new Error(response.error||'比赛模型请求失败。');
    if(response.source!=='cloud'||response.model!=='qwen3.8-flash'||typeof response.idea!=='string'||!response.idea.trim())
      throw new Error('比赛模型未返回合规布置说明。');
    if(s!==project||fingerprint()!==pendingForm||JSON.stringify(projectRecord(project))!==prior){
      notify('生成期间需求或项目已变化，请核对后重新生成。');return;
    }
    candidate.idea=response.idea;candidate.ideaContext=JSON.stringify(labels);
    commit();notify('比赛模型说明已生成，效果图、平面图、物料清单和报价已同步。');
  }catch(error){notify((error.message||'比赛模型请求失败。')+' 保留上次方案和当前草稿，可重试。');}
  finally{cloudBusy=false;button.disabled=false;button.innerHTML=originalLabel;}
};
function loadImage(url){
  return new Promise((resolve,reject)=>{
    const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('图片无法读取'));img.src=url;
  });
}
async function loadVenue(project) {
  const key=project.key;
  try {
    const img=await loadImage('/venues/'+key+'.jpg');
    if(projects[key]===project&&!project.photo)media[key].photo=img;
    if(s===project)render();
  }catch {if(s===project)refreshHeader();}
}
$('reset').onclick=()=>ask('恢复当前样例','将清除当前场地的需求、素材、点位和单价修改。其他场地不受影响。',()=>{
  const key=s.key;projects[key]=arrange(defaults(key));changes().length=0;media[key]={};
  markSaved(projects[key]);
  switchTo(key);loadVenue(s);
});
$('compare').onclick=()=>{
  if(original)stopCompare();else {original=true;$('compare').setAttribute('aria-pressed',true);$('compare').textContent='看效果';}paint();
};
all('[data-zoom]').forEach(el=>el.onclick=()=>{
  const plan=el.dataset.zoom==='map';
  show(plan?'平面点位图':'效果示意 · AI 生成素材','<canvas id="zoom"></canvas><button class="primary wide" id="savePic">下载高清 PNG</button>',true);
  if(plan)Drawing.plan($('zoom'),s,current().plan);else Studio.draw($('zoom'),s,current().photo,2,true);
  $('savePic').onclick=()=>download(plan?'map':'scene');
  if(!plan){
    const zoom=$('zoom'),project=s;
    if(!graphicsLoaded(s))loadGraphics(project).then(()=>{
      if(zoom.isConnected&&s===project)Studio.draw(zoom,project,current().photo,2,true);
    });
  }
});
function record(list=s.points){
  changes().push(list.map(p=>({...p})));if(changes().length>30)changes().shift();
}
$('arrange').onclick=()=>{
  if(unsaved()){notify('请先生成已修改的需求');return;}
  record();arrange(s);render();notify('已重排，可撤销');
};
$('undo').onclick=()=>{if(changes().length){s.points=changes().pop();s.planReviewed=false;render();}};
function editPoint(){
  const p=by(s,selection),limits=Layout.pointLimits(s,selection),ops=s.points.map(o=>'<option value="'+o.id+'" '+(o.id===selection?'selected':'')+'>'+o.id+' · '+Layout.displayName(s,o.id)+'</option>');
  const opts=[['x','左距',0,s.w],['y','上距',0,s.d],['w','占宽',limits[0],limits[1]],['d','占深',limits[2],limits[3]],['h',p.id==='S'?'背板高':'高度',limits[4],limits[5]]];
  $('position').innerHTML='<label>点位<select id="selected">'+ops.join('')+'</select></label>'+opts.map(([k,label,lo,hi])=>'<label>'+label+' / 米<input type="number" name="'+k+'" value="'+p[k]/10+'" min="'+lo/10+'" max="'+hi/10+'" step="0.1" '+(lo===hi?'disabled':'')+' required></label>').join('');
  $('selected').onchange=e=>{selection=e.target.value;render();$('selected').focus({preventScroll:true});};
  for(const el of all('#position input'))el.onchange=()=>{
    if(!el.checkValidity()){el.reportValidity();notify('尺寸不在可调范围内，已还原');el.value=p[el.name]/10;return;}
    record();if('XY'.includes(p.id))s.planReviewed=false;p[el.name]=Math.round(Number(el.value)*10);paint();refreshHeader();
  };
}
$('position').onsubmit=e=>{e.preventDefault();document.activeElement.blur();};
function localPoint(e) {
  const r=$('map').getBoundingClientRect(),f=Drawing.frame(s);
  return [(Drawing.W*(e.clientX-r.left)/r.width-f.x)/f.k,(Drawing.H*(e.clientY-r.top)/r.height-f.y)/f.k];
}
$('map').onpointerdown=e=>{
  const [x,y]=localPoint(e),p=[...s.points].reverse().find(p=>p.x<=x&&p.x+p.w>=x&&p.y<=y&&p.y+p.d>=y);
  if(!p)return;
  selection=p.id;drag={p,x:x-p.x,y:y-p.y,before:s.points.map(p=>({...p})),pointer:e.pointerId};
  $('map').setPointerCapture(e.pointerId);editPoint();paint();
};
$('map').onpointermove=e=>{
  if(!drag||e.pointerId!==drag.pointer)return;
  const [x,y]=localPoint(e),{p}=drag;
  p.x=clamp(Math.round(x-drag.x),0,Math.max(0,s.w-p.w));
  p.y=clamp(Math.round(y-drag.y),0,Math.max(0,s.d-p.d));
  for(const k of ['x','y'])$('position').elements.namedItem(k).value=p[k]/10;
  paint();
};
function drop(e) {
  if(!drag||e.pointerId!==drag.pointer)return;
  if(JSON.stringify(s.points)!==JSON.stringify(drag.before)){record(drag.before);if('XY'.includes(drag.p.id))s.planReviewed=false;}
  drag=null;refreshHeader();
}
$('map').onpointerup=drop;$('map').onpointercancel=drop;
function comparisonRow(label,before,after){
  return '<div class="compare-row"><span>'+label+'</span><span>'+before+'</span><b>'+after+'</b></div>';
}
function priceComparison(next,rows){
  const before=quote(s).total,after=quote(next).total,rest=Layout.budgetCents(s)-after;
  return '<div class="compare-list">'+comparisonRow('项目','当前','试算')+rows+
    comparisonRow('总计','¥'+money(before),'¥'+money(after))+'</div>'+
    '<p id="priceDelta">'+(after===before?'总价不变':(after>before?'增加':'节省')+' ¥'+money(Math.abs(before-after)))+
    '，'+(rest<0?'仍超预算':'预算余量')+' ¥'+money(Math.abs(rest))+'。</p>';
}
$('tryBudget').onclick=()=>{
  if(unsaved())return;
  const trial=Layout.stageSavings(s);
  if(!trial){
    show('缩台试算','<p>在当前尺寸和单价下，收窄舞台无法再节费。请与客户确认预算或增选点位。</p>');
    return;
  }
  const before=by(s,'S'),after=by(trial,'S'),old=quote(s),next=quote(trial);
  const rows=comparisonRow('舞台宽',meter(before.w)+' 米',meter(after.w)+' 米')+
    comparisonRow('舞台左距',meter(before.x)+' 米',meter(after.x)+' 米')+
    next.rows.map((r,i)=>r.cost===old.rows[i].cost?'':comparisonRow(r.name,'¥'+money(old.rows[i].cost),'¥'+money(r.cost))).join('');
  show('缩台试算','<p>按 0.1 米逐步收窄原舞台，保留 '+Layout.countLabel(s)+'、通道、其他点位及单价。'+
    (next.total>Layout.budgetCents(s)?'下方为可节省最多的方案，仍超出预算。':'下方为预算内最宽的可用尺寸。')+'</p>'+
    priceComparison(trial,rows)+'<p class="hint">地台、背板和灯数将联动。请确认舞台宽度符合客户要求，应用后可在平面点位中撤销。</p>'+
    '<div class="twins"><button id="keepStage">保留原案</button><button id="applyStage" class="primary">应用并看点位</button></div>');
  $('keepStage').onclick=()=>dialog.close();
  $('applyStage').onclick=()=>{
    record();s.points=trial.points;selection='S';tab='plan';s.planReviewed=false;
    dialog.close();render();$('selected').focus();notify('已调整舞台与报价，可撤销');
  };
};
const rateState=()=>({prices:{...s.prices},priceSources:{...s.priceSources}});
function syncRateHistory(){
  const h=editHistory();
  $('undoPrice').disabled=!h.past.length;
  $('redoPrice').disabled=!h.future.length;
}
function rememberPrices(before){
  const h=editHistory();
  h.past.push(before);
  if(h.past.length>30)h.past.shift();
  h.future.length=0;
  syncRateHistory();
}
function commitPrices(next,message){
  rememberPrices(rateState());
  Object.assign(s,next);
  refreshHeader();priceTable();$('undoPrice').focus();notify(message);
}
function stepPrices(back){
  const {past,future}=editHistory(),from=back?past:future,to=back?future:past;
  if(!from.length)return;
  to.push(rateState());Object.assign(s,from.pop());
  refreshHeader();priceTable();
  const preferred=$(back?'undoPrice':'redoPrice');
  (preferred.disabled?$(back?'redoPrice':'undoPrice'):preferred).focus();
  notify((back?'已撤销':'已重做')+'改价，合计 ¥'+money(quote(s).total));
}
function importRates(){
  if(unsaved()){notify('请先生成已修改的需求，避免按上一版报价核算。');return;}
  const project=s;
  show('导入单价表','<p>选择 UTF-8 CSV。可填写本场地的单价模板，也可直接读取本页导出的报价单。</p>'+
    '<p>只读取品名、单位和单价，忽略旧数量与金额。可删除整行以沿用原价。填 0 表示免费，同一物料须同价。</p>'+
    '<p class="hint">限 64 KB。文件仅在本机解析，确认前不改价。</p><p id="rateError" role="alert" class="error"></p>'+
    '<div class="twins"><button id="templateRates">下载模板</button><button id="chooseRates" class="primary">选择 CSV</button></div>');
  $('templateRates').onclick=()=>saveBlob(Deliver.rateSheet(s),filename()+'-单价模板.csv');
  const picker=$('chooseRates');
  picker.onclick=()=>pick('.csv,text/csv',async file=>{
    try{
      if(!/\.csv$/i.test(file.name)||file.size>65536)throw new Error('请选择不超过 64 KB 的 CSV。');
      const input=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const ratesIn=Layout.readRates(input);
      if(!dialog.open||!picker.isConnected||s!==project)return;
      const active=new Set(quote(s).rows.map(r=>r.code)),keys=Object.keys(ratesIn);
      const next=rateState();
      const rows=keys.map(k=>{
        next.prices[k]=ratesIn[k];next.priceSources[k]='CSV';
        return comparisonRow(rates[k][0]+' / '+rates[k][2]+(active.has(k)?'':'（本单未用）'),
          '¥'+money(s.prices[k]),'¥'+money(ratesIn[k])+(ratesIn[k]===0?' 免费':''));
      }).join('');
      const unchanged=[...active].filter(k=>!(k in ratesIn)).map(k=>rates[k][0]);
      show('确认 '+keys.length+' 项单价',priceComparison({...s,...next},rows)+
        (unchanged.length?'<p class="hint">本单沿用原价的物料有'+unchanged.join('、')+'。</p>':'')+
        '<div class="twins"><button id="cancelRates">取消</button><button id="applyRates" class="primary">确认改价</button></div>');
      $('cancelRates').onclick=()=>dialog.close();
      $('applyRates').onclick=()=>{dialog.close();commitPrices(next,'已更新 '+keys.length+' 项单价，可整批撤销');};
    }catch(error){
      if(picker.isConnected)$('rateError').textContent=(error instanceof TypeError?'请另存为 UTF-8 CSV。':error.message)+' 未修改任何单价。';
    }
  });
}
function materialRow(r,i){
  const point=by(s,r.loc);
  const label=point?'查看 '+r.loc+' · '+Layout.displayName(s,r.loc)+' 的平面点位（'+r.name+'）':'';
  const location=point?'<button type="button" data-point="'+r.loc+'" title="'+label+'" aria-label="'+label+'">'+r.loc+'</button>':r.loc;
  return '<tr><td class="location">'+location+'</td>'+
    '<td class="material"><b>'+r.name+'</b><small>'+r.material+' · <span id="source'+i+'">'+r.source+'价</span></small></td>'+
    '<td class="spec">'+r.spec+'</td>'+
    '<td class="quantity" data-label="计价量">'+r.qty/100+' '+r.unit+'</td>'+
    '<td class="unit-price" data-label="单价（元）"><input type="number" inputmode="decimal" min="0" max="999999.99" step=".01" required aria-label="'+r.loc+r.name+'单价（元）" data-rate="'+r.code+'" value="'+(r.price/100).toFixed(2)+'"></td>'+
    '<td class="line-cost" data-label="金额（元）" id="cost'+i+'">'+money(r.cost)+'</td></tr>';
}
function priceTable(){
  const q=quote(s);
  $('quote').innerHTML='<div class="cap"><h2 id="quoteTitle">物料清单与报价单</h2><button class="link" id="importRates">导入单价表</button></div>'+
    '<div class="price-tools"><button id="undoPrice">撤销改价</button><button id="redoPrice">重做改价</button><button class="link" id="resetPrice">恢复单价</button></div>'+
    '<p class="hint">点编号看点位。同品名同步改价，逐行四舍五入到分后相加。示例价均为虚构。</p>'+
    '<div class="scroll"><table aria-labelledby="quoteTitle"><thead><tr><th scope="col">点位</th><th scope="col">物料 / 材质</th><th scope="col">宽 × 深 × 高或内容</th><th scope="col">计价量</th><th scope="col">单价（元）</th><th scope="col">金额（元）</th></tr></thead><tbody>'+
    q.rows.map(materialRow).join('')+
    '</tbody><tfoot><tr><td colspan="5">总计</td><td id="totalCell">¥'+money(q.total)+'</td></tr></tfoot></table></div><p class="hint">背板和合影墙按单面画幅，地台按占地，每 2 米台宽配一盏灯，余量向上取整。户外配重仅为估价项。</p><div class="twins"><button id="materialCSV" class="ghost">下载物料表</button><button class="primary" id="priceCSV">下载报价单</button></div>';
  $('importRates').onclick=importRates;
  $('undoPrice').onclick=()=>stepPrices(true);$('redoPrice').onclick=()=>stepPrices(false);
  syncRateHistory();
  $('materialCSV').onclick=()=>download('materials');$('priceCSV').onclick=()=>download('price');
  for(const button of all('#quote [data-point]'))button.onclick=()=>{
    selection=button.dataset.point;
    $('toast').hidden=true;
    document.querySelector('[data-tab="plan"]').click();
    $('selected').focus({preventScroll:true});
    $('position').scrollIntoView({block:'nearest'});
  };
  $('resetPrice').onclick=()=>ask('恢复全部单价','当前场地所有单价将恢复为虚构示例价。',()=>commitPrices({prices:defaults(s.key).prices,priceSources:{}},'已恢复示例单价，可撤销'));
  for(const el of all('[data-rate]')){
    const key=el.dataset.rate;
    let before;
    el.onfocus=()=>before=rateState();
    function update(){
      for(const other of all('[data-rate="'+key+'"]'))if(other!==el)other.value=(s.prices[key]/100).toFixed(2);
      const q=quote(s);q.rows.forEach((r,i)=>{
        $('cost'+i).textContent=money(r.cost);$('source'+i).textContent=r.source+'价';
      });
      $('totalCell').textContent='¥'+money(q.total);refreshHeader();
    }
    el.oninput=()=>{
      const cents=Layout.parseCents(el.value);
      if(cents===null){el.setAttribute('aria-invalid','true');return;}
      el.removeAttribute('aria-invalid');
      s.prices[key]=cents;s.priceSources[key]='自填';
      update();$('undoPrice').disabled=false;
    };
    el.onblur=()=>{
      if(Layout.parseCents(el.value)===null){
        Object.assign(s,before);update();
        notify('单价须为 0 至 999999.99 元，最多两位小数。已恢复编辑前单价。');
      }else if(before.prices[key]!==s.prices[key])rememberPrices(before);
      else{Object.assign(s,before);update();}
      syncRateHistory();
      el.value=(s.prices[el.dataset.rate]/100).toFixed(2);
      el.removeAttribute('aria-invalid');
    };
  }
}
function summary(){
  const currentModel=modelCurrent(s);
  const items=[['最终确认',Layout.confirmed(s)],['原话备查',s.note||'无额外要求'],...proposal(s)];
  $('summary').innerHTML='<div class="cap"><h2>布置方案</h2><span class="mini">'+(currentModel?'比赛模型说明 · 精确排布':'固定样例或几何草稿')+'</span></div>'+
    '<div class="item"><b>模型布置说明 · Qwen3.8-Flash</b><p>'+esc(currentModel?s.idea:'尚未生成与当前布局匹配的模型说明。请回到场地与需求，点击模型生成布置方案。')+'</p></div>'+
    (s.idea&&!currentModel?'<p class="mini">上次模型说明已保留，仅供回看：'+esc(s.idea)+'</p>':'')+
    items.map(([title,value])=>'<div class="item"><b>'+title+'</b><p>'+esc(value)+'</p></div>').join('');
}

function pick(accept,callback){
  const input=$('file');input.value='';input.accept=accept;
  input.onchange=async()=>{
    const file=input.files?.[0];if(!file)return;
    try {await callback(file);}catch (e){show('未能读取文件','<p>'+esc(e.message||'请重新选择文件')+'</p>');}
  };input.click();
}
async function readPicture(file) {
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024**2)throw new Error('请选择不超过 12 MB 的 JPG、PNG 或 WebP 图片。');
  const url=URL.createObjectURL(file);
  try{
    const img=await loadImage(url);
    if(img.width*img.height>40000000)throw new Error('图像像素数过高，请先缩小到 4000 万像素以内。');
    const k=Math.min(1,2400/Math.max(img.width,img.height)),cv=document.createElement('canvas');
    cv.width=Math.max(1,Math.round(img.width*k));cv.height=Math.max(1,Math.round(img.height*k));
    const c=cv.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,cv.width,cv.height);c.drawImage(img,0,0,cv.width,cv.height);
    return cv.toDataURL('image/jpeg',.93);
  }finally{URL.revokeObjectURL(url);}
}
function asset(type,calibrate=false){
  const project=s,photo=type==='photo',key=project.key;
  const label=photo?'场地照片':'平面底图',loaded=Boolean(s[type]);
  const ranges=photo?cameraLimits:[[0,90],[0,90],[10,100],[10,100]];
  const labels=photo?['水平中心','舞台后边界','远端宽度','近端宽度','入口边界','立面高度']:['左侧裁去','顶部裁去','场地宽度','场地深度'];
  const prop=photo?'camera':'planBox',values=project[prop].slice();
  const more=photo||loaded;
  show(label+' · '+(photo?'校准视角':'校准范围'),
    '<p class="mini">仅限自有或获授权的 JPG、PNG、WebP，最大 12 MB。图片留在浏览器内，导出时会含合成画面。</p>'+
    '<div class="twins"><button class="primary" id="replace">选择'+label+'</button><button id="clearAsset" '+(!loaded?'disabled':'')+'>恢复'+(photo?'样例图片':'自绘底图')+'</button></div>'+
    '<canvas id="sample" aria-label="校准预览"></canvas>'+
    '<p class="hint">'+(photo?'黄线是场地的地面边界。按照片手动对准地面，近端可超出画面。立面高度仅影响透视。':loaded?'底图仅作人工参照，按百分比裁入网格，左上角对应原点。程序不自动识别尺寸或障碍，请录入场宽和进深，在禁摆区 X、Y 标出障碍。':'自绘矩形平面按已输入尺寸生成。上传平面图后可裁切、叠加网格，对照图纸调整点位。')+'</p>'+
    (more?'<div class="range">'+ranges.map(([lo,hi],i)=>'<label>'+labels[i]+' <output id="r'+i+'"></output><input data-range="'+i+'" type="range" min="'+lo+'" max="'+hi+'" value="'+values[i]+'"></label>').join('')+'</div><button id="calibrate" class="primary wide">应用校准</button>':'')+
    (!more?'<button id="basePng" class="primary wide">下载自绘场地平面图</button>':'')+
    '<p class="mini">'+esc(Layout.credit(s,photo?'photo':'plan'))+'</p>',true);
  function preview(){
    const temp={...project,[prop]:values};
    if(more)values.forEach((v,i)=>{$('r'+i).textContent=v+'%';document.querySelector('[data-range="'+i+'"]').value=v;});
    if(photo)Drawing.effect($('sample'),temp,current().photo,1,true);
    else Drawing.plan($('sample'),temp,current().plan,'',loaded?1:2,!loaded);
  }
  all('[data-range]').forEach(el=>el.oninput=()=>{
    const n=+el.dataset.range;values[n]=Number(el.value);
    if(!photo){
      values[2]=Math.min(100-values[0],values[2]);values[3]=Math.min(100-values[1],values[3]);
    }else values[3]=Math.max(values[2],values[3]);
    preview();
  });
  if(!more)$('basePng').onclick=()=>{
    const link=document.createElement('a');
    link.download=filename()+'-场地原始平面图.png';link.href=$('sample').toDataURL();link.click();
  };
  if(more)$('calibrate').onclick=()=>{
    project[prop]=values;if(photo){project.view='photo';delete project.orbit;}if(!photo)project.planReviewed=false;dialog.close();stopCompare();tab=photo?'effect':'plan';render();notify('校准已应用');
  };
  $('replace').onclick=()=>pick('image/jpeg,image/png,image/webp',async file=>{
    const data=await readPicture(file),image=await loadImage(data);
    if(project!==s)return;
    if(photo){project.view='photo';delete project.orbit;}
    current()[type]=image;if(!photo)project.planReviewed=false;project[type]=data;project[prop]=defaults(key)[prop];
    stopCompare();tab=photo?'effect':'plan';render();asset(type,true);
  });
  $('clearAsset').onclick=async()=>{
    const image=photo?await loadImage('/venues/'+key+'.jpg'):null;
    if(s!==project)return;
    project[type]='';project.planReviewed=false;current()[type]=image;project[prop]=defaults(key)[prop];
    stopCompare();tab=photo?'effect':'plan';render();asset(type);
  };
  preview();
  if(calibrate)inside.querySelector('#sample').scrollIntoView({block:'start'});
}
$('photoOpen').onclick=()=>asset('photo');$('planOpen').onclick=()=>asset('plan');
$('cameraOpen').onclick=()=>asset('photo',true);
function canExport(kind) {
  if(unsaved())return '需求有改动，请先生成布置方案。';
  if(kind==='project')return '';
  if(['report','zip'].includes(kind)&&!modelCurrent(s))return '当前是固定样例或几何草稿，请先请求比赛模型生成布置方案。';
  if(issues(s).length)return '请先在平面点位图中解决标出的冲突。';
  if(s.plan&&!s.planReviewed)return '请先在平面点位中确认已核对上传底图和障碍。';
  if(Layout.unsupported(s.note).length)return '当前模板不支持此需求。';
  if(!current().photo)return '请先补充有效的场地照片。';
  return '';
}
const outputs={
  zip:['客户资料包.zip','四页方案、两张高清图、物料表、报价单、点位尺寸表'],
  report:['布置方案.html','单文件离线查看，浏览器打印可另存为 PDF'],
  project:['可编辑项目.json','仅供内部续编，包含上传图片和项目资料'],
  price:['报价单.csv',''],materials:['物料清单.csv',''],map:['平面点位图.png',''],scene:['效果示意.png','']
};
async function download(kind){
  if(['scene','report','zip'].includes(kind)){
    const project=s;
    await loadGraphics(project);
    if(s!==project)return;
  }
  const block=canExport(kind);
  if(block){dialog.close();notify(block);return;}
  const blob=Deliver.output(s,kind,current().photo,current().plan);
  saveBlob(blob,filename()+'-'+outputs[kind][0]);
  if(kind==='project')markSaved(s);
  if(dialog.open)dialog.close();
}
function saveBlob(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
$('deliver').onclick=()=>{
  const block=canExport('zip');
  show('导出方案','<p>'+esc(s.title)+'　·　'+Layout.countLabel(s)+'　·　¥'+money(quote(s).total)+'</p>'+
    (block?'<p class="error">'+block+'</p>':'')+
    (Layout.differences(s).length?'<p class="error">本地提取与表单不同。'+esc(Layout.differences(s).join('，'))+'。客户版采用当前确认值，原话仅保留在项目中。</p>':'')+
    ['zip','report','project'].map(k=>'<button data-save="'+k+'" class="download '+(k==='zip'?'primary':'')+'" '+(canExport(k)?'disabled':'')+'><span>'+outputs[k][0]+'<small>'+outputs[k][1]+'</small></span>↓</button>').join('')+
    '<p class="mini">导出前请核对需求备注、照片和底图的公开权限。页面刷新会清空修改，请保留项目文件。</p>');
  all('[data-save]').forEach(el=>el.onclick=()=>download(el.dataset.save));
};
function parseProject(raw){
  const requireOk=valid=>{if(!valid)throw new Error('请导入由本页导出的有效项目文件。');};
  const integer=(n,lo,hi)=>Number.isInteger(n)&&n>=lo&&n<=hi;
  const {format,project:p}=JSON.parse(raw);requireOk(format===1&&p&&['a','b'].includes(p.key));
  const project=defaults(p.key);
  for(const k of fields){
    const input=field(k),factor=lengths.includes(k)?10:1;
    if(k==='budget')requireOk(Number.isFinite(p.budget)&&p.budget===Layout.budgetCents(p)/100&&p.budget>=Number(input.min)&&p.budget<=Number(input.max));
    else if(input.type==='number')requireOk(integer(p[k],Number(input.min)*factor,Number(input.max)*factor));
    else requireOk(typeof p[k]==='string'&&p[k].length<=input.maxLength&&(k==='note'||p[k].trim().length>0));
    project[k]=p[k];
  }
  requireOk(Object.keys(themes).includes(p.theme));project.theme=p.theme;
  if(p.view!==undefined){
    requireOk(['audience','overview','edit','photo'].includes(p.view));
    project.view=p.view;
  }
  if(p.orbit!==undefined){
    requireOk(Array.isArray(p.orbit)&&p.orbit.length===3&&p.orbit.every(Number.isFinite));
    const [yaw,pitch,zoom]=p.orbit;
    requireOk(Studio.mode(p)!=='photo'&&zoom>=.65&&zoom<=2.5&&
      (Studio.mode(p)==='audience'?Math.abs(yaw)<=40&&pitch>=-6&&pitch<=20:
      Math.abs(yaw)<=180&&pitch>=12&&pitch<=87));
    project.orbit=[yaw,pitch,zoom];
  }
  requireOk(p.standing===undefined||typeof p.standing==='boolean');
  project.standing=Boolean(p.standing);
  if(p.options.Y===undefined)p.options.Y=false;
  for(const k of optionKeys){requireOk(typeof p.options[k]==='boolean');project.options[k]=p.options[k];}
  for(const k of Object.keys(rates)){
    requireOk(integer(p.prices[k],0,99999999));project.prices[k]=p.prices[k];
    const origin=p.priceSources?.[k];
    if(origin!==undefined){
      requireOk(['CSV','自填','旧版'].includes(origin));project.priceSources[k]=origin;
    }else if(p.prices[k]!==rates[k][3])project.priceSources[k]='旧版';
  }
  const required=['S','L','R',...optionKeys.filter(k=>project.options[k])];
  requireOk(Array.isArray(p.points)&&p.points.length===required.length);
  for(const point of p.points) {
    const {id,x,y,w,d,h}=point;requireOk(required.includes(id));
    required.splice(required.indexOf(id),1);
    const r=Layout.pointLimits(project,id);
    requireOk(integer(x,0,440)&&integer(y,0,320)&&integer(w,r[0],r[1])&&integer(d,r[2],r[3])&&integer(h,r[4],r[5]));
    project.points.push({id,x,y,w,d,h});
  }
  for(const k of ['photo','plan']){
    requireOk(p[k]===''||(typeof p[k]==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(p[k])));project[k]=p[k];
  }
  requireOk(Array.isArray(p.camera)&&p.camera.length===6&&cameraLimits.every(([lo,hi],i)=>integer(p.camera[i],lo,hi))&&p.camera[3]>=p.camera[2]);
  requireOk(Array.isArray(p.planBox)&&p.planBox.length===4&&p.planBox.every((n,i)=>integer(n,i<2?0:10,100))&&p.planBox[0]+p.planBox[2]<=100&&p.planBox[1]+p.planBox[3]<=100);
  project.camera=p.camera;project.planBox=p.planBox;
  // Imported files may carry an earlier narration, but only a fresh validated
  // server model response can authorize a newly issued intelligent report.
  if(typeof p.idea==='string'&&p.idea.length<=240)project.idea=p.idea;
  project.ideaContext='';
  return project;
}
async function restoreProject(project,currentRequest=()=>true,fromDisk=true){
  const key=project.key,photo=await loadImage(project.photo||'/venues/'+key+'.jpg'),plan=project.plan?await loadImage(project.plan):null;
  if(!currentRequest())return;
  if([photo,plan].some(img=>img&&img.width*img.height>40000000))throw new Error('项目图片超过 4000 万像素。');
  ask('导入「'+project.title+'」','将覆盖本页已打开的'+(key==='a'?'室内会场':'户外广场')+'方案。'+
    (unsaved()?'当前未生成的草稿也会丢失。':'')+(plan?'请重新核对上传底图。':''),()=>{
    if(fromDisk)markSaved(project);
    media[key]={photo,plan};projects[key]=project;historyBy[key]=[];tab='effect';switchTo(key);notify('已恢复项目和单价');
  });
}
$('openProject').onclick=()=>pick('.json,application/json',async file=>{
  if(file.size>28*1024**2)throw new Error('项目文件超过 28 MB，请检查。');
  let project;
  try {project=parseProject(await file.text());}catch{throw new Error('请选择从「导出方案」保存的有效项目 JSON。');}
  await restoreProject(project);
});

// 托管页面只用内存，刷新即清空，避免下一位登录者读到业务资料。
const localMode=['localhost','127.0.0.1'].includes(location.hostname);
const versionLabel=localMode?'本机存档':'会话版本';
$('localVersions').textContent=versionLabel;
const sessionVersions=new Map();
let versionId=0;
function captureVersion(){
  const item={title:s.title,key:s.key,created:Date.now(),total:quote(s).total};
  return {item,snapshot:JSON.stringify({format:1,project:s})};
}
// 本机也只有主动存档才保存业务内容。索引和正文一次提交，浏览列表不读取照片。
function archives(action,id){
  const entry=action==='save'?captureVersion():null;
  if(!localMode){
    if(action==='list')return [...sessionVersions.values()].map(v=>v.item);
    if(action==='get')return sessionVersions.get(id)?.snapshot;
    if(action==='remove')sessionVersions.delete(id);
    if(action==='clear')sessionVersions.clear();
    if(action==='save'){
      if(sessionVersions.size>=10)throw new Error('存档已满');
      entry.item.id=++versionId;sessionVersions.set(versionId,entry);
    }
    return;
  }
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('saig-26-versions',1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('index',{autoIncrement:true,keyPath:'id'});
      request.result.createObjectStore('projects');
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction(['index','projects'],['get','list'].includes(action)?'readonly':'readwrite');
      const index=tx.objectStore('index'),projects=tx.objectStore('projects');
      let result,full=false;
      tx.oncomplete=()=>resolve(result?.result);
      tx.onabort=()=>reject(full?new Error('存档已满'):tx.error);
      if(action==='list')result=index.getAll();
      if(action==='get')result=projects.get(id);
      if(action==='remove'){index.delete(id);projects.delete(id);}
      if(action==='clear'){index.clear();projects.clear();}
      if(action==='save'){
        const {snapshot,item}=entry;
        const count=index.count();
        count.onsuccess=()=>{
          if(count.result>=10){full=true;tx.abort();return;}
          const add=index.add(item);
          add.onsuccess=()=>projects.add(snapshot,add.result);
        };
      }
      db.close();
    };
  });
}
async function versions(action='list',id){
  show(versionLabel,'<p id="readingVersions" role="status">正在读取版本…</p>');
  const marker=$('readingVersions'),active=()=>dialog.open&&marker.isConnected;
  try{
    if(action==='get'){
      const raw=await archives('get',id);
      if(!active())return;
      await restoreProject(parseProject(raw),active,localMode);return;
    }
    if(action!=='list')await archives(action,id);
    const items=await archives('list');
    if(!active())return;
    if(action==='save'&&localMode)markSaved(s);
    const disabled=unsaved()||items.length>=10;
    const status=action==='save'?'本版已保存。':action==='remove'?'已删除所选版本。':action==='clear'?'已清空版本。':'';
    inside.innerHTML=(localMode?'<p>仅在点击保存时写入此浏览器，含需求、图片与单价。共用浏览器的其他人也能读取，请勿在公共设备保存。</p>'+
      '<p class="hint">最多 10 版，清除站点数据会丢失。请另存项目 JSON 备份。</p>':
      '<p>本页临时保留最多 10 版，刷新或关闭后清空。继续编辑请先导出项目 JSON。</p>')+
      '<button id="storeVersion" class="primary wide" '+(disabled?'disabled':'')+'>保存当前版本</button>'+
      '<p role="status">'+status+(unsaved()?'请先生成已修改的需求。':items.length>=10?'已存满，请先删除不需要的版本。':items.length?'已保存 '+items.length+' 版':'暂无版本')+'</p>'+
      items.reverse().filter(item=>Number.isSafeInteger(item.id)&&Number.isSafeInteger(item.total)).map(item=>'<div class="version-row"><span><b>'+esc(item.title)+'</b> · ¥'+money(item.total)+
        '<small>'+(item.key==='a'?'室内':'户外')+' · '+new Date(item.created).toLocaleString('zh-CN')+'</small></span>'+
        '<button data-restore="'+item.id+'">恢复</button><button data-remove="'+item.id+'">删除</button></div>').join('')+
      (items.length?'<button class="link" id="clearVersions">清空'+versionLabel+'</button>':'');
    $('storeVersion').onclick=()=>versions('save');
    all('[data-restore]').forEach(el=>el.onclick=()=>versions('get',Number(el.dataset.restore)));
    all('[data-remove]').forEach(el=>el.onclick=()=>ask('删除这一版','删除后无法恢复，不影响当前打开的方案。',()=>versions('remove',Number(el.dataset.remove))));
    if(items.length)$('clearVersions').onclick=()=>ask('清空'+versionLabel,'室内和户外版本都将删除，当前打开的方案不变。',()=>versions('clear'));
  }catch(error){
    if(!active())return;
    const message=error?.message==='存档已满'?'已存满，请先删除不需要的版本。':
      action==='get'?'存档不存在、损坏或无法读取，当前方案未替换。':'无法完成存档操作，请检查浏览器存储权限和空间，或另存项目 JSON。';
    marker.textContent=message;
  }
}
$('localVersions').onclick=()=>versions();
// 首幅布局在视角模块就绪后绘制。
setForm();
fetch('/api/config').then(res=>res.json()).then(value=>{config=value;refreshHeader();if(tab==='summary')summary();}).catch(()=>{});
window.addEventListener('beforeunload',e=>{
  if(!document.body.hidden&&(unsaved()||Object.values(projects).some(edited))){e.preventDefault();e.returnValue='';}
});
// 浏览器从前进/后退缓存恢复时重新经过托管网关，避免继续显示旧会话。
if(!localMode){
  window.addEventListener('pagehide',e=>{
    if(e.persisted){dialog.close();document.body.hidden=true;sessionVersions.clear();}
  });
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
}
