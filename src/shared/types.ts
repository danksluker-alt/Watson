// Types shared by the main process (Node) and the renderer (the pill and panel).

// ---------- Panel: what Watson draws when an answer is visual ----------

/** A Library row picked before asking Watson. */
export type LibraryAbout = { kind: string; id: string; title: string }

export type WeatherData = {
  place: string
  /** For where the user is now (no city asked for): a pinned copy follows the Mac's location. */
  here?: boolean
  unit: 'C' | 'F'
  now: { temp: number; feelsLike: number; code: number; isDay: boolean; humidity: number; wind: number }
  today: { high: number; low: number; rainChance: number }
  hourly: { time: string; temp: number; code: number; isDay: boolean }[]
  daily: { day: string; high: number; low: number; code: number; rainChance: number }[]
}

export type StockRange = '1D' | '1W' | '1M' | '3M' | '1Y'

export type StockData = {
  symbol: string
  name: string
  currency: string
  price: number
  change: number
  changePct: number
  range: StockRange
  points: { t: number; v: number }[]
  marketState?: string
  source: string
}

export type MusicApp = 'spotify' | 'music'

export type NowPlayingData = {
  app: MusicApp
  state: 'playing' | 'paused' | 'stopped'
  title: string
  artist: string
  album: string
  artworkUrl?: string
  durationSec: number
  positionSec: number
}

export type DelegationStatus = 'confirming' | 'choosing' | 'sending' | 'waiting' | 'reading' | 'done' | 'failed'

export type CalEvent = {
  title: string
  start: number
  end: number
  allDay: boolean
  calendar: string
  color: string
  location?: string
  /** A linked calendar's id (Google and other iCal feeds); none = the Mac's own Calendar. */
  feed?: string
  /** The Mac's Calendar: its event id, and (ms) the start of this day of it when it repeats. */
  id?: string
  occ?: number
  /** Can be changed from Watson (false: a subscribed or read-only calendar, or a linked feed). */
  editable?: boolean
  recurring?: boolean
  /** Its video call (Zoom, Meet, Teams…), found in its URL, place or notes (shared/meeting.ts). */
  join?: { url: string; name: string }
  /** The other people invited (names only), for naming who's on a recording of it. */
  people?: string[]
}

/** A change to one event (only the fields given). Times are ms. */
export type EventChange = { title?: string; start?: number; end?: number; allDay?: boolean; location?: string; calendar?: string; span?: 'this' | 'future' }

export type CalendarFeedInfo = { id: string; name: string; color: string; source: 'google' | 'outlook' | 'icloud' | 'other' }

export type CalendarData = {
  range: string
  title: string
  days: { label: string; date: string; events: CalEvent[] }[]
  highlight?: string
}

export type RemindersData = {
  list?: string
  title: string
  items: { id: string; title: string; due?: number; list: string; color: string; priority: number }[]
  highlight?: string
}

export type NotesData = {
  query?: string
  notes: { id: string; title: string; snippet: string; modified: number; folder: string }[]
  open?: { title: string; body: string; modified: number }
  /** A widget showing one chosen note: its id, and whether its text can be edited there (a plain note). */
  noteId?: string
  editable?: boolean
}

export type ContactPerson = {
  id: string
  name: string
  organization?: string
  phones: { label: string; value: string }[]
  emails: { label: string; value: string }[]
  /** Ready to show: "April 12" or "April 12, 1990". */
  birthday?: string
  /** The first address, on one line. */
  address?: string
}

export type ContactsData = { query: string; people: ContactPerson[] }

export type MailMessage = {
  /** The Message-ID header (without < >), for opening it in Mail. */
  id: string
  sender: string
  address?: string
  subject: string
  date: number
  snippet: string
  /** "iCloud · INBOX". */
  mailbox: string
  unread: boolean
}

export type MailData = { query?: string; unread: number; messages: MailMessage[] }

/** The user's Shortcuts, or the one that just ran (only after they said yes). */
export type ShortcutsData = { shortcuts: string[]; ran?: { name: string; output: string } }

export type ClockData = { cities: { name: string; timeZone: string }[] }

export type BatteryData = {
  percent: number | null
  charging: boolean
  onAC: boolean
  state: string
  timeRemaining?: string
}

export type TimerItem = {
  id: string
  kind: 'timer' | 'alarm'
  /** What it's for ("pasta"); may be empty. */
  label: string
  durationSec: number
  endsAt: number
  createdAt: number
}

export type TimersData = { items: TimerItem[]; highlight?: string }

/** Something Watson does on its own at a set time ("turn off my Mac at 11 pm every night"). */
/** `ask`: a request Watson runs at that time as if you'd asked it ("Share today's Book of Mormon scripture"). */
/** `send`: a message approved now and sent by Watson at that time (value = a frozen ScheduledSend, shared/scheduledSend.ts). */
/** `capture`: a question at that time ("Shift report today, sir?"), a long dictation, an AI writes it up, review, copy (value = shared/capture.ts CaptureSpec). */
export type AutomationAction = 'shut_down' | 'restart' | 'sleep' | 'sleep_display' | 'dark_mode' | 'light_mode' | 'mute' | 'volume' | 'open_app' | 'quit_app' | 'announce' | 'ask' | 'send' | 'capture'
/** `days`: on the weekdays in `AutomationItem.days` (0 = Sunday … 6 = Saturday): "every Monday", "Tuesdays and Thursdays". */
export type AutomationRepeat = 'once' | 'daily' | 'weekdays' | 'weekends' | 'days'
export type AutomationItem = {
  id: string
  /** Short name shown in the dashboard ("Shut down"). */
  label: string
  action: AutomationAction
  /** App name, volume level or the words to say, depending on the action. */
  value?: string
  /** Local time, "HH:mm". */
  time: string
  /** For a one-off on a given day: "YYYY-MM-DD". */
  date?: string
  repeat: AutomationRepeat
  /** For repeat 'days': which weekdays (0 = Sunday … 6 = Saturday). */
  days?: number[]
  enabled: boolean
  nextAt: number
  lastRunAt?: number
  /** Its time passed while Watson was closed or the Mac slept (a one-off that never ran). */
  missedAt?: number
  createdAt: number
}

export type DelegationData = {
  jobId: string
  agentId: string
  agent: string
  prompt: string
  status: DelegationStatus
  summary?: string
  reply?: string
  error?: string
  /** Hand-offs asked together ("ask Claude and Grok") share a group and are compared at the end. */
  groupId?: string
  /** An earlier answer passed along with this request ("send that to Claude"). */
  attachedFrom?: string
  /** A screenshot of this app's window goes along (the picture itself never enters the UI state). */
  screenshot?: { of: string; attached?: boolean }
  /** The chat it went into, when Watson opened one by name. */
  chat?: string
  /** Answered through the AI's own command-line tool ("Claude Code"), in the background: no chat in the app. */
  via?: string
  /** A simple question sent to a free AI website (instead of Watson's own model). */
  free?: boolean
  /** The "Context about me" paragraph from Watson's Brain added after the request. */
  context?: string
  /** Picked up again after the Mac slept or Watson restarted: still waiting, never sent twice. */
  resumed?: boolean
  /** The request was seen in the agent's window after it was typed (false: typed, but not seen). */
  verified?: boolean
  /** Files pasted into the agent's message box before the text (`attached`: seen there afterwards). */
  files?: import('./files').AttachedFile[]
  /** After its answer Watson keeps an eye on the chat for new messages and questions (until this time). */
  watchingUntil?: number
  startedAt?: number
  endedAt?: number
}

/** A question one of your AIs asked, with options to tap; the pick goes back to that AI. */
/**
 * One value Watson needs to finish a setup (a school's Canvas address, a city, a key): a labelled box
 * and a button in the panel. `state`: open, done (with `note`), or cancelled. Secret values are
 * masked and never shown again.
 */
export type AskData = { id: string; label: string; placeholder?: string; kind: 'text' | 'url' | 'secret'; button?: string; state?: 'open' | 'done' | 'cancelled'; note?: string; error?: string }

/** A connected app asks the user something mid-task (MCP elicitation): a few fields, or a page to open. */
export type ElicitData = {
  id: string
  app: string
  /** Its website, for the icon. */
  site?: string
  message: string
  fields?: import('./connections').ElicitField[]
  /** url mode: the page the app wants opened (only after the user's click). */
  url?: string
  state: 'open' | 'done' | 'declined'
  error?: string
}

export type FaceShell = 'cream' | 'white' | 'graphite' | 'sky' | 'mint' | 'rose' | 'gold' | 'fluffy' | 'rust' | 'armor'
export type FaceHat = 'none' | 'beanie' | 'top' | 'cap' | 'santa' | 'crown' | 'headphones'
export type FaceExtra = 'mustache' | 'bow' | 'lashes' | 'cheeks'

/** Apps Watson draws a logo for: their real icon from the Mac (`icon`, a data URL) or a drawn stand-in. */
export type AppMarkName = 'notes' | 'reminders' | 'messages' | 'whatsapp' | 'mail' | 'calendar' | 'outlook' | 'contacts' | 'music' | 'shortcuts' | 'widgets'

export type ChoicesData = {
  question?: string
  /** `say`: tapping it asks Watson this (a card Watson offers itself, with no agent to answer). */
  options: { title: string; detail?: string; say?: string; app?: AppMarkName; icon?: string }[]
  /** More than one may be picked. */
  multiple?: boolean
  agentId?: string
  agent?: string
  /** The "which chat?" card of a hand-off waiting to be sent (its job id): a tap picks the chat. */
  pickChat?: string
  /** "Where should this go?" for words being saved (save_to): a tap picks the note or list. */
  pickPlace?: string
  /** What will be saved, shown above the options. */
  preview?: string
}

/** Several AIs asked the same thing, side by side, with Watson's read on where they agree. */
export type CompareData = {
  groupId: string
  prompt: string
  jobs: DelegationData[]
  /** Spoken summary: where they agree and the main difference. */
  verdict?: string
  /** One line per agent: what was distinctive about its answer. */
  takeaways?: { agent: string; text: string }[]
}

