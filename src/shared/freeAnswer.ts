// Free answers: easy, low-stakes questions (homework, a definition, "explain…", summarizing the
// screen) go to a free AI chat website instead of Watson's own model. Everything here is pure
// (no Electron), shared by the main process, the renderer and the unit tests.

/** The free chat sites Watson may use, in the default order. Each must be turned on in AI apps. */
export const FREE_PROVIDERS = ['chatgpt', 'gemini', 'perplexity', 'copilot'] as const

/**
 * Where a free question opens when a site has a cleaner way in than its home page. ChatGPT's
 * temporary chat keeps these questions out of the user's chat history (unverified on the live site:
 * if the parameter is ignored it is an ordinary new chat).
 */
export const FREE_URLS: Record<string, string> = { chatgpt: 'https://chatgpt.com/?temporary-chat=true' }

/** The short note typed after the question, so answers come back in a form Watson can draw. */
export const FORMAT_NOTE =
  '(Answer in Markdown. Use LaTeX for math: $…$ inline, $$…$$ on its own line. Use a table when it helps. If a chart would help, add a ```chart block with JSON {"type":"line" or "bar","labels":[…],"series":[{"name":"…","values":[…]}]}.)'

const SCREEN_MAX = 8000

/** What is typed into the free site: the question, the screen's text when asked about it, then the format note. */
export function freePrompt(request: string, screen?: { text: string; of: string }): string {
  const q = request.trim()
  if (!screen?.text.trim()) return `${q}\n\n${FORMAT_NOTE}`
  const text = screen.text.length > SCREEN_MAX ? `${screen.text.slice(0, SCREEN_MAX)}\n[…cut]` : screen.text
  return `${q}\n\nHere is the text on my screen (${screen.of}):\n"""\n${text}\n"""\n\n${FORMAT_NOTE}`
}

// ---------- Which requests go to a free site without asking Watson's model ----------

/** Anything about the user, their Mac, their accounts, or an action: never a free site. */
const PERSONAL =
  /\b(my|mine|me|i|i'm|i've|our|us|we)\b|\b(email|e-mail|mail|text|message|call|send|reply|post|tweet|buy|order|pay|book|delete|remind|reminder|calendar|meeting|schedule|alarm|timer|weather|forecast|stock|price of|news|today|tonight|tomorrow|yesterday|open|play|pause|volume|mute|note|file|folder|password|account|login|log in|sign in|bank|address|phone|contact|near|nearby|directions|watson)\b/i
