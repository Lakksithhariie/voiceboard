import test from 'node:test'
import assert from 'node:assert/strict'
import { carriesOn, papers, recall, repeats, standing, written } from '../src/memory.js'
import { worthChecking } from '../server/tools.js'
import { friendly } from '../server/pi.js'
import { promptFor } from '../server/prompt.js'

const chat = (pairs, t = 0) => pairs.flatMap(([text, did], i) => [{ id: `q${t}${i}`, who: 'you', text, at: t + i * 2 }, { id: `a${t}${i}`, who: 'agent', re: `q${t}${i}`, text: did, at: t + i * 2 + 1 }])
test('a rule from long ago is still there after a hundred edits, small talk is not', () => {
  const list = recall(chat([['From now on every new box is green', 'Noted'], ['Move that a bit', 'Moved'], ...Array.from({ length: 100 }, (_, i) => [`Rename box ${i}`, 'Renamed'])]))
  assert.ok(list.some((x) => /green/.test(x.text))); assert.ok(!list.some((x) => /Move that/.test(x.text))); assert.ok(list.length < 70)
  assert.match(standing(list), /green/); assert.equal(list.at(-1).text, 'Rename box 99')
})
test('answers found in the background and things said on other boards are part of it', () => {
  const here = [...chat([['Look up the newest Bun', 'Looking it up']], 100), { id: 'job', who: 'agent', text: 'Bun 1.5.0\nFrom bun.sh', at: 200 }, { id: 'bad', who: 'agent', text: 'Stopped', bad: true, at: 201 }]
  const text = written(recall(here, [{ name: 'Launch', chat: chat([['Our budget is 43 thousand', 'Noted']]) }]))
  assert.match(text, /\(on "Launch"\) Our budget/); assert.match(text, /found in the background\) -> Bun 1\.5\.0/); assert.doesNotMatch(text, /Stopped/)
  assert.ok(text.indexOf('budget') < text.indexOf('Bun'))
})
test('a very long conversation is cut to size, rules last', () => {
  const list = recall([...chat([['We never use red', 'Noted']]), ...chat(Array.from({ length: 40 }, () => ['x'.repeat(690), 'y'.repeat(400)]), 1000)])
  assert.ok(list.reduce((n, x) => n + x.text.length + x.did.length, 0) <= 14000); assert.match(list[0].text, /never use red/)
})
test('a sentence cut by a pause is one request, two sentences are two', () => {
  for (const [a, b, gap, want] of [
    ['Make the Postgres box.', 'Red.', 700, true], ['Rename the worker to', 'Job runner', 800, true], ['Add a box called Billing.', 'Next to the API.', 900, true], ['Draw how we onboard someone.', 'With paperwork from HR.', 900, true], ['Connect the worker to', 'Postgres and label it writes', 900, true],
    ['Make Postgres red.', 'Add a box called Billing.', 700, false], ['Make Postgres red.', 'And connect it to the worker.', 700, false], ['Rename the worker to', 'Job runner', 6000, false], ['Make Postgres red.', 'What does Redis do?', 700, false], ['Make Postgres red', 'Job', -50, false], ['Draw a pipeline from cart to delivery.', 'Stop.', 300, false], ['Rename the worker to', 'Never mind', 700, false], ['Add a box called', 'Goodbye', 700, false], ['Draw a login flow.', 'Undo', 700, false], ['Draw a login flow.', 'No, a signup flow', 700, false], ['Draw a login flow.', 'Looks great', 700, false], ['Add a box called', 'Wait', 700, false], [undefined, 'Red', 100, false]]) assert.equal(carriesOn(a, b, gap), want, `${a} / ${b}`)
})
test('a follow-up without a verb repeats the last change', () => {
  const list = [{ text: 'Make Postgres red', did: 'x' }]
  assert.equal(repeats('And now the one that reads from it', list), 'Make Postgres red'); assert.equal(repeats('Now the worker', list), 'Make Postgres red')
  for (const t of ['And now make the worker blue', 'And the worker?', 'Add a box', 'Now the worker is slow']) assert.equal(repeats(t, list), null, t)
  assert.equal(repeats('Now the worker', []), null)
})
test('the latest documents stay at hand, and a page written for you counts as one', () => {
  const list = papers([{ id: 1, who: 'you', docs: [{ name: 'a', text: 'old' }, { name: 'b', text: 'b' }] }, { id: 2, who: 'agent', page: { title: 'Tasks', text: '- [ ] x' } }, { id: 3, who: 'you', docs: [{ name: 'a', text: 'new' }, { name: 'c', text: 'c' }] }])
  assert.deepEqual(list.map((d) => d.name), ['Tasks', 'a', 'c']); assert.equal(list[1].text, 'new')
})
test('only requests with several parts get a second look', () => {
  for (const t of ['Make Postgres red', 'Add a box called Billing next to the API', 'Zoom in', 'Draw how a password reset works']) assert.equal(worthChecking(t), false, t)
  for (const t of ['Rename Web app to Website, make Redis orange, and connect the worker to Postgres', 'Draw a checkout flow with cart, payment, fraud check and confirmation']) assert.equal(worthChecking(t), true, t)
  assert.equal(worthChecking('Draw this', 1), true); assert.equal(worthChecking('Put a step called Calls tools between reading and answering'), true); assert.equal(worthChecking('What is the difference between these?'), false)
})
test('a busy model and a used up plan are said in plain words', () => {
  assert.match(friendly('Server requested 25s retry delay (max: 4s). 429 Your workspace has reached the concurrency limit', 'opencode'), /busy right now\. Try again in 25 seconds, or pick another/)
  assert.match(friendly('429 {"error":{"message":"Rate limit exceeded. Please try again later."}}', 'opencode'), /busy right now\. Try again in a moment/)
  assert.match(friendly('Server requested 9000s retry delay (max: 4s). The usage limit has been reached', 'codex'), /ChatGPT plan/)
})
test('the request comes last, after the conversation, the documents and the board', () => {
  const history = [{ text: 'From now on every database is green', did: 'Noted.' }, { text: 'Make Postgres red', did: 'Done' }]
  const docs = [{ name: 'plan.md', text: 'Launch in March' }, { name: 'old.md', text: 'Secret sauce' }]
  const p = promptFor({ text: 'Draw this', map: 'EMPTY', history, docs, given: ['plan.md'], images: [{}] })
  const at = ['The conversation so far', '<document name="plan.md">', 'read_document opens them: old.md', 'The picture the user means is attached', 'EMPTY', 'may still count here', 'Request: Draw this'].map((x) => p.indexOf(x))
  assert.ok(at.every((n, i) => n >= 0 && (!i || n > at[i - 1])), String(at)); assert.doesNotMatch(p, /Secret sauce/)
  assert.match(promptFor({ text: 'Now the worker', map: '', history }), /do what "Make Postgres red" asked for/)
})
