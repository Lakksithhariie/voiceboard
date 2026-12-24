// Where shapes go and how arrows travel between them. No Excalidraw in here: boxes
// and edges in, positions and right-angled paths out, so it can be tested alone.
//   box:  { id, type, width, height }         edge: { id, from, to, label }
//   path: [[x, y], ...] from one outline to the other, only horizontal and vertical
import ELK from 'elkjs/lib/elk.bundled.js'

const elk = new ELK()
export const FRAME_PAD = 32
const GAP = 6, STUB = 20, CLEAR = 10

export const labelBox = (text) => { if (!text) return null; const lines = String(text).split('\n'); return { w: Math.max(...lines.map((l) => l.length)) * 8.6 + 14, h: lines.length * 20 + 6 } }

// ---- geometry
const same = (a, b) => Math.abs(a - b) < 0.5
const segments = (path) => path.slice(1).map((q, i) => [...path[i], ...q])
const span = (a, b) => (a < b ? [a, b] : [b, a])
const inBox = ([x1, y1, x2, y2], b, pad = 0) => { const [l, r] = span(x1, x2), [t, d] = span(y1, y2); return l < b.x2 + pad && r > b.x1 - pad && t < b.y2 + pad && d > b.y1 - pad }
const rect = (b, [cx, cy]) => ({ id: b.id, type: b.type, x1: cx - b.width / 2, y1: cy - b.height / 2, x2: cx + b.width / 2, y2: cy + b.height / 2 })
// 'cross' for two lines that meet at a right angle, a length for two that run on top of each other.
function meet(a, b) {
  const ah = same(a[1], a[3]), bh = same(b[1], b[3])
  if (ah !== bh) {
    const [h, v] = ah ? [a, b] : [b, a], [l, r] = span(h[0], h[2]), [t, d] = span(v[1], v[3])
    return v[0] > l + 1 && v[0] < r - 1 && h[1] > t + 1 && h[1] < d - 1 ? 'cross' : 0
  }
  const [p, q] = ah ? [1, 0] : [0, 1]
  if (Math.abs(a[p] - b[p]) > 7) return 0
  const [a1, a2] = span(a[q], a[q + 2]), [b1, b2] = span(b[q], b[q + 2])
  return Math.max(0, Math.min(a2, b2) - Math.max(a1, b1))
}
// Pull an end onto the real outline. Diamonds and ellipses are narrower than their box.
function toOutline(r, end, next) {
  const cx = (r.x1 + r.x2) / 2, cy = (r.y1 + r.y2) / 2, a = (r.x2 - r.x1) / 2, b = (r.y2 - r.y1) / 2
  // The tips of a diamond are rounded, so the outline sits a little further in there.
  const gap = (k) => (r.type === 'diamond' && Math.abs(k) < 0.2 ? -4 : GAP)
  const part = (k) => { const t = Math.min(1, Math.abs(k)); return r.type === 'ellipse' ? Math.sqrt(1 - t * t) : r.type === 'diamond' ? 1 - t : 1 }
  if (same(end[1], next[1])) return [cx + Math.sign(next[0] - cx || 1) * (a * part((end[1] - cy) / b) + gap((end[1] - cy) / b)), end[1]]
  return [end[0], cy + Math.sign(next[1] - cy || 1) * (b * part((end[0] - cx) / a) + gap((end[0] - cx) / a))]
}
// Drop points that do nothing and square up rounding errors.
function clean(path) {
  const out = []
  for (const p of path) {
    const last = out.at(-1)
    if (last && same(last[0], p[0]) && same(last[1], p[1])) continue
    const before = out.at(-2)
    if (before && ((same(before[0], last[0]) && same(last[0], p[0])) || (same(before[1], last[1]) && same(last[1], p[1])))) out.pop()
    out.push([...p])
  }
  for (let i = 1; i < out.length; i++) { if (same(out[i][0], out[i - 1][0])) out[i][0] = out[i - 1][0]; else if (same(out[i][1], out[i - 1][1])) out[i][1] = out[i - 1][1] }
  return out
}
// A tiny step sideways looks like a slip of the pen. Slide the ends level when both shapes allow it.
function level(p, from, to) {
  if (p.length !== 4) return p
  const k = same(p[0][1], p[1][1]) ? 1 : 0, lo = k ? 'y1' : 'x1', hi = k ? 'y2' : 'x2'
  if (Math.abs(p[0][k] - p[3][k]) > 30) return p
  const fits = (r, v) => { const m = (r[lo] + r[hi]) / 2, h = (r[hi] - r[lo]) / 2; return Math.abs(v - m) <= h * (r.type === 'diamond' ? 0.2 : r.type === 'ellipse' ? 0.6 : 0.8) }
  const at = [p[0][k], p[3][k], (p[0][k] + p[3][k]) / 2].find((v) => fits(from, v) && fits(to, v))
  if (at === undefined) return p
  return [p[0], p[3]].map((q) => (k ? [q[0], at] : [at, q[1]]))
}
const finish = (path, from, to) => {
  const p = level(clean(path), from, to)
  if (p.length < 2) return p
  p[0] = toOutline(from, p[0], p[1]); p[p.length - 1] = toOutline(to, p.at(-1), p.at(-2))
  return p
}

