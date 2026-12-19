// Use browser audio capture and decoding only. All recognition runs on loopback.
function encode(samples) {
  const bytes = new Uint8Array(samples.length * 2);
  const pcm = new DataView(bytes.buffer);
  samples.forEach((v,i) => pcm.setInt16(i * 2, Math.max(-32768, Math.min(32767, v * 32768)), true));
  let raw = '';
  for (let i = 0; i < bytes.length; i += 16384) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
  }
  return btoa(raw);
}

export async function loadClip(blob) {
  if (!blob.size || blob.size > 8 * 1024 * 1024) throw Error('请选择 8 MB 以内的短录音。');
  const decoder = new OfflineAudioContext(1, 1, 16000);
  const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
  if (audio.duration < 0.2 || audio.duration > 20.1) throw Error('录音长度请控制在 0.2 至 20 秒。');
  return encode(audio.getChannelData(0).subarray(0, 320000));
}

export async function capture(onStop) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    throw Error('浏览器无法录音，请选择录音或直接输入。');
  }
  const stream = await navigator.mediaDevices.getUserMedia({audio:true});
  const release = () => stream.getTracks().forEach(track => track.stop());
  try {
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    let cancelled = false;
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stop = (abort=false) => {
      cancelled ||= abort;
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    };
    recorder.onstop = () => {
      clearTimeout(timer);
      release();
      if (!cancelled) onStop(new Blob(chunks, {type:recorder.mimeType}));
    };
    recorder.start();
    const timer = setTimeout(stop, 19700);
    return stop;
  } catch (err) {
    release();
    throw err;
  }
}
