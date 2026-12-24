// "next", "current", a spoken name or part of one -> the tab it means.
const clean = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export function findTab(tabs, activeId, name) {
  const i = tabs.findIndex((t) => t.id === activeId), n = clean(name).replace(/^(?:the )?(.+?)(?: (?:tab|board))?$/, '$1')
  const by = { current: tabs[i], this: tabs[i], open: tabs[i], next: tabs[(i + 1) % tabs.length], previous: tabs[(i - 1 + tabs.length) % tabs.length], first: tabs[0], last: tabs.at(-1) }
  const exact = tabs.find((t) => clean(t.name) === clean(name)) || tabs.find((t) => clean(t.name) === n)
  if (exact) return exact
  if (by[n]) return by[n]
  const part = tabs.filter((t) => n && clean(t.name).includes(n))
  // A vague name must not pick one of several, least of all to delete it.
  if (part.length > 1) throw new Error(`Several tabs match ${name}: ${part.map((t) => t.name).join(', ')}`)
  if (!part.length) throw new Error(`No tab called ${name}. Tabs: ${tabs.map((t) => t.name).join(', ')}`)
  return part[0]
}
