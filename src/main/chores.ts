// Brain tools for routines, the Mac check-up, tidying the Desktop and planning the week. Kept out of
// brain.ts: it only lists CHORE_TOOLS and hands calls here. Anything that deletes, moves files or
// changes the calendar goes through the host's confirm() first.
import type Anthropic from '@anthropic-ai/sdk'
import { app } from 'electron'
import path from 'node:path'
import { z } from 'zod'
import type { Block, BriefData, Routine, RoutineStepKind, Settings, TidyData, WeekData } from '@shared/types'
import { findRoutine, makeStep, MARKET_SYMBOLS, NEWS_SOURCES, NEWS_TOPICS, SPORTS_LEAGUES, STEP_KINDS, STEPS } from '@shared/routines'
import { describeSchedule } from '@shared/schedule'
import type { Helper } from './helper'
import { routines } from './routines'
import { applyFixes, desktopDir, diagnose, healthBlock, healthForModel, lastHealth } from './tuneup'
import { applyTidy, groupsOf, planTidy, readUndo, scanDesktop, undoTidy, type TidyPlan } from './desktopTidy'
import { addBlocks as addWeekBlocks, currentPlan, editPlan, planForModel, planWeek, undoAdded } from './weekPlanner'

export type ChoreHost = {
  helper: Helper
  settings: Settings
  addBlocks: (blocks: Block[], meta?: { title?: string; subtitle?: string }) => void
  /** Swap a block on screen (the panel, and pinned copies). */
  replace: (match: (b: Block) => boolean, next: Block) => void
  confirm: (title: string, body: string, actionLabel: string) => Promise<boolean>
  activity: (text: string) => string
  finishActivity: (id: string, ok: boolean) => void
  runningApps: () => Promise<{ name: string; bundleId: string }[]>
  /** Runs a routine's steps (brief.ts); the brief is drawn by the caller. */
  runSteps: (r: Routine) => Promise<{ brief: BriefData; spoken: string }>
  /** One planning call to the model (JSON back). */
  ask: (prompt: string) => Promise<string>
}

const STEP_ENUM = STEP_KINDS as unknown as [RoutineStepKind, ...RoutineStepKind[]]

