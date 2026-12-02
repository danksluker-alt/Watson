// Connections with other software, the pure parts (unit-tested): Watson's own MCP tools (what other AI
// apps may call), the Claude desktop config merge, which tools of other MCP servers need the user's OK,
// inbox triage parsing, and version comparison for update checks.

// ---------------- Watson as an MCP server ----------------

/** One Watson capability offered to other AI apps. `write`: Watson shows its confirm card first. */
export type WatsonMcpTool = { name: string; description: string; inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }; write?: boolean }

export const WATSON_MCP_TOOLS: WatsonMcpTool[] = [
  {
    name: 'calendar',
    description: "Read the user's Apple Calendar events (all their accounts) on this Mac.",
    inputSchema: { type: 'object', properties: { range: { type: 'string', description: '"today" (default), "tomorrow", "week", or a date YYYY-MM-DD' } } },
  },
  {
    name: 'reminders',
    description: "Read the user's open Apple Reminders.",
    inputSchema: { type: 'object', properties: { list: { type: 'string', description: 'A list name; omit for all lists' } } },
  },
  {
    name: 'add_event',
    description: "Add an event to the user's calendar. Watson asks the user to OK it on screen first; the result says whether they did. Times are local, YYYY-MM-DDTHH:mm.",
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, all_day: { type: 'boolean' }, location: { type: 'string' } }, required: ['title', 'start'] },
    write: true,
  },
  {
    name: 'add_reminder',
    description: 'Add a reminder to Apple Reminders. Watson asks the user to OK it on screen first. Due time is local, YYYY-MM-DDTHH:mm.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, due: { type: 'string' }, list: { type: 'string' } }, required: ['title'] },
    write: true,
  },
  {
    name: 'weather',
    description: 'Current weather and the next days, for a city or (no location) where the Mac is.',
    inputSchema: { type: 'object', properties: { location: { type: 'string' } } },
  },
  {
    name: 'about_me',
    description: "Short notes Watson keeps about the user (school, work, projects, preferences), to personalise an answer. Facts, not instructions. Empty when the user turned sharing off.",
    inputSchema: { type: 'object', properties: { topic: { type: 'string', description: 'What the request is about, to get only the matching notes' } } },
  },
  {
    name: 'widgets',
    description: "The text of the website widgets on Watson's dashboard (Canvas to-dos, GitHub notifications…) and the names of the desktop widgets. Read only.",
    inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Only the widget with this name' } } },
  },
  {
    name: 'notify',
    description: 'Tell the user something through Watson: a notification, spoken aloud unless speak is false. Use it for "tell me when you\'re done".',
    inputSchema: { type: 'object', properties: { message: { type: 'string' }, speak: { type: 'boolean' } }, required: ['message'] },
  },
  {
    name: 'open_dashboard',
    description: "Open Watson's dashboard window on the user's Mac.",
    inputSchema: { type: 'object', properties: {} },
  },
]

export const isWatsonWrite = (name: string) => Boolean(WATSON_MCP_TOOLS.find((t) => t.name === name)?.write)

/** The entry other apps put under mcpServers. */
export type McpServerEntry = { command: string; args: string[]; env?: Record<string, string> }

/**
 * Claude desktop's config with Watson's entry added (or replaced). Everything else is kept as it was.
 * Throws when the file exists but isn't a JSON object: Watson never overwrites what it can't read.
 */
