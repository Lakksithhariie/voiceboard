// Speech to text with one model, AssemblyAI's realtime agent model. The browser sends one
// utterance at a time over a WebSocket and gets words back as they are spoken. The caption
// you see is exactly the text the agent acts on.
import WebSocket, { WebSocketServer } from 'ws'
import { log, since } from './log.js'

export const STT_MODEL = process.env.STT_MODEL || 'assemblyai-stt-3-7-realtime-agent'
const LIVE = process.env.ASSEMBLYAI_URL || 'wss://streaming.assemblyai.com/v3/ws', TOKENS = process.env.ASSEMBLYAI_TOKEN_URL || 'https://token.assemblyai.com/v1/token'

// Names speech models tend to misspell. Words from your boards are added to these.
const COMMON = ['API', 'Postgres', 'Redis', 'Kafka', 'RabbitMQ', 'MongoDB', 'MySQL', 'SQLite', 'Supabase', 'Firebase', 'Neon', 'Vercel', 'Cloudflare', 'AWS', 'Lambda', 'Docker', 'Kubernetes', 'Nginx', 'GraphQL', 'gRPC', 'WebSocket', 'OAuth', 'JWT', 'Stripe', 'Razorpay', 'ClickHouse', 'Elasticsearch', 'Qdrant', 'Pinecone', 'LangGraph', 'LangChain', 'Langfuse', 'RAG', 'LLM', 'MCP', 'OpenAI', 'Codex', 'OpenCode', 'Claude', 'Gemini', 'Excalidraw', 'Next.js', 'React', 'Node.js', 'GitHub', 'Figma']
export function vocabulary(phrases) {
  // Short labels go in whole. From longer ones only what looks like a name.
  const own = phrases.map((p) => p.replace(/\s+/g, ' ').trim()).flatMap((p) => (p.length <= 50 && p.split(' ').length <= 4 ? [p] : p.split(/[\s,;:()/"]+/).filter((w) => /[A-Z0-9]/.test(w.slice(1)) && w.length <= 50))).filter((w) => w.length > 2)
  return [...new Map([...own, ...COMMON].map((w) => [w.toLowerCase(), w])).values()].slice(0, 100)
}

const RATE = 16000, BYTES_PER_MS = (RATE * 2) / 1000, MAX_BYTES = RATE * 2 * 60
const SETTLE_MS = 4000 // after this, use whatever has been heard so far
const IDLE_S = 300 // a session is paid for while it is open, so a quiet one closes itself

const friendly = (code, text) => new Error(
  /invalid api key|missing authorization|disabled/i.test(text) ? 'AssemblyAI did not accept the voice key. Add it again.'
    : /insufficient funds|metronome/i.test(text) ? 'Your AssemblyAI account is out of credit.'
      : /too many/i.test(text) ? 'AssemblyAI is limiting new voice sessions. Wait a minute and try again.'
        : 'Could not reach the speech service. Say that again.')

export function loudness(chunks) {
  let sum = 0, n = 0
  for (const c of chunks) for (let i = 0; i + 1 < c.length; i += 2) { sum += (c.readInt16LE(i) / 32768) ** 2; n++ }
  return n ? Math.sqrt(sum / n) : 0
}

// Free to call, and it fails the same way a real session would.
export async function checkKey(key) {
  const res = await fetch(TOKENS, { method: 'POST', headers: { authorization: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ product: 'streaming', expires_in_seconds: 60 }), signal: AbortSignal.timeout(15000) })
  return res.status
}

// One session stays open while the microphone is on, so a sentence never waits for a
// connection. We decide when you have finished ("manual"), and each time we say so exactly
// one finished transcript comes back, in order.
export class Session {
  constructor({ key, words }) {
    this.turns = []; this.held = []; this.live = false; this.over = false
    const q = new URLSearchParams({ speech_model: STT_MODEL, mode: 'manual', encoding: 'pcm_s16le', sample_rate: String(RATE), inactivity_timeout: String(IDLE_S), keyterms_prompt: JSON.stringify(words) })
    this.words = JSON.stringify(words)
    this.ws = new WebSocket(`${LIVE}?${q}`, { headers: { Authorization: key }, handshakeTimeout: 8000 })
    this.ws.on('message', (d) => { let m; try { m = JSON.parse(d) } catch { return } this.#hear(m) })
    this.ws.on('error', (e) => { this.why ||= e.message })
    this.ws.on('close', (code, reason) => this.#lost(code, this.why || String(reason)))
  }
  #hear(m) {
    if (m.type === 'Begin') { this.live = true; for (const x of this.held.splice(0)) this.ws.send(x) }
    else if (m.type === 'Error') this.why = m.error
    else if (m.type === 'Turn') {
      const u = this.turns[0]
      if (!u) return
      const text = `${u.kept} ${m.transcript || ''}`.trim()
      u.heard(text)
      if (!m.end_of_turn) return
      if (u.ended) { this.turns.shift(); u.finish() } else u.kept = text // it closed a very long turn by itself
    }
  }
  #lost(code, text) {
    this.over = true
    for (const u of this.turns.splice(0)) u.dropped(friendly(code, text), code === 1008)
  }
  #send(x) { if (this.live) { if (this.ws.readyState === 1) this.ws.send(x) } else this.held.push(x) }
  begin(u, words) {
    const now = JSON.stringify(words)
    if (now !== this.words) { this.words = now; this.#send(JSON.stringify({ type: 'UpdateConfiguration', keyterms_prompt: words })) }
    this.turns.push(u)
  }
  audio(b) { this.#send(b) }
  end() { this.#send(JSON.stringify({ type: 'ForceEndpoint' })) }
  // Always said out loud: a session left hanging is billed for hours.
  close() {
    if (this.over || this.closing) return
    this.closing = true; this.#send(JSON.stringify({ type: 'Terminate' }))
    setTimeout(() => this.ws.terminate(), 5000).unref()
  }
}

function utterance({ open, words, mic, onPartial, onFinal, onError }) {
  const chunks = [], t0 = performance.now()
  let session, bytes = 0, first = 0, spoke = 0, over = false, text = '', retried = false, timer
  const join = () => { session = open(words); session.begin(u, words) }
  const done = (error) => {
    if (over) return
    over = true; clearTimeout(timer)
    // audioMs far from micMs means the browser recorded at a different speed than it said.
    log('voice', { ...mic, audioMs: Math.round(bytes / BYTES_PER_MS), micMs: spoke, level: Number(loudness(chunks).toFixed(4)), firstWordMs: first || null, settleMs: u.ended ? since(u.ended) : null, chars: text.length, ...(retried ? { retried } : {}), ...(error ? { error: error.message } : {}) })
    if (error && !text) onError(error); else onFinal(text)
  }
  const u = {
    kept: '', ended: 0,
    heard(t) { if (over || !t) return; first ||= since(t0); text = t; onPartial(t) },
    finish() { done() },
    // The connection broke. Say the same thing once more on a new one, unless the account is the problem.
    dropped(error, final) {
      if (over) return
      if (final || retried) return done(error)
      retried = true; u.kept = ''; text = ''; join()
      for (const b of chunks) session.audio(b)
      if (u.ended) session.end()
    },
    audio(b) { if (u.ended || bytes > MAX_BYTES) return; bytes += b.length; chunks.push(b); session.audio(b) },
    end({ micMs, voicedMs, voice }) {
      if (u.ended) return
      u.ended = performance.now(); spoke = Number(micMs) || null
      mic = { ...mic, voicedMs: Number(voicedMs) || null, voice: Number(voice) || null } // how long and how surely it was a voice
      session.end()
      timer = setTimeout(() => { done(text ? null : new Error('Transcription took too long. Say that again.')); session.close() }, retried ? SETTLE_MS * 2 : SETTLE_MS)
    },
    cancel() { if (u.ended) return; over = true; u.ended = performance.now(); session.end() }, // its empty answer still arrives and is ignored
  }
  join()
  return u
}

export function attachVoice(server, getKey) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 }), all = new Set()
  const stop = () => { for (const s of all) s.close() }
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy()) // Node leaves these to us, and an unheard one ends the program
    let pathname, sameSite = false
    try { pathname = new URL(req.url, 'http://x').pathname; sameSite = new URL(req.headers.origin).host === (req.headers['x-forwarded-host'] || req.headers.host) } catch {}
    if (pathname !== '/api/voice' || !sameSite) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    wss.handleUpgrade(req, socket, head, (ws) => {
      let current = null, session = null
      const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)) }
      const open = (words) => {
        if (session && !session.over && !session.closing) return session
        const s = (session = new Session({ key: getKey(), words }))
        all.add(s); s.ws.on('close', () => all.delete(s))
        return s
      }
      const hints = (m) => vocabulary((Array.isArray(m.phrases) ? m.phrases : []).filter((p) => typeof p === 'string').slice(0, 60))
      ws.on('message', (data, binary) => {
        if (binary) return current?.audio(data)
        let m; try { m = JSON.parse(data) } catch { return }
        if (m.type === 'ready') { if (getKey()) open(hints(m)) } // the microphone came on
        else if (m.type === 'bye') session?.close()
        else if (m.type === 'start') {
          current?.cancel(); current = null
          const id = m.id
          if (!getKey()) return send({ type: 'error', id, message: 'Add your AssemblyAI key first.' })
          current = utterance({
            open, words: hints(m), mic: { micRate: Number(m.rate) || null },
            onPartial: (text) => send({ type: 'partial', id, text }),
            onFinal: (text) => send({ type: 'final', id, text }),
            onError: (e) => send({ type: 'error', id, message: e.message }),
          })
        } else if (m.type === 'end') { current?.end(m); current = null }
        else if (m.type === 'cancel') { current?.cancel(); current = null }
      })
      ws.on('error', () => {})
      const beat = setInterval(() => ws.ping(), 25000)
      ws.on('close', () => { clearInterval(beat); current?.cancel(); session?.close() })
    })
  })
  return stop
}
