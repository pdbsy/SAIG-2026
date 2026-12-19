// All dimensions on the form describe the finished size in mm. Canvas pixels
// include bleed. Check the same RGBA snapshot that will be sent to the PDF.
const utf8 = new TextEncoder()
const bytes = text => utf8.encode(text)
const points = mm => (mm * 72 / 25.4).toFixed(5)

function inspect(canvas, spec, collectRGB) {
  const { width, height, bleed, safe = 0, dpi = 300 } = spec
  const w = canvas.width, h = canvas.height
  const fullW = width + 2 * bleed, fullH = height + 2 * bleed
  const errors = []
  if (![width, height, bleed, dpi].every(n => Number.isFinite(n) && n > 0)) {
    errors.push('净尺寸、每边出血和分辨率必须大于零')
  }
  if (!Number.isFinite(safe) || safe < 0 || safe * 2 >= Math.min(width, height)) {
    errors.push('安全边距超出净尺寸')
  }
  if (errors.length) return { ok: false, ppi: 0, errors }
  const needW = Math.ceil(fullW * dpi / 25.4), needH = Math.ceil(fullH * dpi / 25.4)
  const ppi = Math.min(w / fullW, h / fullH) * 25.4
  if (!w || !h || w !== needW || h !== needH) {
    errors.push(`含出血应为 ${needW} × ${needH} px，实际为 ${w} × ${h} px`)
    return { ok: false, ppi, errors }
  }

  // Read in bands so the largest bag layout does not require a second full
  // RGBA canvas. Opaque white is valid artwork, transparency is not.
  const sides = new Set()
  const bx = Math.ceil(w * bleed / fullW), by = Math.ceil(h * bleed / fullH)
  let rgb, hole = false
  try {
    const ctx = canvas.getContext('2d')
    if (collectRGB) rgb = new Uint8Array(w * h * 3)
    for (let top = 0; top < h; top += 256) {
      const { data } = ctx.getImageData(0, top, w, Math.min(256, h - top))
      for (let i = 0, j = top * w * 3; i < data.length; i += 4) {
        if (data[i + 3] !== 255) {
          const x = i / 4 % w, y = top + Math.floor(i / 4 / w)
          if (x < bx) sides.add('左')
          if (x >= w - bx) sides.add('右')
          if (y < by) sides.add('上')
          if (y >= h - by) sides.add('下')
          if (x >= bx && x < w - bx && y >= by && y < h - by) hole = true
        }
        if (rgb) {
          rgb[j++] = data[i]
          rgb[j++] = data[i + 1]
          rgb[j++] = data[i + 2]
        }
      }
    }
  } catch {
    errors.push('无法读取印刷画布，请检查图像来源和画布尺寸')
  }
  if (sides.size) errors.push(`${[...sides].join('、')}侧出血未铺满`)
  if (hole) errors.push('裁切范围内有透明像素')
  return { ok: !errors.length, ppi, errors, rgb }
}

export function checkCanvas(canvas, spec) {
  const { ok, errors, ppi } = inspect(canvas, spec, false)
  return { ok, errors, ppi }
}

const pdfBox = (left, bottom, right, top) => `[${[left, bottom, right, top].map(points).join(' ')}]`

// Eight short vector strokes extend the four trim edges without touching the
// artwork. The marked page has a 5 mm margin around the original bleed box.
function drawCropMarks(width, height, bleed, margin) {
  const gap = 1
  const fullW = width + 2 * bleed
  const fullH = height + 2 * bleed
  const lines = []
  const line = (x1, y1, x2, y2) => {
    lines.push(`${points(x1)} ${points(y1)} m ${points(x2)} ${points(y2)} l S`)
  }
  for (const y of [margin + bleed, margin + bleed + height]) {
    line(gap, y, margin - gap, y)
    line(margin + fullW + gap, y, fullW + 2 * margin - gap, y)
  }
  for (const x of [margin + bleed, margin + bleed + width]) {
    line(x, gap, x, margin - gap)
    line(x, margin + fullH + gap, x, fullH + 2 * margin - gap)
  }
  return ['q', '0 0 0 RG', '0.35 w', '0 J', ...lines, 'Q', ''].join('\n')
}

