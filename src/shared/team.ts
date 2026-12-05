// Your AI team on the AI agents page: which AIs show there and which ones Watson may hand work to. Pure rules (the
// dashboard's Team sheet and main share them). "Watson uses it" is the agent's `enabled`; "Show here" is the room's
// `hiddenDesks` list. A mode (Claude Duet) comes with its app: it's used when the app is, but can be hidden on its own.
import { chooseAssistant, withModes } from './aiApps.ts'
import type { AgentTarget } from './types.ts'

/** Poses that mean the AI is busy for you or waits on you: its desk shows even when hidden. */
const BUSY = new Set(['grab', 'thinking', 'typing', 'handing', 'waitingOnYou', 'asking'])

export type TeamRow = {
  id: string
  name: string
  kind: 'app' | 'web'
  /** Watson may hand work to it. */
  enabled: boolean
  /** Its desk shows on the AI agents page. */
  shown: boolean
  /** A mode of another agent's app (its switch follows that app). */
  modeOf?: string
}

/** Every AI Watson knows, used ones first (in your order), then the rest; modes right after their app. */
export function teamRows(agents: AgentTarget[], hidden: readonly string[]): TeamRow[] {
  const hide = new Set(hidden)
  const row = (a: AgentTarget): TeamRow => ({ id: a.id, name: a.name, kind: a.kind, enabled: a.enabled, shown: !hide.has(a.id), ...(a.modeOf ? { modeOf: a.modeOf } : {}) })
  const modes = withModes(agents).filter((a) => a.modeOf)
  const out: TeamRow[] = []
  for (const a of [...agents.filter((x) => x.enabled), ...agents.filter((x) => !x.enabled)]) {
    out.push(row(a))
    for (const m of modes.filter((x) => x.modeOf === a.id)) out.push(row(m))
  }
  return out
}

/**
 * Lets Watson use an AI or not. Turning one on picks its Mac app when installed, else its website (as Settings does);
 * the default AI moves to another one in use when it's turned off. Modes can't be switched on their own.
 */
export function setUsed(agents: AgentTarget[], defaultAgent: string, id: string, on: boolean, installed: string[] | null): { agents: AgentTarget[]; defaultAgent: string } {
  const next = agents.map((a) => (a.id !== id ? a : on ? chooseAssistant(a, installed) : { ...a, enabled: false }))
  const used = next.filter((a) => a.enabled)
  const def = used.some((a) => a.id === defaultAgent) ? defaultAgent : (used[0]?.id ?? defaultAgent)
  return { agents: next, defaultAgent: def }
}

/** Shows or hides a desk on the page (Watson can still use a hidden one). */
export function setShown(hidden: readonly string[], id: string, shown: boolean): string[] {
  const rest = hidden.filter((h) => h !== id)
  return shown ? rest : [...rest, id]
}

/**
 * The desks the room draws: hidden ones step out unless they need you or are at work right now (never lose sight of
 * something waiting on you).
 */
export function visibleDesks<D extends { id: string; pose: string }>(desks: D[], hidden: readonly string[]): D[] {
  const hide = new Set(hidden)
  return desks.filter((d) => !hide.has(d.id) || BUSY.has(d.pose))
}
