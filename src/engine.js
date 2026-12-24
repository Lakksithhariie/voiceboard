// Turns meaning ("add a box after auth") into Excalidraw elements. Pure functions
// over element arrays, so they work on the open board and on background ones.
import { convertToExcalidrawElements } from '@excalidraw/excalidraw'
import { FITS, FRAME_PAD, inspect, layout, route } from './layout.js'
import { iconFile, iconFor, known } from './icons.js'
import { GAP, LINK, clash, gather, holds, makeRoom, nearest, union } from './space.js'

const INK = '#1e1e1e'
export const PALETTE = {
  none: ['transparent', INK], red: ['#ffc9c9', '#e03131'], orange: ['#ffd8a8', '#e8590c'], yellow: ['#ffec99', '#f08c00'],
  green: ['#b2f2bb', '#2f9e44'], blue: ['#a5d8ff', '#1971c2'], purple: ['#d0bfff', '#6741d9'], gray: ['#e9ecef', '#495057'],
}
const colorName = (el) => Object.keys(PALETTE).find((k) => k !== 'none' && (PALETTE[k][0] === el.backgroundColor || PALETTE[k][1] === el.strokeColor)) || 'none'
const SHAPES = new Set(['rectangle', 'ellipse', 'diamond'])
const isShape = (e) => SHAPES.has(e.type)
const isArrow = (e) => e.type === 'arrow'
const isFrame = (e) => e.type === 'frame' || e.type === 'magicframe'
const live = (els) => els.filter((e) => !e.isDeleted)

export const bump = (el, patch) => ({ ...el, ...patch, version: el.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() })

// ---- a small working copy with the lookups every operation needs
class Doc {
  constructor(els, pins) { this.map = new Map(els.map((e) => [e.id, e])); this.was = new Map(this.map); this.touched = new Set(); this.given = new Set(); this.pins = pins || new Set() }
  get(id) { const e = this.map.get(id); return e && !e.isDeleted ? e : undefined }
  put(...els) { for (const e of els) { this.map.set(e.id, e); this.touched.add(e.id) } }
  patch(id, p) { const e = this.map.get(id); if (e) this.put(bump(e, p)) }
  live() { return live([...this.map.values()]) }
  shapes() { return this.live().filter(isShape) }
  arrows() { return this.live().filter(isArrow) }
  frames() { return this.live().filter(isFrame) }
  inside(id) { return this.live().filter((e) => e.frameId === id) }
  textOf(el) { const t = el.boundElements?.find((b) => b.type === 'text'); return t && this.get(t.id) }
  label(el) { return isFrame(el) ? el.name || 'Frame' : el.type === 'text' ? el.originalText || el.text : (this.textOf(el)?.originalText || this.textOf(el)?.text || '') }
  arrowsAt(id) { return this.arrows().filter((a) => a.startBinding?.elementId === id || a.endBinding?.elementId === id) }
  freeId(want) {
    const base = String(want || 'item').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40) || 'item'
    let id = base
    for (let n = 2; this.map.has(id) || this.given.has(id); n++) id = `${base}-${n}`
    this.given.add(id) // two long names can shorten to the same one before either is drawn
    return id
  }
  all() { return [...this.map.values()] }
}

// ---- building elements
const CODE = { bg: '#1e293b', ink: '#e2e8f0' }
function buildNode({ id, label, shape = 'rectangle', color, size, cx = 0, cy = 0 }) {
  const note = shape === 'note', code = shape === 'code', big = size === 'large' && !note && !code
  const type = SHAPES.has(shape) ? shape : 'rectangle'
  const [bg, stroke] = code ? [CODE.bg, CODE.bg] : PALETTE[color] || PALETTE[note ? 'yellow' : 'none']
  // Models sometimes send a line break as the two characters \\ and n.
  const text = String(label || '').replace(/\\n/g, '\n').replace(/^\n+|\s+$/g, '') || ' '
  const lines = text.split('\n'), longest = Math.max(...lines.map((l) => l.length))
  const fontSize = code ? 16 : note ? 18 : big ? 28 : lines.length > 1 ? 18 : 20
  let width = code ? Math.min(560, longest * 9.7 + 36) : note ? (text.length < 60 ? 170 : text.length < 140 ? 220 : 280) : big ? Math.min(340, Math.max(200, longest * 15 + 60)) : Math.min(lines.length > 1 ? 270 : 230, Math.max(130, longest * (fontSize / 20) * 11 + 44))
  let height = code ? lines.length * 20 + 32 : note ? 110 : big ? Math.max(104, lines.length * 36 + 44) : Math.max(68, lines.length * 24 + 32)
  if (type === 'diamond') { width = Math.round(width * 1.45); height = Math.max(116, height * 1.5) }
  if (type === 'ellipse') { width = Math.round(width * 1.2); height = Math.max(84, height * 1.25) }
  const els = convertToExcalidrawElements([{
    type, id, x: 0, y: 0, width, height, backgroundColor: bg, strokeColor: stroke, fillStyle: 'solid', roughness: code ? 0 : 1, strokeWidth: big ? 4 : 2,
    roundness: type === 'ellipse' || note || code ? null : { type: type === 'diamond' ? 2 : 3 },
    customData: note || code ? { kind: shape } : big ? { size } : undefined,
    label: { text, fontSize, strokeColor: code ? CODE.ink : INK, ...(code ? { fontFamily: 3, textAlign: 'left' } : {}) },
  }], { regenerateIds: false })
  const box = els.find((e) => e.id === id)
  if (code) {
    // The code font may still be loading, so do not trust the browser's measurement.
    const t = els.find((e) => e.containerId === id)
    Object.assign(box, { width, height })
    Object.assign(t, { text, originalText: text, width: longest * 9.5, height: lines.length * 19.2, x: box.x + 18, y: box.y + (height - lines.length * 19.2) / 2 })
  }
  const dx = cx - (box.x + box.width / 2), dy = cy - (box.y + box.height / 2)
  return els.map((e) => ({ ...e, x: e.x + dx, y: e.y + dy }))
}

function buildText({ id, text, x, y, fontSize = 28 }) {
  return convertToExcalidrawElements([{ type: 'text', id, text: String(text), x, y, fontSize, strokeColor: INK }], { regenerateIds: false })
}

const center = (e) => [e.x + e.width / 2, e.y + e.height / 2]
// Where the line from the shape's centre towards p leaves the shape.
export function borderPoint(el, p, gap = 6) {
  const [cx, cy] = center(el)
  const dx = p[0] - cx, dy = p[1] - cy
  const len = Math.hypot(dx, dy) || 1
  const a = el.width / 2, b = el.height / 2
  let t
  if (el.type === 'ellipse') t = 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2)
  else if (el.type === 'diamond') t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b)
  else t = Math.min(dx ? a / Math.abs(dx) : Infinity, dy ? b / Math.abs(dy) : Infinity)
  if (!Number.isFinite(t)) t = 0
  t += gap / len
  return [cx + dx * t, cy + dy * t]
}

// path: right-angled points from the layout or the router. Without one, a straight line.
function putArrow(doc, { id, from, to, label, path, style = {} }) {
  const a = doc.get(from), b = doc.get(to)
  if (!a || !b || from === to) return null
  const elbowed = path?.length > 1
  path = elbowed ? path : [borderPoint(a, center(b)), borderPoint(b, center(a))]
  const [x, y] = path[0]
  const points = path.map((p) => [p[0] - x, p[1] - y])
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1])
  const old = doc.map.get(id)
  const oldText = old && doc.textOf(old)
  const els = convertToExcalidrawElements([{
    type: 'arrow', id, x, y, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), points,
    strokeColor: INK, strokeWidth: 2, roughness: 1, roundness: elbowed ? null : { type: 2 }, endArrowhead: 'arrow', ...style,
    ...(label ? { label: { text: String(label), fontSize: 16, ...(oldText ? { id: oldText.id } : {}) } } : {}),
  }], { regenerateIds: false })
  const arrow = els.find((e) => e.id === id)
  const bind = (el, p) => ({ elementId: el.id, focus: 0, gap: 6, ...(elbowed ? { fixedPoint: [(p[0] - el.x) / el.width, (p[1] - el.y) / el.height] } : {}) })
  Object.assign(arrow, { points, x, y, startBinding: bind(a, path[0]), endBinding: bind(b, path.at(-1)) }, elbowed ? { elbowed: true, roundness: null, fixedSegments: null, startIsSpecial: null, endIsSpecial: null } : { elbowed: false })
  const text = els.find((e) => e.containerId === id)
  if (text) { const n = points.length, m = n % 2 ? points[(n - 1) / 2] : [0, 1].map((k) => (points[n / 2 - 1][k] + points[n / 2][k]) / 2); Object.assign(text, { x: x + m[0] - text.width / 2, y: y + m[1] - text.height / 2 }) }
  if (oldText && !label) doc.patch(oldText.id, { isDeleted: true })
  for (const e of els) { const prev = doc.map.get(e.id); doc.put(prev ? { ...e, version: prev.version + 1, frameId: prev.frameId, groupIds: prev.groupIds } : e) }
  for (const n of [from, to]) {
    const el = doc.get(n)
    if (!el.boundElements?.some((x) => x.id === id)) doc.patch(n, { boundElements: [...(el.boundElements || []), { id, type: 'arrow' }] })
  }
  return id
}

const rectOf = (e) => ({ id: e.id, type: e.type, x1: e.x, y1: e.y, x2: e.x + e.width, y2: e.y + e.height })
// The frame with this id and every frame around it, smallest first.
const above = (doc, id) => { const out = []; for (let f = id && doc.get(id); f && !out.includes(f.id); f = doc.get(frameAround(doc.frames(), f))) out.push(f.id); return out }
const pathOf = (a) => a.points.map((p) => [a.x + p[0], a.y + p[1]])
const solid = (doc) => doc.live().filter((e) => !isArrow(e) && !isFrame(e) && !e.containerId && e.type !== 'line' && e.type !== 'freedraw' && !e.customData?.icon)
// Find a way for these arrows around the shapes and arrows that are already there.
function routed(doc, edges) {
  if (!edges.length) return new Map()
  const ends = edges.flatMap((e) => [doc.get(e.from), doc.get(e.to)]), b = bounds(ends), mine = new Set(edges.map((e) => e.id)), pad = 500
  const close = (e) => { const q = bounds([e]); return q.x < b.x + b.w + pad && q.x + q.w > b.x - pad && q.y < b.y + b.h + pad && q.y + q.h > b.y - pad }
  const others = doc.arrows().filter((a) => !mine.has(a.id) && close(a))
  const boxes = [...new Map([...solid(doc).filter(close), ...ends].map((e) => [e.id, rectOf(e)])).values()]
  const homes = new Set(ends.flatMap((e) => above(doc, e.frameId))), foreign = doc.frames().filter((f) => !homes.has(f.id) && close(f) && !ends.some((e) => holds(rectOf(f), rectOf(e)))).map(rectOf)
  const way = (extra) => route([...boxes, ...extra], edges, others.filter((a) => a.elbowed).map(pathOf), others.map((a) => doc.textOf(a)).filter(Boolean).map(rectOf))
  if (!foreign.length) return way([])
  // Round other frames when there is a way round, straight through when there is not.
  const kept = boxes.filter((b) => !foreign.some((f) => holds(f, b))), round = route([...kept, ...foreign], edges, others.filter((a) => a.elbowed).map(pathOf), others.map((a) => doc.textOf(a)).filter(Boolean).map(rectOf))
  return inspect([...kept, ...foreign], edges, round).throughShapes ? way([]) : round
}

const styleOf = (a) => ({ strokeColor: a.strokeColor, strokeWidth: a.strokeWidth, strokeStyle: a.strokeStyle, opacity: a.opacity, startArrowhead: a.startArrowhead, endArrowhead: a.endArrowhead })
const asEdge = (doc, a, label = doc.label(a)) => ({ id: a.id, from: a.startBinding?.elementId, to: a.endBinding?.elementId, label })
// Arrows you drew straight or curved stay that way. Right-angled ones are routed again.
function reroute(doc, arrows, paths) {
  const list = arrows.filter((a) => doc.get(a.startBinding?.elementId) && doc.get(a.endBinding?.elementId) && a.customData?.kind !== 'branch')
  paths ||= routed(doc, list.filter((a) => a.elbowed).map((a) => asEdge(doc, a)))
  for (const a of list) putArrow(doc, { ...asEdge(doc, a), path: paths.get(a.id), style: styleOf(a) })
  for (const a of arrows) if (a.customData?.kind === 'branch') branch(doc, a.id, a.startBinding.elementId, a.endBinding.elementId, a.strokeColor)
}

// ---- things that ride along with a shape: its icon, or the field list under a table's
// name. They share its group, so dragging one by hand takes all of it too.
const riders = (doc, el) => (el && !el.customData?.rides && el.groupIds?.length ? doc.live().filter((e) => e.customData?.rides && !e.containerId && e.groupIds?.[0] === el.groupIds[0]) : [])
const hostOf = (doc, id) => { const e = doc.get(id); return (e?.customData?.rides && doc.live().find((x) => !x.customData?.rides && !x.containerId && x.groupIds?.[0] === e.groupIds?.[0])?.id) || id }
const hosts = (doc, ids) => [...new Set(ids.map((id) => hostOf(doc, id)))]
// The shape with everything that rides along, as one box.
const unit = (doc, id) => { const b = bounds([doc.get(id), ...riders(doc, doc.get(id))]); return { id, type: riders(doc, doc.get(id)).some((e) => e.type !== 'image') ? 'rectangle' : doc.get(id).type, x: b.x, y: b.y, width: b.w, height: b.h } }
const moveUnit = (doc, id, cx, cy) => { const [ox, oy] = center(doc.get(id)), [ux, uy] = center(unit(doc, id)); moveTo(doc, id, ox + cx - ux, oy + cy - uy) }
// Which part of it an arrow ending here touches.
const piece = (doc, id, p) => { const off = (e) => Math.hypot(Math.max(e.x - p[0], p[0] - e.x - e.width, 0), Math.max(e.y - p[1], p[1] - e.y - e.height, 0)); return [doc.get(id), ...riders(doc, doc.get(id)).filter(isShape)].sort((a, b) => off(a) - off(b))[0].id }

const ICON = { size: 26, room: 48, nudge: 12 }
const iconOf = (doc, el) => riders(doc, el).find((e) => e.customData.icon)
const iconable = (el) => (el.type === 'rectangle' || el.type === 'ellipse') && !el.customData?.kind && !el.customData?.part && !el.customData?.rides
// Puts the fitting icon left of the words and makes the shape that much wider.
function dress(doc, id, usual) {
  const el = doc.get(id), t = el && doc.textOf(el), name = t && iconable(el) && !riders(doc, el).length && (iconFor(doc.label(el)) || usual)
  if (!name || !known(name)) return false
  const group = `with-${id}`, size = el.customData?.size ? 34 : ICON.size, x = t.x + ICON.nudge, key = `${id}-icon`, old = doc.map.get(key), ink = colorName(el) === 'none' ? INK : PALETTE[colorName(el)][1]
  const groupIds = [group, ...(el.groupIds || [])]
  doc.patch(id, { x: el.x - ICON.room / 2, width: el.width + ICON.room, groupIds }); doc.patch(t.id, { x, groupIds })
  const [base] = convertToExcalidrawElements([{ type: 'rectangle', id: key, x: x - 10 - size, y: el.y + (el.height - size) / 2, width: size, height: size }], { regenerateIds: false })
  doc.put({ ...base, version: (old?.version || 0) + 1, type: 'image', fileId: iconFile(name, ink), status: 'saved', scale: [1, 1], crop: null, strokeColor: 'transparent', backgroundColor: 'transparent', roundness: null, groupIds, frameId: el.frameId || null, customData: { kind: 'mark', rides: true, icon: name } })
  return true
}
function undress(doc, id) {
  const el = doc.get(id), icon = el && iconOf(doc, el), t = el && doc.textOf(el)
  if (!icon) return null
  const groupIds = el.groupIds.slice(1)
  doc.patch(icon.id, { isDeleted: true }); doc.patch(id, { x: el.x + ICON.room / 2, width: el.width - ICON.room, groupIds }); if (t) doc.patch(t.id, { x: t.x - ICON.nudge, groupIds })
  return icon.customData.icon
}

