import test from 'node:test'
import assert from 'node:assert/strict'
import { SKILLS, pageFor, deep, CANVAS_TOOLS } from '../server/tools.js'
import { readFileSync } from 'node:fs'

test('what you ask for brings the right design page', () => {
  const want = {
    'Draw the database schema for an online store': 'schema', 'Draw a class diagram for a notification system': 'class-diagram', 'Show me an ER diagram for a clinic': 'schema',
    'Show how a refund request moves between the customer, support and finance': 'swimlanes', 'Make a swimlane for hiring': 'swimlanes', 'Draw the build, measure, learn loop': 'cycle', 'Draw our growth flywheel': 'cycle',
    'Plot these features on impact versus effort': 'matrix', 'Help me prioritize these ideas': 'matrix', 'Draw an org chart for a 12 person startup': 'tree', 'Draw the site map': 'tree',
    'Draw the states an online order goes through': 'states', 'Show how data flows from the app to the dashboard': 'data-flow', 'Draw a bar chart of sales by month': 'chart', 'Draw how OAuth works': 'sequence',
    'Draw an AWS serverless architecture': 'architecture', 'Explain how RAG works': 'architecture', 'Draw a login flow': 'flow', 'Compare Postgres and MongoDB': 'comparison', 'Make a roadmap for next quarter': 'timeline', 'Brainstorm ideas for a launch': 'mind-map',
  }
  for (const [text, page] of Object.entries(want)) assert.equal(pageFor(text)?.name, page, text)
  assert.ok(deep('Show how a refund moves between support and finance'))
})
test('every tool a page names exists, and every drawing tool is explained', () => {
  const names = new Set(CANVAS_TOOLS.map((t) => t.name)), all = SKILLS.map((s) => s.text).join('\n')
  for (const [n] of all.matchAll(/\bcreate_\w+/g)) assert.ok(names.has(n), n)
  for (const n of names) if (n.startsWith('create_')) assert.ok(all.includes(n), n)
  const engine = readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8')
  for (const n of names) if (n.startsWith('create_')) assert.ok(engine.includes(`async ${n}(`), n)
})
