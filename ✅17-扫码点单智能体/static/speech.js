import {t} from './language.js'
// Only the local computer has bundled recognition files. A scanned guest
// page never requests a speech model, even if native recognition fails.
let localSpeech
if(document.body.hasAttribute('data-dictation')&&matchMedia('(pointer:fine)').matches){
  try{
    const local=await import('./device-speech.js')
    if(local.hasDeviceModel())localSpeech=local.DeviceSpeech
  }catch{/* Still allow the browser's own recognition. */}
}
const nativeSpeech=()=>typeof window.SpeechRecognition==='function'?window.SpeechRecognition:window.webkitSpeechRecognition
export function voiceHint(){
  if(localSpeech)return t('本机语音输入，录音留在浏览器','On-device speech input')
  if(!window.isSecureContext||typeof nativeSpeech()!=='function')return t('打开输入栏，使用键盘麦克风','Use the keyboard microphone')
  return t('系统语音输入，可能联网','System speech input may use the network')
}
let speaking=null, readingDone=null
let listening=null

export function stopReading(){
  if(!speaking)return
  speaking.textContent=t('听介绍','Listen')
  speaking=null
  window.speechSynthesis?.cancel()
  readingDone?.();readingDone=null
}

export function readAloud(button,text,notify){
  if(speaking){stopReading();return}
  const speech=window.speechSynthesis
  if(!speech || !window.SpeechSynthesisUtterance)return notify(t('此浏览器不支持朗读，请在系统浏览器打开。','Read-aloud is unavailable. Try your system browser.'))
  const english=document.documentElement.lang==='en'
  const voice=speech.getVoices().find(v=>v.localService && (english?/^en/i:/^zh[-_](CN|Hans)/i).test(v.lang))
    ||speech.getVoices().find(v=>v.localService && !english && /^zh/i.test(v.lang))
  if(!voice)return notify(t('请在手机系统设置中启用中文朗读语音，再试一次。','Please enable an English voice in device settings.'))
  const utterance=new SpeechSynthesisUtterance(text)
  utterance.voice=voice
  utterance.lang=voice.lang
  utterance.rate=.93
  speaking=button
  button.textContent=t('停止朗读','Stop')
  const done=new Promise(resolve=>{readingDone=resolve})
  const reset=()=>{if(speaking===button){button.textContent=t('听介绍','Listen');speaking=null;readingDone?.();readingDone=null}}
  utterance.onend=reset
  utterance.onerror=e=>{reset();if(!['canceled','interrupted'].includes(e.error))notify(t('无法朗读，请检查设备语音设置。','Check voice settings on your device.'))}
  try{speech.speak(utterance)}catch{reset();notify(t('此浏览器暂时不能朗读。','Read-aloud is unavailable.'))}
  return done
}

export function mountVoice(){
  const panel=listening?.panel
  if(!panel)return
  const dialog=document.querySelector('#bill')
  if(dialog.open){
    if(panel.parentElement!==dialog)dialog.append(panel)
  }else if(panel.parentElement!==document.querySelector('main')){
    document.querySelector('#reply').before(panel)
  }
}

