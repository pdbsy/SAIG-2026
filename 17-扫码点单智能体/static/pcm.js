// Local mono blocks. Nothing in this worklet has network access.
class DictationSamples extends AudioWorkletProcessor {
  constructor(){
    super()
    this.size=2048
    this.next=new Float32Array(this.size)
    this.used=0
  }
  process(inputs){
    const channel=inputs[0]?.[0]
    if(!channel)return true
    for(const sample of channel){
      this.next[this.used++]=sample
      if(this.used===this.size){
        this.port.postMessage(this.next,[this.next.buffer])
        this.next=new Float32Array(this.size)
        this.used=0
      }
    }
    return true
  }
}
registerProcessor('dictation-samples',DictationSamples)

