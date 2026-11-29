// Running a routine: each enabled step gathers its facts (all local or free sources, in parallel)
// or does its thing on the Mac. The result is one "brief" panel block and a short spoken version
// written from a template here; only the headlines may get one small model call to be summed up.
import type { BriefData, BriefLine, BriefSection, Routine, RoutineStep, Settings } from '@shared/types'
import { STEPS } from '@shared/routines'
import { ago } from '@shared/rss'
import { skyLabel } from '@shared/weather'
import type { Helper } from './helper'
import { weatherHere } from './location'
import { getCalendar, getReminders } from './tools/calendar'
import { getStock } from './tools/stocks'
import { unreadMail } from './tools/mail'
import { macControl } from './tools/mac'
import { asString, osascript, runOs } from './tools/os'
import { headlines, scores } from './news'

export type BriefDeps = {
  helper: Helper
  settings: Settings
  /** One small model call: headlines → 2–3 spoken sentences. Null when it can't (no key, over budget). */
  summarize?: (titles: string[]) => Promise<string | null>
  /** One suggestion from Watson's Brain, offered once, as the last spoken line of a greeting brief. */
  suggestion?: () => string | null
  now?: Date
}

const QUOTES: [string, string][] = [
  ['The secret of getting ahead is getting started.', 'Mark Twain'],
  ['Well begun is half done.', 'Aristotle'],
  ['It always seems impossible until it’s done.', 'Nelson Mandela'],
  ['Simplicity is the ultimate sophistication.', 'Leonardo da Vinci'],
  ['Energy and persistence conquer all things.', 'Benjamin Franklin'],
  ['The best way out is always through.', 'Robert Frost'],
  ['Do what you can, with what you have, where you are.', 'Theodore Roosevelt'],
  ['Quality is not an act, it is a habit.', 'Aristotle'],
  ['Little by little, one travels far.', 'J. R. R. Tolkien'],
  ['What we think, we become.', 'The Buddha'],
  ['Be not afraid of going slowly; be afraid only of standing still.', 'Chinese proverb'],
  ['The future depends on what you do today.', 'Mahatma Gandhi'],
  ['Action is the foundational key to all success.', 'Pablo Picasso'],
  ['A goal without a plan is just a wish.', 'Antoine de Saint-Exupéry'],
  ['Whatever you are, be a good one.', 'Abraham Lincoln'],
  ['Luck is what happens when preparation meets opportunity.', 'Seneca'],
  ['Nothing will work unless you do.', 'Maya Angelou'],
  ['You miss one hundred percent of the shots you don’t take.', 'Wayne Gretzky'],
  ['The way to get started is to quit talking and begin doing.', 'Walt Disney'],
  ['Courage is grace under pressure.', 'Ernest Hemingway'],
  ['If you want to go fast, go alone. If you want to go far, go together.', 'African proverb'],
]

const INDEX_NAMES: Record<string, string> = { '^GSPC': 'S&P 500', '^IXIC': 'Nasdaq', '^DJI': 'Dow' }

/** "Good morning, sir." — by the hour, with the form of address from Settings. */
export function greetingFor(now: Date, s: Pick<Settings, 'address' | 'userName'>): string {
  const h = now.getHours()
  const part = h < 5 ? 'evening' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'
  const who = s.address === 'sir' ? ', sir' : s.address === 'maam' ? ', ma’am' : s.address === 'name' && s.userName.trim() ? `, ${s.userName.trim()}` : ''
  return `Good ${part}${who}.`
}

const time = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

type Gathered = { section: BriefSection; spoken: string; titles?: string[] }

