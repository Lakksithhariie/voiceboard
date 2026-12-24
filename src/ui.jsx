// The few controls this app needs, built on Base UI for keyboard and screen reader
// behaviour. Everything that opens shares one look.
import { useMemo } from 'react'
import { Select } from '@base-ui/react/select'
import { Combobox } from '@base-ui/react/combobox'
import { AlertDialog } from '@base-ui/react/alert-dialog'
import { Tooltip } from '@base-ui/react/tooltip'

export const Icon = ({ d, size = 18 }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
export const D = {
  mic: 'M12 2.5a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0v-6a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5',
  keyboard: 'M4.5 6h15A1.5 1.5 0 0 1 21 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5v-9A1.5 1.5 0 0 1 4.5 6ZM7 10h.01M10.3 10h.01M13.7 10h.01M17 10h.01M8 14h8',
  settings: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4ZM9 13.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Z',
  collapse: 'M20 10h-6V4M4 14h6v6M14 10l6.5-6.5M10 14l-6.5 6.5',
  expand: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  send: 'M12 19V5M5.5 11.5 12 5l6.5 6.5',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  updown: 'M8 9.5 12 5.5l4 4M8 14.5l4 4 4-4',
  down: 'M7 10l5 5 5-5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  plus: 'M12 5.5v13M5.5 12h13',
  chat: 'M5.5 5h13A1.5 1.5 0 0 1 20 6.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5V17h-1A1.5 1.5 0 0 1 4 15.5v-9A1.5 1.5 0 0 1 5.5 5Z',
  trash: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12h8.4L17 7M10.3 10.5v5M13.7 10.5v5',
  search: 'M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12ZM15 15l4.5 4.5',
}

export const Tips = ({ children }) => <Tooltip.Provider delay={500}>{children}</Tooltip.Provider>
export const Tip = ({ label, keys, children }) => (
  <Tooltip.Root>
    <Tooltip.Trigger render={children} />
    <Tooltip.Portal><Tooltip.Positioner className="layer" sideOffset={8}><Tooltip.Popup className="tip">{label}{keys && <kbd>{keys}</kbd>}</Tooltip.Popup></Tooltip.Positioner></Tooltip.Portal>
  </Tooltip.Root>
)

const Tick = () => <Icon d={D.check} size={16} />

// Short lists. options: [{ id, name }]
export function Pick({ label, value, options, onChange, onOpen, hint }) {
  const items = useMemo(() => options.map((o) => ({ value: o.id, label: o.name })), [options])
  return (
    <div className="field">
      <Select.Root items={items} value={value} onValueChange={onChange} onOpenChange={(o) => o && onOpen?.()} modal={false}>
        <Select.Label className="label" render={<span />}>{label}</Select.Label>
        <Select.Trigger className="pick"><Select.Value className="value" /><Select.Icon className="chev"><Icon d={D.updown} size={16} /></Select.Icon></Select.Trigger>
        <Select.Portal>
          <Select.Positioner className="layer" sideOffset={6} align="end" alignItemWithTrigger={false} collisionPadding={12}>
            <Select.Popup className="menu">
              <Select.List className="options">
                {items.map((o) => <Select.Item key={o.value} value={o.value} className="option"><Select.ItemText className="value">{o.label}</Select.ItemText><Select.ItemIndicator className="tick"><Tick /></Select.ItemIndicator></Select.Item>)}
              </Select.List>
              {hint && <p className="menunote">{hint}</p>}
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  )
}

// Long lists get a search box. groups: [{ name, items: [{ id, name }] }]
export function Search({ label, value, groups, onChange }) {
  const all = groups.flatMap((g) => g.items), current = all.find((m) => m.id === value) || null
  return (
    <div className="field">
      <Combobox.Root items={groups} value={current} onValueChange={(m) => m && onChange(m.id)} itemToStringLabel={(m) => m.name} isItemEqualToValue={(a, b) => a.id === b.id} autoHighlight>
        <Combobox.Label className="label" render={<span />}>{label}</Combobox.Label>
        <Combobox.Trigger className="pick"><span className="value">{current?.name || 'Choose a model'}</span><span className="chev"><Icon d={D.updown} size={16} /></span></Combobox.Trigger>
        <Combobox.Portal>
          <Combobox.Positioner className="layer" sideOffset={6} align="end" collisionPadding={12}>
            <Combobox.Popup className="menu" aria-label={label}>
              <div className="find"><Icon d={D.search} size={16} /><Combobox.Input placeholder="Search models" aria-label="Search models" /></div>
              <Combobox.Empty className="none">No model matches.</Combobox.Empty>
              <Combobox.List className="options">
                {(g) => (
                  <Combobox.Group key={g.name} items={g.items}>
                    <Combobox.GroupLabel className="grouplabel">{g.name}</Combobox.GroupLabel>
                    <Combobox.Collection>{(m) => <Combobox.Item key={m.id} value={m} className="option"><span className="value">{m.name}</span><Combobox.ItemIndicator className="tick"><Tick /></Combobox.ItemIndicator></Combobox.Item>}</Combobox.Collection>
                  </Combobox.Group>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    </div>
  )
}

// For things that cannot be undone. The safe answer has the focus.
export const Confirm = ({ open, title, text, keep, yes, onKeep, onYes }) => (
  <AlertDialog.Root open={open} onOpenChange={(o) => !o && onKeep()}>
    <AlertDialog.Portal>
      <AlertDialog.Backdrop className="backdrop" />
      <AlertDialog.Popup className="dialog">
        <AlertDialog.Title className="title">{title}</AlertDialog.Title>
        <AlertDialog.Description className="text2">{text}</AlertDialog.Description>
        <div className="actions"><AlertDialog.Close className="btn">{keep}</AlertDialog.Close><button type="button" className="btn danger" onClick={onYes}>{yes}</button></div>
      </AlertDialog.Popup>
    </AlertDialog.Portal>
  </AlertDialog.Root>
)

// Agents sometimes answer with light Markdown. Show it as text, never as HTML.
export function Response({ children }) {
  const inline = (t) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((x, i) => (/^\*\*.+\*\*$/.test(x) ? <strong key={i}>{x.slice(2, -2)}</strong> : /^`.+`$/.test(x) ? <code key={i}>{x.slice(1, -1)}</code> : x))
  return String(children).split(/\n+/).filter((l) => l.trim()).map((l, i) => { const item = l.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/); return <span key={i} className={item ? 'li' : 'ln'}>{inline(item ? item[1] : l.replace(/^#+\s*/, ''))}</span> })
}
