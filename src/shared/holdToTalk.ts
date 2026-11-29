// Hold to talk: hold the key and talk, let go and it's sent. A quick double tap keeps listening
// hands-free until the next tap. A single short tap (or the key used in a shortcut, like ⌥E) does
// nothing. Pure: the main process feeds it key events and a tick, and does what it returns.

export type HoldKey = 'off' | 'fn' | 'rightOption' | 'rightCommand'

export const HOLD_KEYS: { id: Exclude<HoldKey, 'off'>; label: string }[] = [
  { id: 'fn', label: 'Fn / Globe' },
  { id: 'rightOption', label: 'Right Option' },
  { id: 'rightCommand', label: 'Right Command' },
]

/** Held at least this long, a press is "hold to talk"; shorter is a tap. */
export const HOLD_MS = 280
/** A second tap within this long of the first one is a double tap. */
export const DOUBLE_MS = 420

export type PttState =
  | { kind: 'idle' }
  | { kind: 'holding'; downAt: number }
  | { kind: 'tapped'; upAt: number }
  | { kind: 'handsFree'; pressed: boolean }
  | { kind: 'ending' }

/** start: open the mic. send: stop and send what was heard. cancel: stop quietly. handsFree: keep listening. */
export type PttAction = 'start' | 'send' | 'cancel' | 'handsFree' | null

/** down/up: the key; other: another key pressed while it's held (a shortcut, not talking); tick: time passing; reset: listening ended elsewhere. */
export type PttEvent = { type: 'down' | 'up' | 'other' | 'tick' | 'reset'; at: number }

export const pttIdle = (): PttState => ({ kind: 'idle' })

export function pttStep(s: PttState, e: PttEvent): { state: PttState; action: PttAction } {
  const to = (state: PttState, action: PttAction = null) => ({ state, action })
  if (e.type === 'reset') return to({ kind: 'idle' })
  switch (s.kind) {
    case 'idle':
      return e.type === 'down' ? to({ kind: 'holding', downAt: e.at }, 'start') : to(s)
    case 'holding':
      if (e.type === 'up') return e.at - s.downAt >= HOLD_MS ? to({ kind: 'idle' }, 'send') : to({ kind: 'tapped', upAt: e.at })
      if (e.type === 'other') return to({ kind: 'idle' }, 'cancel')
      return to(s)
    case 'tapped':
      if (e.type === 'down') return e.at - s.upAt <= DOUBLE_MS ? to({ kind: 'handsFree', pressed: true }, 'handsFree') : to({ kind: 'holding', downAt: e.at }, 'start')
      if (e.type === 'tick' && e.at - s.upAt > DOUBLE_MS) return to({ kind: 'idle' }, 'cancel')
      if (e.type === 'other') return to({ kind: 'idle' }, 'cancel')
      return to(s)
    case 'handsFree':
      if (e.type === 'up') return to({ kind: 'handsFree', pressed: false })
      if (e.type === 'down' && !s.pressed) return to({ kind: 'ending' }, 'send')
      return to(s)
    case 'ending':
      return e.type === 'up' ? to({ kind: 'idle' }) : to(s)
  }
}
