import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { isNotes, isPaper, wordsOfOffice } from '../src/files.js'
import { blocks } from '../src/markdown.js'

// A small zip, the way Word writes one.
function zip(files) {
  const parts = [], index = []; let at = 0
  for (const [name, text, how = 8] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = how ? deflateRawSync(raw) : raw, h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(how, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(how, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    parts.push(h, n, data); index.push(c, n); at += 30 + n.length + data.length
  }
  const dir = Buffer.concat(index), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16)
  const b = Buffer.concat([...parts, dir, e]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length)
}
const p = (t, props = '') => `<w:p><w:pPr>${props}</w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`
test('a Word file becomes text with its headings, lists and tables', async () => {
  const xml = `<w:document>${p('Plan', '<w:pStyle w:val="Heading1"/>')}${p('Ship &amp; learn', '<w:numPr></w:numPr>')}<w:tbl><w:tr><w:tc>${p('Cost')}</w:tc><w:tc>${p('$5')}</w:tc></w:tr></w:tbl><w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:t>kept</w:t></w:r></w:p></w:document>`
  const text = await wordsOfOffice(zip([['[Content_Types].xml', '<x/>'], ['word/document.xml', xml]]), 'a.docx')
  assert.match(text, /^# Plan\n- Ship & learn/); assert.match(text, /Cost[\s\S]*\|[\s\S]*\$5/); assert.match(text, /kept/); assert.doesNotMatch(text, /gone/)
})
test('slides come in order, and a broken file says so', async () => {
  const s = (t) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`
  assert.equal(await wordsOfOffice(zip([['ppt/slides/slide10.xml', s('Ten')], ['ppt/slides/slide2.xml', s('Two'), 0]]), 'a.pptx'), '## Slide 1\nTwo\n\n## Slide 2\nTen')
  await assert.rejects(wordsOfOffice(new ArrayBuffer(100), 'a.docx'), /damaged/)
})
test('what counts as notes and documents', () => {
  assert.equal(isNotes('Draw a login flow'), false); assert.equal(isNotes('a\nb\nc\nd\ne\nf\ng\nh'), true); assert.equal(isNotes(`{"type":"excalidraw/clipboard",${'x'.repeat(900)}`), false)
  for (const [name, want] of [['notes.md', true], ['a.PDF', true], ['plan.docx', true], ['board.excalidraw', false], ['x.zip', false]]) assert.equal(isPaper({ name }), want, name)
})
test('a written page is parsed into plain blocks', () => {
  assert.deepEqual(blocks('## A\n- [ ] one\n- [x] two\n\ntext\nmore\n1. first').map((b) => [b.kind, b.items.length]), [['h3', 1], ['todo', 2], ['p', 2], ['ol', 1]])
})
