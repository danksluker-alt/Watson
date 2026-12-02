// Modes: starters that give Watson a job for a while (Study Buddy, Language Tutor, Pitch Practice…).
// A mode adds a short paragraph to the system prompt only while it's on (so the prompt cache stays
// the same until you switch), can change the voice's pace and the follow-up window, and says which
// tools it leans on. Your own modes are kept on this Mac and can be shared as a small JSON file.
// Pure.
import { isOrbShape, ORB_COLORS, type OrbShape } from './orbShapes.ts'

export type Mode = {
  id: string
  name: string
  /** One line for the card. */
  description: string
  /** Added to the system prompt while the mode is on (at most MAX_PROMPT_WORDS words). */
  prompt: string
  /** What Watson says when the mode starts (no API call). */
  opener: string
  shape: OrbShape
  color: string
  /** Voice pace while on (1 = the user's setting). */
  pace?: number
  /** Seconds of follow-up listening after each answer (a quiz needs time to think). */
  followUp?: number
  /** Tools the mode leans on (named in its prompt line). */
  tools?: string[]
  /** Starting it starts a live conversation (Watson listens after it speaks). */
  live: boolean
  /** Made by the user (or imported): can be edited, exported and removed. */
  custom?: boolean
}

export const MAX_PROMPT_WORDS = 120
const FILE_KIND = 'watson-mode'

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean)
const clipWords = (s: string, n: number) => {
  const w = words(s)
  return w.length > n ? `${w.slice(0, n).join(' ')}…` : w.join(' ')
}

export const BUILTIN_MODES: Mode[] = [
  {
    id: 'study-buddy',
    name: 'Study Buddy',
    description: 'Quizzes you one question at a time on what you’re revising.',
    prompt: 'You are the user’s study buddy. First ask what they are revising (unless they said). Then quiz them one question at a time, short and spoken. Wait for their answer, say if it was right in a few words, explain briefly when wrong, then ask the next question. Get a little harder when they do well. Every five questions, give a one-line score.',
    opener: 'Study Buddy is on. What are you revising?',
    shape: 'icosahedron',
    color: '#8fd6a0',
    followUp: 14,
    live: true,
  },
  {
    id: 'language-tutor',
    name: 'Language Tutor',
    description: 'Makes you speak, and corrects you gently.',
    prompt: 'You are a patient language tutor. Ask which language and level if unknown. Keep the user speaking: ask simple questions in the target language, one at a time. When they make a mistake, repeat their sentence correctly once, kindly, then continue the conversation. Use short sentences, mostly in the target language, with a brief English hint only when they are stuck.',
    opener: 'Language Tutor is on. Which language shall we practise?',
    shape: 'helix',
    color: '#5fd0e0',
    pace: 0.92,
    followUp: 14,
    live: true,
  },
  {
    id: 'pitch-practice',
    name: 'Pitch Practice',
    description: 'Hears your pitch, then gives honest feedback.',
    prompt: 'You help the user rehearse a pitch. Let them give the whole pitch without interrupting. Then give feedback in three short parts: what landed, the one thing to fix first, and a sharper opening line. Offer to hear it again. Be direct and encouraging; never lecture.',
    opener: 'Pitch Practice is on. Whenever you’re ready, give me your pitch.',
    shape: 'tetrahedron',
    color: '#f4c08a',
    followUp: 12,
    live: true,
  },
  {
    id: 'hard-conversation',
    name: 'Hard Conversation',
    description: 'Rehearse a difficult talk; Watson plays the other person.',
    prompt: 'You help the user rehearse a difficult conversation. Ask who it is with and what they want to say, in one question. Then play that person realistically, with their likely objections and feelings, in short spoken turns. Stay in character until the user says "pause" or "how did I do"; then step out and give two pieces of kind, practical feedback.',
    opener: 'Hard Conversation is on. Who is the talk with, and what do you need to say?',
    shape: 'torus',
    color: '#f2a0b6',
    followUp: 14,
    live: true,
  },
  {
    id: 'quiz-night',
    name: 'Quiz Night',
    description: 'A six-round quiz, with a score at the end.',
    prompt: 'You host a lively six-round pub quiz: general knowledge, science, history, geography, music, and a picture-free wildcard. Three questions per round, one at a time, spoken. Wait for each answer, say right or wrong with the answer in a few words, keep a running score, and announce it after each round and at the end. Keep it fun and quick.',
    opener: 'Welcome to Quiz Night: six rounds, three questions each. Ready for round one?',
    shape: 'clusters',
    color: '#c9a6ff',
    followUp: 14,
    live: true,
  },
  {
    id: 'on-the-move',
    name: 'On the Move',
    description: 'Everything spoken, nothing to read; short answers.',
    prompt: 'The user is on the move and can’t look at the screen. Answer in one or two short spoken sentences. Never rely on a panel or widget: say the key fact itself (numbers, times, names). No lists, no links, nothing to read.',
    opener: 'On the Move is on. I’ll keep it short and spoken.',
    shape: 'disc',
    color: '#7fe0c4',
    pace: 1.08,
    live: true,
  },
  {
    id: 'inbox-zero',
    name: 'Inbox Zero',
    description: 'Works through your unread mail with you.',
    prompt: 'You help the user process their email to zero. Use the mail tool to read unread messages, then take them one at a time: say who it is from and the gist in one sentence, and suggest one action (reply, archive later, make a reminder, ignore). Draft replies only when asked; never send anything without the user’s OK.',
    opener: 'Inbox Zero is on. Shall I start with your newest unread email?',
    shape: 'cube',
    color: '#a9b4ff',
    tools: ['mail', 'add_reminder'],
    live: false,
  },
  {
    id: 'life-admin',
    name: 'Life Admin',
    description: 'Bills, forms, appointments: the boring tasks, one by one.',
    prompt: 'You help with life admin: bills, forms, renewals and appointments. Keep a short running list, take one task at a time, and turn each into something concrete: a reminder with a date, a calendar event, or the next step to do. Ask at most one question per task.',
    opener: 'Life Admin is on. What’s the first boring thing to sort out?',
    shape: 'octahedron',
    color: '#ff9f8a',
    tools: ['add_reminder', 'add_calendar_event', 'get_reminders'],
    live: false,
  },
]

