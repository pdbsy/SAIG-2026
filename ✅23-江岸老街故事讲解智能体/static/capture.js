// A mono tap only. The output remains silent so the microphone never feeds back.
class GuideInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1024);
    this.offset = 0;
  }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    for (const value of input) {
      this.block[this.offset++] = value;
      if (this.offset === this.block.length) {
        this.port.postMessage(this.block);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('guide-input', GuideInput);
