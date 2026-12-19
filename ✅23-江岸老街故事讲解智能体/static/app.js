import {speak, stopSpeech, dictate, stopInput, setupInput} from './voice.js';

const el = id => document.getElementById(id);
const state = {sites: [], site:null, lang:'zh', expanded:false, answer:null, question:'', batch:0, revision:0, cloud:false};
const drafts = new Map();
const hosted=!['127.0.0.1','localhost'].includes(location.hostname);
let pending=null;
const tr = (zh, en) => state.lang === 'zh' ? zh : en;
const prompts = {
  year:['哪年建成的？','When was it built?'],
  start:['什么时候动工？','When did construction begin?'],
  builder:['谁建了这栋楼？','Who built this building?'],
  door:['大厅里的木门是怎么修的？','How was the wooden door in the lobby restored?'],
  style:['这栋楼有什么建筑特色？','What is its architectural style?'],
  purpose:['它原来是做什么的？','What was it originally used for?'],
  address:['它在哪条街上？','Which street is it on?'],
  protection:['文保级别是什么？','What is its heritage designation?'],
  basement:['地下室曾经用来做什么？','What was the basement used for?'],
  residence:['詹天佑什么时候住在这里？','When did Zhan Tianyou live here?'],
  event:['八七会议是什么时候召开的？','When did the August 7 Meeting happen?'],
  flood:['石柱上的水位标记是哪一年的？','What is the flood mark?'],
  restoration:['什么时候启动修缮？','When did restoration begin?'],
  closed:['车站什么时候停用？','When was the station closed?'],
  wings:['大小巴公有什么区别？','Big and little Bagong'],
  brick:['外墙用的什么砖？','What are the walls made of?'],
  opening:['纪念馆什么时候开馆？','When did the museum open?'],
  collection:['馆内有什么展品？','What is on display?'],
  transport:['车站怎么连接长江码头？','How did the station connect to the river wharves?'],
  SF04:['它与俄商有何联系？','What is its connection to tea?'],
  WT02:['它属于哪家茶厂？','Which tea factory did it belong to?'],
  ZT03:['陈列馆何时开放？','When did the museum open?'],
  NS04:['这里后来开了什么店？','What restaurant moved in?'],
  OD03:['一楼原来是什么？','What was on the ground floor?'],
  DZ01:['车站何时投入使用？','When did this station enter service?'],
  BG09:['用了多少块红砖？','How many red bricks were used?'],
};
const itinerary = {
  bagong:['BG01','BG05','BG02'], yuantai:['YT01','YT02','YT03'], shunfeng:['SF02','SF01','SF04'],
  water:['WT03','WT02','WT01'], zhan:['ZT01','ZT03','ZT05'], baqi:['BQ03','BQ02','BQ06'],
  pinghe:['PH02','PH03','PH06'], dazhi:['DZ01','DZ06','DZ03'], nisshin:['NS02','NS01','NS04'],
  orient:['OD02','OD03','OD04']
};
const routes = {
  bagong:'Lihuangpi Road',yuantai:'Lihuangpi Road',shunfeng:'Dongting Street',water:'Lanling Road',
  zhan:'Dongting Street',baqi:'Poyang Street',pinghe:'Qingdao Road',dazhi:'Jinghan Street',
  nisshin:'Yanjiang Avenue',orient:'Yanjiang Avenue'
};
function node(tag,text='',cls='') {
  const item=document.createElement(tag);
  item.textContent=text;
  if(cls) item.className=cls;
  return item;
}
function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#i-'+name);
  svg.setAttribute('aria-hidden','true');
  svg.append(use);
  return svg;
}
function notice(text='') {
  el('notice').textContent=text;
  el('notice').hidden=!text;
}
function setLabel(id,text) {
  const button=el(id);
  button.querySelector('span').textContent=text;
  button.setAttribute('aria-label',text);
  button.title=text;
}
function factElement(fact, showDetail=false) {
  const row=node('div','','fact');
  row.dataset.id=fact.id;
  row.append(node('p',fact[state.lang]));
  const ref=node('div','','ref');
  const link=node('a',fact.reference.title);
  link.href=fact.reference.url;
  link.target='_blank';
  link.rel='noopener noreferrer';
  link.title=[fact.reference.publisher,fact.reference.date,fact.locator].join(' · ');
  link.append(icon('out'));
  const entry=node('a',fact.id,'id');
  entry.href='./sources#'+fact.id;
  entry.target='_blank';
  entry.rel='noopener';
  entry.title=tr('在出处清单中核对 ','Find in source index · ')+fact.id;
  entry.setAttribute('aria-label',entry.title);
  link.className='original';
  link.lang='zh-CN';
  ref.append(link,entry);
  row.append(ref);
  if (showDetail) row.append(node('div',fact.reference.publisher+' · '+fact.locator,'locator'));
  return row;
}
function renderList() {
  const count=state.sites.length;
  const index=state.sites.indexOf(state.site);
  const number=String(index+1).padStart(2,'0');
  el('coverage').textContent=count+tr(' 栋',' sites');
  el('site-index').textContent=number+' / '+count;
  el('picker-name').textContent=number+'  '+state.site[state.lang];
  el('picker').setAttribute('aria-label',tr('切换建筑','Choose a building'));
  el('building-list').setAttribute('aria-label',tr('建筑名录','Buildings'));
  for(const [id,delta,label] of [['previous-site',-1,tr('上一栋','Previous')],['next-site',1,tr('下一栋','Next')]]) {
    const next=state.sites[(index+delta+count)%count];
    const control=el(id);
    control.title=label+' · '+next[state.lang];
    control.setAttribute('aria-label',control.title);
    control.onclick=()=>choose(next.id);
  }
  el('directory-title').textContent=tr('建筑名录','Buildings');
  const list=el('building-list'),picker=el('picker');
  list.replaceChildren();
  picker.replaceChildren();
  state.sites.forEach((site,i)=>{
    const selected=site.id===state.site.id;
    const button=node('button','','building-button'+(selected?' active':''));
    button.setAttribute('aria-current',String(selected));
    button.dataset.building=site.id;
    const labels=node('span');
    labels.append(node('strong',site[state.lang]),node('small',tr(site.zone,routes[site.id])));
    button.append(node('span',String(i+1).padStart(2,'0'),'number'),labels);
    if(selected) button.append(icon('next'));
    button.onclick=()=>{
      choose(site.id);
      list.querySelector('[aria-current=true]').focus({preventScroll:true});
    };
    list.append(button);
    picker.add(new Option(tr('切换建筑 · ','Choose · ')+site[state.lang],site.id,false,selected));
  });
}
function storyFacts() {
  const facts=state.site.facts;
  const ids=itinerary[state.site.id];
  const first=ids.map(id=>facts.find(f=>f.id===id));
  return state.expanded ? first.concat(facts.filter(f=>!ids.includes(f.id))) : first;
}
function renderStory() {
  el('story').replaceChildren(...storyFacts().map(f=>factElement(f,state.expanded)));
  const total=state.site.facts.length, remaining=total-3;
  el('fact-count').textContent=(state.expanded ? total : 3)+' / '+total+tr(' 条',' facts');
  el('expand-story').replaceChildren(node('span',state.expanded?tr('收起更多史实','Show less'):
    tr('再看 '+remaining+' 条史实','Show '+remaining+' more')),icon('next'));
  el('expand-story').setAttribute('aria-expanded',String(state.expanded));
}
// Search the reviewed bilingual catalogue only. Queries, drafts and audio never enter the export.
function renderLookup() {
  const scope=el('lookup-scope'), field=el('lookup-text'), download=el('lookup-export');
  el('lookup').querySelector('summary').textContent=tr('查史实与导出出处','Find facts and export sources');
  scope.setAttribute('aria-label',tr('检索范围','Search scope'));
  scope.options[0].text=tr('全部建筑','All sites');
  scope.options[1].text=tr('当前建筑','This site');
  field.placeholder=tr('搜楼名、史实或编号','Building, fact or ID');
  field.setAttribute('aria-label',field.placeholder);
  download.textContent=tr('导出 CSV','Export CSV');
  const results=el('lookup-results');
  results.replaceChildren();
  if (!el('lookup').open) return;
  const terms=field.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const sites=scope.value==='current'?[state.site]:state.sites;
  const matches=[];
  for (const site of sites) {
    const location=[site.zh,site.en,site.zone,routes[site.id],...site.aliases];
    for (const fact of site.facts) {
      const ref=fact.reference;
      const row=[site.zh,site.en,fact.id,fact.zh,fact.en,ref.id,ref.title,ref.publisher,ref.date,fact.locator];
      const searchText=[...location,...row].join(' ').toLowerCase();
      if(!terms.every(term=>searchText.includes(term))) continue;
      matches.push([...row,ref.url]);
      if(!terms.length) continue;
      const jump=node('button');
      jump.type='button';
      jump.append(node('strong',site[state.lang]+' · '+fact.id),node('span',fact[state.lang]));
      jump.onclick=()=>{
        el('lookup').open=false;
        if (site.id!==state.site.id) choose(site.id);
        else stopSpeech();
        state.expanded=true;
        renderStory();
        const target=el('story').querySelector('[data-id="'+fact.id+'"]');
        target.tabIndex=-1;
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'center'});
      };
      results.append(jump);
    }
  }
  el('lookup-count').textContent=matches.length
    ? tr(matches.length+' 条 · 本地检索',matches.length+' matched locally')
    : tr('无匹配，请换关键词或范围','No match. Try another term or scope.');
  download.disabled=!matches.length;
  download.onclick=()=>{
    const header=['建筑','Building','史实编号','中文史实','English','来源编号','原文题名','发布机构','发布日期','原文定位','原文链接'];
    const csv=[header,...matches].map(row=>row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(',')).join('\r\n');
    const link=document.createElement('a');
    link.download='江岸拾遗-'+(scope.value==='current'?state.site.zh:'全部建筑')+'-'+matches.length+'条出处.csv';
    link.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
}
el('lookup').ontoggle=el('lookup-text').oninput=el('lookup-scope').onchange=()=>{
  if(state.site) renderLookup();
};
function renderPrompts() {
  const site=state.site;
  const items=site.facts.map(f=>prompts[f.id]||prompts[f.topic]);
  items.push(['建筑师的生日是哪一天？','When was the architect born?'],['讲讲这里的故事','Tell me about this building']);
  const start=state.batch*3;
  const selected=[0,1,2].map(i=>items[(start+i)%items.length]);
  el('suggestions').replaceChildren(...selected.map(pair=>{
    const question=tr(...pair);
    const button=node('button','','suggestion');
    button.append(node('span',question),icon('next'));
    button.onclick=()=>ask(question);
    return button;
  }));
}
function renderAnswer() {
  const container=el('answer');
  container.replaceChildren();
  container.className='';
  const reply=state.answer;
  if (!reply) return;
  const head=node('div','','answer-row');
  const listen=node('button');
  listen.append(icon('vol'),node('span',tr('朗读史料','Listen to sources')));
  listen.onclick=()=>{
    const sentences=reply.clarification ? [...reply.facts,{id:reply.clarificationId,...reply.clarification}] : reply.facts;
    speak(listen,sentences,state.lang);
  };
  head.append(node('span',state.site[state.lang]+' · '+(reply.mode==='cloud'?(reply.model||'SAIG model'):tr('资料未证实','No confirmed source'))),listen);
  container.append(head,node('p',state.question,'answer-question'));
  if(reply.nameCorrection) {
    const {original,name}=reply.nameCorrection;
    const line=node('div','','name-correction');
    const edit=node('button',tr('修改','Edit'));
    edit.type='button';
    edit.onclick=()=>{
      stopInput();
      const input=el('question');
      input.value=state.question;
      input.focus();
      const start=state.question.indexOf(original);
      if(start>=0) input.setSelectionRange(start,start+original.length);
    };
    line.append(node('span',tr('已按「'+name+'」理解「'+original+'」','Interpreted “'+original+'” as “'+name+'”.')),edit);
    container.append(line);
  }
  if(reply.status==='answered') {
    const narration=node('p',reply.narration,'model-narration');
    narration.lang=reply.narrationLanguage==='zh'?'zh-CN':'en';
    container.append(node('strong',tr('模型讲解','Model narration')),narration,
      node('strong',tr('核验出处','Verified sources')),...reply.facts.map(f=>factElement(f,true)));
    if(reply.clarification) container.append(node('p',reply.clarification[state.lang],'reason'));
  } else {
    container.className='unknown';
    const reason=reply.reason==='multiple'?tr('一次请选择一栋建筑提问。','Please ask about one building at a time.'):
      tr('所收录的史料无法证实这一点。可以换个问法，或试试下方的问题。','The sources do not confirm this detail. Try another question below.');
    container.append(node('strong',tr('暂无确切资料。','There is no confirmed information. 暂无确切资料。')),node('p',reason,'reason'));
  }
}
function render() {
  const site=state.site;
  document.documentElement.lang=tr('zh-CN','en');
  for(const id of ['zh','en']) el(id+'-toggle').setAttribute('aria-pressed',String(state.lang===id));
  setLabel('sources',tr('出处清单','Sources'));
  setLabel('reset',tr('重置','Reset'));
  setLabel('speak-story',tr('听讲解','Play guide'));
  setLabel('speak-input',tr('语音输入','Dictate'));
  el('choose-audio').textContent=tr('选录音','Audio file');
  el('choose-audio').title=tr('在本机识别一段 15 秒内的录音','Transcribe locally, up to 15 seconds');
  el('cancel-input').textContent=tr('取消','Cancel');
  setLabel('ask',tr('提问','Ask'));
  setLabel('refresh',tr('换一组','More'));
  el('subtitle').textContent=tr('老街故事导览','Jiang’an street guide');
  el('jump').textContent=tr('读故事 ↓','Stories ↓');
  el('ask-again').textContent=tr('去提问 ↑','Ask ↑');
  el('question').setAttribute('aria-label',tr('提问','Question'));
  el('story-title').textContent=tr('老街故事','Street stories');
  el('qa-title').textContent=tr('问问导览员','Ask the guide');
  el('zone').textContent=tr('武汉 · 江岸区 · '+site.zone,'Jiang’an · '+routes[site.id]);
  el('building-name').textContent=site[state.lang];
  el('english-name').textContent=tr(site.en,site.zh);
  el('english-name').lang=tr('en','zh-CN');
  el('art-label').textContent=tr('江岸街景示意','Street illustration');
  document.querySelector('.hero').classList.toggle('long',site.zh.length>=7||state.lang==='en'&&site.en.length>22);
  el('try').textContent=tr('试着问','Try asking');
  el('question').placeholder=tr('关于'+site.zh+'，你想知道什么？','What would you like to know?');
  el('footnote').textContent=tr('史实据公开资料整理，示例问句为虚构场景。英文为项目译文。','Public historical sources · Sample questions · English translations by the project');
  el('manual').textContent=tr('使用说明 ↗','How to use ↗');
  el('guide-info').textContent=hosted
    ? tr('文字问题将发往本站导览服务，请勿填写个人信息。'+(state.cloud?'Qwen 仅接收公开史实与楼名。':'模型未配置，请查阅资料清单或配置后重试。'),
      'Questions go to this site. Avoid private details. '+(state.cloud?'Qwen receives only public facts and place names.':'Model unavailable. Read the catalogue or configure and retry.'))
    : state.cloud
    ? tr('Qwen 可按读音核对楼名。提问原文和录音留在本机。','Qwen can check place names by pronunciation. Your question and audio stay on this device.')
    : tr('本地资料检索 · 可换楼提问或继续追问。','Catalogue search · Name another building or ask about this one.');
  renderList();renderStory();renderPrompts();renderAnswer();renderLookup();
}
function clearPending() {
  state.revision++;
  pending?.abort();
  pending=null;
  el('question').removeAttribute('aria-invalid');
  el('ask').disabled=false;
  el('speak-input').disabled=el('choose-audio').disabled=false;
  notice();
  stopSpeech();
  stopInput();
}
function choose(id) {
  if(state.site) drafts.set(state.site.id,el('question').value);
  clearPending();
  state.site=state.sites.find(b=>b.id===id);
  state.expanded=false;
  state.batch=0;
  state.answer=null;
  state.question='';
  el('question').value=drafts.get(id)||'';
  render();
}
function reset() {
  if(!state.sites.length) return location.reload();
  el('lookup').open=false;
  el('lookup-text').value='';
  el('lookup-scope').value='all';
  state.lang='zh';
  drafts.clear();
  el('question').value='';
  choose(state.sites[0].id);
  window.scrollTo(0,0);
}
async function ask(sample) {
  const submittedSite=state.site;
  const question=sample||el('question').value.trim();
  if (!state.site || el('ask').disabled) return;
  if (!question || question.length>250) {
    el('question').setAttribute('aria-invalid','true');
    notice(tr('请输入 1 至 250 个字。','Enter 1 to 250 characters.'));
    el('question').focus();
    return;
  }
  el('question').removeAttribute('aria-invalid');
  const previous=state.answer?.facts.length===1?state.answer.facts[0].id:null;
  clearPending();
  const token=state.revision;
  state.answer=null;
  state.question=question;
  if (/[\u3400-\u9fff]/.test(question)) state.lang='zh';
  else if (/[a-z]/i.test(question)) state.lang='en';
  el('ask').disabled=true;
  el('speak-input').disabled=el('choose-audio').disabled=true;
  render();
  if(sample && matchMedia('(pointer:fine)').matches) el('question').focus({preventScroll:true});
  notice(tr('正在查找出处并整理回答…','Checking sources and preparing an answer…'));
  const controller=new AbortController();
  pending=controller;
  const timer=setTimeout(()=>controller.abort(),25000);
  try {
    const response=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},
      signal:controller.signal,redirect:'error',
      body:JSON.stringify({building:state.site.id,question,previous,language:state.lang})});
    const data=await response.json();
    if (token!==state.revision)return;
    if (!response.ok) return notice(data.error||tr('问答失败，请重试。','Please try again.'));
    const next=state.sites.find(b=>b.id===data.building);
    if(!next||!Array.isArray(data.facts)||!['answered','unknown'].includes(data.status)
      ||(data.status==='answered')!==Boolean(data.facts.length)
      ||(data.status==='answered'&&(data.mode!=='cloud'||!data.model||typeof data.narration!=='string'||!data.narration||!['zh','en'].includes(data.narrationLanguage)))
      ||!data.facts.every(fact=>next.facts.some(known=>known.id===fact.id)))throw Error('Invalid catalogue reply');
    data.facts=data.facts.map(fact=>next.facts.find(known=>known.id===fact.id));
    if (!sample && el('question').value.trim()===question) el('question').value='';
    drafts.set(submittedSite.id,el('question').value);
    if (data.building!==state.site.id) {
      el('question').value=drafts.get(data.building)||'';
      state.site=next;
      state.expanded=false;
      state.batch=0;
    }
    state.answer=data;
    notice(data.notice);
    render();
    const rect=el('answer').getBoundingClientRect();
    if(rect.bottom>innerHeight||rect.top<0) el('answer').scrollIntoView({block:'nearest'});
  } catch {
    if(token===state.revision) notice(controller.signal.aborted
      ? tr('问答超时，请重试或查阅下方史实。','Request timed out. Retry or search the catalogue.')
      : tr('暂时无法获取可靠答复，请重试或查阅史实。','Unable to verify an answer. Retry or search the catalogue.'));
  } finally {
    clearTimeout(timer);
    if(token===state.revision){
      pending=null;
      el('ask').disabled=el('speak-input').disabled=el('choose-audio').disabled=false;
    }
  }
}
el('ask-form').onsubmit=event=>{event.preventDefault();ask();};
el('question').onkeydown=event=>{
  if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();ask();}
};
el('reset').onclick=reset;
el('picker').onchange=event=>choose(event.target.value);
for (const lang of ['zh','en']) el(lang+'-toggle').onclick=()=>{
  if (!state.site)return;
  stopInput();
  stopSpeech();
  state.lang=lang;
  render();
  if(el('ask').disabled) notice(tr('正在查找出处并整理回答…','Checking sources and preparing an answer…'));
  else if (el('question').hasAttribute('aria-invalid')) notice(tr('请输入 1 至 250 个字。','Enter 1 to 250 characters.'));
};
el('refresh').onclick=()=>{
  if(!state.site)return;
  state.batch=(state.batch+1)%Math.ceil((state.site.facts.length+2)/3);renderPrompts();
};
el('expand-story').onclick=()=>{
  if(!state.site)return;
  stopSpeech();
  const wasExpanded=state.expanded;
  state.expanded=!wasExpanded;
  renderStory();
  if(wasExpanded) el('reading').scrollIntoView({block:'nearest'});
  else el('story').children[3]?.scrollIntoView({block:'nearest'});
};
el('speak-story').onclick=()=>{if(state.site) speak(el('speak-story'),storyFacts(),state.lang);};
function inputVoice(file) {
  if(state.site && !el('ask').disabled) dictate(state.lang, file);
}
el('speak-input').onclick=()=>inputVoice();
el('cancel-input').onclick=stopInput;
el('choose-audio').onclick=()=>el('voice-file').click();
el('voice-file').onchange=event=>{
  const file=event.target.files[0];
  event.target.value='';
  if(file)inputVoice(file);
};
el('question').addEventListener('input',()=>{
  stopInput();
  if(el('question').hasAttribute('aria-invalid')) {
    el('question').removeAttribute('aria-invalid');
    notice();
  }
});
document.addEventListener('keydown',event=>{
  if (event.key==='Escape' && !event.isComposing) {
    stopSpeech();
    stopInput();
  }
});
window.addEventListener('pagehide',()=>{
  if(hosted && state.site)reset();
  else stopInput();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopInput();});
async function init() {
  try {
    const response=await fetch('/api/catalog');
    if(!response.ok)throw Error();
    const data=await response.json();
    state.sites=data.buildings;state.cloud=data.cloud.available;
    setupInput(data.dictation);
    reset();
  } catch {notice('资料加载失败，请检查本机服务并点「重置」重试。');}
}
init();
