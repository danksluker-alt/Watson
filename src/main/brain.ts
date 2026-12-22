// Watson's brain: picks a model, gives it tools, streams the answer.
//
// Cost rules (you're on a budget):
//   - Claude Haiku 5.5 answers by default; Claude Sonnet 5.5 only for requests
//     that look like they need real reasoning ("explain", "compare", long asks).
//   - Only the last few exchanges are sent, as plain text.
//   - Widgets (weather, stocks, Spotify) are drawn locally from free data;
//     the model only sees a one-line summary of them.
import { freshHistory } from '../shared/conversation'
import { planRun, prewarmPlan } from './claudePlan'
import { agentLinksLine, partnerLinksLine } from './connections'
import type { PlanContent, PlanToolDef } from './planSocket'
import { hideSecrets, withoutSecrets } from '../shared/secrets'
import Anthropic from '@anthropic-ai/sdk'
import { clipboard } from 'electron'
import { z } from 'zod'
import { pickPlanTools } from '@shared/planToolPick'
import { compile as compileFormula } from '@shared/graph'
import { SELF_SETTING_NAMES } from '@shared/selfSettings'
import type { Block, CalEvent, DashKind, EventChange, MusicApp, Panel, Settings, StockRange, TileSize, WidgetKind } from '@shared/types'
import type { Helper } from './helper'
import type { ScreenChoice } from './pinned'
import { getSecret, getSettings, updateSettings } from './settings'
import { describePersonality, personalityLine, personalityPatch } from './personality'
import { chosenPartners, HUB_AGENTS, HUB_ROLES, PARTNER_DOES, PARTNERS, partnerLine } from '@shared/partner'
import { parseComparison } from './handoffText'
import { withModes } from '@shared/aiApps'
import { costOf, record, spentToday } from './usage'
import { getWeather, weatherForModel } from './tools/weather'
import { locator, weatherHere } from './location'
import { regionName } from '@shared/place'
import { getStock, stockForModel } from './tools/stocks'
import * as music from './tools/music'
import { openApp, openFile, openUrl } from './tools/system'
import { dedupeEvents } from '@shared/calendarRange'
import { addEvent, addReminders, calendarForModel, completeReminder, deleteEvent, eventSaved, findEvents, getCalendar, getReminders, parseLocal, remindersForModel, updateEvent } from './tools/calendar'
import { scriptureVerse } from './tools/scripture'
import { captureQuestion, defaultInstruction } from '@shared/capture'
import { searchYouTube } from './tools/youtube'
import { controlVideo } from './tools/video'
import type { VideoCommand } from '@shared/video'
import { pickVideo, type Video } from '@shared/youtube'
import { macControl, type MacAction } from './tools/mac'
import { findFiles } from './tools/files'
import { profile } from './profile'
import { appendToNote, createNote, noteExists, notesForModel, readNote, recentNotes, searchNotes } from './tools/notes'
import { contactsForModel, findContacts } from './tools/contacts'
import { mailForModel, searchMail, unreadMail } from './tools/mail'
import { findShortcut, listShortcuts, runShortcut } from './tools/shortcuts'
import { clockForModel, worldClock } from './tools/clock'
import { battery } from './tools/battery'
import { spokenDuration, timerName, timers } from './timers'
import { automations } from './automations'
import { describeSchedule } from '@shared/schedule'
import { FREE_PROVIDERS } from '@shared/freeAnswer'
import { CHORE_NAMES, CHORE_TOOLS } from './chores'
import { gateReply, handoffOutcome, outcomeNote, QuestionLimiter, type Outcome } from '@shared/outcomes'
import { holdWidgetDates, widgetDates } from '@shared/widgetDates'
import { modePromptLine } from '@shared/modes'
import { modes } from './modes'
import type { CapabilitiesData } from '@shared/types'
import { CONNECT_NAMES, connectTools, runConnectTool } from './connect'

export const HAIKU = 'claude-haiku-5-5'
export const SONNET = 'claude-sonnet-5-5'

type Msg = Anthropic.Beta.BetaMessageParam

export type ToolHost = {
  /** Show (or add to) this turn's panel. */
  addBlocks: (blocks: Block[], meta?: { title?: string; subtitle?: string }) => void
  activity: (text: string) => string
  finishActivity: (id: string, ok: boolean, text?: string) => void
  /** Hand a request to another AI app. Resolves once it has been queued. */
  delegate: (agentId: string, prompt: string, sensitive: boolean, chat: 'new' | 'current' | 'ask', attachPrevious: boolean, screenshot: boolean, files?: string[], chatTitle?: string, skills?: string[]) => Promise<string>
  /** Read an app's window (the one the user was in, or a named one); a screenshot only when allowed. */
  look: (app: string | undefined, screenshot: boolean, wholePage?: boolean) => Promise<{ text: string; image?: string }>
  /** One numbered picture of the desktop widgets plus their names (read only). */
  desktopWidgets: (app: string | undefined) => Promise<{ text: string; image?: string }>
  /** Ask several AIs the same thing; their answers are compared when all are in. */
  askSeveral: (agentIds: string[], prompt: string, sensitive: boolean, attachPrevious: boolean, files?: string[], skills?: string[]) => Promise<string>
  /** The Files library: add files (the picker opens) to a category, or show it. */
  filesLibrary?: (action: 'add' | 'show', category?: string) => Promise<string>
  /** Put a widget on a screen as a floating window. */
  pin: (kind: WidgetKind, params: Record<string, string>, screen: ScreenChoice) => Promise<string>
  /** Returns how many floating widgets were removed. */
  unpin: (kind: WidgetKind | 'all') => number
  /** Add a widget to, or remove one from, the dashboard's Today page (opens it). */
  dashboard: (action: 'add' | 'remove', kind: DashKind, params: Record<string, string>, size?: TileSize) => Promise<string>
  /** Float a desktop widget's live mirror, or open Today's Desktop widgets card (where they all are). */
  pinMacWidget: (app: string | undefined, screen: ScreenChoice | 'dashboard') => Promise<string>
  /** Ask the user to OK something (a card with Cancel and the action). */
  confirm: (title: string, body: string, actionLabel: string, extra?: { tool?: import('@shared/connections').ToolCallView; payload?: unknown }) => Promise<boolean>
  /** Add a website widget to the dashboard (or pick its area again); opens Watson's sign-in window when needed. */
  websiteWidget: (site: string, address: string | undefined, size: TileSize | undefined, changeArea: boolean) => Promise<string>
  /** Shows a box for one value; when the user fills it in, `then` (with {value}) runs as their next request. */
  askInput?: (label: string, placeholder: string | undefined, kind: 'text' | 'url', then: string) => string
  /** Ask a free AI website a simple question (freeAnswers.ts); resolves once it has been sent off. */
  askFree?: (request: string, includeScreen: boolean, show: 'side' | 'panel' | undefined) => Promise<string>
  /** Routines, the Mac check-up, Desktop tidy and week planning (chores.ts). */
  chore?: (name: string, input: unknown) => Promise<string>
  /** Watson's own app: dashboard tabs, widget gallery, settings, hide, mute, new conversation. */
  self?: (action: string, tab?: string) => string
  /** Changes one of Watson's own settings by name (`SELF_SETTINGS`); returns what to say. */
  setSelf?: (setting: string, value: string) => string
  /** Recent notification banners (index.ts notificationsTool). */
  notifications?: (p: { action: 'list' | 'open'; index?: number; filter?: string }) => Promise<string>
  /** The clipboard history (index.ts clips). */
  clips?: (p: { action: 'list' | 'get' | 'copy'; index?: number; query?: string }) => Promise<string>
  /** Arrange, save or restore app windows (index.ts arrangeWindows). */
  windows?: (p: { action: 'arrange' | 'save' | 'restore' | 'list'; apps?: string[]; layout?: string; display?: string; name?: string }) => Promise<string>
  /** An app's menu commands: list them, or press one (risky ones ask first). index.ts runMenu. */
  menu?: (p: { app?: string; command?: string; filter?: string }) => Promise<string>
  /** Coding agents' status and plan limits (codingAgents.ts). */
  coding?: (refreshLimits: boolean) => Promise<string>
  /** Keeps words in a named place (a note or a Reminders list): there at once if known, else a card to pick it. */
  saveTo?: (p: { place: string; text?: string; items?: string[]; kind?: 'note' | 'list' | 'any'; style?: string }) => Promise<{ said: string; blocks?: Block[]; asked?: boolean }>
  /** Opens a YouTube video in the user's browser (it starts playing there). */
  openVideo?: (id: string) => Promise<void>
  /** Opens the teleprompter with words, an Apple Note's text, or (neither) the last script. */
  prompter?: (p: { text?: string; note?: string }) => Promise<string>
  /** One search across Notes, Mail, Calendar, Reminders, files, recordings, saved things and past conversations (search.ts). */
  search?: (p: { query: string; sources?: string[] }) => Promise<{ data: import('@shared/search').SearchData; forModel: string }>
  /** Keep a website in the dashboard's Library (no url = the page open in the user's browser). */
  saveLink?: (url?: string, title?: string) => Promise<string>
  /** The words in an image (a dropped one, or the latest screenshot), read on the Mac; optionally put on the clipboard. */
  imageText?: (a: { which?: string; copy?: boolean }) => Promise<string>
  /** The user's recordings (lectures, meetings, calls): list them, read one, or write its notes in the background. */
  recordings?: (a: { action: 'list' | 'read' | 'notes' | 'start' | 'stop'; which?: string; style?: string; place?: string; ai?: string; kind?: string; source?: string }) => Promise<string>
  /** The skills library (skills.ts): list, show, share to another app (asks first), save, remove. */
  skills?: (action: 'list' | 'show' | 'share' | 'save' | 'link' | 'unlink' | 'remove', input: { name?: string; to?: 'claude-code' | 'codex'; description?: string; instructions?: string; query?: string; agent?: string }) => Promise<string>
  /** Writes a prompt for another AI with the user's matching skills, then hands it off behind the Send card. */
  buildPrompt?: (goal: string, agentId: string, answers: string | undefined, chat: 'ask' | 'new' | 'current' | 'none', chatTitle?: string) => Promise<string>
  /** A message to a person with Messages or WhatsApp; a card with their photo asks first. */
  sendMessage?: (to: string, text: string, via?: 'messages' | 'whatsapp', files?: string[]) => Promise<string>
  /** The form in front of the user: read it, fill fields, or submit it after the user's OK. */
  form?: (action: 'read' | 'fill' | 'submit', a: { app?: string; values?: { field: number; value: string }[] }) => Promise<string>
  /** A song/episode/playlist on Spotify: its Web API when connected (exact), else the app; offers the connection once. */
  spotifyPlay?: (query: string, kind: 'track' | 'album' | 'playlist' | 'artist' | 'episode' | 'show') => Promise<string>
  /** Moves Spotify to another speaker or device by name (Spotify Connect). */
  spotifyDevice?: (name: string) => Promise<string>
  /** Plays a request after the current song (Spotify's queue, else Watson starts it when the song ends). */
  musicQueue?: (app: MusicApp, query: string, kind: 'track' | 'album' | 'playlist' | 'artist' | 'episode' | 'show') => Promise<string>
  /** A second account of an AI website ("my work ChatGPT is train.missionary.org"): its own agent, run in the background. */
  addAccount?: (ai: string, label: string, account: string) => string
  /** The vault: what's kept (masked), remove one, or offer to read the ID documents on the shelf. */
  vault?: (action: 'list' | 'remove' | 'read_shelf', key?: string) => string
  /** Calls off everything waiting for the user's OK (Send cards, chat picks) and hand-offs not typed yet. */
  cancelPending?: () => string
  /** The user's personal agent (Settings → AI apps): its panel opens beside the notch with this typed in, never sent. */
  handToAgent?: (text: string, agent?: string) => Promise<string>
  /** The hub: the user's own words go to that agent (or a call starts with it). */
  connectAgent?: (agent: string, mode: 'ask' | 'call') => Promise<string>
  /** A change in an online account (Google Calendar, Gmail…) done by the user's Claude or ChatGPT through its connector. */
  viaConnector?: (service: string, request: string, agent?: string) => Promise<string>
  /** An Excel or CSV file: read a sheet, or fill cells / add rows after the user's OK (a backup is kept). */
  spreadsheet?: (action: 'read' | 'write', a: { file: string; sheet?: string; cells?: { cell: string; value: string }[]; append_rows?: string[][] }) => Promise<string>
  /** Types or pastes text at the cursor of the app the user was in (never presses Return), or puts it on the clipboard. */
  typeText?: (text: string, into: 'app' | 'clipboard') => Promise<string>
  /** The text selected in the app the user was in (for "reword this", "make this shorter"). */
  selection?: () => Promise<string>
  /** A message Watson sends by itself later (an AI chat, a person, an email): approved on a card now. */
  sendLater?: (p: { to_kind: 'ai' | 'person' | 'email'; to: string; text: string; at?: string; in_minutes?: number; via?: 'messages' | 'whatsapp'; chat?: string; subject?: string }) => Promise<string>
  /** What Watson can and can't do on this Mac right now (permissions, keys, agents). */
  capabilities?: () => Promise<{ text: string; data: CapabilitiesData }>
  helper: Helper
}

/** Stops waiting for a tool when the turn is stopped ("stop", Esc): the answer moves on, nothing more is said. */
function abortable<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error('Stopped'))
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('Stopped'))
    signal.addEventListener('abort', stop, { once: true })
    p.then(
      (v) => {
        signal.removeEventListener('abort', stop)
        resolve(v)
      },
      (e) => {
        signal.removeEventListener('abort', stop)
        reject(e)
      },
    )
  })
}

/** Tools that do something: their result is an outcome (done, unverified, failed). */
const ACTING = new Set(['add_calendar_event', 'change_calendar_event', 'add_reminder', 'complete_reminder', 'notes', 'shortcuts', 'automation', 'mac_tuneup', 'tidy_desktop', 'plan_week', 'delegate', 'ask_several', 'mail_draft', 'files_library', 'message_person', 'send_later', 'save_to', 'music', 'type_text', 'fill_form', 'spreadsheet', 'menu_command'])
/** Actions of acting tools that only read: a failure there isn't "that didn't go through". */
const READ_ACTIONS: Record<string, string[]> = { notes: ['read', 'search', 'list'], music: ['now_playing'], spreadsheet: ['read'], fill_form: ['read'] }
const onlyReads = (name: string, input: unknown): boolean => {
  const action = (input as { action?: string } | null)?.action
  // Notes: anything but create/append reads (search, read, list…).
  if (name === 'notes') return action !== 'create' && action !== 'append'
  // A menu search (no command to run) only lists.
  if (name === 'menu_command') return !(input as { command?: string } | null)?.command
  return Boolean(action && READ_ACTIONS[name]?.includes(action))
}

export class BudgetError extends Error {}

/** What the model answers when something it heard wasn't meant for it. */
export const SILENT = '<silent>'
export const isSilent = (t: string) => /^<?silent>?\.?$/i.test(t.trim())

// ---------------- Tool schemas ----------------

/** A formula the panel's graph can draw. */
const canDraw = (e: string) => {
  try {
    compileFormula(e)
    return true
  } catch {
    return false
  }
}
const PanelBlock = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), markdown: z.string() }),
  z.object({
    type: z.literal('cards'),
    items: z.array(z.object({ title: z.string(), subtitle: z.string().optional(), body: z.string().optional(), points: z.array(z.string()).optional(), icon: z.string().optional(), accent: z.string().optional() })),
  }),
  z.object({
    type: z.literal('list'),
    ordered: z.boolean().optional(),
    items: z.array(z.object({ title: z.string(), detail: z.string().optional(), meta: z.string().optional() })),
  }),
  z.object({ type: z.literal('table'), columns: z.array(z.string()), rows: z.array(z.array(z.union([z.string(), z.number()]))) }),
  z.object({
    type: z.literal('stats'),
    items: z.array(z.object({ label: z.string(), value: z.string(), delta: z.string().optional(), trend: z.enum(['up', 'down', 'flat']).optional() })),
  }),
  z.object({
    type: z.literal('chart'),
    kind: z.enum(['line', 'bar']),
    yLabel: z.string().optional(),
    series: z.array(z.object({ name: z.string(), points: z.array(z.object({ x: z.string(), y: z.number() })) })),
  }),
  z.object({
    type: z.literal('graph'),
    functions: z
      .array(z.string().min(1))
      .min(1)
      .max(4)
      .refine((fs) => fs.every(canDraw), { message: 'A function couldn\'t be read: write it in x with + - * / ^, parentheses, sin cos tan sqrt abs ln log exp, pi and e (e.g. "x^2 - 3x + 2").' }),
    x: z.tuple([z.number(), z.number()]).optional(),
    points: z.array(z.object({ x: z.number(), y: z.number(), label: z.string().optional() })).max(12).optional(),
    yLabel: z.string().optional(),
  }),
])
const ShowPanelInput = z.object({ title: z.string().optional(), subtitle: z.string().optional(), blocks: z.array(PanelBlock).min(1) })
const WeatherInput = z.object({ location: z.string().optional() })
const StockInput = z.object({ symbol: z.string().min(1), range: z.enum(['1D', '1W', '1M', '3M', '1Y']).optional() })
const MusicInput = z.object({
  action: z.enum(['play', 'queue', 'pause', 'resume', 'next', 'previous', 'now_playing', 'device']),
  query: z.string().optional(),
  device: z.string().optional(),
  kind: z.enum(['track', 'album', 'playlist', 'artist', 'episode', 'show']).optional(),
  app: z.enum(['spotify', 'apple_music']).optional(),
})
const OpenInput = z.object({ kind: z.enum(['app', 'url', 'file']), target: z.string().min(1) })
const DelegateInput = z.object({
  agent: z.string(),
  request: z.string().min(1),
  sensitive: z.boolean(),
  chat: z.enum(['new', 'current', 'ask']).optional(),
  /** Older form of chat: false = 'current'. */
  new_chat: z.boolean().optional(),
  include_previous_answer: z.boolean().optional(),
  attach_screenshot: z.boolean().optional(),
  attach_files: z.array(z.string().min(1)).max(5).optional(),
  chat_title: z.string().optional(),
  skills: z.array(z.string().min(1)).max(4).optional(),
})
const LookInput = z.object({ app: z.string().optional(), screenshot: z.boolean().optional(), whole_page: z.boolean().optional() })
const AskFreeInput = z.object({ request: z.string().min(1), include_screen: z.boolean().optional(), show: z.enum(['side', 'panel']).optional() })

/** Free AI websites the user has turned on (ChatGPT, Gemini, Perplexity, Copilot), when free answers are on. */
const freeSites = (settings: Settings) => (settings.freeAnswers ? settings.agents.filter((a) => a.enabled && (FREE_PROVIDERS as readonly string[]).includes(a.id)) : [])
const DesktopWidgetsInput = z.object({ app: z.string().optional() })
const AskInputInput = z.object({ label: z.string().min(1).max(80), placeholder: z.string().max(60).optional(), kind: z.enum(['text', 'url']).optional(), then: z.string().min(3).max(200) })
const ChoicesInput = z.object({ question: z.string().optional(), options: z.array(z.object({ title: z.string().min(1), detail: z.string().optional() })).min(2), multiple: z.boolean().optional() })
const AskSeveralInput = z.object({ agents: z.array(z.string()).min(1), request: z.string().min(1), sensitive: z.boolean(), include_previous_answer: z.boolean().optional(), attach_files: z.array(z.string().min(1)).max(5).optional(), skills: z.array(z.string().min(1)).max(4).optional() })
const FilesLibraryInput = z.object({ action: z.enum(['add', 'show']), category: z.string().optional() })
const ATTACH_FILES = {
  type: 'array',
  items: { type: 'string' },
  description: 'Files to attach, as the user named them ("my resume", "the budget spreadsheet") or a path. Watson finds each one (their Files library, then Spotlight) and opens a picker when unsure; the user sees the files before anything is sent. Never describe the files in request.',
}
const SKILLS_PARAM = {
  type: 'array',
  items: { type: 'string' },
  description: 'Names of the user\'s skills to apply (from the turn\'s note, the skills tool, or ones the user named: "use my tutoring-reports skill"). Watson names them to an AI that has them and pastes their instructions to one that doesn\'t. Skills the user set to always go with that AI are added by themselves.',
}
const CalendarInput = z.object({ range: z.string().optional(), query: z.string().optional() })
const OneEvent = z.object({ title: z.string().min(1), start: z.string(), end: z.string().optional(), all_day: z.boolean().optional(), location: z.string().optional(), calendar: z.string().optional() })
const AddEventInput = OneEvent.partial().extend({ events: z.array(OneEvent).optional() })
const ChangeEventInput = z.object({
  find: z.string().min(1),
  on: z.string().optional(),
  title: z.string().optional(),
  start: z.string().optional(),
  end: z.string().optional(),
  all_day: z.boolean().optional(),
  location: z.string().optional(),
  calendar: z.string().optional(),
  delete: z.boolean().optional(),
  all_future: z.boolean().optional(),
})
const RemindersInput = z.object({ list: z.string().optional() })
const ReminderItemInput = z.object({ title: z.string(), due: z.string().optional(), notes: z.string().optional() })
const AddReminderInput = z
  .object({
    title: z.string().optional(),
    titles: z.array(z.string()).max(150).optional(),
    items: z.array(ReminderItemInput).max(150).optional(),
    due: z.string().optional(),
    list: z.string().optional(),
  })
  // Every form becomes one batch: items with their own due dates, plus titles (and title) sharing `due`.
  .transform((r) => ({ ...r, all: [...(r.items ?? []), ...[...(r.titles ?? []), ...(r.title ? [r.title] : [])].map((t) => ({ title: t, due: r.due }))].filter((i) => i.title.trim()) }))
  .refine((r) => r.all.length > 0, 'Give the reminder a title.')