export const CHORE_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'routine',
    description:
      'Routines: a named list of steps run by a key phrase, the dashboard or a schedule (the Daily brief: greeting, weather, calendar, reminders, headlines; optional stocks, sports, quote, unread mail; action steps: dark/light mode, volume, mute, display off, open/quit an app, say words). run: runs it now and shows the brief. list. create: name + steps (+ phrases). update: name of the routine (default Daily brief) + what changes ("add the stock market to my brief" = enable_steps ["stocks"]). delete. Saying a routine\'s phrase alone already runs it without you.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['run', 'list', 'create', 'update', 'delete'] },
        name: { type: 'string', description: 'Which routine (create: its name)' },
        new_name: { type: 'string' },
        add_phrases: { type: 'array', items: { type: 'string' } },
        remove_phrases: { type: 'array', items: { type: 'string' } },
        steps: { type: 'array', description: 'create: the steps in order', items: { type: 'object', properties: { kind: { type: 'string', enum: STEP_KINDS }, value: { type: 'string', description: 'volume 0-100, app name, or words to say' } }, required: ['kind'] } },
        enable_steps: { type: 'array', items: { type: 'string', enum: STEP_KINDS }, description: 'Turn on (added if missing)' },
        disable_steps: { type: 'array', items: { type: 'string', enum: STEP_KINDS } },
        order: { type: 'array', items: { type: 'string', enum: STEP_KINDS }, description: 'New order of steps (others keep their place after these)' },
        schedule: { type: 'object', properties: { time: { type: 'string', description: 'HH:mm 24 h' }, repeat: { type: 'string', enum: ['daily', 'weekdays', 'weekends'] }, off: { type: 'boolean' } } },
        news_topics: { type: 'array', items: { type: 'string', enum: NEWS_TOPICS.map((t) => t.id) } },
        news_sources: { type: 'array', items: { type: 'string', enum: NEWS_SOURCES.map((s) => s.id) } },
        stock_symbols: { type: 'array', items: { type: 'string' }, description: 'Tickers; "the market" = ^GSPC ^IXIC ^DJI' },
        sports_league: { type: 'string', enum: SPORTS_LEAGUES.map((l) => l.id) },
        sports_team: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    name: 'mac_tuneup',
    description:
      'Make this Mac faster: "my computer is slow", "optimize/speed up my Mac", "improve performance", "why is my Mac hot/laggy", "free up memory/space". Watson does this itself, never says it can\'t. diagnose: checks CPU and memory hogs, memory, disk space, uptime, Trash, app caches and login items, and shows a Mac health card where the user ticks fixes (quit a heavy app, quit apps with no windows open, Chrome\'s Memory Saver that sleeps unused tabs without closing them, empty Trash, clear caches, restart). keep: apps the user said not to close ("without closing my Chrome tabs" → ["Google Chrome"]); they are never offered. fix: does the fixes the user asked for by id from the card (quit:<App>, quit_idle, memory_saver, empty_trash, clear_caches, restart); Watson asks them to confirm first. Never run fix unless the user asked for that fix. Never change volume or settings for this.',
    input_schema: {
      type: 'object',
      properties: { action: { type: 'string', enum: ['diagnose', 'fix'] }, fixes: { type: 'array', items: { type: 'string' } }, keep: { type: 'array', items: { type: 'string' }, description: 'Apps not to close, in the user\'s words' } },
      required: ['action'],
    },
  },
  {
    name: 'tidy_desktop',
    description:
      '"Organize/clean up my desktop": sorts the files on the Desktop into folders there (Screenshots, Images, PDFs, Documents, Videos, Audio, Archives, Code, Apps & Installers, Other), shows a preview and asks the user before moving anything. Nothing is deleted. plan (with archive_older_than_days for "put old stuff in an Archive folder", screenshots_by_month) or undo ("undo that", "put my desktop back").',
    input_schema: {
      type: 'object',
      properties: { action: { type: 'string', enum: ['plan', 'undo'] }, archive_older_than_days: { type: 'number' }, screenshots_by_month: { type: 'boolean' } },
      required: ['action'],
    },
  },
  {
    name: 'plan_week',
    description:
      '"Plan my week", "help me fit in study time": reads the next 7 days of the user\'s calendar and dated reminders on this Mac and proposes a few time blocks around them (shown on a card; nothing is added until the user picks). Only for a user with no personal agent: with one, planning goes to the agent that sees their calendar. plan: goals = what the user wants to fit in, in their words. edit: changes to proposed blocks by id ("move the gym to Thursday": new start/end "YYYY-MM-DDTHH:mm", or remove). add: block ids or ["all"] the user chose (Watson confirms, then adds them to a "Watson" calendar). undo: removes the blocks just added.',
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['plan', 'edit', 'add', 'undo'] },
        goals: { type: 'string' },
        changes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, title: { type: 'string' }, remove: { type: 'boolean' } }, required: ['id'] } },
        ids: { type: 'array', items: { type: 'string' } },
      },
      required: ['action'],
    },
  },
]

export const CHORE_NAMES = new Set(CHORE_TOOLS.map((t) => t.name))

const RoutineInput = z.object({
  action: z.enum(['run', 'list', 'create', 'update', 'delete']),
  name: z.string().optional(),
  new_name: z.string().optional(),
  add_phrases: z.array(z.string()).optional(),
  remove_phrases: z.array(z.string()).optional(),
  steps: z.array(z.object({ kind: z.enum(STEP_ENUM), value: z.string().optional() })).optional(),
  enable_steps: z.array(z.enum(STEP_ENUM)).optional(),
  disable_steps: z.array(z.enum(STEP_ENUM)).optional(),
  order: z.array(z.enum(STEP_ENUM)).optional(),
  schedule: z.object({ time: z.string().optional(), repeat: z.enum(['daily', 'weekdays', 'weekends']).optional(), off: z.boolean().optional() }).optional(),
  news_topics: z.array(z.string()).optional(),
  news_sources: z.array(z.string()).optional(),
  stock_symbols: z.array(z.string()).optional(),
  sports_league: z.string().optional(),
  sports_team: z.string().optional(),
})
const TuneupInput = z.object({ action: z.enum(['diagnose', 'fix']), fixes: z.array(z.string()).optional(), keep: z.array(z.string()).optional() })
const TidyInput = z.object({ action: z.enum(['plan', 'undo']), archive_older_than_days: z.number().optional(), screenshots_by_month: z.boolean().optional() })
const WeekInput = z.object({
  action: z.enum(['plan', 'edit', 'add', 'undo']),
  goals: z.string().optional(),
  changes: z.array(z.object({ id: z.string(), start: z.string().optional(), end: z.string().optional(), title: z.string().optional(), remove: z.boolean().optional() })).optional(),
  ids: z.array(z.string()).optional(),
})

