import test from 'node:test'
import assert from 'node:assert/strict'
import { interruption, same, startable } from '../src/interrupt.js'
import { instant } from '../src/instant.js'

const says = {
  carry: ['Yeah.', 'Okay, nice.', 'Hmm.', 'Looks good, thanks', "That's great", 'Uh huh', 'Keep going', 'Oh wow, cool'],
  hold: ['Wait.', 'Hold on a second', 'Hang on', 'Um, wait', 'Just a moment'],
  drop: ['No.', 'No no no', 'Not that', "No, that's wrong"],
  correct: ['No, make it a table', 'Actually, use three servers', 'I meant the login page', 'Wait, not the database', 'Make that four steps', 'Use a timeline instead', 'Sorry, left to right'],
  add: ['Also add a cache', 'And then connect it to Redis', 'Oh, and make the title red', 'Add a note about cost', 'Can you make it blue', 'Then draw the database', 'Okay, now also add a legend', 'What does the queue do?', 'Move the cache below the API', 'Actually, also add a cache'],
  new: ['Draw how OAuth works', 'Start over with a mind map', 'Compare Postgres and MySQL in a table'],
  mix: ['With three servers', 'For mobile users', 'Left to right'],
}
test('words said while drawing are sorted at once', () => { for (const [kind, list] of Object.entries(says)) for (const t of list) assert.equal(interruption(t), kind, t) })
test('stop needs no agent', () => { for (const t of ['Stop.', 'Stop drawing', 'Please stop', 'No, stop', 'Forget it', 'Wait, stop', 'Stop it now']) assert.equal(instant(t)?.name, 'stop', t); assert.equal(instant('Stop the server from talking to the queue'), null) })
test('early text counts as the same request despite punctuation', () => { assert.ok(same('Draw a login flow', 'Draw a login flow.')); assert.ok(!same('Draw a login', 'Draw a login flow.')); assert.ok(startable('Draw a login flow') && !startable('Draw a') && !startable('okay yeah nice')) })