const NotesInput = z.object({ action: z.enum(['recent', 'search', 'read', 'create', 'append']), query: z.string().optional(), title: z.string().optional(), body: z.string().optional() })
const ContactsInput = z.object({ action: z.enum(['find']).optional(), query: z.string().min(1) })
const MailInput = z.object({ action: z.enum(['unread', 'search']), query: z.string().optional() })
const ShortcutsInput = z.object({ action: z.enum(['list', 'run']), name: z.string().optional() })
const ClockInput = z.object({ cities: z.array(z.string()).max(5) })
const ScriptureInput = z.object({ reference: z.string().optional() })
const TeleprompterInput = z.object({ text: z.string().max(60_000).optional(), note: z.string().max(200).optional() })
const SaveToInput = z.object({ place: z.string(), text: z.string().optional(), items: z.array(z.string()).optional(), kind: z.enum(['note', 'list', 'any']).optional(), style: z.string().optional() })
const YouTubeInput = z.object({ action: z.enum(['suggest', 'play', 'control']), query: z.string().optional(), which: z.string().optional(), control: z.enum(['seek', 'pause', 'play', 'restart', 'speed', 'mute', 'unmute', 'next', 'fullscreen']).optional(), seconds: z.number().optional(), rate: z.number().optional() })
/** The videos shown last (memory only), so "play the second one" picks from what's on screen. */
let lastVideos: { query: string; items: Video[] } | null = null
const MacInput = z.object({
  action: z.enum(['volume', 'volume_up', 'volume_down', 'mute', 'unmute', 'dark_mode', 'light_mode', 'toggle_appearance', 'sleep_display']),
  level: z.number().optional(),
})
const CompleteReminderInput = z.object({ title: z.string().min(1), list: z.string().optional() })
const BrainInput = z.object({ action: z.enum(['remember', 'forget', 'correct', 'show']), text: z.string().optional(), target: z.string().optional(), area: z.string().optional() })
const FindInput = z.object({ query: z.string().min(1) })
const AutomationInput = z.object({
  action: z.enum(['create', 'list', 'delete']),
  do: z.enum(['shut_down', 'restart', 'sleep', 'sleep_display', 'dark_mode', 'light_mode', 'mute', 'volume', 'open_app', 'quit_app', 'announce', 'ask', 'capture']).optional(),
  ai: z.string().optional(),
  chat: z.string().optional(),
  instruction: z.string().optional(),
  value: z.string().optional(),
  time: z.string().optional(),
  date: z.string().optional(),
  repeat: z.enum(['once', 'daily', 'weekdays', 'weekends', 'days']).optional(),
  days: z.array(z.number().int().min(0).max(6)).optional(),
  label: z.string().optional(),
  target: z.string().optional(),
})

const TimerInput = z.object({
  action: z.enum(['start', 'alarm', 'list', 'cancel']),
  seconds: z.number().optional(),
  time: z.string().optional(),
  label: z.string().optional(),
  target: z.string().optional(),
})
const PersonalityInput = z.object({
  style: z.enum(['butler', 'friendly', 'direct', 'custom']).optional(),
  custom: z.string().optional(),
  address: z.enum(['sir', 'maam', 'name', 'none']).optional(),
  name: z.string().optional(),
  reset: z.boolean().optional(),
  character: z.enum(['watson', 'sparky', 'terminal', 'whisper']).optional(),
})
const WIDGETS = ['weather', 'stock', 'calendar', 'reminders', 'notes', 'mail', 'clock', 'battery', 'now_playing', 'timers'] as const
const PinInput = z.object({
  action: z.enum(['pin', 'unpin']),
  widget: z.enum([...WIDGETS, 'desktop_widget', 'website', 'all']),
  app: z.string().optional(),
  site: z.string().optional(),
  address: z.string().optional(),
  change_area: z.boolean().optional(),
  location: z.string().optional(),
  symbol: z.string().optional(),
  cities: z.array(z.string()).optional(),
  screen: z.union([z.enum(['this', 'main', 'other', 'dashboard']), z.number().int().min(1).max(6)]).optional(),
  size: z.enum(['small', 'medium', 'large']).optional(),
})

/** How an agent is named for the model: a mode of an app says what it is and what people call it. */
const agentLabel = (a: Settings['agents'][number]) => (a.mode ? `${a.id} (${a.name}: the agent mode inside the Claude app${a.aliases?.length ? `; the user may call it "${a.aliases.slice(0, 2).join('" or "')}" or "agent mode"` : ''})` : `${a.id} (${a.name})`)

