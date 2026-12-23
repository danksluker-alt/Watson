// The watch light: which AI agent is using your Mac right now (seeing the screen, clicking, typing), so the notch can
// glow like a camera light and offer one Stop. Pure rules (tests/agentWatch.test.ts); the helper only reports windows.
//
// How an agent shows that it's in control differs per app. What they have in common: while one drives the Mac it draws
// an overlay over the screen (a glow, its own cursors) that floats above normal windows. So an AI app's window that
// floats (CGWindow layer above 0) and covers most of a screen counts, and so does any window of an AI app whose title
// says it (Skydive, "computer use", "taking control"). Coding agents (Claude Code, Codex) count while their log shows a
// computer-use tool, for a minute after its last step. CHECK ON THE REAL MAC: helper `agents.windows` lists every window
// of these apps (layer, size, title) while Skydive / Codex computer use runs, to confirm or tune these rules.

import { privateScreen } from './freeAnswer.ts'

/** Apps that can drive the Mac today. `mark` = the logo AgentMark draws. */
export const CONTROLLER_APPS: { bundleId: string; desk: string; name: string; mark: string }[] = [
  { bundleId: 'com.openai.chat', desk: 'chatgpt', name: 'ChatGPT', mark: 'ChatGPT' },
  { bundleId: 'com.openai.codex', desk: 'chatgpt', name: 'Codex', mark: 'ChatGPT' },
  { bundleId: 'com.openai.atlas', desk: 'chatgpt', name: 'ChatGPT Atlas', mark: 'ChatGPT' },
  { bundleId: 'com.anthropic.claudefordesktop', desk: 'claude-duet', name: 'Claude', mark: 'Claude' },
  { bundleId: 'com.anthropic.aibo.macOS', desk: 'claude-duet', name: 'Claude Duet', mark: 'Claude Duet' },
  { bundleId: 'com.anysphere.sand', desk: 'grok', name: 'Grok Bot', mark: 'Grok Bot' },
  { bundleId: 'ai.x.grok', desk: 'grok', name: 'Grok', mark: 'Grok' },
  { bundleId: 'ai.perplexity.comet', desk: 'perplexity', name: 'Comet', mark: 'Perplexity' },
  { bundleId: 'ai.perplexity.mac', desk: 'perplexity', name: 'Perplexity', mark: 'Perplexity' },
  { bundleId: 'com.google.GeminiMacOS', desk: 'gemini', name: 'Gemini', mark: 'Gemini' },
  { bundleId: 'com.microsoft.copilot-mac', desk: 'copilot', name: 'Copilot', mark: 'Copilot' },
]
export const CONTROLLER_IDS = CONTROLLER_APPS.map((a) => a.bundleId)

/** One on-screen window of an AI app, as the helper reports it (sizes in points). */
export type AgentWindow = {
  bundleId: string
  app?: string
  title?: string
  /** This app shows Skydive's own panel (the helper found it by name); `stop` = that panel offers Stop, so a task runs. */
  skydive?: boolean
  stop?: boolean
  /** The app itself says it's using the Mac now (Claude Duet: its "Stop Computer Use" command can be chosen). */
  control?: boolean
  layer: number
  w: number
  h: number
  screenW: number
  screenH: number
}

/** Words in a window's title that mean "I'm driving your computer", on any window. */
const CONTROL_TITLE = /\b(computer use|using your (computer|mac)|taking control)\b/i
/** Looser words that count only on a floating window (a normal chat can be called "Agent mode setup"). */
const CONTROL_TITLE_FLOATING = /\b(in control|agent mode|controlling)\b/i

/** OpenAI's apps (ChatGPT, whatever id its newer versions carry, and Skydive's own if it gets one). */
export const isOpenAI = (bundleId?: string) => /^com\.openai\./.test(bundleId ?? '')
const isSkydive = (w: AgentWindow) => isOpenAI(w.bundleId) && (w.skydive === true || /\bskydive\b/i.test(w.app ?? '') || (w.layer > 0 && /\bskydive\b/i.test(w.title ?? '')))

/** Whether this window means its app is driving the Mac (see the note at the top). */
export function controls(w: AgentWindow): boolean {
  // Skydive's little panel stays open between tasks (its × only minimizes it): it's in control only while it offers Stop.
  if (isSkydive(w) && w.stop) return true
  if (w.control) return true
  if (CONTROL_TITLE.test(w.title ?? '')) return true
  if (w.layer > 0 && w.layer < 2000 && CONTROL_TITLE_FLOATING.test(w.title ?? '')) return true
  if (w.layer <= 0 || w.layer >= 2000) return false
  const cover = (w.w * w.h) / Math.max(1, w.screenW * w.screenH)
  return cover >= 0.5
}

export type Watcher = {
  /** `app:<bundleId>` or `coding:<session id>`. */
  id: string
  /** What the notch says: "Skydive", "Codex", "Claude Code". */
  name: string
  mark: string
  source: 'app' | 'coding'
  bundleId?: string
  /** Its desk in the AI agents room (an AI app's desk id). */
  desk?: string
  since: number
}

