// Capture routines: "Shift report today, sir?" at the end of your shift. You talk freely (a long open mic), an AI turns
// it into the finished thing (a shift report with bullet points), you review and edit it, and Approve copies it to the
// clipboard. Made by voice ("every weekday at 3:30 ask me for my shift report") or offered by Watson once it sees the
// same kind of request on two different days. Pure rules here (tests/capture.test.ts); the running is in index.ts.

export type CaptureSpec = {
  /** "Shift report": the card's title and the automation's label. */
  title: string
  /** What Watson asks at that time ("Shift report today, sir?"). */
  question: string
  /** Which AI writes it: an agent id ("chatgpt-work", "claude") or "watson" (Watson's own model). */
  agent: string
  /** A chat in that AI by its title ("format tutoring report"). */
  chat?: string
  /** How to turn what you said into the finished text. */
  instruction: string
}

export function parseCapture(v: string | undefined): CaptureSpec | null {
  if (!v) return null
  try {
    const j = JSON.parse(v) as Partial<CaptureSpec>
    if (!j.title || !j.question || !j.instruction) return null
    return { title: String(j.title).slice(0, 60), question: String(j.question).slice(0, 120), agent: String(j.agent || 'watson'), ...(j.chat ? { chat: String(j.chat).slice(0, 80) } : {}), instruction: String(j.instruction).slice(0, 1200) }
  } catch {
    return null
  }
}

/** Requests that are a recurring write-up of your day ("write my shift report", "tutoring report for today"). */
export const REPORT = /\b(shift|work|daily|end[- ]of[- ](?:the[- ])?(?:day|shift)|tutoring|session|weekly|class|lesson)\s+(report|summary|recap|notes)\b|\b(report|summary|recap)\s+(?:for|of|on|about)\s+(?:my|the|today'?s|this)\s+(shift|day|session|work|class|lesson|tutoring)\b/i

/** The kind of write-up, as a short title ("Shift report", "Tutoring report"). */
export function reportTitle(text: string): string {
  const m = REPORT.exec(text)
  const kind = (m?.[1] && !/^(report|summary|recap)$/i.test(m[1]) ? m[1] : m?.[4]) ?? 'work'
  const noun = (m?.[2] ?? m?.[3] ?? 'report').toLowerCase()
  const k = kind.toLowerCase().replace(/^end[- ]of[- ](?:the[- ])?/, 'end-of-')
  return `${k.charAt(0).toUpperCase()}${k.slice(1)} ${noun}`.replace(/^End-of-(day|shift) /, (_m, w: string) => `End-of-${w} `)
}

export function defaultInstruction(title: string): string {
  return `Turn what I said into my ${title.toLowerCase()}: fix my wording, keep every fact, and organize it with short bullet points under clear headings (what I did, anything notable, follow-ups). Plain text, ready to paste.`
}

/** The question Watson asks then, with the user's form of address. */
export function captureQuestion(title: string, address: 'sir' | 'maam' | 'name' | 'none', name = ''): string {
  const who = address === 'sir' ? ', sir' : address === 'maam' ? ", ma'am" : address === 'name' && name.trim() ? `, ${name.trim().split(/\s+/)[0]}` : ''
  return `${title} today${who}?`
}

/** What the AI is asked: the instruction, then exactly what was said. */
export function capturePrompt(spec: CaptureSpec, said: string): string {
  return `${spec.instruction}\n\nHere is what I said, as dictated:\n"""\n${said.trim()}\n"""\n\nReply with only the finished ${spec.title.toLowerCase()}, nothing before or after it.`
}

export type CaptureOffer = { title: string; time: string; repeat: 'daily' | 'weekdays'; days: number }

/**
 * Offer to make it a routine: the same kind of write-up asked on 2+ different days in the last 3 weeks, not offered
 * before and not already an automation. The time is when it's usually asked (the median, on a 5-minute mark); weekdays
 * when every one was on a weekday.
 */
export function captureSuggestion(turns: { you: string; at: number }[], now: number, offered: string[], existing: string[]): CaptureOffer | null {
  const recent = turns.filter((t) => now - t.at < 21 * 86_400_000 && REPORT.test(t.you))
  if (!recent.length) return null
  const title = reportTitle(recent[recent.length - 1].you)
  const same = recent.filter((t) => reportTitle(t.you) === title)
  const days = new Set(same.map((t) => new Date(t.at).toDateString()))
  if (days.size < 2) return null
  const key = title.toLowerCase()
  if (offered.map((x) => x.toLowerCase()).includes(key) || existing.map((x) => x.toLowerCase()).includes(key)) return null
  const mins = same.map((t) => new Date(t.at).getHours() * 60 + new Date(t.at).getMinutes()).sort((a, b) => a - b)
  const mid = mins[Math.floor(mins.length / 2)]
  const at = Math.min(23 * 60 + 55, Math.round(mid / 5) * 5)
  const time = `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
  const weekdays = same.every((t) => {
    const d = new Date(t.at).getDay()
    return d >= 1 && d <= 5
  })
  return { title, time, repeat: weekdays ? 'weekdays' : 'daily', days: days.size }
}

/** "3:30 pm" from "15:30". */
export function clock12(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
