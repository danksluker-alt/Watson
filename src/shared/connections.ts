// Connections, the pure parts (unit-tested in tests/connections.test.ts). One picture of everything Watson can reach:
//   - built in: the Mac's own apps (Calendar, Reminders, Notes, Mail, Messages…), always first and free;
//   - Watson's own connections: MCP servers it talks to itself (a command on this Mac, or a web address with a
//     sign-in or a key);
//   - through an AI: what the user's Claude/ChatGPT can reach with its own connectors (Gmail, Google Calendar…),
//     learned from hand-offs, read from Claude desktop's config, or told by the user.
// Also: the catalog of ready-made connections, importing servers other AI apps already use, the compact tool
// summaries the model sees (cheaper than JSON schemas), which servers a request names, MCP form requests
// (elicitation) as fields, and the tool-call card's plain lines.

// ---------------- Catalog ----------------

/** How a catalog entry is reached: Watson itself (`direct`), or through an AI's connector (`ai`). */
export type PresetHow = 'direct' | 'ai'
export type AuthKind = 'none' | 'token' | 'oauth'

export type Preset = {
  id: string
  name: string
  /** One short line on what it gives Watson. */
  about: string
  /** Its website (for the icon). */
  site: string
  how: PresetHow
  /** direct: a web address (MCP over HTTP) or a command on this Mac. */
  url?: string
  command?: string
  args?: string[]
  auth?: AuthKind
  /** A key: what it's called, the env name (commands) and where to get one. */
  token?: { label: string; env?: string; help?: string }
  /** A folder the command needs (asked when added). */
  folder?: boolean
  /** ai: the connector's service id (shared/connectors.ts). */
  service?: string
}

export const CATALOG: Preset[] = [
  { id: 'notion', name: 'Notion', about: 'Pages, databases and notes', site: 'notion.so', how: 'direct', url: 'https://mcp.notion.com/mcp', auth: 'oauth' },
  { id: 'linear', name: 'Linear', about: 'Issues, projects and cycles', site: 'linear.app', how: 'direct', url: 'https://mcp.linear.app/mcp', auth: 'oauth' },
  { id: 'atlassian', name: 'Jira & Confluence', about: 'Tickets and team pages', site: 'atlassian.com', how: 'direct', url: 'https://mcp.atlassian.com/v1/mcp', auth: 'oauth' },
  { id: 'sentry', name: 'Sentry', about: 'Errors in your apps', site: 'sentry.io', how: 'direct', url: 'https://mcp.sentry.dev/mcp', auth: 'oauth' },
  { id: 'huggingface', name: 'Hugging Face', about: 'Models, datasets and Spaces', site: 'huggingface.co', how: 'direct', url: 'https://huggingface.co/mcp', auth: 'oauth' },
  {
    id: 'github',
    name: 'GitHub',
    about: 'Repositories, issues and pull requests',
    site: 'github.com',
    how: 'direct',
    url: 'https://api.githubcopilot.com/mcp/',
    auth: 'token',
    token: { label: 'Personal access token', help: 'https://github.com/settings/personal-access-tokens/new' },
  },
  { id: 'figma', name: 'Figma', about: 'The design open in Figma’s desktop app', site: 'figma.com', how: 'direct', url: 'http://127.0.0.1:3845/mcp', auth: 'none' },
  {
    id: 'files',
    name: 'A folder',
    about: 'Read and write files in one folder you pick',
    site: 'apple.com',
    how: 'direct',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem'],
    folder: true,
  },
  { id: 'browser', name: 'Browser', about: 'Open pages and click through them (Playwright)', site: 'playwright.dev', how: 'direct', command: 'npx', args: ['-y', '@playwright/mcp@latest'] },
  { id: 'gmail', name: 'Gmail', about: 'Through Claude or ChatGPT’s Gmail connector', site: 'mail.google.com', how: 'ai', service: 'gmail' },
  { id: 'google_calendar', name: 'Google Calendar', about: 'Through Claude or ChatGPT’s connector', site: 'calendar.google.com', how: 'ai', service: 'google_calendar' },
  { id: 'google_drive', name: 'Google Drive', about: 'Docs, Sheets and files, through your AI', site: 'drive.google.com', how: 'ai', service: 'google_drive' },
  { id: 'slack', name: 'Slack', about: 'Channels and messages, through your AI', site: 'slack.com', how: 'ai', service: 'slack' },
  { id: 'asana', name: 'Asana', about: 'Tasks and projects, through your AI', site: 'asana.com', how: 'ai', service: 'asana' },
]