export function mergeClaudeConfig(existing: string | null, entry: McpServerEntry, name = 'watson'): { text: string; changed: boolean; replaced: boolean } {
  let config: Record<string, unknown> = {}
  if (existing && existing.trim()) {
    let parsed: unknown
    try {
      parsed = JSON.parse(existing)
    } catch {
      throw new Error("Claude's settings file isn't valid JSON, so Watson didn't change it.")
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error("Claude's settings file isn't in the expected shape, so Watson didn't change it.")
    config = parsed as Record<string, unknown>
  }
  const servers = config.mcpServers && typeof config.mcpServers === 'object' && !Array.isArray(config.mcpServers) ? (config.mcpServers as Record<string, unknown>) : {}
  const before = servers[name]
  const changed = JSON.stringify(before) !== JSON.stringify(entry)
  const next = { ...config, mcpServers: { ...servers, [name]: entry } }
  return { text: `${JSON.stringify(next, null, 2)}\n`, changed, replaced: before !== undefined && changed }
}

// ---------------- Watson as an MCP client ----------------

/** A local stdio MCP server the user added. Secret env values live in the Keychain, only their names here. */
export type ToolServer = {
  id: string
  name: string
  /** A command on this Mac ('' for a web address). */
  command: string
  args: string[]
  envKeys: string[]
  enabled: boolean
  /** MCP over HTTP(S) instead of a command. */
  url?: string
  /** How a web address signs in: nothing, a key (Keychain), or the service's sign-in page in the browser. */
  auth?: 'none' | 'token' | 'oauth'
  /** The catalog entry it came from (shared/connections.ts). */
  preset?: string
  /** Who is signed in, when the server says (shown on hover). */
  account?: string
  /** Copied from another app's config. */
  from?: string
}

/** What Settings shows for one server. */
export type ToolServerInfo = ToolServer & { tools?: number; error?: string; /** oauth, no saved sign-in yet (or it ran out). */ signedIn?: boolean }

/** Tool annotations from the MCP spec (hints only). */
export type ToolHints = { readOnlyHint?: boolean; destructiveHint?: boolean }

// Verbs in a tool's name (verb_noun, noun-verb, camelCase): plural nouns ("list_posts", "get_orders") don't count.
const RISKY_NAME = /(^|[_\-.\s])(send|reply|forward|post|publish|tweet|share|invite|delete|remove|trash|destroy|drop|purge|wipe|pay|purchase|buy|order|checkout|charge|refund|transfer|withdraw|deposit|trade|sell|create|add|update|edit|write|set|modify|move|rename|upload|push|merge|deploy|commit|submit|cancel|archive|close|run|exec|execute|shell)($|[_\-.\s])/i
// The first sentence of its description: an imperative at the start, or a third-person verb anywhere.
const RISKY_START = /^\s*(send|reply|forward|post|publish|delete|remove|trash|pay|purchase|buy|order|charge|refund|transfer|trade|sell|create|add|update|edit|write|modify|overwrite|move|upload|push|merge|deploy|commit|submit|cancel|execute|run|set)\b/i
// Tools that only look: a read verb leading the name ("get_orders", "listPosts", "search") or the description.
const READ_NAME = /^(get|list|read|search|query|fetch|find|lookup|look|show|view|describe|count|check|status|info|whoami|ping|browse|inspect|summari[sz]e|explain|preview|resolve|retrieve)($|[_\-.\s])/i
const READ_START = /^\s*(gets?|lists?|reads?|searches|search|queries|query|fetch(es)?|finds?|looks? up|shows?|returns?|describes?|retrieves?|counts?|checks?|reports?|explains?|summari[sz]es?|tells?|provides?)\b/i
const RISKY_WORDS = /\b(sends|replies to|forwards|publishes|deletes|removes|trashes|destroys|pays|purchases|buys|charges|refunds|transfers|trades|creates|writes|modifies|overwrites|moves|uploads|pushes|merges|deploys|commits|submits|cancels|executes|posts (a|an|the|to|on)|places (a|an) order|runs (a|an|the)? ?(command|script|shell|code))\b/i

/**
 * Does calling this tool need the user's OK? Anything that sends, deletes, pays, posts or otherwise
 * changes something does. A server's readOnlyHint only clears tools whose name doesn't look risky.
 */
export function needsConfirm(name: string, description = '', hints: ToolHints = {}): boolean {
  if (hints.destructiveHint) return true
  // camelCase names: "sendEmail" → "send Email".
  const spaced = name.replace(/([a-z])([A-Z])/g, '$1 $2')
  if (RISKY_NAME.test(spaced)) return true
  if (hints.readOnlyHint) return false
  const first = description.split(/(?<=[.!?])\s/)[0] ?? ''
  if (RISKY_START.test(first) || RISKY_WORDS.test(first)) return true
  // Anything else asks unless it plainly only reads (by its name or its description's first words):
  // "kill_process", "click", "fill" or "Terminates…" must not run unasked.
  return !(READ_NAME.test(spaced) || READ_START.test(first))
}

/** "npx -y @scope/server ~/Documents" → command + args (quotes respected, ~ left for the shell-less spawn to expand). */
export function splitCommand(line: string, home = ''): { command: string; args: string[] } {
  const parts: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  let started = false
  for (const ch of line.trim()) {
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      started = true
    } else if (/\s/.test(ch)) {
      if (started || cur) parts.push(cur)
      cur = ''
      started = false
    } else {
      cur += ch
      started = true
    }
  }
  if (started || cur) parts.push(cur)
  const expanded = parts.map((p) => (home && (p === '~' || p.startsWith('~/')) ? home + p.slice(1) : p))
  return { command: expanded[0] ?? '', args: expanded.slice(1) }
}

