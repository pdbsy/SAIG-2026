import {paintEdition} from './style_art.js'
import {editionPlate} from './lineart.js'
import {presetFor,selectedMotifs} from './provenance.js'
import {drawMotif,drawStampFrame} from './library.js'

export const defaults = [
  {title:'水墨',artStyle:'ink',description:'烟岚远影 · 水墨留白',colors:['#f7f3e8','#182c31','#bc422e','#8aa29d']},
  {title:'复古',artStyle:'retro',description:'青绿版画 · 朱红落日',colors:['#fff1cd','#112f39','#dd4f2b','#74b3a0']},
  {title:'场景',artStyle:'scene',description:'原创全景插画 · 城市光影',colors:['#f4f0df','#193b40','#b54d36','#87ada5']},
]

export function hash(text) {
  let n=2166136261
  for(const ch of text) n=Math.imul(n^ch.codePointAt(0),16777619)
  return n>>>0
}
export function random(seed) {
  let n=seed
  return ()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)
}
export function mix(a,b,t) {
  const x=parseInt(a.slice(1),16),y=parseInt(b.slice(1),16)
  return '#'+[16,8,0].map(shift=>Math.round((x>>shift&255)*(1-t)+(y>>shift&255)*t)
    .toString(16).padStart(2,'0')).join('')
}

export function newCanvas(w,h) {
  const canvas=document.createElement('canvas')
  canvas.width=Math.ceil(w);canvas.height=Math.ceil(h)
  return canvas
}

const serif='"JA Print Serif"'
export const typeface='JA Print Serif'
function lettering(c,theme,x,y,maxW,size,color,align='left',family=serif) {
  c.fillStyle=color;c.textAlign=align;c.textBaseline='middle'
  c.font='bold '+size+'px '+family
  const actual=Math.min(size,size*maxW/c.measureText(theme).width)
  c.font='bold '+actual+'px '+family
  c.fillText(theme,x,y,maxW)
  return c.measureText(theme).width
}

export function openAssetFor(design,index) {
  return presetFor(design,index)
}

// The window is defined once in trim millimetres. Only the background and
// borderless editions reach into the bleed. Preview and print share this crop.
function printWindow(spec){
  const {width:w,height:h,bleed:b=0,safe=0,product}=spec
  const m=Math.min(w,h),bag=product==='tote',mat=bag||product==='card'
  const pad=mat?Math.max(safe+m*(bag?.022:.012),m*(bag?.088:.047)):-b
  const footer=mat?Math.max(safe*2+m*.035,m*(bag?.182:.12)):-b
  return {x:pad,y:pad,width:w-2*pad,height:h-pad-footer,mat,bag}
}

function photoGeometry(asset,spec){
  const {width:w,dpi,product}=spec
  const layer=asset.image
  const [sx,sy,iw,ih]=asset.photoCrop||[0,0,layer.naturalWidth,layer.naturalHeight]
  const [fx,fy]=asset.productFocus?.[product]||asset.focus||[.5,.5]
  const {x:pad,width:maxWidth,height:maxHeight,mat,bag}=printWindow(spec)
  const width=Math.min(maxWidth,iw*25.4/dpi),height=Math.min(maxHeight,ih*25.4/dpi)
  const x=(w-width)/2,y=pad+(maxHeight-height)/2
  const ratio=Math.max(width/iw,height/ih)
  const cw=width/ratio,ch=height/ratio
  const crop=[sx+(iw-cw)*fx,sy+(ih-ch)*fy,cw,ch]
  return {asset,layer,crop,x,y,width,height,ppi:25.4/ratio,photo:true,mat,bag}
}