export const presetOf = (id: string | undefined) => (id ? CATALOG.find((p) => p.id === id) : undefined)

/** A web address the user pasted: MCP over HTTP(S). Plain http only on this Mac (a local app's server). */
export function checkServerUrl(raw: string): string {
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    throw new Error('That isn’t a web address. It should start with https://')
  }
  const local = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('Only https:// addresses (or http:// on this Mac) can be connected.')
  if (u.username || u.password) throw new Error('Leave the sign-in out of the address: Watson asks for it separately.')
  return u.toString()
}

// ---------------- Built in ----------------

/** The Mac's own apps Watson uses with no connection at all (checked against what macOS allows). */
export const BUILT_IN: { id: string; name: string; about: string; needs?: 'calendar' | 'reminders' | 'automation' | 'accessibility' | 'screen' }[] = [
  { id: 'calendar', name: 'Calendar', about: 'Every account on this Mac (iCloud, Google, Exchange)', needs: 'calendar' },
  { id: 'reminders', name: 'Reminders', about: 'Lists and due dates', needs: 'reminders' },
  { id: 'notes', name: 'Notes', about: 'Read, create, add to', needs: 'automation' },
  { id: 'mail', name: 'Mail', about: 'Triage and drafts (never sends)', needs: 'automation' },
  { id: 'messages', name: 'Messages', about: 'Texts after your OK', needs: 'automation' },
  { id: 'contacts', name: 'Contacts', about: 'Names, numbers, addresses', needs: 'automation' },
  { id: 'music', name: 'Music & Spotify', about: 'Play, pause, skip' },
  { id: 'shortcuts', name: 'Shortcuts', about: 'Run any shortcut after your OK' },
  { id: 'widgets', name: 'Desktop widgets', about: 'Reads what they show', needs: 'screen' },
]

// ---------------- Import from other AI apps ----------------

export type ImportedServer = { name: string; command?: string; args: string[]; url?: string; env: Record<string, string>; headers: Record<string, string> }

/**
 * The MCP servers in another app's config: Claude desktop / Cursor / Windsurf (`mcpServers`), VS Code (`servers`).
 * Watson's own entry is left out. Values stay as they are (the caller moves them to the Keychain).
 */
export function parseMcpConfig(text: string): ImportedServer[] {
  let j: unknown
  try {
    j = JSON.parse(text)
  } catch {
    return []
  }
  if (!j || typeof j !== 'object') return []
  const o = j as Record<string, unknown>
  const raw = (o.mcpServers ?? o.servers ?? (o.mcp as Record<string, unknown> | undefined)?.servers) as Record<string, unknown> | undefined
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const out: ImportedServer[] = []
  for (const [name, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object' || name.toLowerCase() === 'watson') continue
    const e = v as Record<string, unknown>
    const strings = (x: unknown) =>
      x && typeof x === 'object' && !Array.isArray(x) ? (Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([, val]) => typeof val === 'string')) as Record<string, string>) : {}
    const url = typeof e.url === 'string' ? e.url : typeof e.serverUrl === 'string' ? e.serverUrl : undefined
    const command = typeof e.command === 'string' ? e.command : undefined
    if (!url && !command) continue
    if (e.disabled === true) continue
    out.push({
      name,
      ...(command ? { command } : {}),
      args: Array.isArray(e.args) ? e.args.filter((a): a is string => typeof a === 'string') : [],
      ...(url ? { url } : {}),
      env: strings(e.env),
      headers: strings(e.headers),
    })
  }
  return out
}

/** Codex's config.toml `[mcp_servers.name]` tables: command, args and env only (the rest of TOML isn't needed). */
export function parseCodexToml(text: string): ImportedServer[] {
  const out: ImportedServer[] = []
  let cur: ImportedServer | null = null
  let inEnv = false
  const str = (v: string) => {
    const m = /^"((?:[^"\\]|\\.)*)"|^'([^']*)'/.exec(v.trim())
    return m ? (m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]) : undefined
  }
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/\s+#.*$/, '').trim()
    if (!l) continue
    const table = /^\[([^\]]+)\]$/.exec(l)
    if (table) {
      const parts = table[1].split('.').map((p) => p.trim().replace(/^"|"$/g, ''))
      if (parts[0] === 'mcp_servers' && parts[1]) {
        if (parts.length === 2) {
          cur = { name: parts[1], args: [], env: {}, headers: {} }
          out.push(cur)
          inEnv = false
        } else inEnv = parts[2] === 'env' && cur?.name === parts[1]
      } else {
        cur = null
        inEnv = false
      }
      continue
    }
    if (!cur) continue
    const kv = /^([A-Za-z0-9_\-]+)\s*=\s*(.+)$/.exec(l)
    if (!kv) continue
    const [, k, v] = kv
    if (inEnv) {
      const s = str(v)
      if (s !== undefined) cur.env[k] = s
    } else if (k === 'command') cur.command = str(v)
    else if (k === 'url') cur.url = str(v)
    else if (k === 'args') cur.args = [...v.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((m) => (m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]))
    else if (k === 'env') for (const m of v.matchAll(/([A-Za-z0-9_]+)\s*=\s*"((?:[^"\\]|\\.)*)"/g)) cur.env[m[1]] = m[2]
  }
  return out.filter((s) => s.command || s.url)
}

