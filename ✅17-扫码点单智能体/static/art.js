// Original menu illustrations. Small repeated strokes give the noodles, roe
// and ceramic patterns enough detail to also work at banner size.
const repeat = (n, fn) => Array.from({length:n}, (_,i)=>fn(i)).join('')
const path = (d,fill='none',stroke='currentColor',width=3) =>
  '<path d="'+d+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'"/>'
const oval = (x,y,rx,ry,fill,stroke='none',width=2) =>
  '<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'"/>'
const group = (transform, children)=>'<g transform="'+transform+'">'+children+'</g>'
const paper='#fff5d6', red='#c63621', ink='#402118', blue='#194f5d', gold='#ffc24c'
function svg(box,content) {
  return '<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="'+box+'" fill="none" color="'+ink+'" stroke-linecap="round" stroke-linejoin="round">'+content+'</svg>'
}
function star(x,y,s,c=gold) {
  return group('translate('+x+' '+y+') scale('+s+')',path('M0 -16 Q1 -2 12 0 Q1 2 0 16 Q-1 2 -12 0 Q-1 -2 0 -16',c,'none'))
}
function stamp(x,y,r) {
  return group('translate('+x+' '+y+') scale('+r+')',
     oval(0,0,24,24,red,red)+oval(0,0,20,20,'none',paper,1.5)
     +'<text text-anchor="middle" fill="'+paper+'" y="9" font-family="STSong,Songti SC,serif" font-size="27" font-weight="900">陶</text>')
}

