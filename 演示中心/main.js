'use strict'
const $ = id => document.getElementById(id)
const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M5 5h14v14"/></svg>'
const picks = ['11','17','22','26']
let catalog = [], active = '全部'
const search = $('query')
const dialog = $('detail')
const byId = n => catalog.find(c => c.n === n)

function opener(c, text, tour=false) {
  return `<form method="post" action="/open/${c.n}" target="_blank" rel="noopener">
    <button class="launch" aria-label="打开 #${c.n} ${c.short} 演示">${text}${arrow}</button>
    ${tour ? '<button class="launch tour" formaction="/guide/11">打开双角色图文指南'+arrow+'</button>' : ''}
  </form>`
}
function feature(c) {
  return `<article class="card">
    <div class="cover"><img src="/${c.n}.svg" alt=""><span class="number">#${c.n}</span></div>
    <div class="caption">
      <div><h2>${c.short}</h2><p>${c.subtitle}</p></div>
      ${opener(c,'')}
    </div>
  </article>`
}
function row(c) {
  return `<article class="row" data-group="${c.category}">
    <div class="num">#${c.n}</div>
    <div class="name"><h3>${c.title}</h3><p>${c.subtitle}</p></div>
    <div class="topic"><span></span>${c.category}</div>
    <button class="guide" data-id="${c.n}" aria-haspopup="dialog" aria-label="#${c.n} 演示步骤">演示步骤</button>
    ${opener(c,'打开')}
  </article>`
}
function render() {
  const terms = search.value.toLowerCase().trim().replace(/^#/,'').split(/\s+/)
  const list = catalog.filter(c => (active==='全部' || active===c.category) &&
    terms.every(q=>[c.n,c.title,c.short,c.category,c.subtitle,...c.steps].join(' ').toLowerCase().includes(q)))
  $('featured').hidden = !$('featured').childElementCount || active!=='全部' || !!search.value.trim()
  for (const b of $('filters').children) b.setAttribute('aria-pressed',b.dataset.group===active)
  $('results').textContent = `显示 ${list.length} 个作品`
  $('rows').innerHTML = list.map(row).join('')
  $('empty').hidden = list.length > 0
}
function guide(c) {
  $('tag').textContent = c ? `#${c.n}  /  ${c.category}` : 'SAIG 2026'
  $('dialogTitle').textContent = c ? c.title : '如何演示'
  const steps = c ? c.steps : [
    '搜索题号或按主题筛选，点击「演示步骤」查看操作顺序。',
    '点击「打开」会在新标签页启动该作品。首次打开请稍候，返回此页可切换题目。',
    '演示入口使用虚构数据和本机服务，请勿输入真实凭据或个人资料。外部通知、支付和设备功能以各页标注为准。',
    '此入口限本机访问。关闭服务后，请在仓库根目录用 python3 -B 演示中心/hub.py 重新启动。'
  ]
  $('steps').replaceChildren(...steps.map(s=>{const li=document.createElement('li');li.textContent=s;return li}))
  $('actions').innerHTML = c ? opener(c,'打开演示',c.n==='11') : ''
  dialog.showModal()
}
function selectGroup(name) {
  active=name
  const url=new URL(location.href)
  if (name==='全部') url.searchParams.delete('group')
  else url.searchParams.set('group', name)
  history.replaceState(null,'',url)
  render()
}
$('help').onclick = () => guide()
$('close').onclick = () => dialog.close()
dialog.addEventListener('click', e => {
  if (e.target === dialog) {
    const b = dialog.getBoundingClientRect()
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dialog.close()
  }
})
$('actions').addEventListener('submit',()=>dialog.close())
$('filters').addEventListener('click',e=>{
  const btn=e.target.closest('button')
  if (btn) selectGroup(btn.dataset.group)
})
$('rows').addEventListener('click',e=>{
  const btn=e.target.closest('.guide')
  if (btn) guide(byId(btn.dataset.id))
})
$('clear').onclick=()=>{search.value='';selectGroup('全部');search.focus()}
search.oninput = render
document.addEventListener('keydown',e=>{
  if (e.key==='/' && !e.metaKey && !e.ctrlKey && !dialog.open && document.activeElement!==search) {
    e.preventDefault();search.focus();search.select()
  }
})
async function load() {
  const response = await fetch('/catalog.json')
  if (!response.ok) throw Error()
  catalog = await response.json()
  const params = new URLSearchParams(location.search)
  if (params.get('set') === 'noodles' && byId('19') && byId('20')) {
    catalog = [byId('19'), byId('20')]
  }
  const group = params.get('group')
  if(catalog.some(c=>c.category===group)) active=group
  $('brief').textContent = `${catalog.length} 个作品，${new Set(catalog.map(c=>c.category)).size} 类场景。使用示例数据，打开即可体验。`
  $('featured').innerHTML = picks.map(byId).filter(Boolean).map(feature).join('')
  $('featured').classList.toggle('four', $('featured').childElementCount === 4)
  if(new Set(catalog.map(c=>c.category)).size === 1){
    const shop = catalog.length === 2 && byId('19') && byId('20')
    document.querySelector('h1').textContent = shop ? '陶仙居鱼籽炸酱面' : catalog[0].category
    $('brief').textContent = shop ? '用模拟评价练习回复，或打开物料工作台制作海报和菜单。' : '选择作品查看演示步骤，或直接打开网页。数据留在本机。'
  }
  $('filters').innerHTML = ['全部', ...new Set(catalog.map(c=>c.category))].map(g => {
    const count=catalog.filter(c=>g==='全部'||c.category===g).length
    return `<button data-group="${g}">${g}<span>${count}</span></button>`
  }).join('')
  render()
}
load().catch(()=>{$('brief').textContent='无法读取目录，请通过本机网页入口重新打开。'})