// Keep start() in the tap gesture. Speech processing is managed by the browser.
export function dictate(button,notify,send,guide){
  if(listening)return cancelVoice()
  stopReading()
  const field=document.querySelector('#question'),dialog=document.querySelector('#bill')
  delete field.dataset.dictation
  const panel=document.querySelector('#voiceState')
  const controller=new AbortController()
  const Speech=localSpeech||nativeSpeech()
  const english=document.documentElement.lang==='en'
  const lang=english?'en-US':'zh-CN'
  let speech,turn,startTimer,queue=Promise.resolve()
  const job={panel,cancel(){
    if(listening!==job)return
    listening=null
    controller.abort()
    stopMic()
    stopReading()
    button.classList.remove('listening')
    button.setAttribute('aria-label',t('语音输入','Voice order'))
    button.setAttribute('aria-pressed','false')
    panel.hidden=true
    document.querySelector('#reply').before(panel)
    document.body.classList.remove('voice-on')
  }}
  listening=job
  panel.innerHTML='<div><strong></strong><span class="heard"></span><small></small></div><button type="button"></button>'
  const stop=panel.querySelector('button'),heard=panel.querySelector('.heard')
  stop.onclick=job.cancel
  stop.textContent=t('取消','Cancel')
  button.setAttribute('aria-pressed','true')
  button.setAttribute('aria-label',t('取消语音输入','Cancel voice order'))
  function status(title,hint=guide()){
    if(listening!==job)return
    mountVoice()
    document.body.classList.add('voice-on')
    panel.hidden=false
    panel.querySelector('strong').textContent=title
    panel.querySelector('small').textContent=hint
  }
  function fallback(reason){
    if(listening!==job)return
    job.cancel()
    if(!dialog.open){
      field.dataset.dictation='keyboard'
      field.focus({preventScroll:true})
      const placeholder=field.placeholder
      field.placeholder=t('点键盘麦克风，说完点箭头','Tap the keyboard mic, then send')
      field.addEventListener('blur',()=>{field.placeholder=placeholder},{once:true})
    }
    notify(reason+(dialog.open?t('请用页面按钮。',' Use the buttons.'):
      t('点键盘上的麦克风说话，或直接打字。',' Tap the keyboard mic or type.')))
  }
  function stopMic(){
    clearTimeout(startTimer)
    const current=speech
    speech=null
    if(turn&&!turn.keepText&&document.activeElement!==field)field.value=turn.prefix
    turn=null
    try{current?.abort()}catch{/* Already stopped by the browser. */}
  }
  const ready=feedback=>status(localSpeech?t('正在听 · 本机识别','Listening · On device'):
    t('正在听 · 系统语音可能联网','Listening · May use network'),feedback||guide())
  function start(){
    if(listening!==job||document.hidden)return job.cancel()
    let mic
    try{
      mic=new Speech()
      mic.lang=lang
      mic.continuous=true
      mic.interimResults=true
      mic.maxAlternatives=1
    }catch{return fallback(t('此浏览器无法启用语音。','Voice input is unavailable.'))}
    speech=mic
    let completed=0
    const active=()=>listening===job&&speech===mic&&!document.hidden
    mic.onloading=()=>{
      if(active())status(t('麦克风已开启','Microphone on'),t('可以说话了，正在启动本机识别','Speak now while on-device recognition starts'))
    }
    mic.onstart=()=>{
      if(!active())return
      clearTimeout(startTimer)
      button.classList.add('listening')
      stop.textContent=t('结束语音','End voice')
      ready()
    }
    mic.onerror=event=>{
      if(!active())return
      if(event.error==='no-speech'||event.error==='aborted'){
        job.cancel()
        return notify(t('没听清，点麦克风再说一次。','Tap the microphone to try again.'))
      }
      const reasons={
        'not-allowed':t('请允许麦克风和语音识别。','Allow microphone and speech recognition.'),
        'service-not-allowed':t('系统语音未启用。','System speech is disabled.'),
        'audio-capture':t('麦克风暂不可用。','Microphone unavailable.'),
        network:t('语音服务连接失败。','Speech service unavailable.')
      }
      fallback(reasons[event.error]||t('暂时无法识别语音。','Speech input unavailable.'))
    }
    mic.onend=()=>queue.finally(()=>{
      if(!active())return
      if(!completed&&!heard.textContent)return fallback(t('未收到语音。','No speech received.'))
      job.cancel()
    })
    mic.onresult=event=>{
      if(!active())return
      // The API repeats all previous final segments on every update. Snapshot
      // only new results now, before the browser mutates this live result list.
      const parts=[]
      const confirmButton=dialog.open&&dialog.querySelector('[data-action=submit]:enabled')
      for(let i=completed;i<event.results.length;i++){
        const result=event.results[i]
        const text=result[0].transcript.trim()
        if(result.isFinal){
          completed=i+1
          if(text)parts.push({text,partial:false})
        }else{
          const rest=Array.from(event.results).slice(i).map(r=>r[0].transcript)
          parts.push({text:rest.join(english?' ':'').trim(),partial:true})
          break
        }
      }
      for(const {text,partial} of parts){
        queue=queue.then(async()=>{
          if(!active()||!text)return
          turn??={prefix:field.value,confirmButton}
          const current=turn
          heard.textContent=text
          if(!dialog.open)field.value=(current.prefix+(english&&current.prefix?' ':'')+text).slice(0,field.maxLength)
          if(text.length>field.maxLength){
            current.restore?.()
            current.keepText=true
            return fallback(t('请分成短句输入。','Try a shorter phrase.'))
          }
          if(!partial)status(t('正在处理','Working'),'')
          const result=await send(text,{partial,turn:current,signal:controller.signal})
          if(!active()||turn!==current)return
          if(partial)return status(t('正在听写','Dictating'),result||guide())
          if(!current.keepText)field.value=current.prefix
          turn=null
          ready(result)
        }).catch(()=>{if(active())fallback(t('听写中断。','Dictation stopped.'))})
      }
    }
    status(t('正在打开麦克风…','Starting microphone…'),voiceHint())
    startTimer=setTimeout(()=>{if(active())fallback(t('麦克风启动超时。','Microphone timed out.'))},15000)
    try{mic.start()}catch{
      if(active())fallback(t('无法打开麦克风。','Could not start the microphone.'))
    }
  }
  job.touch=async run=>{
    if(!speech){job.cancel();return run()}
    stopMic()
    status(t('正在处理','Working'))
    try{await run(controller.signal)}
    finally{if(listening===job)start()}
  }
  // Some browsers expose the constructor on HTTP only to deny the request
  // asynchronously. Focus synchronously while the tap can open the keyboard.
  if(!window.isSecureContext||typeof Speech!=='function')
    return fallback(window.isSecureContext?t('当前浏览器不支持直接听写。','No browser dictation here.'):
      t('同网 HTTP 页面无法直接开麦。','Direct microphone access needs HTTPS.'))
  start()
}

export function cancelVoice(){listening?.cancel()}
export function touchTurn(run){return listening?.touch?listening.touch(run):run()}
window.speechSynthesis?.getVoices()
window.addEventListener('pagehide',()=>{cancelVoice();stopReading()})
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelVoice()})
