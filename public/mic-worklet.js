class Mic extends AudioWorkletProcessor {
  constructor({ processorOptions }) { super(); this.buf = new Float32Array(processorOptions.frame); this.n = 0 }
  process(inputs) {
    const ch = inputs[0][0]
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i]
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice()); this.n = 0 }
    }
    return true
  }
}
registerProcessor('mic', Mic)
