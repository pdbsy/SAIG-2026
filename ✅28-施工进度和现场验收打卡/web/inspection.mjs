export const states = {
  done: '已完成', missing: '缺项', mismatch: '明显不符', review: '需复核', empty: '未打卡',
}
export const sources = {sample: '自绘样图', file: '本机选图', camera: '现场拍摄'}
export const WIDTH = 192, HEIGHT = 120
export const defaults = [
  {x: .06, y: .16, w: .4, h: .68, name: '左侧主牌'},
  {x: .54, y: .16, w: .4, h: .68, name: '右侧副牌'},
]

function luminance(data, offset) {
  return .299 * data[offset] + .587 * data[offset + 1] + .114 * data[offset + 2]
}

function sharpness(data) {
  let edges = 0, light = 0, squares = 0
  const stride = WIDTH * 4
  for (let y = 1; y < HEIGHT - 1; y++) {
    for (let x = 1; x < WIDTH - 1; x++) {
      const i = y * stride + x * 4, center = luminance(data, i)
      const laplace = 4 * center - luminance(data, i - 4) - luminance(data, i + 4)
        - luminance(data, i - stride) - luminance(data, i + stride)
      edges += laplace ** 2
      light += center
      squares += center ** 2
    }
  }
  const n = (WIDTH - 2) * (HEIGHT - 2)
  return {edge: edges / n, variance: squares / n - (light / n) ** 2}
}

function color([r, g, b]) {
  const high = Math.max(r, g, b), low = Math.min(r, g, b), diff = high - low
  if (diff < 32) return high < 77 ? '黑' : high > 202 ? '白' : '灰'
  let hue = high === r ? (g - b) / diff : high === g ? (b - r) / diff + 2 : (r - g) / diff + 4
  hue = (hue * 60 + 360) % 360
  if (hue < 16 || hue >= 342) return '红'
  if (hue < 40) return '橙'
  if (hue < 72) return '黄'
  if (hue < 161) return '绿'
  if (hue < 192) return '青'
  if (hue < 254) return '蓝'
  if (hue < 293) return '紫'
  return '粉'
}

// Work in normalized rectangles. Chroma excludes neutral wall/floor pixels.
function regionStats(data, region, other) {
  let n = 0, vivid = 0, light = 0, squares = 0, changed = 0
  const sum = [0, 0, 0], tones = new Map()
  for (let y = Math.floor(region.y * HEIGHT); y < Math.floor((region.y + region.h) * HEIGHT); y++) {
    for (let x = Math.floor(region.x * WIDTH); x < Math.floor((region.x + region.w) * WIDTH); x++) {
      const i = (y * WIDTH + x) * 4
      const hi = Math.max(data[i], data[i + 1], data[i + 2])
      const lo = Math.min(data[i], data[i + 1], data[i + 2])
      const bright = hi - lo > 48 && hi > 65
      if (bright) {
        vivid++
        const hue = color([data[i], data[i + 1], data[i + 2]])
        tones.set(hue, (tones.get(hue) || 0) + 1)
      }
      let distance = 0, peak = 0
      for (let k = 0; k < 3; k++) {
        sum[k] += data[i + k]
        const delta = Math.abs(data[i + k] - other[i + k])
        distance += delta
        peak = Math.max(peak, delta)
      }
      if (distance > 165 || peak > 85) changed++
      const gray = luminance(data, i)
      light += gray
      squares += gray ** 2
      n++
    }
  }
  const rgb = sum.map(v => v / n)
  return {
    rgb, vivid: vivid / n, changed: changed / n,
    tone: vivid > .25 * n ? [...tones].sort((a,b) => b[1] - a[1])[0][0] : color(rgb),
    spread: Math.sqrt(Math.max(0, squares / n - (light / n) ** 2)),
  }
}

