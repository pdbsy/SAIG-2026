"use strict";
// A single-page RGB PDF for each custom item. All dimensions in this module are millimetres until serialization.
const Press = (() => {
  const utf8 = new TextEncoder();
  const ascii = new TextDecoder("latin1");
  const pt = 72/25.4;
  const n = value => Number((value*pt).toFixed(6));
  const coords = values => values.map(n).join(" ");
  const mm = value => Number((value/pt).toFixed(4));
  const hexText = text => "FEFF" + text.split("").map(ch=>ch.charCodeAt(0).toString(16).padStart(4,"0")).join("").toUpperCase();

  function layout(row) {
    const {width_mm:w,height_mm:h,bleed_mm:b} = row;
    const left = 11, bottom = 19;
    const x = left+b, y = bottom+b;
    const right = x+w+b, top = y+h+b;
    const marks = [];
    for (const tx of [x,x+w]) {
      marks.push([tx,bottom-1,tx,bottom-6], [tx,top+1,tx,top+6]);
    }
    for (const ty of [y,y+h]) {
      marks.push([left-1,ty,left-6,ty], [right+1,ty,right+6,ty]);
    }
    return {media:[0,0,right+11,top+11], trim:[x,y,x+w,y+h], bleed:[left,bottom,right,top], marks};
  }

  // Reflect only the part outside the trim. The central placement uses the original pixel grid.
  function placements(trim) {
    const [x,y,x1,y1] = trim;
    const tiles = [];
    for (const [left,width] of [[x,x1-x],[x,x-x1],[2*x1-x,x-x1]]) {
      for (const [bottom,height] of [[y,y1-y],[y,y-y1],[2*y1-y,y-y1]]) {
        tiles.push([width,0,0,height,left,bottom]);
      }
    }
    return tiles;
  }

  function backgroundCommand(color,box) {
    const rgb=color.slice(1).match(/../g).map(s=>(parseInt(s,16)/255).toFixed(7));
    return rgb.join(" ")+" rg "+coords(box)+" re f";
  }

  function canvas(w,h) {
    const el = document.createElement("canvas");
    el.width=w; el.height=h;
    const ctx = el.getContext("2d",{alpha:false,willReadFrequently:true});
    if (!ctx) throw new Error("设备图像内存不足，请缩小批次或图片。");
    ctx.fillStyle="#fff";
    ctx.fillRect(0,0,w,h);
    return ctx;
  }

  function labelText(row) {
    return [row.id, row.part, row.material].filter(Boolean).join(" | ");
  }
  function label(row, pageWidth) {
    const scale = 24;
    const width = pageWidth-6;
    const ctx = canvas(Math.round(width*scale), 10*scale);
    ctx.fillStyle = "#111";
    const lines = ["编号  "+row.id+(row.part?"    部件  "+row.part:""), "材质  "+row.material];
    for (const [i,line] of lines.entries()) {
      ctx.font = '600 78px "PingFang SC","Microsoft YaHei",sans-serif';
      const size = Math.min(78,Math.floor(78*(ctx.canvas.width-4)/ctx.measureText(line).width));
      if (size < 55) throw new Error(row.id+" 标注超出纸宽，请缩短编号、部件名称或材质文字。");
      ctx.font = '600 '+size+'px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textBaseline="middle";
      ctx.fillText(line,2,60+120*i);
    }
    return ctx;
  }

  async function imageObject(ctx) {
    const {width,height} = ctx.canvas;
    const rgb = new Uint8Array(width*height*3);
    // Read in strips to keep the peak RGBA buffer small on phones.
    let offset=0;
    for (let y=0;y<height;y+=128) {
      const data=ctx.getImageData(0,y,width,Math.min(128,height-y)).data;
      for (let p=0;p<data.length;p+=4) {
        rgb[offset++]=data[p]; rgb[offset++]=data[p+1]; rgb[offset++]=data[p+2];
      }
    }
    ctx.canvas.width=ctx.canvas.height=1;
    const compressed = new Blob([rgb]).stream().pipeThrough(new CompressionStream("deflate"));
    const data = await new Response(compressed).blob();
    const header = "/Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /Width "+width+" /Height "+height+
                   " /BitsPerComponent 8 /Filter /FlateDecode";
    return stream(data,header);
  }

  function stream(data, attributes="") {
    return new Blob(["<< "+attributes+" /Length "+data.size+" >>\nstream\n",data,"\nendstream"]);
  }

  function assemble(objects) {
    const parts=[new Blob(["%PDF-1.4\n%",new Uint8Array([226,227,207,211]),"\n"])];
    let size=parts[0].size;
    const offsets=["0000000000 65535 f "];
    objects.forEach((obj,i)=>{
      const part = new Blob([(i+1)+" 0 obj\n",obj,"\nendobj\n"]);
      offsets.push(String(size).padStart(10,"0")+" 00000 n ");
      parts.push(part); size+=part.size;
    });
    parts.push("xref\n0 "+offsets.length+"\n"+offsets.join("\n")+"\ntrailer\n<< /Root 1 0 R /Info 7 0 R /Size "+
               offsets.length+" >>\nstartxref\n"+size+"\n%%EOF\n");
    return new Blob(parts,{type:"application/pdf"});
  }

  async function make(row) {
    if (!row.file || row.errors.length) throw new Error("请先完成本地预检。");
    const {media,trim,bleed,marks} = layout(row);
    const [left,bottom,right,top] = bleed;
    const material = label(row,media[2]);
    const image = await Sheet.decode(row.file);
    let art;
    try {
      if (row.px[0]!==image.width || row.px[1]!==image.height) throw new Error("设计稿有变，请重新预检。");
      art = canvas(image.width,image.height);
      art.drawImage(image,0,0);
    } finally { image.close(); }
    const fillBox=[left,bottom,right-left,top-bottom];
    const code = ["q "+coords(fillBox)+" re W n"];
    const tiles=placements(trim);
    if (row.background) code.push(backgroundCommand(row.background,fillBox));
    for (const tile of (row.background?tiles.slice(0,1):tiles)) code.push("q "+coords(tile)+" cm /Art Do Q");
    code.push("Q", "0 G 0.35 w");
    for (const mark of marks) code.push(coords(mark.slice(0,2))+" m "+coords(mark.slice(2))+" l S");
    code.push("/Span << /ActualText <"+hexText(labelText(row))+"> >> BDC",
              "q "+coords([media[2]-6,0,0,10,3,1.6])+" cm /Label Do Q","EMC");
    const boxes = "/MediaBox ["+coords(media)+"] /CropBox ["+coords(media)+"] /TrimBox ["+
                  coords(trim)+"] /BleedBox ["+coords(bleed)+"]";
    const pdf=assemble([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
      "<< /Type /Page /Parent 2 0 R "+boxes+" /Resources << /XObject << /Art 5 0 R /Label 6 0 R >> >> /Contents 4 0 R >>",
      stream(new Blob([code.join("\n")])),
      await imageObject(art),
      await imageObject(material),
      "<< /Title <"+hexText(row.id)+"> /Subject <"+hexText(row.material)+"> >>"
    ]);
    const report = await inspect(pdf,row);
    return {pdf,report};
  }

  async function inspect(pdf,row) {
    const read = async (lo,hi) => ascii.decode(await pdf.slice(lo,hi).arrayBuffer());
    const tail=await read(-512);
    const start=Number(/startxref\n(\d+)\n%%EOF/.exec(tail)?.[1]);
    if (!start) throw new Error("PDF 交叉引用表缺失");
    const xref=(await read(start)).split("\n");
    const pos=i=>Number(xref[i+2].slice(0,10));
    const head=await read(pos(3),pos(5));
    const code=head.split("stream\n")[1].split("\nendstream")[0];
    const pic=await read(pos(5),pos(5)+220);
    const tag=await read(pos(6),pos(6)+220);
    const check = (value,name) => {
      if (!value) throw new Error(row.id+" 回读异常 · "+name);
    };
    const box = name => new RegExp("/"+name+" \\[([\\d. ]+)\\]").exec(head)[1].split(" ").map(Number).map(mm);
    const trim=box("TrimBox"), bleed=box("BleedBox"), media=box("MediaBox");
    const size=[trim[2]-trim[0],trim[3]-trim[1]].map(v=>+v.toFixed(4));
    const margins=trim.map((v,i)=>+((v-bleed[i])*(i<2?1:-1)).toFixed(4));
    const close=(a,b)=>a.length===b.length && a.every((v,i)=>Math.abs(v-b[i])<=.001);
    check(close(size,[row.width_mm,row.height_mm]) && margins.every(v=>Math.abs(v-row.bleed_mm)<=.001),"成品尺寸或出血");
    const clip=code.split(" re W n")[0].slice(2).split(" ").map(Number).map(mm);
    check(close(clip,[bleed[0],bleed[1],bleed[2]-bleed[0],bleed[3]-bleed[1]]),"出血裁剪");
    const tiles=Array.from(code.matchAll(/q ([-\d. ]+) cm \/Art Do Q/g),m=>m[1].split(" ").map(Number).map(mm));
    const expected=placements(trim);
    if (row.background) {
      const fill=/([\d. ]+) rg ([\d. ]+) re f/.exec(code);
      check(fill && fill[1]===backgroundCommand(row.background,[]).split(" rg")[0]
            && close(fill[2].split(" ").map(Number).map(mm),clip),"同色出血铺图");
    }
    check(tiles.length===(row.background?1:9) && tiles.every((tile,i)=>close(tile,expected[i])),"出血与主图放置");
    const pixels = str=>/\/Width (\d+) \/Height (\d+)/.exec(str).slice(1).map(Number);
    const [wp,hp]=pixels(pic);
    const ppi=Math.min(wp/size[0],hp/size[1])*25.4;
    check(wp===row.px[0] && hp===row.px[1] && ppi>=300-1e-8,"图像尺寸或分辨率");
    const marks=Array.from(code.matchAll(/([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l S/g),m=>m.slice(1).map(Number).map(mm));
    const required=[];
    for (const x of [trim[0],trim[2]]) {
      required.push([x,bleed[1]-1,x,bleed[1]-6],[x,bleed[3]+1,x,bleed[3]+6]);
    }
    for (const y of [trim[1],trim[3]]) {
      required.push([bleed[0]-1,y,bleed[0]-6,y],[bleed[2]+1,y,bleed[2]+6,y]);
    }
    check(marks.length===8 && required.every(m=>marks.some(line=>close(line,m))),"裁切线");
    check(code.includes(hexText(labelText(row))) && code.includes("cm /Label Do Q")
          && pixels(tag)[1]===240 && close(media,box("CropBox")) && bleed[1]>=18.99,"标注或留白");
    return {id:row.id,part:row.part||"",material:row.material,trim:size,bleed:margins,ppi:+ppi.toFixed(2),marks:8,
            label_ok:true,edges_ok:true,passed:true};
  }

  // Uncompressed UTF-8 ZIP container. PDF image streams have already been deflated.
  const crcTable=Uint32Array.from({length:256},(_,value)=>{
    let crc=value;
    for (let j=0;j<8;j++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    return crc;
  });

  async function zip(files) {
    const parts=[],directory=[];
    let offset=0, directorySize=0;
    for (const [filename,blob] of files) {
      const name=utf8.encode(filename);
      let crc=0xffffffff;
      for (const b of new Uint8Array(await blob.arrayBuffer())) crc=(crc>>>8)^crcTable[(crc^b)&255];
      const header=new DataView(new ArrayBuffer(30));
      header.setUint32(0,0x04034b50,true);
      header.setUint16(4,20,true);
      header.setUint16(6,0x800,true);
      const now=new Date();
      header.setUint16(10,(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1),true);
      header.setUint16(12,((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),true);
      header.setUint32(14,~crc,true);
      header.setUint32(18,blob.size,true);
      header.setUint32(22,blob.size,true);
      header.setUint16(26,name.length,true);
      parts.push(header,name,blob);
      const entry=new DataView(new ArrayBuffer(46));
      entry.setUint32(0,0x02014b50,true);
      entry.setUint16(4,20,true);
      new Uint8Array(entry.buffer).set(new Uint8Array(header.buffer,4),6);
      entry.setUint32(42,offset,true);
      directory.push(entry,name);
      directorySize+=46+name.length;
      offset+=30+name.length+blob.size;
    }
    const end=new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true);
    end.setUint16(8,files.length,true); end.setUint16(10,files.length,true);
    end.setUint32(12,directorySize,true); end.setUint32(16,offset,true);
    return new Blob([...parts,...directory,end],{type:"application/zip"});
  }

  async function batch(rows,progress,pack=true) {
    const files=[], records=[];
    for (const [i,row] of rows.entries()) {
      progress(i+1,rows.length);
      const {pdf,report}=await make(row);
      files.push([row.id+".pdf",pdf]);
      records.push(report);
    }
    const csvRows=[["物料编号","部件名称","裁切宽mm","裁切高mm","左出血mm","下出血mm","右出血mm","上出血mm","有效PPI","裁切线数","材质","结果"],
      ...records.map(r=>[r.id,r.part,...r.trim,...r.bleed,r.ppi,r.marks,r.material,"PASS"])];
    const text=csvRows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\r\n");
    const csv=new Blob(["\uFEFF",text],{type:"text/csv;charset=utf-8"});
    const archive=pack?await zip([...files,["preflight.csv",csv]]):null;
    records.forEach((r,i)=>r.pdf=URL.createObjectURL(files[i][1]));
    return {records,csv:URL.createObjectURL(csv),zip:archive?URL.createObjectURL(archive):null};
  }
  function checkLabel(row) {
    const ctx=label(row,layout(row).media[2]);
    ctx.canvas.width=ctx.canvas.height=1;
  }
  return {batch,inspect,checkLabel,layout,label};
})();
