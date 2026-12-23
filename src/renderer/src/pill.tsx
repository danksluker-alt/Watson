// What the resting pill shows, and holding it to move it around.
import { codingNote, isSettled, jobNote, talkNote, unreadNote } from '@shared/settle'
import { notchWidths } from '@shared/notchSize'
import { accessoryLine } from '@shared/accessory'
import { readable } from '@shared/linkText'
import { chatLine } from '@shared/workChat'
import { replyGist } from '@shared/partner'
import { watchLine } from '@shared/agentWatch'
import { pickLive, takesTurns, type Tone } from '@shared/livePriority'
import { useEffect, useRef, useState } from 'react'
import type { DelegationData, Glance, TimerItem, UIState } from '@shared/types'
import { countdown } from './widgets/Timers'
import { blockWaits } from '@shared/waiting'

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

export type LiveTone = Tone
/** sub: a softer second part (the AI's latest line); agents: logos shown before the words; ask: an AI's
 *  approval answered right in the pill (its own button labels). */
export type LiveItem = { key: string; text: string; /** What it's about, for notes that go away by themselves (shared/settle.ts). */ settle?: string[]; tone: LiveTone; sub?: string; agents?: string[]; ask?: { id: string; hash: string; allow: string; deny: string }; icon?: 'copy' | 'screenshot' | 'charging' | 'note' | 'delight' | 'headphones'; progress?: number; peek?: string; quiet?: boolean; music?: { app: 'spotify' | 'music'; playing: boolean; title?: string }; /** Headphones' battery (0–100), drawn as bars. */ battery?: number; /** The minimized panel: what Watson is doing meanwhile. */ min?: 'speaking' | 'busy' | 'ready'; /** A personal agent's messages you haven't opened (a badge on its logo). */ unread?: number; /** The watch light's Stop (■): which agent, or all. */ stop?: string | true; /** Someone is working on it: three dots step after the words. */ busy?: boolean }