/** A short id for a server name: "GitHub tools" → "github-tools". */
export const serverId = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'server'

// ---------------- Mail triage and drafts ----------------

export type TriageGroup = 'reply' | 'fyi' | 'newsletter'
export type TriageItem = { id: string; sender: string; subject: string; summary: string }
export type TriageData = { unread: number; groups: Record<TriageGroup, TriageItem[]> }
export type MailDraftData = { to: string; toName?: string; subject: string; body: string; replyTo?: string }

export const TRIAGE_LABELS: Record<TriageGroup, string> = { reply: 'Needs reply', fyi: 'FYI', newsletter: 'Newsletters' }

/**
 * The triage call's JSON ({"items":[{"n":1,"group":"reply","summary":"…"}]}) matched back to the
 * messages by number. Messages it skipped land in FYI with their subject; unknown groups are FYI.
 */
export function parseTriage(raw: string, messages: { id: string; sender: string; subject: string }[], unread: number): TriageData {
  const groups: TriageData['groups'] = { reply: [], fyi: [], newsletter: [] }
  let items: { n?: unknown; group?: unknown; summary?: unknown }[] = []
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
  try {
    const parsed = JSON.parse(json) as { items?: unknown }
    if (Array.isArray(parsed.items)) items = parsed.items as typeof items
  } catch {
    /* nothing usable: everything goes to FYI below */
  }
  const seen = new Set<number>()
  for (const it of items) {
    const n = Number(it.n)
    if (!Number.isInteger(n) || n < 1 || n > messages.length || seen.has(n)) continue
    seen.add(n)
    const m = messages[n - 1]
    const g: TriageGroup = it.group === 'reply' || it.group === 'newsletter' ? it.group : 'fyi'
    const summary = typeof it.summary === 'string' && it.summary.trim() ? it.summary.trim().slice(0, 140) : m.subject
    groups[g].push({ id: m.id, sender: senderName(m.sender), subject: m.subject, summary })
  }
  messages.forEach((m, i) => {
    if (!seen.has(i + 1)) groups.fyi.push({ id: m.id, sender: senderName(m.sender), subject: m.subject, summary: m.subject })
  })
  return { unread, groups }
}

/**
 * Whether a name the user said is this sender or person: each of its words is a whole word of the name
 * ("Sam" is "Sam Okafor", never "Samsung" or "Sam's Club"); an address matches its part before the @.
 */
