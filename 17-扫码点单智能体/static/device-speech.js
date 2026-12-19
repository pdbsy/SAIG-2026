// Local recognition for browsers without a guaranteed on-device speech API.
// Model assets and the isolated WASM worker are served by the ordering page.
let library,loaded
function runtime(){
  if(!library)library=new Promise((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='/dictation/vosk.js'
    script.onload=()=>resolve(window.Vosk)
    script.onerror=()=>reject(Error('runtime'))
    document.head.append(script)
  }).catch(err=>{library=null;throw err})
  return library
}
async function init(lang){
  const library=await runtime()
  const model=new library.Model('/dictation/'+lang+'.tar.gz',-2)
  return new Promise((resolve,reject)=>{
    const fail=()=>{
      clearTimeout(timer)
      model.worker.terminate()
      reject(Error('model'))
    }
    const timer=setTimeout(fail,165000)
    model.worker.addEventListener('error',fail,{once:true})
    model.on('error',fail)
    model.on('load',event=>{
      if(!event.result)return fail()
      clearTimeout(timer)
      model.worker.removeEventListener('error',fail)
      resolve(model)
    })
  })
}
function modelFor(lang){
  if(loaded?.lang!==lang){
    const entry={lang}
    loaded?.promise.then(old=>old.worker.terminate(),()=>{})
    entry.promise=init(lang).catch(err=>{if(loaded===entry)loaded=null;throw err})
    loaded=entry
  }
  return loaded.promise
}

export function hasDeviceModel(){
  return document.body.hasAttribute('data-dictation')&&navigator.mediaDevices?.getUserMedia
    &&window.WebAssembly&&window.AudioContext&&window.AudioWorkletNode&&window.Worker
}

export class DeviceSpeech {
  start(){
    this.closed=false
    this.finals=[]
    this.frames=[]
    this.setup().catch(err=>{
      if(!this.closed)this.onerror({error:err.name==='NotAllowedError'?'not-allowed':err.message})
    })
  }
  async setup(){
    const lang=this.lang==='zh-CN'?'zh':'en'
    // Start both APIs in the click gesture, including on mobile Safari.
    let ctx
    try{ctx=new AudioContext({sampleRate:16000})}catch{ctx=new AudioContext()}
    this.ctx=ctx
    const permission=navigator.mediaDevices.getUserMedia({audio:{
      channelCount:1,noiseSuppression:true,echoCancellation:true,autoGainControl:true
    },video:false})
    const resume=ctx.resume()
    resume.catch(()=>{}) // permission may be denied while the context is starting
    const stream=await permission
    if(this.closed){stream.getTracks().forEach(t=>t.stop());return}
    this.stream=stream
    stream.getAudioTracks()[0].onended=()=>{if(!this.closed)this.onerror({error:'ended'})}
    await resume
    if(this.closed)return
    this.onloading?.()
    const model=modelFor(lang)
    model.catch(()=>{})
    await ctx.audioWorklet.addModule('/static/pcm.js')
    if(this.closed)return
    const capture=this.capture=new AudioWorkletNode(ctx,'dictation-samples')
    const source=this.source=ctx.createMediaStreamSource(stream)
    const volume=ctx.createGain()
    volume.gain.value=0
    const maxFrames=Math.ceil(ctx.sampleRate*15/2048)
    capture.port.onmessage=({data})=>{
      if(this.closed)return
      if(this.rec)this.rec.acceptWaveformFloat(data,ctx.sampleRate)
      else if(this.frames.length<maxFrames){
        this.frames.push(data)
        if(this.frames.length===maxFrames)this.onbufferfull?.()
      }
    }
    source.connect(capture).connect(volume).connect(ctx.destination)
    const engine=await model
    if(this.closed)return
    this.rec=new engine.KaldiRecognizer(ctx.sampleRate)
    this.rec.on('partialresult',event=>this.report(event.result?.partial,false))
    this.rec.on('result',event=>this.report(event.result?.text,true))
    this.rec.on('error',()=>{if(!this.closed)this.onerror({error:'recognition'})})
    this.onstart()
    for(const data of this.frames)this.rec.acceptWaveformFloat(data,ctx.sampleRate)
    this.frames=[]
  }
  report(words,final){
    if(!words||this.closed)return
    let text=words.trim()
    // Common ASR confusion at the start of a quantity. The order parser
    // still has to match the entire sentence, units and unique menu items.
    if(this.lang==='zh-CN')text=text.replace(/\s+/g,'')
      .replace(/^(?:难以|来以|来亿)(?=[碗杯份盘个颗道])/,'来一')
    if(!text||(!final&&text===this.last))return
    this.last=final?'':text
    const line=Object.assign([{transcript:text}],{isFinal:final})
    const results=[...this.finals,line]
    if(final)this.finals.push(line)
    this.onresult({resultIndex:results.length-1,results})
  }
  abort(){
    this.closed=true
    this.frames=[]
    this.source?.disconnect()
    this.capture?.disconnect()
    this.capture?.port.close()
    this.stream?.getTracks().forEach(track=>track.stop())
    this.ctx?.close().catch(()=>{})
    this.rec?.remove()
    this.rec=null
  }
}