function compareRegion(reference, capture, region, index) {
  const a = regionStats(reference, region, capture), b = regionStats(capture, region, reference)
  const delta = Math.hypot(...a.rgb.map((v, k) => v - b.rgb[k]))
  const {name} = region
  const lostColor = a.vivid > .28 && b.vivid < .2 * a.vivid && b.spread < 34
  const lostDetail = a.spread > 25 && b.spread < 8 && b.vivid < .08
  if ((lostColor || lostDetail) && a.changed > .24) {
    return {index, status: 'missing', note: name + '疑似缺失'}
  }
  if (a.changed > .28 && (delta > 75 || (a.changed > .5 && delta > 42)) && a.tone !== b.tone) {
    return {index, status: 'mismatch', expected:a.tone, observed:b.tone,
      note: name + '应为' + a.tone + '色，实为' + b.tone + '色'}
  }
  if (a.changed > .45 || delta > 88) {
    return {index, status: 'mismatch', note: name + '外观差异明显'}
  }
  if (a.changed > .22 || delta > 57) {
    return {index, status: 'review', note: name + '存在差异，请对齐复拍'}
  }
  return {index, status: 'done', note: name + '相符'}
}

export function inspect(reference, capture, regions, aspectRatio = 1) {
  const review = (quality,note) => ({status: 'review', quality, note, checks: []})
  if (aspectRatio < .74 || aspectRatio > 1.35) return review('framing','画幅差异过大，请按效果图方向重拍')
  const a = sharpness(reference), b = sharpness(capture)
  if (a.variance < 32) return review('reference','效果图细节不足，请更换参考图')
  if (b.variance < 32) return review('blank','画面近乎空白，请检查光线与取景')
  if (b.edge < Math.min(65, a.edge * .055)) return review('blur','画面模糊，请对焦后重拍')
  const checks = regions.map((box, index) => compareRegion(reference, capture, box, index))
  const issues = checks.filter(check => check.status !== 'done')
  if (issues.length && issues.length === checks.length && issues.every(c => c.status === 'missing')) {
    return review('unknown','未找到可对齐的标识，请核对点位后重拍')
  }
  const status = ['review', 'missing', 'mismatch'].find(key => issues.some(c => c.status === key)) || 'done'
  return {status, checks, note: issues.map(c => c.note).join('；') || '各检查区域与效果图相符'}
}

export function effective(point) {
  return point.history.find(row => row.status !== 'review') ?? point.history[0]
}

export function statusOf(point) {
  return effective(point)?.status ?? 'empty'
}

export function summary(points) {
  const counts = Object.fromEntries(Object.keys(states).map(key => [key, 0]))
  for (const p of points) counts[statusOf(p)]++
  counts.total = points.length
  counts.percent = points.length ? +(counts.done / points.length * 100).toFixed(1) : 0
  return counts
}

export function timeLabel(row) {
  if (!row) return '—'
  const d = new Date(row.at)
  const two = n => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' '
    + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds())
}

export function reportRows(project, demo) {
  return project.points.map(p => {
    const row = effective(p), last = p.history[0]
    return [demo ? '虚构演练' : '现场项目', project.name, p.code, p.name, states[statusOf(p)],
      row?.note || '等待打卡', timeLabel(row), sources[row?.source] || '—',
      row !== last ? timeLabel(last) + ' 需复核，沿用上次结果' : '—']
  })
}

export function toCSV(rows) {
  const quote = value => {
    const text = String(value)
    const safe = /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map(row => row.map(quote).join(',')).join('\r\n')
}

const toneIds = new Map([...'红橙黄绿青蓝紫粉黑白灰'].map((name,index) =>
  [name,'red orange yellow green cyan blue purple pink black white gray'.split(' ')[index]]))

// Only these codes go to the local text model. User-entered labels stay in this tab.
export function pointTopic(row) {
  if (!row) return 'point:empty'
  if (row.status === 'done') return 'point:done'
  if (['framing','reference','blank','blur','unknown'].includes(row.quality)) return 'point:' + row.quality
  if (row.checks?.length !== 2) return 'point:review'
  const topics = row.checks.map(c => {
    const from = toneIds.get(c.expected), to = toneIds.get(c.observed)
    if (c.status === 'mismatch' && from && to && from !== to) return 'color-' + from + '-' + to
    return ['done','missing','mismatch'].includes(c.status) ? c.status : 'review'
  })
  return 'point:' + topics.join(',')
}

export function briefTopic(points) {
  if (!points.length) return 'brief:none'
  const pending = new Set()
  for (const p of points) {
    const row = effective(p)
    pending.add(statusOf(p))
    for (const c of row?.checks ?? []) pending.add(c.status)
    if (p.history[0]?.status === 'review') pending.add('review')
  }
  const topics = ['missing','mismatch','review','empty'].filter(state => pending.has(state))
  return 'brief:' + (topics.join(',') || 'done')
}