function bowl(lift) {
  const ceramic = path('M139 254 L143 275 C160 288 247 288 260 275 L263 254Z',paper,ink,4)
    +path('M149 274Q200 287 254 274', 'none',blue,5)
    +path('M24 143 Q55 270 198 272 Q341 272 376 143Z',paper,ink,5)
    +path('M36 162 Q93 272 258 260 Q112 294 49 199Z','#e9c396','none')
    +path('M41 179C96 235 308 240 360 178 M53 197C115 250 295 252 348 197','none',blue,5)
    +repeat(14,i=> {
      const x=58+i*21.6, y=232-0.00163*(x-200)**2
      return group('translate('+x+' '+y+') rotate('+(-0.19*(x-200))+')',path('M-9 0L-3 0V-4H3V4H9','none',blue,2.6))
    })+stamp(200,236,1.18)
    +oval(200,144,178,64,paper,ink,5)+oval(200,143,164,53,'#a13e15',blue,4)
    +path('M44 140Q69 81 213 81Q315 80 358 132L346 157 Q298 199 193 196Q88 193 48 154Z','#efa53b',ink,3)
  const strand = d=>path(d,'none','#81461c',10)+path(d,'none',gold,7)+path(d,'none','#ffeb9a',2)
  const nest = repeat(8,i=>strand('M'+(51+i*5)+' '+(151+i*3.3)+' Q'+(105+i*7)+' '+(34+i*9)+' 201 '+(132+i*8)))
    + repeat(7,i=>strand('M'+(174+i*2)+' '+(171+i*3)+' Q'+(267-i*3)+' '+(36+i*11)+' '+(355-i*6)+' '+(139+i*5)))
    + repeat(6,i=>strand('M'+(94+i*13)+' '+(146+i*7)+' Q'+(137+i*15)+' '+(168+i*8)+' '+(242+i*11)+' '+(128+i*9)))
  const cucumbers=repeat(12,i=>group('translate('+(55+i*6.5)+' '+(142+Math.sin(i)*9)+') rotate('+(-25+i*2)+')',
      path('M0 0L-5 -47L1 -53L10 -1Z',i%2?'#9dbc48':'#3b864c','#215533',2.4)+path('M1 -46L5 -9','none','#e1e581',2)))
  const sauce=oval(209,138,81,31,'#6b3017',ink,3)+repeat(57,i=>{
    const t=i*2.4, r=Math.sqrt(i/57)
    return group('translate('+(210+Math.cos(t)*r*79)+' '+(135+Math.sin(t)*r*29)+') rotate('+(i*37%95)+')',
      path('M-9 -2L-6 -10L6 -8L11 1L6 9L-6 7Z',i%3?'#9d481f':'#68331c','#60240e',2)+path('M-5 -4L1 -5','none','#ed9942',2))
  })
  const roe=repeat(5,j=>repeat(7+j,i=>{
    const x=194+(i-(6+j)*.5)*10.4+Math.sin(i*9+j*2)*1.5
    const y=91+j*9+Math.pow(i-(6+j)*.5,2)*.72+Math.sin(i*3+j*2)*1.9
    return oval(x,y,6.7,6.4,i%3?'#f9621b':'#e53c19','#882810',1.8)+oval(x-1.8,y-2,2.1,1.6,'#ffe79c')
  }))
  const sprinkles=repeat(26,i=>group('translate('+(204+Math.sin(i*8)*114)+' '+(145+Math.cos(i*3.5)*28)+') rotate('+(i*25)+')',
      i%3?path('M-6 -4H6V4H-6Z','#5f9941','#25542d',1.8):oval(0,0,4,1.8,paper)))
  const chopsticks = lift ?
    path('M164 7L424 -93L428 -83L164 13Z','#832b1e',ink,4)
    +repeat(8,i=>strand('M'+(172+10*i)+' '+(10-3.75*i)+' c-32 43 39 66 '+(-18+5*i)+' 115'))
    +path('M162 20L452 -53L455 -41L162 26Z','#9c3116',ink,4)
    +path('M281 -7L439 -45M275 -32L413 -84','none','#ffac5b',2.8)
    +repeat(4,i=>path('M'+(358+i*7)+' '+(-29-i*1.75)+'l2 10M'+(352+i*7)+' '+(-65-i*2.7)+'l3 9','none',gold,3))
    +repeat(3,i=>strand('M'+(174+12*i)+' '+(46-5*i)+' q-12 -38 5 -34 q12 1 8 13'))
    :path('M228 110L357 7L363 14L234 115Z M246 111L389 37L393 47L251 116Z','#b63b22',ink,4)
     +path('M330 29l6 6M337 23l6 6M351 57l4 8M359 53l4 8','none',gold,4)
  return ceramic+nest+chopsticks+cucumbers+sauce+roe+sprinkles
}
const steam = (x,y,s)=>group('translate('+x+' '+y+') scale('+s+')',path('M0 0 C38 -60 -48 -59 2 -120 C-17 -67 54 -55 0 0',paper,'none'))
export function banner() {
  const waves = repeat(6,i=>path('M-22 '+(251+i*8)+' Q52 '+(194+i*8)+' 129 '+(238+i*8)+' T278 245 T430 232 T604 '+(229+i*8),'none','#f58945',1.6))
  const halo = oval(292,154,195,195,'#ef6332')+oval(292,154,181,181,'none','#ffad54',1.5)
  return svg('0 0 570 288',halo+waves+star(97,114,1.5)+star(114,79,.58)+star(490,130,1.1,paper)+star(523,165,.64)
    +steam(158,116,.86)+steam(192,91,.52)+steam(375,100,.45)
    +group('translate(64 43) scale(1.08) rotate(-6 200 150)',bowl(true)))
}
function soy() {
  return path('M199 76L251 4L265 12L218 84Z',paper,ink,4)
    +repeat(4,i=>path('M'+(241-i*10)+' '+(20+14*i)+'l12 10','none',red,8))
    +path('M110 80L130 255Q198 282 269 255L290 80Z','#f9cf7f',ink,5)
    +path('M116 95L136 250Q170 266 238 258L251 105Z','#ffe7a8','none')
    +path('M137 111L150 233','none',paper,11)
    +oval(200,81,90,26,paper,ink,5)+oval(200,84,78,16,'#f1bc68','#c37b38',2)
    +path('M132 84Q167 61 238 80Q277 89 210 98Q173 102 135 90Z','#fff2ca','none')
    +path('M115 128Q201 156 285 128L276 214Q201 244 124 214Z',red,ink,3)
    +path('M120 137Q201 164 281 137 M128 205Q197 232 271 206','none','#ffa850',3)
    +oval(200,182,39,39,paper)+stamp(200,182,1.45)
    +repeat(5,i=>group('translate('+(92+i*55)+' '+(253+Math.sin(i*9)*23)+') rotate('+(i*65)+')',
      oval(0,0,16,12,gold,ink,3)+path('M-8 -4Q0 -8 5 -5','none',paper,4)))
}
function egg() {
  const half = path('M-74 -2C-74 -52 -37 -106 0 -105C40 -105 75 -49 75 -1C74 51 43 77 0 77C-47 77 -74 46 -74 -2Z','#a74b20',ink,5)
    +path('M-68 -12C-68 -58 -32 -102 0 -101C34 -101 66 -52 66 -13C66 31 42 58 0 58C-40 58 -68 28 -68 -12Z','#ffe1a1','#873611',3)
    +oval(0,-2,46,45,'#e96919','#ae4614',3)
    +oval(-6,-8,38,35,'#ffac28')
    +repeat(17,i=>oval(Math.cos(i*8)*Math.sqrt(i)*9,Math.sin(i*8)*Math.sqrt(i)*8-3,3,3,i%2?'#ffda69':'#ef8321'))
    +path('M-55 -37Q-39 -77 -8 -85','none',paper,7)
  return path('M18 179Q32 275 199 275T383 179Z',blue,ink,5)
    +oval(200,176,183,80,paper,ink,5)+oval(200,174,164,63,'#daebdb',blue,4)
    +group('translate(253 128) rotate(33)',half)+group('translate(142 149) rotate(-31)',half)
    +repeat(8,i=>group('translate('+(196+Math.cos(i*5)*98)+' '+(195+28*Math.sin(i*5))+') rotate('+(i*72)+')',oval(0,0,10,5,'#a2c761','#387044',3)))
}
export function dish(id,category) {
  const art = id==='custom'?newDishArt(category):id==='tomato'?tomato():id==='egg'?egg():id==='soy'?soy():bowl(false)
  return svg('0 -6 400 312',oval(205,266,154,24,'#e8c68a')+group('translate(8 3) scale(.96)',art))
}