// A single lossless RGB image fills the bleed box. With crop marks, MediaBox
// also includes the surrounding production margin. CropBox defaults to
// MediaBox, leaving both the bleed and the marks visible.
// PDF text strings in metadata use UTF-16BE so names and source links can be
// preserved without parsing untrusted attribution as PDF operators.
function pdfText(value) {
  let encoded='FEFF'
  for(let i=0;i<value.length;i++)encoded+=value.charCodeAt(i).toString(16).padStart(4,'0')
  return '<'+encoded+'>'
}

export async function makePDF(canvas, spec, { cropMarks = false, attribution = '' } = {}) {
  const { ok, errors, rgb } = inspect(canvas, spec, true)
  if (!ok) throw new Error(errors.join('；'))
  const { width, height, bleed } = spec
  const fullW = width + 2 * bleed, fullH = height + 2 * bleed
  const w = points(fullW), h = points(fullH)
  const margin = cropMarks ? 5 : 0
  const offset = margin ? points(margin) : 0
  const mediaBox = pdfBox(0, 0, fullW + 2 * margin, fullH + 2 * margin)
  const bleedBox = pdfBox(margin, margin, fullW + margin, fullH + margin)
  const trimBox = pdfBox(margin + bleed, margin + bleed, width + margin + bleed, height + margin + bleed)
  const image = `/Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`
  if (typeof CompressionStream !== 'function') throw new Error('请用新版 Chrome、Edge 或 Safari 导出印刷稿')
  const stream = new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'))
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  const art = `q\n${w} 0 0 ${h} ${offset} ${offset} cm\n/Art Do\nQ\n`
  const draw = bytes(cropMarks ? art + drawCropMarks(width, height, bleed, margin) : art)

  const parts = [], offsets = []
  let size = 0
  function add(part) {
    const data = typeof part === 'string' ? bytes(part) : part
    parts.push(data)
    size += data.length
  }
  function object(dict, data) {
    offsets.push(size)
    add(`${offsets.length} 0 obj\n<< ${dict}`)
    if (data) {
      add(` /Length ${data.length} >>\nstream\n`)
      add(data)
      add('\nendstream')
    } else add(' >>')
    add('\nendobj\n')
  }
  add(cropMarks ? '%PDF-1.6\n%âãÏÓ\n' : '%PDF-1.4\n%âãÏÓ\n')
  object(cropMarks ? '/Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >>' : '/Type /Catalog /Pages 2 0 R')
  object('/Type /Pages /Kids [3 0 R] /Count 1')
  object(`/Type /Page /Parent 2 0 R /MediaBox ${mediaBox} /BleedBox ${bleedBox} /TrimBox ${trimBox} /Resources << /XObject << /Art 4 0 R >> >> /Contents 5 0 R`)
  object(image, compressed)
  object('', draw)
  const hasInfo=cropMarks||Boolean(attribution)
  if(hasInfo){
    const subject='DeviceRGB artwork with trim, bleed'+(cropMarks?' and crop marks':'')+(attribution?'\n'+attribution:'')
    object('/Title (SAIG 22 RGB proof) /Subject '+pdfText(subject))
  }
  const xref = size, count = offsets.length + 1
  add(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (const offset of offsets) add(`${String(offset).padStart(10, '0')} 00000 n \n`)
  add(`trailer\n<< /Size ${count} /Root 1 0 R${hasInfo ? ' /Info 6 0 R' : ''} >>\nstartxref\n${xref}\n%%EOF\n`)
  const result = new Uint8Array(size)
  let pos = 0
  for (const part of parts) { result.set(part, pos); pos += part.length }
  return result
}

// Guest-entered source notes may be opened in spreadsheet applications.
export function toCSV(rows) {
  function cell(value) {
    let text = String(value ?? '')
    if (/^[\t\r\n]|^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

function crc32(content) {
  let crc = 0xffffffff
  for (const byte of content) crc = crcTable[(crc ^ byte) & 255] ^ crc >>> 8
  return ~crc >>> 0
}

function pngChunk(type, payload) {
  const result=new Uint8Array(payload.length+12)
  const view=new DataView(result.buffer)
  view.setUint32(0,payload.length)
  result.set(bytes(type),4)
  result.set(payload,8)
  view.setUint32(payload.length+8,crc32(result.subarray(4,payload.length+8)))
  return result
}

// Canvas encoders typically omit physical resolution or use 96 DPI.
// Store the intended print pixel density in the PNG's standard pHYs chunk.
export async function makePNG(canvas, dpi, attribution='') {
  if (!Number.isFinite(dpi) || dpi <= 0) throw new Error('PNG 分辨率无效')
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('图片导出失败')), 'image/png'))
  const data = new Uint8Array(await blob.arrayBuffer())
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => data[i] === byte)) {
    throw new Error('图片编码格式异常')
  }
  const density = new Uint8Array(21)
  const chunk = new DataView(density.buffer)
  chunk.setUint32(0, 9)
  density.set(bytes('pHYs'), 4)
  const ppm = Math.round(dpi / .0254)
  chunk.setUint32(8, ppm)
  chunk.setUint32(12, ppm)
  density[16] = 1
  chunk.setUint32(17, crc32(density.subarray(4, 17)))

  const view = new DataView(data.buffer)
  const parts = [data.subarray(0, 8)]
  let offset = 8, header = false, end = false
  while (offset + 12 <= data.length) {
    const length = view.getUint32(offset)
    const next = offset + 12 + length
    if (next > data.length) throw new Error('PNG 数据不完整')
    const type = String.fromCharCode(...data.subarray(offset + 4, offset + 8))
    if (type !== 'pHYs') parts.push(data.subarray(offset, next))
    if (type === 'IHDR' && !header) {
      parts.push(density)
      if(attribution){
        // iTXt: keyword, uncompressed UTF-8, empty language and translated keyword.
        const prefix=bytes('Copyright and source\0\0\0\0\0')
        const content=bytes(attribution)
        const payload=new Uint8Array(prefix.length+content.length)
        payload.set(prefix);payload.set(content,prefix.length)
        parts.push(pngChunk('iTXt',payload))
      }
      header = true
    }
    offset = next
    if (type === 'IEND') {
      end = true
      break
    }
  }
  if (!header || !end || offset !== data.length) throw new Error('PNG 数据不完整')
  return new Blob(parts, { type: 'image/png' })
}

