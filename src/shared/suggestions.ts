// Today's suggestions: a few things Watson could do for you right now, read from your day (no model call). They come
// and go with the schedule: a class or meeting about to start or on now, one that just ended, the next one to get
// ready for, and what's due today. Each has one clear path that ends somewhere you can see (a question first where
// Watson can't know the answer, an OK card before anything is sent).
import { momentNow, type MomentEvent, type TodayView } from './today.ts'

export type SuggestIcon = 'record' | 'join' | 'late' | 'homework' | 'followup' | 'notes' | 'prep' | 'due'

/** What Start does. */
export type SuggestAction =
  /** Online or in person first, then records (the notes come after). */
  | { type: 'record'; title: string; room: 'lecture' | 'meeting' }
  /** Opens the event's video call. */
  | { type: 'join'; url: string }
  /** Asks Watson (the usual cards: a Send card before a message goes, a draft that's never sent). */
  | { type: 'ask'; text: string }
  /** A box right in the row: each line becomes a reminder in that list. */
  | { type: 'addTo'; list: string; placeholder: string }
  /** The Library's card for a recording (pick how the notes are written). */
  | { type: 'recording'; id: string }
  /** Scrolls to a card on Today. */
  | { type: 'show'; card: string }

export type Suggestion = {
  /** Stable for the moment it's about (dismissing it hides that one only). */
  key: string
  icon: SuggestIcon
  title: string
  detail: string
  /** The Start button's word. */
  go: string
  action: SuggestAction
  /** school / work / other: colours the row and picks the words. */
  area: 'school' | 'work' | 'other'
}

export type SuggestEvent = MomentEvent & { join?: { url: string; name: string } }

export type SuggestInput = {
  events: SuggestEvent[]
  now: number
  view: TodayView
  dismissed: string[]
  /** Something is recording now: no other "Record" (one at a time). */
  recording?: { title: string } | null
  /** The newest recording, to offer its notes once the event it's from has ended. */
  lastRecording?: { id: string; title: string; endedAt: number; hasNotes: boolean } | null
  /** Reminders due today and not done. */
  dueToday?: number
}

const hm = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/** At most this many: a pill, not a to-do list. */
export const MAX_SUGGESTIONS = 4