async function gather(step: RoutineStep, d: BriefDeps, now: Date): Promise<Gathered | null> {
  const title = STEPS[step.kind].label
  switch (step.kind) {
    case 'greeting': {
      const date = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
      return { section: { kind: 'greeting', title: 'Greeting', text: `${time(now.getTime())} · ${date}` }, spoken: `${greetingFor(now, d.settings)} It’s ${time(now.getTime())} on ${date}.` }
    }
    case 'weather': {
      const { data: w } = await weatherHere(d.settings.units)
      const sky = skyLabel(w.now.code, w.now.isDay)
      const rain = w.today.rainChance >= 30 ? ` There’s a ${w.today.rainChance}% chance of rain, so take an umbrella.` : ''
      return {
        section: { kind: 'weather', title: w.place, lines: [{ title: `${w.now.temp}° · ${sky}`, detail: `High ${w.today.high}° · Low ${w.today.low}°`, meta: `${w.today.rainChance}% rain`, tone: w.today.rainChance >= 50 ? 'warn' : undefined }] },
        spoken: `In ${w.place} it’s ${w.now.temp} degrees and ${sky.toLowerCase()}, with a high of ${w.today.high} and a low of ${w.today.low}.${rain}`,
      }
    }
    case 'calendar': {
      const c = await getCalendar(d.helper, 'today')
      const ahead = (c.days[0]?.events ?? []).filter((e) => e.end > now.getTime())
      const lines: BriefLine[] = ahead.slice(0, 5).map((e) => ({ title: e.title, meta: e.allDay ? 'All day' : time(e.start), detail: e.location }))
      const first = ahead.find((e) => !e.allDay)
      return {
        section: { kind: 'calendar', title: 'Today', lines, text: ahead.length ? undefined : 'Nothing else on your calendar' },
        spoken: ahead.length ? `You have ${plural(ahead.length, 'event')} ahead today${first ? `, starting with ${first.title} at ${time(first.start)}` : ''}.` : 'Your calendar is clear for the rest of the day.',
      }
    }
    case 'reminders': {
      const r = await getReminders(d.helper)
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
      const due = r.items.filter((i) => i.due && i.due < end).sort((a, b) => (a.due ?? 0) - (b.due ?? 0))
      const lines: BriefLine[] = due.slice(0, 5).map((i) => ({ title: i.title, meta: i.due! < now.getTime() - 3_600_000 ? 'Overdue' : time(i.due!), tone: i.due! < now.getTime() - 3_600_000 ? 'warn' : undefined, detail: i.list }))
      const late = due.filter((i) => i.due! < now.getTime() - 3_600_000).length
      return {
        section: { kind: 'reminders', title: 'Reminders', lines, text: due.length ? undefined : 'Nothing due today' },
        spoken: !due.length
          ? ''
          : late === due.length
            ? `${plural(due.length, 'reminder')} ${due.length === 1 ? 'is' : 'are'} overdue${due.length > 1 ? `, including ${due[0].title}` : `: ${due[0].title}`}.`
            : `${plural(due.length, 'reminder')} ${due.length === 1 ? 'is' : 'are'} due today${late ? ` (${late} overdue)` : ''}${due.length > 1 ? `, including ${due[0].title}` : `: ${due[0].title}`}.`,
      }
    }
    case 'news': {
      const items = await headlines(step.topics ?? ['top'], step.sources ?? ['bbc'], step.count ?? 5)
      const lines: BriefLine[] = items.map((h) => ({ title: h.title, meta: [h.source, ago(h.at, now.getTime())].filter(Boolean).join(' · '), url: h.url }))
      return { section: { kind: 'news', title: 'Headlines', lines, text: items.length ? undefined : 'No new headlines' }, spoken: '', titles: step.summarize === false ? undefined : items.map((h) => h.title) }
    }
    case 'stocks': {
      const got = await Promise.all((step.symbols ?? []).map((s) => getStock(s, '1D').catch(() => null)))
      const ok = got.filter((x): x is NonNullable<typeof x> => Boolean(x))
      if (!ok.length) throw new Error('Couldn’t get prices.')
      const name = (s: { symbol: string; name: string }) => INDEX_NAMES[s.symbol] ?? s.symbol
      const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`
      return {
        section: { kind: 'stocks', title: 'Markets', lines: ok.map((s) => ({ title: name(s), meta: pct(s.changePct), detail: s.price.toLocaleString('en-US', { maximumFractionDigits: 2 }), tone: s.changePct >= 0 ? 'up' : 'down' })) },
        spoken: ok.slice(0, 3).map((s) => `${INDEX_NAMES[s.symbol] ? `the ${INDEX_NAMES[s.symbol]}` : s.symbol} is ${s.changePct >= 0 ? 'up' : 'down'} ${Math.abs(s.changePct).toFixed(1)}%`).join(', ').replace(/^./, (c) => c.toUpperCase()) + '.',
      }
    }
    case 'sports': {
      const games = await scores(step.league ?? 'nfl', step.team ?? '')
      return {
        section: { kind: 'sports', title: step.team?.trim() || 'Scores', lines: games.map((g) => ({ title: g.name, meta: g.line })), text: games.length ? undefined : 'No games right now' },
        spoken: games.length ? games[0].spoken : '',
      }
    }
    case 'quote': {
      const day = Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 0).getTime()) / 86_400_000)
      const [q, who] = QUOTES[day % QUOTES.length]
      return { section: { kind: 'quote', title: 'Quote of the day', text: `“${q}” — ${who}` }, spoken: `Today’s quote, from ${who}: ${q}` }
    }
    case 'mail': {
      const m = await unreadMail()
      return {
        section: { kind: 'mail', title: 'Mail', lines: m.messages.slice(0, 3).map((x) => ({ title: x.subject, detail: x.sender })), text: m.unread ? undefined : 'No unread mail' },
        spoken: m.unread ? `You have ${plural(m.unread, 'unread email')}${m.messages[0] ? `, the newest from ${m.messages[0].sender.replace(/\s*<.*$/, '')}` : ''}.` : '',
      }
    }
    default:
      return doAction(step, title)
  }
}

/** Action steps (dark mode, volume, apps, words to say). */
async function doAction(step: RoutineStep, title: string): Promise<Gathered> {
  const v = step.value?.trim() ?? ''
  const done = (line: string, spoken: string): Gathered => ({ section: { kind: step.kind, title, lines: [{ title: line }] }, spoken })
  switch (step.kind) {
    case 'dark_mode':
    case 'light_mode':
    case 'mute':
    case 'sleep_display':
      await macControl(step.kind)
      return done(title, step.kind === 'dark_mode' ? 'Dark mode is on.' : step.kind === 'light_mode' ? 'Light mode is on.' : step.kind === 'mute' ? 'The Mac is muted.' : '')
    case 'volume': {
      const n = Math.max(0, Math.min(100, Math.round(Number(v) || 30)))
      await macControl('volume', n)
      return done(`Volume ${n}%`, `Volume is at ${n} percent.`)
    }
    case 'open_app':
      if (!v) throw new Error('No app named.')
      await runOs('/usr/bin/open', ['-a', v])
      return done(`Opened ${v}`, `I’ve opened ${v}.`)
    case 'quit_app':
      if (!v) throw new Error('No app named.')
      await osascript(`tell application ${asString(v)} to quit`)
      return done(`Quit ${v}`, `I’ve quit ${v}.`)
    case 'say':
      return { section: { kind: 'say', title: 'Note', text: v }, spoken: v }
    default:
      throw new Error('Unknown step')
  }
}

/** Runs the routine's enabled steps; returns the panel block and what to say. */
export async function runRoutineSteps(r: Routine, d: BriefDeps): Promise<{ brief: BriefData; spoken: string }> {
  const now = d.now ?? new Date()
  const steps = r.steps.filter((s) => s.enabled)
  // Information in parallel; actions one after another, in order (after the facts are in).
  const info = await Promise.all(
    steps.map((s) =>
      STEPS[s.kind].action
        ? Promise.resolve(null)
        : gather(s, d, now).catch((e: unknown) => ({ section: { kind: s.kind, title: STEPS[s.kind].label, error: shortError(e) }, spoken: '' }) as Gathered),
    ),
  )
  const results: (Gathered | null)[] = []
  for (let i = 0; i < steps.length; i++) {
    if (!STEPS[steps[i].kind].action) results.push(info[i])
    else results.push(await doAction(steps[i], STEPS[steps[i].kind].label).catch((e: unknown) => ({ section: { kind: steps[i].kind, title: STEPS[steps[i].kind].label, error: shortError(e) }, spoken: '' })))
  }
  const news = results.find((x) => x?.titles?.length)
  if (news?.titles) {
    const said = await d.summarize?.(news.titles.slice(0, 8)).catch(() => null)
    news.spoken = said?.trim() || `In the news: ${news.titles.slice(0, 2).map((t) => t.replace(/[.!?]$/, '')).join('; ')}.`
  }
  const sections = results.filter((x): x is Gathered => Boolean(x)).map((x) => x.section).filter((s) => s.kind !== 'greeting')
  const greeting = results.find((x) => x?.section.kind === 'greeting')
  let spoken = results
    .map((x) => x?.spoken ?? '')
    .filter(Boolean)
    .join(' ')
  if (greeting && spoken) {
    let idea: string | null = null
    try {
      idea = d.suggestion?.()?.trim() || null
    } catch {
      idea = null
    }
    if (idea) spoken += ` One idea: ${idea.replace(/[.!?]?$/, '.')}`
  }
  const failed = sections.filter((s) => s.error).length
  return {
    brief: {
      routine: r.name,
      greeting: greeting ? greetingFor(now, d.settings).replace(/\.$/, '') : r.name,
      date: now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
      sections,
      at: now.getTime(),
    },
    spoken: spoken || (failed ? `I couldn’t get everything for ${r.name}; the details are on screen.` : `${r.name} is done.`),
  }
}

const shortError = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 120)
