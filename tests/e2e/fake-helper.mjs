// A stand-in for helper/WatsonHelper.swift that speaks the same JSON-lines
// protocol, so the real Electron app can be tested on any OS.
//
// It simulates: speech recognition (driven by POST /say on the control port),
// the voice (speak → speak.start / speak.idle), barge-in, other apps (a Claude
// Mac app and a browser running Grok that answer after a delay), Calendar,
// Reminders, Notes, Contacts, Mail, Shortcuts, Spotify and the battery.
import http from 'node:http'
import readline from 'node:readline'
import fs from 'node:fs'
import { pickPlay } from '../../src/shared/spotify.ts'

/** A voice-like shape for the listening bars: strong lows and mids, falling off above. */
const fakeBands = () => Array.from({ length: 7 }, (_, i) => Math.round(Math.max(0, 0.75 - i * 0.07 + Math.sin(Date.now() / 140 + i) * 0.12) * 100) / 100)

const PORT = Number(process.env.FAKE_HELPER_PORT || 47811)
const BROWSER = 'com.apple.Safari'
const USER_APP = 'com.apple.TextEdit'

const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')
const reply = (id, data, ok = true, error) => id && out({ ev: 'result', id, ok, ...(data !== undefined ? { data } : {}), ...(error ? { error } : {}) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let agentWindows = []
/** A stand-in for Claude Duet's Mac app (POST /duet patches it and returns it). */
const duet = { running: false, box: 'Message Claude Duet', draft: '', typing: false, call: false, muted: false, ask: null, chat: [{ mine: false, text: 'Morning!' }], answer: 'Added “Milk” to your Groceries list.', at: null, log: [] }
let agentFront = undefined
let stubbornAgent = false
const log = { agentStops: [], agentWatch: [], noteOpens: [], noteWatch: [], windowSets: [], menuRuns: [], groupSends: [], formReads: [], formFills: [], formSubmits: [], presses: [], fileDialogs: [], keyWatches: [], edits: [], listens: [], calendarGets: [], calendarRemoves: [], calendarUpdates: [], calendarDeletes: [], quits: [], privacyOpens: [], copies: [], spoken: [], sent: [], inserted: [], exec: [], calendarAdds: [], reminderAdds: [], reminderDone: [], shortcutRuns: [], commands: [], chatReads: [], screenReads: [], captures: [], widgetCaptures: [], widgetImages: [], permAsks: [], locationGets: [], failedSends: [], audio: [], audioData: [], lateAudio: [], notesMade: [], notesShown: [], recordings: [] }
let recording = null
/** What the drag in progress carries (POST /drag {files}). */
let dragFiles = []
let spotifyTrack = null
// The Play buttons on the Spotify app's search page (POST /spotifyResults); null = one titled like the search.
let spotifyResults = null
// Messages' database for the People card: off = no Full Disk Access.
let messagesReadable = true
let listening = false
/** Listening for "Hey Watson" (on-device in the real helper). */
let waking = false
let session = 0
let speakQueue = []
let speaking = false
/** The sentence being spoken now (POST /echo plays it back into the mic, as a plain mic would hear it). */
let speakingNow = null
/** Echo cancellation on the mic (POST /echo-cancel turns it off: the plain-mic fallback). */
let echoOn = true
let speakGen = 0
let speechScale = 1
/** How slowly the simulated AIs answer (1 = about 2.4 s); POST /slow sets it, /reset restores it. */
let answerScale = 1
/** The words heard so far in this listen: like the real helper, listen.stop finishes with them. */
let lastPartial = ''
/** What the user's text field holds (typing into an app: ax.edit), by app. */
const fields = {}
/** POST /calendar { lose: true }: an add reports success but the event isn't really saved. */
let calendarLoses = false
/** POST /sleep { on: true }: the Mac is asleep or just waking, so reading windows fails. */
let asleep = false
let eventSeq = 100 // event ids are never reused (removals shrink the list)

// ---------------- Simulated apps ----------------

const apps = {
  'com.anthropic.claudefordesktop': { windows: [{ title: 'Claude', lines: ['Claude', 'Yesterday', 'Help me plan the launch', 'Sure, here is a plan.'], busy: false }] },
  [BROWSER]: { windows: [{ title: 'Inbox – Mail', lines: ['Inbox', 'Sam: lunch?'], busy: false }] },
}

// ---------------- Chats in the Claude app's sidebar (made-up titles) ----------------

const CLAUDE = 'com.anthropic.claudefordesktop'
const form = {
  fields: [
    { kind: 'text', label: 'Full name', value: '' },
    { kind: 'text', label: 'Email', value: '' },
    { kind: 'text', label: 'Phone', value: '' },
    { kind: 'secure', label: 'Password', value: '' },
    { kind: 'text', label: 'Card number', value: '' },
    { kind: 'checkbox', label: 'I agree to the terms', value: false },
    { kind: 'popup', label: 'Department', value: 'Choose…', options: ['Choose…', 'Design', 'Engineering'] },
  ],
}
const claudeChats = { current: 'Help me plan the launch', list: ['Help me plan the launch', 'Quarterly budget review', 'Recipe ideas for Sunday'] }
const norm = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
/** A new chat gets a title from its first message, like the real app does. */
const autoTitle = (text) => text.split(/\s+/).slice(0, 5).join(' ').replace(/[.?!,:]+$/, '')

// ---------------- What the user's screen shows (for look and screenshots) ----------------

/** POST /front {browser}: Safari in front, on a Google Calendar week signed in to a work account (made up). */
let browserFront = false
const GCAL = { title: 'Google Calendar - Week of November 30, 2026', url: 'https://calendar.google.com/calendar/u/0/r/week', lines: ['Google Calendar', 'Today', 'Week', 'Mon 30', 'Tue 1', 'Team sync, 9am', 'Google Account: Dana Smith (dana@acme.com)'] }
const screens = {
  [USER_APP]: [{ title: 'Meeting notes.txt', url: '', lines: ['Meeting notes', 'Ship Watson on Friday, December 4', 'Owner: Dana. Press kit by Thursday.', 'Open question: pricing for the Pro plan', 'Follow up with Sam about the invoice'] }],
  [BROWSER]: [
    { title: 'Robinhood – Investing', url: 'https://robinhood.com/', lines: ['Investing', '$12,480.55', '+$256.10 (2.10%) Today', 'Stocks', 'AAPL', '12 shares', '$2,940.00', '+1.2%', 'TSLA', '5 shares', '$1,760.00', '-0.8%', 'Buy', 'Sell'] },
    { title: 'Inbox – Mail', url: 'https://mail.example.com/', lines: ['Inbox', 'Sam: lunch?'] },
    // A long class page (made up): ~90 assignments, far more text than one screen, so only a whole-page read gets them all.
    { title: 'Learning Suite – All assignments', url: 'https://learningsuite.example.edu/student/assignments', lines: learningSuite() },
  ],
}

function learningSuite() {
  const courses = ['HIST 201', 'REL A 121', 'WRTG 150']
  const kinds = ['Key Terms Quiz', 'Reading Report', 'Primary Source Analysis', 'Discussion Post', 'Weekly Reflection', 'Problem Set']
  const out = ['All assignments', 'Fall semester · sorted by due date']
  for (let i = 0; i < 90; i++) {
    const d = new Date(2026, 11, 2 + Math.floor(i / 6))
    const when = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
    out.push(`${kinds[i % kinds.length]} ${Math.floor(i / kinds.length) + 1} (${courses[i % courses.length]}) · Due ${when}, 11:59 PM · 10 points · Not submitted`)
  }
  out.push('Final Exam (REL A 121) · Due Thu, Dec 17, 11:59 PM · Testing Center · 100 points')
  return out
}
/** Desktop widgets (Notification Center windows), as the real helper lists them. */
const DESKTOP_WIDGETS = JSON.parse(fs.readFileSync(new URL('../fixtures/desktop-widgets.json', import.meta.url), 'utf8'))
/** Each widget's own picture (made-up content, PNG with the clear margin the real windows have). */
const WIDGET_PNGS = Object.fromEntries(DESKTOP_WIDGETS.map((w) => [w.id, fs.readFileSync(new URL(`../fixtures/widgets/${w.id}.png`, import.meta.url)).toString('base64')]))
/** Screen Recording (POST /screen turns it off for a test). */
let screenAllowed = true
/** Switched on in System Settings, but (like macOS) only reported after Watson restarts. */
let screenAfterRestart = false
/** Calendars and Reminders start unanswered, so first-run setup has a permission to ask for. */
let calendarAsked = false
/** Location Services: unanswered until setup asks; POST /location turns it on or off (a denied Mac). */
let location = 'unknown'
let noField = false
/** false: "Allow" on the location prompt doesn't stick (seen on a real Mac): it stays unanswered. */
let locationSticks = true
/** Where the Mac is (made up: Provo, Utah). */
const LOCATION = JSON.parse(fs.readFileSync(new URL('../fixtures/location-provo.json', import.meta.url), 'utf8'))
/** The Mac apps installed here: of the assistants only Claude (the others open their websites); and Spotify. */
const INSTALLED = [CLAUDE, 'com.spotify.client']
const permissionState = () => ({ microphone: 'granted', speech: 'granted', accessibility: true, calendar: calendarAsked ? 'granted' : 'notDetermined', reminders: calendarAsked ? 'granted' : 'notDetermined', screenRecording: screenAllowed ? 'granted' : 'unknown', location })
/** A 1×1 JPEG standing in for a window capture. */
const TINY_JPEG = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='

const REPLIES = {
  notes: [
    '## Supply and demand',
    '- **Demand** slopes down: higher price, less bought',
    '- Supply slopes up',
    '## Due',
    '- Problem set 4, Friday',
  ],
  grok: [
    'People on X are mostly excited about the new iPhone camera.',
    'The top posts praise low-light photos and the titanium frame.',
    'The main complaints are the price and battery life on the Pro Max.',
  ],
  claude: [
    'Done. I updated the hero section in `src/pages/Home.tsx`:',
    '```tsx',
    '<h1>Know your cycle.</h1>',
    '<Button>Start free</Button>',
    '```',
    'I opened pull request #142 for you to review.',
  ],
  agentq: [
    'Happy to build it. Which kind do you want?',
    '1. A reusable marketing skill for campaign plans',
    '2. A Claude Code subagent for a coding project',
    '3. A voice agent that talks to customers',
    '4. A scheduled weekly marketing task',
    'Pick one or several.',
  ],
  chose: ['Great, I will set up the subagent and the weekly task now.'],
  // Job applications with a resume (made-up roles and companies).
  jobs: ['I read your resume and found three openings that fit.', 'Which one should I apply to first?', '1. Product Designer — Northwind Health, remote', '2. UX Designer — Contoso Labs, Austin', '3. Design Intern — Fabrikam, Provo'],
  email: ['Here is the draft to Sarah:', 'Subject: Launch moved to Friday', 'Hi Sarah, quick update: the launch is now on Friday, December 4. Thanks!', 'I saved it as a draft in Gmail. Say the word and I will send it.'],
}

// ---------------- Free AI websites (ChatGPT, Gemini…) for simple questions ----------------

/** Spotlight results for mdfind (POST /spotlight sets them; /reset clears). */
let spotlight = []
/** The message box doesn't take pasted files (POST /attach { fail: true }). */
let attachFails = false
/** The Claude app has no Claude Duet (POST /duet { missing: true }): a hand-off to it types nothing. */
let duetMissing = false

/**
 * "I choose: 2. UX Designer": Claude starts applying and stops at its browser permission prompt (its
 * own Allow once / Always allow / Deny buttons) until one is pressed.
 */
function simulateApproval(win) {
  setTimeout(() => {
    win.busy = true
    win.lines.push("I'll open the posting and fill in the application.", 'Allow Claude to use Chrome from Claude in Chrome?', 'Claude wants to fill in the form on careers.example.com')
    win.buttons = ['Stop response', 'Allow once', 'Always allow', 'Deny']
  }, 900 * answerScale)
}

/** "Upload my portfolio": Claude opens its own Open dialog and waits for a file. */
function simulateUpload(win) {
  setTimeout(() => {
    win.busy = true
    win.lines.push('I opened the upload dialog for your portfolio.')
    win.dialog = { kind: 'file', title: 'Choose your portfolio' }
  }, 900 * answerScale)
}

/** Sites that show their free-limit wall instead of answering (POST /free sets them; /reset clears). */
let limitedSites = []
/** What each app's Copy button would put on the clipboard: the newest answer's Markdown. */
const copyText = {}
const FREE_HOSTS = ['chatgpt.com', 'gemini.google.com', 'perplexity.ai', 'copilot.microsoft.com']

/** A worked math answer with LaTeX and a chart block, as the site's Copy button gives it (made up). */
const MATH_MD = [
  'To solve $x^2 - 5x + 6 = 0$, factor the quadratic.',
  '',
  '**Step 1: Factor.** Find two numbers that multiply to $6$ and add to $-5$: they are $-2$ and $-3$.',
  '',
  '$$x^2 - 5x + 6 = (x - 2)(x - 3) = 0$$',
  '',
  '**Step 2: Solve each factor.**',
  '',
  '1. $x - 2 = 0 \\Rightarrow x = 2$',
  '2. $x - 3 = 0 \\Rightarrow x = 3$',
  '',
  '**Step 3: Check** with the quadratic formula:',
  '',
  '\\[ x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a} = \\frac{5 \\pm \\sqrt{1}}{2} \\]',
  '',
  '| $x$ | $x^2 - 5x + 6$ |',
  '|---|---|',
  '| 2 | 0 |',
  '| 3 | 0 |',
  '',
  '```chart',
  '{"type":"line","labels":["0","1","2","2.5","3","4","5"],"series":[{"name":"y = x² − 5x + 6","values":[6,2,0,-0.25,0,2,6]}]}',
  '```',
  '',
  'So the solutions are $x = 2$ and $x = 3$.',
].join('\n')
/** What the same answer looks like as window text: the math loses its formatting. */
const MATH_AX = ['To solve x2−5x+6=0, factor the quadratic.', 'Step 1: Factor. Find two numbers that multiply to 6 and add to −5: they are −2 and −3.', 'x2−5x+6=(x−2)(x−3)=0', 'Step 2: Solve each factor.', 'x−2=0⇒x=2', 'x−3=0⇒x=3', 'Step 3: Check with the quadratic formula:', 'x=−b±b2−4ac2a=5±12', 'So the solutions are x=2 and x=3.']
const DEFINE_MD = '**Ubiquitous** means present, appearing, or found everywhere.'

function freeAnswer(text) {
  if (/ubiquitous/i.test(text)) return { md: DEFINE_MD, ax: ['Ubiquitous means present, appearing, or found everywhere.'] }
  if (/solve|x\^2|=/i.test(text)) return { md: MATH_MD, ax: MATH_AX }
  return { md: 'Serendipity is a happy accident: finding something good without looking for it.', ax: ['Serendipity is a happy accident: finding something good without looking for it.'] }
}

function simulateFree(target, text, url) {
  const host = new URL(url).hostname.replace(/^www\./, '')
  const app = (apps[target] ??= { windows: [] })
  const win = { title: host, lines: [host.split('.')[0].toUpperCase(), 'New chat', ...text.split('\n').filter(Boolean)], busy: false }
  app.windows.unshift(win)
  delete copyText[target]
  const limited = limitedSites.some((h) => host.endsWith(h))
  const { md, ax } = limited ? { md: '', ax: ["You've reached your free message limit. Try again in 3 hours, or upgrade to Plus to keep chatting."] } : freeAnswer(text)
  setTimeout(() => {
    win.busy = !limited
    win.lines.push(ax[0])
  }, 500 * answerScale)
  setTimeout(() => {
    win.lines.push(...ax.slice(1))
  }, 900 * answerScale)
  setTimeout(() => {
    win.busy = false
    if (!limited) {
      win.lines.push('Copy', 'Retry')
      copyText[target] = md
    }
  }, 1300 * answerScale)
}

function simulateAnswer(target, text, url) {
  if (url && FREE_HOSTS.some((h) => new URL(url).hostname.endsWith(h))) return simulateFree(target, text, url)
  const app = (apps[target] ??= { windows: [] })
  const agent = url?.includes('grok') ? 'grok' : /attached file is the transcript/i.test(text) ? 'notes' : /marketing agent/i.test(text) ? 'agentq' : /^I choose: \d\. (UX Designer|Product Designer|Design Intern)/.test(text) ? 'apply' : /^I choose/.test(text) ? 'chose' : /apply (for|to)/i.test(text) ? 'jobs' : /email|sarah/i.test(text) ? 'email' : 'claude'
  let win
  if (url) {
    win = { title: new URL(url).hostname, lines: [new URL(url).hostname.replace(/\..*/, '').toUpperCase(), 'New chat'], busy: false }
    app.windows.unshift(win)
  } else {
    win = app.windows[0]
  }
  win.lines.push(text)
  if (agent === 'apply') return simulateApproval(win)
  // An agent mode that researches: a plan first, quiet (no Stop button) while it browses, then the result.
  if (/black friday deals/i.test(text)) {
    setTimeout(() => {
      win.busy = true
      win.lines.push("Okay, I'll search for Black Friday deals on both glasses and get back to you.")
    }, 600 * answerScale)
    setTimeout(() => (win.busy = false), 1200 * answerScale)
    setTimeout(() => {
      win.busy = true
      win.lines.push('Meta Ray-Ban (Gen 2): $239 at Best Buy, 20% off until Dec 2.', 'Even Realities G2: $599, no Black Friday deal this year.', 'I added a price chart below.')
    }, 9000 * answerScale)
    setTimeout(() => {
      win.busy = false
      win.lines.push('Copy', 'Retry')
    }, 9800 * answerScale)
    return
  }
  // Its Google Calendar connector is signed in to another account: nothing changed.
  if (/^Using your Google Calendar connector/.test(text)) {
    setTimeout(() => {
      win.busy = true
      win.lines.push('NOT CONNECTED. My Google Calendar connector is signed in as dana.smith@gmail.com, so I didn’t change anything.')
    }, 900 * answerScale)
    setTimeout(() => {
      win.busy = false
      win.lines.push('Copy', 'Retry')
    }, 1800 * answerScale)
    return
  }
  if (/upload my portfolio/i.test(text)) return simulateUpload(win)
  const lines = REPLIES[agent]
  // Its Copy button gives the Markdown as written (headings and all).
  if (agent === 'notes') copyText[target] = lines.join('\n')
  setTimeout(() => {
    win.busy = true
    win.lines.push(lines[0])
  }, 900 * answerScale)
  setTimeout(() => {
    win.lines.push(...lines.slice(1))
  }, 1700 * answerScale)
  setTimeout(() => {
    win.busy = false
    win.lines.push('Copy', 'Retry')
  }, 2400 * answerScale)
}

// ---------------- Calendar / Reminders / Notes data ----------------

function at(dayOffset, h, m = 0) {
  const d = new Date()
  d.setDate(d.getDate() + dayOffset)
  d.setHours(h, m, 0, 0)
  return d.getTime() / 1000
}
const rawEvents = [
  { title: 'Team standup', start: at(0, 9, 30), end: at(0, 9, 45), allDay: false, calendar: 'Work', color: '#0A84FF' },
  { title: 'Design review', start: at(0, 11, 30), end: at(0, 12, 30), allDay: false, calendar: 'Work', color: '#0A84FF', location: 'Studio' },
  { title: 'Lunch with Ana', start: at(0, 13, 0), end: at(0, 14, 0), allDay: false, calendar: 'Personal', color: '#30D158' },
  { title: 'Gym', start: at(0, 18, 30), end: at(0, 19, 30), allDay: false, calendar: 'Personal', color: '#FF9F0A' },
  { title: 'Mom’s birthday', start: at(1, 0), end: at(2, 0), allDay: true, calendar: 'Family', color: '#FF375F' },
  { title: 'Investor call', start: at(1, 10, 0), end: at(1, 11, 0), allDay: false, calendar: 'Work', color: '#0A84FF' },
  // Two days out, so Today's Schedule card always has something to open whatever the time of day.
  { title: 'Dinner with Sam', start: at(2, 18, 30), end: at(2, 20, 0), allDay: false, calendar: 'Personal', color: '#30D158' },
]
// An event happening now or soon would turn the resting pill into an "up next" pill and make the pill
// tests depend on the time of day; such an event moves to an hour from now (keeping its length).
const nowSec = Date.now() / 1000
// Each has an id and its day (like EventKit's eventIdentifier + occurrence); Family is a read-only (subscribed) calendar.
const events = rawEvents
  .map((e) => (!e.allDay && e.start < nowSec + 40 * 60 && e.end > nowSec - 60 ? { ...e, start: nowSec + 3600, end: nowSec + 3600 + (e.end - e.start) } : e))
  .map((e, i) => ({ ...e, id: `fx${i + 1}`, occ: e.start, editable: e.calendar !== 'Family', recurring: false }))
const calendarList = [
  { name: 'Work', color: '#0A84FF', editable: true, account: 'iCloud' },
  { name: 'Personal', color: '#30D158', editable: true, account: 'iCloud' },
  { name: 'Home', color: '#BF5AF2', editable: true, account: 'iCloud' },
  { name: 'Family', color: '#FF375F', editable: false, account: 'Subscribed' },
]
let reminderSeq = 100
const reminders = [
  { id: 'r1', title: 'Renew passport', list: 'Personal', color: '#FF9F0A', priority: 1, due: at(-1, 17) },
  { id: 'r2', title: 'Send invoice to Acme', list: 'Work', color: '#0A84FF', priority: 0, due: at(0, 16) },
  { id: 'r3', title: 'Buy oat milk', list: 'Groceries', color: '#30D158', priority: 0 },
  // Overdue whatever the time of day, and never checked off by a scenario (the daily brief shows it).
  { id: 'r4', title: 'Return library books', list: 'Personal', color: '#FF9F0A', priority: 0, due: at(-2, 12) },
]

const FS = '\u001f'
const RS = '\u001e'
const iso = (daysAgo, h) => {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  d.setHours(h, 12, 0, 0)
  return d.toISOString().replace(/\.\d+Z$/, 'Z')
}
const notes = [
  ['n1', 'Launch checklist', iso(0, 9), 'Notes', 'Launch checklist\nFinal QA on Thursday, press kit, App Store screenshots'],
  ['n2', 'Grocery list', iso(1, 18), 'Notes', 'Grocery list\nOat milk, eggs, spinach, coffee beans'],
  ['n3', 'Ideas for Watson', iso(3, 22), 'Projects', 'Ideas for Watson\nPin widgets on the second screen; morning briefing'],
]

// Contacts: id, name, organization, phones (label US value GS …), emails, birthday (ISO), address.
const GS = '\u001d'
const US = '\u001c'
const people = [
  ['p1', 'Ana Lima', 'Studio Norte', [['_$!<Mobile>!$_', '+1 (415) 555-0134'], ['_$!<Work>!$_', '+1 415 555 0199']], [['_$!<Work>!$_', 'ana@studionorte.com']], '1991-04-12T00:00:00', '12 Rua Augusta\nLisbon\nPortugal'],
  ['p2', 'Anabel Costa', '', [['iPhone', '+351 912 345 678']], [['_$!<Home>!$_', 'anabel@example.com']], '1604-09-03T00:00:00', ''],
  ['p3', 'Sam Okafor', 'Acme', [['_$!<Mobile>!$_', '+1 212 555 0110']], [], '', ''],
]
// Mail: message id, sender, subject, date received, mailbox, account, read, text.
const mails = [
  ['m1@studionorte.com', 'Ana Lima <ana@studionorte.com>', 'Lunch moved to 1:30', iso(0, 10), 'INBOX', 'iCloud', 'false', 'Hi! Can we push lunch to 1:30? The studio review is running long. I booked the table by the window.'],
  ['m2@acme.com', 'Sam Okafor <sam@acme.com>', 'Invoice #2041', iso(0, 8), 'INBOX', 'Work', 'false', 'Attached is the invoice for November. Payment terms are the usual 30 days.'],
  ['m3@news.example.com', '"Product Weekly" <hello@news.example.com>', 'Five launches worth a look', iso(1, 7), 'INBOX', 'iCloud', 'false', 'This week: a voice assistant that lives in your menu bar, and more.'],
  ['m4@studionorte.com', 'Ana Lima <ana@studionorte.com>', 'Re: Press kit', iso(3, 16), 'INBOX', 'iCloud', 'true', 'Looks great, sending it to the printer tomorrow.'],
]
const shortcutNames = ['Morning', 'Log Water', 'Text Mom I’m on my way', 'Focus: Deep Work']

function execFake(cmd, args) {
  const script = args.join(' ')
  log.exec.push({ cmd, script: script.slice(0, 400) })
  // Spotlight: the results the test set, matching the name asked for.
  if (cmd === '/usr/bin/mdfind') {
    const q = (args[args.indexOf('-name') + 1] ?? args[args.length - 1] ?? '').toLowerCase()
    return spotlight.filter((p) => !args.includes('-name') || p.toLowerCase().split('/').pop().includes(q.split(' ')[0])).join('\n')
  }
  // The Mac check-up reads these (fixture outputs); a graceful quit takes the app out of ps.
  const tune = (n) => fs.readFileSync(new URL(`../fixtures/tuneup/${n}`, import.meta.url), 'utf8')
  if (cmd === '/bin/ps') return tune('ps.txt').split('\n').filter((l) => !log.quits.some((q) => l.includes(`/${q}.app/`))).join('\n')
  if (cmd === '/usr/bin/vm_stat') return tune('vm_stat.txt')
  if (cmd === '/usr/bin/memory_pressure') return tune('memory_pressure.txt')
  if (cmd === '/bin/df') return tune('df.txt')
  if (cmd === '/usr/sbin/sysctl') return args.includes('hw.memsize') ? String(8 * 1024 ** 3) : `{ sec = ${Math.floor(Date.now() / 1000) - 12 * 86400}, usec = 0 } Mon Nov 16 09:00:00 2026`
  // People: counts per conversation from chat.db (never words), and every contact's phones/addresses.
  if (cmd === '/usr/bin/sqlite3') {
    if (!messagesReadable) throw new Error('Error: unable to open database "chat.db": authorization denied')
    const at = (h) => (Date.now() - h * 3600_000 - 978307200000) * 1e6
    return [['+14155550134', 30, at(30), 12], ['ana@studionorte.com', 10, at(48), 5], ['+12125550110', 20, at(1), 9], ['72000', 80, at(2), 0]].map((r) => r.join('\t')).join('\n')
  }
  if (script.includes('-- watson:handles')) return people.map((p) => [p[0], p[1], p[3].map((x) => x[1]).join(GS), p[4].map((x) => x[1]).join(GS)].join('\u001f')).join('\u001e')
  if (script.includes('every login item')) return 'Dropbox, Spotify, Docker'
  if (script.includes('watson:cgwindows')) return 'Google Chrome\t3\nFinder\t1\n'
  if (script.includes('-- watson:appwindows')) return 'Google Chrome\t3\nSlack\t0\nTextEdit\t0\nFinder\t1\n'
  const quit = /tell application "([^"]+)" to quit/.exec(script)
  if (quit) {
    log.quits.push(quit[1])
    return ''
  }
  // Messages' named group chats, and a send to one of them.
  if (script.includes('-- watson:chats')) return 'iMessage;+;chat1\tAcme Company Team\t9\niMessage;+;chat2\tFamily 🏡\t5\niMessage;+;chat4\tSoccer Moms\t7\n'
  if (script.includes('-- watson:sendchat')) {
    const m = /send "((?:[^"\\]|\\.)*)" to chat id "([^"]+)"/.exec(script)
    log.groupSends.push({ chat: m?.[2], text: m?.[1] })
    return ''
  }
  // The user's own Contacts card: their wife; and files sent with Messages.
  if (script.includes('-- watson:related')) return ['_$!<Spouse>!$_', 'Ana Lima'].join(FS) + RS + ['_$!<Mother>!$_', 'Maria Lima'].join(FS) + RS
  if (script.includes('-- watson:sendfiles')) {
    const files = [...script.matchAll(/POSIX file "([^"]+)"/g)].map((m) => m[1])
    const to = /to participant "([^"]+)"/.exec(script)?.[1]
    const words = /send "((?:[^"\\]|\\.)*)" to participant/.exec(script)?.[1]
    log.fileSends = [...(log.fileSends ?? []), { to, files, text: words }]
    return ''
  }
  if (script.includes('get volume settings')) return '60,false'
  if (cmd.endsWith('pmset')) return "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=4653155)\t76%; discharging; 4:21 remaining present: true"
  if (script.includes('application "Notes"')) {
    if (script.includes('make new note')) {
      const title = /<h1>(.*?)<\/h1>/.exec(script)?.[1] ?? 'New note'
      const nid = `n${notes.length + 1}`
      notes.unshift([nid, title, new Date().toISOString().replace(/\.\d+Z$/, 'Z'), 'Notes', title])
      log.notesMade.push(script.slice(script.indexOf('<div>'), script.indexOf('<div>') + 600))
      return script.includes('get id of') ? `x-coredata://notes/${nid}` : ''
    }
    if (script.includes('show note id')) {
      log.notesShown.push(/show note id "([^"]*)"/.exec(script)?.[1] ?? '')
      return ''
    }
    // Notes whose title has the words; one note by id; lines added; does it exist.
    if (script.includes('-- watson:candidates')) {
      const q = (/name contains "([^"]*)"/.exec(script)?.[1] ?? '').toLowerCase()
      return notes.filter((n) => n[1].toLowerCase().includes(q)).map((n) => [n[0], n[1], n[2]].join(FS)).join(RS) + RS
    }
    const byId = /note id "([^"]*)"/.exec(script)?.[1]
    const note = byId ? notes.find((n) => n[0] === byId || byId.endsWith(`/${n[0]}`)) : undefined
    if (script.includes('-- watson:exists')) return note ? 'true' : 'false'
    if (script.includes('-- watson:readid')) return note ? [note[1], note[2], note[4]].join(FS) : ''
    // A note for its widget (the HTML too: n2 is plain, n1 has a checklist); your edit written back.
    const htmlOf = (n) => (n[0] === 'n1' ? `<div><h1>${n[1]}</h1></div><ul class="checklist"><li>QA</li></ul>` : `<div><h1>${n[1]}</h1></div>${n[4].split('\n').slice(1).map((l) => `<div>${l || '<br>'}</div>`).join('')}`)
    if (script.includes('-- watson:widgetnote')) return note ? [note[1], note[2], note[4], htmlOf(note)].join(FS) : ''
    if (script.includes('-- watson:notehtml')) return note ? htmlOf(note) : ''
    if (script.includes('-- watson:setbody')) {
      const html = /to "((?:[^"\\]|\\.)*)"\s*\n\s*end tell/.exec(script)?.[1] ?? ''
      const lines = [...html.matchAll(/<div>(?:<h1>)?(.*?)(?:<\/h1>)?<\/div>/g)].map((m) => m[1].replace('<br>', ''))
      if (note && lines.length) {
        note[1] = lines[0]
        note[4] = lines.join('\n')
        note[2] = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
      }
      log.notesSaved = [...(log.notesSaved ?? []), { id: byId, lines }]
      return ''
    }
    if (script.includes('-- watson:append')) {
      const added = [...script.matchAll(/<div>(.*?)<\/div>/g)].map((m) => m[1].replace('<br>', ''))
      if (note) {
        note[4] += `\n${added.join('\n')}`
        note[2] = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
      }
      log.notesAppended = [...(log.notesAppended ?? []), { id: byId, added }]
      return ''
    }
    if (script.includes('set ids to id of notes')) return notes.map((n) => [n[0], n[2]].join(FS)).join(RS) + RS
    if (script.includes('plaintext of x) & fs') || script.includes('return (name of x) & fs')) {
      const n = notes[0]
      return [n[1], n[2], n[4]].join(FS)
    }
    return notes.map((n) => [n[0], n[1], n[2], n[3], n[4].slice(0, 160)].join(FS)).join(RS) + RS
  }
  if (script.includes('application "Contacts"')) {
    const q = (/people whose name contains "([^"]*)"/.exec(script)?.[1] ?? '').toLowerCase()
    return people
      .filter((p) => p[1].toLowerCase().includes(q))
      .map(([pid, name, org, phones, emails, bd, addr]) => [pid, name, org, phones.map((x) => x.join(US) + GS).join(''), emails.map((x) => x.join(US) + GS).join(''), bd, addr].join(FS))
      .join(RS) + RS
  }
  if (script.includes('application "Mail"')) {
    const q = (/subject contains "([^"]*)"/.exec(script)?.[1] ?? '').toLowerCase()
    const unread = mails.filter((m) => m[6] === 'false')
    const shown = q ? mails.filter((m) => m[2].toLowerCase().includes(q) || m[1].toLowerCase().includes(q)) : unread
    return String(unread.length) + RS + shown.map((m) => m.join(FS)).join(RS) + RS
  }
  if (cmd.endsWith('/shortcuts')) {
    if (args[0] === 'list') return shortcutNames.join('\n')
    if (args[0] === 'run') {
      log.shortcutRuns.push(args[1])
      return args[1] === 'Morning' ? 'Good morning! 4 events today; first up is standup at 9:30.' : ''
    }
    return ''
  }
  if (script.includes('application "Spotify"') || script.includes('application "Music"')) {
    // Spotify plays "Outro" until a search starts something (spotify.searchPlay), so a new song can be told apart.
    if (script.includes('player state is stopped') && script.includes('application "Spotify"')) return `${spotifyTrack ?? 'Outro'}|M83|Hurry Up, We’re Dreaming||243000|87.2|playing`
    if (script.includes('player state is stopped')) return 'Midnight City|M83|Hurry Up, We’re Dreaming||243.0|87.2|playing' // Music gives seconds (Spotify milliseconds)
    return ''
  }
  return ''
}