export type Block =
  | { type: 'text'; markdown: string }
  | { type: 'cards'; items: { title: string; subtitle?: string; body?: string; points?: string[]; icon?: string; accent?: string }[] }
  | { type: 'list'; ordered?: boolean; items: { title: string; detail?: string; meta?: string }[] }
  /** One search across everything (shared/search.ts): results from every app in one list; a click opens one. */
  | { type: 'search'; data: import('./search').SearchData }
  | { type: 'table'; columns: string[]; rows: (string | number)[][] }
  | { type: 'stats'; items: { label: string; value: string; delta?: string; trend?: 'up' | 'down' | 'flat' }[] }
  | {
      type: 'chart'
      kind: 'line' | 'bar'
      yLabel?: string
      series: { name: string; points: { x: string; y: number }[] }[]
    }
  /** Functions drawn on axes (show_panel graph): formulas in x, the x range, marked points (roots, a vertex). */
  | { type: 'graph'; functions: string[]; x?: [number, number]; points?: { x: number; y: number; label?: string }[]; yLabel?: string }
  | { type: 'weather'; data: WeatherData }
  | { type: 'stock'; data: StockData }
  | { type: 'nowPlaying'; data: NowPlayingData }
  | { type: 'delegation'; data: DelegationData }
  | { type: 'compare'; data: CompareData }
  /** A form Watson is filling on the Mac (shared/forms.ts): each field, what's in it, whose it is. */
  | { type: 'form'; data: import('./forms').FormView }
  /** An AI that can't reach an online account yet: how to connect it (shared/connectors.ts). */
  | { type: 'connect'; data: import('./connectors').ConnectCard }
  /** Connect Spotify (Web API) for exact playback: shown once. */
  | { type: 'spotifyConnect' }
  /** "Shift report today, sir?" (a capture routine), or Watson offering to make one (`learn`). Yes / No buttons. */
  | { type: 'captureOffer'; id: string; question: string; detail?: string; yes: string; no: string }
  /** YouTube suggestions: covers and titles to swipe through; a click plays one (`playing` = the one opened). */
  | { type: 'videos'; data: { query: string; items: import('./youtube').Video[]; playing?: string } }
  /** A picture for the eyes only (an AI's window when its answer has a chart or image): never sent to the model or saved in history. */
  | { type: 'image'; data: { src: string; caption?: string } }
  | { type: 'choices'; data: ChoicesData }
  | { type: 'ask'; data: AskData }
  | { type: 'elicit'; data: ElicitData }
  | { type: 'agentAsk'; data: import('./agentAsk').AgentAsk }
  | { type: 'recording'; data: RecordingCardData }
  | { type: 'recordAsk'; data: RecordAskData }
  /** A recording that started: live (time, words, Pause/Stop) while it runs, a quiet line once it has ended. */
  | { type: 'recordLive'; data: { id: string; title: string; kind: import('./recording').RecordKind; startedAt: number } }
  | { type: 'calendar'; data: CalendarData }
  | { type: 'reminders'; data: RemindersData }
  | { type: 'notes'; data: NotesData }
  | { type: 'contacts'; data: ContactsData }
  | { type: 'mail'; data: MailData }
  | { type: 'shortcuts'; data: ShortcutsData }
  | { type: 'clock'; data: ClockData }
  | { type: 'battery'; data: BatteryData }
  | { type: 'timers'; data: TimersData }
  | { type: 'macWidget'; data: MacWidget }
  | { type: 'setup'; data: SetupStep }
  | { type: 'sheet'; data: SheetLink }
  | { type: 'webClip'; data: WebClipData }
  | { type: 'brief'; data: BriefData }
  | { type: 'health'; data: HealthData }
  | { type: 'tidy'; data: TidyData }
  | { type: 'week'; data: WeekData }
  | { type: 'capabilities'; data: CapabilitiesData }
  // Connections (shared/connect.ts): inbox triage, a Mail draft, an update notice.
  | { type: 'mailTriage'; data: import('./connect').TriageData }
  | { type: 'mailDraft'; data: import('./connect').MailDraftData }
  | { type: 'update'; data: import('./connect').UpdateInfo }

/**
 * A website widget's live picture: one area of a page the user signed in to in Watson's own browser
 * window (cookies stay in its partition on this Mac). signin: the page asks to sign in; blocked: the
 * site refuses embedded sign-in (Google); error: it couldn't load.
 */
/** `figures`: the area's main number and its words, for the clean "numbers" look (src/shared/webclips.ts `areaFigures`). */
export type WebClipData = { name: string; url: string; preset?: string; image?: string; width: number; height: number; state: 'ok' | 'signin' | 'blocked' | 'error' | 'new'; at: number; figures?: import('./webclips').AreaFigures | null }

/** The main panel's card for an answer that opened in the side sheet; a click brings it back. */
export type SheetLink = { id: string; title: string; provider: string; kind: string }

/** One answer in the side sheet (kept in memory; the turn itself is in history.json). */
export type SheetItem = { id: string; at: number; title: string; provider: string; markdown: string; kind: string }

/** The side sheet: its last few answers, which one shows, and whether it is open or peeking from the edge. */
export type SheetState = { items: SheetItem[]; index: number; open: boolean; peek: boolean; docked: boolean }

export type PartnerDoorState = { id: string; name: string; mark: string; open: boolean; look?: import('./buddy').BuddyLook; /** When Watson last typed something into its box (the door hops). */ handedAt?: number; /** Notes from it since you last opened it (a dot on its door). */ unread?: number; /** What it last told you (shown on its dashboard card). */ last?: { text: string; at: number }; /** Its talk shortcut as the Mac writes it ("⌥1"), when on. */ key?: string; /** Its call shortcut ("⌥⇧1"). */ callKey?: string }

/** One step of the first-run setup, shown as a card with taps (scripted on this Mac, no API calls). */
export type SetupStep = {
  id: string
  /** Position for the progress dots. */
  index: number
  total: number
  question: string
  /** sub: a short second line; preview: a ▶ that plays it (voice characters). */
  options: { value: string; label: string; on?: boolean; hint?: 'app'; sub?: string; preview?: boolean; /** Shown but not yet usable. */ off?: boolean; /** An AI's logo (AgentMark name) before the label. */ mark?: string }[]
  multiple?: boolean
  /** With `multiple`: at most this many. */
  max?: number
  /** A text box (name, API key) instead of, or with, the options. */
  input?: { placeholder: string; secret?: boolean }
  /** Small pictures under the question. */
  visual?: 'widgets' | 'permission'
  /** A link shown with the step (e.g. where to get an API key). */
  link?: { label: string; url: string }
  /** A permission step that asked macOS and now waits for the switch in System Settings. */
  waiting?: boolean
  /** A line under the question. */
  note?: string
  /** The first card's feature tiles. */
  features?: { icon: 'mic' | 'agents' | 'reach' | 'control' | 'calendar' | 'screen'; title: string; sub: string }[]
  /** The permissions screen: a row per permission, live (on, or waiting for System Settings after Allow). */
  perms?: { id: string; name: string; usedFor: string; on: boolean; waiting: boolean; restart?: boolean }[]
  /** The music step offers Connect Spotify. */
  spotify?: boolean
}

/**
 * A widget on the Mac's desktop (any app's, iPhone widgets included), mirrored as a picture: macOS
 * draws widgets only in its own hosts, so Watson shows and reads a live capture. Pictures stay in
 * memory (never in history or logs).
 */
export type MacWidget = { id: number; name: string; label: string; width: number; height: number; image?: string; format?: 'png' | 'jpeg' }

/** The dashboard's mirrors: `allowed` is Screen Recording; `helper` is false when the voice helper isn't running. */
export type MacWidgets = { helper: boolean; allowed: boolean; widgets: MacWidget[]; error?: string }

/** Which dashboard tab to show (and a desktop widget to point at), e.g. after "add my Canvas widget to the dashboard". */
export type HomeFocus = { tab: 'today' | 'chat' | 'handoffs' | 'partners' | 'skills' | 'connections' | 'library' | 'files' | 'widgets' | 'automations' | 'brain' | 'modes' | 'calendar' | 'reminders' | 'alerts' | 'clipboard' | 'shelf' | 'timer' | 'prompter'; widget?: number; gallery?: boolean; skillIdea?: { idea: string; agent?: string } }

export type Panel = { title?: string; subtitle?: string; blocks: Block[] }

/** One request and Watson's answer, for the Watson window. */
/** `agent`: a personal agent's post in the feed (its id; `you` = what it was asked, if anything; `watson` = its answer). */
export type HistoryTurn = { id: string; at: number; mode: 'voice' | 'text'; you: string; watson: string; title?: string; blocks?: Block[]; agent?: string }

export type HistoryData = { turns: HistoryTurn[]; jobs: (DelegationData & { at: number })[]; compares?: (CompareData & { at: number })[] }

/** Widgets that can be pinned to a screen. */
export type WidgetKind = 'weather' | 'stock' | 'calendar' | 'reminders' | 'notes' | 'mail' | 'clock' | 'battery' | 'nowPlaying' | 'timers' | 'macWidget'

export const PINNABLE: Block['type'][] = ['weather', 'stock', 'calendar', 'reminders', 'notes', 'mail', 'clock', 'battery', 'nowPlaying', 'timers']

export type PinnedWidget = {
  id: string
  kind: WidgetKind
  params: Record<string, string>
  displayId?: number
  x?: number
  y?: number
}

// ---------- UI state pushed from main to the renderer ----------

export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking'

export type Activity = { id: string; text: string; status: 'running' | 'done' | 'error' }

export type PendingConfirm = {
  id: string
  title: string
  body: string
  actionLabel: string
  /** Hash of the exact payload on screen: an OK counts only for this one (approval.ts). */
  hash: string
  /** The body is the payload's text and can be edited on the card (an edit needs a new OK). */
  editable?: boolean
  /** It changed since it was first shown: check it again before approving. */
  changed?: boolean
  /** Files that go along (a hand-off with attachments): shown as chips, part of the approved payload. */
  files?: { name: string; size: number; kind: import('./files').FileKind }[]
  /** A caution under the body ("Over 25 MB: Claude may not take it"). */
  warning?: string
  /** A message to someone: who (their Contacts photo), their number and the app it goes through. */
  contact?: { name: string; detail: string; photo?: string; via: 'Messages' | 'WhatsApp' | 'Email'; appIcon?: string; images?: string[] }
  /** A connected app's tool: the app, the action in plain words, each argument as a line (connections.ts). */
  tool?: import('./connections').ToolCallView
}

/** What Watson can do on this Mac right now (the capabilities tool and its card). */
export type CapabilityItem = { id: string; name: string; ok: boolean; detail: string; fix?: 'Microphone' | 'SpeechRecognition' | 'Accessibility' | 'Automation' | 'Calendars' | 'Reminders' | 'ScreenCapture' | 'LocationServices' | 'InputMonitoring' | 'settings' }
export type CapabilitiesData = { items: CapabilityItem[] }

/** A mode that is on (shared/modes.ts): the pill's orb takes its shape and colour. */
export type ActiveMode = { id: string; name: string; shape: import('./orbShapes').OrbShape; color: string; startedAt: number }

export type InputMode = 'live' | 'review'

/** notch: hangs from the top edge of the screen (flat top, rounded bottom), like a camera notch. */
export type PillShape = 'pill' | 'circle' | 'notch'

/** Where the pill sits: a display and a point on it, as fractions of its work area (survives resolution changes). */
/** `label`: the display's name ("DELL U2720Q"), to find it again when macOS gives it a new id after a reconnect. */
export type PillPlace = { displayId: number; label?: string; fx: number; fy: number }

/** Where the island sits inside the overlay window, and which way the panel opens. */
/** notch: the island hangs from the screen's top edge; cap = the height of a real camera notch (0 if none). */
/** housing = the camera housing's width in points (0 = none): the notch island is at least that wide. */
/** bar: the menu bar's height on the notch's display (a notch without a camera is that deep at rest). */
export type IslandLayout = { centerX: number; dir: 'down' | 'up'; notch?: boolean; cap?: number; housing?: number; bar?: number; /** The camera housing's own depth (safe area top), without a lowered menu bar. */ housingDepth?: number; /** Pill/circle drawn this much bigger on a big screen (pillScale): the overlay page's zoom. centerX stays in window points. */ scale?: number }