const describe = (r: Routine) =>
  `${r.name}: phrases ${r.phrases.map((p) => `"${p}"`).join(', ') || 'none'}; steps ${r.steps.map((s) => `${s.kind}${s.enabled ? '' : ' (off)'}`).join(', ')}; ${r.schedule.enabled ? describeSchedule(r.schedule.time, r.schedule.repeat, r.nextAt ?? Date.now()) : 'no schedule'}`

/** Applies the model's "update" to a routine. */
function updated(r: Routine, a: z.infer<typeof RoutineInput>): Routine {
  const next: Routine = structuredClone(r)
  if (a.new_name?.trim()) next.name = a.new_name.trim()
  if (a.add_phrases?.length) next.phrases.push(...a.add_phrases)
  if (a.remove_phrases?.length) next.phrases = next.phrases.filter((p) => !a.remove_phrases!.some((x) => x.toLowerCase().replace(/[^a-z ]/g, '') === p.toLowerCase().replace(/[^a-z ]/g, '')))
  for (const k of a.enable_steps ?? []) {
    const s = next.steps.find((x) => x.kind === k)
    if (s) s.enabled = true
    else next.steps.push(makeStep(k))
  }
  for (const k of a.disable_steps ?? []) next.steps.filter((x) => x.kind === k).forEach((s) => (s.enabled = false))
  if (a.order?.length) {
    const first = a.order.map((k) => next.steps.find((s) => s.kind === k)).filter((s): s is NonNullable<typeof s> => Boolean(s))
    next.steps = [...first, ...next.steps.filter((s) => !first.includes(s))]
  }
  if (a.schedule) next.schedule = a.schedule.off ? { ...next.schedule, enabled: false } : { enabled: true, time: a.schedule.time ?? next.schedule.time, repeat: a.schedule.repeat ?? (next.schedule.repeat === 'once' ? 'daily' : next.schedule.repeat) }
  const step = (k: RoutineStepKind) => {
    let s = next.steps.find((x) => x.kind === k)
    if (!s) next.steps.push((s = makeStep(k)))
    s.enabled = true
    return s
  }
  if (a.news_topics?.length || a.news_sources?.length) {
    const s = step('news')
    if (a.news_topics?.length) s.topics = a.news_topics as typeof s.topics
    if (a.news_sources?.length) s.sources = a.news_sources
  }
  if (a.stock_symbols?.length) step('stocks').symbols = a.stock_symbols.some((x) => /market|index/i.test(x)) ? [...MARKET_SYMBOLS] : a.stock_symbols
  if (a.sports_league || a.sports_team) {
    const s = step('sports')
    if (a.sports_league) s.league = a.sports_league
    if (a.sports_team !== undefined) s.team = a.sports_team
  }
  return next
}

const undoLog = () => path.join(app.getPath('userData'), 'desktop-undo.json')
let tidyPlan: { id: string; plan: TidyPlan } | null = null

export function tidyBlock(d: TidyData): Block {
  return { type: 'tidy', data: d }
}

/** Puts the Desktop back (Undo button or "undo that"). */
export function undoDesktop(host: Pick<ChoreHost, 'replace'>, cardId?: string): string {
  const log = readUndo(undoLog())
  if (!log) return 'There is no desktop tidy to undo.'
  // Undo on an older card must not put back a newer tidy.
  if (cardId && cardId !== log.id) return 'Only the latest desktop tidy can be undone.'
  const r = undoTidy(undoLog())
  if (!r) return 'There is no desktop tidy to undo.'
  host.replace((b) => b.type === 'tidy' && b.data.id === log.id, { type: 'tidy', data: { id: log.id, state: 'undone', groups: [], total: r.restored, left: 0, summary: `Put ${r.restored} file${r.restored === 1 ? '' : 's'} back${r.renamed ? ` (${r.renamed} renamed, a new file had its name)` : ''}${r.missing ? `; ${r.missing} had moved` : ''}.` } })
  console.log(`[watson] desktop tidy undone: ${r.restored} back`)
  return `Put ${r.restored} files back where they were.${r.missing ? ` ${r.missing} were no longer in their folders.` : ''}`
}