// ---------------- Connections an AI has ----------------

/** connector = the AI's own account connector (Gmail in Claude); local = an MCP server in its desktop config. */
export type AgentLink = { agentId: string; service: string; name: string; kind: 'connector' | 'local'; account?: string; source: 'seen' | 'you' | 'config'; at: number }

/** Saved links (seen in hand-offs or told by the user) plus what the AI's own config shows, one per name. */
export function linksFor(agentId: string, saved: AgentLink[], fromConfig: AgentLink[] = []): AgentLink[] {
  const byName = new Map<string, AgentLink>()
  for (const l of [...fromConfig, ...saved].filter((x) => x.agentId === agentId)) {
    const k = l.name.toLowerCase()
    const had = byName.get(k)
    byName.set(k, had ? { ...had, ...l, account: l.account ?? had.account } : l)
  }
  return [...byName.values()].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'connector' ? -1 : 1))
}

/**
 * After a connector hand-off: the AI did it (it has that service, as that account) or said NOT CONNECTED (forget a
 * link we had, unless the user told us themselves). Returns the new saved list.
 */
export function learnLink(saved: AgentLink[], l: { agentId: string; service: string; name: string; account?: string; connected: boolean; at: number }): AgentLink[] {
  const same = (x: AgentLink) => x.agentId === l.agentId && x.service === l.service
  const had = saved.find(same)
  if (!l.connected) return had && had.source !== 'you' ? saved.filter((x) => !same(x)) : saved
  const next: AgentLink = { agentId: l.agentId, service: l.service, name: l.name, kind: 'connector', account: l.account ?? had?.account, source: had?.source === 'you' ? 'you' : 'seen', at: l.at }
  return [...saved.filter((x) => !same(x)), next]
}

/** The line the model sees for via_connected_ai: which AI has what (so it picks the right one). Stable order. */
export function linksLine(links: AgentLink[], names: Record<string, string>): string {
  const per = new Map<string, string[]>()
  for (const l of links.filter((x) => x.kind === 'connector')) per.set(l.agentId, [...(per.get(l.agentId) ?? []), `${l.name}${l.account ? ` (${l.account})` : ''}`])
  return [...per]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, list]) => `${names[id] ?? id}: ${list.sort().join(', ')}`)
    .join('; ')
}

// ---------------- What the model sees ----------------

type Schema = { type?: string | string[]; properties?: Record<string, Schema>; required?: string[]; enum?: unknown[]; items?: Schema; description?: string; anyOf?: Schema[]; oneOf?: Schema[] }

/** A JSON schema type in a few characters: string, number, "a"|"b", string[], object. */
function typeOf(s: Schema | undefined): string {
  if (!s) return 'any'
  if (Array.isArray(s.enum) && s.enum.length && s.enum.length <= 6) return s.enum.map((v) => JSON.stringify(v)).join('|')
  const alt = s.anyOf ?? s.oneOf
  if (alt?.length) return [...new Set(alt.map(typeOf))].filter((t) => t !== 'null').join('|') || 'any'
  const t = Array.isArray(s.type) ? s.type.filter((x) => x !== 'null')[0] : s.type
  if (t === 'array') return `${typeOf(s.items)}[]`
  if (t === 'integer') return 'number'
  return t ?? (s.properties ? 'object' : 'any')
}

/** `create_issue(title: string, team: string, priority?: number)`: what the model needs to call it, in one line. */
export function signature(name: string, inputSchema: unknown): string {
  const s = (inputSchema && typeof inputSchema === 'object' ? inputSchema : {}) as Schema
  const req = new Set(s.required ?? [])
  const props = Object.entries(s.properties ?? {})
  const shown = props.slice(0, 8).map(([k, v]) => `${k}${req.has(k) ? '' : '?'}: ${typeOf(v)}`)
  return `${name}(${shown.join(', ')}${props.length > 8 ? ', …' : ''})`
}

