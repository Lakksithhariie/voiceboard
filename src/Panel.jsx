// The one thing you talk to: a slim bar over the board. It shows your words and what came
// of them while that matters, and grows into the whole conversation when you ask for it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { D, Icon, Pick, Response, Search, Tip } from './ui.jsx'
import { listMics } from './voice.js'
import { isNotes, isPicture } from './files.js'
import Conversation from './Chat.jsx'

const EDGE = 16, SNAP = 56, LINGER = 12000
const clamp = (n, a, b) => Math.min(Math.max(n, a), Math.max(a, b))
const AGENTS = [{ id: 'codex', name: 'ChatGPT' }, { id: 'opencode', name: 'OpenCode Go' }]
export const QUICK = [/deepseek-v4\.1-flash-fast$/, /deepseek-v4\.1-flash$/, /gpt-6-luna/i, /luna/i, /haiku/i, /-fast$/i, /flash/i, /mini/i]

// Position is stored as a share of the free space, so a resize keeps the bar
// where you put it (0 and 1 are the edges). --foot keeps it clear of the zoom buttons.
const foot = () => (innerWidth > 700 && innerWidth < 912 ? 72 : EDGE)
function usePlace(ref, name, start) {
  const [place, setPlace] = useState(() => { try { return JSON.parse(localStorage.getItem(name)) || start } catch { return start } })
  const [drag, setDrag] = useState(null)
  const room = () => { const p = ref.current.parentElement.getBoundingClientRect(), b = ref.current.getBoundingClientRect(); return { w: Math.max(1, p.width - b.width - EDGE * 2), h: Math.max(1, p.height - b.height - EDGE - foot()), px: p.left, py: p.top, b } }
  const save = (p) => { setPlace(p); localStorage.setItem(name, JSON.stringify(p)) }
  const down = (e) => {
    // Menus render elsewhere on the page but still report their clicks here.
    if (e.button || !ref.current.contains(e.target) || e.target.closest('textarea,button:not(.grip),a,.heard,.reply p,.messages,.sheet,[role=combobox]')) return
    const r = room(), dx = e.clientX - r.b.left, dy = e.clientY - r.b.top, x0 = e.clientX, y0 = e.clientY
    let moved = false
    const at = (ev) => ({ left: clamp(ev.clientX - r.px - dx, EDGE, r.w + EDGE), top: clamp(ev.clientY - r.py - dy, EDGE, r.h + EDGE) })
    const move = (ev) => { if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; moved = true; setDrag(at(ev)) }
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      setDrag(null)
      if (!moved) return
      const p = at(ev), snap = (v, size) => (v < SNAP ? 0 : v > size - SNAP ? 1 : v / size)
      save({ x: Math.abs(p.left - EDGE - r.w / 2) < SNAP / 2 ? 0.5 : snap(p.left - EDGE, r.w), y: snap(p.top - EDGE, r.h) })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  const keys = (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!d) return
    e.preventDefault(); e.stopPropagation()
    const r = room(), step = e.shiftKey ? 120 : 24
    save({ x: clamp(place.x + (d[0] * step) / r.w, 0, 1), y: clamp(place.y + (d[1] * step) / r.h, 0, 1) })
  }
  // Placed with percentages plus a matching pull-back, so no measuring is needed
  // and the bar grows away from the edge it sits on.
  const style = drag ? { left: drag.left, top: drag.top, transform: 'none' } : { left: `calc(${EDGE}px + ${place.x} * (100% - ${EDGE * 2}px))`, top: `calc(${EDGE}px + ${place.y} * (100% - ${EDGE}px - var(--foot)))`, transform: `translate(${-place.x * 100}%, ${-place.y * 100}%)` }
  return { style, down, keys, dragging: !!drag, place }
}

// A rolling picture of your real voice level, newest in the middle. Drawn outside
// React: it changes 15 times a second and should not re-render the panel.
function Wave({ levels, on, busy }) {
  const ref = useRef(null)
  const active = on || busy
  useEffect(() => {
    if (!active) return
    const c = ref.current, g = c.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const ink = getComputedStyle(c).color, W = 3, PITCH = 5, shown = []
    let raf
    const draw = (t) => {
      const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr) }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = ink
      const n = Math.floor(w / PITCH), src = levels.current
      for (let i = 0; i < n; i++) {
        const age = Math.abs(i - (n - 1) / 2), near = 1 - age / n
        const live = on ? (src[src.length - 1 - Math.floor(age)] || 0) * near : 0
        const idle = busy && !still ? (0.2 + 0.12 * Math.sin(t / 420 + i * 0.35) + 0.08 * Math.sin(t / 260 - i * 0.22)) * near : 0
        shown[i] = (shown[i] || 0) + (Math.max(live, idle) - (shown[i] || 0)) * 0.3
        const bar = Math.min(h, Math.max(W, shown[i] * h * 1.1))
        g.globalAlpha = 0.35 + 0.65 * Math.min(1, shown[i] * 2.2)
        g.beginPath(); g.roundRect(i * PITCH + (w - n * PITCH) / 2 + 1, (h - bar) / 2, W, bar, W / 2); g.fill()
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); g.clearRect(0, 0, c.width, c.height) }
  }, [active, on, busy, levels])
  return <canvas ref={ref} className="wave" aria-hidden="true" />
}