// A corner of a two by two is a place things can be put into.
const plain = (s) => String(s || '').replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
const isArea = (doc, id) => !!(id && doc.get(id)?.customData?.area)
function putInArea(doc, id, areaId, fresh) {
  const a = doc.get(areaId), part = a.customData.part, [cx, cy] = center(a), at = { x1: a.x + 10, y1: a.y + 42, x2: a.x + a.width - 10, y2: a.y + a.height - 10 }
  if (part) doc.patch(id, { customData: { ...doc.get(id).customData, part } })
  // A new item gets the size and colour the others have.
  const like = fresh && doc.shapes().find((e) => e.id !== id && e.customData?.part === part && e.customData?.kind !== 'mark' && e.y > a.y - a.height * 2)
  if (like) { const old = doc.get(id), named = colorName(old) !== 'none', [box, text] = textBox({ id, text: doc.label(old), width: Math.min(200, Math.max(96, doc.label(old).length * 9 + 30)), minHeight: 42, fill: named ? old.backgroundColor : like.backgroundColor, stroke: named ? old.strokeColor : like.strokeColor, round: true }), gone = doc.textOf(old); if (gone) doc.map.delete(gone.id); doc.put(...sit(box, text, a.x, a.y, box.height)); doc.patch(id, { customData: { part } }) }
  moveUnit(doc, id, cx, cy + 16)
  const mine = new Set([id, ...riders(doc, doc.get(id)).map((e) => e.id)]), others = doc.live().filter((e) => (isShape(e) || (e.type === 'text' && !e.containerId)) && !mine.has(e.id) && e.customData?.kind !== 'mark').map(rectOf), r = rectOf(unit(doc, id))
  const step = nearest(r, others, { gap: 8, blocked: (s) => !holds(at, s) }) || nearest(r, others, { gap: 8 })
  if (step) moveUnit(doc, id, cx + step[0], cy + 16 + step[1])
}

function moveTo(doc, id, cx, cy) {
  const el = doc.get(id)
  const [ox, oy] = center(el)
  const dx = cx - ox, dy = cy - oy
  doc.patch(id, { x: el.x + dx, y: el.y + dy })
  const t = doc.textOf(el)
  if (t) doc.patch(t.id, { x: t.x + dx, y: t.y + dy })
  for (const r of riders(doc, el)) for (const e of [r, doc.textOf(r)]) if (e) doc.patch(e.id, { x: e.x + dx, y: e.y + dy })
  if (isFrame(el)) {
    const inner = new Room(doc).home
    for (const e of doc.inside(id)) doc.patch(e.id, { x: e.x + dx, y: e.y + dy })
    for (const [f, up] of inner) if (up === id) { const c = center(doc.get(f)); moveTo(doc, f, c[0] + dx, c[1] + dy) }
  }
}

// ---- frames. Excalidraw hides whatever sticks out of a frame, so membership has
// to follow the shapes: moved out means released, moved in means adopted.
const setFrame = (doc, el, frameId) => {
  for (const x of [el, ...riders(doc, el)].flatMap((e) => [e, doc.textOf(e)])) if (x && (x.frameId || null) !== frameId) doc.patch(x.id, { frameId })
}
const makeFrame = (doc, id, name, els, x = 0, y = 0) => {
  const [base] = convertToExcalidrawElements([{ type: 'rectangle', id, x, y, width: 640, height: 400 }], { regenerateIds: false })
  doc.put({ ...base, type: 'frame', name: name ? String(name).slice(0, 80) : null, strokeColor: '#bbb', backgroundColor: 'transparent', fillStyle: 'solid', roughness: 0, roundness: null, boundElements: [] })
  for (const e of els) setFrame(doc, e, id)
  if (els.length) wrapFrame(doc, doc.get(id), els, true)
}
const wrapFrame = (doc, frame, els, exact) => {
  const b = bounds(exact ? els : [...els, frame])
  const f = doc.get(frame.id)
  const want = exact ? { x: b.x - FRAME_PAD, y: b.y - FRAME_PAD, width: b.w + FRAME_PAD * 2, height: b.h + FRAME_PAD * 2 } : { x: b.x, y: b.y, width: b.w, height: b.h }
  if (['x', 'y', 'width', 'height'].some((k) => Math.abs(f[k] - want[k]) > 0.5)) doc.patch(f.id, want)
}
function syncFrames(doc, ids) {
  const frames = doc.frames()
  if (!frames.length) return
  for (const id of ids) {
    const el = doc.get(id)
    if (!el || isFrame(el) || isArrow(el) || el.containerId) continue
    const [cx, cy] = center(el)
    const f = frames.filter((q) => cx > q.x && cx < q.x + q.width && cy > q.y && cy < q.y + q.height).sort((p, q) => p.width * p.height - q.width * q.height)[0]
    setFrame(doc, el, f?.id || null)
    if (f && (el.x < f.x || el.y < f.y || el.x + el.width > f.x + f.width || el.y + el.height > f.y + f.height)) wrapFrame(doc, f, [{ x: el.x - 16, y: el.y - 16, width: el.width + 32, height: el.height + 32 }])
  }
  arrowFrames(doc)
}
const arrowFrames = (doc) => {
  for (const a of doc.arrows()) {
    const p = doc.get(a.startBinding?.elementId)?.frameId, q = doc.get(a.endBinding?.elementId)?.frameId
    if (a.startBinding && a.endBinding) setFrame(doc, a, p && p === q ? p : null)
  }
}
// After a new layout, each frame closes around what it holds.
const refitFrames = (doc) => { for (const f of doc.frames()) { const els = doc.inside(f.id).filter((e) => !e.containerId); if (els.length) wrapFrame(doc, f, els, true) } }
// A shape grew or shrank a little where it stands: its arrows keep their way and only
// their ends move along. Those that cannot are drawn again.
function followEdges(doc, was) {
  const again = [], done = new Set()
  for (const id of was.keys()) for (const a of doc.arrowsAt(id)) {
    if (done.has(a.id)) continue
    done.add(a.id)
    const pts = a.elbowed ? pathOf(a) : [], from = a.startBinding?.elementId, to = a.endBinding?.elementId
    if (pts.length < 2 || !doc.get(from) || !doc.get(to)) { again.push(a); continue }
    const shift = (end, next, host) => { const o = was.get(host), n = doc.get(host); if (!o) return 0; return Math.abs(end[1] - next[1]) > 1 ? 0 : end[0] < o.x + o.width / 2 ? n.x - o.x : n.x + n.width - o.x - o.width }
    const p = pts.map((q) => [...q]), a1 = shift(p[0], p[1], from), b1 = shift(p.at(-1), p.at(-2), to), dir = (l) => [Math.sign(l[1][0] - l[0][0]), Math.sign(l.at(-1)[0] - l.at(-2)[0])].join(), before = dir(p)
    p[0][0] += a1; p.at(-1)[0] += b1
    const room = Math.min(Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), Math.hypot(p.at(-1)[0] - p.at(-2)[0], p.at(-1)[1] - p.at(-2)[1]))
    if (dir(p) !== before || room < 14 || (p.length === 2 && doc.label(a) && Math.abs(p[1][0] - p[0][0]) < arrowRoom(doc.label(a)) - 20)) again.push(a)
    else putArrow(doc, { ...asEdge(doc, a), path: p, style: styleOf(a) })
  }
  if (again.length) reroute(doc, again.map((a) => doc.get(a.id)))
}
const rerouteAround = (doc, ids) => {
  const seen = new Set()
  for (const id of ids) for (const a of doc.arrowsAt(id)) seen.add(a.id)
  reroute(doc, [...seen].map((id) => doc.get(id)))
}

// ---- geometry
export function bounds(els) {
  if (!els.length) return null
  // An arrow's x,y is its start point, and its path can run left of or above that.
  els = els.map((e) => { if (!e.points) return e; const xs = e.points.map((p) => p[0]), ys = e.points.map((p) => p[1]); return { x: e.x + Math.min(...xs), y: e.y + Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) } })
  const x1 = Math.min(...els.map((e) => e.x)), y1 = Math.min(...els.map((e) => e.y))
  const x2 = Math.max(...els.map((e) => e.x + e.width)), y2 = Math.max(...els.map((e) => e.y + e.height))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}
// Top-left corner of free space beside everything already on the board.
function freeSpot(doc, except = new Set()) {
  const b = bounds(doc.live().filter((e) => !except.has(e.id)))
  if (!b) return [0, 0]
  return b.w > b.h * 1.6 ? [b.x, b.y + b.h + 140] : [b.x + b.w + 160, b.y]
}
// Does an arrow run through this box? Sampling along each segment is plenty here.
const crossed = (a, x1, y1, x2, y2) => a.points.slice(1).some((q, i) => {
  const p = a.points[i]
  for (let t = 0; t <= 1; t += 0.05) { const x = a.x + p[0] + (q[0] - p[0]) * t, y = a.y + p[1] + (q[1] - p[1]) * t; if (x > x1 && x < x2 && y > y1 && y < y2) return true }
  return false
})
const hits = (doc, cx, cy, w, h, pad = 26, skip) => doc.live().some((e) => isArrow(e) ? crossed(e, cx - w / 2 - 12, cy - h / 2 - 12, cx + w / 2 + 12, cy + h / 2 + 12) : !e.containerId && !isFrame(e) && e.id !== skip && cx - w / 2 - pad < e.x + e.width && cx + w / 2 + pad > e.x && cy - h / 2 - pad < e.y + e.height && cy + h / 2 + pad > e.y)

// ---- making room. Runs after every change, whatever made it, so nothing the agent
// does can end up on top of something else. Frames nest, so this works from the inside
// out: shapes make room in their frame, the frame grows, and then its neighbours do.
const TITLE = 34 // a frame's name sits on top of it
const EDGE_PAD = 24
const area = (e) => e.width * e.height
function frameAround(frames, f) {
  const [cx, cy] = center(f), over = (g) => Math.min(g.x + g.width, f.x + f.width) - Math.max(g.x, f.x) > f.width * 0.6 && Math.min(g.y + g.height, f.y + f.height) - Math.max(g.y, f.y) > f.height * 0.6
  return frames.filter((g) => g.id !== f.id && area(g) > area(f) * 1.05 && cx > g.x && cx < g.x + g.width && cy > g.y && cy < g.y + g.height && over(g)).sort((a, b) => area(a) - area(b))[0]?.id || null
}
// Your own shapes have the random ids Excalidraw gives them. The agent's are words.
export const byHand = (id) => /^(?=.*[A-Z])[\w-]{21}$/.test(id)
const boxOf = (e) => {
  if (e.points) { const b = bounds([e]); return { id: e.id, x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h } }
  const s = Math.abs(Math.sin(e.angle || 0)), c = Math.abs(Math.cos(e.angle || 0)), [cx, cy] = center(e), w = e.width * c + e.height * s, h = e.width * s + e.height * c
  return { id: e.id, x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 }
}
const frameBox = (f) => ({ ...rectOf(f), y1: f.y - TITLE })
const keyOf = (e) => e.customData?.part || e.groupIds?.at(-1) || null
const pinned = (doc, e) => !!e.locked || doc.pins.has(e.id) || (byHand(e.id) && !e.customData?.mine && doc.was.has(e.id))
const differs = (a, b) => !b || b.isDeleted || ['x', 'y', 'width', 'height'].some((k) => Math.abs(a[k] - b[k]) > 0.5) || (a.angle || 0) !== (b.angle || 0)
const touching = (a, b) => { const gx = Math.max(a.x1 - b.x2, b.x1 - a.x2), gy = Math.max(a.y1 - b.y2, b.y1 - a.y2); return (Math.abs(gx) <= 2 && gy < -2) || (Math.abs(gy) <= 2 && gx < -2) }

class Room {
  constructor(doc) {
    this.doc = doc
    const frames = doc.frames(), before = [...doc.was.values()].filter((e) => isFrame(e) && !e.isDeleted), fresh = frames.filter((f) => !before.some((b) => b.id === f.id))
    // Which frame sits in which is read from before the change: growing must not alter it.
    this.home = new Map(frames.map((f) => { const old = doc.was.get(f.id); return [f.id, old && !old.isDeleted ? frameAround([...before, ...fresh], old) : frameAround(frames, f)] }))
    for (const [id, up] of this.home) if (up && !doc.get(up)) this.home.set(id, null)
    this.depth = (id) => { let n = 0; for (let f = id; f && n < 20; f = this.home.get(f)) n++; return n }
  }
  // What stands in one frame (or on the open board, for null), as boxes that move as one.
  bodies(frameId) {
    const { doc } = this, items = []
    for (const e of doc.live()) {
      if (e.containerId || isFrame(e) || (isArrow(e) && (e.startBinding || e.endBinding || !keyOf(e))) || ((e.frameId && doc.get(e.frameId) ? e.frameId : null) !== frameId)) continue
      const old = doc.was.get(e.id), had = old && !old.isDeleted
      items.push({ ...boxOf(e), el: e, key: keyOf(e), old: had ? boxOf(old) : null, changed: differs(e, old) })
    }
    const groups = gather(items, (a, b) => {
      if (a.old && b.old && touching(a.old, b.old)) return true
      if (a.changed || b.changed || !a.old || !b.old) return !!(a.old && b.old && (holds(a.old, b.old) || holds(b.old, a.old)))
      return holds(a, b) || holds(b, a)
    })
    const out = groups.map((g) => ({ id: g[0].id, ids: g.map((x) => x.id), ...union(g), was: g.every((x) => x.old) ? union(g.map((x) => x.old)) : null, pin: g.some((x) => pinned(doc, x.el)), changed: g.some((x) => x.changed) }))
    for (const f of doc.frames()) if (this.home.get(f.id) === frameId) { const old = doc.was.get(f.id), had = old && !old.isDeleted; out.push({ ...frameBox(f), ids: [f.id], frame: true, was: had ? frameBox(old) : null, pin: pinned(doc, f), changed: differs(f, old) }) }
    return out
  }
  // Everything that travels with a body.
  cargo(id) {
    const { doc } = this, out = [id], el = doc.get(id)
    if (!isFrame(el)) return out
    for (const e of doc.inside(id)) if (!e.containerId && !(isArrow(e) && (e.startBinding || e.endBinding))) out.push(e.id)
    for (const [f, up] of this.home) if (up === id) out.push(...this.cargo(f))
    return out
  }
  shift(ids, [dx, dy], moved) {
    const { doc } = this
    for (const id of ids) {
      const el = doc.get(id), t = el && doc.textOf(el)
      if (!el) continue
      doc.patch(id, { x: el.x + dx, y: el.y + dy })
      if (t) doc.patch(t.id, { x: t.x + dx, y: t.y + dy })
      const m = moved.get(id) || [0, 0]; moved.set(id, [m[0] + dx, m[1] + dy])
    }
  }
}

const longest = (words) => Math.max(0, ...String(words || '').split('\n').map((l) => l.length))
const arrowRoom = (words) => Math.max(LINK, longest(words) ? longest(words) * 9 + 50 : 0)
const lineBoxes = (doc, level) => doc.arrows().filter((a) => a.frameId === level && a.startBinding && a.endBinding).flatMap((a) => [a, doc.textOf(a)]).filter(Boolean).map((e) => { const b = boxOf(e); return { ...b, x1: b.x1 + 12, y1: b.y1 + 12, x2: b.x2 - 12, y2: b.y2 - 12 } })

// Shapes joined by an arrow belong to the same row or column when room is made.
const linker = (room, bodies) => {
  const { doc } = room
  const at = new Map(bodies.flatMap((b) => b.ids.map((id) => [id, b.id]))), pairs = new Map()
  const find = (id) => { for (let e = doc.get(id), n = 0; e && n < 20; e = doc.get(isFrame(e) ? room.home.get(e.id) : e.frameId), n++) if (at.has(e.id)) return at.get(e.id) }
  for (const [from, to, words] of [...doc.arrows().map((a) => [a.startBinding?.elementId, a.endBinding?.elementId, doc.label(a)]), ...(doc.soon || []).map((e) => [e.from, e.to, tag(e.label)])]) { const p = find(from), q = find(to); if (p && q && p !== q) { const need = arrowRoom(words); for (const k of [`${p} ${q}`, `${q} ${p}`]) pairs.set(k, Math.max(need, pairs.get(k) || 0)) } }
  return (a, b) => pairs.get(`${a} ${b}`) || 0
}