// Small typeless colophon, drawn in physical coordinates as part of the layout.
// It stays within the uncut paper band, away from the photographed structure.
function riverMark(c,x,y,unit,night){
  c.save();c.translate(x,y);c.scale(unit,unit)
  c.lineCap='round';c.lineJoin='round'
  c.fillStyle=night?'#ae783e':'#c1492e'
  c.beginPath()
  if(night){
    c.moveTo(0,-.81)
    c.quadraticCurveTo(.05,-.39,.56,-.32)
    c.quadraticCurveTo(.05,-.25,0,.04)
    c.quadraticCurveTo(-.05,-.25,-.56,-.32)
    c.quadraticCurveTo(-.05,-.39,0,-.81)
  }else c.arc(0,-.04,.54,Math.PI,2*Math.PI)
  c.fill()
  c.strokeStyle=night?'#976b40':'#245156';c.lineWidth=Math.max(.074,.2/unit)
  for(let i=0;i<3;i++){
    const d=[1.52,1.14,.66][i],v=i*.193+.09
    c.beginPath()
    c.moveTo(-d,v)
    c.bezierCurveTo(-.65,v-.17,-.44,v+.15,0,v)
    c.bezierCurveTo(.54,v-.15,.75,v+.14,d,v)
    c.stroke()
  }
  c.restore()
}

function drawFooter(c,spec,{x,y,height,bag},night){
  const {width:w,height:h,safe}=spec,m=Math.min(w,h)
  const room=h-y-height
  const cy=y+height+room*.48
  const unit=Math.min((bag?.054:.036)*m,(h-safe-cy)/.65)
  c.save()
  c.strokeStyle=night?'#976c3c':'#9b8052'
  c.lineWidth=Math.max(.2,m*.0021)
  c.beginPath()
  c.moveTo(x,cy);c.lineTo(w/2-unit*2.25,cy)
  c.moveTo(w/2+unit*2.25,cy);c.lineTo(w-x,cy)
  c.stroke()
  riverMark(c,w/2,cy,unit,night)
  c.restore()
}

function drawPhotograph(c,g,spec,bleed){
  const {layer,crop,x,y,width,height,mat,bag,asset}=g
  const w=spec.width,h=spec.height,m=Math.min(w,h),night=asset.id==='DRAW-12'
  c.save()
  c.imageSmoothingEnabled=true
  c.imageSmoothingQuality='high'
  if(mat){
    c.fillStyle=night?'#f8f4e9':'#fcf7e9'
    c.fillRect(-bleed,-bleed,w+bleed*2,h+bleed*2)
  }
  const windowPath=(outset=0)=>{
    const p=new Path2D(),l=x-outset,r=x+width+outset,t=y-outset,b=y+height+outset
    if(bag){
      const radius=Math.min((r-l)/2,(b-t)*.49)
      p.moveTo(l,b);p.lineTo(l,t+radius)
      p.ellipse(w/2,t+radius,(r-l)/2,radius,0,Math.PI,2*Math.PI)
      p.lineTo(r,b);p.closePath()
    }else p.rect(l,t,r-l,b-t)
    return p
  }
  c.save()
  if(bag)c.clip(windowPath())
  c.drawImage(layer,...crop,x,y,width,height)
  c.restore()
  if(mat){
    c.strokeStyle=night?'#976c3c':'#9b8052'
    c.lineWidth=Math.max(.2,m*.0021)
    if(bag)c.stroke(windowPath(m*.018))
    drawFooter(c,spec,g,night)
  }
  c.restore()
}

export function materialGeometry(design,index,spec){
  const asset=openAssetFor(design,index)
  if(!asset)return null
  if(asset.style==='scene')return photoGeometry(asset,spec)
  const layer=editionPlate(asset,design.ideas[index].colors)
  const {width:w,height:h,bleed=0,dpi}=spec
  if(!layer.hasSubject)return {asset,layer,crop:null}
  const {width:iw,height:ih}=layer
  const desired=Math.min(w*1.01,h*.72*iw/ih)
  const ratio=Math.min(desired/iw,25.4/dpi)
  const width=ratio*iw,height=ratio*ih
  const x=(w-width)/2,y=(h-height)/2
  return {asset,layer,crop:[0,0,iw,ih],x,y,width,height,ppi:25.4/ratio}
}

