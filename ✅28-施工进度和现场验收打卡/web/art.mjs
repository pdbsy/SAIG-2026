// All six fictional installations are drawn here, then inspected as ordinary pixels.
const scenes = [
  ['A01', '主入口门头', '入口区', '创意市集', 'RIVER FAIR', '#e54e32', '#2647d3', 'done'],
  ['A02', '签到服务台', '入口区', '签到处', 'CHECK IN', '#1749d5', '#149476', 'missing'],
  ['B01', '主舞台背景', '中心区', '主舞台', 'LIVE STAGE', '#f6c72b', '#204bb6', 'mismatch'],
  ['B02', '文创展示墙', '中心区', '灵感展', 'DESIGN LAB', '#199679', '#e36732', 'review'],
  ['C01', '休息区导视', '休闲区', '休息区', 'LOUNGE', '#804ac4', '#0c8d88', 'done'],
  ['C02', '出口指引牌', '休闲区', '出口', 'WAY OUT', '#107984', '#eab62e', 'empty'],
]

export function demoPoints() {
  return scenes.map(([code, name, zone, , , , , initial], scene) => ({
    code, name, zone, scene, initial, history: [],
    regions: [
      {x: .134, y: .159, w: .51, h: .569, name: '左侧主牌'},
      {x: .718, y: .282, w: .145, h: .448, name: '右侧导视牌'},
    ],
  }))
}

function canvas(w = 960, h = 600) {
  const element = document.createElement('canvas')
  element.width = w
  element.height = h
  return element
}