// force: ids to treat as changed even though they stand where they stood.
function settle(doc, force = new Set()) {
  const room = new Room(doc), moved = new Map(), levels = [...doc.frames().map((f) => f.id), null].sort((a, b) => room.depth(b) - room.depth(a))
  const grew = new Set()
  const pass = (lines) => { for (const level of levels) {
    const bodies = room.bodies(level), hot = bodies.filter((b) => b.changed || grew.has(b.id) || b.ids.some((id) => force.has(id))), index = new Map(bodies.map((b) => [b.id, b]))
    if (hot.length) {
      const { moves } = makeRoom(bodies, hot.map((b) => b.id), linker(room, bodies))
      for (const [id, d] of moves) if (d[0] || d[1]) room.shift(index.get(id).ids.flatMap((x) => room.cargo(x)), d, moved)
    }
    if (level && (hot.length || lines)) {
      // The frame closes around what it holds now. It never shrinks by itself.
      const inside = [...room.bodies(level), ...(lines ? lineBoxes(doc, level) : [])], f = doc.get(level)
      if (inside.length) {
        const b = union(inside), want = { x1: Math.min(f.x, b.x1 - EDGE_PAD), y1: Math.min(f.y, b.y1 - EDGE_PAD), x2: Math.max(f.x + f.width, b.x2 + EDGE_PAD), y2: Math.max(f.y + f.height, b.y2 + EDGE_PAD) }
        if (want.x1 < f.x - 0.5 || want.y1 < f.y - 0.5 || want.x2 > f.x + f.width + 0.5 || want.y2 > f.y + f.height + 0.5) { doc.patch(level, { x: want.x1, y: want.y1, width: want.x2 - want.x1, height: want.y2 - want.y1 }); grew.add(level) }
      }
    }
  } }
  pass()
  // Arrows follow. One whose two ends moved alike keeps its shape; the others find a new way,
  // and so does any arrow that now runs through something.
  const redo = [], follow = (moved) => { for (const a of doc.arrows()) {
    if (!a.startBinding && !a.endBinding) continue
    const p = moved.get(a.startBinding?.elementId), q = moved.get(a.endBinding?.elementId)
    if (same(p, q)) { const t = doc.textOf(a); doc.patch(a.id, { x: a.x + p[0], y: a.y + p[1] }); if (t) doc.patch(t.id, { x: t.x + p[0], y: t.y + p[1] }) } else if ((p || q) && !redo.includes(a.id)) redo.push(a.id)
  } }
  const same = (p, q) => p && q && Math.abs(p[0] - q[0]) < 0.5 && Math.abs(p[1] - q[1]) < 0.5
  follow(moved)
  const fresh = solid(doc).filter((e) => differs(e, doc.was.get(e.id)) || force.has(e.id)).map(boxOf)
  if (fresh.length) for (const a of doc.arrows()) if (a.elbowed && !redo.includes(a.id) && a.startBinding && a.endBinding && fresh.some((r) => (r.id !== a.startBinding.elementId && r.id !== a.endBinding.elementId && crossed(a, r.x1 - 4, r.y1 - 4, r.x2 + 4, r.y2 + 4)) || (doc.textOf(a) && clash(r, boxOf(doc.textOf(a)))))) redo.push(a.id)
  const draw = () => { if (redo.length) reroute(doc, redo.splice(0).map((id) => doc.get(id))) }
  draw()
  if (doc.frames().length) {
    // Arrows and their words count too: a frame that cuts them off grows, and its neighbours make room again.
    arrowFrames(doc)
    const before = new Map(moved), first = new Set(grew)
    grew.clear(); force = new Set(); for (const f of doc.frames()) doc.was.has(f.id) && first.has(f.id) && force.add(f.id)
    pass(true)
    const again = new Map([...moved].map(([id, d]) => { const b = before.get(id) || [0, 0]; return [id, [d[0] - b[0], d[1] - b[1]]] }).filter(([, d]) => d[0] || d[1]))
    follow(again); draw(); arrowFrames(doc)
  }
  return moved
}

// Where a new thing goes: as close as it can to what it is about, never on anything,
// and without stretching its frame more than it has to.
function spotFor(doc, w, h, { anchor, side, frame, down, room: need = GAP, skip = new Set(), wish, force }) {
  const room = new Room(doc), others = room.bodies(frame || null).filter((b) => !b.ids.some((id) => skip.has(id))), f = frame && doc.get(frame), hold = f && rectOf(f)
  const arrows = doc.arrows(), blocked = (r) => arrows.some((a) => a.x > -5e5 && (crossed(a, r.x1 - 12, r.y1 - 12, r.x2 + 12, r.y2 + 12) || (doc.textOf(a) && clash(r, boxOf(doc.textOf(a)), 10))))
  const stretch = (r) => (hold ? Math.max(0, hold.x1 + EDGE_PAD - r.x1) + Math.max(0, r.x2 - hold.x2 + EDGE_PAD) * 1.2 + Math.max(0, hold.y1 + EDGE_PAD - r.y1) * 1.6 + Math.max(0, r.y2 - hold.y2 + EDGE_PAD) : 0)
  const at = (cx, cy) => ({ id: '', x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 }), clear = (r) => !others.some((b) => clash(r, b, GAP)) && !blocked(r)
  const middle = (r) => [(r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2]
  if (anchor) {
    // Beside a table cell means beside the table, level with that cell.
    const own = isFrame(anchor) ? frameBox(anchor) : boxOf(anchor), [ax, ay] = middle(own), a = others.find((b) => b.ids.includes(anchor.id)) || own, tall = Math.max(GAP, need * 0.7)
    const put = { right: (o, d) => at(a.x2 + w / 2 + need + d, ay + o), left: (o, d) => at(a.x1 - w / 2 - need - d, ay + o), below: (o, d) => at(ax + o, a.y2 + h / 2 + tall + d), above: (o, d) => at(ax + o, a.y1 - h / 2 - tall - d) }
    wish = [ax, ay]
    // Told where: it goes exactly there, and the neighbours make room.
    if (put[side]) { const r = put[side](0, 0); return middle(clear(r) || force || (!blocked(r) && !others.some((b) => b.pin && clash(r, b, 4))) ? r : ((s) => (s ? { x1: r.x1 + s[0], x2: r.x2 + s[0], y1: r.y1 + s[1], y2: r.y2 + s[1] } : r))(nearest(r, others, { blocked }))) }
    let best
    const like = down ? { below: 0, right: 40, left: 70, above: 160 } : { right: 0, below: 40, above: 90, left: 160 }
    for (const [name, extra] of Object.entries(like)) for (let ring = 0; ring < 6; ring++) for (let k = 0; k < 9; k++) {
      const across = name === 'left' || name === 'right' ? h : w, off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (across / 2 + 25), r = put[name](off, ring * 90)
      const cost = extra + ring * 90 + Math.abs(off) + stretch(r) * 0.8
      if ((!best || cost < best.cost) && clear(r)) best = { cost, r }
    }
    if (best) return middle(best.r)
  }
  // Nothing to hold on to: the free place nearest to where you are looking, or in the frame.
  const all = others.length && union(others), [tx, ty] = wish || (f ? (all ? [(all.x1 + all.x2) / 2, all.y2 + GAP + h / 2] : center(f)) : all ? [all.x2 + 160 + w / 2, all.y1 + h / 2] : [w / 2, h / 2])
  const r = at(tx, ty), step = nearest(r, others, { blocked, cost: stretch })
  return step ? [tx + step[0], ty + step[1]] : [tx, ty]
}

// What a reader would call wrong, in words the agent can act on.
export function problems(elements, pins) {
  const doc = elements instanceof Doc ? elements : new Doc(elements, pins), room = new Room(doc), out = [], name = (id) => `${id} "${String(doc.label(doc.get(id)) || '').split('\n')[0].slice(0, 30)}"`
  for (const level of [...doc.frames().map((f) => f.id), null]) {
    const list = room.bodies(level)
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => { if (clash(a, b, -3) && !(a.frame ? false : holds(a, b)) && !(b.frame ? false : holds(b, a))) out.push({ kind: 'overlap', ids: [a.id, b.id], text: `${name(a.id)} overlaps ${a.frame || b.frame ? 'frame ' : ''}${name(b.id)}` }) }))
    if (level) { const f = rectOf(doc.get(level)); for (const b of list) if (!holds(f, b.frame ? { ...b, y1: b.y1 + TITLE } : b)) out.push({ kind: 'sticks-out', ids: [b.id, level], text: `${name(b.id)} sticks out of its frame ${level}` }) }
  }
  const boxes = solid(doc).filter((e) => e.type !== 'text').map(boxOf)
  for (const a of doc.arrows()) if (a.elbowed && a.startBinding && a.endBinding) { const part = [a.startBinding, a.endBinding].map((b) => keyOf(doc.get(b.elementId) || {})).filter(Boolean), hit = boxes.find((r) => r.id !== a.startBinding.elementId && r.id !== a.endBinding.elementId && !part.includes(keyOf(doc.get(r.id))) && crossed(a, r.x1 + 3, r.y1 + 3, r.x2 - 3, r.y2 - 3)); if (hit) out.push({ kind: 'arrow', ids: [a.id, hit.id], text: `arrow ${a.id} runs through ${name(hit.id)}` })
    const t = doc.textOf(a), under = t && boxes.find((r) => clash(r, boxOf(t), -4)); if (under) out.push({ kind: 'arrow', ids: [a.id, under.id], text: `the words on arrow ${a.id} are over ${name(under.id)}` })
    if (t && a.frameId && doc.get(a.frameId) && !holds(rectOf(doc.get(a.frameId)), boxOf(t))) out.push({ kind: 'arrow', ids: [a.id, a.frameId], text: `the words on arrow ${a.id} are cut off by frame ${a.frameId}` }) }
  return out
}

// ---- operations. Each returns text for the agent; doc.touched drives undo and focus.
let view = FITS
// How much of the window a drawing can use, so it is laid out to fit yours.
// An arrow, or the words on it, still lies over a shape: that shape steps aside. Kept only if it helps.
function unblock(doc) {
  const wrong = () => problems(doc).filter((p) => p.ids.some((id) => doc.touched.has(id)))
  for (let n = 0, left = wrong(); n < 4 && left.length; n++) {
    let better = null
    for (const p of left.filter((q) => q.kind === 'arrow')) {
      const [arrow, el] = p.ids.map((id) => doc.get(id))
      if (!el || isFrame(el) || pinned(doc, el)) continue
      const map = new Map(doc.map), touched = new Set(doc.touched), words = doc.textOf(arrow), room = new Room(doc), list = room.bodies(el.frameId || null), me = list.find((b) => b.ids.includes(el.id))
      if (!me || me.ids.includes(arrow.startBinding.elementId) || me.ids.includes(arrow.endBinding.elementId)) continue
      const step = nearest(me, list.filter((b) => b !== me), { blocked: (r) => crossed(arrow, r.x1 - 10, r.y1 - 10, r.x2 + 10, r.y2 + 10) || (words && clash(r, boxOf(words), 10)) })
      if (!step) continue
      room.shift(me.ids.flatMap((x) => room.cargo(x)), step, new Map())
      rerouteAround(doc, me.ids); settle(doc)
      const now = wrong()
      if (now.length < left.length) { better = now; break }
      doc.map = map; doc.touched = touched
    }
    if (!better) return
    left = better
  }
}

export const setView = (w, h, at) => { view = { w: Math.max(320, w), h: Math.max(260, h) }; look = at || null }
let look = null // the middle of what you see, on the board

const missing = (doc, ids) => ids.filter((id) => !doc.get(id))
const need = (doc, ids) => { const m = missing(doc, ids); if (m.length) throw new Error(`Not on the board: ${m.join(', ')}`) }

