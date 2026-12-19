// Browser port of OpenDive app/speech.js (MIT, e80f2cbc30fd1be2ac53ab0ca01ffe07ccfab289).
// Keep OpenDive's 20 ms PCM blocks and local speech path. The browser VAD
// waits for real speech after device startup and tolerates slower delivery.
const WARMUP_BLOCKS = 15;
const PREROLL_BLOCKS = 30;
const END_SILENCE_BLOCKS = 38;
// A single “停” can be shorter than a normal command. Keep the normal
// threshold for business actions and only admit a narrow set of short words.
const MIN_VOICED_BLOCKS = 9;
const NORMAL_VOICED_BLOCKS = 16;
function rms(samples) {
  let power = 0;
  for (const sample of samples) power += sample ** 2;
  return Math.sqrt(power / Math.max(1,samples.length));
}
function wave(parts, rate) {
  const total=parts.reduce((sum,part)=>sum+part.length,0);
  const pcm=new Int16Array(total);
  let offset=0;
  for(const part of parts){pcm.set(part,offset);offset+=part.length;}
  const outputRate=16000, length=Math.floor(total*outputRate/rate);
  const bytes=new Uint8Array(44+length*2), header=new DataView(bytes.buffer);
  const label=(at,text)=>{for(let i=0;i<text.length;i++)bytes[at+i]=text.charCodeAt(i);};
  label(0,'RIFF');header.setUint32(4,36+length*2,true);label(8,'WAVEfmt ');
  header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,1,true);
  header.setUint32(24,outputRate,true);header.setUint32(28,outputRate*2,true);
  header.setUint16(32,2,true);header.setUint16(34,16,true);label(36,'data');header.setUint32(40,length*2,true);
  for(let i=0;i<length;i++) {
    const begin=Math.floor(i*rate/outputRate), end=Math.max(begin+1,Math.floor((i+1)*rate/outputRate));
    let sum=0;for(let j=begin;j<Math.min(end,total);j++)sum+=pcm[j];
    header.setInt16(44+i*2,Math.round(sum/(Math.min(end,total)-begin)),true);
  }
  let binary='';for(let i=0;i<bytes.length;i+=0x4000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x4000));
  return btoa(binary);
}
class OpenDiveCapture {
  constructor(onStatus,onResult,onError,onLevel=()=>{},onCaption=()=>{}) {
    this.onStatus=onStatus;this.onResult=onResult;this.onError=onError;this.onLevel=onLevel;
    this.onCaption=onCaption;
    this.active=false;this.processing=false;this.generation=0;
  }
  resetCapture() {
    this.preview?.abort();this.preview=null;
    this.nextCaption=18;
    this.parts=[];this.detected=false;this.totalBlocks=0;this.voiced=0;this.quiet=0;
    this.recent=[];this.background=[];this.threshold=380;this.level=0;this.ready=false;
  }
  async start() {
    if(this.active)return;
    const ticket=++this.generation;this.active=true;this.resetCapture();
    this.onLevel(0);this.onStatus('正在打开麦克风');
    try {
      const service=await fetch('/api/voice/status').then(r=>r.json());
      if(ticket!==this.generation)return;
      if(!service.ready)throw Error('语音暂不可用，请直接按下方按钮。');
      this.captions=!!service.liveCaptions;
      if(!navigator.mediaDevices?.getUserMedia)throw Error('当前浏览器未开放麦克风，请使用 Chrome 或 Safari 打开员工页。');
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
      if(ticket!==this.generation){stream.getTracks().forEach(track=>track.stop());return;}
      this.stream=stream;
      stream.getAudioTracks()[0].onended=()=>{
        if(ticket===this.generation){this.stop(false,false);this.onError('麦克风已断开，请重新连接。');}
      };
      this.context=new AudioContext({sampleRate:16000});
      await this.context.audioWorklet.addModule('/opendive-audio.js');
      if(ticket!==this.generation)return;
      this.node=new AudioWorkletNode(this.context,'pcm');this.rate=this.context.sampleRate;
      this.node.port.onmessage=event=>{if(ticket===this.generation)this.push(new Int16Array(event.data));};
      this.context.createMediaStreamSource(stream).connect(this.node);
      const mute=this.context.createGain();mute.gain.value=0;this.node.connect(mute).connect(this.context.destination);
      this.onStatus('正在准备');
      await this.context.resume();
    } catch(error) {
      if(ticket===this.generation){
        this.stop(false,false);
        const reason={NotAllowedError:'请允许此页使用麦克风，或直接按下方按钮。',NotFoundError:'没有找到麦克风，请直接按下方按钮。',NotReadableError:'麦克风正被占用，请先关闭其他录音。'};
        this.onError(reason[error.name] || (error.name==='Error' ? error.message : '麦克风没有打开，请直接按下方按钮。'));
      }
    }
  }
  push(data) {
    if(!this.active||this.processing||this.muted)return;
    const level=rms(data);this.totalBlocks++;this.parts.push(data);
    if(this.totalBlocks%5===0){this.level=Math.min(100,Math.round(level/45));this.onLevel(this.level);}
    if(!this.ready){
      this.background.push(level);
      if(this.parts.length>PREROLL_BLOCKS)this.parts.shift();
      if(this.totalBlocks>=WARMUP_BLOCKS){
        const sorted=[...this.background].sort((a,b)=>a-b);
        const noise=sorted[Math.floor(sorted.length*.4)]||0;
        this.threshold=Math.max(220,Math.min(1200,noise*2.3+120));
        this.ready=true;this.onStatus('正在聆听');
      }
      return;
    }
    const loud=level>this.threshold*(this.detected ? .75 : 1);
    if(!this.detected){
      if(this.parts.length>PREROLL_BLOCKS)this.parts.shift();
      this.recent.push(loud);if(this.recent.length>12)this.recent.shift();
      const speechBlocks=this.recent.filter(Boolean).length;
      if(speechBlocks>=7){this.detected=true;this.voiced=speechBlocks;this.quiet=0;this.onCaption('');this.onStatus('听到声音了');}
      return;
    }
    if(loud){this.voiced++;this.quiet=0;}else this.quiet++;
    if(this.quiet>=END_SILENCE_BLOCKS){
      if(this.voiced>=MIN_VOICED_BLOCKS){this.stop(true);return;}
      // A microphone startup click or brief noise must never submit an utterance.
      this.detected=false;this.voiced=0;this.quiet=0;this.recent=[];
      this.parts=this.parts.slice(-PREROLL_BLOCKS);
      this.onStatus('继续聆听');
    }else if(this.parts.length>=700){this.stop(true);}
    else if(this.captions && !this.preview && this.quiet<6 && this.voiced>=this.nextCaption){
      this.nextCaption=this.voiced+24;
      this.caption();
    }
  }
  async caption() {
    // These words may be incomplete or corrected by the speaker. They only
    // update the subtitle, never the command form or action handler.
    const controller=this.preview=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),2000);
    try {
      const audio=wave(this.parts,this.rate||16000);
      const response=await fetch('/api/voice/preview',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({audio})});
      if(!response.ok)return;
      const data=await response.json();
      if(controller===this.preview && this.detected && this.active && !this.muted && data.text)
        this.onCaption(data.text);
    } catch {} finally {
      clearTimeout(timeout);
      if(this.preview===controller)this.preview=null;
    }
  }
  async stop(submit=false,report=true) {
    if(!this.active)return;
    this.onLevel(0);
    if(!submit || this.processing || !this.detected || this.voiced<MIN_VOICED_BLOCKS){
      this.generation++;
      this.active=false;this.processing=false;
      this.onCaption('');
      this.request?.abort();
      this.node?.disconnect();
      this.stream?.getTracks().forEach(track=>track.stop());
      this.context?.close().catch(()=>{});
      this.node=this.context=this.stream=null;
      this.resetCapture();
      if(report)this.onStatus('语音已关闭');
      return;
    }
    // One permission and one stream per session. Ignore input during recognition
    // and spoken feedback, including the browser's own pronunciation of commands.
    const ticket=this.generation;
    this.processing=true;
    const short=this.voiced<NORMAL_VOICED_BLOCKS;
    const clip=wave(this.parts,this.rate||16000);
    this.resetCapture();
    this.onStatus('正在识别');
    const request=this.request=new AbortController();
    const deadline=setTimeout(()=>request.abort(),55000);
    try {
      const response=await fetch('/api/voice/transcribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audio:clip}),signal:this.request.signal});
      const data=await response.json();
      if(ticket!==this.generation)return;
      if(!response.ok){
        if(/未检测到|没有识别到/.test(data.error))await this.onResult('');
        else throw Error(data.error);
      }else if(data.final!==false) {
        const word=String(data.text||'').replace(/[。！？、，\s.,!?]/g,'');
        if(!short || /^(停|急停|停下|是|是的|没事|不是|不|取消)$/.test(word)) await this.onResult(data.text);
      }
      if(ticket!==this.generation)return;
      this.processing=false;
    }catch(error){
      if(ticket===this.generation){
        this.stop(false,false);
        this.onError('语音暂时中断，请重试或按下方按钮。');
      }
    }finally{clearTimeout(deadline);}
  }
}
window.OpenDiveCapture=OpenDiveCapture;
