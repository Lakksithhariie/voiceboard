// Is that a voice, or the fan? Silero listens to 32ms at a time and answers with a
// probability. Loudness alone cannot tell, so it used to send room noise off to be
// transcribed and come back with "I did not catch that".
export const FRAME = 512 // samples at 16000 a second
const CONTEXT = 64 // the model expects the end of the previous frame first

export async function loadVad({ model, wasm } = {}) {
  const ort = await import('onnxruntime-web/wasm')
  ort.env.wasm.numThreads = 1
  if (wasm) ort.env.wasm.wasmPaths = { wasm }
  ort.env.logLevel = 'error'
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3 })
  const sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), [])
  const fresh = () => {
    let state = new ort.Tensor('float32', new Float32Array(256), [2, 1, 128])
    const input = new Float32Array(CONTEXT + FRAME)
    return async (frame) => {
      input.copyWithin(0, FRAME)
      input.set(frame, CONTEXT)
      const out = await session.run({ input: new ort.Tensor('float32', input.slice(), [1, input.length]), state, sr })
      state = out.stateN
      return out.output.data[0]
    }
  }
  await fresh()(new Float32Array(FRAME)) // the first run compiles
  return fresh
}

// Without the model (blocked or still loading), fall back to loudness over the room.
export function loudVad() {
  let noise = 0.004
  return async (frame) => {
    let sum = 0
    for (const x of frame) sum += x * x
    const rms = Math.sqrt(sum / frame.length)
    if (rms > Math.max(0.018, noise * 3.5)) return 0.9
    noise = noise * 0.97 + rms * 0.03
    return 0
  }
}

const ON = 0.5, OFF = 0.35 // two levels, so a wavering voice does not flicker
const START_MS = 64, MIN_MS = 160, MAX_MS = 55000

// Turns probabilities into: start, end, or cancel when it was too short to be speech.
export class Turns {
  constructor() { this.pause = 600; this.reset() }
  reset() { Object.assign(this, { speaking: false, run: 0, voiced: 0, quiet: 0, length: 0, top: 0 }) }
  feed(p, ms) {
    if (!this.speaking) {
      this.run = p >= ON ? this.run + ms : 0
      if (this.run < START_MS) return null
      Object.assign(this, { speaking: true, voiced: this.run, quiet: 0, length: this.run, top: p })
      return 'start'
    }
    this.length += ms; this.top = Math.max(this.top, p)
    if (p >= (this.quiet ? ON : OFF)) { this.voiced += ms; this.quiet = 0 } else this.quiet += ms
    if (this.quiet >= this.pause || this.length >= MAX_MS) {
      const said = this.voiced >= MIN_MS
      this.speaking = false; this.run = 0
      return said ? 'end' : 'cancel'
    }
    return null
  }
}