// Excalidraw puts a label on the middle point of its arrow. So pick the best spot
// for the label, then add points along that straight piece until it is the middle.
function labelSpot(path, size, others = []) {
  let best = null
  for (const [i, s] of segments(path).entries()) {
    const flat = same(s[1], s[3]), long = Math.abs(flat ? s[2] - s[0] : s[3] - s[1]), room = long - (flat ? size.w : size.h) - 24
    for (const t of [0.5, 0.35, 0.65]) {
      const at = [s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t]
      const box = { x1: at[0] - size.w / 2, y1: at[1] - size.h / 2, x2: at[0] + size.w / 2, y2: at[1] + size.h / 2 }
      const bad = others.filter((o) => inBox(Array.isArray(o) ? o : [o.x1, o.y1, o.x2, o.y2], box, 2)).length
      const score = Math.min(0, room) * 3 - bad * 200 - Math.abs(t - 0.5) * 20 + Math.min(40, long / 8)
      if (!best || score > best.score) best = { i, at, score, box }
    }
  }
  return best
}
export function centreLabel(path, at) {
  // The straight piece nearest to the wanted spot, and the nearest point on it.
  const near = segments(path).map((s, i) => { const [l, r] = span(s[0], s[2]), [t, d] = span(s[1], s[3]), p = [Math.min(Math.max(at[0], l), r), Math.min(Math.max(at[1], t), d)]; return { i, p, far: Math.hypot(p[0] - at[0], p[1] - at[1]) } }).sort((a, b) => a.far - b.far)[0]
  if (!near) return path
  const i = near.i; at = near.p
  const a = path[i], b = path[i + 1], flat = same(a[1], b[1]), mid = flat ? [at[0], a[1]] : [a[0], at[1]]
  const before = path.slice(0, i + 1), after = path.slice(i + 1), need = before.length - after.length
  const fill = (n, p, q) => Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * (k + 1)) / (n + 1), p[1] + ((q[1] - p[1]) * (k + 1)) / (n + 1)])
  return [...before, ...(need < 0 ? fill(-need, a, mid) : []), mid, ...(need > 0 ? fill(need, mid, b) : []), ...after]
}

