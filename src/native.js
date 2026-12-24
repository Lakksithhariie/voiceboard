// Runs Excalidraw's own actions, the same code its buttons and shortcuts run.
// Excalidraw hands its app object to every action's shortcut test, so one harmless
// registered action gives us the whole set. This is an internal, so the version is
// pinned in package.json: recheck every action in a browser before upgrading.
import { flushSync } from 'react-dom'
import { FONT_FAMILY } from '@excalidraw/excalidraw'

export function grabApp(api, host) {
  let app = null
  api.registerAction({ name: 'voiceboardAccess', label: '', trackEvent: false, perform: () => false, keyTest: (_e, _s, _els, a) => { app = a; return false } })
  host.dispatchEvent(new KeyboardEvent('keydown', { key: 'F24', bubbles: true }))
  return app
}

export const HEX = { black: '#1e1e1e', white: '#ffffff', none: 'transparent', transparent: 'transparent', red: '#e03131', orange: '#e8590c', yellow: '#f08c00', green: '#2f9e44', teal: '#099268', blue: '#1971c2', purple: '#6741d9', pink: '#c2255c', gray: '#495057', grey: '#495057', brown: '#846358' }
const SOFT = { ...HEX, black: '#1e1e1e', red: '#ffc9c9', orange: '#ffd8a8', yellow: '#ffec99', green: '#b2f2bb', teal: '#96f2d7', blue: '#a5d8ff', purple: '#d0bfff', pink: '#fcc2d7', gray: '#e9ecef', grey: '#e9ecef', brown: '#eaddd7' }
const color = (v, map) => { const k = String(v).toLowerCase().trim(); if (map[k]) return map[k]; if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(k)) return k; throw new Error(`Unknown colour ${v}`) }
const from = (map, what) => (v) => { const k = String(v).toLowerCase(); if (!(k in map)) throw new Error(`${what} can be ${Object.keys(map).join(', ')}`); return map[k] }

// style property -> [action, value]
const STYLE = {
  stroke: ['changeStrokeColor', (v) => ({ currentItemStrokeColor: color(v, HEX) })],
  fill: ['changeBackgroundColor', (v) => ({ currentItemBackgroundColor: color(v, SOFT) })],
  fill_style: ['changeFillStyle', from({ solid: 'solid', hachure: 'hachure', 'cross-hatch': 'cross-hatch', zigzag: 'zigzag' }, 'Fill style')],
  thickness: ['changeStrokeWidth', from({ thin: 1, bold: 2, extra_bold: 4 }, 'Thickness')],
  line: ['changeStrokeStyle', from({ solid: 'solid', dashed: 'dashed', dotted: 'dotted' }, 'Line')],
  sloppiness: ['changeSloppiness', from({ architect: 0, artist: 1, cartoonist: 2 }, 'Sloppiness')],
  corners: ['changeRoundness', from({ sharp: 'sharp', round: 'round' }, 'Corners')],
  opacity: ['changeOpacity', (v) => Math.min(100, Math.max(0, Number(v)))],
  font: ['changeFontFamily', (v) => ({ currentItemFontFamily: from({ hand_drawn: FONT_FAMILY.Excalifont, normal: FONT_FAMILY.Nunito, code: FONT_FAMILY['Comic Shanns'], heading: FONT_FAMILY['Lilita One'] }, 'Font')(v), currentHoveredFontFamily: null })],
  font_size: ['changeFontSize', (v) => Math.min(400, Math.max(4, Number(v) || 20))],
  text_align: ['changeTextAlign', from({ left: 'left', center: 'center', right: 'right' }, 'Text align')],
  vertical_align: ['changeVerticalAlign', from({ top: 'top', middle: 'middle', bottom: 'bottom' }, 'Vertical align')],
  arrow_type: ['changeArrowType', from({ sharp: 'sharp', curved: 'round', elbow: 'elbow' }, 'Arrow type')],
  arrow_start: ['changeArrowhead', (v) => ({ position: 'start', type: head(v) })],
  arrow_end: ['changeArrowhead', (v) => ({ position: 'end', type: head(v) })],
}
const head = from({ none: null, arrow: 'arrow', bar: 'bar', dot: 'dot', circle: 'circle', circle_outline: 'circle_outline', triangle: 'triangle', triangle_outline: 'triangle_outline', diamond: 'diamond', diamond_outline: 'diamond_outline', one: 'crowfoot_one', many: 'crowfoot_many', one_or_many: 'crowfoot_one_or_many' }, 'Arrowhead')
export const STYLES = Object.keys(STYLE)

const EDIT = {
  duplicate: 'duplicateSelection', group: 'group', ungroup: 'ungroup',
  align_left: 'alignLeft', align_right: 'alignRight', align_top: 'alignTop', align_bottom: 'alignBottom', center_horizontally: 'alignHorizontallyCentered', center_vertically: 'alignVerticallyCentered',
  distribute_horizontally: 'distributeHorizontally', distribute_vertically: 'distributeVertically',
  flip_horizontal: 'flipHorizontal', flip_vertical: 'flipVertical',
  bring_to_front: 'bringToFront', bring_forward: 'bringForward', send_backward: 'sendBackward', send_to_back: 'sendToBack',
  lock: 'toggleElementLock', unlock: 'toggleElementLock', unlock_all: 'unlockAllElements',
  copy: 'copy', cut: 'cut', copy_as_png: 'copyAsPng', copy_as_svg: 'copyAsSvg', copy_text: 'copyText', copy_style: 'copyStyles', paste_style: 'pasteStyles',
  wrap_text_in_box: 'wrapTextInContainer', attach_text: 'bindText', detach_text: 'unbindText',
  add_to_library: 'addToLibrary', edit_points: 'toggleLinearEditor', crop_image: 'cropEditor', copy_link_to_item: 'copyElementLink',
}
export const EDITS = Object.keys(EDIT)
const PAIR = { group: 2, align_left: 2, align_right: 2, align_top: 2, align_bottom: 2, center_horizontally: 2, center_vertically: 2, distribute_horizontally: 3, distribute_vertically: 3 }
const ANY = new Set(['unlock_all', 'copy_as_png', 'copy_as_svg'])

