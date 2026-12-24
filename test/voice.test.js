import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import WebSocket, { WebSocketServer } from 'ws'

// A stand-in for AssemblyAI that answers the way its documentation says.
const fake = new WebSocketServer({ port: 0 }), log = []
let mood = 'ok', sessions = 0
await new Promise((r) => fake.on('listening', r))
fake.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams; let n = 0, turn = 0
  sessions++
  log.push(['open', q.get('mode'), req.headers.authorization])
  if (mood === 'badkey') { ws.send(JSON.stringify({ type: 'Error', error_code: 1008, error: 'Unauthorized Connection: Invalid API key' })); return ws.close(1008) }
  setTimeout(() => ws.send(JSON.stringify({ type: 'Begin', id: 'x' })), 40)
  ws.on('message', (d, bin) => {
    if (bin) { n++; if (n === 2) ws.send(JSON.stringify({ type: 'Turn', turn_order: turn, end_of_turn: false, transcript: `heard ${turn}` })); if (mood === 'drop') { mood = 'ok'; ws.terminate() } return }
    const m = JSON.parse(d); log.push([m.type, m.keyterms_prompt?.[0]])
    if (m.type === 'ForceEndpoint') { const t = turn++, words = n ? `Sentence ${t}, ${n} pieces.` : ''; n = 0; setTimeout(() => ws.send(JSON.stringify({ type: 'Turn', turn_order: t, end_of_turn: true, transcript: words })), 20) }
    if (m.type === 'Terminate') { ws.send(JSON.stringify({ type: 'Termination' })); ws.close(1000) }
  })
})
process.env.ASSEMBLYAI_URL = `ws://127.0.0.1:${fake.address().port}`
const { attachVoice } = await import('../server/voice.js')
const server = http.createServer(); attachVoice(server, () => 'key'); await new Promise((r) => server.listen(0, r))
test.after(() => { server.close(); server.closeAllConnections(); fake.close(); for (const c of fake.clients) c.terminate() })

const connect = async () => {
  const host = `127.0.0.1:${server.address().port}`, ws = new WebSocket(`ws://${host}/api/voice`, { headers: { origin: `http://${host}` } }), got = []
  ws.on('message', (d) => got.push(JSON.parse(d)))
  await new Promise((r) => ws.on('open', r))
  const until = async (f) => { for (let i = 0; i < 200; i++) { const m = got.find(f); if (m) return m; await new Promise((r) => setTimeout(r, 10)) } throw new Error('never came: ' + JSON.stringify(got)) }
  const say = (id, n, last = 'end', phrases = []) => { ws.send(JSON.stringify({ type: 'start', id, rate: 48000, phrases })); for (let i = 0; i < n; i++) ws.send(Buffer.alloc(1024)); if (last) ws.send(JSON.stringify({ type: last, id })) }
  return { ws, got, until, say }
}
test('sentences share one session, and each gets its own words', async () => {
  const c = await connect(), before = sessions
  c.ws.send(JSON.stringify({ type: 'ready', phrases: [] })) // talking starts before the session is up: nothing is lost
  c.say(1, 5); c.say(2, 3, 'end', ['Zed Cache'])
  assert.equal((await c.until((m) => m.id === 1 && m.type === 'final')).text, 'Sentence 0, 5 pieces.')
  assert.equal((await c.until((m) => m.id === 2 && m.type === 'final')).text, 'Sentence 1, 3 pieces.')
  assert.equal(c.got.find((m) => m.id === 1 && m.type === 'partial').text, 'heard 0')
  assert.equal(sessions - before, 1); assert.ok(log.some(([t, w]) => t === 'UpdateConfiguration' && w === 'Zed Cache'))
  c.say(3, 4, 'cancel'); c.say(4, 2)
  assert.equal((await c.until((m) => m.id === 4 && m.type === 'final')).text, 'Sentence 3, 2 pieces.')
  assert.ok(!c.got.some((m) => m.id === 3 && m.type === 'final'))
  c.ws.close(); await new Promise((r) => setTimeout(r, 80))
  assert.equal(log.at(-1)[0], 'Terminate') // or it would be billed for hours
})
test('a broken connection is tried once more with the same audio', async () => {
  const c = await connect(); mood = 'drop'
  c.say(1, 6); assert.equal((await c.until((m) => m.type === 'final')).text, 'Sentence 0, 6 pieces.'); c.ws.close()
})
test('a bad key is explained, not retried', async () => {
  const c = await connect(), before = sessions; mood = 'badkey'
  c.say(1, 3); assert.match((await c.until((m) => m.type === 'error')).message, /did not accept the voice key/); assert.equal(sessions - before, 1); mood = 'ok'; c.ws.close()
})
test('an opening word is not the end of a sentence', async () => {
  const { pauseFor } = await import('../src/audio.js')
  for (const w of ['No.', 'Actually,', 'Okay.', 'Also']) assert.equal(pauseFor(w), 1100)
  assert.equal(pauseFor('Undo.'), 450); assert.equal(pauseFor('No, make it blue.'), 450)
})
