// A step put between two shapes takes over their arrow, whichever way it is asked. No model needed.
// Usage: node checks/between.mjs <port>
import { createRequire } from 'module'
const { chromium } = createRequire(import.meta.url)('playwright'), b = await chromium.launch(), p = await b.newPage()
await p.goto('http://127.0.0.1:' + process.argv[2]); await p.waitForFunction(() => window.__board?.native); await p.waitForTimeout(400)
const run = (n, a) => p.evaluate(([n, a]) => window.__board.run(n, a).then((r) => (typeof r === 'string' ? r : JSON.stringify(r))).catch((e) => 'ERR ' + e.message), [n, a])
const arrows = () => p.evaluate(() => { const E = window.__board.api.getSceneElements(), w = (i) => E.find((e) => e.containerId === i)?.originalText; return E.filter((e) => e.type === 'arrow').map((e) => w(e.startBinding?.elementId) + '>' + w(e.endBinding?.elementId)).sort().join(' ') })
let bad = 0
for (const [name, args, want] of [
  ['named', { nodes: [{ id: 'x', label: 'X', between: ['a', 'b'] }] }, 'A>X B>C X>B'], ['named backwards', { nodes: [{ id: 'x', label: 'X', between: ['b', 'a'] }] }, 'A>X B>C X>B'],
  ['by words', { nodes: [{ id: 'x', label: 'X', between: ['A', 'B'] }] }, 'A>X B>C X>B'], ['named and with arrows', { nodes: [{ id: 'x', label: 'X', between: ['a', 'b'] }], edges: [{ from: 'a', to: 'x' }, { from: 'x', to: 'b' }] }, 'A>X B>C X>B'],
  ['not connected', { nodes: [{ id: 'x', label: 'X', between: ['a', 'c'] }] }, 'A>B B>C'], ['one does not exist', { nodes: [{ id: 'x', label: 'X', between: ['a', 'zz'] }] }, 'A>B B>C'],
]) {
  await run('new_board', { name }); await run('create_diagram', { nodes: ['a', 'b', 'c'].map((id) => ({ id, label: id.toUpperCase() })), edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] })
  const said = await run('add_shapes', args), got = await arrows(), wrong = /PROBLEMS NOW: ([^\n]*)/.exec(await run('read_board', {}))?.[1], ok = got === want && !wrong && !/^ERR/.test(said)
  if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `${got} | ${wrong} | ${said}`)
}
await b.close(); process.exit(bad ? 1 : 0)