// ---- the router: the shortest right-angled way that avoids shapes, turns and other
// arrows. rects are where shapes stand now; fixed are paths that must not move.
export function route(rects, edges, fixed = [], labels = [], rows = false) {
  const byId = new Map(rects.map((r) => [r.id, r])), paths = new Map(), placed = fixed.flatMap(segments), tags = [...labels], used = new Map()
  const reach = (e) => { const a = byId.get(e.from), b = byId.get(e.to); return Math.abs(a.x1 + a.x2 - b.x1 - b.x2) + Math.abs(a.y1 + a.y2 - b.y1 - b.y2) }
  for (const p of fixed) for (const [x, y] of [p[0], p.at(-1)]) for (const r of rects) if (inBox([x, y, x, y], r, GAP + 3)) used.set(`${r.id} ${Math.round(x)} ${Math.round(y)}`, 1)
  const ports = (r) => {
    const cx = (r.x1 + r.x2) / 2, cy = (r.y1 + r.y2) / 2, w = r.x2 - r.x1, h = r.y2 - r.y1, off = r.type === 'diamond' ? [0] : r.type === 'ellipse' ? [0, -0.2, 0.2] : [0, -0.25, 0.25]
    return off.flatMap((o) => [[r.x2, cy + o * h, 0], [r.x1, cy + o * h, 2], [cx + o * w, r.y2, 1], [cx + o * w, r.y1, 3]].map(([x, y, d]) => {
      const out = [x + [STUB, 0, -STUB, 0][d], y + [0, STUB, 0, -STUB][d]]
      return { on: [x, y], out, d, cost: Math.abs(o) * 60 + ([...used.keys()].some((k) => { const [id, ux, uy] = k.split(' '); return id === r.id && Math.abs(ux - x) < 14 && Math.abs(uy - y) < 14 }) ? (rows === true ? 420 : 90) : 0) }
    }))
  }
  for (const e of rows === 'asked' ? edges : [...edges].sort((a, b) => reach(a) - reach(b))) {
    const A = byId.get(e.from), B = byId.get(e.to), from = ports(A), to = ports(B)
    // On to the next row: leave from the right or below, arrive from the left or above, as in reading.
    if (rows === true) { for (const p of from) if (p.d > 1) p.cost += 160; for (const p of to) if (p.d < 2) p.cost += 260 }
    // Lines worth travelling on: beside every shape, halfway between shapes, and level with the ports.
    const grid = (lo, hi, at) => {
      const v = new Set(); for (const r of rects) { v.add(r[lo] - STUB); v.add(r[hi] + STUB) }
      for (const p of [...from, ...to]) v.add(p.out[at])
      const s = [...v].sort((p, q) => p - q), mids = s.slice(1).map((q, i) => (q - s[i] > 50 ? (q + s[i]) / 2 : null)).filter((n) => n !== null)
      return [...s, ...mids].sort((p, q) => p - q).filter((n, i, all) => !i || n - all[i - 1] > 0.5)
    }
    const xs = grid('x1', 'x2', 0), ys = grid('y1', 'y2', 1), W = xs.length, near = (list, n) => { let l = 0, h = list.length - 1; while (l < h) { const m = (l + h) >> 1; if (list[m] < n - 0.6) l = m + 1; else h = m } return l }
    const key = (x, y, d) => (y * W + x) * 4 + d, size = W * ys.length * 4
    const cost = new Float64Array(size).fill(Infinity), prev = new Int32Array(size).fill(-1), done = new Uint8Array(size), stepCost = new Map()
    const heap = []
    const push = (f, k) => { let i = heap.push([f, k]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p } }
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c } } return top }
    const between = (x, y, nx, ny) => {
      const id = key(Math.min(x, nx), Math.min(y, ny), x === nx ? 1 : 0)
      if (stepCost.has(id)) return stepCost.get(id)
      const s = [xs[x], ys[y], xs[nx], ys[ny]]
      let c = Math.abs(s[0] - s[2]) + Math.abs(s[1] - s[3])
      for (const r of rects) if (inBox(s, r, CLEAR)) { c = Infinity; break }
      if (c < Infinity) {
        for (const p of placed) { const m = meet(s, p); if (m === 'cross') c += 130; else if (m) c += 60 + m * 3 }
        for (const t of tags) if (inBox(s, t, 2)) c += 150
      }
      stepCost.set(id, c)
      return c
    }
    const goal = new Map(to.map((p) => [key(near(xs, p.out[0]), near(ys, p.out[1]), (p.d + 2) % 4), p]))
    const guess = (x, y) => Math.min(...to.slice(0, 4).map((p) => Math.abs(xs[x] - p.out[0]) + Math.abs(ys[y] - p.out[1])))
    const start = new Map()
    for (const p of from) { const x = near(xs, p.out[0]), y = near(ys, p.out[1]), k = key(x, y, p.d); if (rects.some((r) => r !== A && inBox([...p.on, ...p.out], r, 2))) continue; if (p.cost < cost[k]) { cost[k] = p.cost; start.set(k, p); push(p.cost + guess(x, y), k) } }
    let hit = null
    while (heap.length) {
      const [, k] = pop()
      if (k < 0) { hit = -k - 1; break }
      if (done[k]) continue
      done[k] = 1
      const d = k % 4, x = ((k - d) / 4) % W, y = Math.floor((k - d) / 4 / W)
      const g = [d, (d + 1) % 4, (d + 3) % 4]
      for (const n of g) { const t = goal.get(key(x, y, n)); if (t) push(cost[k] + t.cost + (n === d ? 0 : 45), -(k * 4 + n) - 1) }
      for (const n of g) {
        const nx = x + [1, 0, -1, 0][n], ny = y + [0, 1, 0, -1][n]
        if (nx < 0 || ny < 0 || nx >= W || ny >= ys.length) continue
        const c = cost[k] + between(x, y, nx, ny) + (n === d ? 0 : 45), nk = key(nx, ny, n)
        if (c < cost[nk]) { cost[nk] = c; prev[nk] = k; push(c + guess(nx, ny), nk) }
      }
    }
    let path
    if (hit === null) path = clean([[(A.x1 + A.x2) / 2, (A.y1 + A.y2) / 2], [(B.x1 + B.x2) / 2, (A.y1 + A.y2) / 2], [(B.x1 + B.x2) / 2, (B.y1 + B.y2) / 2]])
    else {
      const last = Math.floor(hit / 4), into = hit % 4, back = []
      let k = last
      for (; k >= 0; k = prev[k]) { back.push([xs[((k - (k % 4)) / 4) % W], ys[Math.floor(k / 4 / W)]]); if (prev[k] < 0) break }
      const t = goal.get(last - (last % 4) + into)
      // Grid lines closer than half a pixel are merged, so put both ends exactly on the line they join.
      const line = back.reverse(), f = start.get(k), snap = (p, q) => (p.d % 2 ? [q[0], p.on[1]] : [p.on[0], q[1]])
      path = [snap(f, line[0]), ...line, snap(t, line.at(-1))]
    }
    path = finish(path, A, B)
    for (const [r, p] of [[A, path[0]], [B, path.at(-1)]]) used.set(`${r.id} ${Math.round(p[0])} ${Math.round(p[1])}`, 1)
    const tag = labelBox(e.label)
    if (tag) { const spot = labelSpot(path, tag, [...rects, ...placed, ...tags]); if (spot) { tags.push(spot.box); path = centreLabel(path, spot.at) } }
    placed.push(...segments(path)); paths.set(e.id, path)
  }
  return paths
}