// Store compressed PDFs and PNGs verbatim. ZIP32 limits are checked instead
// of silently truncating offsets. Names are UTF-8 in both directories.
export async function makeZip(files) {
  const entries = [], index = [], names = new Set()
  const now = new Date()
  const date = (now.getFullYear() - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate()
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1
  let offset = 0, indexSize = 0
  if (files.length >= 65535) throw new Error('打包文件数超过 ZIP32 上限')
  for (const { name, data } of files) {
    const label = bytes(name)
    const key = name.normalize().toLowerCase()
    if (label.length > 65535 || /[\\:\x00-\x1f]/.test(name) ||
        name.split('/').some(p => !p || p === '.' || p === '..') || names.has(key)) {
      throw new Error('压缩包内文件名重复或无效')
    }
    names.add(key)
    const content = typeof data === 'string' ? bytes(data) :
        data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data
    if (!(content instanceof Uint8Array)) throw new TypeError('打包数据须为文字、字节或 Blob')
    const size = content.length
    const crc = crc32(content)

    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x800, true)
    header.setUint16(10, time, true)
    header.setUint16(12, date, true)
    header.setUint32(14, crc, true)
    header.setUint32(18, size, true)
    header.setUint32(22, size, true)
    header.setUint16(26, label.length, true)
    entries.push(header, label, content)

    const directory = new DataView(new ArrayBuffer(46))
    directory.setUint32(0, 0x02014b50, true)
    directory.setUint16(4, 20, true)
    new Uint8Array(directory.buffer, 6, 26).set(new Uint8Array(header.buffer, 4))
    directory.setUint32(42, offset, true)
    index.push(directory, label)
    offset += header.byteLength + label.length + size
    indexSize += directory.byteLength + label.length
    if (offset + indexSize + 22 >= 0xffffffff) throw new Error('文件过大，请分批导出')
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, indexSize, true)
  end.setUint32(16, offset, true)
  return new Blob([...entries, ...index, end], { type: 'application/zip' })
}