const firstSentence = (d: string) =>
  (
    d
      .replace(/\s+/g, ' ')
      .trim()
      .split(/(?<=[.!?])\s/)[0] ?? ''
  ).slice(0, 110)

/**
 * A server's tools as lines (`signature — what it does [asks]`), within `max` characters. Far cheaper than the
 * JSON schemas; `describe` gives one tool's full schema when a line isn't enough.
 */
export function toolDigest(tools: { name: string; description: string; inputSchema: unknown; risky: boolean }[], max = 2400): string {
  const lines: string[] = []
  let used = 0
  for (const t of tools) {
    const line = `${signature(t.name, t.inputSchema)} — ${firstSentence(t.description)}${t.risky ? ' [asks the user]' : ''}`
    if (used + line.length > max) {
      lines.push(`…and ${tools.length - lines.length} more (action list with a filter word to see them)`)
      break
    }
    lines.push(line)
    used += line.length + 1
  }
  return lines.join('\n')
}

/** Tools whose name or description has the filter's words (a long list narrowed for the model). */
export function filterTools<T extends { name: string; description: string }>(tools: T[], filter?: string): T[] {
  const words = (filter ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2)
  if (!words.length) return tools
  return tools.filter((t) => words.some((w) => `${t.name} ${t.description}`.toLowerCase().includes(w)))
}

/** The user's servers their words name ("in Linear", "my notion page"): their tool lines go on that turn's note. */
export function serversMentioned<T extends { id: string; name: string; preset?: string }>(text: string, servers: T[]): T[] {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
  return servers.filter((s) => {
    const names = [s.name, presetOf(s.preset)?.name ?? '']
      .flatMap((n) => n.toLowerCase().split(/\s*&\s*|\s+and\s+/))
      .map((n) => n.replace(/[^a-z0-9]+/g, ' ').trim())
      .filter((n) => n.length > 2)
    return names.some((n) => t.includes(` ${n} `))
  })
}

// ---------------- Cards ----------------

/** `create_issue` / `createIssue` → "Create issue". */
export function plainName(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words[0].toUpperCase() + words.slice(1) : name
}

/** The tool-call card: the app, what it does in plain words, and each argument as a labelled line (all of them). */
export type ToolCallView = { app: string; site?: string; action: string; account?: string; fields: { label: string; value: string }[] }

export function toolCallView(app: string, tool: string, args: Record<string, unknown>, opts: { site?: string; account?: string } = {}): ToolCallView {
  const fields = Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => ({ label: plainName(k), value: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }))
  return { app, action: plainName(tool), fields, ...(opts.site ? { site: opts.site } : {}), ...(opts.account ? { account: opts.account } : {}) }
}

/** An account to show from a whoami-style answer: an email address, else "@handle" / "login: x" / "username: x". */
export function accountFrom(text: string): string | undefined {
  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(text)
  if (email) return email[0].toLowerCase()
  const field = /"?(?:login|username|user_name|handle|name)"?\s*[:=]\s*"?([A-Za-z0-9 ._@-]{2,40})"?/i.exec(text)
  return field ? field[1].trim() : undefined
}

/** A read tool that says who's signed in (called once after a sign-in to show the account). */
export const isWhoAmI = (t: { name: string; inputSchema: unknown; risky: boolean }) =>
  !t.risky &&
  /^(whoami|who_am_i|get_me|me|get_current_user|current_user|get_user_info|get_self|get_authenticated_user|get-me|get_my_profile)$/i.test(t.name) &&
  !((t.inputSchema as Schema | undefined)?.required ?? []).length

// ---------------- MCP form requests (elicitation) ----------------

export type ElicitField = { key: string; label: string; type: 'text' | 'number' | 'bool' | 'choice'; options?: { value: string; label: string }[]; required: boolean; hint?: string }

