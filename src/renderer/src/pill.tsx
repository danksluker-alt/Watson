// What the resting pill shows, and holding it to move it around.
import { useEffect, useRef, useState } from 'react'
import type { DelegationData, Glance, TimerItem, UIState } from '@shared/types'
import { countdown } from './widgets/Timers'

// ---------------- Live status ----------------
//
// At rest the pill is a small circle. It grows into a pill only while something is happening:
// an AI working on a hand-off (and how long it has been at it), a comparison, a running timer,
// an event about to start, or an answer that just came in.

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
/** A recording's running time: 0:07, 12:34, 1:02:05. */
const recClock = (ms: number) => {
  const t = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`
}
const short = (t: string, n = 20) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

export type LiveTone = 'job' | 'timer' | 'event' | 'done' | 'attention' | 'unsent' | 'mode' | 'recording'
export type LiveItem = { key: string; text: string; tone: LiveTone }

const RECENT_MS = 12_000

function jobItems(jobs: DelegationData[], now: number): LiveItem[] {
  const items: LiveItem[] = []
  const groups = new Map<string, DelegationData[]>()
  for (const j of jobs) {
    const k = j.groupId ?? j.jobId
    groups.set(k, [...(groups.get(k) ?? []), j])
  }
  for (const [key, g] of groups) {
    const active = g.filter((j) => !['done', 'failed'].includes(j.status))
    const recent = g.every((j) => ['done', 'failed'].includes(j.status)) && g.some((j) => j.endedAt && now - j.endedAt < RECENT_MS)
    const names = g.map((j) => j.agent).join(' + ')
    const since = elapsed(now - Math.min(...g.map((j) => j.startedAt ?? now)))
    if (g.length > 1) {
      if (active.some((j) => j.status === 'confirming')) items.push({ key, text: `${names} · needs your OK`, tone: 'attention' })
      else if (active.length) {
        const inCount = g.filter((j) => j.status === 'reading' || j.status === 'done').length
        items.push({ key, text: inCount === g.length ? `Comparing ${names}` : `${names} · ${inCount} of ${g.length} in · ${since}`, tone: 'job' })
      } else if (recent) items.push({ key, text: `${names} compared`, tone: 'done' })
      continue
    }
    const j = g[0]
    if (j.status === 'confirming') items.push({ key, text: `${j.agent} · needs your OK`, tone: 'attention' })
    else if (j.status === 'choosing') items.push({ key, text: `${j.agent} · pick a chat`, tone: 'attention' })
    else if (j.status === 'sending') items.push({ key, text: `Typing into ${j.agent}`, tone: 'job' })
    // Picked up again after the Mac slept or Watson restarted: still waiting, nothing was sent twice.
    else if (j.status === 'waiting' && j.resumed && !j.reply) items.push({ key, text: `Waiting for ${j.agent}…`, tone: 'job' })
    else if (j.status === 'waiting') items.push({ key, text: `${j.agent} is ${j.reply ? 'writing' : 'thinking'} · ${since}`, tone: 'job' })
    else if (j.status === 'reading') items.push({ key, text: `Reading ${j.agent}’s answer`, tone: 'job' })
    // Called off before anything was typed (declined, or no chat picked): nothing to report.
    else if (recent && !/^(Cancelled|Not sent)/.test(j.error ?? '')) items.push({ key, text: j.status === 'done' ? `${j.agent} answered` : `${j.agent} didn’t answer`, tone: j.status === 'done' ? 'done' : 'attention' })
  }
  return items
}

function timerItems(timers: TimerItem[], now: number): LiveItem[] {
  return timers
    .filter((t) => t.endsAt > now && (t.kind === 'timer' || t.endsAt - now < 30 * 60_000))
    .slice(0, 2)
    .map((t) => ({
      key: t.id,
      text: t.kind === 'timer' ? `${t.label ? short(t.label, 14) : 'Timer'} · ${countdown(t.endsAt - now)}` : `${t.label ? short(t.label, 14) : 'Alarm'} at ${clock(t.endsAt)}`,
      tone: 'timer' as const,
    }))
}

function eventItem(e: NonNullable<Glance['nextEvent']>, now: number): LiveItem | null {
  const min = Math.round((e.start - now) / 60_000)
  if (min > 10 || now - e.start > 5 * 60_000 || e.end < now) return null
  return { key: `event-${e.start}-${e.title}`, text: `${short(e.title, 22)} · ${min < 1 ? 'now' : `in ${min}m`}`, tone: 'event' }
}

/** Notes you can hide from the pill: anything except an AI waiting on you (that one stays until answered). */
export const canDismiss = (i: LiveItem | null) => Boolean(i && i.tone !== 'attention' && i.tone !== 'recording')

/** What the pill should say right now, or null to rest as a circle. Several things take turns.
 *  `dismiss` hides the shown note until it changes (a new event, a new answer, new words). */
export function useLive(s: UIState | null): { item: LiveItem | null; dismiss: () => void } {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [now, setNow] = useState(() => Date.now())
  const [turn, setTurn] = useState(0)
  const busy = Boolean(s && (s.recording || s.jobs.some((j) => !['done', 'failed'].includes(j.status) || (j.endedAt && Date.now() - j.endedAt < RECENT_MS)) || s.timers.length || (s.mode && Date.now() - s.mode.startedAt < 7000)))
  // Idle with nothing to count down: no ticking at all (an idle Watson does no work).
  const tick = busy ? 1000 : s?.glance.nextEvent ? 15_000 : 0
  useEffect(() => {
    if (!tick) return
    setNow(Date.now()) // after a quiet spell, start from the real time
    const t = setInterval(() => setNow(Date.now()), tick)
    return () => clearInterval(t)
  }, [tick])
  const items = (s ? liveItems(s, now) : []).filter((i) => !hidden.has(i.key))
  const attention = items.find((i) => i.tone === 'attention')
  // Several things take turns every 4 s; one (or one that needs the user) stays put.
  const rotate = items.length > 1 && !attention && !items.some((i) => i.tone === 'recording')
  useEffect(() => {
    if (!rotate) return
    const r = setInterval(() => setTurn((n) => n + 1), 4000)
    return () => clearInterval(r)
  }, [rotate])
  const recording = items.find((i) => i.tone === 'recording')
  const item = items.length ? (attention ?? recording ?? items[turn % items.length]) : null
  const dismiss = () => {
    if (item && canDismiss(item)) setHidden((h) => new Set([...h].slice(-40).concat(item.key)))
  }
  return { item, dismiss }
}

function liveItems(s: UIState, now: number): LiveItem[] {
  const draft = s.parked && !s.parked.quiet && !s.draft ? [{ key: `draft-${s.parked.text.length}`, text: short(s.parked.text.trim(), 26), tone: 'unsent' as const }] : []
  // A mode just switched on says so for a moment (after that the orb's shape and colour show it).
  const mode = s.mode && now - s.mode.startedAt < 6000 ? [{ key: `mode-${s.mode.id}`, text: s.mode.name, tone: 'mode' as const }] : []
  // Your AIs waiting on you come first: the attention tone, with how many are waiting.
  const waiting = (s.asks ?? []).filter((a) => a.state === 'open')
  const ask = waiting.length
    ? [{ key: `ask-${waiting[waiting.length - 1].id}`, text: waiting.length > 1 ? `${waiting.length} AIs are waiting on you` : `${waiting[0].agent} · ${waiting[0].kind === 'approval' ? 'needs approval' : waiting[0].kind === 'file' ? 'needs a file' : 'has a question'}`, tone: 'attention' as const }]
    : []
  // Things waiting for the conversation to be over (a routine, an answer): a click says them.
  // An AI that answered while you were busy says who, and that a tap reads it.
  const queued = s.queued
    ? [{ key: `queued-${s.queued}-${s.queuedFrom ?? ''}`, text: s.queued === 1 && s.queuedFrom ? `${s.queuedFrom} answered · tap to hear` : s.queued > 1 ? `${s.queued} things to tell you` : 'Something to tell you', tone: 'job' as const }]
    : []
  // Recording a lecture or a call: always shown (with its time), never rotated away or hidden.
  const r = s.recording
  const rec = r ? [{ key: 'recording', text: r.state === 'starting' ? 'Starting to record…' : r.state === 'downloading' ? 'Getting the speech model…' : r.state === 'stopping' ? 'Finishing…' : `${short(r.title, 20)} · ${recClock(now - r.startedAt)}`, tone: 'recording' as const }] : []
  return [
    ...rec,
    ...ask,
    ...mode,
    ...draft,
    ...queued,
    ...jobItems(s.jobs, now),
    ...timerItems(s.timers, now),
    ...(s.glance.nextEvent ? [eventItem(s.glance.nextEvent, now)].filter((x): x is LiveItem => Boolean(x)) : []),
  ]
}

/** Pill width for a label: roughly the text's width plus the orb and padding. */
// Orb (22) + gap (8) + text + even side padding (14 each), so the pair sits centred with equal margins.
export const pillWidth = (text: string) => Math.round(Math.max(112, Math.min(340, 58 + text.length * 7.6)))

// ---------------- Hold to move ----------------

const HOLD_MS = 420

/**
 * Press: a short press is a click (talk). Holding ~0.4 s lifts the pill so it can be dragged;
 * the main process moves the window with the pointer and saves the spot on release.
 */
export function useHoldToMove(onClick: () => void, active: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [holding, setHolding] = useState(false)
  const held = useRef(false)
  const pressed = useRef(false)
  const windowUp = useRef<(() => void) | null>(null)

  const finish = (click: boolean) => {
    if (!pressed.current) return
    pressed.current = false
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (windowUp.current) window.removeEventListener('pointerup', windowUp.current)
    windowUp.current = null
    if (held.current) {
      window.watson.pillDrag('end')
      setHolding(false)
    } else if (click) onClick()
    held.current = false
  }
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    held.current = false
    pressed.current = true
    // The release can land somewhere else if the pill changes under the pointer (an answer
    // opening the panel mid-click): still end the hold, but don't count it as a click.
    windowUp.current = () => cancelRef.current()
    window.addEventListener('pointerup', windowUp.current)
    timer.current = setTimeout(() => {
      if (!pressed.current) return
      held.current = true
      setHolding(true)
      window.watson.setArranging(true)
      window.watson.pillDrag('start')
    }, HOLD_MS)
  }
  const up = (e: React.PointerEvent) => {
    ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
    finish(true)
  }
  const cancel = () => finish(false)

  // The pill turned into something else (the panel opened): drop any hold in progress.
  const cancelRef = useRef(cancel)
  cancelRef.current = cancel
  useEffect(() => {
    if (!active) cancelRef.current()
  }, [active])
  useEffect(() => () => cancelRef.current(), [])

  return { holding, handlers: { onPointerDown: down, onPointerUp: up, onPointerCancel: cancel } }
}
