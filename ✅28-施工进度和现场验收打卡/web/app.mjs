import {states, sources, WIDTH, HEIGHT, defaults, inspect, statusOf, effective, summary, reportRows, timeLabel, toCSV, pointTopic, briefTopic} from './inspection.mjs'
import {demoPoints, illustration} from './art.mjs'
import {openStorage, loadProject, saveProject} from './storage.mjs'
import {ico} from './icons.mjs'

const $ = selector => document.querySelector(selector)
const popup = $('#popup')
const sameMachine = !document.documentElement.hasAttribute('data-hosted') && ['127.0.0.1','localhost'].includes(location.hostname)
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const samples = {done: '齐全', missing: '缺项', mismatch: '错色', review: '模糊'}
const art = new Map()
function drawing(point, variant = 'done') {
  const key = point.code + variant
  if (!art.has(key)) art.set(key, illustration(point.scene, variant))
  return art.get(key)
}
const reference = p => p.reference || drawing(p)
const photo = (p, row) => row.image || drawing(p, row.variant)
const initialSite = () => ({name: '我的施工现场', points: [], revision: 0, serial: 0})
let demo = true, project, selected, preview, page = 'points', filter = '', search = ''
let busy = false, persistent = true, noticeTimeout, stream
const current = () => project.points.find(p => p.code === selected)
const storageKey = () => demo ? 'demo' : 'site'
const panelName = () => demo ? '虚构演练' : '现场项目'
const pill = status => `<span class="pill ${status}"><i></i>${states[status]}</span>`
const btn = (action, label, icon, cls = '', attrs = '') =>
  `<button type="button" data-action="${action}" class="${cls}" ${attrs}>${icon ? ico(icon) : ''}${label}</button>`
const iconBtn = (action, label, icon, attrs = '') =>
  btn(action, '', icon, 'icon', `aria-label="${label}" title="${label}" ${attrs}`)
function notify(text) {
  const box = $('#notice')
  box.textContent = text
  box.hidden = false
  clearTimeout(noticeTimeout)
  noticeTimeout = setTimeout(() => { box.hidden = true }, 3200)
}

function modal(title, body, kind = '') {
  popup.className = kind
  popup.innerHTML = `<div class="dialogHead"><h2 id="dialog-title">${esc(title)}</h2>
    ${iconBtn('close','关闭','close')}</div><div class="dialogBody">${body}</div>`
  if (!popup.open) popup.showModal()
  popup.scrollTop = 0
}
function stopCamera() {
  stream?.getTracks().forEach(track => track.stop())
  stream = null
}
popup.addEventListener('close', () => {
  if (popup.open) return
  stopCamera()
  popup.replaceChildren()
})
popup.addEventListener('cancel', e => { if (busy) e.preventDefault() })

async function run(fn) {
  if (busy) return
  busy = true
  try { await fn() }
  catch (err) {
    const message = err instanceof DOMException ? '操作失败，请检查权限、图片格式或浏览器可用空间' : err.message
    if (popup.open) {
      let box = $('#dialogError')
      if (!box) {
        box = document.createElement('p')
        box.id = 'dialogError'
        box.setAttribute('role','alert')
        $('.dialogHead').after(box)
      }
      box.textContent = message
      popup.scrollTop = 0
    } else notify(message)
  } finally { busy = false }
}

async function pixels(src) {
  const img = new Image()
  img.src = src
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, WIDTH, HEIGHT)
  return {data: ctx.getImageData(0, 0, WIDTH, HEIGHT).data, ratio: img.naturalWidth / img.naturalHeight}
}

async function analyze(point, input) {
  const [ref, snap] = await Promise.all([pixels(reference(point)), pixels(photo(point, input))])
  return {...input, ...inspect(ref.data, snap.data, point.regions, snap.ratio / ref.ratio), at: Date.now()}
}

const hosted = document.documentElement.hasAttribute('data-hosted')
let role = 'local'
const reasons = {missing:'补齐物料',color:'核对颜色',blur:'重新对焦',angle:'调整机位'}
const decisionLabel = row => !row ? '未打卡' : !row.decision ? '待验收'
  : row.decision.kind === 'approve' ? '验收通过' : '退回 · ' + reasons[row.decision.reason]
const needsWork = p => p.history[0]?.decision?.kind !== 'approve'
const inspectionCache = new Map()

// The server holds only sample identifiers. Reconstruct comparisons locally for each device.
async function syncField(action) {
  const response = await fetch('/api/field', action ? {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(action), redirect:'error'
  } : {cache:'no-store'})
  const data = await response.json()
  if (response.status===409) {
    preview=null
    popup.close()
    render()
  }
  if (!response.ok) throw Error(data.error || '同步失败，请刷新重试')
  const points = demoPoints()
  for (const p of points) {
    const item = data.points[p.code]
    p.version = item.version
    for (const event of item.history) {
      const key = p.code + event.variant
      if (!inspectionCache.has(key)) inspectionCache.set(key, await analyze(p,{source:'sample',variant:event.variant}))
      p.history.push({...inspectionCache.get(key), ...event})
    }
  }
  project = {name:'江岸创意市集', points}
  role = data.role
  selected ||= 'A02'
  preview = null
  popup.close()
  render()
}

async function decide(kind, reason='') {
  const p = current(), row = p.history[0]
  if (!row || row.decision || preview || (kind === 'approve' && row.status !== 'done')) return
  if (hosted) {
    await syncField({code:p.code, version:p.version, operation:kind, value:reason})
  } else {
    const updated = {...row,decision:{kind,reason,actor:'本机操作',at:Date.now()}}
    await commit({...project, points:project.points.map(x=>x===p ? {...p,history:[updated,...p.history.slice(1)]} : x)})
    popup.close()
    render()
  }
  notify(p.code + ' · ' + decisionLabel(current().history[0]))
}

