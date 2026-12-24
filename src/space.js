// Room on the board. Works on plain boxes, so it can be tested on its own.
// A box is { id, x1, y1, x2, y2, pin, was }. `pin` means you put it there, so it is
// never pushed aside. `was` is where it stood before the change that is being settled.
export const GAP = 28
export const LINK = 62 // room for an arrow that can still be read as one
const EPS = 0.5

export const clash = (a, b, gap = 0) => a.x1 < b.x2 + gap - EPS && b.x1 < a.x2 + gap - EPS && a.y1 < b.y2 + gap - EPS && b.y1 < a.y2 + gap - EPS
export const holds = (a, b) => a.x1 <= b.x1 + 2 && a.y1 <= b.y1 + 2 && a.x2 >= b.x2 - 2 && a.y2 >= b.y2 - 2
const apart = (a, b) => Math.max(a.x1 - b.x2, b.x1 - a.x2, a.y1 - b.y2, b.y1 - a.y2)
const shifted = (a, [dx, dy]) => ({ ...a, x1: a.x1 + dx, x2: a.x2 + dx, y1: a.y1 + dy, y2: a.y2 + dy })
export const union = (list) => ({ x1: Math.min(...list.map((b) => b.x1)), y1: Math.min(...list.map((b) => b.y1)), x2: Math.max(...list.map((b) => b.x2)), y2: Math.max(...list.map((b) => b.y2)) })

// Two things you put close together may stay that close. Everything else gets a proper gap.
function wanted(a, b, links) {
  const good = links?.(a.id, b.id) || GAP
  if (!a.was || !b.was) return good
  const d = apart(a.was, b.was)
  return d < 0 ? good : Math.min(good, d)
}

const size = (b) => (b.x2 - b.x1) * (b.y2 - b.y1)
const WAYS = [[1, 0], [0, 1], [-1, 0], [0, -1]]
// How far b has to go in one direction to be clear of a.
const reach = (a, b, [dx, dy], gap) => (dx > 0 ? a.x2 + gap - b.x1 : dx < 0 ? b.x2 + gap - a.x1 : dy > 0 ? a.y2 + gap - b.y1 : b.y2 + gap - a.y1)
const beyond = (a, b, [dx, dy]) => (dx > 0 ? b.x1 >= a.x2 - 2 : dx < 0 ? b.x2 <= a.x1 + 2 : dy > 0 ? b.y1 >= a.y2 - 2 : b.y2 <= a.y1 + 2)
const inLine = (a, b, [dx]) => (dx ? Math.abs(a.x1 - b.x1) < 6 || Math.abs(a.x1 + a.x2 - b.x1 - b.x2) < 12 : Math.abs(a.y1 - b.y1) < 6 || Math.abs(a.y1 + a.y2 - b.y1 - b.y2) < 12)

// The boxes that go along when b is pushed this way: whatever would be hit in turn, and
// its row or column, so a tidy drawing is still tidy afterwards. Null when that would
// mean moving something you placed yourself.
function push(boxes, fixed, from, b, way, links, anyway) {
  const go = new Map([[b.id, b]]), edge = from.was || from
  if (b.pin && !anyway) return null
  let far = 0
  for (let round = 0; round < 60; round++) {
    let steady = true
    for (const m of [...go.values()]) for (const f of fixed) {
      const now = shifted(m, [way[0] * far, way[1] * far]), gap = wanted(f, m, links)
      if (clash(f, now, gap)) { far += reach(f, now, way, gap); steady = false }
    }
    for (const c of boxes) {
      if (go.has(c.id) || fixed.includes(c)) continue
      let come = false
      for (const m of go.values()) {
        if (clash(shifted(m, [way[0] * far, way[1] * far]), c, wanted(m, c, links)) && !clash(m, c, 0)) { if (c.pin && !anyway) return null; come = true; break }
        if (!c.pin && beyond(edge, c, way) && beyond(edge, m, way) && (inLine(m, c, way) || links?.(m.id, c.id))) { come = true; break }
      }
      if (come) { go.set(c.id, c); steady = false }
    }
    if (steady) return { go, far }
  }
  return null
}