// A table or a class: its name on top, what is in it underneath.
const lines = (v) => (Array.isArray(v) ? v : []).map((f) => String(f ?? '').trim()).filter(Boolean)
function putCard(doc, id, t) {
  const group = `with-${id}`, all = lines(t.fields), [bg, ink] = PALETTE[t.color] || PALETTE.blue
  // In a class, whatever has brackets is something it does.
  const does = (f) => !!t.type && /^[+\-#~]?\s*\w+\(/.test(f), fields = all.filter((f) => !does(f)), methods = [...all.filter(does), ...lines(t.methods)]
  const name = t.type === 'interface' || t.type === 'abstract' ? `«${t.type}»\n${t.name}` : String(t.name || t.id || ' '), two = name.includes('\n'), long = Math.max(0, ...[...fields, ...methods].map((f) => f.length))
  const width = Math.min(340, Math.max(170, longest(name) * 11.5 + 40, long * 8.8 + 40)), look = { width, stroke: ink }
  const parts = [textBox({ ...look, id, text: name, fill: bg, fontSize: two ? 18 : 20, minHeight: two ? 64 : 48 })]
  if (fields.length || !methods.length) parts.push(textBox({ ...look, id: doc.freeId(`${id}-fields`), text: fields.join('\n'), align: 'left', minHeight: fields.length * 20 + 24 }))
  if (methods.length) parts.push(textBox({ ...look, id: doc.freeId(`${id}-methods`), text: methods.join('\n'), align: 'left', minHeight: methods.length * 20 + 24 }))
  let top = 0
  parts.forEach(([box, text], i) => { const h = Math.max(box.height, text.height + (i ? 24 : 16)); doc.put(...sit(box, text, 0, top, h).map((e, k) => ({ ...e, groupIds: [group], ...(i && !k ? { customData: { rides: true } } : {}) }))); top += h })
}
const ENDS = { 'one-to-many': ['crowfoot_one', 'crowfoot_many'], 'one-to-one': ['crowfoot_one', 'crowfoot_one'], 'many-to-many': ['crowfoot_many', 'crowfoot_many'], inherits: [null, 'triangle_outline'], implements: [null, 'triangle_outline', 'dashed'], has: ['diamond', 'arrow'], uses: [null, 'arrow', 'dashed'] }
function makeNodes(doc, nodes) {
  const ids = new Map()
  for (const n of nodes || []) {
    const id = doc.freeId(n.id || n.label)
    ids.set(n.id, id)
    if (lines(n.fields).length && (n.shape || 'rectangle') === 'rectangle') putCard(doc, id, { ...n, name: n.label })
    else doc.put(...buildNode({ ...n, id }))
  }
  return ids
}
// Long words on an arrow go on two lines, so they fit between shapes.
const edgeLook = (e) => ({ ...(ENDS[e.kind] ? { startArrowhead: ENDS[e.kind][0], endArrowhead: ENDS[e.kind][1], ...(ENDS[e.kind][2] ? { strokeStyle: ENDS[e.kind][2] } : {}) } : {}), ...(['dashed', 'dotted'].includes(e.line) ? { strokeStyle: e.line } : {}), ...(e.color && PALETTE[e.color] ? { strokeColor: PALETTE[e.color][1] } : {}) })
const tag = (label) => (label && String(label).length > 16 && !/\n/.test(label) ? wrapWords(String(label), 14) : label)
function makeEdges(doc, edges, ids = new Map()) {
  const taken = new Set()
  const list = (edges || []).map((e) => ({ from: ids.get(e.from) || e.from, to: ids.get(e.to) || e.to, label: tag(e.label), style: edgeLook(e) })).filter((e) => doc.get(e.from) && doc.get(e.to) && e.from !== e.to).map((e) => { let id = doc.freeId(`${e.from}-to-${e.to}`); while (taken.has(id)) id += '-b'; taken.add(id); return { ...e, id } })
  const paths = routed(doc, list)
  // In a tree, a new line looks like the ones already there.
  const kin = new Map(list.map((e) => { const out = doc.arrows().filter((a) => a.startBinding?.elementId === e.from && a.customData?.kind !== 'branch'); return [e.id, out.length && out.every((a) => !a.endArrowhead) ? { endArrowhead: null, strokeColor: out[0].strokeColor } : {}] }))
  return list.map((e) => putArrow(doc, { ...e, style: { ...kin.get(e.id), ...e.style }, path: paths.get(e.id) }))
}

export const OPS = {
  async create_diagram(doc, { title, direction, nodes = [], edges = [], sections = [], icons }) {
    if (!nodes.length) throw new Error('No shapes given')
    // A dash means "unlike the others". When every arrow has one, it means nothing.
    if (edges.length > 2 && edges.every((e) => e.line)) edges = edges.map(({ line, ...e }) => e)
    let [x, y] = freeSpot(doc)
    if (title) {
      const t = buildText({ id: doc.freeId('title'), text: title, x, y })
      doc.put(...t); y += t[0].height + (sections?.length ? 60 : 36)
    }
    const ids = makeNodes(doc, nodes)
    // Icons only when enough boxes have one, so the drawing looks of a piece.
    const fits = [...ids.values()].filter((id) => iconable(doc.get(id)) && iconFor(doc.label(doc.get(id))))
    if (icons !== 'none' && (icons === 'all' || (fits.length >= 3 && fits.length >= ids.size * 0.5))) for (const id of fits) dress(doc, id)
    const good = edges.map((e, i) => ({ id: `e${i}`, from: ids.get(e.from), to: ids.get(e.to), label: tag(e.label), style: edgeLook(e) })).filter((e) => e.from && e.to && e.from !== e.to)
    const taken = new Set() // a shape can only sit in one section
    const zones = (sections || []).map((s) => ({ id: doc.freeId(`section-${s.title || 'group'}`), title: s.title, ids: (s.ids || []).map((id) => ids.get(id)).filter((id) => id && !taken.has(id) && taken.add(id)) })).filter((z) => z.ids.length > 1 || sections.length > 2)
    const { pos, paths, faults, zoom } = await layout([...ids.values()].map((id) => doc.get(id)), good, direction, zones, view)
    for (const [id, [cx, cy]] of pos) moveTo(doc, id, cx + x, cy + y)
    for (const z of zones) makeFrame(doc, z.id, z.title, z.ids.map((id) => doc.get(id)))
    const used = new Set()
    for (const e of good) { let id = doc.freeId(`${e.from}-to-${e.to}`); while (used.has(id)) id += '-b'; used.add(id); putArrow(doc, { ...e, id, path: paths.get(e.id)?.map(([px, py]) => [px + x, py + y]) }) }
    doc.nodes = [...ids.values()]; const joined = new Set(good.flatMap((e) => [e.from, e.to])); doc.faults = { ...faults, zoom: Math.round(zoom * 100) / 100, loose: good.length ? doc.nodes.filter((id) => !joined.has(id) && doc.get(id).customData?.kind !== 'note') : [] }
    if (zones.length) syncFrames(doc, ids.values())
    return `Drew ${ids.size} shapes: ${[...ids.values()].join(', ')}`
  },

  // ---- drawings with a fixed form. Their places follow from the content alone, so
  // they can be drawn again and again while the agent is still writing.
  async create_table(doc, { title, columns = [], rows = [] }) {
    if (!columns.length) throw new Error('No columns given')
    let [x, y] = heading(doc, title)
    const head = Math.min(220, Math.max(120, ...rows.map((r) => String(r.label || '').length * 10 + 32))), wide = columns.length > 4 ? 190 : 230
    const line = (cells, id, look) => {
      const made = cells.map((c, i) => textBox({ id: doc.freeId(`${id}-${i}`), text: c, width: i ? wide : head, minHeight: 56, ...look(i) }))
      const h = Math.max(...made.map((m) => m[0].height))
      let at = x
      for (const [box, text] of made) { doc.put(...sit(box, text, at, y, h)); at += box.width }
      y += h
    }
    line(['', ...columns], 'column', () => ({ fill: '#e9ecef', fontSize: 18 }))
    for (const r of rows) { const best = columns.findIndex((c) => c === r.best); line([r.label, ...columns.map((_, i) => r.cells?.[i] ?? '')], r.label || 'row', (i) => (i ? { fill: i - 1 === best ? PALETTE.green[0] : 'transparent' } : { fill: '#f8f9fa', align: 'left' })) }
    return `Drew a table with ${rows.length} rows`
  },

  async create_timeline(doc, { title, items = [] }) {
    if (!items.length) throw new Error('No items given')
    const [x, y0] = heading(doc, title), W = 200, STEP = 236, per = items.length > 7 ? Math.ceil(items.length / 2) : items.length
    let y = y0
    for (let r = 0; r < items.length; r += per) {
      const row = items.slice(r, r + per), axis = y + 46
      doc.put(...plainLine(doc.freeId('axis'), [[x, axis], [x + (row.length - 1) * STEP + W, axis]], { strokeColor: '#868e96' }))
      let low = 0
      row.forEach((it, i) => {
        const left = x + i * STEP, [bg, ink] = PALETTE[it.color] || PALETTE.blue, base = String(it.label || 'item')
        const [when] = buildText({ id: doc.freeId(`${base}-when`), text: it.when || ' ', x: left, y, fontSize: 20 })
        doc.put({ ...when, y: axis - when.height - 14 })
        const dot = convertToExcalidrawElements([{ type: 'ellipse', id: doc.freeId(`${base}-dot`), x: left, y: axis - 8, width: 16, height: 16, backgroundColor: ink, strokeColor: ink, fillStyle: 'solid', roughness: 0 }], { regenerateIds: false })
        doc.put({ ...dot[0], customData: { kind: 'mark' } })
        const [box, text] = textBox({ id: doc.freeId(base), text: it.detail ? `${it.label}\n${it.detail}` : it.label, width: W, minHeight: 72, fill: bg, stroke: ink, align: 'left', round: true })
        doc.put(...sit(box, text, left, axis + 26, box.height)); low = Math.max(low, box.height)
      })
      y = axis + 26 + low + 60
    }
    return `Drew a timeline with ${items.length} steps`
  },

  async create_sequence(doc, { title, actors = [], messages = [] }) {
    if (!actors.length) throw new Error('No actors given')
    const [x, y] = heading(doc, title), group = doc.freeId('sequence'), index = new Map(actors.map((a, i) => [a.id, i]))
    const steps = messages.filter((m) => index.has(m.from) && index.has(m.to))
    const boxes = actors.map((a) => buildNode({ ...a, id: doc.freeId(a.id || a.label) }))
    const width = (i) => boxes[i].find((e) => !e.containerId).width
    // A message that passes other lanes has its words in the first gap, clear of the lines.
    // Each gap is as wide as the longest message that has to fit in it.
    const gapOf = (m) => { const a = index.get(m.from), b = index.get(m.to); return b >= a ? a : a - 1 }
    const at = [width(0) / 2]
    for (let i = 1; i < actors.length; i++) {
      const text = Math.max(0, ...steps.filter((m) => gapOf(m) === i - 1).map((m) => String(m.label).length * 8.4 + 44))
      at.push(at[i - 1] + Math.max((width(i - 1) + width(i)) / 2 + 50, Math.min(340, text)))
    }
    const top = y + Math.max(...boxes.map((b) => b.find((e) => !e.containerId).height)), end = top + 40 + steps.reduce((h, m) => h + (m.from === m.to ? 74 : 58), 0)
    const mark = (els) => doc.put(...els.map((e) => ({ ...e, groupIds: [group] })))
    actors.forEach((_, i) => {
      const box = boxes[i].find((e) => !e.containerId), dx = x + at[i] - (box.x + box.width / 2), dy = top - box.height - box.y
      mark(plainLine(doc.freeId(`${box.id}-line`), [[x + at[i], top], [x + at[i], end]], { strokeColor: '#adb5bd', strokeStyle: 'dashed', strokeWidth: 1 }))
      mark(boxes[i].map((e) => ({ ...e, x: e.x + dx, y: e.y + dy })))
    })
    let now = top + 46
    for (const m of steps) {
      const a = x + at[index.get(m.from)], b = x + at[index.get(m.to)], id = doc.freeId(`message-${m.label}`), dir = Math.sign(b - a)
      const [t] = buildText({ id: doc.freeId(`${id}-text`), text: m.label, x: 0, y: 0, fontSize: 16 }), look = { strokeColor: m.color ? (PALETTE[m.color] || PALETTE.none)[1] : INK, strokeStyle: m.reply ? 'dashed' : 'solid', endArrowhead: 'arrow' }
      if (dir) { mark(plainLine(id, [[a + dir * 3, now], [b - dir * 3, now]], look, 'arrow')); const g = gapOf(m), mid = x + (at[g] + at[g + 1]) / 2; mark([{ ...t, x: mid - t.width / 2, y: now - t.height - 5 }]); now += 58 }
      else { mark(plainLine(id, [[a + 3, now], [a + 44, now], [a + 44, now + 28], [a + 4, now + 28]], look, 'arrow')); mark([{ ...t, x: a + 54, y: now + 14 - t.height / 2 }]); now += 74 }
    }
    return `Drew ${actors.length} lanes and ${steps.length} messages`
  },

  async create_chart(doc, { title, kind = 'bar', unit = '', points = [] }) {
    const list = points.filter((p) => Number.isFinite(Number(p.value))).map((p) => ({ ...p, value: Number(p.value) }))
    if (!list.length) throw new Error('No numbers given')
    const [x, y] = heading(doc, title), H = 300, STEP = Math.max(96, Math.min(150, Math.max(...list.map((p) => String(p.label).length)) * 9 + 20)), BAR = 64
    const hi = Math.max(0, ...list.map((p) => p.value)), lo = Math.min(0, ...list.map((p) => p.value)), k = H / (hi - lo || 1), zero = y + 34 + hi * k, floor = y + 34 + H
    const [, before = '', after = ''] = /^([$€£₹]?)(.*)$/.exec(String(unit).trim().replace(/\s*\b(thousands?|millions?|billions?)\b( (of )?dollars?)?/i, (m, w) => ({ t: 'K', m: 'M', b: 'B' })[w[0].toLowerCase()]).replace(/^([KMB]) ?([$€£₹])$/, '$2$1')), tail = after && !/^\s*([%x°]|[kKmMbB]n?$)/.test(after) ? ` ${after.trim()}` : after.trim()
    const show = (v) => `${v < 0 ? '-' : ''}${before}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}${tail}`
    doc.put(...plainLine(doc.freeId('axis'), [[x, zero], [x + list.length * STEP, zero]], { strokeColor: '#868e96' }))
    const mid = (i) => x + i * STEP + STEP / 2, top = (v) => zero - v * k
    if (kind === 'line' && list.length > 1) doc.put(...plainLine(doc.freeId('line'), list.map((p, i) => [mid(i), top(p.value)]), { strokeColor: PALETTE.blue[1], strokeWidth: 4 }))
    list.forEach((p, i) => {
      const [bg, ink] = PALETTE[p.color] || PALETTE.blue, base = String(p.label), up = top(p.value)
      const shape = kind === 'line' ? { type: 'ellipse', x: mid(i) - 7, y: up - 7, width: 14, height: 14, backgroundColor: ink } : { type: 'rectangle', x: mid(i) - BAR / 2, y: Math.min(up, zero), width: BAR, height: Math.max(2, Math.abs(up - zero)), backgroundColor: bg }
      doc.put(...convertToExcalidrawElements([{ ...shape, id: doc.freeId(base), strokeColor: ink, fillStyle: 'solid', roughness: 0 }], { regenerateIds: false }).map((e) => ({ ...e, customData: { kind: 'mark' } })))
      const [value] = buildText({ id: doc.freeId(`${base}-value`), text: show(p.value), x: 0, y: 0, fontSize: 18 }), [name] = buildText({ id: doc.freeId(`${base}-name`), text: wrapWords(base, Math.floor(STEP / 9)), x: 0, y: 0, fontSize: 16 })
      // On a line, the number goes to the side the line does not come from or go to.
      const next = list[i + 1]?.value ?? 2 * p.value - (list[i - 1]?.value ?? p.value), lean = kind !== 'line' || next === p.value ? 0 : next > p.value ? -1 : 1
      doc.put({ ...value, x: mid(i) - value.width / 2 + lean * (value.width / 2 + 4), y: p.value < 0 && kind !== 'line' ? up + 6 : up - value.height - (kind === 'line' ? 14 : 6) }, { ...name, textAlign: 'center', x: mid(i) - name.width / 2, y: floor + (lo < 0 ? 34 : 10) })
    })
    return `Drew a ${kind} chart with ${list.length} values`
  },

  async create_mind_map(doc, { center: middle, branches = [] }) {
    if (!middle) throw new Error('No centre given')
    const colors = ['blue', 'green', 'orange', 'purple', 'red', 'yellow'], ROW = 62
    const [x0, y0] = freeSpot(doc), hub = doc.freeId(middle)
    const parts = branches.map((b, i) => ({ ...b, color: b.color || colors[i % colors.length], rows: Math.max(1, (b.children || []).length) }))
    // First branches to the right, the rest to the left, so nothing swaps sides while it grows.
    const sides = [parts.filter((_, i) => i % 2 === 0), parts.filter((_, i) => i % 2)]
    const core = buildNode({ id: hub, label: middle, shape: 'ellipse', size: 'large' }), box = core.find((e) => e.id === hub)
    const wide = (b) => Math.max(160, String(b.label).length * 11 + 44), kid = (t) => Math.min(280, Math.max(110, String(t).length * 9 + 30))
    const left = sides[1].length ? Math.max(...sides[1].map((b) => 90 + wide(b) + 60 + Math.max(0, ...(b.children || []).map(kid)))) : 0
    const tall = (s) => s.reduce((h, b) => h + b.rows * ROW + 30, -30), cx = x0 + left + box.width / 2, cy = y0 + Math.max(box.height, tall(sides[0]), tall(sides[1])) / 2
    doc.put(...core.map((e) => ({ ...e, x: e.x + cx, y: e.y + cy })))
    sides.forEach((side, s) => {
      const dir = s ? -1 : 1
      let y = cy - tall(side) / 2
      for (const b of side) {
        const h = b.rows * ROW, id = doc.freeId(b.label), ink = (PALETTE[b.color] || PALETTE.blue)[1], w = wide(b), bx = cx + dir * (box.width / 2 + 90 + w / 2)
        doc.put(...buildNode({ id, label: b.label, color: b.color, cx: bx, cy: y + h / 2 })); branch(doc, doc.freeId(`${hub}-to-${id}`), hub, id, ink)
        ;(b.children || []).forEach((c, i) => {
          const k = doc.freeId(c), kw = kid(c), [r, t] = textBox({ id: k, text: c, width: kw, minHeight: 44, stroke: ink, round: true })
          doc.put(...sit(r, t, bx + dir * (w / 2 + 60) + (s ? -kw : 0), y + i * ROW + (ROW - Math.max(44, r.height)) / 2, r.height)); branch(doc, doc.freeId(`${id}-to-${k}`), id, k, ink)
        })
        y += h + 30
      }
    })
    return `Drew a mind map with ${branches.length} branches`
  },

  // A database schema or a class diagram: cards with a name and what is in them.
  async create_schema(doc, { title, tables = [], links = [] }) {
    if (!tables.length) throw new Error('No tables given')
    let [x, y] = heading(doc, title)
    const ids = new Map()
    for (const t of tables) { const id = doc.freeId(t.id || t.name); putCard(doc, id, t); ids.set(t.id, id); ids.set(t.name, ids.get(t.name) || id) }
    const own = [...new Set(ids.values())], rows = doc.draft ? 0 : 1
    if (!rows) { const low = [0, 0, 0, 0]; own.forEach((id, i) => { const u = unit(doc, id), c = i % 4; moveUnit(doc, id, x + c * 360 + 170, y + low[c] + u.height / 2); low[c] += u.height + 60 }); return 'Sketched' }
    const good = links.map((l, i) => ({ id: `l${i}`, from: ids.get(l.from), to: ids.get(l.to), label: tag(l.label), up: l.kind === 'inherits' || l.kind === 'implements', ends: ENDS[l.kind] || ENDS.uses })).filter((l) => l.from && l.to && l.from !== l.to)
    // A parent class stands above its children, whichever way round the link was given.
    const { pos, paths, faults, zoom } = await layout(own.map((id) => unit(doc, id)), good.map((l) => (l.up ? { id: l.id, from: l.to, to: l.from, label: l.label } : l)), good.some((l) => l.up) ? 'down' : undefined, [], view)
    for (const [id, [cx, cy]] of pos) moveUnit(doc, id, cx + x, cy + y)
    for (const l of good) {
      let path = paths.get(l.id)?.map(([px, py]) => [px + x, py + y])
      if (path && l.up) path = [...path].reverse()
      putArrow(doc, { id: doc.freeId(`${l.from}-to-${l.to}`), from: path ? piece(doc, l.from, path[0]) : l.from, to: path ? piece(doc, l.to, path.at(-1)) : l.to, label: l.label, path, style: { startArrowhead: l.ends[0], endArrowhead: l.ends[1], ...(l.ends[2] ? { strokeStyle: l.ends[2] } : {}) } })
    }
    doc.nodes = own; doc.faults = { ...faults, zoom: Math.round(zoom * 100) / 100 }
    return `Drew ${own.length} tables: ${own.join(', ')}`
  },

  // Who does what: a frame per person or team, steps in order from left to right.
  async create_swimlanes(doc, { title, lanes = [], steps = [], edges = [] }) {
    if (!lanes.length || !steps.length) throw new Error('Lanes and steps are both needed')
    let [x, y] = heading(doc, title)
    y += TITLE
    const row = new Map(); lanes.forEach((l, i) => { for (const k of [l.id, l.label, typeof l === 'string' ? l : null]) if (k) row.set(String(k).toLowerCase(), i) })
    const rowOf = (s) => row.get(String(s.lane ?? '').toLowerCase()) ?? 0, ids = makeNodes(doc, steps), all = steps.map((s) => ({ ...s, id: ids.get(s.id), row: rowOf(s) })), at = new Map(all.map((s, i) => [s.id, i]))
    const asked = edges.map((e) => ({ ...e, from: ids.get(e.from), to: ids.get(e.to) })).filter((e) => e.from && e.to && e.from !== e.to), links = asked.length ? asked : all.slice(1).map((s, i) => ({ from: all[i].id, to: s.id }))
    // Each step stands right of everything that leads to it, one step to a place. In a long
    // process a handoff may also go straight up or down, when nothing stands in the way.
    const places = (tight) => {
      const col = all.map(() => 0), full = new Set(), key = (r, c) => `${r} ${c}`
      all.forEach((s, i) => {
        const into = links.filter((e) => e.to === s.id && at.get(e.from) < i).map((e) => all[at.get(e.from)]), last = Math.max(-1, ...into.map((p) => col[at.get(p.id)]))
        const between = (p) => { const [a, b] = [p.row, s.row].sort((m, n) => m - n); return Array.from({ length: b - a - 1 }, (_, k) => key(a + 1 + k, last)) }
        const close = into.filter((p) => col[at.get(p.id)] === last), drop = tight && close.length === 1 && close[0].row !== s.row && !full.has(key(s.row, last)) && !between(close[0]).some((k) => full.has(k))
        if (drop) { for (const k of between(close[0])) full.add(k); col[i] = last } else { col[i] = last + 1; while (full.has(key(s.row, col[i]))) col[i]++ }
        full.add(key(s.row, col[i]))
      })
      const cols = Math.max(...col) + 1, wide = Array.from({ length: cols }, (_, c) => Math.max(120, ...all.filter((_, i) => col[i] === c).map((s) => doc.get(s.id).width))), left = [0]
      const words = (c) => Math.max(0, ...links.filter((e) => e.label && Math.min(col[at.get(e.from)], col[at.get(e.to)]) === c - 1 && col[at.get(e.from)] !== col[at.get(e.to)]).map((e) => arrowRoom(tag(e.label))))
      for (let c = 1; c < cols; c++) left[c] = left[c - 1] + wide[c - 1] + Math.max(LINK, words(c))
      return { col, cols, wide, left, total: left[cols - 1] + wide[cols - 1] }
    }
    const roomy = places(false), { col, cols, wide, left } = roomy.total > view.w * 0.9 ? places(true) : roomy, size = (id) => doc.get(id)
    const pad = 36, full_ = left[cols - 1] + wide[cols - 1] + pad * 2, frames = []
    lanes.forEach((l, r) => {
      const mine = all.filter((s) => s.row === r), h = Math.max(80, ...mine.map((s) => size(s.id).height)) + pad * 1.4, id = doc.freeId(`lane-${l.id || l.label || l}`)
      for (const s of mine) moveTo(doc, s.id, x + pad + left[col[at.get(s.id)]] + wide[col[at.get(s.id)]] / 2, y + h / 2)
      makeFrame(doc, id, l.label || l.id || l, mine.map((s) => doc.get(s.id))); doc.patch(id, { x, y, width: full_, height: h }); frames.push(id)
      y += h + TITLE + GAP
    })
    const list = links.map((e) => ({ id: doc.freeId(`${e.from}-to-${e.to}`), from: e.from, to: e.to, label: tag(e.label), style: edgeLook(e) }))
    const paths = route(all.map((s) => rectOf(doc.get(s.id))), list)
    for (const e of list) putArrow(doc, { ...e, path: paths.get(e.id) })
    arrowFrames(doc); doc.nodes = all.map((s) => s.id)
    return `Drew ${lanes.length} lanes (${frames.join(', ')}) and ${steps.length} steps`
  },

  // Something that comes round again: steps in a ring, clockwise from the top.
  async create_cycle(doc, { title, middle, steps = [] }) {
    if (steps.length < 2) throw new Error('A cycle needs at least two steps')
    const [x, y] = heading(doc, title), n = steps.length, ids = [...makeNodes(doc, steps.map((s, i) => ({ ...(typeof s === 'string' ? { label: s } : s), id: s.id || `step-${i + 1}` }))).values()], els = ids.map((id) => doc.get(id))
    const w = Math.max(...els.map((e) => e.width)), h = Math.max(...els.map((e) => e.height)), chord = 2 * Math.sin(Math.PI / Math.max(3, n)), rx = Math.max(200, (w + 84) / chord), ry = Math.max(135, (h + 84) / chord)
    const cx = x + rx + w / 2, cy = y + ry + h / 2, angle = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n, on = (a) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
    ids.forEach((id, i) => moveTo(doc, id, ...on(angle(i))))
    ids.forEach((id, i) => {
      const next = ids[(i + 1) % n], a = angle(i), b = angle(i + 1), out = (el, p) => p[0] < el.x - 8 || p[0] > el.x + el.width + 8 || p[1] < el.y - 8 || p[1] > el.y + el.height + 8
      let s = a, t = b
      while (s < b && !out(doc.get(id), on(s))) s += 0.01
      while (t > s && !out(doc.get(next), on(t))) t -= 0.01
      curve(doc, doc.freeId(`${id}-to-${next}`), id, next, [0, 0.25, 0.5, 0.75, 1].map((k) => on(s + (t - s) * k)))
    })
    if (middle) { const [t] = buildText({ id: doc.freeId('middle'), text: wrapWords(String(middle), 16), x: 0, y: 0, fontSize: 24 }); doc.put({ ...t, textAlign: 'center', x: cx - t.width / 2, y: cy - t.height / 2 }) }
    doc.nodes = ids
    return `Drew a cycle of ${n} steps: ${ids.join(', ')}`
  },

  // Two questions at once: where each thing stands on both.
  async create_matrix(doc, { title, x: across = {}, y: up = {}, quadrants = [], best, items = [] }) {
    const [x0, y0] = heading(doc, title), spot = (v) => Math.min(10, Math.max(0, Number.isFinite(Number(v)) ? Number(v) : 5)), count = [0, 0, 0, 0]
    for (const i of items) count[(spot(i.y) >= 5 ? 0 : 2) + (spot(i.x) >= 5 ? 1 : 0)]++
    const W = 350, H = Math.max(210, 70 + Math.ceil(Math.max(...count) / 2) * 62), x = x0 + 64, y = y0, places = ['top_left', 'top_right', 'bottom_left', 'bottom_right'], put = (...els) => doc.put(...els)
    const words = (id, text, fontSize = 16, color = '#495057') => ({ ...buildText({ id: doc.freeId(id), text, x: 0, y: 0, fontSize })[0], strokeColor: color })
    places.forEach((name, q) => {
      const qx = x + (q % 2) * W, qy = y + (q > 1 ? H : 0), [box] = convertToExcalidrawElements([{ type: 'rectangle', id: doc.freeId(`area-${name}`), x: qx, y: qy, width: W, height: H, backgroundColor: name === best ? '#ebfbee' : '#f8f9fa', strokeColor: '#ced4da', fillStyle: 'solid', strokeWidth: 1, roughness: 0 }], { regenerateIds: false })
      put({ ...box, customData: { kind: 'mark', area: String(quadrants[q] || name.replace('_', ' ')) } })
      if (quadrants[q]) { const t = words(`${name}-name`, quadrants[q], 18, name === best ? PALETTE.green[1] : '#868e96'); put({ ...t, x: qx + 14, y: qy + 10 }) }
    })
    put(...plainLine(doc.freeId('axis-x'), [[x, y + 2 * H], [x + 2 * W + 26, y + 2 * H]], { strokeColor: INK, endArrowhead: 'arrow' }, 'arrow'), ...plainLine(doc.freeId('axis-y'), [[x, y + 2 * H], [x, y - 22]], { strokeColor: INK, endArrowhead: 'arrow' }, 'arrow'))
    const below = y + 2 * H + 12, xl = words('axis-x-name', across.label || 'x', 20, INK), yl = words('axis-y-name', up.label || 'y', 20, INK), ends = [across.low || 'Low', across.high || 'High', up.low || 'Low', up.high || 'High'].map((t, i) => words(`axis-end-${i}`, t))
    put({ ...xl, x: x + W - xl.width / 2, y: below }, { ...yl, angle: 1.5 * Math.PI, x: x - 38 - yl.width / 2, y: y + H - yl.height / 2 }, { ...ends[0], x, y: below + 3 }, { ...ends[1], x: x + 2 * W - ends[1].width, y: below + 3 })
    for (const [t, ty] of [[ends[2], y + 2 * H], [ends[3], y + ends[3].width]]) put({ ...t, angle: 1.5 * Math.PI, x: x - 26 - t.width / 2, y: ty - t.width / 2 - t.height / 2 })
    const placed = []
    for (const it of items) {
      const px = spot(it.x), py = spot(it.y), right = px >= 5, high = py >= 5, [bg, ink] = PALETTE[it.color] || PALETTE.blue, width = Math.min(200, Math.max(96, String(it.label).length * 9 + 30))
      const [box, text] = textBox({ id: doc.freeId(it.id || it.label), text: it.label, width, minHeight: 42, fill: bg, stroke: ink, round: true }), area = { x1: x + (right ? W : 0) + 10, y1: y + (high ? 0 : H) + 42, x2: x + (right ? 2 * W : W) - 10, y2: y + (high ? H : 2 * H) - 10 }
      const keep = (v, a, b) => Math.min(Math.max(v, a), Math.max(a, b)), bx = keep(x + (px / 10) * 2 * W - width / 2, area.x1, area.x2 - width), by = keep(y + (1 - py / 10) * 2 * H - box.height / 2, area.y1, area.y2 - box.height)
      const r = { x1: bx, y1: by, x2: bx + width, y2: by + box.height }, step = placed.some((p) => clash(r, p, 8)) ? nearest(r, placed, { gap: 8, blocked: (s) => !holds(area, s) }) || nearest(r, placed, { gap: 8 }) || [0, 0] : [0, 0]
      put(...sit(box, text, bx + step[0], by + step[1], box.height)); placed.push({ x1: r.x1 + step[0], x2: r.x2 + step[0], y1: r.y1 + step[1], y2: r.y2 + step[1] })
    }
    return `Drew a matrix with ${items.length} items`
  },

  // Who reports to whom, or what is made of what. The lowest level hangs under its parent
  // in a column, so a wide team still fits on the screen.
  async create_tree(doc, { title, nodes = [] }) {
    if (!nodes.length) throw new Error('Nothing given')
    const [x, y] = heading(doc, title), ids = makeNodes(doc, nodes), list = nodes.map((n) => ({ id: ids.get(n.id), up: ids.get(n.parent) })), kids = new Map(list.map((n) => [n.id, []])), DOWN = 58, SIDE = 34, IN = 34, NEXT = 18
    const isBelow = (id, other) => { for (let n = 0, p = id; p && n < 60; n++) { if (p === other) return true; p = list.find((q) => q.id === p)?.up } return false }
    const tops = list.filter((n) => { const p = n.up; if (!p || p === n.id || isBelow(p, n.id)) return true; kids.get(p).push(n.id); return false }).map((n) => n.id)
    // One width for all, so rows and columns line up.
    const wide = Math.max(...list.map((n) => doc.get(n.id).width)), tall = Math.max(...list.map((n) => doc.get(n.id).height))
    for (const n of list) { const e = doc.get(n.id), t = doc.textOf(e); doc.patch(e.id, { width: wide, height: tall }); if (t) doc.patch(t.id, { x: t.x + (wide - e.width) / 2, y: t.y + (tall - e.height) / 2 }) }
    const hangs = (id, deep) => deep > 0 && kids.get(id).length > 0 && kids.get(id).every((k) => !kids.get(k).length)
    const span = (id, deep = 0) => (!kids.get(id).length ? wide : hangs(id, deep) ? wide + IN : Math.max(wide, kids.get(id).reduce((w, k) => w + span(k, deep + 1) + SIDE, -SIDE)))
    const line = (from, to, path) => putArrow(doc, { id: doc.freeId(`${from}-to-${to}`), from, to, path, style: { endArrowhead: null, strokeColor: '#868e96' } })
    const place = (id, left, top, deep) => {
      const mine = kids.get(id)
      if (hangs(id, deep)) {
        moveTo(doc, id, left + wide / 2, top + tall / 2)
        mine.forEach((k, i) => { const cy = top + tall + 26 + i * (tall + NEXT) + tall / 2; moveTo(doc, k, left + IN + wide / 2, cy); line(id, k, [[left + IN / 2, top + tall], [left + IN / 2, cy], [left + IN, cy]]) })
        return left + wide / 2
      }
      let at = left + Math.max(0, (span(id, deep) - (mine.length ? mine.reduce((w, k) => w + span(k, deep + 1) + SIDE, -SIDE) : wide)) / 2)
      const mids = mine.map((k) => { const c = place(k, at, top + tall + DOWN, deep + 1); at += span(k, deep + 1) + SIDE; return c }), cx = mids.length ? (mids[0] + mids.at(-1)) / 2 : left + wide / 2
      moveTo(doc, id, cx, top + tall / 2)
      mine.forEach((k, i) => line(id, k, Math.abs(mids[i] - cx) < 2 ? [[cx, top + tall], [cx, top + tall + DOWN]] : [[cx, top + tall], [cx, top + tall + DOWN / 2], [mids[i], top + tall + DOWN / 2], [mids[i], top + tall + DOWN]]))
      return cx
    }
    let left = x
    for (const id of tops) { place(id, left, y, 0); left += span(id) + SIDE * 2 }
    doc.nodes = [...ids.values()]
    return `Drew ${list.length} boxes: ${doc.nodes.join(', ')}`
  },

  async icons(doc, { show = true, ids }) {
    if (ids?.length) need(doc, ids)
    let n = 0
    const done = new Map(), size = (e) => ({ x: e.x, y: e.y, width: e.width, height: e.height })
    for (const id of ids?.length ? hosts(doc, ids) : doc.shapes().map((e) => e.id)) { const el = doc.get(id), old = el && size(el); if (el && (show ? !iconOf(doc, el) && dress(doc, id) : undress(doc, id))) { n++; done.set(id, old) } }
    if (done.size) followEdges(doc, done)
    return n ? `${show ? 'Added' : 'Removed'} ${n} icons` : show ? 'No icon fits these' : 'There are no icons'
  },

  async add_shapes(doc, { nodes = [], edges = [] }) {
    // A neighbour given by its words is found. One that does not exist only costs the thing its
    // favourite place, never its place on the board.
    const known = (id) => !id || nodes.some((m) => m.id === id) || doc.get(id) ? id : doc.live().find((e) => (isShape(e) || isFrame(e)) && plain(doc.label(e)) === plain(id))?.id
    nodes = nodes.map((n) => ({ ...n, near: known(n.near), in: known(n.in) }))
    // Sent again with the same id and words, it is the one on the board, not a second one.
    const same = nodes.filter((n) => { const e = doc.get(n.id); return e && isShape(e) && plain(doc.label(e)) === plain(n.label) })
    nodes = nodes.filter((n) => !same.includes(n))
    // A step between two shapes takes over the arrow that joined them, whichever way it points.
    for (const n of nodes) {
      const [a, b] = (Array.isArray(n.between) ? n.between : []).map(known)
      if (!a || !b || a === b) continue
      const old = doc.arrows().find((x) => { const p = x.startBinding?.elementId, q = x.endBinding?.elementId; return (p === a && q === b) || (p === b && q === a) })
      if (!old) { n.near ||= a; continue }
      for (const [from, to] of [[old.startBinding.elementId, n.id], [n.id, old.endBinding.elementId]]) if (!edges.some((e) => e.from === from && e.to === to)) edges = [...edges, { from, to }]
    }
    const before = new Set(doc.live().map((e) => e.id))
    const ids = makeNodes(doc, nodes), asked = new Map(nodes.map((n) => [ids.get(n.id), n]))
    if (doc.live().some((e) => e.customData?.icon)) for (const id of ids.values()) dress(doc, id)
    const real = edges.map((e) => ({ ...e, from: ids.get(e.from) || e.from, to: ids.get(e.to) || e.to }))
    const placed = new Set(doc.live().filter((e) => before.has(e.id)).map((e) => e.id))
    // Park new shapes far away so they do not block each other while placing.
    for (const id of ids.values()) moveUnit(doc, id, -1e6, -1e6)
    let queue = [...ids.values()]
    // "Add a step between A and B": it takes the place of the arrow that joined them.
    const between = new Map()
    for (const id of queue) for (const p of real) for (const q of real) if (p.to === id && q.from === id && placed.has(p.from) && placed.has(q.to)) {
      const old = doc.arrows().find((a) => a.startBinding?.elementId === p.from && a.endBinding?.elementId === q.to)
      if (!old || between.has(id)) continue
      const [ax, ay] = center(doc.get(p.from)), [bx, by] = center(doc.get(q.to))
      between.set(id, { from: p.from, side: Math.abs(by - ay) > Math.abs(bx - ax) ? (by > ay ? 'below' : 'above') : bx > ax ? 'right' : 'left' })
      await OPS.delete_items(doc, { ids: [old.id] })
    }
    doc.soon = real
    const aside = () => new Set(queue), frameOf = (id) => (id && isFrame(doc.get(id) || {}) ? id : null)
    // Follow the direction the board already flows in.
    const flowsDown = (about) => { const flows = doc.arrows().filter((a) => a.startBinding && a.endBinding && a.points && (!about || [a.startBinding.elementId, a.endBinding.elementId].includes(about))); return flows.length ? flows.filter((a) => Math.abs(a.points.at(-1)[1]) > Math.abs(a.points.at(-1)[0])).length > flows.length / 2 : null }
    while (queue.length) {
      const about = (id) => { const n = asked.get(id), near = n.near && (ids.get(n.near) || n.near); return near && placed.has(near) ? near : null }
      const joined = (id) => real.find((e) => (e.to === id && placed.has(e.from)) || (e.from === id && placed.has(e.to)))
      const next = queue.find((id) => about(id) || joined(id)) || queue.find((id) => asked.get(id).in) || queue[0]
      if (isArea(doc, asked.get(next).in)) { putInArea(doc, next, asked.get(next).in, true); placed.add(next); queue = queue.filter((id) => id !== next); continue }
      const el = unit(doc, next), n = asked.get(next), link = joined(next), mid = between.get(next), anchor = mid?.from || about(next) || (link && (link.to === next ? link.from : link.to)), home = frameOf(n.in)
      if (anchor || home) {
        const a = anchor && doc.get(anchor), inside = home || (a && !isFrame(a) ? frameOf(a.frameId) : a ? new Room(doc).home.get(anchor) : null)
        const [x, y] = spotFor(doc, el.width, el.height, { anchor: a, side: mid?.side || n.side, force: !!mid, frame: inside, down: flowsDown(anchor) ?? flowsDown(), room: link ? arrowRoom(tag(link.label)) : GAP + 4, skip: aside() })
        moveUnit(doc, next, x, y); setFrame(doc, doc.get(next), inside)
      } else {
        // Nothing to attach to: loose items go in as one tidy block, near where you are looking.
        const loose = queue.filter((id) => !real.some((e) => e.from === id || e.to === id) && !asked.get(id).near && !asked.get(id).in)
        const batch = loose.includes(next) ? loose : [next], cols = Math.ceil(Math.sqrt(batch.length * 1.5))
        const w = Math.max(...batch.map((id) => unit(doc, id).width)) + 36, h = Math.max(...batch.map((id) => unit(doc, id).height)) + 36, W = Math.min(cols, batch.length) * w - 36, H = Math.ceil(batch.length / cols) * h - 36
        const [cx, cy] = spotFor(doc, W, H, { frame: null, skip: aside(), wish: before.size ? look : [W / 2, H / 2] })
        batch.forEach((id, i) => { moveUnit(doc, id, cx - W / 2 + (i % cols) * w + (w - 36) / 2, cy - H / 2 + Math.floor(i / cols) * h + (h - 36) / 2); setFrame(doc, doc.get(id), null); placed.add(id) })
        queue = queue.filter((id) => !batch.includes(id))
        continue
      }
      placed.add(next); queue = queue.filter((id) => id !== next)
    }
    settle(doc)
    for (const n of same) { const home = n.in || doc.get(n.near)?.frameId; if (home && doc.get(home) && home !== n.id && doc.get(n.id).frameId !== home) await OPS.move_items(doc, { ids: [n.id], into: home }) }
    makeEdges(doc, real)
    doc.soon = null
    doc.nodes = [...ids.values()]
    if (!doc.nodes.length && same.length) return `Moved ${same.map((n) => n.id).join(', ')}`
    return `Added ${[...ids.values()].join(', ')}`
  },

  async connect(doc, { edges = [] }) {
    need(doc, edges.flatMap((e) => [e.from, e.to]))
    const made = makeEdges(doc, edges)
    return `Connected ${made.length}`
  },

  async update_shapes(doc, { updates = [] }) {
    need(doc, updates.map((u) => u.id))
    // The colour of a table is the colour of its name. Its fields stay on white.
    updates = updates.flatMap((u) => (u.color && doc.get(u.id).customData?.rides ? [{ ...u, color: undefined }, ...(updates.some((o) => o.id === hostOf(doc, u.id) && o.color) ? [] : [{ id: hostOf(doc, u.id), color: u.color }])] : [u]))
    for (const u of updates) {
      const icon = undress(doc, u.id), el = doc.get(u.id)
      if (isFrame(el)) { if (u.label !== undefined) doc.patch(u.id, { name: String(u.label).slice(0, 80) }) }
      else if (isArrow(el)) {
        if (u.color) doc.patch(u.id, { strokeColor: (PALETTE[u.color] || PALETTE.none)[1] })
        if (u.label !== undefined && el.startBinding && el.endBinding) { const e = asEdge(doc, doc.get(u.id), u.label); putArrow(doc, { ...e, path: el.elbowed ? routed(doc, [e]).get(e.id) : null, style: styleOf(doc.get(u.id)) }) }
      } else if (el.type === 'text') {
        if (u.color) doc.patch(u.id, { strokeColor: (PALETTE[u.color] || PALETTE.none)[1] })
        if (u.label !== undefined) { const [t] = buildText({ id: el.id, text: u.label, x: el.x, y: el.y, fontSize: el.fontSize }); doc.put({ ...t, strokeColor: doc.get(u.id).strokeColor, version: doc.get(u.id).version + 1 }) }
      } else if (isShape(el) && (u.label !== undefined || u.shape)) {
        const [cx, cy] = center(el), old = doc.textOf(el), kind = el.customData?.kind || el.type, shape = u.shape || kind, was = { ...el }
        const [usual] = old && !u.shape ? buildNode({ id: 'x', label: doc.label(el), shape: kind, size: el.customData?.size }) : []
        // A size that is not the usual one was chosen, or belongs to a table: keep the width and let it grow downwards.
        if (usual && (Math.abs(usual.width - el.width) > 2 || Math.abs(usual.height - el.height) > 2)) refill(doc, el, u.label ?? doc.label(el), u.color, was)
        else {
          const [box, ...rest] = buildNode({ id: el.id, label: u.label ?? doc.label(el), shape, size: el.customData?.size, color: u.color || colorName(el), cx, cy }).sort((a) => (a.id === el.id ? -1 : 1))
          // In a column the top stays put, so the arrow coming in does not move.
          const ends = doc.arrowsAt(el.id).map((a) => doc.get(a.startBinding?.elementId === el.id ? a.endBinding?.elementId : a.startBinding?.elementId)).filter(Boolean).map(center)
          const drop = box.height > el.height && ends.length && ends.every(([x, y]) => Math.abs(y - cy) > Math.abs(x - cx)) ? (box.height - el.height) / 2 : 0
          for (const e of [box, ...rest]) { e.y += drop; e.frameId = el.frameId }
          if (old) doc.patch(old.id, { isDeleted: true })
          doc.put({ ...box, version: el.version + 1, groupIds: el.groupIds, frameId: el.frameId, link: el.link, locked: el.locked, customData: { ...el.customData, ...box.customData, ...(shape !== 'note' && shape !== 'code' ? { kind: undefined } : {}) }, boundElements: [...(box.boundElements || []), ...(el.boundElements || []).filter((b) => b.type === 'arrow')] }, ...rest.map((e) => ({ ...e, groupIds: el.groupIds })))
        }
        rerouteAround(doc, [el.id])
      } else if (u.color) {
        const [bg, stroke] = PALETTE[u.color] || PALETTE.none
        doc.patch(u.id, { backgroundColor: bg, strokeColor: stroke, fillStyle: 'solid' })
        for (const r of riders(doc, el)) doc.patch(r.id, { strokeColor: stroke })
      }
      if (icon && dress(doc, u.id, icon)) rerouteAround(doc, [u.id])
    }
    return `Updated ${updates.length}`
  },

  async delete_items(doc, { ids = [] }) {
    need(doc, ids)
    for (const id of hosts(doc, ids)) {
      const el = doc.get(id)
      if (!el) continue
      if (isFrame(el)) for (const e of doc.inside(id)) doc.patch(e.id, { frameId: null }) // the frame goes, its contents stay
      for (const x of [el, ...riders(doc, el), ...[el, ...riders(doc, el)].filter(isShape).flatMap((e) => doc.arrowsAt(e.id))]) {
        const t = doc.textOf(x)
        if (t) doc.patch(t.id, { isDeleted: true })
        doc.patch(x.id, { isDeleted: true })
        for (const b of [x.startBinding, x.endBinding]) { const s = b && doc.get(b.elementId); if (s) doc.patch(s.id, { boundElements: (s.boundElements || []).filter((r) => r.id !== x.id) }) }
      }
    }
    return `Deleted ${ids.length}`
  },
  // Brings deleted things back as they were, with the arrows whose other end is still there.
  async restore_items(doc, { ids = [] }) {
    const back = new Set(), dead = (id) => { const e = doc.map.get(id); return e?.isDeleted && !e.customData?.undone ? e : null }
    const find = (id) => dead(id) || lost(doc.all()).map((x) => dead(x.id)).find((e) => wordsOf(doc, e).toLowerCase() === String(id).toLowerCase())
    const revive = (e) => { back.add(e.id); doc.patch(e.id, { isDeleted: false, frameId: e.frameId && doc.get(e.frameId) ? e.frameId : null }); for (const b of e.boundElements || []) if (b.type === 'text' && dead(b.id)) doc.patch(b.id, { isDeleted: false }) }
    const wanted = [...new Set(ids.map(find))]
    if (!ids.length || wanted.some((e) => !e)) throw new Error(`Not among the deleted things. These can come back: ${lost(doc.all()).map((x) => x.id).join(', ') || 'none'}`)
    for (const e of wanted) { revive(e); if (!isArrow(e)) for (const r of doc.all()) if (r.isDeleted && r.customData?.rides && r.groupIds?.[0] && r.groupIds[0] === e.groupIds?.[0]) revive(r) }
    // Somebody may have taken the place since.
    settle(doc, new Set([...back].filter((id) => !isArrow(doc.get(id)) && !doc.get(id).containerId)))
    const arrows = doc.all().filter((a) => isArrow(a) && (back.has(a.id) || (a.isDeleted && !a.customData?.undone && [a.startBinding?.elementId, a.endBinding?.elementId].some((id) => back.has(id)))) && doc.get(a.startBinding?.elementId) && doc.get(a.endBinding?.elementId))
    const joined = (a) => doc.arrows().some((b) => b.id !== a.id && b.startBinding?.elementId === a.startBinding.elementId && b.endBinding?.elementId === a.endBinding.elementId)
    for (const a of arrows) { if (joined(a)) { if (back.has(a.id)) doc.patch(a.id, { isDeleted: true }); continue } if (doc.map.get(a.id).isDeleted) revive(doc.map.get(a.id)); for (const b of [a.startBinding, a.endBinding]) { const s = doc.get(b.elementId); if (!s.boundElements?.some((r) => r.id === a.id)) doc.patch(s.id, { boundElements: [...(s.boundElements || []), { id: a.id, type: 'arrow' }] }) } }
    reroute(doc, arrows.map((a) => doc.get(a.id)).filter(Boolean))
    return `Brought back ${wanted.length}`
  },
  async clear_board(doc) { for (const e of doc.live()) doc.patch(e.id, { isDeleted: true }); return 'Cleared' },

  async move_items(doc, { ids = [], direction, distance = 'medium', relative_to, side, into }) {
    need(doc, [...ids, ...(relative_to ? [relative_to] : []), ...(into ? [into] : [])])
    // Next to a frame, with no side named, means inside it.
    if (!into && !side && relative_to && (isFrame(doc.get(relative_to)) || isArea(doc, relative_to))) into = relative_to
    // Beside a frame there may be another frame. Landing in that one is never what was meant.
    if (!into && side && relative_to && isFrame(doc.get(relative_to)) && !ids.some((id) => isFrame(doc.get(id)))) {
      const f = doc.get(relative_to), u = unit(doc, hostOf(doc, ids[0])), [cx, cy] = center(f), dx = (f.width + u.width) / 2 + 80, dy = (f.height + u.height) / 2 + 80, x = cx + (side === 'left' ? -dx : side === 'right' ? dx : 0), y = cy + (side === 'above' ? -dy : side === 'below' ? dy : 0)
      const spot = { x1: x - u.width / 2, x2: x + u.width / 2, y1: y - u.height / 2, y2: y + u.height / 2 }, around = above(doc, relative_to)
      if (doc.frames().some((o) => !around.includes(o.id) && clash(spot, rectOf(o)))) into = relative_to
    }
    if (into && !isFrame(doc.get(into)) && !isArea(doc, into)) { relative_to = into; into = null }
    side ||= 'right'
    if (into) {
      ids = hosts(doc, ids).filter((id) => !isArrow(doc.get(id)) && id !== into)
      const left = new Set(ids)
      for (const id of ids) {
        const u = unit(doc, id)
        if (isArea(doc, into)) putInArea(doc, id, into)
        else { const [x, y] = spotFor(doc, u.width, u.height, { frame: into, down: true, room: GAP + 4, skip: left }); moveUnit(doc, id, x, y); if (!isFrame(doc.get(id))) setFrame(doc, doc.get(id), into) }
        left.delete(id)
      }
      settle(doc)
      rerouteAround(doc, ids.flatMap((id) => [id, ...riders(doc, doc.get(id)).map((e) => e.id)]))
      return `Moved ${ids.length}`
    }
    if (relative_to) relative_to = hostOf(doc, relative_to)
    ids = hosts(doc, ids).filter((id) => !isArrow(doc.get(id)) && id !== relative_to)
    if (relative_to) {
      const r = unit(doc, relative_to), [rx, ry] = center(r)
      let offset = 0
      for (const id of ids) {
        const e = unit(doc, id)
        if (side === 'left' || side === 'right') { moveUnit(doc, id, rx + (side === 'left' ? -1 : 1) * ((r.width + e.width) / 2 + 80), ry + offset); offset += e.height + 40 }
        else { moveUnit(doc, id, rx + offset, ry + (side === 'above' ? -1 : 1) * ((r.height + e.height) / 2 + 80)); offset += e.width + 40 }
      }
    } else {
      const d = { small: 60, medium: 180, large: 450 }[distance] || 180
      const way = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[direction] || [1, 0], step = new Map(ids.map((id) => [id, d]))
      // Landing on something? Carry on in the same direction until there is room, all together.
      const room = new Room(doc), mine = new Set(ids.flatMap((id) => room.cargo(id))), level = (id) => { const e = doc.get(id); return isFrame(e) ? room.home.get(id) : null }
      const others = room.bodies(level(ids[0]) ?? null).concat(...doc.frames().filter((f) => !mine.has(f.id)).map((f) => room.bodies(f.id).filter((b) => !b.frame))).filter((b) => !b.ids.some((id) => mine.has(id)) && !(b.frame && ids.some((id) => doc.get(id).frameId === b.id)))
      let far = d
      for (let n = 0; n < 40; n++) {
        const hit = ids.flatMap((id) => { const e = doc.get(id), b = isFrame(e) ? frameBox(e) : boxOf(e), at = { ...b, x1: b.x1 + way[0] * far, x2: b.x2 + way[0] * far, y1: b.y1 + way[1] * far, y2: b.y2 + way[1] * far }, c = [(at.x1 + at.x2) / 2, (at.y1 + at.y2) / 2]; return others.filter((o) => clash(at, o, 4) && !(o.frame && c[0] > o.x1 && c[0] < o.x2 && c[1] > o.y1 && c[1] < o.y2)).map((o) => (way[0] > 0 ? o.x2 + GAP - at.x1 : way[0] < 0 ? at.x2 + GAP - o.x1 : way[1] > 0 ? o.y2 + GAP - at.y1 : at.y2 + GAP - o.y1)) })
        if (!hit.length) break
        far += Math.max(...hit)
      }
      for (const id of ids) { const [cx, cy] = center(doc.get(id)); moveTo(doc, id, cx + way[0] * Math.min(far, d + 4000), cy + way[1] * Math.min(far, d + 4000)) }
    }
    const moved = ids.flatMap((id) => (isFrame(doc.get(id)) ? doc.inside(id).map((e) => e.id) : [id, ...riders(doc, doc.get(id)).map((e) => e.id)]))
    rerouteAround(doc, moved)
    // Put beside something, it joins that thing's frame.
    if (relative_to && !isFrame(doc.get(relative_to))) for (const id of ids) { if (!isFrame(doc.get(id))) setFrame(doc, doc.get(id), doc.get(relative_to).frameId || null) } else syncFrames(doc, moved)
    return `Moved ${ids.length}`
  },

  async arrange(doc, { direction }) {
    const arrows = doc.arrows().filter((a) => a.customData?.kind !== 'branch' && doc.get(a.startBinding?.elementId) && doc.get(a.endBinding?.elementId) && hostOf(doc, a.startBinding.elementId) !== hostOf(doc, a.endBinding.elementId))
    const from = (a) => hostOf(doc, a.startBinding.elementId), to = (a) => hostOf(doc, a.endBinding.elementId)
    const linked = new Set(arrows.flatMap((a) => [from(a), to(a)]))
    const shapes = doc.shapes().filter((s) => linked.has(s.id)).map((s) => ({ ...unit(doc, s.id), frameId: s.frameId }))
    if (!shapes.length) {
      const loose = doc.shapes().filter((s) => !s.customData?.rides).map((s) => unit(doc, s.id))
      if (!loose.length) return 'Nothing to arrange'
      const b = bounds(loose), cols = Math.ceil(Math.sqrt(loose.length * 1.5))
      const w = Math.max(...loose.map((e) => e.width)) + 36, h = Math.max(...loose.map((e) => e.height)) + 36
      loose.forEach((e, i) => moveUnit(doc, e.id, b.x + (i % cols) * w + w / 2, b.y + Math.floor(i / cols) * h + h / 2))
      return 'Arranged in a grid'
    }
    const b = bounds(shapes)
    const zones = doc.frames().map((f) => ({ id: f.id, ids: shapes.filter((s) => s.frameId === f.id).map((s) => s.id) })).filter((z) => z.ids.length)
    const { pos, paths, faults, zoom } = await layout(shapes, arrows.map((a) => ({ id: a.id, from: from(a), to: to(a), label: doc.label(a) })), direction, zones, view)
    // Notes and other loose things under the drawing stay right under it, however tall it becomes.
    const below = doc.live().filter((e) => !linked.has(hostOf(doc, e.id)) && e.type !== 'arrow' && !isFrame(e) && !e.frameId && !e.containerId && e.y >= Math.max(...shapes.map((s) => s.y + s.height))), low = Math.max(...[...pos].map(([id, p]) => p[1] + unit(doc, id).height / 2), ...[...paths.values()].flat().map((p) => p[1]))
    const shift = below.length && !doc.frames().length ? b.y + low + 80 - Math.min(...below.map((e) => e.y)) : 0
    if (shift) for (const e of below) { doc.patch(e.id, { y: e.y + shift }); const text = doc.textOf(e); if (text) doc.patch(text.id, { y: text.y + shift }) }
    for (const [id, [cx, cy]] of pos) moveUnit(doc, id, cx + b.x, cy + b.y)
    for (const a of arrows) { const path = paths.get(a.id)?.map(([x, y]) => [x + b.x, y + b.y]); putArrow(doc, { ...asEdge(doc, a), ...(path?.length > 1 ? { from: piece(doc, from(a), path[0]), to: piece(doc, to(a), path.at(-1)) } : {}), path, style: styleOf(a) }) }
    doc.faults = { ...faults, zoom: Math.round(zoom * 100) / 100 }
    refitFrames(doc)
    return 'Arranged'
  },

  async group_into_columns(doc, { columns = [] }) {
    need(doc, columns.flatMap((c) => c.ids || []))
    columns = columns.map((c) => ({ ...c, ids: hosts(doc, c.ids || []) }))
    const members = new Set(columns.flatMap((c) => c.ids))
    const hide = new Set([...members].flatMap((id) => [id, doc.textOf(doc.get(id))?.id]))
    const others = doc.live().filter((e) => !hide.has(e.id) && !isArrow(e))
    const b = bounds([...members].map((id) => doc.get(id)))
    // Regroup in place when that will not cover anything else.
    const wide = columns.length * 260, tall = Math.max(...columns.map((c) => (c.ids || []).length)) * 150 + 60
    const blocked = !b || others.some((e) => !e.containerId && e.x < b.x + wide && e.x + e.width > b.x && e.y < b.y + tall && e.y + e.height > b.y)
    let [x, y] = blocked ? freeSpot(doc) : [b.x, b.y]
    for (const c of columns) {
      const els = c.ids.map((id) => unit(doc, id))
      const head = buildText({ id: doc.freeId(`heading-${c.title}`), text: c.title, x, y, fontSize: 24 })
      doc.put(...head)
      const w = Math.max(170, head[0].width, ...els.map((e) => e.width))
      let cy = y + 58
      for (const e of els) { moveUnit(doc, e.id, x + w / 2, cy + e.height / 2); cy += e.height + 24 }
      x += w + 60
    }
    rerouteAround(doc, members)
    refitFrames(doc)
    return `Grouped into ${columns.length} columns`
  },

  async frame(doc, { name, ids = [] }) {
    need(doc, ids)
    const frames = ids.filter((id) => isFrame(doc.get(id))), keys = new Set(ids.map((id) => keyOf(doc.get(id))).filter(Boolean))
    // One cell of a table brings the whole table.
    for (const e of solid(doc)) if (keys.has(keyOf(e)) && !ids.includes(e.id)) ids = [...ids, e.id]
    const loose = ids.filter((id) => !isFrame(doc.get(id)) && !isArrow(doc.get(id)) && !doc.get(id).containerId), homes = new Set(loose.map((id) => doc.get(id).frameId || null))
    if (!frames.length && homes.size > 1) {
      // They sit in different frames, so one frame cannot go round them where they are. They move out, side by side.
      const groups = gather(loose.map((id) => ({ ...boxOf(doc.get(id)), key: keyOf(doc.get(id)) })), touching).map((g) => ({ ids: g.map((x) => x.id), ...union(g) })).sort((a, b) => a.x1 - b.x1), gone = new Set(loose)
      const W = groups.reduce((n, g) => n + g.x2 - g.x1 + LINK, -LINK), H = Math.max(...groups.map((g) => g.y2 - g.y1)), all = union(groups)
      const [cx, cy] = spotFor(doc, W + FRAME_PAD * 2, H + FRAME_PAD * 2 + TITLE, { frame: null, skip: gone, wish: [(all.x1 + all.x2) / 2, (all.y1 + all.y2) / 2] })
      let x = cx - W / 2
      for (const g of groups) { const dx = x - g.x1, dy = cy + TITLE / 2 - (g.y1 + g.y2) / 2; for (const id of g.ids) { const [a, b] = center(doc.get(id)); setFrame(doc, doc.get(id), null); moveTo(doc, id, a + dx, b + dy) } x += g.x2 - g.x1 + LINK }
      rerouteAround(doc, gone)
    }
    const els = ids.map((id) => doc.get(id)).filter((e) => !isFrame(e))
    // Arrows between framed shapes belong inside too.
    const all = new Set(els.map((e) => e.id))
    for (const a of doc.arrows()) if (all.has(a.startBinding?.elementId) && all.has(a.endBinding?.elementId)) { els.push(a); all.add(a.id) }
    // A loose title the frame or its label would run through comes along.
    const edge = frames.length ? null : bounds(els)
    if (edge) for (const t of doc.live()) {
      if (t.type !== 'text' || t.containerId || t.frameId || all.has(t.id)) continue
      const x1 = edge.x - FRAME_PAD, x2 = edge.x + edge.w + FRAME_PAD, y1 = edge.y - FRAME_PAD - 30, y2 = edge.y + edge.h + FRAME_PAD
      if (t.x < x2 && t.x + t.width > x1 && t.y < y2 && t.y + t.height > y1) { els.push(t); all.add(t.id) }
    }
    const id = doc.freeId(`frame-${name || 'new'}`)
    const [x, y] = els.length || frames.length ? [0, 0] : freeSpot(doc)
    makeFrame(doc, id, name, els, x, y)
    if (frames.length) wrapFrame(doc, doc.get(id), [...els, ...frames.map((f) => { const b = frameBox(doc.get(f)); return { x: b.x1, y: b.y1, width: b.x2 - b.x1, height: b.y2 - b.y1 } })], true)
    return `Framed ${ids.length} items as ${id}`
  },

  async resize(doc, { ids = [], scale, width, height, angle }) {
    need(doc, ids)
    for (const id of hosts(doc, ids)) {
      const icon = undress(doc, id), el = doc.get(id), [cx, cy] = center(el)
      if (isArrow(el) && el.startBinding) continue // arrows follow their shapes
      const k = Math.min(20, Math.max(0.05, Number(scale) || 1))
      const w = Math.max(10, Number(width) || el.width * k), h = Math.max(10, Number(height) || el.height * k)
      const turn = angle === undefined ? {} : { angle: (((Number(angle) % 360) + 360) % 360) * (Math.PI / 180) }
      if (el.type === 'text') {
        const f = scale ? k : height ? h / el.height : w / el.width
        const [t] = buildText({ id, text: el.originalText || el.text, x: el.x, y: el.y, fontSize: Math.max(4, el.fontSize * f) })
        doc.patch(id, { fontSize: t.fontSize, width: t.width, height: t.height, x: cx - t.width / 2, y: cy - t.height / 2, ...turn })
      } else if (el.points) {
        const b = bounds([el]), fx = w / (b.w || 1), fy = h / (b.h || 1), points = el.points.map(([x, y]) => [x * fx, y * fy])
        doc.patch(id, { points, width: b.w * fx, height: b.h * fy, ...turn })
      } else {
        const t = doc.textOf(el)
        let size = { width: w, height: h }
        if (t) {
          // Let Excalidraw wrap the label for the new width.
          const made = convertToExcalidrawElements([{ type: el.type, id: 'x', x: 0, y: 0, width: w, height: h, label: { text: t.originalText || t.text, fontSize: scale ? Math.max(8, t.fontSize * k) : t.fontSize, fontFamily: t.fontFamily } }], { regenerateIds: false })
          const box = made.find((e) => e.id === 'x'), label = made.find((e) => e.containerId === 'x')
          size = { width: box.width, height: box.height }
          doc.patch(t.id, { text: label.text, fontSize: label.fontSize, width: label.width, height: label.height, x: cx - box.width / 2 + label.x - box.x, y: cy - box.height / 2 + label.y - box.y, ...turn })
        }
        doc.patch(id, { ...size, x: cx - size.width / 2, y: cy - size.height / 2, ...turn })
        if (icon && !turn.angle) dress(doc, id, icon)
      }
    }
    rerouteAround(doc, ids)
    syncFrames(doc, ids.filter((id) => !isFrame(doc.get(id))))
    return `Resized ${ids.length}`
  },

  async draw(doc, { items = [] }) {
    if (!items.length) throw new Error('Nothing to draw')
    const made = []
    for (const it of items) {
      const near = it.near && doc.get(it.near)
      const place = (w, h) => {
        if (!near) return it.at?.length === 2 ? [it.at[0] - w / 2, it.at[1] - h / 2] : freeSpot(doc)
        const [cx, cy] = center(near)
        return { above: [cx - w / 2, near.y - h - 16], left: [near.x - w - 20, cy - h / 2], right: [near.x + near.width + 20, cy - h / 2] }[it.side] || [cx - w / 2, near.y + near.height + 16]
      }
      const stroke = (PALETTE[it.color] || PALETTE.none)[1]
      if (it.type === 'text') {
        const id = doc.freeId(it.id || `text-${String(it.text).slice(0, 20)}`)
        const [t] = buildText({ id, text: it.text || ' ', x: 0, y: 0, fontSize: { small: 16, medium: 20, large: 28, heading: 40 }[it.size] || 20 })
        let [x, y] = place(t.width, t.height)
        const frame = near && !isFrame(near) ? near.frameId || null : null, r = { x1: x, y1: y, x2: x + t.width, y2: y + t.height }, list = new Room(doc).bodies(frame)
        if (list.some((b) => clash(r, b, 2) && !holds(b, r))) { const step = nearest(r, list, { gap: 14 }); if (step) { x += step[0]; y += step[1] } }
        doc.put({ ...t, x, y, strokeColor: stroke, frameId: frame }); made.push(id)
        continue
      }
      const pts = (it.points || []).filter((p) => Array.isArray(p) && p.every(Number.isFinite)).slice(0, 400)
      if (pts.length < 2) throw new Error('Lines need at least two points')
      const id = doc.freeId(it.id || it.type)
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
      const size = { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
      const points = pts.map((p) => [p[0] - pts[0][0], p[1] - pts[0][1]])
      const [base] = convertToExcalidrawElements([{ type: it.type === 'arrow' ? 'arrow' : 'line', id, x: pts[0][0], y: pts[0][1], ...size, points, strokeColor: stroke, strokeWidth: 2, roughness: 1 }], { regenerateIds: false })
      doc.put(it.type === 'freehand'
        ? { ...base, type: 'freedraw', x: pts[0][0], y: pts[0][1], ...size, points, pressures: [], simulatePressure: true, lastCommittedPoint: null, roundness: null }
        : { ...base, x: pts[0][0], y: pts[0][1], ...size, points, roundness: it.curved ? { type: 2 } : null })
      made.push(id)
    }
    syncFrames(doc, made.filter((id) => !doc.get(id).frameId))
    return `Drew ${made.join(', ')}`
  },

  // Repairs what is wrong and leaves the rest where it is.
  async fix_layout(doc) {
    doc.pins = new Set() // asked for, so things you dragged may move as well
    const first = problems(doc)
    if (!first.length) return 'Nothing overlaps'
    const force = new Set()
    // A shape stranded in one frame while everything it is joined to is in another goes home.
    for (const { kind, ids } of first) if (kind !== 'arrow') for (const id of ids) {
      const el = doc.get(id)
      if (!el || isFrame(el) || isArrow(el) || pinned(doc, el)) continue
      const kin = doc.arrowsAt(id).map((a) => doc.get(a.startBinding?.elementId === id ? a.endBinding?.elementId : a.startBinding?.elementId)).filter(Boolean), homes = new Set(kin.map((k) => k.frameId || null))
      const to = [...homes][0]
      if (homes.size !== 1 || !to || to === el.frameId || !first.some((p) => p.ids.includes(id) && p.kind === 'overlap')) continue
      setFrame(doc, el, null); const [x, y] = spotFor(doc, el.width, el.height, { anchor: kin[0], frame: to, down: true, room: Math.max(LINK, ...doc.arrowsAt(id).map((a) => arrowRoom(doc.label(a)))), skip: new Set([id]) })
      moveTo(doc, id, x, y); setFrame(doc, doc.get(id), to); force.add(id)
    }
    for (let n = 0; n < 14; n++) {
      const left = problems(doc).filter((p) => p.kind !== 'arrow')
      if (!left.length) break
      const size = (id) => { const e = doc.get(id); return pinned(doc, e) ? Infinity : area(e) }
      const [p] = left
      if (p.kind === 'overlap') force.add(size(p.ids[0]) >= size(p.ids[1]) ? p.ids[0] : p.ids[1]); else force.add(p.ids[0])
      const step = settle(doc, new Set([force.size ? [...force].at(-1) : p.ids[0]]))
      if (!step.size && p.kind === 'overlap') settle(doc, new Set(p.ids))
    }
    const lines = problems(doc).filter((p) => p.kind === 'arrow').map((p) => doc.get(p.ids[0]))
    reroute(doc, [...new Set([...force].flatMap((id) => doc.arrowsAt(id)))].map((a) => doc.get(a.id)).concat(lines.filter((a) => !force.has(a.id))))
    for (const p of problems(doc)) doc.touched.add(p.ids[0])
    unblock(doc)
    return `Fixed ${first.length} problem${first.length > 1 ? 's' : ''}`
  },
  // After something Excalidraw did itself, such as a duplicate.
  async make_room(doc, { ids = [], block }) {
    const els = ids.map((id) => doc.get(id)).filter((e) => e && !e.containerId && !(isArrow(e) && (e.startBinding || e.endBinding)))
    if (!els.length) return 'Nothing to do'
    if (block) {
      for (const id of ids) { const e = doc.get(id); if (e) doc.patch(id, { customData: { ...e.customData, mine: true } }) } // our copy, not something you drew
      // A copy lands almost on top of the original. Move it, whole, to the nearest free place.
      const mine = new Set(els.map((e) => e.id)), frame = els[0].frameId || null, box = union(els.map((e) => (isFrame(e) ? frameBox(e) : boxOf(e)))), step = nearest(box, new Room(doc).bodies(isFrame(els[0]) ? null : frame).filter((b) => !b.ids.some((id) => mine.has(id))))
      if (step) { for (const e of els) { const [x, y] = center(doc.get(e.id)); if (!e.frameId || !mine.has(e.frameId)) moveTo(doc, e.id, x + step[0], y + step[1]) } rerouteAround(doc, mine) }
    }
    settle(doc, mineOnly(els))
    return 'Made room'
  },

  async set_link(doc, { ids = [], url }) {
    need(doc, ids)
    const link = url ? (/^(https?:|mailto:)/i.test(url) ? url : `https://${url}`) : null
    if (link && !/^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(link)) throw new Error('That is not a web address')
    for (const id of ids) doc.patch(id, { link })
    return link ? 'Linked' : 'Link removed'
  },
}

// Text is measured with the real font. Measure too early and labels get clipped.
let fonts
const fontsReady = () => (fonts ||= Promise.race([document.fonts.load('20px Excalifont', 'Aa0?'), new Promise((r) => setTimeout(r, 3000))]).catch(() => {}))

// ---- pieces for tables, timelines, charts and the like
function heading(doc, title) {
  const [x, y] = freeSpot(doc)
  if (!title) return [x, y]
  const t = buildText({ id: doc.freeId('title'), text: title, x, y })
  doc.put(...t)
  return [x, y + t[0].height + 32]
}
// A box of a set width whose text wraps, and which grows downwards when it must.
function textBox({ id, text, width: full, minHeight = 60, fill = 'transparent', stroke = INK, fontSize = 16, align = 'center', round }) {
  const inset = align === 'left' ? 8 : 4, width = full - inset * 2
  const els = convertToExcalidrawElements([{ type: 'rectangle', id, x: 0, y: 0, width, height: minHeight, backgroundColor: fill, strokeColor: stroke, fillStyle: 'solid', strokeWidth: round ? 2 : 1, roughness: round ? 1 : 0, roundness: round ? { type: 3 } : null, label: { text: String(text ?? '').replace(/\\n/g, '\n').trim() || ' ', fontSize, textAlign: align, strokeColor: INK } }], { regenerateIds: false })
  const box = els.find((e) => e.id === id), label = els.find((e) => e.containerId === id)
  return [{ ...box, width: full }, { ...label, x: label.x + inset }]
}
const sit = (box, text, x, y, height) => [{ ...box, x, y, height }, { ...text, x: text.x - box.x + x, y: y + (height - text.height) / 2 }]
function plainLine(id, pts, look = {}, type = 'line') {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), size = { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }, points = pts.map((p) => [p[0] - pts[0][0], p[1] - pts[0][1]])
  const [e] = convertToExcalidrawElements([{ type, id, x: pts[0][0], y: pts[0][1], ...size, points, strokeWidth: 2, roughness: 0, ...look }], { regenerateIds: false })
  return [{ ...e, x: pts[0][0], y: pts[0][1], ...size, points, roundness: null, ...(type === 'line' ? { endArrowhead: null } : {}) }]
}
const mineOnly = (els) => new Set(els.map((e) => e.id))
// New words in a box whose width must stay. A table row grows as one, and the rows below follow.
function refill(doc, el, label, color, was) {
  const t = doc.textOf(el), text = String(label).replace(/\\n/g, '\n').trim() || ' ', pad = t && t.textAlign === 'left' ? 8 : 0
  const made = convertToExcalidrawElements([{ type: el.type, id: 'x', x: 0, y: 0, width: el.width - pad * 2, height: 20, label: { text, fontSize: t?.fontSize || 18, fontFamily: t?.fontFamily, textAlign: t?.textAlign || 'center' } }], { regenerateIds: false })
  const box = made.find((e) => e.id === 'x'), words = made.find((e) => e.containerId === 'x'), height = Math.max(el.height, box.height)
  const paint = color ? { backgroundColor: (PALETTE[color] || PALETTE.none)[0], ...(el.customData?.part ? {} : { strokeColor: (PALETTE[color] || PALETTE.none)[1] }), fillStyle: 'solid' } : {}
  const set = (e, y, h) => { const m = doc.textOf(e); doc.patch(e.id, { y, height: h }); if (m) doc.patch(m.id, { y: y + (h - m.height) / 2 }) }
  doc.patch(el.id, { ...paint, height })
  const spot = { text: words.text, originalText: text, width: words.width, height: words.height, x: el.x + pad + words.x - box.x, y: el.y + (height - words.height) / 2 }
  if (t) doc.patch(t.id, spot)
  const by = height - was.height
  if (by < 1) return
  const mates = gather(solid(doc).filter((e) => (e.frameId || null) === (el.frameId || null)).map((e) => ({ ...boxOf(e.id === el.id ? was : e), el: e, key: keyOf(e) })), touching).find((g) => g.some((x) => x.id === el.id)) || []
  for (const { el: e } of mates) {
    if (e.id === el.id) continue
    if (Math.abs(e.y - was.y) < 1 && Math.abs(e.height - was.height) < 1) set(doc.get(e.id), e.y, height)
    else if (e.y >= was.y + was.height - 2) set(doc.get(e.id), e.y + by, e.height)
  }
}
const wrapWords = (text, most) => text.split(/\s+/).reduce((lines, w) => { const last = lines.at(-1); if (last && last.length + w.length + 1 <= most) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w); return lines }, []).join('\n')
// A curved arrow through these points, tied to both shapes.
function curve(doc, id, from, to, pts) {
  const [e] = plainLine(id, pts, { strokeColor: INK, roughness: 1, endArrowhead: 'arrow' }, 'arrow')
  doc.put({ ...e, roundness: { type: 2 }, elbowed: false, startBinding: { elementId: from, focus: 0, gap: 8 }, endBinding: { elementId: to, focus: 0, gap: 8 } })
  for (const n of [from, to]) doc.patch(n, { boundElements: [...(doc.get(n).boundElements || []), { id, type: 'arrow' }] })
}
// The curved line between two parts of a mind map.
function branch(doc, id, from, to, strokeColor) {
  const a = doc.get(from), b = doc.get(to)
  if (!a || !b) return
  const dir = b.x + b.width / 2 > a.x + a.width / 2 ? 1 : -1, p = [a.x + (dir > 0 ? a.width : 0), a.y + a.height / 2], q = [b.x + (dir > 0 ? 0 : b.width), b.y + b.height / 2], bend = (q[0] - p[0]) * 0.35
  const old = doc.map.get(id), [e] = plainLine(id, Math.abs(p[1] - q[1]) < 3 ? [p, q] : [p, [p[0] + bend, p[1] + (q[1] - p[1]) * 0.18], [q[0] - bend, q[1] - (q[1] - p[1]) * 0.18], q], { strokeColor, endArrowhead: null }, 'arrow')
  doc.put({ ...e, version: (old?.version || 0) + 1, roundness: { type: 2 }, elbowed: false, endArrowhead: null, customData: { kind: 'branch' }, startBinding: { elementId: from, focus: 0, gap: 1 }, endBinding: { elementId: to, focus: 0, gap: 1 } })
  for (const n of [from, to]) { const el = doc.get(n); if (!el.boundElements?.some((r) => r.id === id)) doc.patch(n, { boundElements: [...(el.boundElements || []), { id, type: 'arrow' }] }) }
}