/** The week card's "Add" (or the model's add): one confirmation, then into the Watson calendar. */
export async function addWeek(ids: string[] | 'all', host: Pick<ChoreHost, 'helper' | 'confirm' | 'replace'>, planId?: string): Promise<string> {
  const p = currentPlan()
  if (!p) return 'There is no week plan yet.'
  // An older card's Add: its block ids would match the newer plan's.
  if (planId && planId !== p.data.id) return 'That plan was replaced by a newer one. Use the newest week card.'
  const done = new Set(p.data.added ?? [])
  const picked = p.blocks.filter((b) => (ids === 'all' || ids.includes(b.id) || ids.includes('all')) && !done.has(b.id))
  if (!picked.length) return done.size ? 'Those blocks are already in your calendar. Nothing more was added.' : 'None of those blocks is in the plan. Nothing was added.'
  const day = (ms: number) => new Date(ms).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  const ok = await host.confirm(`Add ${picked.length} event${picked.length === 1 ? '' : 's'} to your calendar?`, `${picked.map((b) => `• ${b.title}, ${day(b.start)}`).join('\n')}\nThey go in a “Watson” calendar, easy to remove.`, 'Add')
  if (!ok) return 'The user said no; nothing was added.'
  const { added, calendar } = await addWeekBlocks(host.helper, picked.map((b) => b.id))
  host.replace((b) => b.type === 'week' && b.data.id === p.data.id, { type: 'week', data: p.data })
  console.log(`[watson] week plan: added ${added.length} blocks`)
  return `Added ${added.length} event${added.length === 1 ? '' : 's'} to the ${calendar} calendar.`
}

export async function undoWeek(host: Pick<ChoreHost, 'helper' | 'replace'>): Promise<string> {
  const n = await undoAdded(host.helper)
  const p = currentPlan()
  if (p) host.replace((b) => b.type === 'week' && b.data.id === p.data.id, { type: 'week', data: p.data as WeekData })
  return n ? `Removed the ${n} event${n === 1 ? '' : 's'} I added.` : 'There was nothing of mine to remove.'
}

