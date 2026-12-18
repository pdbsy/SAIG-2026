import {test} from 'node:test'
import assert from 'node:assert/strict'
import {roads,roadNetwork,inLake} from '../public/roads.js'
import {dispatchPlan} from '../schedules.mjs'
import {places,arrival} from '../public/campus.js'
import {mergeAddresses} from '../public/addresses.js'

// Independent all-pairs reference using only the centre lines drawn on the map.
test('10 个内置地点的 100 条路线逐段沿路，长度符合独立计算的全网最短距离',()=>{
  const vertices=[...new Set(roads.flatMap(({points})=>points.map(String)))]
  const index=point=>vertices.indexOf(String(point))
  const edge=vertices.map((_,i)=>vertices.map((_,j)=>i===j?0:Infinity))
  for(const {points} of roads){
    for(let k=1;k<points.length;k++){
      const a=points[k-1],b=points[k],i=index(a),j=index(b)
      edge[i][j]=edge[j][i]=Math.hypot(a[0]-b[0],a[1]-b[1])
      for(let s=0;s<=10;s++){
        const t=s/10
        assert.equal(inLake([a[0]*(1-t)+b[0]*t,a[1]*(1-t)+b[1]*t]),false)
      }
    }
  }
  const best=structuredClone(edge)
  for(let k=0;k<best.length;k++)for(let i=0;i<best.length;i++)for(let j=0;j<best.length;j++)
    best[i][j]=Math.min(best[i][j],best[i][k]+best[k][j])
  const network=roadNetwork(places)
  for(const [from,a] of Object.entries(places))for(const [to,b] of Object.entries(places)){
    const {points,metres}=network.shortest(from,to)
    assert.deepEqual(points[0],[a.x,a.y])
    assert.deepEqual(points.at(-1),[b.x,b.y])
    const sum=points.slice(1).reduce((s,p,i)=>s+edge[index(points[i])][index(p)],0)
    assert.ok(Number.isFinite(sum))
    assert.ok(Math.abs(sum-best[index(points[0])][index(points.at(-1))])<1e-6)
    assert.equal(metres,Math.round(sum))
  }
  assert.equal(network.shortest('D2','D5').metres,425)
  assert.equal(network.shortest('F1','F2').metres,569)
  assert.throws(()=>network.shortest('F1','未知'))
})
test('导入地址按最近路段接入，同路段取最短子段，更新后旧图保持不变',()=>{
  const added=mergeAddresses({},[
    {name:'甲',x:250,y:100},{name:'乙',x:270,y:130},{name:'丙',x:265,y:118}
  ])
  const original=roadNetwork({...places,...added})
  assert.equal(original.access.length,2)
  assert.deepEqual(original.shortest('P_1','P_2'),{
    points:[[250,100],[250,118],[265,118],[270,118],[270,130]],metres:50
  })
  const updated=mergeAddresses(added,[{name:'乙',x:270,y:118}])
  assert.equal(roadNetwork({...places,...updated}).shortest('P_1','P_2').metres,38)
  assert.equal(original.shortest('P_1','P_2').metres,50)
  assert.throws(()=>mergeAddresses({},[{name:'水上',x:330,y:239}]),/湖面/)
})
test('以沿路时间筛选推送，刚好能到可接，迟一分钟不推送，跨日测距标明次日',()=>{
  const people=[{id:'C',online:true,gender:'女',preferences:[],credit:89}]
  const plan=deadline=>dispatchPlan({pickup:'一食堂',place:'3栋',deadline,item:'饭'},people,'A','11:30',{})
  assert.equal(plan('11:47').excluded.late,1)
  const [m]=plan('11:48').matches
  assert.deepEqual([m.distance,m.delivery,m.total,m.minutes,m.eta],[122,591,713,13,'11:43'])
  assert.equal(arrival('23:59',3),'次日 00:02')
})