/** The newest line of what an AI is writing, plain and short. */
function latestLine(reply?: string): string | undefined {
  const line = (reply ?? '')
    .split('\n')
    .map((l) => l.replace(/[*_`#>]+/g, '').replace(/^\s*[-•\d.)]+\s+/, '').trim())
    .filter((l) => l.length > 2 && !/^(copy|retry|stop)$/i.test(l))
    .at(-1)
  if (!line) return undefined
  return line.length > 40 ? `…${line.slice(-39)}` : line
}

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
        items.push({ key, text: inCount === g.length ? `Comparing ${names}` : inCount === 0 ? `Asking ${names} · ${since}` : `${inCount} of ${g.length} answered · ${since}`, tone: 'job', settle: g.filter((x) => !['done', 'failed'].includes(x.status)).map((x) => jobNote(x.jobId)), agents: g.map((x) => x.agent), peek: inCount && inCount < g.length ? `${inCount}/${g.length}` : since })
      } else if (recent) items.push({ key, text: `${names} compared`, tone: 'done' })
      continue
    }
    const j = g[0]
    if (j.status === 'confirming') items.push({ key, text: `${j.agent} · needs your OK`, tone: 'attention' })
    else if (j.status === 'choosing') items.push({ key, text: `${j.agent} · pick a chat`, tone: 'attention' })
    // In the background nothing is typed: it's asked, and the time counts.
    else if (j.status === 'sending' && j.via) items.push({ key, text: `Asking ${j.agent} · ${since}`, tone: 'job', settle: [jobNote(j.jobId)], agents: [j.agent], peek: since })
    else if (j.status === 'sending') items.push({ key, text: `Typing into ${j.agent}`, tone: 'job', settle: [jobNote(j.jobId)], agents: [j.agent] })
    // Picked up again after the Mac slept or Watson restarted: still waiting, nothing was sent twice.
    else if (j.status === 'waiting' && j.resumed && !j.reply) items.push({ key, text: `Waiting for ${j.agent}…`, tone: 'job', settle: [jobNote(j.jobId)] })
    else if (j.status === 'waiting') items.push({ key, text: `${j.agent} · ${since}`, tone: 'job', settle: [jobNote(j.jobId)], agents: [j.agent], sub: latestLine(j.reply) ?? (j.reply ? 'writing' : 'thinking'), peek: since })
    else if (j.status === 'reading') items.push({ key, text: `Reading ${j.agent}’s answer`, tone: 'job', settle: [jobNote(j.jobId)], agents: [j.agent] })
    // Called off before anything was typed (declined, or no chat picked): nothing to report.
    else if (recent && !/^(Cancelled|Not sent)/.test(j.error ?? '')) items.push({ key, text: j.status === 'done' ? `${j.agent} answered` : `${j.agent} didn’t answer`, tone: j.status === 'done' ? 'done' : 'attention' })
  }
  // Several AIs working on separate things: one note with their logos stacked, not a carousel.
  const working = items.filter((i) => i.tone === 'job')
  if (working.length > 1) {
    const agents = [...new Set(working.flatMap((i) => i.agents ?? []))]
    const oldest = Math.min(...jobs.filter((j) => !['done', 'failed'].includes(j.status)).map((j) => j.startedAt ?? now))
    return [...items.filter((i) => i.tone !== 'job'), { key: `working-${agents.join('+')}`, text: `${agents.length > 1 ? `${agents.length} AIs` : agents[0]} working · ${elapsed(now - oldest)}`, tone: 'job' as const, settle: working.flatMap((i) => i.settle ?? []), agents, peek: elapsed(now - oldest) }]
  }
  return items
}

/** "tea" → "Tea": a timer's label starts with a capital in the pill. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function timerItems(timers: TimerItem[], now: number): LiveItem[] {
  return timers
    .filter((t) => t.endsAt > now && (t.kind === 'timer' || t.endsAt - now < 30 * 60_000))
    .slice(0, 2)
    .map((t) => ({
      key: t.id,
      // How much of a countdown has gone (the light filling the island's edge).
      ...(t.kind === 'timer' ? { progress: Math.max(0, Math.min(1, 1 - (t.endsAt - now) / (t.durationSec * 1000))) } : {}),
      text: t.kind === 'timer' ? `${t.label ? cap(short(t.label, 14)) : 'Timer'} · ${countdown(t.endsAt - now)}` : `${t.label ? cap(short(t.label, 14)) : 'Alarm'} at ${clock(t.endsAt)}`,
      tone: 'timer' as const,
      ...(t.kind === 'timer' ? { peek: countdown(t.endsAt - now) } : {}),
    }))
}

function eventItem(e: NonNullable<Glance['nextEvent']>, now: number): LiveItem | null {
  const min = Math.round((e.start - now) / 60_000)
  if (min > 10 || now - e.start > 5 * 60_000 || e.end < now) return null
  return { key: `event-${e.start}-${e.title}`, text: `${short(e.title, 22)} · ${min < 1 ? 'now' : `in ${min}m`}`, tone: 'event' }
}

/** Notes you can hide from the pill: anything except an AI waiting on you (that one stays until answered). */
// Music isn't hidden with ×: its hover has play/pause and next instead (pausing is how it goes away).
/** A paused song can be put away (×); a playing one can't. */
export const canDismiss = (i: LiveItem | null) => Boolean(i && (i.min || i.tone !== 'attention') && i.tone !== 'recording' && i.tone !== 'watch' && !i.stop && i.tone !== 'greet' && i.tone !== 'shelf' && (i.tone !== 'music' || i.music?.playing === false))

/** What the pill should say right now, or null to rest as a circle. Several things take turns.
 *  `dismiss` hides the shown note until it changes (a new event, a new answer, new words). */
export function useLive(s: UIState | null): { item: LiveItem | null; dismiss: () => void } {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [now, setNow] = useState(() => Date.now())
  const [turn, setTurn] = useState(0)
  const busy = Boolean(s && (s.recording || s.watch || s.jobs.some((j) => !['done', 'failed'].includes(j.status) || (j.endedAt && Date.now() - j.endedAt < RECENT_MS)) || s.timers.length || (s.mode && Date.now() - s.mode.startedAt < 7000)))
  // Idle with nothing to count down: no ticking at all (an idle Watson does no work).
  // A coding agent's note shows its minutes: they move too.
  // Just added to the shelf: tick so its note leaves on time.
  const tick = busy || (s?.shelfAt && Date.now() - s.shelfAt < SHELF_NOTE_MS + 1000) ? 1000 : s?.glance.nextEvent || s?.awake || (s?.nowPlaying && !s.nowPlaying.playing) || s?.coding?.sessions.some((x) => x.working) ? 15_000 : 0
  useEffect(() => {
    if (!tick) return
    setNow(Date.now()) // after a quiet spell, start from the real time
    const t = setInterval(() => setNow(Date.now()), tick)
    return () => clearInterval(t)
  }, [tick])
  const items = s ? liveItems(s, now, hidden) : []
  // The most important note stays put (shared/livePriority.ts); only equals take turns, every 5 s.
  const rotate = takesTurns(items)
  useEffect(() => {
    if (!rotate) return
    const r = setInterval(() => setTurn((n) => n + 1), 5000)
    return () => clearInterval(r)
  }, [rotate])
  const item = pickLive(items, turn)
  const dismiss = () => {
    if (!item || !canDismiss(item)) return
    // A note about work or an answer: main remembers what it was about, so it stays away as chats start and stop.
    if (item.settle?.length) window.watson.noteSeen(item.settle)
    else setHidden((h) => new Set([...h].slice(-40).concat(item.key)))
  }
  return { item, dismiss }
}

function liveItems(s: UIState, now: number, hidden: ReadonlySet<string> = new Set()): LiveItem[] {
  const nf = s.parked?.files?.length ?? 0
  const draft =
    s.parked && !s.parked.quiet && !s.draft
      ? [{ key: `draft-${s.parked.text.length}-${nf}`, text: s.parked.text.trim() ? short(s.parked.text.trim(), 26) : `${nf === 1 ? (s.parked.files![0].name.length > 22 ? 'A file' : s.parked.files![0].name) : `${nf} files`} · tap to ask`, tone: 'unsent' as const }]
      : []
  // A mode just switched on says so for a moment (after that the orb's shape and colour show it).
  const mode = s.mode && now - s.mode.startedAt < 6000 ? [{ key: `mode-${s.mode.id}`, text: s.mode.name, tone: 'mode' as const }] : []
  // A panel put away while it waits for the user: it stays here until they open it again.
  // (Answers that came in meanwhile wait behind it: the note says so, and they're read once the card is dealt with.)
  // The panel the user minimized: Watson goes on talking (stop ■ and × on hover); a tap opens it again.
  if (s.minimized && !s.minimizedSilent) {
    const waits = Boolean(s.panel?.blocks?.some(blockWaits))
    if (s.phase === 'speaking') return [{ key: 'min-speaking', text: 'Watson is talking · tap to show', tone: 'job', min: 'speaking' }]
    if (s.phase === 'thinking') return [{ key: 'min-busy', text: 'Watson is working · tap to show', tone: 'job', min: 'busy' }]
    if (s.phase === 'listening') return [{ key: 'min-busy', text: 'Listening · tap to show', tone: 'job', min: 'busy' }]
    // A report Watson didn't say out loud (muted, or the Mac's sound off): its first words, a tap to read it all.
    const gist = readable(s.reply ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0] ?? ''
    if (!waits && gist) return [{ key: `min-ready-${gist.length}`, text: short(gist, 40), sub: 'tap to read', tone: 'done', min: 'ready' }]
    return [{ key: 'min-ready', text: waits ? 'Waiting for you · tap to open' : 'Answer ready · tap to show', tone: waits ? 'attention' : 'done', min: 'ready' }]
  }
  if (s.held) {
    const more = s.queued ? ` · ${s.queuedFrom ? `${s.queuedFrom} answered` : `${s.queued} more`}` : ''
    return [{ key: 'held', text: `${s.confirm ? 'Needs your OK' : 'Waiting for you'}${more || ' · tap to open'}`, tone: 'attention' }]
  }
  // Your AIs waiting on you come first: the attention tone, with how many are waiting.
  const waiting = (s.asks ?? []).filter((a) => a.state === 'open')
  const one = waiting.length === 1 ? waiting[0] : null
  // One approval with a clear yes and no among its own buttons: answered right here.
  const allow = one?.kind === 'approval' ? (one.buttons ?? []).find((b) => /^allow once$/i.test(b)) ?? (one.buttons ?? []).find((b) => /^(allow|approve|yes|continue|ok|run|accept)\b/i.test(b) && !/always/i.test(b)) : undefined
  const deny = one?.kind === 'approval' ? (one.buttons ?? []).find((b) => /^(deny|don.t allow|no|cancel|reject|decline|stop)\b/i.test(b)) : undefined
  const ask = waiting.length
    ? [
        {
          key: `ask-${waiting[waiting.length - 1].id}`,
          text: waiting.length > 1 ? `${waiting.length} AIs are waiting on you` : `${waiting[0].agent} ${waiting[0].kind === 'approval' ? 'needs your OK' : waiting[0].kind === 'file' ? 'needs a file' : 'has a question'}`,
          tone: 'attention' as const,
          ...(one ? { agents: [one.agent] } : {}),
          ...(one && allow && deny ? { ask: { id: one.id, hash: one.hash, allow, deny } } : {}),
        },
      ]
    : []
  // Things waiting for the conversation to be over (a routine, an answer): a click says them.
  // An AI that answered while you were busy says who, and that a tap reads it.
  const queued = s.queued
    ? [{ key: `queued-${s.queued}-${s.queuedFrom ?? ''}`, text: s.queued === 1 && s.queuedFrom ? `${s.queuedFrom} answered · tap to hear` : s.queued > 1 ? `${s.queued} things to tell you` : 'Something to tell you', tone: 'job' as const }]
    : []
  // Recording a lecture or a call: always shown (with its time), never rotated away or hidden.
  const r = s.recording
  const rec = r ? [{ key: 'recording', text: r.state === 'starting' ? 'Starting to record…' : r.state === 'downloading' ? 'Getting the speech model…' : r.state === 'stopping' ? 'Finishing…' : r.state === 'paused' ? `Paused · ${recClock((r.pausedAt ?? now) - r.startedAt - (r.pausedMs ?? 0))}` : `${short(r.title, 20)} · ${recClock(now - r.startedAt - (r.pausedMs ?? 0))}`, tone: 'recording' as const, peek: r.state === 'paused' ? 'Paused' : r.state === 'recording' ? recClock(now - r.startedAt - (r.pausedMs ?? 0)) : 'REC' }] : []
  // Keeping the Mac awake: how long is left, in minutes.
  const left = s.awake?.until ? Math.max(0, s.awake.until - now) : 0
  const awake = s.awake ? [{ key: 'awake', text: s.awake.until ? `Awake · ${left >= 3600_000 ? `${Math.floor(Math.round(left / 60_000) / 60)} h ${Math.round(left / 60_000) % 60} min` : `${Math.max(1, Math.round(left / 60_000))} min`}` : 'Awake', tone: 'awake' as const }] : []
  const greet = s.greeting && now < s.greeting.until + 500 ? [{ key: `greet-${s.greeting.until}`, text: s.greeting.text, tone: 'greet' as const }] : []
  // An AI tool reported something you didn't ask Watson for: just its logo for 15 s; a click has Watson say it.
  // A coding agent that finished: "Claude finished  Watson setup", a tap opens that chat. Other AI news: a tap says it.
  const nw = s.news && now < s.news.until + 300 ? s.news : null
  const news = nw ? [{ key: `news-${nw.id}`, ...(nw.coding ? { text: `${coderName(nw.from)} finished`, sub: nw.title ? short(nw.title, 30) : 'tap to open' } : { text: `${nw.from} · tap to hear` }), tone: 'news' as const, agents: [nw.from === 'Codex' ? 'ChatGPT' : nw.from], peek: nw.coding ? 'Done' : 'New' }] : []
  // A skill that fits what you just asked Claude Code or Codex: a tap copies how to call it there.
  const tip = s.skillTip && now < s.skillTip.until + 300 ? s.skillTip : null
  const skillTip = tip ? [{ key: `skilltip-${tip.id}`, text: `Try ${short(tip.name, 22)}`, sub: `tap to copy ${short(tip.call, 26)}`, tone: 'news' as const, agents: [tip.from === 'Codex' ? 'ChatGPT' : tip.from === 'Claude Code' ? 'Claude' : tip.from], peek: 'Skill' }] : []
  // A notification (shared/notifyPolicy.ts decided it's worth it): the app's logo, who wrote and the first words.
  const c = s.alert && now < s.alert.until + 300 ? s.alert : null
  const chat = c
    ? [{ key: `alert-${c.id}`, ...chatLine(c), tone: 'chat' as const, agents: [c.label === 'Google Chat' ? 'Google Chat' : `src:${c.source}|${c.label}`], peek: c.from.split(' ')[0].slice(0, 9) }]
    : []
  // A personal agent spoke up while its panel was closed: its logo and its words; a click opens that agent.
  const an = s.agentNote && now < s.agentNote.until + 300 ? s.agentNote : null
  const agentNote = an ? [{ key: `agentnote-${an.at}`, text: an.text, ...(an.sub ? { sub: an.sub } : {}), tone: 'chat' as const, agents: [an.mark], peek: an.name.split(' ')[0].slice(0, 9) }] : []
  // Talking to a personal agent ("Hey Claude, …") with its view put away: working, its answer (tap to read and reply),
  // or that it didn't go through. Answered notes stay until read; the main process clears them after 30 min.
  const at = s.agentTalk && !s.agentTalk.open && s.agentTalk.step !== 'listening' ? s.agentTalk : null
  const first = at ? at.name.split(' ')[0].slice(0, 9) : ''
  const agentTalk = !at
    ? []
    : at.step === 'asking'
      ? [{ key: `agenttalk-${at.at}-q`, text: `${first} needs you`, ...(at.ask ? { sub: replyGist(at.ask.summary && !at.ask.guessed ? at.ask.summary : at.ask.question) } : {}), tone: 'attention' as const, agents: [at.mark], peek: 'Needs you' }]
      : at.step === 'answered'
      ? [{ key: `agenttalk-${at.at}-a`, text: `${first} answered`, ...(at.reply ? { sub: replyGist(at.reply) } : {}), tone: 'chat' as const, settle: [talkNote(at.at, true)], agents: [at.mark], peek: 'Answered' }]
      : at.step === 'failed'
        ? [{ key: `agenttalk-${at.at}-f`, text: `${first} · didn’t go through`, tone: 'attention' as const, agents: [at.mark], peek: first }]
        : [{ key: `agenttalk-${at.at}-w`, text: first, sub: at.asked.trim() ? short(at.asked.trim().split(/[.?!\n]/)[0], 30) : 'working', tone: 'job' as const, settle: [talkNote(at.at, false)], busy: true, agents: [at.mark], peek: first }]
  const flash = s.flash && now < s.flash.until + 400 ? [{ key: `flash-${s.flash.until}`, text: s.flash.text, tone: 'flash' as const, icon: s.flash.kind }] : []
  // Headphones just connected: an earbuds icon, "Connected" and the battery; a notch keeps its resting size (`quiet`).
  const acc = s.accessory && now < Math.max(s.accessory.at + 4500, (s.accessory.until ?? 0) + 300) ? [{ key: `acc-${s.accessory.at}`, ...accessoryLine(s.accessory.battery), sub: s.accessory.battery != null ? `${s.accessory.battery}%` : undefined, tone: 'flash' as const, icon: 'headphones' as const, quiet: true, ...(s.accessory.battery != null ? { battery: s.accessory.battery } : {}) }] : []
  // An agent driving your Mac (the watch light): who, for how long, and Stop. A private app opened meanwhile = a warning.
  // After a Stop, its result for a few seconds.
  const w = s.watch
  const watch: LiveItem[] = !w
    ? []
    : w.result && now < w.result.until + 300
      ? [{ key: `watch-result-${w.result.until}`, text: w.result.text, tone: w.result.ok ? 'done' : 'attention', ...(w.list[0] ? { agents: [w.list[0].mark] } : {}) }]
      : w.list.length
        ? [
            {
              key: `watch-${w.list.map((x) => x.id).join('-')}${w.privateApp ? '-private' : ''}`,
              text: w.privateApp ? `${short(w.privateApp, 18)} is open` : watchLine(w.list),
              sub: w.privateApp ? `${w.list[0].name} can see it` : w.stopping ? 'Stopping…' : elapsed(now - Math.min(...w.list.map((x) => x.since))),
              tone: w.privateApp ? 'attention' : 'watch',
              agents: [...new Set(w.list.map((x) => x.mark))],
              peek: w.privateApp ? 'Private' : 'In control',
              stop: w.list.length === 1 ? w.list[0].id : true,
            },
          ]
        : []
  const all = [
    ...watch,
    ...greet,
    ...acc,
    ...flash,
    ...chat,
    ...agentNote,
    ...agentTalk,
    ...rec,
    ...ask,
    ...mode,
    ...draft,
    ...queued,
    ...skillTip,
    ...news,
    ...jobItems(s.jobs, now),
    ...codingItems(s, now),
    ...timerItems(s.timers, now),
    ...awake,
    // Files kept on the shelf: last in line, there until they're dragged out or cleared.
    ...(s.shelf?.length && s.shelfAt && now - s.shelfAt < SHELF_NOTE_MS ? [{ key: `shelf-${s.shelfAt}`, text: `${s.shelf.length} on the shelf`, tone: 'shelf' as const }] : []),
    ...(s.glance.nextEvent ? [eventItem(s.glance.nextEvent, now)].filter((x): x is LiveItem => Boolean(x)) : []),
  ]
  // Notes you put away with × are gone from the line-up, so they never keep the song (below) from coming back: dismissing
  // "Claude is working" while music plays brings the song and its play/pause/next straight back.
  const list = (all as LiveItem[]).filter((i) => !hidden.has(i.key) && !isSettled(i.settle, s.settled))
  // Music fills the pill only when nothing else is going on; a paused song stays for two minutes (to resume it),
  // unless it's put away with × (its key ends in :paused, so playing again brings it back).
  const np = s.nowPlaying
  if (!list.length && np && np.title && (np.playing || now - np.at < PAUSED_MS)) {
    const song: LiveItem = { key: `music-${np.app}-${np.title}${np.playing ? '' : ':paused'}`, text: short(np.title, 26), sub: np.artist ? short(np.artist, 22) : undefined, tone: 'music', music: { app: np.app, playing: np.playing, title: np.title }, peek: 'music' }
    if (!hidden.has(song.key)) list.push(song)
  }
  // A personal agent's message you haven't opened yet: once its own short note has gone, it stays on the notch while
  // nothing else is there (its logo, its name and the first words). A tap opens that agent; × puts it away.
  if (!list.length) {
    const p = (s.partners ?? []).find((x) => (x.unread ?? 0) > 0 && !isSettled([unreadNote(x.id, x.unread!)], s.settled))
    if (p) {
      const n = p.unread ?? 1
      // Its name, then its own first words (what it's about at a glance); the count rides on its logo.
      // ("Claude Duet answered" reads "Answered" after its name.)
      const raw = p.last?.text ? readable(p.last.text).replace(/\s+/g, ' ').trim() : ''
      const rest = raw.toLowerCase().startsWith(p.name.toLowerCase()) ? raw.slice(p.name.length).replace(/^[\s·:,-]+/, '') : raw
      const said = rest ? rest[0].toUpperCase() + rest.slice(1) : ''
      const item: LiveItem = { key: `unread-${p.id}-${n}`, text: p.name, sub: said ? short(said, 34) : n > 1 ? `${n} new messages` : 'New message', tone: 'chat', settle: [unreadNote(p.id, n)], agents: [p.mark], peek: n > 1 ? `${n} new` : 'New', unread: n }
      if (!hidden.has(item.key)) list.push(item)
    }
  }
  // Beside a camera there's no room for words at rest: work shows as the logo in one wing and the moving dots in the other
  // (it used to hang a whole line below the camera).
  if (s.pillShape === 'notch' && notchWidths(s.layout?.housing).min > 0) for (const i of list) if (i.busy && !i.peek) i.peek = 'Working'
  // No raw addresses in the pill: a link shows as its title or the site's name.
  return (list as LiveItem[]).map((i) => (/https?:\/\/|\]\(|\*\*|`/.test(i.text + (i.sub ?? '')) ? { ...i, text: readable(i.text), ...(i.sub ? { sub: readable(i.sub) } : {}) } : i))
}
const PAUSED_MS = 120_000
/** "4 on the shelf" shows this long after something is added (the shelf is in the toolbox the rest of the time). */
const SHELF_NOTE_MS = 5000

/** Coding agents the user runs themselves: one note while any works ("Claude Code · Watson"), with how long. */
/** What you call a coding agent: Claude Code is "Claude" (it runs in the Claude app), the rest by name. */
const coderName = (name: string) => (name === 'Claude Code' ? 'Claude' : name)
/** What a coding chat is about: its title, else the first words of what you asked. */
const chatWhat = (x: { title?: string; task?: string }) => x.title ?? (x.task ? x.task.split(/[.?!\n]/)[0] : undefined)

function codingItems(s: UIState, _now: number): LiveItem[] {
  // One of your coding agents stopped to ask you something: that comes first, with its question; a tap opens the app
  // where it runs (the Claude app, your terminal, your editor) so you can answer there.
  const asking = (s.coding?.sessions ?? []).filter((x) => x.waiting).sort((a, b) => b.waiting!.since - a.waiting!.since)[0]
  const ask: LiveItem[] = asking ? [{ key: `codingask-${asking.id}-${asking.waiting!.since}`, text: `${coderName(asking.name)} needs you`, sub: short(asking.waiting!.question, 40), tone: 'attention', agents: [asking.kind === 'codex' ? 'ChatGPT' : asking.name], peek: 'Needs you' }] : []
  const working = (s.coding?.sessions ?? []).filter((x) => x.working && x !== asking)
  if (!working.length) return ask
  // Who, then the working dots, then what: "Claude ••• Watson setup", "Claude ••• 3 chats", "2 agents ••• Claude · Codex".
  // The moving dots say "working" in the space a cut-off "…" would take.
  const names = [...new Set(working.map((x) => coderName(x.name)))]
  const one = working[0]
  const what = chatWhat(one)
  const item: Pick<LiveItem, 'text' | 'sub'> =
    working.length === 1
      ? what
        ? { text: names[0], sub: short(what, 30) }
        : { text: names[0], sub: 'working' }
      : names.length === 1
        ? { text: names[0], sub: `${working.length} chats` }
        : { text: `${names.length} agents`, sub: names.join(' · ') }
  return [...ask, { key: 'coding-now', settle: working.map((x) => codingNote(x.id)), ...item, tone: 'job', busy: true, agents: [...new Set(working.map((x) => (x.kind === 'codex' ? 'ChatGPT' : x.name)))] }]
}

/** Pill width for a label: roughly the text's width plus the orb and padding. */
// Orb (22) + gap (8) + text + even side padding (14 each), so the pair sits centred with equal margins.
// The words are measured in the label's own font (tabular numbers, letter spacing), so the orb and the
// words sit exactly in the middle whatever the text; the old per-character guess left uneven ends.
let ctx: CanvasRenderingContext2D | null = null
function textWidth(text: string): number {
  if (typeof document === 'undefined') return text.length * 7.2
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return text.length * 7.2
  ctx.font = `600 12.5px ${getComputedStyle(document.body).fontFamily || '-apple-system, system-ui, sans-serif'}`
  // Digits are drawn tabular in the label: measure them as the widest digit.
  return ctx.measureText(text.replace(/\d/g, '0')).width + text.length * 0.2
}
/** glyph: a dot or icon before the words (its width + the 7 px gap). */
export const pillWidth = (text: string, glyph = 0) => Math.round(Math.max(112, Math.min(360, 22 + 9 + glyph + Math.ceil(textWidth(text)) + 28 + 6)))

// ---------------- Hold to move ----------------

const HOLD_MS = 420

/**
 * Press: a short press is a click (talk). Holding ~0.4 s lifts the pill so it can be dragged;
 * the main process moves the window with the pointer and saves the spot on release.
 */
/** movable false (the notch): a hold opens the shape picker but never lifts or moves the island. */
export function useHoldToMove(onClick: () => void, active: boolean, movable = true) {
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
      if (!movable) {
        // Stays put against the screen's edge: just offer the shapes; the release isn't a click.
        pressed.current = false
        if (windowUp.current) window.removeEventListener('pointerup', windowUp.current)
        windowUp.current = null
        window.watson.setArranging(true)
        return
      }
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

/** The one quiet line shown under the resting circle while it's hovered: the next event today, else the date. */
export function hoverLine(s: UIState, now = Date.now()): string {
  const e = s.glance.nextEvent
  const sameDay = (ms: number) => new Date(ms).toDateString() === new Date(now).toDateString()
  if (e && e.end > now && sameDay(e.start)) return e.start <= now ? `${short(e.title, 24)} · now` : `${short(e.title, 24)} · ${clock(e.start)}`
  return new Date(now).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
}

/**
 * Which page of the dashboard a note on the pill/notch opens when clicked (null: the usual tap — open the app the
 * notification came from, say what waits, or the typing box). A timer opens Timer, an event Calendar, the shelf Shelf,
 * an AI at work its hand-offs, and a notification from Reminders or Calendar that page.
 */
export function pageFor(i: LiveItem | null): 'timer' | 'calendar' | 'shelf' | 'handoffs' | 'reminders' | null {
  if (!i || i.min) return null
  if (i.tone === 'timer') return 'timer'
  if (i.tone === 'event') return 'calendar'
  if (i.tone === 'shelf') return 'shelf'
  // Your own coding agent at work opens the app where it runs instead (Overlay's tap), not the dashboard.
  if (i.tone === 'job' && !i.key.startsWith('agenttalk-') && !i.key.startsWith('coding-')) return 'handoffs'
  if (i.tone === 'chat' && i.key.startsWith('alert-')) {
    const src = i.agents?.[0] ?? ''
    if (/\|Reminders$/i.test(src)) return 'reminders'
    if (/\|Calendar$/i.test(src)) return 'calendar'
  }
  return null
}
