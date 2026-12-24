import test from 'node:test'
import assert from 'node:assert/strict'
import { GAP, clash, gather, makeRoom, nearest } from '../src/space.js'

const box = (id, x, y, w = 160, h = 68, more) => ({ id, x1: x, y1: y, x2: x + w, y2: y + h, ...more })
const settled = (boxes, moves) => boxes.map((b) => { const [dx, dy] = moves.get(b.id) || [0, 0]; return { ...b, x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy } })
const grow = (b, w, h) => ({ ...b, was: { ...b }, x2: b.x1 + w, y2: b.y1 + h })
const still = (b) => ({ ...b, was: { ...b } })

test('a shape that grows pushes the rest of its column down together', () => {
  const list = [grow(box('a', 0, 0), 160, 300), still(box('b', 0, 118)), still(box('c', 0, 236)), still(box('far', 900, 0))]
  const { moves } = makeRoom(list, ['a'])
  assert.deepEqual(moves.get('b'), moves.get('c')); assert.equal(moves.get('b')[0], 0); assert.ok(!moves.has('far') && !moves.has('a'))
})
test('a frame that widens moves everything beside it by the same amount', () => {
  const list = [grow(box('f1', 0, 0, 250, 400), 420, 400), still(box('f2', 300, 0, 250, 400)), still(box('f3', 600, 0, 250, 400))]
  const { moves } = makeRoom(list, ['f1'])
  assert.deepEqual(moves.get('f2'), moves.get('f3')); assert.equal(moves.get('f2')[0], 420 + GAP - 300)
})
test('what you placed yourself is never pushed', () => {
  const list = [box('new', 0, 0), still(box('mine', 40, 20, 160, 68, { pin: true })), still(box('x', 40, 120))]
  const { moves } = makeRoom(list, ['new']); assert.ok(!moves.has('mine') && moves.has('new'))
  const out = settled(list, moves); assert.ok(!clash(out[0], out[1]) && !clash(out[0], out[2]))
})
test('no overlap survives, on hundreds of messy boards', () => {
  let seed = 7
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  let worst = 0, pushed = 0, kept = 0
  for (let run = 0; run < 1500; run++) {
    const list = []
    for (let i = 0; i < 4 + rnd(26); i++) { const b = box(`b${i}`, rnd(1800), rnd(1200), 60 + rnd(260), 40 + rnd(200)); if (!list.some((o) => clash(o, b, 4))) list.push({ ...still(b), pin: rnd(8) === 0 }) }
    const picks = list.filter((b) => !b.pin).slice(0, 1 + rnd(3))
    if (!picks.length) continue
    for (const p of picks) list[list.findIndex((b) => b.id === p.id)] = grow(p, p.x2 - p.x1 + rnd(400), p.y2 - p.y1 + rnd(400))
    if (rnd(2)) list.push(box('new', rnd(1800), rnd(1200), 170, 110))
    const changed = [...picks.map((p) => p.id), 'new'], t = performance.now(), { moves, stuck, nudged } = makeRoom(list, changed)
    worst = Math.max(worst, performance.now() - t)
    const out = settled(list, moves)
    assert.equal(stuck.length, 0, `run ${run}`)
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) assert.ok(!clash(out[i], out[j]), `run ${run}: ${out[i].id} and ${out[j].id}`)
    for (const b of list) if (b.pin && moves.has(b.id)) { pushed++; assert.ok(nudged.has(b.id)) } else if (b.pin) kept++
  }
  assert.ok(pushed < kept * 0.15, `${pushed} of ${kept + pushed} placed things were nudged`)
  assert.ok(worst < 250, `slowest ${worst} ms`)
})
test('the closest free place is used, and things that belong together stay one', () => {
  const at = nearest(box('n', 10, 10), [box('a', 0, 0), box('b', 0, 96)])
  assert.ok(at && Math.hypot(...at) < 200)
  const sets = gather([{ id: 1, key: 'g' }, { id: 2 }, { id: 3, key: 'g' }, { id: 4 }], (a, b) => a.id === 2 && b.id === 4)
  assert.deepEqual(sets.map((s) => s.map((x) => x.id)), [[1, 3], [2, 4]])
})