function reviewTools(row) {
  const canDecide = role !== 'worker' && row && !row.decision && !preview
  return '<div class="reviewTools"><span>' + (preview ? '预览不计入进度' : decisionLabel(row)) + '</span>' +
    (canDecide ? btn('return','退回重拍','','text') +
      (row.status==='done' ? btn('approve','验收通过','','secondary') : '') : '') +
    btn('next','下一待办 →','','text') + '</div>'
}

async function initialDemo() {
  const points = demoPoints()
  const now = Date.now()
  await Promise.all(points.map(async (p, i) => {
    if (p.initial === 'empty') return
    const row = await analyze(p, {source: 'sample', variant: p.initial})
    row.at = now - (12 + i * 6) * 60000
    p.history.push(row)
  }))
  return {name: '江岸创意市集', points, revision: 0}
}

async function switchProject(nextDemo) {
  const stored = await loadProject(nextDemo ? 'demo' : 'site')
  const next = stored || (nextDemo ? await initialDemo() : initialSite())
  demo = nextDemo
  project = next
  selected = demo ? 'A02' : project.points[0]?.code
  preview = null
  page = 'points'
  filter = search = ''
  render()
  try { localStorage.setItem('zhuji-mode', storageKey()) } catch { /* Session only. */ }
}

async function commit(next) {
  const saved = {...next, revision: project.revision + 1}
  await saveProject(storageKey(), saved, project.revision)
  project = saved
}

function hero() {
  const count = summary(project.points)
  return `<section class="hero">
    <div class="heroTitle"><h1>${esc(project.name)}</h1>
      ${demo ? '<span class="demoTag">虚构演练</span>' : iconBtn('rename','修改项目名称','edit')}
    </div>
    <div class="meter"><b>${count.percent}<small>%</small></b>
      <div class="track"><div>施工进度 <strong>${count.done} / ${count.total} 点位</strong></div>
        <progress max="100" value="${count.percent}" aria-label="完成进度"></progress></div></div>
    <div class="acceptance">人工验收 ${project.points.filter(p=>!needsWork(p)).length} / ${count.total} 通过 · 退回 ${project.points.filter(p=>p.history[0]?.decision?.kind==='return').length} 处</div>
    <div class="breakdown">${Object.entries(states).map(([id,label]) =>
      `<span class="${id}"><i></i>${label} <b>${count[id]}</b></span>`).join('')}</div>
  </section>`
}

function filtered() {
  return project.points.filter(p => (!filter || (filter === 'todo' ? needsWork(p) : filter === 'returned'
    ? p.history[0]?.decision?.kind === 'return' : statusOf(p) === filter))
    && [p.name,p.code,p.zone].join(' ').toLowerCase().includes(search.toLowerCase().trim()))
}

