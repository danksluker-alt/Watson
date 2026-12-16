// AI assistants Watson knows: one entry per assistant (its Mac app if installed, else its chat
// website), plus other AI apps it recognizes on a Mac so they can be added with one click.
// Shared by the main process (settings, setup) and Settings.
import type { AgentTarget } from './types'

/** An assistant people use, reachable through its Mac app or its chat website. */
export type Assistant = {
  /** The agent id ("claude"); older ids like "claude-web" fold into it. */
  id: string
  /** What people say: "ask Copilot". */
  name: string
  /** Shown in setup and Settings when it differs from the name. */
  label?: string
  url: string
  /** Its Mac apps (any of them counts as installed). */
  bundleIds: string[]
  chatMenu?: string[]
  /** Places inside its Mac app that work like their own agent (Claude Duet, Claude's agent mode). */
  modes?: AssistantMode[]
}

/** A mode of an assistant's Mac app that the user can name as an agent of its own. */
export type AssistantMode = { id: string; name: string; view?: string; place: string; aliases: string[]; about: string }

export const ASSISTANTS: Assistant[] = [
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', bundleIds: ['com.openai.chat'] },
  // Claude's app also has a Code view where ⌘N starts a coding session: switch to chat first.
  // Claude Duet (a preview in the Claude app): its agent mode, opened from the sidebar of the app's
  // "Claude" view (checked on Claude 7.37095: an entry "Claude Duet, Preview"; its box says "Message
  // Claude Duet"). Speech recognition hears it as "Claude Do It" or "Claude duet".
  {
    id: 'claude',
    name: 'Claude',
    url: 'https://claude.ai/new',
    bundleIds: ['com.anthropic.claudefordesktop'],
    chatMenu: ['Go', 'Claude'],
    modes: [{ id: 'claude-duet', name: 'Claude Duet', view: 'Claude', place: 'Claude Duet', aliases: ['Claude Do It', 'Claude Duet', 'Claude to it', 'Claude do it', 'Duet', 'Do It', 'Claude agent', 'Claude agent mode', 'agent mode'], about: "Claude's agent mode in the Claude app: it works on its own (browsing, filling forms, applying)" }],
  },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', bundleIds: ['com.google.GeminiMacOS'] },
  // com.anysphere.sand is the "Grok Bot" desktop app.
  { id: 'grok', name: 'Grok', url: 'https://grok.com/', bundleIds: ['ai.x.grok', 'com.anysphere.sand'] },
  { id: 'perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai/', bundleIds: ['ai.perplexity.mac', 'ai.perplexity.app'] },
  { id: 'copilot', name: 'Copilot', label: 'Microsoft Copilot', url: 'https://copilot.microsoft.com/', bundleIds: ['com.microsoft.copilot-mac', 'com.microsoft.Copilot'] },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/', bundleIds: ['com.deepseek.chat'] },
  { id: 'meta-ai', name: 'Meta AI', url: 'https://www.meta.ai/', bundleIds: [] },
  { id: 'le-chat', name: 'Le Chat', url: 'https://chat.mistral.ai/chat', bundleIds: ['ai.mistral.lechat'] },
]

export const ASSISTANT_BUNDLE_IDS = ASSISTANTS.flatMap((a) => a.bundleIds)

export type KnownApp = { name: string; chatMenu?: string[] }

/** Bundle id → the name people say ("ask Grok") and how to reach a plain chat. */
export const KNOWN_AI_APPS: Record<string, KnownApp> = {
  ...Object.fromEntries(ASSISTANTS.flatMap((a) => a.bundleIds.map((b) => [b, { name: a.name, chatMenu: a.chatMenu }]))),
  'com.openai.codex': { name: 'Codex' },
  'com.todesktop.230313mzl4w4u92': { name: 'Cursor' },
}

/** Names that suggest an AI app we don't know by bundle id yet. */
const AI_NAME = /\b(chatgpt|claude|grok|gemini|perplexity|copilot|codex|cursor|deepseek|mistral|le chat|poe|msty|lm studio|ollama|chatbot|ai chat)\b/i

export type InstalledApp = { name: string; bundleId: string }

export function isAiApp(app: InstalledApp): boolean {
  return Boolean(KNOWN_AI_APPS[app.bundleId]) || AI_NAME.test(app.name)
}

/** "Grok Bot" → "Grok": the name the user will say. */
export function agentName(app: InstalledApp): string {
  return KNOWN_AI_APPS[app.bundleId]?.name ?? app.name.replace(/\s+(bot|app|desktop|for mac)$/i, '')
}

const hostOf = (u?: string) => {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}

/** The assistant an agent belongs to: by id (also "claude-web", "grok-app"), app, or website. */
export function assistantOf(a: Pick<AgentTarget, 'id' | 'kind' | 'bundleId' | 'url'>): Assistant | undefined {
  return ASSISTANTS.find(
    (x) =>
      a.id === x.id ||
      a.id === `${x.id}-web` ||
      a.id === `${x.id}-app` ||
      (a.kind === 'app' && Boolean(a.bundleId) && x.bundleIds.includes(a.bundleId!)) ||
      (a.kind === 'web' && Boolean(a.url) && hostOf(a.url) === hostOf(x.url)),
  )
}

