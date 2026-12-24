// Microphone to words. Speech is detected here, so audio only streams while you
// are actually talking. Each utterance goes over one WebSocket to the server.
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { FRAME, Turns, loadVad, loudVad } from './vad.js'
import { Resampler, pauseFor, toPcm } from './audio.js'

const FRAME_MS = 32, PREROLL = 8 // a quarter second before the voice was noticed; a longer burst arrives late
const LULL = 192, STEADY = 220 // a breath long enough, and words settled enough, to start thinking

// Load the voice detector ahead of time. If it cannot load, loudness has to do.
let vad = null, lastId = 0 // ids stay unique when the microphone is turned off and on
export const warmVad = () => (vad ||= loadVad({ model: '/silero_vad_v5.onnx', wasm: wasmUrl }).catch((e) => { console.warn('Voice detector unavailable', e); return loudVad }))

// Nothing may keep "Starting microphone" on screen for ever: every step gives up and says why.
const within = (promise, ms, message) => { let t; return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error(message)), ms) })]).finally(() => clearTimeout(t)) }
const ALLOW = 'Your browser has not handed over the microphone. Click the microphone icon beside the address, allow it, then tap the mic again.'

// One WebSocket carries speech one way and captions the other. It opens on first use.
export function createLine() {
  let ws = null, opening = null, speech = null, chain = Promise.resolve()
  const lost = () => speech?.onDrop()
  const open = () => (opening ||= new Promise((resolve, reject) => {
    const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/voice`)
    s.binaryType = 'arraybuffer'
    const slow = setTimeout(() => { if (opening && ws !== s) { opening = null; s.close(); reject(new Error('Could not reach the voice service.')) } }, 6000)
    s.onopen = () => { clearTimeout(slow); if (s.readyState === 1) { ws = s; resolve(s) } }
    s.onmessage = (e) => speech?.onMessage(JSON.parse(e.data))
    s.onclose = () => { clearTimeout(slow); const was = ws === s; if (was || !ws) { ws = null; opening = null } reject(new Error('Could not reach the voice service.')); if (was) lost() }
  }))
  // Everything goes through one queue, so audio never overtakes "start".
  const send = (data) => { chain = chain.then(async () => (ws || (await open())).send(typeof data === 'string' || data instanceof ArrayBuffer ? data : JSON.stringify(data))).catch(() => { opening = null; lost() }) }
  return { open, send, listen: (h) => { speech = h } }
}

export async function startVoice({ line, deviceId, phrases, onStart, onLevel, onInterim, onLull, onCancel, onFinal, onError, onHint }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use a microphone here. You can type instead.')
  const detector = warmVad()
  const hint = setTimeout(() => onHint?.('Waiting for your browser. If it asks about the microphone, choose Allow.'), 4000)
  const asked = navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { ideal: deviceId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
  let given = false
  const stream = await within(asked, 30000, ALLOW).then((s) => { given = true; return s }).finally(() => { clearTimeout(hint); if (!given) asked.then((s) => s.getTracks().forEach((t) => t.stop()), () => {}) })
  let ctx, isVoice
  try {
    ctx = new AudioContext()
    if (ctx.state === 'suspended') ctx.resume()
    // The voice detector is a big download. Do not wait long: loudness will do until it is here.
    const ears = Promise.race([detector, new Promise((r) => setTimeout(r, 4000, loudVad))])
    await Promise.all([within(ctx.audioWorklet.addModule('/mic-worklet.js'), 8000, 'The sound could not be started. Reload the page and try again.'), line.open().catch(() => line.open())])
    line.send({ type: 'ready', phrases: phrases() })
    const first = await ears
    isVoice = first()
    if (first === loudVad) detector.then((make) => { isVoice = make() })
  } catch (e) { stream.getTracks().forEach((t) => t.stop()); ctx?.close(); throw e }
  let id = lastId, talking = false, stopped = false, began = 0, words = '', wordsAt = 0, lulled = ''
  const sent = new Map() // utterances sent but not transcribed yet
  const turns = new Turns()
  line.listen({
    onMessage: (m) => {
      if (m.type === 'partial') { if (m.id === id && m.text) { if (talking) turns.pause = pauseFor(m.text); if (m.text !== words) { words = m.text; wordsAt = performance.now() } onInterim(m.text) } return }
      const u = sent.get(m.id)
      if (!u) return
      sent.delete(m.id)
      if (m.type === 'final') onFinal(m.text, u.at, u.sure); else onError(new Error(m.message))
    },
    onDrop: () => { if (talking || sent.size) { sent.clear(); talking = false; turns.reset(); onError(new Error('The voice connection dropped. Say that again.')) } },
  })
  stream.getAudioTracks()[0].onended = () => { if (!stopped) { stop(); onError(new Error('The microphone was disconnected.')) } }

  const end = () => {
    talking = false
    // A confident voice that yields no words is worth mentioning. A door or a TV is not.
    sent.set(id, { at: performance.now() - turns.quiet, sure: turns.top > 0.985 && turns.voiced > 700 })
    line.send({ type: 'end', id, micMs: Math.round(performance.now() - began), voicedMs: Math.round(turns.voiced), voice: Number(turns.top.toFixed(2)) })
  }
  const step = async (frame) => {
    let sum = 0
    for (const x of frame) sum += x * x
    onLevel(Math.min(1, Math.sqrt(Math.sqrt(sum / frame.length) * 2.5)))
    const p = await isVoice(frame)
    if (stopped) return
    const event = turns.feed(p, FRAME_MS)
    if (event === 'start') {
      talking = true; id = ++lastId; turns.pause = 600; words = lulled = ''; onStart?.()
      began = performance.now() - (ring.length + 1) * FRAME_MS
      line.send({ type: 'start', id, rate: ctx.sampleRate, phrases: phrases() })
      for (const c of ring) line.send(toPcm(c))
    }
    if (talking) line.send(toPcm(frame))
    ring = [...ring, frame].slice(-PREROLL)
    if (!talking) return
    if (!event && words && words !== lulled && turns.quiet >= LULL && (/[.?!]$/.test(words) || performance.now() - wordsAt >= STEADY)) { lulled = words; onLull?.(words, performance.now() - turns.quiet) }
    if (event === 'end') end()
    else if (event === 'cancel') { talking = false; line.send({ type: 'cancel' }); onCancel() }
  }
  let ring = [], rest = new Float32Array(0), work = Promise.resolve()
  const down = new Resampler(ctx.sampleRate)
  const node = new AudioWorkletNode(ctx, 'mic', { processorOptions: { frame: Math.round(ctx.sampleRate * 0.032) } })
  ctx.createMediaStreamSource(stream).connect(node)
  node.port.onmessage = ({ data }) => {
    if (stopped) return
    const got = down.push(data), all = new Float32Array(rest.length + got.length)
    all.set(rest); all.set(got, rest.length)
    let i = 0
    for (; i + FRAME <= all.length; i += FRAME) { const f = all.slice(i, i + FRAME); work = work.then(() => step(f)).catch((e) => console.error(e)) }
    rest = all.slice(i)
  }
  // drop: after "goodbye", anything still being said was not meant for the board.
  function stop(drop) {
    if (stopped) return
    stopped = true
    // Turning the mic off mid-sentence means "that's it", so use what was said.
    if (talking && !drop && turns.voiced >= 160) end()
    else if (talking) { line.send({ type: 'cancel' }); onCancel() }
    stream.getTracks().forEach((t) => t.stop())
    ctx.close(); onLevel(0)
    line.send({ type: 'bye' }) // what was just said is still answered first
  }
  return stop
}

// Device names stay hidden until the microphone has been allowed once.
export async function listMics(ask) {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const read = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
  let list = await read()
  if (ask && !list.some((d) => d.label)) {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true })
    s.getTracks().forEach((t) => t.stop()); list = await read()
  }
  return list.filter((d) => d.label).map((d) => ({ id: d.deviceId, name: d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '') }))
}