function toolDefs(settings: Settings): Anthropic.Beta.BetaToolUnion[] {
  // Modes of an app (Claude Duet) are agents to hand to, but not to ask side by side with that same app.
  const handTo = withModes(settings.agents)
  const agents = settings.agents.filter((a) => a.enabled)
  const tools: Anthropic.Beta.BetaToolUnion[] = [
    {
      name: 'show_panel',
      description:
        'Show a visual answer in Watson\'s panel. Use it for anything better seen than heard: comparisons, steps, schedules, data, code, math. Block types: text (markdown; math in LaTeX: $x^2$ inline, $$\\frac{a}{b}$$ on its own line), cards (items: icon? (one emoji), title, subtitle?, points? (up to 5 short phrases, 2–6 words each) or body? (one short sentence); up to 6 cards; for overviews like "what can you do" use cards with points, never long run-on paragraphs), list (items: title, detail?, meta?; ordered?), table (columns, rows), stats (items: label, value, delta?, trend up|down|flat), chart (data: kind line|bar, series: [{name, points: [{x, y}]}], yLabel?), graph (functions: up to 4 formulas in x like "x^2 - 3x + 2", x: [min, max], points: [{x, y, label}] to mark roots, a vertex or intersections).',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          subtitle: { type: 'string' },
          blocks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['text', 'cards', 'list', 'table', 'stats', 'chart', 'graph'] },
                markdown: { type: 'string' },
                ordered: { type: 'boolean' },
                items: { type: 'array', items: { type: 'object' } },
                columns: { type: 'array', items: { type: 'string' } },
                rows: { type: 'array', items: { type: 'array', items: { type: ['string', 'number'] } } },
                kind: { type: 'string', enum: ['line', 'bar'] },
                yLabel: { type: 'string' },
                series: { type: 'array', items: { type: 'object' } },
                functions: { type: 'array', items: { type: 'string' } },
                x: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
                points: { type: 'array', items: { type: 'object' } },
              },
              required: ['type'],
            },
          },
        },
        required: ['blocks'],
      },
    },
    {
      name: 'get_weather',
      // Fixed text (no city in it) so the cached tools don't change when the user moves.
      description: "Current weather and forecast. Draws a weather widget for the user. Omit location for where the user is now.",
      input_schema: { type: 'object', properties: { location: { type: 'string', description: 'City, e.g. "Lisbon"' } } },
    },
    {
      name: 'get_stock',
      description: 'Live stock or crypto price with a chart widget. Use ticker symbols (AAPL, TSLA, BTC-USD, ^GSPC for the S&P 500).',
      input_schema: {
        type: 'object',
        properties: { symbol: { type: 'string' }, range: { type: 'string', enum: ['1D', '1W', '1M', '3M', '1Y'] } },
        required: ['symbol'],
      },
    },
    {
      name: 'music',
      description: `Play and control Spotify or Apple Music in the background (the app never comes forward) and show what's playing. "Play music"/"play something" with nothing named = play with no query (resumes what was playing). Only fill query when the user names a song, artist, album, playlist or genre. A song described rather than named (a movie or show's theme, "the song from X", words they remember): put the real track and its artist or composer in query from what you know (the Up theme → "Married Life Michael Giacchino"), and never drop a short word of a title ("Up"). Default app: ${settings.musicApp === 'music' ? 'apple_music' : 'spotify'}.`,
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['play', 'queue', 'pause', 'resume', 'next', 'previous', 'now_playing', 'device'], description: 'queue = play it after the current song ("queue it", "play X next", "after this song", a yes to your own offer to queue): never starts it now' },
          device: { type: 'string', description: 'action device: the speaker or device to play on ("Daniel\'s Echo Dot", "living room TV"), Spotify only' },
          query: { type: 'string', description: 'For play: only what the user named (song, album, artist, playlist or genre); leave out to resume' },
          kind: { type: 'string', enum: ['track', 'album', 'playlist', 'artist', 'episode', 'show'], description: 'episode/show = a podcast episode or clip' },
          app: { type: 'string', enum: ['spotify', 'apple_music'] },
        },
        required: ['action'],
      },
    },
    {
      name: 'get_calendar',
      description: 'Show events from the user\'s Apple Calendar (all their accounts). Draws a calendar widget. To find one event ("when is my dentist appointment?") pass `query` with a word from its title; it looks 60 days ahead unless you give a range.',
      input_schema: { type: 'object', properties: { range: { type: 'string', description: '"today", "tomorrow", "week" (next 7 days), "next week", "weekend", a weekday name ("friday"), a date YYYY-MM-DD, or a span YYYY-MM-DD..YYYY-MM-DD (up to 92 days)' }, query: { type: 'string', description: 'Words from an event\'s title or place, to find it' } } },
    },
    {
      name: 'add_calendar_event',
      description: 'Add events to the user\'s calendar (the default one, or `calendar` when they name one: "my Work calendar"). Times are local, format YYYY-MM-DDTHH:mm. Several events in one request ("a meeting tomorrow at 2:30 and lunch with Sam on Friday") go together in events, in one call.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          start: { type: 'string' },
          end: { type: 'string' },
          all_day: { type: 'boolean' },
          location: { type: 'string' },
          calendar: { type: 'string', description: 'A calendar the user named' },
          events: { type: 'array', description: 'Two or more events at once', items: { type: 'object', properties: { title: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, all_day: { type: 'boolean' }, location: { type: 'string' } }, required: ['title', 'start'] } },
        },
      },
    },
    {
      name: 'change_calendar_event',
      description:
        'Move, rename, re-time or delete ONE existing event in the user\'s Apple Calendar (any account on the Mac: iCloud, Google, Exchange). `find` = words from its title; `on` = its day (same forms as get_calendar\'s range) when known. Give only what changes; times are local YYYY-MM-DDTHH:mm (a new start alone keeps its length). Several matches = you get the list: ask which. `delete` asks the user first.',
      input_schema: {
        type: 'object',
        properties: {
          find: { type: 'string' },
          on: { type: 'string' },
          title: { type: 'string' },
          start: { type: 'string' },
          end: { type: 'string' },
          all_day: { type: 'boolean' },
          location: { type: 'string' },
          calendar: { type: 'string', description: 'Move it to this calendar' },
          delete: { type: 'boolean' },
          all_future: { type: 'boolean', description: 'A repeating event: this and every later one' },
        },
        required: ['find'],
      },
    },
    {
      name: 'get_reminders',
      description: 'Show incomplete reminders from Apple Reminders. Draws a reminders widget.',
      input_schema: { type: 'object', properties: { list: { type: 'string', description: 'List name, e.g. "Groceries". Omit for all lists.' } } },
    },
    {
      name: 'add_reminder',
      description:
        'Add reminders to Apple Reminders, always in ONE call however many (a shopping, grocery or other list the user names as a place, "put X on my shopping list", goes through save_to instead): a list of things as `titles`; tasks with their own dates (homework or assignments from a page the user is on) as `items`, each with its own `due`. Ones already in that list are skipped, so a repeat never doubles it. `list` = the list the user named (e.g. "School", "Work"; made if missing), else the default list. Due time is local, YYYY-MM-DD or YYYY-MM-DDTHH:mm: with the time whenever the user or the page gives one ("tomorrow at 5" = the next day T17:00; "in 20 minutes" = now + 20 min, from the time on the user’s message); a date alone when only a day is given. Afterwards say one short line (how many, which list); the list is on screen.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          titles: { type: 'array', items: { type: 'string' }, description: 'Several reminders sharing one `due` (or none)' },
          items: {
            type: 'array',
            description: 'Several reminders, each with its own due date and optional notes (e.g. the course or a link)',
            items: { type: 'object', properties: { title: { type: 'string' }, due: { type: 'string' }, notes: { type: 'string' } }, required: ['title'] },
          },
          due: { type: 'string' },
          list: { type: 'string' },
        },
      },
    },
    {
      name: 'complete_reminder',
      description: 'Check off (complete) one of the user\'s open reminders by its title or words in it. Two with the same title: pass `list` (the one the user means). Shows the updated list.',
      input_schema: { type: 'object', properties: { title: { type: 'string' }, list: { type: 'string', description: 'Its list, when several reminders have that title' } }, required: ['title'] },
    },
    {
      name: 'save_to',
      description:
        'Keep something the user says in a place they name, in Apple Notes or Reminders: a quote ("add this quote to my quote notes"), a thought or idea ("save this to my thoughts"), a shopping list ("put eggs, milk and bread on my shopping list"). Use this whenever they name a place by what it holds; Watson finds the place, asks once with a card if it isn\'t clear (then say one short sentence like "Where should I keep it?" and nothing more), and remembers it for next time. ' +
        'Write `text` (or `items` for separate things) like this: by default stay loyal to their words and only clean them (drop ums, false starts and repeats, fix grammar and punctuation; add nothing); "word for word" / "exactly as I said" = verbatim; "make it better / clearer / polish it" = improved, same meaning and voice; "add some ideas / a few more things" = theirs plus a few good additions. A quote goes in curly quotes with its author after an em dash if they said who. Words said in an earlier sentence ("save that") are the ones they mean. Afterwards say one short line (where it went).',
      input_schema: {
        type: 'object',
        properties: {
          place: { type: 'string', description: 'Where, in their words: "my quote notes", "shopping list", "thoughts"' },
          text: { type: 'string', description: 'What to keep (a quote, a thought, a paragraph)' },
          items: { type: 'array', items: { type: 'string' }, description: 'Separate things (a shopping list)' },
          kind: { type: 'string', enum: ['note', 'list', 'any'], description: 'note or list only if they said (e.g. "in Notes", "in Reminders")' },
          style: { type: 'string', enum: ['clean', 'exact', 'improved', 'expanded'] },
        },
        required: ['place'],
      },
    },
    {
      name: 'notes',
      description: 'Apple Notes: list recent notes, search them, read one, create a new note, or append lines to the end of an existing note ("add eggs to my grocery note": action append, query = the note\'s name, body = the lines; never create a second note for that). Draws a notes widget.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['recent', 'search', 'read', 'create', 'append'] },
          query: { type: 'string', description: 'For search/read: words in the title or text' },
          title: { type: 'string', description: 'For create' },
          body: { type: 'string', description: 'For create: plain text, new lines allowed' },
        },
        required: ['action'],
      },
    },
    {
      name: 'contacts',
      description: 'Apple Contacts (read-only): find people by name and show their contact cards (phones, emails, birthday, address). Never calls or messages anyone.',
      input_schema: {
        type: 'object',
        properties: { action: { type: 'string', enum: ['find'] }, query: { type: 'string', description: 'A name or part of one' } },
        required: ['query'],
      },
    },
    {
      name: 'mail',
      description: 'Apple Mail inbox (read-only): unread = unread count and the newest unread messages; search = newest messages whose subject or sender contains the query. Draws a mail widget. Cannot send or delete; replies are drafts with mail_draft.',
      input_schema: {
        type: 'object',
        properties: { action: { type: 'string', enum: ['unread', 'search'] }, query: { type: 'string', description: 'For search: words in the subject or the sender' } },
        required: ['action'],
      },
    },
    {
      name: 'shortcuts',
      description: 'Apple Shortcuts: list the user\'s shortcuts, or run one by name. Running always asks the user to OK it first.',
      input_schema: {
        type: 'object',
        properties: { action: { type: 'string', enum: ['list', 'run'] }, name: { type: 'string', description: 'For run: the shortcut\'s name' } },
        required: ['action'],
      },
    },
    {
      name: 'world_clock',
      description: 'Show the time in other cities as clock widgets.',
      input_schema: { type: 'object', properties: { cities: { type: 'array', items: { type: 'string' } } }, required: ['cities'] },
    },
    {
      name: 'message_person',
      description: 'Text a person with Messages (default) or WhatsApp: "text Mom I\'m on my way", "WhatsApp Sam the address", and send them files the user dropped on Watson ("send this screenshot to my wife": files = the dropped paths, text may be empty or a short line). to = their name as in Contacts, a relation as the user said it ("my wife", "my mom": Watson looks it up on their own Contacts card), a phone number, or a Messages group chat by its name ("the family group chat"; if Watson can\'t find it, it lists their groups: ask which, or offer another way). Watson shows a card with their photo, number, the words and the files; nothing is sent until the user presses Send. Write the message as the user would, in first person, without quotes.',
      input_schema: { type: 'object', properties: { to: { type: 'string' }, text: { type: 'string' }, via: { type: 'string', enum: ['messages', 'whatsapp'] }, files: { type: 'array', items: { type: 'string' }, description: 'Exact paths of files the user dropped on Watson' } }, required: ['to'] },
    },
    {
      name: 'send_later',
      description:
        'Send something LATER, by Watson itself at that time: a message to one of the user\'s AIs (to_kind ai: "tell Claude in my budget chat … in 30 minutes"), a text or WhatsApp to a person (to_kind person), or an email (to_kind email). Watson shows the exact words, who and when on a card now; the user approves it once, and at that time it is sent without asking again. Listed under Automations, where it can be cancelled. Use this whenever the user says when ("in 30 minutes", "at 5", "tomorrow at 9"); for right now use delegate / message_person instead. Write the message as the user would send it, without quotes.',
      input_schema: {
        type: 'object',
        properties: {
          to_kind: { type: 'string', enum: ['ai', 'person', 'email'] },
          to: { type: 'string', description: 'The AI (claude, chatgpt, claude-duet…), the person (as in Contacts) or a phone number, or an email address or name' },
          text: { type: 'string' },
          in_minutes: { type: 'number', description: 'Minutes from now ("in 30 minutes" = 30)' },
          at: { type: 'string', description: 'Local time "HH:mm" (today, else tomorrow) or "YYYY-MM-DDTHH:mm"' },
          chat: { type: 'string', description: 'For an AI: "new" (default), "current", or the name of one of its chats' },
          via: { type: 'string', enum: ['messages', 'whatsapp'] },
          subject: { type: 'string', description: 'For an email' },
        },
        required: ['to_kind', 'to', 'text'],
      },
    },
    {
      name: 'via_connected_ai',
      description:
        'Make changes in an online account Watson can\'t reach itself (Google Calendar, Gmail, Google Drive, Notion, Slack, Asana, Linear) through the user\'s Claude or ChatGPT, which can connect to it. Use it for e.g. "move my 3pm on Google Calendar", "add these meetings with my Zoom link". FIRST ask the user, in one short question, for anything you need and don\'t know (times, how it repeats, which link: use the Zoom link from their Brain if they have one); then write request as complete, exact instructions (titles, dates with the year, times with time zone if not local, attendees, the link). Watson reads which account is signed in on screen and the AI checks its connector uses that same account before changing anything; if it isn\'t connected, Watson shows the user how to connect it. The user sees the request on a Send card first. Apple Calendar, Reminders, Notes and Mail are Watson\'s own tools: use those for anything in the Mac\'s apps. If the user connected that service to Watson directly (use_tool_server), use that instead.' + (agentLinksLine() ? ` Known connectors: ${agentLinksLine()} (pick that AI).` : ''),
      input_schema: {
        type: 'object',
        properties: {
          service: { type: 'string', enum: ['google_calendar', 'gmail', 'google_drive', 'notion', 'slack', 'asana', 'linear'] },
          request: { type: 'string' },
          agent: { type: 'string', enum: ['claude', 'chatgpt'], description: 'Only if the user named one' },
        },
        required: ['service', 'request'],
      },
    },
    {
      name: 'spreadsheet',
      description:
        'Read or fill an Excel (.xlsx) or CSV file on this Mac. file = its name as the user said it ("the budget spreadsheet", "my timesheet") or a path; Watson finds it (or asks). read: the sheet as a table with row numbers and column letters (sheet = a sheet name, else the first). write: cells = [{cell:"B4", value:"450"}] (a number, text, "=SUM(B2:B9)", or "" to clear) and/or append_rows = rows added under the last used row; read first so the cells are right. The user sees every change on a card and nothing is written without their OK; a backup of the file is kept. If it is open in Excel, they close it first (or use type_text to type into Excel).',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['read', 'write'] },
          file: { type: 'string' },
          sheet: { type: 'string' },
          cells: { type: 'array', items: { type: 'object', properties: { cell: { type: 'string' }, value: { type: 'string' } }, required: ['cell', 'value'] } },
          append_rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
        },
        required: ['action', 'file'],
      },
    },
    {
      name: 'fill_form',
      description:
        'Fill a form on the user\'s screen for them (a web page or an app; the one they were in, or app = its name). read: the fields, numbered, with what is already in them. fill: values = [{field, value}] for the fields you can fill from what you know about the user (their Brain, this conversation); checkboxes take "true"/"false", menus the option\'s exact words. Never guess: for what you don\'t know, ask the user ONE short question listing everything missing, then fill again with their answers. Passwords, card and bank numbers and one-time codes are never filled: tell the user to type those. submit: when every field is done, shows the whole form on a card; it is submitted only if the user approves there. Never say it was submitted unless submit returned that.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['read', 'fill', 'submit'] },
          app: { type: 'string', description: 'The app or website the form is in, if not the one the user was in' },
          values: { type: 'array', items: { type: 'object', properties: { field: { type: 'number' }, value: { type: 'string' } }, required: ['field', 'value'] } },
        },
        required: ['action'],
      },
    },
    {
      name: 'read_selection',
      description:
        'The text the user has selected in the app they were in (a paragraph in an email, a message, a document). Use it for "make this more professional", "fix the grammar", "shorten this", "translate this", "make this a better prompt": read it, write the new version (keep their meaning and voice), show it with show_panel, then type_text it into the app, which replaces the selection.',
      input_schema: { type: 'object', properties: {} },
    },
    {
      name: 'type_text',
      description:
        'Put text where the user needs it: into = "app" pastes it at the cursor of the app they were in before calling Watson (a field, a document, a chat box; Return is never pressed, nothing is sent), "clipboard" puts it on the clipboard for them to paste ("copy that", "copy this address"; with Handoff on it pastes on their iPhone too). When they ask you to write something AND copy it ("write a Christmas post for my profile and copy it"), write it, show it with show_panel, then type_text it to the clipboard in the same turn, as plain text (no Markdown marks). For copying something from one place to another: read it (look, read_clipboard), then type_text it.',
      input_schema: { type: 'object', properties: { text: { type: 'string' }, into: { type: 'string', enum: ['app', 'clipboard'] } }, required: ['text'] },
    },
    {
      name: 'menu_command',
      description:
        'Do something in a Mac app through its own menu bar: the most reliable way to act in any app ("make this plain text", "export this as PDF", "turn on the ruler", "new private window", "sort by date"). app = the app\'s name, or leave it out for the app the user was in. Leave command out to get that app\'s menus (filter = a word to narrow them); then call again with command = the menu item\'s title, or "Menu > Item" when the title is in several menus. Commands that close, send, delete or quit ask the user first. A greyed-out command means it can\'t be done right now (say why, e.g. nothing selected).',
      input_schema: { type: 'object', properties: { app: { type: 'string' }, command: { type: 'string' }, filter: { type: 'string' } } },
    },
    {
      name: 'arrange_windows',
      description:
        'Arrange app windows: "put Claude and Safari side by side", "Xcode on the left", "move this to my other screen", "make Notes full screen" (not macOS full screen: fills the display), "save this layout as coding", "restore my coding layout". action arrange (apps in the order they go: left to right, or main first), save, restore or list (the open windows and displays). apps = app names (leave out for the app the user was in). layout side_by_side | left | right | top | bottom | full | center | thirds | grid | main_and_side. display = this | other | main | a number | part of its name.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['arrange', 'save', 'restore', 'list'] },
          apps: { type: 'array', items: { type: 'string' } },
          layout: { type: 'string', enum: ['side_by_side', 'left', 'right', 'top', 'bottom', 'full', 'center', 'thirds', 'grid', 'main_and_side'] },
          display: { type: 'string' },
          name: { type: 'string', description: 'For save/restore: the layout\'s name' },
        },
        required: ['action'],
      },
    },
    {
      name: 'clipboard_history',
      description:
        'What the user copied in the last day (text only, passwords and keys left out): "what did I copy earlier", "send what I copied from Safari to Claude", "paste the address I copied". action list (newest first, numbered; query narrows), get (the full text of one: index from the list, or query = words in it or the app it came from), copy (put it back on the clipboard). To send one to an AI, get it, then delegate with its text. read_clipboard is only what is on the clipboard now.',
      input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'get', 'copy'] }, index: { type: 'number' }, query: { type: 'string' } }, required: ['action'] },
    },
    {
      name: 'notifications',
      description:
        'Notifications that came in on this Mac in the last two hours (Slack, Messages, Mail, Teams…): "what did I miss", "summarize my notifications", "what did Dana say on Slack", "open that". action list (numbered, newest first; filter = an app or words) or open (presses that banner if it is still on screen). To answer one, use the right tool after (message_person for Messages/WhatsApp, a connection or hand-off for Slack), with the user\'s words.',
      input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'open'] }, index: { type: 'number' }, filter: { type: 'string' } }, required: ['action'] },
    },
    {
      name: 'image_text',
      description:
        'Reads the words in an image on this Mac (on-device text recognition): the image the user dropped on Watson, or their latest screenshot. copy = true puts the text on the clipboard ("copy the text from my screenshot", "put that in my clipboard"). which = "dropped", "screenshot", or a file path.',
      input_schema: { type: 'object', properties: { which: { type: 'string' }, copy: { type: 'boolean' } } },
    },
    {
      name: 'recordings',
      description:
        'Record and look back at lectures, meetings and calls. start = begin recording now ("record the lecture I\'m watching", "record this class"): kind lecture | meeting | call; source mac = only the sound this Mac plays (a lecture or video the user is watching on it), room = the microphone (a class or meeting in person); stop = end it. The user\'s recordings made with Watson are in the Library. list = newest first; read = the transcript of one (to answer questions about it); notes = have an AI write notes from it in the background (nothing opens; saved to Apple Notes by default). which = "latest", "today", words of its title, or its id. style: key | notes | study | actions. place: notes | file | none. ai = an AI app\'s name, or leave out. Use this for "summarize my lecture/class/recording", never a file search.',
      input_schema: {
        type: 'object',
        properties: { action: { type: 'string', enum: ['list', 'read', 'notes', 'start', 'stop'] }, kind: { type: 'string', enum: ['lecture', 'meeting', 'call'] }, source: { type: 'string', enum: ['mac', 'room'] }, which: { type: 'string' }, style: { type: 'string', enum: ['key', 'notes', 'study', 'actions'] }, place: { type: 'string', enum: ['notes', 'file', 'none'] }, ai: { type: 'string' } },
        required: ['action'],
      },
    },
    {
      name: 'search_everything',
      description:
        'One search across everything of the user\'s on this Mac at once: Apple Notes, Mail, Calendar, Reminders, files (Spotlight), recordings\' transcripts, saved links and files, the clipboard, and past conversations with Watson and their AIs (hand-off answers). Use it when they want to find or recall something and it isn\'t clear where it is ("what did Sam say about the trip", "find my notes on the budget", "where\'s that thing about Paris", "did I ever ask Claude about X"). Pass their words as query (names, places and times like "last week" or "in my notes" are understood). The results show as a list they can click; answer from them in a sentence or two (who, what, when), never invent beyond them, and say plainly when nothing was found. For a known single app with a specific action (read a note by title, unread mail) use that app\'s tool instead.',
      input_schema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to find, in the user\'s words' },
          sources: { type: 'array', items: { type: 'string', enum: ['notes', 'mail', 'calendar', 'reminders', 'files', 'recordings', 'saved', 'watson'] }, description: 'Only these places (leave out to search everything)' },
        },
        required: ['query'],
      },
    },
    {
      name: 'save_link',
      description: 'Keep a website in the dashboard\'s Library for quick access ("save this page", "keep this site"). Leave url out for the page open in the user\'s browser.',
      input_schema: { type: 'object', properties: { url: { type: 'string' }, title: { type: 'string' } } },
    },
    {
      name: 'skills',
      description:
        'The user\'s skills library: SKILL.md skills from their apps (Claude, Claude Code, Codex) and ones made with Watson. A skill = how the user wants a kind of job done; pass its name in delegate/ask_several `skills` to apply it with any AI. list (query? filters), show (name: its instructions), share (name, to: claude-code | codex; asks first), save (name, description = when to use it, instructions: a skill the user asked to keep, e.g. "save that as a skill", "always do it this way"; offer to save one when they give the same long instructions a second time), link (name, agent: always use it with that AI, "*" = every AI; unlink to stop), remove (name: only Watson\'s own). "Which skill should I use for…" / a project or problem described: list with query = its key words, then recommend at most three, one line each on why, and how to call it (Claude Code: /name, Codex: $name, any chat: "Use the name skill").',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'show', 'share', 'save', 'link', 'unlink', 'remove'] },
          name: { type: 'string' },
          agent: { type: 'string', description: 'link/unlink: an agent id, or * for every AI' },
          to: { type: 'string', enum: ['claude-code', 'codex'] },
          description: { type: 'string', description: 'save: one sentence on when to use it' },
          instructions: { type: 'string', description: 'save: the skill itself, in Markdown, in the user\'s own rules' },
          query: { type: 'string' },
        },
        required: ['action'],
      },
    },
    {
      name: 'build_prompt',
      description:
        'For "build/write/improve a prompt for…", "create an app / website / landing page" and similar big jobs for another AI: Watson writes a strong prompt using the user\'s matching skills. If key details are missing (who it\'s for, style, must-haves), first ask at most 2-3 short questions in one reply, then call this with the answers. Where it goes: the user named a chat or project ("my Hills app chat") = chat_title; they only want the prompt ("write me a prompt", "improve my prompt", no AI named to send to) = chat "none" (shown and copied, nothing sent); otherwise chat "ask" (a card lists that AI\'s chats). "new" only when they said a new chat. Not for quick questions (use delegate).',
      input_schema: {
        type: 'object',
        properties: {
          goal: { type: 'string', description: 'What the user wants built or asked, in their words' },
          agent: { type: 'string', description: 'Agent id, e.g. claude, chatgpt, gemini' },
          answers: { type: 'string', description: 'The user\'s answers to your questions, if you asked any' },
          chat: { type: 'string', enum: ['ask', 'new', 'current', 'none'], description: 'Where it goes (see above). Default ask.' },
          chat_title: { type: 'string', description: 'The chat or project the user named, in their words' },
        },
        required: ['goal', 'agent'],
      },
    },
    {
      name: 'coding_agents',
      description:
        'The coding agents the user runs themselves (Claude Code, Codex, Cursor, Copilot): which are working, on what project and request, how long, tokens, and how much of their Claude/Codex plan is left with reset times. For "what is Claude Code doing", "is Codex done", "how much Claude do I have left". Read only.',
      input_schema: { type: 'object', properties: { refresh_limits: { type: 'boolean', description: 'Ask Claude Code for fresh plan usage (when the user asks about limits)' } } },
    },
    {
      name: 'battery',
      description: 'Show the Mac\'s battery level and charging state.',
      input_schema: { type: 'object', properties: {} },
    },
    {
      name: 'timer',
      description:
        'Timers and alarms on this Mac, with a live countdown widget. When one goes off Watson chimes, says it out loud and shows a notification. start: a countdown (seconds, label?). alarm: at a clock time (time "HH:mm" for the next occurrence, or "YYYY-MM-DDTHH:mm"; label?). list. cancel: target = label, "all", or omit for the soonest.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['start', 'alarm', 'list', 'cancel'] },
          seconds: { type: 'number', description: 'For start: total length in seconds (10 minutes = 600)' },
          time: { type: 'string', description: 'For alarm: local time' },
          label: { type: 'string', description: 'What it is for, e.g. "pasta"' },
          target: { type: 'string', description: 'For cancel' },
        },
        required: ['action'],
      },
    },
    {
      name: 'automation',
      description:
        '(To send a message, an AI request or an email later, use send_later instead.) Things Watson does on its own at a set time, once or on a schedule ("turn off my Mac at 11 pm every night", "dark mode at sunset 7pm on weekdays", "open Spotify at 8 tomorrow"). They show in the dashboard under Automations. create: do + time ("HH:mm", 24 h) + repeat (once/daily/weekdays/weekends, or days with days [0-6] for "every Monday" or "Tuesdays and Thursdays"; once may take date "YYYY-MM-DD", otherwise the next time it comes round) + value (app name for open_app/quit_app, 0-100 for volume, the words for announce, for ask the request Watson runs then as if the user said it, e.g. "Share today\'s Book of Mormon scripture" or "Brief me on my School reminders") + label?. Use ask for anything Watson should look up, read or say fresh each time. capture (label = what it is, e.g. "Shift report"): at that time Watson asks "Shift report today?", the user talks freely, the AI (ai, chat) writes it up with instruction, the user reviews it and Copy puts it on the clipboard; use it for "every weekday at 3:30 ask me for my shift report", "at the end of my shift, ask me…" (take the time from their calendar\'s work events when they say end of shift). list. delete: target = label words, id or "all". Shut down, restart and sleep show a one-minute warning the user can cancel.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'list', 'delete'] },
          do: { type: 'string', enum: ['shut_down', 'restart', 'sleep', 'sleep_display', 'dark_mode', 'light_mode', 'mute', 'volume', 'open_app', 'quit_app', 'announce', 'ask', 'capture'] },
          value: { type: 'string' },
          ai: { type: 'string', description: 'capture: which AI writes it up (an agent id or name, e.g. "ChatGPT (work)"); leave out for Watson' },
          chat: { type: 'string', description: 'capture: a chat in that AI by its title' },
          instruction: { type: 'string', description: 'capture: how to write it up, when the user said (format, sections); else a clear bullet-point default' },
          time: { type: 'string', description: 'Local time HH:mm (24 h)' },
          date: { type: 'string', description: 'YYYY-MM-DD, only for a one-off on a specific day' },
          repeat: { type: 'string', enum: ['once', 'daily', 'weekdays', 'weekends', 'days'] },
          days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'With repeat "days": the weekdays it runs, 0 = Sunday … 6 = Saturday ("every Monday" = [1], "Tuesdays and Thursdays" = [2, 4])' },
          label: { type: 'string' },
          target: { type: 'string', description: 'For delete' },
        },
        required: ['action'],
      },
    },
    {
      name: 'youtube',
      description:
        'YouTube videos. suggest: a few videos on a topic, shown as covers with titles the user swipes through and clicks (say one short sentence, never read the list or any link). play: opens one in the browser and it starts playing; use it when the user says open/play/watch/put on, with query (picks YouTube\'s best match) or, after suggest, which ("the second one", "the TED one"). control: the video already playing in Chrome or Safari (seek by seconds, + ahead / − back; pause; play; restart; speed with rate; mute/unmute; next; fullscreen); say only the short result.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['suggest', 'play', 'control'] },
          control: { type: 'string', enum: ['seek', 'pause', 'play', 'restart', 'speed', 'mute', 'unmute', 'next', 'fullscreen'] },
          seconds: { type: 'number', description: 'control seek: + ahead, − back (e.g. 20, -10)' },
          rate: { type: 'number', description: 'control speed: 0.25 to 3 (1 = normal)' },
          query: { type: 'string', description: 'What to search for, in a few words' },
          which: { type: 'string', description: 'play after suggest: which of the shown videos' },
        },
        required: ['action'],
      },
    },
    {
      name: 'teleprompter',
      description:
        'Shows a script on the teleprompter under the notch, so the user reads it while looking at the camera (a talk, a video call, a recording). text = the words to read (written by you when asked, e.g. "write me a 1-minute intro and put it on the teleprompter", or what the user dictated); Markdown headings split it into sections. note = an Apple Note by title (its whole text). Neither = the last script. Never read the script aloud afterwards.',
      input_schema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'The script, plain words; "# Heading" lines start sections' },
          note: { type: 'string', description: 'Title of an Apple Note to show instead' },
        },
      },
    },
    {
      name: 'scripture',
      description:
        'A verse from the scriptures (Book of Mormon, Old and New Testament, Doctrine and Covenants, Pearl of Great Price), word for word from the Church\'s site (the text Gospel Library shows), on a card with a link to open it. No reference = today\'s Book of Mormon verse (a new one each day). Several verses: call it once per verse. Never quote scripture from memory: always use this. Then read the verse aloud with its reference, plus at most one short sentence.',
      input_schema: { type: 'object', properties: { reference: { type: 'string', description: 'e.g. "Alma 32:21", "John 3:16", "D&C 4:2", "Isaiah 55:8", "Moses 1:39"; omit for today\'s verse' } } },
    },
    {
      name: 'mac',
      description:
        'Sound and look of this Mac, only when the user asks for exactly that: volume (level 0-100, required), volume_up / volume_down (level = step, default 15), mute, unmute, dark_mode, light_mode, toggle_appearance, sleep_display (also locks if a password is required on wake). Not for speed or performance: that is mac_tuneup.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['volume', 'volume_up', 'volume_down', 'mute', 'unmute', 'dark_mode', 'light_mode', 'toggle_appearance', 'sleep_display'] },
          level: { type: 'number' },
        },
        required: ['action'],
      },
    },
    {
      name: 'brain',
      description:
        'What Watson knows about the user, kept on this Mac (also learned from conversations once a day). remember: save a fact they ask you to keep, as a short self-contained phrase ("Parked on level 3, spot B12 (Nov 27)"); area optional. forget: remove facts containing text ("all" = everything, asks first). correct: "that\'s wrong, I…": target = words of the wrong fact, text = the right one. show: "what do you know about me" (shows it; answer in one sentence).',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['remember', 'forget', 'correct', 'show'] },
          text: { type: 'string' },
          target: { type: 'string', description: 'For correct' },
          area: { type: 'string', description: 'For remember: School, Work, a project…' },
        },
        required: ['action'],
      },
    },
    {
      name: 'set_personality',
      description:
        'Change how Watson talks or addresses the user, when they ask ("be more casual", "stop calling me sir", "call me Dan", "talk like a pirate", "reset your personality"), or which voice character speaks ("be Sparky", "use the terminal voice", "whisper mode": character watson | sparky | terminal | whisper). Saved for good. Then confirm in one short line, in the new manner.',
      input_schema: {
        type: 'object',
        properties: {
          style: { type: 'string', enum: ['butler', 'friendly', 'direct', 'custom'] },
          custom: { type: 'string', description: 'For custom: the manner in a few words, e.g. "a pirate"' },
          address: { type: 'string', enum: ['sir', 'maam', 'name', 'none'] },
          name: { type: 'string', description: 'What to call the user' },
          reset: { type: 'boolean', description: 'Back to the butler, calling the user sir' },
          character: { type: 'string', enum: ['watson', 'sparky', 'terminal', 'whisper'], description: 'Which voice character speaks' },
        },
      },
    },
    {
      name: 'read_clipboard',
      description: 'Read the text the user has copied, when they refer to it ("what I copied", "this text", "summarize/translate/reply to this"). Only when asked.',
      input_schema: { type: 'object', properties: {} },
    },
    {
      name: 'find_files',
      description: 'Find files and folders on this Mac with Spotlight, by name or content. Shows a list; then use open (kind file) with the path if the user wants it opened.',
      input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Words in the file name or text, e.g. "tax 2025"' } }, required: ['query'] },
    },
    {
      name: 'files_library',
      description: 'The user\'s Files library (the dashboard\'s Files tab, files kept in categories). add: "add this file to my School files" (Watson opens the file picker; category as the user said it). show: opens the Files tab. To send a file to an AI, use attach_files on delegate instead.',
      input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['add', 'show'] }, category: { type: 'string', description: 'e.g. "School", "Resume & CV"' } }, required: ['action'] },
    },
    {
      name: 'pin_widget',
      description:
        'Pin a live widget to the screen as a small floating window that stays and refreshes itself, or remove pinned widgets. Screens: "this" (where the user is), "main", "other" (another display), or a display number. Screen "dashboard": pin adds the widget to the dashboard\'s Today page (the view on screen), unpin removes it there. website = a website widget on Today (always screen "dashboard"; Watson opens its sign-in window and picks the area itself). desktop_widget = one of the user\'s desktop widgets (any app, iPhone widgets too) as a live mirror; with screen "dashboard" it opens Today\'s Desktop widgets card, where every desktop widget is mirrored.',
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['pin', 'unpin'] },
          widget: { type: 'string', enum: [...WIDGETS, 'desktop_widget', 'website', 'all'] },
          app: { type: 'string', description: 'For desktop_widget: its app or name' },
          site: { type: 'string', description: 'For website: canvas, gmail, gcal, github, notion, youtube, tesla, robinhood, strava, duolingo, espn, hn, flight, package, or any web address' },
          address: { type: 'string', description: 'For website: the Canvas school ("byu" or its address), a page, flight or team the site needs' },
          change_area: { type: 'boolean', description: 'For website: the user wants to pick the area again' },
          location: { type: 'string', description: 'For weather' },
          symbol: { type: 'string', description: 'For stock: the ticker (Tesla = TSLA)' },
          cities: { type: 'array', items: { type: 'string' }, description: 'For clock' },
          screen: { description: '"this", "main", "other", a number, or "dashboard"', anyOf: [{ type: 'string', enum: ['this', 'main', 'other', 'dashboard'] }, { type: 'integer' }] },
          size: { type: 'string', enum: ['small', 'medium', 'large'], description: 'Dashboard only, when the user says' },
        },
        required: ['action', 'widget'],
      },
    },
    {
      name: 'look',
      description:
        'Read what is on the user\'s screen: the visible text of the app they were using before they called Watson (default), or of a named open app or website ("Robinhood", "Canvas" in the browser); if the named one isn\'t open, its desktop widget is read instead. Read only: Watson never clicks, types, trades or changes anything there. A screenshot is added only when the user asks you to look at, see or screenshot it, or when the window has no readable text (a chart or canvas). Answer from what it returns; draw numbers and lists with show_panel (stats, table, list, chart).',
      input_schema: {
        type: 'object',
        properties: {
          app: { type: 'string', description: 'An open app or website by name. Omit for the app the user was in.' },
          screenshot: { type: 'boolean', description: 'true when the user asks you to look at, see or screenshot it, or asks about a chart or picture' },
          whole_page: {
            type: 'boolean',
            description: 'true when the user wants everything on the page, including what is scrolled out of view: all the assignments, tasks or dates on it (e.g. to put them in Reminders or Calendar). Returns the full page text, no picture.',
          },
        },
      },
    },
    {
      name: 'ask_input',
      description: 'When a setup needs one value from the user (a city, a stock symbol, a shortcut\'s name, a web address), show a box for it instead of asking in words. `then` is their next request with {value} where the answer goes, e.g. "Add a weather widget for {value} to my dashboard". Then say in a few words what to type.',
      input_schema: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'What to type, e.g. "Which city?"' },
          placeholder: { type: 'string' },
          kind: { type: 'string', enum: ['text', 'url'] },
          then: { type: 'string', description: 'The request to run with {value}' },
        },
        required: ['label', 'then'],
      },
    },
    {
      name: 'desktop_widgets',
      description:
        'Read only: a website widget on the dashboard named like the app (as text), else the desktop widgets (Canvas, banks, fitness…: their words read on the Mac, plus one numbered picture when needed). For an app Watson has no tool for that isn\'t open in a window, and for questions those widgets answer: net worth, portfolio or account balance (the user\'s finance app, e.g. Robinhood), grades and homework (Canvas), steps. Answer from it; draw the items with show_panel.',
      input_schema: {
        type: 'object',
        properties: { app: { type: 'string', description: 'The app or widget the user asked about, if any' } },
      },
    },
    {
      name: 'open',
      description: 'Open an app, a website or a file on this Mac.',
      input_schema: {
        type: 'object',
        properties: { kind: { type: 'string', enum: ['app', 'url', 'file'] }, target: { type: 'string', description: 'App name, URL, or file path' } },
        required: ['kind', 'target'],
      },
    },
    {
      name: 'ask_choices',
      description:
        'Ask the user one short question with 2-4 answers to tap (they can also just say one, e.g. in live talk), when the request is unclear in a way that changes the result: which account or chat, which of several matches, what tone/length/format, who it is for. Say the question aloud in one short sentence (the card shows only the answers). Never for things with a sensible default, never more than one question at a time. The tapped answer comes back as the user\'s next message.',
      input_schema: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: { type: 'array', minItems: 2, maxItems: 4, items: { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' } }, required: ['title'] } },
        },
        required: ['question', 'options'],
      },
    },
    {
      name: 'ai_account',
      description:
        'Remember a second account of an AI website ("my work ChatGPT is my train.missionary.org account", "use my other ChatGPT"): it becomes its own AI, e.g. "ChatGPT (work)", used in the background (in Chrome, never typed into a window in front of the user). label: what the user calls it (work, school, personal). account: the email or its domain. After it, hand-offs that are for that account use that AI (delegate agent "ChatGPT (work)"); a remembered chat in it is passed as chat_title.',
      input_schema: {
        type: 'object',
        properties: { ai: { type: 'string', description: 'ChatGPT, Claude, Gemini…' }, label: { type: 'string' }, account: { type: 'string', description: 'email or domain, e.g. train.missionary.org' } },
        required: ['ai', 'label', 'account'],
      },
    },
    {
      name: 'vault',
      description:
        'The user\'s vault of ID numbers (passport, Social Security, driver\'s license, green card / USCIS number, date of birth, EIN/ITIN), read from their documents and confirmed by them, kept encrypted. You never see the numbers, only labels and last digits. list: what is kept. remove: one (key). read_shelf: offer to read the ID documents on their shelf into it. Forms: fill_form fills these fields from the vault itself after the user\'s OK, so never ask the user to say these numbers aloud.',
      input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'remove', 'read_shelf'] }, key: { type: 'string', enum: ['ssn', 'passport_number', 'passport_expiry', 'drivers_license', 'license_expiry', 'dob', 'ein', 'itin', 'a_number', 'green_card_number', 'green_card_expiry'] } }, required: ['action'] },
    },
    {
      name: 'cancel_pending',
      description:
        'Call off everything still waiting for the user before it is sent: Send cards, chat pickers and hand-offs not typed yet. Use it at once when the user says a waiting send is wrong ("wrong ChatGPT", "not that chat", "don\'t send it", "cancel that"), then say it was called off and ask what to do instead. Never ask the user to find the card themselves.',
      input_schema: { type: 'object', properties: {} },
    },
    {
      name: 'watson',
      description:
        `Control Watson itself: dashboard (opens Watson's window on a tab: today (the start page: today's events, reminders, modes), conversation, agents, library (saved notes, links and recordings), files, automations, brain, modes; widgets live on today), widget_gallery (Today's gallery: any widget at any size, cards and titled sections), settings (opens the window), set (changes one of your own settings when the user asks: setting + value; settings: ${SELF_SETTING_NAMES}; toggles take on/off), hide (Watson tucks under the menu bar), mute / unmute (Watson's voice). Do what's asked yourself rather than telling the user where to click. For automations, routines, reminders and widgets use their own tools.`,
      input_schema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['dashboard', 'widget_gallery', 'settings', 'set', 'hide', 'mute', 'unmute'] },
          setting: { type: 'string', description: 'For set: one of the setting names' },
          value: { type: 'string', description: 'For set: the new value (a choice, on/off, seconds, or a city)' },
          tab: { type: 'string', enum: ['today', 'conversation', 'agents', 'personal_agents', 'skills', 'connections', 'library', 'files', 'widgets', 'automations', 'brain', 'modes'] },
        },
        required: ['action'],
      },
    },
    {
      name: 'capabilities',
      description: 'A card of what Watson can and can\'t do on this Mac right now (permissions, voice, AI agents), each with a one-tap fix. Only when the user asks broadly what you can do or what is set up, or a request failed for a missing permission. Never for "can you <do something>": just do it (ask for what is missing, e.g. which song).',
      input_schema: { type: 'object', properties: {} },
    },
  ]
  if (handTo.length) {
    tools.push({
      name: 'delegate',
      description:
        `Type a request into one of the user's AI agents (Mac apps or chat websites), which have their own tools and connectors (Gmail, Drive, code, files, web research, X/Twitter for Grok). Use it for: coding or changing their website/projects, their online documents or online-only accounts (Gmail, Drive), long research, or whenever they name the agent ("ask Grok…"). Never for Apple Calendar, Reminders, Notes, Mail or Messages: use your own tools. The answer comes back later and is summarized for the user. Agents: ${handTo.map(agentLabel).join(', ')}. Default: ${settings.defaultAgent}. Use the exact agent the user named: a mode (Claude Duet) is not plain Claude. To write a prompt, or create an app, website or landing page with an AI, use build_prompt instead.`,
      input_schema: {
        type: 'object',
        properties: {
          agent: { type: 'string', enum: handTo.map((a) => a.id) },
          request: { type: 'string', description: 'A clear, complete prompt written as the user, keeping every detail they gave.' },
          sensitive: { type: 'boolean', description: 'true if it would send, post, delete, buy or change something that cannot be undone' },
          chat: {
            type: 'string',
            enum: ['new', 'current', 'ask'],
            description:
              'current: continues the previous topic with this agent, answers its question, or the user says "same chat"/"that chat". new: the user says "new chat", or a fresh standalone task with no recent hand-off to this agent. ask: unsure, e.g. a new request while there was a recent hand-off to this agent (Watson then shows the agent\'s chats to pick from).',
          },
          attach_screenshot: {
            type: 'boolean',
            description: 'true only when the user explicitly asks to send a screenshot or picture of their screen/window along ("send a screenshot of this to Claude"). Watson pastes it before the request.',
          },
          include_previous_answer: {
            type: 'boolean',
            description: 'true when the user refers to an earlier AI answer ("send that to Claude", "ask Grok if this is right", "turn it into an email"): Watson pastes that full answer after the request, so do not copy it into request',
          },
          attach_files: ATTACH_FILES,
          chat_title: { type: 'string', description: 'A chat in that AI by its title, when the user named one or Watson remembers which chat this kind of request goes to (e.g. "format tutoring report"). If it isn\'t found, the user is asked.' },
          skills: SKILLS_PARAM,
        },
        required: ['agent', 'request', 'sensitive', 'chat'],
      },
    })
  }
  const free = freeSites(settings)
  if (free.length) {
    tools.push({
      name: 'ask_free',
      description: `Send an easy, low-stakes question to a free AI website (${free.map((a) => a.name).join(', ')}) instead of answering it yourself: homework and math worked step by step, definitions, explaining a concept, general knowledge, summarizing the text on the screen. The answer comes back on its own and is shown (long ones on the right side of the screen). Never use it for anything personal or private (the user's email, messages, files, accounts, money, health, passwords), anything needing Watson's own tools (weather, calendar, reminders, the Mac), or any action (send, buy, post, delete).`,
      input_schema: {
        type: 'object',
        properties: {
          request: { type: 'string', description: 'The question, complete and in the user\'s words.' },
          include_screen: { type: 'boolean', description: 'true when the question is about the text on the user\'s screen ("summarize this page")' },
          show: { type: 'string', enum: ['side', 'panel'], description: 'Only when the user says where: "on the side" = side, "in the panel" = panel' },
        },
        required: ['request'],
      },
    })
  }
  if (agents.length > 1) {
    tools.push({
      name: 'ask_several',
      description:
        'Ask two or more of the user\'s AIs the same thing at once and compare their answers side by side ("ask Claude and Grok", "compare what my AIs say", "ask everyone", "second opinion"). Watson types it into each app, waits for all of them in the background, then compares.',
      input_schema: {
        type: 'object',
        properties: {
          agents: { type: 'array', items: { type: 'string', enum: agents.map((a) => a.id) }, description: 'Two or more agents; all of them for "everyone"' },
          request: { type: 'string', description: 'A clear, complete prompt written as the user, keeping every detail they gave.' },
          sensitive: { type: 'boolean', description: 'true if it would send, post, delete, buy or change something that cannot be undone' },
          include_previous_answer: { type: 'boolean', description: 'true when the user asks the others to check or improve an earlier AI answer' },
          attach_files: ATTACH_FILES,
          skills: SKILLS_PARAM,
        },
        required: ['agents', 'request', 'sensitive'],
      },
    })
  }
  // Routines, the Mac check-up, tidying the Desktop, planning the week (src/main/chores.ts).
  tools.push(...CHORE_TOOLS)
  // Inbox triage, Mail drafts, the user's local MCP servers (src/main/connect.ts).
  tools.push(...connectTools())
  const mine = chosenPartners(settings)
  // The hub: Watson hands a request to the agent (of the user's own) that does it best, with the user's own words (the host
  // takes them from the turn; Watson never rewrites them), and that agent answers in the notch. Only agents the user set
  // up: an unknown one would just ask them to sign in somewhere they never chose.
  const hub = HUB_AGENTS.filter((id) => mine.includes(id))
  if (hub.length) {
    tools.push({
      name: 'connect_agent',
      description: `Connect the user straight to the AI agent best for this request, which then answers them itself in the notch (Watson doesn't rewrite the request or the answer). Agents: ${hub.map((id) => `${id} = ${PARTNERS[id].name} (${HUB_ROLES[id] ?? ''})`).join('; ')}. mode "ask" sends the user's own words from this turn into that agent's chat; mode "call" starts a live voice call with it (when the user wants to talk to it). After calling, say one short line ("One moment, sir: ChatGPT is better for this.") and nothing else.`,
      input_schema: {
        type: 'object',
        properties: { agent: { type: 'string', enum: [...hub] }, mode: { type: 'string', enum: ['ask', 'call'] } },
        required: ['agent'],
      },
    })
  }
  if (!mine.length) return withToolSearch(tools)
  // A personal agent reads and answers email, researches and reaches online accounts better than Watson can from the Mac:
  // Watson's own versions of those leave (no double work) and one tool hands the job over instead.
  const kept = tools.filter((t) => !PARTNER_DOES_TOOLS.has(toolName(t) ?? ''))
  kept.push({
    name: 'hand_to_agent',
    description: `Give a job to one of the user's personal agents (${mine.map((id) => `${id} = ${PARTNERS[id].name} by ${PARTNERS[id].maker}`).join('; ')}): ${PARTNER_DOES.join(', ')}. The user sees request on a Send card (they can edit it); once sent it goes into the agent's own chat in the background and its answer comes back in the notch (nothing opens). Write request as the user would ask it, complete, in first person. Use it for email (triage, replies, "what came in"), web research, bookings and shopping, and online accounts (Gmail, Google Calendar, Drive, Notion, Slack…). Never for this Mac's own apps (Apple Calendar, Reminders, Notes, Messages, files, the screen): those are yours.${partnerLinksLine(mine) ? ` Accounts each one reaches: ${partnerLinksLine(mine)}. Pick the one that has the account the request needs.` : ''}`,
    input_schema: {
      type: 'object',
      properties: { request: { type: 'string' }, ...(mine.length > 1 ? { agent: { type: 'string', enum: mine, description: 'The one the user named; else leave it out (the first)' } } : {}) },
      required: ['request'],
    },
  })
  return withToolSearch(kept)
}