function controls() {
  return `<div class="filters"><label class="search">${ico('search',16)}<input type="search" data-filter="search" value="${esc(search)}" placeholder="搜索点位" aria-label="搜索点位"></label>
    <label class="filter"><select aria-label="按状态筛选" data-filter="status">
    <option value="">全部状态</option>
    <option value="todo" ${filter==='todo'?'selected':''}>待验收及整改</option>
    <option value="returned" ${filter==='returned'?'selected':''}>退回重拍</option>${Object.entries(states).map(([id,label]) =>
      `<option value="${id}" ${filter === id ? 'selected':''}>${label}</option>`).join('')}
    </select>${ico('down',14)}</label></div>`
}
function list() {
  return filtered().map(p => `<button data-action="select" data-code="${p.code}" class="point ${p.code === selected ? 'chosen':''}" aria-pressed="${p.code === selected}">
    <img src="${reference(p)}" alt=""><span class="pointText"><strong>${esc(p.name)}</strong>
    <small>${p.code} · ${esc(p.zone)}</small></span>${pill(statusOf(p))}</button>`).join('')
    || `<div class="zero">无匹配点位${btn('clear-filter','清除筛选','','text')}</div>`
}
function sidebar() {
  return `<aside class="card"><div class="asideTitle"><h2>点位清单 <small>${project.points.length}</small></h2>
    ${demo ? (hosted ? btn('sync','同步进度','reset','text') : btn('reset','重置演练','reset','text')) : btn('add','新增点位','plus','text accent')}</div>
    ${controls()}<div class="pointList">${list()}</div></aside>`
}
function marked(p, row, isRef) {
  if (!row && !isRef) return `<div class="placeholder">${ico('camera',32)}等待拍照或选图</div>`
  const img = isRef ? reference(p) : photo(p, row)
  const label = isRef ? '效果图' : row.source === 'sample' ? '打卡图 · 演练' : '打卡图'
  return `<button class="scene" data-action="zoom" data-ref="${isRef}" aria-label="放大${label}">
    <img alt="${label}" src="${img}"><span class="sceneLabel">${label}</span>
    <span class="maximize">${ico('zoom',15)}</span></button>`
}
function overlay(el, regions, checks, showAll = false) {
  if (!el) return
  for (const [index, r] of regions.entries()) {
    const status = checks?.find(c => c.index === index)?.status
    if (!showAll && (!status || status === 'done')) continue
    const box = document.createElement('span')
    box.className = 'region ' + (showAll ? 'area' : status)
    Object.assign(box.style, {left: r.x*100+'%', top: r.y*100+'%', width: r.w*100+'%', height: r.h*100+'%'})
    box.innerHTML = showAll ? `<b>${index + 1}</b>` : ico(status, 19)
    el.append(box)
  }
}
function comparison(p, row) {
  return `<div class="compare">${marked(p,row,true)}${marked(p,row,false)}</div>`
}
function result(p, row) {
  const state = row?.status || 'empty'
  const last = effective(p)
  const keep = state === 'review' && last && last.status !== 'review'
  const description = keep ? '进度表沿用上次有效结果「' + states[last.status] + '」'
    : !row ? '保持正面取景，让两处标识与效果图对齐'
    : row.checks.map(c => p.regions[c.index].name + ' · ' + (c.status === 'done' ? '相符' : states[c.status])).join('　') || '请检查光线、画幅与清晰度'
  return `<div class="verdict ${state}">
    ${ico(state,23)}<div><strong>${esc(row?.note || '等待首次打卡')}</strong><small>${esc(description)}</small></div>
    <span>${row ? '本机比对' : '本机处理'}</span></div>`
}
let apiEnabled = false
const originals = demoPoints()
const sampleRow = row => row?.source === 'sample' && !row.image && Object.hasOwn(samples,row.variant)
const samplePoint = p => p && !p.reference && originals[p.scene]?.code === p.code && p.history.every(sampleRow)
function canUseApi(isBrief, row = preview) {
  if (!sameMachine || !demo) return false
  if (isBrief) return project.points.length > 0 && project.points.every(samplePoint)
  return samplePoint(current()) && (!row || sampleRow(row))
}
function reviewSource(isBrief, row = preview) {
  if (!sameMachine) return null
  return canUseApi(isBrief,row) ? 'cloud' : 'local'
}
function modelTools(isBrief) {
  const source = reviewSource(isBrief)
  if (!source || (!isBrief && preview && source === 'cloud')) return ''
  const kind = isBrief ? 'brief' : 'point'
  const verb = isBrief ? '生成智能通报' : '复核建议'
  const cloud = source === 'cloud'
  const notice = cloud ? (apiEnabled ? '仅发送虚构样图的预设检查类别，点击后消耗额度' : '比赛 API 未配置，请配置后重试') : '实际项目仅使用本机模型，照片与自填内容不外发'
  return btn(source+'-'+kind,(cloud ? '比赛模型' : '本机模型')+verb,cloud ? 'cloud' : 'local','text modelBtn','aria-describedby="modelScope"') +
    '<small id="modelScope">'+notice+'</small>'
}
function savedAdvice(row) {
  if (!row?.modelReview || !['cloud','local'].includes(row.modelReview.source)) return ''
  const advice = row.modelReview
  return `<div class="localFacts"><strong>${advice.source === 'cloud' ? '比赛 API' : '本机模型'}复核建议 · ${esc(advice.model)} · 待人工核对</strong><p>${esc(advice.message)}</p></div>`
}
function workbench(p) {
  const row = preview || p.history[0]
  return `<article class="card work">
    <div class="workTitle"><span class="code">${p.code}</span><h2>${esc(p.name)}</h2>
      ${preview ? '<span class="draft">预览</span>' : pill(row?.status || 'empty')}
      ${btn('history','<span>记录</span>','history','text', 'aria-label="打卡记录"')}
      ${demo ? '' : iconBtn('delete','删除点位','trash')}</div>
    ${comparison(p,row)}
    ${result(p,row)}
    ${savedAdvice(row)}
    <div class="details">
      <span>${ico('shield',15)}${row ? esc(sources[row.source]) + ' · ' + (preview ? '待确认' : timeLabel(row).slice(5,16)) : hosted ? '等待演练打卡' : '仅本机可见'}</span>
      <div class="detailTools">
        ${modelTools(false)}
        ${btn('guide','比对说明','help','text')}</div></div>
    ${reviewTools(row)}
    ${demo && role!=='reviewer' ? `<div class="samples"><strong>演练样图</strong>${Object.entries(samples).map(([id,name]) =>
      btn('sample',name,'',preview?.variant === id ? 'pressed':'',`data-variant="${id}"`)).join('')}</div>` : ''}
    <div class="actions">${preview ?
      btn('cancel-preview','取消预览','','secondary') + btn('submit',canUseApi(false) ? '模型复核并确认打卡' : '登记本机比对','check','primary')
      : hosted ? '<small>' + (role==='worker' ? '选择上方虚构样图，再确认打卡。' : '负责人复核 · 仅显示虚构样图') + '</small>' : btn('pick','选图打卡','image','secondary') + btn('camera','拍照打卡','camera','primary')}
    </div>
    </article>`
}
function emptySite() {
  return `<section class="card emptySite">${ico('pin',38)}<h2>添加第一个施工点位</h2>
    <p>选择本机效果图，框选两处要检查的区域。<br>拍照后自动比对并更新进度表。</p>
    ${btn('add','新增点位','plus','primary')}</section>`
}
function pointsView() {
  const p = current()
  if (!p) return emptySite()
  return `<div class="layout">${sidebar()}
    <div class="mobilePicker">${btn('picker',`点位清单 · ${project.points.length}${ico('down',14)}`,'list','secondary')}
    ${demo ? (hosted ? btn('sync','同步进度','reset','text') : btn('reset','重置演练','reset','text')) : btn('add','新增点位','plus','text accent')}</div>
    <div class="quick" aria-label="快速选点">${project.points.map(item =>
      btn('select','<i></i>' + item.code,'',statusOf(item),
        `data-code="${item.code}" title="${esc(item.name)}" aria-pressed="${item === p}"`)).join('')}</div>
    ${workbench(p)}</div>`
}

