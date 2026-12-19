'use strict'
const form=document.querySelector('#port')
const port=form.elements.namedItem('port')
const managed=location.protocol!=='file:'
const chosen=managed ? document.body.dataset.livePort : new URL(location.href).searchParams.get('port')
const ready=/^\d{1,5}$/.test(chosen)&&+chosen>0&&+chosen<=65535
if(ready)port.value=String(Number(chosen))
if(managed){
  form.hidden=true
  document.querySelector('#start').hidden=ready
  const live=document.querySelector('#live')
  live.hidden=!ready
  live.textContent='已连接本机演示 · 端口 '+port.value+'。在同一浏览器中依次打开两个角色，切换标签页即可。'
}
function links(){
  if(managed&&!ready){
    for(const a of document.querySelectorAll('[data-path]')){
      a.href='#start'
      const label=a.querySelector('em')
      if(label)label.textContent='先启动 ↗'
    }
    return
  }
  if(!form.checkValidity())return
  for(const a of document.querySelectorAll('[data-path]')){
    a.href='http://127.0.0.1:'+Number(port.value)+a.dataset.path
    a.target='_blank'
    a.rel='noopener noreferrer'
  }
}
form.addEventListener('submit',e=>{
  e.preventDefault()
  links()
  form.querySelector('output').textContent='已切换到 '+Number(port.value)
})
links()