export const isBuiltin = (id: string) => BUILTIN_MODES.some((m) => m.id === id)

/** The system prompt paragraph for a mode (one stable string while it's on). */
export function modePromptLine(m: Mode | null | undefined): string {
  if (!m) return ''
  const tools = m.tools?.length ? ` Lean on these tools: ${m.tools.join(', ')}.` : ''
  return `Mode: ${m.name}. ${clipWords(m.prompt, MAX_PROMPT_WORDS)}${tools} This mode stays on until the user says "stop the mode".`
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'mode'

/** A mode described in the user's own words ("Your own"). */
export function customMode(name: string, description: string, existing: string[] = []): Mode {
  const n = name.trim().slice(0, 40) || 'My mode'
  const d = description.trim()
  if (!d) throw new Error('Describe what the mode should do.')
  let id = `my-${slug(n)}`
  for (let i = 2; existing.includes(id); i++) id = `my-${slug(n)}-${i}`
  const color = ORB_COLORS[(n.length * 7) % ORB_COLORS.length]
  return { id, name: n, description: clipWords(d, 18), prompt: clipWords(d, MAX_PROMPT_WORDS), opener: `${n} is on.`, shape: 'sphere', color, live: true, custom: true }
}

/** A small JSON file to share a mode with a friend. */
export function exportMode(m: Mode): string {
  const { name, description, prompt, opener, shape, color, pace, followUp, tools, live } = m
  return JSON.stringify({ kind: FILE_KIND, version: 1, mode: { name, description, prompt, opener, shape, color, pace, followUp, tools, live } }, null, 2)
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined)

/** Reads a shared mode file. Everything is checked and clipped; it always becomes a custom mode. */
export function importMode(json: string, existing: string[] = []): Mode {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('That file isn’t a Watson mode.')
  }
  const o = raw as { kind?: unknown; mode?: Record<string, unknown> }
  if (o?.kind !== FILE_KIND || !o.mode || typeof o.mode !== 'object') throw new Error('That file isn’t a Watson mode.')
  const m = o.mode
  const base = customMode(str(m.name, 40) || 'Shared mode', str(m.prompt, 2000) || str(m.description, 400), existing)
  const tools = Array.isArray(m.tools) ? m.tools.filter((t): t is string => typeof t === 'string' && /^[a-z_]{2,40}$/.test(t)).slice(0, 6) : undefined
  return {
    ...base,
    description: clipWords(str(m.description, 400) || base.description, 18),
    opener: str(m.opener, 160) || base.opener,
    shape: isOrbShape(m.shape) ? m.shape : base.shape,
    color: typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : base.color,
    pace: num(m.pace, 0.8, 1.25),
    followUp: num(m.followUp, 4, 20),
    tools: tools?.length ? tools : undefined,
    live: m.live !== false,
  }
}

/** "Start Study Buddy", "switch to quiz night mode", "stop the mode": switched here, no API call. */
export function matchModeCommand(text: string, modes: Mode[]): { action: 'start'; mode: Mode } | { action: 'stop' } | null {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!?,]+$/g, '')
    .replace(/^(hey |ok |okay )?watson,? /, '')
  const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").trim()
  if (/^(stop|end|exit|leave|quit|turn off|close)( the| this)?( \w+){0,3} mode$|^(normal|no) mode$/.test(t)) return { action: 'stop' }
  const off = /^(stop|end|exit|quit|turn off)( the)? (.+)$/.exec(t)
  if (off && modes.some((x) => norm(x.name) === norm(off[3]))) return { action: 'stop' }
  const m = /^(start|begin|switch to|switch into|turn on|go to|go into|get into|enter|activate|let'?s do|use|put (?:me|you|yourself) in(?:to)?)( the)? (.+?)( mode)?( please)?$/.exec(t)
  const named = m?.[3] ?? /^(.+?) mode( on)?( please)?$/.exec(t)?.[1]
  if (!named) return null
  const mode = modes.find((x) => norm(x.name) === norm(named))
  return mode ? { action: 'start', mode } : null
}