export default function Panel(p) {
  const { heard, line, mic, levels, busy, job, ask, agents, provider, open: full, given } = p
  const ref = useRef(null), end = useRef(null), input = useRef(null), setButton = useRef(null)
  const [sheet, setSheet] = useState(false)
  const [typed, setTyped] = useState('')
  const [over, setOver] = useState(false) // the pointer or the keyboard is in here
  const [stale, setStale] = useState(false)
  const place = usePlace(ref, 'bar', { x: 0.5, y: 1 })
  const on = mic === 'on', failed = line.kind === 'error', signedOut = agents && agents[provider] && !agents[provider].signedIn
  useEffect(() => { if (ask) setSheet(false) }, [ask])
  useLayoutEffect(() => { if (end.current) end.current.scrollTop = 1e6 }, [heard])
  useEffect(() => { const b = ref.current.getBoundingClientRect(); p.onSize?.(full ? b.height : Math.max(b.height, 140), place.place, b.width) })
  // A finished answer has done its work after a while. It stays in the history.
  useEffect(() => { setStale(false); if (busy || heard.live || failed || over || ask) return; const t = setTimeout(() => setStale(true), LINGER); return () => clearTimeout(t) }, [heard, line, busy, over, ask, failed])
  const ready = !!typed.trim() || given.length > 0
  const send = async () => { if (!ready) return; const words = typed.trim(); setTyped(''); if ((await p.onSubmit(words)) === false) setTyped((now) => now || words) }
  const close = (e) => {
    if (e.key !== 'Escape' || busy || !ref.current.contains(e.target) || !(sheet || full)) return
    e.stopPropagation()
    if (sheet) { setSheet(false); setButton.current?.focus() } else p.onOpen(false)
  }
  const paste = (e) => {
    const files = [...e.clipboardData.files].filter(isPicture), text = e.clipboardData.getData('text/plain')
    if (files.length && !text) { e.preventDefault(); return p.onGive(files) }
    if (isNotes(text)) { e.preventDefault(); p.onNotes(text) }
  }
  const button = (label, icon, props, keys) => <Tip label={label} keys={keys}><button type="button" className="icon" aria-label={label} {...props}><Icon d={icon} /></button></Tip>
  const settings = (v) => setSheet(v)

  const saying = !full && !sheet && !ask && (heard.live || busy || (!given.length || failed) && ((heard.text || line.text) && !stale))
  const result = busy || line.text ? (
    <div className="reply">
      <p className={failed ? 'bad' : busy && !line.text ? 'shimmer' : ''}>{line.text ? <Response>{line.text}</Response> : 'Working'}</p>
      {p.working?.checking && <span className="shimmer checking">Checking</span>}
      {busy && !p.working?.checking && <button type="button" className="text" onClick={p.onStop}>Stop</button>}
      {!busy && line.undo && <button type="button" className="text" onClick={p.onUndo}>Undo</button>}
    </div>
  ) : null

  return (
    <section ref={ref} className={`bar ${full ? 'full' : ''} ${place.dragging ? 'dragging' : ''}`} style={place.style} aria-label="Agent" onPointerDown={place.down} onKeyDown={close} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onFocus={() => setOver(true)} onBlur={() => setOver(false)}>
      <button type="button" className="grip" onKeyDown={place.keys} aria-label="Move this bar with the arrow keys" title="Drag to move" />
      {full && (
        <>
          <header><h2>{p.title}</h2><button type="button" className="text" onClick={p.onClear} disabled={!p.chat.length || !!p.working}>Clear</button>{button('Close history', D.down, { onClick: () => p.onOpen(false) })}</header>
          <Conversation key={p.boardId} chat={p.chat} heard={heard} line={line} working={p.working} listening={on} examples={p.examples} onSubmit={p.onSubmit} onStop={p.onStop} onPage={p.onPage} />
        </>
      )}
      {saying && (
        <div className="say">
          {(heard.text || heard.live) && <p className={`heard ${heard.live ? 'live' : ''}`} ref={end}>{heard.text || 'Hearing you'}</p>}
          {!(heard.live && !busy) && result}
        </div>
      )}
      <span className="sr" role="status">{ask ? '' : line.text || (busy ? 'Working' : '')}</span>
      {ask && (
        <div className="ask" role="alertdialog" aria-labelledby="ask-text">
          <p id="ask-text">{ask.text}</p>
          <div><button type="button" autoFocus onClick={() => p.onAnswer(false)}>{ask.plain ? 'Cancel' : 'Keep'}</button><button type="button" className={ask.plain ? 'main' : 'danger'} onClick={() => p.onAnswer(true)}>{ask.yes}</button></div>
        </div>
      )}
      {job && <div className="job"><span className="shimmer" title={job.task}>{job.status}</span><button type="button" className="text" onClick={p.onStopJob}>Stop</button></div>}
      {sheet && (
        <div className="sheet" id="bar-settings">
          <Pick label="Agent" value={provider} options={AGENTS} onChange={p.onProvider} />
          <Models list={agents?.[provider]?.models} model={p.model} onModel={p.onModel} />
          <Mics value={p.micId} onChange={p.onMicId} live={on} />
          <Provider {...p} />
          <Web on={p.web} onKey={p.onWebKey} />
        </div>
      )}
      {!sheet && signedOut && !ask && <div className="job"><span>{provider === 'codex' ? 'Sign in with ChatGPT to start drawing.' : 'Connect OpenCode Go to start drawing.'}</span><button type="button" className="text" onClick={() => settings(true)}>{provider === 'codex' ? 'Sign in' : 'Connect'}</button></div>}
      {given.length > 0 && <ul className="chips" aria-label="Attached">{given.map((g) => <li key={g.id} className={g.busy ? 'shimmer' : ''}>{g.images?.length ? <img src={`data:${g.images[0].mime};base64,${g.images[0].data}`} alt="" /> : null}<span className="value">{g.name}</span>{g.short && <span className="soft">first part only</span>}<button type="button" aria-label={`Remove ${g.name}`} onClick={() => p.onDrop(g.id)}><Icon d={D.close} size={13} /></button></li>)}</ul>}
      <form className="compose" onSubmit={(e) => { e.preventDefault(); send() }}>
        {button('Add notes, a document or a picture', D.plus, { onClick: p.onPick })}
        <textarea ref={input} rows={1} value={typed} onChange={(e) => setTyped(e.target.value)} onPaste={paste} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} placeholder={given.length ? 'Draw it, or ask' : on ? 'Listening' : mic === 'starting' ? 'Starting microphone' : 'Talk or type'} aria-label="Message" enterKeyHint="send" />
        {on && <div className="meter"><Wave levels={levels} on={on} busy={busy} /></div>}
        {!full && button('History', D.chat, { onClick: () => p.onOpen(true) })}
        {button('Settings', D.settings, { ref: setButton, 'aria-expanded': sheet, 'aria-controls': 'bar-settings', onClick: () => settings(!sheet) })}
        {ready && !on ? (
          <button className="mic" aria-label="Send"><Icon d={D.send} /></button>
        ) : (
          <>
            {ready && <button className="icon" aria-label="Send"><Icon d={D.send} /></button>}
            <Tip label={on ? 'Stop listening' : 'Start listening'} keys="`">
              <button type="button" className={`mic ${mic}`} onClick={p.onMic} aria-pressed={on} aria-busy={mic === 'starting'} aria-label={on ? 'Stop listening' : 'Start listening'}>{on ? <span className="square" /> : <Icon d={D.mic} size={19} />}</button>
            </Tip>
          </>
        )}
      </form>
    </section>
  )
}