// ---- how good is it? Everything a reader would call messy, counted.
export function inspect(rects, edges, paths) {
  const tags = [], out = { crossings: 0, throughShapes: 0, onTop: 0, hiddenLabels: 0, overlaps: 0 }
  const list = edges.filter((e) => paths.get(e.id)?.length > 1).map((e) => ({ e, s: segments(paths.get(e.id)) }))
  for (const { e, s } of list) {
    if (rects.some((r) => r.id !== e.from && r.id !== e.to && s.some((q) => inBox(q, r, 1)))) out.throughShapes++
    const size = labelBox(e.label), path = paths.get(e.id)
    if (size) { const m = path.length % 2 ? path[(path.length - 1) / 2] : [0, 1].map((k) => (path[path.length / 2 - 1][k] + path[path.length / 2][k]) / 2); tags.push({ e, x1: m[0] - size.w / 2, y1: m[1] - size.h / 2, x2: m[0] + size.w / 2, y2: m[1] + size.h / 2 }) }
  }
  list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
    let cross = 0, over = 0
    for (const p of a.s) for (const q of b.s) { const m = meet(p, q); if (m === 'cross') cross++; else over += m }
    out.crossings += cross
    // Arrows that share an end may share its last stretch. Anything else is a muddle.
    if (over > (a.e.to === b.e.to || a.e.from === b.e.from ? 60 : 12)) out.onTop++
  }))
  tags.forEach((t, i) => {
    const hit = rects.some((r) => inBox([t.x1, t.y1, t.x2, t.y2], r)) || tags.slice(i + 1).some((u) => inBox([t.x1, t.y1, t.x2, t.y2], u)) || list.some((l) => l.e !== t.e && l.s.some((q) => inBox(q, t)))
    if (hit) out.hiddenLabels++
  })
  rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => { if (inBox([a.x1, a.y1, a.x2, a.y2], b, -1)) out.overlaps++ }))
  return out
}