function progressRows() {
  return reportRows(project,demo).map((r,i)=>{
    const last = project.points[i].history[0]
    const advice = last?.modelReview
    return [...r, decisionLabel(last), last?.decision?.actor || '—', timeLabel(last?.decision),
      advice ? `${advice.source === 'cloud' ? '比赛 API' : '本机模型'} · ${advice.model} · ${advice.message}` : '本机比对记录 · 尚无模型复核']
  })
}
function reportBody() {
  const rows = progressRows()
  const visible = new Set(filtered().map(p => p.code))
  return rows.filter(r => visible.has(r[2])).map(r =>
    `<tr><td><button class="text" data-action="select" data-code="${r[2]}"><span class="code">${r[2]}</span>${esc(r[3])}</button></td>
    <td>${pill(Object.keys(states).find(id => states[id] === r[4]))}<small>${esc(r[9])}</small></td>
    <td>${esc(r[5])}<small>${esc(r[12])}</small>${r[8] === '—' ? '' : `<small>最新打卡需复核，沿用上次结果</small>`}</td>
    <td>${r[6].slice(5,16) || '—'}</td><td>${r[7]}</td></tr>`).join('')
    || '<tr><td colspan="5" class="zero">暂无匹配点位</td></tr>'
}
function report() {
  return `<section class="card report">
    <div class="reportHead"><h2>负责人进度表</h2><span class="help">无图 · 按最新有效记录汇总</span>
      <div class="tools">${btn('copy','复制进度清单','copy','secondary')}${btn('download','下载 CSV','download','primary')}</div></div>
    <div class="reportFilters">${controls()}${hosted ? btn('sync','同步进度','reset','text') : ''}${btn('print','打印全表','','text')}<span>复制与下载均包含全部点位</span></div>
    <table><thead><tr><th>施工点位</th><th>进度状态</th><th>比对结果</th><th>记录时间</th><th>来源</th></tr></thead>
    <tbody>${reportBody()}</tbody></table>
    <div class="cloudLine">
      ${modelTools(true)}
      ${demo && !hosted ? btn('cloud','固定通报示例','cloud','text') + '<span>仅使用固定虚构文字</span>' : ''}
    </div>
    </section>`
}

function render() {
  $('#nav').innerHTML = [['points','点位打卡'],['report','进度表']].map(([id,label]) =>
    btn(id,label,id,page === id ? 'active' : '', page === id ? 'aria-current="page"' : '')).join('')
  $('#modes').innerHTML = [['demo','演练'],['site','现场项目']].map(([id,label]) =>
    btn(id,label,'',storageKey() === id ? 'active':'',`aria-pressed="${storageKey() === id}"`)).join('')
  $('#privacy').innerHTML = ico('shield',16) + '<span>' + (persistent ? '照片仅存本机' : '临时会话') + '</span>'
  if (hosted) {
    $('#modes').textContent = role==='worker' ? '打卡员' : '负责人'
    $('#privacy').textContent = '仅同步演练记录'
    $('#settings').hidden = true
  }
  $('#settings').innerHTML = ico('settings',20)
  const main = $('#main')
  main.setAttribute('aria-busy','false')
  main.innerHTML = (persistent ? '' : '<p class="warning">浏览器存储不可用，关闭页面将丢失记录，请及时导出进度表。</p>')
    + hero() + (page === 'report' ? report() : pointsView())
  if (page === 'points' && current()) {
    overlay($('.work [data-ref="false"]'),current().regions,(preview || current().history[0])?.checks)
    $('.pointList')?.scrollTo(0, Math.max(0, ($('.chosen')?.offsetTop || 0) - 180))
    const strip = $('.quick')
    const chosen = $('.quick [aria-pressed="true"]')
    if (strip && chosen) strip.scrollLeft = chosen.offsetLeft - strip.clientWidth / 2
  }
}

async function submit(row) {
  const p = current()
  if (hosted) {
    await syncField({code:p.code,version:p.version,operation:'checkin',value:row.variant})
    notify(p.code+' 已同步，等待负责人验收')
    return
  }
  if (canUseApi(false,row)) {
    const button = $('[data-action=submit]')
    if (button) {button.disabled = true; button.textContent = '模型复核中…'}
    try { row = {...row,modelReview:await requestAdvice('cloud',pointTopic(row),p)} }
    catch (error) {render(); throw error}
  }
  const updated = {...p, history: [{...row, at: Date.now()}, ...p.history]}
  await commit({...project, points: project.points.map(other => other === p ? updated : other)})
  preview = null
  filter = search = ''
  popup.close()
  render()
  notify(row.status === 'review' ? '已记为需复核，请重新拍摄' : p.code + ' 打卡成功 · ' + states[row.status])
}