function Models({ list, model, onModel }) {
  const groups = useMemo(() => {
    if (!list || list.length <= 8) return null
    const quick = list.filter((m) => QUICK.some((re) => re.test(m.id))).sort((a, b) => QUICK.findIndex((re) => re.test(a.id)) - QUICK.findIndex((re) => re.test(b.id)))
    return [{ name: 'Lighter, usually quicker', items: quick }, { name: 'Larger', items: list.filter((m) => !quick.includes(m)) }].filter((g) => g.items.length)
  }, [list])
  if (!list) return <div className="field"><span className="label">Model</span><span className="ghost" /></div>
  if (!list.length) return null
  return groups ? <Search label="Model" value={model} groups={groups} onChange={onModel} /> : <Pick label="Model" value={model} options={list} onChange={onModel} />
}

function Mics({ value, onChange, live }) {
  const [list, setList] = useState([]), [blocked, setBlocked] = useState(false)
  const load = (ask) => listMics(ask).then((l) => { setList(l); setBlocked(false) }, () => setBlocked(true))
  useEffect(() => {
    load(false)
    const again = () => load(false)
    navigator.mediaDevices?.addEventListener?.('devicechange', again)
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', again)
  }, [live])
  const options = useMemo(() => [{ id: '', name: 'System default' }, ...list], [list])
  return <Pick label="Microphone" value={list.some((m) => m.id === value) ? value : ''} options={options} onChange={onChange} onOpen={() => { if (!list.length) load(true) }} hint={blocked ? 'Allow the microphone in your browser to see the others.' : null} />
}