/** A request that names one of the user's AIs ("ask Grok…") is a hand-off, not a free question. */
const NAMES_AGENT = /\b(ask|tell|have|send (it|this|that) to)\s+(chatgpt|claude|grok|gemini|perplexity|copilot|deepseek|codex|meta ai|le chat)\b/i
/** Math to work out: a verb… */
const MATH_VERB = /\b(solve|simplify|factor(ise|ize)?|expand|integrate|differentiate|derivative|integral|evaluate|calculate|compute|prove|find (the )?(value|roots?|derivative|integral|area|slope|limit|x|y))\b/i
/** …and something that looks like math. */
const MATH_BITS = /[=^√∫∑π]|\d\s*[-+*/×÷]\s*\d|\b\d*[a-z]\s*[\^²³]|\b(sin|cos|tan|log|ln|sqrt|lim)\b|\d+\s*(x|y|n)\b/i
const STEPS = /\bstep[- ]by[- ]step\b/i
const DEFINE = /^(define|definition of|what does .{1,40} mean|what is the (meaning|definition) of|meaning of)\b/i
const EXPLAIN = /^(explain|eli5|explain like i'?m five)\b|^(how|why) (does|do|is|are|did) (?!it\b|that\b|this\b)/i
/** "Summarize what's on my screen", "summarize this page". */
const SCREEN = /^(please )?(summari[sz]e|sum up|tl;?dr|give me (a|the) (summary|gist) of)\b.*\b(my screen|this (page|article|screen|window|document|doc)|what'?s on (my |the )?screen)\b/i

export type FreeRoute = { kind: 'ask' | 'screen' }

/**
 * Picks the requests that clearly need no personal data, tools or actions (so no model call is
 * needed to decide): math to work out, step-by-step explanations, definitions, general "explain"
 * questions, and summarizing the screen. Anything unclear goes to Watson's model, which can still
 * choose a free site itself.
 */
export function freeRoute(text: string): FreeRoute | null {
  const t = text.trim().replace(/[“”]/g, '"')
  if (!t || t.length > 600 || NAMES_AGENT.test(t)) return null
  if (SCREEN.test(t)) return { kind: 'screen' }
  // Math is checked before the personal words: "solve 2x + 3 = 11 for me" is still homework.
  if (MATH_VERB.test(t) && MATH_BITS.test(t)) return { kind: 'ask' }
  // Polite framing isn't personal: "walk me through…", "can you explain…", "for me".
  const plain = t.replace(/\b(step[- ]by[- ]step|for me|please|(walk|show|tell|teach|help) me( through| how| with)?|(can|could|would|will) you)\b/gi, '')
  if (PERSONAL.test(plain)) return null
  if (STEPS.test(t) || DEFINE.test(t) || EXPLAIN.test(t)) return { kind: 'ask' }
  return null
}

/** "Show it on the side" / "keep it in the panel": where the user wants the answer. */
export function placeHint(text: string): 'side' | 'panel' | null {
  if (/\b(on|to) the (side|right)\b|\bside (panel|sheet)\b/i.test(text)) return 'side'
  if (/\b(in|keep it in) the (panel|pill)\b|\bkeep it (small|short|here)\b/i.test(text)) return 'panel'
  return null
}

/** Removes the "show it on the side" words from what is typed into the site. */
export const withoutHint = (text: string) =>
  text.replace(/[,;]?\s*(and )?(show|put|keep|open) it (on|to|in) the (side|right|panel|pill)/gi, '').replace(/\s+([.?!])$/, '$1').trim()

/**
 * A screen that may hold private things (mail, messages, money, passwords, health): its text is
 * never sent to a free website. Watson's own model reads it instead.
 */
export function privateScreen(w: { bundleId?: string; app?: string; title?: string; url?: string }): boolean {
  const id = (w.bundleId ?? '').toLowerCase()
  if (/^(com\.apple\.(mail|mobilesms|ichat|passwords|keychainaccess|health|wallet|facetime|addressbook|contacts)|com\.microsoft\.outlook|com\.agilebits|com\.1password|com\.bitwarden|com\.lastpass|com\.tinyspeck\.slackmacgap|net\.whatsapp|ru\.keepcoder\.telegram|org\.whispersystems|com\.hnc\.discord)/.test(id)) return true
  const words = `${w.app ?? ''} ${w.title ?? ''} ${w.url ?? ''}`.toLowerCase()
  return /\b(inbox|gmail|outlook|mail|messages|whatsapp|telegram|signal|slack|discord|bank|banking|credit card|robinhood|coinbase|paypal|venmo|brokerage|fidelity|schwab|vanguard|password|1password|bitwarden|lastpass|keychain|medical|health|patient|tax return|payroll|ssn|social security)\b/.test(words)
}

// ---------- Where an answer is shown ----------

export type SheetRoute = 'side' | 'panel'

/** Display math, a table, a fenced code or chart block. */
const RICH = /\$\$|\\\[|^\s*\|.*\|\s*$|^```/m
/** Numbered or labelled steps: a multi-step solution. */
const MULTISTEP = /^\s*(\*\*)?(step\s*\d+|\d+[.)])\s/gim

/**
 * Long answers (over ~600 characters or 8 lines), multi-step solutions, display math, tables, code
 * and charts open in the side sheet; short ones stay in the main panel. The user's hint wins.
 */
export function sheetRoute(markdown: string, hint?: SheetRoute | null): SheetRoute {
  if (hint) return hint
  const md = markdown.trim()
  const lines = md.split('\n').filter((l) => l.trim()).length
  if (md.length > 600 || lines > 8) return 'side'
  if (RICH.test(md)) return 'side'
  if ((md.match(MULTISTEP) ?? []).length >= 3) return 'side'
  return 'panel'
}

/** A few words for the main panel's card: what is waiting on the right. */
export function sheetKind(markdown: string): string {
  if ((markdown.match(MULTISTEP) ?? []).length >= 2 || /\bstep\s*\d/i.test(markdown)) return 'Step-by-step solution'
  if (/^```chart/m.test(markdown)) return 'Answer with a chart'
  if (/^\s*\|.*\|\s*$/m.test(markdown)) return 'Answer with a table'
  if (/^```/m.test(markdown)) return 'Answer with code'
  if (/\$\$|\\\[/.test(markdown)) return 'Worked solution'
  return 'Full answer'
}

// ---------- Charts in answers ----------

export type ChartSpec = { type: 'line' | 'bar'; labels: string[]; series: { name: string; values: number[] }[]; title?: string }

/**
 * A ```chart block's JSON: {type, labels, series: [{name, values}]}. Lenient about what sites
 * actually write (single quotes, trailing commas, a lone `data` array, `x`/`y` points). Null when
 * it isn't a usable chart.
 */
export function parseChartBlock(src: string): ChartSpec | null {
  let raw: unknown
  const text = src.trim()
  try {
    raw = JSON.parse(text)
  } catch {
    try {
      raw = JSON.parse(
        text
          .replace(/,\s*([}\]])/g, '$1')
          .replace(/'/g, '"')
          .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":'),
      )
    } catch {
      return null
    }
  }
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/[,%$]/g, '')) : NaN)
  let labels = Array.isArray(o.labels) ? o.labels.map(String) : []
  let series: { name: string; values: number[] }[] = []
  if (Array.isArray(o.series)) {
    series = o.series
      .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object')
      .map((s, i) => {
        if (Array.isArray(s.values)) return { name: String(s.name ?? `Series ${i + 1}`), values: s.values.map(num) }
        if (Array.isArray(s.points) || Array.isArray(s.data)) {
          const pts = (s.points ?? s.data) as unknown[]
          const ys = pts.map((p) => (p && typeof p === 'object' ? num((p as Record<string, unknown>).y) : num(p)))
          if (!labels.length) labels = pts.map((p, j) => (p && typeof p === 'object' && 'x' in p ? String((p as Record<string, unknown>).x) : String(j + 1)))
          return { name: String(s.name ?? `Series ${i + 1}`), values: ys }
        }
        return { name: '', values: [] }
      })
  } else if (Array.isArray(o.data) || Array.isArray(o.values)) {
    series = [{ name: String(o.name ?? o.title ?? ''), values: ((o.data ?? o.values) as unknown[]).map(num) }]
  }
  series = series.filter((s) => s.values.length > 0 && s.values.every((v) => Number.isFinite(v)))
  if (!series.length) return null
  const n = Math.max(...series.map((s) => s.values.length))
  if (n < 2) return null
  if (labels.length < n) labels = [...labels, ...Array.from({ length: n - labels.length }, (_, i) => String(labels.length + i + 1))]
  const type = o.type === 'bar' || o.kind === 'bar' ? 'bar' : 'line'
  return { type, labels: labels.slice(0, n), series: series.slice(0, 6), ...(typeof o.title === 'string' ? { title: o.title } : {}) }
}