// ---- placing shapes
// Order nodes the way a reader would follow them. ELK then treats arrows that go
// against this order as the loop-backs, so the real first step stays first.
export function readingOrder(nodes, edges) {
  const out = new Map(nodes.map((n) => [n.id, []])), incoming = new Map(nodes.map((n) => [n.id, 0]))
  for (const e of edges) { out.get(e.from).push(e.to); incoming.set(e.to, incoming.get(e.to) + 1) }
  const seen = new Set(), order = []
  const visit = (id) => { if (seen.has(id)) return; seen.add(id); for (const n of [...out.get(id)].reverse()) visit(n); order.push(id) }
  const roots = nodes.filter((n) => !incoming.get(n.id)), rest = nodes.filter((n) => incoming.get(n.id))
  const groups = [...roots, ...rest].map((n) => { const from = order.length; visit(n.id); return order.slice(from).reverse() })
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return groups.flat().map((id) => byId.get(id))
}

// sections: [{ id, ids }]. Each becomes one block that its shapes stay inside.
async function layered(nodes, edges, right, sections = []) {
  const labelled = edges.some((e) => e.label)
  const spacing = {
    'elk.layered.spacing.nodeNodeBetweenLayers': labelled ? '46' : right ? '84' : '70', 'elk.spacing.nodeNode': '48', 'elk.layered.spacing.edgeNodeBetweenLayers': '26', 'elk.spacing.edgeNode': '26', 'elk.spacing.edgeEdge': '18', 'elk.layered.spacing.edgeEdgeBetweenLayers': '18',
    'elk.spacing.edgeLabel': '6', 'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF', 'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED', 'elk.layered.nodePlacement.favorStraightEdges': 'true',
  }
  const home = new Map(sections.flatMap((s) => s.ids.map((id) => [id, s.id]))), children = []
  for (const { id, width, height } of readingOrder(nodes, edges)) {
    const n = { id, width, height }, s = home.get(id)
    if (!s) { children.push(n); continue }
    let block = children.find((c) => c.id === s)
    if (!block) children.push(block = { id: s, children: [], layoutOptions: { ...spacing, 'elk.padding': `[top=${FRAME_PAD},left=${FRAME_PAD},bottom=${FRAME_PAD},right=${FRAME_PAD}]` } })
    block.children.push(n)
  }
  const res = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered', 'elk.direction': right ? 'RIGHT' : 'DOWN', 'elk.edgeRouting': 'ORTHOGONAL', ...spacing, 'elk.layered.thoroughness': '20',
      'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER', 'elk.spacing.componentComponent': '70', 'elk.aspectRatio': '1.8',
      ...(sections.length ? { 'elk.hierarchyHandling': 'INCLUDE_CHILDREN', 'elk.json.shapeCoords': 'ROOT', 'elk.json.edgeCoords': 'ROOT' } : {}),
    },
    children,
    edges: edges.map((e) => { const t = labelBox(e.label); return { id: e.id, sources: [e.from], targets: [e.to], ...(t ? { labels: [{ id: `${e.id}-l`, text: e.label, width: t.w, height: t.h, layoutOptions: { 'elk.edgeLabels.inline': 'true', 'elk.edgeLabels.placement': 'CENTER' } }] } : {}) } }),
  })
  const pos = new Map(res.children.flatMap((c) => c.children || [c]).map((c) => [c.id, [c.x + c.width / 2, c.y + c.height / 2]]))
  const rects = new Map(nodes.map((n) => [n.id, rect(n, pos.get(n.id))])), byId = new Map(edges.map((e) => [e.id, e])), paths = new Map()
  for (const r of res.edges) {
    const s = r.sections?.[0], e = byId.get(r.id)
    if (!s) continue
    const path = finish([s.startPoint, ...(s.bendPoints || []), s.endPoint].map((p) => [p.x, p.y]), rects.get(e.from), rects.get(e.to)), l = r.labels?.[0]
    paths.set(r.id, l ? centreLabel(path, [l.x + l.width / 2, l.y + l.height / 2]) : path)
  }
  return { width: res.width, height: res.height, pos, paths }
}
// Unconnected shapes read best in the order given: a row or a column.
function stack(nodes, right, gap = 40) {
  const pos = new Map(), widest = Math.max(...nodes.map((n) => n.width)), tallest = Math.max(...nodes.map((n) => n.height))
  let at = 0
  for (const n of nodes) { pos.set(n.id, right ? [at + n.width / 2, tallest / 2] : [widest / 2, at + n.height / 2]); at += (right ? n.width : n.height) + gap }
  return { pos, paths: new Map(), width: right ? at - gap : widest, height: right ? tallest : at - gap }
}
const flat = (nodes, edges, right) => (edges.length ? layered(nodes, edges, right) : stack(nodes, right))

