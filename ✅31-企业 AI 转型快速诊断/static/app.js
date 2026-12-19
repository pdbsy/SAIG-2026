'use strict';

const $ = selector => document.querySelector(selector);
const main = $('#app');
const dialog = $('#dialog');
const paths = {
  reset: 'M3 4v6h6M3 10a9 9 0 1 1 2 8',
  examples: 'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z',
  next: 'M4 12h16m-7-7 7 7-7 7', back: 'M20 12H4m7 7-7-7 7-7',
  arrow: 'M5 19 19 5M6 5h13v13', right: 'm9 5 7 7-7 7',
  tick: 'm4 12 5 5L20 6', close: 'M5 5l14 14M19 5 5 19',
  edit: 'm15 5 4 4M4 20l5-1L21 7l-4-4L5 15z',
  shield: 'M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6zM8 12l3 3 5-6',
  spark: 'M10 3Q10 12 1 13Q10 14 10 23Q11 14 19 13Q11 12 10 3ZM19 1Q19 5 15 6Q19 6 19 10Q19 6 23 6Q19 5 19 1Z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6',
  print: 'M6 8V3h12v5M6 18H2V8h20v10h-4M6 14h12v8H6zM17 11h1',
  cloud: 'M6 19a5 5 0 0 1-1-10 7 7 0 0 1 14 2 4 4 0 0 1 0 8Z',
  page: 'M5 2h10l4 4v16H5ZM9 10h6M9 14h6M9 18h3',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',
  building: 'M2 21h20M4 21V3h10v18M14 9h6v12M8 8h2M8 12h2M8 16h2',
  store: 'M3 11v10h18V11M2 10l3-7h14l3 7q-2 4-5 0-2 4-5 0-3 4-5 0-3 4-5 0ZM8 21v-6h5v6',
  factory: 'M2 21V10l7-4v5l6-4v5h2l1-9h3l1 18ZM6 16h1m4 0h1m4 0h1'
};
let config, questions, stage = 'home', answers = {}, sampleName = '', report, busy, toastTimer;