function resize(source, width, height) {
  if (Math.min(width,height) < 96) throw Error('图片过小，请选择短边至少 96 像素的图片')
  if (Math.max(width,height) > 4 * Math.min(width,height)) throw Error('请使用长宽比在 1:4 至 4:1 之间的图片')
  const ratio = Math.min(1, 1200 / Math.max(width,height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(source,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/jpeg',.9)
}
async function readPhoto(file) {
  if (!file || !/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 24 * 1024 * 1024)
    throw Error('请选择 24 MB 内的 JPG、PNG 或 WebP 图片')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return resize(image,image.naturalWidth,image.naturalHeight)
  } finally { URL.revokeObjectURL(url) }
}
for (const field of [$('#file'),$('#capture')]) {
  field.onchange = () => run(async () => {
    const file = field.files[0]
    field.value = ''
    if (!file) return
    const image = await readPhoto(file)
    await submit(await analyze(current(), {source: field.id === 'file' ? 'file':'camera', image}))
  })
}

async function camera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    $('#capture').click()
    return
  }
  const p = current()
  modal('拍照打卡 · ' + p.name, `<div class="cameraFrame"><video id="live" muted autoplay playsinline></video>
    <img src="${reference(p)}" alt="效果图"></div><p>请对齐效果图，保持相同角度与画幅。</p>
    <div class="dialogActions">${btn('native','系统相机','camera','secondary')}
    ${btn('snap','拍照并打卡','camera','primary','disabled')}</div>`,'wide')
  const video = $('#live')
  try {
    const opened = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}, width:{ideal:1600}}, audio:false})
    if (!popup.open || video !== $('#live')) {
      opened.getTracks().forEach(track => track.stop())
      return
    }
    stream = opened
    video.srcObject = stream
    video.onloadeddata = () => {
      if (video === $('#live')) $('[data-action="snap"]').disabled = false
    }
  } catch {
    if (!popup.open || video !== $('#live')) return
    stopCamera()
    modal('选择打卡方式', `<p>浏览器相机不可用，请尝试系统相机或选择本机图片。选定后自动打卡。</p>
      <div class="dialogActions">${btn('pick','选图打卡','image','secondary')}${btn('native','系统相机','camera','primary')}</div>`)
  }
}
function history() {
  const p = current()
  const entries = p.history.map((row,i) => `<div class="entry">
      <img alt="" src="${photo(p,row)}">
      <div>${pill(row.status)} ${effective(p) === row ? '计入进度' : ''}
      <p>${esc(row.note)} · ${decisionLabel(row)}</p>${savedAdvice(row)}
      ${row.decision ? '<small>'+esc(row.decision.actor)+' · '+timeLabel(row.decision)+'</small>' : ''}
      <small>${esc(row.actor || '')} ${timeLabel(row)} · ${sources[row.source]}</small></div>
      ${iconBtn('history-zoom','查看对照','zoom',`data-index="${i}"`)}</div>`).join('')
  modal(p.code + ' · 打卡记录', (entries || '<p>此点位还没有打卡记录。</p>') +
    (entries && !hosted && !p.history[0].decision ? btn('undo','撤销最近一次打卡','reset','secondary') : ''))
}

function zoom(row, ref) {
  const p = current()
  modal(p.name + (ref ? ' · 效果图' : ' · ' + sources[row.source]),
    `<div class="largePhoto"><img alt="放大查看" src="${ref ? reference(p) : photo(p,row)}"></div>
    <p>${ref ? '检查区域　' + p.regions.map((r,i) => (i+1) + ' ' + esc(r.name)).join('　') : esc(row.note)}</p>`, 'wide')
  overlay($('.largePhoto'),p.regions,row?.checks,ref)
}

function settings() {
  modal('项目设置', `<p class="settingsIntro">${esc(project.name)} · ${panelName()}</p>
    <p>照片和效果图只用于项目内部，保存在此设备的当前浏览器。更换设备、端口或浏览器后记录独立。无图进度表可由负责人在项目内传阅。</p>
    <div class="settingRows">${btn('guide','打卡与比对说明','help','text')}
    ${demo ? btn('reset','重置演练数据','reset','text danger') :
      btn('rename','修改项目名称','edit','text') + btn('reset','清除现场项目与全部图片','trash','text danger')}</div>`)
}
function guide() {
  if (hosted) return modal('演练打卡与验收', '<p>打卡员选点、选择虚构样图、确认打卡。负责人点击「同步进度」，对照两图，退回重拍或确认齐全记录。每次补交都需重新验收。</p><p>仅同步预置样图代号、岗位操作和时间，图像由浏览器绘制。施工进度按最近有效比对计算，人工验收只看最新一次。每点保留最近 50 条及最近有效比对。</p>')
  modal('打卡与比对说明', `<h3>选点 → 拍照或选图 → 自动打卡</h3>
    <p>在相同机位正面取景，对齐效果图的左右标识。点开效果图可看检查区域。选定文件或按下「拍照并打卡」后自动记入记录，可在「记录」中撤销。</p>
    <p>演练样图由程序原创绘制，点击齐全、缺项、错色或模糊可预览，再按「确认打卡」。</p>
    <h3>哪些结果会更新进度？</h3><p>浏览器按区域比较颜色、细节与变化面积。已完成、缺项、明显不符均取最近一次有效记录。需复核只留痕，若无有效记录则单列需复核。完成率按已完成点位数除以清单总数计算。</p>
    <p>适合正面、色块分明的标识。光线、遮挡、取景偏移会影响结果，文字、微小缺陷和结构安全需人工复核。照片仅在本机处理。</p>`)
}
function ask(title, note, accept, action) {
  modal(title, `<p>${esc(note)}</p><div class="dialogActions">${btn('close','取消','','secondary')}${btn(action,accept,'','primary destructive')}</div>`)
}

