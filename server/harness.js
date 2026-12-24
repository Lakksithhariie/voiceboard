// The two agents that can drive the board on your own subscriptions. Each runs as
// one long-lived local process, so a request does not pay for a cold start.
// Both draw through our MCP endpoint and have no shell and no file editing.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { HARNESS_SYSTEM, CANVAS_TOOLS, DELEGATE, codexSystem } from './tools.js'
import { log } from './log.js'

const LOCAL = '127.0.0.1,localhost'
// Agents get only what a program needs to run, never this server's own secrets.
const PASS = /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_\w+|TZ|TMPDIR|XDG_DATA_HOME|XDG_STATE_HOME|XDG_CACHE_HOME|HTTPS?_PROXY|https?_proxy|SSL_CERT_\w+|NODE_EXTRA_CA_CERTS)$/
const baseEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => PASS.test(k))), NO_PROXY: LOCAL, no_proxy: LOCAL })
// How hard to think about a new drawing. Small edits always use the lowest setting.
const DEEP_EFFORT = { codex: process.env.DEEP_CODEX || 'medium', opencode: (process.env.DEEP_OPENCODE || 'medium,high').split(',') }
const TURNS_PER_THREAD = 15 // start fresh before old board states pile up
const timeout = (ms, message) => new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms).unref())

const sleep = (ms, v) => new Promise((r) => setTimeout(r, ms, v))
const QUIET_MS = 25000, LONGEST_MS = 60000 // give up after silence, or after a minute in all

// A request can be over for you while the model is still signing off. The next one
// waits for that, or starts a fresh conversation if it takes too long.
class Agent {
  run(o) {
    const before = this.last
    return (this.last = (async () => {
      if (before && !(await Promise.race([before.then(() => true, () => true), sleep(2500, false)]))) this.drop()
      if (o.signal.aborted) return
      o.onStart?.()
      return this.go(o)
    })())
  }
}