// A long line gets tiny. Break it into rows, like text: cut where few arrows pass, and
// where the rows come out about as wide as each other.
function fold(l, nodes, edges, view, rows) {
  const box = new Map(nodes.map((n) => [n.id, rect(n, l.pos.get(n.id))])), cols = []
  for (const r of [...box.values()].sort((a, b) => a.x1 - b.x1)) { const c = cols.at(-1); if (c && r.x1 < c.x2 - 10) { c.ids.push(r.id); c.x2 = Math.max(c.x2, r.x2) } else cols.push({ x1: r.x1, x2: r.x2, ids: [r.id] }) }
  if (cols.length < rows * 2) return null
  const col = new Map(cols.flatMap((c, i) => c.ids.map((id) => [id, i]))), passing = (k) => edges.filter((e) => (col.get(e.from) < k) !== (col.get(e.to) < k)).length
  let best = null
  const attempt = (cuts) => {
    const edge = [0, ...cuts, cols.length], wide = Math.max(...edge.slice(1).map((k, i) => cols[k - 1].x2 - cols[edge[i]].x1)), cost = wide + cuts.reduce((n, k) => n + (passing(k) - 1) * 260, 0)
    if (!best || cost < best.cost) best = { cost, edge }
  }
  for (let i = 1; i < cols.length; i++) { if (rows === 2) attempt([i]); else for (let j = i + 1; j < cols.length; j++) attempt([i, j]) }
  const pos = new Map(), paths = new Map(), row = (id) => best.edge.findIndex((k) => col.get(id) < k)
  let y = 0
  for (let n = 1; n < best.edge.length; n++) {
    const ids = new Set(cols.slice(best.edge[n - 1], best.edge[n]).flatMap((c) => c.ids)), mine = edges.filter((e) => ids.has(e.from) && ids.has(e.to) && l.paths.has(e.id))
    const pts = [...[...ids].flatMap((id) => { const b = box.get(id); return [[b.x1, b.y1], [b.x2, b.y2]] }), ...mine.flatMap((e) => l.paths.get(e.id))], x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]))
    for (const id of ids) { const [x, v] = l.pos.get(id); pos.set(id, [x - x0, v - y0 + y]) }
    for (const e of mine) paths.set(e.id, l.paths.get(e.id).map(([x, v]) => [x - x0, v - y0 + y]))
    y += Math.max(...pts.map((p) => p[1])) - y0 + 84
  }
  const rest = edges.filter((e) => row(e.from) !== row(e.to))
  for (const [id, p] of route(nodes.map((n) => rect(n, pos.get(n.id))), rest, [...paths.values()], [], true)) paths.set(id, p)
  return { pos, paths }
}
// A chain of questions, each with one way out: the chain runs along in rows and every way out hangs below its question.
function chain(nodes, edges, rows) {
  const byId = new Map(nodes.map((n) => [n.id, n])), out = new Map(nodes.map((n) => [n.id, []])), into = new Map(nodes.map((n) => [n.id, 0]))
  for (const e of edges) { out.get(e.from).push(e); into.set(e.to, into.get(e.to) + 1) }
  const first = nodes.filter((n) => !into.get(n.id))
  if (first.length !== 1 || edges.length !== nodes.length - 1 || [...into.values()].some((n) => n > 1)) return null
  const line = [first[0].id], hang = new Map()
  for (;;) {
    const next = out.get(line.at(-1)), on = next.filter((e) => out.get(e.to).length), ends = next.filter((e) => !out.get(e.to).length)
    if (next.length > 2 || on.length > 1) return null
    const go = on[0] || (next.length === 1 ? ends[0] : ends[1]), off = next.find((e) => e !== go)
    if (off) hang.set(line.at(-1), off)
    if (!go) break
    line.push(go.to)
  }
  if (hang.size < 2 || line.length < rows * 2) return null
  // Room for the label on the way to the next one.
  const gap = (id) => { const tag = labelBox(edges.find((e) => e.from === id && line.includes(e.to))?.label); return Math.max(64, tag ? tag.w + 60 : 0) }
  const wide = (id) => Math.max(byId.get(id).width, hang.has(id) ? byId.get(hang.get(id).to).width : 0), total = line.reduce((n, id) => n + wide(id) + gap(id), 0)
  const list = [[]]
  let sum = 0
  for (const id of line) { if (list.length < rows && sum > 0 && sum + wide(id) / 2 > (total / rows) * list.length) list.push([]); list.at(-1).push(id); sum += wide(id) + gap(id) }
  const pos = new Map(); let y = 0
  for (const row of list) {
    const tall = Math.max(...row.map((id) => byId.get(id).height)), below = Math.max(0, ...row.map((id) => (hang.has(id) ? byId.get(hang.get(id).to).height : 0)))
    let x = 0
    for (const id of row) {
      const w = wide(id); pos.set(id, [x + w / 2, y + tall / 2])
      if (hang.has(id)) { const leaf = byId.get(hang.get(id).to); pos.set(leaf.id, [x + w / 2, y + tall + 76 + leaf.height / 2]) }
      x += w + gap(id)
    }
    y += tall + (below ? 76 + below : 0) + 72
  }
  const rects = nodes.map((n) => rect(n, pos.get(n.id))), at = new Map(list.flatMap((row, i) => row.flatMap((id) => [[id, i], ...(hang.has(id) ? [[hang.get(id).to, i]] : [])]))), same = edges.filter((e) => at.get(e.from) === at.get(e.to)), turn = edges.filter((e) => !same.includes(e))
  const paths = route(rects, same)
  for (const [id, p] of route(rects, turn, [...paths.values()], [], true)) paths.set(id, p)
  return { pos, paths }
}
// Paths may run left of or above the shapes, so start everything at zero again.
function trim(l, nodes) {
  const pts = [...nodes.flatMap((n) => { const b = rect(n, l.pos.get(n.id)); return [[b.x1, b.y1], [b.x2, b.y2]] }), ...[...l.paths.values()].flat()], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), move = ([x, y]) => [x - x0, y - y0]
  return { width: Math.max(...xs) - x0, height: Math.max(...ys) - y0, pos: new Map([...l.pos].map(([k, p]) => [k, move(p)])), paths: new Map([...l.paths].map(([k, p]) => [k, p.map(move)])) }
}

