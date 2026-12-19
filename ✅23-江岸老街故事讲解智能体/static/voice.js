const byId = id => document.getElementById(id);
const audio = new Audio();
let generation = 0;
let activeButton = null;
let session = null;
let localDecoder = false;
export function setupInput(available) {
  localDecoder = Boolean(available) && ['127.0.0.1','localhost'].includes(location.hostname);
  byId('choose-audio').hidden = !localDecoder;
}
let micSession = 0;

function status(id, text = '', good = false) {
  const bar = byId(id);
  bar.textContent = text;
  bar.hidden = !text;
  bar.classList.toggle('good', good);
}

function buttonText(button, text, symbol) {
  button.querySelector('span').textContent = text;
  button.setAttribute('aria-label', text);
  button.title = text;
  button.querySelector('use').setAttribute('href', '#i-' + symbol);
}

export function stopSpeech() {
  generation++;
  window.speechSynthesis?.cancel();
  audio.onended = audio.onerror = audio.onplaying = null;
  audio.pause();
  audio.removeAttribute('src');
  if (activeButton) {
    buttonText(activeButton, activeButton.dataset.original, activeButton.dataset.symbol);
    activeButton = null;
  }
  status('speech-status');
}

export function stopInput() {
  micSession++;
  const old = session;
  session = null;
  old?.cancel();
  byId('cancel-input').hidden = true;
  byId('choose-audio').hidden = !localDecoder;
  const button = byId('speak-input');
  button.classList.remove('recording');
  buttonText(button, document.documentElement.lang === 'en' ? 'Dictate' : '语音输入', 'mic');
  status('mic-status');
}

export function speak(button, facts, lang) {
  const again = button === activeButton;
  stopSpeech();
  if (again) return;
  stopInput();
  const token = generation;
  const en = lang === 'en';
  const locale = en ? 'en-US' : 'zh-CN';
  const text = facts.length ? facts.map(f => f[lang]).join(' ') :
    (en ? 'There is no confirmed information.' : '暂无确切资料。');
  const ids = facts.length ? facts.map(f => f.id).join(',') : 'unknown';
  activeButton = button;
  // Keep the live status with the active control, even below the fold.
  const anchor = button.id === 'speak-story' ? document.querySelector('.hero') : byId('answer');
  anchor.after(byId('speech-status'));
  button.dataset.original = button.querySelector('span').textContent;
  button.dataset.symbol = button.id === 'speak-story' ? 'play' : 'vol';
  buttonText(button, en ? 'Stop' : '停止朗读', 'stop');
  const feedback = (message, good = true) => {
    if (generation === token) status('speech-status', message, good);
  };
  const finish = (error = false) => {
    if (generation !== token) return;
    stopSpeech();
    status('speech-status', error ? (en ? 'Audio unavailable. Read the guide below.' : '朗读暂不可用，仍可阅读下方文字。') :
      (en ? 'Finished playing.' : '朗读结束。'), !error);
  };
  feedback(en ? 'Preparing narration…' : '正在准备语音…');
  let fallback = false;
  function playRecording() {
    if (generation !== token || fallback) return;
    fallback = true;
    window.speechSynthesis?.cancel();
    if (!['127.0.0.1','localhost'].includes(location.hostname)) return finish(true);
    audio.src = '/api/voice?' + new URLSearchParams({lang, ids});
    audio.onplaying = () => feedback(en ? 'Playing local narration' : '正在播放本机合成讲解');
    audio.onended = () => finish();
    audio.onerror = () => finish(true);
    audio.play().catch(() => finish(true));
  }
  const voices = window.speechSynthesis?.getVoices().filter(v => v.localService) || [];
  const voice = voices.find(v => v.lang.toLowerCase().replace('_','-') === locale.toLowerCase())
    || voices.find(v => v.lang.startsWith(lang));
  if (!voice || !window.SpeechSynthesisUtterance) return playRecording();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = locale;
  utterance.rate = 0.95;
  const timer = setTimeout(playRecording, 2000);
  utterance.onstart = () => {
    clearTimeout(timer);
    if (!fallback) feedback(en ? 'Browser narration' : '浏览器正在朗读');
  };
  utterance.onend = () => {
    clearTimeout(timer);
    if (!fallback) finish();
  };
  utterance.onerror = () => {clearTimeout(timer);playRecording();};
  try { window.speechSynthesis.speak(utterance); } catch { playRecording(); }
}