// ---- the drawing as it is being written
const FORMS = ['create_table', 'create_timeline', 'create_sequence', 'create_chart', 'create_mind_map', 'create_schema', 'create_swimlanes', 'create_matrix', 'create_tree']
const COLS = 4, CELL = 280
// Shapes appear in a tidy grid as soon as the agent has named them. The real layout
// needs every arrow, so they move to their places once, at the end. `was` keeps each
// shape where it was first put. Returns elements to show, or null when there is nothing yet.
export async function sketch(elements, name, args, was) {
  await fontsReady()
  const doc = new Doc(elements), known = new Set(elements.map((e) => e.id)), draft = (els) => els.map((e) => ({ ...e, customData: { ...e.customData, draft: true } }))
  if (name === 'create_cycle') return null // its places are only known once every step is
  if (FORMS.includes(name)) {
    doc.draft = true
    try { await OPS[name](doc, args) } catch { return null }
    return draft(doc.live().filter((e) => !known.has(e.id)))
  }
  const nodes = args.nodes || []
  if (!nodes.length || (name === 'add_shapes' && nodes.some((n) => n.shape !== 'note'))) return null
  if (!was.origin) { was.origin = freeSpot(doc); was.low = Array(COLS).fill(0); was.at = [] }
  const [x, y] = was.origin, made = []
  if (args.title) made.push(...buildText({ id: 'draft-title', text: args.title, x, y }))
  nodes.forEach((n, i) => {
    if (!was.at[i]) { const els = buildNode({ ...n, id: `draft-${i}` }), h = els[0].height, c = i % COLS; was.at[i] = [x + c * CELL + CELL / 2, y + 80 + was.low[c] + h / 2]; was.low[c] += h + 44; was.els = [...(was.els || []), els] }
    const [cx, cy] = was.at[i]
    made.push(...was.els[i].map((e) => ({ ...e, x: e.x + cx, y: e.y + cy })))
  })
  return draft(made)
}

