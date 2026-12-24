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

export async function startVoice({ line, deviceId, phrases, onStart, onLevel, onInterim, onLull, onCancel, onFinal, onError, onFatal, onHint, onReport }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use a microphone here. You can type instead.')
  const detector = warmVad(), t0 = performance.now(), report = (step, more) => onReport?.({ step, ms: Math.round(performance.now() - t0), ...more })
  report('asked')
  const hint = setTimeout(() => onHint?.('Waiting for your browser. If it asks about the microphone, choose Allow.'), 4000)
  const pick = (clean) => navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { ideal: deviceId } } : {}), echoCancellation: clean, noiseSuppression: clean, autoGainControl: clean, channelCount: 1 } })
  const asked = pick(true)
  let given = false
  let stream = await within(asked, 30000, ALLOW).then((s) => { given = true; return s }).finally(() => { clearTimeout(hint); if (!given) asked.then((s) => s.getTracks().forEach((t) => t.stop()), () => {}) })
  report('given')
  let ctx, isVoice = null
  try {
    ctx = new AudioContext()
    if (ctx.state === 'suspended') ctx.resume()
    await within(ctx.audioWorklet.addModule('/mic-worklet.js'), 8000, 'The sound could not be started. Reload the page and try again.')
    report('sound', { audio: ctx.state, rate: ctx.sampleRate })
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
  const watch = () => { stream.getAudioTracks()[0].onended = () => { if (!stopped) { stop(); onError(new Error('The microphone was disconnected.')) } } }
  watch()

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
    if (!isVoice) { ring = [...ring, frame].slice(-PREROLL); return }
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
  let source = ctx.createMediaStreamSource(stream), frames = 0, peak = 0
  source.connect(node)
  // A microphone that is on but sends nothing at all. Some browsers do this when they clean
  // up the sound, and macOS does it to apps it has not allowed. Try once more without cleaning.
  const mute = () => peak < 1e-5
  const listenIn = () => ({ frames, peak: Number(peak.toFixed(5)), audio: ctx.state, muted: stream.getAudioTracks()[0]?.muted, rate: ctx.sampleRate })
  const check = async () => {
    await new Promise((r) => setTimeout(r, 2500))
    if (stopped) return
    report('heard', listenIn())
    if (!mute()) return
    if (ctx.state !== 'running') await within(ctx.resume(), 1500, '').catch(() => {})
    const plain = await within(pick(false), 5000, '').catch(() => null)
    if (stopped) return plain?.getTracks().forEach((t) => t.stop())
    if (plain) { source.disconnect(); stream.getAudioTracks()[0].onended = null; stream.getTracks().forEach((t) => t.stop()); stream = plain; watch(); source = ctx.createMediaStreamSource(stream); source.connect(node) }
    frames = peak = 0
    await new Promise((r) => setTimeout(r, 2500))
    if (stopped) return
    report('heard again', listenIn())
    if (mute()) onHint?.('No sound is coming from this microphone. Pick another one in settings. On a Mac, also check System Settings, Privacy & Security, Microphone, and allow this browser.')
  }
  check()
  // The microphone is on from here. The rest catches up behind it: what you say meanwhile
  // is kept and sent once the line is there.
  line.open().catch(() => line.open()).then(() => { report('line'); if (!stopped) line.send({ type: 'ready', phrases: phrases() }) }, (e) => { report('line failed', { error: e.message }); if (!stopped) { stop(true); onFatal(new Error('The microphone works, but this browser cannot reach the voice service. A VPN, a firewall or an extension may be blocking it (WebSocket).')) } })
  // The detector is a big download. Loudness stands in for it until it is here.
  const early = setTimeout(() => { isVoice ||= loudVad(); report('detector slow') }, 2500)
  detector.then((make) => { clearTimeout(early); const swap = () => { if (stopped) return; if (talking) return setTimeout(swap, 300); isVoice = make() }; swap(); report('detector') })
  node.port.onmessage = ({ data }) => {
    if (stopped) return
    frames++; for (const x of data) if (Math.abs(x) > peak) peak = Math.abs(x)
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
