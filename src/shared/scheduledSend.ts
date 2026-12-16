// "Send Claude this in 30 minutes", "text Mom at 5", "email Sam tomorrow at 9": a message Watson sends by
// itself later. The exact words, the recipient and the time are approved on a card now (they're frozen in the
// automation); at that time Watson sends them without asking again. Pure parts: when, what, how it reads.

/** What is sent, frozen when the user approved it. */
export type ScheduledSend =
  | { kind: 'agent'; agentId: string; name: string; text: string; chat: 'new' | 'current'; chatTitle?: string }
  | { kind: 'message'; name: string; number: string; via: 'Messages' | 'WhatsApp'; text: string }
  | { kind: 'email'; name: string; address: string; subject: string; text: string }

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * When it goes: `in_minutes` from now, or `at` as local "YYYY-MM-DDTHH:mm" or "HH:mm" (today, or tomorrow if that
 * time has passed). Between one minute and 30 days ahead, else an error the model can relay.
 */
export function sendTime(at: string | undefined, inMinutes: number | undefined, now = new Date()): Date {
  let d: Date | null = null
  if (typeof inMinutes === 'number' && Number.isFinite(inMinutes)) d = new Date(now.getTime() + Math.round(inMinutes) * 60_000)
  else if (at?.trim()) {
    const t = at.trim()
    const full = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})$/.exec(t)
    const clock = /^(\d{1,2}):(\d{2})$/.exec(t)
    // A real date and clock time only: "24:30" or Feb 30 never roll over into another time.
    const ok = (h: number, m: number) => h <= 23 && m <= 59
    if (full && ok(Number(full[4]), Number(full[5]))) {
      d = new Date(Number(full[1]), Number(full[2]) - 1, Number(full[3]), Number(full[4]), Number(full[5]))
      if (d.getMonth() !== Number(full[2]) - 1 || d.getDate() !== Number(full[3])) d = null
    } else if (clock && ok(Number(clock[1]), Number(clock[2]))) {
      d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(clock[1]), Number(clock[2]))
      if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1)
    }
  }
  if (!d || Number.isNaN(d.getTime())) throw new Error('Say when to send it: in so many minutes, or a time like 15:30.')
  if (d.getTime() < now.getTime() + 50_000) throw new Error('That time is now or past: give a later time (at least a minute from now).')
  if (d.getTime() > now.getTime() + 30 * 86_400_000) throw new Error('That is more than 30 days away: pick a closer time.')
  d.setSeconds(0, 0)
  return d
}

/** The automation's time and date fields ("15:45", "2026-12-01"). */
export function slot(d: Date): { time: string; date: string } {
  return { time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
}

/** "3:45 PM" today, "tomorrow at 9:00 AM", "Fri, Dec 4 at 9:00 AM". */
export function whenLabel(d: Date, now = new Date()): string {
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const day0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day0(d) - day0(now)) / 86_400_000)
  if (days === 0) return `at ${time}`
  if (days === 1) return `tomorrow at ${time}`
  return `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`
}

/** Who it goes to, for cards and the Automations list ("Claude · Quarterly budget review", "Mom · WhatsApp"). */
export function sendTarget(p: ScheduledSend): string {
  if (p.kind === 'agent') return p.chatTitle ? `${p.name} · “${p.chatTitle}”` : p.chat === 'current' ? `${p.name} · same chat` : `${p.name} · new chat`
  if (p.kind === 'message') return `${p.name} · ${p.via}`
  return `${p.name} · email`
}

/** The frozen payload back from the automation's value, or null if it isn't one. */
export function parseSend(value: string | undefined): ScheduledSend | null {
  if (!value) return null
  try {
    const p = JSON.parse(value) as ScheduledSend
    if (!p || typeof p.text !== 'string' || !p.text.trim()) return null
    if (p.kind === 'agent' && p.agentId) return p
    if (p.kind === 'message' && p.number && (p.via === 'Messages' || p.via === 'WhatsApp')) return p
    if (p.kind === 'email' && /@/.test(p.address)) return p
    return null
  } catch {
    return null
  }
}

const quoted = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/**
 * Mail sends an approved scheduled email. Only for a send the user approved word for word (the draft tool never
 * sends: shared/connect.ts draftScript). Not shown on screen.
 */
export function sendMailScript(d: { to: string; subject: string; body: string }): string {
  return [
    'tell application "Mail"',
    `  set msg to make new outgoing message with properties {subject:${quoted(d.subject)}, content:${quoted(d.body)}, visible:false}`,
    '  tell msg',
    `    make new to recipient at end of to recipients with properties {address:${quoted(d.to)}}`,
    '  end tell',
    '  send msg',
    'end tell',
  ].join('\n')
}