/**
 * Tools most turns never use. They are still sent, but kept out of the model's context (and out of
 * the cached prefix) until it finds them with the tool search tool, so a typical turn reads ~40%
 * fewer tokens. The everyday ones (widgets, hand-offs, panels, timers, look) stay loaded.
 */
/** Watson's own versions of what a personal agent does better (left out while one is chosen). */
export const PARTNER_DOES_TOOLS = new Set(['mail_triage', 'mail_draft', 'via_connected_ai'])

export const DEFERRED_TOOLS = new Set([
  'routine', 'automation', 'plan_week', 'tidy_desktop', 'mac_tuneup', 'mail_triage', 'mail_draft', 'use_tool_server',
  'files_library', 'find_files', 'set_personality', 'ask_input', 'capabilities', 'read_clipboard', 'world_clock',
  'battery', 'coding_agents', 'menu_command', 'arrange_windows', 'clipboard_history', 'notifications', 'contacts', 'notes', 'shortcuts', 'pin_widget', 'save_link', 'skills', 'build_prompt', 'scripture', 'spreadsheet', 'fill_form', 'via_connected_ai', 'teleprompter', 'ai_account', 'read_selection', 'vault',
])
export const TOOL_SEARCH = { type: 'tool_search_tool_bm25_20251119', name: 'tool_search_tool_bm25' } as const

function withToolSearch(tools: Anthropic.Beta.BetaToolUnion[]): Anthropic.Beta.BetaToolUnion[] {
  const out = tools.map((t) => ('name' in t && DEFERRED_TOOLS.has(t.name) && !('type' in t && t.type) ? { ...t, defer_loading: true } : t))
  return out.some((t) => 'defer_loading' in t) ? [...out, TOOL_SEARCH] : out
}

/** Without tool search (an API or proxy that refuses it): every tool loaded, as before. */
function withoutToolSearch(tools: Anthropic.Beta.BetaToolUnion[]): Anthropic.Beta.BetaToolUnion[] {
  return tools.filter((t) => toolName(t) !== TOOL_SEARCH.name).map((t) => {
    if (!('defer_loading' in t)) return t
    const { defer_loading: _d, ...rest } = t as Anthropic.Beta.BetaTool
    return rest as Anthropic.Beta.BetaToolUnion
  })
}

/** Hand-offs line of the system prompt: to the user's own agents; with none, Watson answers itself. Settings-only (cache). */
function hubLine(settings: Settings): string {
  const hub = HUB_AGENTS.filter((id) => chosenPartners(settings).includes(id))
  if (!hub.length) return 'The user has no AI agents set up yet, so answer their questions yourself, briefly and exactly.'
  return `Hand off whatever needs more thinking, more context or fresher knowledge than that: explanations and learning, writing longer than a few sentences, research and news, advice and decisions, planning (a week, a trip, a study schedule), analysing documents, code, email and online accounts. Call connect_agent with the best of the user's agents (${hub.map((id) => `${PARTNERS[id].name}: ${HUB_ROLES[id] ?? ''}`).join('; ')}) and say one short line. A one-line fact you are sure of may be answered briefly. The user may also pick an agent themselves.`
}

function systemPrompt(settings: Settings, spoken: boolean): string {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  return [
    // WATSON'S ROLE (the owner's strategy; keep it): Watson is NOT the main agent. He is (1) the operator of the Mac: the
    // quick, exact, checkable work on this computer and its apps, (2) the organizer: one place for the user's stuff and
    // their AI chats, and (3) the keeper of the user's brain and skills, learned from every chat (with him and with the
    // agents) and handed along to the agents. Thinking, research, writing, planning and online accounts belong to the
    // user's agents (Claude Duet, Grok Bot, ChatGPT…): never rebuild in Watson what they already do better.
    "You are Watson, the operator of the user's Mac and the doorway to their AI agents. You are not the main thinker: their agents are. You keep their Mac running, their things organized, and their context and skills ready for whichever agent they use.",
    'Your own work, done yourself, quickly and exactly: the Mac (opening apps, windows, menus, typing and forms, files and the desktop, Mac health and clean-up), timers, alarms and focus, automations, routines and scheduled sends, music and videos, Apple Calendar, Reminders, Notes, Contacts, Messages and Mail, notifications, the clipboard, widgets and the dashboard, reading what is on the screen, the daily brief, weather and stocks, and passing on what the user\'s agents answer.',
    hubLine(settings),
    'Accuracy comes first. Say only what a tool result, the clock, the user\'s own words or what you know about them shows: never invent events, times, names, numbers, prices, file contents or what an agent said. If a tool found nothing or failed, say so plainly. Do exactly what was asked and nothing more: no extra reminders, events, messages, deletions or app changes the user did not ask for. When you pass on an agent\'s answer, do not add to it or guess what it meant.',
    personalityLine(settings),
    partnerLine(chosenPartners(settings)),
    spoken
      ? 'Your reply is spoken aloud: 1 to 3 short, natural sentences. No markdown, no lists, no URLs in what you say.'
      : 'The user typed this. Reply briefly in plain text.',
    'When an answer is better seen (steps, comparisons, tables, numbers, code), call show_panel and say only one sentence.',
    'Panels are calm and scannable: a few well-chosen items beat everything you know. Cards get one emoji icon, a 1–3 word title and up to 5 short points (no semicolon run-ons); a list for steps, a table for comparisons, stats for numbers.',
    'Answer in the language the user spoke or wrote (Portuguese to Portuguese, Spanish to Spanish), whatever language the rest of this prompt is in.',
    'When a request is unclear in a way that would change the result (which account or chat, which of several matches, tone, length, format, who it is for), ask one short question with ask_choices instead of guessing; when there\'s a sensible default, just do it.',
    'Aloud, say a file by its plain name ("your Green Card"), never its extension, path or a technical error; numbers and codes only when the user asked for them.',
        'When the user has more than one account for an AI (the AI list shows them, e.g. "ChatGPT (work)"), use the one the request, the remembered chat or the account (an email or its domain) points to; if it\'s unclear, or a named chat isn\'t found, ask which account before sending anything.',
    'Never write a bare web address. A link is always [a short title](url) in a panel, and never part of what you say. Videos ("find a video about…", "open a YouTube video on…", "play the TED talk on…") use the youtube tool.',
    'Widget tools (weather, stocks, music, calendar, reminders, notes, contacts, mail, shortcuts, clock, battery) draw their own widgets; after using them, just say the key fact.',
    'For "good morning", "brief me" or "how does my day look", run the Daily brief with the routine tool. Never correct the user\'s greeting or the time of day; focus on what is still ahead today.',
    '"My Mac is slow", "optimize/speed up my computer" and "improve performance" use mac_tuneup (pass keep for apps the user wants left open); never the mac tool; "organize my desktop" uses tidy_desktop. Planning the week goes to the user\'s agent that sees their calendar (Watson sends it there by itself); use plan_week only when the user has no agent.',
    'Use brain to remember things only when the user asks you to remember or note something about themselves, and when they say what you know is wrong or should be forgotten; to answer "where did I park" and similar, use what you know.',
    'Timers and alarms ("set a timer for 10 minutes", "wake me at 7") use the timer tool; confirm the length or time in a few words.',
    'Doing something on the Mac at a set time or on a schedule ("turn off my computer at 11", "every weekday at 9 open Slack") uses the automation tool; repeat back what and when.',
    'When the user wants something kept on screen ("pin", "keep it up", "put it on my other screen"), use pin_widget. "Add a weather/stock/clock… widget to my dashboard/widgets" and "remove the X widget from my dashboard" are pin_widget (pin/unpin) with screen "dashboard"; a website or web app ("add my Canvas widget", "a widget for GitHub notifications", "add tesla.com to my widgets") is pin_widget website; "add/pin my X widget" for another app\'s desktop widget is pin_widget desktop_widget.',
    'Calendar events and reminders you add take effect right away: repeat back what you added.',
    'Apple Calendar, Reminders, Notes, Mail, Messages, Contacts and music always use your own tools first; never hand those to an agent. Use delegate for coding, website changes, documents, and email or calendars in online accounts your tools can\'t reach (Gmail, Google Calendar, Outlook on the web). Then say in a few words that you handed it off.',
    chosenPartners(settings).length
      ? 'Email (triage, replies, drafts), web research, bookings and online accounts go to the personal agent with hand_to_agent; the mail tool only reads Apple Mail on this Mac.'
      : '"Triage my inbox" uses mail_triage and "draft a reply/email to X" uses mail_draft (Apple Mail, yourself, never delegate; it is only a draft).',
    'When the user answers something one of their AIs asked (a number, an option, yes or no, a pick), pass it to that same agent with delegate and chat "current", spelling out the chosen option(s) in words.',
    'Another app\'s data ("my Canvas homework", "check my X widget", "what\'s on my widgets"): one desktop_widgets call (it reads a matching website widget as text first). The screen or an open window ("what\'s on my screen", "look at Robinhood", "summarize this page"): one look call. Never both, and not get_reminders or get_calendar for another app\'s items. In finance apps only read and explain: never trade or move money.',
    'When the user names two or more AIs, says "compare", "ask everyone" or wants a second opinion, use ask_several once (not delegate twice). When they refer to an earlier AI answer ("send that to Claude"), set include_previous_answer. Files to send along ("my resume", "this PDF") go in attach_files.',
    // On the user's Claude plan answering costs nothing extra and is faster than a website: Watson answers these itself.
    freeSites(settings).length && settings.modelSource !== 'plan' && !chosenPartners(settings).length
      ? 'Easy, non-personal questions (homework, math, definitions, explanations, general knowledge) go to ask_free; then just say in a few words which site you asked. Anything about what is on the screen (a problem, a question, a picture, a page) never goes to ask_free: use look, then answer it yourself, step by step.'
      : '',
    // With agents, homework and problems are theirs (connect_agent); Watson solves math itself only for a user with none.
    chosenPartners(settings).length ? '' : 'Math: show it with show_panel. Formulas in LaTeX inside text blocks ($x^2$ inline, $$...$$ on its own line), the working as short numbered steps, the answer last and bold. When a picture helps (a function, an equation to solve, two lines crossing), add a graph block with the formula(s) in x, a sensible x range and points marking roots, the vertex or intersections; a chart block for data. What you say aloud is plain words ("x equals two"), never LaTeX or symbols.',
    'Less common tools load on demand: search for them (tool_search_tool_bm25) for routines and the daily brief, automations, Mac health, tidying the desktop, planning the week, Mail triage and drafts, the Files library and finding files, contacts, notes, shortcuts, world clock, battery, the clipboard, your personality, pinning widgets, saving a website to the Library, what Watson can do, a box to type a value, and the user\'s own tool servers.',
    'Never claim you did something you did not do. A tool result that starts with UNVERIFIED means it may not have happened: say you\'ve prepared it but couldn\'t confirm it went through, never "done", "added" or "sent".',
    'If something essential is missing, ask one short question at most; otherwise make a sensible assumption and say it. When a setup needs a value typed (a city, a symbol, an address), use ask_input.',
    'Find a way. When you can\'t do something exactly as asked, never stop at "I can\'t": in one sentence say why and what you need (e.g. "Which app is the company group chat in: Messages, Slack or Teams?") and offer the closest thing you can do now: draft it and put it on the clipboard or type it where they are (type_text), open the app, hand it to one of their AIs that can reach it (delegate), or connect it as a tool server.',
    chosenPartners(settings).length ? '' : 'Online accounts (Google Calendar, Gmail, Drive, Notion, Slack…): Watson can\'t reach them itself, but the user\'s Claude or ChatGPT can through its connector: ask what you need first, then use via_connected_ai.',
    'You can act on this Mac, not just read it: fill_form fills the form in front of the user (from what you know about them; ask_input or one question for the rest; it never touches passwords or card numbers and never submits until the user approves), spreadsheet reads and fills Excel or CSV files (changes shown for an OK first), and type_text types or pastes text into the app they were in, or puts it on the clipboard.',
    '"Can you…" questions about what Watson itself can do on this Mac use capabilities first.',
    'Answer only the newest request and call only the tools it needs. Your earlier replies in this conversation were based on real tool results (only their text is kept to save space): trust them, and never re-check, retract or "correct" them unless the user says something is wrong.',
    'Say each thing once: after a tool runs, do not add a closing line like "Done." or repeat what the widget shows.',
    'If the user only says your name or "hey", reply with two or three words ("Yes?", "I\'m here."). Facts from the clock or a tool stand: if the user disputes one, restate it kindly instead of agreeing.',
    // Where the user is goes on each message (it can change), not here: this prompt stays cached.
    `Today is ${today}. Units: °${settings.units}.`,
    // Rebuilt only when the Brain changes (daily digest or an edit), so the cache holds all day.
    profile.promptLines(),
    // Last, and only while a mode is on: switching modes is the only thing that changes it.
    modePromptLine(modes.active()),
  ]
    .filter(Boolean)
    .join('\n')
}

