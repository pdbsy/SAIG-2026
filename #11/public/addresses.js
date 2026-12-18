import {places,resolvePlace} from './campus.js'
import {inLake} from './roads.js'

const types=new Map([['公共地点','P'],['食堂','F'],['教学楼','T'],['女宿','D'],['男宿','D']])
const aliases=new Map([['公共','公共地点'],['男生宿舍','男宿'],['女生宿舍','女宿'],['男宿舍','男宿'],['女宿舍','女宿']])
const headers=new Map([['名称','name'],['地址','name'],['类型','type'],['横坐标','x'],['纵坐标','y']])
export const exampleCSV='名称,类型,x,y\n图书馆,公共地点,60,180\n湖畔食堂,食堂,60,280\n实验楼,教学楼,590,215'
function csvRows(text){
  // Valid field values contain no embedded commas or newlines.
  const lines=text.split(/\r\n?|\n/).filter(s=>s.trim())
  const cells=line=>line.split(',').map(cell=>cell.trim().replace(/^"([^"]*)"$/,'$1').trim())
  const keys=cells(lines.shift()).map(k=>headers.get(k)??k.toLowerCase())
  if(new Set(keys).size!==keys.length||!['name','x','y'].every(k=>keys.includes(k))||keys.some(k=>!['name','type','x','y'].includes(k)))
    throw Error('CSV 首行请用「名称,类型,x,y」。')
  return lines.map((line,i)=>{
    const values=cells(line)
    if(values.length!==keys.length) throw Error('第 '+(i+2)+' 行与 CSV 表头列数不同。')
    return Object.fromEntries(keys.map((key,j)=>[key,values[j]]))
  })
}
export function parseAddresses(source){
  const text=source.trim()
  if(!text) throw Error('请选择文件或粘贴地址。')
  if(text.length>65536) throw Error('地址文件最大为 64 KB。')
  let data
  if(/^[\[{]/.test(text)){
    try {data=JSON.parse(text)} catch {throw Error('JSON 格式有误，请参考模板。')}
    if(!Array.isArray(data)) data=data?.addresses??[data]
  }else data=csvRows(text)
  return normalize(data)
}

function coordinate(v,max){
  if(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)) v=Number(v)
  return Number.isFinite(v)&&v>=0&&v<=max?v:null
}

function normalize(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>30) throw Error('每次请导入 1 至 30 条地址。')
  const seen=new Set()
  return rows.map((row,i)=>{
    const prefix='第 '+(i+1)+' 条地址'
    const {name:raw,type:kind='公共地点'}=row??{}
    const name=typeof raw==='string'?raw.normalize('NFKC').trim().replace(/\s+/g,' '):''
    if(!/^[\p{L}\p{N} ·()_-]{1,24}$/u.test(name)) throw Error(prefix+'名称请用 1–24 个中英文、数字或常见分隔符。')
    const type=aliases.get(kind)??kind
    if(!types.has(type)) throw Error(prefix+'类型应为公共地点、教学楼、食堂、女宿或男宿。')
    if((/宿|寝|公寓/.test(name)&&types.get(type)!=='D')|| (types.get(type)==='D'&&name.includes(type==='女宿'?'男':'女')))
      throw Error(prefix+'名称与宿舍类型不符，宿舍须注明女宿或男宿。')
    const key=name.replaceAll(' ','').toLowerCase()
    if(resolvePlace(name)||seen.has(key)) throw Error(prefix+'名称重复或与内置地点冲突。')
    seen.add(key)
    const x=coordinate(row.x,660),y=coordinate(row.y,478)
    if(x===null||y===null) throw Error(prefix+'坐标无效，x 为 0–660，y 为 0–478。')
    if(inLake([x,y]))throw Error(prefix+'位于湖面，请选择岸上的坐标。')
    return {name,type,x,y}
  })
}

// Build a new dictionary so a failed batch never partially modifies the session.
export function mergeAddresses(existing,rows){
  const result={...existing}
  for(const row of normalize(rows)){
    const key=row.name.toLowerCase().replaceAll(' ','')
    const old=Object.keys(result).find(id=>result[id].name.toLowerCase().replaceAll(' ','')===key)
    if(old && (result[old].type!==row.type||result[old].name!==row.name)) throw Error('已有同名地点，请保持名称和类型一致。')
    const prefix=types.get(row.type)
    const id=old??prefix+'_'+(Object.keys(result).length+1)
    result[id]=prefix==='D'?{...row,gender:row.type[0]}:row
  }
  if(Object.keys(result).length>30) throw Error('每个演示会话最多添加 30 个地点。')
  const used=new Set()
  for(const {x,y} of Object.values({...places,...result})){
    const key=x+','+y
    if(used.has(key)) throw Error('坐标 ('+key+') 与其他地点重复，请调整后重试。')
    used.add(key)
  }
  return result
}
