// 江岸印社原创矢量装饰图形。每项均由项目程序曲线及几何构造绘制。
const categoryLabels = { botanical: '植物花叶', pattern: '传统纹样', river: '江岸风物', street: '街巷生活' };

function original(id, label, category, keywords, method) {
  return {
    id, label, category, categoryLabel: categoryLabels[category], keywords,
    creator: '江岸印社项目', license: '项目原创素材', kind: 'original',
    source: '项目源码 static/library.js · ' + id, sourceUrl: '',
    licenseUrl: '', localFile: 'static/library.js',
    evidence: '项目内独立编写的可检查矢量绘图代码，使用 Canvas Path2D、曲线和几何图形。',
    scope: '本项目原创素材用于作品排版、改编、印刷打样及成品分发。',
    method, modification: method, disclosure: 'AI 辅助开发，浏览器程序化矢量绘制。',
    creation: '项目原创程序绘图', credit: '江岸印社项目原创 · ' + label
  };
}
export const motifCatalog = [
  original('MOTIF-01', '山茶花', 'botanical', ['山茶花','山茶','花卉','花枝','花朵','camellia'], '卷叶、两朵山茶花与多层手绘感曲线花瓣。'),
  original('MOTIF-02', '银杏叶', 'botanical', ['银杏','银杏叶','落叶','秋叶','植物','ginkgo'], '银杏扇形叶片和放射叶脉，以双色版画叠绘。'),
  original('MOTIF-03', '木窗棂', 'pattern', ['木窗','窗格','窗棂','格窗','中式','lattice'], '八角窗、菱形回纹和交错格棂，以几何线条绘制。'),
  original('MOTIF-04', '江水波纹', 'river', ['江水','江面','波纹','水纹','河流','浪花','wave'], '连续卷浪、鱼鳞形弧线和水波疏密变化。'),
  original('MOTIF-05', '祥云', 'pattern', ['祥云','云纹','云朵','云彩','云','cloud'], '多层回旋曲线和横向云脚，独立编排祥云纹样。'),
  original('MOTIF-06', '怀旧路灯', 'street', ['路灯','灯柱','街灯','灯笼','路灯','lantern'], '老街铸铁灯柱、六角提灯、装饰托架和底座原创矢量。'),
  original('MOTIF-07', '单车', 'street', ['单车','自行车','骑行','车轮','bike','bicycle'], '以轮缘、几何三角车架、手把和车座构成旧式自行车侧影。'),
  original('MOTIF-08', '帆船', 'river', ['帆船','小船','航船','船','航行','sailboat'], '弧形木船、双面风帆和江水刻纹，独立几何与曲线组合。'),
  original('MOTIF-09', '瓦当', 'pattern', ['瓦当','汉瓦','团花','古纹','圆纹','tile'], '环形瓦当边沿、放射云纹和中间四叶纹，原创几何构成。'),
  original('MOTIF-10', '红砖纹', 'pattern', ['红砖','砖纹','墙砖','砖墙','建筑纹理','brick'], '错缝砌筑的原创平面纹样，砖色和砖缝取自当前主题配色。'),
  original('MOTIF-11', '日月轮', 'river', ['日月','日轮','月轮','太阳','月亮','sun','moon'], '独立星芒、圆日与弧形月轮环绕，以双色版画效果组合。'),
  original('MOTIF-12', '邮票齿边', 'pattern', ['邮票','齿边','邮戳','边框','花边','stamp'], '沿成品四边等距排布半圆齿孔，转角留白并向外延续纸色。仅为印刷纹样，不作实际打孔刀模。')
];

