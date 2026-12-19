// Product photographs are not required. These procedural mockups are solely for preview.
import {newCanvas, random} from './art.js'

function shade(c,shape,fill,blur=0,x=0,y=0,opacity=.27) {
  c.save()
  if(blur) {
    const k=c.getTransform().a
    c.shadowColor='rgba(42,29,13,'+opacity+')'
    c.shadowBlur=k*blur;c.shadowOffsetX=k*x;c.shadowOffsetY=k*y
  }
  c.fillStyle=fill;c.fill(shape)
  c.restore()
}
function path(x,y,w,h,r=0) {
  let p=new Path2D();p.roundRect(x,y,w,h,r);return p
}
function grad(c,x,y,u,v,stops) {
  const g=c.createLinearGradient(x,y,u,v)
  stops.forEach(([k,col])=>g.addColorStop(k,col))
  return g
}
function texture(c,rand,fabric=false) {
  const a=newCanvas(420,420),b=a.getContext('2d')
  let image=b.createImageData(420,420)
  for(let i=0;i<image.data.length;i+=4) {
    const x=i/4%420,y=Math.floor(i/4/420)
    const weave=fabric?(Math.cos(x*Math.PI*.5)+Math.cos(y*Math.PI*.5))*13:0
    const value=145+100*(rand()-.5)+weave
    image.data[i]=image.data[i+1]=image.data[i+2]=value
    image.data[i+3]=fabric?67:17
  }
  b.putImageData(image,0,0)
  const pat=c.createPattern(a,'repeat')
  pat.setTransform(new DOMMatrix().scale(.5,.5))
  return pat
}
function fit(i,w,h) {
  const s=Math.min(w/i.width,h/i.height)
  return [s*i.width,s*i.height]
}
function paper(c,img,grain) {
  c.save();c.translate(373,351);c.rotate(-.127)
  const [w,h]=fit(img,576,433)
  const box=path(-w/2-22,-h/2-22,w+44,h+44,2)
  shade(c,box,'#c3b495',35,13,21,.29)
  shade(c,box,'#eadfc8',6,3,5,.44)
  c.translate(-1,-3);shade(c,box,'#fffaf0')
  c.drawImage(img,-w/2,-h/2,w,h)
  shade(c,box,grad(c,-w/2,-h/2,w/2,h/2,[[0,'#ffffff1e'],[1,'#5730000c']]))
  shade(c,box,grain)
  c.restore()
}
function magnet(c,img) {
  c.save();c.translate(518,674);c.rotate(.135)
  const [w,h]=fit(img,211,211),x=-w/2,y=-h/2
  const box=path(x-3,y-3,w+6,h+6,19)
  shade(c,box,'#392e24',22,9,16,.42)
  shade(c,box,'#584e43',5,3,6,.43)
  for(let i=0;i<6;i++){c.translate(-.3,-1.3);shade(c,box,i===5?'#fff7e5':'#544534')}
  c.clip(path(x,y,w,h,16));c.drawImage(img,x,y,w,h)
  shade(c,box,grad(c,x,y,-x/2,-y,[[0,'#ffffff47'],[.39,'#fff8df0c'],[.41,'#ffffff20'],[1,'#3823000d']]))
  c.lineWidth=2.4;c.strokeStyle='#ffffff94';c.stroke(path(x+2,y+2,w-4,h-4,15))
  c.restore()
}
function bag(c,img,fabric,r) {
  c.save();c.translate(1027,497);c.rotate(.071)
  const stitch=(p,color,w,dots=[])=>{
    c.lineWidth=w;c.strokeStyle=color;c.setLineDash(dots);c.stroke(p);c.setLineDash([])
  }
  // Woven double handles, one receding behind the other.
  for(let j=1;j>=0;j--) {
    const strip=new Path2D(j?
      'M-133 -220 C-111 -368 -70 -444 5 -442 C109 -439 124 -317 109 -202':
      'M-130 -215 C-138 -381 -94 -441 -17 -441 C80 -441 125 -368 137 -210')
    c.save()
    c.shadowColor='#503b2370';c.shadowBlur=19;c.shadowOffsetX=9;c.shadowOffsetY=14
    stitch(strip,'#a38b68',44)
    c.restore()
    stitch(strip,grad(c,-135,-204,115,-414,[[0,'#bba784'],[.33,'#fff7e0'],[.68,'#dbc7a6'],[1,'#fcf6e1']]),42)
    stitch(strip,fabric,42)
    stitch(strip,'#61492f36',37);stitch(strip,'#f2e6ca',34)
    stitch(strip,fabric,34)
    if(j)stitch(strip,'#4537253b',42)
  }
  const body=new Path2D('M-289 -267 Q-218 -272 -111 -266 Q-25 -263 61 -267 Q220 -271 281 -264 L287 -230 Q280 -37 286 102 Q291 238 288 261 Q281 285 240 286 Q112 284 0 288 Q-136 283 -251 288 Q-282 287 -287 261 Q-292 110 -286 23 Q-284 -58 -289 -267Z')
  shade(c,body,'#b7a688',43,26,25,.29)
  shade(c,body,'#d3c29f',10,6,8,.36)
  c.save();c.clip(body)
  const linen=grad(c,-290,-66,290,-79,[[0,'#a7977b'],[.014,'#fbf4e4'],[.021,'#efe2c9'],[.065,'#f7efdc'],
    [.16,'#e3d3b3'],[.225,'#f4e9d2'],[.33,'#f9efda'],[.62,'#f5ebd6'],[.77,'#eee1c5'],[.88,'#fbf3df'],
    [.94,'#e4d6bd'],[.977,'#d9c9ad'],[.994,'#ecdcc1'],[1,'#b7a17f']])
  shade(c,body,linen)
  // Soft seams, top hem, edge folds and hook stitches.
  const hem=new Path2D('M-290 -215 Q-103 -211 16 -215 Q186 -219 289 -213')
  shade(c,body,grad(c,0,-269,1,286,[[0,'#715c2c42'],[.012,'#ffffff26'],[.08,'#ffffff04'],[.096,'#482d111b'],[.108,'#ffffff22'],[.36,'#ffffff09'],[.87,'#78512103'],[.96,'#452c0a16'],[.98,'#fff2d655'],[1,'#63472158']]))
  stitch(hem,'#79613254',1.6,[4,3])
  for(const x of [-133,126]){
    const tab=path(x-21,-274,42,55,4)
    shade(c,tab,'#c7b391',5,2,3,.16);shade(c,tab,'#f3e7ce')
    stitch(path(x-16,-264,32,41,2),'#9f865b9c',1.2,[3,2])
    const p=new Path2D()
    p.moveTo(x-16,-264);p.lineTo(x+16,-223);p.moveTo(x-16,-223);p.lineTo(x+16,-264)
    stitch(p,'#85735288',1.3,[3,2])
  }
  for(let i=0;i<20;i++){
    c.save()
    const x=(i%2?1:-1)*(171+r()*135)
    c.translate(x,i%3?276:-220);c.rotate((i%3?0:Math.PI)+(r()-.5)*1.5)
    c.scale(.24+r()*.46,.22+r()*.65)
    c.fillStyle=grad(c,-30,0,30,0,[[0,'#58432900'],[.47,'#76592418'],[.62,'#fff9ec31'],[1,'#fff9e600']])
    c.fill(new Path2D('M-41 0 Q-12 -38 -4 -174 Q4 -34 30 0 Z'));c.restore()
  }
  const [w,h]=fit(img,376,384)
  c.globalCompositeOperation='multiply';c.drawImage(img,-w/2,21-h/2,w,h);c.globalCompositeOperation='source-over'
  shade(c,body,fabric)
  c.restore()
  c.restore()
}
function branches(c,r) {
  c.save()
  c.filter='blur(14px)';c.globalAlpha=.16
  c.fillStyle='#49472b';c.strokeStyle=c.fillStyle
  for(const side of [0,1]) {
    c.save()
    if(side){c.translate(1472,748);c.rotate(Math.PI+.36)}
    else{c.translate(-45,42);c.rotate(.25)}
    for(let i=0;i<5;i++){
      c.save();c.rotate((i-2)*.48);c.beginPath();c.moveTo(-75,-17)
      c.quadraticCurveTo(140,10,270,-50);c.lineWidth=6;c.stroke()
      for(let j=0;j<13;j++){
        c.beginPath();c.ellipse(25+j*23,-j*j*.36+(j%2?50:-50),50+r()*38,13+r()*9,j%2?.89:-1.1,0,2*Math.PI);c.fill()
      }
      c.restore()
    }
    c.restore()
  }
  c.restore()
}

export function scene(images) {
  const out=newCanvas(2592,1530),c=out.getContext('2d'),rand=random(486)
  c.scale(1.8,1.8)
  c.fillStyle=grad(c,100,0,1130,1010,[[0,'#ded4c3'],[.33,'#f3eadb'],[.83,'#e2d7c4'],[1,'#ccc2b2']])
  c.fillRect(0,0,1440,850)
  const grain=texture(c,rand),fabric=texture(c,rand,true)
  c.fillStyle=grain;c.fillRect(0,0,1440,850)
  c.fillStyle='#6456362e'
  for(let i=0;i<3300;i++)c.fillRect(rand()*1440,rand()*850,rand()*1.9,rand()*1.1)
  branches(c,rand)
  bag(c,images[1],fabric,rand);paper(c,images[0],grain);magnet(c,images[2])
  c.fillStyle=grad(c,0,0,650,710,[[0,'#4231191a'],[.31,'#6b431300'],[.65,'#fffbe114'],[1,'#00000000']])
  c.fillRect(0,0,1440,850)
  return out
}
