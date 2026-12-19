import {motifCatalog} from './library.js'

// Source records identify assets used by each individual product.
// Completion means the required source fields and evidence have been recorded.
// It does not independently establish ownership of user-imported materials.

const products = ['明信片', '帆布包', '冰箱贴']
const projectName = '江岸印社项目（Codex AI 辅助开发）'
const missing = '待补充'
const notApplicable = '不适用（无独立素材文件）'
const permittedBaseLicenses = ['自有', '公有领域']

const columns = [
  '成品编号', '主题', '方案', '产品',
  '素材编号', '素材类型', '素材名称', '作者、提供者或模型',
  '来源类别', '原始来源', '许可或权利依据类型', '授权使用范围',
  '权利凭证及制作记录', 'SHA-256', '记录时间 UTC', '创作与处理方式',
  'AI 来源披露', '项目署名', '补充使用依据', '核对状态'
]

function text(value, fallback = missing) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function present(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function normalizedHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : missing
}

function dateIsValid(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function record(fields, requirements, confirmedStatus) {
  const issues = requirements.filter(([, valid]) => !valid).map(([name]) => name)
  return {
    ...fields,
    issues,
    status: issues.length ? '待补齐 ' + issues.join('、') : confirmedStatus
  }
}

export const isImportedAsset=id=>typeof id==='string'&&/^IMPORT(?:-\d{2})?$/.test(id)

export function presetFor(design,index){
  const selection=design.presetSelections?.[index]||{}
  const assets=design.openAssets||[]
  const imported=design.imports?.find(item=>item.id===selection.assetId)
  const asset=imported?{...imported,label:imported.fileName}:(selection.assetId==='IMPORT'&&design.base ? {...design.base,id:'IMPORT',label:'本机导入素材'} :
    selection.assetId ? assets.find(item=>item.id===selection.assetId) : assets[index])
  if(!asset)return null
  const style=selection.style||'line',placement=selection.placement||'center',density=selection.density||'medium'
  const styles={ink:'水墨晕染',line:'线描',print:'复古版画',silhouette:'剪影'}
  const placements={center:'主体融合',border:'边缘装饰',panorama:'横向全景'}
  const densities={fine:'轻盈细线',medium:'均衡线条',bold:'浓墨轮廓'}
  const method=style==='scene'?'场景取景，保留原图色彩与整体构图'
    :'依据图像轮廓与明暗，采用'+styles[style]+'、'+densities[density]+'，以透明图层'+placements[placement]+'至原创背景'
  const modification=method+'。按产品比例等比裁切或留边，完整来源记录随包及元数据保留。'
  return {...asset,style,placement,density,showTitle:selection.showTitle===true,modification}
}

function fontRecord(font, design) {
  font = font || {}
  const creator = text(font.creator)
  const name = text(font.name)
  const version = text(font.version)
  const license = text(font.license)
  const sourceUrl = text(font.sourceUrl)
  const licenseUrl = text(font.licenseUrl)
  const file = text(font.file)
  const licenseFile = text(font.licenseFile)
  const sha256 = normalizedHash(font.sha256)
  const licenseSha256 = normalizedHash(font.licenseSha256)
  const copyright = present(font.copyright) ? font.copyright.trim() : ''

  return record({
    id: 'FONT-01',
    type: '字体',
    name: name + ' · ' + version,
    creator,
    category: '已授权素材（开源字体）',
    source: sourceUrl + ' · 本地文件 ' + file,
    license,
    scope: '依字体许可使用字形进行图案排字、印刷和再现。随程序分发保留对应授权文本',
    evidence: licenseUrl + ' · 本地许可 ' + licenseFile + ' · 版本 ' + version
      + (copyright ? ' · 版权声明 ' + copyright : '')
      + (licenseSha256 !== missing ? ' · 许可文件 SHA-256 ' + licenseSha256 : ''),
    sha256,
    created: text(design.created),
    method: '本地加载确定版本字体，按需缩放后绘制入图。导出 PDF 使用已排版图像',
    disclosure: '字体素材不涉及 AI 生成。成品无可见 AI 标识'
  }, [
    ['字体名称', present(font.name)],
    ['作者/权利方', present(font.creator)],
    ['字体版本', present(font.version)],
    ['授权名称', present(font.license)],
    ['官方来源 URL', /^https?:\/\//i.test(font.sourceUrl || '')],
    ['授权 URL', /^https?:\/\//i.test(font.licenseUrl || '')],
    ['本地文件', present(font.file)],
    ['本地许可凭证', present(font.licenseFile)],
    ['字体 SHA-256', sha256 !== missing],
    ['记录时间', dateIsValid(design.created)]
  ], '已登记官方字体许可与文件指纹')
}

function artRecord(design, index, manifest) {
  const idea = design.ideas[index] || {}
  const art = manifest.art || {}
  const photo = idea.artStyle==='scene'
  const primary = (photo ? art.street : art.style || art.variants || art.street) || {}
  const compositor = art.street || {}
  const sha256 = normalizedHash(primary.sha256)
  const commonHash = normalizedHash(compositor.sha256)
  const colors = Array.isArray(idea.colors) ? idea.colors.join(' / ') : missing
  const description = text(idea.description)
  const script = text(primary.file)
  const commonScript = text(compositor.file)
  const source = photo ? script : script + ' · 合成排版 ' + commonScript + (art.lineart?.file ? ' · 线描 ' + art.lineart.file : '')
  const note = (photo?'项目代码按产品比例取景排版并绘制原创边饰，主体来源独立登记。':'本项目代码通过几何路径与确定性绘制算法生成原创装饰背景及排版。')
    + (isImportedAsset(presetFor(design,index)?.id) ? '实际选用的本机导入素材独立登记。' : '实际选用的原创矢量示意图独立登记。')

  return record({
    id: 'ART-' + String(index + 1).padStart(2, '0'),
    type: '图案',
    name: text(idea.title),
    creator: projectName,
    category: photo?'项目内场景排版（AI 辅助开发）':'项目内原创程序绘制（AI 辅助）',
    source,
    license: photo?'项目原创排版用于文创打样，主体权利依据逐项登记':'本项目内原创绘制并用于本次文创打样',
    scope: '本项目三种产品的图案设计、排版和印刷打样',
    evidence: note + '主题 ' + text(design.theme)
      + ' · 构图 ' + description
      + ' · 种子 ' + String(design.seed ?? missing)
      + ' · 配色 ' + colors
      + ' · 合成脚本 SHA-256 ' + commonHash + (!photo&&art.lineart?.sha256 ? ' · 线描脚本 SHA-256 '+art.lineart.sha256 : ''),
    sha256,
    created: text(design.created),
    method: 'Codex 辅助编写程序，浏览器本地确定性绘制与合成。'
      + (idea.pattern ? '云端纹样另列。' : '')
      + 'SHA-256 对应绘制脚本',
    disclosure: 'AI 辅助创作，来源表登记。成品无可见 AI 标识'
  }, [
    ['图案名称', present(idea.title)],
    ['构图描述', present(idea.description)],
    ['主题', present(design.theme)],
    ['种子', Number.isInteger(design.seed)],
    ['配色', Array.isArray(idea.colors) && idea.colors.length >= 4
      && idea.colors.every(color => /^#[a-f0-9]{6}$/i.test(color))],
    ['绘制脚本', present(primary.file)],
    ['绘制脚本 SHA-256', sha256 !== missing],
    ['合成脚本', present(compositor.file)],
    ['合成脚本 SHA-256', commonHash !== missing],
    ['记录时间', dateIsValid(design.created)]
  ], '已登记项目内素材来源及绘制脚本指纹')
}

function originalRecord(asset, expected) {
  const sha256=normalizedHash(asset.sha256)
  return record({
    id:text(asset.id),type:'项目原创矢量主体',name:text(asset.title),creator:text(asset.author),
    category:'项目内原创插画示意（AI 辅助）',source:text(asset.localFile),license:text(asset.license),
    scope:text(asset.scope),evidence:text(asset.evidence)+' · '+text(asset.credit),
    sha256,created:text(asset.at),method:text(asset.modification)+' · 矢量资源 '+asset.width+' × '+asset.height+' px · '+text(asset.description),
    disclosure:text(asset.creation)+'；地标主题为原创示意插画，具体建筑原貌待核。'
  }, [
    ['素材编号',present(asset.id)],['名称',present(asset.title)],['作者',present(asset.author)],
    ['本地文件',present(asset.localFile)],['项目原创依据',asset.license==='项目原创素材'&&asset.kind==='original'],
    ['使用范围',present(asset.scope)],['制作依据',present(asset.evidence)],['署名',present(asset.credit)],
    ['文件 SHA-256',sha256!==missing],['审核指纹',!!expected&&expected.id===asset.id&&expected.sha256===asset.sha256&&expected.localFile===asset.localFile&&asset.verified===true],
    ['图像尺寸',Number.isInteger(asset.width)&&asset.width>0&&Number.isInteger(asset.height)&&asset.height>0],
    ['创作方式',present(asset.creation)],['素材内容',present(asset.description)],['处理说明',present(asset.modification)],['登记日期',dateIsValid(asset.at)]
  ],'已登记项目原创来源及核对文件指纹')
}

function baseRecord(base, selection) {
  const sha256 = normalizedHash(base.sha256)
  return record({
    id: selection?.id==='IMPORT'?'BASE-01':'BASE-'+(selection?.id?.split('-')[1]||'01'),
    type: selection?.id==='IMPORT'?'建筑底稿':'本机导入主体素材',
    name: text(base.fileName),
    creator: text(base.owner),
    category: '本机导入 · ' + text(base.license),
    source: text(base.source),
    license: text(base.license),
    scope: text(base.scope),
    evidence: text(base.evidence),
    sha256,
    created: text(base.at),
    method: text(selection?.modification)+' SHA-256 对应导入文件。',
    disclosure: '底稿创作属性 ' + text(base.creation, '来源方未披露') + '。成品无可见 AI 标识'
  }, [
    ['文件名', present(base.fileName)],
    ['作者/权利方', present(base.owner)],
    ['原始来源', present(base.source)],
    ['权利类型', permittedBaseLicenses.includes(base.license)],
    ['授权使用范围', present(base.scope)],
    ['权利凭证', present(base.evidence)],
    ['文件 SHA-256', sha256 !== missing],
    ['记录时间', dateIsValid(base.at)],
    ['使用者核对确认', base.confirmed === true]
  ], '使用者已登记权利依据、范围及底稿指纹')
}

function patternRecord(pattern, index) {
  const sha256 = normalizedHash(pattern.sha256)
  return record({
    id: 'PATTERN-' + String(index + 1).padStart(2, '0'),
    type: '装饰纹样',
    name: '云端生成装饰纹样',
    creator: text(pattern.model),
    category: '云端 AI 生图',
    source: text(pattern.source, 'SAIG 比赛网关 · 云端生图'),
    license: text(pattern.license, 'AI 生成内容 · 使用者登记权利依据'),
    scope: text(pattern.scope),
    evidence: text(pattern.evidence) + ' · 生成提示 ' + text(pattern.prompt),
    sha256,
    created: text(pattern.at),
    method: '云端生成边饰图像，浏览器本地平铺与裁剪。SHA-256 对应生成图文件',
    disclosure: 'AI 生成图像，来源表登记模型和提示。成品无可见 AI 标识'
  }, [
    ['生成模型', present(pattern.model)],
    ['生成提示', present(pattern.prompt)],
    ['授权使用范围', present(pattern.scope)],
    ['权利凭证', present(pattern.evidence)],
    ['文件 SHA-256', sha256 !== missing],
    ['生成时间', dateIsValid(pattern.at)],
    ['使用者核对确认', pattern.confirmed === true]
  ], '使用者已登记 AI 纹样使用依据、范围及图像指纹')
}

function conceptRecord(design, index, review) {
  const idea = design.ideas[index] || {}
  const concept = design.concept || {}
  const reviewed = review.ok === true && present(review.rights)
  const evidence = text(concept.evidence, reviewed ? review.rights : missing)
  const scope = text(concept.scope, reviewed ? '用户确认用于本项目文创图案设计与打样' : missing)
  const confirmed = concept.confirmed === true || reviewed
  return record({
    id: 'CONCEPT-' + String(index + 1).padStart(2, '0'),
    type: '构思',
    name: text(idea.title) + ' · 云端文本建议',
    creator: text(design.model),
    category: '云端 AI 文本构思',
    source: text(concept.source, 'SAIG 比赛网关 · 云端构思'),
    license: 'AI 文本建议 · 使用者登记使用依据',
    scope,
    evidence: evidence + ' · 主题输入 ' + text(design.theme)
      + ' · 返回构思 ' + text(idea.description)
      + (present(idea.prompt) ? ' · 纹样建议 ' + idea.prompt.trim() : ''),
    sha256: notApplicable,
    created: text(design.created),
    method: '云端模型给出文本与配色建议，图案由浏览器本地程序绘制',
    disclosure: '采用云端 AI 构思，来源表登记模型。成品无可见 AI 标识'
  }, [
    ['云端模型', present(design.model)],
    ['主题输入', present(design.theme)],
    ['返回构思', present(idea.description)],
    ['授权使用范围', scope !== missing],
    ['使用依据', evidence !== missing],
    ['使用者核对确认', confirmed],
    ['记录时间', dateIsValid(design.created)]
  ], '使用者已登记云端文本构思使用依据')
}

export function selectedMotifs(design,index){
  const ids=design.presetSelections?.[index]?.motifIds
  return (Array.isArray(ids)?ids:[]).map(id=>motifCatalog.find(asset=>asset.id===id)).filter(Boolean)
}

function motifRecord(asset,design,manifest){
  const script=manifest.art?.library||{}
  const hash=normalizedHash(script.sha256)
  return record({
    id:asset.id,type:'矢量装饰组件',name:text(asset.label),creator:text(asset.creator),
    category:'项目内原创矢量素材（AI 辅助）',
    source:text(asset.source)+' · 改编绘制文件 '+text(script.file),license:text(asset.license),scope:text(asset.scope,'文创图案组合、印刷及分发'),
    evidence:text(asset.evidence)+(asset.licenseUrl?' · 许可 '+asset.licenseUrl:'')+(asset.sha256?' · 原始 SVG SHA-256 '+asset.sha256:'')+(asset.licenseSha256?' · 许可证 SHA-256 '+asset.licenseSha256:'')+(asset.localFile?' · 文件 '+asset.localFile:''),
    sha256:hash,created:text(design.created),method:text(asset.method)+' · 按产品尺寸矢量重绘并组合，SHA-256 对应矢量绘制脚本。',
    disclosure:text(asset.disclosure,'AI 辅助开发，来源表登记；成品无可见标识。')
  },[['名称',present(asset.label)],['作者',present(asset.creator)],['来源',present(asset.source)],['许可',present(asset.license)],['凭证',present(asset.evidence)],['改编记录',present(asset.method)],['绘制脚本指纹',hash!==missing],['项目原创依据',asset.kind==='original'&&asset.license==='项目原创素材'],['登记时间',dateIsValid(design.created)]],'已登记独立矢量组件及来源许可')
}

export function assetRecords(design, index, review = {}, manifest = {}) {
  if (!design?.ideas?.[index]) return []
  const idea=design.ideas[index]
  const records=[artRecord(design,index,manifest)]
  const selection=design.presetSelections?.[index]
  const source=presetFor(design,index)
  if(selection?.showTitle===true)records.push(fontRecord(manifest.font,design))
  if(isImportedAsset(source?.id))records.push(baseRecord(source,source))
  else if(source)records.push(originalRecord(source,manifest.openAssets?.find(asset=>asset.id===source.id)))
  for(const motif of selectedMotifs(design,index))records.push(motifRecord(motif,design,manifest))
  if(present(design.model))records.push(conceptRecord(design,index,review))
  if(idea.pattern)records.push(patternRecord(idea.pattern,index))
  return records
}

export function sourceRows(design, items, review = {}, manifest = {}) {
  const rows = [columns.slice()]
  for (const item of items) {
    const assets = assetRecords(design, item.i, review, manifest)
    const idea = design.ideas?.[item.i]
    for (const asset of assets) {
      rows.push([
        text(item.id), text(design.theme), text(idea?.title), products[item.j] || missing,
        asset.id, asset.type, asset.name, asset.creator, asset.category, asset.source,
        asset.license, asset.scope, asset.evidence, asset.sha256, asset.created, asset.method,
        asset.disclosure,
        text(review.author, '江岸印社（项目署名）'),
        text(review.rights, '项目内原创程序绘制，字体许可与外部素材凭证逐项登记'),
        asset.status
      ])
    }
  }
  return rows
}

export function sourceCompleteness(design, items, review = {}, manifest = {}) {
  const errors = new Set()
  const assets = new Set()
  const productIds = new Set()
  const photos = new Map()
  let count = 0
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, errors: ['没有选定成品'], count, assetCount: 0 }
  }
  for (const item of items) {
    if (!item || !present(item.id) || !products[item.j] || !design?.ideas?.[item.i]) {
      errors.add('成品编号、方案或产品类型缺失')
      continue
    }
    if (productIds.has(item.id)) errors.add('成品编号重复 ' + item.id)
    productIds.add(item.id)
    if(manifest.openAssets?.length&&!presetFor(design,item.i)){
      errors.add(item.id+' 缺少已核验的选定素材')
    }
    const preset=presetFor(design,item.i)
    const hash=normalizedHash(preset?.sha256)
    if(hash!==missing){
      if(photos.has(hash)&&photos.get(hash)!==item.i)errors.add('原图重复，请为不同款式选用独立原图')
      photos.set(hash,item.i)
    }
    if(manifest.openAssets?.length&&preset&&!isImportedAsset(preset.id)&&!manifest.openAssets.some(asset=>asset.id===preset.id)){
      errors.add(item.id+' 的原创主体未列入已核验清单')
    }
    const motifIds=design.presetSelections?.[item.i]?.motifIds||[]
    if(!Array.isArray(motifIds)||motifIds.length>4||new Set(motifIds).size!==motifIds.length||selectedMotifs(design,item.i).length!==motifIds.length)errors.add(item.id+' 的装饰组件选择无效')
    for (const asset of assetRecords(design, item.i, review, manifest)) {
      count++
      assets.add(asset.id)
      if (asset.issues.length) {
        errors.add(asset.id + ' ' + asset.name + '（缺少 ' + asset.issues.join('、') + '）')
      }
    }
  }
  return { ok: errors.size === 0, errors: [...errors], count, assetCount: assets.size }
}