export async function runChore(name: string, input: unknown, host: ChoreHost): Promise<string> {
  switch (name) {
    case 'routine': {
      const a = RoutineInput.parse(input)
      const all = routines.list()
      if (a.action === 'list') {
        host.addBlocks([{ type: 'list', items: all.map((r) => ({ title: r.name, detail: r.phrases.join(' · '), meta: `${r.steps.filter((s) => s.enabled).length} steps` })) }], { title: 'Routines' })
        return all.map(describe).join('\n') || 'No routines.'
      }
      if (a.action === 'create') {
        if (!a.name?.trim()) throw new Error('A routine needs a name.')
        const steps = (a.steps ?? []).map((s) => makeStep(s.kind, true, s.value !== undefined ? { value: s.value } : {}))
        if (!steps.length) throw new Error('A routine needs at least one step.')
        const r = routines.save({ name: a.name, phrases: a.add_phrases?.length ? a.add_phrases : [a.name], steps, schedule: { enabled: false, time: '07:30', repeat: 'daily' } })
        const withSchedule = a.schedule ? routines.save(updated(r, a)) : r
        return `Created. ${describe(withSchedule)}. It shows in the dashboard under Automations.`
      }
      const r = findRoutine(a.name ?? 'Daily brief', all) ?? (a.name ? null : all[0])
      if (!r) return `No routine called "${a.name}". Routines: ${all.map((x) => x.name).join(', ')}.`
      if (a.action === 'delete') {
        const ok = await host.confirm(`Delete the routine “${r.name}”?`, 'Its phrases will stop working.', 'Delete')
        if (!ok) return 'The user said no; nothing was deleted.'
        routines.remove(r.id)
        return `Deleted ${r.name}.`
      }
      if (a.action === 'update') {
        const saved = routines.save(updated(r, a))
        host.addBlocks([{ type: 'list', items: saved.steps.map((s) => ({ title: STEPS[s.kind].label, meta: s.enabled ? 'On' : 'Off', detail: s.value })) }], { title: saved.name, subtitle: saved.phrases.join(' · ') })
        return `Saved. ${describe(saved)}.`
      }
      const act = host.activity(r.name)
      try {
        const { brief, spoken } = await host.runSteps(r)
        host.addBlocks([{ type: 'brief', data: brief }], { title: r.name })
        host.finishActivity(act, true)
        return `Shown on the brief card. Say this, as it is: ${spoken}`
      } catch (e) {
        host.finishActivity(act, false)
        throw e
      }
    }
    case 'mac_tuneup': {
      const a = TuneupInput.parse(input)
      if (a.action === 'fix' && lastHealth()) {
        return applyFixes(a.fixes ?? [], host, (d) => host.replace((b) => b.type === 'health' && b.data.id === d.id, { type: 'health', data: healthBlock(d) }))
      }
      const act = host.activity('Checking your Mac')
      try {
        const d = await diagnose(host.runningApps, a.keep ?? [])
        host.addBlocks([{ type: 'health', data: healthBlock(d) }], { title: 'Mac health' })
        host.finishActivity(act, true)
        return healthForModel(d)
      } catch (e) {
        host.finishActivity(act, false)
        throw e
      }
    }
    case 'tidy_desktop': {
      const a = TidyInput.parse(input)
      if (a.action === 'undo') return undoDesktop(host)
      const dir = desktopDir()
      const entries = scanDesktop(dir)
      const plan = planTidy(entries, { archiveDays: a.archive_older_than_days, screenshotsByMonth: a.screenshots_by_month })
      if (!plan.moves.length) return 'The Desktop is already tidy: no loose files to sort.'
      const id = `t${Date.now().toString(36)}`
      tidyPlan = { id, plan }
      const groups = groupsOf(plan)
      host.addBlocks([tidyBlock({ id, state: 'preview', groups, total: plan.moves.length, left: plan.left })], { title: 'Tidy the Desktop' })
      const n = plan.moves.length
      const ok = await host.confirm(`Organize ${n} file${n === 1 ? '' : 's'} on your Desktop?`, `Into ${groups.length} folder${groups.length === 1 ? '' : 's'} on the Desktop. Nothing is deleted, and Undo puts everything back.`, 'Organize')
      if (!ok || tidyPlan?.id !== id) {
        host.replace((b) => b.type === 'tidy' && b.data.id === id, tidyBlock({ id, state: 'cancelled', groups, total: n, left: plan.left }))
        return 'The user said no; nothing was moved.'
      }
      const log = applyTidy(dir, plan, undoLog(), id)
      const moved = log.moves.length
      const summary = `Moved ${moved} file${moved === 1 ? '' : 's'} into ${groups.map((g) => g.folder).join(', ')}.`
      host.replace((b) => b.type === 'tidy' && b.data.id === id, tidyBlock({ id, state: 'done', groups, total: moved, left: plan.left, summary }))
      console.log(`[watson] desktop tidied: ${moved} files, ${groups.length} folders`)
      return `${summary} The user can say "undo that" or press Undo.`
    }
    case 'plan_week': {
      const a = WeekInput.parse(input)
      if (a.action === 'undo') return undoWeek(host)
      if (a.action === 'add') return addWeek(a.ids?.length ? a.ids : 'all', host)
      if (a.action === 'edit') {
        const { plan, problems } = editPlan(a.changes ?? [])
        // Each turn starts with an empty panel: the changed card is shown again.
        host.addBlocks([{ type: 'week', data: plan.data }], { title: 'Your week' })
        return planForModel(plan) + (problems.length ? ` Not changed: ${problems.join('; ')}` : '')
      }
      const act = host.activity('Planning your week')
      try {
        const plan = await planWeek(a.goals ?? '', { helper: host.helper, settings: host.settings, ask: host.ask })
        host.addBlocks([{ type: 'week', data: plan.data }], { title: 'Your week' })
        host.finishActivity(act, true)
        return planForModel(plan)
      } catch (e) {
        host.finishActivity(act, false)
        throw e
      }
    }
  }
  throw new Error(`Unknown tool ${name}`)
}
