'use strict';

// One inbox per desk tab. Drafts and read positions never leave this page.
const inbox = {
  rows: [], selected: null, chat: null, filter: 'all', drafts: new Map(),
  seen: new Map(), deferred: new Set(), fetching: false, sending: false,
  version: 0, online: false, listKey: '', errorTimer: null
};
const deskPath='/api/frontdesk';
const titleOf = row=>row.title[lang];
function deskStatus(online) {
  inbox.online=online;
  $('sync').textContent=t(online?'ready':'offline');
  $('sync').classList.toggle('disconnected',!online);
}
function deskError(key) {
  $('deskError').textContent=t(labels[key]?key:'error');
  $('deskError').hidden=false;
  clearTimeout(inbox.errorTimer);
  inbox.errorTimer=setTimeout(()=>$('deskError').hidden=true,4500);
}
function sessionMeta(row) {
  const naming={local:'localTitle',qwen:'qwenTitle',pending:'pendingTitle'};
  return ['#'+row.number,row.language==='zh'?'中文':'English',naming[row.naming]?t(naming[row.naming]):''].filter(Boolean).join(' · ');
}
function deskState(row) {
  if (row.continued) return t('continued');
  return t(({waiting:'queue',accepted:'talking',confirming:'confirming',resolved:'resolved'})[row.status]);
}
function unread(row) {
  if (row.status==='resolved') return 0;
  return row.last?.from==='guest' ? Math.max(0,row.count-(inbox.seen.get(row.id)||0)) : 0;
}
function deskPreview(message) {
  if (!message) return t('noText');
  return message.from==='guest' && message.translation?.text ? message.translation.text : message.text;
}
function showIncoming(waiting) {
  const calls=waiting.filter(row=>!inbox.deferred.has(row.id));
  const first=calls[0];
  const popup=$('incoming');
  popup.hidden=!first;
  document.title=(waiting.length?'('+waiting.length+') ':'')+t('workspace')+' · '+t('hotel');
  if (!first) return;
  popup.dataset.ticket=first.id;
  $('moreCalls').textContent=calls.length>1?'1 / '+calls.length:'';
  $('incomingTitle').textContent=titleOf(first);
  $('incomingMeta').textContent=sessionMeta(first);
  $('incomingText').textContent=deskPreview(first.last);
  if (first.last?.translation?.text) {
    const label=t(first.last.translation.state==='qwen'?'translatedCloud':'translatedLocal');
    $('incomingMeta').textContent+=' · '+label;
  }
  $('pickUp').disabled=inbox.sending;
}
function drawList(force) {
  const waiting=inbox.rows.filter(r=>r.status==='waiting');
  showIncoming(waiting);
  const resolved=inbox.rows.filter(r=>r.status==='resolved').length;
  const counts={all:inbox.rows.length,waiting:waiting.length,accepted:inbox.rows.length-waiting.length-resolved,resolved};
  for (const button of document.querySelectorAll('[data-filter]')) {
    const f=button.dataset.filter;
    button.setAttribute('aria-pressed',f===inbox.filter);
    button.textContent=t(({all:'all',waiting:'queue',accepted:'talking',resolved:'resolved'})[f])+' '+counts[f];
  }
  const newCount=inbox.rows.filter(r=>r.id!==inbox.selected && (r.status==='waiting'||unread(r))).length;
  $('listCount').textContent=t('backToList')+(newCount?' ('+newCount+')':'');
  const visible=inbox.rows.filter(r=>inbox.filter==='all'||inbox.filter===r.status||
    (inbox.filter==='accepted' && r.status==='confirming')).sort((a,b)=>Number(a.status==='resolved')-Number(b.status==='resolved'));
  const key=JSON.stringify([lang,inbox.selected,visible.map(r=>[r,unread(r),!!inbox.drafts.get(r.id)])]);
  if (inbox.listKey===key && !force) return;
  inbox.listKey=key;
  const list=$('tickets');
  const focus=document.activeElement?.dataset.ticket;
  const fragment=document.createDocumentFragment();
  for (const row of visible) {
    const button=makeButton('','session-row',()=>chooseChat(row.id));
    button.dataset.ticket=row.id;
    button.setAttribute('aria-pressed',row.id===inbox.selected);
    const head=node('div','session-top');
    head.append(node('strong','',titleOf(row)),node('span','row-state',deskState(row)));
    const preview=node('div','session-preview');
    const draft=row.id!==inbox.selected && inbox.drafts.get(row.id);
    preview.append(node('span','',draft?'['+t('draft')+'] '+draft:deskPreview(row.last)));
    if (unread(row)) {
      const badge=node('span','unread',String(unread(row)));
      badge.setAttribute('aria-label',t('unread')+' '+unread(row));
      preview.append(badge);
    }
    const foot=node('div','session-top');
    foot.append(node('span','',sessionMeta(row)),node('time','',row.last?messageTime(row.last):''));
    button.append(head,preview,foot);
    fragment.append(button);
  }
  if (!visible.length) fragment.append(node('p','no-chats',t('emptyList')));
  list.replaceChildren(fragment);
  if (focus) list.querySelector('[data-ticket="'+focus+'"]')?.focus({preventScroll:true});
}
function drawDesk(force=false) {
  const chat=inbox.chat;
  const exists=!!chat;
  if (exists && !document.hidden) inbox.seen.set(chat.id,chat.messages.length);
  drawList(force);
  $('deskView').classList.toggle('has-chat',exists);
  $('deskToggle').hidden=!exists;
  $('deskToggle').disabled=inbox.sending;
  $('deskEmpty').hidden=exists;
  $('conversation').hidden=!exists;
  $('emptyTitle').textContent=t(inbox.rows.length?'choose':'idle');
  $('emptyHint').textContent=t(inbox.rows.length?'chooseHint':'idleHint');
  $('deskText').placeholder=t(chat?.translationMode==='qwen'?'translationDesk':'replyTo');
  $('deskText').setAttribute('aria-label',$('deskText').placeholder);
  $('deskCompose').querySelector('.privacy span').textContent=t((chat&&translationNote(chat))||'deskPrivacy');
  $('deskSend').setAttribute('aria-label',t('message'));
  $('deskSend').disabled=inbox.sending;
  $('acceptChat').disabled=inbox.sending;
  $('closeChat').disabled=inbox.sending;
  if (force) deskStatus(inbox.online);
  if (!exists) {
    $('deskLog').replaceChildren();
    $('deskText').value='';
    return;
  }
  const waiting=chat.status==='waiting';
  const closed=chat.status==='resolved';
  const confirming=chat.status==='confirming';
  $('resolutionBar').hidden=waiting;
  $('resolutionBar').classList.toggle('resolved',closed);
  $('confirmChat').hidden=closed;
  $('confirmChat').disabled=inbox.sending;
  $('confirmChat').textContent=t(confirming?'recallConfirm':'confirmRequest');
  if (closed) {
    inbox.drafts.delete(chat.id);
    $('deskText').value='';
  }
  updateResolutionStatus();
  $('sessionTitle').textContent=titleOf(chat);
  $('sessionMeta').textContent=sessionMeta(chat)+' · '+deskState(chat);
  $('acceptBar').hidden=!waiting;
  $('deskCompose').hidden=waiting||closed;
  $('closeChat').hidden=waiting||closed||confirming;
  const log=$('deskLog');
  const changed=log.dataset.chat!==chat.id;
  if (changed || force) {
    log.replaceChildren();
    log.dataset.chat=chat.id;
    if (changed) $('deskText').value=inbox.drafts.get(chat.id)||'';
  }
  const atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<72;
  if (!chat.messages.length && !log.children.length) {
    log.append(node('p','no-chats',t('noText')));
  }
  if (chat.messages.length) log.querySelector('.no-chats')?.remove();
  const start=log.children.length;
  let edited=false;
  chat.messages.forEach((m,i)=>{
    let row=log.children[i];
    if (!row) {
      row=node('div','desk-message '+(m.from==='desk'?'outgoing':'incoming-message'));
      row.append(node('div','message-meta',t(m.from==='desk'?'front':'guest')+' · '+messageTime(m)),node('div','message-body'));
      log.append(row);
    }
    if (renderMessageText(row.lastElementChild,m,chat.translationMode)) edited=true;
  });
  if (changed || force || (edited && atEnd) || (start<chat.messages.length && chat.last?.from==='desk')) log.scrollTop=log.scrollHeight;
}
function updateResolutionStatus() {
  const chat=inbox.chat;
  if (!chat) return;
  $('resolutionStatus').textContent=chat.status==='resolved'?resolutionLabel(chat):
    chat.status==='confirming'?t('waitConfirm')+' · '+remainingSeconds(chat)+' s':
    chat.continued?t('continued'):'';
}
function rememberDraft() {
  if (['accepted','confirming'].includes(inbox.chat?.status)) {
    const text=$('deskText').value;
    if (text && !sensitive(text)) inbox.drafts.set(inbox.chat.id,text);
    else inbox.drafts.delete(inbox.chat.id);
  }
}
function switchChat(chat) {
  if (inbox.chat?.id!==chat?.id) {
    rememberDraft();
    $('deskText').value=chat?inbox.drafts.get(chat.id)||'':'';
    $('deskLog').dataset.chat='';
  }
  inbox.chat=chat;
  inbox.selected=chat?.id||null;
  if (chat?.status==='waiting') inbox.deferred.add(chat.id);
  drawDesk();
}
async function chooseChat(id) {
  if (inbox.sending) return;
  const version=++inbox.version;
  if (!id) return switchChat(null);
  try {
    const chat=await api(deskPath+'/'+id);
    if (version!==inbox.version) return;
    if (!['accepted','waiting','confirming','resolved'].includes(chat.status)) throw new Error('notActive');
    switchChat(chat);
  } catch (e) { deskError(e.message); refreshDesk(); }
}
async function refreshDesk() {
  if (inbox.fetching || inbox.sending) return;
  inbox.fetching=true;
  const version=inbox.version;
  try {
    const rows=await api(deskPath);
    if (version!==inbox.version) return;
    const selected=rows.find(row=>row.id===inbox.selected);
    let detail=inbox.chat;
    if (selected && (selected.count!==detail?.count || selected.revision!==detail?.revision || selected.status!==detail?.status)) {
      detail=await api(deskPath+'/'+selected.id);
      if (version!==inbox.version) return;
    } else if (selected) detail={...detail,...selected};
    const changed=JSON.stringify(rows)!==JSON.stringify(inbox.rows);
    inbox.rows=rows;
    deskStatus(true);
    if (!selected && inbox.selected) {
      switchChat(null);
      deskError('notActive');
    } else {
      inbox.chat=detail;
      if (changed) drawDesk();
    }
    for (const cache of [inbox.seen,inbox.deferred,inbox.drafts]) {
      for (const key of cache.keys()) if (!rows.some(r=>r.id===key)) cache.delete(key);
    }
  } catch { deskStatus(false); }
  finally { inbox.fetching=false; }
}
async function deskAction(id,action,text) {
  if (inbox.sending || !id) return;
  $('deskError').hidden=true;
  inbox.sending=true;
  ++inbox.version;
  drawDesk();
  try {
    const result=await api(deskPath+'/'+id,{action,...(text?{text}:{})});
    const {messages,...summary}=result;
    if (action==='end') {
      inbox.rows=inbox.rows.filter(row=>row.id!==id);
      switchChat(null);
      inbox.drafts.delete(id);
    } else {
      inbox.rows=inbox.rows.map(row=>row.id===id?summary:row);
      if (action==='accept') inbox.filter='all';
      if (action==='message' && $('deskText').value.trim()===text) {
        $('deskText').value='';
        inbox.drafts.delete(id);
      }
      switchChat(result);
      if (action==='message') $('deskText').focus();
    }
  } catch (e) { deskError(e.message); }
  finally { inbox.sending=false; drawDesk(); refreshDesk(); }
}
async function initDesk() {
  for (const id of ['zh','en']) $(id).onclick=()=>setLanguage(id);
  setLanguage('zh');
  $('sync').textContent=t('joining');
  document.querySelectorAll('[data-filter]').forEach(button=>button.onclick=()=>{
    inbox.filter=button.dataset.filter;
    drawList();
  });
  $('deskToggle').onclick=()=>{
    chooseChat(null);
    $('tickets').querySelector('button')?.focus({preventScroll:true});
  };
  $('confirmChat').onclick=()=>deskAction(inbox.selected,inbox.chat?.status==='confirming'?'resume':'confirm');
  setInterval(()=>{ if (inbox.chat?.status==='confirming') updateResolutionStatus(); },500);
  $('acceptChat').onclick=()=>deskAction(inbox.selected,'accept');
  $('pickUp').onclick=()=>deskAction($('incoming').dataset.ticket,'accept');
  $('deferChat').onclick=()=>{
    inbox.deferred.add($('incoming').dataset.ticket);
    drawList();
  };
  $('closeChat').onclick=()=>deskAction(inbox.selected,'end');
  $('deskForm').onsubmit=event=>{
    event.preventDefault();
    if (!['accepted','confirming'].includes(inbox.chat?.status)) return;
    const text=$('deskText').value.trim();
    if (!text) return deskError('empty');
    if (sensitive(text)) { $('deskText').value=''; return deskError('private'); }
    deskAction(inbox.selected,'message',text);
  };
  $('deskText').onkeydown=event=>{
    if (event.key==='Enter' && !event.shiftKey && !event.isComposing && event.keyCode!==229) {
      event.preventDefault();
      $('deskForm').requestSubmit();
    }
  };
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && !$('incoming').hidden) $('deferChat').click();
  });
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) { drawDesk(); refreshDesk(); }
  });
  try {
    const data=await api('/catalog.json');
    guards=data.guards.map(g=>new RegExp(g,'i'));
  } catch { deskError('error'); }
  await refreshDesk();
  setInterval(refreshDesk,850);
}
