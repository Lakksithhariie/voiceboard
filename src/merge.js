// Two windows can have the same board open. Each save says what the window last saw on
// disk, so what the other one did in the meantime is kept instead of overwritten.
export const stampOf = (e) => `${e.version}.${e.versionNonce}`
export const stamps = (list, stamp = stampOf) => Object.fromEntries(list.map((x) => [x.id, stamp(x)]))

// seen: { id: stamp } as last read. Whoever changed a thing wins; if both did, `both`
// decides. Gone on one side means deleted, unless the other side has changed it since.
export function merge(seen, mine, theirs, stamp = stampOf, both = (m) => m) {
  const base = new Map(Object.entries(seen || {})), T = new Map(theirs.map((x) => [x.id, x])), have = new Set(mine.map((x) => x.id))
  const out = mine.map((m) => {
    const t = T.get(m.id), was = base.get(m.id), now = stamp(m)
    if (!t) return was === now ? null : m
    if (stamp(t) === now || stamp(t) === was) return m
    return now === was ? t : both(m, t)
  }).filter(Boolean)
  theirs.forEach((t, i) => {
    if (have.has(t.id) || base.get(t.id) === stamp(t)) return
    const at = i ? out.findIndex((x) => x.id === theirs[i - 1].id) + 1 : 0
    out.splice(i && !at ? out.length : at, 0, t)
  })
  return out
}

// The same for drawings, where things point at each other: nothing may point at what is gone.
export function mergeBoard(seen, mine, theirs) {
  let els = merge(seen, mine, theirs, stampOf, (m, t) => (t.version > m.version ? t : m)), here = new Set(els.map((e) => e.id))
  // Excalidraw's own order (front to back) is in `index`. Follow it when two sides are mixed.
  if (els.length !== mine.length || els.some((e, i) => e !== mine[i])) if (els.every((e) => typeof e.index === 'string')) els = [...els].sort((a, b) => (a.index < b.index ? -1 : a.index > b.index ? 1 : a.id < b.id ? -1 : 1))
  els = els.filter((e) => !e.containerId || here.has(e.containerId)); here = new Set(els.map((e) => e.id))
  const lost = (b) => b && !here.has(b.elementId)
  return els.map((e) => {
    const fix = {}
    if (e.boundElements?.some((b) => !here.has(b.id))) fix.boundElements = e.boundElements.filter((b) => here.has(b.id))
    if (lost(e.startBinding)) fix.startBinding = null
    if (lost(e.endBinding)) fix.endBinding = null
    if (e.frameId && !here.has(e.frameId)) fix.frameId = null
    return Object.keys(fix).length ? { ...e, ...fix } : e
  })
}
export const alike = (a, b, stamp = stampOf) => a.length === b.length && a.every((x, i) => x.id === b[i].id && stamp(x) === stamp(b[i]))
