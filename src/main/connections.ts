// Connections (dashboard → AI agents → Connections): one place for everything Watson can reach. Built-in Mac apps,
// Watson's own connections (MCP servers: a ready-made one from the catalog, a web address, a command, or one copied
// from Claude / Claude Code / Cursor / Windsurf / Codex), and what each AI reaches through its own connectors (learned
// from hand-offs, read from Claude desktop's config, or added by the user). A connected app's questions mid-task
// (MCP elicitation) become `elicit` cards. Keys and sign-ins live in the Keychain; the log has states only.
import { PARTNER_BEST, PARTNER_HOME, partnerOf } from '@shared/partner'
import { dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serverId, splitCommand, type ToolServer } from '@shared/connect'
import { hideSecrets } from '@shared/secrets'
import { CONNECT_PAGES, serviceOf } from '@shared/connectors'
import {
  BUILT_IN,
  CATALOG,
  checkServerUrl,
  elicitContent,
  elicitFields,
  learnLink,
  linksFor,
  linksLine,
  parseCodexToml,
  parseMcpConfig,
  presetOf,
  serversMentioned,
  serverStatus,
  siteOf,
  type AgentLink,
  type ConnectionsView,
  type ElicitField,
  type ImportedServer,
} from '@shared/connections'
import type { Block, ElicitData, PermissionStatus } from '@shared/types'
import type { ToolHost } from './brain'
import { clearServerSecrets, connectData, OAUTH_TOKENS, saveConnect, serverSecret, setServerSecret, TOKEN } from './connectStore'
import type { Helper } from './helper'
import { homeDir } from './tuneup'
import { opened, toolServers, type ElicitAnswer, type ElicitParams } from './toolServers'

export type ConnectionsDeps = {
  helper: Helper
  /** The user's AIs (enabled agents): id and name. */
  agents: () => { id: string; name: string }[]
  /** The personal agents beside Watson, in order, with their shortcut label. */
  partners: () => { id: string; key?: string }[]
  /** Whether you're signed in to that personal agent in its own panel (null: can't tell). */
  partnerSignedIn?: (id: string) => Promise<boolean | null>
  replaceBlocks: (match: (b: Block) => boolean, next: Block) => void
  /** Other AI apps may use Watson; Watson is in Claude's config. */
  sharing: () => { on: boolean; inClaude: boolean }
  claudeConfig: () => string
}

let deps: ConnectionsDeps | null = null
/** Last check's error per server (memory only). */
export const serverErrors = new Map<string, string>()

// ---------------- Adding ----------------

export type AddInput = { preset?: string; name?: string; address?: string; token?: string; folder?: string; env?: { key: string; value: string } }

function newId(name: string): string {
  const d = connectData()
  let id = serverId(name)
  for (let i = 2; d.toolServers.some((s) => s.id === id); i++) id = `${serverId(name)}-${i}`
  return id
}

