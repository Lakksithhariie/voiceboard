// What the agent remembers. Each request starts a fresh agent, so whatever is not in here
// is forgotten. It gets the whole recent conversation on this board, the last things said
// on other boards, and anything older that sounds like a rule or a fact.
import { goodbye, instant } from './instant.js'
import { interruption } from './interrupt.js'

const RECENT = 40, ELSEWHERE = 16, OLDER = 24, ROOM = 14000, DOCS = 3, DOC_ROOM = 20000
const LASTING = /\b(always|never|from now on|every|by default|remember|keep in mind|by the way|for context|fyi|prefer|stick (?:to|with)|call(?:ed)? (?:it|them|this)|our|my|we(?:'re| are| use| have| call| want| need)|must|should|don't ever|no longer|instead of|means|stands for|deadline|budget|launch(?:es)?)\b/i
const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t }

// One board's messages as pairs: what was said, and what came of it.
export function exchanges(chat, tab) {
  const asked = new Map(chat.filter((m) => m.who === 'you').map((m) => [m.id, m])), out = []
  for (const m of chat) {
    if (m.who !== 'agent') continue
    const q = m.re && asked.get(m.re)
    // Something found in the background has no question of its own, yet it is what
    // "that number" means later on.
    if (!q && (m.re || m.bad)) continue
    out.push({ at: m.at || 0, tab, text: q ? cut(q.text, 700) : '', did: `${m.page ? `wrote "${m.page.title}". ` : ''}${cut(m.did || m.text, 420)}`, ...(q?.docs ? { docs: q.docs.map((d) => d.name) } : {}) })
  }
  return out
}

// here: this board's chat. others: [{ name, chat }]. Oldest first.
export function recall(here, others = []) {
  const mine = exchanges(here), away = others.flatMap((o) => exchanges(o.chat, o.name)).sort((a, b) => a.at - b.at)
  const lasting = (x) => LASTING.test(x.text)
  const old = [...mine.slice(0, -RECENT), ...away.slice(0, -ELSEWHERE)].filter(lasting).sort((a, b) => a.at - b.at).slice(-OLDER)
  const all = [...old, ...away.slice(-ELSEWHERE), ...mine.slice(-RECENT)].sort((a, b) => a.at - b.at)
  // Too long for one request: the oldest go first, rules and facts last of all.
  let size = all.reduce((n, x) => n + x.text.length + x.did.length, 0)
  const drop = new Set()
  for (const keep of [lasting, () => false]) for (const x of all) { if (size <= ROOM) break; if (drop.has(x) || keep(x)) continue; drop.add(x); size -= x.text.length + x.did.length }
  return all.filter((x) => !drop.has(x)).map(({ at, ...x }) => x)
}
// Said again right before the request, because a model reads the end of a long text best.
export const standing = (list) => [...new Set((list || []).filter((h) => h.text && LASTING.test(h.text)).map((h) => cut(h.text, 300)))].slice(-20).map((t) => `- ${t}`).join('\n')
export const written = (list) => (list || []).map((h) => `- ${h.tab ? `(on "${h.tab}") ` : ''}${h.text || '(found in the background)'}${h.docs ? ` [attached: ${h.docs.join(', ')}]` : ''} -> ${h.did}`).join('\n')

// Notes and documents given on this board, and pages written for it, newest last, so "add the risks from that document" works.
export const papers = (chat) => {
  const seen = new Map()
  for (const m of chat) for (const d of [...(m.docs || []), ...(m.page ? [{ name: m.page.title, text: m.page.text }] : [])]) { seen.delete(d.name); seen.set(d.name, d) }
  return [...seen.values()].slice(-DOCS).map((d) => ({ name: d.name, text: d.text.slice(0, DOC_ROOM) }))
}

// "And now the one that reads from it": no verb of its own, so it repeats the last change.
export function repeats(text, list) {
  const last = (list || []).findLast((h) => h.text && !h.tab)
  return last && !/\?\s*$/.test(text) && /^\W*(?:(?:and|now|also|then|ok|okay|same(?: for| with| to)?|next)\W+)+(?:the|that|this|those|these|its?)\b/i.test(text) && !VERB.test(text) ? last.text : null
}
const VERB = /\b(?:draw|add|make|delete|remove|rename|move|connect|link|open|close|create|change|put|show|write|turn|colou?r|label|looks?|is|are|was|should|needs?|wants?|has|have|goes)\b/i

// People pause in the middle of a thought. Is this the rest of what was said a moment ago?
const OPEN = /(?:,|\b(?:and|or|but|to|the|a|an|with|from|of|for|in|on|then|that|called|named|between|into|its|my|is|it|as|by|at|box|note))\W*$/i
const REST = /^\W*(?:and|or|but|with|to|from|of|for|in|on|then|plus|next to|below|above|beside|under|between|as well|too|also|called|named|which|that|who|where|so|because|including|like|except|not|only|a|an|the)\b/i
const WHOLE = /^\W*(?:(?:please|now|ok|okay|also|and|then|can you|could you) )*(?:draw|add|make|delete|remove|rename|move|connect|open|close|create|change|put|show|undo|redo|zoom|write|turn|look|find|what|where|why|how|who|which|is|are|does|do)\b/i
export function carriesOn(before, now, gap, tabs = []) {
  // "Stop", "undo", "goodbye" and the like are never the end of a sentence.
  if (instant(now, tabs) || goodbye(now) || !['add', 'mix', 'new'].includes(interruption(now))) return false
  if (!before || !(gap >= 0 && gap < 3000)) return false
  if (OPEN.test(before)) return true
  if (WHOLE.test(now)) return false
  return REST.test(now) || now.trim().split(/\s+/).length <= 6
}
