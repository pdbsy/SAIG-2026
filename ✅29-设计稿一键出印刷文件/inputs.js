// Size sheets and all custom images stay in the browser. No request APIs here.
"use strict";
const Sheet = (() => {
  const aliases = {
    id: ["物料编号", "物料号", "编号", "material_id", "id"],
    filename: ["文件名", "设计稿文件名", "设计稿", "source_file", "filename", "file"],
    width_mm: ["宽", "成品宽", "宽度", "width", "宽mm", "成品宽mm", "width_mm"],
    height_mm: ["高", "成品高", "高度", "height", "高mm", "成品高mm", "height_mm"],
    unit: ["单位", "尺寸单位", "unit"],
    bleed_mm: ["出血", "出血量", "每边出血", "出血mm", "bleed", "bleed_mm"],
    bleed_unit: ["出血单位", "bleed_unit"],
    part: ["部件", "部件名称", "部件名", "part", "part_name"],
    material: ["材质", "材料", "部件材质", "纸张", "material"]
  };
  const units = {mm:1, "毫米":1, cm:10, "厘米":10, m:1000, "米":1000, in:25.4, "英寸":25.4, inch:25.4};
  const normalize = value => value.normalize("NFC").toLowerCase();
  const errors = {width_mm:"成品宽", height_mm:"成品高", bleed_mm:"出血"};

  function splitCSV(text) {
    const parsed = [];
    let field = "", row = [], quoted = false, closed = false;
    text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') field += c;
        else if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (c === "," || c === "\n") {
        row.push(field.trim());
        field = "";
        closed = false;
        if (c === "\n") {
          if (row.length > 1 || row[0]) parsed.push(row);
          row = [];
        }
      } else if (c === '"' && field === "" && !closed) quoted = true;
      else if (c === '"' || (closed && !/\s/.test(c))) throw new Error("CSV 引号格式错误，请检查双引号与逗号。");
      else if (!closed) field += c;
    }
    if (quoted) throw new Error("CSV 存在未闭合的双引号。");
    if (parsed.length < 2) throw new Error("需要表头和至少一条物料记录，请使用 UTF-8 逗号分隔的 CSV。");
    if (parsed.length > 31) throw new Error("单批最多 30 份，请拆分尺寸表。");
    return parsed;
  }

  function measure(value, unit, field, row) {
    const match = /^(\d+(?:\.\d+)?|\.\d+)\s*([a-z\u4e00-\u9fff]*)$/i.exec(value);
    const suffix = match?.[2].toLowerCase();
    const factor = units[suffix || unit];
    if (!match || typeof factor !== "number" || (unit && units[unit] !== factor)) {
      row.errors.push(errors[field] + "缺项、单位不明或冲突");
      return null;
    }
    const mm = Number((Number(match[1]) * factor).toFixed(5));
    if (!(mm > 0 && mm <= (field === "bleed_mm" ? 30 : 2000))) {
      row.errors.push(errors[field] + "超出范围，请检查单位和正数值");
      return null;
    }
    return mm;
  }

  function parse(text) {
    const [raw, ...records] = splitCSV(text);
    const headers = raw.map(value => value.toLowerCase().replace(/[\s()（）]/g, ""));
    const keys = headers.map(h => Object.keys(aliases).find(k => aliases[k].includes(h)));
    const known = keys.filter(Boolean);
    if (new Set(known).size !== known.length) throw new Error("表头含重复含义的列，请合并冲突字段。");
    const missing = ["id","width_mm","height_mm","bleed_mm","material"].filter(k => !known.includes(k));
    if (missing.length) throw new Error("缺少表头字段 " + missing.map(k => aliases[k][0]).join("、"));
    const rows = records.map((fields, i) => {
      const get = k => fields[keys.indexOf(k)] || "";
      const row = {line:i+2, id:get("id"), filename:get("filename"), part:get("part"), material:get("material"), errors:[], px:[]};
      if (fields.length !== headers.length) row.errors.push("列数与表头不一致");
      if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,47}$/u.test(row.id)
          || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(row.id) || row.id.endsWith(".")) {
        row.errors.push("编号须以字母、汉字或数字开头，限 48 字，禁用路径和保留名");
      }
      if (known.includes("filename") && !/^[^/\\\x00-\x1f]+\.(png|jpe?g)$/i.test(row.filename)) {
        row.errors.push("文件名缺失或格式无效");
      }
      if (row.part.length > 24 || /^[=+\-@]/.test(row.part) || /[\x00-\x1f]/.test(row.part)) {
        row.errors.push("部件名称限 24 字可打印文字");
      }
      if (!row.material || row.material.length > 64 || /^[=+\-@]/.test(row.material) || /[\x00-\x1f]/.test(row.material)) {
        row.errors.push("材质须为 1–64 字可打印文字");
      }
      const unit = get("unit").toLowerCase();
      const bleedUnit = get("bleed_unit").toLowerCase();
      if (known.includes("unit") && typeof units[unit] !== "number") row.errors.push("尺寸单位缺失或不支持");
      if (known.includes("bleed_unit") && typeof units[bleedUnit] !== "number") row.errors.push("出血单位缺失或不支持");
      for (const field of Object.keys(errors)) {
        const isMM = headers[keys.indexOf(field)].endsWith("mm");
        let chosen = field === "bleed_mm" ? (bleedUnit || (isMM ? "mm" : unit)) : unit;
        if (isMM && chosen && units[chosen] !== 1) row.errors.push(errors[field] + "单位与毫米表头冲突");
        row[field] = measure(get(field), isMM ? "mm" : chosen, field, row);
      }
      if (row.bleed_mm >= Math.min(row.width_mm,row.height_mm) && row.width_mm && row.height_mm) {
        row.errors.push("出血须小于成品短边");
      }
      return row;
    });
    for (const key of ["id","filename"]) {
      const counts = new Map();
      for (const row of rows) {
        const value = normalize(row[key]);
        counts.set(value,(counts.get(value) || 0)+1);
      }
      for (const row of rows) {
        if (row[key] && counts.get(normalize(row[key])) > 1) row.errors.push(key==="id" ? "物料编号重复" : "设计稿被重复引用");
      }
    }
    return rows;
  }

  function match(rows, files) {
    const used = new Set();
    for (const row of rows) {
      const matches = files.filter(file => row.filename
        ? normalize(file.name) === normalize(row.filename)
        : normalize(file.name.replace(/\.[^.]+$/, "")) === normalize(row.id));
      if (matches.length !== 1) {
        row.errors.push(matches.length ? "匹配到重名设计稿" : "缺少匹配的设计稿");
        continue;
      }
      row.file = matches[0];
      if (used.has(row.file)) row.errors.push("同一设计稿被重复使用");
      used.add(row.file);
      row.filename = row.file.name;
    }
    return files.filter(f => !used.has(f)).map(f => f.name);
  }

  function checkPixels(row, w, h) {
    row.px = [w,h];
    if (!row.width_mm || !row.height_mm) return;
    const density = Math.min(w / row.width_mm, h / row.height_mm) * 25.4;
    row.ppi = Math.round(density*100)/100;
    if (density < 300 - 1e-8) row.errors.push("有效分辨率 " + density.toFixed(2) + " PPI，低于 300 PPI");
    const delta = Math.abs(w*row.height_mm-h*row.width_mm);
    if (delta > Math.max(row.width_mm,row.height_mm) + 1e-7) row.errors.push("原稿比例与成品宽高冲突");
  }

  async function decode(file) {
    if (file.size > 40*1024*1024) throw new Error("单张文件超过 40 MB");
    const magic = new Uint8Array(await file.slice(0,8).arrayBuffer());
    const png = [137,80,78,71,13,10,26,10].every((byte,i) => magic[i] === byte);
    const jpg = magic[0] === 255 && magic[1] === 216 && magic[2] === 255;
    if (!(png && /\.png$/i.test(file.name)) && !(jpg && /\.jpe?g$/i.test(file.name))) {
      throw new Error("仅支持文件内容与扩展名相符的 PNG / JPEG");
    }
    let image;
    try { image = await createImageBitmap(file,{imageOrientation:"from-image"}); }
    catch { throw new Error("图片解码失败，请重新保存为静态 PNG 或 JPEG"); }
    if (image.width*image.height > 24000000 || Math.max(image.width,image.height)>12000) {
      image.close();
      throw new Error("每张限 2400 万像素、长边 12000 px");
    }
    return image;
  }

  // Sample the exact boundary pixels, after the same white compositing as in the PDF.
  function borderColor(image) {
    const {width:w,height:h}=image;
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(w,h);
    canvas.height=4;
    const ctx=canvas.getContext("2d",{alpha:false,willReadFrequently:true});
    ctx.fillStyle="#fff";
    ctx.fillRect(0,0,canvas.width,4);
    ctx.drawImage(image,0,0,w,1,0,0,w,1);
    ctx.drawImage(image,0,h-1,w,1,0,1,w,1);
    ctx.translate(h,2);
    ctx.rotate(Math.PI/2);
    ctx.drawImage(image,0,0,1,h,0,0,1,h);
    ctx.drawImage(image,w-1,0,1,h,1,0,1,h);
    const data=ctx.getImageData(0,0,canvas.width,4).data;
    for (let line=0;line<4;line++) {
      const start=line*canvas.width*4;
      for (let i=0;i<(line<2?w:h)*4;i++) {
        if (data[start+i]!==data[i%4]) return null;
      }
    }
    return "#"+Array.from(data.slice(0,3),v=>v.toString(16).padStart(2,"0")).join("");
  }

  // A file picked again is a new object even with the same name, size and timestamp.
  // Cache only measured facts, never a bitmap, selected state or approval.
  const measurements = new WeakMap();
  async function preflight(csv, files, progress) {
    if (!csv || !files.length) throw new Error("请同时选择尺寸表 CSV 和设计稿。");
    if (csv.size > 256*1024) throw new Error("尺寸表超过 256 KB，请分批导入。");
    let text;
    try { text = new TextDecoder("utf-8",{fatal:true}).decode(await csv.arrayBuffer()); }
    catch { throw new Error("请将尺寸表另存为 UTF-8 CSV。"); }
    const rows = parse(text);
    const unmatched = match(rows, files);
    for (const [i,row] of rows.entries()) {
      progress(i+1, rows.length);
      if (!row.file) continue;
      try {
        if (!measurements.has(row.file)) {
          const image=await decode(row.file);
          try {
            measurements.set(row.file,{width:image.width,height:image.height,background:borderColor(image)});
          } finally { image.close(); }
        }
        const facts=measurements.get(row.file);
        checkPixels(row,facts.width,facts.height);
        row.background=facts.background;
        row.preview = URL.createObjectURL(row.file);
      } catch (error) { row.errors.push(error.message); }
    }
    return {rows,unmatched};
  }
  // Quantity is a handoff note only. Never use it to determine the number of pages.
  function printRun(text) {
    const matches=[...text.matchAll(/(?:印刷?|印量|数量|做|加印|要)\s*(?:为|是|[:：])?\s*([1-9]\d{0,7})\s*张/gu)];
    if (matches.length!==1 || (text.match(/\d\s*张/gu)||[]).length!==1) return "";
    return matches[0][1];
  }
  return {parse,match,checkPixels,preflight,decode,printRun};
})();
if (typeof module !== "undefined") module.exports = Sheet;
