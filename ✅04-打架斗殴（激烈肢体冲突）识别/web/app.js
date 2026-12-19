'use strict'
const $ = (q) => document.querySelector(q),
  all = (q) => [...document.querySelectorAll(q)]
const el = $('#page'),
  esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    )
const titles = {
  10: '值班复核',
  '01': '客流预警',
  '02': '人车通行',
  '03': '倒地观察',
  '04': '肢体冲突',
  '05': '异常聚集',
  '06': '长刃物件',
  '07': '以图寻物',
  '08': '遮挡与包裹',
  '09': '描述寻物',
}
const hints = {
  10: '点选地图或记录，核对图片后再处置。',
  '01': '查看区域人数、双向过线和未来十分钟趋势。',
  '02': '分开统计人车通行，核对车辆禁行区与快速穿行。',
  '03': '连续静态图片中，疑似倒地姿态达到观察时长后提示。',
  '04': '联看同一位置前后各五张图片，人工区分打闹与冲突。',
  '05': '核对人数突增与持续聚集，可排除排队区、舞台及活动时段。',
  '06': '查看长刃外观候选及局部细节，不作法律定性。',
  '07': '仅检索物件外观，按静态图片时间排列候选点位。',
  '08': '仅观察持续全脸外物遮挡和超大包裹，默认关闭。',
  '09': '用中文描述物件的颜色、类别或形状，查看最相似的五张图片。',
}
const cameras = { C1: '西街口', C2: '榆园南', C3: '老市集', C4: '河岸桥' },
  coords = { C1: [18, 43], C2: [49, 31], C3: [41, 74], C4: [79, 53] }
let ordered = ['10', '01', '02', '05', '03', '04', '06', '08', '07', '09'],
  statuses = ['待复核', '已确认', '误报', '已处置']
const groups = { 10: '值班', '01': '通行与客流', '03': '现场提示', '07': '物件检索' }
const camOptions = () =>
  Object.entries(cameras)
    .map(([k, v]) => '<option value="' + k + '">' + k + ' ' + v + '</option>')
    .join('')
const bind = (sel, fn) => all(sel).forEach((b) => (b.onclick = () => fn(b)))
const pct = (x) => Math.round(x * 1000) / 10 + '%'
const tag = (s) => '<span class="state s' + statuses.indexOf(s) + '">' + esc(s) + '</span>'
const risk = (v) =>
  ['蓝', '黄', '橙', '红'].includes(v)
    ? '<span class="level grade' + ['蓝', '黄', '橙', '红'].indexOf(v) + '">' + v + '</span>'
    : esc(v)
const values = (arr) =>
  '<dl>' +
  arr.map(([k, v]) => '<div><dt>' + esc(k) + '</dt><dd>' + risk(v) + '</dd></div>').join('') +
  '</dl>'
const clock = (s) => s.substring(11, 19)
const localTime = (s) => s.replace('T', ' ')
let setup,
  active,
  day,
  daily,
  selected,
  cam = '',
  state = '',
  report = false,
  serial = 0