// Runs one operation. Returns the new elements plus what is needed to undo it.
// Table cells, chart bars and the like only make sense together, so they get a common mark.
const WHOLE = new Set(['create_table', 'create_timeline', 'create_sequence', 'create_chart', 'create_matrix'])
const CALM = new Set(['connect', 'clear_board', 'set_link', 'delete_items', 'fix_layout', 'make_room'])
export async function applyOp(elements, name, args, pins) {
  await fontsReady()
  const doc = new Doc(elements, pins)
  const result = await OPS[name](doc, args || {})
  if (WHOLE.has(name)) { const part = `part-${Math.random().toString(36).slice(2, 9)}`; for (const id of doc.touched) if (!doc.was.has(id)) { const e = doc.get(id); if (e) doc.map.set(id, { ...e, customData: { ...e.customData, part } }) } }
  const mine = [...doc.touched]
  if (!CALM.has(name)) settle(doc)
  if (!['clear_board', 'set_link', 'delete_items'].includes(name)) unblock(doc)
  const before = doc.was
  const changed = [...doc.touched], did = new Set(mine), left = problems(doc).filter((p) => p.ids.some((id) => doc.touched.has(id)))
  return { elements: doc.all(), result, changed, moved: changed.filter((id) => !did.has(id)), left, nodes: doc.nodes, faults: doc.faults, undo: changed.map((id) => ({ id, before: before.get(id) || null })) }
}

