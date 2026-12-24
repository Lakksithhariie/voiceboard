import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { D, Icon, Pick, Response, Search, Tip } from './ui.jsx'
import { listMics } from './voice.js'
import Conversation from './Chat.jsx'

const EDGE = 16, SNAP = 56
const clamp = (n, a, b) => Math.min(Math.max(n, a), Math.max(a, b))
const AGENTS = [{ id: 'codex', name: 'ChatGPT' }, { id: 'opencode', name: 'OpenCode Go' }]
const PLANS = { free: 'Free', go: 'Go', plus: 'Plus', pro: 'Pro', prolite: 'Pro Lite', team: 'Team', business: 'Business', enterprise: 'Enterprise', edu: 'Edu' }
export const QUICK = [/deepseek-v4\.1-flash-fast$/, /deepseek-v4\.1-flash$/, /gpt-6-luna/i, /luna/i, /haiku/i, /-fast$/i, /flash/i, /mini/i]

// Position is stored as a share of the free space, so a resize keeps the panel
// where you put it (0 and 1 are the edges).
function usePlace(ref, name, start) {
  const [place, setPlace] = useState(() => { try { return JSON.parse(localStorage.getItem(name)) || start } catch { return start } })
  const [drag, setDrag] = useState(null)
  const room = () => { const p = ref.current.parentElement.getBoundingClientRect(), b = ref.current.getBoundingClientRect(); return { w: Math.max(1, p.width - b.width - EDGE * 2), h: Math.max(1, p.height - b.height - EDGE * 2), px: p.left, py: p.top, b } }
  const save = (p) => { setPlace(p); localStorage.setItem(name, JSON.stringify(p)) }
  const moved = useRef(false)
  const down = (e) => {
    // Menus render elsewhere on the page but still report their clicks here.
    if (e.button || !ref.current.contains(e.target) || e.target.closest('input,button:not(.grip),a,label,summary,.heard,.reply p,.recent ul,[role=combobox]')) return
    const r = room(), dx = e.clientX - r.b.left, dy = e.clientY - r.b.top, x0 = e.clientX, y0 = e.clientY
    moved.current = false
    const at = (ev) => ({ left: clamp(ev.clientX - r.px - dx, EDGE, r.w + EDGE), top: clamp(ev.clientY - r.py - dy, EDGE, r.h + EDGE) })
    const move = (ev) => { if (!moved.current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; moved.current = true; setDrag(at(ev)) }
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      setDrag(null)
      if (!moved.current) return
      const p = at(ev), snap = (v, size) => (v < SNAP ? 0 : v > size - SNAP ? 1 : v / size)
      save({ x: snap(p.left - EDGE, r.w), y: snap(p.top - EDGE, r.h) })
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
  // and the panel grows away from the edge it sits on.
  const style = drag ? { left: drag.left, top: drag.top, transform: 'none' } : { left: `calc(${EDGE}px + ${place.x} * (100% - ${EDGE * 2}px))`, top: `calc(${EDGE}px + ${place.y} * (100% - ${EDGE * 2}px))`, transform: `translate(${-place.x * 100}%, ${-place.y * 100}%)` }
  return { style, down, keys, moved, dragging: !!drag, place }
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
  const { heard, line, mic, levels, busy, job, ask, agents, provider, chatOpen } = p
  const ref = useRef(null), end = useRef(null), input = useRef(null), typeButton = useRef(null), setButton = useRef(null)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('panelCollapsed') === '1')
  const [open, setOpen] = useState(null) // 'type', 'settings' or nothing
  const [typed, setTyped] = useState('')
  // The chat window and the small panel each remember where you put them.
  const small = usePlace(ref, 'panel', { x: 0.5, y: 1 }), large = usePlace(ref, 'chatPlace', { x: 1, y: 1 }), place = chatOpen ? large : small
  const fold = (v) => { setCollapsed(v); localStorage.setItem('panelCollapsed', v ? '1' : '0') }
  useEffect(() => { if (ask) { fold(false); setOpen(null) } }, [ask])
  useEffect(() => { if (open === 'type') input.current?.focus() }, [open])
  useLayoutEffect(() => { if (end.current) end.current.scrollTop = 1e6 }, [heard])
  useEffect(() => { const b = ref.current.getBoundingClientRect(); p.onSize?.(b.height, place.place, b.width) })
  const on = mic === 'on'
  const failed = line.kind === 'error'
  const send = () => { if (!typed.trim()) return; p.onSubmit(typed); setTyped('') }
  const close = (e) => {
    if (e.key !== 'Escape' || !open || busy || !ref.current.contains(e.target)) return
    e.stopPropagation(); setOpen(null); (open === 'type' ? typeButton : setButton).current?.focus()
  }

  // The waveform is also the handle: drag it, or focus it and use the arrow keys.
  const wave = (
    <button type="button" className={`handle grip ${on || busy ? 'live' : ''}`} onKeyDown={place.keys} aria-label="Move panel with the arrow keys">
      {collapsed && !on && !busy ? <Icon d={D.grip} /> : <Wave levels={levels} on={on} busy={busy} />}
      {!on && !busy && !collapsed && <span className="idle">{mic === 'starting' ? 'Starting microphone' : 'Tap the mic to talk'}</span>}
    </button>
  )
  const button = (label, icon, props, keys) => <Tip label={label} keys={keys}><button type="button" className="icon" aria-label={label} {...props}><Icon d={icon} /></button></Tip>
  const micButton = (
    <Tip label={on ? 'Stop listening' : 'Start listening'} keys="`">
      <button type="button" className={`mic ${mic}`} onClick={p.onMic} aria-pressed={on} aria-busy={mic === 'starting'} aria-label={on ? 'Stop listening' : 'Start listening'}>
        {on ? <span className="square" /> : <Icon d={D.mic} size={19} />}
      </button>
    </Tip>
  )
  const shell = { ref, style: place.style, onPointerDown: place.down, 'aria-label': 'Agent' }

  const sheet = open === 'settings' && (
        <div className="sheet" id="panel-settings">
          <Pick label="Agent" value={provider} options={AGENTS} onChange={p.onProvider} />
          {/* Not connected to Pi yet: the old list would look like the real one, so leave it out. */}
          {agents?.[provider]?.pi !== false && <Models list={agents?.[provider]?.models} model={p.model} onModel={p.onModel} />}
          <Mics value={p.micId} onChange={p.onMicId} live={on} />
          <Provider {...p} />
          <Web on={p.web} onKey={p.onWebKey} />
        </div>
      )
  const question = ask && (
        <div className="ask" role="alertdialog" aria-labelledby="ask-text">
          <p id="ask-text">{ask.text}</p>
          <div><button type="button" autoFocus onClick={() => p.onAnswer(false)}>{ask.plain ? 'Cancel' : 'Keep'}</button><button type="button" className={ask.plain ? 'main' : 'danger'} onClick={() => p.onAnswer(true)}>{ask.yes}</button></div>
        </div>
      )
  const task = job && <div className="job"><span className="shimmer" title={job.task}>{job.status}</span><button type="button" className="text" onClick={p.onStopJob}>Stop</button></div>

  if (chatOpen) return (
    <aside ref={ref} className={`chat ${place.dragging ? 'dragging' : ''}`} style={place.style} aria-label="Chat" onKeyDown={close}>
      <header onPointerDown={place.down}>
        <h2><button type="button" className="grip" onKeyDown={place.keys} title="Drag to move" aria-label={`${p.title}. Move the chat with the arrow keys`}>{p.title}</button></h2>
        {button('New chat and board', D.plus, { onClick: p.onNew })}
        {button('Clear chat', D.trash, { onClick: p.onClear, disabled: !p.chat.length || !!p.working })}
        {button('Close chat', D.close, { onClick: () => p.onChat(false) })}
      </header>
      <Conversation key={p.boardId} chat={p.chat} heard={heard} line={line} working={p.working} listening={on} examples={p.examples} onSubmit={p.onSubmit} onStop={p.onStop} />
      <span className="sr" role="status">{ask ? '' : line.text}</span>
      {question}
      {task}
      {sheet}
      <form className="compose" onSubmit={(e) => { e.preventDefault(); send() }}>
        <textarea ref={input} rows={1} value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} placeholder={on ? 'Listening. Say goodbye to stop' : mic === 'starting' ? 'Starting microphone' : 'Type, or tap the mic'} aria-label="Message" enterKeyHint="send" />
        <div className="line">
          {button('Settings', D.settings, { ref: setButton, 'aria-expanded': open === 'settings', 'aria-controls': 'panel-settings', onClick: () => setOpen(open === 'settings' ? null : 'settings') })}
          <div className="meter">{on && <Wave levels={levels} on={on} busy={busy} />}</div>
          <button className="icon" disabled={!typed.trim()} aria-label="Send"><Icon d={D.send} /></button>
          {micButton}
        </div>
      </form>
    </aside>
  )

  if (collapsed) return (
    <section {...shell} className={`panel pill ${place.dragging ? 'dragging' : ''}`}>
      {wave}
      {failed && <span className="dot" title={line.text} />}
      {button('Expand panel', D.expand, { onClick: () => fold(false) })}
      {micButton}
      <span className="sr" role="status">{failed ? line.text : busy ? 'Working' : ''}</span>
    </section>
  )

  const listening = on && !heard.text && !busy && !line.text
  const talking = heard.text || heard.live || busy || line.text || listening
  return (
    <section {...shell} className={`panel ${place.dragging ? 'dragging' : ''}`} onKeyDown={close}>
      {sheet}
      {open !== 'settings' && talking && (
        <div className="say">
          {listening && !heard.live && <p className="heard live">Listening</p>}
          {(heard.text || heard.live) && <p className={`heard ${heard.live ? 'live' : ''}`} ref={end}>{heard.text || 'Hearing you'}</p>}
          {(busy || line.text) && !ask && !(heard.live && !busy) && (
            <div className="reply">
              <p className={failed ? 'bad' : busy && !line.text ? 'shimmer' : ''}>{line.text ? <Response>{line.text}</Response> : 'Working'}</p>
              {busy && <button type="button" className="text" onClick={p.onStop}>Stop</button>}
            </div>
          )}
        </div>
      )}
      <span className="sr" role="status">{ask ? '' : line.text || (busy ? 'Working' : '')}</span>
      {question}
      {task}
      {open === 'type' && (
        <form className="type" id="panel-type" onSubmit={(e) => { e.preventDefault(); send() }}>
          <input ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type a request" aria-label="Type a request" enterKeyHint="send" />
          <button className="icon" disabled={!typed.trim()} aria-label="Send"><Icon d={D.send} /></button>
        </form>
      )}
      <div className="bar">
        {wave}
        {button('Open chat', D.chat, { onClick: () => p.onChat(true) })}
        {button('Type instead', D.keyboard, { ref: typeButton, 'aria-expanded': open === 'type', 'aria-controls': 'panel-type', onClick: () => setOpen(open === 'type' ? null : 'type') })}
        {button('Settings', D.settings, { ref: setButton, 'aria-expanded': open === 'settings', 'aria-controls': 'panel-settings', onClick: () => setOpen(open === 'settings' ? null : 'settings') })}
        {button('Collapse panel', D.collapse, { onClick: () => fold(true) })}
        {micButton}
      </div>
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
  if (a.pi && a.signedIn) return <p className="hintline">{provider === 'codex' ? 'Using your ChatGPT plan.' : 'Using your OpenCode Go plan.'} <button className="link" onClick={onLogout}>Sign out</button></p>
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