/** A server asks the user something: its flat schema as fields. Null = it asks for something Watson never fills (a password, a card). */
export function elicitFields(schema: unknown): ElicitField[] | null {
  const s = (schema && typeof schema === 'object' ? schema : {}) as Schema & {
    properties?: Record<string, Schema & { title?: string; enumNames?: string[]; oneOf?: { const?: string; title?: string }[]; format?: string }>
  }
  const req = new Set(s.required ?? [])
  const out: ElicitField[] = []
  for (const [key, p] of Object.entries(s.properties ?? {})) {
    if (/pass(word|code)?|secret|token|api.?key|card|cvv|cvc|ssn|social.?security|iban|routing|pin\b|otp/i.test(`${key} ${p.title ?? ''}`)) return null
    if (p.format === 'password') return null
    const label = p.title ?? plainName(key)
    const hint = p.description ? p.description.slice(0, 140) : undefined
    const oneOf = (p as { oneOf?: { const?: string; title?: string }[] }).oneOf?.filter((o) => typeof o.const === 'string')
    if (Array.isArray(p.enum) || oneOf?.length) {
      const values = oneOf?.length
        ? oneOf.map((o) => ({ value: o.const as string, label: o.title ?? (o.const as string) }))
        : (p.enum as unknown[]).map((v, i) => ({ value: String(v), label: p.enumNames?.[i] ?? String(v) }))
      out.push({ key, label, type: 'choice', options: values, required: req.has(key), ...(hint ? { hint } : {}) })
    } else if (p.type === 'boolean') out.push({ key, label, type: 'bool', required: req.has(key), ...(hint ? { hint } : {}) })
    else if (p.type === 'number' || p.type === 'integer') out.push({ key, label, type: 'number', required: req.has(key), ...(hint ? { hint } : {}) })
    else out.push({ key, label, type: 'text', required: req.has(key), ...(hint ? { hint } : {}) })
  }
  return out
}

/** The user's answers in the schema's types, or an error naming the first missing/wrong one. */
export function elicitContent(fields: ElicitField[], values: Record<string, string | boolean>): { content: Record<string, string | number | boolean> } | { error: string } {
  const content: Record<string, string | number | boolean> = {}
  for (const f of fields) {
    const v = values[f.key]
    const empty = v === undefined || v === ''
    if (empty) {
      if (f.required && f.type !== 'bool') return { error: `${f.label} is needed.` }
      if (f.type === 'bool') content[f.key] = false
      continue
    }
    if (f.type === 'bool') content[f.key] = v === true || v === 'true'
    else if (f.type === 'number') {
      const n = Number(v)
      if (!Number.isFinite(n)) return { error: `${f.label} should be a number.` }
      content[f.key] = n
    } else if (f.type === 'choice') {
      if (!f.options?.some((o) => o.value === v)) return { error: `Pick one for ${f.label}.` }
      content[f.key] = String(v)
    } else content[f.key] = String(v).slice(0, 2000)
  }
  return { content }
}

// ---------------- The dashboard's view ----------------

export type ServerStatus = 'ready' | 'new' | 'off' | 'sign-in' | 'key' | 'error'

export type ConnectionsView = {
  /** The Mac's own apps (ok = macOS allows it, or nothing to allow). */
  builtIn: { id: string; name: string; about: string; ok: boolean }[]
  /** Watson's own connections. */
  servers: (import('./connect').ToolServerInfo & { site?: string; status: ServerStatus })[]
  /** The personal agents beside Watson, in their order: what they're best at, their shortcut, and the online services
   * they reach (their AI app's connectors). */
  partners: { id: string; name: string; mark: string; tint: string; key?: string; best: string[]; home: string; links: AgentLink[]; connectUrl?: string; signedIn?: boolean | null }[]
  /** Each AI the user has, with what it reaches through its own connectors, and where to connect more. */
  agents: { id: string; name: string; links: AgentLink[]; connectUrl?: string }[]
  /** Servers other apps on this Mac have that Watson doesn't yet. */
  importable: { app: string; servers: { name: string; web: boolean; keys: number }[] }[]
  catalog: Preset[]
  /** Other AI apps may use Watson. */
  sharing: { on: boolean; inClaude: boolean }
  /** Something to say after the last action (servers an import left out, and why). */
  notice?: string
}

/** A server's state for the dashboard. */
export function serverStatus(s: { enabled: boolean; auth?: AuthKind; url?: string }, o: { error?: string; signedIn: boolean; hasToken: boolean; tools?: number }): ServerStatus {
  if (!s.enabled) return 'off'
  if (s.url && s.auth === 'oauth' && !o.signedIn) return 'sign-in'
  if (s.url && s.auth === 'token' && !o.hasToken) return 'key'
  if (o.error) return /sign in/i.test(o.error) ? 'sign-in' : 'error'
  return o.tools ? 'ready' : 'new'
}

/** A website's host for its icon: the server's address, its preset's site, else the name as a .com guess is NOT made. */
export function siteOf(s: { url?: string; preset?: string }): string | undefined {
  const p = presetOf(s.preset)
  if (p) return p.site
  if (s.url) {
    try {
      const h = new URL(s.url).hostname.replace(/^(mcp|api|www)\./, '')
      return /^(127\.|localhost)/.test(h) ? undefined : h
    } catch {
      return undefined
    }
  }
  return undefined
}