function mix(a,b,t) {
  const parse = color => color.slice(1).match(/../g).map(c=>parseInt(c,16));
  const end = parse(b);
  return '#' + parse(a).map((v,i)=>Math.round(v+(end[i]-v)*t).toString(16).padStart(2,'0')).join('');
}
function style(ctx, colors) {
  const [paper,ink,accent,trim] = colors;
  const mid = mix(ink,trim,.45), pale = mix(paper,trim,.36), deep = mix(ink,accent,.22);
  function shape(d,fill=null,stroke=null,width=2) {
    const path=new Path2D(d);
    if(fill){ctx.fillStyle=fill;ctx.fill(path)}
    if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke(path)}
  }
  function group(x,y,angle,scale,paint) {
    ctx.save();
    try{ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);paint()}
    finally{ctx.restore()}
  }
  function disk(x,y,r,fill,stroke=null,width=1.5){
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  return {ctx,paper,ink,accent,trim,mid,pale,deep,shape,group,disk};
}
function leaf(a,x,y,angle,scale,fill) {
  const {shape,group,paper,ink}=a;
  group(x,y,angle,scale,()=>{
    shape('M0 0Q6-31 29-43Q41-23 27-5Q14 8 0 0Z',fill,ink,1);
    shape('M2 -2Q13-16 28-39M11-12L8-22M15-19L26-19M19-26L18-33',null,paper,1.2);
  });
}
function bloom(a,x,y,scale,rotation) {
  const {shape,disk,group,paper,ink,accent,deep}=a;
  group(x,y,rotation,scale,()=>{
    for(const [count,r,turn] of [[8,1,0],[7,.71,.23],[5,.46,.11]]){
      for(let i=0;i<count;i++) group(0,0,i*Math.PI*2/count+turn,r,()=>{
        shape('M0 3Q-17-8-16-24Q-17-38-4-34Q7-41 15-28Q21-11 0 3Z',accent,deep,1.1);
        shape('M-12-24Q-6-34 6-28Q11-26 13-20M-3-8Q-6-15-9-19',null,paper,1.05);
      });
    }
    disk(0,0,6,deep);disk(0,0,3.8,paper);
    for(let i=0;i<8;i++){const r=i*Math.PI/4;disk(Math.cos(r)*5,Math.sin(r)*5,1.1,paper)}
  });
}
function camellia(a){
  a.shape('M15 87Q29 55 51 42T80 17M32 67Q52 69 76 62',null,a.ink,4);
  leaf(a,22,76,-.38,.9,a.mid);leaf(a,36,63,1.55,.85,a.ink);leaf(a,54,44,.38,.77,a.trim);
  leaf(a,63,56,1.37,.74,a.mid);leaf(a,45,34,-1.07,.82,a.trim);
  bloom(a,46,39,.88,.18);bloom(a,75,62,.54,.34);
}
function ginkgoFan(a,x,y,rotation,scale,fill){
  a.group(x,y,rotation,scale,()=>{
    a.shape('M0 2C-8-9-47-12-48-37Q-48-55-37-60Q-20-71-3-57L0-42L3-57Q19-71 37-60Q51-56 48-38C43-13 9-9 0 2Z',fill,a.ink,1.7);
    for(let i=-5;i<=5;i++){
      const bx=i*8,by=-65+Math.abs(i)*4.7;
      a.shape('M0 0Q'+(bx*.33)+' -23 '+bx+' '+by,null,a.ink,1.15);
    }
    a.shape('M0 0Q-4 4-9 17',null,a.ink,2.1);
    a.shape('M-39-49Q-27-57-19-58M11-57Q26-65 36-52',null,a.paper,1.1);
  });
}
function ginkgo(a){
  ginkgoFan(a,51,68,-.22,.68,a.trim);
  ginkgoFan(a,64,74,.45,.45,a.accent);
  a.shape('M42 77Q51 87 73 92M66 82Q69 88 73 92',null,a.ink,2.5);
}
function latticeMotif(a){
  const {shape,ink,trim,paper,mid,accent,disk}=a;
  const outer='M29 5H71L95 29V71L71 95H29L5 71V29Z';
  shape(outer,null,ink,5);
  shape('M31 11H69L89 31V69L69 89H31L11 69V31Z',null,trim,2.3);
  shape('M50 15L85 50L50 85L15 50Z M50 25L75 50L50 75L25 50Z',null,ink,3.1);
  shape('M50 6V25M94 50H75M50 94V75M6 50H25M29 29L41 41M71 29L59 41M29 71L41 59M71 71L59 59',null,trim,3.4);
  shape('M50 32L68 50L50 68L32 50Z',mid,ink,1.4);
  shape('M50 41L59 50L50 59L41 50Z',accent,paper,1.1);
  for(const [x,y] of [[29,29],[71,29],[29,71],[71,71]])disk(x,y,3.8,accent,ink,1);
}
function waves(a){
  for(let i=0;i<3;i++){
    a.group(0,21*i+3,0,1,()=>{
      a.shape('M5 30Q16 9 32 16Q40 20 35 28Q30 35 25 30Q30 31 30 25Q29 20 23 21Q13 23 8 38M35 30Q48 8 65 16Q73 20 68 28Q63 35 58 30Q63 31 63 25Q62 20 56 21Q48 24 41 37M68 30Q81 9 95 16',null,i%2===0?a.ink:a.mid,3.7);
      a.shape('M6 43Q22 34 39 43T73 43T95 42M6 48Q22 39 39 48T73 48T95 47',null,i%2===0?a.trim:a.ink,1.7);
    });
  }
}
function cloud(a){
  a.shape('M8 65Q2 51 16 42Q22 38 29 40Q22 25 39 18Q57 9 65 30Q78 18 89 32Q104 43 90 56Q84 62 72 60H48Q38 60 38 52Q38 43 47 46Q51 48 46 50',a.trim,a.ink,3.5);
  a.shape('M15 71H66Q78 71 79 64M23 81H91M46 91H82',null,a.ink,2.4);
  a.shape('M19 54Q29 39 36 46M58 37Q61 30 69 36M10 86H28',null,a.paper,1.9);
}
function lamp(a){
  const {shape,disk,ink,trim,paper,accent,deep}=a;
  shape('M42 91H58L62 94H38Z M46 87H54V42H46Z',ink);
  shape('M44 87V57H56V87M42 89H58M43 60H57',null,trim,1.8);
  shape('M48 53Q25 48 25 37Q25 25 36 31Q43 36 36 40M52 53Q76 48 75 37Q75 25 64 31Q57 36 64 40',null,ink,2.5);
  shape('M28 39L23 13L50 2L77 13L72 39L63 48H37Z',ink,deep,1.4);
  shape('M35 38L30 17L49 9L49 40Z',paper,trim,1.5);
  shape('M51 9L70 17L65 38L51 40Z',accent,trim,1.5);
  shape('M25 14H75M29 39H71M39 46H61M46 40V47M54 40V47',null,ink,2);
  disk(50,3,2.4,trim,ink,.9);disk(50,52,4,trim,ink,1.5);
}
function bicycle(a){
  const {disk,shape,ink,trim,accent,paper}=a;
  for(const x of [24,77]){
    disk(x,70,20,null,ink,3.2);
    disk(x,70,16,null,trim,1.1);
    for(let i=0;i<8;i++){
      const r=i*Math.PI/4;
      shape('M'+x+' 70L'+(x+Math.cos(r)*16)+' '+(70+Math.sin(r)*16),null,trim,.85);
    }
  }
  shape('M24 70L43 35L54 70H24L67 39L77 70M43 35L67 39M43 35L40 27M35 27H46M67 39L72 26L83 22L90 24',null,ink,3.5);
  disk(54,70,5,accent,ink,1.2);shape('M54 70L61 75H67',null,paper,1.7);
  shape('M9 94H92M21 98H39M60 98H82',null,trim,1.6);
}
function sailboat(a){
  a.shape('M8 67Q48 75 94 62L80 80Q52 90 25 80Z',a.deep,a.ink,2.8);
  a.shape('M20 74Q50 80 82 72',null,a.paper,1.4);
  a.shape('M49 11V68',null,a.ink,3.0);
  a.shape('M52 16Q77 34 85 62L52 62Z',a.accent,a.ink,2.1);
  a.shape('M45 19L18 58Q29 54 45 59Z',a.trim,a.ink,2.1);
  a.shape('M55 28Q64 40 76 55M37 35L26 53',null,a.paper,1.2);
  a.shape('M4 91Q13 86 23 91T43 91T63 91T83 91T98 91M22 96H39M59 96H78',null,a.mid,1.7);
}
function tile(a){
  const {shape,disk,group,ink,trim,paper,accent,deep}=a;
  disk(50,50,45,null,ink,3.4);disk(50,50,41,null,trim,2.4);disk(50,50,35,null,ink,1.6);
  for(let i=0;i<12;i++){const angle=i*Math.PI/6;group(50,50,angle,1,()=>{
    shape('M0-35Q11-32 12-21Q8-8 0-17Q-4-24 4-25Q6-27 2-29Q-6-29-8-22',null,i%3===0?accent:ink,2.1);
    disk(0,-40,1.8,i%2===0?accent:trim);
  })}
  for(let i=0;i<4;i++)group(50,50,i*Math.PI/2,1,()=>{
    shape('M0 0Q-14-13 0-18Q13-13 0 0Z',accent,deep,1.3);
    shape('M0-3V-14',null,paper,.9);
  });
  disk(50,50,5,trim,ink,1.4);
}
function brick(a){
  const {shape,ink,accent,trim,deep,paper}=a;
  for(let row=0;row<4;row++)for(let col=0;col<3;col++){
    const left=col*34+(row%2?-11:4), top=8+row*21, x=Math.max(4,left), right=Math.min(96,left+30);
    if(right-x<6)continue;
    const color=(row+col)%4===0?deep:(row+col)%3===0?trim:accent;
    shape('M'+x+' '+top+'H'+right+'V'+(top+16)+'H'+x+'Z',color,ink,1.1);
    shape('M'+(x+2)+' '+(top+3)+'H'+(right-3)+'M'+(x+3)+' '+(top+12)+'H'+(right-6),null,paper,.95);
  }
  shape('M4 91H96',null,ink,3);
}
function solar(a){
  a.disk(50,50,31,null,a.trim,1.9);a.disk(50,50,22,a.accent,a.ink,2.5);
  for(let i=0;i<12;i++){
    const r=i*Math.PI/6;
    a.group(50,50,r,1,()=>a.shape('M0 -35L-3 -42L0 -49L3 -42Z',a.ink));
  }
  a.shape('M55 34Q45 55 65 64Q50 73 39 62Q23 46 40 34Q46 30 55 34Z',a.paper,a.ink,1.2);
  a.shape('M9 69Q21 81 36 86M64 86Q80 80 91 69',null,a.trim,1.9);
}
function stamp(a){
  a.ctx.save()
  a.ctx.translate(5,5)
  drawStampFrame(a.ctx,90,90,[a.paper,a.ink,a.accent,a.trim])
  a.ctx.restore()
}
const drawers=[camellia,ginkgo,latticeMotif,waves,cloud,lamp,bicycle,sailboat,tile,brick,solar,stamp];
const motifDrawers=new Map(motifCatalog.map(({id},i)=>[id,drawers[i]]));
const defaultColors=['#f8e9cb','#214b45','#c34d3a','#a7bba2'];