/** The apps driving the Mac, from the helper's windows. Skydive lives in ChatGPT: a title naming it says Skydive. */
export function appWatchers(windows: AgentWindow[], since: (id: string) => number): Watcher[] {
  const out = new Map<string, Watcher>()
  for (const w of windows) {
    if (!controls(w)) continue
    const known = CONTROLLER_APPS.find((a) => a.bundleId === w.bundleId) ?? (isOpenAI(w.bundleId) ? { ...CONTROLLER_APPS[0], bundleId: w.bundleId } : undefined)
    if (!known) continue
    const id = `app:${w.bundleId}`
    // Skydive is the ChatGPT app's way of driving the Mac: when ChatGPT is in control, it's Skydive.
    const name = known.name === 'ChatGPT' || windows.some((x) => x.bundleId === w.bundleId && isSkydive(x)) ? 'Skydive' : known.name
    if (!out.has(id)) out.set(id, { id, name, mark: known.mark, source: 'app', bundleId: w.bundleId, desk: known.desk, since: since(id) })
  }
  return [...out.values()]
}

/** A coding agent's step that drives the Mac (Claude Code's computer-use tools, Codex's computer use). */
export const MAC_STEP = 'Controlling your Mac'
/** Computer-use steps that only look or ask (a screenshot, zoom, listing apps, asking for access): not control. */
const LOOKS_ONLY = /(^|__)(screenshot|app_screenshot|zoom|app_zoom|list_\w+|request_access|request_full_control|release_\w+|read_clipboard|app_list_windows|app_ax_find|switch_display|cursor_position)$/i
const LOOKING_ACTIONS = /^(screenshot|zoom|cursor_position|wait)$/i
const actionOf = (x: unknown) => (x && typeof x === 'object' ? String((x as { action?: unknown }).action ?? (x as { name?: unknown }).name ?? '') : '')
/**
 * A step that really controls your Mac: clicks, typing, keys, drags, opening apps through computer use (Claude's
 * computer-use server, the plain `computer` tool). Never a browser pane of the agent's own (Claude's built-in browser,
 * `mcp__Claude_Browser__*`), never Chrome driven through its extension, never a step that only looks.
 */
export function usesMac(tool: string, input?: unknown): boolean {
  if (LOOKS_ONLY.test(tool)) return false
  if (/^computer(_use)?$/i.test(tool)) return !LOOKING_ACTIONS.test(actionOf(input))
  if (!/^mcp__computer[-_]?use__/i.test(tool)) return false
  // A batch counts when any of its steps acts.
  const steps = input && typeof input === 'object' ? (input as { actions?: unknown }).actions : undefined
  if (/(computer|app)_batch$/i.test(tool) && Array.isArray(steps)) return steps.some((x) => !LOOKING_ACTIONS.test(actionOf(x)) && !LOOKS_ONLY.test(actionOf(x)))
  return true
}

/** A coding agent counts for a minute after its last Mac step, while its turn is still open. */
export const CODING_WATCH_MS = 60_000

/** The front app is private (banking, passwords, messages…) while an agent watches: worth a warning. */
export function privateWhileWatched(front: { bundleId?: string; app?: string; title?: string } | undefined, watching: Watcher[]): string | undefined {
  if (!front || !watching.length) return undefined
  if (watching.some((w) => w.bundleId && w.bundleId === front.bundleId)) return undefined
  return privateScreen(front) ? front.app || 'A private app' : undefined
}

/** The notch's line for what's watching. */
/** Claude Code is Claude to you (it runs in the Claude app). */
const called = (name: string) => (name === 'Claude Code' ? 'Claude' : name)
export function watchLine(list: Watcher[]): string {
  if (!list.length) return ''
  if (list.length > 1) return `${list.length} agents are controlling your Mac`
  return `${called(list[0].name)} is controlling your Mac`
}

/** Same people, same order: nothing to publish. */
export const sameWatchers = (a: Watcher[], b: Watcher[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.name === b[i].name)

/**
 * "Stop Skydive", "stop the agent", "take back control", "stop ChatGPT": said or typed while an agent drives the Mac,
 * which one to stop (null = these words aren't about it). A bare "stop" isn't enough (timers and music use it too),
 * except "stop it" / "stop that" while only one agent is driving.
 */
export function matchStopWatch(text: string, list: readonly Watcher[]): Watcher | null {
  if (!list.length) return null
  const t = text.toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(hey watson |watson |please |ok |okay )+/, '').replace(/( now| please)+$/, '')
  if (/^(take (back )?control|take over|i'?ll take (it )?from here|let me take over)$/.test(t)) return list[0]
  const m = /^(stop|end|cancel|halt|kill|pause) (.+)$/.exec(t)
  if (!m) return null
  const who = m[2].replace(/^(the |that |this )/, '')
  if (/^(it|that|this)$/.test(m[2]) || /^(agent|ai|computer use|controlling( my (mac|computer))?|using my (mac|computer))$/.test(who)) return list.length === 1 || !/^(it|that|this)$/.test(m[2]) ? list[0] : null
  return list.find((w) => who === w.name.toLowerCase() || who === w.mark.toLowerCase() || (isOpenAI(w.bundleId) && who === 'chatgpt')) ?? null
}

/** "Open Skydive", "start Skydive", "turn on Skydive": said on its own (no model call). A task for it isn't this. */
export const matchOpenSkydive = (text: string) => /^(?:(?:hey |ok |okay )?watson[, ]+)?(?:(?:can|could) you )?(?:please )?(?:open|start|launch|turn on|bring up)(?: up)? (?:chat ?gpt(?:'|’)?s? )?sky ?dive(?: please)?[.!?]*$/i.test(text.trim())

/** The app Skydive lives in, among the installed ones: its own, else ChatGPT (never "ChatGPT Classic", which has none). */
export function skydiveApp(apps: { name: string; bundleId: string }[]): string | null {
  const openai = apps.filter((a) => isOpenAI(a.bundleId))
  return (openai.find((a) => /^skydive$/i.test(a.name)) ?? openai.find((a) => /^chatgpt$/i.test(a.name)))?.bundleId ?? null
}
