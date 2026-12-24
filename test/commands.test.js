import test from 'node:test'
import assert from 'node:assert/strict'
import { instant } from '../src/instant.js'
import { findTab } from '../src/tabs.js'

test('simple commands skip the model, fuller sentences do not', () => {
  const t = (s) => { const r = instant(s, ['Launch', 'API design']); return r && [r.name, ...Object.values(r.args).flat()].join(' ') }
  for (const [s, want] of [['Zoom to 50%.', 'view zoom_to 50'], ['Can you please zoom out a bit?', 'view zoom_out'], ['Close this tab.', 'close_tabs current'], ['Next tab', 'switch_board next'], ['Go to API design', 'switch_board API design'], ['Pick up the frame tool', 'app use_tool frame'], ['Use the frame tool', 'app use_tool frame'], ['Hide the grid', 'app grid off'], ['Never mind', 'stop'], ['Redo.', 'redo'], ['Open a new tab', 'new_board'],
    ['Zoom in on the database', null], ['Close the tab called Launch', null], ['Open a new tab called Ideas', null], ['Show the login flow', null], ['Undo the colour change on auth', null], ['Use the biggest tool', null]]) assert.equal(t(s), want, s)
})
test('a vague tab name never picks one of several', () => {
  const tabs = ['New Tab', 'New Tab 2', 'Plan'].map((name, i) => ({ id: i, name }))
  assert.equal(findTab(tabs, 0, 'new tab').id, 0); assert.equal(findTab(tabs, 0, 'the plan tab').id, 2); assert.equal(findTab(tabs, 0, 'previous').id, 2); assert.equal(findTab(tabs, 1, 'this').id, 1)
  assert.throws(() => findTab(tabs, 2, 'tab new'), /No tab|Several/); assert.throws(() => findTab(tabs, 2, 'new'), /Several/)
})
