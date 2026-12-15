// Things Watson does on the Mac with no model call: arithmetic, focus sessions, keeping the Mac awake.
// Pure, so it's unit-tested.

// ---------------- Calculator ----------------

const WORDS: [RegExp, string][] = [
  [/\bsquare root of\b/g, 'sqrt '],
  [/\bcube root of\b/g, 'cbrt '],
  [/\bto the power of\b|\braised to( the)?\b/g, '^'],
  [/\bsquared\b/g, '^2'],
  [/\bcubed\b/g, '^3'],
  [/\bmultiplied by\b|\btimes\b/g, '*'],
  [/\bdivided by\b|\bover\b/g, '/'],
  [/\bplus\b|\badded to\b/g, '+'],
  [/\bminus\b|\btake away\b/g, '-'],
  [/\bpercent\b/g, '%'],
  [/\bhalf of\b/g, '0.5 * '],
  [/\btwice\b/g, '2 * '],
  [/\bpoint\b/g, '.'],
]

/** "What's 18% of 64?" → 11.52; "12 times 7" → 84; null when it isn't plain arithmetic. */
export function calculate(text: string): { expression: string; value: number } | null {
  let t = text
    .toLowerCase()
    .trim()
    .replace(/[?!]+$/, '')
    .replace(/^(hey |ok |okay )?watson,?\s*/, '')
    .replace(/^(what'?s|what is|calculate|compute|how much is|work out|tell me)\s+/, '')
    .replace(/,(?=\d{3}\b)/g, '')
    .trim()
  if (!/\d/.test(t) || t.length > 120) return null
  // "9/11", "24/7", "1-800", "2020-2021" are names, dates and ranges, not sums, unless asked to calculate them.
  if ((/^\d+\/\d+$/.test(t) || /^(?:\d{4}-\d{2,4}|1-\d{3}(?:-\d+)*)$/.test(t)) && !/^\s*(?:(?:hey |ok |okay )?watson,?\s*)?(calculate|compute|work out)\b/i.test(text)) return null
  for (const [re, op] of WORDS) t = t.replace(re, op)
  t = t.replace(/[×x](?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/\s+/g, ' ').trim()
  // "18% of 64" → (18/100)*64; a lone "15%" → 0.15
  t = t.replace(/(\d+(?:\.\d+)?)\s*%\s*of\b/g, '($1/100)*').replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)')
  if (/[^\d+\-*/^().\s a-z]/.test(t)) return null
  if (/[a-z]/.test(t.replace(/\b(sqrt|cbrt)\b/g, ''))) return null
  if (!/[+\-*/^]|sqrt|cbrt|\/100/.test(t)) return null
  try {
    const value = evaluate(t)
    if (!Number.isFinite(value)) return null
    return { expression: prettyExpr(text), value }
  } catch {
    return null
  }
}

/** A recursive-descent parser: + - * / ^, parentheses, unary minus, sqrt/cbrt. No eval. */
function evaluate(src: string): number {
  const tokens = src.match(/\d+(?:\.\d+)?|sqrt|cbrt|[+\-*/^()]/g) ?? []
  let i = 0
  const peek = () => tokens[i]
  const take = () => tokens[i++]
  const primary = (): number => {
    const t = take()
    if (t === undefined) throw new Error('end')
    if (t === '(') {
      const v = sum()
      if (take() !== ')') throw new Error(')')
      return v
    }
    if (t === '-') return -power()
    if (t === '+') return power()
    if (t === 'sqrt') return Math.sqrt(power())
    if (t === 'cbrt') return Math.cbrt(power())
    const n = Number(t)
    if (Number.isNaN(n)) throw new Error(t)
    return n
  }
  const power = (): number => {
    const base = primary()
    if (peek() === '^') {
      take()
      return base ** power()
    }
    return base
  }
  const product = (): number => {
    let v = power()
    while (peek() === '*' || peek() === '/' || peek() === '(' || peek() === 'sqrt') {
      const op = peek() === '(' || peek() === 'sqrt' ? '*' : take()
      const r = power()
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  const sum = (): number => {
    let v = product()
    while (peek() === '+' || peek() === '-') {
      const op = take()
      const r = product()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  const v = sum()
  if (i !== tokens.length) throw new Error('left over')
  return v
}

const prettyExpr = (text: string) =>
  text
    .trim()
    .replace(/[?!]+$/, '')
    .replace(/^(hey |ok |okay )?watson,?\s*/i, '')
    .replace(/^(what'?s|what is|calculate|compute|how much is|work out|tell me)\s+/i, '')
    .replace(/^./, (c) => c.toUpperCase())

/** 11.52, 1,234,567, 0.333333; very big or small numbers in scientific form. */
export function formatNumber(v: number): string {
  if (v !== 0 && (Math.abs(v) >= 1e15 || Math.abs(v) < 1e-6)) return v.toExponential(4)
  const rounded = Math.round(v * 1e6) / 1e6
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 6 })
}

// ---------------- Focus sessions and keeping awake ----------------

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90 }
const n = (w: string) => (/^\d+$/.test(w) ? Number(w) : (NUM[w] ?? NaN))

const clean = (text: string) => text.toLowerCase().replace(/[.!?,]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(hey |ok |okay )?watson /, '').replace(/^please /, '')

/** "Start a focus session", "pomodoro", "focus for 50 minutes", "stop focusing". */
export function matchFocus(text: string): { action: 'start'; minutes: number } | { action: 'stop' } | null {
  const t = clean(text)
  if (/^(stop|end|cancel|finish) (the |my |this )?(focus|pomodoro)( session| timer)?$|^stop focusing$/.test(t)) return { action: 'stop' }
  const m = /^(?:start |begin )?(?:a |an |my )?(?:(\S+)[ -](?:minutes?|mins?) )?(?:focus|pomodoro)(?: session| timer| block)?(?: for (\S+) (?:minutes?|mins?))?$|^(?:let'?s |i want to |help me )?focus for (\S+) (?:minutes?|mins?)$/.exec(t)
  if (!m) return null
  const said = m[1] ?? m[2] ?? m[3]
  const minutes = said ? n(said) : 25
  return Number.isFinite(minutes) && minutes > 0 && minutes <= 240 ? { action: 'start', minutes } : null
}

/** "Keep my Mac awake (for 2 hours)", "let my Mac sleep". minutes 0 = until told otherwise (12 h at most). */
export function matchAwake(text: string): { action: 'start'; minutes: number } | { action: 'stop' } | null {
  // A reason after it ("while I download this", "until the upload finishes") doesn't change the command.
  const t = clean(text).replace(/ (?:while|until|till|so|because|since) .*$/, '')
  if (/^(let|allow) (my |the )?(mac|computer|screen) (go to )?sleep( again| now)?$|^stop keeping (my |the )?(mac|computer|screen) awake$|^(you can )?let it sleep$/.test(t)) return { action: 'stop' }
  const m = /^(?:keep|stay) (?:my |the )?(?:mac |computer |screen )?awake(?: for (\S+) (hours?|hrs?|minutes?|mins?))?$|^don'?t let (?:my |the )?(?:mac|computer|screen) sleep(?: for (\S+) (hours?|hrs?|minutes?|mins?))?$/.exec(t)
  if (!m) return null
  const amount = m[1] ?? m[3]
  const unit = m[2] ?? m[4]
  if (!amount) return { action: 'start', minutes: 0 }
  const v = n(amount)
  if (!Number.isFinite(v) || v <= 0) return null
  const minutes = /^h/.test(unit) ? v * 60 : v
  return minutes <= 24 * 60 ? { action: 'start', minutes } : null
}

// ---------------- Music, timers and opening apps (the most common commands) ----------------
// Matched here so they never cost a model call. Anything less plain (a song by name, "louder", two
// timers at once) still goes to the model. The idea (a table of plain commands with polite openers
// stripped first) is Coucou's IntentParser; this is new code.

const MORE: Record<string, number> = {
  six: 6, seven: 7, eight: 8, nine: 9, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, 'twenty-five': 25, 'thirty-five': 35, 'forty five': 45, 'a couple of': 2, 'a few': 3,
}
const amount = (w: string) => (Number.isFinite(n(w)) ? n(w) : (MORE[w] ?? NaN))

/** Polite openers and endings dropped: "can you please pause the music for me" → "pause the music". */
const plain = (text: string) =>
  clean(text)
    .replace(/^(?:(?:hey|ok|okay|so|um|uh) )?(?:(?:can|could|would|will) you |please |just |go ahead and )+/, '')
    .replace(/ (?:please|for me|now|thanks|thank you)$/, '')
    .trim()

export type MusicCommand = 'pause' | 'resume' | 'next' | 'previous'

/** "Pause", "stop the music", "resume", "play music", "next song", "skip this", "previous track". */
export function matchMusic(text: string): MusicCommand | null {
  const t = plain(text)
  const thing = '(?: (?:the|my|this) )?(?: ?(?:music|song|track|tune|spotify|playback|podcast))?'
  if (new RegExp(`^(?:pause|stop playing|stop)${thing}$`).test(t) && t !== 'stop') return 'pause'
  if (t === 'pause') return 'pause'
  if (new RegExp(`^(?:resume|unpause|keep playing|continue playing|play)${thing}$`).test(t) && t !== 'play') return 'resume'
  if (t === 'resume' || t === 'unpause') return 'resume'
  if (/^(?:(?:play |go to )?(?:the )?next(?: one| song| track)?|skip(?: (?:this|it|the|this song|this track|the song|song|track))?)$/.test(t)) return 'next'
  if (/^(?:(?:play |go (?:back )?to )?(?:the )?previous(?: one| song| track)?|go back(?: a| one)? (?:song|track))$/.test(t)) return 'previous'
  return null
}

export type PlayRequest = { query: string; kind: 'track' | 'album' | 'playlist' | 'artist'; app?: 'spotify' | 'music' }

/**
 * "Play Clair de Lune", "play the album Abbey Road on Spotify", "put on some Taylor Swift", "play my workout playlist":
 * what to play, with no model call. Not videos, games, podcasts or anything for another app ("play X on YouTube"), and
 * not the bare controls ("play", "play next": matchMusic).
 */
export function matchPlay(text: string): PlayRequest | null {
  let t = plain(text).replace(/[.!?]+$/, '')
  const m = /^(play|put on|start playing|listen to)\s+(.+)$/.exec(t)
  if (!m) return null
  const verb = m[1]
  t = m[2]
  // "Listen to me", "play along", "play nice": not music.
  if (/^(?:me|him|her|them|us|you|this|that|it|what\b.*|along|nice|fair|dead|games?)$/.test(t)) return null
  // "Put on my jacket", "put on the kettle": only music-sounding requests ("put on some jazz", "put on the album …").
  if (verb === 'put on' && !/\b(?:song|songs|music|album|playlist|track|by|radio|jazz|rock|pop|classical|lo-?fi|hip hop|rap|country|blues|beats)\b|\s(?:on|from) (?:spotify|apple music)$/.test(t)) return null
  let app: PlayRequest['app']
  const on = /\s+(?:on|in|from|with)\s+(spotify|apple music|music app|the music app|music)$/.exec(t)
  if (on) {
    app = on[1] === 'spotify' ? 'spotify' : 'music'
    t = t.slice(0, on.index)
  } else if (/\s(?:on|in)\s+\S+$/.test(t) && !/\s(?:on|in)\s+(?:repeat|shuffle)$/.test(t)) return null
  if (/\b(video|videos|youtube|game|games|chess|podcast|episode|movie|show|trailer|recording|recordings|voicemails?|voice ?memos?|memos?|messages?|audiobooks?|audio ?book)\b|^back\b|\bwith (?:me|you|us)\b/.test(t)) return null
  // A song described rather than named ("the Up theme song", "the song from Frozen", "the soundtrack", "that song that goes…")
  // and "play X next" (the queue) are for the model: it names the real track and composer first ("Up" + "theme song" searched
  // as words once played "Up Next Intro").
  if (/\b(theme|themes|soundtrack|score|ost|intro|opening|ending|credits|cartoon|disney|pixar|anime|musical|film|series|that goes|the one|from the|song from|music from)\b|\bnext$|\bafter (?:this|that|the current)(?: one| song| track)?$|\bwhen (?:this|the|that)(?: song| one| track)? (?:ends|is over|finishes|is done)$|\bafterwards?$/.test(t)) return null
  // Picking from something shown ("the TED one", "the second one", "the last one") is for the model, which knows what's on screen.
  if (/\bone$|^(?:the )?(?:first|second|third|fourth|fifth|last|other)\b/.test(t)) return null
  t = t.replace(/^(?:some|a little|a bit of)\s+/, '').replace(/\s+(?:on repeat|on shuffle)$/, '').trim()
  if (!t || matchMusic(`play ${t}`) || /^(?:it|that|this|something|anything|music|a song|songs|the music|again|it again)$/.test(t)) return null
  let kind: PlayRequest['kind'] = 'track'
  const album = /^(?:the\s+)?album\s+(.+)$/.exec(t) ?? /^(.+?)\s+album$/.exec(t)
  const list = /^(?:my\s+|the\s+)?(.+?)\s+playlist$/.exec(t) ?? /^(?:the\s+)?playlist\s+(.+)$/.exec(t)
  const artist = /^(?:songs|music)\s+by\s+(.+)$/.exec(t) ?? /^(?:the\s+)?artist\s+(.+)$/.exec(t)
  if (album) [kind, t] = ['album', album[1]]
  else if (list) [kind, t] = ['playlist', list[1]]
  else if (artist) [kind, t] = ['artist', artist[1]]
  t = t.replace(/^(?:the\s+)?song\s+/, '').trim()
  // The words as they were said or typed ("Clair de Lune", not "clair de lune"), when they can be found again.
  const at = text.toLowerCase().indexOf(t)
  const query = at >= 0 ? text.slice(at, at + t.length) : t
  return t.length >= 2 ? { query, kind, ...(app ? { app } : {}) } : null
}

const UNIT: [RegExp, number][] = [
  [/^(?:seconds?|secs?)$/, 1],
  [/^(?:minutes?|mins?)$/, 60],
  [/^(?:hours?|hrs?)$/, 3600],
]
const secondsOf = (num: string, unit: string): number => {
  const v = amount(num)
  const u = UNIT.find(([re]) => re.test(unit))?.[1]
  return Number.isFinite(v) && v > 0 && u ? v * u : NaN
}

/**
 * "Set a timer for 10 minutes", "a pasta timer for 8 min", "5 minute timer", "timer 90 seconds",
 * "cancel the timer". Lengths up to a day; labels are one word.
 */
export function matchTimer(text: string): { action: 'start'; seconds: number; label?: string } | { action: 'cancel' } | null {
  // "…for 25 minutes for deep work": the purpose at the end becomes the label (one or two words).
  // "a 10-minute timer": the hyphen joins the number and the unit (clean() may keep it or make it a space).
  let t = plain(text.replace(/(\w)-(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/gi, '$1 $2'))
  let purpose: string | undefined
  const tail = / for ((?:the |my )?[a-z]+(?: [a-z]+)?)$/.exec(t)
  if (tail && /(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)$/.test(t.slice(0, tail.index)) && !/^(?:seconds?|minutes?|hours?)$/.test(tail[1])) {
    purpose = tail[1].replace(/^(?:the|my) /, '')
    t = t.slice(0, tail.index)
  }
  if (/^(?:cancel|stop|delete|remove|turn off|end)(?: the| my)? timer$/.test(t)) return { action: 'cancel' }
  const len = '(\\S+(?: (?:of|five))?) (seconds?|secs?|minutes?|mins?|hours?|hrs?)(?: and (?:a )?(half|\\S+ (?:seconds?|secs?|minutes?|mins?)))?'
  const opener = '(?:set|start|make|put on|give me|i need)? ?(?:a |an |the )?'
  const a = new RegExp(`^${opener}(?:([a-z]+) )?timer (?:for )?${len}$`).exec(t)
  const b = !a && new RegExp(`^${opener}${len.replace('(seconds?|secs?|minutes?|mins?|hours?|hrs?)', '(second|sec|minute|min|hour|hr)')} (?:([a-z]+) )?timer$`).exec(t)
  const m = a ? { label: a[1], num: a[2], unit: a[3], extra: a[4] } : b ? { num: b[1], unit: b[2], extra: b[3], label: b[4] } : null
  if (!m) return null
  let seconds = secondsOf(m.num, m.unit)
  if (m.extra === 'half') seconds += secondsOf('1', m.unit) / 2
  else if (m.extra) {
    const [num, unit] = m.extra.split(' ')
    seconds += secondsOf(num, unit)
  }
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 86_400) return null
  const label = m.label && !/^(?:a|an|the|new|quick|another|my)$/.test(m.label) ? m.label : purpose
  return { action: 'start', seconds: Math.round(seconds), ...(label ? { label } : {}) }
}

/** Well-known websites by the name people say, for "open YouTube" when there's no app by that name. */
const SITES: Record<string, { name: string; url: string }> = {
  youtube: { name: 'YouTube', url: 'https://www.youtube.com' },
  gmail: { name: 'Gmail', url: 'https://mail.google.com' },
  'google calendar': { name: 'Google Calendar', url: 'https://calendar.google.com' },
  'google drive': { name: 'Google Drive', url: 'https://drive.google.com' },
  'google docs': { name: 'Google Docs', url: 'https://docs.google.com' },
  'google sheets': { name: 'Google Sheets', url: 'https://sheets.google.com' },
  google: { name: 'Google', url: 'https://www.google.com' },
  netflix: { name: 'Netflix', url: 'https://www.netflix.com' },
  github: { name: 'GitHub', url: 'https://github.com' },
  reddit: { name: 'Reddit', url: 'https://www.reddit.com' },
  linkedin: { name: 'LinkedIn', url: 'https://www.linkedin.com' },
  twitter: { name: 'X', url: 'https://x.com' },
  x: { name: 'X', url: 'https://x.com' },
  amazon: { name: 'Amazon', url: 'https://www.amazon.com' },
  canvas: { name: 'Canvas', url: 'https://canvas.instructure.com' },
  notion: { name: 'Notion', url: 'https://www.notion.so' },
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com' },
  claude: { name: 'Claude', url: 'https://claude.ai' },
  gemini: { name: 'Gemini', url: 'https://gemini.google.com' },
  'google maps': { name: 'Google Maps', url: 'https://maps.google.com' },
}
export function siteFor(said: string): { name: string; url: string } | null {
  return SITES[said.toLowerCase().replace(/\s+/g, ' ').replace(/\.com$/, '').trim()] ?? null
}

/** "Open Safari", "launch the Calculator app": the app's name as said, or null. The caller checks it exists. */
export function matchOpen(text: string): string | null {
  const m = /^(?:open|launch|start|bring up|switch to)(?: up)? (?:the )?(.+?)(?: app| application)?$/.exec(plain(text))
  if (!m) return null
  const name = m[1].trim()
  // Short names only, and never "my notes about…", "the last email", "a new tab".
  if (name.split(' ').length > 3 || /^(?:my|a|an|this|that|it|new|last|latest|recent)\b|\b(?:about|from|with|for|tab|window|file|folder|link|website|page|email|note|document)\b/.test(name)) return null
  return name
}

/** An installed app whose name is exactly `said` (ignoring case and spaces), from the app folders' names. */
export function findAppName(said: string, appNames: string[]): string | null {
  const key = (s: string) => s.toLowerCase().replace(/[\s.]/g, '')
  return appNames.find((a) => key(a) === key(said)) ?? null
}

/** "Try again", "retry", "please try that again", "do it again": a plain request to repeat what just failed. */
export function isRetry(text: string): boolean {
  return /^\s*(?:(?:ok(?:ay)?|please|can you|could you)[,\s]+)*(?:try(?: it| that| this)? again|retry(?: it| that)?|do(?: it| that)? again|one more time|give it another (?:try|go))(?:[,\s]+please)?\s*[.!?]*\s*$/i.test(text)
}

/**
 * "Copy it", "copy that", "copy the post to my clipboard": Watson's last words go on the clipboard (no model call).
 * "Copy this" is left to the app in front (its own Copy, for what's selected there).
 */
export function matchCopy(text: string): boolean {
  return /^copy(?: (?:it|that|them|the (?:post|text|draft|caption|message|description|answer|reply|list|email|poem|bio|note|whole thing|last (?:one|answer|reply))|what you (?:wrote|said)))?(?: (?:to|on|into) (?:my |the )?clipboard)?$/.test(plain(text))
}

/**
 * Text to paste somewhere else (a post, a message): Markdown marks removed, links as their words, list items kept as
 * lines, paragraphs kept.
 */
export function copyableText(markdown: string): string {
  return markdown
    .replace(/```[a-z]*\n?([\s\S]*?)```/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^(\s*)[-*+]\s+/gm, '$1• ')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1$2')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------------- Teleprompter ----------------

/**
 * "Open the teleprompter" (the last script), "teleprompter with my keynote note", "put my speech note on the
 * teleprompter", "close the teleprompter". Words to write first ("write me an intro and put it on the teleprompter")
 * aren't matched: those go to the model, which uses the teleprompter tool.
 */
export function matchPrompter(text: string): { action: 'open'; note?: string } | { action: 'close' } | null {
  const t = plain(text).replace(/\btele ?prompter\b|\bprompter\b/g, 'teleprompter')
  if (!/\bteleprompter\b/.test(t)) return null
  if (/^(?:close|hide|stop|exit|quit|end|dismiss|put away|turn off|shut) (?:the |my )?teleprompter$|^teleprompter off$/.test(t)) return { action: 'close' }
  if (/^(?:(?:open|show|start|bring up|turn on|launch|pull up)(?: up)? )?(?:the |my )?teleprompter(?: again| back)?$/.test(t)) return { action: 'open' }
  const name = (s: string) => s.replace(/^(?:the|my|a)\s+/, '').trim()
  const withNote = /^(?:(?:open|show|start|bring up|pull up|launch)(?: up)? )?(?:the |a )?teleprompter (?:with|for|from|using) (?:my |the )?(.+?) notes?$/.exec(t)
  if (withNote && name(withNote[1])) return { action: 'open', note: name(withNote[1]) }
  const putNote = /^(?:put|load|show|open|read|use) (?:my |the )?(.+?) notes? (?:on|in|into|onto|up on|with) (?:the |my )?teleprompter$/.exec(t)
  if (putNote && name(putNote[1]) && !/\b(?:it|this|that|them|these|those|me)\b/.test(putNote[1])) return { action: 'open', note: name(putNote[1]) }
  return null
}
