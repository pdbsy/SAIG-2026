import {approved} from './approval.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {createDemo} from '../demo.mjs'
import {createModel} from '../model.mjs'
import {exampleCSV,parseAddresses,mergeAddresses} from '../public/addresses.js'
import {places,locate,distance,resolvePlace} from '../public/campus.js'

const library={name:'图书馆',type:'公共地点',x:60,y:180}
const canteen={name:'湖畔食堂',type:'食堂',x:60,y:280}
const female={name:'兰园女宿',type:'女宿',x:560,y:125}
const school={name:'实验楼',type:'教学楼',x:580,y:220}
function setup(){
  const demo=createDemo(createModel())
  const read=()=>demo.read().order
  const act=(type,data={},actor='A')=>demo.send(demo.read().actors[actor],{id:randomUUID(),task:read().task,rev:read().rev,type,data:approved(type,data)})
  return {read,act}
}
test('JSON、带引号的 CSV 与中文表头均可导入，定位、测距和课表使用同一组点',()=>{
  const rows=parseAddresses('\uFEFF名称,类型,X,Y\r\n"图书馆",公共地点,60,180\r\n湖畔食堂,食堂,60,280')
  assert.deepEqual(rows,[library,canteen])
  const added=mergeAddresses({},parseAddresses(JSON.stringify([...rows,school])))
  const map={...places,...added}
  assert.equal(distance(resolvePlace('图书馆东门',map),resolvePlace('湖畔食堂',map),map),100)
  const id=locate('A','11:15',[{course:'实践',start:'11:00',end:'11:20',place:'实验楼'}],map).spot
  assert.equal(map[id].name,'实验楼')
  assert.equal(resolvePlace('图书馆'),null)
})
test('分发模板与网页示例相同，导入数量和格式有明确上限',async()=>{
  const file=await readFile(new URL('../address-template.csv',import.meta.url),'utf8')
  assert.deepEqual(parseAddresses(file),parseAddresses(exampleCSV))
  assert.deepEqual(parseAddresses('name,x,y\n图书馆,60,180'),[library])
  assert.deepEqual(parseAddresses(JSON.stringify({addresses:[library]})),[library])
  const full=Array.from({length:30},(_,i)=>({name:'自习室'+i,type:'公共地点',x:i,y:478}))
  const added=mergeAddresses({},full)
  assert.equal(Object.keys(added).length,30)
  assert.throws(()=>mergeAddresses(added,[library]),/最多添加 30/)
  assert.throws(()=>parseAddresses('名称,x,y\n湖边,12'),/列数不同/)
  assert.throws(()=>parseAddresses('['),/JSON 格式/)
})
test('同名更新保留其他地址，错误批次全拒，不能覆盖默认地址或绕过宿舍限制',async()=>{
  const {act,read}=setup()
  await act('campus',{addresses:[library,canteen]})
  await act('campus',{addresses:[{...library,x:40}]})
  assert.equal(Object.keys(read().addresses).length,2)
  assert.equal(Object.values(read().addresses).find(p=>p.name===library.name).x,40)
  const before=structuredClone(read())
  for(const bad of [{x:-1},{y:480},{x:null},{x:330,y:239},{name:'3栋南门'},{name:'兰园男宿'},{name:'一食堂'},{name:'<b>图书馆</b>'},{type:'未知类型'}, {name:'实验楼'}, {x:165,y:178}]){
    await assert.rejects(act('campus',{addresses:[school,{...library,...bad}]}))
    assert.deepEqual(read(),before)
  }
  await act('reset')
  assert.deepEqual(read().addresses,before.addresses)
  await act('campus',{addresses:null})
  assert.deepEqual(read().addresses,{})
})
test('导入食堂、宿舍、教学楼后群发执行距离、性别、课表校验，锁单后禁止变更',async()=>{
  const {act,read}=setup()
  await act('campus',{addresses:[canteen,female,school]})
  await act('campus',{tables:{'03':[{course:'实验',place:'实验楼',start:'11:10',end:'11:45'}]}},'C')
  await assert.rejects(act('campus',{addresses:null}))
  await act('parse',{text:'从湖畔食堂带一份饭，12点前送到兰园女宿，餐费10，跑腿费3。'})
  await act('match',read().draft)
  assert.equal(read().phase,'invited')
  assert.ok(!read().invited.includes('B')&&!read().invited.includes('C'))
  assert.equal(read().matches[0].delivery,634)
  await assert.rejects(act('campus',{addresses:[library]}))
  assert.deepEqual(setup().read().addresses,{})
})