// ---------------- Speech ----------------

function pumpSpeech() {
  if (speaking || !speakQueue.length) return
  // Natural voice: a sentence waits for its audio (speak.audio.data) before it "plays".
  if (speakQueue[0].neural && !speakQueue[0].ready) return
  speaking = true
  const gen = speakGen
  const item = speakQueue.shift()
  speakingNow = item
  out({ ev: 'speak.start', id: item.id })
  // POST /slow-speech makes sentences last longer (time to talk over them in a test).
  setTimeout(() => {
    if (gen !== speakGen) return
    speaking = false
    speakingNow = null
    if (speakQueue.length) pumpSpeech()
    else out({ ev: 'speak.idle' })
  }, Math.min(1200 * speechScale, (120 + item.text.length * 6) * speechScale))
}

function stopSpeech() {
  const was = speaking || speakQueue.length > 0
  speakGen++
  speaking = false
  speakingNow = null
  speakQueue = []
  if (was) out({ ev: 'speak.idle', stopped: true })
}

/** Like the real helper: words heard while Watson talks are flagged, and the app decides whether
 *  they're the user talking over it (then it sends speak.stop) or Watson's own voice. */
async function say(text, { voice = true } = {}) {
  if (!listening) return false
  const sid = session
  const words = text.split(/\s+/)
  for (let i = 1; i <= words.length; i++) {
    if (sid !== session || !listening) return true
    out({ ev: 'level', value: 0.4 + Math.random() * 0.4, bands: fakeBands() })
    const over = speaking || speakQueue.length > 0
    out({ ev: 'partial', text: words.slice(0, i).join(' '), session: sid, ...(over ? { speaking: true, voice, echo: echoOn } : {}) })
    lastPartial = words.slice(0, i).join(' ')
    await sleep(35)
  }
  await sleep(150)
  if (sid !== session || !listening) return true
  listening = false
  lastPartial = ''
  out({ ev: 'final', text, session: sid })
  return true
}

