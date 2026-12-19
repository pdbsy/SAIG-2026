// The server owns access state. Tabs only notify each other to check it again.
export function connectAccess({customerView,current,api,notify,apply,paused}){
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('market30-access'):null;
  const toggle=document.querySelector('#accessSwitch');
  const key=customerView?location.pathname.split('/').pop():null;
  let locked=false,revision=0,checking=false;
  const id=()=>customerView?key:current()?.id;

  function paint(disabled=false){
    if(!toggle||!current())return;
    const open=current().open!==false;
    toggle.disabled=locked||disabled;
    toggle.setAttribute('aria-checked',String(open));
    toggle.querySelector('span').textContent=locked?'更新中…':open?'已开放':'已关闭';
    document.querySelector('#accessControl').classList.toggle('off',!open);
    document.querySelector('#accessHint').textContent=open?'顾客可通过链接或二维码逛店':'顾客无法访问，已有订单可以继续处理';
  }
  async function check(manual=false){
    const sid=id(),ticket=revision;
    if(!sid||locked||checking||document.hidden&&!manual)return;
    checking=true;
    try{
      const state=await api('access/'+sid);
      if(ticket!==revision||sid!==id())return;
      if(customerView){
        if(!state.open)paused();
        else if(!document.querySelector('#paused').hidden)location.reload();
        if(manual&&!state.open)document.querySelector('#paused small').textContent='店铺还未开放，稍后会自动更新';
      }else if(current().open!==state.open)apply(state.open);
    }catch(e){
      if(e.status===404&&customerView)paused(true);
      else if(manual)notify(e.message);
    }finally{checking=false}
  }
  if(toggle)toggle.onclick=async()=>{
    if(locked||toggle.disabled||!current())return;
    const sid=id(),open=!current().open;
    revision++;locked=true;paint();
    try{
      const state=await api('access',{id:sid,open});
      channel?.postMessage(sid);
      if(sid===id()){
        apply(state.open);
        notify(state.open?'已开放，原链接和二维码可以继续使用':'顾客访问已关闭，店铺资料和订单已保留');
      }
    }catch(e){notify(e.message)}
    finally{locked=false;revision++;apply(current().open)}
  };
  const retry=document.querySelector('#retryAccess');
  if(retry)retry.onclick=()=>check(true);
  if(channel)channel.onmessage=e=>{if(e.data===id())check()};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()});
  window.addEventListener('pageshow',e=>{if(e.persisted)check()});
  setInterval(check,customerView?2000:6000);
  return {paint,check};
}