async function api(path, data, download = false) {
  const r = await fetch(
    '/api/' + path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Street-Notes': 'local' },
          body: JSON.stringify(data),
        }
      : {},
  )
  if (!r.ok) throw Error((await r.json()).error || '请求失败')
  return download ? r.blob() : r.json()
}
function flash(message = '') {
  $('#flash').textContent = message
  $('#flash').hidden = !message
  if (message) $('#flash').scrollIntoView({ block: 'nearest' })
}
function modal(title, html, ok, save) {
  const box = $('#modal')
  $('#issue').textContent = ''
  $('#dialogTitle').textContent = title
  $('#fields').innerHTML = html
  $('#ok').textContent = ok
  $('#close').onclick = () => box.close()
  $('#form').onsubmit = async (event) => {
    event.preventDefault()
    $('#ok').disabled = true
    try {
      await save()
      box.close()
    } catch (e) {
      $('#issue').textContent = e.message
    } finally {
      $('#ok').disabled = false
    }
  }
  box.showModal()
}
function enlarge(src, meta = '') {
  $('#enlarged').innerHTML = '<img src="' + esc(src) + '" alt="复核大图"><p>' + esc(meta) + '</p>'
  $('#dismiss').onclick = () => $('#zoom').close()
  $('#zoom').showModal()
}
function streetMap(selection, route = [], available = Object.keys(cameras)) {
  const points = route
    .map((r) => coords[r.camera])
    .map(([x, y]) => [x * 6.4, y * 3.4].join(','))
    .join(' ')
  const path = route.length
    ? '<svg viewBox="0 0 640 340" aria-hidden="true"><polyline points="' +
      points +
      '" fill="none" stroke="#156359" stroke-width="5" stroke-dasharray="8 5"/></svg>'
    : ''
  return (
    '<div class="map" aria-label="虚构点位平面图">' +
    path +
    Object.keys(cameras)
      .map((k) => {
        const [x, y] = coords[k],
          i = route.findIndex((r) => r.camera === k)
        return (
          '<button class="pin" aria-label="' +
          k +
          ' ' +
          cameras[k] +
          '" style="left:' +
          x +
          '%;top:' +
          y +
          '%" data-cam="' +
          k +
          '" aria-pressed="' +
          (k === selection) +
          '" ' +
          (available.includes(k) ? '' : 'disabled') +
          '><b>' +
          (i < 0 ? k : i + 1) +
          '</b><span>' +
          cameras[k] +
          '</span></button>'
        )
      })
      .join('') +
    '</div>'
  )
}
function chart(series, label, key = 'count') {
  if (!series?.length) return ''
  const vals = series.map((p) => p[key]),
    max = Math.max(1, ...vals),
    w = 500
  const dots = vals.map((v, i) => [12 + (i * (w - 24)) / Math.max(1, vals.length - 1), 88 - (v * 68) / max])
  return (
    '<figure><figcaption>' +
    esc(label) +
    ' · 峰值 ' +
    Math.max(...vals) +
    '</figcaption><svg class="plot" viewBox="0 0 500 104" role="img" aria-label="' +
    esc(vals.join('、')) +
    '"><path d="M0 88h500 M0 54h500 M0 20h500" stroke="currentColor" opacity=".2" stroke-dasharray="3 4"/><polyline points="' +
    dots.map((d) => d.join(',')).join(' ') +
    '" stroke="currentColor" stroke-width="2" fill="none"/>' +
    dots
      .map(
        ([x, y], i) =>
          '<circle cx="' +
          x +
          '" cy="' +
          y +
          '" r="3" fill="currentColor"/><text x="' +
          x +
          '" y="' +
          (y - 7) +
          '" text-anchor="middle" fill="currentColor" font-size="15">' +
          (dots.length < 15 || i % 8 === 0 ? vals[i] : '') +
          '</text>',
      )
      .join('') +
    '</svg><small>' +
    esc(
      series.map((p, i) => ('minute' in p ? '+' + p.minute + '分' : p.t + '秒') + ' ' + vals[i]).join('　'),
    ) +
    '</small></figure>'
  )
}
function askReview(e, action) {
  modal(
    action === '清除图片' ? '清除本机图片' : action + ' · ' + titles[e.task],
    '<p>' +
      esc(e.camera + ' ' + cameras[e.camera] + '　' + localTime(e.stamp)) +
      '</p>' +
      (action === '清除图片' ? '<p>此条留存图片会永久删除。文字与操作记录保留。</p>' : '') +
      '<label>值班班次<select id="actor"><option>甲班</option><option>乙班</option><option>丙班</option></select></label><label>复核依据与处置记录<input autocomplete="off" required minlength="2" maxlength="120" id="reason" placeholder="写明所见与处理，不填个人信息"></label>',
    action === '清除图片' ? '确认清除' : '保存记录',
    async () => {
      try {
        await api('change', {
          id: e.id,
          version: e.version,
          actor: $('#actor').value,
          action,
          reason: $('#reason').value,
        })
      } catch (error) {
        await refresh()
        throw error
      }
      state = ''
      await refresh()
    },
  )
}
function evidence(e) {
  const m = e.meta || {},
    labels = {
      engine: '模型',
      thresholds: '分级人数',
      capacity: '参考容量',
      dwell: '观察秒数',
      max_gap: '最大间隔',
      jump: '人数增量',
      window: '比较秒数',
      minGather: '聚集人数',
      start: '开始',
      end: '结束',
      quietStart: '豁免开始',
      quietEnd: '豁免结束',
      speed: '相对速度',
      minCrowd: '附近人数',
      borderReview: '边缘待核',
      clusterRadius: '聚集半径',
      sceneFirst: '全图初筛',
      real_photo: '实物照片检索',
      realScene: '实拍互动模型',
      photoFall: '实拍姿态复核',
      photoCover: '实拍遮挡复核',
      denseTiles: '密集切片',
    }
  const settings = Object.entries(m.settings || {})
    .filter(([k]) => k in labels)
    .map(([k, v]) => labels[k] + ' ' + (v === true ? '开' : v === false ? '关' : v))
    .join(' · ')
  const list = (m.boxes || [])
    .map((b, i) => '<p>' + esc(i + 1 + '　' + b[4]) + '　' + pct(b[5]) + '</p>')
    .join('')
  return (
    (m.score == null ? '' : '<small>物件相似度 ' + pct(m.score) + '</small>') +
    (m.reasons || []).map((s) => '<p>' + esc(s) + '</p>').join('') +
    (settings || list
      ? '<details><summary>分析设置与分数</summary><small>' +
        esc(settings) +
        '</small>' +
        list +
        '</details>'
      : '')
  )
}
function imagePanel(e) {
  const examples = { '03': 0, '04': 5, '06': 0, '08': 3 }
  let photo =
    e.origin === '模拟值班'
      ? e.task in examples && setup.tasks.includes(e.task)
        ? '/sample/' + e.task + '/' + examples[e.task]
        : '/scene/' + e.task
      : e.photos.length
        ? '/image/' + e.id + '/0'
        : ''
  const msg = photo
    ? '<button class="photo" data-zoom="' +
      photo +
      '"><img src="' +
      photo +
      '" alt="' +
      esc(titles[e.task]) +
      ' 现场示意"><span>' +
      esc(e.origin === '模拟值班' ? '模拟示意 · 非实拍' : e.origin) +
      '　' +
      clock(e.stamp) +
      '</span></button>'
    : '<p class="blank">这条记录的图片已清除</p>'
  const group =
    e.photos.length > 1
      ? '<div class="thumbs">' +
        e.photos
          .map(
            (p) =>
              '<button data-zoom="/image/' +
              e.id +
              '/' +
              p.slot +
              '"><img src="/image/' +
              e.id +
              '/' +
              p.slot +
              '" alt="">' +
              clock(p.stamp) +
              '</button>',
          )
          .join('') +
        '</div>'
      : ''
  return (
    '<div class="between"><h2>' +
    titles[e.task] +
    ' · ' +
    cameras[e.camera] +
    '</h2>' +
    tag(e.status) +
    '</div>' +
    msg +
    group +
    '<p>' +
    esc(e.note) +
    '</p>' +
    evidence(e) +
    chart(
      e.meta.series?.filter((r) => r.camera === e.camera),
      '区域人数',
    ) +
    '<div class="actions">' +
    statuses
      .slice(1)
      .map(
        (s, i) =>
          '<button data-action="' +
          s +
          '" ' +
          ((e.status === '待复核' && i < 2) || (e.status === '已确认' && i > 0) ? '' : 'disabled') +
          ' class="' +
          ((e.status === '已确认' ? i === 2 : i === 0) ? 'primary' : '') +
          '">' +
          ['确认', '误报', '已处置'][i] +
          '</button>',
      )
      .join('') +
    '</div>' +
    '<details id="history"><summary>复核记录 · ' +
    e.history.length +
    ' 笔</summary><small>编号 ' +
    e.id +
    '　样本 ' +
    localTime(e.stamp) +
    '</small>' +
    e.history
      .map(
        (h) =>
          '<p>' +
          esc(h.action + ' · ' + h.actor) +
          '<br><small>' +
          localTime(h.at) +
          '</small><br>' +
          esc(h.reason) +
          '</p>',
      )
      .join('') +
    (e.photos.length ? '<button data-action="清除图片">清除留存图片</button>' : '') +
    '</details>'
  )
}
function drawDuty() {
  const byState = daily.rows.filter((e) => !state || e.status === state)
  const entries = byState.filter((e) => !cam || cam === e.camera)
  const current = entries.find((e) => e.id === selected) || entries[0]
  selected = current?.id
  const head =
    '<div class="between bar"><div class="tabs"><button aria-pressed="' +
    !report +
    '" id="watch">提示列表</button><button aria-pressed="' +
    report +
    '" id="report">值班日报</button></div><div class="actions"><input id="day" aria-label="登记日" type="date" value="' +
    day +
    '"><button id="refresh">刷新</button></div></div>'
  if (report) {
    const rows = daily.rows
    el.innerHTML =
      head +
      '<h2>' +
      day +
      '　值班日报</h2><p>按本机登记日汇总 · 更新于 ' +
      esc(localTime(daily.at)) +
      '</p>' +
      values([['提示合计', rows.length], ...Object.entries(daily.counts)]) +
      '<p>模拟值班 ' +
      rows.filter((e) => e.origin === '模拟值班').length +
      ' 条　合成图推理 ' +
      rows.filter((e) => e.origin === '合成图推理').length +
      ' 条　本地授权图 ' +
      rows.filter((e) => e.origin === '本地授权图').length +
      ' 条</p>' +
      '<div class="actions"><a class="btn primary" href="/api/report.csv?day=' +
      day +
      '">导出日报 CSV</a><button id="print">打印日报</button></div><hr>' +
      '<h2>复核与处置明细</h2>' +
      rows
        .map(
          (e) =>
            '<section class="entry"><b>' +
            esc('编号 ' + e.id + '　' + e.camera + ' ' + titles[e.task] + ' · ' + e.origin) +
            '</b><p class="print-meta"><span>事件编号 ' + esc(String(e.id)) + '</span><span>样本时间 ' + esc(localTime(e.stamp)) + '</span><span>登记时间 ' + esc(clock(e.created)) + '</span></p>' +
            tag(e.status) +
            e.history
              .map(
                (h) =>
                  '<p>' +
                  esc(localTime(h.at) + '　' + h.actor + ' / ' + h.action + '　' + h.reason) +
                  '</p>',
              )
              .join('') +
            '</section>',
        )
        .join('')
    $('#print').onclick = () => window.print()
  } else {
    el.innerHTML =
      head +
      '<div class="split"><section><div class="between"><h2>点位分布</h2><button class="link" id="resetCam">' +
      (cam ? '查看全部点位' : '全部 4 个点位') +
      '</button></div>' +
      streetMap(
        current?.camera,
        [],
        byState.map((e) => e.camera),
      ) +
      '<small>虚构街区　·　' +
      (cam ? '仅显示 ' + cameras[cam] : '点选位置可筛选提示') +
      '</small>' +
      values(Object.entries(daily.counts)) +
      '</section><section id="focus">' +
      (current ? imagePanel(current) : '<p class="blank">当前筛选下没有提示</p>') +
      '</section></div>' +
      '<hr><div class="between"><h2>提示记录 <small>' +
      entries.length +
      ' 条</small></h2><select id="status" aria-label="按状态筛选"><option value="">全部状态</option>' +
      statuses.map((s) => '<option>' + s + '</option>').join('') +
      '</select></div>' +
      '<div class="gridrow labels"><span>登记时间</span><span>点位</span><span>提示类型</span><span>来源</span><span>状态</span></div>' +
      entries
        .map(
          (e) =>
            '<button class="gridrow" aria-pressed="' +
            (e.id === selected) +
            '" data-event="' +
            e.id +
            '"><time>' +
            clock(e.created) +
            '</time><span>' +
            e.camera +
            ' ' +
            cameras[e.camera] +
            '</span><span>' +
            e.task +
            ' ' +
            titles[e.task] +
            '</span><span>' +
            esc(e.origin) +
            '</span>' +
            tag(e.status) +
            '</button>',
        )
        .join('') +
      (entries.length ? '' : '<p>请更换日期、状态或点位。</p>')
    if (!daily.rows.length && daily.days.length) {
      const other = document.createElement('button')
      other.textContent = '查看最近登记日 ' + daily.days[0]
      other.onclick = () => {
        day = daily.days[0]
        state = cam = ''
        refresh()
      }
      el.append(other)
    }
    $('#status').value = state
    $('#status').onchange = (e) => {
      state = e.target.value
      cam = ''
      drawDuty()
    }
    $('#resetCam').onclick = () => {
      cam = ''
      drawDuty()
    }
    bind('[data-cam]', (b) => {
      cam = cam === b.dataset.cam ? '' : b.dataset.cam
      drawDuty()
    })
    bind('[data-action]', (b) => askReview(current, b.dataset.action))
    bind('[data-zoom]', (b) => enlarge(b.dataset.zoom, current.note))
    bind('[data-event]', (b) => {
      selected = Number(b.dataset.event)
      drawDuty()
      $('#focus').scrollIntoView({ block: 'nearest' })
    })
  }
  $('#day').onchange = (e) => {
    if (e.target.value) {
      day = e.target.value
      cam = state = ''
      refresh()
    }
  }
  $('#refresh').onclick = refresh
  $('#watch').onclick = () => {
    report = false
    drawDuty()
  }
  $('#report').onclick = () => {
    report = true
    refresh()
  }
}
async function refresh() {
  const ticket = ++serial
  try {
    const result = await api('day?day=' + day)
    if (ticket !== serial || active !== '10') return
    daily = result
    flash()
    drawDuty()
  } catch (e) {
    flash(e.message)
  }
}
function navigate() {
  let id = location.hash.slice(1)
  if (!ordered.includes(id)) id = setup.entry
  if (active === id) return
  active = id
  $('#menu').value = active
  all('nav a').forEach((a) => a.setAttribute('aria-current', a.hash === '#' + id ? 'page' : 'false'))
  document.title = titles[id] + ' · 街角手记'
  $('h1').textContent = titles[id]
  $('#subtitle').textContent = hints[id] + (id === '10' ? '' : setup.enhanced ? ' · 研究扩展已加载' : ' · 本地基础版')
  flash()
  el.innerHTML = ''
  window.scrollTo(0, 0)
  if (id === '10') refresh()
  else buildAnalysis(id)
}
window.addEventListener('DOMContentLoaded', async () => {
  try {
    setup = await api('setup')
    ordered = ordered.filter(k => k === '10' || setup.tasks.includes(k))
  } catch (error) {
    flash(error.message)
    return
  }
  $('nav').innerHTML = ordered
    .map(
      (k) =>
        (groups[k] ? '<small>' + groups[k] + '</small>' : '') +
        '<a href="#' +
        k +
        '"><span>' +
        k +
        '</span>' +
        titles[k] +
        '</a>',
    )
    .join('')
  $('#menu').innerHTML = ordered
    .map((k) => '<option value="' + k + '">' + k + ' ' + titles[k] + '</option>')
    .join('')
  $('#menu').onchange = (e) => (location.hash = e.target.value)
  try {
    day = setup.day
    navigate()
    window.onhashchange = navigate
  } catch (e) {
    flash(e.message)
  }
})
