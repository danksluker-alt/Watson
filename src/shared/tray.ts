// The menu bar icon and its popover: which icon to show, the status line, the suggestion chips
// and how shortcuts are written. Pure functions so they can be tested without Electron.
import type { Phase } from './types'

/** What the popover needs that isn't in UIState (settings, mostly). Sent on `tray:info`. */
export type TrayInfo = {
  muted: boolean
  hidden: boolean
  /** Shortcuts as Electron accelerators, e.g. "Alt+Space". */
  dictateKey: string
  liveKey: string
  /** Bumped each time the popover is shown, so it can replay its entrance and refocus. */
  shown: number
}

export type TrayAction = 'dictate' | 'live' | 'dashboard' | 'mute' | 'hide' | 'record' | 'draft' | 'settings' | 'quit' | 'close'

export type TrayIconState = 'idle' | 'listening' | 'muted' | 'hidden'

/** Listening wins (you should see the mic is on), then muted, then hidden. */
export function trayIconState(o: { phase: Phase; muted: boolean; hidden: boolean }): TrayIconState {
  if (o.phase === 'listening') return 'listening'
  if (o.muted) return 'muted'
  if (o.hidden) return 'hidden'
  return 'idle'
}

/** The file name (without @2x / .png) for an icon state: "Template" makes macOS tint it. */
export const trayIconFile = (s: TrayIconState) => (s === 'idle' ? 'trayTemplate' : `tray-${s}Template`)

/**
 * The line under "Watson": what it's doing, else what's coming up (the pill's live item: a
 * hand-off, a timer, an event within 10 minutes), else muted / hidden, else Ready.
 */
export function trayStatus(o: { phase: Phase; muted: boolean; hidden: boolean; live?: string | null; helperReady?: boolean }): string {
  if (o.phase === 'listening') return 'Listening…'
  if (o.phase === 'thinking') return 'Thinking…'
  if (o.phase === 'speaking') return o.muted ? 'Answering' : 'Speaking…'
  if (o.live) return o.live
  const flags = [o.muted && 'Muted', o.hidden && 'Hidden'].filter(Boolean)
  if (flags.length) return flags.join(' · ')
  if (o.helperReady === false) return 'Starting…'
  return 'Ready'
}

export type TrayChip = { key: string; label: string; ask?: string; action?: TrayAction }

/** Two or three light suggestions: the unsent words first, then the next event, then the weather. */
export function trayChips(o: { parked?: string | null; nextEvent?: { title: string; start: number } | null; now: number }): TrayChip[] {
  const chips: TrayChip[] = []
  const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)
  if (o.parked?.trim()) chips.push({ key: 'draft', label: `“${short(o.parked.trim(), 22)}”`, action: 'draft' })
  const e = o.nextEvent
  if (e && e.start > o.now - 5 * 60_000 && e.start - o.now < 12 * 3600_000) chips.push({ key: 'event', label: short(e.title, 20), ask: `Tell me about my next event, ${e.title}.` })
  else chips.push({ key: 'today', label: 'My day', ask: 'What’s on my calendar today?' })
  chips.push({ key: 'weather', label: 'Weather', ask: 'What’s the weather?' })
  return chips.slice(0, 3)
}

const KEY_GLYPHS: Record<string, string> = {
  command: '⌘', cmd: '⌘', commandorcontrol: '⌘', cmdorctrl: '⌘', super: '⌘', meta: '⌘',
  control: '⌃', ctrl: '⌃', alt: '⌥', option: '⌥', altgr: '⌥', shift: '⇧',
  space: 'Space', return: '↩', enter: '↩', escape: '⎋', esc: '⎋', tab: '⇥', backspace: '⌫', delete: '⌦',
  up: '↑', down: '↓', left: '←', right: '→', plus: '+',
}
// macOS writes modifiers in this order.
const ORDER = ['⌃', '⌥', '⇧', '⌘']

/** "Alt+Shift+Space" → "⌥⇧Space", "Command+," → "⌘,". Empty for no shortcut. */
export function prettyAccel(accel: string | undefined | null): string {
  if (!accel) return ''
  const parts = accel.split('+').map((p, i, all) => (p === '' && i === all.length - 1 ? '+' : p)).filter(Boolean)
  const mods: string[] = []
  let key = ''
  for (const p of parts) {
    const g = KEY_GLYPHS[p.toLowerCase()] ?? (p.length === 1 ? p.toUpperCase() : p)
    if (ORDER.includes(g)) mods.push(g)
    else key = g
  }
  mods.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  return mods.join('') + key
}