/** Short facts for the idle pill, refreshed in the background from free local sources. */
/** What the pill can show on its own: the next event, when it's close. */
export type Glance = { nextEvent?: { title: string; start: number; end: number } }

/** Words dictated in review mode, waiting for the user to edit and send. */
/** files: dropped on the pill, going along with the words (their paths, never a copy). */
export type Draft = { id: number; text: string; files?: import('./files').AttachedFile[] }

/** Coding agents the user runs themselves (main/codingAgents.ts). */
export type CodingView = {
  sessions: { kind: import('./codingAgents').CodingKind; name: string; id: string; project: string; task?: string; /** The chat's title. */ title?: string; working: boolean; startedAt?: number; lastAt: number; tokens: number; model?: string; said?: string; steps?: import('./codingAgents').Step[]; /** Stopped to ask you something (its question and offered answers). */ waiting?: { question: string; options?: string[]; since: number }; /** Where it runs (Claude Code's entrypoint: claude-desktop, cli, vscode…). */ app?: string; /** Its last computer-use step (the watch light). */ usingMac?: number }[]
  limits: Partial<Record<'claude' | 'codex', import('./codingAgents').PlanLimit[]>>
}

export type UIState = {
  phase: Phase
  /** Watson's panel is popped out on the side (its own window): the notch stays small; answers show there. */
  companion?: boolean
  /** The request was typed in the open dashboard: its answer shows on the Conversation page, so the notch stays a pill (it
   *  used to open over the dashboard, fold it away and open again: a blink). Cleared by a new spoken request or the panel going. */
  homeTurn?: boolean
  /** The personal agent beside Watson in the notch (Settings → AI apps), and whether its panel is open. */
  /** The personal agents beside Watson (up to 3, in order); `open` = its panel shows now (one at a time). */
  partners?: PartnerDoorState[]
  /** The agent whose page the agent window shows now (any hub agent, even one not beside Watson). */
  /** Claude Duet's Mac app is installed here. */
  duetInstalled?: boolean
  partnerShown?: string | null
  /** Notes that had their moment (shared/settle.ts): the notch rests instead of showing them on and on. */
  settled?: string[]
  /** What Watson found on each agent's site: true = it has a real voice mode (calls), false = none (no call button). */
  agentVoice?: Record<string, boolean>
  /** A personal agent told you something while its panel was closed: its logo and words on the island; a click opens it. */
  agentNote?: { id: string; name: string; mark: string; text: string; sub?: string; at: number; until: number } | null
  /**
   * Talking to a personal agent in the notch ("Hey Claude, …"): listening for it, sending, the agent at work, its answer
   * (a note until `open`, then the whole answer with Reply), or why it didn't go.
   */
  agentTalk?: AgentTalk | null
  agentCall?: AgentCall | null
  /** The island's "add an agent" picker is open (the + beside the agents). */
  agentPicker?: boolean
  /** The live button's "who to talk with": the pick (watson or an agent id) and when it was made (it calls by itself soon after). */
  callPick?: { sel: string; at: number } | null
  /** The Brain area this turn is about (picked locally): the orb takes its shape and colour until idle. */
  turnArea?: { name: string; shape: import('./orbShapes').OrbShape; color: string } | null
  expanded: boolean
  transcript: string
  reply: string
  /** The sentence Watson's voice is saying now (from its start): the live caption reveals its words at the voice's pace. */
  saying?: { text: string; at: number; ms: number } | null
  activity: Activity[]
  panel: Panel | null
  /** Coding agents working (or finished in the last half hour) and plan limits. */
  coding?: CodingView
  jobs: DelegationData[]
  /** What your AIs are waiting on you for (questions, approvals, file dialogs), newest last. */
  asks: import('./agentAsk').AgentAsk[]
  confirm: PendingConfirm | null
  error: string | null
  notice: string | null
  helperReady: boolean
  hasApiKey: boolean
  usageTodayUsd: number
  /** Thinking through the user's Claude plan: no API spend to show. */
  onPlan?: boolean
  /** How the current listening session ends: answer right away, or fill the draft. */
  capture: InputMode
  draft: Draft | null
  /** Unsent words put away in the pill (clicked away or Esc); a click brings them back. New dictation starts fresh.
   *  `quiet`: words from a listen stopped with Esc: the pill stays its resting size with a small dot. */
  /** files: dropped files that were waiting with the words (they come back with them). */
  parked: { text: string; at: number; quiet?: boolean; files?: import('./files').AttachedFile[] } | null
  insertTarget: string | null
  insertTargetName: string | null
  agents: { id: string; name: string }[]
  /** Every AI Watson can hand to, with app modes (Claude Duet) as their own: the dashboard's desks. */
  handTo: { id: string; name: string; kind?: 'app' | 'web'; mode?: boolean }[]
  /** AI agents page: desks you hid (Watson can still use them; one that works or needs you still shows). */
  hiddenDesks?: string[]
  sounds: boolean
  /** Watson's voice is muted: answers are shown, not spoken. */
  hoverDelay?: import('./gestures').HoverDelay
  muted: boolean
  automations: AutomationItem[]
  /** Routines ("Daily brief"): run by a key phrase, the dashboard or a schedule. */
  routines: Routine[]
  /** Running timers and alarms, soonest first (the pill shows the next one). */
  timers: TimerItem[]
  /** A timer or alarm that just went off and hasn't been dismissed. */
  ringing: TimerItem | null
  /** Things waiting to be said until the conversation is over (routines, answers, notices): the pill counts them. */
  queued?: number
  /** The AI whose answer is the one thing waiting (its announcement starts "<name> answered."). */
  queuedFrom?: string | null
  /** A lecture or call being recorded (the pill shows it with its time; tap Finish to end it). */
  recording?: RecordingState | null
  /** Headphones that just connected: the island shows them for a few seconds. */
  /** The dashboard hangs from the pill and draws it as its tab: the floating pill steps aside. */
  homeAttached?: boolean
  /** The dashboard is open on screen (focused or not, until it has folded away): a hidden Watson stays down under it. */
  homeUp?: boolean
  /** Files are being dragged near the pill: it opens up to catch them. */
  dropTarget?: boolean
  /** The drop catcher has a file over this half of the island (it lights up). */
  dropHover?: 'ask' | 'shelf' | null
  /** How close a dragged file is to the drop zone (0 far … 1 over it), so the zone can glow as it comes. */
  dropNear?: number
  /** Files kept on the pill's shelf, and whether the shelf is open. */
  shelf?: ShelfItem[]
  /** When something was last added to the shelf: the pill's note shows for a few seconds after it. */
  shelfAt?: number
  shelfOpen?: boolean
  /** The toolbox is open (its own shortcut, the menu): the island shows the tabbed panel of live tools. */
  toolbox?: boolean
  /** The teleprompter is open: `v` changes with each new script (the words come from `prompter.get`). */
  prompter?: { v: number; title: string } | null
  /** Keeping the Mac awake (caffeinate) until this time; 0 = until told otherwise. */
  awake?: { until: number; since: number } | null
  /** A short moment on the pill: "Copied", "Screenshot saved", "Charging · 76%". */
  flash?: { kind: 'copy' | 'screenshot' | 'charging' | 'note' | 'delight'; text: string; until: number } | null
  /** A one-shot move of the face (shared/delight.ts): cheer, blush or yawn; `at` keys it so a repeat plays again. */
  trick?: { kind: import('./delight').Trick; at: number } | null
  /** Little surprises are on (setting `delight`): seasonal hats and the late-night yawn are drawn by the page. */
  delight?: boolean
  /** A short hello on the pill (the first unlock of the day, or after 8 hours away). */
  greeting?: { text: string; until: number } | null
  /** Quiet news from an AI tool the user didn't ask Watson about: its logo in the pill/notch until `until`; a click
   *  has Watson say it (never spoken or shown on its own). */
  news?: { id: string; from: string; until: number; /** A coding agent's finished chat: its title (a tap opens where it ran). */ title?: string; coding?: boolean } | null
  /** A skill that fits what you just asked a coding agent: its name, how to call it there, and who it's for (a tap copies it). */
  skillTip?: { id: string; name: string; call: string; from: string; until: number } | null
  /** A notification on the pill for a few seconds (shared/notifyPolicy.ts decides): its place, who, the first words;
   *  `work` = a work chat while you're at work. */
  /** The watch light: agents driving the Mac right now (shared/agentWatch.ts), a private app open meanwhile, and the result
   * of the last Stop (`result`, shown a few seconds). */
  watch?: { list: import('./agentWatch').Watcher[]; privateApp?: string; stopping?: string; result?: { text: string; ok: boolean; until: number } } | null
  alert?: { id: string; source: string; label: string; from: string; text: string; work: boolean; until: number } | null
  /** Bumped when a notification arrives or a place is muted (Today's card reloads). */
  alertsAt?: number
  accessory?: { name: string; kind: AccessoryKind; at: number; battery?: number | null; /** Kept longer when the battery came late. */ until?: number } | null
  /** What Spotify or Music is playing (from the apps' own broadcasts); `at` = when it last changed. */
  nowPlaying?: { app: MusicApp; title: string; artist: string; playing: boolean; at: number } | null
  /** The last song heard (kept across restarts) and when its cover was stored (`art`; read via `music:art`). */
  lastSong?: { app: MusicApp; title: string; artist: string; art?: number } | null
  /** The Mac's Focus ("Work", "School"), for the Today page's view. `access`: can Watson read the Focus files. */
  focus?: { name: string | null; source: 'system' | 'shortcut' | null; access: 'ok' | 'denied' | 'missing'; modes?: string[] }
  layout: IslandLayout
  pillShape: PillShape
  lightIntensity?: 'subtle' | 'normal' | 'vivid'
  appearance?: 'dark' | 'glass'
  /** Watson's face (components/Mascot.tsx) in the pill, the notch and the dashboard; false = the orb alone. */
  face?: boolean
  /** Interface sounds: chimes or chirps (Settings → Voice). */
  soundStyle?: 'chimes' | 'chirps'
  /** The face's screen: green phosphor, amber terminal or the classic blue. */
  faceFinish?: 'phosphor' | 'amber' | 'classic'
  /** The face's head colour and hat (Today → the face's pen). */
  faceShell?: FaceShell
  faceHat?: FaceHat
  faceExtras?: FaceExtra[]
  /** The face doesn't blink or glance (tests: nothing may animate on a resting island while they check). */
  faceStill?: boolean
  accent?: 'blue' | 'purple' | 'pink' | 'orange' | 'green' | 'graphite'
  glance: Glance
  /** The user is holding/moving the pill. */
  arranging: boolean
  /** The dashboard is in front: the panel folds back into the pill so they don't overlap. */
  tucked: boolean
  /** The user closed a panel that waits for them (an OK, a pick, a box): it waits folded in the pill; a tap opens it again. */
  held?: boolean
  /** The user minimized the panel: it folds into the pill while Watson goes on (talking, working); a tap opens it again. */
  minimized?: boolean
  /** A quiet report while notifications are off: minimized with no note on the pill. */
  minimizedSilent?: boolean
  /** "Hide Watson" is on and nothing needs the user: the island is tucked into the top of the screen. */
  veiled: boolean
  /** Watson's natural voice: downloading (with percent), ready, or failed (the Apple voice speaks meanwhile). */
  naturalVoice: NeuralStatus
  /** The mode that is on, if any. */
  mode?: ActiveMode | null
  /** Dictating straight into another app (its name): words are typed there, not sent to Watson. */
  dictating?: { app: string; handsFree: boolean } | null
}

