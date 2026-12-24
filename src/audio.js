// Sound helpers with no browser parts, so they can be tested.
const RATE = 16000

// How long a silence means "finished". A sentence that sounds complete is taken
// quickly. One that stops on "and" or "to the" gets time to carry on.
export function pauseFor(text) {
  const t = text.trim()
  if (/^(no|actually|also|so|ok|okay|now|well|um|uh|and|but)\W*$/i.test(t)) return 1100 // an opening word, whatever punctuation it was given
  if (/(,|\b(and|or|but|to|the|a|an|with|from|of|for|in|on|then|that|called|named|between|into|its|my))$/i.test(t)) return 1100
  return /[.?!]$/.test(t) ? 450 : 600
}

// Browsers record at their own speed (usually 48000 a second) whatever we ask for.
// This converts to the 16000 the speech model expects, filtering first so high
// frequencies do not fold back into the voice.
export class Resampler {
  constructor(from, to = RATE) {
    this.step = from / to
    this.half = Math.ceil(8 * Math.max(1, this.step))
    this.cut = Math.min(1, 1 / this.step) * 0.92
    this.buf = new Float32Array(this.half); this.pos = this.half
  }
  push(x) {
    if (this.step === 1) return x
    const b = new Float32Array(this.buf.length + x.length), out = []
    b.set(this.buf); b.set(x, this.buf.length)
    for (; this.pos + this.half < b.length; this.pos += this.step) {
      const mid = Math.floor(this.pos)
      let sum = 0
      for (let i = mid - this.half + 1; i <= mid + this.half; i++) {
        const d = i - this.pos, a = Math.PI * this.cut * d
        if (Math.abs(d) < this.half) sum += (b[i] || 0) * (a ? Math.sin(a) / a : 1) * (0.5 + 0.5 * Math.cos((Math.PI * d) / this.half))
      }
      out.push(sum * this.cut)
    }
    const drop = Math.max(0, Math.floor(this.pos) - this.half)
    this.buf = b.slice(drop); this.pos -= drop
    return Float32Array.from(out)
  }
}

export function toPcm(floats) {
  const v = new DataView(new ArrayBuffer(floats.length * 2))
  for (let i = 0; i < floats.length; i++) v.setInt16(i * 2, Math.max(-1, Math.min(1, floats[i])) * 32767, true)
  return v.buffer
}
