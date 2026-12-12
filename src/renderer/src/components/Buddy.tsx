// The personal agent's buddy (shared/buddy.ts), drawn by bot-avatars (MIT, Jakub Antalik; a 2D canvas, no network):
// a little bot with a finish, a face and what it wears. The box keeps the old buddy's proportions (the body about 70% of
// `size`, room above for a hat), so every layout that hung a buddy stays the same; the canvas is the library's 1.5×
// overscan, centred and allowed to spill.
// Still by default (the notch rests at no cost): it only moves while its agent works (`state="working"`) or where it's
// meant to be played with (`live`: the look editor's stage), and never in test windows (`setBuddyStill`).
import { useSyncExternalStore } from 'react'
import { BotAvatar } from 'bot-avatars'
import { lookLabel, wearsOnTop, type BuddyLook } from '@shared/buddy'
import { AgentMark } from './AgentMark'

/** The library's body is ~0.9 of its `size`; ours was ~0.68 of the box. */
const BODY = 0.76

// Per window (set from UIState by main.tsx): test windows never animate a buddy, and which agents are busy right now
// (sending, working, on a call), so a buddy given its `agent` moves by itself wherever it's drawn.
let still = false
let busy = ''
const subs = new Set<() => void>()
const tell = () => {
  for (const s of subs) s()
}
export function setBuddyStill(v: boolean) {
  if (v === still) return
  still = v
  tell()
}
export function setBusyAgents(ids: string[]) {
  const next = ids.sort().join(' ')
  if (next === busy) return
  busy = next
  tell()
}
const subscribe = (cb: () => void) => {
  subs.add(cb)
  return () => {
    subs.delete(cb)
  }
}
const useStill = () => useSyncExternalStore(subscribe, () => still)
const useBusy = (agent?: string) => useSyncExternalStore(subscribe, () => Boolean(agent && busy.split(' ').includes(agent)))

export function Buddy({
  look,
  size,
  agentMark,
  className = '',
  state,
  agent,
  live = false,
}: {
  look: BuddyLook
  size: number
  /** The agent's logo as a small badge (which agent this is). */
  agentMark?: string
  className?: string
  /** working = busy (it moves); sleeping = turned off. Unset = working while `agent` is busy, else default. */
  state?: 'default' | 'working' | 'sleeping'
  /** Whose buddy this is: it works along while that agent does. */
  agent?: string
  /** Animate at rest and answer the pointer (the editor's stage). */
  live?: boolean
}) {
  const quiet = useStill()
  const agentBusy = useBusy(agent)
  state ??= agentBusy ? 'working' : 'default'
  const bot = Math.round(size * BODY)
  const moving = !quiet && (live || state === 'working')
  return (
    <span className={`buddy ${className}`} data-hat={wearsOnTop(look) ? 'on' : 'none'} data-state={state} style={{ width: size, height: size }} role="img" aria-label={lookLabel(look)}>
      <BotAvatar
        className="buddy-bot"
        aria-hidden
        type={look.type}
        color={look.color}
        size={bot}
        face={look.face}
        state={state}
        shading={look.finish}
        hat={look.hat}
        glasses={look.glasses}
        headphones={look.headphones}
        bowTie={look.bowTie}
        accessoryColor={look.accessoryColor === 'auto' ? undefined : look.accessoryColor}
        theme="dark"
        paused={!moving}
        interactive={live && !quiet}
        seed={hashOf(look.type + look.color)}
      />
      {agentMark && size >= 24 && (
        <span className="buddy-badge">
          <AgentMark name={agentMark} size={Math.round(size * 0.34)} />
        </span>
      )}
    </span>
  )
}

/** The same buddy blinks and breathes the same way every time it's drawn. */
function hashOf(s: string): number {
  let h = 7
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h % 1000
}
