'use strict'
const numberBox = (k, n, v, min = 1, step = 1) =>
  '<label>' +
  n +
  '<input type="number" name="' +
  k +
  '" min="' +
  min +
  '" step="' +
  step +
  '" value="' +
  v +
  '" required></label>'
const timeBox = (k, n, v = '') =>
  '<label>' + n + '<input type="time" name="' + k + '" value="' + v + '"></label>'
const fields = {
  '01':
    numberBox('t0', '黄级人数', 5) +
    numberBox('t1', '橙级人数', 10) +
    numberBox('t2', '红级人数', 20) +
    numberBox('capacity', '参考容量', 20),
  '02':
    numberBox('speed', '速度 / 对角线每秒', 0.055, 0.001, 0.001) +
    numberBox('minCrowd', '附近行人数', 2) +
    numberBox('crowdRadius', '近邻半径比例', 0.13, 0.01, 0.01),
  '03': numberBox('dwell', '观察时长 / 秒', 10) + numberBox('max_gap', '最大间隔 / 秒', 5),
  '05':
    numberBox('window', '比较窗口 / 秒', 20) +
    numberBox('jump', '增加人数', 4) +
    numberBox('minGather', '聚集人数', 4, 2) +
    numberBox('dwell', '滞留时间 / 秒', 30) +
    numberBox('clusterRadius', '聚集半径比例', 0.24, 0.01, 0.01) +
    numberBox('clusterMove', '中心移动容差', 0.07, 0.001, 0.001) +
    timeBox('quietStart', '活动开始') +
    timeBox('quietEnd', '活动结束'),
  '08':
    timeBox('start', '开始', '09:00') +
    timeBox('end', '结束', '17:00') +
    numberBox('dwell', '遮挡观察 / 秒', 10) +
    numberBox('max_gap', '最大间隔 / 秒', 5),
}
const zones = {
  '01': { polygon: '计数区', line: '进出线' },
  '02': { polygon: '步行区', forbidden: '禁行区', line: '进出线' },
  '05': { polygon: '观察区', white: '排队豁免区', stage: '表演豁免区' },
}
const colors = {
  polygon: '#12746b',
  line: '#db6835',
  forbidden: '#be4332',
  white: '#5868b1',
  stage: '#943c87',
}
async function convert(file) {
  if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 12e6)
    throw Error('请选择单张 12 MB 内的静态 JPEG 或 PNG')
  const bytes = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
  if (file.type === 'image/png' && new TextDecoder('latin1').decode(bytes).includes('acTL'))
    throw Error('不接受动画，请改用单张静态图')
  const bmp = await createImageBitmap(file)
  try {
    if (bmp.width * bmp.height > 12000000) throw Error('单张图片请控制在 1200 万像素内')
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)),
      canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * scale))
    canvas.height = Math.max(1, Math.round(bmp.height * scale))
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.91)
  } finally {
    bmp.close()
  }
}
function buildAnalysis(id) {
  const lookup = ['07', '09'].includes(id),
    zone = zones[id],
    storageKey = 'street.zone.v1.' + id
  let geometry = {},
    editing = '',
    points = [],
    frames = [],
    queryFile = '',
    result = null,
    source = 'demo',
    chosen,
    version = 0
  try {
    geometry = JSON.parse(localStorage.getItem(storageKey) || '{}')
  } catch {}
  const lengths = setup.lengths[id]
  const preset = lookup
    ? setup.gallery.map((r) => ({ ...r, url: '/gallery/' + r.file }))
    : Array.from({ length: lengths }, (_, i) => ({
        url: '/sample/' + id + '/' + i,
        id: 's' + i,
        camera: 'C1',
        stamp:
          setup.day + 'T12:00:' + String(i * ({ '03': 5, '05': 4, '08': 5 }[id] || 1)).padStart(2, '0'),
      }))
  const fileBox =
    '<details id="input"><summary>导入授权图片</summary><p>静态 JPEG 或 PNG，单批最多 80 张。按文件名自然顺序导入后，可逐张校正时间与点位。</p>' +
    '<label class="check"><input type="checkbox" id="consent">我确认有权使用图片，不含真实监控或身份信息。' +
    (lookup ? '仅检索物件。' : '') +
    '</label>' +
    '<div class="settings"><label>点位<select id="point">' +
    camOptions() +
    '</select></label><label>间隔 / 秒<input id="interval" type="number" min="1" max="86400" value="2"></label></div>' +
    '<label>首张本地时间<input id="begin" type="datetime-local" step="1" value="' +
    setup.day +
    'T12:00:00"></label>' +
    '<label>添加到当前批次<input type="file" multiple accept="image/jpeg,image/png" id="upload"></label>' +
    (id === '07'
      ? '<label>单独选择已裁剪的物件图<input id="queryPhoto" type="file" accept="image/jpeg,image/png"></label>'
      : '') +
    '<button type="button" id="reset">清空并恢复示例</button></details>'
  const searchBox = lookup
    ? (id === '09'
        ? '<label>示例图库<select id="collection"><option value="items">单件物品 · 64 张</option><option value="outfits">外套与背包 · 32 张</option></select></label>'
        : '') +
      '<label>参考物件<select id="example">' +
      setup.queries.map((q, i) => '<option value="' + i + '">' + esc(q.label) + '</option>').join('') +
      '</select></label>' +
      (id === '07'
        ? '<img id="queryPreview" alt="物件查询图">'
        : '<label>中文描述<input name="query" id="query" maxlength="120" required></label>') +
      '<details id="filters"><summary>时间与点位筛选</summary><label>点位<select id="filterCam"><option value="">全部点位</option>' +
      camOptions() +
      '</select></label>' +
      '<label>开始<input type="datetime-local" step="1" id="from"></label><label>结束<input type="datetime-local" step="1" id="to"></label></details>'
    : ''
  const tools = zone
    ? '<div class="actions zone"><select id="shape" aria-label="标记类型">' +
      Object.entries(zone)
        .map(([k, v]) => '<option value="' + k + '">' + v + '</option>')
        .join('') +
      '</select><button id="draw">绘制</button><button id="undo" hidden>撤销</button><button id="clearZone">清除</button></div><small id="drawHint"></small>'
    : ''
  el.innerHTML =
    '<div class="workspace"><section class="viewer"><div class="between"><h2 id="viewTitle">图片预览</h2><button class="link" id="zoomImage">查看大图</button></div>' +
    '<canvas id="picture" aria-label="静态图片和分析标记"></canvas>' +
    tools +
    '<div id="strip" class="thumbs"></div><div id="editFrame"></div><div id="detail"></div></section>' +
    '<div class="configure"><form id="settings"><div class="between"><h2>' +
    (lookup ? '物件检索' : '分析设置') +
    '</h2><small id="counter"></small></div>' +
    (id === '04'
      ? '<label class="check"><input type="checkbox" name="context" checked>快速初筛与姿态复核</label>'
      : '') +
    (id === '01'
      ? '<label class="check"><input type="checkbox" checked name="borderReview">边缘残缺目标单列待核</label>'
      : '') +
    (id === '08'
      ? '<label class="check"><input type="checkbox" name="enabled" id="enabled">仅本次开启提示</label>'
      : '') +
    searchBox +
    (id === '06'
      ? '<label>检测模式<select name="engine"><option value="fast">快速 · 局部复核</option><option value="fine">精细 · 开放词汇定位</option></select></label>'
      : '') +
    (zone
      ? '<label>检测模型<select name="engine"><option value="yolox">YOLOX-S</option><option value="rtdetr">RT-DETR R18</option><option value="dfine-person">D-FINE · 行人</option><option value="dfine-tiles">D-FINE · 密集切片（较慢）</option>' +
        (id === '01' ? '<option value="count-review">双模型复核 · 比较人数</option>' : '') +
        '</select></label>'
      : '') +
    (fields[id]
      ? '<details ' +
        (['03', '08'].includes(id) ? 'open' : '') +
        '><summary>' +
        (id === '05' ? '阈值与活动白名单' : id === '08' ? '指定时段与时长' : '阈值设置') +
        '</summary><div class="settings">' +
        fields[id] +
        '</div></details>'
      : '') +
    fileBox +
    '<button type="submit" class="primary run" id="run">' +
    (lookup ? '开始检索' : '开始分析') +
    '</button>' +
    '<p role="status" id="progress"></p><small>本机处理 · 未登记的结果缓存 15 分钟，最多 4 批。</small></form><div id="summary"></div></div></div><div id="results"></div>'
  const form = $('#settings'),
    canvas = $('#picture'),
    ctx = canvas.getContext('2d')
  const frame = (k) => frames.find((f) => f.id === k)
  const row = (k) => result?.rows.find((r) => r.id === k)
  function forget() {
    if (result) api('forget', { token: result.token }).catch(() => {})
    result = null
    $('#results').innerHTML = $('#summary').innerHTML = $('#detail').innerHTML = ''
    $('#progress').textContent = ''
  }
  function loadExample() {
    const q = ($('#collection')?.value === 'outfits' ? setup.outfitQueries : setup.queries)[
      $('#example').value
    ]
    queryFile = ''
    if (id === '07') $('#queryPreview').src = '/gallery/' + q.file
    else $('#query').value = q.query
  }
  function restore() {
    forget()
    const outfits = $('#collection')?.value === 'outfits'
    frames = outfits
      ? setup.outfits.map((f) => ({ ...f, url: '/outfits/' + f.file }))
      : preset.map((f) => ({ ...f }))
    source = 'demo'
    if (id === '09') {
      $('#collection').disabled = false
      $('#example').innerHTML = (outfits ? setup.outfitQueries : setup.queries)
        .map((q, i) => '<option value="' + i + '">' + esc(q.label) + '</option>')
        .join('')
    }
    if (lookup) loadExample()
    $('#consent').checked = false
    select(frames[0].id)
  }
  function paint() {
    const f = frame(chosen),
      seq = ++version
    if (!f) return
    const img = new Image()
    img.onload = () => {
      if (seq !== version || !canvas.isConnected) return
      canvas.classList.toggle('square', img.width <= img.height)
      const W = (canvas.width = img.width),
        H = (canvas.height = img.height),
        s = Math.max(1, W / 390)
      ctx.drawImage(img, 0, 0)
      const r = row(chosen)
      if ($('#heat')?.checked && r?.heatmap) {
        const heat = r.heatmap
        heat.forEach((line, y) =>
          line.forEach((count, x) => {
            if (!count) return
            const cx = ((x + 0.5) * W) / line.length,
              cy = ((y + 0.5) * H) / heat.length,
              radius = W / 8
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
            g.addColorStop(0, 'rgba(229,73,32,.92)')
            g.addColorStop(0.4, 'rgba(244,176,45,.55)')
            g.addColorStop(1, 'rgba(245,209,28,0)')
            ctx.fillStyle = g
            ctx.fillRect(cx - radius, cy - radius, 2 * radius, 2 * radius)
          }),
        )
      }
      const shapes = { ...geometry }
      if (zone?.line && !shapes.line)
        shapes.line = [
          [0.5, 0],
          [0.5, 1],
        ]
      if (editing) shapes[editing] = points
      for (const [key, ps] of Object.entries(shapes)) {
        if (!ps.length) continue
        ctx.lineWidth = 1.5 * s
        ctx.beginPath()
        ps.forEach(([x, y]) => ctx.lineTo(x * W, y * H))
        if (key !== 'line') {
          ctx.closePath()
          ctx.fillStyle = colors[key] + '25'
          ctx.fill()
        }
        ctx.strokeStyle = colors[key]
        ctx.stroke()
        ps.forEach(([x, y]) => {
          ctx.beginPath()
          ctx.arc(x * W, y * H, s * 2.5, 0, 2 * Math.PI)
          ctx.fillStyle = colors[key]
          ctx.fill()
        })
      }
      const compare = $('#reviewBoxes')?.checked && r?.reviewBoxes
      const marked = compare ? [...compare.primary, ...compare.secondary] : r?.boxes || []
      for (const [i, b] of marked.entries()) {
        const [a, t, c, d, , score] = b,
          x = a * W,
          y = t * H
        const second = compare && i >= compare.primary.length
        const label = compare
          ? second ? 'D ' + (i - compare.primary.length + 1) : 'R ' + (i + 1)
          : i + 1 + ' · ' + Math.round(score * 100) + '%'
        ctx.setLineDash(second ? [4 * s, 2 * s] : [])
        ctx.strokeStyle = ctx.fillStyle = compare ? (second ? '#7a3a94' : '#145b54') : b[4].startsWith('边缘')
          ? '#51538d'
          : r.alert
            ? '#ac481d'
            : '#145b54'
        ctx.lineWidth = s * 1.25
        ctx.strokeRect(x, y, (c - a) * W, (d - t) * H)
        ctx.font = 9 * s + 'px sans-serif'
        const y0 = Math.max(y, 13 * s),
          w = ctx.measureText(label).width + 4 * s
        ctx.fillRect(Math.min(x, W - w), y0 - 12 * s, w, 12 * s)
        ctx.fillStyle = 'white'
        ctx.fillText(label, Math.min(x, W - w) + 2 * s, y0 - 3 * s)
      }
    }
    img.onerror = () => {
      if (canvas.isConnected) flash('预览无法加载，请重新导入')
    }
    img.src = f.url
  }
  function select(key) {
    chosen = key
    const f = frame(key),
      r = row(key)
    $('#counter').textContent =
      (source === 'demo' ? '合成示例' : '本地授权') + ' · ' + frames.length + ' 张'
    $('#viewTitle').textContent = f.camera + ' ' + cameras[f.camera] + ' · ' + clock(f.stamp)
    $('#zoomImage').onclick = () => enlarge(canvas.toDataURL('image/jpeg', 0.95), localTime(f.stamp))
    const list = lookup && result ? result.rows.map((o) => frame(o.id)) : frames
    const strip = $('#strip'),
      scroll = strip.scrollLeft
    strip.innerHTML = list
      .map(
        (a, i) =>
          '<button data-id="' +
          a.id +
          '" aria-pressed="' +
          (key === a.id) +
          '"><img src="' +
          a.url +
          '" alt="第 ' +
          (i + 1) +
          ' 张" loading="lazy">' +
          (row(a.id)?.alert ? '提示 ' : lookup ? a.camera + ' ' : '') +
          (lookup && result ? pct(row(a.id).score) : clock(a.stamp)) +
          '</button>',
      )
      .join('')
    strip.scrollLeft = scroll
    const target = strip.querySelector('[aria-pressed=true]')
    if (
      target &&
      (target.offsetLeft < scroll || target.offsetLeft + target.offsetWidth > scroll + strip.clientWidth)
    )
      strip.scrollLeft = target.offsetLeft - strip.clientWidth / 3
    $('#editFrame').innerHTML =
      source === 'local'
        ? '<details><summary>校正当前图片时间与点位</summary><label>样本时间<input type="datetime-local" step="1" id="frameTime" value="' +
          f.stamp +
          '"></label><label>点位<select id="frameCam">' +
          camOptions() +
          '</select></label></details>'
        : ''
    if (source === 'local') {
      $('#frameCam').value = f.camera
      $('#frameTime').onchange = (e) => {
        if (e.target.value) {
          f.stamp = e.target.value.length === 16 ? e.target.value + ':00' : e.target.value
          forget()
          select(key)
        }
      }
      $('#frameCam').onchange = (e) => {
        f.camera = e.target.value
        forget()
        select(key)
      }
    }
    $('#detail').innerHTML = r
      ? '<p>' +
        (r.level ? risk(r.level) + '级　' : '') +
        esc(r.text) +
        '</p><small>' +
        esc(localTime(f.stamp)) +
        '　' +
        esc(cameras[f.camera]) +
        (r.score == null ? '' : ' · 相似度 ' + pct(r.score)) +
        '</small>' +
        (r.events || []).map((v) => '<p>' + esc(v.reason) + '</p>').join('') +
        '<div class="actions">' +
        (r.heatmap ? '<label class="check"><input type="checkbox" id="heat">人数热力</label>' : '') +
        (r.reviewBoxes
          ? '<label class="check"><input type="checkbox" id="reviewBoxes">只看差异框</label>'
          : '') +
        (r.alert || lookup ? '<button id="record">登记到值班台</button>' : '') +
        '</div>' +
        (r.reviewBoxes
          ? '<small>区内未配对 · R 实线为 RT-DETR ' + r.reviewBoxes.primary.length +
            ' 处，D 虚线为 D-FINE ' + r.reviewBoxes.secondary.length + ' 处。人数热力仍按主模型统计。</small>'
          : '') +
        (r.boxes?.length
          ? '<details ' +
            (id === '06' ? 'open' : '') +
            '><summary>定位与分数 · ' +
            r.boxes.length +
            ' 处</summary>' +
            r.boxes
              .map(
                (b, i) =>
                  '<button class="crop" data-crop="' +
                  i +
                  '">' +
                  (i + 1) +
                  '　' +
                  esc(b[4]) +
                  '　' +
                  pct(b[5]) +
                  '　放大</button>',
              )
              .join('') +
            '</details>'
          : '') +
        (r.evidence_before
          ? '<h2>前后证据</h2><div class="thumbs">' +
            [...r.evidence_before, key, ...r.evidence_after]
              .map(
                (k) =>
                  '<button data-id="' +
                  k +
                  '" aria-pressed="' +
                  (k === key) +
                  '"><img src="' +
                  frame(k).url +
                  '" alt="">' +
                  clock(frame(k).stamp) +
                  '</button>',
              )
              .join('') +
            '</div>'
          : '')
      : ''
    if ($('#heat')) $('#heat').onchange = paint
    if ($('#reviewBoxes')) $('#reviewBoxes').onchange = paint
    if ($('#record'))
      $('#record').onclick = () =>
        modal(
          '登记到值班台',
          '<p>在本机保存选中图片及分析记录。冲突提示还会保存已导入的前后各至多五张图片。可在复核记录中清除图片。</p>',
          '同意并登记',
          async () => {
            const obj = await api('record', { token: result.token, id: key, keep: true })
            selected = obj.id
            day = obj.day
            report = false
            state = cam = ''
            location.hash = '10'
          },
        )
    bind('[data-crop]', (b) => {
      const box = r.boxes[b.dataset.crop],
        img = new Image()
      img.onload = () => {
        const [a, t, c, d] = box,
          x = Math.max(0, a - 0.035),
          y = Math.max(0, t - 0.035),
          crop = document.createElement('canvas')
        crop.width = Math.max(1, (Math.min(1, c + 0.035) - x) * img.width)
        crop.height = Math.max(1, (Math.min(1, d + 0.035) - y) * img.height)
        crop.getContext('2d').drawImage(img, -x * img.width, -y * img.height)
        enlarge(crop.toDataURL(), box[4] + ' · ' + pct(box[5]))
      }
      img.src = f.url
    })
    bind('[data-id]', (b) => {
      select(b.dataset.id)
      if (!strip.contains(b) && !b.closest('#detail')) canvas.scrollIntoView({ block: 'nearest' })
    })
    all('[data-id]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === key)))
    all('[data-cam]').forEach((b) => b.setAttribute('aria-pressed', String(f.camera === b.dataset.cam)))
    paint()
  }
  function renderResults() {
    const r = result
    $('#summary').innerHTML =
      '<hr><h2>本次结果</h2><p>' +
      esc(r.summary) +
      '</p>' +
      values(r.metrics) +
      '<small>' +
      esc(r.source) +
      ' · 模型与规则共 ' +
      r.elapsed +
      ' 秒，平均 ' +
      (r.elapsed / r.frames.length).toFixed(2) +
      ' 秒 / 张</small>' +
      (lookup && r.rows.length ? '<button id="zip">导出候选图片 ZIP</button>' : '')
    if ($('#zip'))
      $('#zip').onclick = async () => {
        try {
          const blob = await api('download', { token: r.token }, true),
            link = document.createElement('a')
          link.href = URL.createObjectURL(blob)
          link.download = '物件候选.zip'
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 8000)
        } catch (e) {
          flash(e.message)
        }
      }
    const series = r.series || [],
      cams = [...new Set(series.map((p) => p.camera))]
    $('#results').innerHTML =
      '<hr>' +
      (r.route?.length
        ? '<h2>候选路线 · 按图片时间</h2><div class="route">' +
          streetMap(
            null,
            r.route,
            r.route.map((x) => x.camera),
          ) +
          '<div>' +
          r.route
            .map(
              (p, i) =>
                '<button class="routeRow" data-id="' +
                p.id +
                '">' +
                (i + 1) +
                '　' +
                p.camera +
                ' ' +
                cameras[p.camera] +
                '　' +
                localTime(p.stamp) +
                '</button>',
            )
            .join('') +
          '</div></div>'
        : '') +
      (series.length
        ? '<div class="charts">' +
          cams
            .map((c) =>
              chart(
                series.filter((p) => p.camera === c),
                c + (id === '02' ? ' 人车总数' : ' 区域人数'),
              ),
            )
            .join('') +
          chart(r.forecast, r.frames.at(-1).camera + ' 未来十分钟人数估计') +
          '</div>'
        : '') +
      '<h2>' +
      (lookup ? '候选图片' : '逐张结果') +
      '</h2>' +
      r.rows
        .map((o, i) => {
          const f = frame(o.id)
          return (
            '<button class="result" data-id="' +
            o.id +
            '"><time>' +
            f.camera +
            '　' +
            clock(f.stamp) +
            '</time><span>' +
            esc(o.text) +
            '</span><span>' +
            (lookup ? pct(o.score) : o.level ? risk(o.level) + '级' : o.alert ? '待复核' : '无提示') +
            '</span></button>'
          )
        })
        .join('') +
      '<details><summary>算法说明与使用限制</summary>' +
      r.notes.map((n) => '<p>' + esc(n) + '</p>').join('') +
      '</details>'
    bind('[data-cam]', (b) => select(r.route.find((p) => p.camera === b.dataset.cam).id))
    select((r.rows.find((o) => o.alert) || r.rows[0] || r.frames[0]).id)
  }
  if (lookup) $('#example').onchange = loadExample
  if (id === '09') $('#collection').onchange = restore
  if (id === '07')
    $('#queryPhoto').onchange = async (e) => {
      const f = e.target.files[0]
      if (!f) return
      try {
        queryFile = await convert(f)
        if (form.isConnected) $('#queryPreview').src = queryFile
      } catch (err) {
        flash(err.message)
      }
    }
  $('#upload').onchange = async (e) => {
    const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, 'zh', { numeric: true }))
    e.target.value = ''
    if (!files.length) return
    try {
      if (!$('#consent').checked) throw Error('请先勾选素材授权与隐私确认')
      const base = source === 'demo' ? 0 : frames.length,
        interval = Number($('#interval').value),
        start = Date.parse($('#begin').value + 'Z'),
        camera = $('#point').value
      if (
        base + files.length > 80 ||
        !Number.isFinite(start) ||
        !Number.isInteger(interval) ||
        interval < 1 ||
        interval > 86400
      )
        throw Error('请核对图片数量、开始时间和整数秒间隔')
      const additions = []
      $('#upload').disabled = true
      $('#reset').disabled = true
      $('#run').disabled = true
      for (const [i, file] of files.entries()) {
        const url = await convert(file)
        additions.push({
          url,
          id: 'u' + (base + i),
          camera,
          stamp: new Date(start + 1000 * interval * i).toISOString().slice(0, 19),
        })
      }
      if (!form.isConnected) return
      frames = (base ? frames : []).concat(additions)
      source = 'local'
      if (id === '09') $('#collection').disabled = true
      flash()
      select(additions[0].id)
    } catch (err) {
      flash(err.message)
    } finally {
      if (form.isConnected) {
        $('#upload').disabled = false
        $('#reset').disabled = false
        $('#run').disabled = false
      }
    }
  }
  $('#reset').onclick = () => {
    form.reset()
    restore()
  }
  form.oninput = () => {
    if (result) {
      forget()
      select(chosen)
    }
  }
  window.addEventListener(
    'hashchange',
    () => {
      if (result) api('forget', { token: result.token }).catch(() => {})
      frames = []
      queryFile = ''
      result = null
    },
    { once: true },
  )
  if (zone) {
    const hint = () => {
      $('#drawHint').textContent = editing
        ? '在图上点选' +
          (editing === 'line' ? '两个端点' : '至少三个顶点') +
          '，再点保存。已有 ' +
          points.length +
          ' 点。'
        : (Object.keys(geometry).length
            ? '已保存 ' +
              Object.keys(geometry)
                .map((k) => zone[k])
                .join('、') +
              '。'
            : '未绘制区域时统计整图。') +
          (id === '02' ? ' 禁行区默认沿用步行区。' : '') +
          (id !== '05' ? ' 沿线方向由右向左计入。' : '')
    }
    function finish() {
      editing = ''
      points = []
      $('#shape').disabled = false
      $('#draw').textContent = '绘制'
      $('#undo').hidden = true
      $('#clearZone').textContent = '清除'
      canvas.style.cursor = ''
      hint()
      paint()
    }
    function saveZones() {
      try {
        localStorage.setItem(storageKey, JSON.stringify(geometry))
      } catch {
        flash('浏览器拒绝存储，本次页面可用')
      }
      forget()
      finish()
      select(chosen)
    }
    $('#draw').onclick = () => {
      flash()
      if (!editing) {
        editing = $('#shape').value
        points = []
        $('#shape').disabled = true
        $('#draw').textContent = '保存'
        $('#undo').hidden = false
        $('#clearZone').textContent = '取消'
        canvas.style.cursor = 'crosshair'
        hint()
        paint()
      } else if (points.length < (editing === 'line' ? 2 : 3)) flash('请继续添加顶点')
      else {
        geometry[editing] = points
        saveZones()
      }
    }
    $('#undo').onclick = () => {
      points.pop()
      hint()
      paint()
    }
    $('#clearZone').onclick = () => {
      if (editing) finish()
      else {
        delete geometry[$('#shape').value]
        saveZones()
      }
    }
    canvas.onclick = (e) => {
      if (!editing || points.length >= (editing === 'line' ? 2 : 24)) return
      const b = canvas.getBoundingClientRect()
      points.push([(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height])
      hint()
      paint()
    }
    hint()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    flash()
    if (editing) return flash('请先保存或取消正在绘制的区域')
    if ((source === 'local' || queryFile) && !$('#consent').checked)
      return flash('请确认图片授权和隐私要求')
    const options = { ...geometry }
    for (const input of form.elements)
      if (input.name && input.value)
        options[input.name] =
          input.type === 'checkbox'
            ? input.checked
            : input.type === 'number'
              ? input.valueAsNumber
              : input.value
    if (id === '01') {
      options.thresholds = [options.t0, options.t1, options.t2]
      delete options.t0
      delete options.t1
      delete options.t2
    }
    if (options.engine === 'dfine-tiles') {
      options.engine = 'dfine-person'
      options.denseTiles = true
    }
    const body = { task: id, source, consent: $('#consent').checked, options }
    if (source === 'local')
      body.frames = frames.map((f) => ({ data: f.url, camera: f.camera, stamp: f.stamp }))
    if (id === '09') body.collection = $('#collection').value
    if (lookup)
      Object.assign(body, { camera: $('#filterCam').value, from: $('#from').value, to: $('#to').value })
    if (id === '07') body.queryImage = queryFile || setup.queries[$('#example').value].file
    if (JSON.stringify(body).length > 32 * 1024 * 1024) return flash('本批图片合计超过 32 MB，请分批导入')
    forget()
    select(chosen)
    const controls = all('.workspace button,.workspace input,.workspace select').filter((b) => !b.disabled)
    controls.forEach((b) => (b.disabled = true))
    $('#progress').textContent = '正在本机处理，首次加载模型可能需要一些时间…'
    try {
      const data = await api('run', body)
      if (!form.isConnected) {
        api('forget', { token: data.token }).catch(() => {})
        return
      }
      result = data
      renderResults()
      $('#progress').textContent =
        id === '08' && !options.enabled
          ? '未开启 · 本次未推理'
          : '已完成 · ' + data.frames.length + ' 张' + (id === '08' ? ' · 下次需重新开启' : '')
      if (innerWidth < 800) $('#summary').scrollIntoView({ block: 'nearest' })
    } catch (err) {
      if (form.isConnected) {
        flash(err.message)
        $('#progress').textContent = '处理未完成'
      }
    } finally {
      controls.forEach((b) => (b.disabled = false))
      if (id === '08' && form.isConnected) $('#enabled').checked = false
    }
  }
  restore()
}