// Everything in `changed` stays where it is and the rest makes room.
// Returns how far each box has to move, and any that could not be helped.
export function makeRoom(boxes, changed, links) {
  const now = new Map(boxes.map((b) => [b.id, { ...b }])), moves = new Map(), stuck = [], nudged = new Set()
  const move = (id, d) => { now.set(id, shifted(now.get(id), d)); const m = moves.get(id) || [0, 0]; moves.set(id, [m[0] + d[0], m[1] + d[1]]) }
  const firm = []
  // Changed boxes that landed on each other: the first one stays, the next ones step aside.
  for (const id of changed) {
    const c = now.get(id)
    if (!c) continue
    if (firm.some((f) => clash(now.get(f), c))) { const at = nearest(c, firm.map((f) => now.get(f))); if (at) move(id, at) }
    firm.push(id)
  }
  const held = new Set(firm)
  for (let n = 0; n < boxes.length * 4 + 8; n++) {
    const list = [...now.values()], fixed = list.filter((b) => held.has(b.id)), rest = list.filter((b) => !held.has(b.id))
    let pair
    for (const f of fixed) { const b = rest.find((r) => clash(f, r, wanted(f, r, links)) && !stuck.some((s) => s[0] === f.id && s[1] === r.id)); if (b) { pair = [f, b]; break } }
    if (!pair) break
    const [f, b] = pair
    let best
    const tryAll = (anyway) => WAYS.forEach((way, i) => {
      const p = push(rest, fixed, f, b, way, links, anyway)
      // Reading goes right and down, so new room is made there first.
      // A neighbour goes the way it already lies: what is below moves down, not sideways.
      const cost = p && p.far * (i > 1 ? 1.35 : 1) * (f.was && beyond(f.was, b.was || b, way) ? 0.35 : 1) + (p.go.size - 1) * 12
      if (p && (!best || cost < best.cost)) best = { ...p, way, cost }
    })
    tryAll()
    // Boxed in by things you placed: the changed one looks for another spot instead. Unless it
    // is much the bigger one or would have to go far, then what is in the way moves up a little.
    let at
    if (!best) {
      at = !f.pin && nearest(f, list.filter((x) => x.id !== f.id))
      if (!at || Math.hypot(...at) > 420 || size(f) > size(b) * 4) { tryAll(true); if (best) for (const id of best.go.keys()) if (now.get(id).pin) nudged.add(id) }
    }
    if (best) { for (const id of best.go.keys()) move(id, [best.way[0] * best.far, best.way[1] * best.far]); continue }
    if (at) move(f.id, at); else stuck.push([f.id, b.id])
  }
  return { moves, stuck, nudged }
}

// The closest free place for a box, as a step from where it is now.
export function nearest(box, others, { gap = GAP, blocked, cost } = {}) {
  const w = box.x2 - box.x1, h = box.y2 - box.y1, cx = (box.x1 + box.x2) / 2, cy = (box.y1 + box.y2) / 2
  const off = (b) => Math.hypot(Math.max(b.x1 - cx, cx - b.x2, 0), Math.max(b.y1 - cy, cy - b.y2, 0))
  const near = others.length > 70 ? [...others].sort((a, b) => off(a) - off(b)).slice(0, 70) : others
  const xs = new Set([box.x1]), ys = new Set([box.y1])
  for (const b of near) {
    for (const x of [b.x1 - gap - w, b.x2 + gap, (b.x1 + b.x2 - w) / 2, b.x1]) xs.add(x)
    for (const y of [b.y1 - gap - h, b.y2 + gap, (b.y1 + b.y2 - h) / 2, b.y1]) ys.add(y)
  }
  const spots = []
  for (const x of xs) for (const y of ys) { const d = Math.hypot(x - box.x1, y - box.y1); spots.push([d + (cost ? cost({ x1: x, y1: y, x2: x + w, y2: y + h }) : 0), x, y]) }
  spots.sort((a, b) => a[0] - b[0])
  for (const [, x, y] of spots) {
    const at = { x1: x, y1: y, x2: x + w, y2: y + h }
    if (!others.some((b) => clash(at, b, gap)) && !blocked?.(at)) return [x - box.x1, y - box.y1]
  }
  return null
}

// Boxes that belong together (same key, or joined by `tie`) become one.
export function gather(items, tie) {
  const up = items.map((_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (find(i) !== find(j) && ((items[i].key && items[i].key === items[j].key) || tie(items[i], items[j]))) up[find(j)] = find(i)
  const out = new Map()
  items.forEach((it, i) => { const k = find(i); if (!out.has(k)) out.set(k, []); out.get(k).push(it) })
  return [...out.values()]
}