// ---------- Settings ----------

export type AgentTarget = {
  id: string
  name: string
  /** 'app': a Mac app such as Claude or ChatGPT. 'web': a chat website opened in your browser. */
  kind: 'app' | 'web'
  bundleId?: string
  url?: string
  /** Menu path that switches the app to plain chat before "New Chat", e.g. ["Go", "Claude"]. */
  chatMenu?: string[]
  enabled: boolean
  /**
   * A place inside the app to switch to before typing (Claude's agent mode, "Claude Duet"): `view` is
   * the app's main view to pick first (its "Claude" / "Code" switch), `place` the sidebar entry opened
   * after it. Checked before anything is pasted; never stored in settings (derived from the app's agent).
   */
  mode?: AgentMode
  /** Other names people say for it ("Claude Do It", "agent mode"). */
  aliases?: string[]
  /** The agent whose app this is a mode of ("claude"). */
  modeOf?: string
  /**
   * A second account of an AI website ("ChatGPT (work)"): the email or domain it's signed in with. Run in the
   * background in Chrome, in a tab signed in with that account (src/main/chromeChat.ts); never folded into the
   * assistant's main agent.
   */
  account?: string
}

export type AgentMode = { view?: string; place: string }

export type Settings = {
  hotkey: string
  reviewHotkey: string
  /** Opens and closes the toolbox (the tabbed panel of live tools under the pill). '' = none. */
  toolboxHotkey: string
  /** Option + Command pressed and let go on their own opens the toolbox (helper `combo.watch`, Input Monitoring). */
  toolboxOptCmd?: boolean
  /** Option+1/2/3 talk to the agents beside Watson, in their order. */
  agentKeys?: boolean
  /** Who the notch's live button calls: 'watson' (default, Watson's live talk) or one of your agents. */
  liveAgent?: string
  /** Claude Duet opens in its own Mac app when it's installed (only the app can use the Mac). Off = its web chat. */
  duetApp?: boolean
  /** What a click on the resting notch or pill does: open the typing box (default) or start talking. */
  clickOpens?: 'type' | 'talk'
  /** The toolbox's Home cards in the order you put them (long-press and drag). */
  toolboxCards?: string[]
  /** Today's widget grid (shared/homeGrid.ts): up to 8 squares, each widget a square or wide. Replaces toolboxCards. */
  homeGrid?: { id: string; span: number }[]
  /** The teleprompter's reading speed (1.0× ≈ 140 words a minute; 0.5–3). */
  prompterSpeed: number
  inputMode: InputMode
  /** Listen on this Mac for "Hey Watson" to start a live conversation. Off unless chosen. */
  wakeWord: boolean
  /** Which kind of voice "Best available" prefers. */
  voiceGender: 'male' | 'female' | 'any'
  /** Who speaks: Watson (the butler), Sparky, Terminal or Whisper (shared/voiceCharacters.ts). */
  voiceCharacter: 'watson' | 'sparky' | 'terminal' | 'whisper'
  /** Interface sounds: soft chimes, or Watson's own little robot chirps. */
  soundStyle: 'chimes' | 'chirps'
  /** Watson's own voice is off (the Mac's sound isn't touched). */
  muted: boolean
  /** The watch light: notice AI agents driving the Mac (on by default). */
  watchAgents: boolean
  /** Suggest one of your skills when what you ask Claude Code or Codex fits it (a quiet note; a tap copies it). */
  skillTips: boolean
  /** The one-time move to a voiceless Watson has been made (Dec 16). */
  voiceRetired?: boolean
  sounds: boolean
  musicApp: MusicApp
  /** Watson's face in the pill, the notch and the dashboard (Settings → Look). */
  mascot: boolean
  /** The face's screen (Settings → Look). */
  faceFinish: 'phosphor' | 'amber' | 'classic'
  /** A personal agent beside Watson in the notch (its web app opens from its logo): none, or a `PartnerId`. */
  /** Older single choice; read once as `partnerAgents` (shared/partner.ts `chosenPartners`). */
  partnerAgent: 'none' | 'duet' | 'dots' | 'grok' | 'muse'
  /** The personal agents beside Watson in the notch, in order (up to 3). */
  partnerAgents?: import('./partner').PartnerId[]
  /** The agents list was made from the older two lists once (seedAgents). */
  agentsListed?: boolean
  /** How each agent looks in the notch: its logo, or a buddy the user dressed up (shared/buddy.ts), by agent id. */
  partnerLooks?: Record<string, import('./buddy').BuddyLook>
  /** The face's head colour and its hat (Today → tap the face → the pen). */
  faceShell: FaceShell
  faceHat: FaceHat
  /** Little extras on the face: a mustache, a bow, eyelashes, rosy cheeks. */
  faceExtras: FaceExtra[]
  /** The user's own Spotify client ID (Settings → Advanced), used instead of Watson's built-in one. '' = built-in. */
  spotifyClientId: string
  /** The connect-Spotify card was offered once (it isn't offered again). */
  spotifyOffered: boolean
  /** Capture routines Watson already offered to make (titles, lower case), so it asks once. */
  captureOffered?: string[]
  /** Fallback reasons already said once ('premium', 'not allowed', 'signed out'). */
  spotifyNoted?: string[]
  browserBundleId: string
  pinned: PinnedWidget[]
  /** A city that overrides the Mac's location for weather and local answers ('' = automatic). */
  homeCity: string
  units: 'C' | 'F'
  speechLocale: string
  /** A second language you speak ('' = none): both are listened for and the surer one wins. */
  speechLocale2: string
  voiceId: string
  speechRate: number
  /** "neural": the natural voice (Kokoro, runs on this Mac, downloaded once); "apple": the Mac's own voices. */
  voiceEngine: 'neural' | 'apple'
  /** Kokoro voice id ('' = the best one for voiceGender). */
  neuralVoice: string
  /** Natural voice speed, 1 = normal. */
  neuralSpeed: number
  echoCancellation: boolean
  followUpSeconds: number
  /** Live talk: seconds of quiet before the conversation ends (like hanging up). */
  liveIdleSeconds: number
  smartRouting: boolean
  /** Where Watson's own model calls go: 'key' = the Anthropic API with the user's key; 'plan' = the user's Claude plan through Claude Code. */
  modelSource: 'key' | 'plan'
  webSearch: boolean
  dailyBudgetUsd: number
  confirmHandoffs: boolean
  returnFocusAfterHandoff: boolean
  /** Hand-offs go through the AI's own command-line tool when it's installed (nothing opens on screen). */
  backgroundHandoffs?: boolean
  defaultAgent: string
  agents: AgentTarget[]
  pillShape: PillShape
  /** How strong Watson's light is around the island. */
  lightIntensity: 'subtle' | 'normal' | 'vivid'
  /** dark: solid black; glass: frosted and see-through with a lit edge (a notch stays black). */
  appearance: 'dark' | 'glass'
  /** The colour of buttons, selections and highlights. */
  accent: 'blue' | 'purple' | 'pink' | 'orange' | 'green' | 'graphite'
  /** Little moments on the pill: something copied, a screenshot saved, charging started. */
  feedbackCopy: boolean
  /** Remember what I copy (text only, secrets hidden, 24 h, this Mac only) so Watson can use it later. */
  clipboardHistory: boolean
  /** Read new notification banners (Accessibility) so Watson can list, summarize or act on them; shown on the pill. */
  watchNotifications: boolean
  /** Notifications popping up on the pill (Today's Notifications card): on = the simple rules in shared/notifyPolicy.ts. */
  alertMode: 'on' | 'off'
  /** Places muted by hand (`app:slack`, `site:chat.google.com`), and their names for the list. */
  alertMuted: string[]
  alertLabels: Record<string, string>
  /** How long the pointer rests on the pill before its shortcuts show. */
  hoverDelay: import('./gestures').HoverDelay
  /** What the user said they'd use Watson for in setup (which permissions it asked). */
  setupPurposes?: ('calendar' | 'apps' | 'screen' | 'local')[]
  feedbackScreenshots: boolean
  feedbackCharging: boolean
  /** Little surprises: a cheer when a focus session ends or today's reminders are done, a blush for a thank-you,
   *  streak cheers, seasonal hats, a yawn late at night. Local and one-shot. */
  delight: boolean
  /** Silence the Mac's own sound (music, a video) while the user dictates; it comes back after. */
  muteWhileDictating: boolean
  /** Bring the Watson window forward when something needs the user's OK. */
  openWindowOnConfirm: boolean
  /** null = top centre of the screen with the pointer. */
  pillPlace: PillPlace | null
  /** The first-run setup was finished or skipped (Settings → Set up again runs it again). */
  onboarded: boolean
  /** The setup step on screen, so a restart (e.g. for Screen Recording) carries on there. */
  setupAt?: string
  /** Watson's manner: a refined butler (default), friendly, straight to the point, or the user's own words. */
  personality: 'butler' | 'friendly' | 'direct' | 'custom'
  customPersonality: string
  /** How Watson addresses the user. */
  address: 'sir' | 'maam' | 'name' | 'none'
  userName: string
  /** "Hide Watson": at rest the island hides at the top of the screen; it comes down when needed. */
  hidden: boolean
  /** Dashboard Widgets tab, before it had a layout: tiles the user removed (keys like "weather:Lisbon"). Read once, to seed the layout. */
  hiddenTiles: string[]
  /** AI agents page: AIs whose desks you hid (src/shared/team.ts). */
  hiddenDesks?: string[]
  /** Skills that always go with an AI's hand-offs: skill id → agent ids ("*" = every AI). */
  skillLinks?: import('./skills').SkillLinks
  /** The dashboard's Watson widgets, in order (unset until first read: seeded from history or the defaults). */
  dashboardWidgets?: DashWidget[]
  /** The Today page: its views (Everything, School, Work, Personal), each with its own cards (src/shared/today.ts). */
  today?: import('./today').TodayPrefs
  /** Bumped when Watson itself changes `today` ("add the Tokyo weather"), so an open Today page takes it. */
  todayRev?: number
  /** Simple questions (homework, definitions, explanations) go to a free AI website that is turned on in AI apps. */
  freeAnswers: boolean
  /** Which free sites to try first (agent ids; see FREE_PROVIDERS). */
  freeProviders: string[]
  /** "Plan my week": work blocks go between these hours (nothing is planned after 21:00). */
  workdayStart: number
  workdayEnd: number
  /** Watson's Brain: learn about the user from conversations (a daily digest, profile.ts). */
  learnAboutMe: boolean
  /** Add a short "Context about me" paragraph to requests handed to the user's AI apps (never free sites). */
  shareContext: boolean
  /** The brain's short version goes into Claude Code's, Codex's and Gemini CLI's own memory files (with shareContext). */
  brainToAgents: boolean
  /** Hold this key to talk (off unless chosen; Fn needs Input Monitoring). */
  holdKey: import('./holdToTalk').HoldKey
  /** What holding the key does: talk to Watson, or type the words into the app you're in. */
  holdTarget: 'watson' | 'app'
  /** Dictation words: spellings, replacements and snippets (src/shared/wordbook.ts). */
  wordbook: import('./wordbook').Wordbook
}