// Optional: lets the agent look facts up while it draws.
function Web({ on, onKey }) {
  const [open, setOpen] = useState(false), [key, setKey] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const save = async (k) => { setBusy(true); setError(''); try { await onKey(k); setKey(''); setOpen(false) } catch (e) { setError(e.message) } finally { setBusy(false) } }
  if (on) return <p className="hintline">Web search is on. <button className="link" disabled={busy} onClick={() => save('')}>Turn off</button></p>
  if (!open) return <p className="hintline">Web search is off. <button className="link" onClick={() => setOpen(true)}>Set up</button></p>
  return (
    <div className="device">
      <p className="hintline">Web search uses TinyFish, which has a free plan. <a className="link" href="https://agent.tinyfish.ai/api-keys" target="_blank" rel="noreferrer">Get a key</a></p>
      <form className="type" onSubmit={(e) => { e.preventDefault(); save(key) }}>
        <input type="password" autoFocus autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key" aria-label="TinyFish key" />
        <button className="icon" disabled={busy || !key.trim()} aria-label="Save key"><Icon d={D.check} /></button>
      </form>
      {error && <p className="hintline bad" role="alert">{error}</p>}
    </div>
  )
}

function Provider({ agents, provider, onLogin, onLogout, onKey }) {
  const a = agents?.[provider]
  const [error, setError] = useState(''), [busy, setBusy] = useState(''), [copied, setCopied] = useState(false), [key, setKey] = useState('')
  useEffect(() => { setError(''); setKey('') }, [provider])
  if (!a) return <p className="hintline shimmer">Checking sign-in</p>
  const go = (name, fn) => async (e) => { e.preventDefault(); setBusy(name); setError(''); try { await fn(); setKey('') } catch (err) { setError(err.message) } finally { setBusy('') } }
  const trouble = error || a.login?.error
  const problem = trouble && <p className="hintline bad" role="alert">{trouble}</p>
  if (a.pi && a.signedIn) return <p className="hintline">{provider === 'codex' ? 'Signed in with ChatGPT.' : 'Signed in with OpenCode Go.'} <button className="link" onClick={onLogout}>Sign out</button></p>
  // Signed in the old way: it still works, but drawings only appear once they are finished.
  const why = a.signedIn ? provider === 'codex' ? 'You are on the older connection. Sign in once more for live drawing and the newest models, such as GPT-6.3 Astra and GPT-6.2 Sol.' : 'You are on the older connection. Connect once more for live drawing.' : null
  if (provider === 'opencode') return (
    <div className="device">
      <p className="hintline">{why || 'Use your OpenCode Go plan.'}</p>
      <button className="cta" disabled={!!busy} onClick={go('found', () => onKey(''))}>{busy === 'found' ? 'Connecting' : 'Use the sign-in on this machine'}</button>
      <form className="type" onSubmit={go('key', () => onKey(key))}>
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Or paste a Go key" aria-label="OpenCode Go key" />
        <button className="icon" disabled={!!busy || !key.trim()} aria-label="Save key"><Icon d={D.check} /></button>
      </form>
      {problem}
    </div>
  )
  if (a.login?.code) return (
    <div className="device">
      <p className="hintline">Open the page, sign in, and enter this code:</p>
      <button className="code" onClick={() => navigator.clipboard?.writeText(a.login.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })} aria-label={`Copy code ${a.login.code}`}>{a.login.code}<span>{copied ? 'Copied' : 'Copy'}</span></button>
      <a className="cta" href={a.login.url} target="_blank" rel="noreferrer">Open ChatGPT sign-in</a>
    </div>
  )
  return <div className="device"><p className="hintline">{why || 'Use your ChatGPT plan. You may need to allow device codes in ChatGPT’s security settings first.'}</p>{problem}<button className="cta" disabled={!!busy} onClick={go('login', onLogin)}>{busy ? 'Getting a code' : 'Sign in with ChatGPT'}</button></div>
}