export function suggestionsNow(i: SuggestInput): Suggestion[] {
  const out: Suggestion[] = []
  const skip = new Set(i.dismissed)
  const add = (s: Suggestion) => {
    if (!skip.has(s.key) && !out.some((x) => x.key === s.key)) out.push(s)
  }
  // Everything about the class or meeting on now (or within 10 min), or the one that just ended.
  const m = momentNow(i.events, i.now, i.view, [])
  if (m) {
    const e = i.events.find((x) => x.start === m.event.start && x.title === m.event.title) ?? (m.event as SuggestEvent)
    const area = m.kind === 'class' ? 'school' : 'work'
    const id = `${m.kind}:${e.start}`
    if (m.phase !== 'after') {
      if (e.join && !i.recording) {
        add({ key: `join:${id}`, icon: 'join', area, title: `Join ${e.title}`, detail: `${e.join.name}${m.live ? ' · on now' : ` · at ${hm(e.start)}`}`, go: 'Join', action: { type: 'join', url: e.join.url } })
      }
      if (!i.recording) {
        add({
          key: `record:${id}`,
          icon: 'record',
          area,
          title: m.kind === 'class' ? `Record ${e.title}` : `Record and take notes`,
          detail: m.kind === 'class' ? 'Key points or a study guide in Notes when it ends' : 'Notes, decisions and next steps when it ends',
          go: 'Record',
          action: { type: 'record', title: e.title, room: m.kind === 'class' ? 'lecture' : 'meeting' },
        })
      }
      // Running late: only before it starts or in its first 10 minutes, and only for a meeting.
      if (m.kind === 'meeting' && i.now < e.start + 10 * 60_000) {
        add({
          key: `late:${id}`,
          icon: 'late',
          area,
          title: 'Say you’re running late',
          detail: `To the people in ${e.title} · you OK it first`,
          go: 'Write it',
          action: { type: 'ask', text: `Let the people in my "${e.title}" meeting know I'm running about 5 minutes late.` },
        })
      }
    } else {
      // Just ended: write things down while they're fresh, and turn a recording into notes.
      const rec = i.lastRecording
      if (rec && rec.title === e.title && !rec.hasNotes && rec.endedAt >= e.start) {
        add({ key: `notes:${rec.id}`, icon: 'notes', area, title: `Make notes from ${e.title}`, detail: m.kind === 'class' ? 'Key points, a study guide, or detailed notes' : 'A summary report, or the action items', go: 'Make notes', action: { type: 'recording', id: rec.id } })
      }
      add({
        key: `after:${id}`,
        icon: m.kind === 'class' ? 'homework' : 'followup',
        area,
        title: m.kind === 'class' ? 'Any homework?' : 'Any follow-ups?',
        detail: `${e.title} just ended · adds to ${m.kind === 'class' ? 'School' : 'Work'}`,
        go: 'Add',
        action: { type: 'addTo', list: m.kind === 'class' ? 'School' : 'Work', placeholder: m.kind === 'class' ? 'Read chapter 4 by Friday…' : 'Send Ana the deck…' },
      })
      if (m.kind === 'meeting') {
        add({ key: `email:${id}`, icon: 'followup', area, title: 'Draft a follow-up email', detail: `To the people in ${e.title} · a draft, never sent by itself`, go: 'Draft', action: { type: 'ask', text: `Draft a short follow-up email to the people in my "${e.title}" meeting that just ended.` } })
      }
    }
  }
  // The next meeting or class within the hour: a moment to get ready (only when nothing is on now).
  if (!m || m.phase === 'after') {
    const next = i.events
      .filter((e) => !e.allDay && e.start > i.now + 10 * 60_000 && e.start - i.now <= 60 * 60_000)
      .sort((a, b) => a.start - b.start)
      .find((e) => momentNow([e], e.start, i.view, []))
    if (next) {
      const k = momentNow([next], next.start, i.view, [])!.kind
      add({
        key: `prep:${next.start}`,
        icon: 'prep',
        area: k === 'class' ? 'school' : 'work',
        title: `Get ready for ${next.title}`,
        detail: `At ${hm(next.start)} · what to bring, from your notes and mail`,
        go: 'Get ready',
        action: { type: 'ask', text: `I have "${next.title}" at ${hm(next.start)}. What should I know or bring? Check my notes and recent mail about it.` },
      })
    }
  }
  if ((i.dueToday ?? 0) > 0) {
    const n = i.dueToday!
    add({ key: `due:${new Date(i.now).toDateString()}:${n}`, icon: 'due', area: i.view === 'school' ? 'school' : i.view === 'work' ? 'work' : 'other', title: `${n} ${n === 1 ? 'reminder' : 'reminders'} due today`, detail: 'Tick them off as you go', go: 'Show', action: { type: 'show', card: 'reminders' } })
  }
  return out.slice(0, MAX_SUGGESTIONS)
}

/** The pill's one line: the first suggestion, and how many more. */
export function suggestLine(list: Suggestion[]): string {
  if (!list.length) return ''
  return list.length === 1 ? list[0].title : `${list[0].title} · ${list.length - 1} more`
}

/**
 * How many reminders the "N reminders due today" suggestion counts: due today (not overdue from an earlier day, not
 * later), in the lists the view's reminders cards show (`cardLists`: '' = every list; none = no reminders card, so 0:
 * its Show would have nowhere to go). `match` finds a card's list name among the real ones ("grocery" → "Groceries").
 */
export function dueTodayCount(items: { due?: number; list: string }[], cardLists: string[], now: number, match: (wanted: string, names: string[]) => string | undefined): number {
  if (!cardLists.length) return 0
  const names = [...new Set(items.map((x) => x.list))]
  const wanted = cardLists.map((l) => (l.trim() ? match(l, names) ?? l.trim() : ''))
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const end = new Date(now)
  end.setHours(23, 59, 59, 999)
  return items.filter((x) => x.due && x.due >= start.getTime() && x.due <= end.getTime() && (wanted.includes('') || wanted.includes(x.list))).length
}