// Codex merges a machine-wide config under ours. Anything it adds is switched off by name.
function machineServers(file = '/etc/codex/config.toml') {
  try { return [...new Set([...readFileSync(file, 'utf8').matchAll(/^\s*\[mcp_servers\.("[^"]+"|[\w-]+)/gm)].map((m) => m[1]))].filter((n) => n !== 'board') } catch { return [] }
}
// 'GPT-6.1 Terra' and 'GPT-6.1-Sol' come from the same list. Write them one way.
export const tidy = (name) => name.replace(/^GPT[- ]([\d.]+)[- ](?=[A-Z])/i, 'GPT-$1 ')
const OFF = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'remote_plugin', 'multi_agent', 'multi_agent_v2', 'image_generation', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'goals', 'hooks', 'skill_search', 'skill_mcp_dependency_install', 'memories']

export class Codex extends Agent {
  constructor({ bin, dataDir, mcpUrl, mcpToken }) {
    super(); Object.assign(this, { bin, mcpUrl, mcpToken })
    this.home = path.join(dataDir, 'codex'); this.work = path.join(dataDir, 'codex-work')
    this.pending = new Map(); this.n = 0; this.login = null
  }
  config() {
    return `cli_auth_credentials_store = "file"
approval_policy = "never"
sandbox_mode = "read-only"
web_search = "disabled"
check_for_update_on_startup = false
[features]
${OFF.map((f) => `${f} = false`).join('\n')}
${machineServers().map((n) => `[mcp_servers.${n}]\nenabled = false`).join('\n')}
[mcp_servers.board]
url = "${this.mcpUrl}"
bearer_token_env_var = "VOICEBOARD_MCP_TOKEN"
default_tools_approval_mode = "approve"
`
  }
  start() {
    return (this.ready ||= this.#start().catch((e) => { this.ready = null; throw e }))
  }
  async #start() {
    mkdirSync(this.home, { recursive: true, mode: 0o700 }); mkdirSync(this.work, { recursive: true })
    writeFileSync(path.join(this.home, 'config.toml'), this.config(), { mode: 0o600 })
    const child = (this.child = spawn(this.bin, ['app-server'], { cwd: this.work, stdio: ['pipe', 'pipe', 'ignore'], env: { ...baseEnv(), CODEX_HOME: this.home, VOICEBOARD_MCP_TOKEN: this.mcpToken } }))
    const down = (message) => {
      if (this.child !== child) return
      this.child = null; this.ready = null; this.thread = null
      for (const [, p] of this.pending) p.reject(new Error(message))
      this.pending.clear(); this.turn?.done(new Error(message))
    }
    child.on('error', (e) => down(e.code === 'ENOENT' ? 'Codex is not installed on this machine.' : e.message))
    child.on('exit', () => down('Codex stopped unexpectedly. Try again.'))
    child.stdin.on('error', () => {})
    let buf = ''
    child.stdout.setEncoding('utf8').on('data', (d) => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) try { this.#receive(JSON.parse(line)) } catch (e) { console.error('codex:', e.message) } }
    })
    await Promise.race([this.rpc('initialize', { clientInfo: { name: 'voiceboard', title: 'Voiceboard', version: '0.2.0' }, capabilities: { experimentalApi: true } }), timeout(20000, 'Codex did not start.')])
    this.#send({ method: 'initialized' })
    // Fail closed: if anything but the board is switched on, do not run at all.
    const { config } = await this.rpc('config/read', { includeLayers: false })
    const extra = Object.entries(config.mcp_servers || {}).filter(([n, c]) => n !== 'board' && c?.enabled !== false).map(([n]) => n)
    if (extra.length || !config.mcp_servers?.board) { log('codex_refused', { extra }); this.stop(); throw new Error('Codex picked up tools it should not have, so I did not start it.') }
  }
  #send(m) { this.child?.stdin.write(JSON.stringify(m) + '\n') }
  rpc(method, params) {
    if (!this.child) return Promise.reject(new Error('Codex is not running.'))
    const id = ++this.n
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.#send({ id, method, params }) })
  }
  #receive(m) {
    if (m.id !== undefined && m.method) return this.#send({ id: m.id, error: { code: -32601, message: 'Not supported' } }) // never grant approvals
    if (m.id !== undefined) {
      const p = this.pending.get(m.id); this.pending.delete(m.id)
      return m.error ? p?.reject(new Error(m.error.message)) : p?.resolve(m.result)
    }
    const t = this.turn, p = m.params || {}
    if (m.method === 'account/login/completed') { this.login = p.success ? null : { error: p.error || 'Sign-in did not finish.' }; this.thread = null }
    if (!t || (p.threadId && p.threadId !== this.thread)) return
    t.alive()
    if (m.method === 'item/agentMessage/delta') t.onText(p.delta)
    if (m.method === 'error' && !p.willRetry) t.error = p.error?.message
    if (m.method === 'turn/completed') t.done(p.turn.status === 'failed' ? new Error(p.turn.error?.message || t.error || 'Codex could not finish.') : null)
  }
  async status() {
    try {
      await this.start()
      const { account } = await this.rpc('account/read', {})
      const signedIn = !!account
      if (signedIn && !this.models) this.models = (await this.rpc('model/list', {})).data.filter((m) => !m.hidden).map((m) => ({ id: m.model || m.id, name: tidy(m.displayName || m.id), isDefault: m.isDefault }))
      if (!signedIn) this.models = null
      return { available: true, signedIn, plan: account?.planType || null, models: this.models || [], login: signedIn ? null : this.login }
    } catch (e) { return { available: false, signedIn: false, models: [], error: e.message } }
  }
  async startLogin() {
    await this.start()
    const r = await this.rpc('account/login/start', { type: 'chatgptDeviceCode' })
    this.login = { url: r.verificationUrl, code: r.userCode }
    return this.login
  }
  async logout() { await this.start(); await this.rpc('account/logout'); this.models = null; this.thread = null; this.login = null }
  drop() { this.turn?.stop(); this.thread = null }
  async warm(model) { await this.start(); if (!this.turn && (await this.status()).signedIn) await this.#open(model) }
  async #open(model) {
    if (!this.thread || this.threadModel !== model || this.turns >= TURNS_PER_THREAD) {
      const r = await this.rpc('thread/start', { model: model || null, cwd: this.work, baseInstructions: codexSystem([...CANVAS_TOOLS, DELEGATE]), ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only' })
      this.thread = r.thread.id; this.threadModel = model; this.turns = 0
    }
  }
  async go({ model, text, deep, onText, signal }) {
    await this.start()
    await this.#open(model)
    if (signal.aborted) return
    this.turns++
    await new Promise((resolve, reject) => {
      let turnId = null, over = false, timer
      const began = Date.now(), thread = this.thread
      const stop = (why) => { if (turnId) this.rpc('turn/interrupt', { threadId: thread, turnId }).catch(() => {}); this.thread = null; me.done(why instanceof Error ? why : null) }
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => { stop(new Error('Codex took too long, so I stopped it.')) }, Math.min(QUIET_MS, began + LONGEST_MS - Date.now())) }
      const me = (this.turn = { onText, stop, alive, done: (e) => { if (over) return; over = true; clearTimeout(timer); signal.removeEventListener('abort', stop); if (this.turn === me) this.turn = null; e ? reject(e) : resolve() } })
      alive()
      signal.addEventListener('abort', stop)
      this.rpc('turn/start', { threadId: thread, effort: deep ? DEEP_EFFORT.codex : 'low', input: [{ type: 'text', text, text_elements: [] }] }).then((r) => { turnId = r.turn.id; if (over) this.rpc('turn/interrupt', { threadId: thread, turnId }).catch(() => {}) }, me.done)
    })
    // An interrupted thread may still be winding down, so do not reuse it.
    if (signal.aborted) this.thread = null
  }
  stop() { const c = this.child; this.child = null; c?.kill() }
}

// Only the OpenCode Go plan. Pay-as-you-go and free models from OpenCode's own
// store are left out: the free ones hit shared limits and then hang.
export const GO = (process.env.OPENCODE_PROVIDERS || 'opencode-go').split(',')
export const goModels = (providers) => providers.filter((p) => GO.includes(p.id)).flatMap((p) => Object.values(p.models)
  .filter((m) => m.capabilities?.toolcall !== false && m.status !== 'deprecated' && !/-free$/.test(m.id))
  .map((m) => ({ id: `${p.id}/${m.id}`, name: tidy(m.name || m.id) })))
// OpenCode retries quietly for minutes. Waiting does not help with these.
const HOPELESS = /limit|quota|subscri|billing|credit|payment|unauthor|forbidden|api key|not found|not supported/i

export class OpenCode extends Agent {
  constructor({ bin, dataDir, port, mcpUrl, mcpToken }) {
    super(); Object.assign(this, { bin, port, mcpUrl, mcpToken })
    this.work = path.join(dataDir, 'opencode-work'); this.configHome = path.join(dataDir, 'opencode-config')
    this.password = crypto.randomBytes(24).toString('hex')
  }
  start() { return (this.ready ||= this.#start().catch((e) => { this.ready = null; this.child?.kill(); throw e })) }
  async #start() {
    mkdirSync(this.work, { recursive: true }); mkdirSync(this.configHome, { recursive: true })
    const permission = { '*': 'deny', 'board_*': 'allow' }
    const config = {
      share: 'disabled', autoupdate: false, permission, enabled_providers: GO,
      mcp: { board: { type: 'remote', url: this.mcpUrl, headers: { Authorization: `Bearer ${this.mcpToken}` }, oauth: false, enabled: true } },
      agent: { board: { mode: 'primary', prompt: HARNESS_SYSTEM, permission } },
    }
    // Sign-ins are read from the normal OpenCode data folder. Settings are ours only.
    const child = (this.child = spawn(this.bin, ['serve', '--port', String(this.port), '--hostname', '127.0.0.1'], {
      cwd: this.work, stdio: 'ignore', env: { ...baseEnv(), XDG_CONFIG_HOME: this.configHome, OPENCODE_SERVER_PASSWORD: this.password, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) },
    }))
    let failed = null
    child.on('error', (e) => { failed = new Error(e.code === 'ENOENT' ? 'OpenCode is not installed on this machine.' : e.message); this.ready = null })
    child.on('exit', () => { failed ||= new Error('OpenCode stopped unexpectedly. Try again.'); if (this.child === child) { this.child = null; this.ready = null; this.session = null; this.turn?.fail(failed) } })
    for (let i = 0; i < 60; i++) {
      if (failed) throw failed
      try { if ((await this.#call('GET', '/global/health', undefined, 800)).healthy) { this.#watch(child); return } } catch {}
      await sleep(250)
    }
    throw new Error('OpenCode did not start.')
  }
  #headers(body) { return { Authorization: 'Basic ' + Buffer.from(`opencode:${this.password}`).toString('base64'), ...(body ? { 'Content-Type': 'application/json' } : {}) } }
  async #call(method, url, body, ms = LONGEST_MS, signal) {
    const res = await fetch(`http://127.0.0.1:${this.port}${url}`, { method, signal: AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]), headers: this.#headers(body), body: body && JSON.stringify(body) })
    const text = await res.text()
    if (!res.ok) throw new Error(`OpenCode refused the request (${res.status}). ${text.slice(0, 160)}`)
    return text ? JSON.parse(text) : null
  }
  // The message call says nothing until it is finished. Trouble shows up here first.
  async #watch(child) {
    while (this.child === child) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.port}/event`, { headers: this.#headers() })
        let buf = ''
        for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
          buf += chunk
          let i
          while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.startsWith('data:')) try { this.#event(JSON.parse(line.slice(5))) } catch {} }
        }
      } catch {}
      await sleep(500)
    }
  }
  #event({ type, properties: p = {} }) {
    const t = this.turn
    if (!t || (p.sessionID || p.part?.sessionID || p.info?.sessionID) !== t.session) return
    t.alive()
    if (type === 'session.status' && p.status?.type === 'retry') {
      log('opencode_retry', { attempt: p.status.attempt, message: String(p.status.message).slice(0, 200) })
      if (HOPELESS.test(p.status.message) || p.status.attempt >= 2) t.fail(new Error(`This model is not answering: ${String(p.status.message).split('\n')[0].slice(0, 160)}`))
    }
    if (type === 'session.error' && p.error && p.error.name !== 'MessageAbortedError') t.fail(new Error(p.error.data?.message || p.error.name))
  }
  async status() {
    try {
      await this.start()
      const { providers } = await this.#call('GET', '/config/providers', undefined, 15000)
      const models = goModels(providers)
      this.variants = new Map(providers.flatMap((p) => Object.values(p.models).map((m) => [`${p.id}/${m.id}`, Object.keys(m.variants || {})])))
      return { available: true, signedIn: models.length > 0, models }
    } catch (e) { return { available: false, signedIn: false, models: [], error: e.message } }
  }
  // A title of our own saves the extra model call OpenCode makes to invent one.
  async #newSession() { this.session = (await this.#call('POST', '/session', { title: 'Voiceboard' }, 15000)).id; this.turns = 0 }
  async warm() { await this.start(); if (!this.session) await this.#newSession() }
  drop() { this.turn?.stop(); this.session = null }
  async go({ model, text, deep, onText, signal }) {
    await this.start()
    const [providerID, ...rest] = String(model).split('/')
    if (!GO.includes(providerID)) throw new Error('That model is not part of OpenCode Go. Pick another in settings.')
    if (!this.session || this.turns >= TURNS_PER_THREAD) await this.#newSession()
    if (signal.aborted) return
    this.turns++
    const has = this.variants?.get(model) || [], variant = (deep ? DEEP_EFFORT.opencode : ['low']).find((v) => has.includes(v))
    const session = this.session, ac = new AbortController(), began = Date.now()
    let failure = null, timer
    const stop = () => { if (this.session === session) this.session = null; ac.abort(); this.#call('POST', `/session/${session}/abort`, undefined, 5000).catch(() => {}) }
    const fail = (e) => { failure ||= e; stop() }
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => fail(new Error('OpenCode took too long, so I stopped it.')), Math.min(QUIET_MS, began + LONGEST_MS - Date.now())) }
    const me = (this.turn = { session, stop, fail, alive })
    alive()
    signal.addEventListener('abort', stop)
    try {
      const r = await this.#call('POST', `/session/${session}/message`, { agent: 'board', model: { providerID, modelID: rest.join('/') }, ...(variant ? { variant } : {}), parts: [{ type: 'text', text }] }, LONGEST_MS + 5000, ac.signal)
      if (failure) throw failure
      const err = r.info?.error
      if (err) { this.session = null; if (signal.aborted) return; throw new Error(err.data?.message || err.name || 'OpenCode could not finish.') }
      onText((r.parts || []).filter((p) => p.type === 'text').map((p) => p.text).join('').trim())
    } catch (e) {
      if (failure) throw failure
      if (signal.aborted || ac.signal.aborted) return
      throw e
    } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); if (this.turn === me) this.turn = null }
  }
  stop() { const c = this.child; this.child = null; c?.kill() }
}