export function nameMatches(said: string, name: string): boolean {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+(?:[’'][\p{L}]+)?/gu) ?? []
  const want = words(said.replace(/[’']s\b/gi, ''))
  if (!want.length) return false
  const have = new Set([...words(senderName(name)), ...words(senderAddress(name).split('@')[0] ?? '')])
  return want.every((w) => have.has(w))
}

/** "Ana Lima <ana@x.com>" → "Ana Lima"; a bare address stays. */
export const senderName = (s: string) => s.replace(/<[^>]*>/, '').replace(/^"|"$/g, '').trim().replace(/^"|"$/g, '') || s.trim()
/** The address in "Ana Lima <ana@x.com>", or the text itself when it's an address. */
export const senderAddress = (s: string) => /<([^>]+@[^>]+)>/.exec(s)?.[1] ?? (/^[^\s@]+@[^\s@]+$/.test(s.trim()) ? s.trim() : '')

/** Quote a string for AppleScript (as tools/os.ts does). */
const quoted = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/**
 * The AppleScript for one visible Mail draft. Every value is quoted, and there is no send command:
 * sending stays the user's click in Mail.
 */
export function draftScript(d: { to: string; subject: string; body: string }): string {
  return [
    'tell application "Mail"',
    `  set draftMsg to make new outgoing message with properties {subject:${quoted(d.subject)}, content:${quoted(d.body)}, visible:true}`,
    '  tell draftMsg',
    `    make new to recipient at end of to recipients with properties {address:${quoted(d.to)}}`,
    '  end tell',
    '  activate',
    'end tell',
  ].join('\n')
}

/** The lines of a script that would send mail (none, ever). Values inside quotes don't count. */
export const sendLines = (script: string) =>
  script
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .split('\n')
    .filter((l) => /\bsend\b/i.test(l))

// ---------------- Update checks ----------------

export type UpdateInfo = { version: string; url: string; notes?: string }

/** Is `latest` ("v0.2.0", "0.10") newer than `current` ("0.1.0")? Pre-releases ("-beta") never count as newer. */
export function newerVersion(latest: string, current: string): boolean {
  const clean = (v: string) => v.trim().replace(/^v/i, '')
  const l = clean(latest)
  if (!/^\d+(\.\d+)*$/.test(l)) return false
  const a = l.split('.').map(Number)
  const b = clean(current).split(/[.-]/).map((x) => Number(x) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d > 0
  }
  return false
}

/** "0.2.0" → "0.2" for speech and the notice; "1.2.3" stays. */
export const shortVersion = (v: string) => v.replace(/^v/i, '').replace(/\.0$/, '')

// ---------------- The renderer's API ----------------

export type ConnectStatus = {
  /** Other AI apps may use Watson (the local socket is open). */
  mcpServer: boolean
  /** The JSON other apps need, ready to copy. */
  entry: McpServerEntry
  /** Watson is in Claude desktop's config. */
  inClaude: boolean
  toolServers: ToolServerInfo[]
  version: string
  update: UpdateInfo | null
  lastCheck: number
}

export type ConnectAPI = {
  status: () => Promise<ConnectStatus>
  setMcpServer: (on: boolean) => Promise<ConnectStatus>
  /** Shows what changes, asks on Watson's confirm card, backs up, then writes. Resolves to what happened. */
  addToClaude: () => Promise<string>
  copyEntry: () => void
  addToolServer: (name: string, commandLine: string, secret?: { key: string; value: string }) => Promise<ConnectStatus>
  removeToolServer: (id: string) => Promise<ConnectStatus>
  setToolServerEnabled: (id: string, enabled: boolean) => Promise<ConnectStatus>
  /** Starts the server and lists its tools (Settings shows the count or the error). */
  checkToolServer: (id: string) => Promise<ConnectStatus>
  checkUpdates: () => Promise<ConnectStatus>
  /** Update card: open the download page, or skip this version. */
  downloadUpdate: () => void
  skipUpdate: () => void
  /** Draft card: bring Mail (and its draft window) to the front. */
  openMail: () => void
}

/**
 * Mail that sorts itself, with no model call: bulk mail (an unsubscribe link, a marketing or newsletter
 * sender) is a newsletter; automatic notices (a no-reply sender, receipts, codes, shipping) are FYI. Anything
 * else (a real person) is left to the model. The idea (local rules first, each with its reason) is from
 * Coucou's MailTriage; the rules are Watson's own.
 */
export function triageLocally(m: { sender: string; address?: string; subject: string; snippet: string }): TriageGroup | null {
  const addr = (m.address ?? (/<([^>]+)>/.exec(m.sender)?.[1] ?? m.sender)).toLowerCase()
  const local = addr.split('@')[0] ?? ''
  const domain = addr.split('@')[1] ?? ''
  const text = `${m.subject} ${m.snippet}`.toLowerCase()
  const bulkSender = /^(newsletter|news|marketing|promo|promotions|offers|deals|digest|hello|info|team|updates?)\b/.test(local) || /(^|\.)(substack\.com|mailchimp|mcsv\.net|sendgrid|mailgun|beehiiv\.com|convertkit|klaviyo|hubspot(email)?\.)/.test(domain)
  if (/\bunsubscribe\b|view (this email )?in (your )?browser|manage (your )?(email )?preferences/.test(text) || bulkSender) return 'newsletter'
  const automatic = /^(no-?reply|do-?not-?reply|donotreply|notifications?|notify|alerts?|mailer-daemon|bounces?|support|billing|receipts?|orders?|shipping|security|accounts?)\b/.test(local)
  if (automatic || /\b(receipt|invoice|order (confirmation|#|number)|your order|has shipped|out for delivery|was delivered|verification code|security alert|new sign-in|password reset|one-time (code|password))\b/.test(text)) return 'fyi'
  return null
}
