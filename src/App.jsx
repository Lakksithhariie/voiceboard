import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Excalidraw, CaptureUpdateAction, MainMenu, exportToBlob, exportToSvg, loadFromBlob, serializeAsJSON } from '@excalidraw/excalidraw'
import { api, WINDOW } from './api.js'
import { merge as mergeList, mergeBoard, stamps } from './merge.js'
import { iconFiles } from './icons.js'
import { applyOp, audit, revert, describe, labels, brief, outline, bounds, changes, sketch, setView, OPS } from './engine.js'
import { createLine, startVoice, warmVad } from './voice.js'
import { goodbye, instant, plain } from './instant.js'
import { interruption, same, startable } from './interrupt.js'
import { pauseFor } from './audio.js'
import { carriesOn, papers, recall } from './memory.js'
import { findTab } from './tabs.js'
import { Native, SWITCHES } from './native.js'
import Panel, { QUICK } from './Panel.jsx'
import Page from './Page.jsx'
import { ACCEPT, isNotes, isPaper, isPicture, open as openFile, shrink } from './files.js'
import { Confirm, D, Icon, Response, Tip, Tips } from './ui.jsx'

const ONCE = () => '1', byName = (t) => t.name
const real = (els) => els.filter((e) => !e.customData?.draft) // everything but the preview
const uid = () => crypto.randomUUID().slice(0, 8)
const AGENT = 'agent'
const STAMPS = new Set(['version', 'versionNonce', 'updated'])
// Said while the agent is working, these mean "you got that wrong", not "do this next".
const YES = /^(yes|yeah|yep|ok|okay|sure|do it|go ahead|confirm)\b/i, NO = /^(no|nope|keep|cancel|stop|don'?t|never ?mind)\b/i
const QUIET = /^ok(ay)?\.?$/i // how an agent signs off, not something to show
const EXAMPLES = ['Draw how a password reset works', 'Open a new tab called Launch and brainstorm eight ideas', 'Diagram the architecture of github.com/expressjs/express']
const pickFile = (accept, multiple = false) => new Promise((resolve) => { const i = Object.assign(document.createElement('input'), { type: 'file', accept, multiple }); i.onchange = () => resolve(multiple ? [...i.files] : i.files[0]); i.oncancel = () => resolve(null); i.click() })
const download = (blob, name) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000) }

export default function App() {
  const [status, setStatus] = useState(null)
  const [initial, setInitial] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all([api.status(), api.boards(), document.fonts?.ready]).then(([s, b]) => {
      const boards = b.boards.length ? b.boards : [{ id: uid(), name: 'Board 1', elements: [], files: {} }]
      setInitial({ boards, saved: b.boards.length > 0, active: boards.some((x) => x.id === b.active) ? b.active : boards[0].id }); setStatus(s)
    }).catch((e) => setError(e.message))
  }, [])
  if (error) return <div className="gate"><div className="card"><h1>Can't reach your whiteboard</h1><p>{error}</p><button className="primary" onClick={() => location.reload()}>Try again</button></div></div>
  if (!initial) return <div className="gate" aria-busy="true" />
  return <Tips><Workspace initial={initial} status={status} onKey={() => setStatus((s) => ({ ...s, hasKey: true }))} /></Tips>
}