// Reverts only the elements the agent touched, leaving the user's own edits alone.
export function revert(elements, undo) {
  const map = new Map(elements.map((e) => [e.id, e]))
  for (const { id, before } of undo) {
    const now = map.get(id)
    if (before) map.set(id, { ...bump(before, {}), version: (now?.version || before.version) + 1 })
    else if (now) map.set(id, bump(now, { isDeleted: true, customData: { ...now.customData, undone: true } })) // never "deleted by the user"
  }
  const all = [...map.values()]
  if (!undo.order) return all
  const at = new Map(undo.order.map((id, i) => [id, i]))
  return all.sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9))
}

// What an Excalidraw action changed, in the same form applyOp gives, so "undo"
// treats both alike.
export function changes(was, now) {
  const old = new Map(was.map((e) => [e.id, e]))
  const undo = now.filter((e) => { const o = old.get(e.id); return !o || o.version !== e.version || o.versionNonce !== e.versionNonce }).map((e) => ({ id: e.id, before: old.get(e.id) || null }))
  const order = was.map((e) => e.id), after = now.map((e) => e.id).filter((id) => old.has(id))
  if (order.some((id, i) => id !== after[i])) undo.order = order
  return undo
}

// Things that were on the board and were deleted, latest first.
const wordsOf = (doc, e) => { const t = e.boundElements?.map((b) => doc.map.get(b.id)).find((x) => x?.type === 'text'); return String(isFrame(e) ? e.name || 'Frame' : e.type === 'text' ? e.originalText || e.text || '' : t?.originalText || t?.text || '').replace(/\s+/g, ' ').trim() }
export function lost(elements, most = 10) {
  const doc = new Doc(elements), name = (id) => { const e = doc.map.get(id); return e && wordsOf(doc, e) }
  return elements.filter((e) => e.isDeleted && !e.containerId && !e.customData?.undone && !e.customData?.draft && !e.customData?.rides && (isShape(e) || isFrame(e) || e.type === 'text') && wordsOf(doc, e)).sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, most)
    .map((e) => ({ id: e.id, words: wordsOf(doc, e).slice(0, 80), arrows: elements.filter((a) => isArrow(a) && a.isDeleted && !a.customData?.undone && [a.startBinding?.elementId, a.endBinding?.elementId].includes(e.id)).map((a) => `${name(a.startBinding?.elementId) || '?'} -> ${name(a.endBinding?.elementId) || '?'}`).slice(0, 6) }))
}

