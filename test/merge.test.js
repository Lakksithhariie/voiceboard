import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { merge, mergeBoard, stamps } from '../src/merge.js'

const el = (id, version = 1, more) => ({ id, version, versionNonce: version, ...more }), ids = (l) => l.map((e) => `${e.id}${e.version}`).join(' ')
test('two windows on one board keep what each of them did', () => {
  const base = [el('a'), el('b'), el('c')], seen = stamps(base)
  assert.equal(ids(mergeBoard(seen, [...base, el('mine')], [...base, el('theirs')])), 'a1 b1 c1 theirs1 mine1', 'both add')
  assert.equal(ids(mergeBoard(seen, [el('a', 2), el('b'), el('c')], [el('a'), el('b', 2), el('c')])), 'a2 b2 c1', 'each edits another')
  assert.equal(ids(mergeBoard(seen, [el('a', 2), el('b'), el('c')], [el('a', 5), el('b'), el('c')])), 'a5 b1 c1', 'the later edit wins')
  assert.equal(ids(mergeBoard(seen, [el('b'), el('c')], base)), 'b1 c1', 'I deleted a')
  assert.equal(ids(mergeBoard(seen, base, [el('b'), el('c')])), 'b1 c1', 'they deleted a')
  assert.equal(ids(mergeBoard(seen, [el('a', 2), el('b'), el('c')], [el('b'), el('c')])), 'a2 b1 c1', 'an edit survives their delete')
  assert.equal(ids(mergeBoard(stamps([]), [el('constructor')], [])), 'constructor1')
})
test('nothing points at a shape the other window deleted', () => {
  const base = [el('a'), el('t', 1, { containerId: 'a' }), el('b', 1, { boundElements: [{ id: 'r' }] }), el('r', 1, { startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } })]
  const out = mergeBoard(stamps(base), [base[0], el('t', 2, { containerId: 'a' }), base[2], el('r', 2, { startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } })], [base[1], base[2]])
  assert.equal(ids(out), 'b1 r2'); assert.equal(out[1].startBinding, null); assert.ok(out[1].endBinding)
})
test('tabs: a new one and a new name both survive', () => {
  const name = (b) => b.name, old = [{ id: '1', name: 'One' }, { id: '2', name: 'Two' }]
  assert.deepEqual(merge(stamps(old, name), [...old, { id: '3', name: 'Three' }], [{ id: '1', name: 'Uno' }, old[1]], name).map(name), ['Uno', 'Two', 'Three'])
})

test('a malformed address is refused and the server stays up; saves from two windows merge', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vb-')), port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], { env: { ...process.env, PORT: port, HOST: '127.0.0.1', DATA_DIR: dir, CODEX_BIN: '/none', OPENCODE_BIN: '/none' }, stdio: 'ignore' })
  const raw = (text) => new Promise((r) => { let s = ''; const c = net.connect(port, '127.0.0.1', () => c.write(text)); c.on('data', (d) => { s += d }).on('close', () => r(s.split('\r\n')[0])).on('error', () => r('error')) })
  const call = async (method, url, body) => (await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json()
  try {
    for (let i = 0; ; i++) try { await call('GET', '/api/status'); break } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 100)) }
    for (const u of ['//', '//:', '/%E0%A4%A']) assert.match(await raw(`GET ${u} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), / 400 /, u)
    assert.match(await raw('GET //: HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'), / 403 /)
    const base = [el('a')], seen = stamps(base)
    await call('PUT', '/api/board?id=b1&window=w1', { elements: base, seen: {} })
    const [p, q] = await Promise.all([call('PUT', '/api/board?id=b1&window=w1', { elements: [...base, el('x')], seen }), call('PUT', '/api/board?id=b1&window=w2', { elements: [...base, el('y')], seen })])
    assert.deepEqual([p.merged, q.merged].sort(), [false, true])
    assert.deepEqual((await call('GET', '/api/board?id=b1')).elements.map((e) => e.id).sort(), ['a', 'x', 'y'])
    assert.equal(JSON.parse(await readFile(path.join(dir, 'boards', 'b1.json'), 'utf8')).elements.length, 3)
  } finally { child.kill(); await rm(dir, { recursive: true, force: true }) }
})