function composeMotifs(c,assets,w,h,safe,colors,subjectId){
  const m=Math.min(w,h),guard=Math.max(safe,m*.038)
  const reserved=[]
  for(const asset of assets){
    if(['MOTIF-03','MOTIF-09','MOTIF-10'].includes(asset.id)){
      // Geometric motifs form a repeatable narrow band. Each component keeps
      // its original aspect ratio and visible relief, never a raster sticker.
      const side=m*.105,step=side*1.06
      const band=reserved.length%2===0?guard:Math.max(guard,h-guard-side)
      const count=Math.max(2,Math.floor((w-2*guard)/step))
      const bandWidth=count*step-step+side
      for(let i=0;i<count;i++)drawMotif(c,asset.id,(w-bandWidth)/2+i*step,band,side,side,colors)
      reserved.push(asset.id)
    }
  }
  const accentAssets=assets.filter(asset=>!reserved.includes(asset.id))
  const corners=[{x:guard,y:h-guard-m*.20},{x:w-guard-m*.20,y:h-guard-m*.20},{x:guard,y:guard},{x:w-guard-m*.20,y:guard}]
  const placed=new Set()
  for(const asset of accentAssets){
    // Prefer positions that relate to the motif: cloud/solar at the sky,
    // lamp, flowers and boat at ground or water level. Other items use a free corner.
    const preferences=asset.id==='MOTIF-05'?[2,3,0,1]:asset.id==='MOTIF-11'?[3,2,1,0]:asset.id==='MOTIF-04'?[1,0,3,2]:[0,1,2,3]
    const slot=preferences.find(index=>!placed.has(index));if(slot===undefined)continue
    placed.add(slot)
    const box=corners[slot],size=m*.20
    let x=box.x,y=box.y
    if(reserved.length){const top=slot>=2;if(top)y+=m*.105;else if(reserved.length>1)y-=m*.105}
    if(asset.id==='MOTIF-08'&&subjectId==='DRAW-02'&&slot===0){
      x+=m*.15
      y-=m*.054
    }
    if(asset.id==='MOTIF-04')drawMotif(c,asset.id,x-size*.12,y+size*.18,size*1.12,size*.76,colors)
    else drawMotif(c,asset.id,x,y,size,size,colors)
  }
}

export function drawArt(design,index,spec,scale=0,withBleed=false) {
  const {theme,seed,ideas}=design
  const variant=ideas[index],colors=variant.colors
  const [paper,ink]=colors
  const geometry=materialGeometry(design,index,spec)
  const {width:w,height:h,safe}=spec
  const m=Math.min(w,h),bleed=withBleed?spec.bleed:0
  const rate=scale?scale/Math.max(w,h):spec.dpi/25.4
  const fullW=spec.width+bleed*2,fullH=spec.height+bleed*2
  const canvas=newCanvas(fullW*rate,fullH*rate)
  const c=canvas.getContext('2d',{willReadFrequently:!scale})
  c.fillStyle=paper;c.fillRect(0,0,canvas.width,canvas.height)
  c.scale(canvas.width/fullW,canvas.height/fullH)
  c.translate(bleed,bleed)
  const motifs=selectedMotifs(design,index)
  if(geometry?.photo)drawPhotograph(c,geometry,spec,bleed)
  else if(geometry?.crop)paintEdition(c,w,h,colors,hash(theme+':'+seed+':'+index),geometry)
  if(variant.pattern){
    const pat=variant.pattern.image,t=m*.078
    for(let j=0;j<2;j++){
      c.save();c.globalAlpha=.6
      c.beginPath();c.rect(j?w-t*.45:-bleed,-bleed,t*.45+bleed,fullH);c.clip()
      const cols=Math.ceil(bleed/t)+1
      for(let a=0;a<cols;a++)for(let y=-bleed;y<h+bleed;y+=t)c.drawImage(pat,(j?w-t*.45:-t*.55)+(j?1:-1)*a*t,y,t,t)
      c.restore()
    }
  }
  c.save()
  const framed=motifs.some(asset=>asset.id==='MOTIF-12')
  const inset=framed?Math.max(safe,m*.054):safe
  composeMotifs(c,motifs.filter(asset=>asset.id!=='MOTIF-12'),w,h,inset,colors,geometry?.asset.id)
  c.restore()
  if(geometry?.asset.showTitle){
    const guard=Math.max(.07*m,safe+.006*m)
    lettering(c,theme,w/2,guard+m*.035,w-guard*2,m*.075,ink,'center')
  }
  if(framed)drawStampFrame(c,w,h,colors,bleed)
  c.resetTransform()
  return canvas
}