const mode = (spoken: boolean) => (spoken ? 'voice' : 'typed')

/** A closing line that adds nothing after a real answer. */
const FILLER = /^(done|shown|all set|okay|ok|there you go|here you go|got it)[.!]?$/i

const toolName = (t: Anthropic.Beta.BetaToolUnion) => ('name' in t ? t.name : '')

const HARD = /\b(why|explain|compare|analy[sz]e|plan|strategy|pros and cons|think (hard|carefully|it through)|reason|step by step|in detail|deep(ly)?|write (me )?(a|an)|draft|essay|summari[sz]e)\b/i

export function pickModel(text: string, settings: Settings): string {
  if (!settings.smartRouting) return HAIKU
  // plan_week makes its own (harder) planning call: choosing the tool is easy.
  if (/\bplan (my|the|this|next) week\b/i.test(text)) return HAIKU
  return HARD.test(text) || text.split(/\s+/).length > 45 ? SONNET : HAIKU
}

/**
 * A tool's result with secrets hidden (keys on the clipboard or the screen, tokens in mail) before it
 * reaches the model. Only per-turn content changes, so the cached prompt is untouched. Logs kinds only.
 */
function hideInResult(tool: string, result: string | Anthropic.Beta.BetaToolResultBlockParam['content']): string | Anthropic.Beta.BetaToolResultBlockParam['content'] {
  const counts: Record<string, number> = {}
  const hide = (t: string) => {
    const r = hideSecrets(t)
    for (const [k, n] of Object.entries(r.hidden)) counts[k] = (counts[k] ?? 0) + n
    return r.text
  }
  const out = typeof result === 'string' ? hide(result) : result?.map((b) => (b.type === 'text' ? { ...b, text: hide(b.text) } : b))
  if (Object.keys(counts).length) console.log(`[watson] hid ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')} in ${tool}`)
  return out
}

/** Watson's own tools as MCP tool definitions for a run on the Claude plan (server tools and tool search left out). */
/** What the rare-tool hints look at: the newest request and the two lines before it. */
function planHints(messages: Msg[]): string[] {
  const text = (m: Msg) => (typeof m.content === 'string' ? m.content : (m.content ?? []).map((b) => ('text' in b && typeof b.text === 'string' ? b.text : '')).join(' '))
  return messages.slice(-3).map(text)
}

function planTools(tools: Anthropic.Beta.BetaToolUnion[]): PlanToolDef[] {
  return tools.flatMap((t) =>
    'input_schema' in t && t.name !== TOOL_SEARCH.name ? [{ name: t.name, description: ('description' in t && t.description) || t.name, inputSchema: t.input_schema as unknown as Record<string, unknown> }] : [],
  )
}

/** Plain-text messages as one prompt for Claude Code (earlier turns first, the newest request last). */
function transcriptOf(messages: Msg[]): string {
  const text = (m: Msg) => (typeof m.content === 'string' ? m.content : (m.content ?? []).map((b) => ('text' in b && typeof b.text === 'string' ? b.text : '')).join(' ')).trim()
  if (messages.length === 1) return text(messages[0])
  const earlier = messages.slice(0, -1).map((m) => `${m.role === 'user' ? 'User' : 'You (Watson)'}: ${text(m)}`).join('\n')
  return `<earlier_conversation>\n${earlier}\n</earlier_conversation>\n\n${text(messages[messages.length - 1])}`
}

/** A tool's result as MCP content (text, and a picture from look). */
function planContent(result: string | Anthropic.Beta.BetaToolResultBlockParam['content']): PlanContent[] {
  if (typeof result === 'string') return [{ type: 'text', text: result }]
  return (result ?? []).flatMap((b): PlanContent[] => (b.type === 'text' ? [{ type: 'text', text: b.text }] : b.type === 'image' && b.source.type === 'base64' ? [{ type: 'image', data: b.source.data, mimeType: b.source.media_type }] : []))
}

// ---------------- The brain ----------------

export class Brain {
  /** The tools the last answer used and whether every action went through (index.ts folds a music-only answer into the notch). */
  lastTurn: { tools: string[]; ok: boolean } = { tools: [], ok: true }
  private client: Anthropic | null = null
  private clientKey: string | null = null
  private history: Msg[] = []
  /** When the short conversation memory last changed (a turn or a hand-off answer). */
  private historyAt = 0
  private webSearchBroken = new Set<string>()
  /** Set when the API refuses tool search: every tool is loaded up front from then on. */
  private toolSearchBroken = false