async function saySegments(segments) {
  if (!listening) return false
  const sid = session
  for (const seg of segments) {
    const words = seg.split(/\s+/)
    for (let i = 1; i <= words.length; i++) {
      if (sid !== session || !listening) return true
      out({ ev: 'level', value: 0.5, bands: fakeBands() })
      out({ ev: 'partial', text: words.slice(0, i).join(' '), session: sid })
      lastPartial = words.slice(0, i).join(' ')
      await sleep(35)
    }
    await sleep(120)
  }
  await sleep(150)
  if (sid !== session || !listening) return true
  listening = false
  lastPartial = ''
  out({ ev: 'final', text: segments[segments.length - 1], session: sid })
  return true
}

// ---------------- Command loop ----------------

async function handle(msg) {
  const { id, cmd } = msg
  log.commands.push(cmd)
  switch (cmd) {
    case 'configure':
      log.vocabulary = msg.vocabulary ?? []
      return reply(id)
    case 'wake.start':
      if (!listening) waking = true
      return reply(id)
    case 'wake.stop':
      waking = false
      return reply(id)
    case 'listen.start':
      session++
      waking = false
      listening = true
      lastPartial = ''
      log.listens.push({ silence: msg.silence, punctuation: msg.punctuation !== false })
      out({ ev: 'listening', session })
      return reply(id, { session, echo: echoOn })
    case 'listen.stop':
      // Like the real helper: stopping with words heard finishes with them.
      if (listening && lastPartial) out({ ev: 'final', text: lastPartial, session })
      listening = false
      lastPartial = ''
      session++
      return reply(id)
    case 'listen.silence':
      log.listens.push({ silence: msg.silence, changed: true })
      return reply(id)
    case 'listen.cancel':
      listening = false
      lastPartial = ''
      session++
      return reply(id)
    case 'wake.music':
    case 'front.guard':
      return reply(id)
    case 'agents.watch':
      log.agentWatch.push((msg.apps ?? []).length)
      return reply(id)
    case 'agents.windows':
      return reply(id, { windows: agentWindows })
    case 'duet.read': {
      const n = duet.chat.length
      const line = (m, i) => (m.mine ? { mine: true, d: `You: ${m.text}, ${i + 1} of ${n}`, v: '2:31 PM' } : { mine: false, d: `Claude, 2:31 PM, ${i + 1} of ${n}`, v: m.text })
      return reply(id, { running: duet.running, box: duet.running ? duet.box : '', empty: !duet.draft, typing: duet.typing, front: false, call: duet.call, muted: duet.muted, items: duet.chat.map(line).slice(-16), ask: duet.ask })
    }
    case 'duet.open':
      duet.running = true
      duet.log.push('open')
      return reply(id)
    case 'duet.send':
      duet.log.push(`send:${msg.text}`)
      duet.chat.push({ mine: true, text: msg.text })
      duet.typing = true
      setTimeout(() => { duet.chat.push({ mine: false, text: duet.answer }); duet.typing = false }, 1500)
      return reply(id, { sent: true })
    case 'duet.call':
      duet.log.push(`call:${msg.on}`)
      setTimeout(() => { duet.call = Boolean(msg.on); duet.muted = false }, msg.on ? 2500 : 0)
      return reply(id, { pressed: true })
    case 'duet.mute':
      duet.muted = Boolean(msg.on)
      return reply(id, { pressed: true })
    case 'duet.press': {
      const ok = duet.ask?.headline === msg.headline && duet.ask.buttons.includes(msg.label) && duet.ask.lines.join('\n') === msg.proof
      if (ok) { duet.log.push(`press:${msg.label}`); duet.ask = null }
      return reply(id, { pressed: ok })
    }
    case 'app.hang':
      duet.log.push(`hang:${msg.front !== false}`)
      duet.at = { x: msg.x, y: msg.y, w: msg.w, h: msg.h }
      return reply(id, { at: duet.at, before: { x: 170, y: 46, w: 1100, h: 760 } })
    case 'app.place':
      return reply(id, { visible: Boolean(duet.at), front: Boolean(duet.at), ...(duet.at ? { at: duet.at } : {}) })
    case 'app.tuck':
      duet.log.push(`tuck:${msg.back?.w ?? 0}`)
      duet.at = null
      return reply(id)
    case 'agents.stop':
      // Like the real app: its Stop button takes the overlay away.
      log.agentStops.push(msg.bundleId)
      reply(id, { how: 'button', label: 'Stop' })
      if (!stubbornAgent) {
        agentWindows = agentWindows.filter((w) => w.bundleId !== msg.bundleId)
        setTimeout(() => out({ ev: 'agentWindows', list: agentWindows, front: agentFront }), 300)
      }
      return
    case 'mic.hold':
      log.micHold = [...(log.micHold ?? []), Boolean(msg.on)]
      return reply(id)
    case 'keys.watch':
    case 'keys.unwatch':
      log.keyWatches.push(cmd === 'keys.watch' ? msg.key : 'off')
      return reply(id)
    case 'ax.wake':
      return reply(id)
    case 'ax.edit': {
      // POST /noField: the focus can't take text (a web page, a list): nothing is typed.
      if (noField && !msg.deleteCount) return reply(id, { field: false })
      const f = fields[msg.bundleId] ?? ''
      const chars = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(f)].map((x) => x.segment)
      fields[msg.bundleId] = chars.slice(0, Math.max(0, chars.length - (msg.deleteCount ?? 0))).join('') + (msg.text ?? '')
      log.edits.push({ bundleId: msg.bundleId, deleteCount: msg.deleteCount ?? 0, text: msg.text ?? '' })
      return reply(id, { field: true })
    }
    case 'calendar.get': {
      log.calendarGets.push(msg.eventId)
      return reply(id, events.find((e) => e.id === msg.eventId) ?? null)
    }
    case 'speak':
      log.spoken.push(msg.text)
      speakQueue.push({ id: msg.speakId, text: msg.text })
      pumpSpeech()
      return reply(id)
    case 'speak.audio':
      log.spoken.push(msg.text)
      log.audio.push(msg.speakId)
      speakQueue.push({ id: msg.speakId, text: msg.text, neural: true, ready: false })
      pumpSpeech()
      return reply(id)
    case 'speak.audio.data': {
      const item = speakQueue.find((q) => q.id === msg.speakId)
      // Audio for a sentence that was stopped is dropped, as in the real helper.
      if (!item) {
        log.lateAudio.push(msg.speakId)
        return reply(id)
      }
      log.audioData.push({ id: msg.speakId, bytes: msg.pcm ? Buffer.from(msg.pcm, 'base64').length : 0, fallback: Boolean(msg.fallback) })
      item.ready = true
      pumpSpeech()
      return reply(id)
    }
    case 'speak.stop':
      stopSpeech()
      return reply(id)
    case 'voices':
      return reply(id, [{ id: 'ava', name: 'Ava', language: 'en-US', quality: 'premium' }])
    case 'permissions':
    case 'permissions.request':
      if (cmd === 'permissions.request') calendarAsked = true
      return reply(id, permissionState())
    case 'privacy.open':
      // The app opened System Settings at this pane (tests never open the real one).
      log.privacyOpens.push(msg.pane)
      return reply(id)
    case 'fake.relaunch':
      // Watson "restarted": a Screen Recording switch made earlier now counts.
      if (screenAfterRestart) screenAllowed = true
      screenAfterRestart = false
      return reply(id)
    case 'permissions.ask':
      log.permAsks.push(msg.which)
      if (msg.which === 'calendar') calendarAsked = true
      if (msg.which === 'location' && location === 'unknown' && locationSticks) location = 'granted'
      return reply(id, permissionState())
    case 'location.get':
      log.locationGets.push(location)
      if (location !== 'granted') return reply(id, undefined, false, location === 'denied' ? 'denied' : 'not allowed')
      return reply(id, LOCATION)
    case 'apps.installed':
      return reply(id, (msg.bundleIds ?? []).filter((b) => INSTALLED.includes(b)))
    case 'notifications.watch':
      log.noteWatch.push(msg.on)
      return reply(id, { on: msg.on, trusted: true })
    case 'notifications.open':
      log.noteOpens.push(msg.key)
      return reply(id, { opened: true })
    case 'windows.list':
      return reply(id, {
        windows: [
          { bundleId: USER_APP, app: 'TextEdit', title: 'Notes.txt', x: 100, y: 120, w: 700, h: 500 },
          { bundleId: CLAUDE, app: 'Claude', title: 'Claude', x: 300, y: 80, w: 1000, h: 800 },
          { bundleId: BROWSER, app: 'Safari', title: 'Docs', x: 200, y: 60, w: 1100, h: 820 },
        ],
        displays: [
          { index: 0, name: 'Built-in Retina Display', main: true, x: 0, y: 25, w: 1512, h: 920 },
          { index: 1, name: 'LG UltraFine', x: 1512, y: 0, w: 2560, h: 1415 },
        ],
      })
    case 'windows.set':
      log.windowSets.push(msg.windows)
      return reply(id, { moved: (msg.windows ?? []).map((w) => w.bundleId) })
    case 'ax.menuPaths':
      // TextEdit's menus (a few), for the menu_command tool and the composer's "/".
      return reply(id, msg.bundleId === USER_APP ? [
        { path: ['File', 'New'], enabled: true, keys: '⌘N' },
        { path: ['File', 'Export as PDF…'], enabled: true },
        { path: ['File', 'Close'], enabled: true, keys: '⌘W' },
        { path: ['Edit', 'Copy'], enabled: false, keys: '⌘C' },
        { path: ['Format', 'Make Plain Text'], enabled: true, keys: '⇧⌘T' },
        { path: ['Format', 'Font', 'Bold'], enabled: true, keys: '⌘B' },
        { path: ['View', 'Show Ruler'], enabled: true },
      ] : [])
    case 'ax.menuRun':
      log.menuRuns.push({ bundleId: msg.bundleId, path: msg.path })
      return reply(id, { pressed: true })
    case 'apps.running':
      return reply(id, [{ name: 'Claude', bundleId: CLAUDE }, { name: 'TextEdit', bundleId: USER_APP }, { name: 'Safari', bundleId: BROWSER }])
    case 'frontmost':
      return reply(id, browserFront ? { bundleId: BROWSER, name: 'Safari' } : { bundleId: USER_APP, name: 'TextEdit' })
    case 'browser.default':
      return reply(id, { bundleId: BROWSER })
    case 'ax.snapshot': {
      if (asleep) return reply(id, undefined, false, 'Accessibility is not responding.')
      const app = apps[msg.bundleId]
      if (!app) return reply(id, undefined, false, "That app isn't open.")
      return reply(id, { windows: app.windows.map((w) => ({ title: w.title, lines: [...w.lines], busy: w.busy, buttons: [...(w.buttons ?? []), 'Copy'], ...(w.dialog ? { dialog: w.dialog } : {}) })) })
    }
    case 'record.start': {
      if (recording) return reply(id, undefined, false, 'Already recording.')
      log.recordings.push({ mic: msg.mic, system: msg.system })
      recording = { t0: Date.now(), timers: [] }
      const lines = msg.system
        ? [['call', 'Thanks for joining, can you send the deck by Friday?'], ['mic', 'Sure, I will send it Thursday.'], ['call', 'Great, then we review it Monday.']]
        : [['mic', 'Today we cover supply and demand.'], ['mic', 'Demand slopes down and supply slopes up.'], ['mic', 'Problem set four is due Friday.']]
      lines.forEach(([src, text], i) => recording.timers.push(setTimeout(() => out({ ev: 'record.text', src, text, at: i * 2 + 1 }), 300 + i * 250)))
      return reply(id, { started: true })
    }
    case 'record.stop': {
      if (!recording) return reply(id, { seconds: 0, words: 0 })
      recording.timers.forEach(clearTimeout)
      const seconds = (Date.now() - recording.t0) / 1000
      recording = null
      return reply(id, { seconds, words: 0 })
    }
    case 'ax.send': {
      const target = msg.url ? msg.browser || BROWSER : msg.bundleId
      if (target === CLAUDE && !msg.newChat && msg.openChat) {
        // Opening a chat by name: if it isn't in the sidebar, nothing is pasted.
        const found = claudeChats.list.find((t) => norm(t) === norm(msg.openChat))
        if (!found) {
          log.failedSends.push({ openChat: msg.openChat, text: msg.text })
          return reply(id, undefined, false, `I couldn't find the chat “${msg.openChat}” in the sidebar, so nothing was sent.`)
        }
        claudeChats.current = found
      }
      if (target === CLAUDE && msg.newChat) {
        const title = autoTitle(msg.text)
        claudeChats.list = [title, ...claudeChats.list.filter((t) => t !== title)].slice(0, 40)
        claudeChats.current = title
      }
      // Claude Duet (a place inside the Claude app): switched to and checked first, or nothing is pasted.
      if (target === CLAUDE && msg.mode?.place) {
        if (duetMissing) {
          log.failedSends.push({ mode: msg.mode, text: msg.text })
          return reply(id, undefined, false, `I couldn't find ${msg.mode.place} in the app, so nothing was sent.`)
        }
      }
      const files = Array.isArray(msg.files) ? msg.files : []
      if (files.length && attachFails) {
        log.failedSends.push({ files, text: msg.text })
        return reply(id, undefined, false, "The app didn't take the file, so nothing was sent.")
      }
      log.sent.push({ target, url: msg.url, bundleId: msg.bundleId, text: msg.text, newChat: msg.newChat, openChat: msg.openChat ?? null, image: msg.image ? msg.image.length : 0, files, mode: msg.mode ?? null, avoidPlaces: msg.avoidPlaces ?? [] })
      // The chip shows the file's name above the message, like the real app.
      if (files.length && target === CLAUDE) apps[CLAUDE].windows[0].lines.push(...files.map((f) => f.split('/').pop()))
      await sleep(300)
      simulateAnswer(target, msg.text, msg.url)
      return reply(id, { bundleId: target, ...(msg.image ? { imageAttached: true } : {}), ...(files.length ? { filesAttached: files.length } : {}) })
    }
    case 'ax.press': {
      // One of the agent's own buttons, by its exact label.
      const win = apps[msg.bundleId]?.windows.find((w) => (w.buttons ?? []).includes(msg.label))
      log.presses.push({ bundleId: msg.bundleId, label: msg.label })
      if (!win) return reply(id, undefined, false, `The “${msg.label}” button isn't on screen any more, so nothing was pressed.`)
      win.buttons = []
      const denied = /deny/i.test(msg.label)
      setTimeout(() => win.lines.push(denied ? "Okay, I won't use the browser. I saved the Contoso Labs application as a draft for you instead." : 'Done. I applied to the UX Designer role at Contoso Labs.'), 500 * answerScale)
      setTimeout(() => {
        win.busy = false
        win.lines.push('Copy', 'Retry')
      }, 1100 * answerScale)
      return reply(id, { pressed: true, gone: true })
    }
    case 'ax.fileDialog': {
      log.fileDialogs.push({ bundleId: msg.bundleId, path: msg.path })
      const win = apps[msg.bundleId]?.windows.find((w) => w.dialog)
      if (!win) return reply(id, undefined, false, "The app's file dialog isn't open any more, so nothing was typed.")
      win.dialog = null
      setTimeout(() => win.lines.push(`Thanks, I attached ${msg.path.split('/').pop()} to the application.`), 400 * answerScale)
      setTimeout(() => {
        win.busy = false
        win.lines.push('Copy', 'Retry')
      }, 900 * answerScale)
      return reply(id, { done: true })
    }
    case 'ax.copyLast': {
      log.copies.push(msg.bundleId)
      if (!copyText[msg.bundleId]) return reply(id, undefined, false, 'No Copy button next to the answer.')
      return reply(id, { label: 'Copy', pressed: true, text: copyText[msg.bundleId] })
    }
    // A made-up job application form in the front app (fill_form).
    case 'form.read':
      log.formReads.push(msg.bundleId)
      return reply(id, { title: 'Job application', fields: form.fields.map((f, index) => ({ index, kind: f.kind, label: f.label, value: f.kind === 'secure' ? '' : f.value, enabled: true })), buttons: ['Cancel', 'Submit application'] })
    case 'form.fill': {
      const results = []
      for (const w of msg.fields ?? []) {
        const f = form.fields[w.index]
        if (!f || f.label !== w.label) { results.push({ index: w.index, ok: false, why: 'the form changed' }); continue }
        if (f.kind === 'secure') { results.push({ index: w.index, ok: false, why: 'a password field' }); continue }
        if (f.kind === 'checkbox') f.value = w.value === 'true'
        else if (f.kind === 'popup') { if (!f.options.includes(w.value)) { results.push({ index: w.index, ok: false, why: 'no option called that' }); continue } f.value = w.value }
        else f.value = w.value
        log.formFills.push({ label: f.label, value: w.value })
        results.push({ index: w.index, ok: true })
      }
      return reply(id, { results })
    }
    case 'form.submit':
      log.formSubmits.push(msg.button)
      return reply(id, { pressed: true })
    case 'ax.chats': {
      log.chatReads.push(msg.bundleId)
      if (msg.bundleId === CLAUDE) return reply(id, { current: claudeChats.current, chats: claudeChats.list.map((title) => ({ title, current: title === claudeChats.current })), mode: 'Claude', url: 'https://claude.ai/chat/1' })
      const win = screens[msg.bundleId]?.[0]
      return reply(id, { current: win?.title ?? null, chats: [], mode: null, url: win?.url ?? '' })
    }
    case 'screen.read': {
      const wins = screens[msg.bundleId]
      if (!wins) return reply(id, undefined, false, "That app isn't open.")
      const hit = msg.match ? wins.find((w) => w.title.toLowerCase().includes(String(msg.match).toLowerCase())) : undefined
      const w = hit ?? wins[0]
      log.screenReads.push({ bundleId: msg.bundleId, match: msg.match ?? null, full: msg.full === true })
      return reply(id, { app: msg.bundleId === BROWSER ? 'Safari' : 'TextEdit', title: w.title, url: w.url, lines: w.lines, matched: Boolean(hit) })
    }
    case 'screen.capture': {
      log.captures.push({ bundleId: msg.bundleId, match: msg.match ?? null, maxSide: msg.maxSide, display: Boolean(msg.display), ask: msg.ask ?? true, front: Boolean(msg.front) })
      // The window in front: TextEdit (the fake desktop's front app).
      if (msg.front) return reply(id, { image: TINY_JPEG, width: 1, height: 1, title: 'Notes.txt', app: 'TextEdit', bundleId: 'com.apple.TextEdit' })
      return reply(id, { image: TINY_JPEG, width: 1, height: 1, title: screens[msg.bundleId]?.[0]?.title ?? '', app: msg.bundleId === BROWSER ? 'Safari' : 'TextEdit' })
    }
    case 'widgets.list':
      return reply(id, DESKTOP_WIDGETS)
    case 'widgets.images': {
      const ids = Array.isArray(msg.ids) && msg.ids.length ? msg.ids : null
      const shown = DESKTOP_WIDGETS.filter((w) => !ids || ids.includes(w.id))
      log.widgetImages.push({ ids, format: msg.format ?? 'jpeg', allowed: screenAllowed })
      if (!screenAllowed) return reply(id, { allowed: false, widgets: shown })
      // The model gets a JPEG (a tiny stand-in); the dashboard gets each widget's PNG.
      return reply(id, { allowed: true, widgets: shown.map((w) => ({ ...w, format: msg.format === 'png' ? 'png' : 'jpeg', image: msg.format === 'png' ? WIDGET_PNGS[w.id] : TINY_JPEG })) })
    }
    case 'pdf.text':
      log.pdfReads = [...(log.pdfReads ?? []), msg.path]
      return reply(id, { text: /passport/i.test(msg.path) ? 'PASSPORT\nUNITED STATES OF AMERICA\nP<USASMITH<<DANA<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nX123456781USA9504123F3107159<<<<<<<<<<<<<<04' : '' })
    case 'drag.save': {
      const here = dragFiles.filter((f) => fs.existsSync(f))
      return here.length ? reply(id, { path: here[0], paths: here }) : reply(id, undefined, false, 'nothing to save')
    }
    case 'ocr.file':
      log.ocr = [...(log.ocr ?? []), msg.path]
      return reply(id, { text: 'Spotify connection\nRedirect URI: http://127.0.0.1:43821/callback' })
    case 'widgets.capture': {
      const ids = Array.isArray(msg.ids) && msg.ids.length ? msg.ids : null
      const shown = DESKTOP_WIDGETS.filter((w) => !ids || ids.includes(w.id))
      log.widgetCaptures.push({ ids, maxSide: msg.maxSide })
      return reply(id, { image: TINY_JPEG, width: 1, height: 1, names: shown.map((w) => w.name), widgets: shown.map((w, i) => ({ index: i + 1, ...w })), missing: 0, fallbacks: 0 })
    }
    case 'ax.caret':
      return reply(id, { found: true, x: 412, y: 300, w: 2, h: 18 })
    case 'ax.insert':
      log.inserted.push({ bundleId: msg.bundleId, text: msg.text })
      return reply(id)
    case 'calendar.events':
      return reply(id, events.filter((e) => e.start < msg.to && e.end > msg.from))
    case 'calendar.list':
      return reply(id, calendarList)
    case 'calendar.update': {
      const e = events.find((x) => x.id === msg.eventId)
      if (!e) return reply(id, undefined, false, 'That event isn’t in Calendar anymore.')
      if (!e.editable) return reply(id, undefined, false, `“${e.calendar}” is read-only, so this event can't be changed from here.`)
      const length = e.end - e.start
      if (typeof msg.title === 'string' && msg.title.trim()) e.title = msg.title
      if (typeof msg.allDay === 'boolean') e.allDay = msg.allDay
      if (typeof msg.start === 'number') {
        e.start = msg.start
        if (typeof msg.end !== 'number') e.end = msg.start + Math.max(length, 60)
      }
      if (typeof msg.end === 'number') e.end = msg.end
      if (typeof msg.location === 'string') e.location = msg.location || undefined
      if (typeof msg.calendar === 'string' && msg.calendar) {
        const c = calendarList.find((x) => x.name === msg.calendar && x.editable)
        if (!c) return reply(id, undefined, false, `There's no calendar called “${msg.calendar}” that can be changed.`)
        e.calendar = c.name
        e.color = c.color
      }
      e.occ = e.start
      log.calendarUpdates.push({ ...msg })
      return reply(id, e)
    }
    case 'calendar.delete': {
      const i = events.findIndex((x) => x.id === msg.eventId)
      if (i < 0) return reply(id, { removed: false, gone: true })
      if (!events[i].editable) return reply(id, undefined, false, `“${events[i].calendar}” is read-only, so this event can't be changed from here.`)
      events.splice(i, 1)
      log.calendarDeletes.push(msg.eventId)
      return reply(id, { removed: true })
    }
    case 'calendar.add': {
      const e = { id: `ev${++eventSeq}`, title: msg.title, start: msg.start, end: msg.end, allDay: msg.allDay, calendar: msg.calendar || 'Home', color: '#BF5AF2', location: msg.location, editable: true, recurring: false }
      e.occ = e.start
      if (!calendarLoses) events.push(e)
      log.calendarAdds.push(e)
      return reply(id, e)
    }
    case 'calendar.remove': {
      const ids = msg.ids ?? []
      let removed = 0
      for (const x of ids) {
        const i = events.findIndex((e) => e.id === x)
        if (i >= 0) {
          events.splice(i, 1)
          removed++
          log.calendarRemoves.push(x)
        }
      }
      return reply(id, { removed })
    }
    case 'reminders.list':
      return reply(id, msg.list ? reminders.filter((r) => r.list.toLowerCase().includes(String(msg.list).toLowerCase())) : reminders)
    case 'reminders.add': {
      const want = String(msg.list || '').trim()
      const known = want ? reminders.find((x) => x.list.toLowerCase() === want.toLowerCase())?.list : 'Reminders'
      const r = { id: `r${++reminderSeq}`, title: msg.title, list: known ?? want.charAt(0).toUpperCase() + want.slice(1), color: '#0A84FF', priority: 0, due: dueSecs(msg.due), ...(msg.notes ? { notes: msg.notes } : {}) }
      reminders.unshift(r)
      log.reminderAdds.push(r)
      if (/fail me/i.test(String(msg.title))) { reminders.shift(); log.reminderAdds.pop(); return reply(id, undefined, false, 'Reminders refused that one.') }
      return reply(id, { title: msg.title, list: r.list, listId: `list-${r.list.toLowerCase()}`, created: !known })
    }
    case 'reminders.setDue': {
      const r = reminders.find((x) => x.id === msg.reminderId)
      if (!r) return reply(id, undefined, false, "That reminder isn't open any more.")
      r.due = dueSecs(msg.due)
      log.reminderDues = [...(log.reminderDues ?? []), { id: r.id, due: msg.due ?? null }]
      return reply(id, { title: r.title, due: msg.due ?? null })
    }
    case 'reminders.complete': {
      const byId = msg.reminderId ? reminders.findIndex((r) => r.id === msg.reminderId) : -1
      const i = byId >= 0 ? byId : reminders.findIndex((r) => r.title.toLowerCase().includes(String(msg.title).toLowerCase()))
      if (i < 0) return reply(id, undefined, false, `There's no open reminder called "${msg.title}".`)
      const [r] = reminders.splice(i, 1)
      log.reminderDone.push(r.title)
      return reply(id, { title: r.title, list: r.list })
    }
    case 'exec':
      try {
        return reply(id, execFake(msg.program, msg.args ?? []))
      } catch (e) {
        return reply(id, undefined, false, e.message)
      }
    case 'ping':
      return reply(id, { pong: true })
    case 'spotify.searchPlay': {
      // Like the helper: the result whose title matches what was asked plays; none matches = nothing pressed.
      const query = String(msg.query ?? '')
      const labels = spotifyResults ?? [`Play ${query.replace(/\b\w/g, (c) => c.toUpperCase())} by Fake Artist`]
      const i = pickPlay(labels, query)
      if (i < 0) return reply(id, undefined, false, 'Spotify had nothing called that.')
      spotifyTrack = labels[i].replace(/^Play\s+/i, '').replace(/\s+by\s+.*$/i, '') || null
      return reply(id, { pressed: labels[i] })
    }
    default:
      return reply(id, undefined, false, `Unknown command ${cmd}`)
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  try {
    void handle(JSON.parse(line))
  } catch {
    /* ignore */
  }
})
process.stdin.on('end', () => process.exit(0))