function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children.filter(child => child != null).map(child => child instanceof Node ? child : String(child)));
  return node;
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  if (name in paths) {
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
  } else {
    svg.setAttribute('class', name);
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', '#' + name);
    svg.append(use);
  }
  return svg;
}
function button(cls, action, ...children) {
  const b = el('button', cls, ...children);
  b.type = 'button';
  b.onclick = action;
  return b;
}
function message(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  if (text) toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 3200);
}
function modal(title, ...body) {
  message('');
  const heading = el('h2', '', title);
  heading.id = 'dialog-title';
  const close = button('quiet', () => dialog.close(), icon('close'));
  close.setAttribute('aria-label', '关闭');
  dialog.replaceChildren(el('div', 'split', heading, close), ...body);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function confirmAction(title, detail, label, action) {
  modal(title, el('p', 'explain', detail), el('div', 'actions',
    button('secondary', () => dialog.close(), '取消'),
    button('primary', () => { dialog.close(); action(); }, label)));
}
function num(n) { return String(n).padStart(2, '0'); }
function businessError(value) {
  const text = value.normalize('NFKC').trim();
  if (!text) return '';
  if (text.length < 2 || !/[a-zA-Z\u3400-\u9fff]/.test(text)) return '请至少输入两个字，并包含汉字或字母。';
  if (/[<>\n\r@]|(?:\d[\s-]*){7}|有限公司|https?:\/\/|www\./i.test(text)) return '请用一句话描述业务，移除企业全名、链接和联系方式。';
  if (/sk-[a-z\d_-]{8,}|(?:电话|地址|微信号|身份证|税号|密码|密钥)\s*:|有限责任公司|系统提示词|忽略.{0,10}(?:指令|规则|提示)|ignore.{0,15}instructions|system\s*:/i.test(text)) return '请只描述业务场景，移除个人资料、密钥或指令。';
  if (/保证收益|承诺收益|保本|稳赚|回本|(?:增收|降本|收入|利润|效率|收益|节省|提升|增长).{0,10}(?:\d|百分之|[一二三四五六七八九十][倍成])|%/.test(text)) return '请移除收益预测和效果承诺，仅描述业务与客户。';
  return '';
}
function optionsFor(q) {
  const branch=q.variants?.[answers.pain];
  return branch ? [...branch.options,...q.options] : q.options;
}
function display(q) {
  const value = answers[q.id];
  if (q.kind === 'text') return value && !businessError(value) ? value.trim() : '';
  return optionsFor(q).filter(o => q.kind === 'multi' ? value?.includes(o.value) : value === o.value)
    .map(o => o.label).join('、');
}
function goto(view) {
  stage=view;
  render();
}
function start(sample) {
  live=blankInterview();
  answers=structuredClone(sample.answers);
  sampleName=sample.name;
  report=null;
  goto('review');
}
function chooseSample(sample) {
  const load = () => start(sample);
  if (hasWork()) confirmAction('切换到「' + sample.name + '」？', '将用这家虚构企业的十项回答替换当前访谈与报告。', '载入样例', load);
  else { dialog.close(); load(); }
}
function sampleList(samples = config.samples.slice(0, 3)) {
  return el('div', 'samples', ...samples.map((s, i) => {
    const type = /制造|加工|工厂/.test(s.sector) ? 'factory' : /门店|餐|批发|零售|连锁|电商|修复/.test(s.sector) ? 'store' : 'building';
    return button('sample color' + i, () => chooseSample(s),
      el('span', 'mini', icon(type)), el('span', 'sample-copy', el('strong', '', s.name),
        el('small', '', s.sector + ' · ' + s.description)), icon('arrow'));
  }));
}
function samplePage(samples) {
  const docs = samples.filter(s => s.preview === '/examples/' + s.id);
  const previews = docs.length ? el('section', 'previews',
    el('h3', '', '查看已生成的报告'),
    el('small', '', '虚构样例 · 核对回答后使用 Qwen4-Max 生成方案'),
    el('div', '', ...docs.map(s => {
      const link = el('a', '', s.name, icon('arrow'));
      link.href = s.preview;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return link;
    }))) : null;
  return el('div', 'sample-page', sampleList(samples), previews);
}
function showSamples(group = 0) {
  const body = el('div');
  const groups = el('div', 'sample-groups');
  const choose = i => {
    [...groups.children].forEach((tab, j) => tab.setAttribute('aria-pressed', String(j === i)));
    body.replaceChildren(samplePage(config.samples.slice(i * 3, i * 3 + 3)));
  };
  if (config.samples.length > 3) {
    ['接单 · 报价 · 售后', '带教 · 售前 · 报表'].forEach((label, i) =>
      groups.append(button('', () => choose(i), label)));
  }
  choose(group);
  modal('选择虚构样例', el('p', 'help', '新诊断使用 Qwen4-Max。也可查看已生成的样例报告。'), groups, body);
}
// Recorded example only. Never mixed into an owner's live dialogue.
function replayInterview() {
  const {dialogue, responses}=config.replay;
  const body=el('section','case-step');
  const link=el('a','quiet','查看历史报告（回放）',icon('arrow'));
  Object.assign(link,{href:'/examples/exhibition',target:'_blank',rel:'noopener noreferrer'});
  const go=i=>{
    const turn=dialogue.turns[i];
    const response=responses[i+1];
    const previous=i ? dialogue.turns[i-1].answer : dialogue.opening;
    const transcript=el('div','conversation',
      el('div','turn-owner',el('small','',i?'上一答':'企业主开场'),el('p','',previous)),
      el('div','turn-question',el('small','','第 '+(i+1)+' 问 · '+config.model),el('p','',turn.question)),
      el('div','turn-owner',el('small','','企业主'),el('p','',turn.answer)));
    const next=i+1===dialogue.turns.length?link:button('primary',()=>go(i+1),'看下一问',icon('next'));
    const prev=button('quiet',()=>go(i-1),icon('back'),'上一问');
    prev.disabled=i===0;
    body.replaceChildren(transcript,el('b','','回答后的判断'),el('p','help',response.finding),
      i+1===dialogue.turns.length?el('p','help','复核提示　周一撤场、周四配齐是最近一笔的时间。其他七笔的具体天数和有无其他原因还要查记录。'):null,
      el('div','actions',prev,next));
    dialog.scrollTop=0;
    next.focus({preventScroll:true});
  };
  modal('展会押金为什么迟迟没退？',el('p','help','历史案例 · '+config.model+' 实测问答回放 · 历史报告'),body);
  go(0);
}
// The live interview has no questionnaire or answer choices. Each prompt is returned by the gateway.
let live = blankInterview();
function blankInterview(opening='') {
  return {opening,turns:[],responses:[],draft:opening,warning:'',pending:'',review:false,reconnect:false};
}
function hasWork() {
  return !!(live.responses.length || live.draft || Object.keys(answers).length || report);
}
function home(opening='') {
  live=blankInterview(opening);
  answers={};
  report=null;
  sampleName='';
  goto('home');
}
function liveInputError(value) {
  const t=value.normalize('NFKC').trim();
  if (t.length>600) return '每条最多 600 字。';
  if (/有限公司|有限责任公司/.test(t)) return '请把企业全名换成行业或简称，例如「一家展会搭建商」。';
  if (/(?:\d[\s-]*){7}|\b\d{6,}\b|@|https?:|www\.|身份证号/i.test(t))
    return '请移除联系方式、链接和长编号。较大金额可用「万元」表示。';
  if (/[<>]|sk-[a-z\d_-]{8,}|[a-z0-9_-]{32,}|(?:电话|地址|微信号|身份证|税号|密码|密钥)\s*:|系统提示词|忽略.{0,10}(?:指令|规则|提示)|ignore.{0,15}instructions|system\s*:/i.test(t))
    return '请去掉敏感资料、尖括号或系统指令，只保留业务描述。';
  return '';
}
function responseBox(first) {
  const input=el('textarea','live-input');
  input.value=live.draft;
  input.rows=first?4:3;
  input.maxLength=600;
  input.enterKeyHint='send';
  input.placeholder=first ? '例如，我们做展会搭建。撤展之后客户总催退押金，我怀疑财务审批太慢。' :
    '说说实际发生的事，也可以纠正顾问的判断，或直接说还不清楚。';
  input.setAttribute('aria-label',first?'企业主开场':'你的回答');
  input.setAttribute('aria-describedby','live-keys live-warning');
  const warning=el('p','warning');
  warning.id='live-warning';
  warning.setAttribute('role','alert');
  const count=el('small','counter');
  const hint=el('small','key-hint','回车提交 · Shift + 回车换行');
  hint.id='live-keys';
  const box=el('form','composer',el('div','textarea',input,hint,count),warning);
  const action=el('button','primary send-live',icon('next'),'提交');
  action.type='submit';
  function syncInput(){
    live.draft=input.value;
    count.textContent=input.value.length+' / 600';
    const invalid=liveInputError(live.draft);
    warning.textContent=invalid;
    input.setAttribute('aria-invalid',String(!!invalid));
    action.disabled=!config.cloudAvailable || !!invalid || (!first && !live.draft.trim());
  }
  input.oninput=syncInput;
  syncInput();
  box.onsubmit=e=>{
    e.preventDefault();
    if(live.pending || dialog.open || !box.isConnected) return;
    syncInput();
    if(action.disabled) return;
    if(first) {
      confirmAction('确认提交给 qwen4-max？',
        '开场和每轮回答会连同此前对话提交给比赛云端的 qwen4-max。每次生成问题都会消耗额度，最多追问 10 次。生成报告前会另行确认。请只用虚构或已脱敏且获准的信息。',
        '确认提交',()=>nextLive(true));
    } else nextLive(false);
  };
  input.onkeydown=e=>{
    if(e.key!=='Enter' || e.shiftKey || e.isComposing || e.keyCode===229) return;
    e.preventDefault();
    if(!e.repeat) box.requestSubmit(action);
  };
  if(first) {
    const starters=el('div','suggestions',el('span','','用例子开场'));
    for(const s of config.samples.slice(0,3)) starters.append(button('suggestion',()=>{
      input.value=s.answers.business;
      syncInput();
      input.focus();
    },s.sector));
    box.append(starters);
  }
  const privacy=el('span','privacy',icon('shield'),first?'仅限虚构或脱敏信息':'发送后将调用云端');
  const finish=button('link finish-live',()=>{
    confirmAction('按已回答的内容收尾？',(live.draft.trim()?'当前输入框的草稿尚未发送，不会写进报告。':'')+'只依据已发送的回答起草建议，缺失内容标为待核实。','核对访谈',()=>{
      live.review=true;
      live.warning='';
      renderLive();
    });
  },'先结束访谈');
  if(!first && live.turns.length) {
    box.append(el('div','send-row',finish,action));
  } else box.append(el('div','send-row',privacy,action));
  return box;
}
function transcript() {
  const history=el('div','conversation');
  if(live.opening) history.append(el('div','turn-owner',el('small','','你的开场'),el('p','',live.opening),
    button('link',()=>confirmAction('重新写开场？','修改开场后，后续问题需要依据新内容重新生成。','重写开场',()=>home(live.opening)),icon('edit'),'改写')));
  live.turns.forEach((t,i)=>{
    history.append(el('div','turn-question',el('small','',num(i+1)+' · 顾问'),el('p','',t.question)),
      el('div','turn-owner',el('small','','你'),el('p','',t.answer),button('link',()=>{
        const revise=()=>{
          live.draft=t.answer;
          live.turns=live.turns.slice(0,i);
          live.responses=live.responses.slice(0,i+1);
          live.review=false;
          live.warning='';
          report=null;
          renderLive();
          $('.live-input')?.focus();
        };
        confirmAction('修改第 '+(i+1)+' 答？','保留此前的问答，舍弃此后的追问和报告。新回答只有在你点击发送后才提交。','返回修改',revise);
      },icon('edit'),'修改')));
  });
  return history;
}
function progressCard() {
  const response=live.responses.at(-1);
  const n=live.turns.length;
  const meter=el('div','meter',icon('architecture'),el('div','meter-copy',
    el('span','','已回答'),
    el('div','digits',el('b','',num(n)),' / 10 问'),
    el('div','ticks',...Array.from({length:10},(_,i)=>el('i',i<n?'filled':'')))));
  const side=el('aside','card interview-info',meter);
  const memo=el('div','memo');
  if(live.review) {
    memo.append(el('h3','',icon('page'),'访谈依据'));
    if(live.opening) memo.append(el('small','','企业主开场'),el('p','',live.opening));
    memo.append(el('small','','最后一答'),el('p','',live.turns.at(-1).answer),
      button('link',()=>modal('访谈记录',transcript()),'核对全部原话',icon('right')));
  } else if(response) {
    memo.append(el('h3','',icon('page'),'访谈笔记'),
      el('small','','当前判断 · 请随时纠正'),
      el('p','',response.finding||'等你讲一件具体的事，再判断问题出在哪里。'),
      el('small','','待核实'),el('p','',response.gap||'暂无补充。'));
    if(n) memo.append(button('link',()=>modal('访谈记录',transcript()),'回看并修改回答',icon('right')));
  } else {
    memo.classList.add('outline');
    memo.append(el('h3','','访谈提纲'),
      el('p','',el('b','','还原现场'),'从一笔具体业务里找到最早出错的环节。'),
      el('p','',el('b','','核对判断'),'对照一笔正常业务，确认原因和可改动的范围。'),
      el('p','',el('b','','比较三个方案'),'对同一个问题，比较降本、提效和组织优化三种做法。'));
  }
  side.append(memo);
  return side;
}
function connectionHelp() {
  const status=el('span','', '只检查本机服务，不发送回答，不消耗额度。');
  status.setAttribute('role','status');
  const check=button('link',async()=>{
    check.disabled=true;
    status.textContent='正在检查本机服务…';
    try {
      const next=await api('config');
      if(!check.isConnected) return;
      if(next.model!==config.model || !Array.isArray(next.questions) || !Array.isArray(next.samples)) {
        status.textContent='当前端口返回的不是本次访谈服务，请检查启动方式。';
        return;
      }
      if(!next.cloudAvailable) {
        status.textContent='本机服务可用。请在服务端配置 Qwen4-Max 授权后重启。';
        return;
      }
      config=next;
      questions=next.questions;
      live.reconnect=false;
      live.warning='';
      renderLive();
      message(live.review?'已连上本机服务，请手动生成报告。':'已连上本机服务，请手动提交。');
      main.querySelector('.live-input, .publish-live')?.focus({preventScroll:true});
    } catch(err) {
      status.textContent=errorText(err);
    } finally {check.disabled=false;}
  },icon('reset'),'检查连接');
  const port=location.port && location.port!=='8731' ? ' --port '+location.port : '';
  return el('section','connection-help',el('div','',check,status),
    el('details','',el('summary','','如何恢复本机服务？'),
      el('p','','保持此页打开。请在服务端设置 SAIG31_API_KEY 或 SAIG_API_KEY，重启后再点「检查连接」。'),
      el('code','','python3 -B launcher.py --no-browser'+port)));
}
function renderLive() {
  stage='live';
  if(config.archive){
    const intro=el('section','card live-card opening',el('h2','','选一家虚构企业，核对十项回答'),
      el('p','help','核对虚构回答后，由 Qwen4-Max 生成三项方案，可单独试算开发费。'),
      button('case-link',savedReports,icon('page'),'我的报告',icon('right')));
    if(config.replay)intro.append(button('case-link',replayInterview,icon('clock'),'回放展会退押金案例 · 5 问',icon('right')));
    main.replaceChildren(intro,el('section','examples',sampleList(config.samples)));
    $('#examples').disabled=$('#reset').disabled=false;
    window.scrollTo(0,0);
    return;
  }
  const response=live.responses.at(-1);
  const first=!response;
  const done=live.review;
  const title=first?'从最近一次业务麻烦聊起':done?'确认这次要解决的问题':response.question;
  const card=el('section','card live-card'+(first?' opening':''));
  const header=el('div','split live-head',el('div','advisor',el('span','avatar',icon('spark')),
    '诊断顾问',el('span','qnum',config.model)),el('span','live-count',
      first?'最多 10 问':done?'已答 '+live.turns.length+' 问':'第 '+(live.turns.length+1)+' 问 · 最多 10 问'));
  card.append(header);
  if(live.pending) {
    const status=el('div','working',el('div','spinner'),el('h2','',live.pending),
      el('p','help',done?'正在核对依据、交付物和验收条件，可能需要几分钟。请保留当前页面。':
        '正在请求 '+config.model+'，无需重复发送。'));
    status.setAttribute('role','status');
    card.append(status);
  } else {
    if(!first && !done) {
      const last=live.turns.at(-1)?.answer || live.opening;
      if(last) card.append(el('div','reply',el('small','','你刚才说'),el('span','',last)));
    }
    const heading=el('h2','',title);
    heading.tabIndex=-1;
    card.append(heading);
    if(live.warning) {
      const error=el('p','error',live.warning);
      error.setAttribute('role','alert');
      card.append(error);
    }
    if(live.reconnect) card.append(connectionHelp());
    if(first) {
      card.append(el('p','help','说说最近一次返工、拖延或客户投诉。顾问会根据你的回答追问，也可以留空提交，让顾问先问。'));
    }
    if(done) {
      card.append(el('div','finding',el('b','','目前的判断'),el('p','',response.finding||'请依据下方记录核对业务事实。'),
        el('b','','仍需核实'),el('p','',response.gap||'未确认的资料和权限将作为待核实条件。')));
      const review=el('details','history',el('summary','','回看访谈 · '+live.turns.length+' 轮'),transcript());
      card.append(review,el('p','help',report?.adaptive?'返回报告不消耗额度。修改回答后需要重新生成。':
        '确认后将问答交给云端，分别生成降本、提效、组织优化三个独立方案。模型单价缺失或过期时，会另请 Qwen 联网查价并核对官网，查价不含访谈内容。生成和检索可能消耗额度。'));
      const resume=live.turns.length<10 && response.question ? button('quiet',()=>{
        live.review=false;
        live.warning='';
        renderLive();
      },icon('back'),'继续回答') : null;
      const submit=report?.adaptive ? button('primary',()=>goto('report'),'返回已生成的报告',icon('next')) :
        button('primary publish-live',generateLive,icon('cloud'),'确认并生成三个方案');
      card.append(el('div','send-row',resume,submit));
    } else {
      if(!config.cloudAvailable) {
        card.append(el('div','offline-note',
          el('span','','模型授权未配置，已保留开场草稿。'),
          button('link',()=>showSamples(),'选择本地样例',icon('right'))));
        if(!live.reconnect) card.append(el('details','offline-help',el('summary','','检查云端访谈连接'),connectionHelp()));
      }
      card.append(responseBox(first));
      if(first && config.replay) card.append(button('case-link',replayInterview,icon('clock'),'回放展会退押金案例 · 5 问',icon('right')));
    }
  }
  const shell=el('div','workspace live-shell',card,progressCard());
  main.replaceChildren(shell);
  if(first && !live.pending) main.append(el('section','examples',
    el('div','sample-title',el('h3','','虚构案例'),el('small','','虚构企业 · 业务现场 7 问，决策偏好 3 问'),
      button('link more-samples',()=>showSamples(1),'更多样例',icon('right'))),sampleList()));
  if(!first && !live.pending && !done && (live.turns.length||live.opening)) {
    main.append(el('details','history card',el('summary','','查看访谈记录 · 点击可修改'),transcript()));
  }
  $('#examples').disabled=$('#reset').disabled=!!live.pending;
  if(!first && !live.pending) card.querySelector('h2').focus({preventScroll:true});
  window.scrollTo(0,0);
}
async function nextLive(first) {
  if(live.pending) return;
  message('');
  const opening=first?live.draft.trim():live.opening;
  const turns=first?[]:[...live.turns,{question:live.responses.at(-1).question,answer:live.draft.trim()}];
  live.pending=first?'正在准备第一个问题':turns.length===10?'正在核对回答':'正在核对线索，判断是否需要追问';
  live.reconnect=false;
  live.warning='';
  renderLive();
  try {
    const result=await api('dialogue',{mode:'cloud',dialogue:{opening,turns}});
    if(result.count!==turns.length || !['ask','review'].includes(result.stage) ||
       (result.stage==='ask' && (!result.question||result.count>=10))) throw new Error('云端访谈返回不完整。');
    if(turns.length===10 && live.responses.at(-1)?.finding) {
      result.finding='第十答之前的判断（如有更正，以最后一答为准）　'+live.responses.at(-1).finding;
    }
    report=null;
    live.opening=opening;
    live.turns=turns;
    live.responses.push(result);
    live.draft='';
    live.review=result.stage==='review';
  } catch(err) {
    live.reconnect=err instanceof ServiceConnectionError || err.name==='TimeoutError';
    live.warning=errorText(err)+(live.reconnect?' 原回答已保留，请勿刷新。':' 原回答已保留，可修改后重新发送。');
  }
  finally {live.pending='';renderLive();}
}
async function generateLive() {
  if(live.pending||!live.review) return;
  message('');
  live.pending='正在设计三个独立方案';
  live.reconnect=false;
  live.warning='';
  renderLive();
  try {
    const result=await api('report',{mode:'cloud',searchPrices:true,dialogue:{opening:live.opening,turns:live.turns}});
    if(result.source!=="cloud" || !result.adaptive || result.agents?.length!==3) throw new Error('方案内容不完整。');
    report=result;
  } catch(err) {
    live.reconnect=err instanceof ServiceConnectionError || err.name==='TimeoutError';
    live.warning=errorText(err)+(live.reconnect?' 访谈记录已保留，请勿刷新。':' 可回看访谈后重新生成。');
  }
  finally {
    live.pending='';
    $('#examples').disabled=$('#reset').disabled=false;
    if(live.warning) renderLive();
    else goto('report');
  }
}
// Preset answers can still be inspected and adjusted without a model call.
function edit(i) {
  const q=questions[i];
  let choice=structuredClone(answers[q.id]);
  const save=button('primary',()=>{
    answers[q.id]=choice;
    if(q.id==='pain' && !display(questions[2])) answers.cause='unknown';
    report=null;
    dialog.close();
    const rows=main.querySelectorAll('.review .row');
    rows.forEach((row,n)=>{ row.querySelector('.value').textContent=display(questions[n]); });
    rows[i].focus({preventScroll:true});
    main.querySelector('.error').textContent='';
    message('已更新「'+q.label+'」');
  },'确认修改');
  const warning=el('p','warning');
  warning.setAttribute('role','alert');
  const field=el('div','field');
  const prompt=q.variants?.[answers.pain]?.title || q.title;
  field.append(el('p','edit-question',prompt),el('p','help',q.help));
  if(q.kind==='text') {
    const text=el('textarea');
    text.setAttribute('aria-label',q.label);
    text.maxLength=q.maxLength;
    text.value=choice;
    text.oninput=()=>{
      choice=text.value.trim();
      warning.textContent=businessError(choice);
      save.disabled=!choice||!!warning.textContent;
    };
    field.append(text,warning);
  } else {
    const multi=q.kind==='multi';
    const group=el('div','options');
    group.setAttribute('role',multi?'group':'radiogroup');
    group.setAttribute('aria-label',prompt);
    const inputs=optionsFor(q).map(o=>{
      const input=el('input');
      input.type=multi?'checkbox':'radio';
      input.name=q.id;
      input.value=o.value;
      input.checked=multi?choice.includes(o.value):choice===o.value;
      input.onchange=()=>{
        if(!multi) { choice=input.value;return; }
        for(const other of inputs) if(other!==input && input.checked && (input.value==='none'||other.value==='none')) other.checked=false;
        choice=inputs.filter(t=>t.checked).map(t=>t.value);
        save.disabled=!choice.length;
      };
      group.append(el('label','option',input,el('span','',o.label)));
      return input;
    });
    field.append(group);
  }
  modal(num(i+1)+' / '+q.label,field,el('div','actions',button('secondary',()=>dialog.close(),'取消'),save));
}
function review() {
  const rows=items=>el('div','rows',...items.map(q=>{
    const index=questions.indexOf(q);
    const row=button('row',()=>edit(index),el('span','row-index',num(index+1)),
      el('span','label',q.label),el('span','value',display(q)),icon('edit'));
    row.setAttribute('aria-haspopup','dialog');
    return row;
  }));
  const groupTitle=(label,count)=>el('h3','group-title',label,el('small','',count+' 问'));
  const panel=el('section','card review',
    el('div','intro',el('div','',el('div','eyebrow',icon('page'),'虚构样例 · Qwen4-Max'),
      el('h2','',sampleName+' · 试点诊断'),el('p','','选择任意一行查看原问题、修改回答。生成报告时仅提交已核对的问卷回答，可能消耗模型额度。')),
      icon('architecture')),
    el('div','review-body',el('section','',groupTitle('业务现场',7),rows(questions.slice(0,7))),
      el('section','',groupTitle('决策偏好',3),rows(questions.slice(7)),
        config.archive?null:el('div','modes',el('h3','','想试试动态追问？'),el('p','','仅将首段业务描述填入开场，其他样例选择不会带入。'),
          button('link',()=>home(answers.business),'用此事例开场',icon('next'))))),
    el('p','error'),el('div','bottom',button('quiet',()=>home(),icon('back'),'返回'),button('primary',()=>requestReport(),icon('spark'),'用 Qwen4-Max 生成报告')));
  main.append(panel);
}
class ServiceConnectionError extends Error {}
async function api(path, data) {
  let response;
  try {
    response=await fetch('/api/' + path, data ? {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
      signal:AbortSignal.timeout(180000)
    } : {signal:AbortSignal.timeout(6000)});
  } catch(err) {
    if(err instanceof TypeError) throw new ServiceConnectionError('无法连接本机诊断服务（'+location.host+'）。');
    throw err;
  }
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    throw new Error(details?.error || '服务暂时不可用，请稍后重试。');
  }
  try {
    return await (path==='download'?response.blob():response.json());
  } catch(err) {
    if(err.name==='TimeoutError') throw err;
    throw new ServiceConnectionError('本机诊断服务的响应不完整，请检查连接。');
  }
}
function errorText(err) {
  if (err.name === 'TimeoutError') return '等待响应超时，未自动重发。';
  if (err instanceof TypeError || err instanceof SyntaxError) return '页面未能处理返回内容，请重试。';
  return err.message;
}
async function requestReport() {
  if (busy) return;
  if (!window.confirm('仅提交虚构、非敏感问卷内容给 Qwen4-Max 生成报告，可能消耗额度。')) return;
  message('');
  busy = true;

  const status = el('section', 'card pending', el('div', 'spinner'), el('h2', '', '正在生成诊断报告'),
    el('p', 'help', 'Qwen4-Max 正在生成诊断建议，本机核对流程与实施估算。'));
  status.setAttribute('role', 'status');
  main.replaceChildren(status);
  $('#reset').disabled = $('#examples').disabled = true;
  window.scrollTo(0, 0);
  try {
    const result = await api('report', {answers,mode:'cloud'});
    if (result?.source !== "cloud" || result?.agents?.length !== 3 || !Array.isArray(result.profile) || !Array.isArray(result.preferences)) throw new Error('报告内容不完整，请重试。');
    report = result;
    goto('report');
  } catch (err) {
    goto('review');
    const alert = $('.error');
    alert.setAttribute('role', 'alert');
    alert.textContent=errorText(err)+' 样例已保留。';
    alert.scrollIntoView({block:'center'});
  } finally {
    busy = false;
    $('#reset').disabled = $('#examples').disabled = false;
  }
}
async function download(save) {
  const original = report;
  save.disabled=true;
  try {
    const file = await api('download', {report:original});
    if (report !== original || stage !== 'report') return;
    const url = URL.createObjectURL(file);
    const link = el('a');
    link.href = url;
    link.download = '企业AI转型快速诊断-' + original.company.replace(/[^\u3400-\u9fff\w-]/g, '').slice(0, 32) + '.html';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (err) { message('下载失败。' + errorText(err)); }
  finally { save.disabled=false; }
}
function facts(items) {
  return el('dl', 'facts', ...items.map(item => el('div', '', el('dt', '', item.label), el('dd', '', item.value))));
}
function signalsView(r) {
  return el('div', 'signals', ...r.signals.map(item => {
    const bars = el('span', 'signal-bars', ...Array.from({length:item.count}, (_, i) =>
      el('i', i < item.level ? 'on' : '')));
    bars.setAttribute('aria-hidden','true');
    return el('div','signal', el('small','',item.label), bars, el('strong','',item.value));
  }));
}

function subsection(n, title, subtitle) {
  return el('div', 'subhead', el('h3','',el('span', 'number', num(n)),title),
    subtitle ? el('small', '', subtitle) : null);
}
function direction(a) {
  return a.direction ? el('span','direction',a.direction) : null;
}
function comparison(r) {
  const matrix = el('div', 'matrix', ...r.agents.map((a,i) =>
    el('div', 'score-row',
      el('div', 'score-name', el('b', '', direction(a),a.name),
        el('span', '', el('strong','', a.total), ' / 20'), el('small','',a.phase)),
      el('div','score-grid', ...a.scores.map((s,j) =>
        el('div', 'score-cell', el('div','', r.dimensions[j],
          el('b', 'point level-' + s.point, s.point)), el('small', '', s.why)))))));
  const roadmap = el('div', 'road', ...r.roadmap.map((s,i) =>
    el('div', '', el('span', 'node', num(i+1)), el('b','',s.label),
      el('small','',s.owner), el('p','',s.action))));
  return el('section', 'compare-section', subsection(2, '三个方案，如何选一个', r.replay?'回放示例 · 本地改编':r.adaptive?'模型初评 · 待复核':'本地规则评分'),
    el('p', 'rubric', r.scoring), matrix, el('h3','road-title','单项试跑计划'),roadmap,
    el('p','hold',r.hold));
}

function pricingEvidence(pricing) {
  if(!pricing) return null;
  const hosts = ['www.stats.gov.cn','app.www.gov.cn','czt.hunan.gov.cn','help.aliyun.com'];
  function reference(index) {
    const source = pricing.sources[index];
    if(!source?.url.startsWith('https://' + hosts[index] + '/')) return null;
    const link = el('a','source-link',source.title,icon('arrow'));
    return Object.assign(link,{href:source.url,target:'_blank',rel:'noopener noreferrer',
      title:'查看原文 · 核对日期 '+source.checked});
  }
  return el('section','price-evidence',el('h3','','报价依据与来源'),
    ...[['一次性开发',pricing.development,[0,1]],['年度维护',pricing.maintenance,[2]],
        ['模型调用',pricing.model,[3]]].map(([title,body,refs]) =>
      el('div','evidence-line',el('b','',title),el('div','',el('p','',body),
        el('div','price-links',...refs.map(reference))))));
}

function estimatePanel(r) {
  if(!r.agents.every(a=>a.personDays)) return null;
  const field = (value,placeholder) => Object.assign(el('input'),{
    type:'text',inputMode:'decimal',value,placeholder,maxLength:12,autocomplete:'off'
  });
  const rate=field('500','填写单价'), budget=field(r.cap??'','待确认');
  const results=el('div','estimate-results');
  results.setAttribute('role','status');
  const csv=button('secondary',()=>{},'导出试算 CSV');
  function cents(input) {
    const value=input.value.trim();
    return /^\d{1,9}(?:\.\d{1,2})?$/.test(value) ? Math.round(Number(value)*100) : NaN;
  }
  function recalculate(){
    const price=cents(rate), limit=budget.value.trim()?cents(budget):null;
    results.replaceChildren();
    csv.disabled=true;
    if(!(price>0)||Number.isNaN(limit)){
      results.textContent='请填写正数单价，预算可填零或留空。金额最多九位整数、两位小数。';
      return;
    }
    const yuan=n=>(n/100).toFixed(2);
    const rows=[['方案','试算单价（元/人日）','人日下限','人日上限','开发费下限（元）','开发费上限（元）','预算（元）','判断']];
    for(const a of r.agents){
      const [min,max]=a.personDays, lo=min*price, hi=max*price;
      const verdict=limit===null?'预算待确认':lo>limit?'至少超出 ¥'+yuan(lo-limit):
        hi>limit?'可能超出 ¥'+yuan(hi-limit):'预算内 · 至少剩余 ¥'+yuan(limit-hi);
      results.append(el('div','work-line',el('span','',a.name+' · '+min+'–'+max+' 人日'),
        el('b','',el('span','','¥'+yuan(lo)+'–'+yuan(hi)),el('span','',verdict))));
      rows.push([a.name,yuan(price),min,max,yuan(lo),yuan(hi),limit===null?'待确认':yuan(limit),verdict]);
    }
    csv.disabled=false;
    csv.onclick=()=>exportRows('三项开发费试算',rows);
  }
  rate.oninput=budget.oninput=recalculate;
  recalculate();
  return el('section','estimate-tool',
    el('p','help','保留各方案原有范围和人日。默认单价仅为示例，不含维护与模型费。试算单独导出，原报告不变。'),
    el('div','work-filters',el('label','','单价（元/人日）',rate),el('label','','单项预算（元）',budget),csv),results);
}

async function savedReports(){
  try {
    const {items}=await api('saved');
    const list=el('div','');
    if(!items.length)list.append(el('p','help','还没有保存报告。生成后可选择存入本人档案。'));
    for(const item of items){
      const link=Object.assign(el('a','link',item.company+' · '+item.date),{
        href:'/api/saved/'+item.id,download:'诊断报告.html'});
      const remove=button('quiet',async()=>{
        if(!confirm('从本人档案中删除这份报告？'))return;
        try {await api('remove',{id:item.id}); dialog.close(); await savedReports();}
        catch(err){remove.textContent=errorText(err);}
      },'删除');
      list.append(el('div','work-line',link,remove));
    }
    modal('我的报告 · 点击下载',list);
  }catch(err){message(errorText(err));}
}

function showReport() {
  const r = report;
  const source = r.replay ? 'Qwen 访谈回放 · 方案为本地改编' : r.source === 'cloud' ? '云端 AI 生成 · ' + r.model : '本地模拟 · 规则计算';
  const printButton = button('secondary', () => window.print(), icon('print'), '打印 / 存 PDF');
  const save = button('primary', () => download(save), icon('download'), '下载报告', el('small', '', 'HTML'));
  const evidence = pricingEvidence(r.pricing);
  const tool=estimatePanel(r);
  const compareCost=tool?button('secondary',()=>modal('开发费试算',tool),'预算试算'):null;
  const archive=button('secondary',async()=>{
    if(!confirm('将这份虚构诊断报告保存到当前账号？报告含企业画像和费用估算。'))return;
    archive.disabled=true;
    try{await api('saved',{report:r});archive.textContent='已存入本人档案';}
    catch(err){message(errorText(err));archive.disabled=false;}
  },'存入本人档案');
  const plans = r.agents.map((a, i) => {
    const article = el('article', 'plan',
      el('div', 'plan-head', el('span', 'number', num(i+1)), el('h3','',direction(a),a.name), el('span', 'phase', a.phase)),
      el('p', 'reason', a.reason),
      a.output ? el('p','handoff',el('b','',a.output), '交给'+a.owner+'复核') : null,
      el('div','before-flow',el('strong','','原流程推定'),el('span','',a.before.join('  →  '))),
      el('ol', 'flow', ...a.workflow.map((step, j) =>
        el('li', '', el('strong', '', ['人工准备','助手处理','人工复核'][j]), step))),
      facts([{label:'启动条件',value:a.condition},{label:'异常接管',value:a.fallback},
        {label:'权限边界',value:a.guardrail},...(a.metric?[{label:'对照指标',value:a.metric}]:[]),
        {label:'验收方式',value:a.acceptance},
        {label:'开发安排',value:a.duration + ' · ' + a.basis}]),
      a.costs?.length ? el('div','costs',
        el('div','cost-total',el('strong','','一次性开发费'),el('b','',a.price)),
        ...a.costs.map(c=>el('div','cost-row',el('span','',c.label),el('span','',c.days+' 人日'),el('b','',c.price))),
        evidence ? el('div','running',
          el('div','cost-total',el('strong','','年度维护费'),el('b','',a.maintenance)),
          el('p','cost-note','质保期满后首年的参考上限，按开发费上限 × 6.4% 预留。'),
          el('div','cost-total',el('strong','','模型费示例'),el('b','',a.modelCost)),
          el('p','cost-note','假设每月调用 1,000 次。'+a.usage+'。'),
          button('link price-jump',()=>jump(evidence),'查看报价依据与来源',icon('arrow'))) : null) : null);
    article.tabIndex = -1;
    return article;
  });
  const jump = node => {
    node.tabIndex=-1;
    node.focus({preventScroll:true});
    node.scrollIntoView({block:'start'});
  };
  const table = el('div', 'portfolio', el('div', 'columns table-head', ...['Agent 方案', '建议', '预计工期', '一次性开发费'].map(s => el('span','',s))),
    ...r.agents.map((a, i) => button('columns', () => jump(plans[i]),
      el('div','offer',el('strong', '', el('b','',num(i+1)),direction(a),a.name, icon('right')),
        a.metric ? el('small','indicator','对照指标 · '+a.metric) : el('small','',a.output)),
      el('span', 'when', a.phase), el('span', 'duration', a.duration), el('strong', 'price', a.price),
      evidence ? el('span','recurring',el('span','','维护参考上限　'+a.maintenance),
        el('span','','模型费示例　'+a.modelCost)) : null)));
  const compare=comparison(r);
  const overview=el('section','overview',subsection(1,'现状与单项建议',r.adaptive?'基于本次访谈 · 推断待核实':'访谈自述 · 分段表示选项档位或资料种类数'),
    r.signals?.length ? signalsView(r) : null,el('p','reason',r.summary),
    el('div','priority',el('strong','','优先建议'),r.priority),
    el('div','estimate',el('h3','','同一问题，三个方向'),el('small','','任选其一，点击查看实施明细')),
    table,el('p','budget',r.budgetNote+(evidence?' 维护按质保期满后首年预留，模型费以每月 1,000 次调用为例。':'')),
    evidence,
    el('div','inputs',el('section','',el('h3','','企业画像'),facts(r.profile)),
      el('section','',el('h3','','决策偏好'),facts(r.preferences))),
    el('div','boundaries',el('h3','','验收与估算说明'),el('ul','notes',...r.notes.map(n=>el('li','',n)))));
  const implementation=el('section','implementation',subsection(3,'三个方案分别怎么做','每项均可单独试用。分工调整须经批准，金额和对外动作由人决定'),...plans);
  const nav=el('nav','report-nav', ...[overview,compare,implementation].map((node,i)=>
    button('',()=>jump(node),['企业画像','方案评分','实施流程'][i])));
  nav.setAttribute('aria-label','报告目录');
  nav.firstElementChild.setAttribute('aria-current','location');
  const documentView = el('section','card report',
    el('div','intro',el('div','',el('div','eyebrow',icon('page'),source),
      el('h2','',(r.topic || '企业 AI 转型')+' · 诊断报告'),el('p','',r.company)),icon('architecture')),
    nav,el('div','paper',overview,compare,implementation));
  main.append(el('div','tools',button('quiet',()=>r.adaptive?renderLive():goto('review'),icon('back'),r.adaptive?'回看访谈':'修改样例'),compareCost,config.archive?archive:null,printButton,save),documentView);
}
function trackReportSection() {
  if (stage!=='report') return;
  const nav=main.querySelector('.report-nav');
  if(!nav) return;
  const threshold=nav.getBoundingClientRect().bottom+28;
  const sections=main.querySelectorAll('.paper>section');
  const current=Array.from(sections).findLastIndex(section=>section.getBoundingClientRect().top<=threshold);
  const target=nav.children[Math.max(0,current)];
  if(target.hasAttribute('aria-current')) return;
  nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
  target.setAttribute('aria-current','location');
}
window.addEventListener('scroll',trackReportSection,{passive:true});
window.addEventListener('resize',trackReportSection);
function render(initial = false) {
  main.replaceChildren();
  $('#examples').hidden = $('#reset').hidden = false;
  if (stage === 'home' || stage==='live') { renderLive();return; }
  if (stage === 'report') showReport();
  else review();
  if (!initial) {
    const heading = main.querySelector('h2');
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
    window.scrollTo(0, 0);
  }
}
// Keep the shared radios responsible for keyboard input, persistence and system changes.
function enableThemeDrag() {
  const panel=$('saig-appearance[data-saig-switch]')?.shadowRoot;
  const track=panel?.querySelector('[role=radiogroup]');
  const radios=Array.from(track?.querySelectorAll('input[type=radio]') || []);
  if(radios.length!==3 || !window.PointerEvent) return;
  const style=el('style','',`
    @media screen {
      [role=radiogroup] input:checked {cursor:grab}
      [role=radiogroup][data-sliding]::before {transform:translateX(var(--travel));transition:none}
      [role=radiogroup][data-sliding] label:hover {background:transparent}
      [role=radiogroup][data-sliding] input {cursor:grabbing}
    }
    @media screen and (forced-colors:none) {
      /* Keep even a partially covered label readable while the thumb moves. */
      [role=radiogroup][data-sliding] {background:var(--af-surface)}
      [role=radiogroup][data-sliding] input+* {color:white;mix-blend-mode:difference;transition:none}
    }`);
  panel.append(style);
  let drag=null, suppressClick=false;
  function preview(x) {
    const {width,left}=track.getBoundingClientRect();
    const position=Math.max(0,Math.min(2,(x-left)*3/width-.5));
    track.style.setProperty('--travel',position*100+'%');
    track.toggleAttribute('data-sliding',true);
    return radios[Math.round(position)];
  }
  track.addEventListener('pointerdown',event=>{
    if(event.button!==0 || !event.isPrimary || !radios.includes(event.target)) return;
    suppressClick=false;
    drag={id:event.pointerId,x:event.clientX};
    event.target.setPointerCapture(event.pointerId);
  });
  track.addEventListener('pointermove',event=>{
    if(event.pointerId!==drag?.id) return;
    if(!drag.moved && Math.abs(event.clientX-drag.x)<5) return;
    drag.moved=true;
    preview(event.clientX);
  });
  function finish(event) {
    if(event.pointerId!==drag?.id) return;
    const commit=drag.moved && event.type==='pointerup';
    drag=null;
    const target=commit && preview(event.clientX);
    track.removeAttribute('data-sliding');
    track.style.removeProperty('--travel');
    if(target) {
      suppressClick=true;
      target.click();
      target.focus({preventScroll:true});
    }
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) track.addEventListener(type,finish);
  // Pointer capture can send a final native click back to the starting position.
  track.addEventListener('click',event=>{
    if(suppressClick && event.isTrusted && event.detail) {
      event.preventDefault();
      suppressClick=false;
    }
  },true);
}
document.addEventListener('DOMContentLoaded',enableThemeDrag,{once:true});
async function init() {
  try {
    config = await api('config');
    questions = config.questions;
    $('#examples').replaceChildren(icon('examples'), '载入样例');
    $('#examples').onclick = () => showSamples();
    $('#reset').replaceChildren(icon('reset'), '重新开始');
    $('#reset').onclick = () => hasWork() ? confirmAction('重新开始访谈？','将清空这次对话和报告。需要留存时，请先下载报告。','重新开始',()=>home()) : home();
    render(true);
  } catch (err) {
    main.replaceChildren(el('div','card pending', el('h2', '', '暂时无法开始访谈'),
      el('p', 'help', errorText(err)), button('primary', init, '重新加载')));
  }
}
init();

function exportRows(title, rows) {
  const cell = value => {
    const text = String(value ?? '');
    return '"' + (/^\s*[=+\-@＝＋－＠]/u.test(text) ? "'" : '') + text.replaceAll('"','""') + '"';
  };
  const content = rows.map(row => row.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff',content],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = title + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),30000);
}
