import {drawArt,defaults,typeface,openAssetFor,materialGeometry} from './art.js'
import {scene} from './scene.js'
import {makePDF,makePNG,makeZip,toCSV,checkCanvas} from './print.js'
import {sourceRows,assetRecords,sourceCompleteness,isImportedAsset,selectedMotifs} from './provenance.js'
import {manifest,fontLicenseText} from './asset_manifest.js'
import {motifCatalog,drawMotif} from './library.js'
import {loadImportedRecords,writeImportedRecords} from './import_store.js'
import {createProductPreview} from './scene3d.js'

const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)]
const icons={
  pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  close:'M6 6l12 12M6 18 18 6',right:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  stack:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  sliders:'M3 6h12m4 0h2M3 12h4m4 0h10M3 18h10m4 0h4M19 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  cloud:'M7 18a5 5 0 1 1 0-10 6 6 0 0 1 11.5 2A4 4 0 0 1 18 18Z',
  download:'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',
  chip:'M4 4h16v16H4zM8 8h8v8H8zM8 2v2m8-2v2M8 20v2m8-2v2M2 8h2m-2 8h2M20 8h2m-2 8h2',
  magic:'M10 5q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8Zm8-3v6m-3-3h6M4 2v4M2 4h4',
  cube:'m12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10M8 4l9 5',
  frame:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 7h10v10H7Z',
  check:'m5 12 5 5L20 7',expand:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  palette:'M12 2a10 10 0 1 0 0 20c3 0 3-2 2-4s0-3 2-3h2c7 0 4-13-6-13ZM7 10h.5M11 6.5h.5M16.5 8h.5M7.5 15H8',
  pic:'M3 4h18v16H3ZM3 17l5-5 4 4 5-6 4 5M11 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  card:'M2 5h20v14H2ZM13 8v8M5 10h4m-4 3h5m6-5h3v4h-3z',
  tote:'m5 8-1 13h16L19 8ZM9 10V6a3 3 0 0 1 6 0v4',
  magnet:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM7 16l4-4 2 2 2-2 3 4zM9 8h.4',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.4',
  undo:'M3 10a9 9 0 1 1 1.5 7M3 4v6h6',scan:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6M2 12h20'
}
Object.assign(icons,{
  reset:icons.undo, spark:icons.magic, layers:icons.stack,
  list:'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
  ruler:'M3 15 15 3l6 6L9 21zM6 12l3 3m0-6 2 2m1-5 3 3',
  upload:'M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5'
})
const icon=(key)=>'<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="'+icons[key]+'"/></svg>'
all('[data-icon]').forEach(i=>i.innerHTML=icon(i.dataset.icon))
const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const names=['明信片','帆布包','冰箱贴']
const short=['card','tote','magnet']
const freshSpecs=()=>[[148,100],[200,240],[60,60]].map(([width,height],i)=>({product:short[i],width,height,bleed:3,safe:3,dpi:300}))
let specs=freshSpecs(),selected=0,proof=false,shop=''
let design={theme:$('#theme').defaultValue,ideas:structuredClone(defaults),seed:0,imports:[],created:new Date().toISOString(),model:'',openAssets:[]}
const freshReview=()=>({author:'江岸印社项目（项目署名）',rights:'本地排版、水墨及复古改绘用于文创打样，内置原创示意图及装饰组件按来源记录使用。',ok:false})
let review=freshReview()
let connection=null,preview,notice,working=false
let printFontReady=false
let defaultOpenAssets=[]

const defaultIds=['DRAW-01','DRAW-04','DRAW-07']
const bridgeIds=['DRAW-05','DRAW-13','DRAW-11']
const themeProfiles=[
  {match:/巴公房子|巴公公寓|巴公大楼|巴公/,ids:['DRAW-03','DRAW-08','DRAW-07']},
  {match:/黎黄陂路|黎黄陂/,ids:['DRAW-09','DRAW-10','DRAW-04']},
  {match:/长江大桥|江桥|江景|大桥|江面|渡轮|江滩/,ids:bridgeIds},
  {match:/义勇消防|消防旧址|消防联合会/,ids:['DRAW-01','DRAW-04','DRAW-03']},
  {match:/^江岸三景$/,ids:['DRAW-05','DRAW-03','DRAW-11']},
  {match:/^江岸老街$/,ids:defaultIds}
]
const themeSubject=theme=>themeProfiles.find(profile=>profile.match.test(theme))
const subjectFields=assetId=>({assetId,placement:['DRAW-02','DRAW-05','DRAW-13'].includes(assetId)?'panorama':'center'})
const freshPresets=(ids=defaultIds)=>ids.map((assetId,i)=>({
  ...subjectFields(assetId),motifIds:[],
  style:['ink','print','scene'][i],density:'medium',showTitle:false
}))
const choice=()=>design.ideas[selected]
const dim=s=>s.width+' × '+s.height+' mm'
const full=s=>(+(s.width+s.bleed*2).toFixed(2))+' × '+(+(s.height+s.bleed*2).toFixed(2))
function notify(text){
  clearTimeout(notice);$('#toast').textContent=text;$('#toast').hidden=false
  notice=setTimeout(()=>$('#toast').hidden=true,2400)
}

function failure(e){notify(e?.message||'操作未完成，请重试')}
async function lock(button,fn,onError=failure){
  if(working)return
  working=true
  const before=document.activeElement
  const controls=all('main input:enabled,main select:enabled,main button:enabled')
  controls.forEach(control=>control.disabled=true)
  button.setAttribute('aria-busy','true')
  try{await fn()}catch(e){onError(e)}
  finally{
    controls.forEach(control=>control.disabled=false)
    button.removeAttribute('aria-busy')
    working=false
    $('#generate').disabled=!printFontReady||!connection?.configured
    if(document.activeElement===document.body&&controls.includes(before)){
      if(before.isConnected&&before.getClientRects().length)before.focus({preventScroll:true})
      else if(button.closest('#importForm'))$('#libraryImport').focus({preventScroll:true})
    }
  }
}

