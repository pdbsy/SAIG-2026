"use strict";

// Original line illustration. The map is schematic, distances use the server coordinates.
function drawDolphin(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = "#123e65";
  function shape(path, color) {
    const p = new Path2D(path);
    ctx.fillStyle = color;
    ctx.fill(p);
    ctx.stroke(p);
  }
  shape("M39 32 Q40 18 55 14 Q52 25 63 31 Z", "#148abc");
  shape("M29 66 Q16 58 9 67 Q13 72 19 73 Q10 78 12 87 Q29 85 33 73", "#1ab9d5");
  shape("M25 70 C22 48 32 26 56 25 C83 22 85 45 88 48 Q101 48 94 56 Q86 62 79 61 C64 75 40 65 30 76Z", "#27bad6");
  shape("M31 72 C46 58 55 49 77 55 Q86 55 94 54 Q86 62 79 61 C64 75 40 65 31 74Z", "#fff8e3");
  shape("M50 55 Q42 61 42 73 Q56 73 62 59", "#148ebf");
  ctx.fillStyle = "#123e65";
  ctx.beginPath();ctx.arc(73, 42, 3.4, 0, 2*Math.PI);ctx.fill();
  ctx.fillStyle = "#ff9882";
  ctx.beginPath();ctx.ellipse(67, 49, 4.4, 2.4, 0, 0, 2*Math.PI);ctx.fill();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.stroke(new Path2D("M39 42 Q45 32 58 32"));
  ctx.restore();
}

function campusMap(zone, mobile) {
  const canvas = document.getElementById("campus");
  const c = canvas.getContext("2d");
  const ink = "#254f67";
  const road = "#fffdf0";
  const sun = "#ffb742";
  const lawn = "#c7e8c4";
  const teal = "#168b88";
  const blue = "#1597d2";
  const coral = "#ff8552";
  const path = (d, fill, stroke = ink, width = 1.5) => {
    const shape = new Path2D(d);
    if (fill) { c.fillStyle = fill; c.fill(shape); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(shape); }
  };
  const rect = (x, y, w, h, fill, stroke = ink, radius = 3) => {
    c.beginPath(); c.roundRect(x,y,w,h,radius);
    c.fillStyle = fill; c.fill();
    if (stroke) { c.strokeStyle=stroke;c.lineWidth=1.5;c.stroke(); }
  };
  const dot = (x,y,r,color) => {
    c.beginPath(); c.arc(x,y,r,0,2*Math.PI); c.fillStyle=color; c.fill();
  };
  c.setTransform(2, 0, 0, 2, 0, 0);
  c.lineJoin = "round"; c.lineCap = "round";
  rect(0,0,680,275,"#daf0dc",null,0);
  path("M-8 92 Q75 78 126 113 T305 161 Q461 185 479 93 T720 83",null,road,18);
  path("M132 -10 Q187 118 97 290 M310 -10 Q248 101 366 151 T563 290 M-5 227 Q134 143 264 206 T705 93",null,road,11);
  path("M400 -12 C421 55 430 67 496 68 S634 25 716 67 M-10 44 Q32 3 123 31",null,road,9);
  path("M-10 277 C66 114 147 273 277 250 Q361 233 379 273L-10 290Z","#94dce9",null);
  path("M575 285 Q593 203 709 187 L690 301Z","#98deec",null);
  path("M7 272 Q63 191 127 240 M596 265 Q631 224 669 222",null,"#d2f7fb",4);
  rect(518,8,128,81,lawn,null,36);
  rect(146,141,151,98,lawn,null,35);
  rect(20,12,97,65,lawn,null,24);
  for (const [x,y] of [[28,133],[54,48],[65,148],[164,37],[352,46],[222,90],[390,245],[623,41],[334,186],[623,147],[588,112],[303,235],[443,121],[90,201],[586,203],[253,155],[158,168],[656,128],[67,36],[400,62]]) {
    dot(x+4,y+4,10,"#b2d4b3");
    dot(x,y-4,9,teal);
    dot(x-2,y-6,7,"#69c59e");
    path(`M${x} ${y-4} v14`,null,ink,1.7);
  }
  const markers = [
    ["A区", 106,79,"图书馆"],["B区",300,68,"食堂"],["C区",541,71,"快递站"],
    ["D区",216,182,"体育馆"],["E区",493,180,"宿舍楼"]
  ];
  for (const [code,x,y,label] of markers) {
    c.save(); c.translate(x,y);
    const active = zone === code;
    if (active) {
      dot(0,-6,49,"#0879b41c");
      c.setLineDash([5,5]);c.strokeStyle = "#0078af";c.lineWidth = 2;
      c.beginPath();c.arc(0,-6,48,0,Math.PI*2);c.stroke();c.setLineDash([]);
    }
    rect(-31,-5,70,21,"#40707130",null,10);
    if (code === "A区") {
      rect(-29,-19,58,28,"#fff3d6");
      path("M-35 -19 L0 -37 L35 -19Z",sun);
      dot(0,-25,3,ink);
      for (let x=-23;x<=23;x+=14) rect(x,-17,5,24,road);
      rect(-32,7,64,5,road);
    } else if (code === "B区") {
      rect(-27,-24,54,34,road);
      rect(-20,-7,18,17,"#90d9ed");
      rect(5,-7,15,10,"#90d9ed");
      for (let i=0; i<7; i++) rect(-31+i*9,-25,9,13,i%2 ? road : coral);
      path("M-30 -25 L-25 -31 H25 L32 -25Z",coral);
    } else if (code === "C区") {
      rect(-27,-21,54,31,road);
      rect(-31,-28,62,9,blue);
      rect(-21,-12,21,22,"#6bacbb");
      rect(6,-9,19,19,sun);
      path("M16 -9 v7",null,ink);
      rect(17,-3,15,14,"#f8d391");
    } else if (code === "D区") {
      path("M-39 6 Q-34 -28 -4 -28 Q30 -31 39 6Z",blue);
      path("M-22 5 Q-20 -25 0 -28 Q20 -25 22 5Z","#83cbe3");
      rect(-38,-4,76,15,road);
      for(let i=-29; i<31;i+=12) rect(i,0,9,9,"#64bccc");
    } else {
      rect(-24,-35,47,45,road); rect(-28,-39,55,7,coral);
      for(let i=0;i<3;i++) for(let j=0;j<3;j++) rect(-18+14*i,-27+12*j,8,8,"#8ed0dd",ink,1);
    }
    const w = mobile?132:96;
    const h = mobile?37:28;
    rect(-w/2,17,w,h,active ? "#105883" : "#fffef9",active?"#105883":"#d2e0d8",h/2);
    c.font = `bold ${mobile?22:15}px "PingFang SC",sans-serif`;
    c.fillStyle = active?"#ffffff":ink;c.textAlign="center"; c.textBaseline="middle";
    c.fillText(code[0]+" · "+label,0,18+h/2);
    c.restore();
  }
  for (const [code, x, y, label] of [["F区",389,141,"教学楼"], ["G区",350,251,"南门"], ["H区",620,177,"东门"]]) {
    const w = mobile ? 114 : 86;
    rect(x-w/2,y-15,w,30,zone===code?ink:"#fffef9","#badbd3",15);
    c.fillStyle = zone===code ? "#fff" : ink;
    c.textAlign="center"; c.textBaseline="middle";
    c.font=`bold ${mobile?19:14}px "PingFang SC", sans-serif`;
    c.fillText(code[0]+" · "+label,x,y);
  }
  drawDolphin(c, 10, 186, 88);
  drawDolphin(document.getElementById("dolphin").getContext("2d"), 0, -3, 127);
}
