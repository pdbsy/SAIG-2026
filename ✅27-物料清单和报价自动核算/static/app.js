'use strict';
const $ = selector => document.querySelector(selector);
const {audit, repair, money, cents} = Quote;
let sheet, tab = 'rows', result, dirty = false, timer;
let rowFilter = 'all';
const hosted=document.documentElement.hasAttribute('data-hosted');
if(hosted) {
  $('.readerLine p').textContent='托管环境只识别服务器内置虚构样例，自备资料请在本机打开本题。';
}
const dialog = $('dialog'), modal = $('#modal');
const icons = {
  spark:'M10 3l2.4 6.6L19 12l-6.6 2.4L10 21l-2.4-6.6L1 12l6.6-2.4L10 3M19 2v5m-2.5-2.5h5',
  rotate:'M4 11a8 8 0 1 1 2 7m-2-7V5m0 6h6',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.2c-1.5 1-2 1.3-2 2.8m0 3v.2',
  edit:'M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M18 3a2 2 0 0 1 3 3L11 16l-4 1 1-4z',
  scan:'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3m-8 0H5q-2 0-2-2v-3m0-4h18M9 8h6m-6 8h4',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  add:'M12 5v14M5 12h14', close:'m6 6 12 12m0-12L6 18',
  arrow:'m9 6 6 6-6 6', go:'M3 12h18m-6-6 6 6-6 6', ok:'m4 13 5 5L20 6',
  safe:'M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5zM8 12l3 3 5-6',
  shield:'M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5zM8 12l3 3 5-6',
  warn:'m10 4-8 15q-.5 2 2 2h16q2.5 0 2-2L14 4q-2-3-4 0M12 9v5m0 3v.2',
  csv:'M5 3h10l4 4v14H5zM5 10h14M5 15h14M11 10v11',
  print:'M6 8V3h12v5m-12 9H3V8h18v9h-3M6 14h12v7H6zm10-3h1',
  trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 16v-5m0-3v.1',
};
function icon(name) {
  return `<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;
}
for (const node of document.querySelectorAll('[data-icon]')) node.outerHTML = icon(node.dataset.icon);
const drawings = [
  'M4 8h24v16H4zM1 6h30M1 26h30M8 20l6-5 5 3 4-3 3 2M8 12h6',
  'm4 23 6-18h12l6 18M8 27l5-18h10l-5 18zM10 22h9M14 14h6M14 17h4M8 23H4m16 0h8',
  'M6 8 22 4v19L6 27zM22 4l4 3v19l-16 4-4-3m16-4 4 3M9 22l4-6 3 2 3-5M9 12l5-1',
  'm3 20 14-12 12 6-15 12zM3 20v3l11 6 15-12v-3M14 26v3M11 20l9-7m-5 1 5-1-1 4',
  'M3 24 9 8h15l5 16H3zM9 8l6 16M8 19h5M15 14h7M17 18h6',
  'M5 8l14-4 8 5v18l-14 3-8-5zM5 8l8 5 14-4M13 13v17M8 6l8 5m1 6 6-2m-6 6 4-1',
];
function picture(id) {
  const n = Math.max(0, (Number(id.slice(1)) || 1) - 1) % drawings.length;
  return `<span class="tile t${n}"><svg aria-hidden="true" viewBox="0 0 32 32"><path d="${drawings[n]}"/></svg></span>`;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const names = {rows:'报价清单', points:'点位清单', prices:'价格表'};
const singular = {rows:'报价', points:'点位', prices:'物料'};
const yen = n => '¥' + money(n);
const spec = r => r.w ? r.w + ' × ' + r.h : '按件';
const label = (k, v) => `<div class="pair"><span>${k}</span><b>${v}</b></div>`;
function limits(state=sheet) {
  return [state.noPointList?'无独立点位清单，原单漏项未核对':'',state.linkedTax?'仅有一处税点，未独立核对':''].filter(Boolean).join('。');
}
// 漏报项并没有报价行，整单问题也没有行号。把两类入口留在行筛选之外。
function reviewRows(issues) {
  const alerts = new Map();
  const missing = issues.filter(x=>x.title==='点位漏报');
  const order = issues.filter(x=>x.id==='整单');
  for (const item of issues) {
    if (item.id==='整单' || tab==='prices') continue;
    if (!alerts.has(item.id)) alerts.set(item.id,new Set());
    alerts.get(item.id).add(item.title);
  }
  const count = sheet[tab].filter(x=>alerts.has(x.id)).length;
  if (!count || (rowFilter==='missing'&&!missing.length)) rowFilter='all';
  const filter=$('#flagOnly'), absent=$('[data-act=missing]'), totals=$('[data-act=orderIssues]');
  filter.hidden=!count;
  filter.setAttribute('aria-pressed',String(rowFilter!=='all'));
  filter.textContent=rowFilter!=='all'?'显示全部 '+sheet[tab].length+' 行':'只看待复核 '+count+' 行';
  absent.hidden=tab!=='rows'||!missing.length;
  absent.textContent='漏报 '+missing.length+' 个点位';
  totals.hidden=!order.length;
  totals.textContent='整单 '+order.map(x=>x.title).join('、');
  $('#triage').hidden=filter.hidden&&absent.hidden&&totals.hidden;
  return alerts;
}
// Keep the history in this tab. Only normalized working data enters a user-saved file.
const undoStack=[], redoStack=[];
function revise(change) {
  const before=structuredClone(sheet);
  change();
  undoStack.push(before);
  if (undoStack.length>50) undoStack.shift();
  redoStack.length=0;
  dirty=true;
  render();
}
function travel(from,to) {
  if (!from.length) return;
  to.push(sheet);
  sheet=from.pop();
  dirty=true;
  render();
  notify('已更新 · 含税 '+yen(result.gross)+' · '+result.issues.length+' 处待复核');
}
function checkedProject(input) {
  function check(ok) { if (!ok) throw Error('档案格式或字段无效，未替换当前报价。'); }
  function string(v,limit=256,optional=false) {
    check(typeof v==='string' && v.length<=limit && (optional || v.trim()));
    return v;
  }
  function list(values,convert) {
    check(Array.isArray(values) && values.length<=100);
    return values.map(convert);
  }
  const prices=list(input.prices,p=>{
    check(Recognition.units.includes(p.unit));
    return {id:string(p.id),name:string(p.name,60),unit:p.unit,price:decimal(string(p.price,16),999999)};
  });
  const byId=new Map(prices.map(p=>[p.id,p]));
  check(byId.size===prices.length);
  function line(r) {
    const m=byId.get(r.mat);
    check(m && (m.unit==='㎡' || (r.w==='' && r.h==='')));
    const coord=(v,k)=>m.unit==='㎡'?integer(string(v,5),k):'';
    return {id:string(r.id),mat:r.mat,w:coord(r.w,'宽'),h:coord(r.h,'高'),qty:integer(string(r.qty,5),'数量')};
  }
  const points=list(input.points,p=>({...line(p),place:string(p.place)}));
  check(new Set(points.map(p=>p.id)).size===points.length);
  const rows=list(input.rows,r=>({...line(r),price:decimal(string(r.price,16),999999)}));
  const amount=v=>string(v,21,true) && decimal(v,'999999999999999999');
  for(const k of ['noPointList','linkedTax']) check(typeof input[k]==='boolean');
  return {project:string(input.project,80),prices,points,rows,rate:rate(string(input.rate,8)),
    benchmark:rate(string(input.benchmark,8)),declared:amount(input.declared),taxDeclared:amount(input.taxDeclared),
    written:string(input.written,80,true),noPointList:input.noPointList,linkedTax:input.linkedTax};
}
function saveProject() {
  try {
    const state=checkedProject({noPointList:false,linkedTax:false,...sheet});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify({format:'SAIG27-v1',state})],{type:'application/json'}));
    link.download='尺单-报价档案.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    notify('档案包含价格和点位，请妥善保管。');
  } catch { notify('无法保存档案，请检查字段长度或先导出 CSV。'); }
}
$('#archive').onchange=async event=>{
  const file=event.target.files[0];
  event.target.value='';
  if(!file)return;
  try {
    if(file.size>2*1024*1024) throw Error();
    const data=JSON.parse(await file.text());
    if(data.format!=='SAIG27-v1')throw Error();
    const state=checkedProject(data.state);
    const report=audit(state);
    show('恢复报价档案？','<p>'+esc(state.project)+' · '+state.rows.length+' 行 · 含税 '+yen(report.gross)+
      '</p><p>将替换当前报价并清空撤销记录。档案由本机重新核算，请另核原始凭证。</p>'+
      '<div class="bottom"><button data-act="close">取消</button><button id="restore" class="solid">确认恢复</button></div>');
    $('#restore').onclick=()=>reload(false,true,{state,custom:true,archive:true});
  } catch { show('无法打开档案','<p>请选择 2 MB 内的尺单 JSON 档案。当前报价保持不变。</p>'); }
};
$('#find').oninput=()=>render();

function render() {
  const query=$('#find').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let visible=0;
  $('[data-act=undo]').disabled=!undoStack.length;
  $('[data-act=redo]').disabled=!redoStack.length;
  names.points=sheet.noPointList?'报价快照':'点位清单';
  const limited=limits();
  result = audit(sheet);
  const {issues, points, prices, lines, gross, tax, net, matched, words} = result;
  const alerts=reviewRows(issues);
  $('#project').textContent = sheet.project;
  $('#ref').textContent = active.archive ? '本机档案 · 请核原始凭证' : active.modelProof ? active.modelProof.model+' · 表头已核对' : '按导入材料核算';
  $('[data-act="drill"]').hidden=active.custom;
  $('[data-act="reset"]').lastChild.textContent=active.custom?'重置报价':'重置样例';
  $('#mode').textContent = dirty ? '本地编辑' : active.custom ? '本机文件' : '虚构样例';
  $('#tabs').innerHTML = Object.keys(names).map(k => `<button aria-pressed="${tab === k}" data-act="tab" data-key="${k}">${names[k]}<small>${sheet[k].length}</small></button>`).join('');
  $('.add').innerHTML = icon('add') + '<span>新增' + singular[tab]+'</span>';
  $('.add').setAttribute('aria-label','新增'+singular[tab]);
  const heads = {
    rows:['物料 / 点位','尺寸 (mm)','数量','面积 (㎡)','单价 (元)','合价 (元)'],
    points:['点位 / 编号','指定物料','尺寸 (mm)','数量','报价状态'],
    prices:['物料 / 编号','计价方式','单位','基准单价 (元)','使用点位'],
  };
  const rows = sheet[tab].map((r, i) => {
    const m = tab === 'prices' ? r : prices.get(r.mat);
    const p = tab === 'points' ? r : points.get(r.id);
    const alarms = [...(alerts.get(r.id)||[])];
    if (rowFilter==='issues' && !alarms.length) return '';
    if (rowFilter==='missing' && !alarms.includes('点位漏报')) return '';
    const haystack=[r.id,m.id,m.name,p?.place,m.unit,...alarms].join(' ').toLowerCase();
    if (!query.every(word=>haystack.includes(word))) return '';
    visible++;
    const mismatch = tab==='rows' ? ['尺寸不符','数量不符','尺寸不符','单价不符'] : [];
    let cells;
    if (tab === 'rows') cells = [m.name, spec(r), r.qty, lines[i].size,
      money(cents(r.price)) + '<small>/' + m.unit + '</small>', money(lines[i].total)];
    if (tab === 'points') cells = [p.place, m.name, spec(r), r.qty,
      matched.has(r.id) ? (alarms.length ? '有差异' : '已核对') : '漏报'];
    if (tab === 'prices') cells = [m.name, m.unit === '㎡' ? '面积计价' : '数量计价',
      m.unit, money(cents(m.price)), sheet.points.filter(x => x.mat === m.id).length + ' 处'];
    const extra = tab === 'rows' ? ' · ' + (p?.place || '未登记') : '';
    const reason = alarms.length ? `<span class="rowReason">${icon('warn')}${esc(alarms.join('、'))}</span>` : '';
    return `<tr data-act="edit" data-index="${i}" class="${alarms.length ? 'issue' : ''}">
      <td><div class="namecell">${picture(m.id)}<div><b>${esc(cells[0])}</b><small>${esc(r.id + extra)}</small>${reason}</div></div></td>
      ${cells.slice(1).map((v,j) => `<td data-label="${heads[tab][j+1]}">${alarms.includes(mismatch[j])?`<mark>${v}</mark>`:tab === 'points' ? esc(v) : v}</td>`).join('')}
      <td class="tools"><button class="icon" aria-label="编辑${esc(r.id)} ${esc(cells[0])} ${esc(alarms.join('、'))}">${icon('edit')}</button></td></tr>`;
  }).join('');
  const pre = tab === 'prices' ? `<div class="taxbar">基准税点 <b>${sheet.benchmark}%</b>
    <button class="text" data-act="benchmark">修改基准税点${icon('edit')}</button></div>` : '';
  $('#matches').textContent=visible+' / '+sheet[tab].length+' 行';
  $('#table').innerHTML = pre + `<table class="${tab}"><thead><tr>${heads[tab].map(h=>`<th>${h}</th>`).join('')}<th aria-label="编辑"></th></tr></thead><tbody>${rows}</tbody></table>`
    + (rows ? '' : query.length ? '<p class="empty">没有匹配记录，请调整搜索或筛选条件。</p>' : '<p class="empty">当前工作表为空，请先新增记录。</p>');
  const notes = {
    rows:'选择明细行可编辑报价。面积已乘数量，“—”表示按件计价。单价均未含税。',
    points:sheet.noPointList?'由本次报价生成，仅用于追踪后续改动。请另附独立点位表核对原始漏项。':'一个编号对应一项物料。新增点位后，可在复核中补齐缺项。',
    prices:'基准价格只用于比对。修改后请在复核中确认，再同步到报价。',
  };
  $('#sheetNote').innerHTML = icon('info') + (rowFilter==='all' ? notes[tab] :
    (rowFilter==='missing'?'只列出漏报点位，点击「复核问题」可补齐。':'只列出待复核行。')+'合计仍按全部报价计算。');
  if(query.length) $('#sheetNote').textContent='搜索只影响显示。合计、打印和导出仍按全部报价计算。';
  $('#total').textContent = money(gross);
  $('#total').classList.toggle('long', money(gross).length >= 11);
  $('#words').textContent = words;
  $('#breakdown').innerHTML = label('未税合计', yen(net)) +
    label('报价税点', `<button class="text" data-act="totals">${sheet.rate}% ${icon('edit')}</button>`) +
    label('税额', yen(tax)) +
    `<button class="compare text" data-act="totals">核对手填金额与大写${icon('arrow')}</button>`;
  const bad = !!issues.length, empty = sheet.points.length === 0;
  const ready = !bad && !empty && !limited;
  $('[data-act=export]').classList.toggle('solid',ready);
  const checks = [
    [sheet.noPointList?'无独立点位表':`点位 ${matched.size}/${sheet.points.length}`, !sheet.noPointList && !empty && matched.size === sheet.points.length && !issues.some(x => /重复|未登记/.test(x.title))],
    [sheet.noPointList?'单价':'规格与价格', !empty && !issues.some(x => /尺寸|数量|单价|物料/.test(x.title))],
    [sheet.linkedTax?'税点待核对':'税额与大写', !sheet.linkedTax && !empty && !issues.some(x => x.id === '整单')],
  ];
  $('#check').className = 'panel check' + (ready ? '' : ' flag');
  $('#check').innerHTML = `<div class="verify"><span>${icon(ready ? 'safe':'warn')}</span>
    <div><h2>${bad ? '发现 ' + issues.length + ' 处错漏' : empty ? '请新增点位' : limited ? '已核算，待核对' : '核对通过'}</h2>
    <p>${bad ? '含税合计较基准' + (gross === result.target ? '无差额' : (gross > result.target ? '多 ' : '少 ') + yen(gross > result.target ? gross-result.target : result.target-gross)) : empty ? '需要点位清单作为比对依据' : limited ? '' : '当前报价与基准一致'}${limited ? (bad ? '。' : '')+limited : ''}</p></div></div>
    <div class="checks">${checks.map(([name,ok])=>`<span class="${ok ? '' : 'bad'}">${icon(ok?'ok':'warn')}${name}</span>`).join('')}</div>
    <div class="checkActions"><button class="localAdvice" data-act="assist" ${hosted?"hidden":""}>${icon('spark')}AI 建议</button>
    <button class="wide${ready?'':' solid'}" data-act="review">${bad ? '复核问题' : '查看复核明细'}${icon('go')}</button></div>`;
}
function notify(text) {
  clearTimeout(timer);
  $('#toast').textContent = text;
  timer = setTimeout(() => $('#toast').textContent = '', 2600);
}
// 复核或保存会重新绘制行。键盘用户关闭弹窗后仍能从原位置继续操作。
let returnFocus;
dialog.addEventListener('close',()=>{
  if (dialog.open || !returnFocus) return;
  if (document.activeElement!==document.body && !dialog.contains(document.activeElement)) return;
  const target=$(returnFocus);
  const next=target?.getClientRects().length ? target : $('#tabs [aria-pressed=true]');
  next?.focus();
});
function show(title, body, wide = false) {
  if (!dialog.open) {
    const row = document.activeElement.closest('tr[data-index]');
    const trigger = document.activeElement.closest('button[data-act]');
    returnFocus = row ? `.sheet tr[data-index="${row.dataset.index}"] button` :
      trigger ? `[data-act="${trigger.dataset.act}"]` : null;
  }
  modal.innerHTML = `<div class="dialogTitle"><h2 id="dialogTitle">${esc(title)}</h2>
    <button class="icon" aria-label="关闭" data-act="close">${icon('close')}</button></div>` + body;
  dialog.classList.toggle('large', wide);
  if (!dialog.open) dialog.showModal();
  else modal.querySelector('[data-act=close]').focus({preventScroll:true});
  dialog.scrollTop = 0;
}
function form(title, fields, save, {remove, submit = '保存修改', wide = false} = {}) {
  show(title, `<form><div class="fields">${fields}</div><p role="alert" id="err"></p>
    <div class="bottom">${remove ? '<button type="button" class="text danger" id="remove">' + icon('trash') + '删除</button>' : ''}
    <div class="spacer"></div><button type="button" data-act="close">取消</button>
    <button class="solid" type="submit">${submit}</button></div></form>`, wide);
  const el = $('form');
  const err = $('#err');
  function clearError() {
    err.textContent='';
    const invalid = el.querySelector('[aria-invalid=true]');
    invalid?.removeAttribute('aria-invalid');
    invalid?.removeAttribute('aria-describedby');
  }
  el.oninput = clearError;
  if (remove) $('#remove').onclick = remove;
  el.onsubmit = e => {
    e.preventDefault();
    try {
      const values = Object.fromEntries([...new FormData(el)].map(([k,v])=>[k,v.trim()]));
      revise(()=>save(values));
      dialog.close();
    } catch (error) {
      clearError();
      const field=el.elements.namedItem(error.field);
      if (field) {
        (field.closest('.grid')||field.closest('label')).after(err);
        field.setAttribute('aria-invalid','true');
        field.setAttribute('aria-describedby','err');
        field.focus();
      }
      err.textContent=error.message;
    }
  };
}
function input(title, name, value, type = 'text', length = 16, optional = false) {
  return `<label>${title}<input name="${name}" value="${esc(value)}" maxlength="${length}" inputmode="${type}"
    ${optional ? 'placeholder="留空则自动计算"' : 'required'} autocomplete="off"></label>`;
}
function select(title, name, options, selected, frozen = false) {
  return `<label>${title}<select name="${name}" ${frozen ? 'disabled' : ''}>
    ${options.map(([id, name]) => `<option value="${esc(id)}" ${selected===id?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
}
function fieldError(field,message) {
  return Object.assign(new Error(message),{field});
}
function decimal(s, max, field='price') {
  let n;
  try { n=cents(s); } catch(error) { throw fieldError(field,error.message); }
  if (n > BigInt(max) * 100n) throw fieldError(field,'最大值为 ' + max + '。');
  return money(n, false);
}
function rate(s, field='rate') {
  return decimal(s, 100,field).replace(/\.?0+$/, '').replace(/\.$/, '');
}
function integer(s, name) {
  if (!/^\d{1,5}$/.test(s) || +s < 1) throw fieldError({宽:'w',高:'h',数量:'qty'}[name],name + '应为 1 至 99999 的整数。');
  return String(+s);
}
function text(s,field='name') {
  if (!s) throw fieldError(field,'请填写有效文字。');
  return s;
}
function totals() {
  const {tax, gross, words} = result;
  form('核对手填金额与大写', `<p>修改报价税点后会重算。可选填待核对的原单金额，留空时按计算结果生成。</p>
    <div class="hint">当前计算值 · 税额 ${yen(tax)}，含税 ${yen(gross)}<br>${words}</div>
    <div class="grid">${input('报价税点 (%)','rate',sheet.rate,'decimal',6)}
    ${input('原单税额 (元)','taxDeclared',sheet.taxDeclared,'decimal',21,true)}</div>
    ${input('原单含税合计 (元)','declared',sheet.declared,'decimal',21,true)}
    ${input('原单大写金额','written',sheet.written,'text',80,true)}`, v => {
      v.rate = rate(v.rate);
      for (const k of ['declared', 'taxDeclared']) if (v[k]) v[k] = decimal(v[k], '999999999999999999',k);
      Object.assign(sheet, v);
    }, {submit:'保存并核对'});
}
function edit(index) {
  const list = sheet[tab], old = list[index], material = tab === 'prices', quote = tab === 'rows';
  if (!material && !sheet.prices.length) return notify('请先在价格表新增物料。');
  if (quote && !sheet.points.length) return notify('请先在点位清单新增点位。');
  if (!old && list.length >= 100) return notify('每张表最多录入 100 项。');
  const title = (old ? '编辑' : '新增') + singular[tab];
  const remove = !old ? undefined : () => {
    if (material && [...sheet.rows, ...sheet.points].some(r => r.mat === old.id))
      return $('#err').textContent = '此物料仍在使用，请先修改关联点位和报价。';
    const message = tab === 'points' ? '将保留原报价行，复核会提示未登记点位。' : '删除后将重新计算并复核。';
    show('确认删除 ' + old.id + '？', `<p>${message}</p><div class="bottom"><button data-act="close">取消</button>
      <button class="solid" id="confirmDelete">确认删除</button></div>`);
    $('#confirmDelete').onclick = () => {revise(()=>list.splice(index,1)); dialog.close();};
  };
  if (material) {
    const linked = old && [...sheet.points, ...sheet.rows].some(r => r.mat === old.id);
    form(title, input('物料名称','name',old?.name || '', 'text',24) +
      `<div class="grid">${select('计价单位','unit',Recognition.units.map(u=>[u,u]),old?.unit, linked)}
       ${input('未税单价 (元)','price',old?.price || '','decimal',10)}</div>` +
       '<p>㎡ 按面积计价，其他单位按数量计价。已关联的物料不能更换单位。</p>', v => {
      v.name = text(v.name);
      if (list.some(p => p !== old && p.name === v.name)) throw fieldError('name','请使用不同的物料名。');
      v.price = decimal(v.price, 999999);
      if (old) Object.assign(old, v);
      else {
        let n = 1;
        while (list.some(p => p.id === 'M' + String(n).padStart(2,'0'))) n++;
        list.push({...v, id:'M' + String(n).padStart(2,'0')});
      }
    }, {remove});
    return;
  }
  const point = quote ? (old ? result.points.get(old.id) : sheet.points.find(p=>!result.matched.has(p.id)) || sheet.points[0]) : null;
  const initial = old || point || {mat:sheet.prices[0].id, qty:'1'};
  const options = sheet.points.map(p=>[p.id, p.id + ' · ' + p.place + (result.matched.has(p.id) && !old ? '（已报）' : '')]);
  if (quote && old && !point) options.unshift([old.id,old.id+' · 未登记']);
  const pointInput = quote ? select('报价点位','id',options,initial.id)
    : `<div class="grid">${old ? '<div class="staticId">点位编号<b>' + esc(old.id) + '</b></div>' : input('点位编号','id','','text',10)}
      ${input('点位名称','place',old?.place || '','text',24)}</div>`;
  const mats = sheet.prices.map(p=>[p.id, p.name + ' · ' + yen(cents(p.price)) + '/' + p.unit]);
  form(title, pointInput + select('物料与基准价','mat',mats,initial.mat) +
    `<div class="grid" id="size">${input('宽 (mm)','w',initial.w || '','numeric',5)}
      ${input('高 (mm)','h',initial.h || '','numeric',5)}</div>
    <div class="grid">${input('数量','qty',initial.qty,'numeric',5)}
      ${quote ? input('报价单价 (元)','price',old?.price ?? result.prices.get(initial.mat).price,'decimal',10) : ''}</div>
    <div class="hint" id="rule"></div>`, v => {
    if (!quote) {
      v.place = text(v.place,'place');
      if (!old) {
        v.id = v.id.toUpperCase();
        if (!/^[A-Z0-9_-]{1,10}$/.test(v.id)) throw fieldError('id','请使用英文字母、数字、短横线或下划线作为点位编号。');
        if (list.some(p=>p.id === v.id)) throw fieldError('id','此编号已有点位。');
      }
    } else v.price = decimal(v.price, 999999);
    v.qty = integer(v.qty, '数量');
    const area = result.prices.get(v.mat).unit === '㎡';
    v.w = area ? integer(v.w, '宽') : '';
    v.h = area ? integer(v.h, '高') : '';
    if (old) Object.assign(old, v); else list.push(v);
  }, {remove, submit:quote?'保存并核对':'保存修改'});
  const fields = $('form').elements;
  function syncSize() {
    const area = result.prices.get(fields.mat.value).unit === '㎡';
    $('#size').hidden = !area;
    fields.w.disabled = fields.h.disabled = !area;
    const p = quote && result.points.get(fields.id.value);
    $('#rule').textContent = p ? '点位基准 · ' + result.prices.get(p.mat).name + '，' + spec(p) + (p.w?' mm':'') + '，数量 ' + p.qty
      : area ? '面积 = 宽 × 高 × 数量 ÷ 1,000,000' : '按数量计价，无需填写尺寸。';
  }
  fields.mat.onchange = () => {
    if (quote) fields.price.value = result.prices.get(fields.mat.value).price;
    syncSize();
  };
  if (quote) fields.id.onchange = () => {
    const p = result.points.get(fields.id.value);
    if (p) {
      for (const name of ['mat','w','h','qty']) fields[name].value = p[name];
      fields.mat.onchange();
    } else syncSize();
  };
  syncSize();
}
function deltaBreakdown() {
  const magnitude=n=>n<0n?-n:n;
  const entries=[...result.differences].filter(([,n])=>n!==0n)
    .sort((a,b)=>Number(magnitude(b[1])-magnitude(a[1])));
  if (!entries.length && !result.taxDifference) return '';
  const delta=n=>n===0n?'0.00 元':(n<0n?'少 ':'多 ')+money(magnitude(n))+' 元';
  return '<details class="delta"><summary>按点位核对差额 · 含税'+delta(result.gross-result.target)+'</summary>'+
    '<p>同一编号的报价合并比较，点位差额按未税金额从大到小排列，税额单列。</p>'+
    entries.map(([id,value])=>label(esc(id+' · '+(result.points.get(id)?.place||'未登记')),delta(value))).join('')+
    label('整单税额差',delta(result.taxDifference))+'</details>';
}
function review() {
  const {issues, target, gross, points, words} = result;
  const summary = `<div class="hint">${label('当前含税合计', yen(gross))}${label('基准含税合计',yen(target))}</div>${limits()?'<p>'+limits()+'。</p>':''}`;
  if (!issues.length) return show('复核明细', summary + (points.size ? `
    <p>已匹配 ${points.size} 项明细，已按现有依据核对。</p>
    <p>未税 ${yen(result.net)} × ${sheet.rate}% = 税额 ${yen(result.tax)}<br>含税合计 ${yen(gross)}<br>${words}</p>
    <p>${sheet.written ? '手填大写与计算结果一致。' : '未手填大写，已按计算结果生成。'}</p>
    <div class="bottom"><button data-act="close">完成</button><button class="solid" data-act="export">导出报价</button></div>` : '<p>点位清单为空，请先新增点位。</p>'));
  show('复核问题 · ' + issues.length + ' 处', summary + deltaBreakdown() +
    '<p>逐项对照原单与基准。修正明细后，税额、合计和大写会重新计算。</p>' +
    '<div class="reviewHead" aria-hidden="true"><span>点位与问题</span><span>当前值</span><span>建议值</span><span>操作</span></div>' +
    issues.map((x,i)=>`<div class="problem"><b><em>${esc(x.id)}</em>${esc(x.title)}</b>
    <span class="actual" data-label="当前值">${esc(x.actual)}</span><strong data-label="建议值">${esc(x.expected)}</strong>
    <button data-act="fix" data-index="${i}" aria-description="${esc(x.id+' '+x.title)}">按基准修正</button></div>`).join('')
    + '<div class="bottom"><button data-act="close">返回清单</button><button class="solid" data-act="fixAll">全部修正</button></div>',true);
}
function exportRows() {
  const {prices, points, lines, gross, tax, net, words, issues} = result;
  return [
    ['项目',sheet.project],['复核状态',issues.length ? '待修正 ' + issues.length + ' 处' : limits()?'已核算，待核对':'核对通过'],
    ['点位编号','点位名称','物料','宽(mm)','高(mm)','数量','面积(㎡)','计价单位','未税单价(元)','合价(元)'],
    ...sheet.rows.map((r,i)=>[r.id,points.get(r.id)?.place||'未登记',prices.get(r.mat).name,r.w,r.h,r.qty,
      lines[i].size, prices.get(r.mat).unit, r.price, money(lines[i].total,false)]),
    ...(active.archive?[['来源','本机恢复档案，原始凭证需另核']]:[]),
    ...(limits()?[['复核范围',limits()]]:[]),
    ['未税合计',money(net,false)], ['税点',sheet.rate+'%'], ['税额',money(tax,false)],
    ['含税合计',money(gross,false)], ['人民币大写',words],
    ...[['原单税额',sheet.taxDeclared],['原单含税合计',sheet.declared],['原单大写',sheet.written]].filter(r=>r[1]),
    ...(issues.length ? [['复核对象','错漏类型','当前值','建议值'], ...issues.map(x=>[x.id,x.title,x.actual,x.expected])] : []),
    ['说明','本地演示核算，金额单位为人民币元。各行四舍五入到分，整单计税。'],
  ];
}
function exportMenu() {
  if (!sheet.rows.length) return notify('请先添加报价明细。');
  const status = result.issues.length ? '有 ' + result.issues.length + ' 处待复核，导出将保留问题明细。'
    : limits() || '已核对 ' + result.matched.size + ' 个点位，金额及大写一致。';
  show('导出报价', `<p>${status}</p><div class="hint">${esc(sheet.project)}<br>含税合计 ${yen(result.gross)}<br>${result.words}</div>
    <div class="bottom"><button data-act="print">${icon('print')}打印 / PDF</button>
    <button class="solid" data-act="csv">${icon('csv')}下载 CSV</button></div>`);
}
function download() {
  function cell(v) {
    const safe = /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(v) ? "'" + v : String(v);
    return '"' + safe.replaceAll('"','""') + '"';
  }
  const data = exportRows().map(row=>row.map(cell).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF',data], {type:'text/csv;charset=utf-8'}));
  link.download = '物料报价单' + (result.issues.length || limits() ? '-待复核' : '') + '.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  dialog.close();
}
function paperTable(rows, kind) {
  const row = (values, tag) => '<tr>' + values.map(v=>`<${tag}>${esc(v)}</${tag}>`).join('') + '</tr>';
  return `<table class="${kind}"><thead>${row(rows[0], 'th')}</thead><tbody>` +
    rows.slice(1).map(values=>row(values,'td')).join('') + '</tbody></table>';
}
function printSheet() {
  if (!sheet || !$('#intake').hidden) return;
  const rows = exportRows();
  const end = sheet.rows.length + 3;
  const problems = rows.findIndex((row,i)=>i>=end && row[0]==='复核对象');
  const summary = rows.slice(end,problems < 0 ? -1 : problems);
  $('#print').innerHTML = `<div class="print-head"><h1>物料报价单</h1><strong>${esc(rows[1][1])}</strong></div>
    <p>${esc(sheet.project)}　／　人民币元</p>` +
    paperTable(rows.slice(2,end), 'paper-items') +
    '<div class="paper-summary">' + summary.map(r => `<div>${esc(r[0])}　<b>${esc(r[1])}</b></div>`).join('') + '</div>' +
    (problems < 0 ? '' : paperTable(rows.slice(problems,-1),'paper-issues')) +
    `<p>${esc(rows[rows.length-1][1])}</p>`;
}
window.addEventListener('beforeprint',printSheet);
async function guide() {
  show('核算规则与示例讲解', `<h3>从点位核对到整单金额</h3>
    <p>选择 XLSX、CSV 或 TSV 后，检查表头行，点击「AI 识别表头」。核对字段和税点，点击「应用并预览」后开始核算。原单空白单价按编号或名称查价，已填单价保留供比对。没有独立点位表时，无法判断原单是否漏报。在报价清单逐行填写，或通过复核补齐漏项。修改基准不会自动覆盖报价。</p>
    <p>面积按宽 × 高 × 数量 ÷ 1,000,000 计算，单位为平方米。按件物料只乘数量。未税单价乘计价量后每行四舍五入到分，汇总后乘税点，税额四舍五入到分。</p>
    <p>税点为虚构示例。手填金额均可留空。大写按本页格式核对，允许“人民币”前缀、圆或元、正或整及空格。</p>
    <h3>固定虚构案例</h3><p>入口立牌每套 150 元，点位要求 3 套，报价只填 2 套。演示税点为 6%。</p>
    <div class="hint">示例答案 · 少报 1 套，未税少 150 元，含税少 159 元。</div>
    <p id="localInfo">正在检查模型…</p><button data-act="explain" disabled>用模型讲解示例</button><p id="answer" aria-live="polite"></p>`);
  const info = $('#localInfo'), button = $('[data-act="explain"]');
  if (hosted) {
    button.hidden=true;
    info.textContent='托管环境已停用模型接口，请在本机启动本题。';
    return;
  }
  try {
    const data = await (await fetch('/api/status')).json();
    button.disabled = !data.local && !data.cloud;
    info.textContent = data.local ? '已检测到 ' + data.model + '。点击后在本机推理，只讲解上方虚构案例。'
      : data.cloud ? '点击后通过比赛 API 讲解上方虚构案例，可能消耗额度。' : '请配置本机模型或服务端 API 授权后重试。';
  } catch { info.textContent = '暂时无法检测模型。'; }
}

// 仅传固定类别代码，不传项目、编号、金额、数量、原单文本或其他输入。
const adviceCodes = {
  '重复报价':'duplicate', '点位未登记':'unknown', '点位漏报':'missing',
  '物料不符':'material', '尺寸不符':'size', '数量不符':'quantity', '单价不符':'price',
  '税点不符':'rate', '税额不符':'tax', '合计不符':'total', '大写不符':'words'
};
function assist() {
  const kinds = [...new Set(result.issues.map(i=>i.title))];
  const topic = kinds.length ? kinds.map(k=>adviceCodes[k]).join(',') : sheet.points.length ? limits()?'partial':'clean' : 'empty';
  const status = kinds.length ? kinds.join(' · ') : sheet.points.length ? limits()||'报价与基准一致' : '点位清单为空';
  show('AI 复核建议', `<div class="hint"><b>网页核算</b><br>${esc(status)}</div>
    <div class="advice"><strong id="modelName">${icon('spark')}模型建议</strong>
    <p id="answer" aria-live="polite"></p></div>
    <p class="privacy">仅根据核对状态和错漏类型生成建议。报价明细留在浏览器，AI 不会改动清单或计算结果。</p>
    <div class="bottom"><button data-act="assist" disabled>重新生成</button>
    <button class="solid" data-act="review">${kinds.length?'复核问题':'查看复核明细'}${icon('go')}</button></div>`);
  explain(modal.querySelector('[data-act="assist"]'), topic);
}
async function explain(button, topic='sample') {
  const answer = $('#answer'), name = $('#modelName');
  answer.textContent = '模型正在生成建议，首次加载可能需要几秒钟…';
  answer.setAttribute('aria-busy','true');
  button.disabled = true;
  try {
    const response = await fetch('/api/explain',{method:'POST',headers:{'X-SAIG-Topics':topic}});
    const data = await response.json();
    if (!response.ok || !['local','cloud'].includes(data.source) || !data.message) {
      answer.textContent = (data.error || '未取得模型建议。') + ' 核算与复核仍可使用。';
      return;
    }
    if (name) name.append(' · ' + data.model);
    answer.textContent = (name ? '' : (data.source==='local'?'本地':'云端') + ' AI 讲解 · ' + data.model + '\n') + data.message;
  } catch { answer.textContent = '本机服务暂时不可用。核算与复核仍可使用。'; }
  finally { button.disabled = false; answer.removeAttribute('aria-busy'); }
}
let pending, active, sourceVersion=0, verifyPreset, starting=false;
const quoteFile=$('#quoteFile'), priceFile=$('#priceFile');
function viewInputs(open) {
  $('#intake').hidden=!open;
  $('#resultPage').hidden=open;
  $('#back').hidden=!sheet;
  $('[data-act="sources"]').hidden=open;
  $('[data-act="reset"]').hidden=open;
  document.body.classList.toggle('reading',open);
  window.scrollTo(0,0);
}
function preview(name) {
  const {tables,state}=pending, {headers,lines}=tables[name];
  $('#sourceTabs').innerHTML=Object.keys(tables).map(k=>
    `<button data-act="preview" data-key="${k}" aria-pressed="${k===name}">${k}<small>${tables[k].lines.length}</small></button>`).join('');
  const rate=name==='价格表'?'基准税点 '+state.benchmark+'%':name==='报价单'?'报价税点 '+state.rate+'%':'尺寸单位 mm';
  $('#sourceMeta').textContent=state.project+'　'+rate;
  $('#sourceTable').scrollTop=0;
  $('#sourceTable').dataset.list=name;
  $('#sourceTable').setAttribute('aria-label',name+'明细');
  $('#sourceTable').innerHTML='<table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+
    '</tr></thead><tbody>'+lines.map(({r})=>'<tr>'+r.map((v,i)=>{
      const isPrice=(name==='报价单'&&i===8)||(name==='价格表'&&i===3);
      const value=isPrice ? (v?money(cents(v)):'查价格表') : v||'—';
      return `<td data-label="${esc(headers[i])}" class="${isPrice?'unitCost':''}">${esc(value)}</td>`;
    }).join('')+'</tr>').join('')+'</tbody></table>';
  const notes={
    '报价单':'单价空白时按物料编号查价格表。原单已填单价、税额、合计和大写会保留用于核对。',
    '点位清单':'用这份布置需求核对报价。面积物料的宽和高是单幅成品尺寸，制作数量另计。',
    '价格表':'按物料编号匹配未税单价。整单税额在核算时计算。'
  };
  const summary=pending.custom?'已按编号或名称查价 '+pending.lookups+' 行。'+
    (pending.assumed?'已按原行号生成 '+pending.assumed+' 个点位编号。':'')+
    (pending.derivedUnits?'价格表有 '+pending.derivedUnits+' 项单位从明细读取，请核实。':'')+
    limits(state):notes[name];
  $('#sourceNote').textContent=summary;
}
async function readSource(file,url,title) {
  let data;
  if(file){
    if(!/\.(xlsx|csv|tsv)$/i.test(file.name)||file.size>2097152) throw new Error('请选择不超过 2 MB 的 XLSX、CSV 或 TSV 文件。');
    data=await file.arrayBuffer();
  }else{
    const response=await fetch(url,{cache:'no-store'});
    if(!response.ok)throw new Error('无法取得示例文件，请重新选择两份原件。');
    data=await response.arrayBuffer();
  }
  try {return file && /\.(csv|tsv)$/i.test(file.name)?Intake.csv(data):await Intake.read(data);}
  catch(error){throw new Error(title+'　'+(error.constructor===Error?error.message:'文件无法读取，请检查格式或另存为 CSV。'));}
}
async function readInputs(name='报价单') {
  const version=++sourceVersion;
  const q=quoteFile.files[0],p=priceFile.files[0],custom=Boolean(q||p);
  Recognition.reset();
  $('#origin').textContent=custom?(q&&p?'本机文件':'本机文件与虚构样例混用'):'虚构样例';
  $('#quoteName').textContent=q?.name||'示例报价单.xlsx';
  $('#priceName').textContent=p?.name||'物料价格表.xlsx';
  function update(next,tabName='报价单'){
    if(version!==sourceVersion)return;
    pending=next;
    $('[data-act="start"]').disabled=!next||starting;
    $('#sourceNote').classList.remove('bad');
    if(next)return preview(tabName);
    for(const id of ['sourceTabs','sourceTable','sourceMeta']) $('#'+id).replaceChildren();
    $('#sourceNote').textContent='请核对表头并识别字段，应用后将在这里显示预览。';
  }
  update(null);
  $('#sourceNote').textContent='正在读取原件…';
  try {
    const [quote,price]=await Promise.all([
      readSource(q,'/source/quote.xlsx','报价单'),
      readSource(p,'/source/prices.xlsx','价格表')
    ]);
    if(version!==sourceVersion)return;
    verifyPreset=Recognition.setup(quote,price,custom,update);
    if(hosted && custom) $('#recognize').hidden=true;
    if(custom)update(null);
    else update({...Intake.combine(quote,price),custom},name);
  } catch(error) {
    if(version!==sourceVersion)return;
    $('#sourceNote').classList.add('bad');
    $('#sourceNote').textContent=error.message;
  }
}
quoteFile.onchange=()=>readInputs();
priceFile.onchange=()=>readInputs('价格表');
function sample(broken=false) {
  const next=structuredClone(active.state);
  if (broken && !active.custom) {
    const byId=id=>next.rows.find(row=>row.id===id);
    byId('A01').w='6000';
    byId('A02').qty='3';
    byId('B01').price='86.00';
    next.rows=next.rows.filter(row=>row.id!=='C01');
    next.written='伍仟元整';
  }
  return next;
}
function reload(broken, force=false, source=active) {
  if (dirty && !force) {
    show('替换当前编辑内容？', `<p>本次操作将替换当前页修改。如需保留报价，请先导出。</p>
    <div class="bottom"><button data-act="close">取消</button><button class="solid" id="confirm">确认替换</button></div>`);
    $('#confirm').onclick = () => reload(broken,true,source);
    return;
  }
  dialog.close();
  undoStack.length=redoStack.length=0;
  $('#find').value='';
  active=source;
  sheet = sample(broken);
  viewInputs(false);
  tab = 'rows';
  rowFilter='all';
  dirty = false;
  render();
  window.scrollTo(0,0);
}
async function startCalculation(){
  const candidate=pending, version=sourceVersion, button=$('[data-act="start"]');
  if(!candidate || starting)return;
  if(candidate.modelProof){reload(false,false,candidate);return;}
  if(candidate.custom || !verifyPreset)return;
  starting=true;
  button.disabled=true;
  try{
    const proof=await verifyPreset();
    if(sourceVersion!==version || pending!==candidate)return;
    candidate.modelProof=proof;
    reload(false,false,candidate);
  }catch(error){
    if(sourceVersion===version){
      $('#sourceNote').classList.add('bad');
      $('#sourceNote').textContent=error.message+' 请重新开始模型核对。';
    }
  }finally{
    starting=false;
    button.disabled=!pending;
  }
}
document.addEventListener('click', e => {
  const target = e.target.closest('[data-act]');
  if (!target) return;
  const {act, key, index} = target.dataset;
  switch (act) {
    case 'undo': travel(undoStack,redoStack); break;
    case 'redo': travel(redoStack,undoStack); break;
    case 'save': saveProject(); break;
    case 'archive': $('#archive').click(); break;
    case 'start': startCalculation(); break;
    case 'sources': viewInputs(true); break;
    case 'back': viewInputs(false); break;
    case 'preview': if(pending){preview(key);$('#sourceTabs [aria-pressed=true]').focus({preventScroll:true});} break;
    case 'defaults': quoteFile.value=''; priceFile.value=''; readInputs(); break;
    case 'reset': reload(false); break;
    case 'drill': reload(true); break;
    case 'tab':
      tab = key; rowFilter='all'; render();
      $('#tabs [aria-pressed=true]').focus({preventScroll:true}); break;
    case 'filter': rowFilter=rowFilter==='all'?'issues':'all'; render(); break;
    case 'missing':
      $('#find').value=''; tab='points'; rowFilter='missing'; render();
      $('#tabs [aria-pressed=true]').focus({preventScroll:true}); break;
    case 'orderIssues': totals(); break;
    case 'rename': form('修改项目名',input('项目名','project',sheet.project,'text',40),v=>sheet.project=text(v.project,'project')); break;
    case 'add': case 'edit': edit(index === undefined ? -1 : +index); break;
    case 'close': dialog.close(); break;
    case 'totals': totals(); break;
    case 'benchmark': form('修改基准税点',input('基准税点 (%)','benchmark',sheet.benchmark,'decimal',6), v=>sheet.benchmark=rate(v.benchmark,'benchmark')); break;
    case 'guide': guide(); break;
    case 'explain': explain(target); break;
    case 'assist': assist(); break;
    case 'review': review(); break;
    case 'fix': case 'fixAll':
      if (act === 'fix' && result.issues[index].title === '点位漏报' && sheet.rows.length >= 100) {
        $('#dialogTitle').textContent = '已满 100 行，请先处理重复或未登记项';
        dialog.scrollTop = 0;
        break;
      }
      revise(()=>act==='fix' ? result.issues[index].fix() : repair(sheet));
      review();
      if (act==='fix') {
        const fixes=modal.querySelectorAll('[data-act=fix]');
        (fixes[Math.min(Number(index),fixes.length-1)]||modal.querySelector('.bottom button'))?.focus();
      }
      break;
    case 'export': exportMenu(); break;
    case 'csv': download(); break;
    case 'print': dialog.close(); window.print(); break;
  }
});
viewInputs(true);
readInputs();
