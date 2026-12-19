import {qrSvg} from '/qr.js'
const box=document.querySelector('#qr')
const status=document.querySelector('#status')
const headline=document.querySelector('#headline')
const retry=document.querySelector('#retry')
const actions=document.querySelector('#actions')
let current,checking=false
function render(state,link){
  if(current===state+link)return
  current=state+link
  box.replaceChildren()
  actions.hidden=state==='closed'
  retry.hidden=state!=='offline'
  headline.textContent=state==='ready'?'扫码点餐，说出想吃的菜':'手机语音点单'
  status.textContent={
    connecting:'正在连接临时 HTTPS 入口，验证通过后会显示二维码。',
    offline:'公网暂未接通。请检查电脑网络后重新连接，也可先用电脑试说。',
    ready:'用手机相机扫码，点麦克风并允许使用。',
    closed:'临时演示已关闭或连接已中断。'
  }[state]
  if(state==='ready')box.innerHTML=qrSvg(link)
}
async function update(){
  if(checking)return
  checking=true
  try{
    const {state,link}=await (await fetch('/status',{cache:'no-store'})).json()
    render(state,link)
  }catch{render('closed')}
  finally{checking=false}
}
retry.onclick=async()=>{
  render('connecting')
  try{
    await fetch('/retry',{method:'POST'})
    await update()
  }catch{render('closed')}
}
update()
setInterval(update,2500)
window.addEventListener('pageshow',update)
