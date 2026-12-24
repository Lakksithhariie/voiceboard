// Markdown to elements, never to HTML text, so nothing written on a board can run here.
export function blocks(text) {
  const out = []
  for (const line of text.split('\n')) {
    let m
    if (!line.trim()) out.push(null)
    else if ((m = /^#{1,6}\s+(.*)/.exec(line))) out.push({ kind: /^#{1,2}\s/.test(line) ? 'h3' : 'h4', items: [m[1]] })
    else if ((m = /^(\s*)[-*•]\s+(?:\[([ xX])\]\s+)?(.*)/.exec(line)) || (m = /^(\s*)\d+[.)]\s+()(.*)/.exec(line))) {
      const kind = /^\s*\d/.test(line) ? 'ol' : m[2] !== undefined ? 'todo' : 'ul', last = out.at(-1), item = { text: m[3], deep: m[1].length > 1, done: /x/i.test(m[2] || '') }
      if (last?.kind === kind) last.items.push(item); else out.push({ kind, items: [item] })
    } else { const last = out.at(-1); if (last?.kind === 'p') last.items.push(line); else out.push({ kind: 'p', items: [line] }) }
  }
  return out.filter(Boolean)
}