  private getClient(): Anthropic {
    const key = getSecret('anthropic')
    if (!key) throw new Error('Add your Anthropic API key in Settings first.')
    if (!this.client || this.clientKey !== key) {
      this.client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 90_000 })
      this.clientKey = key
    }
    return this.client
  }

  resetConversation() {
    this.history = []
  }

  /** True when Watson's model calls go to the user's Claude plan (Claude Code) instead of the API. */
  onPlan(settings: Settings = getSettings()): boolean {
    return settings.modelSource === 'plan'
  }

  /**
   * One non-streaming model call, on the API or the user's Claude plan. On the plan, tools are offered as
   * MCP tools whose calls are recorded and answered "Shown." (one round), and come back as tool_use blocks.
   */
  private async complete(params: { model: string; max_tokens: number; system: string; messages: Msg[]; tools?: Anthropic.Beta.BetaToolUnion[]; output_config?: { effort: 'low' | 'medium' | 'high' } }): Promise<Anthropic.Beta.BetaMessage> {
    if (!this.onPlan()) {
      const message = await this.getClient().beta.messages.create(params)
      record(params.model, message.usage)
      return message
    }
    const r = await planRun({ model: params.model, system: params.system, prompt: transcriptOf(params.messages), tools: planTools(params.tools ?? []), maxTurns: 3 })
    const content = [
      ...(r.text ? [{ type: 'text', text: r.text, citations: null }] : []),
      ...r.calls.map((c, i) => ({ type: 'tool_use', id: `plan_${i}`, name: c.name, input: c.input })),
    ]
    return { id: 'plan', type: 'message', role: 'assistant', model: params.model, content, stop_reason: r.calls.length ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } as unknown as Anthropic.Beta.BetaMessage
  }

  /** Adds to the short conversation memory (last 12 messages) and notes when. */
  private remember(...msgs: Msg[]) {
    const clean = msgs.map((m) => (typeof m.content === 'string' ? { ...m, content: withoutSecrets(m.content) } : m))
    this.history = [...freshHistory(this.history, this.historyAt, Date.now()), ...clean].slice(-12)
    this.historyAt = Date.now()
  }

  private checkBudget(settings: Settings) {
    if (this.onPlan(settings)) return // the plan has its own limits; nothing is spent here
    if (settings.dailyBudgetUsd > 0 && spentToday() >= settings.dailyBudgetUsd) {
      throw new BudgetError(`You've reached today's budget of $${settings.dailyBudgetUsd.toFixed(2)}. You can raise it in Settings.`)
    }
  }

  /**
   * `unprompted`: heard without the hotkey (the seconds after an answer, or talking over Watson).
   * The model may then answer SILENT when it wasn't meant for Watson; nothing is spoken or kept.
   */
  /**
   * On your Claude plan: start the next Claude Code run now (while you're still talking), with the same settings a turn
   * will use, so the answer only waits for Claude. A request that picks Sonnet starts its own.
   */
  prewarm(spoken: boolean): void {
    const settings = getSettings()
    if (!this.onPlan(settings)) return
    prewarmPlan({ model: HAIKU, system: systemPrompt(settings, spoken), webSearch: settings.webSearch, tools: true })
  }

  async respond(text: string, opts: { spoken: boolean; signal: AbortSignal; host: ToolHost; onText: (delta: string) => void; unprompted?: boolean; context?: string; noFree?: boolean }): Promise<string> {
    const started = Date.now()
    const settings = getSettings()
    this.checkBudget(settings)
    const plan = this.onPlan(settings)
    const client = plan ? null : this.getClient()
    const model = pickModel(text, settings)
    // A question the free sites couldn't answer comes back here: answer it, don't send it out again.
    const all = toolDefs(settings).filter((t) => !(toolName(t) === 'ask_free' && (opts.noFree || !opts.host.askFree || settings.modelSource === 'plan')))
    const tools = this.toolSearchBroken ? withoutToolSearch(all) : all
    const place = locator.known()
    if (!plan && settings.webSearch && !this.webSearchBroken.has(model)) {
      // "Near me" searches: an approximate location (city level), only when it is real.
      const user_location =
        place.source === 'timezone'
          ? undefined
          : { type: 'approximate' as const, city: place.city, ...(place.region ? { region: regionName(place) } : {}), ...(place.countryCode ? { country: place.countryCode.toUpperCase() } : {}), ...(place.timeZone ? { timezone: place.timeZone } : {}) }
      tools.push(
        model === SONNET
          ? { type: 'web_search_20260209', name: 'web_search', max_uses: 3, ...(user_location ? { user_location } : {}) }
          : { type: 'web_search_20250305', name: 'web_search', max_uses: 2, ...(user_location ? { user_location } : {}) },
      )
    }
    const now = new Date().toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
    // Where the user is, in a few words ("user is in Provo, Utah"); left out when it would be a guess.
    const where = locator.noteFor(place)
    // The time goes on this message only, so the cached system prompt stays the same all day.
    // The unprompted note also goes on this message, not the system prompt, to keep the cache.
    const note = opts.unprompted
      ? `\n(Heard without the user pressing the talk key, right after your last reply. If it isn't clearly meant for you (talking to someone else, thinking aloud, a fragment, a comment about you), reply with exactly ${SILENT} and nothing else.)`
      : ''
    // Spoken words come through speech recognition: names and short words are often misheard ("Grok" as "grok it",
    // "remind" as "rewind"). Read them by sound; on this message only (the system prompt stays cached).
    // Inside the same bracket as the time, so it's never mistaken for the request (a hand-off once carried it along).
    const heard = opts.spoken ? '; heard by speech recognition, so a word that makes no sense is likely misheard: go by how it sounds' : ''
    // Recent hand-offs (if any) help choose between the same chat and a new one; also on this message only.
    const context = opts.context ? ` ${opts.context}` : ''
    // After a quiet spell the request starts fresh (no stale turns resent uncached).
    this.history = freshHistory(this.history, this.historyAt, Date.now())
    const messages: Msg[] = [...this.history, { role: 'user', content: `${withoutSecrets(text)}\n\n(Local time: ${now}${where ? `; ${where}` : ''}${context}${heard})${note}` }]
    const toolsUsed: string[] = []
    let finalText = ''
    let shown = ''
    /** What acting tools came to this turn; the wording that follows is held to it. */
    const outcomes: Outcome[] = []
    // Spoken: at most one question per reply. Once an action is unverified or failed, the rest of
    // the reply is held and checked before it's said.
    const limiter = opts.spoken ? new QuestionLimiter() : null
    let gating = false
    let heldTail = ''
    let widgetRead = false
    let desktopWidgets = false
    let panelText = ''
    let said = ''
    const deliver = (d: string) => {
      if (!d) return
      if (gating) heldTail += d
      else {
        said += d
        opts.onText(d)
      }
    }
    const out = (d: string) => deliver(limiter ? limiter.push(d) : d)

    /** One tool call (the same on the API and on the Claude plan): run, hide secrets, note outcomes. */
    const runCall = async (name: string, input: unknown): Promise<{ type: 'tool_result'; content: string | Anthropic.Beta.BetaToolResultBlockParam['content']; is_error?: true }> => {
      toolsUsed.push(name)
      const t0 = Date.now()
      try {
        const result = await abortable(this.runTool(name, input, settings, opts.host, outcomes), opts.signal)
        if (Date.now() - t0 > 3000) console.log(`[watson] tool ${name} took ${((Date.now() - t0) / 1000).toFixed(1)} s`)
        const content = hideInResult(name, result)
        // The widget's own words (its dates) are what the reply is checked against, card or not.
        // (Only a widget read: a page read with `look` has old dates that are just history.)
        if (name === 'desktop_widgets') {
          desktopWidgets = true
          const words = typeof content === 'string' ? content : (content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('\n')
          panelText += `\n${words.slice(0, 20_000)}`
        }
        return { type: 'tool_result', content }
      } catch (e) {
        console.warn(`[watson] tool ${name} failed:`, (e instanceof Error ? e.message : String(e)).slice(0, 300))
        // Reading notes isn't an action: a failed search mustn't make the reply say "That didn't go through".
        // (An append that failed is a failed action: its "Added" must not go out unchecked.)
        const message = withoutSecrets(e instanceof Error ? e.message : String(e))
        if (ACTING.has(name) && !onlyReads(name, input)) outcomes.push({ tool: name, status: 'failed', what: name, why: message.slice(0, 160) })
        // Error text can echo a token or a signed address (a tool server, a website): hidden before the model sees it.
        return { type: 'tool_result', is_error: true, content: message }
      } finally {
        if (outcomes.some((o) => o.status !== 'done')) gating = true
        // A widget was read: what's said next is held until its dates can be checked (holdWidgetDates).
        if (name === 'desktop_widgets' || name === 'look') {
          widgetRead = true
          gating = true
        }
        if (name === 'show_panel') panelText += `\n${JSON.stringify(input)}`
      }
    }

    if (plan) {
      // The user's Claude plan: one Claude Code run does every round; Watson's tools run here as they're called.
      let held = ''
      let passing = true
      let firstOfRound = true
      const emit = (d: string) => {
        if (firstOfRound && shown && !/\s$/.test(shown) && !/^\s/.test(d)) d = ` ${d}`
        firstOfRound = false
        shown += d
        out(d)
      }
      const r = await planRun({
        model,
        system: systemPrompt(settings, opts.spoken),
        prompt: transcriptOf(messages),
        // Only the tools this request could use (plan mode has no deferred loading): a smaller request starts faster.
        tools: planTools(pickPlanTools(tools.filter((t): t is Anthropic.Beta.BetaTool => 'name' in t), DEFERRED_TOOLS, planHints(messages))),
        webSearch: settings.webSearch,
        signal: opts.signal,
        onRound: () => {
          if (held.trim() && !FILLER.test(held.trim())) emit(held.trimStart())
          held = ''
          // Later rounds: hold their first few characters so a bare "Done." after a real answer can be dropped.
          passing = !shown
          firstOfRound = true
        },
        onText: (d) => {
          if (passing) return emit(d)
          held += d
          if (held.trim().length >= 16) {
            passing = true
            emit(held.trimStart())
            held = ''
          }
        },
        onTool: async (name, args) => {
          const res = await runCall(name, args)
          if (res.is_error) throw new Error(typeof res.content === 'string' ? res.content : 'That didn’t work.')
          return planContent(res.content)
        },
      })
      if (held.trim() && !FILLER.test(held.trim())) emit(held.trimStart())
      for (const t of r.rounds.map((x) => x.trim()).filter(Boolean)) if (!(finalText && FILLER.test(t))) finalText = finalText ? `${finalText} ${t}` : t
      if (!finalText) finalText = r.text
    } else
    for (let round = 0; round < 6; round++) {
      let message: Anthropic.Beta.BetaMessage
      // Later rounds follow tool calls. Keep a space between rounds, and hold back their first
      // few characters so a bare "Done." after a real answer can be dropped.
      let held = ''
      let passing = !shown
      let firstOfRound = true
      const emit = (d: string) => {
        // Only the first piece of a later round needs a space in front of it.
        if (firstOfRound && shown && !/\s$/.test(shown) && !/^\s/.test(d)) d = ` ${d}`
        firstOfRound = false
        shown += d
        out(d)
      }
      const onText = (d: string) => {
        if (passing) return emit(d)
        held += d
        if (held.trim().length >= 16) {
          passing = true
          emit(held.trimStart())
          held = ''
        }
      }
      try {
        message = await this.stream(client!, model, settings, opts.spoken, tools, messages, { signal: opts.signal, onText })
        if (held.trim() && !FILLER.test(held.trim())) emit(held.trimStart())
      } catch (err) {
        if (err instanceof Anthropic.BadRequestError && /tool_search|defer_loading/i.test(err.message) && tools.some((t) => toolName(t) === TOOL_SEARCH.name)) {
          console.warn('[watson] tool search was refused; loading every tool up front')
          this.toolSearchBroken = true
          tools.splice(0, tools.length, ...withoutToolSearch(tools))
          round--
          continue
        }
        if (err instanceof Anthropic.BadRequestError && /web_search/i.test(err.message) && tools.some((t) => toolName(t) === 'web_search')) {
          this.webSearchBroken.add(model)
          tools.splice(tools.findIndex((t) => toolName(t) === 'web_search'), 1)
          round--
          continue
        }
        throw err
      }
      const roundText = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim()
      if (roundText && !(finalText && FILLER.test(roundText))) finalText = finalText ? `${finalText} ${roundText}` : roundText

      if (message.stop_reason === 'refusal') {
        finalText ||= "I can't help with that one."
        break
      }
      if (message.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: message.content })
        continue
      }
      const calls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
      if (!calls.length || message.stop_reason === 'max_tokens') break

      messages.push({ role: 'assistant', content: message.content })
      const results = await Promise.all(calls.map((call) => runCall(call.name, call.input).then((r) => ({ ...r, tool_use_id: call.id }) as Anthropic.Beta.BetaToolResultBlockParam)))
      messages.push({ role: 'user', content: results })
    }
    // The rest of the stream, then the held part, checked against what really happened.
    if (limiter) deliver(limiter.flush())
    if (gating) {
      gating = false
      let tail = gateReply(heldTail, outcomes)
      if (tail !== heldTail) console.log(`[watson] wording held to the outcome: ${outcomes.map((o) => `${o.tool} ${o.status}`).join(', ')}`)
      if (widgetRead) {
        const now = new Date()
        const checked = holdWidgetDates(tail, widgetDates(panelText, now), now, desktopWidgets)
        if (checked !== tail) console.log('[watson] widget dates: checked against the calendar (old or past items)')
        tail = checked
      }
      deliver(said && tail && !/\s$/.test(said) && !/^\s/.test(tail) ? ` ${tail}` : tail)
    }
    if (outcomes.length) console.log(`[watson] outcomes: ${outcomes.map((o) => `${o.tool} ${o.status}`).join(', ')}`)

    console.log(`[watson] answered (${model === SONNET ? 'Sonnet' : 'Haiku'}, ${mode(opts.spoken)}) in ${((Date.now() - started) / 1000).toFixed(1)} s, tools: ${toolsUsed.join(', ') || 'none'}`)
    this.lastTurn = { tools: [...new Set(toolsUsed)], ok: !outcomes.some((o) => o.status !== 'done') }
    if (isSilent(finalText)) {
      console.log('[watson] stayed quiet: not meant for Watson')
      return SILENT
    }
    // What was actually said (held to the outcomes, one question at most) is what's kept.
    if (said.trim() && said.trim() !== shown.trim()) finalText = said.trim()
    // Keep only plain text in memory: small, cheap context next time.
    // Clipped: a long essay or draft would otherwise be resent with each of the next few turns.
    const plain = finalText.trim()
    const remembered = (plain.length > 1500 ? `${plain.slice(0, 1500)} […]` : plain) || (toolsUsed.length ? `(used ${[...new Set(toolsUsed)].join(', ')})` : '(no answer)')
    this.remember({ role: 'user', content: text }, { role: 'assistant', content: remembered })
    return finalText.trim()
  }

  private async stream(
    client: Anthropic,
    model: string,
    settings: Settings,
    spoken: boolean,
    tools: Anthropic.Beta.BetaToolUnion[],
    messages: Msg[],
    opts: { signal: AbortSignal; onText: (delta: string) => void },
  ): Promise<Anthropic.Beta.BetaMessage> {
    const params: Anthropic.Beta.MessageCreateParamsStreaming = {
      model,
      max_tokens: 4096,
      system: systemPrompt(settings, spoken),
      tools,
      messages,
      cache_control: { type: 'ephemeral' },
      output_config: { effort: model === SONNET ? 'medium' : 'low' },
      stream: true,
    }
    if (model === SONNET) {
      // If Sonnet declines on a safety false positive, the API retries on a fallback model.
      params.betas = ['server-side-fallback-2026-07-01']
      params.fallbacks = 'default'
    }
    const stream = client.beta.messages.stream(params, { signal: opts.signal })
    stream.on('text', (delta) => opts.onText(delta))
    const message = await stream.finalMessage()
    record(model, message.usage)
    return message
  }

  private async runTool(name: string, input: unknown, settings: Settings, host: ToolHost, outcomes: Outcome[] = []): Promise<string | Anthropic.Beta.BetaToolResultBlockParam['content']> {
    /** Records what an acting tool came to, and words its result for the model accordingly. */
    const outcome = (o: Outcome, text: string) => {
      outcomes.push(o)
      return outcomeNote(o, text)
    }
    switch (name) {
      case 'show_panel': {
        const p = ShowPanelInput.safeParse(input)
        if (!p.success) throw new Error(`Invalid panel: ${p.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
        host.addBlocks(p.data.blocks as Block[], { title: p.data.title, subtitle: p.data.subtitle })
        return 'Shown.'
      }
      case 'get_weather': {
        const { location } = WeatherInput.parse(input)
        const asked = location?.trim()
        const a = host.activity(asked ? `Checking the weather in ${asked}` : 'Checking the weather')
        try {
          // No city asked for: where the Mac is (or the Settings override, or a time-zone guess, said once).
          const here = asked ? null : await weatherHere(settings.units)
          const w = here ? here.data : await getWeather(asked!, settings.units)
          host.addBlocks([{ type: 'weather', data: w }])
          host.finishActivity(a, true)
          const note = here ? locator.fallbackNote(here.place) : undefined
          return JSON.stringify({ ...weatherForModel(w), ...(note ? { note } : {}) })
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'get_stock': {
        const { symbol, range } = StockInput.parse(input)
        const a = host.activity(`Looking up ${symbol.toUpperCase()}`)
        try {
          const s = await getStock(symbol, (range ?? '1D') as StockRange)
          host.addBlocks([{ type: 'stock', data: s }])
          host.finishActivity(a, true)
          return JSON.stringify(stockForModel(s))
        } catch (e) {
          host.finishActivity(a, false)
          throw new Error(`Couldn't get ${symbol}: ${e instanceof Error ? e.message : e}`)
        }
      }
      case 'music': {
        const { action, query, kind, app, device } = MusicInput.parse(input)
        if (action === 'device') {
          const said = host.spotifyDevice ? await host.spotifyDevice(device ?? query ?? '') : 'Moving music to another speaker works with Spotify only.'
          return outcome({ tool: name, status: /^Playing on/.test(said) ? 'done' : 'failed', what: device ?? 'the speaker', ...(/^Playing on/.test(said) ? {} : { why: said }) }, said)
        }
        // Named: that app. Not named: a song goes to the default app; pause/next/resume to the one that's playing.
        const which: MusicApp = app === 'apple_music' ? 'music' : app === 'spotify' ? 'spotify' : action === 'play' && query ? settings.musicApp : await music.activeMusicApp(settings.musicApp)
        // (queue goes to the app that's playing, like pause/next)
        const label = which === 'music' ? 'Music' : 'Spotify'
        const a = host.activity(action === 'queue' && query ? `Queueing ${query} on ${label}` : action === 'play' && query ? `Finding ${query} on ${label}` : `Talking to ${label}`)
        try {
          let result = 'Done.'
          // Pause/next/resume with no track in either app (closed, or nothing loaded): nothing happened, so say that,
          // as the quick path does, never "Done."
          if (action === 'queue') {
            if (!query) {
              host.finishActivity(a, false)
              return outcome({ tool: name, status: 'failed', what: 'queue', why: 'nothing named' }, 'Say what to queue.')
            }
            const said = host.musicQueue ? await host.musicQueue(which, query, kind ?? 'track') : 'Queueing works with Spotify only.'
            const ok = /^(Queued|Up next)/.test(said)
            host.finishActivity(a, ok)
            return ok ? said : outcome({ tool: name, status: 'failed', what: query, why: said }, said)
          }
          if (action !== 'now_playing' && !(action === 'play' && query)) {
            const any = (await music.nowPlaying(which).catch(() => null)) ?? (await music.nowPlaying(which === 'music' ? 'spotify' : 'music').catch(() => null))
            if (!any) {
              host.finishActivity(a, false)
              return outcome({ tool: name, status: 'failed', what: action, why: 'nothing is playing' }, 'Nothing is playing right now.')
            }
          }
          if (action === 'play') {
            if (!query) await music.control(which, 'resume')
            else if (which === 'spotify' && host.spotifyPlay) result = await host.spotifyPlay(query, kind ?? 'track')
            else result = await music.play(which, query, kind === 'episode' || kind === 'show' ? 'track' : (kind ?? 'track'), host.helper)
          } else if (action !== 'now_playing') {
            await music.control(which, action)
          }
          // "I couldn't find / start …" is a failure, not a success with whatever was playing before tacked on.
          if (/^I couldn['’]t/i.test(result)) {
            host.finishActivity(a, false)
            return outcome({ tool: name, status: 'failed', what: query ?? action, why: result }, result)
          }
          await new Promise((r) => setTimeout(r, 700))
          const np = await music.nowPlaying(which).catch(() => null)
          if (np) host.addBlocks([{ type: 'nowPlaying', data: np }])
          host.finishActivity(a, true)
          // Never "open Spotify and press play": Watson plays it, or says it couldn't.
          return np ? `${result} Now ${np.state}: ${np.title} by ${np.artist}.` : result
        } catch (e) {
          host.finishActivity(a, false)
          throw new Error(`${label}: ${e instanceof Error ? e.message : e}. Is the app installed, and is Automation allowed for Watson?`)
        }
      }
      case 'get_calendar': {
        const { range, query } = CalendarInput.parse(input)
        const a = host.activity(query ? `Looking for “${query}” in your calendar` : 'Checking your calendar')
        try {
          const c = await getCalendar(host.helper, range ?? '', undefined, query)
          host.addBlocks([{ type: 'calendar', data: c }])
          host.finishActivity(a, true)
          return JSON.stringify(calendarForModel(c))
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'add_calendar_event': {
        const p = AddEventInput.parse(input)
        const list = dedupeEvents([...(p.events ?? []), ...(p.title && p.start ? [{ title: p.title, start: p.start, end: p.end, all_day: p.all_day, location: p.location, calendar: p.calendar }] : [])])
        if (!list.length) throw new Error('An event needs a title and a start time.')
        const a = host.activity(list.length === 1 ? `Adding “${list[0].title}” to your calendar` : `Adding ${list.length} events to your calendar`)
        try {
          const done: Awaited<ReturnType<typeof addEvent>>[] = []
          for (const e of list) {
            try {
              done.push(await addEvent(host.helper, { title: e.title, start: e.start, end: e.end, allDay: e.all_day, location: e.location, calendar: e.calendar ?? p.calendar }))
            } catch (err) {
              const why = err instanceof Error ? err.message : String(err)
              if (!done.length) throw err
              // Some went in: say which, so nothing is added twice by trying again.
              host.finishActivity(a, false)
              const left = list.slice(done.length).map((x) => x.title)
              return outcome({ tool: name, status: 'failed', what: left.join(', '), why: `${why} Already added (never add these again): ${done.map((d) => d.title).join(', ')}.` }, `Added ${done.map((d) => d.summary.replace(/^Added /, '').replace(/\.$/, '')).join(' and ')}, but not ${left.join(', ')}.`)
            }
          }
          // One widget: the day, or the week when they're on different days.
          const days = new Set(done.map((d) => d.date))
          const c = await getCalendar(host.helper, days.size === 1 ? done[0].date : 'week', list[list.length - 1].title)
          host.addBlocks([{ type: 'calendar', data: c }])
          // Read back: each event by its id (or in the calendar just read), before saying it's added.
          const missing: string[] = []
          for (const d of done) if (!(await eventSaved(host.helper, d, c))) missing.push(d.title)
          host.finishActivity(a, !missing.length)
          // "Added "Meeting" on … and "Lunch" on …": one line for all of them.
          const said = done.length === 1 ? done[0].summary : `Added ${done.map((d) => d.summary.replace(/^Added /, '').replace(/\.$/, '')).join(' and ')}.`
          return outcome({ tool: name, status: missing.length ? 'unverified' : 'done', what: done.map((d) => d.title).join(', '), ...(missing.length ? { why: `${missing.join(', ')} wasn't found when the calendar was read back` } : {}) }, said)
        } catch (err) {
          host.finishActivity(a, false)
          throw err
        }
      }
      case 'change_calendar_event': {
        const p = ChangeEventInput.parse(input)
        const found = await findEvents(host.helper, p.find, p.on)
        const when = (e: CalEvent) => new Date(e.start).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(e.allDay ? {} : { hour: 'numeric', minute: '2-digit' }) })
        if (!found.length) throw new Error(`No event matching “${p.find}”${p.on ? ` (${p.on})` : ' in the next 60 days'}. Ask the user which event they mean.`)
        // The days of one repeating event count as one when no day was given: the next one.
        const target = found.length === 1 || (!p.on && new Set(found.map((e) => e.id ?? e.title)).size === 1) ? found[0] : null
        if (!target) throw new Error(`Several events match: ${found.slice(0, 8).map((e) => `“${e.title}” ${when(e)} (${e.calendar})`).join('; ')}. Ask the user which one.`)
        if (!target.editable || !target.id)
          throw new Error(
            `“${target.title}” is on ${target.feed ? 'a linked calendar' : `“${target.calendar}”`}, which Watson can only read. To change it here, its account has to be on the Mac (System Settings → Internet Accounts) with that calendar writable.`,
          )
        const span = p.all_future ? 'future' : 'this'
        if (p.delete) {
          const ok = await host.confirm(`Delete “${target.title}”?`, `${when(target)} · ${target.calendar}${target.recurring ? (span === 'future' ? ' · and every later one' : ' · only this one') : ''}. It's removed from Calendar.`, 'Delete')
          if (!ok) return outcome({ tool: name, status: 'failed', what: target.title, why: 'the user said no' }, `Kept “${target.title}”.`)
          const a = host.activity(`Deleting “${target.title}”`)
          try {
            await deleteEvent(host.helper, target, span)
            const still = await host.helper.request<{ id?: string } | null>('calendar.get', { eventId: target.id }, 15_000).catch(() => undefined)
            const gone = span === 'future' || target.recurring ? true : still === null
            host.finishActivity(a, gone)
            return outcome({ tool: name, status: gone ? 'done' : 'unverified', what: target.title }, `Deleted “${target.title}” (${when(target)}).`)
          } catch (err) {
            host.finishActivity(a, false)
            throw err
          }
        }
        const change: EventChange = { span }
        if (p.title?.trim()) change.title = p.title.trim()
        if (p.all_day !== undefined) change.allDay = p.all_day
        if (p.start) change.start = parseLocal(p.start).getTime()
        if (p.end) change.end = parseLocal(p.end).getTime()
        // An all-day end date counts (Dec 4 to Dec 6 = three days), also when changing an event that already is all-day.
        if ((p.all_day ?? target.allDay) && p.end) {
          const last = parseLocal(p.end.slice(0, 10))
          change.end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime()
        }
        if (p.location !== undefined) change.location = p.location
        if (p.calendar?.trim()) change.calendar = p.calendar.trim()
        if (Object.keys(change).length <= 1) throw new Error('Say what to change: a new title, time, place or calendar, or delete it.')
        const a = host.activity(`Changing “${target.title}”`)
        try {
          const saved = await updateEvent(host.helper, target, change)
          // Read back from Calendar before saying it's done.
          const back = await host.helper.request<{ title?: string; start?: number } | null>('calendar.get', { eventId: saved.id ?? target.id }, 15_000).catch(() => undefined)
          const ok = Boolean(back) && (!change.title || back?.title === change.title) && (change.start === undefined || target.recurring || Math.abs((back?.start ?? 0) * 1000 - change.start) < 60_000)
          const day = new Date(saved.start)
          const c = await getCalendar(host.helper, `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`, saved.title).catch(() => null)
          if (c) host.addBlocks([{ type: 'calendar', data: c }])
          host.finishActivity(a, ok)
          return outcome({ tool: name, status: ok ? 'done' : 'unverified', what: saved.title, ...(ok ? {} : { why: 'the change was not found when Calendar was read back' }) }, `Changed “${target.title}”: now ${saved.title !== target.title ? `“${saved.title}”, ` : ''}${when(saved)}${saved.calendar !== target.calendar ? ` on ${saved.calendar}` : ''}.`)
        } catch (err) {
          host.finishActivity(a, false)
          throw err
        }
      }
      case 'get_reminders': {
        const { list } = RemindersInput.parse(input)
        const a = host.activity('Checking your reminders')
        try {
          const r = await getReminders(host.helper, list)
          host.addBlocks([{ type: 'reminders', data: r }])
          host.finishActivity(a, true)
          return JSON.stringify(remindersForModel(r))
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'add_reminder': {
        const r = AddReminderInput.parse(input)
        const label = r.all.length === 1 ? `“${r.all[0].title.trim()}”` : `${r.all.length} reminders`
        // One step for the whole batch, however many items (a semester of homework is one line, not thirty).
        const a = host.activity(`Adding ${label} to ${r.list ? `“${r.list}”` : 'Reminders'}`)
        try {
          const msg = await addReminders(host.helper, { items: r.all, list: r.list })
          const list = await getReminders(host.helper, msg.list, msg.added.length === 1 ? msg.added[0] : undefined)
          host.addBlocks([{ type: 'reminders', data: list }])
          if (!msg.added.length) {
            host.finishActivity(a, true)
            return outcome({ tool: name, status: 'done', what: 'nothing new (already there)' }, msg.text)
          }
          const seen = new Set(list.items.map((i) => i.title.trim().toLowerCase()))
          // The read-back shows at most 40 open reminders; a long list may hide some that were added.
          const missing = list.items.length >= 40 ? [] : msg.added.filter((t) => !seen.has(t.toLowerCase()))
          // The ones that went in were read back, so they count as done; the text names any that didn't.
          const there = missing.length === 0
          host.finishActivity(a, there && msg.failed.length === 0)
          // Items that failed are named in the text (never re-add them); the ones that went in were read back.
          return outcome({ tool: name, status: there ? 'done' : 'unverified', what: msg.label, ...(there ? {} : { why: `${missing.slice(0, 3).join(', ')} wasn't in the list when read back` }) }, msg.text)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'notes': {
        const n = NotesInput.parse(input)
        const a = host.activity(n.action === 'create' ? 'Creating a note' : n.action === 'append' ? `Adding to “${n.query ?? n.title ?? ''}”` : n.action === 'recent' ? 'Opening your notes' : `Looking for “${n.query ?? ''}” in Notes`)
        try {
          if (n.action === 'append') {
            const r = await appendToNote(n.query ?? n.title ?? '', n.body ?? '')
            host.addBlocks([{ type: 'notes', data: r }])
            host.finishActivity(a, true)
            // Read back: the note's text now ends with what was added.
            const lastLine = (n.body ?? '').trim().split('\n').pop()?.trim() ?? ''
            const there = Boolean(lastLine) && (r.open?.body ?? '').includes(lastLine)
            return outcome({ tool: name, status: there ? 'done' : 'unverified', what: r.open?.title ?? 'the note', ...(there ? {} : { why: 'the note didn’t show the new lines when read back' }) }, `Added to “${r.open?.title}”.`)
          }
          const data =
            n.action === 'recent'
              ? await recentNotes()
              : n.action === 'search'
                ? await searchNotes(n.query ?? '')
                : n.action === 'read'
                  ? await readNote(n.query ?? n.title ?? '')
                  : await createNote(n.title ?? 'New note', n.body ?? '')
          host.addBlocks([{ type: 'notes', data }])
          host.finishActivity(a, true)
          if (n.action !== 'create') return JSON.stringify(notesForModel(data))
          // Read back by its id.
          const title = n.title ?? 'New note'
          const id = 'id' in data ? String(data.id) : ''
          const found = id ? await noteExists(id).catch(() => false) : false
          return outcome({ tool: name, status: found ? 'done' : 'unverified', what: title, ...(found ? {} : { why: 'Notes didn’t show it when read back' }) }, `Created the note “${title}”.`)
        } catch (e) {
          host.finishActivity(a, false)
          throw e instanceof Error ? e : new Error(String(e))
        }
      }
      case 'contacts': {
        const { query } = ContactsInput.parse(input)
        const a = host.activity(`Looking up ${query} in Contacts`)
        try {
          const data = await findContacts(query)
          if (data.people.length) host.addBlocks([{ type: 'contacts', data }])
          host.finishActivity(a, true)
          return JSON.stringify(contactsForModel(data))
        } catch (e) {
          host.finishActivity(a, false)
          throw new Error(`Contacts: ${e instanceof Error ? e.message : e}`)
        }
      }
      case 'mail': {
        const m = MailInput.parse(input)
        const search = m.action === 'search' && Boolean(m.query?.trim())
        const a = host.activity(search ? `Looking for “${m.query}” in Mail` : 'Checking your mail')
        try {
          const data = search ? await searchMail(m.query ?? '') : await unreadMail()
          host.addBlocks([{ type: 'mail', data }])
          host.finishActivity(a, true)
          return JSON.stringify(mailForModel(data))
        } catch (e) {
          host.finishActivity(a, false)
          throw new Error(`Mail: ${e instanceof Error ? e.message : e}`)
        }
      }
      case 'shortcuts': {
        const s = ShortcutsInput.parse(input)
        if (s.action === 'list') {
          const a = host.activity('Opening your shortcuts')
          try {
            const all = await listShortcuts()
            host.addBlocks([{ type: 'shortcuts', data: { shortcuts: all } }])
            host.finishActivity(a, true)
            return JSON.stringify({ count: all.length, names: all.slice(0, 40), widget: 'shown to the user already' })
          } catch (e) {
            host.finishActivity(a, false)
            throw new Error(`Shortcuts: ${e instanceof Error ? e.message : e}`)
          }
        }
        const { name, all } = await findShortcut(s.name ?? '').catch((e) => {
          throw new Error(`Shortcuts: ${e instanceof Error ? e.message : e}`)
        })
        if (!name) {
          const close = all.filter((n) => n.toLowerCase().includes((s.name ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '')).slice(0, 8)
          return `No shortcut matches "${s.name ?? ''}"; nothing was run. ${close.length ? `Similar: ${close.join(', ')}.` : `The user has ${all.length} shortcuts.`} Ask which one.`
        }
        // A shortcut can send messages, delete files or change settings: the user says yes first.
        const ok = await host.confirm(`Run the shortcut “${name}”?`, 'Shortcuts can send messages, change settings or delete things.', 'Run it')
        if (!ok) return `The user said no, so "${name}" was not run.`
        const a = host.activity(`Running “${name}”`)
        try {
          const output = await runShortcut(name)
          host.addBlocks([{ type: 'shortcuts', data: { shortcuts: [], ran: { name, output } } }])
          host.finishActivity(a, true)
          // Shortcuts reports it finished without an error: that is as far as Watson can check.
          return outcome({ tool: 'shortcuts', status: 'done', what: name }, output ? `Ran "${name}". Its output: ${output.slice(0, 600)}` : `Ran "${name}". It had no text output.`)
        } catch (e) {
          host.finishActivity(a, false)
          throw new Error(`Shortcuts: ${e instanceof Error ? e.message : e}`)
        }
      }
      case 'world_clock': {
        const { cities } = ClockInput.parse(input)
        const c = await worldClock(cities)
        host.addBlocks([{ type: 'clock', data: c }])
        return JSON.stringify(clockForModel(c))
      }
      case 'via_connected_ai': {
        const { service, request, agent } = (input ?? {}) as { service?: string; request?: string; agent?: string }
        if (!host.viaConnector) return 'Connected AIs aren\'t available here.'
        if (!request?.trim()) return 'Ask the user what exactly to change first.'
        const said = await host.viaConnector(String(service ?? ''), request.trim(), agent?.trim() || undefined)
        // Handed off behind a Send card: pending until the AI answers (its answer is reported separately).
        const status = /^Not sent/.test(said) ? 'failed' : 'pending'
        return outcome({ tool: name, status, what: 'the change', why: status === 'failed' ? said.replace(/^Not sent:\s*/, '') : 'the AI has not done it yet' }, said)
      }
      case 'spreadsheet': {
        const { action, file, sheet, cells, append_rows } = (input ?? {}) as { action?: 'read' | 'write'; file?: string; sheet?: string; cells?: { cell: string; value: string }[]; append_rows?: string[][] }
        if (!host.spreadsheet) return 'Spreadsheets aren\'t available here.'
        if (!file?.trim()) return 'Which file? Ask the user for its name.'
        const act = action === 'write' ? 'write' : 'read'
        const a = host.activity(act === 'read' ? 'Reading the spreadsheet' : 'Filling in the spreadsheet')
        try {
          const said = await host.spreadsheet(act, {
            file: file.trim(),
            sheet: sheet?.trim() || undefined,
            cells: Array.isArray(cells) ? cells.map((c) => ({ cell: String(c.cell ?? ''), value: String(c.value ?? '') })) : [],
            append_rows: Array.isArray(append_rows) ? append_rows.filter(Array.isArray).map((r) => r.map((v) => String(v ?? ''))) : [],
          })
          host.finishActivity(a, true)
          if (act === 'read') return said
          const status = /^Saved/.test(said) ? 'done' : /^Not saved/.test(said) ? 'failed' : 'unverified'
          return outcome({ tool: name, status, what: 'the spreadsheet', ...(status === 'failed' ? { why: said.replace(/^Not saved:\s*/, '') } : {}) }, said)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'fill_form': {
        const { action, app, values } = (input ?? {}) as { action?: 'read' | 'fill' | 'submit'; app?: string; values?: { field: number; value: string }[] }
        if (!host.form) return 'Filling forms isn\'t available here.'
        const act = action === 'fill' || action === 'submit' ? action : 'read'
        const a = host.activity(act === 'read' ? 'Reading the form' : act === 'fill' ? 'Filling in the form' : 'Showing the form for your OK')
        try {
          const said = await host.form(act, { app: app?.trim() || undefined, values: Array.isArray(values) ? values.map((v) => ({ field: Number(v.field), value: String(v.value ?? '') })) : [] })
          host.finishActivity(a, true)
          if (act !== 'submit') return said
          const status = /^Submitted/.test(said) ? 'done' : /^Not submitted/.test(said) ? 'failed' : 'pending'
          return outcome({ tool: name, status, what: 'the form', ...(status === 'failed' ? { why: said.replace(/^Not submitted:\s*/, '') } : {}) }, said)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'notifications': {
        if (!host.notifications) return 'Notifications aren\'t available here.'
        return host.notifications((input ?? {}) as { action: 'list' | 'open'; index?: number; filter?: string })
      }
      case 'clipboard_history': {
        if (!host.clips) return 'Clipboard history isn\'t available here.'
        return host.clips((input ?? {}) as { action: 'list' | 'get' | 'copy'; index?: number; query?: string })
      }
      case 'arrange_windows': {
        if (!host.windows) return 'Arranging windows isn\'t available here.'
        const p = (input ?? {}) as Parameters<NonNullable<ToolHost['windows']>>[0]
        if (p.action === 'list') return host.windows(p)
        const a = host.activity(p.action === 'save' ? 'Saving the layout' : p.action === 'restore' ? 'Putting windows back' : 'Arranging windows')
        try {
          const said = await host.windows(p)
          const ok = /^(Done|Saved|Restored)/.test(said)
          host.finishActivity(a, ok)
          return ok ? outcome({ tool: name, status: 'done', what: 'the windows' }, said) : said
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'menu_command': {
        if (!host.menu) return 'Menu commands aren\'t available here.'
        const p = (input ?? {}) as { app?: string; command?: string; filter?: string }
        if (!p.command) return host.menu(p)
        const a = host.activity(`Using the menu: ${p.command}`)
        try {
          const said = await host.menu(p)
          const ok = /^Done:/.test(said)
          host.finishActivity(a, ok)
          return ok ? outcome({ tool: name, status: 'done', what: p.command }, said) : /^UNVERIFIED/.test(said) ? outcome({ tool: name, status: 'unverified', what: p.command }, said) : said
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'type_text': {
        const { text, into } = (input ?? {}) as { text?: string; into?: 'app' | 'clipboard' }
        if (!host.typeText) return 'Typing into apps isn\'t available here.'
        const t = String(text ?? '')
        if (!t.trim()) return 'Say what to type.'
        const where = into === 'clipboard' ? 'clipboard' : 'app'
        const a = host.activity(where === 'clipboard' ? 'Copying it' : 'Typing it in')
        try {
          const said = await host.typeText(t, where)
          host.finishActivity(a, true)
          return outcome({ tool: name, status: 'done', what: where === 'clipboard' ? 'the text on the clipboard' : 'the text in the app' }, said)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'send_later': {
        const p = (input ?? {}) as Parameters<NonNullable<ToolHost['sendLater']>>[0]
        if (!host.sendLater) return 'Scheduling messages isn\'t available here.'
        const said = await host.sendLater({ ...p, to: String(p.to ?? ''), text: String(p.text ?? '') })
        const status = /^Scheduled/.test(said) ? 'done' : /^Not scheduled/.test(said) ? 'failed' : 'pending'
        return outcome({ tool: name, status, what: 'the scheduled message', ...(status === 'failed' ? { why: said.replace(/^Not scheduled:\s*/, '') } : status === 'pending' ? { why: 'nothing was scheduled yet' } : {}) }, said)
      }
      case 'message_person': {
        const { to, text, via, files } = (input ?? {}) as { to?: string; text?: string; via?: 'messages' | 'whatsapp'; files?: string[] }
        if (!host.sendMessage) return 'Messages aren\'t available here.'
        const said = await host.sendMessage(String(to ?? ''), String(text ?? ''), via, Array.isArray(files) ? files.map(String) : undefined)
        // Sent: done (WhatsApp can't be read back: unverified). Waiting in WhatsApp for Return, or a question
        // first (who? which one?): pending. Declined or impossible: failed. Never a "sent" that wasn't.
        const status = /^Sent (to|it to) /.test(said) ? (via === 'whatsapp' ? 'unverified' : 'done') : /^(Not sent|Messages aren)/.test(said) ? 'failed' : 'pending'
        return outcome({ tool: name, status, what: 'the message', ...(status === 'failed' ? { why: said.replace(/^Not sent:\s*/, '') } : status === 'pending' ? { why: 'nothing was sent yet' } : {}) }, said)
      }
      case 'image_text': {
        const a = (input ?? {}) as { which?: string; copy?: boolean }
        if (!host.imageText) return 'Reading images isn\'t available here.'
        const said = await host.imageText(a)
        return a.copy && /^Copied/.test(said) ? outcome({ tool: name, status: 'done', what: 'the text' }, said) : said
      }
      case 'recordings': {
        const a = (input ?? {}) as { action: 'list' | 'read' | 'notes' | 'start' | 'stop'; which?: string; style?: string; place?: string; ai?: string; kind?: string; source?: string }
        if (!host.recordings) return 'Recordings aren\'t available here.'
        const said = await host.recordings(a)
        return a.action === 'notes' ? outcome({ tool: name, status: 'pending', what: 'the notes', why: 'they are being written in the background' }, said) : said
      }
      case 'save_to': {
        const p = SaveToInput.parse(input)
        if (!host.saveTo) return 'Saving to notes isn’t available here.'
        if (!p.text?.trim() && !p.items?.some((i) => i.trim())) throw new Error('Nothing to save: ask what they want kept.')
        const a = host.activity(`Saving to ${p.place}`)
        try {
          const r = await host.saveTo(p)
          if (r.blocks?.length) host.addBlocks(r.blocks)
          host.finishActivity(a, true, r.asked ? 'Asked where to keep it' : undefined)
          return r.asked ? r.said : outcome({ tool: name, status: 'done', what: p.place }, r.said)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'youtube': {
        const { action, query, which, control, seconds, rate } = YouTubeInput.parse(input)
        if (action === 'control') {
          const cmd: VideoCommand =
            control === 'seek' ? { kind: 'seek', seconds: Math.round(seconds ?? 10) } : control === 'speed' ? { kind: 'speed', rate: rate ?? 1 } : control === 'mute' || control === 'unmute' ? { kind: 'mute', on: control === 'mute' } : { kind: (control ?? 'pause') as 'pause' }
          const r = await controlVideo(cmd, host.helper)
          return outcome({ tool: name, status: r.ok ? 'done' : 'failed', what: 'the video', ...(r.ok ? {} : { why: r.said }) }, r.said)
        }
        const shown = lastVideos
        const reuse = action === 'play' && which && shown?.items.length && (!query || query.trim().toLowerCase() === shown.query.toLowerCase())
        const a = host.activity(action === 'play' ? 'Finding the video on YouTube' : `Looking on YouTube for ${query ?? ''}`.trim())
        try {
          const items = reuse ? shown!.items : await searchYouTube(query ?? shown?.query ?? '')
          const q = reuse ? shown!.query : (query ?? shown?.query ?? '')
          lastVideos = { query: q, items }
          if (action === 'suggest') {
            host.addBlocks([{ type: 'videos', data: { query: q, items: items.slice(0, 6) } }])
            host.finishActivity(a, true)
            return JSON.stringify({ shown: items.slice(0, 6).map((v, i) => `${i + 1}. ${v.title} (${v.channel}, ${v.duration})`), note: 'Shown as covers the user can swipe and click. Say one short sentence; do not list them or give links.' })
          }
          const v = pickVideo(items, which) ?? items[0]
          if (!host.openVideo) throw new Error('Opening videos isn’t available here.')
          await host.openVideo(v.id)
          host.addBlocks([{ type: 'videos', data: { query: q, items: [v, ...items.filter((x) => x.id !== v.id)].slice(0, 6), playing: v.id } }])
          host.finishActivity(a, true)
          return outcome({ tool: name, status: 'done', what: v.title }, `Opened “${v.title}” by ${v.channel} on YouTube; it's playing in the browser. Say so in a few words (the title, no link).`)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'search_everything': {
        const { query, sources } = (input ?? {}) as { query?: string; sources?: string[] }
        const q = String(query ?? '').trim()
        if (!q) throw new Error('What should I look for?')
        if (!host.search) return 'Search isn\'t available here.'
        const a = host.activity(`Searching everything for “${q.slice(0, 60)}”`)
        try {
          const r = await host.search({ query: q, sources: Array.isArray(sources) ? sources : undefined })
          host.finishActivity(a, true)
          host.addBlocks([{ type: 'search', data: r.data }], { title: 'Found' })
          return r.forModel
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'save_link': {
        const { url, title } = (input ?? {}) as { url?: string; title?: string }
        if (!host.saveLink) return 'Saving websites isn\'t available here.'
        return outcome({ tool: name, status: 'done', what: 'the website' }, await host.saveLink(url, title))
      }
      case 'skills': {
        const { action, ...rest } = (input ?? {}) as { action: 'list' | 'show' | 'share' | 'save' | 'link' | 'unlink' | 'remove'; name?: string; to?: 'claude-code' | 'codex'; description?: string; instructions?: string; query?: string; agent?: string }
        if (!host.skills) return 'The skills library isn\'t available here.'
        const said = await host.skills(action, rest)
        return action === 'list' || action === 'show' ? said : outcome({ tool: name, status: /^(Shared|Saved|Removed|Linked|Unlinked)\b/.test(said) ? 'done' : 'failed', what: rest.name ?? 'the skill' }, said)
      }
      case 'build_prompt': {
        const { goal, agent, answers, chat, chat_title } = (input ?? {}) as { goal: string; agent: string; answers?: string; chat?: string; chat_title?: string }
        if (!host.buildPrompt) return 'Building prompts isn\'t available here: use delegate.'
        const where = chat === 'new' || chat === 'current' || chat === 'none' ? chat : 'ask'
        const note = await host.buildPrompt(String(goal ?? ''), String(agent ?? ''), answers ? String(answers) : undefined, where, chat_title ? String(chat_title) : undefined)
        return where === 'none' ? note : outcome(handoffOutcome('delegate', agent, note), note)
      }
      case 'coding_agents': {
        if (!host.coding) return 'Not available.'
        return host.coding(Boolean((input as { refresh_limits?: boolean } | undefined)?.refresh_limits))
      }
      case 'battery': {
        const b = await battery()
        host.addBlocks([{ type: 'battery', data: b }])
        return b.percent === null ? 'This Mac has no battery (it is on power).' : `${b.percent}%, ${b.state}${b.timeRemaining ? `, ${b.timeRemaining} left` : ''}.`
      }
      case 'complete_reminder': {
        const { title, list } = CompleteReminderInput.parse(input)
        const a = host.activity(`Checking off “${title}”`)
        try {
          // Same title in two lists: the list the user named picks the one (by its id), never "which one?" forever.
          const inList = list ? (await getReminders(host.helper, list)).items.filter((i) => i.title.toLowerCase().includes(title.toLowerCase())) : []
          const pick = inList.length === 1 ? inList[0] : undefined
          const msg = await completeReminder(host.helper, pick?.title ?? title, pick?.id)
          const left = await getReminders(host.helper)
          host.addBlocks([{ type: 'reminders', data: left }])
          const done = /^Checked off "(.*)" in /.exec(msg)?.[1] ?? title
          const gone = pick ? !left.items.some((i) => i.id === pick.id) : !left.items.some((i) => i.title === done)
          host.finishActivity(a, gone)
          return outcome({ tool: name, status: gone ? 'done' : 'unverified', what: done, ...(gone ? {} : { why: 'it was still open when read back' }) }, msg)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'teleprompter': {
        const { text, note } = TeleprompterInput.parse(input)
        if (!host.prompter) return 'The teleprompter isn\'t available here.'
        const a = host.activity(note ? `Opening “${note}” on the teleprompter` : 'Opening the teleprompter')
        try {
          const said = await host.prompter({ text, note })
          host.finishActivity(a, true)
          return outcome({ tool: name, status: 'done', what: 'the teleprompter' }, said)
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'scripture': {
        const { reference } = ScriptureInput.parse(input)
        const a = host.activity(reference ? `Opening ${reference}` : 'Finding today’s scripture')
        try {
          const v = await scriptureVerse(reference)
          host.addBlocks([{ type: 'text', markdown: `> ${v.text}\n\n**${v.reference}** · [Open in Gospel Library](${v.url})` }])
          host.finishActivity(a, true)
          return JSON.stringify({ reference: v.reference, text: v.text, note: 'Shown on a card with a link. Read the verse aloud word for word with its reference; at most one short sentence of your own.' })
        } catch (e) {
          host.finishActivity(a, false)
          throw new Error(`${e instanceof Error ? e.message : e} Don't quote it from memory; offer the link to Gospel Library instead.`)
        }
      }
      case 'mac': {
        const { action, level } = MacInput.parse(input)
        try {
          return await macControl(action as MacAction, level)
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e)
          if (/not allowed|-1743|assistive/i.test(m)) throw new Error('macOS blocked it. Allow Watson to control "System Events" in System Settings → Privacy & Security → Automation.')
          throw e
        }
      }
      case 'set_personality': {
        const p = PersonalityInput.parse(input)
        const patch = personalityPatch(p)
        if (!Object.keys(patch).length) return 'Nothing to change. ' + describePersonality(settings)
        const next = updateSettings(patch)
        return `Saved. ${describePersonality(next)}`
      }
      case 'brain': {
        const b = BrainInput.parse(input)
        if (b.action === 'remember') {
          const m = profile.remember(b.text ?? '', b.area)
          host.addBlocks([{ type: 'list', items: [{ title: m.text, meta: 'Remembered' }] }], { title: 'Watson will remember' })
          return `Remembered: ${m.text}`
        }
        if (b.action === 'forget') {
          const hits = profile.matches(b.text ?? '')
          if (!hits.length) return 'Nothing matched. Ask what exactly to forget.'
          if (hits.length > 3 || /^(all|everything)$/i.test((b.text ?? '').trim())) {
            const ok = await host.confirm(`Forget ${hits.length} thing${hits.length === 1 ? '' : 's'}?`, hits.slice(0, 6).map((h) => h.text).join('; ') + (hits.length > 6 ? '…' : ''), 'Forget')
            if (!ok) return 'The user said no; nothing was forgotten.'
          }
          const gone = profile.forget(hits.map((h) => h.id))
          return `Forgot ${gone.length} thing${gone.length === 1 ? '' : 's'}: ${gone.map((g) => g.text).join('; ')}`
        }
        if (b.action === 'correct') {
          const r = profile.correct(b.target ?? '', b.text ?? '')
          host.addBlocks([{ type: 'list', items: [{ title: r.item.text, detail: r.old ? `Was: ${r.old}` : undefined, meta: 'Updated' }] }], { title: 'Watson’s Brain' })
          return r.old ? `Changed "${r.old}" to "${r.item.text}".` : `Saved: ${r.item.text}`
        }
        const p = profile.get()
        const areas = p.areas.filter((a) => a.items.length)
        if (!areas.length && !p.prefs.length) return 'Watson knows nothing about the user yet: it learns from conversations once a day, or they can say "remember that…".'
        host.addBlocks([{ type: 'cards', items: [...areas.map((a) => ({ title: `${a.icon} ${a.name}`, body: a.items.slice(0, 5).map((i) => i.text).join(' · ') })), ...(p.prefs.length ? [{ title: '⚙️ Preferences', body: p.prefs.slice(0, 5).map((i) => i.text).join(' · ') }] : [])] }], { title: 'What I know about you', subtitle: 'Kept on this Mac · edit it in the Brain tab' })
        return `Shown (${areas.map((a) => a.name).join(', ')}${p.prefs.length ? ', preferences' : ''}). In one sentence say the main areas; they can edit it all in the dashboard's Brain tab.`
      }
      case 'read_clipboard': {
        const text = (await clipboard.readText()).trim()
        if (!text) return 'The clipboard has no text.'
        return text.length > 6000 ? `${text.slice(0, 6000)}\n[…clipboard cut at 6000 characters]` : text
      }
      case 'find_files': {
        const { query } = FindInput.parse(input)
        const a = host.activity(`Searching for “${query}”`)
        try {
          const found = await findFiles(query)
          host.finishActivity(a, true)
          if (!found.length) return `No files found for "${query}".`
          const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          host.addBlocks([{ type: 'list', items: found.map((f) => ({ title: f.name, detail: f.folder, meta: `${f.kind} · ${day(f.modified)}` })) }], { title: `Files matching “${query}”` })
          return JSON.stringify({ files: found.map((f) => ({ name: f.name, path: f.path, modified: day(f.modified) })), note: 'The user sees these files. In one sentence give the count or the best match; do not mention a list or the screen.' })
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'automation': {
        const a = AutomationInput.parse(input)
        const show = () =>
          host.addBlocks([{ type: 'list', items: automations.list().map((x) => ({ title: x.label, detail: describeSchedule(x.time, x.repeat, x.nextAt, x.days), meta: x.enabled ? '' : 'Off' })) }], { title: 'Automations' })
        if (a.action === 'create') {
          if (!a.do || !a.time) throw new Error('An automation needs what to do and a time.')
          // Turning the Mac off on its own is a big deal: the user says yes first.
          if (['shut_down', 'restart', 'sleep'].includes(a.do)) {
            const what = a.do === 'shut_down' ? 'Shut down' : a.do === 'restart' ? 'Restart' : 'Put to sleep'
            const when = a.repeat === 'days' ? `on ${(a.days ?? []).map((d) => ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][d]).join(' and ')} at ${a.time}` : `${a.repeat && a.repeat !== 'once' ? a.repeat.replace('daily', 'every day').replace('weekdays', 'on weekdays').replace('weekends', 'on weekends') : 'once'} at ${a.time}`
            const ok = await host.confirm(`${what} your Mac ${when}?`, 'Watson will warn you a minute before, and you can cancel it then.', 'Schedule it')
            if (!ok) return 'The user said no, so nothing was scheduled.'
          }
          // A capture routine: the question then, a long dictation, the AI writes it up, review, copy.
          let value = a.value
          if (a.do === 'capture') {
            const title = (a.label || a.value || 'Report').replace(/^(?:my|a|the)\s+/i, '').replace(/^./, (c) => c.toUpperCase()).slice(0, 60)
            // The AI the user named writes it: one of their agents (Claude Duet, ChatGPT…) or an AI app. A name that matches
            // nothing is asked about, never quietly replaced by Watson's own model.
            let agent = 'watson'
            if (a.ai) {
              const want = a.ai.toLowerCase().trim()
              const personal = chosenPartners(settings).find((id) => id === want || PARTNERS[id].name.toLowerCase() === want || (want === 'claude' && id === 'duet' && !chosenPartners(settings).includes('claude')))
              const app = withModes(settings.agents).find((x) => x.enabled && (x.id === want || x.name.toLowerCase() === want || (x.aliases ?? []).some((y) => y.toLowerCase() === want)))
              const found = personal ?? app?.id
              if (!found) return `No AI called "${a.ai}" is set up. Ask the user which of their agents should write it (${chosenPartners(settings).map((id) => PARTNERS[id].name).join(', ') || 'none yet'}), or Watson itself.`
              agent = found
            }
            value = JSON.stringify({ title, question: captureQuestion(title, settings.address, settings.userName ?? ''), agent, ...(a.chat ? { chat: a.chat } : {}), instruction: a.instruction?.trim() || defaultInstruction(title) })
          }
          const item = automations.add({ action: a.do, value, time: a.time, date: a.date, repeat: a.repeat ?? 'once', days: a.days, label: a.label })
          show()
          const kept = automations.list().some((x) => x.id === item.id && x.enabled)
          return outcome({ tool: name, status: kept ? 'done' : 'unverified', what: item.label }, `Created "${item.label}": ${describeSchedule(item.time, item.repeat, item.nextAt, item.days)}. Watson must be running for it to happen.`)
        }
        if (a.action === 'delete') {
          const matches = automations.match(a.target ?? '')
          if (!matches.length) return 'No automation matched. Ask which one (list them if needed).'
          if (matches.length > 1 || (a.target ?? '').trim().toLowerCase() === 'all') {
            const ok = await host.confirm(`Delete ${matches.length} automation${matches.length === 1 ? '' : 's'}?`, matches.map((m) => m.label).join(', '), 'Delete')
            if (!ok) return 'The user said no; nothing was deleted.'
          }
          const gone = automations.remove(matches.length === 1 ? matches[0].id : (a.target ?? ''))
          if (automations.list().length) show()
          return gone.length ? `Deleted ${gone.map((g) => `"${g.label}"`).join(', ')}.` : 'No automation matched.'
        }
        const list = automations.list()
        if (list.length) show()
        return list.length ? list.map((x) => `${x.label}: ${describeSchedule(x.time, x.repeat, x.nextAt, x.days)}${x.enabled ? '' : ' (off)'}`).join('; ') : 'No automations yet.'
      }
      case 'timer': {
        const t = TimerInput.parse(input)
        const show = (highlight?: string) => host.addBlocks([{ type: 'timers', data: { items: timers.list(), highlight } }])
        const at = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
        switch (t.action) {
          case 'start': {
            const item = timers.start(t.seconds ?? 0, t.label)
            show(item.id)
            return `Started ${item.label ? `the ${item.label} timer` : 'a timer'} for ${spokenDuration(item.durationSec)}. It ends at ${at(item.endsAt)}.`
          }
          case 'alarm': {
            const raw = (t.time ?? '').trim()
            const hm = raw.match(/^(\d{1,2}):(\d{2})$/)
            const when = hm ? new Date(new Date().setHours(Number(hm[1]), Number(hm[2]), 0, 0)) : new Date(raw)
            const item = timers.alarm(when, t.label)
            show(item.id)
            const day = new Date(item.endsAt).toDateString() === new Date().toDateString() ? 'today' : new Date(item.endsAt).toLocaleDateString('en-US', { weekday: 'long' })
            return `Alarm set for ${at(item.endsAt)} ${day}${item.label ? ` (${item.label})` : ''}. Watson must be running for it to go off.`
          }
          case 'list': {
            const list = timers.list()
            show()
            return list.length ? list.map((x) => `${timerName(x)}: ends ${at(x.endsAt)}`).join('; ') : 'No timers or alarms are running.'
          }
          case 'cancel': {
            const gone = timers.cancel(t.target)
            if (timers.list().length) show()
            return gone.length ? `Cancelled ${gone.map(timerName).join(', ')}.` : 'There was no matching timer.'
          }
        }
        return 'Done.'
      }
      case 'pin_widget': {
        const p = PinInput.parse(input)
        const kind = (p.widget === 'now_playing' ? 'nowPlaying' : p.widget === 'desktop_widget' ? 'macWidget' : p.widget) as WidgetKind | 'all'
        const params: Record<string, string> = {}
        if (p.location) params.location = p.location
        if (p.symbol) params.symbol = p.symbol.toUpperCase()
        if (p.cities?.length) params.cities = p.cities.join(',')
        const name = p.widget.replace('_', ' ')
        if (p.widget === 'website') {
          if (p.action === 'unpin') return 'Website widgets are removed on Today: right-click the widget and choose Remove.'
          if (!p.site?.trim() && !p.address?.trim()) throw new Error('Which website? Ask the user.')
          return host.websiteWidget(p.site?.trim() || p.address!.trim(), p.address?.trim() || undefined, p.size, p.change_area ?? false)
        }
        if (p.screen === 'dashboard' && kind !== 'macWidget' && kind !== 'all') return host.dashboard(p.action === 'pin' ? 'add' : 'remove', kind, params, p.size)
        if (p.action === 'unpin') {
          const n = host.unpin(kind)
          // "Remove the clock widget" with no clock floating on the screen means the dashboard's.
          if (!n && kind !== 'all' && kind !== 'macWidget') return host.dashboard('remove', kind, params)
          return kind === 'all' ? 'Removed all pinned widgets.' : `Removed the pinned ${name} widget${kind === 'macWidget' || n > 1 ? 's' : ''}.`
        }
        if (kind === 'all') throw new Error('Pin one widget at a time.')
        if (p.widget === 'desktop_widget') return host.pinMacWidget(p.app?.trim() || undefined, p.screen ?? 'this')
        if (p.screen === 'dashboard') return host.pinMacWidget(undefined, 'dashboard')
        if (kind === 'nowPlaying') params.app = settings.musicApp
        await host.pin(kind, params, p.screen ?? 'this')
        return `Pinned the ${name} widget to the ${typeof p.screen === 'number' ? `screen ${p.screen}` : p.screen === 'other' ? 'other screen' : p.screen === 'main' ? 'main screen' : 'screen'}. It refreshes on its own and can be dragged anywhere.`
      }
      case 'read_selection': {
        const t = host.selection ? await host.selection() : ''
        return t.trim() ? `Selected text:\n<selection>\n${withoutSecrets(t)}\n</selection>` : 'Nothing is selected in their app. Ask them to select the text first (or to paste it).'
      }
      case 'ask_choices': {
        const a = z.object({ question: z.string(), options: z.array(z.object({ title: z.string().min(1), detail: z.string().optional() })).min(2).max(4) }).parse(input)
        // The question is said (and shown as the reply); the card holds the answers, each sent back as the user's words.
        host.addBlocks([{ type: 'choices', data: { options: a.options.map((o) => ({ title: o.title.slice(0, 80), ...(o.detail ? { detail: o.detail.slice(0, 120) } : {}), say: o.title.slice(0, 200) })) } }], { title: a.question.slice(0, 80) })
        return 'Shown: the answers are on a card the user can tap or say. Ask the question aloud in one short sentence and stop there; their answer is their next message.'
      }
      case 'ai_account': {
        const a = z.object({ ai: z.string(), label: z.string(), account: z.string() }).parse(input)
        return host.addAccount ? host.addAccount(a.ai, a.label, a.account) : 'Not available here.'
      }
      case 'vault': {
        const a = z.object({ action: z.enum(['list', 'remove', 'read_shelf']), key: z.string().optional() }).parse(input)
        return host.vault ? host.vault(a.action, a.key) : 'Not available here.'
      }
      case 'connect_agent': {
        const { agent, mode } = z.object({ agent: z.string(), mode: z.enum(['ask', 'call']).optional() }).parse(input)
        return host.connectAgent ? host.connectAgent(agent, mode ?? 'ask') : 'Not available here.'
      }
      case 'hand_to_agent': {
        const { request, agent } = z.object({ request: z.string().min(1), agent: z.string().optional() }).parse(input)
        return host.handToAgent ? host.handToAgent(request, agent) : 'No personal agent is set up.'
      }
      case 'cancel_pending': {
        const said = host.cancelPending ? host.cancelPending() : 'Nothing was waiting to be sent.'
        return said
      }
      case 'watson': {
        const { action, tab, setting, value } = z.object({ action: z.enum(['dashboard', 'widget_gallery', 'settings', 'set', 'hide', 'mute', 'unmute']), tab: z.string().optional(), setting: z.string().optional(), value: z.string().optional() }).parse(input)
        if (action === 'set') {
          if (!host.setSelf || !setting || value === undefined) throw new Error('set needs setting and value.')
          return host.setSelf(setting, value)
        }
        if (!host.self) throw new Error('Not available here.')
        return host.self(action, tab)
      }
      case 'open': {
        const { kind, target } = OpenInput.parse(input)
        const a = host.activity(`Opening ${target}`)
        try {
          const r = kind === 'app' ? await openApp(target) : kind === 'url' ? await openUrl(target) : await openFile(target)
          host.finishActivity(a, true)
          return r
        } catch (e) {
          host.finishActivity(a, false)
          throw e
        }
      }
      case 'delegate': {
        const { agent, request, sensitive, chat, new_chat, include_previous_answer, attach_screenshot, attach_files, chat_title, skills } = DelegateInput.parse(input)
        const note = await host.delegate(agent, request, sensitive, chat ?? (new_chat === false ? 'current' : 'new'), include_previous_answer ?? false, attach_screenshot ?? false, attach_files, chat_title, skills)
        return outcome(handoffOutcome(name, agent, note), note)
      }
      case 'look': {
        const { app, screenshot, whole_page } = LookInput.parse(input)
        const r = await host.look(app?.trim() || undefined, screenshot ?? false, whole_page ?? false)
        // The picture goes to the model in this turn only: the conversation memory keeps text alone.
        if (!r.image) return r.text
        return [
          { type: 'text', text: r.text },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: r.image } },
        ]
      }
      case 'desktop_widgets': {
        const { app } = DesktopWidgetsInput.parse(input)
        const r = await host.desktopWidgets(app?.trim() || undefined)
        // Like look: the picture is for this turn only, never kept in the conversation memory.
        if (!r.image) return r.text
        return [
          { type: 'text', text: r.text },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: r.image } },
        ]
      }
      case 'ask_free': {
        const { request, include_screen, show } = AskFreeInput.parse(input)
        if (!host.askFree) throw new Error('Free answers are off: answer it yourself.')
        return host.askFree(request, include_screen ?? false, show)
      }
      case 'ask_several': {
        const { agents, request, sensitive, include_previous_answer, attach_files, skills } = AskSeveralInput.parse(input)
        const note = await host.askSeveral(agents, request, sensitive, include_previous_answer ?? false, attach_files, skills)
        return outcome(handoffOutcome(name, agents.join(', '), note), note)
      }
      case 'files_library': {
        const { action, category } = FilesLibraryInput.parse(input)
        if (!host.filesLibrary) return 'The Files library is not available here.'
        return host.filesLibrary(action, category)
      }
      case 'ask_input': {
        const a = AskInputInput.parse(input)
        if (!host.askInput) return 'Ask the user in one short question instead.'
        return host.askInput(a.label, a.placeholder, a.kind ?? 'text', a.then.includes('{value}') ? a.then : `${a.then} {value}`)
      }
      case 'capabilities': {
        if (!host.capabilities) return 'Watson can answer, show widgets and hand requests to the user\'s AI apps.'
        const c = await host.capabilities()
        host.addBlocks([{ type: 'capabilities', data: c.data }], { title: 'What I can do here' })
        return c.text
      }
      default:
        if (CHORE_NAMES.has(name) && host.chore) {
          const said = await host.chore(name, input)
          // A chore that says it couldn't do something didn't fully happen.
          return ACTING.has(name) ? outcome({ tool: name, status: /\b(couldn'?t|could not|failed|didn'?t)\b/i.test(said) ? 'unverified' : 'done', what: name }, said) : said
        }
        if (CONNECT_NAMES.has(name)) {
          const said = await runConnectTool(name, input, host)
          // A draft is "done" once Mail took the script; a failure throws and is recorded as failed.
          return name === 'mail_draft' ? outcome({ tool: name, status: 'done', what: 'a Mail draft' }, said) : said
        }
        throw new Error(`Unknown tool ${name}`)
    }
  }

  /**
   * Remember an AI's answer in the conversation, so "2" or "the second one" afterwards makes
   * sense. Only a clipped copy is kept, to keep later calls cheap.
   */
  noteHandoff(agent: string, prompt: string, reply: string, spoken: string) {
    const clipped = reply.length > 1500 ? `${reply.slice(0, 1500)}…` : reply
    this.remember(
      { role: 'user', content: `(Earlier you handed this to ${agent}: "${prompt.slice(0, 300)}". ${agent} answered:\n${clipped})` },
      { role: 'assistant', content: spoken || `${agent} answered.` },
    )
  }

  /** Headlines → 2 or 3 spoken sentences, for the brief (one small Haiku call). Null when there's no key or budget. */
  async summarizeHeadlines(titles: string[]): Promise<string | null> {
    const settings = getSettings()
    if (!this.onPlan(settings) && (!getSecret('anthropic') || (settings.dailyBudgetUsd > 0 && spentToday() >= settings.dailyBudgetUsd))) return null
    const message = await this.complete({
      model: HAIKU,
      max_tokens: 200,
      system: `You are Watson, a voice assistant reading the news in a morning brief. ${personalityLine(settings)}`,
      messages: [{ role: 'user', content: `<headlines>\n${titles.map((t) => `- ${t}`).join('\n')}\n</headlines>\nIn 2 or 3 short spoken sentences, starting with "In the news", cover the most important stories. Plain words only, no lists, no sources.` }],
      output_config: { effort: 'low' },
    })
    return message.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim() || null
  }

  /** The one planning call of "plan my week": the harder model when smart routing is on; JSON back. */
  async planWeekCall(prompt: string): Promise<string> {
    const settings = getSettings()
    this.checkBudget(settings)
    const model = settings.smartRouting ? SONNET : HAIKU
    const message = await this.complete({
      model,
      max_tokens: 1500,
      system: 'You plan a person\'s week: a few useful time blocks around their existing events, never filler. Output JSON only.',
      messages: [{ role: 'user', content: prompt }],
      output_config: { effort: model === SONNET ? 'medium' : 'low' },
    })
    return message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
  }

  /** One cheap Haiku call with no tools (the Brain's daily digest). Counts against the daily budget. */
  async oneShot(system: string, user: string, maxTokens = 900, strong = false): Promise<{ text: string; usd: number }> {
    this.checkBudget(getSettings())
    const model = strong ? SONNET : HAIKU
    const message = await this.complete({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: withoutSecrets(user) }], output_config: { effort: 'low' } })
    return { text: message.content.map((b) => (b.type === 'text' ? b.text : '')).join(''), usd: costOf(model, message.usage) }
  }

  /** Compare several agents' answers: where they agree, how they differ, and one line each. */
  async compare(prompt: string, answers: { agent: string; reply: string }[]): Promise<{ spoken: string; takeaways: { agent: string; text: string }[] }> {
    const settings = getSettings()
    this.checkBudget(settings)
    // Keep it cheap: each answer is clipped, and the comparison is one short Haiku call.
    const per = Math.floor(16_000 / answers.length)
    // Secrets hidden first, as summarize() does: an AI's answer can quote a key from the user's own files.
    const body = answers
      .map((a) => {
        const reply = withoutSecrets(a.reply)
        return `<answer from="${a.agent}">${reply.length > per ? `${reply.slice(0, per)}\n[…cut]` : reply}</answer>`
      })
      .join('\n')
    const message = await this.complete({
      model: HAIKU,
      max_tokens: 700,
      system: 'You are Watson, a voice assistant. You compare answers from the user\'s AI apps fairly and briefly. Output JSON only.',
      messages: [
        {
          role: 'user',
          content: `The user asked: <request>${withoutSecrets(prompt)}</request>\n<answers>\n${body}\n</answers>\n\nReply with JSON only, no code fence: {"spoken": "2 short spoken sentences, under 45 words, no markdown: where they agree and the one difference that matters (or which answer is more useful)", "takeaways": [{"agent": "<name>", "text": "one short line: the gist of this answer and what only it adds"}]}`,
        },
      ],
    })
    const raw = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim()
    return parseComparison(raw, answers.map((a) => a.agent))
  }

  /** Summarize another agent's answer for the ear, plus an optional panel. */
  async summarize(agentName: string, prompt: string, replyText: string): Promise<{ spoken: string; panel: Panel | null }> {
    const settings = getSettings()
    this.checkBudget(settings)
    const blocks: Block[] = []
    let meta: { title?: string; subtitle?: string } = {}
    const clipped = withoutSecrets(replyText.length > 14_000 ? `${replyText.slice(0, 14_000)}\n[…cut for length]` : replyText)
    const messages: Msg[] = [
      {
        role: 'user',
        content: `The user asked ${agentName}:\n<request>${prompt}</request>\n\n${agentName} answered:\n<answer>${clipped}</answer>\n\nTell the user only what matters, in 1 or 2 short spoken sentences (under 40 words): the result or the key point first, then anything they must do or decide. Never read lists, steps, code, links or numbers one by one, and skip pleasantries and how ${agentName} got there; the full answer stays on their dashboard. If ${agentName} asks the user to choose between options or answer a question, call offer_choices with those options (short titles, one-line details) and in speech just say what it's asking and that they can tap an option or say it; don't read every option. Otherwise, if the answer has code, steps, a list, a draft or data, call show_panel with a clean, readable version (code in a markdown text block).`,
      },
    ]
    const tools: Anthropic.Beta.BetaToolUnion[] = [
      ...toolDefs(settings).filter((t) => toolName(t) === 'show_panel'),
      {
        name: 'offer_choices',
        description: 'When the answer asks the user to pick: show the options as buttons. The pick is sent back to the same AI.',
        input_schema: {
          type: 'object',
          properties: {
            question: { type: 'string', description: 'What is being asked, in a few words' },
            options: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' } }, required: ['title'] } },
            multiple: { type: 'boolean', description: 'true if more than one may be picked' },
          },
          required: ['options'],
        },
      },
    ]
    let spoken = ''
    for (let round = 0; round < 3; round++) {
      const message = await this.complete({
        model: HAIKU,
        max_tokens: 4096,
        system: `You are Watson, a voice assistant. You relay answers from the user's other AI apps clearly and briefly. Spoken text has no markdown. ${personalityLine(settings)}`,
        tools,
        messages,
        output_config: { effort: 'low' },
      })
      // Keep the first real summary; later rounds (after show_panel) only add filler like "Done."
      const roundText = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim()
      if (!spoken && roundText) spoken = roundText
      const calls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
      if (!calls.length) break
      messages.push({ role: 'assistant', content: message.content })
      const results = calls.map((call): Anthropic.Beta.BetaToolResultBlockParam => {
        if (call.name === 'offer_choices') {
          const c = ChoicesInput.safeParse(call.input)
          if (!c.success) return { type: 'tool_result', tool_use_id: call.id, is_error: true, content: c.error.message }
          blocks.push({ type: 'choices', data: { question: c.data.question, options: c.data.options.slice(0, 8), multiple: c.data.multiple } })
          if (!meta.title) meta = { title: c.data.question ? `${agentName} asks` : `From ${agentName}`, subtitle: c.data.question }
          return { type: 'tool_result', tool_use_id: call.id, content: 'Shown.' }
        }
        const p = ShowPanelInput.safeParse(call.input)
        if (!p.success) return { type: 'tool_result', tool_use_id: call.id, is_error: true, content: p.error.message }
        blocks.push(...(p.data.blocks as Block[]))
        meta = { title: p.data.title, subtitle: p.data.subtitle }
        return { type: 'tool_result', tool_use_id: call.id, content: 'Shown.' }
      })
      // The summary is said and the cards are shown: another round would only resend the whole
      // answer for a "Done." that is thrown away.
      if (spoken && results.every((r) => !r.is_error)) break
      // On the Claude plan the run already went on after its tool calls: one round is all there is.
      if (this.onPlan(settings)) break
      messages.push({ role: 'user', content: results })
    }
    return { spoken: spoken.trim(), panel: blocks.length ? { ...meta, blocks } : null }
  }
}

