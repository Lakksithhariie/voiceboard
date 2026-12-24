// Pi (https://pi.dev) runs every request: it talks to the model, checks each tool
// call and hands us the call while it is still being written. It lives inside this
// server and gets our board tools only, so there is no shell and no file access.
import { mkdirSync } from 'node:fs'
import { readFile, writeFile, rename } from 'node:fs/promises'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { Agent } from '@earendil-works/pi-agent-core'
import { builtinModels } from '@earendil-works/pi-ai/providers/all'
import { getSupportedThinkingLevels, validateToolArguments } from '@earendil-works/pi-ai'
import { HARNESS_SYSTEM, CANVAS_TOOLS, DELEGATE, withCaption } from './tools.js'
import { log } from './log.js'

// What the app calls an account, and what Pi calls it.
export const ACCOUNTS = { codex: 'openai-codex', opencode: 'opencode-go' }
const QUIET_MS = 25000, LONGEST_MS = 75000

// 'gpt-6.2-sol' and 'openai/gpt-6.2-sol' -> 'GPT-6.2 Sol'
export const tidy = (name) => name.replace(/^GPT[- ]([\d.]+)[- ](?=[A-Z])/i, 'GPT-$1 ')
const CODEX = /^(?:openai\/)?gpt-(\d+(?:\.\d+)?)-(astra|sol|terra|luna)$/
// OpenAI retired everything before GPT-6, and GPT-6 Sol gave way to 6.1 and 6.2.
// Newer ones show up by themselves when Pi learns about them.
export const current = (id) => { const m = CODEX.exec(id); return !!m && Number(m[1]) >= 6 && !/gpt-6-sol$/.test(id) }
export const offered = { codex: (m) => current(m.id), opencode: (m) => !/-free$/.test(m.id) && m.id !== 'gpt-5.6-luna' }
// Luna first, then by how light the model is, newest first.
const weight = (id) => ['luna', 'terra', 'sol', 'astra'].findIndex((k) => id.endsWith(k)), version = (id) => Number(CODEX.exec(id)?.[1] || 0)
export const order = (a, b) => { const [p, q] = [weight(a.id), weight(b.id)]; return p < 0 || q < 0 ? (p < 0) - (q < 0) : p - q || version(b.id) - version(a.id) }

// How hard to think. The lightest models draw at once; the rest get a short think.
export function effort(model, deep) {
  const can = getSupportedThinkingLevels(model)
  const want = deep && process.env.DEEP_EFFORT ? [process.env.DEEP_EFFORT] : ['off', 'low', 'minimal']
  const pick = want.find((l) => can.includes(l)) || can[0]
  return pick === 'off' ? undefined : pick
}

// Leaves out whatever the model is still writing: a half-finished shape or word.
export function settled(args) {
  const keys = Object.keys(args || {}), last = keys.at(-1)
  if (!last) return {}
  const { [last]: v, ...rest } = args
  return Array.isArray(v) ? { ...rest, [last]: v.slice(0, -1) } : rest
}
export const DRAFTED = ['create_diagram', 'add_shapes', 'create_table', 'create_timeline', 'create_sequence', 'create_chart', 'create_mind_map', 'create_schema', 'create_swimlanes', 'create_matrix', 'create_tree']