export function drawMotif(ctx,id,x,y,w,h,colors=defaultColors){
  const draw=motifDrawers.get(id);
  if(!draw||!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return false;
  const palette=Array.isArray(colors)&&colors.length>=4&&colors.slice(0,4).every(value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value))?colors.slice(0,4):defaultColors;
  const size=Math.min(w,h)*0.94/100;
  ctx.save();
  try{
    ctx.translate(x+(w-size*100)/2,y+(h-size*100)/2);
    ctx.scale(size,size);
    ctx.lineJoin='round';
    ctx.lineCap='round';
    draw(style(ctx,palette));
  }finally{ctx.restore()}
  return true;
}

// One continuous perforation contour, measured from the *trim* box. The
// closing pitch is redistributed across each side so the two corners match.
export function drawStampFrame(ctx,w,h,colors,bleed=0) {
  const [paper,ink,,trim]=colors
  const unit=Math.min(w,h), inset=unit*.018, step=unit*.046
  const frame=new Path2D()
  frame.moveTo(inset,inset)
  const edges=[
    [inset,inset,w-2*inset,1,0], [w-inset,inset,h-2*inset,0,1],
    [w-inset,h-inset,w-2*inset,-1,0], [inset,h-inset,h-2*inset,0,-1]
  ]
  for(const [x,y,len,dx,dy] of edges){
    const n=Math.max(4,Math.round(len/step)-1),pitch=len/(n+1)
    const theta=Math.atan2(dy,dx)
    for(let i=1;i<=n;i++){
      const cx=x+dx*pitch*i,cy=y+dy*pitch*i
      frame.arc(cx,cy,step*.265,theta+Math.PI,theta,true)
    }
    frame.lineTo(x+dx*len,y+dy*len)
  }
  frame.closePath()
  const outside=new Path2D(frame)
  outside.rect(-bleed-1,-bleed-1,w+bleed*2+2,h+bleed*2+2)
  ctx.save()
  ctx.fillStyle=mix(paper,trim,.065)
  ctx.fill(outside,'evenodd')
  ctx.lineJoin='round'
  ctx.lineWidth=Math.max(.19,unit*.0026)
  ctx.strokeStyle=mix(ink,paper,.16)
  ctx.stroke(frame)
  const inner=unit*.04
  ctx.strokeStyle=mix(ink,paper,.3)
  ctx.lineWidth=Math.max(.13,unit*.0015)
  ctx.strokeRect(inner,inner,w-2*inner,h-2*inner)
  ctx.restore()
}
