// Original flat illustrations. No shop text is interpolated into SVG markup.
const many = (n, draw) => Array.from({length:n}, (_, i) => draw(i)).join('');
const palettes = {
  coffee: ['#f9edcf','#f7cc87','#ed7447','#368778','#244d43','COFFEE'],
  flower: ['#fae7df','#fbc080','#d76673','#749b5a','#355444','FLOWERS'],
  clay: ['#e3eeea','#f8c074','#427d85','#d38958','#344f56','CERAMICS'],
  bread: ['#fff0d5','#f8ca78','#c85436','#dea54d','#633d32','BAKERY'],
  model: ['#dfeef3','#f9bf72','#36799c','#426c89','#234456','HOBBY'],
  paper: ['#e9ebfa','#ffcf79','#757ab4','#5c9a92','#364763','PAPER'],
  market: ['#f9edcf','#f7cc87','#ed7447','#368778','#244d43','MARKET']
};
function plant(x,y,s=1) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M0 1Q-39-18-29-24Q-18-29-6-10Q-24-46-10-46Q0-47 0-20Q2-59 12-53Q23-49 6-16Q19-37 27-30Q34-22 0 1" fill="#285b49"/>
    <path d="M0 2Q-35-10-27-16Q-18-19-5-6Q-16-29-8-29Q0-31 1-10Q5-34 14-30Q24-27 5-8Q25-23 24-12Q20-5 0 2" fill="#8bb45d"/>
    <path d="M-17-3H17L13 23H-13Z" fill="#d4724e"/><path d="M0-3H17L13 23H-3Z" fill="#b65837"/>
    <rect x="-20" y="-5" width="40" height="7" rx="2" fill="#f7ad64"/>
  </g>`;
}
function tree(x,y,s,color,shade) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <path fill="${color}" d="M-71-62Q-90-85-66-99Q-72-125-46-125Q-46-152-16-149Q-1-172 23-152Q48-159 51-130Q77-125 69-98Q92-81 77-60Q89-40 59-38Q43-19 18-34Q-1-14-29-32Q-49-23-57-44Q-80-41-71-62"/>
    <g fill="${shade}">${many(30,i=>`<ellipse cx="${Math.sin(i*9)*56}" cy="${-94+Math.cos(i*5)*42}" rx="${3+i%4}" ry="2" transform="rotate(${(i%3-1)*15} 0 -95)"/>`)}</g>
    <path d="M-5 3L-2-60L-38-99L-1-68L-4-135L3-82L36-113L4-73L3-51L35-68L4-45L7 3" fill="#4c5c40"/>
  </g>`;
}
const wheels = [354,500].map(x=>`<g transform="translate(${x} 149)">
  <circle r="19" fill="#253b37"/><circle r="12.3" fill="#ffedcb"/><circle r="7" fill="#749080"/><circle r="3" fill="#374a41"/></g>`).join('');