/** A new connection from the catalog, a web address or a command. Keys go to the Keychain. Returns it (not started). */
export function addConnection(p: AddInput): ToolServer {
  const preset = presetOf(p.preset)
  if (preset?.how === 'ai') throw new Error(`${preset.name} goes through your AI’s connector: add it on that AI instead.`)
  const name = (p.name?.trim() || preset?.name || '').slice(0, 40)
  if (!name) throw new Error('Give the connection a name.')
  const id = newId(name)
  const token = p.token?.trim()
  let s: ToolServer
  if (preset?.url || (!preset && p.address && /^https?:\/\//i.test(p.address.trim()))) {
    const url = checkServerUrl(preset?.url ?? p.address ?? '')
    const auth = preset?.auth ?? (token ? 'token' : 'oauth')
    if (auth === 'token' && !token) throw new Error(`${name} needs its ${preset?.token?.label ?? 'key'}.`)
    s = { id, name, command: '', args: [], envKeys: [], enabled: true, url, auth, ...(preset ? { preset: preset.id } : {}) }
    if (token) setServerSecret(id, TOKEN, token)
  } else {
    const line = preset?.command ? [preset.command, ...(preset.args ?? [])].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ') : (p.address ?? '')
    const { command, args } = splitCommand(line, os.homedir())
    if (!command) throw new Error('A connection needs a web address (https://…) or a command.')
    if (preset?.folder) {
      const dir = p.folder?.trim().replace(/^~(?=\/|$)/, os.homedir())
      if (!dir || !path.isAbsolute(dir)) throw new Error('Pick the folder it may use.')
      args.push(dir)
    }
    const key = (p.env?.key ?? preset?.token?.env ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, '_')
    const value = p.env?.value?.trim() || token
    if (key && value) setServerSecret(id, key, value)
    s = { id, name, command, args, envKeys: key && value ? [key] : [], enabled: true, ...(preset ? { preset: preset.id } : {}) }
  }
  saveConnect({ toolServers: [...connectData().toolServers, s] })
  console.log(`[watson] connection added (${s.url ? 'web' : 'command'})`)
  return s
}

export function removeConnection(id: string) {
  const d = connectData()
  const s = d.toolServers.find((x) => x.id === id)
  if (!s) return
  void toolServers.stop(id)
  clearServerSecrets(s)
  const { [id]: _c, ...counts } = d.toolCounts
  const { [id]: _d, ...digests } = d.toolDigests
  saveConnect({ toolServers: d.toolServers.filter((x) => x.id !== id), toolCounts: counts, toolDigests: digests })
  serverErrors.delete(id)
  console.log('[watson] connection removed')
}

function patchServer(id: string, patch: Partial<ToolServer>) {
  saveConnect({ toolServers: connectData().toolServers.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
}

/** Start it now (and read who's signed in): the dashboard's Check. */
export async function checkConnection(id: string) {
  const s = connectData().toolServers.find((x) => x.id === id)
  if (!s) return
  try {
    await toolServers.stop(id)
    const tools = await toolServers.tools(s)
    serverErrors.delete(id)
    if (!s.account) {
      const account = await toolServers.whoAmI(s, tools)
      if (account) patchServer(id, { account })
    }
  } catch (e) {
    serverErrors.set(id, e instanceof Error ? e.message.slice(0, 200) : String(e))
  }
}

export async function signInConnection(id: string) {
  const s = connectData().toolServers.find((x) => x.id === id)
  if (!s) throw new Error('That connection is gone.')
  try {
    const r = await toolServers.signIn(s)
    serverErrors.delete(id)
    // A server that needed no sign-in is plain from now on (it would otherwise ask to sign in forever).
    patchServer(id, { ...(r.account ? { account: r.account } : {}), ...(r.noAuth ? { auth: 'none' as const } : {}) })
  } catch (e) {
    serverErrors.set(id, e instanceof Error ? e.message.slice(0, 200) : String(e))
    throw e
  }
}

// ---------------- Copying from other apps ----------------

type Source = { app: string; file: () => string; toml?: boolean }

const SOURCES: Source[] = [
  { app: 'Claude', file: () => deps?.claudeConfig() ?? '' },
  { app: 'Claude Code', file: () => path.join(homeDir(), '.claude.json') },
  { app: 'Cursor', file: () => path.join(homeDir(), '.cursor', 'mcp.json') },
  { app: 'Windsurf', file: () => path.join(homeDir(), '.codeium', 'windsurf', 'mcp_config.json') },
  { app: 'Codex', file: () => path.join(homeDir(), '.codex', 'config.toml'), toml: true },
]

function readSource(src: Source): ImportedServer[] {
  try {
    const f = src.file()
    if (!f || !fs.existsSync(f)) return []
    const text = fs.readFileSync(f, 'utf8')
    return src.toml ? parseCodexToml(text) : parseMcpConfig(text)
  } catch {
    return []
  }
}

const sameServer = (a: ToolServer, b: ImportedServer) => a.name.toLowerCase() === b.name.toLowerCase() || (b.url ? a.url === b.url : a.command === b.command && a.args.join(' ') === b.args.join(' '))

function importable(): ConnectionsView['importable'] {
  const mine = connectData().toolServers
  const seen = new Set<string>()
  const out: ConnectionsView['importable'] = []
  for (const src of SOURCES) {
    const list = readSource(src).filter((x) => !mine.some((m) => sameServer(m, x)) && !seen.has(x.name.toLowerCase()))
    for (const x of list) seen.add(x.name.toLowerCase())
    if (list.length) out.push({ app: src.app, servers: list.map((x) => ({ name: x.name, web: Boolean(x.url), keys: Object.keys(x.env).length + (x.headers.Authorization ? 1 : 0) })) })
  }
  return out
}

/** Copies these servers from that app: every env value and a bearer header go to the Keychain, never to connect.json. */
export function importFrom(app: string, names: string[]): number {
  const src = SOURCES.find((s) => s.app === app)
  if (!src) throw new Error(`Watson can’t read ${app}’s settings.`)
  const want = new Set(names.map((n) => n.toLowerCase()))
  const mine = connectData().toolServers
  let added = 0
  const skipped: string[] = []
  for (const x of readSource(src)) {
    if (!want.has(x.name.toLowerCase()) || mine.some((m) => sameServer(m, x))) continue
    // A key written into its command line, or a header other than a bearer token, can't go to the Keychain:
    // not copied (connect.json never holds keys); the user adds it by hand with its key.
    const otherHeaders = Object.keys(x.headers).filter((h) => !(h.toLowerCase() === 'authorization' && /^Bearer\s+/i.test(x.headers[h])))
    if (Object.keys(hideSecrets(x.args.join(' ')).hidden).length || /--(api[-_]?key|token|secret|password)\b|authorization:/i.test(x.args.join(' ')) || otherHeaders.length) {
      skipped.push(x.name)
      continue
    }
    const id = newId(x.name)
    let s: ToolServer
    if (x.url) {
      let url: string
      try {
        url = checkServerUrl(x.url)
      } catch {
        continue
      }
      const bearer = /^Bearer\s+(.+)$/i.exec(x.headers.Authorization ?? '')?.[1]
      if (bearer) setServerSecret(id, TOKEN, bearer)
      s = { id, name: x.name.slice(0, 40), command: '', args: [], envKeys: [], enabled: true, url, auth: bearer ? 'token' : 'oauth', from: app }
    } else {
      const keys = Object.keys(x.env).filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
      for (const k of keys) setServerSecret(id, k, x.env[k])
      s = { id, name: x.name.slice(0, 40), command: x.command ?? '', args: x.args, envKeys: keys, enabled: true, from: app }
    }
    saveConnect({ toolServers: [...connectData().toolServers, s] })
    added++
  }
  console.log(`[watson] copied ${added} connection(s) from another app${skipped.length ? `, ${skipped.length} left out (a key in the command)` : ''}`)
  lastNotice = skipped.length
    ? `Not copied: ${skipped.join(', ')}. ${skipped.length === 1 ? 'It has' : 'They have'} a key in the command or headers; add ${skipped.length === 1 ? 'it' : 'them'} with Add a connection → Any app, putting the key in the Key box.`
    : ''
  return added
}

/** Said once on the page after an import that left something out. */
let lastNotice = ''

// ---------------- What each AI reaches ----------------

/** Claude desktop's own MCP servers (its config): shown on Claude, read only. */
function configLinks(): AgentLink[] {
  const list = (() => {
    try {
      const f = deps?.claudeConfig()
      return f && fs.existsSync(f) ? parseMcpConfig(fs.readFileSync(f, 'utf8')) : []
    } catch {
      return []
    }
  })()
  return list.map((x) => ({ agentId: 'claude', service: `local:${x.name}`, name: x.name, kind: 'local' as const, source: 'config' as const, at: 0 }))
}

/** After a connector hand-off: that AI has (or doesn't have) the service, as that account. */
export function learnAgentLink(agentId: string, serviceId: string, account: string | undefined, connected: boolean) {
  const svc = serviceOf(serviceId)
  if (!svc) return
  saveConnect({ agentLinks: learnLink(connectData().agentLinks, { agentId, service: svc.id, name: svc.name, account, connected, at: Date.now() }) })
  console.log(`[watson] noted an AI’s ${connected ? '' : 'missing '}connector`)
}

function setLink(agentId: string, serviceId: string, account?: string) {
  const svc = serviceOf(serviceId)
  if (!svc) throw new Error('Pick a service from the list.')
  const acc = account?.trim().slice(0, 80) || undefined
  const rest = connectData().agentLinks.filter((l) => !(l.agentId === agentId && l.service === svc.id))
  saveConnect({ agentLinks: [...rest, { agentId, service: svc.id, name: svc.name, kind: 'connector', ...(acc ? { account: acc } : {}), source: 'you', at: Date.now() }] })
}

function unlink(agentId: string, service: string) {
  saveConnect({ agentLinks: connectData().agentLinks.filter((l) => !(l.agentId === agentId && l.service === service)) })
}

/** For via_connected_ai's description: who has what. Byte-stable for the same links. */
/** Which online accounts each personal agent reaches (its AI app's connectors), for hand_to_agent: "duet: Gmail (dana@…)". */
export function partnerLinksLine(ids: readonly string[]): string {
  const homes = Object.fromEntries(ids.map((id) => [PARTNER_HOME[id as keyof typeof PARTNER_HOME], id]))
  const links = connectData().agentLinks.filter((l) => homes[l.agentId]).map((l) => ({ ...l, agentId: homes[l.agentId] }))
  return linksLine(links, {})
}

export function agentLinksLine(): string {
  const names = Object.fromEntries((deps?.agents() ?? []).map((a) => [a.id, a.name]))
  return linksLine(connectData().agentLinks, names)
}

// ---------------- The view ----------------

export async function connectionsView(): Promise<ConnectionsView> {
  const d = connectData()
  const perms = deps?.helper.ready ? await deps.helper.request<PermissionStatus>('permissions', {}, 3000).catch(() => null) : null
  const allowed = (need?: string) =>
    !need || !perms || (need === 'calendar' ? perms.calendar === 'granted' : need === 'reminders' ? perms.reminders === 'granted' : need === 'accessibility' ? perms.accessibility : need === 'screen' ? perms.screenRecording === 'granted' : true)
  const config = configLinks()
  return {
    builtIn: BUILT_IN.map((b) => ({ id: b.id, name: b.name, about: b.about, ok: allowed(b.needs) })),
    servers: d.toolServers.map((s) => {
      const error = serverErrors.get(s.id)
      const signedIn = Boolean(serverSecret(s.id, OAUTH_TOKENS))
      return {
        ...s,
        tools: d.toolCounts[s.id],
        ...(error ? { error } : {}),
        signedIn,
        site: siteOf(s),
        status: serverStatus(s, { error, signedIn, hasToken: Boolean(serverSecret(s.id, TOKEN)), tools: d.toolCounts[s.id] }),
      }
    }),
    partners: await Promise.all(
      (deps?.partners() ?? []).flatMap(({ id, key }) => {
        const p = partnerOf(id)
        if (!p) return []
        const home = PARTNER_HOME[p.id]
        return [
          (async () => {
            const signedIn = (await deps?.partnerSignedIn?.(p.id).catch(() => null)) ?? null
            return { id: p.id, name: p.name, mark: p.mark, tint: p.tint, ...(key ? { key } : {}), best: PARTNER_BEST[p.id], home, links: linksFor(home, d.agentLinks, config), signedIn, ...(CONNECT_PAGES[home] ? { connectUrl: CONNECT_PAGES[home].url } : {}) }
          })(),
        ]
      }),
    ),
    agents: (deps?.agents() ?? []).map((a) => ({ id: a.id, name: a.name, links: linksFor(a.id, d.agentLinks, config), ...(CONNECT_PAGES[a.id] ? { connectUrl: CONNECT_PAGES[a.id].url } : {}) })),
    importable: importable(),
    catalog: CATALOG,
    sharing: deps?.sharing() ?? { on: false, inClaude: false },
    ...(lastNotice ? { notice: lastNotice } : {}),
  }
}

// ---------------- For the model ----------------

/**
 * The turn's note when the user's words name a connection: its tools as short lines, so the model can call one
 * straight away (no list round trip). At most two; nothing at all otherwise (no tokens on every turn).
 */
export function connectionsNote(text: string): string {
  const d = connectData()
  const hits = serversMentioned(text, toolServers.enabled())
    .filter((s) => d.toolDigests[s.id])
    .slice(0, 2)
  return hits
    .map(
      (s) =>
        `The user's ${s.name} connection${s.account ? ` (signed in as ${s.account})` : ''} is available through use_tool_server (server "${s.name}", action call). Its tools:\n${d.toolDigests[s.id]}`,
    )
    .join('\n')
}

// ---------------- A connected app asks the user something ----------------

/** The turn that started a server's current call: its card goes on that turn's panel. */
const callers = new Map<string, ToolHost>()
export const setCaller = (serverIdOf: string, host: ToolHost | null) => (host ? callers.set(serverIdOf, host) : callers.delete(serverIdOf))

const elicits = new Map<string, { data: ElicitData; fields: ElicitField[]; resolve: (a: ElicitAnswer) => void }>()
let elicitSeq = 0

function setElicit(id: string, patch: Partial<ElicitData>) {
  const e = elicits.get(id)
  if (!e) return
  e.data = { ...e.data, ...patch }
  deps?.replaceBlocks((b) => b.type === 'elicit' && b.data.id === id, { type: 'elicit', data: e.data })
}

async function onElicit(s: ToolServer, p: ElicitParams): Promise<ElicitAnswer> {
  const host = callers.get(s.id)
  if (!host) return { action: 'decline' }
  const id = `e${++elicitSeq}`
  const message = String(p.message ?? '').slice(0, 600)
  let data: ElicitData
  let fields: ElicitField[] = []
  if (p.mode === 'url') {
    let url: string
    try {
      url = checkServerUrl(String(p.url ?? ''))
    } catch {
      return { action: 'decline' }
    }
    data = { id, app: s.name, ...(siteOf(s) ? { site: siteOf(s) } : {}), message, url, state: 'open' }
  } else {
    const f = elicitFields(p.requestedSchema)
    // Passwords, cards and codes are never typed into a card for another app.
    if (!f) {
      console.log('[watson] declined a tool server’s request for a private field')
      return { action: 'decline' }
    }
    fields = f
    data = { id, app: s.name, ...(siteOf(s) ? { site: siteOf(s) } : {}), message, fields, state: 'open' }
  }
  host.addBlocks([{ type: 'elicit', data }], { title: s.name })
  return new Promise<ElicitAnswer>((resolve) => {
    const timer = setTimeout(() => finish({ action: 'cancel' }, 'declined'), 5 * 60_000)
    const finish = (a: ElicitAnswer, state: ElicitData['state']) => {
      clearTimeout(timer)
      setElicit(id, { state, error: undefined })
      elicits.delete(id)
      resolve(a)
    }
    elicits.set(id, { data, fields, resolve: (a) => finish(a, a.action === 'accept' ? 'done' : 'declined') })
  })
}

function answerElicit(id: string, action: 'accept' | 'decline', values: Record<string, string | boolean>) {
  const e = elicits.get(id)
  if (!e || e.data.state !== 'open') return
  if (action === 'decline') return e.resolve({ action: 'decline' })
  if (e.data.url) {
    // Opened only now, on the user's own click.
    if (process.env.WATSON_FAKE_OS) opened.push(e.data.url)
    else void shell.openExternal(e.data.url)
    return e.resolve({ action: 'accept' })
  }
  const r = elicitContent(e.fields, values)
  if ('error' in r) return setElicit(id, { error: r.error })
  e.resolve({ action: 'accept', content: r.content })
}

/** Only these pages open from the Connections page: a catalog entry's key page, or an AI's connectors page. */
const openable = (url: string) => CATALOG.some((p) => p.token?.help === url) || Object.values(CONNECT_PAGES).some((p) => p.url === url)

// ---------------- Start ----------------

export function startConnections(d: ConnectionsDeps) {
  deps = d
  toolServers.onElicit = onElicit
  const view = () => connectionsView()
  const wrap =
    <A extends unknown[]>(fn: (...a: A) => unknown) =>
    async (_e: unknown, ...a: A) => {
      await fn(...a)
      return view()
    }
  ipcMain.handle('connections:view', () => view())
  ipcMain.handle(
    'connections:add',
    wrap(async (p: AddInput) => {
      const s = addConnection({
        preset: typeof p?.preset === 'string' ? p.preset : undefined,
        name: typeof p?.name === 'string' ? p.name : undefined,
        address: typeof p?.address === 'string' ? p.address : undefined,
        token: typeof p?.token === 'string' ? p.token : undefined,
        folder: typeof p?.folder === 'string' ? p.folder : undefined,
      })
      // A sign-in page opens right away; anything else is started once to show its tools (and who's signed in).
      if (s.url && s.auth === 'oauth') await signInConnection(s.id).catch(() => {})
      else await checkConnection(s.id)
    }),
  )
  ipcMain.handle(
    'connections:remove',
    wrap((id: string) => removeConnection(String(id))),
  )
  ipcMain.handle(
    'connections:enable',
    wrap((id: string, on: boolean) => {
      patchServer(String(id), { enabled: Boolean(on) })
      if (!on) void toolServers.stop(String(id))
    }),
  )
  ipcMain.handle(
    'connections:check',
    wrap((id: string) => checkConnection(String(id))),
  )
  ipcMain.handle(
    'connections:signIn',
    wrap((id: string) => signInConnection(String(id)).catch(() => {})),
  )
  ipcMain.handle(
    'connections:setKey',
    wrap((id: string, key: string) => {
      const s = connectData().toolServers.find((x) => x.id === id)
      if (!s || typeof key !== 'string' || !key.trim()) return
      setServerSecret(s.id, s.url ? TOKEN : (s.envKeys[0] ?? 'API_KEY'), key.trim())
      if (!s.url && !s.envKeys.length) patchServer(s.id, { envKeys: ['API_KEY'] })
      return checkConnection(s.id)
    }),
  )
  ipcMain.handle(
    'connections:import',
    wrap((app: string, names: string[]) => importFrom(String(app), Array.isArray(names) ? names.map(String) : [])),
  )
  ipcMain.handle(
    'connections:link',
    wrap((agentId: string, service: string, account?: string) => setLink(String(agentId), String(service), typeof account === 'string' ? account : undefined)),
  )
  ipcMain.handle(
    'connections:unlink',
    wrap((agentId: string, service: string) => unlink(String(agentId), String(service))),
  )
  ipcMain.handle('connections:pickFolder', async () => {
    if (process.env.WATSON_FAKE_OS) return path.join(homeDir(), 'Documents')
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'], defaultPath: path.join(os.homedir(), 'Documents') })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
  ipcMain.on('connections:open', (_e, url: unknown) => {
    if (typeof url !== 'string' || !openable(url)) return
    if (process.env.WATSON_FAKE_OS) opened.push(url)
    else void shell.openExternal(url)
  })
  ipcMain.on('elicit:answer', (_e, id: unknown, action: unknown, values: unknown) =>
    answerElicit(String(id), action === 'accept' ? 'accept' : 'decline', values && typeof values === 'object' ? (values as Record<string, string | boolean>) : {}),
  )
  // Tests: what would have opened in the browser.
  if (process.env.WATSON_FAKE_OS) (globalThis as { __watsonConnections?: unknown }).__watsonConnections = { opened }
}