const limit = 15;
const rate = 16000;

// Filter and downsample in the browser. Only mono PCM, never file metadata, leaves the tab.
async function encode(buffer) {
  const frames = Math.min(rate * limit, Math.ceil(buffer.duration * rate));
  const output = new OfflineAudioContext(1, frames, rate);
  const source = output.createBufferSource();
  source.buffer = buffer;
  source.connect(output.destination);
  source.start();
  const values = (await output.startRendering()).getChannelData(0);
  const bytes = new DataView(new ArrayBuffer(2 * values.length));
  for (let i = 0; i < values.length; i++)
    bytes.setInt16(2 * i, Math.max(-32768, Math.min(32767, values[i] * 32768)), true);
  return bytes.buffer;
}

export async function dictate(lang, file) {
  if (session) return session.finish();
  stopSpeech();
  const token = ++micSession;
  const current = () => token === micSession;
  const tr = (zh,en) => lang === 'en' ? en : zh;
  const button = byId('speak-input');
  const abort = new AbortController();
  let timer, stream, context, tap, recognizer;
  function release() {
    clearTimeout(timer);
    if (tap) { tap.port.onmessage = null; tap.disconnect(); tap = null; }
    stream?.getTracks().forEach(track => track.stop());
    if (context && context.state !== 'closed') context.close().catch(()=>{});
  }
  session = {finish:stopInput, cancel() {
    release();
    abort.abort();
    recognizer?.abort();
  }};
  const feedback = (zh,en) => status('mic-status', tr(zh,en), true);
  function fail(message) {
    if (!current()) return;
    stopInput();
    status('mic-status', message);
  }
  const silent = tr('没听清，请靠近麦克风重新说一次。','No speech detected. Try again closer to the microphone.');
  const denied = tr('未获麦克风权限。请允许此页使用麦克风。内置浏览器未弹出授权时，可在 Chrome 打开此页。',
    'Allow microphone access for this page. If no prompt appears, open the page in Chrome.');
  const unsupported = tr('此浏览器无法录音。可在 Chrome 打开此页，或用系统听写。',
    'Recording is unavailable here. Open in Chrome or use keyboard dictation.');
  function accept(text) {
    if (!current()) return;
    if (!text || text.length > 250) return fail(silent);
    stopInput();
    byId('question').value = text;
    feedback('已转成文字，核对后点「提问」。','Check the text and tap Ask.');
  }
  buttonText(button, tr('取消','Cancel'), 'stop');
  byId('choose-audio').hidden = true;

  // A browser language pack remains useful on machines without the local model.
  if (!localDecoder) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const locale = lang === 'en' ? 'en-US' : 'zh-CN';
    const missing = tr('缺少本机语音模型，可用键盘听写或打字提问。','Voice model unavailable. Use keyboard dictation or type.');
    try {
      if (!Recognition?.available || !('processLocally' in Recognition.prototype)) return fail(missing);
      const ready = await Recognition.available({langs:[locale], processLocally:true});
      if (!current()) return;
      if (ready !== 'available') return fail(missing);
      recognizer = new Recognition();
      recognizer.lang = locale;
      recognizer.processLocally = true;
      recognizer.onresult = e => accept(e.results[0][0].transcript.trim());
      recognizer.onerror = e => fail(e.error === 'not-allowed' ? denied : silent);
      recognizer.onend = () => fail(silent);
      feedback('正在本机听写…','Listening locally…');
      recognizer.start();
      timer = setTimeout(() => recognizer.stop(), limit * 1000);
    } catch { fail(missing); }
    return;
  }

  async function transcribe(buffer) {
    if (!current()) return;
    session.finish = stopInput;
    release();
    byId('cancel-input').hidden = true;
    button.classList.remove('recording');
    buttonText(button, tr('取消','Cancel'), 'stop');
    if (!buffer || buffer.duration < 0.25) return fail(silent);
    feedback('正在本机识别，录音不会发给云端…','Transcribing locally. Audio stays on this device…');
    timer = setTimeout(() => fail(tr('识别超时，请重试。','Transcription timed out. Try again.')), 18000);
    try {
      const body = await encode(buffer);
      if (!current()) return;
      const response = await fetch('/api/transcribe?lang=' + lang, {
        method:'POST', mode:'same-origin', referrerPolicy:'same-origin', redirect:'error', credentials:'omit',
        headers:{'Content-Type':'application/octet-stream'}, body, signal:abort.signal
      });
      if (response.status === 422) return fail(silent);
      if (response.status === 429) return fail(tr('本机正在处理其他录音，请稍后再试。','Transcriber busy. Try again shortly.'));
      if (!response.ok) throw Error();
      accept((await response.json()).text);
    } catch { fail(tr('本机识别失败，请重试或用键盘听写。','Local transcription failed. Retry or use keyboard dictation.')); }
  }

  if (file) {
    const invalid = tr('请选 15 秒以内、最多 5 MB 的可播放录音，如 WAV 或 MP3。','Select a playable clip up to 15 s and 5 MB, such as WAV or MP3.');
    if (!file.size || file.size > 5000000) return fail(invalid);
    feedback('正在本机读取录音…','Reading audio locally…');
    try {
      const decoder = new OfflineAudioContext(1, 1, rate);
      const buffer = await decoder.decodeAudioData(await file.arrayBuffer());
      if (buffer.duration > limit) return fail(invalid);
      return transcribe(buffer);
    } catch { return fail(invalid); }
  }

  if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode)
    return fail(unsupported);
  feedback('请允许麦克风权限。录音仅在本机识别。','Allow microphone access. Audio is transcribed locally.');
  try {
    context = new AudioContext();
    const resumed = context.resume();
    const loaded = context.audioWorklet.addModule('/capture.js');
    const access = navigator.mediaDevices.getUserMedia({audio:{channelCount:1, echoCancellation:true}}).then(s => {
      if (!current()) s.getTracks().forEach(track=>track.stop());
      else stream = s;
    });
    timer = setTimeout(() => fail(denied), 25000);
    await Promise.all([resumed, loaded, access]);
    if (!current()) return;
    clearTimeout(timer);
    const source = context.createMediaStreamSource(stream);
    tap = new AudioWorkletNode(context, 'guide-input');
    const samples = new Float32Array(limit * context.sampleRate);
    let size = 0, heard = 0, lastSound = 0, ended = false;
    function finish() {
      if (!current() || ended) return;
      ended = true;
      if (!size) return fail(silent);
      const buffer = context.createBuffer(1, size, context.sampleRate);
      buffer.copyToChannel(samples.subarray(0, size), 0);
      transcribe(buffer);
    }
    session.finish = finish;
    tap.port.onmessage = ({data}) => {
      if (!current() || ended) return;
      const chunk = data.subarray(0, samples.length - size);
      samples.set(chunk, size);
      size += chunk.length;
      let sum = 0;
      for (const value of chunk) sum += value * value;
      if (sum / chunk.length > 0.0001) { heard += chunk.length; lastSound = size; }
      if (size >= samples.length || (heard > 0.18 * context.sampleRate && size - lastSound > 1.5 * context.sampleRate)) finish();
    };
    source.connect(tap);
    tap.connect(context.destination);
    stream.getAudioTracks()[0].onended = finish;
    timer = setTimeout(finish, limit * 1000);
    button.classList.add('recording');
    buttonText(button, tr('说完了','Done'), 'stop');
    byId('cancel-input').hidden = false;
    feedback('正在听，请说出问题。停顿后自动识别，最长 15 秒。','Listening for up to 15 seconds. Pause when finished.');
  } catch (error) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return fail(denied);
    if (error.name === 'NotFoundError' || error.name === 'NotReadableError')
      return fail(tr('麦克风未连接或正被占用。可重试或点「选录音」。','Microphone missing or busy. Retry or choose an audio file.'));
    fail(unsupported);
  }
}