/** A change made on the Brain page. */
export type BrainEdit =
  | { type: 'update'; id: string; text: string }
  | { type: 'remove'; id: string }
  | { type: 'add'; area: string; kind: import('./profile').ItemKind; text: string }
  | { type: 'renameArea'; id: string; name: string }
  | { type: 'mergeArea'; from: string; into: string }
  | { type: 'removeArea'; id: string }
  | { type: 'styleArea'; id: string; shape?: string; color?: string }
  | { type: 'dismissSuggestion'; id: string }

export type SecretName = 'anthropic' | 'xai' | 'spotify'

export type SecretStatus = Record<SecretName, boolean>

export type PermissionStatus = {
  microphone: string
  speech: string
  accessibility: boolean
  calendar?: string
  reminders?: string
  /** Only needed for screenshots ("look at my screen", "send a screenshot to Claude"). */
  screenRecording?: string
  /** Location Services, for weather and local answers. */
  location?: string
  /** Input Monitoring: needed for the Fn / Globe hold-to-talk key. */
  inputMonitoring?: boolean
}

/** Where Watson thinks the user is, for Settings ("Automatic · Provo, Utah"). */
export type LocationInfo = { label: string; source: 'device' | 'override' | 'timezone'; status: 'ready' | 'denied' | 'unavailable' | 'unknown' }

/** What can go in the dashboard's Watson section. */
export type DashKind = 'weather' | 'stock' | 'calendar' | 'reminders' | 'clock' | 'battery' | 'nowPlaying' | 'notes' | 'mail' | 'timers' | 'web'
/** Small 1×1, medium 2×1, large 2×2 grid cells. */
export type TileSize = 'small' | 'medium' | 'large'
/** One widget in the dashboard's Watson section (params as for buildWidget: location, symbol, cities…). */
export type DashWidget = { id: string; kind: DashKind; params: Record<string, string>; size: TileSize }
/** A layout entry with its live data (null: nothing to show yet, e.g. nothing playing). */
export type DashTile = { widget: DashWidget; block: Block | null }

export type VoiceInfo = { id: string; name: string; language: string; quality: string; gender?: string }

/** The natural voice's model: not downloaded, downloading (percent), ready, failed, or off (tests). */
export type NeuralStatus = { state: 'off' | 'missing' | 'downloading' | 'ready' | 'error'; progress?: number; error?: string }

export type RunningApp = { name: string; bundleId: string }

// ---------- The API the preload script exposes as window.watson ----------

