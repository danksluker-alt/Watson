// Recording a lecture or a call: pure rules (titles, summary styles, the transcript text, and the
// AI's answer turned into an Apple Note). The audio never leaves the Mac; only this text does.

/** lecture = a class through the mic; meeting = people in the room through the mic; call = a call on this Mac (both sides). */
export type RecordKind = 'lecture' | 'call' | 'meeting'

export const KIND_LABEL: Record<RecordKind, string> = { lecture: 'Lecture', call: 'Call', meeting: 'Meeting' }
/** mic = the room (a lecture, or your side of a call); call = what the Mac played (everyone else). */
export type RecordSegment = { src: 'mic' | 'call'; text: string; at: number }

export type SummaryStyle = 'key' | 'notes' | 'study' | 'actions'
export type SavePlace = 'notes' | 'file' | 'none'

export const SUMMARY_STYLES: { id: SummaryStyle; label: string }[] = [
  { id: 'key', label: 'Key points' },
  { id: 'notes', label: 'Detailed notes' },
  { id: 'study', label: 'Study guide' },
  { id: 'actions', label: 'Action items' },
]

export const SAVE_PLACES: { id: SavePlace; label: string }[] = [
  { id: 'notes', label: 'Apple Notes' },
  { id: 'file', label: 'A Markdown file' },
  { id: 'none', label: 'Just show me' },
]

/** What the user said, as a style or a place ("study guide", "in my notes"), or null. */
export function styleFrom(text: string): SummaryStyle | null {
  const t = text.toLowerCase()
  if (/\bstudy\b|\bflash ?cards?\b|\bquiz\b|\breview sheet\b/.test(t)) return 'study'
  if (/\baction items?\b|\bto-?dos?\b|\bnext steps\b|\btasks?\b/.test(t)) return 'actions'
  if (/\bdetailed\b|\bfull notes\b|\bthorough\b|\bin depth\b|\bcomplete notes\b/.test(t)) return 'notes'
  if (/\bkey (points|takeaways)\b|\bmain points\b|\bsummary\b|\bsummar|\btakeaways\b|\bhighlights\b/.test(t)) return 'key'
  return null
}

export function placeFrom(text: string): SavePlace | null {
  const t = text.toLowerCase()
  if (/\bmarkdown\b|\b(a |text )file\b|\bdocuments\b|\bobsidian\b/.test(t)) return 'file'
  if (/\bapple notes\b|\b(my |in |to )notes\b|\bnotes app\b|\bnote\b/.test(t)) return 'notes'
  if (/\bjust show\b|\bdon.t save\b|\bno need to save\b/.test(t)) return 'none'
  return null
}

/** "Record this lecture", "start recording the meeting", "stop recording", "I'm done recording". */
export function matchRecordCommand(text: string): { action: 'start'; kind?: RecordKind } | { action: 'stop' | 'pause' | 'resume' } | null {
  const t = text.toLowerCase().replace(/[.!?,]/g, ' ').replace(/\s+/g, ' ').trim()
  if (/^(?:(?:hey |ok |okay )?watson )?(?:please )?pause (?:the |this |my )?record(?:ing)?$/.test(t)) return { action: 'pause' }
  if (/^(?:(?:hey |ok |okay )?watson )?(?:please )?(?:resume|continue|unpause) (?:the |this |my )?record(?:ing)?$|^keep recording$/.test(t)) return { action: 'resume' }
  // Stopping may say more ("stop recording and make a study guide in Notes"); starting is a short command.
  if (/^(?:(?:hey |ok |okay )?watson )?(?:please )?(?:stop|finish|end) (?:the |this |my )?record(?:ing)?\b|^(?:i'?m |we'?re )?done recording\b|^(?:the )?(?:lecture|class|meeting|call) is over\b/.test(t)) return { action: 'stop' }
  if (t.split(' ').length > 9) return null
  const start = /^(?:(?:hey |ok |okay )?watson )?(?:please |can you |could you )?(?:start )?record(?:ing)? (?:this |the |my )?(lecture|class|lesson|talk|meeting|call|zoom(?: call| meeting)?|teams(?: call)?|google meet|meet)\b/.exec(t)
  // "A meeting": the call when a call app is open, else the room (the caller decides); "a call"/Zoom/Teams: the call.
  if (start) return { action: 'start', kind: /lecture|class|lesson|talk/.test(start[1]) ? 'lecture' : start[1] === 'meeting' ? 'meeting' : 'call' }
  // Just "start recording": Watson asks what (a meeting on this Mac, or the room).
  if (/^(?:(?:hey |ok |okay )?watson )?(?:please )?(?:start )?record(?:ing)?(?: something| this)?$/.test(t)) return { action: 'start' }
  return null
}