function automaticTheme(theme){
  const profile=themeSubject(theme)
  if(profile){
    const items=freshPresets(profile.ids)
    if(theme==='江岸三景')items[1].motifIds=['MOTIF-12']
    return items
  }
  const imported=design.imports.filter(asset=>asset.fileName.includes(theme)||asset.source.includes(theme))
  const ids=[...imported.map(asset=>asset.id),...defaultIds].slice(0,3)
  const items=freshPresets(ids)
  const elements=[[/花|春|山茶/,'MOTIF-01'],[/桥|江|河|帆|船/,'MOTIF-08'],[/骑行|单车|自行车/,'MOTIF-07'],[/窗|几何/,'MOTIF-03'],[/太阳|日落|落日/,'MOTIF-11']]
  const chosen=elements.filter(([matcher])=>matcher.test(theme)).map(([,id])=>id)
  items[1].motifIds=[...new Set([...chosen,...items[1].motifIds])].slice(0,Math.max(2,Math.min(chosen.length,4)))
  return items
}
// Only preview canvases are cached. Press files always render at target size.
const displayCache=new Map()
function previewImage(index,s,edge){
  const key=[index,s.product,edge].join('/')
  const source=openAssetFor(design,index)
  const signature=JSON.stringify([design.theme,design.seed,design.ideas[index].colors,design.presetSelections[index],s,source.sha256])
  const saved=displayCache.get(key)
  if(saved?.signature===signature&&saved.image===source.image)return saved.canvas
  const canvas=drawArt(design,index,s,edge)
  displayCache.set(key,{canvas,signature,image:source.image})
  return canvas
}
function drawChoices(){
  const list=$('#choices')
  list.replaceChildren()
  design.ideas.forEach((idea,index)=>{
    const button=document.createElement('button')
    button.type='button';button.className='choice'
    button.setAttribute('aria-pressed',selected===index)
    const source=openAssetFor(design,index)
    button.append(previewImage(index,specs[0],420))
    button.insertAdjacentHTML('beforeend','<span class="choice-label"><b>'+esc(idea.title)+'</b><small>'+esc(source.label)+'</small></span>')
    button.onclick=()=>{
      if(working||selected===index)return
      selected=index
      all('#choices .choice').forEach((item,i)=>item.setAttribute('aria-pressed',i===index))
      render()
    }
    const year=source.creation?.match(/(19|20)\d{2}/)?.[0]
    const caption=document.createElement('small')
    caption.className='photo-ref'
    caption.textContent=(year?year+' 年 · ':'')+source.id
    button.querySelector('.choice-label').append(caption)
    list.append(button)
  })
}
let staticMode=false,focusIndex=0,printImages=[],flat=false
function showSwatch(){
  const swatch=$('#printSwatch')
  const single=focusIndex>=0
  if(!single)flat=false
  $('.stage').classList.toggle('flat',flat)
  $('#picture').inert=flat
  $('#flatToggle').hidden=!single
  $('#flatToggle span').textContent=flat?(staticMode?'返回样机':'返回 3D'):'看平面稿'
  $('.zoom-tools').hidden=flat||staticMode
  $('#previewHeading').textContent=flat?'平面稿预览':staticMode?'产品预览':'3D 实物预览'
  $('#previewStatus').textContent=flat?'净尺寸 · 不含出血':staticMode?'WebGL 不可用 · 静态样机示意':'拖动旋转 · 滚轮或双指缩放'
  $('#viewDims').replaceChildren(...specs.flatMap((s,i)=>{
    if(single&&i!==focusIndex)return []
    const line=document.createElement('span')
    line.textContent=names[i]+(i===1?'印区 ':' ')+dim(s)
    return [line]
  }))
  swatch.hidden=focusIndex<0||!printImages[focusIndex]
  if(swatch.hidden)return
  const label=swatch.querySelector('figcaption')
  label.textContent=(focusIndex===1?'帆布包印花':'净尺寸图案')+' · '+dim(specs[focusIndex])
  const print=printImages[focusIndex]
  print.setAttribute('aria-label',choice().title+' · '+names[focusIndex]+'的印花原图')
  swatch.replaceChildren(print,label)
}
function renderPreview(){
  const container=$('#picture')
  const images=specs.map(s=>previewImage(selected,s,1100))
  printImages=images
  if(!staticMode){
    try{
      if(!preview){
        container.replaceChildren()
        preview=createProductPreview(container)
        showProduct(focusIndex)
        preview.canvas.setAttribute('aria-label','产品三维模型。方向键旋转，加减号缩放，Home 键重置。')
        preview.canvas.onfocus=()=>$('#previewStatus').textContent='方向键旋转 · 加减号缩放 · Home 重置'
        preview.canvas.onblur=()=>{if(!staticMode&&!flat)$('#previewStatus').textContent='拖动旋转 · 滚轮或双指缩放'}
        preview.canvas.addEventListener('keydown',event=>{
          if(event.key==='Home')showProduct(focusIndex,true)
        })
        preview.canvas.addEventListener('webglcontextlost',event=>{
          event.preventDefault()
          staticMode=true
          renderPreview()
        },{once:true})
      }
      preview.setArtwork(images,specs)
      showSwatch()
      preview.canvas.dataset.renderer='threejs'
      return
    }catch(e){
      console.warn('3D 预览不可用',e.message)
      staticMode=true
    }
  }
  preview?.dispose();preview=null
  $('.stage').classList.remove('paired')
  showProduct(flat?focusIndex:-1)
  const fallback=scene(images)
  fallback.dataset.renderer='static-fallback'
  container.replaceChildren(fallback)
}
function showProduct(index,reset=false){
  if(!preview&&!staticMode)return
  focusIndex=index
  if(staticMode)flat=index>=0
  showSwatch()
  if(reset)preview?.reset()
  else preview?.focus(index)
  all('#productFocus button').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.product)===index))
  if(index>=0&&$('#exportProduct').value!==String(index)){
    $('#exportProduct').value=String(index)
    if(['product','single'].includes($('#exportScope').value))exportOptions()
  }
}
all('#productFocus button').forEach(b=>b.onclick=()=>showProduct(Number(b.dataset.product)))
$('#flatToggle').onclick=()=>{if(staticMode)return showProduct(-1);flat=!flat;showSwatch()}
// Arrow keys move within each group, while Tab still reaches every control.
for(const group of [$('#choices'),$('#productFocus')])group.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey)return
  const options=[...group.querySelectorAll('button:enabled')]
  const current=options.indexOf(e.target)
  if(current<0)return
  e.preventDefault()
  const step=['ArrowLeft','ArrowUp'].includes(e.key)?-1:1
  const next=options[(current+step+options.length)%options.length]
  next.focus()
  next.click()
}
$('#reset3d').onclick=()=>showProduct(focusIndex,true)
$('#zoomIn').onclick=()=>preview?.zoomBy(.85)
$('#zoomOut').onclick=()=>preview?.zoomBy(1/.85)
function render(){
  const subject=openAssetFor(design,selected)
  const expected=themeSubject(design.theme)?.ids[selected]
  const generic=!expected&&!isImportedAsset(subject?.id)
  $('#themeMatch').textContent=generic?'原创江岸插画意象，可在素材库换用主体。':(subject.author||subject.owner)+' · '+subject.license+(isImportedAsset(subject.id)?'':' · 插画意象')
  const different=expected&&expected!==subject?.id
  if(different)$('#themeMatch').textContent='主体已更换为「'+subject.label+'」，请核对地标。'
  $('#themeMatch').classList.toggle('warn',generic||!!different)
  $('#selectedStyle').textContent=design.theme+' · '+choice().title
  $('#styleCount').textContent=design.model?'模型构思 · 本机绘制':'预置样稿 · 尚未生成'
  $('#modelIdea').hidden=!design.model
  $('#modelTitle').textContent=choice().conceptTitle||''
  $('#modelBrief').textContent=design.model?choice().description:''
  all('[data-theme]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.theme===design.theme))
  $('#printHint').textContent='单边出血 '+[...new Set(specs.map(s=>s.bleed))].join(' / ')+' mm'
  $('#libraryToggleHint').textContent=availableMaterials().length+' 个素材 · 更换或导入'
  $('#currentPlate').textContent=choice().title+'款用图'
  $('#testResult').textContent=''
  renderPreview()
  if($('#libraryDetails').open)renderPresets()
  sources()
  exportOptions()
}
function updated(){
  drawChoices()
  render()
  renderProofs()
}
async function api(route,body) {
  const res=await fetch('/api/'+route,body===undefined?{}:{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  })
  const data=await res.json()
  if(!res.ok)throw Error(data.error||'请求未完成')
  return data
}

function updateGeneration(){
  if(!printFontReady)return
  $('#generate').disabled=working||!connection?.configured
  $('#modelState').textContent=!connection?'正在检查生成服务，可先导出预置样稿。'
    :connection.configured?'仅提交公开主题，生成时请求一次模型，可能计费。'
    :connection.unavailable?'生成服务连接失败，请刷新重试。仍可导出预置样稿。'
    :'模型未配置。可导出预置样稿，生成新图案需配置比赛 API。'
}
if(location.protocol==='file:')connection={configured:false}
else api('status').then(data=>{connection=data}).catch(()=>{
  connection={configured:false,unavailable:true}
}).finally(updateGeneration)
$('#create').onsubmit=async event=>{
  event.preventDefault()
  const theme=$('#theme').value.trim()
  if(!theme){notify('请先填写创作主题');return}
  if($('#generate').disabled)return
  await lock($('#generate'),async()=>{
    const seed=theme===design.theme?design.seed+1:0
    const presetSelections=automaticTheme(theme)
    $('#modelState').textContent='正在为「'+theme+'」构思水墨、复古和场景款…'
    const result=await api('ideas',{theme})
    if(!result?.model||!Array.isArray(result.ideas)||result.ideas.length!==3||
       result.ideas.some(item=>!item?.title||!item.description||!item.prompt||!Array.isArray(item.colors)||item.colors.length!==4)){
      throw Error('模型没有返回三套完整设计。')
    }
    const ideas=structuredClone(defaults)
    if(themeSubject(theme)?.ids===bridgeIds)selected=0
    ideas.forEach((idea,index)=>{
      const suggestion=result.ideas[index]
      idea.conceptTitle=suggestion.title
      idea.description=suggestion.description
      idea.prompt=suggestion.prompt
      idea.colors=suggestion.colors
    })
    displayCache.clear()
    design={theme,ideas,seed,model:result.model,created:new Date().toISOString(),imports:design.imports,openAssets:defaultOpenAssets,presetSelections}
    design.concept={source:'SAIG 比赛授权文本接口',scope:'用于本次文创图案构思及打样',evidence:'文字模型生成主题构思，返回文本与配色建议由本地程序绘制。',confirmed:true}
    updated()
    $('#modelState').textContent=result.model+' 已为「'+theme+'」生成三套构思与配色。切换风格查看各款说明。'
    notify('已生成三套图案')
  },err=>{
    $('#modelState').textContent=(err?.message||'模型请求未完成。')+' 未生成新方案，仍展示「'+design.theme+'」原稿。'
  })
}
all('[data-theme]').forEach(button=>button.onclick=()=>{
  if(working||button.disabled)return
  $('#theme').value=button.dataset.theme
  if($('#generate').disabled)return
  $('#modelState').textContent='已填入主题，点「生成三套图案」后提交给模型，可能计费。'
  $('#generate').focus({preventScroll:true})
})
const categoryNames={architecture:'建筑地标',botanical:'花卉植物',pattern:'传统纹样',street:'街景元素',river:'江岸意象',import:'本机导入'}
const thumbColors=['#f6ebd4','#1c4644','#b64e36','#84ada4']
const thumbCache=new WeakMap()
function availableMaterials(){
  return [...defaultOpenAssets.map(asset=>({...asset,category:'architecture',keywords:({'DRAW-01':['建筑','旧址','红砖','消防','汉口'],'DRAW-02':['桥梁','江岸','大桥','武汉'],'DRAW-03':['巴公房子','巴公公寓','红砖','转角建筑','穹顶'],'DRAW-04':['黎黄陂路','街巷','林荫','历史街区']})[asset.id]||(['DRAW-09','DRAW-10'].includes(asset.id)?['黎黄陂路','老街','历史街区']:['武汉','桥梁','江岸','大桥'])})),...motifCatalog,...design.imports.map(asset=>({...asset,category:'import',label:asset.fileName,author:asset.owner,keywords:['我的素材','导入','建筑']}))]
}
function selection(){return design.presetSelections?.[selected]||freshPresets()[selected]}
// A photo already assigned to a different slot is exchanged with the current
// one. Decoration and rendering mode always stay with their respective slots.
function applyMaterial(fields){
  const slots=design.presetSelections
  const previous=selection().assetId
  const other=fields.assetId?slots.findIndex(item=>item.assetId===fields.assetId):-1
  if(other>=0&&other!==selected){
    Object.assign(slots[other],subjectFields(previous))
    notify('已与「'+design.ideas[other].title+'」交换原图，三款各用一张。')
  }
  slots[selected]={...selection(),...fields}
}
function setMaterial(fields){
  if(working)return
  applyMaterial(fields)
  updated()
}
function materialThumb(source){
  const thumb=document.createElement('canvas');thumb.width=210;thumb.height=146
  const ctx=thumb.getContext('2d')
  if(source.id.startsWith('MOTIF-'))drawMotif(ctx,source.id,22,8,166,130,thumbColors)
  else {
    let preview=thumbCache.get(source.image)
    if(!preview){
      const layer=source.image
      preview=document.createElement('canvas');preview.width=210;preview.height=146
      const ratio=Math.max(210/layer.naturalWidth,146/layer.naturalHeight)
      const w=layer.naturalWidth*ratio,h=layer.naturalHeight*ratio
      preview.getContext('2d').drawImage(layer,(210-w)/2,(146-h)/2,w,h)
      thumbCache.set(source.image,preview)
    }
    ctx.drawImage(preview,0,0)
  }
  thumb.setAttribute('aria-label',source.label+' 图形预览')
  return thumb
}
function renderPresets(){
  if(!printFontReady)return
  const library=$('#assetPresets'),materials=availableMaterials(),current=selection()
  const focusId=document.activeElement.dataset.assetId
  const chosen=new Set([current.assetId,...current.motifIds])
  const term=$('#librarySearch').value.trim().toLocaleLowerCase(),category=$('#libraryCategory').value
  const visible=materials.filter(source=>{
    const type=source.id.startsWith('MOTIF-')?'motif':'photo'
    if(!['all',type,source.category].includes(category))return false
    return !term||[source.label,source.title,source.id,source.author,source.creator,source.license,categoryNames[source.category],...(source.keywords||[])].filter(Boolean).some(value=>value.toLocaleLowerCase().includes(term))
  })
  if($('#libraryDetails').open){
  library.replaceChildren()
  for(const source of visible){
    const isMotif=source.id.startsWith('MOTIF-'),active=chosen.has(source.id)
    const button=document.createElement('button')
    button.type='button';button.className='asset-preset';button.dataset.assetId=source.id
    button.setAttribute('aria-label',source.label+'，'+categoryNames[source.category]+'，'+source.license)
    button.title=source.label+' · '+(source.creator||source.author||'')+' · '+source.license
    button.setAttribute('aria-pressed',active)
    button.append(materialThumb(source))
    button.insertAdjacentHTML('beforeend','<b>'+esc(source.label)+'</b><span class="preset-author">'+esc(source.category==='import'?source.license:'项目原创')+'</span>')
    button.onclick=()=>{
      if(isMotif){
        if(active)setMaterial({motifIds:current.motifIds.filter(id=>id!==source.id)})
        else if(current.motifIds.length>=4)notify('最多同时搭配四个装饰组件，请先取消其中一个')
        else setMaterial({motifIds:[...current.motifIds,source.id]})
      }else if(!active)setMaterial(subjectFields(source.id))
    }
    library.append(button)
    if(focusId===source.id)button.focus({preventScroll:true})
  }
  }
  $('#libraryCount').textContent=visible.length+' / '+materials.length+' 个'
  $('#libraryEmpty').hidden=!!visible.length
  const tray=$('#librarySelected');tray.replaceChildren()
  for(const id of [current.assetId,...current.motifIds]){
    const source=materials.find(item=>item.id===id);if(!source)continue
    const chip=document.createElement('button');chip.type='button';chip.className='asset-chip'
    chip.innerHTML='<span>'+esc(source.label)+'</span>'+(id.startsWith('MOTIF-')?'<i>'+icon('close')+'</i>':'<small>主体</small>')
    chip.title=id.startsWith('MOTIF-')?'移除此装饰组件':'切换主体素材'
    chip.setAttribute('aria-label',chip.title+'，'+source.label)
    chip.onclick=()=>{
      if(!id.startsWith('MOTIF-'))return $('#librarySearch').focus()
      setMaterial({motifIds:current.motifIds.filter(item=>item!==id)})
      tray.querySelector('button')?.focus({preventScroll:true})
    }
    tray.append(chip)
  }
}
// Populate on the open-attribute change, before paint or a queued toggle event.
new MutationObserver(()=>{
  if($('#libraryDetails').open)renderPresets()
}).observe($('#libraryDetails'),{attributeFilter:['open']})
$('#librarySearch').oninput=$('#libraryCategory').onchange=renderPresets
$('#clearFilters').onclick=()=>{
  $('#librarySearch').value=''
  $('#libraryCategory').value='all'
  renderPresets()
  $('#librarySearch').focus()
}
$('#seeResult').onclick=()=>{
  $('#previewHeading').focus({preventScroll:true})
  $('.preview-section').scrollIntoView({block:'center'})
}
function closeImport(){
  $('#importForm').hidden=true
  $('#libraryImport').setAttribute('aria-expanded','false')
  if(!working)$('#libraryImport').focus()
}
$('#libraryImport').onclick=()=>{
  if(!$('#importForm').hidden)return closeImport()
  baseSettings()
  if($('#importForm').hidden)return
  $('#libraryImport').setAttribute('aria-expanded','true')
  $('#file').focus({preventScroll:true})
  $('#importForm').scrollIntoView({block:'nearest'})
}
$('#importForm').onkeydown=e=>{
  if(e.key==='Escape'&&!working){e.preventDefault();closeImport()}
}
async function readImage(src) {
  const image=new Image()
  image.src=src
  try {await image.decode()}catch{throw Error('无法解码图像，请使用有效的 PNG、JPEG 或 WebP')}
  if(image.naturalWidth<3||image.naturalHeight<3)throw Error('图像尺寸太小，无法提取轮廓')
  if(image.naturalWidth*image.naturalHeight>40000000)throw Error('图像超过 4000 万像素，请缩小后重试')
  return image
}
async function decodeBlob(blob){
  const url=URL.createObjectURL(blob)
  try{return await readImage(url)}finally{URL.revokeObjectURL(url)}
}
async function decodeImport(blob){
  if(!blob.size||blob.size>20*1024*1024)throw Error('每项需为 20 MB 内的 PNG、JPEG 或 WebP')
  const bytes=new Uint8Array(await blob.slice(0,12).arrayBuffer())
  const match=(offset,...values)=>values.every((value,index)=>value===bytes[offset+index])
  const valid=blob.type==='image/png'&&match(0,137,80,78,71,13,10,26,10)
    ||blob.type==='image/jpeg'&&match(0,255,216,255)
    ||blob.type==='image/webp'&&match(0,82,73,70,70)&&match(8,87,69,66,80)
  if(!valid)throw Error('无法解码图像，请确认文件内容与 PNG、JPEG 或 WebP 格式一致')
  return decodeBlob(blob)
}
async function fileDigest(data){
  const bytes=await crypto.subtle.digest('SHA-256',data)
  return [...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('')
}
const localDevice=['127.0.0.1','localhost'].includes(location.hostname)||location.protocol==='file:'
let privateLibrary=false
$('#openStorage').onclick=()=>{
  if(!localDevice||privateLibrary||!printFontReady)return
  if(design.imports.length)return notify('为避免覆盖已导入的素材，请在导入前启用本机图库。')
  lock($('#openStorage'),async()=>{
    const records=await loadImportedRecords()
    const known=new Set(defaultOpenAssets.map(item=>item.sha256)),ids=new Set()
    const restored=[]
    let pixels=0
    if(records.length>12)throw Error('本机图库超出容量限制')
    for(const record of records){
      if(!/^IMPORT-(0[1-9]|1[0-2])$/.test(record?.id)||ids.has(record.id)||known.has(record.sha256)
        ||!['自有','公有领域'].includes(record.license)||record.confirmed!==true
        ||!['owner','source','scope','evidence','fileName'].every(k=>typeof record[k]==='string'&&record[k].trim())
        ||!Number.isFinite(Date.parse(record.at))||!(record.blob instanceof Blob)
        ||!['image/png','image/jpeg','image/webp'].includes(record.blob.type)||record.blob.size>20*1024*1024
        ||await fileDigest(await record.blob.arrayBuffer())!==record.sha256)throw Error('本机素材记录不完整或指纹不符')
      const image=await decodeImport(record.blob)
      pixels+=image.naturalWidth*image.naturalHeight
      if(pixels>100000000)throw Error('本机素材合计超过一亿像素')
      ids.add(record.id);known.add(record.sha256)
      restored.push({...record,image})
    }
    design.imports=restored
    privateLibrary=true
    $('#openStorage').hidden=true
    $('#storageState').textContent='已启用本机图库，导入图片和权利记录会保存在此浏览器。请勿在共享设备上使用。'
    closeImport();updated()
  },error=>$('#storageState').textContent='无法启用本机图库，原记录已保留。仍可在当前页面导入。'+error.message)
}
async function saveLibrary(){
  if(!privateLibrary)return null
  try{await writeImportedRecords(design.imports);return true}
  catch{return false}
}
function baseSettings(editId=selection()?.assetId){
  if(!printFontReady){notify('素材库正在加载，请稍候');return}
  const base=design.imports.find(item=>item.id===editId)||design.imports[0]
  const entries=design.imports.map(item=>'<button type="button" class="import-item" data-manage-import="'+esc(item.id)+'" aria-pressed="'+(item===base)+'">'+esc(item.fileName)+'</button>').join('')
  $('#importForm').hidden=false
  $('#importForm').innerHTML=
    '<p>仅导入自有或公有领域图片。可批量加入同一作者、来源及权利条件的图片，最多 12 个。权利条件不同的图片请分批导入。已登记素材可跨主题复用。</p>'+
    (entries?'<div id="importEntries" class="import-list"><b>我的素材 · '+design.imports.length+' 个</b><div>'+entries+'</div></div>':'')+
    '<form autocomplete="off" id="baseForm"><label class="field">'+(base?'添加新素材（选文件时追加）':'批量选择图片')+'<input type="file" id="file" accept="image/png,image/jpeg,image/webp" multiple '+(!base?'required':'')+'></label>'+
    '<div id="baseImage" class="import-preview"></div><div class="form-grid"><label class="field">作者<input id="owner" required maxlength="60" value="'+esc(base?.owner||'')+'"></label>'+
    '<label class="field">权利类型<select id="license"><option>自有</option><option>公有领域</option></select></label>'+
    '<label class="field">素材创作方式<select id="assetCreation"><option>来源方未披露</option><option>实拍或人工创作</option><option>AI 辅助创作</option><option>AI 生成</option></select></label>'+
    '<label class="field">原始来源<input required id="assetSource" maxlength="240" placeholder="原创登记、来源网址或提供方" value="'+esc(base?.source||'')+'"></label>'+
    '<label class="field">许可或权利凭证<input required id="evidence" maxlength="240" placeholder="许可网址、授权编号或自有凭证" value="'+esc(base?.evidence||'')+'"></label>'+
    '<label class="field">授权使用范围<input required id="assetScope" maxlength="200" placeholder="如改编、印刷与参赛展示" value="'+esc(base?.scope||'')+'"></label>'+
    '</div><label class="check"><input type="checkbox" required id="original">所选全部素材均已核验并可用于改编和印刷</label>'+
    '<div class="form-actions"><button type="button" class="secondary" id="unset" '+(base?'':'hidden')+'>移除当前素材</button><button class="primary" id="setBase">'+(base?'保存或加入素材库':'加入素材库')+'</button><button type="button" class="secondary" id="cancelImport">取消</button></div></form>'
  $('#cancelImport').onclick=closeImport
  let pending=[]
  function show(items){
    const gallery=$('#baseImage');gallery.replaceChildren()
    for(const item of items){const figure=document.createElement('figure');figure.append(item.image);const label=document.createElement('figcaption');label.textContent=item.fileName;figure.append(label);gallery.append(figure)}
  }
  if(base){$('#license').value=base.license;$('#assetCreation').value=base.creation||'来源方未披露';show([base])}
  for(const button of all('[data-manage-import]'))button.onclick=()=>baseSettings(button.dataset.manageImport)
  $('#file').onchange=async e=>{
    const files=[...e.target.files];if(!files.length)return
    $('#original').checked=false;pending=[];$('#baseImage').replaceChildren();$('#owner').value='';$('#evidence').value='';$('#assetSource').value='';$('#assetScope').value=''
    await lock($('#setBase'),async()=>{
      if(design.imports.length+files.length>12)throw Error('素材库最多容纳 12 个本机素材，请先移除无需使用的素材。')
      const decoded=[]
      for(const file of files){
        const image=await decodeImport(file),sha256=await fileDigest(await file.arrayBuffer())
        if([...defaultOpenAssets,...design.imports,...decoded].some(item=>item.sha256===sha256))throw Error('素材已在库中：'+file.name)
        decoded.push({image,blob:file,fileName:file.name,sha256})
      }
      if([...design.imports,...decoded].reduce((sum,item)=>sum+item.image.naturalWidth*item.image.naturalHeight,0)>100000000)throw Error('本机素材合计超过一亿像素，请减少批次或减小文件尺寸。')
      pending=decoded;show(decoded)
    })
  }
  $('#unset').onclick=()=>lock($('#unset'),async()=>{
    if(!base)return
    design.imports=design.imports.filter(item=>item.id!==base.id)
    const removed=design.presetSelections.findIndex(item=>item.assetId===base.id)
    if(removed!==-1){
      const choices=automaticTheme(design.theme).map(item=>item.assetId)
      const used=new Set(design.presetSelections.map(item=>item.assetId))
      const replacement=[choices[removed],...choices].find(id=>!used.has(id))
      Object.assign(design.presetSelections[removed],subjectFields(replacement))
    }
    const saved=await saveLibrary();closeImport();updated();notify(saved===null?'已从当前页面移除':saved?'已从本机素材库移除':'已从当前会话移除，浏览器储存不可用')
  })
  $('#baseForm').onsubmit=e=>{
    e.preventDefault()
    const owner=$('#owner').value.trim(),evidence=$('#evidence').value.trim(),source=$('#assetSource').value.trim(),scope=$('#assetScope').value.trim()
    if(!['自有','公有领域'].includes($('#license').value)||(!pending.length&&(!base||$('#file').files.length))||!owner||!evidence||!source||!scope){failure(Error('请补齐素材、作者、来源、凭证及使用范围'));return}
    const fields={owner,evidence,source,scope,license:$('#license').value,creation:$('#assetCreation').value,confirmed:true,at:new Date().toISOString()}
    lock($('#setBase'),async()=>{
      let first
      if(pending.length){
        const occupied=new Set(design.imports.map(item=>item.id))
        const added=pending.map(item=>{
          const id=Array.from({length:12},(_,i)=>'IMPORT-'+String(i+1).padStart(2,'0')).find(id=>!occupied.has(id))
          occupied.add(id);return {...item,...fields,id}
        })
        design.imports.push(...added);first=added[0]
      }else {Object.assign(base,fields);first=base}
      applyMaterial(subjectFields(first.id))
      const saved=await saveLibrary();closeImport();$('#librarySearch').value='';$('#libraryCategory').value='import';updated()
      notify(saved===null?'素材已导入当前页面，刷新即清除':saved?'素材已入本机图库，可在各方案中复用':'素材已加入当前会话，浏览器未能持久保存')
    })
  }
}
const fields=['width','height','bleed','safe']
function printSettings(){
  $('#printSpecs').innerHTML=specs.map((s,i)=>
    '<div class="spec-group"><b>'+names[i]+(i===1?'印区':'')+'</b>'+
    fields.map((k,n)=>'<label>'+['净宽','净高','单边出血','安全边距'][n]+' (mm)'+
      '<input type="number" id="'+k+i+'" min="'+[45,45,.5,1][n]+'" max="'+[350,350,12,20][n]+'" step="0.1" value="'+s[k]+'" required></label>').join('')+'</div>').join('')
}
const readSpecs=()=>specs.map((s,i)=>Object.fromEntries([['product',short[i]],['dpi',300],...fields.map(k=>[k,$('#'+k+i).valueAsNumber])]))
function validateSpec(s,i) {
  const side=Math.min(s.width,s.height)
  if(s.safe>side*.09)return {field:'safe',message:names[i]+'的安全边距请设为短边的 9% 以内'}
  if(s.bleed>side*.2)return {field:'bleed',message:names[i]+'的出血请设为短边的 20% 以内'}
  if(s.width/s.height<.75||s.width/s.height>1.65)return {field:'width',message:names[i]+'的宽高比须在 0.75 至 1.65 之间，以免主体超出画面'}
}
$('#specsForm').onsubmit=e=>{
  e.preventDefault()
  if($('#saveSpecs').disabled)return
  const values=readSpecs()
  for(const [i,s] of values.entries()){
    const error=validateSpec(s,i)
    if(error){
      $('#specError').textContent=error.message
      notify(error.message)
      const field=$('#'+error.field+i)
      field.setAttribute('aria-invalid','true')
      field.setAttribute('aria-describedby','specError')
      field.focus()
      return
    }
  }

  $('#specError').textContent=''
  specs=values;updated();notify('印刷参数已生效')
}
$('#test').onclick=()=>{
  if(!printFontReady){notify('授权印刷字体正在加载或不可用');return}
  const c=drawArt(design,selected,specs[2],0,true),s=specs[2]
  const x=Math.floor(s.bleed*c.width/(s.width+2*s.bleed)),y=Math.floor(s.bleed*c.height/(s.height+2*s.bleed))
  const ctx=c.getContext('2d')
  ctx.resetTransform()
  ctx.clearRect(0,0,c.width,y);ctx.clearRect(0,c.height-y,c.width,y)
  ctx.clearRect(0,0,x,c.height);ctx.clearRect(c.width-x,0,x,c.height)
  const wrong=checkCanvas(c,s),clean=drawArt(design,selected,s,0,true)
  const good=checkCanvas(clean,s)
  $('#testResult').innerHTML='<div class="warn">模拟缺口 · '+(wrong.ok?'未能拦截':'已拦截，'+esc(wrong.errors.join('，')))+'</div><div>冰箱贴原稿 · '+(good.ok?'尺寸与覆盖检查通过，含出血 '+full(s)+' mm · '+clean.width+' × '+clean.height+' px · '+good.ppi.toFixed(1)+' PPI':esc(good.errors.join('，')))+'</div><div>打样裁切线将置于出血外，成品区域仅含图案。</div>'
  c.width=c.height=clean.width=clean.height=1
}

// Provenance is associated with the actual product IDs included in the export.
const allItems=()=>design.ideas.flatMap((_,i)=>specs.map((s,j)=>({i,j,s,id:'JA-0'+(i+1)+'-'+short[j]})))
const sourceCheck=(items=allItems())=>sourceCompleteness(design,items,review,manifest)
const sourceState=items=>sourceCheck(items).ok?'来源记录完整':'来源记录待补'
const shopState=()=>proof?'使用者已确认':'通用数码打样规格'
const sourceCSV=items=>toCSV(sourceRows(design,items,review,manifest))
const namedLandmarkNeedsBase=items=>items.some(({i})=>{
  const expected=themeSubject(design.theme)?.ids[i]
  return expected&&design.presetSelections[i].assetId!==expected
})
function sources(){
  const status=sourceCheck()
  $('#sourceCount').textContent=status.count+' 条记录 · 20 项字段'
  $('#sourceBadge').textContent=status.ok?'来源已登记 · '+status.count+' 条':'来源待补'
  $('#sourceName').textContent=design.theme+' · 9 件成品，完整凭证和文件指纹见 CSV'
  if(!$('#sourceDetails').open)return
  const rows=allItems().map(({i,j,id})=>{
    const records=assetRecords(design,i,review,manifest)
    const detail=records.map(asset=>{
      const label=esc(asset.name)
      const url=asset.source.match(/^https:\/\/\S+/)?.[0]
      const source=url?'<a href="'+esc(url)+'" target="_blank" rel="noreferrer">'+label+'</a>':label
      return '<tr><td>'+esc(asset.id)+'</td><td>'+source+'</td><td>'+esc(asset.creator)+'</td><td>'+esc(asset.license)+'</td></tr>'
    }).join('')
    return '<tbody class="record"><tr><th class="source-info" scope="rowgroup" rowspan="'+(records.length+1)+'">'+esc(id)+'<br>'+esc(design.ideas[i].title)+' · '+names[j]+'</th></tr>'+detail+'</tbody>'
  }).join('')
  $('#sourceList').innerHTML='<div class="source-table-wrap" role="region" tabindex="0" aria-label="素材来源明细，可左右滚动"><table class="source-table"><thead><tr><th>成品</th><th>素材编号</th><th>素材</th><th>作者或提供方</th><th>权利依据</th></tr></thead>'+rows+'</table></div><p class="source-notice">点击素材名称可查看公开来源，CSV 列有完整凭证。分发时请保留署名和许可说明。内置地标图片为 AI 辅助开发的原创插画意象，具体建筑原貌待核。</p>'
}
new MutationObserver(()=>{
  if(printFontReady&&$('#sourceDetails').open)sources()
}).observe($('#sourceDetails'),{attributeFilter:['open']})
function download(blob,name) {
  const url=URL.createObjectURL(blob),a=document.createElement('a')
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}

$('#csv').onclick=()=>{
  if(!printFontReady)return notify('印刷资源未就绪，无法下载来源表')
  download(csvBlob(sourceCSV(allItems())),'江岸印社-素材来源.csv')
}
function checkAssets({s,i,id}) {
  const geometry=materialGeometry(design,i,s),pattern=design.ideas[i].pattern?.image
  if(!geometry?.crop)throw Error(id+' 素材没有可用轮廓，请选择另一张清晰素材。')
  if((geometry.photo&&Math.min(geometry.width/s.width,geometry.height/s.height)<.6)||(!geometry.photo&&Math.min(geometry.width/s.width,geometry.height/s.height)<.24))throw Error(id+' 原图分辨率不足，请使用更大尺寸的图像。')
  const minSubject=Math.min(s.width,s.height)*.14
  if(Math.max(geometry.width,geometry.height)<minSubject||geometry.ppi<299.99)throw Error(id+' 素材轮廓分辨率不足，请使用清晰大图。')
  const tile=Math.min(s.width,s.height)*.078
  if(pattern&&Math.min(pattern.naturalWidth,pattern.naturalHeight)*25.4/tile<299.99)throw Error(id+' 装饰纹样分辨率低于 300 PPI。')
  return geometry
}
function creditText(asset){
  if(!asset)return ''
  if(isImportedAsset(asset.id))return [asset.fileName+' / '+asset.owner,'来源：'+asset.source,'创作方式：'+asset.creation,'权利依据：'+asset.license+' / '+asset.evidence,'处理：'+asset.modification,'SHA-256：'+asset.sha256].join(' | ')
  return [asset.title+' / '+asset.author,'源码：'+asset.localFile,'来源：'+asset.creation,'权利依据：'+asset.license,'处理：'+asset.modification,'SHA-256：'+asset.sha256].join(' | ')
}
function motifCredit(asset){return [asset.label+' / '+asset.creator,'来源：'+asset.source,'权利依据：'+asset.license,'处理：'+asset.method].join(' | ')}
function designCredit(i){return [creditText(openAssetFor(design,i)),...selectedMotifs(design,i).map(motifCredit),design.model?'AI 构思：'+design.model:'AI 辅助开发 · 本地程序绘制'].filter(Boolean).join(' || ')}
const csvBlob=rows=>new Blob([rows],{type:'text/csv;charset=utf-8'})
const exportStatus=(items=allItems())=>!sourceCheck(items).ok||namedLandmarkNeedsBase(items)?'校样待核':proof&&review.ok?'已核对':'标准打样'
const itemName=({id,j})=>id+'-'+names[j]

// Draw guides only on disposable proof canvases. Never alter the product texture or exported pixels.
function drawProof({s,i}){
  const canvas=drawArt(design,i,s,540,true)
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height
  for(const [offset,dashed] of [[s.bleed,false],[s.bleed+s.safe,true]]){
    const x=w*offset/(s.width+2*s.bleed),y=h*offset/(s.height+2*s.bleed)
    ctx.setLineDash(dashed?[8,6]:[])
    for(const [color,line] of [['#fff',4],['#191919',2]]){
      ctx.lineWidth=line;ctx.strokeStyle=color
      ctx.strokeRect(x,y,w-2*x,h-2*y)
    }
  }
  canvas.setAttribute('aria-hidden','true')
  return canvas
}
function renderProofs(){
  const grid=$('#proofGrid'),hint=$('#proofHint')
  grid.replaceChildren()
  if(!printFontReady)return
  const pending=readSpecs().some((s,i)=>fields.some(key=>s[key]!==specs[i][key]))
  const dirtyTheme=$('#theme').value.trim()!==design.theme
  hint.textContent=pending?'请先保存尺寸':dirtyTheme?'请先生成新主题':'核对裁切与安全区'
  $('#proofNote').hidden=pending||dirtyTheme
  if(pending||dirtyTheme||!$('#proofSheet').open)return
  let issues=0
  for(const item of allItems()){
    const {i,j,s,id}=item
    const card=document.createElement('button')
    card.type='button';card.dataset.proof=id
    const name=document.createElement('b')
    name.textContent=design.ideas[i].title+' · '+names[j]
    card.append(name)
    const note=document.createElement('small')
    try{
      const layout=checkAssets(item)
      const records=sourceCheck([item])
      if(!records.ok)throw Error(records.errors.join('，'))
      card.append(drawProof(item))
      note.textContent=dim(s)+' · 出血 '+s.bleed+' mm · 安全边距 '+s.safe+' mm · 主体 '+layout.ppi.toFixed(1)+' PPI'
    }catch(error){
      issues++
      note.className='warn'
      note.textContent=error.message
    }
    card.append(note)
    card.onclick=()=>{
      if(working)return
      selected=i
      focusIndex=j
      flat=true
      all('#choices .choice').forEach((button,index)=>button.setAttribute('aria-pressed',index===i))
      render();showProduct(j)
      $('#previewHeading').focus({preventScroll:true})
      $('.preview-section').scrollIntoView({block:'start'})
    }
    grid.append(card)
  }
  hint.textContent=issues?issues+' 件需调整':'9 件 · 来源与主体分辨率已检查'
}
$('#proofSheet').ontoggle=renderProofs

async function buildExport(items,scope,format) {
  const files=[]
  const status=exportStatus(items)
  const safeTheme=design.theme.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').slice(0,32)
  const stem='江岸印社-'+safeTheme+'-'+scope+'-'+status
  if(format==='csv'){
    return {blob:csvBlob(sourceCSV(items)),name:stem+'-素材来源.csv'}
  }
  const check=sourceCheck(items)
  if(!check.ok)throw Error('请补齐素材来源记录：'+check.errors.join('；'))
  if(!printFontReady)throw Error('授权印刷字体不可用')
  const indices=[...new Set(items.map(item=>item.i))]
  const master={width:160,height:160,bleed:0,safe:5,dpi:300}
  const includeMasters=format==='art'||(format==='zip'&&new Set(items.map(item=>item.j)).size>1)
  // Validate the entire selection before encoding the first large image.
  const layouts=format==='art'?[]:items.map(checkAssets)
  if(includeMasters){
    for(const i of indices)checkAssets({s:master,i,id:'JA-0'+(i+1)})
    for(const i of indices){
      const id='JA-0'+(i+1)
      const clean=drawArt(design,i,master)
      try{
        const data=await makePNG(clean,master.dpi,designCredit(i))
        files.push({name:'独立图案/'+id+'-'+design.ideas[i].title+'.png',data})
      }finally{clean.width=clean.height=1}
    }
    if(format==='art'){
      if(files.length===1)return {blob:new Blob([files[0].data],{type:'image/png'}),name:stem+'-独立图案.png'}
      files.push({name:'素材来源.csv',data:sourceCSV(items)},{name:'授权凭证/署名与使用说明.txt',data:indices.map(i=>'JA-0'+(i+1)+' '+designCredit(i)).join('\n\n')})
      return {blob:await makeZip(files),name:stem+'-独立图案.zip'}
    }
  }
  const includePDF=format==='pdf'||format==='zip'
  const includePNG=format==='png'||format==='zip'
  const single=items.length===1&&format!=='zip'
  const ledger=[['成品编号','名称','净宽 mm','净高 mm','单边出血 mm','安全边距 mm','含出血 mm','含出血像素','输出 PPI','色彩','PDF页面尺寸 mm','裁切线','结果','素材来源','厂规','工艺备注','主体有效 PPI','主体图层使用像素','主体排版尺寸 mm']]
  $('#progress').hidden=false;$('#progress').max=items.length;$('#progress').value=0
  for(const [n,item] of items.entries()){
    const {i,j,s,id}=item
    $('#reading').textContent='正在检查并生成 '+(n+1)+' / '+items.length+' · '+names[j]
    await new Promise(resolve=>setTimeout(resolve,12))
    const c=drawArt(design,i,s,0,true)
    const name=itemName(item),layout=layouts[n]
    try{
      if(includePDF){
        const pdf=await makePDF(c,s,{cropMarks:true,attribution:designCredit(i)})
        files.push({name:'印刷稿/'+name+'.pdf',data:pdf})
      }else{
        const check=checkCanvas(c,s)
        if(!check.ok)throw Error(id+' '+check.errors.join('，'))
      }
      ledger.push([id,names[j],s.width,s.height,s.bleed,s.safe,full(s),c.width+' × '+c.height,s.dpi,'RGB',(+((s.width+2*s.bleed+10).toFixed(2)))+' × '+(+((s.height+2*s.bleed+10).toFixed(2))),'出血外保留5 mm标记区','尺寸与不透明覆盖通过',sourceState([item]),shopState(),shop||'按标准试样，具体纸张、印区定位及色彩由印厂确认',
        layout.ppi.toFixed(1),layout.crop.slice(2).map(Math.round).join(' × '),[layout.width,layout.height].map(v=>v.toFixed(2)).join(' × ')])
    }finally{c.width=c.height=1}
    if(includePNG){
      const clean=drawArt(design,i,s,0,false)
      try{
        files.push({name:'净尺寸预览/'+name+'.png',data:await makePNG(clean,s.dpi,designCredit(i))})
      }finally{clean.width=clean.height=1}
    }
    $('#progress').value=n+1
  }
  if(single){
    const mime=format==='pdf'?'application/pdf':'image/png'
    return {blob:new Blob([files[0].data],{type:mime}),name:'江岸印社-'+itemName(items[0])+'-'+status+'.'+format}
  }
  if(format!=='zip'){
    return {blob:await makeZip(files),name:stem+'-'+format.toUpperCase()+'.zip'}
  }
  const summary=[
    '江岸印社 · '+design.theme+' · '+status,
    '打样工单　共 '+items.length+' 件。PDF 已含出血与外侧裁切线标记。按 100% 原尺寸打印，以 TrimBox 为成品尺寸，沿裁切线加工。',
    '文件用途　将「印刷稿」内 PDF 交给印厂。净尺寸预览 PNG 不含出血。'+(includeMasters?'「独立图案」为 160 × 160 mm、300 PPI 的方形母稿，每幅图案按编号对应下列成品，不能直接替代带出血的 PDF。':''),
    '印刷设置　使用 100% 比例。TrimBox 为裁切框，BleedBox 为出血框。',
    '图案与来源　按文件编号前五位在素材来源.csv 中查询授权、提供者、原始链接、处理方式和文件指纹。',
    ...indices.map(i=>'JA-0'+(i+1)+'　'+design.ideas[i].title+' · '+openAssetFor(design,i).label+' · '+openAssetFor(design,i).license+(selectedMotifs(design,i).length?' · '+selectedMotifs(design,i).map(m=>m.label).join('、'):'')),
    ...(design.model?indices.map(i=>design.model+' · '+design.ideas[i].conceptTitle+'　'+design.ideas[i].description):[]),
    '成品规格　逐件实测数据见印前检查.csv。以下单位均为毫米。',
    ...[...new Set(items.map(item=>item.j))].map(j=>{const s=specs[j];return names[j]+(j===1?'正面印区':'')+'　净尺寸 '+dim(s)+' / 单边出血 '+s.bleed+' / 含出血 '+full(s)+' / 安全边距 '+s.safe}),
    '裁切　PDF 页面在出血外每边另留 5 mm 裁切标记区。按原尺寸输出，关闭适合页面和自动缩放。邮票齿边为装饰图形，无需实物打孔。',
    '建议材料　明信片可试 300–350 g/m² 哑面卡纸；帆布包试原色棉布正面印区，实际袋身和印区定位由供应商核对；方角矩形冰箱贴试覆膜磁性材料。',
    '预检　300 PPI 无损 RGB 打样 PDF，PNG 为不含出血的净尺寸图。已做实际像素与透明缺口校验、低清底图拦截。印厂如要求 CMYK、专色、特定输出色彩配置或刀模，应根据其规格处理。实际打样色差以实物为准。',
    '改编及权利依据　各素材的登记与处理方式详见来源表。',
    '素材　'+sourceState(items)+'。水墨取主体浓淡和轮廓，复古从另一原图分色改绘，场景款按第三张原图取景。'+(design.model?'使用云端构思 '+design.model:'使用 AI 辅助开发的本地排版工具。')+'内置素材为原创插画意象，AI 辅助创作、署名及权利依据登记于元数据和附件。来源表与字体、图像及矢量许可记录随包附上。',
    '印厂　'+shopState()+'　'+(shop||'采用标准数码打样参数，供应商设备与工艺待核对。'),
    '画面　明信片为正面稿。纸色边饰属于设计稿，按裁切线加工，勿沿主体图像边缘裁切。场景帆布包采用拱窗印花。印前检查表中的主体有效 PPI 以所用场景图像或版画图层的像素和排版尺寸计算，输出统一为 300 PPI。',
    '建筑　'+'实际选用的主体和矢量组件见来源表。内置地标图片均为示意插画，具体建筑原貌待核验。'
  ]
  files.push({name:'素材来源.csv',data:sourceCSV(items)},{name:'印前检查.csv',data:toCSV(ledger)},{name:'交付说明.txt',data:summary.join('\n')},
    {name:'授权凭证/'+manifest.font.licenseFile.split('/').pop(),data:fontLicenseText})
  const credits=indices.map(i=>'JA-0'+(i+1)+' '+designCredit(i)).join('\n\n')
  files.push({name:'授权凭证/素材署名与使用说明.txt',data:'素材来源和处理记录\n\n'+credits+'\n\n原创矢量图、AI 辅助创作披露、素材署名及权利依据见来源表。'})
  return {blob:await makeZip(files),name:stem+'.zip'}
}
function clearFile(){
  const link=$('#fileDownload')
  if(link.hasAttribute('href'))URL.revokeObjectURL(link.href)
  link.removeAttribute('href')
  $('#fileReady').hidden=true
  if(printFontReady)$('#reading').textContent=''
  $('#exportError').textContent=''
}
function exportOptions(){
  clearFile()
  const scope=$('#exportScope').value,format=$('#exportFormat').value
  $('#exportScope').querySelector('[value="all"]').textContent=format==='art'?'全部风格 · 3 幅':'全部三套 · 9 件'
  $('#exportScope').querySelector('[value="style"]').textContent=format==='art'?'当前风格 · 1 幅':'当前风格 · 3 件'
  const byProduct=['product','single'].includes(scope)
  for(const key of ['product','single'])$('#exportScope').querySelector('[value="'+key+'"]').disabled=format==='art'
  if(format==='art'&&byProduct){$('#exportScope').value=scope==='product'?'all':'style';return exportOptions()}
  $('#exportProductRow').hidden=!byProduct
  const product=Number($('#exportProduct').value)
  const range=scope==='all'?'三套风格 × 三种载体 · 9 件':scope==='product'?names[product]+' · 3 款':choice().title+' · '+(scope==='single'?names[product]:'3 件')
  if(format==='art'){
    $('#exportSummary').textContent=(scope==='all'?'三幅独立图案 · ZIP':choice().title+' · 独立图案 PNG')+' · 160 × 160 mm · 300 PPI'
    return
  }
  const type={zip:'300 PPI · 含出血及来源表',pdf:'300 PPI · 含出血与裁切线',png:'300 PPI · 净尺寸无出血',csv:'20 项来源字段'}[format]
  $('#exportSummary').textContent=range+' · '+type+(['pdf','png'].includes(format)&&scope!=='single'?' · ZIP 打包':'')
}
all('#exportScope,#exportProduct,#exportFormat').forEach(s=>s.onchange=exportOptions)
$('#exportProduct').onchange=()=>{
  showProduct(Number($('#exportProduct').value))
  exportOptions()
}
$('#theme').oninput=()=>{clearFile();renderProofs()}
$('#printSpecs').oninput=()=>{
  renderProofs()
  $('#specError').textContent=''
  for(const field of all('#printSpecs [aria-invalid]')){
    field.removeAttribute('aria-invalid')
    field.removeAttribute('aria-describedby')
  }
  clearFile()
}
$('#export').onclick=async()=>{
  clearFile()
  const report=e=>$('#exportError').textContent=e.message
  if(!printFontReady)return report(Error('正在加载素材，请稍候'))
  if($('#theme').value.trim()!==design.theme){
    $('#theme').focus()
    return report(Error('主题已修改，请先生成三套图案。'))
  }
  for(const [i,s] of readSpecs().entries()){
    const key=fields.find(key=>s[key]!==specs[i][key])
    if(!key)continue
    $('#printDetails').open=true
    $('#'+key+i).focus()
    return report(Error('印刷参数尚未保存，请先保存尺寸。'))
  }
  const scope=$('#exportScope').value,format=$('#exportFormat').value
  const index=Number($('#exportProduct').value)
  const items=allItems().filter(({i,j})=>scope==='all'||(scope==='product'?j===index:i===selected&&(scope==='style'||j===index)))
  const name=format==='art'?(scope==='all'?'三幅':choice().title):scope==='all'?'九件':scope==='product'?names[index]+'三款':choice().title+(scope==='single'?'-'+names[index]:'三件')
  await lock($('#export'),async()=>{
    try{
      const file=await buildExport(items,name,format)
      const link=$('#fileDownload')
      link.href=URL.createObjectURL(file.blob);link.download=file.name
      $('#fileName').textContent=file.name+' · '+(file.blob.size/1024/1024).toFixed(2)+' MB'
      $('#fileReady').hidden=false
      $('#reading').textContent=''
    }finally{
      $('#progress').hidden=true
      $('#reading').textContent=''
    }
  },report)
}
window.addEventListener('pagehide',event=>{
  if(!event.persisted){preview?.dispose();clearFile()}
})
window.addEventListener('pageshow',event=>{
  if(event.persisted&&!localDevice)location.reload()
})
printSettings()
function startupStatus(message){
  $('#modelState').textContent=$('#reading').textContent=$('#previewStatus').textContent=message
}
async function startPrintFont(){
  try{
    const faces=await document.fonts.load('bold 24px "'+typeface+'"','江岸老街印 WUHAN · CHINA')
    if(!faces.length||faces.some(face=>face.status!=='loaded'))throw Error('印刷字体加载失败')
    async function verifiedImage(asset){
      const response=await fetch(asset.localUrl)
      if(!response.ok)throw Error('原创素材文件无法载入')
      const blob=await response.blob()
      if(await fileDigest(await blob.arrayBuffer())!==asset.sha256)throw Error('原创素材指纹与登记值不符')
      const image=await decodeBlob(blob)
      if(image.naturalWidth!==asset.width||image.naturalHeight!==asset.height)throw Error('原创素材尺寸与登记值不符')
      // Credits are preserved as Unicode metadata and in a companion file.
      return {...asset,image,verified:true}
    }
    startupStatus('正在校验原创素材，预览就绪后可生成和导出。')
    // Bound peak decoded image memory and concurrent network requests on small devices.
    for(let i=0;i<manifest.openAssets.length;i+=4){
      defaultOpenAssets.push(...await Promise.all(manifest.openAssets.slice(i,i+4).map(verifiedImage)))
    }
    for(const {ids} of themeProfiles){
      const photos=ids.map(id=>defaultOpenAssets.find(a=>a.id===id))
      if(photos.some(p=>!p)||new Set(photos.map(p=>p.sha256)).size!==3)throw Error('主题的三张原创主体不全或重复')
    }
    startupStatus('正在准备 3D 预览，请稍候…')
    // Let the loading message paint before the synchronous first render.
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    design.openAssets=defaultOpenAssets
    $('#openStorage').hidden=!localDevice
    design.presetSelections=automaticTheme(design.theme)
    printFontReady=true
    updated()
    // renderPreview has installed either the 3D scene or the static fallback.
    for(const button of all('#export,#csv,#saveSpecs,#test,[data-theme]'))button.disabled=false
    updateGeneration()
  }catch(e){
    printFontReady=false
    startupStatus('加载失败，已停用生成和导出。请重新加载工作台。'+e.message)
    $('#picture').replaceChildren()
    const retry=document.createElement('button')
    retry.className='secondary'
    retry.textContent='重新加载工作台'
    retry.onclick=()=>location.reload()
    $('#picture').append(retry)
    console.warn(e.message)
  }
}
startPrintFont()