function goods(theme) {
  if(theme==='model')return many(3,i=>`<path d="M${412+i*10} 98v-16h8v16Z" fill="${['#fff4d6','#f58e4d','#82bcb2'][i]}"/>`)+plant(518,96,.46);
  if(theme==='flower')return plant(436,94,.5)+plant(504,100,.58)+bouquet(526,97,.34);
  if(theme==='clay')return `<g fill="#ffeabc">${many(3,i=>`<path transform="translate(${425+i*10},100)" d="M-5 0Q-10-5-5-10L-3-15H2L3-10Q8-6 5 0Z"/>`)}<path fill="#bd6940" d="M494 100Q480 89 490 83T493 69H505Q503 75 508 83T504 100Z"/></g>`+plant(528,98,.44);
  if(theme==='paper')return many(5,i=>`<rect x="${418+i*6}" y="${78+i%3*2}" width="5" height="${22-i%3*2}" fill="${['#fb9855','#b6cc9d','#ffeabc'][i%3]}"/>`)+plant(515,96,.45);
  if(theme==='bread')return `<g fill="#efb355" stroke="#8c4320">${many(4,i=>`<ellipse cx="${417+i*10}" cy="89" rx="5" ry="15" transform="rotate(-15 ${417+i*10} 89)"/>`)}<rect x="414" y="92" width="38" height="9" fill="#aa6437"/>${many(3,i=>`<ellipse cx="${499+i*12}" cy="96" rx="7" ry="5"/>`)}</g>`;
  return `<g fill="#ffeac5"><path d="M414 100V83H447V100H443V90H419V100Z"/><rect x="413" y="82" width="36" height="6" rx="1" fill="#a6b4a4"/>
  <path d="M418 81L417 76H425L424 81M428 81L427 76H435L434 81M438 81L437 76H445L444 81M425 99L424 95H431L430 99"/>
  <path d="M496 99L495 85H503L502 99M506 99L505 90H513L512 99"/>${plant(529,95,.31)}</g>`;
}
export function scene(theme) {
  const [sky,sun,accent,body,ink,sign]=palettes[theme]||palettes.market;
  return `<svg aria-hidden="true" class="scene" viewBox="0 0 640 180" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path fill="${sky}" d="M0 0H640V180H0Z"/>
  <circle cx="329" cy="57" r="34" fill="${sun}"/>
  <path d="M197 73q3-8 13-7q3-14 17-11q14-21 29-1q14-5 21 8q19-3 21 11M354 34q4-7 11-6q3-12 14-10q9-14 22 1q11-3 16 8q10-3 17 7M558 42q5-9 13-7q7-12 17-6q9-20 28 1q14-2 19 12" fill="#fffaf0"/>
  <g stroke="${ink}" stroke-width="1.7" stroke-linecap="round"><path d="M259 32q7-2 10 4q2-8 9-9M284 20q5 0 7 4q2-6 8-6M294 43q4-1 7 3q2-6 6-5"/></g>
  <g opacity=".53"><path d="M177 153V115H201V100H230V85H290V104H304V67H316V85H329V76H375V60H385V155" fill="#e7b481"/>
  <path d="M221 86L236 74H279L295 86M300 69L310 49L320 69M325 77L337 66H368L375 77" fill="#c47d50"/>
  ${many(6,i=>`<path d="M${238+i*9} 109v-15q2-6 5 0v15m-5 19v-13h5v13" fill="#fff4d4"/>`)}
  <path d="M221 109h68M305 82h10M310 50v-7" stroke="#fff8dc" stroke-width="3"/></g>
  ${tree(232,156,.29,'#b1c987','#83aa72')}${tree(273,156,.46,'#81a778','#c9d381')}
  ${tree(567,157,.71,'#8eb96c','#dae08d')}${tree(625,161,1.2,'#427b5a','#80ac6c')}
  <path d="M149 162Q177 151 193 151Q197 132 218 139Q239 115 250 130Q265 108 281 119Q303 89 326 120L457 134L559 128Q573 94 592 117Q606 94 626 108L640 89V175H165Z" fill="#60996b"/>
  <path d="M188 166q13-15 24-8q11-19 24-11q16-24 31-4q13-15 30-6L538 150Q551 126 578 135Q601 100 617 129Q628 108 640 115V177" fill="#8bb467"/>
  <path d="M0 180Q310 151 640 155V180" fill="#e8c894"/>
  <ellipse cx="435" cy="165" rx="200" ry="7" fill="#bb8855" opacity=".46"/>
  <g stroke="#374c40" stroke-width="2" stroke-linejoin="round">
    <path d="M309 144V107Q309 101 319 85L337 57Q340 51 352 51H397V44Q397 38 405 38H537Q550 38 550 53V145Z" fill="#ffedc4"/>
    <path d="M309 107Q308 104 315 104H393V111H550V148Q550 152 541 152H316Q309 152 309 144Z" fill="${body}"/>
    <path d="M320 98L341 62Q343 59 347 59H356L348 98ZM357 98L364 59H385V98Z" fill="#37534a"/>
    <path d="M326 95L345 63H350L336 95M362 92L366 63H382Z" stroke="none" fill="#9bd0bc"/>
    <path d="M350 149L353 104M393 53V146M404 60H540V102H404Z" fill="#344a40"/>
    <path d="M305 131H317V146H305Q301 139 305 131" fill="#fce89b"/>
    <path d="M326 116H343M326 121H341M371 110H381" stroke-linecap="round"/>
    <path d="M307 147h22v6h-22q-5-3 0-6M531 147h22v6h-22Z" fill="#c0b699"/>
  </g>
  <path d="M394 115H549V123H394ZM310 107H392V110H310Z" fill="#143f39" opacity=".32"/>
  <path d="M320 129H546M375 139H482" stroke="#fff0c9" opacity=".46" stroke-width="2"/>
  ${wheels}
  <g transform="translate(470 85)">
    <path d="M-19 18V12Q-17 3-8 3H6Q16 5 18 18" fill="#f6e4b6"/>
    <circle cy="-8" r="13" fill="#3f3328"/><circle cx="12" cy="-13" r="6" fill="#3f3328"/>
    <path d="M-11-8Q-3-7 1-16Q3-8 10-6V-4Q9 6 0 6Q-11 6-11-8" fill="#efaf77"/>
    <path d="M-10 16L-9 4L-6 4V9H5V4H8L10 16" fill="${accent}"/>
    <path d="M-6-5v1M3-5v1M-4 0Q-2 3 0 0" stroke="#432c24" stroke-width="1.6" stroke-linecap="round"/>
  </g>
  ${goods(theme)}
  <rect x="397" y="99" width="150" height="6" rx="2" fill="#d08b54" stroke="#67482d" stroke-width="1.6"/>
  <rect x="435" y="22" width="81" height="23" rx="6" fill="${ink}" stroke="#fff2ce" stroke-width="2"/>
  <text x="476" y="37" fill="#fff6db" font-family="Georgia,serif" font-weight="bold" font-size="11" letter-spacing="1.1" text-anchor="middle">${sign}</text>
  <path d="M390 59L403 43H544L555 59V66H390Z" fill="#fff3d6"/>
  ${many(11,i=>`<path d="M${403+i*12.8} 43h13L${405+i*15} 59v4 a7.5 7 0 0 1-15 0v-4Z" fill="${i%2?'#fff0ce':accent}"/>
    <path d="M${390+i*15} 59h15v4a7.5 7 0 0 1-15 0Z" fill="#6c3618" opacity=".13"/>`)}
  <path d="M390 59L403 43H544L555 59" stroke="#975c38" stroke-width="1.4"/>
  <g transform="translate(432 129)" fill="#ffeabd">
    <path d="M-14-7H12V-4Q12 8 0 8Q-14 7-14-7M-15 10H14V12H-15"/>
    <path d="M10-5h6q5 7-8 7M-6-11q-4-3 0-7M0-11q-4-3 0-7" stroke="#ffeabd" stroke-width="2"/>
  </g>
  ${plant(300,151,.61)}${plant(593,150,.7)}
  <g transform="translate(545 119) rotate(6)">
    <path d="M4 0H38L48 45H40L35 21L33 48H29V41H3V48H-2Z" fill="#9e5d3d"/>
    <rect x="0" y="1" width="36" height="41" rx="2" fill="#e4a556"/><path fill="#264d40" d="M3 4H33V39H3Z"/>
    <text x="18" y="15" font-size="7" font-family="Arial" font-weight="bold" fill="#fff1cb" text-anchor="middle">MENU</text>
    <path d="M9 20H27M10 25H22M10 30H26" stroke="#f9deae" stroke-width="1.5"/>
  </g>
  <g fill="#ffdf83">${many(18,i=>`<circle cx="${i%2?196+i*5:638-i*3}" cy="${150-Math.sin(i*2)*9}" r="2.4"/>`)}</g>
  </svg>`;
}
export function sky(theme){return (palettes[theme]||palettes.market)[0]}