// ---------- What Watson says out loud (no model call) ----------

/** LaTeX turned into words a voice can read ("x squared plus 1 over 2"). */
export function speakMath(tex: string): string {
  let s = tex
  for (let i = 0; i < 3; i++) {
    s = s
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, ' $1 over $2 ')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, ' the square root of $1 ')
      .replace(/\{([^{}]*)\}/g, '$1')
  }
  return s
    .replace(/\^\s*2\b/g, ' squared')
    .replace(/\^\s*3\b/g, ' cubed')
    .replace(/\^\s*\(?([\w-]+)\)?/g, ' to the $1')
    .replace(/_\s*(\w)/g, ' sub $1')
    .replace(/\\(cdot|times)/g, ' times ')
    .replace(/\\div/g, ' divided by ')
    .replace(/\\pm/g, ' plus or minus ')
    .replace(/\\(le|leq)\b/g, ' at most ')
    .replace(/\\(ge|geq)\b/g, ' at least ')
    .replace(/\\(neq|ne)\b/g, ' is not ')
    .replace(/\\(approx)\b/g, ' about ')
    .replace(/\\pi\b/g, ' pi ')
    .replace(/\\infty\b/g, ' infinity ')
    .replace(/\\(left|right|quad|qquad|,|;|!|displaystyle|text|mathrm|mathbf|operatorname)/g, ' ')
    .replace(/\\([a-zA-Z]+)/g, ' $1 ')
    .replace(/=/g, ' equals ')
    .replace(/\+/g, ' plus ')
    .replace(/([\w)])\s*-\s*(?=[\w(\\])/g, '$1 minus ')
    .replace(/(^|[\s(=])-\s*(?=[\w(\\])/g, '$1minus ')
    .replace(/\s*\*\s*/g, ' times ')
    .replace(/[{}\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Markdown and LaTeX as plain speech: code, tables and charts dropped, math read as words. */
export function speakable(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m: string) => ` ${speakMath(m)}. `)
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => ` ${speakMath(m)}. `)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => speakMath(m))
    .replace(/\$([^$\n]+?)\$/g, (_, m: string) => speakMath(m))
    .split('\n')
    .filter((l) => !/^\s*\|/.test(l) && !/^\s*(-{3,}|\*{3,})\s*$/.test(l))
    .map((l) => l.replace(/^\s*(#{1,6}\s+|>\s*|[-*•]\s+|\d+[.)]\s+)/, ''))
    .join('\n')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\s][^*]*)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** The first sentence or two of an answer, to say out loud (at most `max` characters). */
export function spokenLead(markdown: string, max = 220): string {
  const lines = speakable(markdown)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  // A heading-like first line ("Solution") says nothing; prefer a line that is a sentence.
  const body = lines.find((l) => l.split(/\s+/).length >= 4) ?? lines[0] ?? ''
  const sentences = body.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [body]
  let out = ''
  let n = 0
  for (const s of sentences) {
    const next = `${out}${s}`.trim()
    if (out && next.length > max) break
    out = `${next} `
    if (++n >= 2 || out.length > max * 0.6) break
  }
  out = out.trim()
  if (out.length > max) out = `${out.slice(0, max).replace(/\s+\S*$/, '')}…`
  return out.replace(/:$/, '.')
}