export type WatsonAPI = {
  onState: (cb: (s: UIState) => void) => () => void
  getState: () => Promise<UIState>
  onLevel: (cb: (level: number) => void) => () => void
  /** The voice's shape while listening: seven bands, low to high, each 0-1 (the helper's FFT). */
  onBands: (cb: (bands: number[]) => void) => () => void
  /** How loud Watson's own voice is as it plays (0..1): the light and the orb pulse with it. */
  onSpeakLevel: (cb: (level: number) => void) => () => void
  /** The recording's loudness (0..1), for the pill's waves. */
  onRecordLevel: (cb: (level: number) => void) => () => void
  setInteractive: (interactive: boolean) => void
  focus: () => void
  toggleListen: () => void
  /** Start a live voice conversation (sends the draft first, if there is one). */
  talkLive: (draft?: string) => void
  /** The pill's right-click menu. */
  pillMenu: () => void
  /** Plays a YouTube video (by id) in the browser. */
  openVideo: (id: string) => void
  /** Picks where words are saved (index; -1 = don't save). */
  pickPlace: (id: string, index: number) => void
  /** Answer a question an AI asked: sent to that AI in the same conversation. */
  /** `newChat`: start a new conversation in that AI instead of answering in the current one. */
  replyToAgent: (agentId: string, text: string, newChat?: boolean, chatTitle?: string) => void
  /** An AI's chats as its app's sidebar lists them (read-only), or why they can't be read now. */
  agentChats: (agentId: string) => Promise<{ chats: { title: string; current?: boolean }[]; note?: string }>
  /** Brings the AI's Mac app (or its website) forward. */
  openAgent: (agentId: string) => void
  /** The AI's real website in its computer (AI agents page): which site, and the page over the computer's screen. */
  deskSite: (deskId: string) => Promise<{ kind: 'app' | 'web'; host: string; partner: string | null } | null>
  /** A live picture of a Mac app's window for its desk (`busy` = one is still coming). */
  deskFrame: (deskId: string) => Promise<{ image?: string; width?: number; height?: number; title?: string; busy?: boolean; error?: 'closed' | 'hidden' | 'permission' | 'other' }>
  deskLaunch: (deskId: string) => void
  deskShow: (deskId: string, rect: { x: number; y: number; width: number; height: number }) => void
  deskPlace: (rect: { x: number; y: number; width: number; height: number }) => void
  deskHide: () => void
  deskBack: () => void
  deskReload: () => void
  onDeskPage: (fn: (s: { desk: string; loading: boolean; failed?: boolean; canBack?: boolean; shown: boolean }) => void) => () => void
  onDeskEscape: (fn: () => void) => () => void
  /** The panel's ×: puts a waiting card away in the pill, else closes. */
  close: () => void
  /** Folds the panel into the pill; Watson keeps talking. */
  minimize: () => void
  /** Stops Watson's voice only: the panel stays. */
  stopTalking: () => void
  /** An AI's Connectors page (only the known ones open). */
  openConnect: (url: string) => void
  previewCharacter: (character: string) => void
  spotifyStatus: () => Promise<{ connected: boolean; ready: boolean; override: string }>
  spotifyConnect: () => Promise<{ error?: string }>
  spotifyOverride: (clientId: string) => Promise<{ error?: string }>
  spotifyDisconnect: () => Promise<void>
  /** Open reminders for a Today card (one list, or all) and the names of every list. */
  todayReminders: (list?: string) => Promise<{ items: { id: string; title: string; due?: number; list: string; color: string }[]; lists: string[]; note?: string }>
  /** The Mac's calendars (named as their events name them) and the linked ones (Google, Outlook… by iCal address). */
  /** A Mac app's own icon (Calendar, Outlook…) as a data URL, or undefined (not installed, tests). */
  appIcon: (name: AppMarkName) => Promise<string | undefined>
  /** Today's Notifications card: places seen (2 h) and the newest banners (memory only). */
  alerts: () => Promise<{ sources: { id: string; label: string; kind: string; count: number; last: number; muted: boolean }[]; recent: { key: string; source: string; label: string; from: string; text: string; at: number; shown: boolean; reminder?: { id: string; due: number } }[] }>
  alertIcon: (id: string) => Promise<string | null>
  openAlert: (key: string) => void
  /** The Notifications page's ×: off the list (a reminder's heads-up for good). */
  dismissAlert: (key: string) => void
  /** The pill's × on a notification note: it's gone (the next one from that app starts a new note, not "2 new"). */
  hideAlert: () => void
  /** A note put away with ×: everything it's about counts as seen (it never comes back by itself). */
  noteSeen: (ids: string[]) => void
  /** The ✓ on a reminder's heads-up: ticks the reminder off. */
  alertDone: (key: string) => Promise<{ ok: boolean; error?: string }>
  muteAlerts: (id: string, muted: boolean) => void
  todayCalendars: () => Promise<{ apple: { name: string; color: string }[]; feeds: CalendarFeedInfo[] }>
  /** Today's events from every calendar (the page filters them per view). */
  todayEvents: (days?: number) => Promise<{ events: CalEvent[]; note?: string }>
  updateEvent: (e: Pick<CalEvent, 'id' | 'occ'>, change: EventChange) => Promise<{ ok: boolean; event?: CalEvent; error?: string }>
  deleteEvent: (e: Pick<CalEvent, 'id' | 'occ'> & Partial<Pick<CalEvent, 'title' | 'start'>>, span?: 'this' | 'future') => Promise<{ ok: boolean; error?: string; declined?: boolean }>
  calendarList: () => Promise<{ name: string; color: string; editable: boolean; account: string }[]>
  notesRecent: () => Promise<{ id: string; title: string; folder: string; modified: number }[]>
  noteAppend: (id: string, text: string) => Promise<{ ok: boolean; data?: NotesData; error?: string }>
  noteSave: (id: string, text: string) => Promise<{ ok: boolean; data?: NotesData; error?: string }>
  noteShow: (id: string) => void
  /** One search across everything (Notes, Mail, Calendar, Reminders, files, recordings, saved, conversations). */
  searchEverything: (query: string) => Promise<import('./search').SearchData>
  /** Opens one result in its own app. */
  openSearchHit: (ref: string) => void
  /** Your AI team (AI agents → Team): every AI, whether Watson uses it and whether it shows on the page. */
  teamGet: () => Promise<import('./team').TeamRow[]>
  teamUse: (id: string, on: boolean) => Promise<import('./team').TeamRow[]>
  teamShow: (id: string, on: boolean) => Promise<import('./team').TeamRow[]>
  agentRoles: () => Promise<Record<string, import('./agentRole').AgentRole>>
  addEventAt: (title: string, start: number, end: number) => Promise<{ ok: boolean; event?: CalEvent; error?: string }>
  todayHints: () => Promise<{ school: boolean; work: boolean }>
  addCalendarFeed: (url: string, name?: string) => Promise<{ ok: boolean; feed?: CalendarFeedInfo; error?: string }>
  removeCalendarFeed: (id: string) => Promise<{ ok: boolean }>
  renameCalendarFeed: (id: string, name: string, color?: string) => Promise<{ ok: boolean }>
  todayPeople: (names: string[]) => Promise<{ name: string; found: boolean; full?: string; phone?: boolean; email?: boolean; photo?: string }[]>
  findPeople: (q: string) => Promise<{ name: string; detail: string }[]>
  autoPeople: (sort: 'top' | 'recent', fresh?: boolean) => Promise<{ access: 'ok' | 'denied' | 'none'; people: { id: string; name: string; photo?: string; line: string }[] }>
  openPerson: (who: { id?: string; name?: string }) => Promise<boolean>
  todayOpen: (which: 'google' | 'outlook' | 'icloud' | 'accounts' | 'fullDisk' | 'focus') => void
  /** Ticks a reminder off (by its title, as the helper finds it). */
  completeReminder: (title: string, id?: string) => Promise<{ ok: boolean; error?: string }>
  /** The last reminder due today was ticked off on Today: a little cheer (if surprises are on). */
  allDone: () => void
  /** Adds one reminder from a Today card. */
  /** `due`: local YYYY-MM-DD or YYYY-MM-DDTHH:mm. */
  addTodayReminder: (title: string, list?: string, due?: string) => Promise<{ ok: boolean; error?: string }>
  /** A new date for one open reminder (null = no date). */
  setReminderDue: (id: string, due: string | null) => Promise<{ ok: boolean; error?: string }>
  /** Reads the Mac's Focus again now. */
  refreshFocus: () => void
  /** Answer what an AI is waiting for (its card): `hash` is the version on screen (an older one is refused). */
  answerAgentAsk: (id: string, hash: string, answer: import('./agentAsk').AskAnswer | { type: 'file' } | { type: 'dismiss' }) => void
  /** Shows a waiting question's card in the panel (from the tray or the dashboard). */
  showAsk: (id: string) => void
  /** The Files library (dashboard Files tab). */
  files: FilesAPI
  /** The answer typed into an ask card (null: cancelled with Esc). */
  answerAsk: (id: string, value: string | null) => void
  /** Answer the "which chat?" card of a hand-off: an option's index, or -1 to send nothing. */
  pickChat: (jobId: string, index: number) => void
  /** Start recording a lecture (the room) or a call (what the Mac plays, and the mic). */
  startRecording: (kind: 'lecture' | 'call' | 'meeting', title?: string) => void
  /** Asks online or in person first (a suggestion's Record), then records. */
  askRecording: (title?: string, room?: 'lecture' | 'meeting') => void
  finishRecording: () => void
  summarizeRecording: (id: string, style: import('./recording').SummaryStyle, place: import('./recording').SavePlace, agentId: string) => void
  /** Opens the saved note (or file) for a recording. */
  openRecordingNotes: (id: string) => void
  /** The dashboard's Library: recordings, notes Watson wrote, websites you kept. */
  library: () => Promise<LibraryData>
  /** Skills: copy one into another app (asks first), remove one of Watson's own (asks first), open its file. */
  shareSkill: (id: string, to: 'claude-code' | 'codex') => void
  skillsList: () => Promise<SkillRow[]>
  skillBody: (id: string) => Promise<string>
  saveSkill: (s: { id?: string; name: string; description: string; body: string }) => Promise<{ id?: string; error?: string }>
  linkSkill: (id: string, agent: string, on: boolean) => Promise<SkillRow[]>
  useSkill: (id: string, agent: string, request: string) => Promise<{ ok?: boolean; error?: string }>
  draftSkill: (idea: string) => Promise<{ name?: string; description?: string; body?: string; error?: string }>
  onSkills: (cb: () => void) => () => void
  removeSkill: (id: string) => void
  openSkill: (id: string) => void
  /** Opens a Library entry: a recording's card, transcript or sound; a note; a file; a website. */
  openLibrary: (kind: 'recording' | 'note' | 'file' | 'link', id: string, what?: 'card' | 'transcript' | 'audio' | 'reveal') => void
  onLibrary: (cb: () => void) => () => void
  /** Opens the transcript, or plays the sound, in the Mac's own apps. */
  openRecordingFile: (id: string, which: 'transcript' | 'audio') => void
  pauseRecording: () => void
  /** Files dropped on the pill (their paths). */
  dropFiles: (paths: string[]) => void
  /** Bytes dropped with no file behind them (an image out of an app, a screenshot's thumbnail): saved, its path back. */
  dropData: (name: string, data: ArrayBuffer) => Promise<string | null>
  /** Take one dropped file off the draft. */
  removeDraftFile: (path: string) => void
  /** The shelf: keep dropped files, open or close it, drag a file out, take one off, empty it, ask about them. */
  shelfAdd: (paths: string[]) => void
  /** The drop catcher window: a file is over this point on screen (null = it left). */
  /** A drop landed on a Watson page (sent at once, before its files are read). */
  dropStarted: () => void
  dropCatchOver: (x: number | null) => void
  dropCatchDrop: (paths: string[], x: number) => void
  shelfOpen: (open: boolean) => void
  shelfDrag: (path: string) => void
  shelfRemove: (path: string) => void
  shelfClear: () => void
  /** The Mac's Open panel for the shelf; how many files were added. */
  shelfPick: (what?: string) => Promise<number>
  shelfAsk: () => void
  resumeRecording: () => void
  /** Opens System Settings where natural voices are downloaded. */
  openVoiceSettings: () => void
  /** about: what the user selected (a Library recording…), so "summarize it" knows. */
  ask: (text: string, about?: LibraryAbout | LibraryAbout[]) => void
  /** Deletes Library rows after an OK card (recordings to the Trash; notes and links only leave the list). */
  deleteLibrary: (picks: { kind: string; id: string }[]) => Promise<{ ok: boolean; failed?: number }>
  /** A typed question with files or pictures (dropped or pasted in the Conversation or the side panel). */
  askFiles: (text: string, paths: string[], about?: LibraryAbout | LibraryAbout[]) => void
  /** Yes / No on a capture routine's question ("Shift report today?") or Watson's offer to make one. */
  captureAnswer: (id: string, yes: boolean) => void
  /** Enter while the typing box's mic is on: stop and send everything. */
  dictateSend: () => void
  /** The vault (ID numbers, masked here; a value only for the user's own Show). */
  vault: {
    list: () => Promise<{ key: string; label: string; masked: string; source: string; at: number }[]>
    remove: (key: string) => void
    reveal: (key: string) => Promise<string | null>
    onChanged: (cb: () => void) => () => void
  }
  /** The screenshot saved in the last 3 minutes (a drag from its floating thumbnail carries no file yet). */
  lastScreenshot: () => Promise<string | null>
  cancel: () => void
  dismiss: () => void
  /** `hash`: the payload hash shown on the card (an OK for an older version is refused); `edited`: the card's text as approved. */
  answerConfirm: (id: string, accepted: boolean, hash?: string, edited?: string) => void
  /** The card's text was edited: it becomes the new payload, to be approved again. */
  editConfirm: (id: string, text: string) => void
  /** Modes: the starters and your own, which is on, and switching. */
  modes: () => Promise<{ modes: import('./modes').Mode[]; active: string | null }>
  onModes: (cb: () => void) => () => void
  startMode: (id: string) => void
  stopMode: () => void
  /** "Your own": a mode described in your words (kept on this Mac). */
  saveMode: (name: string, description: string) => Promise<{ ok: boolean; error?: string }>
  removeMode: (id: string) => void
  /** Saves a mode as a small JSON file (a save dialog); the text variant returns it. */
  exportMode: (id: string) => Promise<boolean>
  exportModeText: (id: string) => Promise<string | null>
  /** Adds a shared mode from a file (an open dialog) or from its text. */
  importMode: () => Promise<{ ok: boolean; name?: string; error?: string }>
  importModeText: (text: string) => Promise<{ ok: boolean; name?: string; error?: string }>
  stockRange: (symbol: string, range: StockRange) => void
  music: (app: MusicApp, action: 'playpause' | 'next' | 'previous') => void
  setCapture: (mode: InputMode) => void
  dictate: (currentText: string) => void
  /** Stop listening and keep the words so far, to finish by typing. */
  takeOver: (currentText: string) => void
  /** Keeps the draft's edited text in the main process (and on disk) as you type. */
  draftText: (text: string) => void
  /** Brings a put-away draft back. */
  openDraft: () => void
  setMuted: (muted: boolean) => void
  /** The watch light's Stop: the agent driving the Mac (one id, or all). */
  stopWatch: (id?: string) => void
  removeAutomation: (id: string) => void
  /** A new scheduled automation from the dashboard's form (checked in the main process). */
  addAutomation: (a: { action: AutomationAction; value?: string; time: string; repeat: AutomationRepeat; days?: number[]; label?: string }) => Promise<{ ok: boolean; error?: string }>
  setAutomationEnabled: (id: string, enabled: boolean) => void
  /** Routines: save one from the editor (new when its id is unknown), delete, or run it now. */
  saveRoutine: (r: Routine) => void
  removeRoutine: (id: string) => void
  runRoutine: (id: string) => void
  /** The Mac health card's picks (fix ids): Watson asks once, then does exactly those. */
  fixHealth: (ids: string[]) => void
  /** Puts the files of a desktop tidy back where they were. */
  undoTidy: (id: string) => void
  /** The week plan card: add the picked blocks (after one confirmation), or take back the ones just added. */
  addWeekPlan: (planId: string, ids: string[]) => void
  undoWeekPlan: (planId: string) => void
  submitDraft: (text: string, target: string) => void
  cancelDraft: () => void
  pin: (block: Block) => void
  onWidget: (cb: (msg: { id: string; block: Block | null }) => void) => () => void
  widgetReady: (id: string) => void
  widgetSize: (id: string, width: number, height: number) => void
  closeWidget: (id: string) => void
  openSettings: () => void
  openExternal: (url: string) => void
  getSettings: () => Promise<Settings>
  setSettings: (patch: Partial<Settings>) => Promise<Settings>
  secretStatus: () => Promise<SecretStatus>
  /** Claude Code for the plan: installed, and signed in to Claude. */
  planStatus: () => Promise<{ installed: boolean; signedIn: boolean }>
  /** API spend and calls per day (and Claude plan runs), oldest first. */
  usageDays: (n: number) => Promise<{ date: string; usd: number; calls: number; planRuns?: number }[]>
  /** Opens Claude's sign-in page (Claude Code's own flow). */
  planSignIn: () => Promise<boolean>
  setSecret: (name: SecretName, value: string) => Promise<SecretStatus>
  voices: () => Promise<VoiceInfo[]>
  runningApps: () => Promise<RunningApp[]>
  permissions: () => Promise<PermissionStatus | null>
  requestPermissions: () => Promise<PermissionStatus | null>
  openPrivacyPane: (pane: 'Microphone' | 'SpeechRecognition' | 'Accessibility' | 'Automation' | 'Calendars' | 'Reminders' | 'ScreenCapture' | 'LocationServices' | 'InputMonitoring') => void
  /** Where Watson thinks the user is (no coordinates). */
  location: () => Promise<LocationInfo>
  /** Bundle ids of the known assistants' Mac apps that are installed (null if that couldn't be checked). */
  installedAssistants: () => Promise<string[] | null>
  /** The dashboard's Watson widgets with live data (cached at each kind's refresh rate). */
  dashboard: () => Promise<DashTile[]>
  /** Saves a new layout (order, sizes, parameters) and returns it with live data. */
  setDashboard: (layout: DashWidget[]) => Promise<DashTile[]>
  /** Live data for a gallery preview (null: no such place / symbol, or nothing to show). */
  dashPreview: (kind: DashKind, params: Record<string, string>) => Promise<Block | null>
  /** A website's own icon as a data URL (fetched once per site), or null. */
  siteIcon: (url: string) => Promise<string | null>
  /** Opens the app a Watson tile comes from (Weather, Calendar, Stocks, …). */
  openKind: (kind: DashKind) => void
  /** The layout changed elsewhere (Watson added or removed a widget). */
  onDashboard: (cb: () => void) => () => void
  /** Pins a widget kind with its parameters as a floating window. */
  pinWidget: (kind: DashKind, params: Record<string, string>) => void
  /** Fresh data for one widget now (a website widget's picture is taken again). */
  refreshWidget: (id: string) => Promise<Block | null>
  /** Adds a website widget ({ url, preset, name }) and opens the site to sign in and pick the area. */
  addWebClip: (params: Record<string, string>, size: TileSize) => Promise<DashTile[]>
  /** Opens a website widget's site in Watson's browser window (`select`: start picking the area). */
  openWebClip: (id: string, select?: boolean) => void
  /** The browser window's bar. */
  webClipInfo: () => Promise<{ id: string; name: string; host: string; area: string; hasArea: boolean; canBack: boolean; phase: 'loading' | 'signin' | 'checking' | 'added' | 'blocked' | null; headline: string } | null>
  onWebClip: (cb: () => void) => () => void
  /** Drag over the page to pick the area; false if cancelled. */
  webClipSelect: () => Promise<boolean>
  webClipWhole: () => void
  webClipBack: () => void
  webClipReload: () => void
  webClipDone: () => void
  testVoice: (voiceId?: string, gender?: string) => void
  neuralStatus: () => Promise<NeuralStatus>
  onNeuralStatus: (cb: (s: NeuralStatus) => void) => () => void
  /** Downloads the natural voice (or retries after an error). */
  downloadNeural: () => void
  installedApps: () => Promise<{ name: string; bundleId: string }[]>
  /** Opens the dashboard (on a tab, if given). */
  openWindow: (tab?: HomeFocus['tab']) => void
  /** Watson's panel on the side (a window of its own), and back into the notch. */
  /** `from`: where on screen the chat starts (the dashboard's Conversation lifts off into the side window). */
  companionOpen: (from?: { x: number; y: number; width: number; height: number }) => void
  companionBack: () => void
  /** Watson's chat hanging from the notch (a click on the face); again = closes it. */
  watsonPanel: () => void
  /** The personal agent's panel: open/close, its bar's buttons, and moving text between it and Watson. */
  /** Opens (or closes) that agent's panel; no id = the first one. */
  /** `web`: its web chat even when it has a Mac app (signing in there, or the chat of a live call). */
  partnerToggle: (id?: string, web?: boolean) => void
  /** Opens that agent's chat (never closes it). */
  partnerOpen: (id: string) => void
  /** An agent's newest post opens whole in the notch (its chat if Watson has none). */
  showAgentPost: (id: string, text?: string, asked?: string) => void
  /** A live voice call with a personal agent: start (its id), end, mute/unmute. */
  agentCall: (what: 'start' | 'end' | 'mute' | 'switch' | 'screen' | 'press', id?: string) => void
  /** The notch's live button: a call with the chosen agent, else Watson's live talk. */
  liveButton: () => void
  /** The call's sound, ~12 times a second: your voice and the agent's (0–1, already eased). */
  onAgentCallLevel: (cb: (l: { you: number; agent: number }) => void) => () => void
  /** Typed in the box with an agent picked: sent to that agent (its answer comes back to the notch). */
  draftToAgent: (id: string, text: string) => void
  /** The box's mic with an agent picked: the notch listens for that agent. */
  listenForAgent: (id: string) => void
  /** The agent was picked in the typing box: its page loads hidden and Watson checks for its voice mode. */
  warmAgent: (id: string) => void
  /** Your agents, in order (added, removed or reordered anywhere in the app). */
  setAgents: (list: string[]) => Promise<void>
  /** An AI's computer in a window of its own (its desk's click). */
  openComputer: (desk: string) => void
  /** A desk in the AI agents room: the real thing comes forward (the app where your session runs, the agent's own page, the
   *  AI's Mac app or website). */
  openDesk: (desk: string) => void
  /** One of your coding sessions (its id, or several joined by '-'): the app where it runs comes forward. */
  openCoding: (id: string) => void
  /** A few top headlines for Today's News widget. */
  homeNews: () => Promise<{ title: string; url: string; source: string; at: number }[]>
  /** The dashboard page's height (the window follows it). */
  homeHeight: (h: number) => void
  /** Puts the dashboard away with its fold (the page's own window.close() skipped it: the window just vanished). */
  closeHome: () => void
  /** The island's shape now (pill, compact, panel…), for main. */
  islandMode: (mode: string) => void
  /** The island's "add an agent" picker (open/close), and adding or taking away one agent there. */
  agentPicker: (open: boolean) => void
  callPick: (what: 'choose' | 'call' | 'move' | 'close', id?: string | number) => void
  pickAgent: (id: string) => void
  /** Talking to a personal agent in the notch: open / fold / dismiss / reply (voice) / send (typed) / full (its app). */
  agentTalk: (what: 'open' | 'fold' | 'dismiss' | 'reply' | 'send' | 'full' | 'press', arg?: string, hash?: string) => void
  partnerAction: (what: 'reload' | 'back' | 'browser' | 'close') => void
  /** Puts text (or Watson's last answer when empty) into the agent's message box; never sends it. */
  handToPartner: (text: string, id?: string) => Promise<boolean>
  /** The text selected in the agent's page goes into Watson's box. */
  askWatsonAboutSelection: () => void
  onPartnerPage: (cb: (p: { loading: boolean; canBack?: boolean; failed?: boolean }) => void) => () => void
  onPartnerMotion: (cb: (phase: 'grow' | 'leave' | 'typed') => void) => () => void
  /** Text handed from the agent's page into Watson's box. */
  onCompanionDraft: (cb: (text: string) => void) => () => void
  /** How the side window is moving: lifted off the dashboard, grown out of the notch, or leaving into it. */
  onCompanionMotion: (cb: (phase: 'lift' | 'grow' | 'leave') => void) => () => void
  /** Forget the short conversation memory ("New conversation"). */
  /** Answer the setup card's step: the chosen option values and any typed text. */
  answerSetup: (stepId: string, values: string[], text?: string) => void
  /** Run the first-run setup again. */
  startSetup: () => void
  /** Esc pressed while Watson was busy and another app was in front (a global Esc). */
  onEscape: (cb: () => void) => () => void
  /** Hide Watson (true) or show it again. */
  setHidden: (hidden: boolean) => void
  getHistory: () => Promise<HistoryData>
  onHistory: (cb: (h: HistoryData) => void) => () => void
  clearHistory: () => void
  pillDrag: (phase: 'start' | 'end') => void
  setPillShape: (shape: PillShape) => void
  /** The dashboard's shape: grow out of the pill, fold back into it, and whether it hangs under it. */
  /** The dashboard is drawn as the pill and ready to grow: the window may be shown. */
  homeEmerging: () => void
  /** The dashboard drew a frame after being shown (main then makes it visible). */
  homePainted: () => void
  /** Builds the dashboard hidden ahead of a click (the pointer rests on the pill). */
  prewarmHome: () => void
  onHomeShape: (cb: (e: { kind: 'emerge' } | { kind: 'fold'; to?: number } | { kind: 'tabWidth'; w: number } | { kind: 'attached'; on: boolean; neck: number; mode: 'tab' | 'notch' }) => void) => () => void
  resetPillPlace: () => void
  setArranging: (on: boolean) => void
  cancelTimer: (id: string) => void
  stopRinging: () => void
  /** Live pictures of the desktop widgets for the dashboard (local only, no API calls). */
  macWidgets: () => Promise<MacWidgets>
  /** Ask Watson what one desktop widget shows (only that widget's picture is sent). Resolves to the question asked. */
  askMacWidget: (id: number) => Promise<string>
  /** Pin a desktop widget's live mirror as a floating window. */
  pinMacWidget: (id: number) => void
  /** The dashboard tab main wants shown (once), and later requests while it's open. */
  homeFocus: () => Promise<HomeFocus | null>
  /** "Make it a skill" from an agent's computer window: the dashboard opens Skills with that request as its idea. */
  skillFrom: (idea: string, agent?: string) => void
  onHomeFocus: (cb: (f: HomeFocus) => void) => () => void
  /** Puts text on the clipboard (code blocks, the side sheet's Copy). */
  copyText: (text: string) => void
  /** Connections: MCP server and client, updates, Mail drafts (shared/connect.ts). */
  connect: import('./connect').ConnectAPI
  /** The dashboard's Connections (src/main/connections.ts). */
  connections: {
    view: () => Promise<import('./connections').ConnectionsView>
    add: (p: { preset?: string; name?: string; address?: string; token?: string; folder?: string }) => Promise<import('./connections').ConnectionsView>
    remove: (id: string) => Promise<import('./connections').ConnectionsView>
    enable: (id: string, on: boolean) => Promise<import('./connections').ConnectionsView>
    check: (id: string) => Promise<import('./connections').ConnectionsView>
    signIn: (id: string) => Promise<import('./connections').ConnectionsView>
    setKey: (id: string, key: string) => Promise<import('./connections').ConnectionsView>
    importFrom: (app: string, names: string[]) => Promise<import('./connections').ConnectionsView>
    link: (agentId: string, service: string, account?: string) => Promise<import('./connections').ConnectionsView>
    unlink: (agentId: string, service: string) => Promise<import('./connections').ConnectionsView>
    open: (url: string) => void
    pickFolder: () => Promise<string | null>
  }
  answerElicit: (id: string, action: 'accept' | 'decline', values: Record<string, string | boolean>) => void
  refreshCodingLimits: () => Promise<CodingView>
  /** The front app's menu commands matching the words (the composer's "/"). */
  menuSearch: (q: string) => Promise<{ app: string; items: import('./menus').MenuEntry[] }>
  menuRun: (path: string[]) => void
  clearClips: () => Promise<void>
  /** The window was hidden (false) or shown again (true). */
  onWindowVisible: (cb: (visible: boolean) => void) => () => void
  /** Watson's Brain (the Brain tab): what Watson knows about the user, kept on this Mac. */
  brain: () => Promise<import('./profile').BrainView>
  onBrain: (cb: () => void) => () => void
  brainEdit: (edit: BrainEdit) => Promise<import('./profile').BrainView>
  /** Runs a digest now; says what changed and what it cost. */
  brainDigest: () => Promise<{ ok: boolean; changed: number; usd: number; message: string }>
  brainForgetAll: () => Promise<import('./profile').BrainView>
  /** Opens ~/Watson Brain (the notes) in Finder. */
  brainOpenFolder: () => void
  /** Notes and AI tools brought up to date now (after a switch changed). */
  brainShareNow: () => Promise<import('./profile').BrainView>
  /** Opens the side sheet on one answer (or the last one). */
  openSheet: (id?: string) => void
  getSheet: () => Promise<SheetState>
  onSheet: (cb: (s: SheetState) => void) => () => void
  closeSheet: () => void
  /** Shows the previous (-1) or next (1) answer in the side sheet. */
  sheetNav: (delta: number) => void
  /** The pointer is over the sheet's body or tab (so it takes clicks there and nowhere else). */
  sheetInteractive: (on: boolean) => void
  /** Dragging the sheet by its header: main follows the pointer between start and end. */
  sheetDrag: (phase: 'start' | 'end') => void
  /** Puts the sheet back on the right edge (double-click on its header). */
  sheetDock: () => void
  /** The menu bar popover (#tray). */
  trayInfo: () => Promise<import('./tray').TrayInfo>
  onTrayInfo: (cb: (i: import('./tray').TrayInfo) => void) => () => void
  trayAction: (action: import('./tray').TrayAction) => void
  trayAsk: (text: string) => void
  traySize: (height: number) => void
  /** Opens the popover without clicking the icon (tests). */
  openTray: () => void
  /** The toolbox: open/close (no argument = toggle), what you copied, copy one back, stop a hand-off, a quick timer. */
  /** The last song's cover as a data URL (null when there is none). */
  albumArt: () => Promise<string | null>
  toolbox: {
    open: (open?: boolean) => void
    clips: () => Promise<{ on: boolean; clips: import('./toolbox').ToolboxClip[] }>
    /** Every event of one month (month 0–11). */
    month: (year: number, month: number) => Promise<{ events: CalEvent[]; note?: string }>
    copyClip: (id: string) => Promise<boolean>
    stopJob: (jobId: string) => void
    startTimer: (minutes: number) => void
  }
  /** The teleprompter: its script and speed, a new speed, open (the last script) or close. */
  prompter: {
    get: () => Promise<{ text: string; title: string; speed: number } | null>
    setSpeed: (speed: number) => void
    open: () => void
    close: () => void
    /** The last script (empty when there's none), for the toolbox's Prompter tab. */
    last: () => Promise<{ text: string; title: string; speed: number }>
    /** Opens the teleprompter with this script (empty = the last one). */
    start: (text: string, title?: string) => void
  }
}

