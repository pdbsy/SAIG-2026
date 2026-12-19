// Map the selected image to a deterministic printing plate using its own
// pixel colours. The same algorithm applies to indigenous illustrations and
// user-imported images. It does not use photographic landmarks or masks.
const cache = new WeakMap()
function rgb(hex) {
  return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
}
function blend(a,b,t) {
  return a.map((v,i)=>Math.round(v+(b[i]-v)*t))
}
function clamp(t) {
  return Math.max(0,Math.min(1,t))
}
export function editionPlate(asset,colors){
  const image=asset.image
  const key=[asset.style,asset.density,...colors].join('/')
  let variants=cache.get(image)
  if(!variants){variants=new Map();cache.set(image,variants)}
  if(variants.has(key))return variants.get(key)
  const layer=document.createElement('canvas')
  const scale=Math.min(1,2800/image.naturalWidth,Math.sqrt(6000000/(image.naturalWidth*image.naturalHeight)))
  layer.width=Math.max(1,Math.round(image.naturalWidth*scale))
  layer.height=Math.max(1,Math.round(image.naturalHeight*scale))
  const ctx=layer.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(image,0,0,layer.width,layer.height)
  const w=layer.width,h=layer.height,data=ctx.getImageData(0,0,w,h)
  const pixels=data.data
  const [paper,ink,accent,trim]=colors.map(rgb)
  const warm=[ink,blend(ink,accent,.58),accent,blend(accent,paper,.5),paper]
  const cool=[ink,blend(ink,trim,.53),trim,blend(trim,paper,.55),paper]
  const wash=[0,0,0]
  let covered=0
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2]
      const light=(r*.22+g*.68+b*.10)/255
      const guard=Math.min(x/w,1-x/w,y/h,1-y/h)
      const edge=clamp(guard/.03)
      let value=ink,alpha
      if(asset.style==='ink'){
        const darkness=clamp((.94-light)*1.3)
        // The six-million-pixel plate should not allocate an array per pixel.
        for(let ch=0;ch<3;ch++)wash[ch]=Math.round(trim[ch]+(ink[ch]-trim[ch])*darkness)
        value=wash
        alpha=edge*(.20*darkness+.8*darkness*darkness)
      }else if(asset.style==='silhouette'){
        alpha=edge*clamp((.72-light)*3)
      }else{
        const group=r>b*1.1&&r>g*1.05?warm:cool
        const bucket=Math.max(0,Math.min(4,Math.floor(light*5)))
        value=group[bucket]
        alpha=edge*(asset.style==='line'?1-light*.55:.98)
      }
      const a=Math.round(pixels[i+3]*alpha)
      for(let ch=0;ch<3;ch++)pixels[i+ch]=value[ch]
      pixels[i+3]=a
      if(a>16)covered++
    }
  }
  ctx.putImageData(data,0,0)
  layer.hasSubject=covered>0
  variants.set(key,layer)
  if(variants.size>2)variants.delete(variants.keys().next().value)
  return layer
}
export function materialLayer(source,colors,options={}){
  return editionPlate({...source,style:options.style||'line',density:options.density||'medium'},colors)
}