// ---------------- Control port for the test ----------------

http
  .createServer(async (req, res) => {
    const body = await new Promise((r) => {
      let b = ''
      req.on('data', (c) => (b += c))
      req.on('end', () => r(b ? JSON.parse(b) : {}))
    })
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/spotifyResults') {
      spotifyResults = Array.isArray(body.labels) ? body.labels.map(String) : null
      return res.end(JSON.stringify({ ok: true }))
    }
    if (req.url === '/formField') {
      // A field added to the sample form (a passport number for the vault), or the extra ones taken away.
      if (body.remove) form.fields = form.fields.filter((f) => !f.extra)
      else form.fields.push({ kind: body.kind ?? 'text', label: body.label, value: '', extra: true })
      return res.end(JSON.stringify({ ok: true }))
    }
    if (req.url === '/partial') {
      // Words heard so far, with no end yet (the user is still talking).
      if (!listening) return res.end(JSON.stringify({ ok: false }))
      lastPartial = body.text
      out({ ev: 'partial', text: body.text, session })
      return res.end(JSON.stringify({ ok: true }))
    }
    if (req.url === '/levels') {
      // A voice level stream like the mic's (20 a second) for `ms`, while listening.
      const until = Date.now() + (body.ms ?? 3000)
      const t = setInterval(() => {
        if (!listening || Date.now() > until) return clearInterval(t)
        out({ ev: 'level', value: Math.abs(Math.sin(Date.now() / 180)) * 0.8, bands: fakeBands() })
      }, 50)
      return res.end(JSON.stringify({ ok: true }))
    }
    if (req.url === '/say') {
      // `segments`: a long request where the recognizer starts its text over after each pause (macOS on device does),
      // and its final carries only the last segment, as an unmerged recognizer would.
      if (Array.isArray(body.segments)) {
        const ok = await saySegments(body.segments)
        res.statusCode = ok ? 200 : 409
        return res.end(JSON.stringify({ ok }))
      }
      const ok = await say(body.text)
      res.statusCode = ok ? 200 : 409
      return res.end(JSON.stringify({ ok }))
    }
    if (req.url === '/echo') {
      // Watson's own voice reaching the mic: the sentence being spoken now, heard word by word (with a
      // voice level, the worst case), then finished as if the user had said it.
      if (!listening || !speakingNow) return res.end(JSON.stringify({ ok: false, listening, speaking: Boolean(speakingNow) }))
      const said = speakingNow.text
      const ok = await say(said, { voice: body.voice ?? true })
      return res.end(JSON.stringify({ ok, said }))
    }
    if (req.url === '/echo-cancel') {
      echoOn = Boolean(body.on)
      out({ ev: 'mic', echo: echoOn })
      return res.end('{}')
    }
    if (req.url === '/slow-speech') {
      speechScale = Number(body.scale) || 1
      return res.end('{}')
    }
    if (req.url === '/state') return res.end(JSON.stringify({ listening, waking, speaking: speaking || speakQueue.length > 0, speakingText: speakingNow?.text ?? null, fields, spotifyTrack, ...log }))
    if (req.url === '/ptt') {
      // The hold-to-talk key went down or up (or another key was pressed while it was held).
      out({ ev: 'ptt', state: body.state })
      return res.end('{}')
    }
    if (req.url === '/calendar') {
      calendarLoses = Boolean(body.lose)
      // `forget`: events with this title leave the calendar (a scenario starts without an earlier one's copy).
      if (typeof body.forget === 'string') for (let i = events.length - 1; i >= 0; i--) if (events[i].title === body.forget) events.splice(i, 1)
      return res.end('{}')
    }
    if (req.url === '/sleep') {
      asleep = Boolean(body.on)
      return res.end('{}')
    }
    if (req.url === '/field') {
      fields[body.bundleId ?? USER_APP] = body.text ?? ''
      return res.end('{}')
    }
    if (req.url === '/noField') {
      noField = Boolean(body.on)
      return res.end('{}')
    }
    if (req.url === '/duet') {
      if (body.say) duet.chat.push({ mine: false, text: body.say })
      const { say: _say, ...rest } = body
      Object.assign(duet, rest)
      return res.end(JSON.stringify(duet))
    }
    if (req.url === '/agentWindows') {
      // An AI app's windows (the watch light): e.g. ChatGPT's Skydive overlay covering the screen.
      agentWindows = Array.isArray(body.list) ? body.list : []
      agentFront = body.front ?? { bundleId: 'com.apple.TextEdit', app: 'TextEdit' }
      stubbornAgent = Boolean(body.stubborn)
      out({ ev: 'agentWindows', list: agentWindows, front: agentFront })
      return res.end('{}')
    }
    if (req.url === '/notification') {
      out({ ev: 'notification', key: body.key ?? String(Date.now()), desc: body.desc ?? '', texts: body.texts ?? [] })
      return res.end('{}')
    }
    if (req.url === '/clipboard') {
      out({ ev: 'clipboard', kind: body.kind ?? 'text', size: body.size ?? 42, ...(body.private ? { private: true } : {}), ...(body.app ? { app: body.app } : {}) })
      return res.end('{}')
    }
    if (req.url === '/drag') {
      // What the drag carries (the real helper reads the drag pasteboard): files, for drag.save.
      if (Array.isArray(body.files)) dragFiles = body.files.map(String)
      out({ ev: 'drag', state: body.state === 'end' ? 'end' : 'start' })
      return res.end('{}')
    }
    if (req.url === '/topedge') {
      out({ ev: 'topedge' })
      return res.end('{}')
    }
    if (req.url === '/menubar') {
      out({ ev: 'menubar', shown: Boolean(body.shown), height: 30 })
      return res.end('{}')
    }
    if (req.url === '/nowPlaying') {
      // Like Spotify's or Music's own broadcast: a song started, paused or stopped.
      out({ ev: 'nowPlaying', app: body.app ?? 'spotify', state: body.state ?? 'playing', ...(body.title ? { title: body.title } : {}), ...(body.artist ? { artist: body.artist } : {}) })
      return res.end('{}')
    }
    if (req.url === '/event') {
      if (body.remove) {
        const i = events.findIndex((x) => x.id === body.remove)
        if (i >= 0) events.splice(i, 1)
        return res.end('{}')
      }
      // Times in seconds, like EventKit's. An event put straight into the fake Calendar (like one synced from another device), with its URL and notes' links.
      const e = { id: `ev${++eventSeq}`, title: body.title ?? 'Event', start: body.start, end: body.end, allDay: false, calendar: body.calendar ?? 'Work', color: '#0A84FF', location: body.location, url: body.url, links: body.links, editable: true, recurring: false }
      e.occ = e.start
      events.push(e)
      return res.end(JSON.stringify({ id: e.id }))
    }
    if (req.url === '/messagesAccess') {
      messagesReadable = body.readable !== false
      return res.end('{}')
    }
    if (req.url === '/output') {
      out({ ev: 'output', headphones: body.headphones === true, silent: body.silent === true })
      return res.end('{}')
    }
    if (req.url === '/accessory') {
      out({ ev: 'accessory', name: body.name ?? 'AirPods Pro', kind: body.kind ?? 'airpods-pro', ...(typeof body.battery === 'number' ? { battery: body.battery } : {}) })
      return res.end('{}')
    }
    if (req.url === '/nospeech') {
      // The listen ended with nothing heard (the real helper's stopGracefully).
      listening = false
      out({ ev: 'nospeech', session })
      return res.end(JSON.stringify({ ok: true }))
    }
    if (req.url === '/wake') {
      if (!waking) return res.end(JSON.stringify({ ok: false }))
      waking = false
      if (body.continued) {
        // Like the real helper: "Hey Watson, …" in one breath carries on as the request in the same session.
        session++
        listening = true
        lastPartial = ''
        out({ ev: 'wake', continued: true, session, ...(body.name ? { name: body.name } : {}) })
        out({ ev: 'listening', session })
        if (body.text) await say(body.text)
        return res.end(JSON.stringify({ ok: true }))
      }
      out({ ev: 'wake', ...(body.name ? { name: body.name } : {}) })
      return res.end(JSON.stringify({ ok: true }))
    }
    if (req.url === '/reset') {
      for (const k of Object.keys(log)) log[k] = []
      // A prompt left waiting for approval doesn't carry over.
      for (const a of Object.values(apps)) for (const w of a.windows) if (w.buttons?.length || w.dialog) Object.assign(w, { buttons: [], dialog: null, busy: false })
      answerScale = 1
      speechScale = 1
      if (!echoOn) out({ ev: 'mic', echo: true })
      echoOn = true
      screenAllowed = true
      screenAfterRestart = false
      locationSticks = true
      limitedSites = []
      spotlight = []
      attachFails = false
      duetMissing = false
      calendarLoses = false
      asleep = false
      return res.end('{}')
    }
    if (req.url === '/duet') {
      duetMissing = Boolean(body.missing)
      return res.end('{}')
    }
    if (req.url === '/spotlight') {
      spotlight = body.paths ?? []
      return res.end('{}')
    }
    if (req.url === '/attach') {
      attachFails = Boolean(body.fail)
      return res.end('{}')
    }
    if (req.url === '/free') {
      limitedSites = body.limited ?? []
      return res.end('{}')
    }
    if (req.url === '/front') {
      browserFront = Boolean(body.browser)
      screens[BROWSER] = screens[BROWSER].filter((w) => w !== GCAL)
      if (browserFront) screens[BROWSER].unshift(GCAL)
      return res.end('{}')
    }
    if (req.url === '/screen') {
      // afterRestart: the switch is on, but macOS applies it only once Watson is reopened.
      if (body.afterRestart) screenAfterRestart = Boolean(body.allowed)
      else screenAllowed = Boolean(body.allowed)
      return res.end('{}')
    }
    if (req.url === '/location') {
      // Location Services turned on or off for Watson (in System Settings): the helper says so.
      // { unanswered: true, sticks: false }: never answered, and the next "Allow" won't stick.
      if ('sticks' in body) locationSticks = Boolean(body.sticks)
      location = body.unanswered ? 'unknown' : body.allowed ? 'granted' : 'denied'
      out({ ev: 'location', status: location })
      return res.end('{}')
    }
    if (req.url === '/slow') {
      answerScale = Number(body.scale) || 1
      return res.end('{}')
    }
    res.statusCode = 404
    res.end('{}')
  })
  .listen(PORT, '127.0.0.1')

out({ ev: 'ready', permissions: { microphone: 'granted', speech: 'granted', accessibility: true } })

/** Like the real helper: a due date comes back from reminders.list as seconds (local "YYYY-MM-DD" = 9:00, "…THH:MM" as is). */
function dueSecs(due) {
  if (due == null || due === '') return undefined
  if (typeof due === 'number') return due
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(due))
  if (!m) return undefined
  return Math.round(new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 9, m[5] ? +m[5] : 0).getTime() / 1000)
}
