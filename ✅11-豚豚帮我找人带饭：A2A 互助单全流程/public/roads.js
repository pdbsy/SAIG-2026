// All coordinates are metres. These centre lines drive both the SVG and routing.
// Every intersection is a shared vertex. The two axes end at the lakeside path.
const ring=Array.from({length:41},(_,i)=>{
  const angle=i*Math.PI/20
  return [+(330+73*Math.cos(angle)).toFixed(3),+(239+94*Math.sin(angle)).toFixed(3)]
})
export const lake=[[288,252],[287,233],[292,210],[299,193],[308,178],[319,160],[327,157],[335,163],
  [343,184],[351,204],[362,214],[371,222],[382,228],[389,238],[390,250],[385,269],
  [377,284],[365,301],[353,309],[342,308],[330,304],[319,302],[306,298],[296,289],[290,274]]
const lines=[
  ...[118,356].map(y=>[0,105,219,330,441,555,660].map(x=>[x,y])),
  [[0,239],[165,239],[257,239]],[[403,239],[495,239],[660,239]],
  [[219,0],[219,118],[257,239],[219,356],[219,478]],
  [[441,0],[441,118],[403,239],[441,356],[441,478]],
  [[105,64],[105,118],[165,178],[165,239],[165,300],[105,356],[105,414]],
  [[555,64],[555,118],[495,178],[495,239],[495,300],[555,356],[555,414]],
  [[330,64],[330,118],[330,145]],[[330,333],[330,356],[330,414]],
  ring
]
export const roads=lines.map((points,i)=>({points,width:i<6?17:12}))
const segments=lines.flatMap(line=>line.slice(1).map((b,i)=>[line[i],b]))
const length=([x,y],[u,v])=>Math.hypot(x-u,y-v)
const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x)
const banks=lake.map((a,i)=>[a,lake[(i+1)%lake.length]])
export function inLake([x,y]){
  let inside=false
  for(const [[a,b],[c,d]] of banks){
    if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b)) inside=!inside
  }
  return inside
}
function crossesWater(a,b){
  return banks.some(([u,v])=>cross(a,b,u)*cross(a,b,v)<0 && cross(u,v,a)*cross(u,v,b)<0)
}
function project([x,y],[a,b]){
  const dx=b[0]-a[0],dy=b[1]-a[1]
  const t=((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)
  if(t<=0)return a
  if(t>=1)return b
  return [a[0]+t*dx,a[1]+t*dy]
}

// Split the nearest road at the entrance, including when two stops share a road.
function entrance(point){
  let best,shortest=Infinity
  for(const edge of segments){
    const foot=project(point,edge)
    const metres=length(point,foot)
    if(metres<shortest && !crossesWater(point,foot)){
      best=foot
      shortest=metres
      if(!metres)break
    }
  }
  if(!best)throw Error('找不到可通行的接入步道，请调整地点坐标。')
  return best
}
function buildNetwork(map){
  const nodes=new Map()
  function vertex(point){
    const key=point.map(v=>v.toFixed(7)).join(',')
    if(!nodes.has(key))nodes.set(key,{point,edges:new Map()})
    return nodes.get(key)
  }
  const main=segments.map(pair=>pair.map(vertex))
  const junctions=new Set(nodes.values())
  const stops=new Map(),access=[]
  for(const [id,{x,y}] of Object.entries(map)){
    const site=vertex([x,y])
    stops.set(id,site)
    if(junctions.has(site))continue
    if(inLake(site.point))throw Error('地点位于湖面，请选择岸上的坐标。')
    const gate=vertex(entrance(site.point))
    if(gate!==site)access.push([site,gate])
  }
  for(const [a,b] of [...main,...access]){
    const cuts=[a,b]
    if(nodes.size>junctions.size){
      for(const node of nodes.values()){
        if(node===a||node===b)continue
        const foot=project(node.point,[a.point,b.point])
        if(length(node.point,foot)<1e-7)cuts.push(node)
      }
      cuts.sort((u,v)=>length(a.point,u.point)-length(a.point,v.point))
    }
    for(let i=1;i<cuts.length;i++){
      const u=cuts[i-1],v=cuts[i],metres=length(u.point,v.point)
      u.edges.set(v,metres)
      v.edges.set(u,metres)
    }
  }

  // One Dijkstra tree per destination serves all classmates heading for that stop.
  const trees=new Map()
  function tree(end){
    if(trees.has(end))return trees.get(end)
    const costs=new Map([[end,0]]),next=new Map(),queue=new Set([end])
    while(queue.size){
      let u
      for(const node of queue)if(!u||costs.get(node)<costs.get(u))u=node
      queue.delete(u)
      for(const [v,metres] of u.edges){
        const cost=costs.get(u)+metres
        if(cost<(costs.get(v)??Infinity)){
          costs.set(v,cost)
          next.set(v,u)
          queue.add(v)
        }
      }
    }
    const result={costs,next}
    trees.set(end,result)
    return result
  }
  const paths=new Map()
  function shortest(from,to){
    const key=from+'>'+to
    if(paths.has(key))return paths.get(key)
    const start=stops.get(from),end=stops.get(to)
    if(!start||!end)throw Error('请在地图上选择起点和终点。')
    const {costs,next}=tree(end)
    if(!costs.has(start))throw Error('两地之间没有可通行的步道。')
    const points=[]
    for(let v=start;v;v=next.get(v))points.push(v.point)
    const route={points,metres:Math.round(costs.get(start))}
    paths.set(key,route)
    return route
  }
  return {shortest,access:access.map(pair=>pair.map(v=>v.point))}
}

// Address edits replace the map object. Never share custom paths between sessions.
const networks=new WeakMap()
export function roadNetwork(map){
  if(!networks.has(map))networks.set(map,buildNetwork(map))
  return networks.get(map)
}