function createPoint() {
  const regions = defaults.map(r => ({...r}))
  let image, active = 0
  modal('新增点位', `<form id="newPoint">
    <label>点位名称<input required maxlength="24" name="title" placeholder="例如 北门签到处"></label>
    <label>所属区域<input required maxlength="16" name="zone" placeholder="例如 入口区"></label>
    <label class="span">本机效果图<input type="file" id="refFile" required accept="image/jpeg,image/png,image/webp"></label>
    <div class="span" id="regionEditor" hidden><p>选择区域编号后，在图上拖动画框。两处分别框住醒目标识，尽量避开背景。</p>
    <div id="areaTabs">${btn('area','1 号区域','','pressed','data-index="0"')}${btn('area','2 号区域','','','data-index="1"')}</div>
    <div id="editor"><img alt="检查区域" draggable="false"></div></div>
    ${regions.map((r,i) => `<label>区域 ${i+1} 名称<input required maxlength="12" name="box${i}" value="${r.name}"></label>`).join('')}
    <div class="dialogActions span">${btn('close','取消','','secondary')}<button type="submit" class="primary">保存点位</button></div></form>`)
  const editor = $('#editor')
  function paint() {
    editor.querySelectorAll('.region').forEach(el => el.remove())
    overlay(editor,regions,null,true)
    editor.querySelectorAll('.region')[active].classList.add('editing')
  }
  $('#refFile').onchange = e => run(async () => {
    image = null
    $('#regionEditor').hidden = true
    const file = e.target.files[0]
    if (!file) return
    image = await readPhoto(file)
    $('#editor img').src = image
    $('#regionEditor').hidden = false
    $('#dialogError')?.remove()
    paint()
  })
  $('#areaTabs').onclick = e => {
    const tab = e.target.closest('button')
    if (!tab) return
    active = +tab.dataset.index
    for (const el of $('#areaTabs').children) el.classList.toggle('pressed', el === tab)
    paint()
  }
  let start
  const coords = event => {
    const rect = editor.getBoundingClientRect()
    const clamp = x => Math.min(1, Math.max(0,x))
    return [clamp((event.clientX-rect.left)/rect.width),clamp((event.clientY-rect.top)/rect.height)]
  }
  editor.onpointerdown = event => {
    start = coords(event)
    editor.setPointerCapture(event.pointerId)
  }
  editor.onpointermove = event => {
    if (!start) return
    const [x,y] = coords(event), w = Math.abs(x-start[0]), h = Math.abs(y-start[1])
    if (w < .05 || h < .05) return
    Object.assign(regions[active], {x:Math.min(start[0],x),y:Math.min(start[1],y),w,h})
    paint()
  }
  editor.onpointerup = editor.onpointercancel = () => { start = null }
  $('#newPoint').onsubmit = e => {
    e.preventDefault()
    run(async () => {
      const data = new FormData(e.target)
      const name = data.get('title').trim(), zone = data.get('zone').trim()
      regions.forEach((r,i) => { r.name = data.get('box'+i).trim() })
      if (!image || !name || !zone || regions.some(r => !r.name)) throw Error('请填写名称并选择有效的效果图')
      const serial = project.serial + 1
      const code = 'P' + String(serial).padStart(2,'0')
      const p = {code, name, zone, regions, reference:image, history:[]}
      await commit({...project, serial, points:[...project.points,p]})
      popup.close()
      navigate(code)
    })
  }
}

function rename() {
  modal('修改项目名称', `<form id="rename"><label>项目名称<input name="name" value="${esc(project.name)}" required maxlength="30"></label>
    <div class="dialogActions"><button class="primary">保存名称</button></div></form>`)
  $('#rename').onsubmit = e => {
    e.preventDefault()
    run(async () => {
      const name = new FormData(e.target).get('name').trim()
      if (!name) throw Error('请填写项目名称')
      await commit({...project,name})
      popup.close()
      render()
    })
  }
}

function download() {
  const rows = [['项目类型','项目名称','编号','点位','状态','比对结果','记录时间','来源','复核备注','人工验收','验收账号','验收时间','最新模型复核建议'],...progressRows()]
  const url = URL.createObjectURL(new Blob([toCSV(rows)], {type:'text/csv;charset=utf-8'}))
  const link = document.createElement('a')
  link.download = panelName() + '-施工进度.csv'
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),3000)
}
function reportText() {
  const count = summary(project.points)
  const labels = Object.entries(states).map(([id,label]) => label + ' ' + count[id]).join('，')
  const lines = progressRows().map(r => `${r[2]} ${r[3]}｜${r[9]} · ${r[4]} · ${r[5]}${r[8] !== '—' ? '（最新需复核）':''}｜${r[12]}`)
  const text = [`【${panelName()}】${project.name} · 施工进度 ${count.done}/${count.total}（${count.percent}%）`, labels,...lines].join('\n')
  return text
}
async function copy(text = reportText()) {
  try {
    await navigator.clipboard.writeText(text)
    if (popup.open) {
      const button = $('#copyAdvice')
      if (button) button.textContent = '已复制'
    } else notify('无图通报已复制')
  } catch {
    modal('复制无图通报', '<p>请长按或使用系统快捷键复制。</p><textarea readonly rows="9"></textarea>')
    $('textarea').value = text
    $('textarea').select()
  }
}

async function readConfig() {
  try {
    const response = await fetch('./api/config',{redirect:'error',signal:AbortSignal.timeout(3000)})
    if (!response.ok) throw Error()
    return await response.json()
  } catch { return {enabled:false} }
}
async function cloud() {
  modal('云端通报示例', '<p>正在查看服务状态…</p>')
  const config = await readConfig()
  if (!popup.open) return
  modal('云端通报示例', `<p>此功能仅使用服务端预置的虚构文字。照片、项目名称和当前进度均留在本机。</p>
    <blockquote>${esc(config.fixture || '虚构演练·松林书展共三处。北门完成，书摊缺右侧指引牌，舞台主牌应蓝实红。')}</blockquote>
    <div id="brief" role="status">${config.enabled ? '来源 · 比赛云端 ' + esc(config.model) + '，点击后将使用额度。' :
      '当前为离线演练，比赛 API 未启用。配置服务端授权后重新启动即可。'}</div>
    ${config.enabled ? btn('generate','生成虚构通报','cloud','primary') : ''}`)
}
async function generate(button) {
  button.disabled = true
  const result = $('#brief')
  result.textContent = '正在生成…'
  try {
    const response = await fetch('./api/demo-brief', {method:'POST', headers:{'X-Demo-Action':'fixed-brief'},
      redirect:'error', signal:AbortSignal.timeout(22000)})
    const data = await response.json()
    if (!response.ok || !data.text) throw Error()
    result.textContent = '比赛云端响应 · ' + data.model + ' · 虚构演练\n' + data.text
  } catch { result.textContent = '本次未获得云端通报，请稍后重试。' }
  finally { button.disabled = false }
}

