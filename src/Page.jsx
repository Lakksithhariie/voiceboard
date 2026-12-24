// Words the agent wrote from the board, to copy or download.
import { useEffect, useRef, useState } from 'react'
import { D, Icon, Tip } from './ui.jsx'
import { blocks } from './markdown.js'

const inline = (t) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((x, i) => (/^\*\*.+\*\*$/.test(x) ? <strong key={i}>{x.slice(2, -2)}</strong> : /^`.+`$/.test(x) ? <code key={i}>{x.slice(1, -1)}</code> : x))
const Block = ({ kind, items }) => {
  if (kind === 'h3') return <h3>{inline(items[0])}</h3>
  if (kind === 'h4') return <h4>{inline(items[0])}</h4>
  if (kind === 'p') return <p>{inline(items.join(' '))}</p>
  const List = kind === 'ol' ? 'ol' : 'ul'
  return <List className={kind}>{items.map((x, i) => <li key={i} className={x.deep ? 'deep' : ''}>{kind === 'todo' && <span className="box" aria-label={x.done ? 'Done' : 'To do'}>{x.done ? '☑' : '☐'} </span>}{inline(x.text)}</li>)}</List>
}

export default function Page({ page, onClose }) {
  const body = useRef(null), box = useRef(null), [copied, setCopied] = useState('')
  const all = `# ${page.title}\n\n${page.text}`
  useEffect(() => { box.current?.focus(); setCopied('') }, [page])
  const copy = async () => {
    try {
      // Keeps headings and lists when pasted into a document, and is Markdown anywhere else.
      const html = body.current.innerHTML
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([all], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })])
      setCopied('Copied')
    } catch { setCopied(await navigator.clipboard.writeText(all).then(() => 'Copied', () => 'Not allowed')) }
    setTimeout(() => setCopied(''), 1600)
  }
  const save = () => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([all], { type: 'text/markdown' })), download: `${page.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'notes'}.md` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000) }
  return (
    <article ref={box} className="page" role="dialog" aria-label={page.title} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <header>
        <button type="button" className="btn small" onClick={copy}>{copied || 'Copy'}</button>
        <button type="button" className="btn small" onClick={save}>Download</button>
        <Tip label="Close"><button type="button" className="icon" aria-label="Close page" onClick={onClose}><Icon d={D.close} /></button></Tip>
      </header>
      <div className="body" ref={body}><h2>{page.title}</h2>{blocks(page.text).map((b, i) => <Block key={i} {...b} />)}</div>
    </article>
  )
}