const SWITCH = { grid: ['gridMode', (s) => s.gridModeEnabled], zen: ['zenMode', (s) => s.zenModeEnabled], view_only: ['viewMode', (s) => s.viewModeEnabled], snap: ['objectsSnapMode', (s) => s.objectsSnapModeEnabled], stats: ['stats', (s) => s.stats.open], dark: ['toggleTheme', (s) => s.theme === 'dark'] }
export const SWITCHES = Object.keys(SWITCH)
export const TOOLS = ['selection', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'eraser', 'hand', 'frame', 'laser', 'embeddable']
export const ACTIONS = [...new Set([...Object.values(STYLE).map((x) => x[0]), ...Object.values(EDIT), ...Object.values(SWITCH).map((x) => x[0]), 'changeViewBackgroundColor', 'searchMenu', 'toggleShortcuts', 'selectAll'])]

export class Native {
  constructor(api, host) { this.api = api; this.app = grabApp(api, host) }
  get ok() { return !!this.app?.actionManager }
  run(name, value = null) {
    const m = this.app.actionManager, action = m.actions[name]
    if (!action) throw new Error('Excalidraw does not offer that here')
    flushSync(() => m.executeAction(action, 'api', value))
  }
  // Selecting one member of a group selects the group, as a click would.
  select(ids) {
    const els = this.api.getSceneElements(), want = new Set(ids), groups = {}
    for (const e of els) if (want.has(e.id) && e.groupIds.length) groups[e.groupIds.at(-1)] = true
    for (const e of els) if (e.groupIds.some((g) => groups[g]) && !e.containerId) want.add(e.id)
    flushSync(() => this.api.updateScene({ appState: { selectedElementIds: Object.fromEntries([...want].map((id) => [id, true])), selectedGroupIds: groups, editingGroupId: null, selectedLinearElement: null } }))
  }
  selected() { const s = this.api.getAppState().selectedElementIds; return this.api.getSceneElements().filter((e) => s[e.id] && !e.containerId).map((e) => e.id) }

  style({ ids, ...props }) {
    const jobs = Object.entries(props).filter(([k, v]) => STYLE[k] && v !== undefined && v !== null).map(([k, v]) => [STYLE[k][0], STYLE[k][1](v)])
    if (!jobs.length) throw new Error(`Give at least one of ${STYLES.join(', ')}`)
    if (ids?.length) this.select(ids)
    // What is listed under a table's name stays on white: only the name takes the fill.
    const all = this.api.getSceneElements(), { selectedElementIds: kept, selectedGroupIds: groups } = this.api.getAppState(), lists = new Set(all.filter((e) => e.customData?.rides && e.type !== 'image').map((e) => e.id)), heads = Object.fromEntries(Object.entries(kept).filter(([id, on]) => on && !lists.has(id)))
    const split = lists.size && Object.keys(heads).length && Object.keys(heads).length < Object.values(kept).filter(Boolean).length
    for (const [name, value] of jobs) {
      const alone = split && name === 'changeBackgroundColor'
      if (alone) flushSync(() => this.api.updateScene({ appState: { selectedElementIds: heads, selectedGroupIds: {} } }))
      this.run(name, value)
      if (alone) flushSync(() => this.api.updateScene({ appState: { selectedElementIds: kept, selectedGroupIds: groups } }))
    }
    const n = this.selected().length
    return n ? `Styled ${n}` : 'Nothing was selected, so this is now the style for whatever is drawn next'
  }
  edit({ action, ids }) {
    if (!EDIT[action]) throw new Error(`Unknown edit ${action}`)
    if (ids?.length) this.select(ids)
    const chosen = this.selected(), live = this.api.getSceneElements()
    if (!chosen.length && !ANY.has(action)) throw new Error('Nothing is selected. Give ids')
    if (chosen.length < (PAIR[action] || 0)) throw new Error(`That needs at least ${PAIR[action]} items`)
    if (action === 'lock' || action === 'unlock') {
      const all = live.filter((e) => chosen.includes(e.id)), want = action === 'lock'
      if (all.every((e) => e.locked === want)) return want ? 'Already locked' : 'Already unlocked'
      // Excalidraw's toggle locks only when nothing chosen is locked yet.
      if (want && all.some((e) => e.locked)) this.select(all.filter((e) => !e.locked).map((e) => e.id))
    }
    this.run(EDIT[action])
    return 'Done'
  }
  set(what, on) {
    if (what === 'background') { this.run('changeViewBackgroundColor', { viewBackgroundColor: color(on || 'white', { ...SOFT, black: '#121212' }) }); return 'Done' }
    if (!SWITCH[what]) throw new Error(`Unknown setting ${what}`)
    const [name, now] = SWITCH[what], state = now(this.api.getAppState())
    const want = on === undefined || on === '' || on === 'toggle' ? !state : on === true || /^(on|true|yes|show)$/i.test(on)
    if (want !== state) this.run(name)
    return `${what} is ${want ? 'on' : 'off'}`
  }
  tool(type, keep) {
    if (!TOOLS.includes(type)) throw new Error(`Unknown tool ${type}`)
    if (this.api.getAppState().viewModeEnabled) this.set('view_only', false)
    flushSync(() => this.api.setActiveTool({ type, locked: !!keep }))
    return `${type} is in hand`
  }
}
