/* Three physically modeled carriers sharing one interactive WebGL scene.
 * All artwork textures originate from the caller's local, trimmed print canvases.
 */
export function createProductPreview(container) {
  const T = globalThis.THREE
  if (!T?.WebGLRenderer || !container) throw new Error('3D 预览未能加载 Three.js。')
  let renderer
  try {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })
  } catch {
    throw new Error('浏览器暂不支持 WebGL 3D 预览。')
  }
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', '三件文创产品 3D 模型。拖动旋转，滚轮或双指缩放。')
  canvas.setAttribute('role', 'img')
  canvas.tabIndex = 0
  Object.assign(canvas.style, {
    display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab'
  })
  renderer.setPixelRatio(Math.min(Math.max(globalThis.devicePixelRatio || 1, 1.5), 2))
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  container.append(canvas)

  const scene = new T.Scene()
  const studio = document.createElement('canvas')
  studio.width=1536;studio.height=1024
  const paint=studio.getContext('2d')
  const sweep=paint.createRadialGradient(540,375,33,650,420,1050)
  sweep.addColorStop(0,'#fffaf0')
  sweep.addColorStop(.6,'#eee7da')
  sweep.addColorStop(1,'#dbd2c5')
  paint.fillStyle=sweep;paint.fillRect(0,0,1536,1024)
  const backdrop=new T.CanvasTexture(studio)
  backdrop.colorSpace=T.SRGBColorSpace
  scene.background=backdrop
  const camera = new T.PerspectiveCamera(36, 1.5, 0.05, 100)
  scene.add(new T.HemisphereLight(0xfffcf6, 0xe3e5e6, 1.85))
  const key = new T.DirectionalLight(0xfffaf0, 2.0)
  key.position.set(-4.8, 6.4, 6.2)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 22 })
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  scene.add(key)
  const fill = new T.DirectionalLight(0xfff7ec, 1.05)
  fill.position.set(5, 3, -3)
  scene.add(fill)
  // Directional light casts product shadows. A soft studio contact shadow
  // lies on the horizontal plane at the physical foot of each object.
  const floor = new T.Group()
  scene.add(floor)
  function contactShade(width,depth,x,z,turn){
    const bitmap=document.createElement('canvas')
    bitmap.width=512;bitmap.height=256
    const c=bitmap.getContext('2d')
    const wash=(cx,cy,rx,ry,alpha)=>{
      c.save();c.translate(cx,cy);c.scale(rx,ry)
      const fade=c.createRadialGradient(0,0,0,0,0,1)
      fade.addColorStop(0,'rgba(63,44,27,'+alpha+')')
      fade.addColorStop(.5,'rgba(74,51,35,'+alpha*.55+')')
      fade.addColorStop(1,'rgba(74,51,35,0)')
      c.fillStyle=fade;c.fillRect(-1,-1,2,2);c.restore()
    }
    wash(286,95,222,95,.19)
    wash(259,125,185,55,.26)
    wash(256,128,153,18,.52)
    const tex=new T.CanvasTexture(bitmap)
    tex.colorSpace=T.SRGBColorSpace
    const shadow=new T.Mesh(new T.PlaneGeometry(width*1.8,depth),
      new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}))
    shadow.rotation.order='YXZ'
    shadow.rotation.x=-Math.PI/2
    shadow.rotation.y=turn
    shadow.position.set(x,.004,z)
    floor.add(shadow)
    return shadow
  }
  const shadows=[contactShade(3.2,2.1,-2.07,.22,.18),contactShade(2.42,2.8,1.7,-.16,-.19),contactShade(1.24,1.5,-.1,.89,-.13)]
  const assembly = new T.Group()
  scene.add(assembly)
  let products = []
  let focusIndex = -1, yaw = 0.075, pitch = 0.17, zoom = 1, disposed = false
  const target = new T.Vector3(0, 1.65, 0)

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
  function material(options = {}) {
    return new T.MeshStandardMaterial({ roughness: 0.82, metalness: 0, ...options })
  }
  function mesh(group, geometry, mat, x = 0, y = 0, z = 0) {
    const object = new T.Mesh(geometry, mat)
    object.position.set(x, y, z)
    object.castShadow = true
    object.receiveShadow = true
    group.add(object)
    return object
  }
  function roundedShape(w, h, radius) {
    const x = -w / 2, y = -h / 2
    const r = Math.min(radius, w / 2, h / 2)
    const shape = new T.Shape()
    shape.moveTo(x + r, y)
    shape.lineTo(x + w - r, y)
    shape.quadraticCurveTo(x + w, y, x + w, y + r)
    shape.lineTo(x + w, y + h - r)
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    shape.lineTo(x + r, y + h)
    shape.quadraticCurveTo(x, y + h, x, y + h - r)
    shape.lineTo(x, y + r)
    shape.quadraticCurveTo(x, y, x + r, y)
    shape.closePath()
    return shape
  }
  function extruded(w, h, depth, radius, bevelSize) {
    const geometry = new T.ExtrudeGeometry(roundedShape(w, h, radius), {
      depth, bevelEnabled: bevelSize > 0, bevelSize, bevelThickness: bevelSize,
      bevelSegments: 4, curveSegments: 8, steps: 1
    })
    geometry.translate(0, 0, -depth / 2)
    return geometry
  }
  function roundedFace(w, h, radius) {
    const geometry = new T.ShapeGeometry(roundedShape(w, h, radius), 8)
    const positions = geometry.attributes.position
    const coordinates = new Float32Array(positions.count * 2)
    for (let v = 0; v < positions.count; v++) {
      coordinates[v * 2] = positions.getX(v) / w + 0.5
      coordinates[v * 2 + 1] = positions.getY(v) / h + 0.5
    }
    geometry.setAttribute('uv', new T.BufferAttribute(coordinates, 2))
    return geometry
  }
  function imageTexture(image) {
    const w = image?.naturalWidth || image?.width
    const h = image?.naturalHeight || image?.height
    if (!w || !h) throw new Error('3D 打样图案未准备完成。')
    // The canvas contains the actual print image, not a separate illustration.
    const limit = Math.min(renderer.capabilities.maxTextureSize, 2048)
    const scale = Math.min(1, limit / Math.max(w, h))
    const bitmap = document.createElement('canvas')
    bitmap.width = Math.max(1, Math.round(w * scale))
    bitmap.height = Math.max(1, Math.round(h * scale))
    bitmap.getContext('2d').drawImage(image, 0, 0, bitmap.width, bitmap.height)
    const texture = new T.CanvasTexture(bitmap)
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    return texture
  }
  function ratio(spec, fallback) {
    const r = Number(spec?.width) / Number(spec?.height)
    return Number.isFinite(r) && r > 0 ? r : fallback
  }
  function fitSize(aspect, maxW, maxH) {
    const h = Math.min(maxH, maxW / aspect)
    return [h * aspect, h]
  }
  function postcard(artwork, spec) {
    const group = new T.Group()
    const [w, h] = fitSize(ratio(spec, 1.48), 3.22, 2.19)
    const paper = material({ color: 0xf2eee3, roughness: 0.93 })
    mesh(group, new T.BoxGeometry(w, h, 0.028), paper)
    mesh(group, new T.PlaneGeometry(w, h), material({ map: imageTexture(artwork), roughness: 0.92 }),
      0, 0, 0.015)
    group.position.set(-2.07, h / 2 + 0.10, 0.13)
    group.rotation.set(-0.085, 0.18, 0.052)
    return group
  }
  function fabricTexture() {
    const pattern = document.createElement('canvas')
    pattern.width = pattern.height = 256
    const ctx = pattern.getContext('2d')
    const image = ctx.createImageData(256, 256)
    let seed = 941
    for (let y = 0, px = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++, px += 4) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        const grain = (seed / 4294967296 - 0.5) * 18
        const warp = Math.cos(x * Math.PI / 2) * (y % 8 < 4 ? 8 : -4)
        const weft = Math.cos(y * Math.PI / 2) * (x % 8 < 4 ? 8 : -4)
        const value = Math.min(255,Math.round(234 + grain*1.7 + warp*1.4 + weft*1.4))
        image.data.set([value, value, value, 255], px)
      }
    }
    ctx.putImageData(image, 0, 0)
    const texture = new T.CanvasTexture(pattern)
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    texture.repeat.set(2.4, 2.4)
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    return texture
  }
  function strapGeometry(z, rise) {
    // A flat strip with real cross-section, swept along a handle's U-shaped path.
    const path = new T.CubicBezierCurve3(
      new T.Vector3(-0.74, 2.22, z),
      new T.Vector3(-0.82, rise, z + 0.06),
      new T.Vector3(0.82, rise, z + 0.06),
      new T.Vector3(0.74, 2.22, z)
    )
    const points = [], uv = [], indices = []
    const segments = 72, strapWidth = 0.17, thickness = 0.037
    for (let i = 0; i <= segments; i++) {
      const u = i / segments
      const center = path.getPoint(u)
      const tangent = path.getTangent(u).normalize()
      const normal = new T.Vector3(-tangent.y, tangent.x, 0).normalize()
      for (const [side, back] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        points.push(center.x + side * normal.x * strapWidth / 2,
          center.y + side * normal.y * strapWidth / 2, center.z + back * thickness / 2)
        uv.push((side + 1) / 2, u)
      }
    }
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < 4; j++) {
        const a = i * 4 + j, b = i * 4 + (j + 1) % 4
        const c = (i + 1) * 4 + (j + 1) % 4, d = (i + 1) * 4 + j
        indices.push(a, b, d, b, c, d)
      }
    }
    indices.push(0, 2, 1, 0, 3, 2)
    const end = segments * 4
    indices.push(end, end + 1, end + 2, end, end + 2, end + 3)
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  function seam(group, points, color = 0xb3a48d) {
    const curve = new T.CatmullRomCurve3(points.map(point => new T.Vector3(...point)))
    return mesh(group, new T.TubeGeometry(curve, 24, 0.009, 5, false),
      material({ color, roughness: 1 }))
  }
  function bagSurface(u, v, side) {
    const halfWidth = 1.18 + 0.075 * Math.sin(Math.PI * v) - Math.max(0, 0.13 - v) * 0.55
    const x = u * halfWidth
    const y = 0.05 + 2.48 * v + 0.055 * u * u * Math.pow(1 - v, 10)
      - 0.065 * (1 - u * u) * Math.pow(v, 7)
    const tension = Math.sin(Math.PI * v)
    const fold = .020 * Math.sin(15*u+3.2*v) * tension
      + (.022*Math.sin(32*u-6*v) + .014*Math.sin(52*u+5*v))*tension*Math.pow(Math.abs(u),2)
      + .025*Math.cos(14*u+13*v)*(1-v)**4 - .016*Math.cos(17*u-2*v)*v**5
      + .025*Math.sin(12*v + 6*u) * Math.abs(u)**3
    const z = side * (0.17 + 0.075 * tension * Math.cos(Math.PI * u / 2) + fold)
    return [x, y, z]
  }
  function gridSurface(point, columns = 80, rows = 64) {
    const positions = [], uv = [], indices = []
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= columns; col++) {
        const u = col / columns, v = row / rows
        positions.push(...point(u, v))
        uv.push(u, v)
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const a = row * (columns + 1) + col
        const b = a + 1, d = a + columns + 1, c = d + 1
        indices.push(a, b, d, b, c, d)
      }
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  function between(a, b, t) {
    return a.map((value, i) => value + (b[i] - value) * t)
  }
  function bagRim(group, side, edge) {
    const points = []
    for (let i = 0; i <= 16; i++) points.push(new T.Vector3(...bagSurface(i / 8 - 1, 1, side)))
    mesh(group, new T.TubeGeometry(new T.CatmullRomCurve3(points), 32, 0.024, 7, false), edge)
  }
  function tote(artwork, spec) {
    const group = new T.Group()
    const weave = fabricTexture()
    const cloth = material({ color: 0xf2e5ce, map: weave, bumpMap: weave, bumpScale: 0.012,
      roughness: 1, side: T.DoubleSide })
    const edge = material({ color: 0xe8d9bf, map: weave, bumpMap: weave, bumpScale: 0.018,
      roughness: 1, side: T.DoubleSide })
    // Sewn front/back panels, curved fabric walls, side gussets and the bottom.
    mesh(group, gridSurface((u, v) => bagSurface(2 * u - 1, v, 1)), cloth)
    mesh(group, gridSurface((u, v) => bagSurface(1 - 2 * u, v, -1)), cloth)
    for (const side of [-1, 1]) {
      mesh(group, gridSurface((u, v) => {
        const p = between(bagSurface(side, v, -side), bagSurface(side, v, side), u)
        p[0] -= 0.035 * side * Math.sin(Math.PI * u)
        return p
      }, 8, 36), cloth)
    }
    mesh(group, gridSurface((u, v) => between(
      bagSurface(2 * u - 1, 0, -1), bagSurface(2 * u - 1, 0, 1), v), 32, 8), cloth)
    const [pw, ph] = fitSize(ratio(spec, 0.833), 1.88, 1.83)
    const printMat = material({
      map: imageTexture(artwork), bumpMap: weave, bumpScale: 0.012,
      roughness: 1, polygonOffset: true, polygonOffsetFactor: -1
    })
    const print = mesh(group, gridSurface((u, v) => {
      const p = bagSurface((u - 0.5) * pw / 1.23, 0.464 + (v - 0.5) * ph / 2.48, 1)
      p[2] += 0.004
      return p
    }), printMat)
    print.castShadow = false
    // The dark inset is inside the open mouth, below the rolled top edges.
    const opening = mesh(group, roundedFace(2.22, 0.27, 0.06),
      material({ color: 0x796b53, roughness: 1 }), 0, 2.40, 0)
    opening.rotation.x = -Math.PI / 2
    for (const side of [-1, 1]) {
      bagRim(group, side, edge)
      const z = side * 0.208
      // Stitched hem under the rim and two rows of small running stitches.
      const hem=mesh(group,gridSurface((u,v)=>{
        const p=bagSurface(u*2-1,.899+v*.098,side)
        p[2]+=side*.009
        return p
      },80,10),edge)
      hem.castShadow=false
      for(const v of [.906,.985]){
        const stitch=[]
        for(let i=0;i<111;i++){
          const p=bagSurface(i/55-1,v,side)
          p[2]+=side*.017
          stitch.push(new T.Vector3(...p))
        }
        const line=new T.Line(new T.BufferGeometry().setFromPoints(stitch),
           new T.LineDashedMaterial({color:0xa39274,dashSize:.028,gapSize:.018}))
        line.computeLineDistances();group.add(line)
      }
      mesh(group, strapGeometry(z, side < 0 ? 4.02 : 3.86), cloth)
      for (const x of [-0.74, 0.74]) {
        mesh(group, new T.BoxGeometry(0.195, 0.38, 0.028), edge,
          x, 2.30, z + side * 0.025)
        const stitchZ = z + side * 0.041
        seam(group, [[x - 0.073, 2.16, stitchZ], [x + 0.073, 2.16, stitchZ],
          [x + 0.073, 2.44, stitchZ], [x - 0.073, 2.44, stitchZ], [x - 0.073, 2.16, stitchZ]])
        seam(group, [[x - 0.069, 2.18, stitchZ], [x + 0.069, 2.42, stitchZ]])
        seam(group, [[x + 0.069, 2.18, stitchZ], [x - 0.069, 2.42, stitchZ]])
      }
    }
    for (const side of [-1, 1]) {
      const points = [0.03, 0.26, 0.52, 0.78, 0.97].map(v => {
        const p = bagSurface(0.94 * side, v, 1)
        p[2] += 0.007
        return p
      })
      seam(group, points)
    }
    group.position.set(1.70, -.042, -0.16)
    group.rotation.y = -0.19
    return group
  }
  function fridgeMagnet(artwork, spec) {
    const group = new T.Group()
    const [w, h] = fitSize(ratio(spec, 1), 1.20, 1.20)
    const radius = 0.13
    mesh(group, extruded(w - 0.035, h - 0.035, 0.055, radius, 0.012),
      material({ color: 0x625c53, roughness: 0.85 }), 0, 0, -0.04)
    mesh(group, extruded(w, h, 0.105, radius, 0.018),
      material({ color: 0xf2ebe0, roughness: 0.68 }))
    mesh(group, roundedFace(w - 0.025, h - 0.025, radius - 0.012),
      material({ map: imageTexture(artwork), roughness: 0.59 }), 0, 0, 0.071)
    group.rotation.set(-0.12, -0.13, -0.075)
    group.position.set(-0.1, h / 2 + 0.06, 0.84)
    return group
  }
  function disposeObject(object) {
    const materials = new Set(), textures = new Set()
    object.traverse(child => {
      if (child.geometry) child.geometry.dispose()
      const mats = Array.isArray(child.material) ? child.material : [child.material]
      for (const mat of mats) {
        if (!mat) continue
        materials.add(mat)
        for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value)
      }
    })
    textures.forEach(texture => texture.dispose())
    materials.forEach(mat => mat.dispose())
  }
  function clearProducts() {
    for (const group of products) {
      assembly.remove(group)
      disposeObject(group)
    }
    products = []
  }
  function framedBox() {
    const group = focusIndex === -1 ? assembly : products[focusIndex]
    return group ? new T.Box3().setFromObject(group) : new T.Box3()
  }
  function redraw() {
    if (disposed) return
    products.forEach((group, index) => {
      group.visible = focusIndex === -1 || focusIndex === index
      shadows[index].visible = group.visible
    })
    const box = framedBox()
    let reach = 9.5
    if (!box.isEmpty()) {
      box.getCenter(target)
      const vertical = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
      const horizontal = vertical * camera.aspect
      // Frame the projected corners of the visible products, leaving a small
      // margin around the handles and the front edge when rotating the camera.
      const radial=new T.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
      const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
      const up=new T.Vector3().crossVectors(radial,right)
      reach=0
      for(const item of products){
        if(!item.visible)continue
        const bounds=new T.Box3().setFromObject(item)
        for(const x of [bounds.min.x,bounds.max.x])
          for(const y of [bounds.min.y,bounds.max.y])
            for(const z of [bounds.min.z,bounds.max.z]){
              const delta=new T.Vector3(x,y,z).sub(target)
              const limit=Math.max(Math.abs(delta.dot(up))/vertical,Math.abs(delta.dot(right))/horizontal)
              reach=Math.max(reach,delta.dot(radial)+limit*1.09)
            }
      }
    }
    // Desktop: put the flat, trimmed artwork beside the textile or magnet.
    // Keep the camera optically centered on the mesh by shifting the frustum.
    const width=container.clientWidth,height=container.clientHeight
    const paired=width>=660&&width/height>=(focusIndex===0?2.10:1.58)&&focusIndex>=0
    container.parentElement?.classList.toggle('paired',paired)
    if(paired){
      const fraction=focusIndex===0?.23:.19
      camera.setViewOffset(width,height,-width*fraction,0,width,height)
      if(focusIndex===0)reach*=1.23
      if(focusIndex===2)reach*=1.08
    }else if(camera.view?.enabled)camera.clearViewOffset()
    reach *= zoom
    if(focusIndex===1&&zoom<1)target.y-=Math.min(1,(1-zoom)*2)*.68
    const distanceXY = reach * Math.cos(pitch)
    camera.position.set(target.x + Math.sin(yaw) * distanceXY,
      target.y + Math.sin(pitch) * reach, target.z + Math.cos(yaw) * distanceXY)
    camera.lookAt(target)
    renderer.render(scene, camera)
  }
  function resize() {
    if (disposed) return
    const w = container.clientWidth || 690
    const h = container.clientHeight || Math.round(w * 0.67)
    camera.clearViewOffset()
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    redraw()
  }
  function setArtwork(images, specs = []) {
    if (disposed) return
    if (!Array.isArray(images) || images.length !== 3 ||
        images.some(image => !(image?.naturalWidth || image?.width) || !(image?.naturalHeight || image?.height))) {
      throw new Error('需要三件载体的完整设计图案。')
    }
    clearProducts()
    try {
      products.push(postcard(images[0], specs[0]))
      products.push(tote(images[1], specs[1]))
      products.push(fridgeMagnet(images[2], specs[2]))
      products.forEach(group => assembly.add(group))
    } catch (error) {
      clearProducts()
      throw error
    }
    resize()
  }
  function focus(index = -1) {
    if (![0, 1, 2, -1].includes(index)) return
    focusIndex = index
    zoom = 1
    redraw()
  }
  function reset() {
    yaw = 0.075
    pitch = 0.17
    zoom = 1
    redraw()
  }
  const pointers = new Map()
  function pointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    canvas.style.cursor = 'grabbing'
  }
  function pointerMove(event) {
    const old = pointers.get(event.pointerId)
    if (!old) return
    const point = { x: event.clientX, y: event.clientY }
    if (pointers.size === 1) {
      yaw -= (point.x - old.x) * 0.008
      pitch = clamp(pitch + (point.y - old.y) * 0.006, 0.03, 1.16)
    } else {
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1]
      if (other) {
        const start = Math.hypot(old.x - other.x, old.y - other.y)
        const end = Math.hypot(point.x - other.x, point.y - other.y)
        if (start > 0 && end > 0) zoom = clamp(zoom * start / end, 0.55, 2.4)
      }
    }
    pointers.set(event.pointerId, point)
    redraw()
  }
  function pointerUp(event) {
    pointers.delete(event.pointerId)
    if (!pointers.size) canvas.style.cursor = 'grab'
  }
  function zoomBy(factor) {
    zoom = clamp(zoom * factor, 0.46, 2.4)
    redraw()
  }
  function wheel(event) {
    event.preventDefault()
    const delta = event.deltaMode === 1 ? event.deltaY * 15 : event.deltaY
    zoomBy(Math.exp(delta * 0.0012))
  }
  function keyboard(event) {
    switch (event.key) {
      case 'ArrowLeft': yaw += 0.12; break
      case 'ArrowRight': yaw -= 0.12; break
      case 'ArrowUp': pitch = clamp(pitch - 0.1, 0.03, 1.16); break
      case 'ArrowDown': pitch = clamp(pitch + 0.1, 0.03, 1.16); break
      case '+': case '=': zoom = clamp(zoom * 0.91, 0.55, 2.4); break
      case '-': zoom = clamp(zoom * 1.1, 0.55, 2.4); break
      case 'Home': reset(); event.preventDefault(); return
      default: return
    }
    event.preventDefault()
    redraw()
  }
  const listeners = [
    ['pointerdown', pointerDown], ['pointermove', pointerMove],
    ['pointerup', pointerUp], ['pointercancel', pointerUp], ['lostpointercapture', pointerUp],
    ['wheel', wheel, { passive: false }], ['keydown', keyboard]
  ]
  listeners.forEach(args => canvas.addEventListener(...args))
  const observer = globalThis.ResizeObserver ? new ResizeObserver(resize) : null
  observer?.observe(container)
  if (!observer) globalThis.addEventListener('resize', resize)
  function dispose() {
    if (disposed) return
    disposed = true
    observer?.disconnect()
    if (!observer) globalThis.removeEventListener('resize', resize)
    listeners.forEach(args => canvas.removeEventListener(...args))
    pointers.clear()
    clearProducts()
    disposeObject(floor)
    backdrop.dispose()
    key.shadow.map?.dispose()
    renderer.dispose()
    canvas.remove()
  }
  resize()
  return { setArtwork, focus, reset, zoomBy, resize, dispose, canvas }
}