export function illustration(index, variant = 'done') {
  const [code, , , title, english, main, accent] = scenes[index]
  const panel = variant === 'mismatch' ? (index === 0 ? '#204ac5' : '#de3829') : main
  const view = canvas(), g = view.getContext('2d')
  const rect = (x,y,w,h,fill) => { g.fillStyle = fill; g.fillRect(x,y,w,h) }
  const line = (x,y,u,v,stroke,width = 1) => {
    g.strokeStyle = stroke
    g.lineWidth = width
    g.beginPath(); g.moveTo(x,y); g.lineTo(u,v); g.stroke()
  }
  const path = (d,fill) => { g.fillStyle = fill; g.fill(new Path2D(d)) }
  const disk = (x,y,r,fill) => {
    g.beginPath(); g.arc(x,y,r,0,2*Math.PI); g.fillStyle = fill; g.fill()
  }
  const text = (str,x,y,sz,fill,weight = 700) => {
    g.fillStyle = fill
    g.font = weight + ' ' + sz + 'px "Helvetica Neue", Arial, "PingFang SC", sans-serif'
    g.fillText(str,x,y)
  }
  const shade = (x,y,u,v,...colors) => {
    const gradient = g.createLinearGradient(x,y,u,v)
    colors.forEach((c,i) => gradient.addColorStop(i / (colors.length - 1), c))
    return gradient
  }
  const shadow = (x,y,w,h) => {
    g.save(); g.translate(x,y); g.scale(w,h)
    const grad = g.createRadialGradient(0,0,0,0,0,1)
    grad.addColorStop(0,'#14203364'); grad.addColorStop(1,'#1a273800')
    disk(0,0,1,grad); g.restore()
  }
  const wall = ['#e9e6df','#e7e9e9','#eae7de','#dee7df','#efe9e2','#dee8ec'][index]
  rect(0,0,960,600,shade(0,0,810,490,'#c5cccf',wall,'#c6ced1'))
  for (let x = 52; x < 960; x += 158) {
    line(x,0,x,449,'#48535638',2)
    line(x+2,0,x+2,449,'#ffffff99',2)
    for (const y of [65,405]) {
      disk(x+13,y,2,'#4e565b50'); disk(x+15,y+1,1,'#ffffff80')
    }
  }
  rect(0,421,960,20,shade(0,421,0,441,'#c1c7cb','#a1aab1'))
  rect(0,441,960,159,shade(0,441,18,599,'#afb7b7','#d2d6d7','#bfc6ca'))
  for(let x = -600; x < 1700; x += 260) line(480 + (x-480)*.34,441,x,600,'#6f777b60',1.5)
  for(const y of [460,495,560]) line(0,y,960,y,'#737d8248',2)
  for(let i=0; i<5; i++) {
    g.save(); g.transform(1,0,-.54,1,120+i*247,0)
    rect(0,0,205,442,'#fffdf43a'); g.restore()
  }
  path('M0 0H960V26L0 51Z','#4656612d')
  rect(0,0,960,12,'#555f65')
  rect(0,12,960,9,'#f6f5f0')
  for (const x of [85,326,560,796]) {
    rect(x-4,10,8,26,'#363b41')
    rect(x-17,31,34,20,'#343b42')
    rect(x-15,50,30,4,'white')
    path('M'+(x-15)+' 54l-80 210h190l-80-210Z',shade(0,52,0,235,'#fffdef54','#fffdef00'))
  }
  function plant(x, y, scale) {
    g.save(); g.translate(x,y); g.scale(scale,scale)
    shadow(-4,0,79,10)
    for(let i = 0; i < 22; i++) {
      const dx = Math.sin(i*5) * (30 + i*1.8), dy = -83 - (i*53 % 119)
      line(0,-38,dx,dy,'#39604a',2)
      g.save(); g.translate(dx,dy); g.rotate(dx*.017)
      path('M0 20Q-32 -10 0 -52Q28 -15 0 20',['#375f43','#648752','#285d46','#49794f'][i%4])
      line(0,14,0,-41,'#b3b77880',1.2); g.restore()
    }
    path('M-39 -71h78l-9 70h-60Z',shade(-39,0,39,0,'#9b9993','#eeeee8','#b0afac'))
    g.restore()
  }
  plant(43,467,.86)
  plant(915,454,.93)
  shadow(376,465,348,43)
  path('M106 112 127 95V450L106 463Z','#384363')
  rect(127,95,492,353,panel)
  rect(127,95,492,353,shade(127,95,545,427,'#ffffff14','#ffffff00','#15288626'))
  g.save()
  g.beginPath(); g.rect(127,95,492,353); g.clip()
  const ink = panel === '#f6c72b' ? '#132e67' : '#fff'
  const sun = ['#ffbf36','#ffe051','#f9f5df','#ffcd65','#ffae46','#ffe052'][index]
  disk(550,220,66,sun)
  for(let i=0;i<3;i++) {
    g.save(); g.translate(0,i*46)
    path('M98 336 C223 231 324 465 459 305 S610 216 686 196V506H98Z',
      [index===2 ? '#ec7530':'#ffffff40', index===1 ? '#4b93ff':'#ffffff6b', index===1?'#27c3b4':'#101e698c'][i])
    g.restore()
  }
  path('M161 149q11-20 23-11t24-7v9q-12 15-24 7t-23 11Zm0 14q11-20 23-11t24-7v9q-12 15-24 7t-23 11Z',ink)
  text('RIVER FAIR',219,157,19,ink,800)
  text(title,157,254,title.length===4?63:76,ink,850)
  text(english,162,294,28,ink,750)
  for(let i=0;i<4;i++) disk(506+i*21,130,4,ink)
  g.restore()
  if (variant !== 'missing') {
    shadow(765,471,111,21)
    rect(681,451,166,18,'#4d5865')
    rect(681,451,166,8,'#f6f8f8')
    path('M679 182 690 169V456L679 462Z','#3f4a5c')
    rect(690,169,139,287,accent)
    text(code,711,221,36,'white',850)
    line(711,237,805,237,'#ffffffbb',2)
    text('RIVER',712,266,17,'white')
    text('FAIR',712,286,17,'white')
    path('M714 353h58l-18-18 9-9 35 34-35 34-9-9 18-18h-58Z','white')
    rect(690,169,139,287,shade(690,169,829,456,'#ffffff24','#ffffff00','#0224472b'))
  }
  if ([0,1,3,4].includes(index)) {
    const move = [80,0,-70,37,97,0][index]
    g.save(); g.translate(move,0)
    shadow(342,503,242,26)
    rect(160,380,341,123,shade(160,380,501,497,'#fff','#f1f3f4','#d3dade'))
    path('M130 367 160 377V503L130 481Z','#a0adb5')
    path('M130 367H481L502 377H160Z','#ffffff')
    rect(160,377,341,7,'#bac1ca')
    rect(160,494,341,9,panel)
    text('RIVER FAIR',235,453,34,panel,850)
    rect(196,327,53,41,'#455164'); rect(201,331,43,33,'#f0f6ff')
    for(let i=0;i<6;i++) rect(417,357+i*2,38,2,i%2?'#c2cad9':panel)
    g.restore()
  } else {
    path('M97 447H622L648 474H68Z','#657282')
    rect(68,474,580,26,'#2b3543')
    rect(68,474,580,3,'#98a8b7')
  }
  if (variant === 'review') {
    const blurred = canvas()
    const ctx = blurred.getContext('2d')
    if ('filter' in ctx) {
      ctx.filter = 'blur(25px)'
      ctx.drawImage(view,-34,-25,1028,650)
    } else {
      // Mobile canvas versions without filter support.
      const tiny = canvas(12,8)
      tiny.getContext('2d').drawImage(view,0,0,12,8)
      ctx.drawImage(tiny,0,0,960,600)
    }
    return blurred.toDataURL('image/jpeg',.89)
  }
  return view.toDataURL('image/jpeg',.91)
}