// Lay out each section by itself, then the sections as if each were one big shape.
// This lets a section flow sideways while the sections stack downwards. Arrows from
// one section to another are then routed around everything.
async function blocks(nodes, edges, sections, inner, outer, rows = 0) {
  const home = new Map(sections.flatMap((s) => s.ids.map((id) => [id, s.id]))), byId = new Map(nodes.map((n) => [n.id, n]))
  const at = (id) => home.get(id) || id, inside = new Map(), isIn = (e) => home.get(e.from) && home.get(e.from) === home.get(e.to)
  for (const s of sections) inside.set(s.id, await flat(s.ids.map((id) => byId.get(id)), edges.filter((e) => isIn(e) && home.get(e.from) === s.id), inner))
  const big = [], seen = new Set()
  for (const n of nodes) {
    const id = at(n.id)
    if (seen.has(id)) continue
    seen.add(id)
    const b = inside.get(id)
    big.push(b ? { id, width: b.width + FRAME_PAD * 2, height: b.height + FRAME_PAD * 2 } : n)
  }
  const cross = edges.filter((e) => !isIn(e)), between = [...new Map(cross.map((e) => [`${at(e.from)} ${at(e.to)}`, { id: `b-${e.id}`, from: at(e.from), to: at(e.to), label: e.label }])).values()]
  const out = between.length ? await layered(big, between, outer) : stack(big, outer, 90)
  const shelf = new Map()
  if (rows) {
    // Too many groups for one line: put them on rows, in the order they follow each other.
    if (big.length <= rows) return null
    const line = [...big].sort((a, b) => out.pos.get(a.id)[0] - out.pos.get(b.id)[0] || out.pos.get(a.id)[1] - out.pos.get(b.id)[1]), wide = (l) => l.reduce((n, b) => n + b.width + 90, -90)
    let best = null
    const split = (from, left, sofar) => {
      if (left === 1) { const all = [...sofar, line.slice(from)], w = Math.max(...all.map(wide)); if (!best || w < best.w) best = { w, all }; return }
      for (let i = from + 1; i <= line.length - left + 1; i++) split(i, left - 1, [...sofar, line.slice(from, i)])
    }
    split(0, rows, [])
    let y = 0
    best.all.forEach((row, i) => { const h = Math.max(...row.map((b) => b.height)); let x = 0; for (const b of row) { out.pos.set(b.id, [x + b.width / 2, y + h / 2]); shelf.set(b.id, i); x += b.width + 90 } y += h + 100 })
    out.width = best.w; out.height = y - 100
  }
  const pos = new Map(), paths = new Map()
  for (const b of big) {
    const [cx, cy] = out.pos.get(b.id), sub = inside.get(b.id)
    if (!sub) { pos.set(b.id, [cx, cy]); continue }
    const move = ([x, y]) => [x + cx - sub.width / 2, y + cy - sub.height / 2]
    for (const [id, p] of sub.pos) pos.set(id, move(p))
    for (const [id, p] of sub.paths) paths.set(id, p.map(move))
  }
  const rects = nodes.map((n) => rect(n, pos.get(n.id))), turn = cross.filter((e) => shelf.get(at(e.from)) !== shelf.get(at(e.to)))
  for (const [list, rowed] of [[cross.filter((e) => !turn.includes(e)), false], [turn, true]]) if (list.length) for (const [id, p] of route(rects, list, [...paths.values()], [], rowed)) paths.set(id, p)
  return { pos, paths, width: out.width, height: out.height }
}

