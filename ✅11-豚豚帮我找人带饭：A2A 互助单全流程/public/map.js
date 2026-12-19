import {places as base,number,dorm,locate,distance,walkMinutes,arrival,validTime,ownSchedule} from './campus.js'
import {roadNetwork,roads,lake} from './roads.js'

// A process started before the address upgrade can still serve the original map.
const addressTools=await import('./addresses.js').catch(()=>null)
const spots=Object.entries(base)

function download(name,text,type){
  const url=URL.createObjectURL(new Blob([text],{type}))
  const link=document.createElement('a')
  link.href=url
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
const treePoints=[[43,46],[67,93],[202,56],[245,44],[428,87],[472,34],[611,72],[45,162],[80,194],[268,151],[408,172],[590,185],[621,199],[614,282],[64,304],[39,325],[276,315],[390,295],[73,400],[191,403],[249,383],[432,424],[602,398],[626,437]]
const colours={D1:'#ba5377',D2:'#ba5377',D3:'#ba5377',D4:'#4674b3',D5:'#4674b3',D6:'#4674b3',T1:'#417e75',T2:'#417e75',F1:'#c27125',F2:'#c27125'}
function building(id){
  const type=id[0]
  const roof=type==='T'?'<path d="M-34 -23L0 -42L34 -23Z"/><circle cy="-29" r="4" fill="white"/>':
    type==='F'?'<path d="M-29 -37H29L36 -20H-36Z"/><path d="M-22 -36L-26 -20M-8 -36L-9 -20M8 -36L9 -20M22 -36L26 -20" stroke="#fff5d7" stroke-width="7"/>':
    '<rect x="-30" y="-36" width="60" height="9" rx="3"/><rect x="13" y="-42" width="10" height="9" rx="1"/>'
  return `<g fill="${colours[id]}" stroke="#fff" stroke-width="1">
    <rect x="-27" y="-28" width="54" height="34" fill="#fffef6" stroke="currentColor" stroke-width="1.8" rx="3"/>
    ${roof}<rect x="-5" y="-8" width="10" height="14" rx="1"/>
    ${[-20,-12,12,20].map(x=>`<path d="M${x} -15v6m0 3v6" stroke="currentColor" stroke-width="5"/>`).join('')}
  </g>`
}
const landscape=`
    <rect width="660" height="478" fill="#dcefdc"/>
    <path fill="#cde9ce" d="M0 0h290L95 115 0 149ZM660 478H350l310-170ZM240 190q80-90 175 0v114q-70 76-175 0Z"/>
    <g stroke-linecap="round" fill="none">
      <ellipse cx="330" cy="239" rx="73" ry="94" fill="#bfe3c8"/>
      ${roads.map(({points,width})=>`<polyline points="${points.join(' ')}" fill="none" stroke="#fffdf4" stroke-linejoin="round" stroke-width="${width}"/>`).join('')}
      <path d="M0 239H250M410 239H660" stroke="#ccc9a9" stroke-width="2" stroke-dasharray="10 8"/>
      <polygon points="${lake.join(' ')}" stroke-linejoin="round" fill="#95dbdc" stroke="#73c8cc" stroke-width="2"/>
      <path d="M310 221h16m2 40h23m-46 13h9" stroke="#d5ffff" stroke-width="4"/>
    </g>
    ${treePoints.map(([x,y],i)=>`<g transform="translate(${x} ${y}) scale(${.65+i%4*.13})"><ellipse cy="7" rx="13" ry="10" fill="#a9d8b4"/><circle r="11" fill="#61ae87"/><circle cx="-2" cy="-4" r="9" fill="#80c99b"/><circle cx="-4" cy="-7" r="4" fill="#a2daaa"/></g>`).join('')}
    <g fill="#39695c" text-anchor="middle"><text x="630" y="26" font-size="16" font-weight="700">N</text><path d="M630 31l-9 23 9-5 9 5Z"/>
    <path d="M180 458v6h100v-6" fill="none" stroke="#39695c" stroke-width="2"/><text x="230" y="455" font-size="17" font-weight="600">100 米</text></g>`

function accessPaths(access){
  return access.map(pair=>`<polyline points="${pair.join(' ')}" stroke="#fffdf4" stroke-width="9" fill="none" stroke-linecap="round"/>`).join('')
}
function scene(personSpot,start,end,addresses,places,esc) {
  const network=roadNetwork(places)
  const path=network.shortest(start,end).points.join(' ')
  return `<svg viewBox="0 0 660 478" class="campus-art" role="group" aria-label="虚拟校园地图，点击建筑查看地点及距离">
    ${landscape}${accessPaths(network.access)}
    <g stroke-linecap="round" stroke-linejoin="round" fill="none">
      <polyline points="${path}" stroke="#fff" stroke-width="11"/>
      <polyline class="walking-path" points="${path}" stroke="#007967" stroke-width="7" stroke-dasharray="10 9"/>
    </g>
    ${spots.map(([id,p])=>{
      const highlighted=id===start||id===end
      return `<g class="campus-pin" data-spot="${id}" transform="translate(${p.x} ${p.y})" role="button" tabindex="0" aria-label="${p.name}" color="${colours[id]}">
        <rect class="pin-outline" x="-71" y="-49" rx="24" width="142" height="97" fill="${highlighted?'#ffffffb8':'transparent'}" stroke="${highlighted?'#08836f':'transparent'}" stroke-width="3"/>
        ${building(id)}
        <rect x="-60" y="6" width="120" height="35" rx="13" fill="${highlighted?'#086f60':'#fffef9'}"/>
        <text y="31" text-anchor="middle" font-size="22" font-weight="700" fill="${highlighted?'white':'#173e37'}">${p.name}</text>
        ${personSpot===id?'<path d="M-48 2q-24-24-14-36a17 17 0 0 1 28 0q10 12-14 36" fill="#ffb541" stroke="#fff" stroke-width="3"/><circle cx="-48" cy="-25" r="6" fill="#fff"/>':''}
      </g>`
    }).join('')}
    ${Object.entries(addresses).map(([id,p],i)=>{
      const active=id===end||id===start
      const x=Math.min(640,Math.max(20,p.x)),y=Math.min(458,Math.max(20,p.y))
      const label=esc(p.name)+'，'+p.type
      return `<g class="campus-pin" role="button" tabindex="0" data-spot="${id}" aria-label="${label}">
        <title>${label}</title>
        <line x1="${p.x}" y1="${p.y}" x2="${x}" y2="${y}" stroke="#5941a3" stroke-width="3"/>
        <circle class="pin-outline" cx="${x}" cy="${y}" r="19" fill="${id===personSpot?'#ba640b':active?'#007561':'#6954ab'}" stroke="white" stroke-width="3"/>
        <text x="${x}" y="${y+7}" text-anchor="middle" font-size="20" font-weight="700" fill="white">${i+1}</text>
      </g>`
    }).join('')}
  </svg>`
}

// Keep numbered labels apart even for a round trip or a pickup at the origin.
function routePins(stops){
  const used=[]
  const leaders=[]
  const markers=stops.map(({x,y,id},i)=>{
    const copies=stops.filter(stop=>stop.id===id)
    const offset=(copies.indexOf(stops[i])-(copies.length-1)/2)*68
    const cy=Math.min(444,Math.max(34,y))
    const offsets=[0,68,-68,136,-136,204,-204,272,-272,340,-340,408,-408,476,-476,544,-544]
    const anchor=Math.min(626,Math.max(34,x+offset))
    const [cx,py]=offsets.flatMap(dy=>offsets.map(dx=>[anchor+dx,cy+dy]))
      .find(([a,b])=>a>=34&&a<=626&&b>=34&&b<=444&&used.every(p=>Math.hypot(p.x-a,p.y-b)>=64))??[anchor,cy]
    used.push({x:cx,y:py})
    leaders.push(`<line x1="${x}" y1="${y}" x2="${cx}" y2="${py}" stroke="#385349" stroke-width="4" stroke-dasharray="6 4"/>`)
    return `<g data-stop="${i+1}" data-kind="${stops[i].kind??''}">
      <circle cx="${cx}" cy="${py}" r="28" stroke="white" stroke-width="5" fill="currentColor"/>
      <text x="${cx}" y="${py+12}" text-anchor="middle" fill="white" font-weight="800" font-size="35">${i+1}</text></g>`
  }).join('')
  return leaders.join('')+markers
}

// Arrows are oriented along the road under them, including on the lakeside loop.
function arrows(points){
  const segments=points.slice(1).map(([u,v],i)=>{
    const [x,y]=points[i],dx=u-x,dy=v-y
    return {x,y,dx,dy,length:Math.hypot(dx,dy)}
  })
  const total=segments.reduce((sum,s)=>sum+s.length,0)
  if(total<76)return ''
  const count=Math.max(1,Math.floor(total/95))
  let travelled=0,next=total/(count+1),html=''
  for(const {x,y,dx,dy,length} of segments){
    while(next<travelled+length-1e-6){
      const fraction=(next-travelled)/length
      const angle=Math.atan2(dy,dx)*180/Math.PI
      html+=`<path transform="translate(${x+dx*fraction} ${y+dy*fraction}) rotate(${angle})" d="M-5 -5L1 0L-5 5" stroke="white" stroke-width="3.5"/>`
      next+=total/(count+1)
    }
    travelled+=length
  }
  return html
}

export function routeGraphic({stops,legs,access},esc){
  const label=stops.map((p,i)=>(({start:'预计出发',pickup:'取餐',drop:'交付'})[p.kind]??['预计出发','取餐','交付'][i])+' '+p.name).join('，')
  const buildings=spots.filter(([id])=>!stops.some(s=>s.id===id)).map(([id,p])=>`<g color="${colours[id]}" transform="translate(${p.x} ${p.y})">
    ${building(id)}<text x="0" y="30" text-anchor="middle" fill="#254b40" font-weight="650" font-size="21">${p.name}</text></g>`).join('')
  const paths=legs.map(({points},i)=>{
    if(points.length<2)return ''
    const line=points.join(' ')
    return `<g data-leg="${i+1}" data-kind="${stops[i+1].kind==='pickup'?'start':stops[i+1].kind??''}" fill="none" stroke-linejoin="round" stroke-linecap="round">
      <polyline points="${line}" stroke="white" stroke-width="17"/>
      <polyline class="walking-path" points="${line}" stroke="currentColor" stroke-width="12"/>
      ${arrows(points)}
    </g>`
  }).join('')
  // Mark shared portions in both directions without displacing the route off the road.
  const out=legs[0].points
  const shared=legs.slice(1).flatMap(({points:back})=>back.slice(1).map((b,i)=>{
    const a=back[i]
    if(!out.some((p,k)=>p===b&&out[k+1]===a))return ''
    const angle=Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI
    const length=Math.hypot(b[0]-a[0],b[1]-a[1])
    return `<g transform="translate(${a.join(' ')}) rotate(${angle})">
      <path d="M0 -4H${length}" stroke="var(--finish)" stroke-width="8"/>
      <path d="M0 4H${length}" stroke="var(--start)" stroke-width="8"/>
      ${length>45?`<path d="M${length/2-4} -7l4 3-4 3M${length/2+4} 1l-4 3 4 3" stroke="white" stroke-width="3" fill="none"/>`:''}
    </g>`
  })).join('')
  return `<svg class="delivery-map" viewBox="0 0 660 478" role="img" aria-label="${esc(label)}">
    ${landscape}${accessPaths(access)}<g opacity=".7">${buildings}</g>${paths}<g class="shared-path">${shared}</g>${routePins(stops)}</svg>`
}

export function campusPanel(root,account,send,notify,esc,fillAddress) {
  let places=base
  let state,preview=null,target='F1',origin=null,focusSpot=null,saving=false
  const $=s=>root.querySelector(s)
  const editable=()=>!state.multiple&&(!state.order.requester||state.order.requester===account)&&['compose','draft'].includes(state.order.phase)
  const clock=()=>preview??state.order.time
  const position=()=>state.timetable?locate(account,clock(),state.timetable.rows,places):null
  function mount(){
    root.innerHTML=`<div class="map-top row">
        <div><h1>虚拟校园</h1><p>12 月 18 日 · 模拟校园 · 课表和预计位置仅本人可见</p></div>
        <div class="sim-time"><label>查看时间<input type="time" aria-label="查看时间" id="map-time"></label>
        <div class="presets">${['08:30','11:30','12:00','15:20'].map(t=>`<button data-time="${t}">${t}</button>`).join('')}</div></div>
      </div>
      <div class="map-grid">
        <article class="panel atlas">
          <div class="row map-head"><h2>校园分布</h2><span id="class-count"></span>
            <button hidden class="link" data-do="route">查看本单路线图</button></div>
          <p id="address-unavailable" class="hint" hidden>地址导入尚未加载。请重启 #11 网页服务后刷新。</p>
          <details id="address-tools">
            <summary>导入地址 <span id="address-count"></span></summary>
            <div class="address-body">
              <p>仅导入虚拟校园地点。以地图左上角为原点，向右 x 为 0–660，向下 y 为 0–478，单位为米。</p>
              <p>类型可填公共地点、食堂、教学楼、女宿或男宿。同名更新坐标，最多保存 30 个地址。</p>
              <div class="address-buttons">
                <button id="address-browse" class="secondary">选择文件</button>
                <input type="file" id="address-file" accept=".csv,.json,text/csv,application/json" aria-label="地址文件" hidden>
                <button id="address-template" class="link">下载 CSV 模板</button>
                <button id="address-example" class="link">填入示例</button>
              </div>
              <textarea id="address-text" aria-label="粘贴地址" maxlength="65536" placeholder="选择文件或在此粘贴 JSON 或 CSV" spellcheck="false"></textarea>
              <div class="address-buttons">
                <button class="primary" id="address-apply">确认导入地址</button>
                <button class="link" id="address-clear">清空导入地址</button>
              </div>
              <p id="address-result" role="status"></p>
            </div>
          </details>
          <div id="scene"></div>
          <div id="address-list"></div>
          <p class="legend"><i></i> 黄标为我的预计位置。新增地点按上方列表编号。点击建筑可查看距离。</p>
          <div class="measure">
            <label>起点<select id="measure-from"><option value="">我的位置</option></select></label>
            <span>→</span><label>终点<select id="measure-to"></select></label>
            <output id="metres"></output>
          </div>
          <div id="occupants"></div>
          <div id="use-address" class="address-buttons"></div>
        </article>
        <div class="map-side">
          <article class="panel timetable">
            <div class="row map-head"><h2 id="schedule-title">我的课表</h2><span id="calendar-person"></span></div>
            <div id="where" aria-live="polite"></div>
            <div id="lessons"></div>
            <div id="sim-note"></div>
            <button class="secondary" id="apply-time">设为发单时间</button>
          </article>
          <article class="panel imports">
            <div class="row map-head"><h2>模拟课表</h2><button class="link" id="template">下载 JSON 模板</button></div>
            <p id="import-count"></p>
            <p>只能导入本人 /${number(account)} 的虚拟课程。请勿导入真实课表。</p>
            <div class="buttons"><button class="primary" id="import-button">导入课表</button>
              <input type="file" id="import-file" accept=".json,application/json" aria-label="导入虚拟课表" hidden>
              <button class="link" id="restore">恢复默认课表</button></div>
            <p id="import-result" role="status"></p>
          </article>
        </div>
      </div>
      <p class="map-foot">上课时按教学楼定位。临近上课 10 分钟或下课后 15 分钟预计仍在教学楼，其余时段按饭点和宿舍估计。沿校园道路选择最短步行路线，按每分钟 75 米估算。导入地点由浅色步道接入路网。</p>`
  }
  function paint(){
    const {people,order:o}=state
    const time=clock()
    const p=people.find(p=>p.id===account)
    const loc=position()
    const from=origin||loc?.spot||'T1'
    const all=Object.entries(places)
    const extra=Object.entries(o.addresses??{})
    $('#map-time').value=time
    root.querySelectorAll('[data-time]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.time===time)))
    $('#scene').innerHTML=scene(loc?.spot,from,target,o.addresses??{},places,esc)
    $('#class-count').textContent=all.length+' 个地点'
    const options=all.map(([id,p])=>`<option value="${id}">${esc(p.name)}</option>`).join('')
    $('#measure-from').innerHTML=(loc?'<option value="">我的位置</option>':'')+options
    $('.legend').innerHTML=(loc?'<i></i> 黄标为我的预计位置。':'')+'新增地点按上方列表编号。点击建筑可查看距离。'
    $('#measure-to').innerHTML=options
    $('#address-tools').hidden=!addressTools||!o.addresses
    $('#address-unavailable').hidden=!$('#address-tools').hidden
    $('#address-count').textContent=editable()?('已添加 '+extra.length+' 个 · JSON / CSV'):'订单已锁定'
    for(const id of ['address-browse','address-example','address-text','address-apply','address-file']) $('#'+id).disabled=saving||!editable()
    $('#address-clear').disabled=!extra.length||saving||!editable()
    $('#address-list').innerHTML=extra.map(([id,p],i)=>`<button data-address="${id}" aria-pressed="${target===id}">${i+1} · ${esc(p.name)}</button>`).join('')
    $('#measure-from').value=origin||(loc?'':'T1')
    $('#measure-to').value=target
    if(loc)$('#measure-from').options[0].textContent='我的位置 · '+places[loc.spot].name
    const metres=distance(from,target,places)
    const minutes=walkMinutes(metres)
    $('#metres').innerHTML=`<b>${metres} 米</b>最短步行约 ${minutes} 分钟<span>预计 ${arrival(time,minutes)} 到达</span>`
    const spot=focusSpot||from
    const point=places[spot]
    $('#occupants').innerHTML=`<b>${esc(point.name)}</b> ${point.type??'内置地点'} · 坐标 (${point.x}, ${point.y})`
    $('#use-address').innerHTML=''
    if(o.phase==='draft' && editable() && document.querySelector('#draft')){
      if(spot.startsWith('F')) $('#use-address').innerHTML='<button class="link" data-fill="pickup">填入取餐地点</button>'
      if(!point.gender||point.gender===people.find(w=>w.id===account).gender) $('#use-address').innerHTML+='<button class="link" data-fill="place">填入交付地点</button>'
    }
    $('#calendar-person').textContent=p.name+' /'+number(account)
    $('#schedule-title').textContent=loc?'我的课表':'校园测距'
    $('#where').innerHTML=loc?`<div class="row"><b>${p.name} · ${esc(places[loc.spot].name)}</b><span>${loc.reason}</span></div>
      <p>${p.gender} · ${places[dorm(p.id)].name} · ${loc.busy?'本节课结束前不推送':('距一食堂 '+distance(loc.spot,'F1',places)+' 米，距二食堂 '+distance(loc.spot,'F2',places)+' 米')}</p>`:
      '<b>课表仅本人可见</b><p>演示其他角色时可以选择起点和终点测距，豚豚仍会自动避开上课时段。</p>'
    $('#lessons').hidden=!loc
    $('#lessons').innerHTML=(state.timetable?.rows??[]).map(c=>`<div class="lesson ${c.start<=time&&time<c.end?'in-class':''}"><time>${c.start}–${c.end}</time><b>${esc(c.course)}</b><span>${esc(c.place)}</span></div>`).join('')||'<p class="hint">今天没有课程。</p>'
    $('#sim-note').textContent='当前发单时间 '+o.time+'。'+(editable()?'查看时间只用于预览，应用后才影响推送。':'当前只能预览，订单的时间、地址和课表已锁定。')
    $('#apply-time').disabled=saving||!editable()||time===o.time
    $('#apply-time').textContent=time===o.time?'已是发单时间':'设 '+time+' 为发单时间'
    $('.imports').hidden=!loc
    $('#import-count').textContent=loc?(state.timetable.custom?'已导入我的课表':'正在使用默认课表'):''
    $('#restore').disabled=saving||!editable()||!state.timetable?.custom
    $('#import-button').disabled=saving||!editable()||!loc
  }
  async function change(data,message){
    if(saving||!editable())return
    saving=true
    try {
      if(await send(account,'campus',data)){
        if(data.time) preview=null
        if('tables' in data){
          $('#import-result').textContent=message
          $('#address-result').textContent=''
        }
        if('addresses' in data){
          $('#address-result').textContent=message
          $('#address-text').value=''
          if(data.addresses){
            target=focusSpot=Object.keys(state.order.addresses).find(k=>state.order.addresses[k].name===data.addresses[0].name)
            $('#address-tools').open=false
          }
        }
        notify(message)
      }
    } finally {saving=false;paint()}
  }
  root.addEventListener('input',event=>{
    if(event.target.id==='address-text') $('#address-result').textContent=''
  })
  root.addEventListener('change',async event=>{
    const field=event.target
    if(field.id==='map-time') preview=validTime(field.value)?field.value:null
    if(field.id==='measure-from') {origin=field.value||null;focusSpot=origin}
    if(field.id==='measure-to') {target=field.value;focusSpot=target}
    if(field.id==='address-file'){
      const file=field.files[0]
      if(!file)return
      field.value=''
      $('#address-text').value=''
      try{
        if(file.size>65536) throw Error('文件最大为 64 KB。')
        $('#address-text').value=await file.text()
        const rows=addressTools.parseAddresses($('#address-text').value)
        addressTools.mergeAddresses(state.order.addresses,rows)
        $('#address-result').textContent='已读取 '+rows.length+' 条，核对后请确认导入。'
      }catch(e){$('#address-result').textContent=e.message}
      return
    }
    if(field.id==='import-file') {
      const file=field.files[0]
      if(!file)return
      field.value=''
      try {
        if(file.size>65536) throw Error('课表文件请控制在 64 KB 以内。')
        const data=ownSchedule(JSON.parse(await file.text()),account,places)
        await change({tables:data},'已更新我的模拟课表。')
      } catch(e) {
        $('#import-result').textContent=e instanceof SyntaxError?'文件不是有效 JSON，请参考模板。':e.message
      }
    }
    paint()
  })
  root.addEventListener('keydown',event=>{
    if(event.target.matches('[data-spot]')&&['Enter',' '].includes(event.key)){
      event.preventDefault()
      event.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))
    }
  })
  root.addEventListener('click',event=>{
    const el=event.target.closest('button,[data-spot]')
    if(!el||!state||saving)return
    if(el.dataset.spot){target=focusSpot=el.dataset.spot;paint();$('#scene [data-spot="'+target+'"]').focus({preventScroll:true})}
    if(el.dataset.address){target=focusSpot=el.dataset.address;paint()}
    if(el.dataset.fill)fillAddress(el.dataset.fill,places[focusSpot||origin||position()?.spot||'T1'].name)
    if(el.id==='address-browse')$('#address-file').click()
    if(el.id==='address-example'){
      $('#address-text').value=addressTools.exampleCSV
      $('#address-result').textContent='示例包含 3 个虚拟地点。'
    }
    if(el.id==='address-template')download('豚豚-虚拟地址.csv','\uFEFF'+addressTools.exampleCSV,'text/csv;charset=utf-8')
    if(el.id==='address-clear'){
      const lessons=state.timetable?.rows??[]
      if(Object.values(state.order.addresses).some(p=>lessons.some(row=>row.place===p.name))){
        $('#address-result').textContent='课表正在使用导入的教学楼，请先更新或恢复课表。'
        return
      }
      if(confirm('清空本次演示导入的地址？内置地图会保留。'))change({addresses:null},'已清空导入地址。')
    }
    if(el.id==='address-apply'){
      try{
        const rows=addressTools.parseAddresses($('#address-text').value)
        addressTools.mergeAddresses(state.order.addresses,rows)
        $('#address-result').textContent=''
        change({addresses:rows},'已导入 '+rows.length+' 个虚拟地址。')
      }catch(e){$('#address-result').textContent=e.message}
    }
    if(el.dataset.time){preview=el.dataset.time;paint()}
    if(el.id==='apply-time') change({time:clock()},'已更新模拟发单时间')
    if(!state.timetable)return
    if(el.id==='import-button') $('#import-file').click()
    if(el.id==='restore') change({tables:null},'已恢复我的默认课表。')
    if(el.id==='template'){
      const template={[number(account)]:[{course:'模拟实验',start:'11:00',end:'11:55',place:'一教'}]}
      download('豚豚-'+number(account)+'-虚拟课表模板.json',JSON.stringify(template,null,2),'application/json')
    }
  })
  return result=>{
    if(!state||state.order.time!==result.order.time) preview=null
    state=result
    places={...base,...state.order.addresses}
    if(!places[target])target='F1'
    if(!places[origin])origin=null
    if(!places[focusSpot])focusSpot=null
    if(!$('#scene')) mount()
    paint()
  }
}