/** A new, switched-off agent for an assistant: its app when it is installed, else its website. */
export function assistantAgent(x: Assistant, installed: string[] = [], enabled = false): AgentTarget {
  const bundleId = x.bundleIds.find((b) => installed.includes(b))
  return bundleId
    ? { id: x.id, name: x.name, kind: 'app', bundleId, url: x.url, chatMenu: x.chatMenu, enabled }
    : { id: x.id, name: x.name, kind: 'web', url: x.url, enabled }
}

/**
 * Picking an assistant (setup or Settings): its Mac app if one is installed, otherwise its chat website.
 * `installed` is null when that couldn't be checked: the agent is then only switched on, as are
 * agents that aren't one of the known assistants.
 */
export function chooseAssistant(a: AgentTarget, installed: string[] | null): AgentTarget {
  const x = assistantOf(a)
  if (!x || !installed) return { ...a, enabled: true }
  const bundleId = x.bundleIds.find((b) => installed.includes(b))
  if (bundleId) return { ...a, kind: 'app', bundleId, url: x.url, chatMenu: x.chatMenu, enabled: true }
  return { ...a, kind: 'web', url: x.url, bundleId: undefined, chatMenu: undefined, enabled: true }
}

/**
 * Agents that point at an assistant's Mac app that isn't on this Mac (deleted, or set up on another Mac) go to its
 * other installed app, else its website, so a hand-off never fails on "Couldn't open ChatGPT". Websites the user chose
 * stay websites. Returns null when nothing changes. `installed` null = couldn't be checked: nothing changes.
 */
export function reconcileInstalled(agents: AgentTarget[], installed: string[] | null): AgentTarget[] | null {
  if (!installed) return null
  let changed = false
  const out = agents.map((a) => {
    const x = assistantOf(a)
    if (!x || a.account || a.kind !== 'app' || (a.bundleId && installed.includes(a.bundleId))) return a
    changed = true
    return { ...chooseAssistant(a, installed), enabled: a.enabled }
  })
  return changed ? out : null
}

/**
 * One agent per assistant. Older settings had both "Claude" (app) and "Claude (web)": they fold into
 * one, keeping the one that was switched on (the app when both or neither were), and on if either was.
 * Other agents (Codex, a website the user added) stay as they are. Every assistant gets a row.
 */
export function foldAgents(agents: AgentTarget[], defaultAgent: string): { agents: AgentTarget[]; defaultAgent: string } {
  const out: AgentTarget[] = []
  let def = defaultAgent
  for (const x of ASSISTANTS) {
    // A second account ("ChatGPT (work)") is its own agent, never merged into the main one.
    const group = agents.filter((a) => assistantOf(a) === x && !a.account)
    if (!group.length) {
      out.push(assistantAgent(x))
      continue
    }
    const on = group.filter((a) => a.enabled)
    const pick = on.length === 1 ? on[0] : (group.find((a) => a.kind === 'app') ?? group[0])
    const merged: AgentTarget = { ...pick, id: x.id, name: x.name, enabled: on.length > 0 }
    if (merged.kind === 'web') merged.url = pick.url || x.url
    else merged.chatMenu = pick.chatMenu ?? x.chatMenu
    out.push(merged)
    if (group.some((a) => a.id === defaultAgent)) def = x.id
  }
  for (const a of agents) if (!assistantOf(a) || a.account) out.push(a)
  return { agents: out, defaultAgent: def }
}

/**
 * Adds an app as an agent. One of the known assistants' apps becomes that assistant's way in (switched
 * on). Any other app gets its own agent; if a website agent already has its name, the app takes the
 * name and the website is turned off, so "ask X" goes to the app.
 */
export function addAppAgent(agents: AgentTarget[], app: InstalledApp): AgentTarget[] {
  if (agents.some((a) => a.kind === 'app' && a.bundleId === app.bundleId && a.enabled)) return agents
  const x = ASSISTANTS.find((a) => a.bundleIds.includes(app.bundleId))
  if (x) {
    const existing = agents.find((a) => assistantOf(a) === x)
    const next: AgentTarget = { ...(existing ?? assistantAgent(x)), id: x.id, name: x.name, kind: 'app', bundleId: app.bundleId, url: x.url, chatMenu: x.chatMenu, enabled: true }
    return existing ? agents.map((a) => (a === existing ? next : a)) : [...agents, next]
  }
  if (agents.some((a) => a.bundleId === app.bundleId)) return agents
  const name = agentName(app)
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'app'
  const clash = agents.find((a) => a.id === base || a.name.toLowerCase() === name.toLowerCase())
  const rest = agents.map((a) => (a === clash && a.kind === 'web' ? { ...a, id: a.id === base ? `${base}-web` : a.id, name: `${a.name} (web)`, enabled: false } : a))
  const id = rest.some((a) => a.id === base) ? `${base}-app` : base
  return [...rest, { id, name, kind: 'app', bundleId: app.bundleId, chatMenu: KNOWN_AI_APPS[app.bundleId]?.chatMenu, enabled: true }]
}

