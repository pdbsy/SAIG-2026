"use strict";

/* Capture a single answer from the already-authorized microphone.
 * No audio is sent through Web Speech or an external speech service. */
class LocalAnswerRecorder {
  constructor(context, stream, onComplete) {
    this.context = context;
    this.stream = stream;
    this.onComplete = onComplete;
    this.chunks = [];
    this.frames = 0;
    this.heard = false;
    this.spokenFrames = 0;
    this.lastVoiceFrame = 0;
    this.noise = 0.003;
    this.stopped = false;
  }

  async start() {
    await this.context.resume();
    if (this.stopped || this.context.state !== "running") throw new Error("麦克风音频上下文无法启动。");
    this.source = this.context.createMediaStreamSource(this.stream);
    this.processor = this.context.createScriptProcessor(4096, 1, 1);
    this.silentOutput = this.context.createGain();
    this.silentOutput.gain.value = 0;
    this.processor.onaudioprocess = (event) => this.receive(event.inputBuffer.getChannelData(0));
    this.source.connect(this.processor);
    this.processor.connect(this.silentOutput);
    this.silentOutput.connect(this.context.destination);
  }

  receive(samples) {
    if (this.stopped) return;
    const copy = new Float32Array(samples);
    this.chunks.push(copy);
    this.frames += copy.length;
    let energy = 0;
    for (const sample of copy) energy += sample * sample;
    const rms = Math.sqrt(energy / copy.length);
    const threshold = Math.max(0.007, this.noise * 3.0);
    if (rms >= threshold) {
      this.spokenFrames += copy.length;
      this.lastVoiceFrame = this.frames;
      if (this.spokenFrames >= this.context.sampleRate * 0.12) this.heard = true;
    } else if (!this.heard) {
      this.spokenFrames = 0;
      this.noise = this.noise * 0.97 + Math.min(rms, 0.012) * 0.03;
    }
    const silence = (this.frames - this.lastVoiceFrame) / this.context.sampleRate;
    if ((this.heard && silence > 2.1) || this.frames >= this.context.sampleRate * 75) {
      this.onComplete();
    }
  }

  stop() {
    if (this.stopped) return null;
    this.disconnect();
    if (!this.heard) { this.chunks = []; return null; }
    const source = new Float32Array(this.frames);
    let offset = 0;
    for (const chunk of this.chunks) {
      source.set(chunk, offset);
      offset += chunk.length;
    }
    this.chunks = [];
    return LocalAnswerRecorder.wav(source, this.context.sampleRate);
  }

  abort() {
    this.disconnect();
    this.chunks = [];
  }

  disconnect() {
    this.stopped = true;
    if (this.processor) this.processor.onaudioprocess = null;
    for (const node of [this.source, this.processor, this.silentOutput]) {
      try { node?.disconnect(); } catch {}
    }
  }

  static wav(samples, rate) {
    const outputRate = 16000;
    const ratio = rate / outputRate;
    const count = Math.floor(samples.length / ratio);
    const bytes = new ArrayBuffer(44 + count * 2);
    const view = new DataView(bytes);
    const write = (offset, value) => {
      for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };
    write(0, "RIFF"); view.setUint32(4, 36 + count * 2, true);
    write(8, "WAVE"); write(12, "fmt "); view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, outputRate, true); view.setUint32(28, outputRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    write(36, "data"); view.setUint32(40, count * 2, true);
    for (let i = 0; i < count; i++) {
      const begin = Math.floor(i * ratio);
      const end = Math.max(begin + 1, Math.min(samples.length, Math.floor((i + 1) * ratio)));
      let sample = 0;
      for (let j = begin; j < end; j++) sample += samples[j];
      sample = Math.max(-1, Math.min(1, sample / (end - begin)));
      view.setInt16(44 + i * 2, sample * 32767, true);
    }
    return new Blob([bytes], {type: "audio/wav"});
  }
}
