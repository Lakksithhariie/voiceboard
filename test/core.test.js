import { goodbye, instant } from '../src/instant.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { opencodeConfig } from '../server/opencode.js'
import { Resampler, pauseFor, toPcm } from '../src/audio.js'
import { Turns } from '../src/vad.js'
import { vocabulary, loudness } from '../server/voice.js'
import { Codex, goModels, tidy } from '../server/harness.js'
import { ACCOUNTS, Pi, Vault, settled, current, effort } from '../server/pi.js'
import { layout, route, inspect } from '../src/layout.js'
import { mkdtemp, stat, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { HARNESS_SYSTEM, SYSTEM, CANVAS_TOOLS, SKILLS, deep, pageFor, withCaption, codexSystem } from '../server/tools.js'

test('a pause does not end a sentence, silence does, clicks are dropped', () => {
  const run = (seq) => { const t = new Turns(), out = []; for (const [p, n] of seq) for (let i = 0; i < n; i++) { const e = t.feed(p, 32); if (e) out.push(e) } return out }
  assert.deepEqual(run([[0.02, 20], [0.9, 30], [0.05, 30]]), ['start', 'end'])
  assert.deepEqual(run([[0.02, 20], [0.9, 30], [0.05, 10], [0.9, 20], [0.05, 30]]), ['start', 'end'])
  assert.deepEqual(run([[0.02, 20], [0.9, 3], [0.02, 30]]), ['start', 'cancel'])
  assert.deepEqual(run([[0.3, 200], [0.9, 1], [0.3, 200]]), [])
})
test('the background agent has no shell or file editing', () => {
  const c = opencodeConfig({ port: 1, token: 't', model: 'opencode-go/m' })
  assert.equal(c.permission.bash, 'deny'); assert.equal(c.permission.edit, 'deny'); assert.equal(c.permission['*'], 'deny'); assert.equal(c.permission.external_directory, 'deny')
})

test('board labels become speech hints, short ones whole', () => {
  const v = vocabulary(['Order service', 'redis', 'x'.repeat(60), ' ', 'Model drafts in place using your open Postgres file and OAuth2'])
  assert.ok(v.includes('Order service') && v.includes('OAuth2') && !v.includes('drafts') && !v.some((w) => w.length > 50) && v.length <= 100)
  assert.equal(v.filter((w) => w.toLowerCase() === 'redis').length, 1)
})
test('any microphone speed becomes 16000 a second, in tune and without aliases', () => {
  const tone = (rate, hz) => Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate) * 0.5)
  for (const rate of [8000, 16000, 24000, 44100, 48000, 96000]) {
    const run = (hz) => { const r = new Resampler(rate), x = tone(rate, hz), out = []; const n = Math.round(rate * 0.064); for (let i = 0; i < x.length; i += n) out.push(...r.push(x.slice(i, i + n))); return out }
    const y = run(440)
    assert.ok(Math.abs(y.length - 16000) < 40, `${rate}: ${y.length} samples`)
    let ups = 0; for (let i = 1; i < y.length; i++) if (y[i - 1] < 0 && y[i] >= 0) ups++
    assert.ok(Math.abs(ups - 440) <= 3, `${rate}: ${ups} Hz`)
    const power = (a) => Math.sqrt(a.slice(200).reduce((s, v) => s + v * v, 0) / a.length)
    assert.ok(Math.abs(power(y) - 0.353) < 0.02, `${rate}: level ${power(y)}`)
    if (rate >= 24000) assert.ok(power(run(11000)) < 0.02, `${rate}: alias ${power(run(11000))}`)
  }
})
test('an unfinished sentence gets more time than a finished one', () => {
  assert.ok(pauseFor('Draw a login flow.') < pauseFor('Draw a login') && pauseFor('Draw a login') < pauseFor('Connect the API to the'))
})
test('loudness of silence is zero', () => { assert.equal(loudness([Buffer.alloc(64)]), 0); assert.ok(loudness([Buffer.from(toPcm(new Float32Array(64).fill(0.5)))]) > 0.49) })
test('only OpenCode Go models are offered, never free ones', () => {
  const m = (id, extra) => ({ [id]: { id, name: id, ...extra } })
  const list = goModels([{ id: 'opencode', models: m('big-pickle') }, { id: 'opencode-go', models: { ...m('gpt-6-luna'), ...m('subq-free'), ...m('no-tools', { capabilities: { toolcall: false } }) } }, { id: 'vercel', models: m('x') }])
  assert.deepEqual(list.map((x) => x.id), ['opencode-go/gpt-6-luna'])
  assert.equal(tidy('GPT-6.1-Sol'), 'GPT-6.1 Sol'); assert.equal(tidy('GPT 5.6 Luna'), 'GPT-5.6 Luna'); assert.equal(tidy('GPT-6.1 Terra'), 'GPT-6.1 Terra')
})
test('Codex is configured with the board and nothing else', () => {
  const c = new Codex({ bin: 'codex', dataDir: '/tmp', mcpUrl: 'http://x', mcpToken: 't' }).config()
  for (const f of ['shell_tool', 'plugins', 'apps', 'computer_use', 'browser_use']) assert.match(c, new RegExp(`^${f} = false$`, 'm'))
})
test('agents can end a request on their last board call', () => {
  assert.notEqual(HARNESS_SYSTEM, SYSTEM); assert.ok(!HARNESS_SYSTEM.includes('or nothing.'))
  const t = withCaption(CANVAS_TOOLS)
  assert.ok(t.find((x) => x.name === 'connect').parameters.properties.caption); assert.ok(!CANVAS_TOOLS.find((x) => x.name === 'connect').parameters.properties.caption)
})
test('Codex is told every tool and its arguments', () => {
  const s = codexSystem(CANVAS_TOOLS)
  for (const t of CANVAS_TOOLS) assert.ok(s.includes(`- ${t.name}({`), t.name)
  assert.ok(s.includes('edges?: { from: string; to: string; label?: string; line?') && !s.includes('undefined'))
})
test('every agent gets the core skill, and a request gets the one page that fits', () => {
  const core = SKILLS.find((s) => s.name === 'whiteboard-design').text
  for (const prompt of [HARNESS_SYSTEM, codexSystem(CANVAS_TOOLS)]) assert.ok(prompt.includes(core))
  for (const s of SKILLS) assert.ok(!s.text.startsWith('---') && s.text.length > 200, s.name)
  for (const [text, want] of [['Draw how OAuth login works', 'sequence'], ['Draw a RAG pipeline for support tickets', 'architecture'], ['Draw the checkout flow with failed payments', 'flow'], ['Compare Postgres and MongoDB', 'comparison'], ['Plan our launch over the next six weeks', 'timeline'], ['Brainstorm ideas for a launch', 'mind-map'], ['Chart revenue: Jan 10, Feb 14', 'chart'], ['Draw a cat', undefined]]) assert.equal(pageFor(text)?.name, want, text)
})
test('a half-written call shows only what is finished', () => {
  assert.deepEqual(settled({ title: 'Che' }), {})
  assert.deepEqual(settled({ title: 'Checkout', nodes: [{ id: 'a', label: 'Cart' }, { id: 'b' }] }), { title: 'Checkout', nodes: [{ id: 'a', label: 'Cart' }] })
  assert.deepEqual(settled(undefined), {})
})
test('every Codex model OpenAI lists is offered, and retired ones are not', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vb-')), pi = new Pi({ dataDir: dir })
  const have = pi.list('codex').map((m) => m.id)
  for (const id of ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.2-astra', 'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra']) assert.ok(have.includes(id), id)
  assert.ok(!have.some((id) => /gpt-5|gpt-6-sol/.test(id))); assert.equal(have[0], 'gpt-6-luna')
  assert.ok(current('gpt-6.4-sol') && current('gpt-7-luna') && !current('gpt-6-sol-pro'))
  assert.ok(pi.list('opencode').every((m) => m.id.startsWith('opencode-go/') && !/free/.test(m.id)))
  const m = (id) => pi.models.getModel('openai-codex', id)
  assert.equal(effort(m('gpt-6-luna')), undefined); assert.equal(effort(m('gpt-6.2-sol')), 'low')
  assert.equal((await pi.status('codex')).signedIn, false); assert.deepEqual(Object.keys(ACCOUNTS), ['codex', 'opencode']) // AssemblyAI is for voice only
})
test('sign-ins are saved privately, and two changes at once both survive', async () => {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'vb-')), 'auth.json'), v = new Vault(file)
  await Promise.all([v.modify('a', async () => ({ type: 'api_key', key: '1' })), v.modify('b', async () => ({ type: 'api_key', key: '2' }))])
  assert.equal((await v.list()).length, 2); assert.equal((await stat(file)).mode & 0o777, 0o600)
  await assert.rejects(v.modify('a', async () => { throw new Error('no') })); await v.delete('a'); assert.equal(await v.read('a'), undefined); assert.ok(JSON.parse(await readFile(file, 'utf8')).b)
})
test('drawings come out without crossings, and arrows go round what is in the way', async () => {
  const box = (id) => ({ id, type: 'rectangle', width: 160, height: 68 }), edge = (from, to, label) => ({ id: `${from}-${to}`, from, to, label })
  const nodes = ['cart', 'checkout', 'stock', 'pay', 'ok', 'order', 'notify', 'retry', 'failed'].map(box)
  const edges = [edge('cart', 'checkout'), edge('checkout', 'stock'), edge('stock', 'pay', 'in stock'), edge('stock', 'failed', 'sold out'), edge('pay', 'ok'), edge('ok', 'order', 'paid'), edge('ok', 'retry', 'declined'), edge('retry', 'pay', 'try again'), edge('order', 'notify')]
  for (const sections of [[], [{ id: 's1', ids: ['cart', 'checkout', 'stock'] }, { id: 's2', ids: ['pay', 'ok', 'retry'] }]]) {
    const l = await layout(nodes, edges, 'right', sections)
    assert.deepEqual(l.faults, { crossings: 0, throughShapes: 0, onTop: 0, hiddenLabels: 0, overlaps: 0 })
    for (const p of l.paths.values()) for (let i = 1; i < p.length; i++) assert.ok(Math.abs(p[i][0] - p[i - 1][0]) < 0.6 || Math.abs(p[i][1] - p[i - 1][1]) < 0.6)
  }
  // A five question decision tree has to stay readable, not shrink into a staircase.
  const q = [0, 1, 2, 3, 4], tree = [box('s'), ...q.flatMap((i) => [{ ...box(`q${i}`), type: 'diamond', width: 280, height: 130 }, box(`y${i}`)]), box('z')], asks = [edge('s', 'q0'), ...q.map((i) => edge(`q${i}`, `y${i}`, 'Yes')), ...q.map((i) => edge(`q${i}`, i < 4 ? `q${i + 1}` : 'z', 'No'))]
  const t = await layout(tree, asks, 'right'); assert.ok(t.zoom > 0.75, `zoom ${t.zoom}`); assert.equal(t.faults.crossings + t.faults.throughShapes + t.faults.overlaps, 0)
  const at = (id, x, y) => ({ id, type: 'rectangle', x1: x, y1: y, x2: x + 160, y2: y + 68 }), row = [at('a', 0, 0), at('wall', 300, 0), at('b', 600, 0)]
  assert.equal(inspect(row, [edge('a', 'b')], route(row, [edge('a', 'b')])).throughShapes, 0)
})
test('new drawings get more thought, small edits do not', () => {
  for (const t of ['Draw our checkout architecture', 'Compare Postgres and MongoDB', 'Make this diagram better', 'Brainstorm launch ideas', 'What is missing here?']) assert.ok(deep(t), t)
  for (const t of ['Make this red', 'Draw a box called Redis', 'Draw three boxes: Web, API, Database', 'Please draw a red circle', 'Can you draw an arrow from A to B', 'Zoom in on Kafka', 'Move it left', 'Rename Swiggy to Zomato']) assert.ok(!deep(t), t)
})

test('goodbye turns the microphone off, but only as a sentence of its own', () => {
  for (const t of ['Goodbye', 'goodbye.', 'Good bye!', 'Okay, goodbye.', 'Thanks. Goodbye.', 'Thank you so much, bye bye!', "That's all for now. Bye.", 'Stop listening', 'Turn off the mic please']) assert.deepEqual(goodbye(t), { rest: '' }, t)
  assert.deepEqual(goodbye('Draw a login flow. Okay, goodbye.'), { rest: 'Draw a login flow.' })
  for (const t of ['Add a box called goodbye', 'Draw a goodbye email flow', 'Write hello and goodbye', 'Buy versus build', 'Stop', 'Turn off the grid', 'Standby']) assert.equal(goodbye(t), null, t)
  assert.deepEqual(instant('Open the chat'), { name: 'chat', args: { open: true } }); assert.equal(instant('new chat').name, 'new_board'); assert.equal(instant('delete this chat'), null)
})
