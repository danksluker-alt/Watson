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
export const CONTROLLER_APPS: { bundleId: string; name: string; mark: string }[] = [
  { bundleId: 'com.openai.chat', name: 'ChatGPT', mark: 'ChatGPT' },
  { bundleId: 'com.openai.codex', name: 'Codex', mark: 'ChatGPT' },
  { bundleId: 'com.openai.atlas', name: 'ChatGPT Atlas', mark: 'ChatGPT' },
  { bundleId: 'com.anthropic.claudefordesktop', name: 'Claude', mark: 'Claude' },
  { bundleId: 'com.anysphere.sand', name: 'Grok Bot', mark: 'Grok Bot' },
  { bundleId: 'ai.x.grok', name: 'Grok', mark: 'Grok' },
  { bundleId: 'ai.perplexity.comet', name: 'Comet', mark: 'Perplexity' },
  { bundleId: 'ai.perplexity.mac', name: 'Perplexity', mark: 'Perplexity' },
  { bundleId: 'com.google.GeminiMacOS', name: 'Gemini', mark: 'Gemini' },
  { bundleId: 'com.microsoft.copilot-mac', name: 'Copilot', mark: 'Copilot' },
]
export const CONTROLLER_IDS = CONTROLLER_APPS.map((a) => a.bundleId)

/** One on-screen window of an AI app, as the helper reports it (sizes in points). */
export type AgentWindow = { bundleId: string; app?: string; title?: string; layer: number; w: number; h: number; screenW: number; screenH: number }

/** Words in a window's title that mean "I'm driving your computer". */
const CONTROL_TITLE = /\b(skydive|computer use|using your (computer|mac)|taking control|in control|agent mode|controlling)\b/i

/** Whether this window means its app is driving the Mac (see the note at the top). */
export function controls(w: AgentWindow): boolean {
  if (CONTROL_TITLE.test(w.title ?? '')) return true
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
  since: number
}

/** The apps driving the Mac, from the helper's windows. Skydive lives in ChatGPT: a title naming it says Skydive. */
export function appWatchers(windows: AgentWindow[], since: (id: string) => number): Watcher[] {
  const out = new Map<string, Watcher>()
  for (const w of windows) {
    if (!controls(w)) continue
    const known = CONTROLLER_APPS.find((a) => a.bundleId === w.bundleId)
    if (!known) continue
    const id = `app:${w.bundleId}`
    // Skydive is the ChatGPT app's way of driving the Mac: when ChatGPT is in control, it's Skydive.
    const name = w.bundleId === 'com.openai.chat' ? 'Skydive' : known.name
    if (!out.has(id)) out.set(id, { id, name, mark: known.mark, source: 'app', bundleId: w.bundleId, since: since(id) })
  }
  return [...out.values()]
}

/** A coding agent's step that drives the Mac (Claude Code's computer-use tools, Codex's computer use). */
export const MAC_STEP = 'Using your Mac'
export function usesMac(tool: string): boolean {
  return /^(computer(_use)?|screenshot|mcp__computer[-_]?use__.*|mcp__.*__(computer|left_click|type_text|key|screenshot|mouse_move))$/i.test(tool)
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
export function watchLine(list: Watcher[]): string {
  if (!list.length) return ''
  if (list.length > 1) return `${list.length} agents are using your Mac`
  return `${list[0].name} is using your Mac`
}

/** Same people, same order: nothing to publish. */
export const sameWatchers = (a: Watcher[], b: Watcher[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.name === b[i].name)
