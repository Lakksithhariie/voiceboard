// Looking things up on the web, through TinyFish. Search finds pages, read opens them.
// Used only by the background helper, never by the agent that draws.
const SEARCH = process.env.TINYFISH_SEARCH_URL || 'https://api.search.tinyfish.ai', FETCH = process.env.TINYFISH_FETCH_URL || 'https://api.fetch.tinyfish.ai'
const PAGE = 7000 // characters of a page worth reading

async function ask(url, key, body, signal) {
  const res = await fetch(url, { method: body ? 'POST' : 'GET', headers: { 'X-API-Key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]) })
    .catch((e) => { throw new Error(signal?.aborted ? 'Stopped' : e.name === 'TimeoutError' ? 'The web search took too long.' : 'The web search could not be reached.') })
  const out = await res.json().catch(() => ({}))
  if (res.ok) return out
  const e = new Error(res.status === 401 ? 'TinyFish did not accept that key.' : res.status === 402 || out.error?.details?.reason === 'free_allowance_exhausted' ? 'The free web searches are used up for today.' : res.status === 429 ? 'Too many web searches in a minute. Try again shortly.' : `The web search failed (${res.status}).`)
  e.fatal = [401, 402, 429].includes(res.status)
  throw e
}

export async function search(key, query, signal) {
  const { results = [] } = await ask(`${SEARCH}?${new URLSearchParams({ query: String(query).slice(0, 400) })}`, key, null, signal)
  return results.slice(0, 6).map((r) => ({ title: r.title, url: r.url, about: String(r.snippet || '').slice(0, 300), ...(r.date ? { date: r.date } : {}) }))
}
export async function read(key, urls, signal) {
  const list = (urls || []).filter((u) => /^https?:\/\//i.test(u)).slice(0, 3)
  if (!list.length) throw new Error('Give full https addresses.')
  const { results = [], errors = [] } = await ask(FETCH, key, { urls: list, format: 'markdown', per_url_timeout_ms: 12000 }, signal)
  return [...results.map((r) => ({ url: r.final_url || r.url, title: r.title, text: String(r.text || '').slice(0, PAGE) })), ...errors.map((e) => ({ url: e.url, failed: e.error }))]
}

const S = (description) => ({ type: 'string', description })
export const WEB_TOOLS = [
  { name: 'web_search', description: 'Search the web. Returns titles, addresses and short extracts, often enough by themselves.', parameters: { type: 'object', properties: { query: S('What to search for') }, required: ['query'] } },
  { name: 'read_pages', description: 'Read up to 3 pages in full, when the extracts are not enough.', parameters: { type: 'object', properties: { urls: { type: 'array', items: { type: 'string' }, description: 'Full addresses from web_search or the user' } }, required: ['urls'] } },
]
export const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
