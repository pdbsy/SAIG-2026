'use strict';
// 场地坐标 (x,y) 分米 -> Three.js 右手坐标 (x,高度,z) 米，入口位于 +z。
// 离屏 WebGL 与预览、高清导出共用一套场景。没有常驻动画循环。
const Studio=(()=>{
  const {paper,pool,gradient,panel,images}=StageGraphics;
  const {by,clamp,pillars,seatPositions}=Layout;
  const W=1200,H=760;
  const poses={
    audience:[0,0,1],overview:[-23,35,1],edit:[0,78,1]
  };
  const presets=Object.fromEntries(Object.entries(Layout.styles).map(([k,t])=>[k,t[0]]));
  const mode=s=>s.view||(s.photo?'photo':'audience');
  const orbit=s=>s.orbit||poses[mode(s)]||poses.audience;
  let gpu,failed=false,world,revision=0;
  function available(){
    if(gpu||failed)return !!gpu&&!failed;
    try{
      const cv=document.createElement('canvas');
      const context=cv.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:false});
      if(!context||!window.THREE)throw Error('WebGL2');
      gpu=new THREE.WebGLRenderer({canvas:cv,context,antialias:true});
      gpu.shadowMap.enabled=true;gpu.shadowMap.type=THREE.PCFSoftShadowMap;
      gpu.shadowMap.autoUpdate=false;
      cv.addEventListener('webglcontextlost',e=>{
        e.preventDefault();failed=true;revision++;release();
        window.dispatchEvent(new Event('stage-context'));
      });
      cv.addEventListener('webglcontextrestored',()=>{
        failed=false;revision++;window.dispatchEvent(new Event('stage-context'));
      });
    }catch{failed=true;}
    return !failed;
  }
  function release(){
    if(!world)return;
    for(const item of world.resources)item.dispose();
    world=null;
  }
  // 确定性的表面织纹；导出与回读项目时避免随机跳变。
  function noise(c,level){
    const img=c.getImageData(0,0,c.canvas.width,c.canvas.height);
    let seed=1337;
    for(let i=0;i<img.data.length;i+=4){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const a=level*(seed/4294967296-.5);
      for(let j=0;j<3;j++)img.data[i+j]+=a;
    }
    c.putImageData(img,0,0);
  }
  function ground(s,out,w,d){
    const c=paper(1536,Math.round(1536*d/w)),k=c.canvas.width/w;
    c.scale(k,k);
    c.fillStyle=out?'#d9c7ad':'#202334';c.fillRect(0,0,w,d);
    if(out){
      for(let j=0;j<d/.9;j++)for(let i=-1;i<w/1.5;i++){
        const x=1.5*i+.75*(j%2),z=j*.9;
        c.fillStyle=['#f2e4ce','#f8ead6','#f5e5cc','#f7e7d4'][(i+1+7*j)%4];
        c.fillRect(x,z,1.484,.89);c.fillStyle='#fffcf277';c.fillRect(x,z,1.49,.012);
      }
      for(let i=0;i<320;i++){
        const t=i*6.243+Math.sin(i),x=w*.5+w*.56*Math.sin(t),z=d*.54+d*.41*Math.cos(i*8.2);
        pool(c,x,z,.35+Math.cos(i)*.23,.52,'#36525713');
      }
    }else{
      const [,,accent]=Layout.themes[s.theme];
      pool(c,w*.5,d*.55,w*.56,d*.64,'#909fc34a');
      pool(c,w*.5,d*.25,w*.49,d*.32,accent+'96');
      for(let i=0;i<=6;i++){
        pool(c,w*i/6,3,.75,6,'#fbbb633c');
        if(i===0||i===6)pool(c,w*i/6,d*.5,2,d*.7,'#ed97333b');
      }
      for(const x of [w/2-s.aisle/20,w/2+s.aisle/20]){
        c.fillStyle='#d6b78587';c.fillRect(x,Layout.path(s).y/10,.015,d);
      }
    }
    for(const p of [...s.points,...pillars(s)]){
      const x=p.x/10,z=p.y/10,a=p.w/10,b=p.d/10;
      if('XY'.includes(p.id))continue;
      if('LR'.includes(p.id)){
        for(const seat of seatPositions(s,p)){
          const X=seat.x/10,Z=seat.y/10;
          pool(c,X,Z,.54,.5,out?'#4936276b':'#040310ec');
          for(const u of [-.20,.20])for(const v of [-.18,.18])pool(c,X+u,Z+v,.09,.09,'#080513b9');
        }
      }else{
        c.save();c.shadowColor='#0a0509ea';c.shadowBlur=28;
        c.fillStyle='#140b137a';c.fillRect(x,z,a,b);c.restore();
        if(!out&&p.id==='S'){
          pool(c,x+a*.5,z+b,a*.65,1.3,'#ebb58361');
          c.fillStyle=gradient(c,0,z+b,0,z+b+.6,'#ffcb8275','#ffcb8200');c.fillRect(x,z+b,a,.6);
        }
      }
    }
    noise(c,out?13:23);return c.canvas;
  }
  function fluting(w,h){
    const c=paper(1536,480);
    c.fillStyle=gradient(c,0,0,0,480,'#201910','#483227','#694835','#251812');
    c.fillRect(0,0,1536,480);
    for(let x=0;x<=1536;x+=256){
      pool(c,x,40,140,380,'#ffbc67b0');pool(c,x,480,120,240,'#ffad49a0');
    }
    const spacing=1536/Math.ceil(w/.105);
    for(let x=0;x<1536;x+=spacing){
      c.fillStyle=gradient(c,x,0,x+spacing,0,'#0c0603ea','#100603eb','#f3c28259','#45190029');
      c.fillRect(x,0,spacing,480);
    }
    noise(c,13);return c.canvas;
  }
  function build(s,signature){
    release();
    const T=THREE,scene=new T.Scene(),camera=new T.PerspectiveCamera(42,W/H,.055,260);
    const w=s.w/10,d=s.d/10,h=s.h/10,out=s.key==='b',resources=new Set();
    const cutaway=mode(s)!=='audience',shell=new T.Group();
    scene.add(shell);
    world={scene,camera,w,d,h,out,signature,resources,shell,chairs:0,lamps:0};
    const own=a=>{resources.add(a);return a;};
    const body=own(new T.BoxGeometry()),plane=own(new T.PlaneGeometry());
    const materials=new Map();
    function mat(col,lit=true){
      if(typeof col!=='string')return col;
      const key=col+lit;
      if(!materials.has(key)){
        const C=lit?T.MeshLambertMaterial:T.MeshBasicMaterial;
        materials.set(key,own(new C({color:col})));
      }
      return materials.get(key);
    }
    function mapped(source,lit=false){
      const t=own(new T.CanvasTexture(source));t.colorSpace=T.SRGBColorSpace;
      t.anisotropy=Math.min(8,gpu.capabilities.getMaxAnisotropy());
      return own(lit?new T.MeshLambertMaterial({map:t}):new T.MeshBasicMaterial({map:t}));
    }
    function block(x,y,z,a,b,f,col,cast=false,parent=scene){
      const item=new T.Mesh(body,mat(col));item.position.set(x,y,z);item.scale.set(a,b,f);
      item.receiveShadow=item.castShadow=cast;parent.add(item);return item;
    }
    function surface(x,y,z,a,b,col,rx=0,ry=0,parent=scene){
      const item=new T.Mesh(plane,mat(col));item.position.set(x,y,z);
      item.scale.set(a,b,1);item.rotation.set(rx,ry,0);parent.add(item);return item;
    }
    const batches=new Map(),tmp=new T.Object3D();
    function add(geo,material,x,y,z,a=1,b=1,f=1,tilt=0,parent=scene,shadow=false){
      const m=mat(material);
      const key=[geo.id,m.id,parent.id,shadow].join('/');
      if(!batches.has(key))batches.set(key,{geo,m,parent,shadow,matrices:[]});
      tmp.position.set(x,y,z);tmp.scale.set(a,b,f);tmp.rotation.set(tilt,0,0);tmp.updateMatrix();
      batches.get(key).matrices.push(tmp.matrix.clone());
    }
    function glow(x,y,z,diameter,opacity,parent=scene){
      const a=new T.Sprite(own(new T.SpriteMaterial({map:halo,opacity,transparent:true,blending:T.AdditiveBlending,depthWrite:false})));
      a.scale.set(diameter,diameter,1);a.position.set(x,y,z);parent.add(a);
    }
    const bulb=paper(64,64);pool(bulb,32,32,32,32,'#ffba6ca0');pool(bulb,32,32,10,10,'#ffefdcfa');
    const halo=own(new T.CanvasTexture(bulb.canvas));
    const gold=mat('#d5a565'),strip=mat('#ffdeab',false),charcoal=mat('#15171c');
    const ambient=new T.HemisphereLight(out?0xe9f4ff:0xffecd5,out?0xe3c297:0x877567,out?1.96:1.46);
    const sun=new T.DirectionalLight(out?0xffedce:0xffdfb8,out?2.13:1.65);
    sun.position.set(w/2-14,19,d/2+(out?-13:9));sun.target.position.set(w/2,0,d/2);
    sun.castShadow=true;
    const extent=Math.hypot(w,d)/2+1;
    Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,near:.2,far:90});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.mapSize.set(2048,2048);sun.shadow.normalBias=.012;sun.shadow.bias=-.00015;
    scene.add(ambient,sun,sun.target);own(sun.shadow);
    const rim=new T.DirectionalLight(out?0xfff7ed:0xffcf9f,out?.59:1.94);
    rim.position.set(4,4,-6);scene.add(rim);
    const groundMat=mapped(ground(s,out,w,d),true);
    const floor=surface(w/2,0,d/2,w,d,groundMat,-Math.PI/2);floor.receiveShadow=true;
    block(w*.5,-.11,d*.5,w,.20,d,out?'#a0957e':'#352e2b');
    scene.background=new T.Color(cutaway?(out?'#eadfcf':'#222838'):(out?'#9bd5f8':'#1d1c24'));
    if(out){
      if(!cutaway){
        surface(w/2,-.02,d/2,155,155,'#e9d6ba',-Math.PI/2);
        if(images.park){
          const t=own(new T.Texture(images.park));t.colorSpace=T.SRGBColorSpace;t.needsUpdate=true;
          t.wrapS=T.MirroredRepeatWrapping;t.repeat.x=4;t.offset.x=.5;
          const radius=32,skyH=radius*.68;
          const dome=new T.Mesh(own(new T.CylinderGeometry(radius,radius,skyH,96,1,true)),
            own(new T.MeshBasicMaterial({map:t,side:T.BackSide})));
          dome.scale.x=-1;dome.position.set(w/2,skyH*.39,d*.45);scene.add(dome);
        }
      }
    }else{
      const wall=mapped(fluting(w,h));
      surface(w/2,h/2,-.02,w,h,wall);
      const ceiling=mat('#282633');
      for(const x of [0,w]){
        const sign=x? -1:1;
        surface(x,h/2,d/2,d,h,wall,0,sign*Math.PI/2,shell);
        block(x+.04*sign,h-.09,d/2,.07,.035,d,strip,false,shell);
        block(x+.03*sign,.11,d/2,.05,.22,d,charcoal,false,shell);
      }
      for(const p of pillars(s)){
        const x=(p.x+p.w*.5)/10,z=(p.y+p.d*.5)/10;
        block(x,h/2,z,p.w/10,h,p.d/10,mat('#352f32'),true);
        for(const dx of [-.48,.48])block(x+dx,h/2,z+.603,.018,h,.01,strip);
        for(const y of [.09,h-.09])block(x,y,z,1.21,.06,1.21,gold);
      }
      surface(w/2,h+.01,d/2,w,d,ceiling,Math.PI/2,0,shell);
      for(let j=0;j<d;j+=2.8){
        add(body,charcoal,w/2,h-.075,j,w,.15,.19,0,shell);
        add(body,strip,w/2,h-.148,j+.083,w-.25,.026,.043,0,shell);
        for(let i=-3;i<=3;i++){
          const x=w/2+i*w/7;
          add(body,charcoal,x,h-.16,j,.115,.16,.115,0,shell);
          add(body,strip,x,h-.242,j,.11,.014,.11,0,shell);
          glow(x,h-.262,j,.8,.3,shell);
        }
      }
      for(let i=-3;i<=3;i++){
        add(body,mat('#413c3d'),w/2+i*w/7,h-.085,d/2,.16,.17,d,0,shell);
      }
      shell.visible=!cutaway;
    }
    // 软垫圆角和钢管支架使用实例化几何，每排只保存刚体变换。
    function cushion(width,height,depth,r){
      const shape=new T.Shape();
      const a=width/2,b=height/2;
      shape.moveTo(-a+r,-b);shape.lineTo(a-r,-b);shape.quadraticCurveTo(a,-b,a,-b+r);
      shape.lineTo(a,b-r);shape.quadraticCurveTo(a,b,a-r,b);
      shape.lineTo(-a+r,b);shape.quadraticCurveTo(-a,b,-a,b-r);
      shape.lineTo(-a,-b+r);shape.quadraticCurveTo(-a,-b,-a+r,-b);
      return own(new T.ExtrudeGeometry(shape,{depth,curveSegments:3,bevelSize:.008,bevelThickness:.009,bevelSegments:2}).center());
    }
    const seat=cushion(.458,.41,.046,.036),back=cushion(.446,.315,.033,.046);
    const post=own(new T.CylinderGeometry(.013,.012,.565,8));
    const metal=own(new T.MeshPhongMaterial({color:out?0xbe8857:0x332f32,shininess:38,specular:0x897a6b}));
    const fabric=paper(256,192);
    fabric.fillStyle=gradient(fabric,0,0,0,192,'#fffdf3','#f3eade','#e9ded3','#e3d3c4','#a4917a');
    fabric.fillRect(0,0,256,192);
    fabric.strokeStyle='#8469534c';fabric.lineWidth=1.4;fabric.beginPath();fabric.roundRect(6,6,244,180,23);fabric.stroke();
    fabric.strokeStyle='#fff7e496';fabric.beginPath();fabric.roundRect(7,8,242,177,21);fabric.stroke();
    noise(fabric,19);
    const fabricMap=own(new T.CanvasTexture(fabric.canvas));
    fabricMap.colorSpace=T.SRGBColorSpace;
    const uv=back.attributes.uv,pos=back.attributes.position;
    for(let i=0;i<uv.count;i++)uv.setXY(i,pos.getX(i)/.464+.5,pos.getY(i)/.333+.5);
    const upholstery=own(new T.MeshPhongMaterial({color:out?0xfff7ed:0xfff9ed,shininess:14,specular:0x46372d}));
    const textile=own(new T.MeshPhongMaterial({map:fabricMap,shininess:7,specular:0x695c4e}));
    function chair(x,z){
      add(seat,upholstery,x,.428,z,1,1,1,-Math.PI/2,scene,true);
      add(back,textile,x,.635,z+.20,1,1,1,.083,scene,true);
      for(const dx of [-.20,.20]){
        for(const sign of [-1,1])add(post,metal,x+dx,.218,z,.99,1,.99,sign*.684,scene,true);
        add(post,metal,x+dx,.56,z+.175,1,.5,1,.12,scene,true);
      }
      add(body,metal,x,.118,z+.107,.41,.017,.018,0,scene,true);
      add(body,metal,x,.387,z-.122,.41,.024,.019,0,scene,true);
      world.chairs++;
    }
    const led=mat('#fff8d6',false),edge=mat(out?'#a38c69':'#1a2330');
    for(const p of s.points){
      const x=(p.x+p.w/2)/10,z=p.y/10,a=p.w/10,b=p.d/10,f=p.h/10;
      if('LR'.includes(p.id)){
        for(const q of seatPositions(s,p))chair(q.x/10,q.y/10);
        if(s.standing&&cutaway)surface(x,.006,z+b/2,a,b,own(new T.MeshBasicMaterial({color:'#32b29e',transparent:true,opacity:.36})),-Math.PI/2);
        continue;
      }
      if('XY'.includes(p.id)){
        if(cutaway){
          const mark=paper(128,128);mark.fillStyle='#c45e47cc';mark.fillRect(0,0,128,128);
          mark.fillStyle='white';mark.textAlign='center';mark.font='bold 66px sans-serif';mark.fillText(p.id,64,88);
          surface(x,.007,z+b/2,a,b,mapped(mark.canvas),-Math.PI/2);
        }
        continue;
      }
      const face=mapped(panel(s,p.id));
      if(p.id==='S'){
        const deck=out?'#d5c2a2':Layout.themes[s.theme][1];
        block(x,.196,z+b/2,a,.392,b,edge,true);
        block(x,.366,z+b/2,a,.068,b,deck,true);
        const carpet=paper(1024,256);
        carpet.fillStyle=gradient(carpet,0,0,0,256,...(out?['#dfc9a8','#ffeccd','#f1dab5']:['#16232c','#293845','#38414a','#192434']));
        carpet.fillRect(0,0,1024,256);
        for(let i=0;i<Math.ceil(p.w/20);i++){
          const lx=(i+.5)*1024/Math.ceil(p.w/20);
          pool(carpet,lx,28,64,190,out?'#fffbc675':'#e7b47789');
          pool(carpet,lx,54,27,15,'#180e0990');
        }
        noise(carpet,18);
        surface(x,.401,z+b/2,a,b,mapped(carpet.canvas),-Math.PI/2);
        const lip=paper(64,120);
        lip.fillStyle=gradient(lip,0,0,0,120,...(out?['#ffe6c0','#d7b386','#d5ba9b','#8b705b']:['#a37448','#3f3840','#1b1b28','#0d0c12']));
        lip.fillRect(0,0,64,120);noise(lip,10);
        surface(x,.17,z+b+.002,a,.32,mapped(lip.canvas));
        block(x,.337,z+b-.014,a,.019,.036,strip);
        block(x,.4+f/2,z+.149,a,f,.298,edge,true);
        surface(x,.4+f/2,z+.302,a,f,face);
        const n=Math.ceil(p.w/20);
        for(let i=0;i<n;i++){
          const xx=x+a*((i+.5)/n-.5);
          add(body,charcoal,xx,.46,z+.59,.26,.11,.20,0,scene,true);
          add(body,charcoal,xx,.592,z+.59,.20,.18,.18,-.45,scene,true);
          add(body,led,xx,.675,z+.57,.146,.018,.131,-.45);
          glow(xx,.71,z+.58,.78,out?.25:.76);
          world.lamps++;
        }
      }else if(p.id==='D'){
        block(x,f*.5,z+b/2,a,f,b,edge,true);surface(x,f/2,z+b+.004,a,f,face);
        block(x,f-.02,z+b/2,a,.04,b,strip);
      }else{
        const bottom=p.id==='P'?.075:.052;
        block(x,bottom/2,z+b/2,a,bottom,b,edge,true);
        block(x,f/2,z+b/2,a,f,.11,edge,true);
        surface(x,f/2,z+b/2+.058,a,f,face);
      }
      if(out&&'SPG'.includes(p.id)){
        if(p.id==='S')continue;
        const offset=Math.min(.2,b/2);
        block(x,.10,z+offset,.4,.2,.3,charcoal,true);
      }
    }
    for(const {geo,m,parent,shadow,matrices} of batches.values()){
      const mesh=new T.InstancedMesh(geo,m,matrices.length);
      matrices.forEach((transform,i)=>mesh.setMatrixAt(i,transform));
      mesh.castShadow=mesh.receiveShadow=shadow;parent.add(mesh);own(mesh);
    }
    gpu.shadowMap.needsUpdate=true;
    return world;
  }
  function frame(s){
    const {w,d,h,camera,shell}=world,stage=by(s,'S');
    const [turn,tilt,zoom]=orbit(s),a=turn*Math.PI/180;
    const audience=mode(s)==='audience';
    if(audience){
      const aimZ=stage.y/10+.3,aimX=(stage.x+stage.w/2)/10;
      const dist=Math.max(5,d*.886-aimZ);
      const viewWidth=Math.max(stage.w/10*1.32,stage.h/10*2.45);
      const eye=Math.min(h*.67,1.76+tilt*.09);
      const focus=Math.min(h*.53,.38+stage.h/10*.40);
      const x=clamp(w*.5+Math.sin(a)*dist,.25,w-.25);
      const z=aimZ+Math.cos(a)*dist;
      camera.position.set(x,eye,z);camera.lookAt(aimX,focus,aimZ);
      camera.fov=2*Math.atan(viewWidth*H/W/(2*dist*zoom))*180/Math.PI;
      shell.visible=true;
    }else{
      const pitch=tilt*Math.PI/180;
      const radius=Math.max(w,d)*1.5;
      camera.position.set(w/2+radius*Math.cos(pitch)*Math.sin(a),radius*Math.sin(pitch)+.8,d/2+radius*Math.cos(pitch)*Math.cos(a));
      camera.lookAt(w/2,.8,d/2);camera.fov=42;
      camera.updateMatrixWorld();
      let tangent=.02;
      for(const x of [0,w])for(const z of [0,d])for(const y of [0,Math.min(h,6)]){
        const q=new THREE.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);
        tangent=Math.max(tangent,Math.abs(q.x)/-q.z*H/W,Math.abs(q.y)/-q.z);
      }
      camera.fov=2*Math.atan(1.066*tangent/zoom)*180/Math.PI;
      shell.visible=false;
    }
    camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
  function signature(s){
    return JSON.stringify([s.key,s.w,s.d,s.h,s.aisle,s.title,s.subtitle,s.theme,s.points,s.standing,s.people,
      !!s.photo,!!s.plan,mode(s)==='audience',StageGraphics.ready(s),!!images.park]);
  }
  function key(s){return JSON.stringify([signature(s),mode(s),orbit(s),revision,available()]);}
  function draw(cv,s,photo,quality=1,watermark=false){
    const use3D=mode(s)!=='photo'&&!Layout.issues(s).length&&available();
    if(use3D){
      try{
        const id=signature(s);
        if(world?.signature!==id)build(s,id);
        frame(s);
        const width=Math.round(W*quality),height=Math.round(H*quality);
        if(gpu.domElement.width!==width||gpu.domElement.height!==height)gpu.setSize(width,height,false);
        gpu.render(world.scene,world.camera);
        if(gpu.getContext().isContextLost())throw Error('WebGL context lost');
        if(cv.width!==width||cv.height!==height){cv.width=width;cv.height=height;}
        const c=cv.getContext('2d');
        // 照片绘制会设置自己的变换。尺寸相同的两种视图切换时也须还原 1:1 像素。
        c.setTransform(1,0,0,1,0,0);
        c.save();c.drawImage(gpu.domElement,0,0);c.scale(width/W,height/H);
        const vignette=c.createRadialGradient(600,365,230,600,365,738);
        vignette.addColorStop(0,'#00000000');vignette.addColorStop(1,world.out?'#45261222':'#03061663');
        c.fillStyle=vignette;c.fillRect(0,0,W,H);
        if(mode(s)==='edit'){
          const tags=[];
          for(const p of s.points){
            const [u,v]=project(p.x+p.w/2,p.y+p.d/2);
            const title=Layout.displayName(s,p.id);
            c.font='500 18px "PingFang SC", sans-serif';c.textAlign='center';
            const size=c.measureText(title).width+24;
            const x=clamp(u*W,size/2,W-size/2);
            let y=clamp(v*H,22,H-66);
            while(tags.some(t=>Math.abs(x-t.x)<(size+t.size)/2+3&&Math.abs(y-t.y)<36)&&y>56)y-=36;
            tags.push({x,y,size});
            c.fillStyle='#0c192ad9';c.beginPath();c.roundRect(x-size/2,y-16,size,32,6);c.fill();
            c.fillStyle='#fff';c.fillText(title,x,y+6);
          }
          c.textAlign='left';
        }
        if(watermark){
          c.fillStyle=StageGraphics.gradient(c,0,H-60,0,H,'#04081200','#040812b0');c.fillRect(0,H-60,W,60);
          c.fillStyle='white';c.font='14px "PingFang SC",sans-serif';
          c.fillText('场记    /    3D 效果示意    ·    AI 生成素材    ·    环境为示意，尺寸见点位图',25,H-18);
          c.textAlign='right';c.fillText(s.title+'     /     '+Layout.countLabel(s),W-25,H-18,425);
        }
        c.restore();
        cv.dataset.engine='3d';cv.dataset.chairs=world.chairs;cv.dataset.lamps=world.lamps;
        return true;
      }catch(error){
        failed=true;revision++;release();
        console.warn('三维显示不可用，使用照片合成。',error.name,error.message);
      }
    }
    Drawing.effect(cv,s,photo,quality);
    cv.dataset.engine='photo';delete cv.dataset.chairs;delete cv.dataset.lamps;
    return false;
  }
  function hit(u,v){
    if(!world)return null;
    const ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(u*2-1,1-v*2),world.camera);
    const q=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3());
    return q?[10*q.x,10*q.z]:null;
  }
  function project(x,y){
    if(!world)return null;
    const q=new THREE.Vector3(x/10,.02,y/10).project(world.camera);
    return [(1+q.x)*.5,(1-q.y)*.5];
  }
  return {available,draw,mode,poses,presets,orbit,hit,project,key};
})();