export type CategoryEdit = { type: 'add'; name: string } | { type: 'rename'; from: string; to: string } | { type: 'remove'; name: string }

export type FilesAPI = {
  list: () => Promise<import('./files').FilesView>
  onChange: (cb: () => void) => () => void
  /** Adds files by path (drag and drop); `category` '' = suggested from the name. */
  add: (paths: string[], category?: string) => Promise<import('./files').FilesView>
  /** Opens the file picker, then adds what was picked. */
  pick: (category?: string) => Promise<import('./files').FilesView>
  /** A dropped file's path (Electron's webUtils). */
  pathFor: (file: File) => string
  /** Takes it out of the library; the file itself is never touched. */
  remove: (id: string) => Promise<import('./files').FilesView>
  setCategory: (id: string, category: string) => Promise<import('./files').FilesView>
  categories: (edit: CategoryEdit) => Promise<import('./files').FilesView>
  /** A moved file: `path` accepts where it was found, else the picker opens. */
  relink: (id: string, path?: string) => Promise<import('./files').FilesView>
  open: (id: string) => void
  reveal: (id: string) => void
  /** A small preview (data URL), or null for an icon. */
  thumb: (id: string) => Promise<string | null>
  /** Hands the file to one of your AIs (a confirmation shows it first). */
  sendTo: (id: string, agentId: string, note: string) => void
}

