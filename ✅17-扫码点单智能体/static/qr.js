// QR Model 2, version 4-M or 6-L, mask 0. Both have two blocks with
// 18 parity bytes each. All encoding stays inside the owner's browser.
function multiply(a,b) {
  let product=0
  while(b) {
    if(b&1)product^=a
    b>>=1
    a=(a<<1)^((a&128)?0x11d:0)
  }
  return product
}

function parity(data) {
  let generator=[1], root=1
  for(let i=0;i<18;i++) {
    const next=[...generator,0]
    generator.forEach((c,j)=>next[j+1]^=multiply(c,root))
    generator=next
    root=multiply(root,2)
  }
  const block=[...data,...Array(18).fill(0)]
  for(let i=0;i<data.length;i++) {
    const lead=block[i]
    generator.forEach((c,j)=>block[i+j]^=multiply(lead,c))
  }
  return block.slice(data.length)
}

function codewords(url,capacity) {
  const input=Array.from(url,c=>c.charCodeAt(0))
  const bytes=[0x40 | input.length>>4]
  let left=(input.length&15)<<4
  for(const c of input) {
    bytes.push(left|(c>>4))
    left=(c&15)<<4
  }
  bytes.push(left)
  for(let i=0;bytes.length<capacity;i++)bytes.push(i%2?17:236)
  const a=bytes.slice(0,capacity/2), b=bytes.slice(capacity/2)
  const interleave=(u,v)=>u.flatMap((value,j)=>[value,v[j]])
  return [...interleave(a,b),...interleave(parity(a),parity(b))]
}

export function qrSvg(url) {
  const lan=/^https?:\/\/[\d.]+:\d+\/join\/[A-Za-z0-9_-]+$/.test(url)
  const hosted=/^https:\/\/[a-z0-9.-]+\/join\/[A-Za-z0-9_-]+$/.test(url)
  // The hosted ordering QR contains only the current site's root URL.
  const shop=typeof document!=='undefined'&&document.body?.hasAttribute('data-hosted')&&
    url===location.origin+'/'&&/^https?:\/\/[a-z0-9.-]+(?::[0-9]+)?\/$/.test(url)
  if(!(lan||hosted||shop)||url.length>134)
    throw new Error('手机链接格式无效，请重新开启。')
  const n=url.length>62?41:33
  const grid=Array.from({length:n},()=>Array(n).fill(null))
  const set=(x,y,b)=>{if(x>=0&&y>=0&&x<n&&y<n)grid[y][x]=!!b}
  for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
  for(const [x,y] of [[3,3],[n-4,3],[3,n-4],[n-7,n-7]]) {
    const radius=x===n-7?2:4
    for(let i=-radius;i<=radius;i++)for(let j=-radius;j<=radius;j++){
      const r=Math.max(Math.abs(i),Math.abs(j))
      set(x+i,y+j,radius===4?r!==2&&r!==4:r!==1)
    }
  }
  const bit=i=>((n===33?0x5412:0x77c4)>>i)&1
  for(let i=0;i<6;i++)set(8,i,bit(i))
  set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8))
  for(let i=9;i<15;i++)set(14-i,8,bit(i))
  for(let i=0;i<8;i++)set(n-1-i,8,bit(i))
  for(let i=8;i<15;i++)set(8,n-15+i,bit(i))
  set(8,n-8,1)

  const bytes=codewords(url,n===33?64:136)
  let index=0, up=true
  for(let right=n-1;right>0;right-=2){
    if(right===6)right--
    for(let i=0;i<n;i++)for(let dx=0;dx<2;dx++){
      const x=right-dx,y=up?n-1-i:i
      if(grid[y][x]!==null)continue
      const data=(bytes[index>>3]>>(7-(index%8)))&1
      set(x,y,data^((x+y)%2===0))
      index++
    }
    up=!up
  }
  let path=''
  grid.forEach((row,y)=>row.forEach((fill,x)=>{if(fill)path+=`M${x+4} ${y+4}h1v1h-1z`}))
  return `<svg role="img" aria-label="手机进店二维码" data-url="${url}" viewBox="0 0 ${n+8} ${n+8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="black" d="${path}"/></svg>`
}
