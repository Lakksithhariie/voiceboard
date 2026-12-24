// Commands too simple to wait for a model. The whole sentence has to match, so
// "zoom in on the database" still goes to the agent. Returns {name, args} or null.
const NUM = { ten: 10, twenty: 20, 'twenty five': 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, 'seventy five': 75, eighty: 80, ninety: 90, hundred: 100, 'a hundred': 100, 'one hundred': 100, 'one fifty': 150, 'one hundred fifty': 150, 'one hundred and fifty': 150, 'two hundred': 200, 'three hundred': 300 }
const TOOL = { select: 'selection', selection: 'selection', pointer: 'selection', cursor: 'selection', rectangle: 'rectangle', box: 'rectangle', diamond: 'diamond', ellipse: 'ellipse', circle: 'ellipse', arrow: 'arrow', line: 'line', pencil: 'freedraw', pen: 'freedraw', draw: 'freedraw', drawing: 'freedraw', text: 'text', eraser: 'eraser', hand: 'hand', pan: 'hand', frame: 'frame', laser: 'laser', 'laser pointer': 'laser' }
const SETTING = { grid: 'grid', 'the grid': 'grid', 'dark mode': 'dark', 'zen mode': 'zen', 'view mode': 'view_only', 'snap mode': 'snap', stats: 'stats' }
const TAB = '(?:tab|board|chat)'
const op = (name, args = {}) => ({ name, args })

const RULES = [
  [/^(open|show|hide|close)(?: the)? (?:chat|history|conversation)$/, (m) => op('chat', { open: m[1] === 'open' || m[1] === 'show' })],
  [/^(undo|undo that|undo it|go back|take that back)$/, () => op('undo')],
  [/^(redo|redo that|bring it back|bring that back)$/, () => op('redo')],
  [/^(?:(?:no|wait|oh|hey) )*(?:stop|stop stop|cancel|abort|never ?mind|forget (?:it|that)|(?:stop|cancel) (?:that|it|this|drawing|there))$/, () => op('stop')],
  [/^(?:fix|clean up|sort out|repair) (?:the |this |that |these |those |all the |any )?(?:overlap(?:s|ping)?(?: (?:shapes|boxes|notes|things|elements))?|layout|spacing|mess)$/, () => op('fix_layout')],
  [/^(add|show|use|turn on|remove|hide|delete|turn off|take away) (?:the |some |all |all the )?icons$/, (m) => op('icons', { show: /add|show|use|on/.test(m[1]) })],
  [/^zoom in(?: more| a bit| a little)?$/, () => op('view', { action: 'zoom_in' })],
  [/^zoom out(?: more| a bit| a little)?$/, () => op('view', { action: 'zoom_out' })],
  [/^(zoom to fit|fit|fit everything|fit to screen|show everything|show me everything)$/, () => op('view', { action: 'fit' })],
  [/^(reset(?: the)? zoom|actual size)$/, () => op('view', { action: 'zoom_to', percent: 100 })],
  [/^(?:set |make )?(?:the )?zoom (?:to |at |in to |out to )?([a-z ]+|\d+) ?(?:%|percent)$/, (m) => { const n = Number(m[1]) || NUM[m[1].trim()]; return n ? op('view', { action: 'zoom_to', percent: n }) : null }],
  [/^(?:scroll|pan) (left|right|up|down)$/, (m) => op('view', { action: 'pan', direction: m[1] })],
  [/^select (?:all|everything)$/, () => op('view', { action: 'select_all' })],
  [/^(?:deselect|deselect all|deselect everything|clear (?:the )?selection|unselect)$/, () => op('view', { action: 'clear_selection' })],
  [new RegExp(`^(?:go to |switch to |open )?(?:the )?(next|previous|first|last) ${TAB}$`), (m) => op('switch_board', { name: m[1] })],
  [new RegExp(`^(?:close|delete|remove) (?:this|the|the current|current) (?:tab|board)$`), () => op('close_tabs', { names: ['current'] })],
  [new RegExp(`^(?:open |create |make |add )?(?:a )?new ${TAB}$`), () => op('new_board', {})],
  [/^(?:use|pick up|pick|take|select|switch to|give me)? ?(?:the )?([a-z ]+?) tool$/, (m) => (TOOL[m[1]] ? op('app', { action: 'use_tool', value: TOOL[m[1]] }) : null)],
  [/^(?:turn on|switch on|enable|show) (.+)$/, (m) => (SETTING[m[1]] ? op('app', { action: SETTING[m[1]], value: 'on' }) : null)],
  [/^(?:turn off|switch off|disable|hide|exit|leave) (.+)$/, (m) => (SETTING[m[1]] ? op('app', { action: SETTING[m[1]], value: 'off' }) : null)],
  [/^(?:switch to |go to )?dark mode$/, () => op('app', { action: 'dark', value: 'on' })],
  [/^(?:switch to |go to )?light mode$/, () => op('app', { action: 'dark', value: 'off' })],
]

export const plain = (text) => text.toLowerCase().trim().replace(/[.!?,]+$/g, '').replace(/,/g, '').replace(/^(?:(?:please|okay|ok|can you|could you|now) )+/, '').replace(/ (?:please|now)$/, '').replace(/\s+/g, ' ')

// "Goodbye" turns the microphone off, alone or after a request ("Draw a login flow. Goodbye.").
// Only a sentence of its own counts, so "add a box called goodbye" is still a request.
// Returns null, or { rest } with whatever was asked before it.
const BYE = /^(?:(?:ok|okay|alright|all right|great|cool|perfect|thanks|thank you|so much|very much|that's all|that is all|that's it|and|for now) )*(?:good ?bye|good buy|bye(?: bye)?|stop listening|(?:turn|switch) off (?:the |my )?(?:mic|microphone)|(?:turn|switch) (?:the |my )?(?:mic|microphone) off)(?: (?:now|for now|then|voiceboard|everyone|and|thanks|thank you|please))*$/
export function goodbye(text) {
  const words = (s) => s.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']+/gu, ' ').trim()
  if (BYE.test(words(text))) return { rest: '' }
  const m = /^([\s\S]*[.!?])\s+([^.!?]+[.!?]*)$/.exec(text.trim())
  return m && BYE.test(words(m[2])) ? { rest: m[1] } : null
}

// canRedo: "bring it back" is a redo only when something was undone. After a deletion the agent has to do it.
export function instant(text, tabs = [], canRedo = true) {
  const t = plain(text)
  if (!t || t.length > 60) return null
  // Naming a tab exactly is a plain request for it.
  const go = /^(?:go to|switch to|open|show)(?: the)? (.+?)(?: tab| board)?$/.exec(t)
  const tab = go && tabs.filter((n) => plain(n) === go[1])
  if (tab?.length === 1) return op('switch_board', { name: tab[0] })
  for (const [re, make] of RULES) { const m = re.exec(t); const hit = m && make(m); if (hit) return hit.name === 'redo' && !canRedo && /^bring/.test(t) ? null : hit }
  return null
}