/** A name for the recording: the calendar event going on now, else "Lecture" / "Call" and the date. */
export function recordingTitle(kind: RecordKind, at: number, event?: { title: string; start: number; end: number } | null): string {
  if (event && event.start - 10 * 60_000 <= at && at < event.end && event.title.trim()) return event.title.trim().slice(0, 80)
  return KIND_LABEL[kind] ?? 'Recording'
}

export const dateLabel = (at: number) => new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`
}

export const wordCount = (segs: RecordSegment[]) => segs.reduce((n, s) => n + s.text.split(/\s+/).filter(Boolean).length, 0)

/** Who is on a recording: the user's own name and the meeting's other invitees (from its calendar event). */
export type RecordPeople = { me?: string; others?: string[] }

/**
 * Names for the two sides of a call. The Mac hears your side through the mic and everyone else through the call's
 * sound, so "you" is always known; the others share one stream and can't be told apart on the Mac, so they get a
 * name only when exactly one other person was invited.
 */
export function sideLabels(people?: RecordPeople): { mic: string; call: string } {
  const me = people?.me?.trim()
  const others = (people?.others ?? []).map((x) => x.trim()).filter(Boolean)
  return { mic: me ? `${me} (me)` : 'Me', call: others.length === 1 ? others[0] : 'Others' }
}

/** The transcript as plain text. A call labels whose side each stretch is (you, and the other side). */
export function transcriptText(segs: RecordSegment[], kind: RecordKind, people?: RecordPeople): string {
  const label = sideLabels(people)
  const sorted = (kind === 'call' ? withoutEcho(segs) : [...segs]).sort((a, b) => a.at - b.at)
  const both = kind === 'call' && sorted.some((s) => s.src === 'mic') && sorted.some((s) => s.src === 'call')
  const out: string[] = []
  let last: RecordSegment['src'] | null = null
  let para: string[] = []
  const flush = () => {
    if (!para.length) return
    out.push(both ? `${last === 'mic' ? label.mic : label.call}: ${para.join(' ')}` : para.join(' '))
    para = []
  }
  for (const s of sorted) {
    // A new paragraph when the side changes, or every ~8 sentences, so it stays readable.
    if ((both && s.src !== last) || para.length >= 8) flush()
    last = s.src
    para.push(s.text.trim())
  }
  flush()
  return out.join('\n\n')
}

/** What the AI is asked to do with the attached transcript. */
export function summaryPrompt(style: SummaryStyle, kind: RecordKind, title: string, at: number, ms: number, people?: RecordPeople): string {
  const what = kind === 'lecture' ? 'a lecture' : kind === 'meeting' ? 'a meeting in a room, from one microphone (so who said what can’t be told apart)' : 'a call'
  const head = `The attached file is the transcript of ${what} ("${title}", ${dateLabel(at)}, ${duration(ms)} long), transcribed automatically, so some words may be misheard: fix obvious ones from context.`
  const ask: Record<SummaryStyle, string> = {
    key:
      kind === 'lecture'
        ? 'Give me the main points as a short bulleted list under a few clear headings. Include definitions, formulas, dates, and anything the lecturer said will be on an exam or is due.'
        : kind === 'meeting'
          ? 'Give me the key takeaways as a short bulleted list by topic: what was discussed, decisions made, open questions and next steps. Don’t guess who said what.'
          : 'Give me the key takeaways as a short bulleted list: decisions made, important points, open questions, and who is doing what next.',
    notes:
      kind === 'lecture'
        ? 'Write detailed class notes in the order the topics came up, with headings, bullets, definitions, formulas and examples, as a careful student would.'
        : kind === 'meeting'
          ? 'Write detailed meeting notes by topic, in the order things came up, with headings and bullets, and end with decisions and next steps. Don’t attribute points to people.'
          : 'Write detailed meeting notes in the order things came up, with headings and bullets, and end with decisions and next steps.',
    study: 'Make a study guide: the key concepts with short explanations, important terms and definitions, then 5–10 practice questions with answers at the end.',
    actions: 'List every action item, deadline and commitment, with who owns it and when it is due if that was said, then a two-line summary.',
  }
  return `${head}${whoLine(kind, people)} ${ask[style]} Use Markdown headings and bullets. Start straight with the notes: no introduction, and no offer of more help at the end.`
}

/** For the AI: who was there, and how far it may go in saying who said what (never a guess). */
function whoLine(kind: RecordKind, people?: RecordPeople): string {
  const others = (people?.others ?? []).filter(Boolean).slice(0, 12)
  const l = sideLabels(people)
  if (kind === 'call') {
    const side = `Lines marked “${l.mic}” are the user; lines marked “${l.call}” are the other side of the call.`
    if (others.length > 1)
      return ` ${side} Invited: ${others.join(', ')}. The other side is one stream, so name who said something only when the transcript makes it clear (they are addressed by name, introduce themselves, or answer a question put to them by name); otherwise write “someone” or “the team”.`
    return ` ${side}`
  }
  if (kind === 'meeting' && others.length) return ` Invited: ${others.join(', ')}. Name someone only when the transcript makes clear it was them (addressed by name, or introducing themselves).`
  return ''
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const inline = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)')

/** The AI's Markdown answer as the HTML Apple Notes keeps: headings, bullets, numbered lists, bold. */
export function notesHtml(title: string, markdown: string): string {
  const out: string[] = [`<div><h1>${esc(title)}</h1></div>`]
  let list: 'ul' | 'ol' | null = null
  const close = () => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  for (const raw of markdown.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd()
    const h = /^(#{1,6})\s+(.*)$/.exec(line.trim())
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line)
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (h) {
      close()
      // The note's own title is the only h1; the answer's headings sit one level below.
      out.push(`<div><h${Math.min(3, h[1].length + 1)}>${inline(h[2].replace(/^#+\s*/, ''))}</h${Math.min(3, h[1].length + 1)}></div>`)
    } else if (ul || ol) {
      const want = ul ? 'ul' : 'ol'
      if (list !== want) {
        close()
        out.push(`<${want}>`)
        list = want
      }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`)
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      close()
      out.push('<div><br></div>')
    } else {
      close()
      out.push(`<div>${line.trim() ? inline(line.trim()) : '<br>'}</div>`)
    }
  }
  close()
  return out.join('')
}

/** A file name that is safe on macOS: "MATH 112 Section 002 — Nov 30, 2026". */
export function fileTitle(title: string, at: number): string {
  const d = new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return `${title.replace(/[/:\\]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 70)} — ${d}`
}

const tokens = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean)

/**
 * Without headphones the mic hears the other side of a call too, so their words would appear twice (once as
 * "Call", once as "Me"). Runs of 3+ of the mic's words that the call said in the same order within a few
 * seconds are the echo and are dropped (one word missed, added or heard differently doesn't break a run);
 * a mic sentence with almost nothing left goes entirely.
 * Ported from Coucou's NoteModels.removingEchoWords (MIT, Louis Raillé: THIRD_PARTY_NOTICES.md), per
 * sentence instead of per word since Watson keeps sentence times only.
 */
export function withoutEcho(segs: RecordSegment[], windowMs = 6000, minRun = 3): RecordSegment[] {
  const call = segs.filter((s) => s.src === 'call')
  if (!call.length) return [...segs]
  const out: RecordSegment[] = []
  for (const seg of segs) {
    if (seg.src !== 'mic') {
      out.push(seg)
      continue
    }
    const words = seg.text.trim().split(/\s+/).filter(Boolean)
    const a = words.map((w) => tokens(w).join(''))
    const b = call.filter((c) => Math.abs(c.at - seg.at) <= windowMs).flatMap((c) => tokens(c.text))
    const echo = new Array<boolean>(words.length).fill(false)
    let i = 0
    while (i < a.length) {
      let span = 0
      if (a[i]) {
        for (let j = 0; j < b.length; j++) {
          if (b[j] !== a[i]) continue
          let x = i + 1
          let y = j + 1
          let run = 1
          while (x < a.length && y < b.length) {
            if (a[x] === b[y]) {
              run++
              x++
              y++
            } else if (y + 1 < b.length && a[x] === b[y + 1]) y++
            else if (x + 1 < a.length && a[x + 1] === b[y]) x++
            else if (x + 1 < a.length && y + 1 < b.length && a[x + 1] === b[y + 1]) {
              x++
              y++
            } else break
          }
          if (run >= minRun) span = Math.max(span, x - i)
        }
      }
      if (span > 0) {
        for (let k = i; k < i + span; k++) echo[k] = true
        i += span
      } else i++
    }
    const kept = words.filter((_, k) => !echo[k])
    if (kept.length >= 2 || (kept.length && kept.length === words.length)) out.push(kept.length === words.length ? seg : { ...seg, text: kept.join(' ') })
  }
  return out
}
