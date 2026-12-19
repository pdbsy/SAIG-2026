(() => {
  'use strict'

  const $ = selector => document.querySelector(selector)
  const taskIdPattern = /^0[1-9]$/
  const samplePattern = /^\/sample\/0[1-9]\/\d+$/
  let state = null
  let selected = '10'
  let submitting = false
  let refreshing = false
  const reviewed = new Set()

  const node = (tag, content = '', className = '') => {
    const el = document.createElement(tag)
    if (content !== '') el.textContent = String(content)
    if (className) el.className = className
    return el
  }
  const tasks = () => state?.tasks || []
  const taskFor = id => tasks().find(task => task.id === id)
  const resultFor = id => state?.results?.[id]
  const attempts = () => Number.isInteger(state?.attempts) ? state.attempts : 0
  const limit = () => Number.isInteger(state?.limit) ? state.limit : 0
  const measured = result => result?.state === '已实测' &&
    Array.isArray(result.score) && Number.isFinite(result.score[0]) &&
    Number.isFinite(result.score[1]) && result.score[1] > 0 &&
    result.score[0] >= 0 && result.score[0] <= result.score[1]
  const resultState = result => result ? String(result.state || '结果状态未知') : '尚未调用'
  const scoreText = result => measured(result) ? `${result.score[0]} / ${result.score[1]}` : '—'
  const timeText = result => Number.isFinite(result?.seconds) && result.seconds >= 0 ?
    `${result.seconds.toFixed(2)} 秒` : '—'
  const pendingTasks = () => tasks().filter(task => !Object.hasOwn(state.results, task.id))
  const blocked = () => !state || submitting || refreshing || state.busy || attempts() >= limit()
  const safeSampleURL = value => {
    if (typeof value !== 'string' || !samplePattern.test(value)) return null
    return value
  }

  function announce(message, kind = 'info') {
    const flash = $('#flash')
    flash.hidden = !message
    flash.textContent = message || ''
    flash.dataset.kind = kind
    flash.setAttribute('role', kind === 'error' ? 'alert' : 'status')
  }

  function validate(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks) ||
        !raw.results || typeof raw.results !== 'object' || Array.isArray(raw.results) ||
        typeof raw.nonce !== 'string' || !raw.nonce ||
        !Number.isInteger(raw.attempts) || !Number.isInteger(raw.limit) ||
        raw.attempts < 0 || raw.limit < 0) {
      throw Error('测评状态不完整，请刷新重试。')
    }
    const ids = new Set()
    for (const task of raw.tasks) {
      if (!task || !taskIdPattern.test(task.id) || ids.has(task.id) ||
          typeof task.name !== 'string' || typeof task.prompt !== 'string' ||
          !Array.isArray(task.images) || !task.images.every(safeSampleURL)) {
        throw Error('服务端提供的固定题单格式无效。')
      }
      ids.add(task.id)
    }
    return raw
  }

  function updateState(raw) {
    const next = validate(raw)
    for (const id of reviewed) {
      const old = resultFor(id)
      const newer = next.results[id]
      if (!measured(newer) || JSON.stringify(old) !== JSON.stringify(newer)) reviewed.delete(id)
    }
    if (!state && next.tasks.length === 1) selected = next.tasks[0].id
    state = next
    if (selected !== '10' && !taskFor(selected)) selected = '10'
    render()
  }

  async function getState() {
    const response = await fetch('/api/state', { method: 'GET', cache: 'no-store', credentials: 'same-origin' })
    if (!response.ok) throw Error('无法加载本次 API 测评状态。')
    updateState(await response.json())
  }

  async function postTask(id) {
    if (!taskIdPattern.test(id) || !taskFor(id) || !state?.nonce) throw Error('题单无效，请刷新状态。')
    const response = await fetch('/api/run', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Street-Web': state.nonce },
      body: JSON.stringify({ task: id }),
    })
    let payload
    try {
      payload = await response.json()
    } catch {
      throw Error(`执行失败（HTTP ${response.status}），请查看或刷新状态。`)
    }
    if (!response.ok) {
      throw Error(typeof payload?.error === 'string' ? payload.error : `执行失败（HTTP ${response.status}）`)
    }
    updateState(payload)
    return resultFor(id)
  }

  function select(id) {
    if (id !== '10' && !taskFor(id)) return
    selected = id
    announce('')
    render()
    $('#main').scrollTop = 0
    window.scrollTo(0, 0)
    $('#main').focus({ preventScroll: true })
  }

  function navigation() {
    const nav = $('#task-list')
    const picker = $('#task-picker')
    nav.replaceChildren()
    picker.replaceChildren()
    for (const task of [...tasks(), { id: '10', name: '本次结果汇总' }]) {
      const entry = node('button')
      entry.type = 'button'
      entry.dataset.task = task.id
      entry.setAttribute('aria-label', `${task.id} ${task.name}`)
      if (selected === task.id) entry.setAttribute('aria-current', 'page')
      entry.append(node('span', task.id, 'nav-number'), node('span', task.name, 'nav-name'))
      if (task.id !== '10') {
        const result = resultFor(task.id)
        if (result) entry.append(node('span', measured(result) ? '已测' : '失败', 'nav-status'))
      }
      entry.addEventListener('click', () => select(task.id))
      nav.append(entry)

      const option = node('option', `${task.id} · ${task.name}`)
      option.value = task.id
      picker.append(option)
    }
    picker.value = selected
  }

  function setReview(id, checked) {
    if (!measured(resultFor(id))) return
    checked ? reviewed.add(id) : reviewed.delete(id)
    const restore = document.activeElement?.dataset.reviewTask === id
    renderSummary()
    if (restore) $(`[data-review-task="${id}"]`)?.focus({ preventScroll: true })
    renderPrint()
    if (selected === id) $('#review-task').checked = checked
  }

  function summaryRow(task, printing = false) {
    const result = resultFor(task.id)
    const row = node('tr')
    const title = node('td')
    if (printing) title.textContent = `${task.id} ${task.name}`
    else {
      const link = node('button', `${task.id} ${task.name}`, 'link-button')
      link.type = 'button'
      link.dataset.openTask = task.id
      link.addEventListener('click', () => select(task.id))
      title.append(link)
    }
    row.append(title, node('td', resultState(result)))
    const score = node('td', scoreText(result), 'summary-score')
    if (!measured(result)) score.classList.add('failed-score')
    else if (result.score[2]) score.append(node('div', result.score[2], 'muted'))
    row.append(score, node('td', timeText(result), 'summary-time'))
    const review = node('td')
    if (printing) review.textContent = measured(result) ? (reviewed.has(task.id) ? '已复核' : '待复核') : '—'
    else if (measured(result)) {
      const label = node('label', '', 'check')
      const checkbox = node('input')
      checkbox.type = 'checkbox'
      checkbox.dataset.reviewTask = task.id
      checkbox.checked = reviewed.has(task.id)
      checkbox.setAttribute('aria-label', `人工复核 ${task.id} ${task.name}`)
      checkbox.addEventListener('change', () => setReview(task.id, checkbox.checked))
      label.append(checkbox, node('span', reviewed.has(task.id) ? '已复核' : '待复核'))
      review.append(label)
    } else review.textContent = '—'
    row.append(review)
    const labels = ['题目', '状态', '实际成绩', '耗时', '人工复核']
    Array.from(row.cells).forEach((cell, i) => { cell.dataset.label = labels[i] })
    return row
  }

  function renderSummary() {
    $('.batch').hidden = tasks().length <= 1
    const rows = $('#summary-body')
    rows.replaceChildren()
    for (const task of tasks()) rows.append(summaryRow(task))
    const tested = tasks().filter(task => measured(resultFor(task.id))).length
    if (state) $('#summary-status').textContent = tested ?
      `${tested} / ${tasks().length} 题已实测 · ${reviewed.size} 题已复核` : '尚无已实测结果'
    if (state?.busy) $('#summary-status').textContent += ' · 请求进行中'
    $('#measured-count').textContent = state ? `${tested} / ${tasks().length}` : '—'
  }

  function sampleCaption(task, index) {
    if (task.id === '07') {
      if (index === 0) return '第 0 张 · 参考物件'
      return `第 ${index} 张 · 第 ${Math.ceil(index / 4)} 组`
    }
    return `第 ${index + 1} 张`
  }

  function showZoom(task, index) {
    const url = safeSampleURL(task.images[index])
    if (!url) return
    const caption = sampleCaption(task, index)
    $('#zoom-img').src = url
    $('#zoom-img').alt = `${task.id} ${task.name} · ${caption}`
    $('#zoom-title').textContent = task.name
    $('#zoom-caption').textContent = caption
    if (typeof $('#zoom').showModal === 'function') $('#zoom').showModal()
    else $('#zoom').setAttribute('open', '')
  }

  function predictionText(taskId, values) {
    if (!Array.isArray(values)) return ''
    const size = taskId === '09' ? 5 : taskId === '02' ? 3 : 0
    if (!size) return JSON.stringify(values)
    const rows = []
    for (let i = 0; i < values.length; i += size) {
      const label = taskId === '09' ? '描述' : '图片'
      rows.push(`${label} ${i / size + 1} · ${JSON.stringify(values.slice(i, i + size))}`)
    }
    return rows.join('\n')
  }

  function detailText(detail) {
    const labels = {
      tp: '正确提示', fp: '误报', fn: '漏报', tn: '正确未提示',
      recall: '召回率', false_positive_rate: '误报率', total_absolute: '总绝对误差',
      reference: '参考计数总和', top1: '首项命中数', groups: '点位组数',
    }
    return Object.entries(detail).map(([key, value]) => {
      const rate = (key === 'recall' || key === 'false_positive_rate') && Number.isFinite(value)
      return `${labels[key] || key} · ${rate ? (value * 100).toFixed(1) + '%' :
        typeof value === 'object' ? JSON.stringify(value) : String(value)}`
    }).join('\n')
  }

  function renderTask() {
    const task = taskFor(selected)
    $('#summary-view').hidden = selected !== '10'
    $('#task-view').hidden = selected === '10' || !task
    if (selected === '10' || !task) {
      $('#task-title').textContent = '本次测评汇总'
      $('#task-subtitle').textContent = '逐题查看实际结果，完成独立人工复核。'
      return
    }
    $('#task-title').textContent = `${task.id} · ${task.name}`
    $('#task-subtitle').textContent = '固定合成样例 · API 单题实测'
    $('#prompt').textContent = task.prompt
    $('#case-count').textContent = `${task.images.length} 张原创合成图片`
    const grid = $('#sample-grid')
    grid.replaceChildren()
    task.images.forEach((url, index) => {
      const caption = sampleCaption(task, index)
      const button = node('button')
      button.type = 'button'
      button.dataset.imageIndex = String(index)
      button.setAttribute('aria-label', `放大${caption}`)
      const image = node('img')
      image.src = safeSampleURL(url)
      image.alt = caption
      button.append(image, node('span', caption, 'sample-caption'))
      button.addEventListener('click', () => showZoom(task, index))
      grid.append(button)
    })

    const result = resultFor(task.id)
    $('#result-state').textContent = resultState(result)
    const detail = $('#result-detail')
    detail.replaceChildren()
    $('#review-label').hidden = !measured(result)
    $('#review-task').checked = reviewed.has(task.id)
    if (!measured(result)) {
      if (result?.code) detail.append(node('p', result.code, 'result-meta'))
      detail.append(node('p', result ? '本次未产生有效成绩。已经尝试的题目在当前会话不重复调用。' :
        '尚未调用本题 API，当前没有成绩。', 'result-meta'))
      if (result && Number.isFinite(result.seconds)) detail.append(node('p', `请求耗时 ${timeText(result)}`, 'result-meta'))
      return
    }
    const facts = node('dl')
    const addFact = (label, value) => {
      facts.append(node('dt', label), node('dd', value))
    }
    addFact('实际成绩', `${scoreText(result)} ${result.score[2] || ''}`.trim())
    if (result.response_model) addFact('返回模型', result.response_model)
    addFact('请求耗时', timeText(result))
    if (Number.isFinite(result.usage?.total_tokens)) addFact('Token 用量', result.usage.total_tokens)
    if (Array.isArray(result.prediction)) {
      const value = node('dd')
      value.append(node('pre', predictionText(task.id, result.prediction)))
      facts.append(node('dt', '实际输出'), value)
    }
    if (result.detail && typeof result.detail === 'object') {
      const value = node('dd')
      value.append(node('pre', detailText(result.detail)))
      facts.append(node('dt', '评分详情'), value)
    }
    detail.append(facts)
  }

  function renderPrint() {
    const sheet = $('#print-sheet')
    sheet.replaceChildren()
    if (!state) return
    sheet.append(node('h1', '街角手记 · API 测评报告'),
      node('p', `模型 ${state.model || '未知'} · 生成时间 ${new Date().toLocaleString('zh-CN')}`),
      node('p', `已尝试 ${attempts()} / ${limit()} 次；仅使用固定原创合成图片，未调用或失败不计成绩。`),
      node('p', `题单摘要 ${state.suite || '未知'}`))
    const table = node('table')
    const header = node('thead')
    const heading = node('tr')
    for (const title of ['题目', '状态', '实际成绩', '耗时', '人工复核']) heading.append(node('th', title))
    header.append(heading)
    const body = node('tbody')
    for (const task of tasks()) body.append(summaryRow(task, true))
    table.append(header, body)
    sheet.append(table)
    for (const task of tasks()) {
      const result = resultFor(task.id)
      if (!measured(result)) continue
      const block = node('div', '', 'print-detail')
      block.append(node('h2', `${task.id} · ${task.name}`), node('p', task.prompt))
      if (Array.isArray(result.prediction)) block.append(node('p', '实际输出'), node('pre', predictionText(task.id, result.prediction)))
      if (result.detail && typeof result.detail === 'object') block.append(node('pre', detailText(result.detail)))
      sheet.append(block)
    }
    sheet.append(node('p', '人工复核标记来自当前 API 页面，与本地值班记录独立。'))
  }

  function renderControls() {
    const noRun = blocked()
    const task = taskFor(selected)
    const result = resultFor(selected)
    const single = $('#run-task')
    single.disabled = noRun || !task || Boolean(result)
    single.textContent = measured(result) ? '本题已实测' : result ? '本题已尝试' :
      submitting || state?.busy ? '请求进行中' : '运行本题 API'
    const all = $('#run-all')
    const pending = state ? pendingTasks().length : 0
    const remaining = Math.max(0, limit() - attempts())
    all.disabled = noRun || !$('#authorize-all').checked || pending === 0
    all.textContent = pending ? `运行所有未测题目（最多 ${Math.min(pending, remaining)} 次）` : '没有未尝试题目'
    $('#authorize-all').disabled = !state || submitting || refreshing || Boolean(state?.busy) || !pending || !remaining
    $('#refresh-state').disabled = submitting || refreshing
    $('#download-report').disabled = !state
    $('#print-report').disabled = !state
  }

  function render() {
    navigation()
    $('#model').textContent = state?.model || '未连接'
    $('#attempt-count').textContent = state ? `${attempts()} / ${limit()}` : '—'
    $('#suite-display').textContent = state?.suite ? `固定题单摘要 ${state.suite}` : ''
    renderSummary()
    renderTask()
    renderPrint()
    renderControls()
  }

  async function syncAfterFailure() {
    try { await getState() } catch { /* Keep last visible state; no paid retry. */ }
  }

  async function runSingle() {
    if (blocked() || !taskFor(selected) || resultFor(selected)) return
    const id = selected
    submitting = true
    renderControls()
    announce(`正在执行 ${id} 的 API 请求，请等待返回。`)
    try {
      const result = await postTask(id)
      if (measured(result)) announce(`${id} 已实测，成绩 ${scoreText(result)}。`)
      else announce(`${id} 未获得有效成绩（${resultState(result)}）。`, 'error')
    } catch (error) {
      await syncAfterFailure()
      announce(error.message, 'error')
    } finally {
      submitting = false
      renderControls()
    }
  }

  async function runAll() {
    if (blocked() || !$('#authorize-all').checked || !pendingTasks().length) return
    const ids = pendingTasks().map(task => task.id)
    submitting = true
    renderControls()
    let completed = 0
    try {
      for (const id of ids) {
        if (attempts() >= limit()) {
          announce('已达到本次请求额度，停止顺序测评。')
          return
        }
        if (state.busy) {
          announce('服务正在处理其他请求，本次顺序测评已停止。', 'error')
          return
        }
        if (Object.hasOwn(state.results, id)) continue
        announce(`正在顺序测评 ${id}，完成 ${completed} 题。`)
        const result = await postTask(id)
        if (!measured(result)) {
          announce(`${id} 未获得有效成绩（${resultState(result)}），已停止后续调用。`, 'error')
          return
        }
        completed++
      }
      announce(`本次顺序测评完成，共实际完成 ${completed} 题。`)
    } catch (error) {
      await syncAfterFailure()
      announce(`顺序测评已停止。\n${error.message}`, 'error')
    } finally {
      submitting = false
      $('#authorize-all').checked = false
      renderControls()
    }
  }

  function exportReport() {
    if (!state) return
    const report = {
      title: '街角手记 · API 测评与人工复核',
      generated_at: new Date().toISOString(),
      scope: '固定原创合成图片；API 结果和本地值班台相互独立',
      model: state.model,
      suite: state.suite,
      requests_attempted: attempts(),
      request_limit: limit(),
      tasks: tasks().map(task => ({
        id: task.id,
        name: task.name,
        prompt: task.prompt,
        sample_count: task.images.length,
        state: resultState(resultFor(task.id)),
        measured: measured(resultFor(task.id)),
        manual_review: measured(resultFor(task.id)) && reviewed.has(task.id),
        result: resultFor(task.id) || null,
      })),
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }))
    const link = node('a')
    link.href = url
    link.download = `street-notes-api-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  $('#brand-home').addEventListener('click', () => select('10'))
  $('#task-picker').addEventListener('change', event => select(event.target.value))
  $('#run-task').addEventListener('click', runSingle)
  $('#authorize-all').addEventListener('change', renderControls)
  $('#run-all').addEventListener('click', runAll)
  $('#review-task').addEventListener('change', event => setReview(selected, event.target.checked))
  $('#download-report').addEventListener('click', exportReport)
  $('#print-report').addEventListener('click', () => { renderPrint(); window.print() })
  $('#refresh-state').addEventListener('click', async () => {
    if (submitting || refreshing) return
    refreshing = true
    renderControls()
    try {
      await getState()
      announce('状态已刷新。')
    } catch (error) {
      announce(error.message, 'error')
    } finally {
      refreshing = false
      renderControls()
    }
  })
  $('#close-zoom').addEventListener('click', () => $('#zoom').close())
  $('#zoom').addEventListener('click', event => { if (event.target === $('#zoom')) $('#zoom').close() })
  render()
  getState().catch(error => announce(error.message, 'error'))
})()
