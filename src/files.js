// What you paste, drop or pick, made ready for the agent. Everything is read in this
// browser: a document becomes plain text, a picture becomes a smaller picture.
const MOST = 40000, PICTURE = 1600, BIG = 30e6
const TEXT = /\.(txt|md|markdown|csv|tsv|json|ya?ml|html?|xml|vtt|srt|log|rtf|sql|js|jsx|ts|tsx|py|rb|go|java|rs|c|cpp|cs|php|sh|toml|ini)$/i
export const ACCEPT = '.txt,.md,.csv,.json,.yaml,.yml,.html,.vtt,.srt,.sql,.pdf,.docx,.pptx,image/png,image/jpeg,image/webp,image/gif'
export const isPicture = (f) => /^image\/(png|jpe?g|webp|gif|bmp|avif)$/.test(f.type)
export const isPaper = (f) => !/\.excalidraw(lib)?$/i.test(f.name) && (TEXT.test(f.name) || /\.(pdf|docx|pptx|doc|ppt|pages|key)$/i.test(f.name))
// Long enough to be notes rather than words to say.
export const isNotes = (t) => (t.length > 600 || t.trim().split('\n').length >= 8) && !/^\s*\{\s*"type"\s*:\s*"excalidraw/.test(t)

const entities = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')
const tidy = (t) => t.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

// Word and PowerPoint files are zip archives. This reads the few parts that hold the words.
export async function unzip(buffer, want) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer), out = {}
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break }
  if (end < 0) throw new Error('That file is damaged or not what its name says.')
  let at = v.getUint32(end + 16, true), size = 0
  for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(at, true) === 0x02014b50; n--) {
    const how = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), a = v.getUint16(at + 28, true), b = v.getUint16(at + 30, true), c = v.getUint16(at + 32, true), start = v.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + a))
    if (want.test(name)) {
      const from = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true), part = bytes.subarray(from, from + packed)
      const stream = how ? new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : new Blob([part]).stream()
      const chunks = []
      for (const r = stream.getReader(); ;) { const { done, value } = await r.read(); if (done) break; size += value.length; if (size > BIG) throw new Error('That file is too big.'); chunks.push(value) }
      out[name] = await new Blob(chunks).text()
    }
    at += 46 + a + b + c
  }
  return out
}
export async function wordsOfOffice(buffer, name) {
  if (/\.pptx$/i.test(name)) {
    const parts = await unzip(buffer, /^ppt\/slides\/slide\d+\.xml$/), no = (k) => Number(/(\d+)\.xml$/.exec(k)[1])
    return tidy(Object.keys(parts).sort((a, b) => no(a) - no(b)).map((k, i) => `## Slide ${i + 1}\n${parts[k].split('</a:p>').map((p) => entities([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(''))).filter((l) => l.trim()).join('\n')}`).join('\n\n'))
  }
  const doc = (await unzip(buffer, /^word\/document\.xml$/))['word/document.xml']
  if (!doc) throw new Error('That Word file has no text.')
  return tidy(doc.split('</w:p>').map((p) => {
    const words = entities(p.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').replace(/<w:(?:del|instrText)\b[\s\S]*?<\/w:(?:del|instrText)>/g, '').replace(/<\/w:tc>/g, ' | ').replace(/<[^>]+>/g, ''))
    const level = /<w:pStyle w:val="(?:Heading|berschrift|Titre)(\d)"/.exec(p)?.[1]
    return level && words.trim() ? `${'#'.repeat(Number(level))} ${words}` : /<w:numPr>/.test(p) && words.trim() ? `- ${words}` : words
  }).join('\n'))
}

async function fromPdf(buffer) {
  const [pdf, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdf.getDocument({ data: buffer, isEvalSupported: false, useWasm: false }).promise
  try {
    let text = ''
    for (let i = 1; i <= Math.min(doc.numPages, 80) && text.length < MOST; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent()
      text += `${items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('')}\n\n`
    }
    if (tidy(text).length > 60) return { text }
    // Scanned pages have no words in them, so they go along as pictures.
    const images = []
    for (let i = 1; i <= Math.min(doc.numPages, 3); i++) {
      const page = await doc.getPage(i), full = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: PICTURE / Math.max(full.width, full.height) }), canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height })
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
      images.push(asJpeg(canvas))
    }
    return { images }
  } finally { doc.destroy?.() }
}

const asJpeg = (canvas) => ({ mime: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.88).split(',')[1] })
export async function shrink(url) {
  const img = new Image(); img.src = url
  await img.decode().catch(() => { throw new Error('That picture could not be opened.') })
  const by = Math.min(1, PICTURE / Math.max(img.naturalWidth, img.naturalHeight, 1)), w = Math.max(1, Math.round(img.naturalWidth * by)), h = Math.max(1, Math.round(img.naturalHeight * by))
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = canvas.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h)
  return asJpeg(canvas)
}

// { name, text } or { name, images: [{ mime, data }] }
export async function open(file) {
  const name = file.name || 'Picture'
  if (file.size > BIG) throw new Error(`${name} is too big. 30 MB is the most.`)
  if (isPicture(file)) { const url = URL.createObjectURL(file); try { return { name, images: [await shrink(url)] } } finally { URL.revokeObjectURL(url) } }
  if (/\.(doc|ppt|pages|key)$/i.test(name)) throw new Error(`I can't read ${name}. Save it as PDF, .docx or .pptx first.`)
  let got
  if (/\.pdf$/i.test(name) || file.type === 'application/pdf') got = await fromPdf(await file.arrayBuffer()).catch((e) => { throw new Error(/password/i.test(e.message) ? `${name} has a password.` : `${name} could not be opened.`) })
  else if (/\.(docx|pptx)$/i.test(name)) got = { text: await wordsOfOffice(await file.arrayBuffer(), name) }
  else if (TEXT.test(name) || /^text\//.test(file.type)) { const t = await file.text(); got = { text: /\.html?$/i.test(name) ? new DOMParser().parseFromString(t, 'text/html').body.innerText : t } }
  else throw new Error(`I can't read ${name}. Try text, PDF, Word, PowerPoint or a picture.`)
  if (got.images) return { name, images: got.images }
  const text = tidy(got.text)
  if (!text) throw new Error(`${name} has no text in it.`)
  return { name, text: text.slice(0, MOST), short: text.length > MOST || undefined }
}