function navigate(code) {
  selected = code
  page = 'points'
  filter = search = ''
  preview = null
  popup.close()
  render()
}
function updateFilter() {
  const menu = $('#popup .pointList')
  if (menu) menu.innerHTML = list()
  else if (page === 'report') $('tbody').innerHTML = reportBody()
  else $('aside .pointList').innerHTML = list()
}
// Keep overlay coordinates attached to the complete photo, including portrait shots.
document.addEventListener('load', event => {
  const image = event.target
  if (!(image instanceof HTMLImageElement)) return
  const container = image.parentElement
  if (!container?.matches('.scene,.largePhoto,#editor')) return
  const ratio = image.naturalWidth / image.naturalHeight
  if (ratio < 1.25) {
    const height = container.matches('.scene') ? 350 : 560
    container.style.maxWidth = Math.round(height * ratio) + 'px'
  } else container.style.maxWidth = ''
}, true)
document.addEventListener('input', e => {
  if (e.target.dataset.filter === 'search') {
    search = e.target.value
    updateFilter()
  }
  if (e.target.dataset.filter === 'status') {
    filter = e.target.value
    updateFilter()
  }
})
const actions = {
  sync: async () => {
    if (preview) return notify('当前为未提交的预览，请先确认打卡或取消预览')
    await syncField()
    notify('已同步最新进度')
  },
  next: () => {
    const i = project.points.indexOf(current())
    const ordered = [...project.points.slice(i+1), ...project.points.slice(0,i)]
    const next = ordered.find(p=>needsWork(p) && (role==='worker' ? !p.history.length || p.history[0].decision || p.history[0].status!=='done' :
      role==='reviewer' ? p.history.length && !p.history[0].decision : true))
    if (next) navigate(next.code)
    else notify('没有其他待办点位')
  },
  return: () => modal('选择退回原因', '<div class="settingRows">'+Object.entries(reasons)
    .map(([id,label])=>btn('reason',label,'','secondary','data-id="'+id+'"')).join('')+'</div>'),
  reason: ({id}) => decide('return',id),
  approve: () => ask('确认验收 '+selected+'？','请先人工核对标识、文字和安装位置。再次打卡将重新进入待验收。','确认通过','accept'),
  accept: () => decide('approve'),
  print: () => window.print(),
  close: () => popup.close(),
  settings, guide, rename, history, add: createPoint, download, copy: () => copy(), cloud,
  demo: () => !demo && switchProject(true),
  site: () => demo && switchProject(false),
  select: ({code}) => navigate(code),
  'clear-filter': () => {
    filter = search = ''
    document.querySelectorAll('[data-filter]').forEach(element => { element.value = '' })
    updateFilter()
  },
  reset: () => ask(demo ? '重置演练？' : '清除现场项目？',
    demo ? '删除演练打卡与图片，恢复六个虚构点位的初始状态。现场项目独立保存。' : '此浏览器中的现场点位、效果图、照片和全部打卡记录将被永久清除。',
    demo ? '重置演练' : '确认清除', 'confirm-reset'),
  'confirm-reset': async () => {
    await commit(demo ? await initialDemo() : initialSite())
    navigate(demo ? 'A02' : undefined)
    notify(demo ? '演练已重置' : '已清除现场项目')
  },
  delete: () => ask('删除点位？',current().name + ' 的效果图、照片和打卡记录会一并删除。','确认删除','confirm-delete'),
  'confirm-delete': async () => {
    const points = project.points.filter(p => p.code !== selected)
    await commit({...project,points})
    navigate(points[0]?.code)
  },
  undo: () => ask('撤销最近一次打卡？','将删除该次图片和记录，并重新计算进度。','确认撤销','confirm-undo'),
  'confirm-undo': async () => {
    const points = project.points.map(p => p === current() ? {...p,history:p.history.slice(1)} : p)
    await commit({...project,points})
    navigate(selected)
  },
  picker: () => {
    modal('选择点位', `<div class="mobileList">${controls()}<div class="pointList">${list()}</div></div>`)
  },
  zoom: ({ref}) => zoom(preview || current().history[0],ref === 'true'),
  'history-zoom': ({index}) => {
    const p = current(), row = p.history[index]
    modal('打卡对照 · ' + p.code, comparison(p,row) + result(p,row) + btn('history','返回记录','history','text'), 'wide')
    overlay($('#popup [data-ref="false"]'),p.regions,row.checks)
  },
  sample: async ({variant}) => {
    preview = await analyze(current(),{source:'sample',variant})
    render()
  },
  submit: () => submit(preview),
  'cancel-preview': () => { preview = null; render() },
  pick: () => { popup.close(); $('#file').click() },
  native: () => { popup.close(); $('#capture').click() },
  snap: async () => {
    const video = $('#live')
    const image = resize(video,video.videoWidth,video.videoHeight)
    stopCamera()
    popup.close()
    await submit(await analyze(current(), {image,source:'camera'}))
  },
}
document.addEventListener('click', e => {
  const button = e.target.closest('button[data-action]')
  if (!button || busy) return
  const {action} = button.dataset
  if (action === 'camera') { camera(); return }
  if (['local-point','local-brief','cloud-point','cloud-brief'].includes(action)) {
    modelAdvice(action.endsWith('-brief'),action.startsWith('cloud-') ? 'cloud' : 'local')
    return
  }
  if (action === 'generate') { generate(button); return }
  if (['report','points'].includes(action)) {
    page = action
    filter = search = ''
    preview = null
    render()
    return
  }
  if (actions[action]) run(() => actions[action](button.dataset))
})