function drink(latte) {
  return `<g transform="translate(4 -1) rotate(-5 90 60)" stroke-linejoin="round">
  <path d="M94 43L106 4H112L99 47" fill="#2c5b50" stroke="#233f39" stroke-width="2"/>
  <path d="M50 31L58 102Q60 112 90 112Q120 112 122 102L130 31" fill="#fff7df" stroke="#66462f" stroke-width="2.1"/>
  <path d="M54 35L61 101Q74 111 119 102L126 35Z" fill="${latte?'#ffdda1':'#9b431a'}"/>
  <path d="M54 35L58 72Q66 76 71 68Q75 66 80 88Q84 98 90 74T104 77Q112 88 118 60L123 66L126 35" fill="${latte?'#dc9250':'#632611'}"/>
  <path d="M54 35L57 54Q64 61 67 53T75 59T87 54T96 55T110 51T119 55L125 44L126 35" fill="${latte?'#9d451b':'#401f13'}"/>
  <path d="M105 39L101 106L119 102L126 35Z" fill="#492417" opacity=".19"/>
  <ellipse cx="90" cy="35" rx="39" ry="10" fill="${latte?'#f6d29a':'#7e371b'}" stroke="#65311b" stroke-width="1.8"/>
  ${many(6,i=>`<g transform="translate(${[58,78,98,68,88,105][i]} ${i<3?26:35}) rotate(${i*39%55-23})">
  <rect width="16" height="11" rx="3" fill="${latte?'#fbefd6':'#c07c47'}" stroke="${latte?'#d9964e':'#702d13'}" stroke-width="1.6"/>
  <path d="M2 8V2H11" fill="none" stroke="#ffedcf" stroke-width="2" opacity=".85"/></g>`)}
  ${latte?many(22,i=>`<ellipse cx="${90+Math.cos(i*8)*27}" cy="${33+Math.sin(i*5)*7}" rx="2.8" ry="1.7" fill="${i%3?'#f0a321':'#ad581d'}"/>`):''}
  <path d="M50 27Q89 11 130 27L134 34Q134 42 101 45Q54 48 46 35Z" fill="none" stroke="#633e27" stroke-width="2"/>
  <path d="M48 33Q57 47 110 42M60 49L63 80M65 87L66 95M118 48L114 77" fill="none" stroke="#fff8e6" stroke-linecap="round" stroke-width="3" opacity=".84"/>
  <path d="M64 28Q74 23 91 24" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M72 105Q93 110 110 105" stroke="#ffdda1" fill="none" stroke-width="2"/>
  </g>` + many(3,i=>`<g transform="translate(${[42,27,140][i]} ${[101,92,95][i]}) rotate(${[22,-40,-26][i]})">
   <ellipse rx="8" ry="5" fill="#61341f"/><path d="M-6 0Q-1-2 0 0T6 0" fill="none" stroke="#cb8350" stroke-width="1.5"/></g>`);
}
function croissant(almond) {
  return `<g transform="rotate(-11 90 63)" stroke="#8d431f" stroke-width="2.2" stroke-linejoin="round" fill="#e19133">
  <path d="M45 55Q17 65 18 101Q20 110 59 84M128 52Q158 59 163 101Q148 102 116 82"/>
  <path d="M33 85Q22 79 35 61L53 42Q59 43 72 78Q61 93 33 85M142 86Q156 81 141 59L124 41Q114 46 107 78Q113 91 142 86" fill="#f6b547"/>
  <path d="M56 82Q26 47 55 37L76 31L88 75Q78 85 56 82M126 82Q154 45 121 37L99 32L91 78Q107 86 126 82" fill="#ed9530"/>
  <path d="M75 77Q48 27 75 24Q97 18 111 28Q121 33 105 77Q95 87 75 77" fill="#ef9e34"/>
  <path d="M26 86L22 100L40 94M32 78Q45 83 48 80L56 86H36M45 57L56 80L68 80Q52 69 45 57M67 54L76 76Q93 84 103 75L111 52Q97 78 67 54M109 79L124 80L133 57Q120 76 109 79M132 86Q144 85 146 76L149 83L158 98Z" fill="#b6531c" stroke="none"/>
  <path d="M68 35Q81 27 104 33M70 42Q87 35 104 40M50 55Q48 45 58 43M119 42Q129 46 129 53M37 67L40 61M139 63L142 69M24 94L27 90M155 91L151 85" stroke="#ffdf7c" fill="none" stroke-width="4.3" stroke-linecap="round"/>
  ${many(almond?18:10,i=>`<ellipse transform="translate(${88+Math.cos(i*2)*44} ${50+Math.sin(i*5)*12}) rotate(${i*75})" rx="${almond?5:1.6}" ry="${almond?2.5:1}" fill="${almond?'#ffedb4':'#ac521e'}" stroke="none"/>`)}
  </g><path d="M29 67l4-4M151 90l4 1M58 108l-4-1M139 102l3-3" stroke="#c57e2f" stroke-linecap="round" stroke-width="3"/>`;
}
function bloom(x,y,s,color) {
  return `<g transform="translate(${x} ${y}) scale(${s})">${many(14,i=>`<ellipse cy="-18" rx="7" ry="13" transform="rotate(${i*360/14})" fill="${color}" stroke="#cc7425" stroke-width=".8"/>`)}
  <circle r="14" fill="#8c4621"/>${many(8,i=>`<circle cy="-9" transform="rotate(${i*45})" r="1.5" fill="#db8341"/>`)}</g>`;
}
function bouquet(x,y,s) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M-48-33L-14 32H14L48-33L-10-4Z" fill="#f3c183" stroke="#996438" stroke-width="2"/>
    <path d="M0 10L-26-26Q-53-25-43-49Q-20-47-26-26M1 7L23-29Q22-52 45-55Q48-29 23-29" fill="#45754e"/>
    ${bloom(-4,-42,.89,'#ffad57')}${bloom(-23,-21,.72,'#f87561')}${bloom(20,-25,.78,'#fff4d8')}
    <path d="M-42-16L8 5L40-16L9 38H-10Z" fill="#fff7dd" stroke="#d89c67" stroke-width="2"/>
    <path d="M0 14Q-32-6-17 17Q-11 23 0 14Q32-6 17 17Q11 23 0 14L8 30M0 14L-10 27" stroke-width="4" fill="none" stroke="#b4443b"/></g>`;
}
function modelKit(index) {
  const color=index%2?'#c65e3d':'#3579a0';
  return `<g transform="translate(10 0) rotate(-5 80 60)" stroke="#214154" stroke-width="2.2" stroke-linejoin="round">
    <path d="M18 28L106 19L145 37V92L55 106L18 85Z" fill="#fdf8e7"/>
    <path d="M18 28L55 46V106L18 85Z" fill="${color}"/>
    <path d="M18 28L106 19L145 37L55 46Z" fill="#bbd8de"/>
    <path d="M62 52L139 44V77L62 88Z" fill="${color}"/>
    <path d="M66 94L104 88M110 88L135 84M29 58L45 66M29 65L45 73M29 72L43 80" stroke-linecap="round" stroke="#e9d4a6" stroke-width="3"/>
    <g transform="translate(100 62) skewY(-7)">
    <path d="M-9 15V6H9V15M0-14V-21" fill="#f5b141"/><circle cy="-21" r="3.4" fill="#ffcd4a"/>
    <rect x="-18" y="-12" width="36" height="23" rx="7" fill="#fff8d9"/>
    <rect x="-12" y="-7" width="24" height="12" rx="5" fill="#284753"/>
    <path d="M-6-3v4M6-3v4" stroke="#88dacb" stroke-width="3" stroke-linecap="round"/></g></g>`;
}
function dumplings(){
  const piece=(x,y,r)=>`<g transform="translate(${x} ${y}) rotate(${r})" stroke="#754926" stroke-linejoin="round" stroke-linecap="round">
    <path d="M-33 9Q-28-9-14-14L-7-16Q0-22 6-16Q12-19 17-11Q26-8 33 9C25 22-23 22-33 9Z" fill="#f9d18a" stroke-width="2.5"/>
    <path d="M-29 8Q-24-8-12-10Q3-18 17-7Q24-3 29 8Q0 20-29 8" fill="#fff3d0" stroke="none"/>
    <path d="M-26 4Q-20-4-19-9M-16 0Q-10-6-12-13M-6-3Q-2-10-5-17M5-4Q7-9 5-15M15-2Q15-8 13-13M24 3L20-8" fill="none" stroke-width="2"/>
    <path d="M-20 7Q-12 4-8 4" stroke="#fffdf2" stroke-width="4"/></g>`;
  return `<ellipse cx="90" cy="73" rx="77" ry="34" fill="#85aaa0" stroke="#405b51" stroke-width="3"/>
    <ellipse cx="90" cy="68" rx="78" ry="33" fill="#fff8e2" stroke="#405b51" stroke-width="3"/>
    <ellipse cx="90" cy="68" rx="66" ry="24" fill="#f1dfb8" stroke="#85aaa0" stroke-width="2"/>
    ${piece(73,40,-7)}${piece(116,56,21)}${piece(62,72,-13)}${piece(107,79,8)}`;
}
function other(kind){
  switch(kind){
    case 'dumpling':return dumplings();
    case 'plant':return plant(92,78,1.32);
    case 'bouquet':return bouquet(90,78,1);
    case 'sunflower':return `<path d="M100 104Q97 74 81 39M93 81Q43 87 42 59Q86 57 93 81M96 94Q100 64 137 60Q137 90 96 94" fill="#679150" stroke="#316442" stroke-width="4"/>`+bloom(80,43,1.17,'#ffc233');
    case 'cup':return `<g stroke="#224a46" stroke-width="3"><ellipse cx="127" cy="61" rx="20" ry="22" fill="none" stroke-width="9"/><path d="M44 34Q40 100 60 103H111Q124 91 123 34" fill="#5b9d8a"/><ellipse cx="83" cy="34" rx="40" ry="11" fill="#d1e0bc"/><ellipse cx="83" cy="36" rx="33" ry="7" fill="#407266" stroke="none"/><path d="M54 51L56 79" stroke="#b9d9ae" stroke-width="5" stroke-linecap="round"/></g>`;
    case 'bowl':return `<path fill="#f1be70" stroke="#754429" stroke-width="3" d="M22 48Q32 87 66 97V104H113V97Q149 83 158 48Z"/>${many(9,i=>`<path d="M${31+15*i} 50L${62+7*i} 91" stroke="#476463" stroke-width="5"/>`)}<ellipse cx="90" cy="47" rx="68" ry="17" fill="#fff4d7" stroke="#754429" stroke-width="3"/><ellipse cx="90" cy="48" rx="59" ry="11" fill="#e1bc8a"/>`;
    case 'vase':return `<path d="M65 104Q31 64 68 46Q83 42 75 18H105Q97 42 111 46Q148 63 115 104Z" fill="#d07049" stroke="#7e3e29" stroke-width="3"/><path d="M73 22H107M62 55L72 68L84 55L95 68L106 55L118 68M59 76H122M66 92H115" fill="none" stroke="#ffd890" stroke-width="5"/>`;
    case 'bagel':return `<ellipse cx="90" cy="72" rx="60" ry="36" fill="#9e451e"/><ellipse cx="90" cy="59" rx="42" ry="26" fill="none" stroke="#e28a31" stroke-width="38"/><ellipse cx="90" cy="53" rx="42" ry="24" fill="none" stroke="#ffbd54" stroke-width="18"/><ellipse cx="90" cy="62" rx="18" ry="9" fill="#b05823"/><ellipse cx="90" cy="68" rx="12" ry="4" fill="#f9ddaf"/>`;
    case 'toast':return `<path d="M44 46Q31 17 65 16H121Q152 23 143 58L141 92L109 105H44Z" fill="#db7427" stroke="#803a19" stroke-width="3"/><path d="M44 50Q25 16 69 15Q121 10 113 49L109 105H44Z" fill="#ffdf90" stroke="#a24920" stroke-width="5"/><path d="M122 42L121 95M133 39L132 92" stroke="#fbb652" stroke-width="4"/>`;
    case 'card':return `<g transform="rotate(-10 90 56)" stroke="#394e48" stroke-width="2"><path d="M30 20H155V104H30Z" fill="#fff8e7"/><path d="M39 29H146V94H39Z" fill="#b1d1c5" stroke="none"/><circle cx="114" cy="49" r="15" fill="#ffbd6b" stroke="none"/><path d="M40 93V64L68 43L96 64V74L122 56L145 74V93Z" fill="#e89167"/><path d="M54 93V68H72V93M110 83H137" fill="#605342"/></g>`;
    case 'book':return `<g transform="rotate(15 90 60)"><rect x="51" y="12" width="78" height="94" fill="#fff8db" stroke="#284f4a" stroke-width="3" rx="6"/><rect x="50" y="10" width="73" height="90" fill="#447e74" rx="5"/><path d="M60 10V100" stroke="#253f39" stroke-width="4"/><path d="M71 28H112V53H71Z" fill="#fff4da"/><path d="M79 36H104M79 43H100" stroke="#885233" stroke-width="2"/></g>`;
    case 'tape':return `<path d="M36 44H144V78A54 25 0 0 1 36 78Z" fill="#679e80" stroke="#355542" stroke-width="3"/><ellipse cx="90" cy="44" rx="54" ry="25" fill="#f7e3ad" stroke="#355542" stroke-width="3"/><ellipse cx="90" cy="44" rx="31" ry="13" fill="#9e6735"/>${many(5,i=>`<ellipse transform="translate(${50+i*20} ${85-(2-i)**2*2}) rotate(35)" ry="9" rx="5" fill="#f7d284"/>`)}`;
    default:return `<path d="M52 37H128L134 105H46Z" fill="#f3b35d" stroke="#624523" stroke-width="3"/><path d="M71 48Q71 2 90 13Q109 2 109 48" fill="none" stroke="#624523" stroke-width="4"/><path d="M72 66Q90 88 108 66" fill="none" stroke="#965337" stroke-width="4"/>`;
  }
}
// Shop snapshots can predate an illustration. Match the product itself before
// falling back to its shop theme, including in mixed stalls and order previews.
export function artwork(product,theme) {
  if(product.art && product.art!=='bag')return product.art;
  const name=product.name.normalize('NFKC').replace(/\s/g,'').replace(/\d{1,3}$/,'');
  if(/蛋糕$|^(?:cheese)?cake$/i.test(name))return 'cake';
  if(/(?:饺子|[水煎蒸锅汤虾]饺|锅贴)$|^(?:dumplings?|gyoza)$/i.test(name))return 'dumpling';
  if(/可颂$/.test(name))return name.includes('杏仁')?'almond':'croissant';
  if(/贝果$/.test(name))return 'bagel';
  if(/吐司$/.test(name))return 'toast';
  if(/拿铁$/.test(name))return 'latte';
  if(/(?:冰美式|冰黑咖啡)$/.test(name))return 'black';
  if(/花束$/.test(name))return 'bouquet';
  if(/盆栽$/.test(name))return 'plant';
  if(/明信片$/.test(name))return 'card';
  if(/手账本$/.test(name))return 'book';
  return theme==='model'?'kit':'bag';
}

// Keep ready-made illustrations for the original catalogue. Unmatched names
// get an immediate sketch while Qwen prepares a reviewable image.
export function needsDrawing(product,theme) {
  if(product.placeholder || (product.art && product.art!=='bag'))return false;
  const kind=artwork(product,theme);
  return ['bag','kit','dumpling'].includes(kind);
}

// Compatibility for a running older server. These labels never supply prices,
// saved products or prompts. Only the server may approve an inference input.
export function sketchNames(line) {
  return line.split(/[，,、。;；\n！!]/).map(s=>s.trim()
    .replace(/^(?:我(?:们|家)?(?:这里)?|本店)?(?:主要卖|主营|主打|出售|卖的是|卖|商品[:：]|提供)\s*[:：]?\s*/,'')
    .replace(/\s*(?:售价|单价|价格是|价格为|[:：])?\s*(?:[每一][杯个份张本盒套袋支枝只束盆卷条件块对碗瓶包串枚斤两根朵双幅片次台把克款])?\s*(?:[¥￥]|\d+\.?\d*\s*[元块]).*$/,'')
    .trim()).filter(s=>s && s.length<=24 && !/[<>]/.test(s)).slice(0,8);
}

export function picture(store,index) {
  const kind=artwork(store.products[index],store.theme);
  const src=store.productPictures?.[index] || (kind==='cake'?cakeImage:'');
  if(src && /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(src)){
    return `<div class="picture product-art" aria-hidden="true"><img src="${src}" alt=""></div>`;
  }
  const bg = ['#f7e6d1','#e0ebe2','#faeac8'][index%3];
  if(kind==='bag'){
    const initials=(store.products[index].name.match(/[\u3400-\u9fffA-Za-z0-9]/g)||[]).slice(0,2).join('');
    return `<div aria-hidden="true" class="picture letter-art" style="background-color:${bg}"><span>${initials}</span></div>`;
  }
  const drawing = kind==='kit'?modelKit(index):['black','latte'].includes(kind)?drink(kind==='latte'):
    ['croissant','almond'].includes(kind)?croissant(kind==='almond'):other(kind);
  return `<div aria-hidden="true" class="picture" style="background-color:${bg}"><svg viewBox="0 0 180 120" fill="none">
    <ellipse cx="93" cy="104" rx="61" ry="6" fill="#965528" opacity=".15"/>
    ${drawing}</svg></div>`;
}

// Local Z-Image Turbo 4-bit, generated once for the shared cake illustration.
const cakeImage='data:image/webp;base64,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';
