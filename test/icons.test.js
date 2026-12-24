import test from 'node:test'
import assert from 'node:assert/strict'
import { iconFiles, iconFor, known } from '../src/icons.js'

test('a box gets the picture its name calls for', () => {
  const want = { 'Postgres\norders, users': 'postgresql', 'Lambda\nthumbnail worker': 'square-function', S3: 'bucket', 'API Gateway': 'plug', 'Mobile app': 'smartphone', 'Vector database\nembeddings': 'boxes', 'Customer': 'user', 'SQS\nthumbnail jobs': 'list-ordered', 'Stripe API': 'stripe', 'Payment service': 'credit-card', 'DynamoDB': 'database', 'LLM generates answer': 'brain', 'Orders\nKafka topic': 'shopping-cart', 'Order events\nin the dark': null }
  for (const [label, icon] of Object.entries(want)) if (icon) assert.equal(iconFor(label), icon, label)
  for (const plain of ['Build', 'Learn', 'Placed', 'Approved', 'Capital', 'Rendering', '']) assert.equal(iconFor(plain), null, plain)
})
test('every icon a rule can pick exists', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../src/icons.js', import.meta.url), 'utf8')
  for (const [, n] of src.matchAll(/\['([a-z0-9-]+)', '/g)) assert.ok(known(n), n)
})
test('icon files are made once, and only for icons', () => {
  const e = { type: 'image', fileId: 'icon_stripe_1971c2' }, files = iconFiles([e, e, { type: 'image', fileId: 'photo' }, { type: 'image', fileId: 'icon_nothing_000000' }])
  assert.equal(files.length, 1); assert.match(atob(files[0].dataURL.split(',')[1]), /fill="#1971c2"/); assert.equal(iconFiles([e], { icon_stripe_1971c2: 1 }).length, 0)
})