export const FITS = { w: 1250, h: 560 } // a typical window without its toolbars
// Try several arrangements and keep the clearest one, not simply the first.
export async function layout(nodes, edges, direction, sections = [], view = FITS) {
  const right = direction !== 'down'
  let across
  const ways = sections.length
    ? [...[2, 3].map((n) => [() => blocks(nodes, edges, sections, true, true, n), 1.08]), ...[[right, right], [!right, right], [right, !right], [!right, !right]].map(([i, o]) => [() => blocks(nodes, edges, sections, i, o), o === right ? 1.1 : 1]), [() => layered(nodes, edges, right, sections), 1.1], [() => layered(nodes, edges, !right, sections), 1]]
    : [[() => flat(nodes, edges, right), 1.15], [() => flat(nodes, edges, !right), 1], ...(edges.length ? [2, 3].map((n) => [async () => fold(await (across ||= flat(nodes, edges, true)), nodes, edges, view, n), 1.05 - n * 0.03]) : []), ...(edges.length ? [1, 2, 3].map((n) => [async () => chain(nodes, edges, n), 1.08]) : [])]
  let best = null
  for (const [make, liking] of ways) {
    let l
    try { l = await make() } catch { continue }
    if (!l) continue
    if (!sections.length) l = trim(l, nodes)
    const rects = nodes.map((n) => rect(n, l.pos.get(n.id)))
    let faults = inspect(rects, edges, l.paths)
    // Still a crossing, or arrows on top of each other: draw the arrows again in another order and keep whichever comes out cleanest.
    if (faults.crossings + faults.onTop + faults.hiddenLabels) for (const order of [(a) => a, (a) => a.reverse(), (a) => a.sort((p, q) => l.pos.get(p.to)[1] - l.pos.get(q.to)[1])]) {
      const paths = route(rects, order([...edges]), [], [], 'asked'), f = inspect(rects, edges, paths), bad = (x) => x.crossings * 3 + x.throughShapes * 6 + x.onTop * 2 + x.hiddenLabels * 2
      if (bad(f) < bad(faults)) { l = { ...l, paths }; faults = f }
    }
    const zoom = Math.min(1, view.w / l.width, view.h / l.height)
    // Below about 70% the words get hard to read, so that counts double.
    const score = zoom * Math.min(1, zoom / 0.72) * liking * 0.72 ** faults.crossings * 0.6 ** (faults.throughShapes + faults.overlaps) * 0.85 ** (faults.onTop + faults.hiddenLabels)
    if (!best || score > best.score) best = { ...l, faults, zoom, score }
  }
  if (!best) throw new Error('The diagram could not be laid out')
  return best
}