// Sign-ins, one private file. Pi refreshes tokens through modify(), one at a time.
export class Vault {
  constructor(file) { this.file = file; this.queue = Promise.resolve() }
  async #all() { try { return JSON.parse(await readFile(this.file, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return {}; throw e } }
  #turn(fn) { const run = this.queue.then(fn, fn); this.queue = run.catch(() => {}); return run }
  async #save(all) { const tmp = `${this.file}.${crypto.randomBytes(4).toString('hex')}.tmp`; await writeFile(tmp, JSON.stringify(all), { mode: 0o600 }); await rename(tmp, this.file) }
  async read(id) { return (await this.#all())[id] }
  async list() { return Object.entries(await this.#all()).map(([providerId, c]) => ({ providerId, type: c.type })) }
  modify(id, fn) { return this.#turn(async () => { const all = await this.#all(), next = await fn(all[id]); if (next === undefined) return all[id]; await this.#save({ ...all, [id]: next }); return next }) }
  delete(id) { return this.#turn(async () => { const all = await this.#all(); delete all[id]; await this.#save(all) }) }
}

const GONE = /model.{0,60}(not supported|not found|does not exist|not available|no access|unavailable)|(do(es)? not have access|unsupported).{0,40}model/i
export const friendly = (text, provider) => {
  let t = String(text || 'The model could not finish.')
  try { const j = JSON.parse(t.slice(t.indexOf('{'))); t = j.error?.message || j.detail || j.message || t } catch {}
  if (/usage.?limit|usage_limit/i.test(t)) return provider === 'codex' ? 'You have reached your ChatGPT plan’s limit for now. Switch agent in settings to keep going.' : `This plan has reached its limit for now. ${t.slice(0, 120)}`
  const wait = /requested (\d+)s retry delay/.exec(text)?.[1]
  if (wait || /concurrency limit|rate limit|too many requests|overloaded/i.test(t)) return `This model is busy right now. ${wait > 120 ? 'Try again later' : wait ? `Try again in ${wait} seconds` : 'Try again in a moment'}, or pick another model in settings.`
  return t.split('\n')[0].slice(0, 220)
}

// A service that is busy for a moment says no at once and yes a second later. Nothing has been
// drawn by then, so ask again quickly. One that wants a longer wait is reported instead.
const AGAIN = { maxRetries: 3, maxRetryDelayMs: 4000 }

export class Pi {
  constructor({ dataDir }) {
    mkdirSync(path.join(dataDir, 'pi'), { recursive: true, mode: 0o700 })
    this.vault = new Vault(path.join(dataDir, 'pi', 'auth.json'))
    this.logins = new Map(); this.gone = new Set()
    // Only sign-ins made in this app count, never keys lying around in the environment.
    this.models = builtinModels({ credentials: this.vault, authContext: { env: async () => undefined, fileExists: async () => false } })
    this.id = crypto.randomUUID()
  }
  async signedIn(account) { return !!(await this.vault.read(ACCOUNTS[account])) }
  list(account) {
    return this.models.getModels(ACCOUNTS[account]).filter((m) => offered[account](m) && !this.gone.has(`${account} ${m.id}`)).sort(order)
      .map((m) => ({ id: account === 'opencode' ? `opencode-go/${m.id}` : m.id, name: tidy(m.name || m.id.split('/').pop()), sees: !!m.input?.includes('image') }))
  }
  async status(account) {
    const signedIn = await this.signedIn(account)
    return { available: true, pi: true, signedIn, models: signedIn ? this.list(account) : [], login: signedIn ? null : this.logins.get(account) || null }
  }

  // ChatGPT: show a short code that you type in on OpenAI's own page.
  startLogin() {
    this.stopLogin?.()
    const ac = new AbortController()
    this.stopLogin = () => ac.abort()
    return new Promise((resolve, reject) => {
      this.models.login(ACCOUNTS.codex, 'oauth', {
        signal: ac.signal,
        prompt: async (p) => { const o = p.type === 'select' && p.options.find((x) => x.id === 'device_code'); if (o) return o.id; throw new Error('This sign-in needs a browser on the same machine.') },
        notify: (e) => { if (e.type === 'device_code') { const login = { url: e.verificationUri, code: e.userCode }; this.logins.set('codex', login); resolve(login) } },
      }).then(() => { this.logins.delete('codex'); log('signed_in', { account: 'codex' }) }, (e) => { if (!ac.signal.aborted) this.logins.set('codex', { error: friendly(e.message) }); reject(e) })
    })
  }
  async logout(account) { this.stopLogin?.(); this.logins.delete(account); await this.vault.delete(ACCOUNTS[account]) }
  async goKey() { return (await this.vault.read(ACCOUNTS.opencode))?.key }
  async setKey(account, key) { await this.vault.modify(ACCOUNTS[account], async () => ({ type: 'api_key', key })) }
  // Only runs when you press the button for it. Takes the OpenCode Go entry, nothing else.
  async useOpencodeSignIn() {
    const file = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'opencode', 'auth.json')
    const entry = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'))['opencode-go']
    if (!entry?.key) throw new Error('OpenCode on this machine has no Go sign-in. Paste your key instead.')
    await this.setKey('opencode', entry.key)
  }

  // The background helper: its own conversation, so the drawing never waits for it.
  // tools: [{ name, description, parameters, run(args) }]. Resolves with its last words.
  async help({ account, model: id, system, text, tools, signal, most = 14 }) {
    const model = this.models.getModel(ACCOUNTS[account], String(id).replace(/^opencode-go\//, ''))
    if (!model) throw new Error('Pick a model in settings.')
    let said = '', wrong = '', calls = 0
    const reasoning = effort(model, false)
    const agent = new Agent({
      initialState: { systemPrompt: system, model, thinkingLevel: reasoning || 'off', tools: tools.map(({ run, ...t }) => ({ ...t, label: t.name, execute: async (_, args) => { if (++calls > most) throw new Error('That is enough. Finish with what you have.'); return { content: [{ type: 'text', text: JSON.stringify(await run(args)) }], details: null } } })) },
      streamFn: (m, context, options) => this.models.streamSimple(m, context, { ...options, ...AGAIN, maxTokens: 9000 }),
      sessionId: `${this.id}-help`, toolExecution: 'sequential', finishTurn: () => (signal.aborted || calls > most + 3 ? { action: 'end' } : undefined), identity: { userAgent: { custom: 'voiceboard/0.3 pi-ai' }, attribution: { name: 'voiceboard', url: 'http://localhost' } },
    })
    agent.subscribe((e) => { if (e.type === 'message_end' && e.message.role === 'assistant') { said = e.message.content.filter((c) => c.type === 'text').map((c) => c.text).join('').trim() || said; if (e.message.stopReason === 'error') wrong = e.message.errorMessage || 'The model could not finish.' } })
    const abort = () => agent.abort()
    signal.addEventListener('abort', abort)
    try { if (!signal.aborted) await agent.prompt(text) } finally { signal.removeEventListener('abort', abort) }
    if (signal.aborted) throw new Error('Stopped')
    if (wrong) throw new Error(friendly(wrong, account))
    return said
  }

  // One request. The board and the conversation are always in the prompt, so each request
  // starts clean: old boards never pile up, and the long instructions stay cached between requests.
  async run({ account, model: id, extra = [], text, images = [], deep, signal, call, onDraft, onText, onUse }) {
    id = String(id).replace(/^opencode-go\//, '') // the name OpenCode itself uses
    const model = this.models.getModel(ACCOUNTS[account], id)
    if (!model) throw new Error('Pick a model in settings.')
    if (!(await this.signedIn(account))) throw new Error('Sign in first, in settings.')
    const reasoning = effort(model, deep), stop = new AbortController(), began = Date.now()
    let timer, late = false, wrote = '', done = false
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => { late = true; stop.abort() }, Math.min(QUIET_MS, began + LONGEST_MS - Date.now())) }
    // Each call runs the moment it is complete, even if the model is still writing the
    // next one. Pi asks for it again after the reply and gets the same answer.
    const ran = new Map()
    let queue = Promise.resolve()
    const start = (callId, name, args) => {
      if (!ran.has(callId)) { const run = queue.then(async () => { clearTimeout(timer); try { const r = await call(callId, name, args); done = r.last; return r } finally { alive() } }); ran.set(callId, run); queue = run.catch(() => { done = false }) }
      return ran.get(callId)
    }
    const tools = withCaption([...CANVAS_TOOLS, DELEGATE, ...extra]).map((t) => ({ ...t, label: t.name, execute: async (callId, args) => ({ content: [{ type: 'text', text: (await start(callId, t.name, args)).text }], details: null }) }))
    const agent = new Agent({
      initialState: { systemPrompt: HARNESS_SYSTEM, model, thinkingLevel: reasoning || 'off', tools },
      streamFn: (m, context, options) => this.models.streamSimple(m, context, { ...options, ...AGAIN, maxTokens: 9000 }),
      // The same id for the same model and effort lets the provider reuse its cache.
      sessionId: `${this.id}-${reasoning || 'off'}`, toolExecution: 'sequential', finishTurn: () => (done || stop.signal.aborted ? { action: 'end' } : undefined), identity: { userAgent: { custom: 'voiceboard/0.3 pi-ai' }, attribution: { name: 'voiceboard', url: 'http://localhost' } },
    })
    const drafts = new Map()
    agent.subscribe((e) => {
      if (e.type === 'message_update') {
        alive()
        const d = e.assistantMessageEvent
        if (d.type === 'text_delta') onText?.(d.delta)
        if (d.type === 'toolcall_end') { const t = tools.find((x) => x.name === d.toolCall.name); try { if (t) start(d.toolCall.id, t.name, validateToolArguments(t, d.toolCall)).catch(() => {}) } catch {} } // Pi reports a bad call itself
        if (d.type === 'toolcall_delta') {
          const c = d.partial.content[d.contentIndex]
          if (!DRAFTED.includes(c?.name)) return
          const args = settled(c.arguments), now = JSON.stringify(args)
          if (now !== drafts.get(c.id) && now.length > 2) { drafts.set(c.id, now); onDraft?.(c.id, c.name, args) }
        }
      }
      if (e.type === 'message_end' && e.message.role === 'assistant') { const u = e.message.usage; if (u) onUse?.({ in: u.input, cached: u.cacheRead, out: u.output }); if (e.message.stopReason === 'error') wrote = e.message.errorMessage || 'The model could not finish.' }
    })
    const abort = () => stop.abort()
    signal.addEventListener('abort', abort)
    stop.signal.addEventListener('abort', () => agent.abort())
    alive()
    try {
      if (signal.aborted) return
      await agent.prompt(text, images.map((x) => ({ type: 'image', data: x.data, mimeType: x.mime })))
    } finally { clearTimeout(timer); signal.removeEventListener('abort', abort) }
    if (signal.aborted) return
    if (late) throw new Error('The model took too long, so I stopped it.')
    if (wrote) {
      if (GONE.test(wrote)) { this.gone.add(`${account} ${id}`); throw new Error(`${tidy(model.name || id)} is not available on your account. Pick another model.`) }
      throw new Error(friendly(wrote, account))
    }
  }
}