function newDishArt(category){
  const fill={'主食':'#efa82b','小菜':'#70a378','饮品':'#548982','热菜':'#df6246','甜品':'#cc7a86','汤品':'#6098ac'}[category]||blue
  const cloche=oval(200,223,178,51,paper,ink,5)+oval(200,214,152,34,'#ecd3a6',fill,4)
    +oval(200,63,22,21,'#f8c65a',ink,5)
    +path('M52 206C52 27 348 27 348 206Q201 265 52 206Z',fill,ink,6)
    +path('M87 169Q102 115 157 103','none',paper,10)
    +path('M54 190Q194 241 346 190','none','#f9d777',5)
    +oval(203,155,42,36,paper,ink,3)
  return cloche+path('M182 153h42q-21 32-42 0M194 145q-8-8 0-15M208 145q-8-8 0-15','none',ink,5)
}

function tomato() {
  const plate = path('M20 160Q25 270 200 281Q375 270 380 160Z',blue,ink,5)
    +oval(200,156,182,105,paper,ink,5)+oval(200,157,164,91,'#ffcc82',blue,5)
  const eggs=repeat(20,i=>{
    const t=i*2.4, r=Math.sqrt(i/20)
    return group('translate('+(198+Math.cos(t)*124*r)+' '+(142+Math.sin(t)*70*r)+') rotate('+(i*73)+')',
      path('M-34 -17Q-29 -39 -12 -28Q2 -36 9 -20Q28 -30 32 -12Q49 -7 40 11Q33 26 10 22Q5 40 -12 27Q-43 34 -30 12Q-48 -5 -34 -17Z',i%2?'#ffd155':'#ffb626','#bc651e',3)
      +path('M-24 -15Q-12 -25 0 -8T25 0','none','#fff09e',6))
  })
  const pieces=[[95,128,44],[155,78,165],[225,99,14],[287,155,-65],[199,193,22],[128,179,199]]
    .map(([x,y,r])=>group('translate('+x+' '+y+') rotate('+r+')',
      path('M-52 -20Q-47 49 20 37Q52 32 52 -20Z','#ce3321','#8f2816',3)
      +path('M-48 -20Q-35 18 0 19Q39 21 48 -20Z','#ff6933','#9c2b16',3)
      +path('M-29 -12Q-23 3 -8 4L-4 -12M15 -10L12 3Q28 3 34 -10','none','#ffb242',5)
      +path('M-36 2Q-25 19 -10 21','none','#ff9560',3))).join('')
  const herbs=repeat(16,i=>group('translate('+(196+Math.cos(i*5)*120)+' '+(136+78*Math.sin(i*6.8))+') rotate('+(i*72)+')',oval(0,0,11,5,'#a2c761','#387044',3)))
  return plate+eggs+pieces+herbs
}