function Workspace({ initial, status, onKey }) {
  const store = useRef(new Map(initial.boards.map((b) => [b.id, { elements: b.elements || [], files: b.files || {}, chat: b.chat || [], seen: stamps(b.elements || []), heardOf: stamps(b.chat || [], ONCE), stood: new Map((b.elements || []).map((e) => [e.id, [e.x, e.y]])) }])))
  const [tabs, setTabs] = useState(initial.boards.map(({ id, name }) => ({ id, name })))
  const [active, setActive] = useState(initial.active)
  const tabsRef = useRef(tabs), activeRef = useRef(active)
  const tabsSeen = useRef(initial.saved ? stamps(initial.boards, byName) : {})
  const ex = useRef(null), native = useRef(null), line$ = useRef(null)
  const line_ = () => (line$.current ||= createLine())
  const [ready, setReady] = useState(false)
  const [empty, setEmpty] = useState(false)
  const [agents, setAgents] = useState(null)
  const agentsRef = useRef(null); agentsRef.current = agents
  const [chosen, setProvider] = useState(() => { const p = localStorage.getItem('provider'); return p === 'codex' || p === 'opencode' ? p : null })
  // Until you choose, use a plan you already pay for.
  const provider = chosen || (!agents?.codex?.signedIn && agents?.opencode?.signedIn ? 'opencode' : 'codex')
  const [picked, setPicked] = useState(() => { try { return JSON.parse(localStorage.getItem('models')) || {} } catch { return {} } })
  const model = pickModel(agents?.[provider]?.models, picked[provider])
  const engine = useRef(); engine.current = { provider, model }
  const [heard, setHeard] = useState({ text: '', live: false })
  const [ask, setAsk] = useState(null)
  const askRef = useRef(null)
  const [shown, setShown] = useState(null)
  const [web, setWeb] = useState(!!status.web)
  const shownRef = useRef(null); shownRef.current = shown
  const panel = useRef({ h: 240, w: 400, x: 0.5, y: 1 })
  const [line, setLine] = useState({ kind: 'idle', text: '' })
  const [mic, setMic] = useState('off')
  const [working, setWorking] = useState(null) // the request in progress: { board, mid }
  const busy = !!working
  const [chatOpen, setChatOpen] = useState(() => localStorage.getItem('history') === '1')
  const [, redrawChat] = useState(0)
  const [clearing, setClearing] = useState(null)
  const [needsKey, setNeedsKey] = useState(false)
  const [page, setPage_] = useState(null), pageRef = useRef(null)
  const setPage = (v) => { pageRef.current = v; setPage_(v) }
  const levels = useRef([])
  const [micId, setMicId] = useState(() => localStorage.getItem('micId') || '')
  const micIdRef = useRef(micId)
  const [job, setJob] = useState(status.job)
  const [renaming, setRenaming] = useState(null)
  const [closing, setClosing] = useState(null)
  const lastClosing = useRef(null); if (closing) lastClosing.current = closing
  const undoStack = useRef([]), redoStack = useRef([]), recent = useRef([]), timers = useRef({}), dirty = useRef(new Set())
  const queue = useRef([]), running = useRef(null), stopMic = useRef(null), jobRef = useRef(job)
  jobRef.current = job

  // ---- boards
  const setTabList = (t) => { tabsRef.current = t; setTabs(t) }
  const flush = useCallback((id, leaving) => {
    clearTimeout(timers.current[id])
    if (!dirty.current.delete(id)) return
    const b = store.current.get(id)
    if (!b) return
    // One save at a time, except when the page is closing and there is no time to wait.
    if (b.saving && !leaving) { dirty.current.add(id); return }
    const elements = b.elements.filter((e) => !e.isDeleted), known = stamps(elements)
    const run = (b.saving = api.saveBoard(id, elements, b.files, b.seen).then((r) => { b.seen = known; if (r.merged) pullRef.current(id) }, (e) => { dirty.current.add(id); setLine({ kind: 'error', text: `Not saved: ${e.message}` }); return true })
      .then((failed) => { if (b.saving !== run) return; b.saving = null; if (!failed && dirty.current.has(id)) saveSoon(id) }))
  }, [])
  const pullRef = useRef(() => {})
  const saveSoon = useCallback((id) => { dirty.current.add(id); clearTimeout(timers.current[id]); timers.current[id] = setTimeout(() => flush(id), 700) }, [flush])
  // One at a time, always the latest state. Overlapping saves could bring a deleted tab back.
  const indexSave = useRef(Promise.resolve())
  const saveIndex = () => { indexSave.current = indexSave.current.then(async () => { const known = stamps(tabsRef.current, byName), r = await api.saveIndex(tabsRef.current, activeRef.current, tabsSeen.current); tabsSeen.current = known; if (r.merged) pullTabs() }).catch((e) => setLine({ kind: 'error', text: `Not saved: ${e.message}` })) }
  const elementsOf = (id) => (id === activeRef.current && ex.current ? real(ex.current.getSceneElementsIncludingDeleted()) : store.current.get(id).elements)
  // ---- the same boards open in another window
  const quietHands = () => { const s = ex.current?.getAppState(); return !!s && s.cursorButton !== 'down' && !s.editingTextElement && !s.newElement && !store.current.get(activeRef.current)?.saving }
  const pulls = useRef(new Map())
  const pull = (id) => {
    if (pulls.current.has(id)) { pulls.current.set(id, true); return }
    pulls.current.set(id, false)
    const done = () => { const again = pulls.current.get(id); pulls.current.delete(id); if (again) pull(id) }
    const go = async () => {
      // Never under your hands: wait until nothing is being dragged, typed or saved.
      const calmly = () => id !== activeRef.current ? !store.current.get(id)?.saving : quietHands()
      const theirs = calmly() && store.current.has(id) ? await api.board(id) : null
      if (!store.current.has(id)) return done()
      if (!theirs || !calmly()) return void setTimeout(() => go().catch(done), 400)
      const b = store.current.get(id), all = elementsOf(id), live = all.filter((e) => !e.isDeleted), next = mergeBoard(b.seen, live, theirs.elements), kept = new Set(next.map((e) => e.id)), files = Object.values(theirs.files || {})
      pinsOf(id)
      b.files = { ...b.files, ...theirs.files }; b.seen = stamps(theirs.elements)
      b.elements = [...next, ...all.filter((e) => !kept.has(e.id)).map((e) => (e.isDeleted ? e : { ...e, isDeleted: true, version: e.version + 1 }))]
      if (id === activeRef.current) { if (files.length) ex.current.addFiles(files); ex.current.updateScene({ elements: b.elements, captureUpdate: CaptureUpdateAction.NEVER }); setEmpty(!next.length) }
      note(id)
      b.chat = mergeList(b.heardOf, b.chat, theirs.chat, ONCE); b.heardOf = stamps(theirs.chat, ONCE); redrawChat((n) => n + 1)
      done()
    }
    go().catch(done)
  }
  const pullTabs = () => {
    indexSave.current = indexSave.current.then(async () => {
      const theirs = (await api.tabs()).boards
      if (!theirs.length) return
      const next = mergeList(tabsSeen.current, tabsRef.current, theirs, byName), ids = new Set(next.map((t) => t.id))
      for (const t of next) if (!store.current.has(t.id)) { const b = await api.board(t.id).catch(() => ({ elements: [], files: {}, chat: [] })); store.current.set(t.id, { elements: b.elements, files: b.files || {}, chat: b.chat, seen: stamps(b.elements), heardOf: stamps(b.chat, ONCE), stood: new Map(b.elements.map((e) => [e.id, [e.x, e.y]])) }) }
      tabsSeen.current = stamps(theirs, byName)
      const gone = tabsRef.current.filter((t) => !ids.has(t.id)), at = tabsRef.current.findIndex((t) => t.id === activeRef.current)
      if (!ids.has(activeRef.current) && next.length) switchTo(next[Math.min(Math.max(0, at - 1), next.length - 1)].id)
      setTabList(next)
      for (const t of gone) { store.current.delete(t.id); dirty.current.delete(t.id); clearTimeout(timers.current[t.id]); undoStack.current = undoStack.current.filter((u) => u.board !== t.id) }
    }).catch(() => {})
  }
  // Only the agent's own changes are written, so edits you make meanwhile survive.
  const merge = (id, out, was) => {
    const mine = new Set(out.changed), old = new Map(was.map((e) => [e.id, e])), now = new Map(elementsOf(id).map((e) => [e.id, e]))
    for (const e of out.elements) {
      if (!mine.has(e.id)) continue
      const o = old.get(e.id), n = now.get(e.id)
      const next = { ...e, version: Math.max(e.version, (n?.version || 0) + 1) }
      // Keep whatever you changed by hand since the agent looked.
      if (o && n) for (const k of Object.keys(n)) if (!STAMPS.has(k) && JSON.stringify(n[k]) !== JSON.stringify(o[k]) && JSON.stringify(e[k]) === JSON.stringify(o[k])) next[k] = n[k]
      now.set(e.id, next)
    }
    // Excalidraw leaves out of its undo history whatever is already on screen but not yet recorded. So the shapes
    // shown while drawing come off first, then the finished drawing goes in as one step. Nothing is painted in between.
    if (id === activeRef.current) { const had = new Set(was.map((e) => e.id)), all = elementsOf(id), kept = all.filter((e) => had.has(e.id) || !out.changed.includes(e.id) && !out.undo.some((u) => u.id === e.id)); if (kept.length < all.length) ex.current.updateScene({ elements: kept, captureUpdate: CaptureUpdateAction.EVENTUALLY }) }
    setElements(id, [...now.values()])
  }
  // What you move by hand is yours: the agent will not push it aside to make room.
  const pinsOf = (id) => {
    const b = store.current.get(id), els = elementsOf(id)
    b.pins ||= new Set()
    if (b.stood) for (const e of els) { const p = b.stood.get(e.id); if (p && !e.isDeleted && e.type !== 'arrow' && !e.containerId && (Math.abs(p[0] - e.x) > 1 || Math.abs(p[1] - e.y) > 1)) b.pins.add(e.id) }
    return b.pins
  }
  const note = (id) => { store.current.get(id).stood = new Map(elementsOf(id).map((e) => [e.id, [e.x, e.y]])) }
  // Your mouse wins: while you are dragging or drawing, the agent waits.
  const handsOff = async () => { for (let i = 0; i < 100 && ex.current?.getAppState().cursorButton === 'down'; i++) await new Promise((r) => setTimeout(r, 100)) }
  const setElements = (id, elements) => {
    if (store.current.get(id).stood) pinsOf(id)
    const b = store.current.get(id), icons = iconFiles(elements, id === activeRef.current ? ex.current?.getFiles() : b.files)
    b.elements = elements
    if (icons.length) { b.files = { ...b.files, ...Object.fromEntries(icons.map((f) => [f.id, f])) }; if (id === activeRef.current) ex.current?.addFiles(icons) }
    if (id === activeRef.current) ex.current?.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    note(id)
    saveSoon(id)
  }
  const switchTo = (id) => {
    if (id === activeRef.current) return
    store.current.get(activeRef.current) && (store.current.get(activeRef.current).elements = elementsOf(activeRef.current))
    activeRef.current = id; setActive(id); setShown(null)
    const b = store.current.get(id)
    ex.current.updateScene({ elements: b.elements, appState: { selectedElementIds: {} }, collaborators: new Map(), captureUpdate: CaptureUpdateAction.NEVER })
    ex.current.addFiles(Object.values(b.files))
    ex.current.history.clear()
    setEmpty(!b.elements.some((e) => !e.isDeleted))
    camera('fit', undefined, false)
    saveIndex()
  }
  const newBoard = (name) => {
    const id = uid()
    store.current.set(id, { elements: [], files: {}, chat: [], seen: {}, heardOf: {} })
    setTabList([...tabsRef.current, { id, name: name || `Board ${tabsRef.current.length + 1}` }])
    switchTo(id); saveSoon(id)
    return id
  }
  const rename = (id, name) => { if (name.trim()) { setTabList(tabsRef.current.map((t) => (t.id === id ? { ...t, name: name.trim().slice(0, 80) } : t))); saveIndex() } }
  const duplicateBoard = (name) => {
    const was = tabsRef.current.find((t) => t.id === activeRef.current), copy = elementsOf(was.id).filter((e) => !e.isDeleted), files = { ...ex.current.getFiles() }
    const id = newBoard(name || `${was.name} copy`)
    ex.current.addFiles(Object.values(files)); store.current.get(id).files = files
    setElements(id, copy); camera('fit', undefined, false)
  }
  const closeBoard = (id) => {
    const rest = tabsRef.current.filter((t) => t.id !== id)
    if (!rest.length) return
    if (id === activeRef.current) switchTo(rest[Math.max(0, tabsRef.current.findIndex((t) => t.id === id) - 1)].id)
    setTabList(rest); store.current.delete(id); dirty.current.delete(id); clearTimeout(timers.current[id])
    undoStack.current = undoStack.current.filter((u) => u.board !== id)
    saveIndex(); Promise.all([indexSave.current, chatSave.current]).then(() => api.deleteBoard(id)).catch(() => {}); setClosing(null)
  }

  // ---- camera and agent cursor
  const camera = (action, ids, animate = true, extra = {}) => {
    timers.current.camera = null // a new move ends the one in progress
    const a = ex.current
    if (!a) return
    if (action === 'zoom_in' || action === 'zoom_out') {
      const s = a.getAppState(), z = Math.min(4, Math.max(0.1, s.zoom.value * (action === 'zoom_in' ? 1.35 : 1 / 1.35)))
      const cx = s.width / 2 / s.zoom.value - s.scrollX, cy = s.height / 2 / s.zoom.value - s.scrollY
      a.updateScene({ appState: { zoom: { value: z }, scrollX: s.width / 2 / z - cx, scrollY: s.height / 2 / z - cy } })
      return
    }
    if (action === 'zoom_to' || action === 'pan') {
      const s = a.getAppState(), z = action === 'zoom_to' ? Math.min(30, Math.max(0.1, (Number(extra.percent) || 100) / 100)) : s.zoom.value
      const [dx, dy] = action === 'pan' ? { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[extra.direction] || [0, 0] : [0, 0]
      const cx = s.width / 2 / s.zoom.value - s.scrollX, cy = s.height / 2 / s.zoom.value - s.scrollY
      a.updateScene({ appState: { zoom: { value: z }, scrollX: s.width / 2 / z - cx + (dx * s.width * 0.4) / z, scrollY: s.height / 2 / z - cy + (dy * s.height * 0.4) / z } })
      return
    }
    const els = a.getSceneElements().filter((e) => !ids?.length || ids.includes(e.id))
    if (els.length) fitTo(els, animate, ids?.length ? 1.3 : 1)
    else if (!ids?.length) a.updateScene({ appState: { zoom: { value: 1 }, scrollX: 0, scrollY: 0 } }) // an empty board starts at 100%
  }
  // The parts of the window a drawing can use: under the toolbar, and above, below or
  // beside the floating chat or panel. A sliver is no use, so those are left out.
  const free = () => {
    const s = ex.current.getAppState(), p = panel.current, top = 100, side = 48, foot = 60, W = s.width, H = s.height
    const x = 16 + p.x * Math.max(0, W - 32 - p.w), y = 16 + p.y * Math.max(0, H - 32 - p.h), tall = H - top - foot, wide = W - side * 2
    const ways = [{ x: side, y: top, w: wide, h: y - 24 - top }, { x: side, y: Math.max(top, y + p.h + 24), w: wide, h: H - foot - Math.max(top, y + p.h + 24) }]
    if (W >= 1000) ways.push({ x: side, y: top, w: x - 24 - side, h: tall }, { x: x + p.w + 24, y: top, w: W - side - (x + p.w + 24), h: tall })
    const fair = ways.filter((r) => r.h > H * 0.4 && r.w > Math.min(W * 0.45, wide))
    return fair.length ? fair : [{ x: side, y: top, w: wide, h: Math.max(tall * 0.5, y - 24 - top) }]
  }
  const best = (b, maxZoom = 1) => free().map((r) => ({ ...r, z: Math.min(maxZoom, Math.max(0.1, Math.min(r.w / Math.max(b.w, 1), r.h / Math.max(b.h, 1)))) })).reduce((p, q) => (q.z > p.z ? q : p))
  const fitTo = (els, animate, maxZoom = 1) => {
    const a = ex.current, s = a.getAppState(), b = bounds(els), r = best(b, maxZoom), z = r.z, w = r.w, h = r.h, pad = { side: r.x, top: r.y }
    const to = { z, x: (pad.side + w / 2) / z - (b.x + b.w / 2), y: (pad.top + h / 2) / z - (b.y + b.h / 2) }
    const from = { z: s.zoom.value, x: s.scrollX, y: s.scrollY }
    const token = (timers.current.camera = {})
    const steps = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches && document.visibilityState === 'visible' ? 250 : 0
    const t0 = performance.now()
    const frame = () => {
      if (timers.current.camera !== token) return
      const t = steps ? Math.min(1, (performance.now() - t0) / steps) : 1, k = 1 - (1 - t) ** 3, mix = (p, q) => p + (q - p) * k
      a.updateScene({ appState: { zoom: { value: mix(from.z, to.z) }, scrollX: mix(from.x, to.x), scrollY: mix(from.y, to.y) }, captureUpdate: CaptureUpdateAction.EVENTUALLY })
      if (t < 1) requestAnimationFrame(frame)
    }
    frame()
  }
  const pointAt = (els) => {
    const e = els.at(-1)
    if (!e) return
    ex.current?.updateScene({ collaborators: new Map([[AGENT, { id: AGENT, username: 'Agent', color: { background: '#171717', stroke: '#171717' }, pointer: { x: e.x + e.width * 0.8, y: e.y + e.height * 0.8, tool: 'pointer' } }]]) })
    clearTimeout(timers.current.cursor)
    timers.current.cursor = setTimeout(() => ex.current?.updateScene({ collaborators: new Map() }), 1200)
  }

  // ---- the drawing while the agent is still writing it. It is only for looking at:
  // never saved, never in undo, and never part of what the agent reads.
  const showDraft = async (me) => {
    const d = me.draft
    if (!d || me.spec || held.current || me.drawing || me.working.size || me.ac.signal.aborted || running.current !== me || ex.current?.getAppState().cursorButton === 'down') return
    me.drawing = true; me.draft = null
    try {
      if (me.sketch?.callId !== d.callId) me.sketch = { callId: d.callId, board: activeRef.current }
      const els = await sketch(elementsOf(activeRef.current), d.name, d.args, me.sketch)
      if (els?.length && !me.working.size && !me.ac.signal.aborted && me.sketch?.board === activeRef.current) {
        const s = ex.current.getAppState(), b = bounds(els), seen = { x: -s.scrollX, y: -s.scrollY, w: s.width / s.zoom.value, h: s.height / s.zoom.value }
        me.first ||= performance.now() - me.spokeAt
        ex.current.updateScene({ elements: [...elementsOf(activeRef.current), ...els], captureUpdate: CaptureUpdateAction.EVENTUALLY })
        // Move the camera once for room to grow, not at every new shape.
        const room = { x: b.x, y: b.y, width: Math.max(b.w, 1120), height: Math.max(b.h * 1.15, 420) }
        if (!me.sketch.shown || b.x + b.w > seen.x + seen.w - 40 || b.y + b.h > seen.y + seen.h - 120 / s.zoom.value) fitTo([room], !!me.sketch.shown)
        me.sketch.shown = true; pointAt(els.filter((e) => !e.containerId))
      }
    } catch (e) { console.warn('preview', e) }
    me.drawing = false
    if (me.draft) setTimeout(() => showDraft(me), 40)
  }
  // EVENTUALLY keeps these steps out of the undo history until the finished drawing goes in as one entry. NEVER would hide the drawing from undo.
  const wipeDraft = () => { const all = ex.current?.getSceneElementsIncludingDeleted() || []; if (all.some((e) => e.customData?.draft)) ex.current.updateScene({ elements: real(all), captureUpdate: CaptureUpdateAction.EVENTUALLY }) }
  const smooth = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && document.visibilityState === 'visible'
  // Each shape glides from where it was sketched to where the finished layout wants it.
  const glide = async (board, out, at, signal) => {
    const from = new Map(out.nodes.map((id, i) => [id, at[i]]).filter(([, p]) => p)), parts = out.elements.filter((e) => from.has(e.id) || from.has(e.containerId)), home = new Map(out.elements.map((e) => [e.id, e]))
    const t0 = performance.now(), MS = 320
    for (let t = 0; t < 1 && !signal?.aborted && activeRef.current === board;) {
      t = Math.min(1, (performance.now() - t0) / MS)
      const left = (1 - t) ** 3
      const now = parts.map((e) => { const n = home.get(e.containerId || e.id), [x, y] = from.get(n.id); return { ...e, x: e.x + (x - n.x - n.width / 2) * left, y: e.y + (y - n.y - n.height / 2) * left } })
      ex.current.updateScene({ elements: [...elementsOf(board).filter((e) => !from.has(e.id) && !from.has(e.containerId)), ...now], captureUpdate: CaptureUpdateAction.EVENTUALLY })
      await new Promise((r) => requestAnimationFrame(r))
    }
  }

  // ---- you speak, the drawing holds still until it is clear what you want
  const held = useRef(null)
  const calm = () => held.current?.wait
  const release = () => { const h = held.current; if (!h) return; held.current = null; clearTimeout(h.timer); h.go(); const me = running.current; if (me?.draft) showDraft(me) }
  // Never for long: a television in the room must not stop the work.
  const pause = (ms = 4000) => {
    const me = running.current
    if (!me || me.spec) return
    if (!held.current) { let go; const wait = new Promise((r) => { go = r }); held.current = { wait, go, since: performance.now() } }
    const h = held.current
    clearTimeout(h.timer); h.timer = setTimeout(release, Math.min(ms, Math.max(0, h.since + 15000 - performance.now())))
  }

  // ---- running operations. boardId lets a background job keep drawing on its own board.
  const rewind = (from, to, none) => {
    let last = from.current.pop()
    while (last && !store.current.has(last.board)) last = from.current.pop()
    if (!last) return none
    if (last.board !== activeRef.current) switchTo(last.board)
    const was = elementsOf(last.board)
    let now = was
    for (const u of [...last.steps].reverse()) now = revert(now, u)
    setElements(last.board, now)
    to.current.push({ board: last.board, steps: [changes(was, now)] })
    return null
  }
  const undoLast = (steps = 1) => { for (let i = 0; i < Math.min(50, Math.max(1, Number(steps) || 1)); i++) { const no = rewind(undoStack, redoStack, 'Nothing to undo'); if (no) return i ? 'Undone' : no } return 'Undone' }
  const remember = (group, board, undo) => {
    if (!undo.length && !undo.order) return
    if (!undoStack.current.includes(group)) { group.board = board; undoStack.current.push(group); if (undoStack.current.length > 50) undoStack.current.shift() }
    group.steps.push(undo); redoStack.current = []
  }
  // Excalidraw's own actions: note what changed, so our undo covers them too.
  const byExcalidraw = (group, fn) => {
    if (!native.current?.ok) throw new Error('Excalidraw is still loading')
    // A copy, because Excalidraw changes some elements in place.
    const was = structuredClone(ex.current.getSceneElementsIncludingDeleted()), out = fn(native.current)
    const undo = changes(was, ex.current.getSceneElementsIncludingDeleted())
    remember(group, activeRef.current, undo); note(activeRef.current)
    if (undo.length) { recent.current = undo.map((u) => u.id); saveSoon(activeRef.current) }
    return out
  }
  const appAction = async ({ action, value, keep }, group) => {
    const v = String(value ?? '').trim(), a = ex.current
    if (action === 'use_tool') return native.current.tool(v === 'pencil' || v === 'freehand' ? 'freedraw' : v, keep)
    if (SWITCHES.includes(action) || action === 'background') { const out = native.current.set(action, v); if (action === 'dark') localStorage.setItem('theme', a.getAppState().theme); return out }
    if (action === 'open') {
      const show = (appState) => { flushSync(() => a.updateScene({ appState: { openDialog: null } })); flushSync(() => a.updateScene({ appState })); return 'Opened' }
      if (v === 'search') { native.current.run('searchMenu'); return 'Opened' }
      if (v === 'library') { a.toggleSidebar({ name: 'default', tab: 'library', force: true }); return 'Opened' }
      const dialog = { help: { name: 'help' }, commands: { name: 'commandPalette' }, export: { name: 'imageExport' }, mermaid: { name: 'ttd', tab: 'mermaid' } }[v]
      if (!dialog) throw new Error('open can be search, help, commands, library, export or mermaid')
      return show({ openDialog: dialog })
    }
    if (action === 'save') {
      const elements = a.getSceneElements(), appState = { ...a.getAppState(), exportBackground: true }, files = a.getFiles(), name = tabsRef.current.find((t) => t.id === activeRef.current).name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'board'
      if (!elements.length) throw new Error('This board is empty')
      if (v === 'svg') download(new Blob([(await exportToSvg({ elements, appState, files })).outerHTML], { type: 'image/svg+xml' }), `${name}.svg`)
      else if (v === 'excalidraw' || v === 'file') download(new Blob([serializeAsJSON(elements, appState, files, 'local')], { type: 'application/json' }), `${name}.excalidraw`)
      else download(await exportToBlob({ elements, appState, files, mimeType: 'image/png', exportPadding: 24, getDimensions: (width, height) => ({ width: width * 2, height: height * 2, scale: 2 }) }), `${name}.png`)
      return 'Saved to your downloads'
    }
    if (action === 'insert') {
      if (v !== 'image' && v !== 'file') {
        const s = a.getAppState()
        const el = byExcalidraw(group, (n) => { let e; flushSync(() => { e = n.app.insertEmbeddableElement({ sceneX: s.width / 2 / s.zoom.value - s.scrollX - 280, sceneY: s.height / 2 / s.zoom.value - s.scrollY - 157, link: /^https?:/i.test(v) ? v : `https://${v}` }) }); return e })
        if (!el) throw new Error('That address cannot be embedded')
        return 'Embedded'
      }
      // Browsers open the file picker only from a real click, so ask for one.
      const got = await confirm(v === 'image' ? 'Choose an image from your computer' : 'Choose an Excalidraw file', 'Browse', () => (v === 'image' ? native.current.tool('image') : pickFile('.excalidraw,.json,.png,.svg')))
      if (!got) return 'The user declined.'
      if (v === 'image') return 'The picker is open'
      const file = got === true ? null : await got
      if (!file) return 'Nothing was chosen'
      const scene = await loadFromBlob(file, null, null), id = newBoard(file.name.replace(/\.[^.]+$/, ''))
      a.addFiles(Object.values(scene.files || {})); store.current.get(id).files = scene.files || {}
      setElements(id, scene.elements); camera('fit', undefined, false)
      return 'Opened in a new tab'
    }
    throw new Error(`Unknown action ${action}`)
  }
  const runOp = async (name, args, { boardId, group, signal, drawn } = {}) => {
    if (name === 'ready') return 'Go'
    if (signal) await calm()
    await handsOff()
    if (signal?.aborted) return 'Stopped'
    const find = (n) => findTab(tabsRef.current, activeRef.current, n)
    if (name === 'new_board') { const id = newBoard(args.name); return { board: tabsRef.current.at(-1).name, id } }
    if (name === 'switch_board') { switchTo(find(args.name).id); return 'Switched' }
    if (name === 'rename_board') { rename(args.tab ? find(args.tab).id : boardId || activeRef.current, args.name); return 'Renamed' }
    if (name === 'duplicate_board') { duplicateBoard(args.name); return 'Copied to a new tab' }
    if (name === 'close_tabs') {
      const gone = [...new Set((args.names || []).map(find))]
      if (!gone.length) throw new Error('Which tab?')
      if (gone.length >= tabsRef.current.length) throw new Error('One tab has to stay open')
      const full = gone.filter((t) => elementsOf(t.id).some((e) => !e.isDeleted))
      if (full.length) {
        const names = full.slice(0, 3).map((t) => `“${t.name}”`).join(', ') + (full.length > 3 ? ` and ${full.length - 3} more` : '')
        if (!(await confirm(`Delete ${names}? This can't be undone.`, full.length > 1 ? `Delete ${gone.length} tabs` : 'Delete tab'))) { if (running.current) running.current.declined = true; return 'The user declined. Nothing was deleted.' }
        if (signal?.aborted) return 'Stopped'
      }
      for (const t of gone) if (tabsRef.current.some((x) => x.id === t.id)) closeBoard(t.id)
      return `Deleted ${gone.length}`
    }
    if (name === 'undo') return running.current?.rolledBack ? 'Already undone' : undoLast(args.steps)
    if (name === 'redo') return rewind(redoStack, undoStack, 'Nothing to redo') || 'Done'
    if (name === 'style' || name === 'edit') {
      const held = name === 'style' && args.ids?.length ? native.current.selected() : null
      const had = new Set(ex.current.getSceneElementsIncludingDeleted().map((e) => e.id)), out = byExcalidraw(group, (n) => n[name](args)), did = args.action === 'duplicate' ? recent.current.filter((id) => !had.has(id)) : recent.current
      // Excalidraw drops a copy almost on top of the original, and bigger text needs more room.
      if (args.action === 'duplicate' || /^(align|distribute|center|flip)_/.test(args.action) || args.font_size || args.font) {
        await new Promise((r) => requestAnimationFrame(r))
        const board = activeRef.current, was = elementsOf(board), fixed = await applyOp(was, 'make_room', { ids: did, block: args.action === 'duplicate' }, pinsOf(board))
        if (fixed.undo.length) { remember(group, board, fixed.undo); merge(board, fixed, was); recent.current = did }
        if (args.action === 'duplicate') camera('fit')
      }
      // Your own selection comes back, so Excalidraw's panel does not cover the drawing.
      if (held) native.current.select(held)
      return out
    }
    if (name === 'app') return appAction(args, group)
    if (name === 'write_page') { setPage({ title: String(args.title || 'Notes'), text: String(args.text || '') }); return 'The page is open' }
    if (name === 'view') {
      const pickable = () => ex.current.getSceneElements().filter((e) => !e.containerId && !e.locked).map((e) => e.id)
      if (args.action === 'select') native.current.select(args.ids || [])
      else if (args.action === 'select_all') native.current.select(pickable())
      else if (args.action === 'clear_selection') native.current.select([])
      else camera(args.action, args.ids, true, args)
      return 'Done'
    }
    if (name === 'show') {
      const ids = (args.ids || []).filter((id) => ex.current.getSceneElements().some((e) => e.id === id))
      setShown({ text: String(args.text), ids })
      const s = ex.current.getAppState(), b = ids.length && bounds(ex.current.getSceneElements().filter((e) => ids.includes(e.id)))
      if (b) { const x = (b.x + s.scrollX) * s.zoom.value, y = (b.y + s.scrollY) * s.zoom.value; if (x < 20 || y < 70 || x + b.w * s.zoom.value > s.width - 20 || y + b.h * s.zoom.value > s.height - 20 || s.zoom.value < 0.35) camera('focus', ids) }
      return 'Shown'
    }
    const board = boardId && store.current.has(boardId) ? boardId : activeRef.current
    if (name === 'read_board') return describe(elementsOf(board), {}, [], { pins: pinsOf(board) })
    if (!Object.hasOwn(OPS, name)) throw new Error(`Unknown action ${name}`)
    // Only wholesale deletion needs a yes. Everything else can be undone.
    const count = name === 'clear_board' ? elementsOf(board).filter((e) => !e.isDeleted && !e.containerId && e.type !== 'arrow').length : name === 'delete_items' ? (args.ids || []).length : 0
    if ((name === 'clear_board' && count) || count > 5) {
      const yes = await confirm(name === 'clear_board' ? 'Clear everything on this board?' : `Delete ${count} items?`, name === 'clear_board' ? 'Clear board' : 'Delete')
      if (signal?.aborted) return 'Stopped'
      if (!yes && running.current) running.current.declined = true
      if (!yes) return 'The user declined. Nothing was deleted.'
    }
    const was = elementsOf(board), area = free().reduce((p, q) => (q.w * q.h > p.w * p.h ? q : p))
    const eye = ex.current.getAppState()
    setView(area.w, area.h - (args.title ? 70 : 0), board === activeRef.current ? [(area.x + area.w / 2) / eye.zoom.value - eye.scrollX, (area.y + area.h / 2) / eye.zoom.value - eye.scrollY] : null)
    let out
    try { out = await applyOp(was, name, args, pinsOf(board)) } catch (e) { if (drawn) wipeDraft(); throw e }
    if (signal?.aborted) return 'Stopped'
    remember(group, board, out.undo)
    if (board === activeRef.current) {
      // Reveal new shapes one by one, so you can follow what is being drawn.
      const known = new Set(was.map((e) => e.id))
      let fresh = out.elements.filter((e) => !known.has(e.id) && !e.isDeleted && !e.containerId)
      // Background work leaves your view alone, unless there was nothing here to look at.
      if (fresh.length > 1 && (!boardId || !was.some((e) => !e.isDeleted))) fitTo(boardFocus(name, out, was), !!drawn)
      if (drawn?.at && out.nodes && smooth()) { await glide(board, out, drawn.at, signal); const placed = new Set(out.nodes); fresh = fresh.filter((e) => !placed.has(e.id)) }
      else if (drawn) fresh = []
      if (fresh.length > 1 && smooth()) {
        const order = [...fresh.filter((e) => e.type !== 'arrow'), ...fresh.filter((e) => e.type === 'arrow')]
        const gap = Math.min(40, (drawn ? 220 : 350) / order.length)
        for (const e of order) {
          if (signal) await calm()
          if (signal?.aborted || activeRef.current !== board) break
          const now = new Map(elementsOf(board).map((x) => [x.id, x]))
          for (const x of out.elements) if (x.id === e.id || x.containerId === e.id) now.set(x.id, x)
          ex.current.updateScene({ elements: [...now.values()], captureUpdate: CaptureUpdateAction.EVENTUALLY })
          pointAt([e])
          await new Promise((r) => setTimeout(r, gap))
        }
        await handsOff()
      }
    }
    if (signal?.aborted) {
      // Stopped part way through this drawing: take away the half that is there.
      group.steps.pop()
      const isNew = new Set(out.undo.filter((u) => !u.before).map((u) => u.id))
      setElements(board, revert(elementsOf(board), out.undo.filter((u) => isNew.has(u.id))))
      return 'Stopped'
    }
    merge(board, out, was)
    if (board === activeRef.current) {
      // Neighbours that only stepped aside are not what "that" means next.
      const aside = new Set(out.moved)
      recent.current = out.changed.filter((id) => !aside.has(id))
      const els = recent.current.map((id) => ex.current.getSceneElements().find((e) => e.id === id)).filter(Boolean)
      pointAt(els)
      if (['arrange', 'group_into_columns', 'move_items', 'add_shapes', 'frame', 'resize', 'fix_layout'].includes(name) || out.moved.length) camera('fit')
    }
    const said = out.left.length ? `${out.result}. Still wrong: ${out.left.slice(0, 5).map((p) => p.text).join('; ')}` : out.result
    return running.current ? { said, left: out.left.length, faults: out.faults && { ...out.faults, ...audit(elementsOf(board)), shapes: out.nodes?.length } } : said
  }
  const boardFocus = (name, out, was) => (name.startsWith('create_') && was.some((e) => !e.isDeleted) ? out.elements.filter((e) => out.changed.includes(e.id) && !e.isDeleted) : out.elements.filter((e) => !e.isDeleted))

  // ---- commands
  const DONE = { create_diagram: 'Drawn', create_table: 'Drawn', create_timeline: 'Drawn', create_sequence: 'Drawn', create_chart: 'Drawn', create_mind_map: 'Drawn', create_schema: 'Drawn', create_swimlanes: 'Drawn', create_cycle: 'Drawn', create_matrix: 'Drawn', create_tree: 'Drawn', icons: 'Icons changed', add_shapes: 'Added', connect: 'Connected', update_shapes: 'Updated', delete_items: 'Deleted', clear_board: 'Cleared', move_items: 'Moved', arrange: 'Tidied up', group_into_columns: 'Grouped', style: 'Restyled', resize: 'Resized', fix_layout: 'Tidied up', frame: 'Framed', draw: 'Drawn', undo: 'Undone', new_board: 'New tab', switch_board: 'Switched', close_tabs: 'Tab deleted', rename_board: 'Renamed' }
  const sayDone = (did) => [...new Set(did.map((n) => DONE[n]).filter(Boolean))].slice(0, 3).join(', ') || 'Done'
  // ---- the conversation: one per board, saved with it
  const chatSave = useRef(Promise.resolve())
  const setChat = (board, chat) => {
    const b = store.current.get(board)
    if (!b) return // the tab was deleted meanwhile
    b.chat = chat; redrawChat((n) => n + 1)
    chatSave.current = chatSave.current.then(() => store.current.has(board) && (async () => { const known = stamps(b.chat, ONCE), r = await api.saveChat(board, b.chat, b.heardOf); b.heardOf = known; if (r.merged) pullRef.current(board) })()).catch((e) => setLine({ kind: 'error', text: `Chat not saved: ${e.message}` }))
  }
  const tell = (board, who, text, more) => {
    const m = { id: uid(), who, text, at: Date.now(), ...more }, chat = [...(store.current.get(board)?.chat || [])]
    // An answer goes right under its question, even when you have asked more since.
    const i = m.re ? chat.findIndex((x) => x.id === m.re) : -1
    if (i < 0) chat.push(m); else chat.splice(i + 1, 0, m)
    setChat(board, chat)
    return m.id
  }
  const forget = (board, id) => setChat(board, (store.current.get(board)?.chat || []).filter((m) => m.id !== id))
  // The conversation, for the agent: this board's, and what was said last on the others.
  const before = () => recall(store.current.get(activeRef.current).chat, tabsRef.current.filter((t) => t.id !== activeRef.current).map((t) => ({ name: t.name, chat: store.current.get(t.id)?.chat || [] })))
  // The request opened a tab of its own, so the conversation goes along.
  const follow = (me) => {
    const from = store.current.get(me.board), to = activeRef.current, q = from?.chat.find((m) => m.id === me.mid)
    if (!q || to === me.board) return
    forget(me.board, me.mid); setChat(to, [...store.current.get(to).chat, q])
    me.board = to; setWorking({ board: to, mid: me.mid })
  }
  const showChat = (open) => {
    setChatOpen(open); localStorage.setItem('history', open ? '1' : '0')
  }
  // onClick is for things a browser allows only from a real click, like a file picker.
  const confirm = (text, yes, onClick) => new Promise((resolve) => {
    askRef.current?.(false)
    const done = (v, clicked) => {
      if (v && onClick && !clicked) return setAsk({ text: `${text}. Your browser needs a click for this`, yes, plain: true })
      clearTimeout(timer); askRef.current = null; setAsk(null)
      resolve(v && onClick ? onClick() || true : v)
    }
    const timer = setTimeout(() => done(false), 30000) // no answer means no
    askRef.current = done; setAsk({ text, yes, plain: !!onClick })
  })
  const revertGroup = (group) => {
    undoStack.current = undoStack.current.filter((g) => g !== group)
    for (const u of [...group.steps].reverse()) if (store.current.has(group.board)) setElements(group.board, revert(elementsOf(group.board), u))
    group.steps = []
  }
  const stopAll = () => {
    queue.current = []
    askRef.current?.(false)
    running.current?.ac.abort(); release()
    if (jobRef.current) api.stopJob().catch(() => {})
    setLine({ kind: 'done', text: 'Stopped' })
  }
  // What any agent gets to see with a request.
  const context = (text) => {
    const s = ex.current.getAppState(), named = (n) => text.toLowerCase().includes(n.toLowerCase()) || (/\b(same|copy|like|other|previous|last|all|both|every)\b.*\b(tabs?|boards?)\b/i.test(text))
    return {
      boards: tabsRef.current.map((t) => (t.id === activeRef.current ? { name: t.name, open: true } : { name: t.name, ...(named(t.name) ? outline(store.current.get(t.id).elements) : { contains: brief(store.current.get(t.id).elements) }) })),
      map: describe(elementsOf(activeRef.current), s.selectedElementIds, recent.current, { pins: pinsOf(activeRef.current), seen: { x1: -s.scrollX, y1: -s.scrollY, x2: s.width / s.zoom.value - s.scrollX, y2: s.height / s.zoom.value - s.scrollY } }),
      pointed_at: pointed.current,
      screen: { zoom_percent: Math.round(s.zoom.value * 100), center: [Math.round(s.width / 2 / s.zoom.value - s.scrollX), Math.round(s.height / 2 / s.zoom.value - s.scrollY)], tool: s.activeTool.type, on: SWITCHES.filter((k) => ({ grid: s.gridModeEnabled, zen: s.zenModeEnabled, view_only: s.viewModeEnabled, snap: s.objectsSnapModeEnabled, stats: s.stats?.open, dark: s.theme === 'dark' })[k]) },
      history: before(), docs: papers(store.current.get(activeRef.current).chat),
    }
  }
  // ---- one thought, even when you paused in the middle of it
  const began = useRef(0), said$ = useRef(null), finished = useRef(null)
  const REVERSIBLE = (n) => Object.hasOwn(OPS, n) || n === 'style' || n === 'show' || n === 'read_document'
  const joins = (text) => {
    const last = said$.current
    if (!last || last.board !== activeRef.current || askRef.current || !carriesOn(last.text, text, began.current - last.at, tabsRef.current.map((t) => t.name))) return null
    const me = running.current?.mid === last.mid ? running.current : finished.current?.mid === last.mid ? finished.current : null, waiting = queue.current.find((q) => q.mid === last.mid)
    if (!waiting && (!me || me.ac.signal.aborted && !me.settled || !me.did.every(REVERSIBLE))) return null
    return { last, me, waiting, text: `${last.text.replace(/[.\s…]+$/, '')} ${/^(?:I\b|[A-Z]{2})/.test(text) ? text : text[0].toLowerCase() + text.slice(1)}` }
  }
  // Start over with the whole sentence, so the first half never leaves its own guess behind.
  const joinUp = ({ last, me, waiting, text }, spokeAt) => {
    said$.current = { ...last, text, at: spokeAt }; setHeard({ text, live: false }); setShown(null)
    const chat = store.current.get(last.board).chat
    setChat(last.board, chat.filter((m) => m.re !== last.mid).map((m) => (m.id === last.mid ? { ...m, text } : m)))
    if (waiting) { waiting.text = text; return }
    if (me === running.current) { me.corrected = true; me.ac.abort(); askRef.current?.(false); release() } else { finished.current = null; opChain.current = opChain.current.catch(() => {}).then(() => revertGroup(me.group)) }
    queue.current.unshift({ text, spokeAt, board: last.board, mid: last.mid, given: last.given }); pump()
  }
  // It is drawn and only being looked over. Whatever you say next is about the finished thing.
  const settle_ = () => { const me = running.current; if (!me?.checking || me.settled) return; me.settled = true; me.ac.abort(); askRef.current?.(false); release() }
  const submit = (raw, spokeAt, given) => {
    const text = raw.trim(), typed = spokeAt === undefined
    if (typed) spokeAt = performance.now()
    if (!text) return
    const kin = typed ? null : joins(text)
    const early = running.current?.spec ? running.current : null
    setHeard({ text, live: false })
    if (kin) { if (early) bin(early); return joinUp(kin, spokeAt) }
    if (early && same(early.text, text)) return commit(early, text, spokeAt)
    if (early) bin(early)
    const bye = goodbye(text)
    if (bye) {
      // Listening ends. Whatever is being drawn is finished; "stop" is for cancelling that.
      askRef.current?.(false)
      const was = !!stopMic.current
      if (was) micOff(true)
      if (bye.rest) return submit(bye.rest, spokeAt)
      if (running.current) setHeard({ text: '', live: false }); else setLine({ kind: 'done', text: was ? 'Goodbye. The microphone is off.' : 'Goodbye.' })
      return
    }
    const said = plain(text)
    if (askRef.current && (YES.test(said) || NO.test(said))) return askRef.current(YES.test(said))
    const hit = given || givenRef.current.length ? null : instant(text, tabsRef.current.map((t) => t.name), redoStack.current.length > 0)
    if (hit) {
      settle_(); said$.current = null
      if (hit.name === 'stop') return stopAll()
      if (hit.name === 'chat') { showChat(hit.args.open); setHeard({ text: '', live: false }); return setLine({ kind: 'done', text: '' }) }
      // Moving around shows for itself, so only a failure is worth a line in the chat.
      const quietly = ['view', 'switch_board', 'new_board'].includes(hit.name), board = activeRef.current, mid = quietly ? null : tell(board, 'you', text)
      // Behind whatever is being drawn, so "undo" never lands halfway through it.
      const group = { steps: [] }
      const work = (opChain.current = opChain.current.catch(() => {}).then(() => runOp(hit.name, hit.args, { group })))
      work.then((out) => { const say = typeof out === 'string' && /^(Nothing|The user)/.test(out) ? (/^The/.test(out) ? 'Kept. Nothing was deleted.' : out) : DONE[hit.name] || 'Done'; setLine({ kind: 'done', text: say, told: true }); if (!quietly) tell(board, 'agent', say, { re: mid, did: hit.name }) }, (e) => { setLine({ kind: 'error', text: e.message, told: true }); tell(board, 'agent', e.message, { re: mid || tell(board, 'you', text), bad: true }) })
      return
    }
    setShown((s) => { pointed.current = s?.ids?.length ? s.ids : []; return null })
    if (interruption(text) !== 'carry') given ||= takeGiven()
    if (running.current && interruption(text) !== 'carry') settle_()
    const now = running.current && !running.current.ac.signal.aborted ? running.current : null, kind = now ? (given ? 'add' : interruption(text)) : null
    if (kind === 'carry') { setHeard({ text: '', live: false }); return release() }
    if (kind === 'hold') { pause(8000); return setLine({ kind: 'working', text: 'Paused. Go on.' }) }
    const board = activeRef.current, mid = tell(board, 'you', text, given && { docs: given.docs, pics: given.images?.length || undefined })
    said$.current = typed ? null : { text, at: spokeAt, board, mid, given }
    const leave = () => { now.ac.abort(); askRef.current?.(false); release() }
    if (kind === 'drop') { now.corrected = true; leave(); setLine({ kind: 'done', text: 'Taken back', told: true }); return tell(board, 'agent', 'Taken back. What would you like instead?', { re: mid, did: 'took it back' }) }
    if (kind === 'correct') {
      // Take back the half-done attempt, then redo it with the correction.
      now.corrected = true; leave()
      queue.current.unshift({ text, spokeAt, board, mid, from: now.text })
    } else if (kind === 'mix') {
      now.merged = true; leave()
      queue.current.unshift({ text, spokeAt, board, mid, onto: now.text })
    } else if (kind === 'new') {
      now.aside = true; leave()
      for (const q of queue.current) tell(q.board, 'agent', 'Set aside', { re: q.mid })
      queue.current = [{ text, spokeAt, board, mid }]
    } else { release(); queue.current.push({ text, spokeAt, board, mid, given }) }
    pump()
  }
  // ---- a head start: the agent begins on a short breath, but nothing it does reaches the
  // board until your sentence turns out to be exactly that. Otherwise it is thrown away.
  const tries = useRef(0), taken = useRef(null), answer = useRef(null); answer.current = shown
  const commit = (me, text, spokeAt) => {
    pointed.current = answer.current?.ids || []; setShown(null)
    me.board = activeRef.current; me.mid = tell(me.board, 'you', text); me.spokeAt = spokeAt; me.spec = false
    said$.current = { text, at: spokeAt, board: me.board, mid: me.mid }
    setWorking({ board: me.board, mid: me.mid }); setLine({ kind: 'working', text: me.caption || '' })
    me.go(); showDraft(me)
  }
  const bin = (me) => { me.binned = true; me.ac.abort(); me.go(); if (running.current === me) running.current = null }
  const unsure = () => { if (running.current?.spec) bin(running.current) }
  const HARMLESS = ['view', 'chat', 'switch_board', 'stop']
  const onLull = (words, at) => {
    const hit = instant(words, tabsRef.current.map((t) => t.name), redoStack.current.length > 0)
    // Harmless to be wrong about these, so they need not wait for the end.
    if (hit && !askRef.current && (hit.name === 'stop' ? running.current && !running.current.spec : HARMLESS.includes(hit.name))) { unsure(); submit(words, at); taken.current = words; return }
    if (hit || running.current || queue.current.length || askRef.current || tries.current >= 3 || goodbye(words) || !startable(words) || pauseFor(words) > 1000 || joins(words) || givenRef.current.length) return
    tries.current++
    pointed.current = answer.current?.ids || []
    queue.current.push({ text: words, spokeAt: at, board: activeRef.current, spec: true }); pump()
  }
  // ---- notes, documents and pictures to draw from
  const [given, setGiven_] = useState([]), givenRef = useRef([]), seen$ = useRef(new Map())
  const setGiven = (fn) => { givenRef.current = fn(givenRef.current); setGiven_(givenRef.current) }
  const give = (files) => {
    for (const f of files.slice(0, 4 - Math.min(4, givenRef.current.length))) {
      const id = uid()
      setGiven((l) => [...l, { id, name: f.name || 'Picture', busy: true }])
      openFile(f).then((got) => setGiven((l) => l.map((g) => (g.id === id ? { id, ...got } : g))), (e) => { setGiven((l) => l.filter((g) => g.id !== id)); setLine({ kind: 'error', text: e.message }) })
    }
  }
  const giveNotes = (text) => setGiven((l) => [...l, { id: uid(), name: l.some((g) => g.name === 'Pasted notes') ? `Pasted notes ${l.length + 1}` : 'Pasted notes', text: text.slice(0, 40000), short: text.length > 40000 || undefined }].slice(-4))
  const takeGiven = () => {
    const l = givenRef.current.filter((g) => !g.busy)
    if (!l.length) return undefined
    setGiven((all) => all.filter((g) => g.busy))
    return { docs: l.filter((g) => g.text).map(({ name, text }) => ({ name, text })), images: l.flatMap((g) => g.images || []).slice(0, 4) }
  }
  // Send works while a file is still being read: it goes when the reading is done.
  const sendTyped = async (text) => {
    const waiting = new Set(givenRef.current.filter((g) => g.busy).map((g) => g.id))
    for (let i = 0; i < 600 && givenRef.current.some((g) => g.busy); i++) await new Promise((r) => setTimeout(r, 100))
    // One could not be read, and the reason is on screen. Asking without it would only get a guess.
    if (givenRef.current.filter((g) => !g.busy && waiting.has(g.id)).length < waiting.size) return false
    submitRef.current(text || (givenRef.current.length ? 'Turn this into the drawing that shows it best' : ''))
    return true
  }
  // A picture you selected on the board, or gave a moment ago, when the words are about it.
  const pictures = async (text, fresh, board) => {
    if (fresh?.length) { seen$.current.set(board, fresh); return fresh }
    const s = ex.current.getAppState(), files = ex.current.getFiles(), picked = ex.current.getSceneElements().filter((e) => e.type === 'image' && s.selectedElementIds[e.id] && !e.customData?.icon && files[e.fileId]).slice(0, 2)
    if (picked.length && /\b(this|that|these|those|it|picture|image|screenshot|photo|sketch|drawing)\b/i.test(text)) return (await Promise.all(picked.map((e) => shrink(files[e.fileId].dataURL).catch(() => null)))).filter(Boolean)
    return /\b(picture|image|screenshot|photo|sketch|you missed|left out)\b/i.test(text) ? seen$.current.get(board) || [] : []
  }
  useEffect(() => {
    const field = (e) => e.target.closest?.('input,textarea,[contenteditable=true]')
    const paste = (e) => {
      if (field(e) || !e.clipboardData) return
      const papers = [...e.clipboardData.files].filter(isPaper), text = e.clipboardData.getData('text/plain')
      if (!papers.length && !(isNotes(text) && !text.includes('\t'))) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (papers.length) give(papers); else giveNotes(text)
    }
    const drag = (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault() }
    const drop = (e) => {
      const files = [...(e.dataTransfer?.files || [])], onBar = e.target.closest?.('.bar'), mine = files.filter((f) => isPaper(f) || (onBar && isPicture(f)))
      if (onBar && files.length) e.preventDefault()
      if (!mine.length) return
      e.preventDefault(); e.stopImmediatePropagation(); give(mine)
    }
    window.addEventListener('paste', paste, true); window.addEventListener('dragover', drag, true); window.addEventListener('drop', drop, true)
    return () => { window.removeEventListener('paste', paste, true); window.removeEventListener('dragover', drag, true); window.removeEventListener('drop', drop, true) }
  }, [])
  const pointed = useRef([]), opChain = useRef(Promise.resolve())
  const pump = async () => {
    if (running.current || !queue.current.length) return
    const { text, spokeAt, from, onto, spec, board, mid, given } = queue.current.shift()
    const ac = new AbortController(), group = { steps: [] }
    const me = (running.current = { id: uid(), ac, group, spokeAt, board, mid, text: from || onto ? `${from || onto} (${text})` : text, did: [], working: new Set(), rolledBack: !!from, spec })
    me.ready = new Promise((r) => { me.go = r })
    const problems = []
    let caption = ''
    if (!spec) { setWorking({ board, mid }); setLine({ kind: 'working', text: '' }) }
    try {
      const ask = from ? `${text}\n(They said this to correct an earlier request: "${from}". That attempt has been taken back, so the board no longer has it. Do the earlier request again as corrected. Where the two disagree, on a number, a name or the kind of drawing, only the correction counts.)` : onto ? `${onto}\nWhile you were working on that, the user added: "${text}". Whatever you had finished is on the board already. Carry on from there and take this into account. If those words were not meant for you, just finish the request.` : text
      const images = await pictures(text, given?.images, activeRef.current), eyes = { ...engine.current }
      // Some models cannot see. For this one request, use the quickest one of the same plan that can.
      if (images.length) { const list = agentsRef.current?.[eyes.provider]?.models || []; if (list.length && !list.find((m) => m.id === eyes.model)?.sees) { const m = pickModel(list.filter((x) => x.sees)); if (!m) throw new Error('None of the models on this plan can see pictures.'); eyes.model = m } }
      const events = api.command({ ...eyes, turnId: me.id, window: WINDOW, boardId: activeRef.current, text: ask, spec, ...context(text), given: given?.docs?.map((d) => d.name), images, look: pageRef.current ? [pageRef.current.title] : [] }, ac.signal)
      for await (const e of events) {
        if (ac.signal.aborted) break
        if (e.type === 'caption') caption = e.text
        else if (e.type === 'check') { caption = e.text; me.checking = true; setWorking((w) => w && { ...w, checking: true }); setLine({ kind: 'working', text: caption || sayDone(me.did) }) }
        else if (e.type === 'text') { caption += e.text; if (!QUIET.test(caption.trim()) && !'IGNORED'.startsWith(caption.trim())) { me.caption = caption; if (!me.spec) setLine({ kind: 'working', text: caption }) } }
        else if (e.type === 'error') problems.push(e.message)
      }
    } catch (e) { if (!ac.signal.aborted) problems.push(e.message) }
    if (me.spec) await me.ready
    if (me.binned) return
    await Promise.allSettled([...me.working])
    me.draft = null; wipeDraft()
    if (QUIET.test(caption.trim())) caption = ''
    if (me.corrected) revertGroup(group)
    else if (!ac.signal.aborted || me.settled) {
      const did = me.did.filter((n) => !n.startsWith('read_')), ignored = /^IGNORED/.test(caption.trim()) && !did.length
      const answered = did.includes('show') && did.length === 1
      const say = problems.length ? problems[0] : me.declined && !caption.trim() ? 'Kept. Nothing was deleted.' : ignored ? '' : answered ? '' : caption.trim() || (did.length ? sayDone(did) : 'I did not find anything to do there.')
      if (!me.settled) setLine(problems.length ? { kind: 'error', text: say, told: true } : { kind: 'done', text: say, told: true, undo: did.some((n) => Object.hasOwn(OPS, n) || n === 'style') ? group : null })
      if (ignored) setHeard({ text: '', live: false })
      if (ignored) forget(me.board, me.mid)
      else tell(me.board, 'agent', say || me.answer || 'Done', { re: me.mid, page: me.page, bad: !!problems.length || undefined, did: did.length ? `${did.join(', ')}. ${me.answer || say}` : say })
    }
    else if (!me.merged) tell(me.board, 'agent', me.aside ? 'Set aside' : 'Stopped', { re: me.mid })
    if (!me.corrected) finished.current = me
    release(); running.current = null; setWorking(null)
    pump()
  }

  // ---- microphone
  const micOff = (drop) => { stopMic.current(drop); stopMic.current = null; setMic('off') }
  // What the microphone reports, in one place.
  const ears = useRef(null)
  ears.current = {
    onStart: () => { began.current = performance.now(); tries.current = 0; taken.current = null; pause(); setHeard({ text: '', live: true }); api.warm(engine.current.provider, engine.current.model).catch(() => {}) },
    phrases: () => [...tabsRef.current.map((t) => t.name), ...labels(elementsOf(activeRef.current))].slice(0, 50),
    onLevel: (v) => { levels.current.push(v); if (levels.current.length > 80) levels.current.shift() },
    onInterim: (t) => { if (held.current) pause(); if (running.current?.spec && !same(t, running.current.text)) unsure(); setHeard({ text: t, live: true }) },
    onLull: (t, at) => lullRef.current(t, at),
    onCancel: () => { unsure(); release(); setHeard({ text: '', live: false }) },
    onFinal: (t, at, sure) => { const was = taken.current; taken.current = null; if (t && was && same(was, t)) return setHeard({ text: '', live: false }); if (t) return submitRef.current(t, at); unsure(); release(); setHeard({ text: '', live: false }); if (sure && !running.current) setLine({ kind: 'done', text: 'I did not catch that.' }) },
    onError: (e) => { unsure(); release(); setHeard({ text: '', live: false }); setLine({ kind: 'error', text: e.message }) },
  }
  const micTry = useRef(null)
  const toggleMic = async () => {
    if (stopMic.current) return micOff(false)
    // A tap while it is starting calls it off.
    if (micTry.current) { micTry.current = null; setMic('off'); return setLine({ kind: 'idle', text: '' }) }
    if (!status.hasKey) return setNeedsKey(true)
    const mine = (micTry.current = {}), off = () => micTry.current !== mine
    setMic('starting')
    try {
      const stop = await startVoice({
        onHint: (text) => { if (!off() || (stopMic.current && !running.current)) setLine({ kind: 'idle', text }) },
        onFatal: (e) => { stopMic.current = null; setMic('off'); unsure(); release(); setHeard({ text: '', live: false }); setLine({ kind: 'error', text: e.message }) },
        onReport: (r) => api.mic(r).catch(() => {}),
        line: line_(), deviceId: micIdRef.current,
        ...ears.current,
      })
      if (off()) return stop(true)
      micTry.current = null; stopMic.current = stop
      setMic('on'); setHeard({ text: '', live: false }); setLine((l) => (running.current ? l : { kind: 'idle', text: '' }))
    } catch (e) {
      if (off()) return
      micTry.current = null; setMic('off'); api.mic({ step: 'failed', error: `${e.name}: ${e.message}` }).catch(() => {})
      setLine({ kind: 'error', text: e.name === 'NotAllowedError' && /system/i.test(e.message) ? 'Your computer is keeping the microphone from this browser. On a Mac: System Settings, Privacy & Security, Microphone. Allow this browser, then restart it.' : e.name === 'NotAllowedError' ? 'Microphone is blocked. Allow it in your browser’s site settings.' : e.name === 'NotFoundError' ? 'No microphone found. You can type instead.' : e.message })
    }
  }
  const chooseMic = async (id) => {
    micIdRef.current = id; setMicId(id); localStorage.setItem('micId', id)
    if (stopMic.current) { await toggleRef.current(); await toggleRef.current() } // move over while listening
  }
  const submitRef = useRef(submit); submitRef.current = submit
  const lullRef = useRef(onLull); lullRef.current = onLull
  const toggleRef = useRef(toggleMic); toggleRef.current = toggleMic
  // The app was updated while this page was open: load the new one, unless you are busy.
  const freshRef = useRef(null)
  freshRef.current = async () => {
    const now = (await fetch('/').then((r) => r.text()).catch(() => '')).match(/assets\/index[^"]*\.js/)?.[0]
    if (!now || document.querySelector(`script[src$="${now}"]`)) return
    if (running.current || stopMic.current || micTry.current || jobRef.current || dirty.current.size || !quietHands()) return setTimeout(() => freshRef.current(), 5000)
    location.reload()
  }
  pullRef.current = pull
  const pullTabsRef = useRef(pullTabs); pullTabsRef.current = pullTabs
  const runOpRef = useRef(runOp); runOpRef.current = runOp
  const showDraftRef = useRef(showDraft); showDraftRef.current = showDraft
  const tellRef = useRef(tell); tellRef.current = tell
  const stopRef = useRef(stopAll); stopRef.current = stopAll

  useEffect(() => {
    let esc = 0
    const key = (e) => {
      if (e.key === 'Escape' && !e.repeat) {
        if (performance.now() - esc < 800 && (running.current || jobRef.current)) stopRef.current()
        esc = performance.now(); setShown(null)
        return
      }
      if (e.key !== '`' || e.repeat || e.metaKey || e.ctrlKey || e.target.closest?.('input,textarea,[contenteditable]')) return
      e.preventDefault(); e.stopPropagation(); toggleRef.current()
    }
    const leave = () => { for (const id of [...dirty.current]) flush(id, true) }
    window.addEventListener('keydown', key, true)
    document.addEventListener('visibilitychange', leave)
    return () => { window.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', leave); stopMic.current?.() }
  }, [flush])

  useEffect(() => { document.querySelector('.tab.active, .tab[aria-selected=true], .tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [active, tabs.length])

  useEffect(() => { const t = setTimeout(warmVad, 1500); return () => clearTimeout(t) }, [])

  // ---- which agent
  const refresh = useCallback(() => api.agents().then(setAgents).catch((e) => setLine({ kind: 'error', text: e.message })), [])
  useEffect(() => { refresh() }, [])
  useEffect(() => { if (model) api.warm(provider, model).catch(() => {}) }, [provider, model])
  const chooseProvider = (k) => { setProvider(k); localStorage.setItem('provider', k); refresh() }
  const chooseModel = (id) => setPicked((m) => { const n = { ...m, [provider]: id }; localStorage.setItem('models', JSON.stringify(n)); return n })
  const waitingLogin = !!agents?.codex?.login?.code
  useEffect(() => { if (!waitingLogin) return; const t = setInterval(refresh, 3000); return () => clearInterval(t) }, [waitingLogin, refresh])

  // ---- drawing requested by the background agent
  useEffect(() => {
    if (!ready) return
    const es = new EventSource(`/api/events?window=${WINDOW}`)
    let group = { steps: [] }
    let opened = false
    es.onopen = () => { if (opened) { freshRef.current(); pullTabsRef.current(); pullRef.current(activeRef.current) } opened = true } // after a break, catch up
    es.onmessage = async ({ data }) => {
      const m = JSON.parse(data)
      if (m.type === 'changed') return m.tabs ? pullTabsRef.current() : store.current.has(m.board) && pullRef.current(m.board)
      if (m.type === 'draft') { const me = running.current; if (me?.id === m.turnId && !me.seen?.has(m.callId)) { me.draft = m; showDraftRef.current(me) } } else if (m.type === 'op') {
        const me = m.turnId ? running.current : null
        if (m.turnId && (me?.id !== m.turnId || me.ac.signal.aborted)) return api.opResult({ id: m.id, error: 'The user stopped this request. Do nothing more.' })
        if (me?.spec) { (me.seen ||= new Set()).add(m.callId); if (me.draft?.callId === m.callId) me.draft = null; await me.ready; if (me.binned) return api.opResult({ id: m.id, error: 'The user stopped this request. Do nothing more.' }) }
        const work = (opChain.current = opChain.current.catch(() => {}).then(() => runOpRef.current(m.name, m.args, me ? { group: me.group, signal: me.ac.signal, drawn: me.sketch?.shown && me.sketch.callId === m.callId ? me.sketch : null } : { boardId: m.boardId, group })))
        if (me) { (me.seen ||= new Set()).add(m.callId); if (me.draft?.callId === m.callId) me.draft = null }
        me?.working.add(work)
        try {
          const result = await work
          if (me) { me.working.delete(work); if (me.sketch?.callId === m.callId) me.sketch = null; if (me.draft) showDraftRef.current(me); me.first ||= performance.now() - me.spokeAt; me.did.push(m.name); if (m.name === 'show') me.answer = m.args.text; if (m.name === 'write_page') me.page = { title: m.args.title, text: m.args.text }; if (m.name === 'new_board') follow(me) }
          const since = me && me.did.length === 1 ? Math.round(me.first) : 0
          api.opResult({ id: m.id, result: since ? { since, value: result } : result })
        } catch (e) { api.opResult({ id: m.id, error: e.message }) }
      } else if (m.type === 'job') {
        if (!m.done) return setJob({ task: m.task, status: m.status })
        setJob(null); group = { steps: [] }
        const text = m.error || m.summary || 'Finished'
        setLine({ kind: m.error && m.error !== 'Stopped' ? 'error' : 'done', text, told: true }); tellRef.current(store.current.has(m.boardId) ? m.boardId : activeRef.current, 'agent', text, { bad: !!m.error || undefined })
      }
    }
    return () => es.close()
  }, [ready])

  useEffect(() => { saveIndex() }, [])

  const pick = async () => { const files = await pickFile(ACCEPT, true); if (files?.length) give(files) }

  // Excalidraw reads this once. Kept, because the board it came from may be deleted later.
  const firstRef = useRef(null), first = (firstRef.current ||= store.current.get(initial.active))
  // A last remark belongs to the tab it was made on.
  const quiet = () => { if (!running.current) { setLine({ kind: 'idle', text: '' }); setHeard((h) => (h.live ? h : { text: '', live: false })) } }
  return (
    <div className="app">
      <header className="tabs" role="tablist" aria-label="Boards">
        {tabs.map((t) => (
          <div key={t.id} className={`tab ${t.id === active ? 'on' : ''}`}>
            {renaming === t.id ? (
              <input autoFocus aria-label="Board name" defaultValue={t.name} onFocus={(e) => e.target.select()} onBlur={(e) => { rename(t.id, e.target.value); setRenaming(null) }} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setRenaming(null) }} />
            ) : (
              <button role="tab" aria-selected={t.id === active} onClick={() => { switchTo(t.id); quiet() }} onDoubleClick={() => setRenaming(t.id)} >{t.name}</button>
            )}
            {tabs.length > 1 && t.id === active && <Tip label="Delete board"><button className="x" aria-label={`Delete ${t.name}`} onClick={() => setClosing(t)}><Icon d={D.close} size={14} /></button></Tip>}
          </div>
        ))}
        <Tip label="New board"><button className="add" aria-label="New board" onClick={() => { newBoard(); quiet() }}><Icon d={D.plus} size={17} /></button></Tip>
      </header>

      <div className="work">
      <main className="canvas">
        <Excalidraw
          excalidrawAPI={(a) => { if (!ex.current) { ex.current = a; window.__board = { api: a, elementsOf, ears: () => ears.current, busy: () => !!running.current || queue.current.length > 0, active: () => activeRef.current, run: (name, args = {}) => runOpRef.current(name, args, { group: { steps: [] } }) }; setTimeout(() => { native.current = new Native(a, document.querySelector('.excalidraw')); window.__board.native = native.current; setReady(true); setEmpty(!first.elements.length); camera('fit', undefined, false) }, 60) } }}
          initialData={{ elements: first.elements, files: first.files, appState: { viewBackgroundColor: '#ffffff', currentItemRoughness: 1, theme: localStorage.getItem('theme') === 'dark' ? 'dark' : 'light' }, }}
          onChange={(elements, state, files) => {
            document.documentElement.dataset.theme = state.theme
            const b = store.current.get(activeRef.current)
            if (!b || !ex.current) return
            const v = elements.reduce((s, e) => s + e.version + (e.isDeleted ? 1 : 0), elements.length)
            if (b.v === undefined) { b.v = v; return }
            if (b.v === v) return
            b.v = v; b.elements = real(ex.current.getSceneElementsIncludingDeleted()); b.files = files
            setEmpty(!elements.some((e) => !e.isDeleted)); saveSoon(activeRef.current)
          }}
          UIOptions={{ canvasActions: { loadScene: false, toggleTheme: true } }}
        >
          <MainMenu><MainMenu.DefaultItems.SaveAsImage /><MainMenu.DefaultItems.Export /><MainMenu.DefaultItems.SearchMenu /><MainMenu.DefaultItems.Help /><MainMenu.DefaultItems.ClearCanvas /></MainMenu>
        </Excalidraw>

        {empty && !chatOpen && !busy && !heard.text && !given.length && !page && (
          <div className="hint">
            <h2>Say what you want on the board</h2>
            {EXAMPLES.map((x) => <button key={x} onClick={() => submit(x)}>{x}</button>)}
            <button onClick={pick}>Turn notes, a document or a screenshot into a drawing</button>
          </div>
        )}

        {page && <Page page={page} onClose={() => setPage(null)} />}

        {shown && <Pointer quiet={chatOpen} shown={shown} api={ex.current} onClose={() => setShown(null)} />}

      </main>
        <Panel
          heard={heard} line={line} mic={mic} levels={levels} busy={busy} job={job} ask={ask}
          open={chatOpen} onOpen={showChat} chat={store.current.get(active)?.chat || []} working={working?.board === active ? working : null}
          boardId={active} title={tabs.find((t) => t.id === active)?.name} examples={EXAMPLES} onClear={() => setClearing(active)}
          given={given} onGive={give} onNotes={giveNotes} onPick={pick} onDrop={(id) => setGiven((l) => l.filter((g) => g.id !== id))}
          onPage={setPage} onUndo={() => submit('Undo')}
          agents={agents} provider={provider} model={model}
          micId={micId} onMicId={chooseMic}
          onProvider={chooseProvider} onModel={chooseModel} 
          onLogin={async () => { const login = await api.codexLogin(); setAgents((a) => ({ ...a, codex: { ...a.codex, login } })) }}
          onLogout={() => (provider === 'codex' ? api.codexLogout() : api.opencodeLogout()).then(refresh)}
          onKey={(key) => api.opencodeLogin(key).then(refresh)}
          web={web} onWebKey={(key) => api.setWebKey(key).then(() => setWeb(!!key))}
          onMic={toggleMic} onSubmit={sendTyped} onStop={stopAll} onStopJob={() => api.stopJob()} onAnswer={(v) => askRef.current?.(v, true)}
          onSize={(h, p, w) => { panel.current = { h, w, ...p } }}
        />
      </div>

      <Confirm open={!!closing} title={`Delete “${(closing || lastClosing.current)?.name}”?`} text="The board and everything on it will be removed. This can't be undone." keep="Keep board" yes="Delete board" onKeep={() => setClosing(null)} onYes={() => closeBoard(closing.id)} />
      <Confirm open={!!clearing} title="Clear this chat?" text="The messages go away for good. The drawing stays." keep="Keep chat" yes="Clear chat" onKeep={() => setClearing(null)} onYes={() => { setChat(clearing, []); quiet(); setClearing(null) }} />
      {needsKey && <KeyGate onKey={() => { onKey(); setNeedsKey(false) }} onClose={() => setNeedsKey(false)} />}
    </div>
  )
}

// Prefer what you picked, then something quick: this agent lives or dies on speed.
function pickModel(list, want) {
  if (!list?.length) return want || ''
  if (list.some((m) => m.id === want)) return want
  for (const re of QUICK) { const m = list.find((x) => re.test(x.id)); if (m) return m.id }
  return (list.find((m) => m.isDefault) || list[0]).id
}

// The agent's answer, drawn over the board and never saved into it. It follows
// the shapes as you pan, zoom or drag them.
function Pointer({ quiet, shown, api: a, onClose }) {
  const [box, setBox] = useState(null)
  useEffect(() => {
    let raf, last = ''
    const tick = () => {
      const s = a.getAppState(), all = a.getSceneElements(), z = s.zoom.value
      const rects = shown.ids.map((id) => all.find((e) => e.id === id)).filter(Boolean).map((e) => { const b = bounds([e]); return { x: (b.x + s.scrollX) * z, y: (b.y + s.scrollY) * z, w: b.w * z, h: b.h * z } })
      const next = JSON.stringify([rects.map((r) => [r.x, r.y, r.w, r.h].map(Math.round)), s.width, s.height])
      if (next !== last) { last = next; setBox({ rects, W: s.width, H: s.height, all: all.filter((e) => e.type !== 'arrow' && !e.containerId).map((e) => ({ x: (e.x + s.scrollX) * z, y: (e.y + s.scrollY) * z, w: e.width * z, h: e.height * z })) }) }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [shown, a])
  if (!box) return null
  const r = box.rects[0], W = 270, H = 44 + Math.ceil(shown.text.length / 30) * 21
  let at = { left: '50%', top: 90, transform: 'translateX(-50%)' }
  if (r) {
    // Beside the shape, on whichever side hides the least.
    const cx = r.x + r.w / 2 - W / 2, cy = r.y + r.h / 2 - H / 2
    const host = document.querySelector('.bar')?.getBoundingClientRect(), stage = document.querySelector('.pointer')?.getBoundingClientRect()
    const avoid = [...box.all, ...(host && stage ? [{ x: host.left - stage.left, y: host.top - stage.top, w: host.width, h: host.height }] : [])]
    const cost = ([x, y]) => avoid.reduce((sum, q) => sum + Math.max(0, Math.min(x + W, q.x + q.w) - Math.max(x, q.x)) * Math.max(0, Math.min(y + H, q.y + q.h) - Math.max(y, q.y)), 0)
    const spots = [[r.x + r.w + 26, cy], [cx, r.y - H - 22], [cx, r.y + r.h + 22], [r.x - 26 - W, cy]].map(([x, y]) => [Math.max(12, Math.min(box.W - W - 12, x)), Math.max(70, Math.min(box.H - H - 12, y))])
    const [left, top] = spots.reduce((best, p) => (cost(p) < cost(best) ? p : best))
    at = { left, top }
  }
  return (
    <div className="pointer">
      {box.rects.map((q, i) => <div key={i} className="ring" style={{ left: q.x - 9, top: q.y - 9, width: q.w + 18, height: q.h + 18 }} />)}
      {!quiet && <div className="note" role="status" style={{ ...at, width: W }}><p><Response>{shown.text}</Response></p><button onClick={onClose} aria-label="Dismiss answer"><Icon d={D.close} size={14} /></button></div>}
    </div>
  )
}

function KeyGate({ onKey, onClose }) {
  const [key, setKey] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await api.setKey(key); onKey() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <div className="gate over" onKeyDown={(e) => e.key === 'Escape' && onClose()}><form className="card" onSubmit={go}>
      <h1>Turn on voice</h1>
      <p>Paste an AssemblyAI key. It is used only to turn speech into text. It's stored in a private file on your machine and never sent back to the browser.</p>
      <input type="password" autoFocus autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="AssemblyAI key" aria-label="AssemblyAI key" />
      {error && <p className="err" role="alert">{error}</p>}
      <div className="row"><a href="https://www.assemblyai.com/app/api-keys" target="_blank" rel="noreferrer">Create a key</a><span className="row"><button type="button" onClick={onClose}>Not now</button><button className="primary" disabled={busy || !key}>{busy ? 'Checking' : 'Connect'}</button></span></div>
    </form></div>
  )
}