// ---------- Routines, Mac health, desktop tidy ----------

export type NewsTopic = 'top' | 'world' | 'us' | 'business' | 'tech' | 'science' | 'sports'

/** Information steps make the brief; action steps do something on the Mac. */
export type RoutineStepKind =
  | 'greeting'
  | 'weather'
  | 'calendar'
  | 'reminders'
  | 'news'
  | 'stocks'
  | 'sports'
  | 'quote'
  | 'mail'
  | 'dark_mode'
  | 'light_mode'
  | 'volume'
  | 'mute'
  | 'sleep_display'
  | 'open_app'
  | 'quit_app'
  | 'say'

export type RoutineStep = {
  id: string
  kind: RoutineStepKind
  enabled: boolean
  /** Volume level, app name or the words to say. */
  value?: string
  /** News: topics and source ids (see NEWS_SOURCES), how many headlines, and whether one small AI call sums them up aloud. */
  topics?: NewsTopic[]
  sources?: string[]
  count?: number
  summarize?: boolean
  /** Stocks: symbols. */
  symbols?: string[]
  /** Sports: league id (nfl, nba…) and a team name. */
  league?: string
  team?: string
}

export type Routine = {
  id: string
  name: string
  /** Said or typed on their own, these run the routine on this Mac (no API call). */
  phrases: string[]
  steps: RoutineStep[]
  /** Optional: runs and speaks on its own (off by default). */
  schedule: { enabled: boolean; time: string; repeat: AutomationRepeat }
  nextAt?: number
  lastRunAt?: number
  createdAt: number
}

export type BriefLine = { title: string; detail?: string; meta?: string; url?: string; tone?: 'up' | 'down' | 'warn' }
export type BriefSection = { kind: RoutineStepKind; title: string; text?: string; lines?: BriefLine[]; error?: string }
export type BriefData = { routine: string; greeting: string; date: string; sections: BriefSection[]; at: number }

export type HealthFinding = { id: string; icon: 'cpu' | 'memory' | 'disk' | 'uptime' | 'trash' | 'cache' | 'login'; title: string; detail: string; level: 'ok' | 'warn' | 'bad' }
export type HealthFix = { id: string; kind: 'quit_app' | 'quit_idle' | 'memory_saver' | 'open_storage' | 'empty_trash' | 'clear_caches' | 'restart'; title: string; detail: string; recommended: boolean; app?: string; apps?: string[] }
export type HealthData = { id: string; findings: HealthFinding[]; fixes: HealthFix[]; at: number; done?: string[]; busy?: boolean }

export type TidyGroup = { folder: string; count: number; names: string[] }
export type TidyData = { id: string; state: 'preview' | 'done' | 'undone' | 'cancelled'; groups: TidyGroup[]; total: number; left: number; summary?: string }

/** "Plan my week": existing events (grey) and proposed blocks (picked by the user, then added to the "Watson" calendar). */
export type WeekBlock = { id: string; title: string; start: number; end: number; why?: string }
export type WeekData = {
  id: string
  state: 'proposed' | 'added' | 'undone'
  days: { date: string; label: string; events: { title: string; start: number; end: number; allDay?: boolean; color?: string }[]; blocks: WeekBlock[] }[]
  /** Ids of the blocks that were added. */
  added?: string[]
  calendar?: string
  note?: string
}

/** Before recording: what to record. `detected` = a call app that's open ("Zoom"). */
/**
 * Before recording: online (the Mac's sound + the mic: you and the others apart) or in person (the room).
 * `title` = the event it's for; `online` = Watson's guess (a call app open, or the event has a video link);
 * `room` = what an in-person one is (a class or a meeting).
 */
export type RecordAskData = { detected?: string; title?: string; online?: boolean; room?: 'lecture' | 'meeting' }

export type AccessoryKind = 'airpods' | 'airpods-pro' | 'airpods-max' | 'beats' | 'headphones'

/** A recording going on now. */
export type RecordingState = {
  id: string
  kind: import('./recording').RecordKind
  title: string
  startedAt: number
  words: number
  /** downloading = macOS is fetching the on-device speech model (first time only). */
  state: 'starting' | 'downloading' | 'recording' | 'paused' | 'stopping'
  /** Time spent paused so far, and since when it's paused now (the clock leaves both out). */
  pausedMs?: number
  pausedAt?: number | null
}

/** The card after a recording: pick a summary and a place, then hand the transcript to an AI. */
export type RecordingCardData = {
  id: string
  kind: import('./recording').RecordKind
  title: string
  startedAt: number
  endedAt: number
  words: number
  /** The first lines of the transcript, to see it heard right. */
  preview: string
  agents: { id: string; name: string }[]
  step: 'choose' | 'sending' | 'saved' | 'failed'
  style?: import('./recording').SummaryStyle
  place?: import('./recording').SavePlace
  agent?: string
  /** Brought back after Watson stopped without finishing it. */
  recovered?: boolean
  /** The sound and the transcript are on this Mac. */
  hasAudio?: boolean
  /** Where the notes went ("Apple Notes", a file path), once saved. */
  savedTo?: string
  error?: string
}

/** A file kept on the pill's shelf (a reference, never a copy), with a small picture for its tile. */
export type ShelfItem = import('./files').AttachedFile & { at: number; thumb?: string }

/** Something Watson made or kept for you, listed in the dashboard's Library. */
export type Creation = {
  id: string
  kind: 'note' | 'file' | 'link'
  title: string
  at: number
  /** A note in Apple Notes. */
  noteId?: string
  /** A Markdown file. */
  path?: string
  /** A website. */
  url?: string
  /** Made from a recording (its notes). */
  recordingId?: string
  /** Who wrote it ("Claude"). */
  by?: string
}

/** A finished recording, as the Library lists it. */
export type LibraryRecording = {
  id: string
  kind: import('./recording').RecordKind
  title: string
  startedAt: number
  ms: number
  words: number
  hasAudio: boolean
  recovered?: boolean
}

/** A skill in the Library: which apps have it, and whether Watson made it (only those can be removed). */
export type LibrarySkill = { id: string; name: string; description: string; sources: import('./skills').SkillSource[]; builtIn?: boolean; own: boolean }
export type SkillRow = LibrarySkill & { topic: import('./skills').SkillTopic; size: number; agents: string[] }

export type LibraryData = { recordings: LibraryRecording[]; items: Creation[]; skills: LibrarySkill[] }

/**
 * A live voice call with a personal agent, through its own website's voice mode running hidden inside Watson (your own
 * sign-in; the site's page is never shown). The notch shows the agent's logo or buddy moving with the call's sound.
 */
export interface AgentCall {
  /** It runs in the agent's own Mac app (Claude Duet), which can use this Mac. */
  app?: boolean
  /** Its newest words, the links in them, and its question with its own buttons (the app's call only). */
  said?: string
  links?: string[]
  ask?: { question: string; details?: import('./duetApp').AskDetails; proof: string; buttons: string[]; hash: string }
  id: string
  name: string
  mark: string
  tint: string
  look?: import('./buddy').BuddyLook
  /** 'ended' = the agent hung up: shown as "Call ended" for a moment, then the notch rests. */
  step: 'connecting' | 'live' | 'failed' | 'ended'
  muted?: boolean
  /** When it went live (the call's clock). */
  since?: number
  why?: string
  /** The screen button: a picture of your window going into the agent's chat, then sent or not (`showWhy`). */
  showing?: 'sending' | 'sent' | 'failed'
  showWhy?: string
  at: number
}

export interface AgentTalk {
  id: string
  name: string
  mark: string
  tint: string
  step: 'listening' | 'sending' | 'working' | 'answered' | 'failed' | 'asking'
  /**
   * It waits on you (step 'asking'): a permission with its own buttons (pressed in its page, only while the same question
   * still shows: `hash`), a pick among options, a yes/no, or a question to answer in words.
   */
  ask?: { kind: import('./agentAsk').AskKind; question: string; summary?: string; guessed?: boolean; context?: string; message?: string; buttons?: string[]; options?: string[]; command?: string; /** What an approval grants, in full, and the card's own words (checked again before a press). */ details?: import('./duetApp').AskDetails; proof?: string; hash: string }
  /** What you said (or typed) to it. */
  asked: string
  /** It needs you to sign in (the notch shows a Sign in button). */
  signin?: boolean
  /** Files that went with it (names only, shown as chips). */
  attached?: string[]
  reply?: string
  /** Pictures of the charts in its answer (PNG data URLs by their "[[chart N]]" line); shown in the notch only, never kept. */
  charts?: Record<number, string>
  /** Why it didn't go (plain words). */
  why?: string
  /** The answer is open in the notch for reading. */
  open?: boolean
  at: number
}