window.addEventListener('beforeprint',()=>{
  if (!project) return
  const paper=document.createElement('section')
  paper.id='paper'
  paper.innerHTML='<h1>'+esc(project.name)+' · '+panelName()+'</h1><p>施工进度 '+summary(project.points).percent+'% · 人工验收与图像比对分列</p><table><thead><tr><th>编号 / 点位</th><th>进度</th><th>比对结果</th><th>人工验收</th></tr></thead><tbody>'+
    progressRows().map(r=>'<tr>'+[r[2]+' '+r[3],r[4],r[5]+' · '+r[6]+(r[8]==='—'?'':' · '+r[8])+' · '+r[12],r[9]+' '+r[10]+' '+r[11]].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
  document.body.append(paper)
})
window.addEventListener('afterprint',()=>$('#paper')?.remove())

run(async () => {
  if (hosted) {
    try {await syncField()} catch {
      $('#main').setAttribute('aria-busy','false')
      $('#main').innerHTML='<p role="alert">无法读取演练进度，请检查连接。</p>'+btn('sync','重新同步','reset','secondary')
    }
    return
  }
  if (sameMachine) apiEnabled = (await readConfig())?.enabled === true
  try { await openStorage() } catch { persistent = false }
  let useDemo = true
  try { useDemo = localStorage.getItem('zhuji-mode') !== 'site' } catch { /* Private browser. */ }
  await switchProject(useDemo)
})


async function requestAdvice(source,topic,point,signal=AbortSignal.timeout(50000)) {
  const cloud = source === 'cloud'
  const headers = {'X-SAIG-Topics':topic}
  if (cloud) headers['X-Demo-Action'] = 'sample-review'
  try {
    const response = await fetch(cloud ? './api/cloud-review' : './api/local-review', {
      method:'POST',redirect:'error',headers,signal})
    const data = await response.json()
    if (!response.ok || data.source !== source || typeof data.model !== 'string' ||
        typeof data.message !== 'string' || !data.message.trim()) throw Error()
    const message = point ? data.message.replace(/甲区|乙区/g,
      area => '「' + point.regions[area === '甲区' ? 0 : 1].name + '」') : data.message
    return {source,model:data.model,message,elapsedMs:data.elapsedMs}
  } catch {
    throw Error(cloud ? '未取得比赛模型复核。请检查服务端授权、额度与网络后重试，预览仍保留。' :
      '未取得本机模型建议。请检查本机推理程序与权重后重试。')
  }
}
async function modelAdvice(isBrief,source) {
  if (reviewSource(isBrief) !== source) return
  const provider = source === 'cloud' ? '比赛 API' : '本机模型'
  const point = current()
  const row = preview || point?.history[0]
  const topic = isBrief ? briefTopic(project.points) : pointTopic(row)
  const count = summary(project.points)
  const heading = isBrief ? project.name + ' · 负责人通报' : point.code + ' · ' + point.name
  const facts = isBrief
    ? `完成 ${count.done}/${count.total}（${count.percent}%） · 缺项 ${count.missing} · 明显不符 ${count.mismatch} · 需复核 ${count.review} · 未打卡 ${count.empty}`
    : row?.note || '等待首次打卡'
  const context = isBrief ? '全部点位' : preview ? '图片预览' : '当前点位'
  const report = isBrief ? reportText() : [heading,facts].join('\n')
  modal(provider + (isBrief ? '通报' : '复核'), `
    <div class="localHeading">${esc(heading)}</div>
    <p class="localFacts">${panelName()} · ${context}<br>${esc(facts)}</p>
    <div class="advicePanel"><div>${ico(source === 'cloud' ? 'cloud' : 'local')}<b id="modelLabel">正在请求${provider}</b></div>
      <p role="status" id="adviceText">正在生成${isBrief ? '工作安排' : '复核建议'}…</p></div>
    <p class="privacyNote">仅发送预设检查类别给${provider}。照片与自填内容留在浏览器，建议由负责人复核，进度以清单为准。</p>
    <div class="dialogActions">
      ${btn('close','关闭','','secondary')}
      <button type="button" class="primary" id="copyAdvice" hidden>${ico('copy')}复制${isBrief?'完整通报':'复核建议'}</button>
    </div>`)
  const output = $('#adviceText'), label = $('#modelLabel'), copyButton = $('#copyAdvice')
  const controller = new AbortController()
  popup.addEventListener('close', () => controller.abort(), {once:true})
  const timeout = setTimeout(() => controller.abort(), 50000)
  try {
    const advice = await requestAdvice(source,topic,isBrief ? null : point,controller.signal)
    label.textContent = provider + ' · ' + advice.model
    output.textContent = advice.message
    copyButton.hidden = false
    copyButton.onclick = () => copy(report + '\n' + provider + '建议 · 待复核\n' + advice.message)
  } catch (error) {
    label.textContent = provider + '未完成'
    output.textContent = error.message
  } finally { clearTimeout(timeout) }
}