// What the agent sees: the board as you would describe it, never raw Excalidraw JSON.
// One line per thing, grouped by frame and in reading order.
export function describe(elements, selected = {}, recent = [], { pins, seen } = {}) {
  const doc = new Doc(elements, pins), room = new Room(doc), r = Math.round, out = [], ids = (list, most = 40) => list.slice(0, most).join(', ') + (list.length > most ? ` and ${list.length - most} more` : '')
  const words = (e) => JSON.stringify(String(doc.label(e) || '').slice(0, 240)), order = (a, b) => (Math.abs(a.y1 - b.y1) < 30 ? a.x1 - b.x1 : a.y1 - b.y1)
  const at = (b) => `${r(b.x1)},${r(b.y1)} ${r(b.x2 - b.x1)}x${r(b.y2 - b.y1)}`, hidden = [], hand = []
  let left = 220
  const sides = (b, others) => Object.entries({ right: { x1: b.x2 + 10, x2: b.x2 + 260, y1: b.y1, y2: b.y2 }, below: { x1: b.x1, x2: b.x2, y1: b.y2 + 10, y2: b.y2 + 200 }, left: { x1: b.x1 - 260, x2: b.x1 - 10, y1: b.y1, y2: b.y2 }, above: { x1: b.x1, x2: b.x2, y1: b.y1 - 200, y2: b.y1 - 10 } }).filter(([, z]) => !others.some((o) => o.id !== b.id && clash(z, o))).map(([k]) => k)
  const write = (level, deep) => {
    const list = room.bodies(level).sort(order), pad = '  '.repeat(deep)
    for (const b of list) {
      if (seen && !clash(b, seen)) hidden.push(b.id)
      if (b.frame) {
        const f = doc.get(b.id), free = sides(b, list)
        out.push(`${pad}FRAME ${b.id} ${words(f)} | ${at(rectOf(f))} | free beside it: ${free.join(', ') || 'none'}`)
        write(b.id, deep + 1)
        continue
      }
      const cells = b.ids.map((id) => doc.get(id)).filter((e) => e.customData?.kind !== 'mark' && !isArrow(e) && e.type !== 'line')
      if (cells.length > 3 && cells.filter((e) => e.type === 'rectangle').length >= cells.length - 1) {
        // A table: one line a row.
        out.push(`${pad}TABLE | ${at(b)} | to put something beside it, use one of its cells for near`)
        const rows = new Map()
        for (const e of cells.map((c) => ({ ...boxOf(c), el: c })).sort((p, q) => p.y1 - q.y1 || p.x1 - q.x1)) { const k = [...rows.keys()].find((y) => Math.abs(y - e.y1) < 2) ?? e.y1; rows.set(k, [...(rows.get(k) || []), e]) }
        for (const row of rows.values()) { left -= row.length; out.push(`${pad}  ${row.sort((p, q) => p.x1 - q.x1).map(({ el: e }) => `${e.id} ${words(e)}${colorName(e) === 'none' ? '' : ` ${colorName(e)}`}`).join(' ; ')}`) }
        continue
      }
      for (const e of b.ids.map((id) => doc.get(id)).sort((p, q) => order(boxOf(p), boxOf(q)))) {
        if (e.customData?.kind === 'mark' || --left < 0) continue
        if (pinned(doc, e)) hand.push(e.id)
        const color = colorName(e), said = isShape(e) || e.type === 'text' ? ` ${words(e)}` : ''
        out.push(`${pad}${e.id} | ${e.customData?.kind || e.type}${said} | ${at(boxOf(e))}${[color !== 'none' && color, e.locked && 'locked', e.link && `link ${e.link}`].filter(Boolean).map((x) => ` | ${x}`).join('')}`)
      }
    }
  }
  write(null, 0)
  if (left < 0) out.push(`(${-left} more things not listed)`)
  const arrows = doc.arrows().filter((a) => !a.groupIds?.length || a.startBinding || a.endBinding).slice(0, 300).map((a) => `${a.id}: ${a.startBinding?.elementId || `[${r(a.x)},${r(a.y)}]`} -> ${a.endBinding?.elementId || `[${r(a.x + a.points.at(-1)[0])},${r(a.y + a.points.at(-1)[1])}]`}${doc.label(a) ? ` ${words(a)}` : ''}${a.strokeStyle && a.strokeStyle !== 'solid' ? ` ${a.strokeStyle}` : ''}`)
  const gone = lost(elements), wrong = problems(doc), cards = doc.shapes().filter((e) => e.customData?.rides), areas = doc.live().filter((e) => e.customData?.area)
  return [
    out.length ? 'Each line: id | kind "words" | left,top width x height | extras. Things inside a frame are indented under it. y grows downwards.' : 'The board is empty.', ...out,
    arrows.length && `ARROWS\n${arrows.join('\n')}`,
    cards.length && `TABLES OR CLASSES: ${[...new Set(cards.map((e) => hostOf(doc, e.id)))].join(', ')}. Another one is a single add_shapes node with fields, plus an edge with its kind. To change what one lists, send all its lines to its -fields or -methods part with update_shapes.`,
    areas.length && `AREAS: ${areas.map((e) => `${e.id} "${e.customData.area}"`).join(', ')}. To put something in one, use its id for in (add_shapes) or into (move_items).`,
    `SELECTED: ${ids(Object.keys(selected).filter((id) => selected[id] && doc.get(id) && !doc.get(id).customData?.icon)) || 'nothing'}`,
    recent.length && `CHANGED LAST: ${ids(recent.filter((id) => doc.get(id) && !doc.get(id).containerId), 20) || 'nothing'}`,
    hand.length && `PLACED BY THE USER (move only when asked): ${ids(hand)}`,
    gone.length && `DELETED EARLIER (restore_items brings them back with their arrows): ${gone.map((g) => `${g.id} "${g.words}"${g.arrows.length ? ` (${g.arrows.join(', ')})` : ''}`).join('; ')}`,
    hidden.length && `OFF SCREEN: ${ids(hidden)}`,
    wrong.length && `PROBLEMS NOW: ${wrong.slice(0, 8).map((p) => p.text).join('; ')}. fix_layout repairs these.`,
  ].filter(Boolean).join('\n')
}
// Another tab in a few lines: what is on it and what is joined to what.
export function outline(elements) {
  const doc = new Doc(elements), name = (id) => doc.get(id) && doc.label(doc.get(id)).replace(/\s+/g, ' ')
  return { things: brief(elements), arrows: doc.arrows().map((a) => [name(a.startBinding?.elementId), name(a.endBinding?.elementId), doc.label(a)]).filter(([a, b]) => a && b).slice(0, 60).map(([a, b, l]) => `${a} -> ${b}${l ? ` (${l})` : ''}`) }
}
// The same checks the layout uses, on whatever is on the board now.
export function audit(elements) {
  const doc = new Doc(elements), arrows = doc.arrows().filter((a) => a.elbowed && a.startBinding && a.endBinding)
  return inspect(solid(doc).filter(isShape).map(rectOf), arrows.map((a) => asEdge(doc, a)), new Map(arrows.map((a) => [a.id, pathOf(a)])))
}
export const brief = (elements) => { const d = new Doc(elements); return d.live().filter((e) => isShape(e) || isFrame(e) || e.type === 'text').filter((e) => !e.containerId).map((e) => d.label(e)).slice(0, 40) }
export const labels = (elements) => { const d = new Doc(elements); return [...new Set(d.live().filter((e) => isShape(e) || e.type === 'text').map((e) => d.label(e)).filter((t) => t && t.trim() && t.length < 50))] }
