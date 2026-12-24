export const WINDOW = crypto.randomUUID().slice(0, 8) // so drawings come back to the window that asked
async function check(res) {
  if (res.ok) return res
  // These come from whatever stands in front of the app, never from the app itself.
  if (res.status === 401) throw new Error('This window has lost access. Sign in again, then reload.')
  if (res.status === 503) throw new Error('The server is not answering. Check that it is running, then reload.')
  const e = new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`)
  e.status = res.status
  throw e
}
const json = (method, url, body, signal) => fetch(url, { method, signal, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }).then(check)
export const api = {
  status: () => json('GET', '/api/status').then((r) => r.json()),
  setKey: (key) => json('POST', '/api/key', { key }),
  setWebKey: (key) => json(key ? 'POST' : 'DELETE', '/api/web-key', key ? { key } : undefined),
  boards: () => json('GET', '/api/boards').then((r) => r.json()),
  mic: (r) => json('POST', '/api/mic', r),
  tabs: () => json('GET', '/api/tabs').then((r) => r.json()),
  board: (id) => json('GET', `/api/board?id=${id}`).then((r) => r.json()),
  saveIndex: (boards, active, seen) => json('PUT', `/api/boards?window=${WINDOW}`, { boards: boards.map(({ id, name }) => ({ id, name })), active, seen }).then((r) => r.json()),
  saveBoard: (id, elements, files, seen) => json('PUT', `/api/board?id=${id}&window=${WINDOW}`, { elements, files, seen }).then((r) => r.json()),
  saveChat: (id, chat, seen) => json('PUT', `/api/chat?id=${id}&window=${WINDOW}`, { chat, seen }).then((r) => r.json()),
  deleteBoard: (id) => json('DELETE', `/api/board?id=${id}`),
  startJob: (args, boardId) => json('POST', '/api/jobs', { ...args, boardId }),
  stopJob: () => json('DELETE', '/api/jobs'),
  opResult: (r) => json('POST', '/api/op-result', r),
  agents: () => json('GET', '/api/agents').then((r) => r.json()),
  warm: (provider, model) => json('POST', '/api/agents/warm', { provider, model }),
  codexLogin: () => json('POST', '/api/codex/login').then((r) => r.json()),
  opencodeLogin: (key) => json('POST', '/api/opencode/login', { key }),
  opencodeLogout: () => json('DELETE', '/api/opencode/login'),
  codexLogout: () => json('DELETE', '/api/codex/login'),
  async *command(body, signal) {
    const res = await json('POST', '/api/command', body, signal)
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buf = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buf += value
      let nl
      while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line) yield JSON.parse(line) }
    }
  },
}