/** The modes of an agent's app (Claude Duet for the Claude app), if it is a Mac app agent. */
export function modesOf(a: AgentTarget): AssistantMode[] {
  return a.kind === 'app' && !a.mode ? (assistantOf(a)?.modes ?? []) : []
}

/**
 * The agents Watson can hand to: the enabled ones, plus a mode of an enabled app (Claude Duet when the
 * Claude app is on) as an agent of its own. Modes are never stored in settings.
 */
export function withModes(agents: AgentTarget[]): AgentTarget[] {
  const on = agents.filter((a) => a.enabled)
  const out = [...on]
  for (const a of on) {
    for (const m of modesOf(a)) {
      if (out.some((x) => x.id === m.id)) continue
      // A Mac app of its own for this mode (a Claude Duet app): hand-offs go there, a window of its own, no place to open.
      const own = m.id === 'claude-duet' ? duetApp : null
      out.push(own ? { id: m.id, name: m.name, kind: 'app', bundleId: own, enabled: true, aliases: m.aliases, modeOf: a.id } : { id: m.id, name: m.name, kind: 'app', bundleId: a.bundleId, enabled: true, mode: { view: m.view, place: m.place }, aliases: m.aliases, modeOf: a.id })
    }
  }
  // The Duet app on its own (Claude's app turned off): still an agent.
  if (duetApp && !out.some((x) => x.id === 'claude-duet')) {
    const m = ASSISTANTS.find((x) => x.id === 'claude')?.modes?.find((x) => x.id === 'claude-duet')
    out.push({ id: 'claude-duet', name: 'Claude Duet', kind: 'app', bundleId: duetApp, enabled: true, aliases: m?.aliases, modeOf: 'claude' })
  }
  return out
}

/** The bundle id of a Claude Duet Mac app, when one is installed (set at start and every 30 min). */
let duetApp: string | null = null
export const setDuetApp = (bundleId: string | null) => {
  duetApp = bundleId
}
export const duetAppNow = () => duetApp

/** A Mac app for Claude Duet among the installed ones: named with "Duet", never the Claude app itself. */
export function findDuetApp(apps: { name: string; bundleId: string }[]): string | null {
  const hit = apps.find((a) => /\bduet\b/i.test(a.name) && a.bundleId !== 'com.anthropic.claudefordesktop' && /claude|anthropic/i.test(`${a.name} ${a.bundleId}`))
  return hit?.bundleId ?? null
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** An agent by id, name or another name people say ("Claude Do It" → Claude Duet). */
/**
 * "My work ChatGPT is train.missionary.org": a second account of an AI website as its own agent ("ChatGPT (work)",
 * id chatgpt-work), or that agent updated. Null when the AI isn't one with a website.
 */
export function accountAgent(agents: AgentTarget[], ai: string, label: string, account: string): { agents: AgentTarget[]; agent: AgentTarget } | null {
  const base = matchAgent(agents.filter((a) => !a.account), ai)
  const x = base ? assistantOf(base) : ASSISTANTS.find((a) => plain(a.name) === plain(ai))
  if (!x) return null
  const tag = plain(label).replace(/\s+account$/, '').trim() || 'work'
  const id = `${x.id}-${tag.replace(/[^a-z0-9]+/g, '-')}`
  const acct = account.trim().toLowerCase().replace(/^@/, '')
  const agent: AgentTarget = {
    id,
    name: `${x.name} (${tag})`,
    kind: 'web',
    url: x.url,
    enabled: true,
    account: acct,
    aliases: [`${tag} ${x.name}`, `my ${tag} ${x.name}`, `${x.name} ${tag}`, `${x.name} ${tag} account`, `${x.name} for ${tag}`],
  }
  const i = agents.findIndex((a) => a.id === id)
  const next = i >= 0 ? agents.map((a, k) => (k === i ? { ...a, ...agent } : a)) : [...agents, agent]
  return { agents: next, agent }
}

/** The agent with an account that words point to ("train.missionary.org", "my work email"), if any. */
export function agentForAccount(agents: AgentTarget[], text: string): AgentTarget | undefined {
  const t = text.toLowerCase()
  return agents.find((a) => a.enabled && a.account && (t.includes(a.account) || t.includes(a.account.split('@').pop()!) || (a.aliases ?? []).some((x) => t.includes(plain(x)))))
}

export function matchAgent(agents: AgentTarget[], idOrName: string): AgentTarget | undefined {
  const q = plain(idOrName)
  if (!q) return undefined
  return (
    agents.find((a) => a.id === idOrName.trim().toLowerCase()) ??
    agents.find((a) => plain(a.name) === q) ??
    agents.find((a) => (a.aliases ?? []).some((x) => plain(x) === q)) ??
    agents.find((a) => plain(a.name).startsWith(q))
  )
}
