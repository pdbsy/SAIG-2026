// Independent print background and framing. Coordinates are expressed in the
// actual target dimensions so the print design does not move into the bleed.
function tint(a,b,t){
  const values=[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t))
  return '#'+values.map(v=>v.toString(16).padStart(2,'0')).join('')
}
function mist(c,w,h,y,color,phase){
  c.fillStyle=color
  c.beginPath();c.moveTo(-w,y+h)
  for(let i=-20;i<=120;i++){
    const x=w*i/100
    c.lineTo(x,y-h*(.055+.04*Math.sin(i*.15+phase)+.014*Math.cos(i*.46)))
  }
  c.lineTo(w*1.2,y+h);c.closePath();c.fill()
}
export function paintEdition(c,w,h,colors,seed,g){
  const [paper,ink,accent,trim]=colors
  const m=Math.min(w,h)
  const isInk=g.asset.style==='ink'
  c.save()
  c.fillStyle=paper;c.fillRect(-w,-h,w*3,h*3)
  mist(c,w,h,.34*h,tint(paper,trim,.21),.8)
  mist(c,w,h,.44*h,tint(paper,trim,.43),2.2)
  if(!isInk){
    c.fillStyle=tint(paper,trim,.32)
    c.fillRect(-w,.74*h,3*w,2*h)
  }
  c.imageSmoothingQuality='high'
  c.drawImage(g.layer,...g.crop,g.x,g.y,g.width,g.height)
  // The original illustration already includes a disk. Tint that disk once,
  // using its own coordinates instead of adding a second sun to the sky.
  if(g.asset.kind==='original' && g.asset.sun){
    const [x,y,r]=g.asset.sun
    c.fillStyle=accent;c.beginPath()
    c.arc(g.x+x*g.width/1000,g.y+y*g.height/800,r*g.width/1000,0,2*Math.PI);c.fill()
  }
  const band=h*.855
  c.strokeStyle=isInk?tint(ink,paper,.7):ink
  c.lineWidth=Math.max(.22,m*.005)
  for(let i=0;i<4;i++){
    const y=band+i*m*.018
    c.beginPath();c.moveTo(w*.09,y)
    c.bezierCurveTo(w*.28,y-m*.018,w*.37,y+m*.019,w*.53,y)
    c.bezierCurveTo(w*.68,y-m*.018,w*.79,y+m*.014,w*.91,y)
    c.stroke()
  }
  let state=seed>>>0
  const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296)
  c.fillStyle=tint(paper,ink,isInk?.14:.19)
  c.globalAlpha=.22
  for(let i=0;i<520;i++)c.fillRect(rand()*w,rand()*h,m*.003,m*.002)
  c.restore()
}
