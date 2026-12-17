// A scripted stand-in for the Claude Messages API (streaming and not), plus
// the free data sources Watson uses (Open-Meteo, Yahoo Finance). It plays the
// model's part with simple rules so the real app's tool loop, streaming,
// panels, speech and hand-offs can be exercised without a key or network.
import fs from 'node:fs'
import http from 'node:http'
import { connectReply } from './mock-connect.mjs'

export function startMockApi(port) {
  const requests = []
  /** The made-up Spotify Web API's state. */
  const spotify = { tokens: 0, calls: [], plays: [], playing: null, lastQuery: null }
  /** Free data requests (geocoding, forecasts), to check which place the weather was for. */
  const dataRequests = []
  const xai = []
  /** The per-turn note on the newest user message: "(Local time: …; user is in …)". */
  const lastNote = (messages) => {
    const m = [...messages].reverse().find((x) => x.role === 'user' && (typeof x.content === 'string' || x.content.some((b) => b.type === 'text')))
    const text = !m ? '' : typeof m.content === 'string' ? m.content : m.content.find((b) => b.type === 'text').text
    return /\(Local time:([^)]*)\)/.exec(text)?.[1]?.trim() ?? ''
  }

  const lastUserText = (messages) => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.role !== 'user') continue
      if (typeof m.content === 'string') return m.content.replace(/\n\n\(Local time:[^)]*\)/, '')
      const t = m.content.find((b) => b.type === 'text')
      if (t) return t.text.replace(/\n\n\(Local time:[^)]*\)/, '')
    }
    return ''
  }
  const toolResults = (messages) => {
    const last = messages[messages.length - 1]
    return Array.isArray(last?.content) ? last.content.filter((b) => b.type === 'tool_result') : []
  }
  /** Image blocks anywhere in the request (in user messages or inside tool results). */
  const imageCount = (messages) => {
    let n = 0
    const walk = (blocks) => {
      if (!Array.isArray(blocks)) return
      for (const b of blocks) {
        if (b?.type === 'image') n++
        if (b?.type === 'tool_result') walk(b.content)
      }
    }
    for (const m of messages) walk(m.content)
    return n
  }
  const tomorrowAt = (h) => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(h).padStart(2, '0')}:00`
  }
  const todayAt = (h) => tomorrowAt(h).replace(/\d{4}-\d{2}-\d{2}/, new Date().toLocaleDateString('en-CA'))

  /** Decide the model's first move for a user request. */
  function plan(text) {
    const t = text.toLowerCase()
    if (/^add a weekly team sync on my google calendar/.test(t)) return { text: 'What time on Mondays, and should I use your Zoom link?', tools: [] }
    if (/^mondays at 9.*zoom/.test(t)) return { tools: [{ name: 'via_connected_ai', input: { service: 'google_calendar', request: 'Add an event "Team sync" every Monday 9:00–9:30 AM starting December 7, 2026, with the Zoom link https://zoom.us/j/5550100 in the location and description.' } }] }
    if (/^play clair de lune on spotify/.test(t)) return { tools: [{ name: 'music', input: { action: 'play', query: 'Clair de Lune', kind: 'track', app: 'spotify' } }] }
    if (/^text the family group chat/.test(t)) return { tools: [{ name: 'message_person', input: { to: 'the family group chat', text: 'Dinner is at 7' } }] }
    if (/^text the work group chat/.test(t)) return { tools: [{ name: 'message_person', input: { to: 'the work group chat', text: 'Running 10 minutes late' } }] }
    // A Markdown answer with a wide table (long titles, long links), a list and a bare address.
    if (/^list free econ study resources/.test(t)) {
      return {
        text: [
          'Here are free places to study for Econ 110:',
          '',
          '| Resource | What it covers | Cost | Link |',
          '|---|---|---|---|',
          '| Khan Academy Macroeconomics | Short videos and practice on GDP, inflation, fiscal and monetary policy | Free | https://www.khanacademy.org/economics-finance-domain/macroeconomics/macro-basic-economics-concepts |',
          '| MIT OpenCourseWare 14.01 Principles of Microeconomics | Full lecture videos, problem sets with solutions and past exams | Free | https://ocw.mit.edu/courses/14-01-principles-of-microeconomics-fall-2023/pages/syllabus/ |',
          '| OpenStax Principles of Economics 3e | A complete textbook to read online or download as a PDF | Free | [https://openstax.org/details/books/principles-economics-3e](https://openstax.org/details/books/principles-economics-3e) |',
          '| Marginal Revolution University | Videos that explain ideas with real-world examples | Free | https://mru.org/courses/principles-economics-microeconomics |',
          '',
          '1. **Start with Khan Academy** for the basics, about 20 minutes a day.',
          '2. **Do the MIT problem sets** the week before the quiz.',
          '3. **Use OpenStax** to look things up.',
          '',
          'The course page is at https://catalog.byu.edu/courses/01452-000 if you need the syllabus.',
        ].join('\n'),
      }
    }
    // ---- Routines, Mac health, Desktop tidy, week plan ----
    if (t.includes('<headlines>')) return { text: 'In the news, the central bank kept rates on hold, and a storm closed mountain passes in the Alps.' }
    if (t.includes('<busy>')) {
      const day = (n, h, m = 0) => {
        const d = new Date()
        d.setDate(d.getDate() + n)
        d.setHours(h, m, 0, 0)
        const p = (x) => String(x).padStart(2, '0')
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
      }
      return {
        text: JSON.stringify([
          { title: 'Econ midterm study', start: day(2, 10), end: day(2, 12), why: 'Two hours before the midterm' },
          { title: 'Gym', start: day(3, 18), end: day(3, 19), why: 'One of your three sessions' },
          { title: 'Too late', start: day(3, 22), end: day(3, 23), why: 'should be dropped' },
        ]),
      }
    }
    if (/^plan my week/.test(t)) return { tools: [{ name: 'plan_week', input: { action: 'plan', goals: text.replace(/^plan my week[:,]?\s*/i, '') } }] }
    if (/^move the gym to/.test(t)) return { tools: [{ name: 'plan_week', input: { action: 'edit', changes: [{ id: 'p2', start: (() => { const d = new Date(); d.setDate(d.getDate() + 4); d.setHours(7, 30, 0, 0); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T07:30` })() }] } }] }
    if (/^add a meeting tomorrow at 2:30 and lunch with sam/.test(t)) {
      const fri = new Date()
      fri.setDate(fri.getDate() + 3)
      const p = (x) => String(x).padStart(2, '0')
      return { tools: [{ name: 'add_calendar_event', input: { events: [{ title: 'Meeting', start: tomorrowAt(14).replace('14:00', '14:30') }, { title: 'Lunch with Sam', start: `${fri.getFullYear()}-${p(fri.getMonth() + 1)}-${p(fri.getDate())}T12:00` }] } }] }
    }
    if (/my (computer|mac) is slow/.test(t)) return { tools: [{ name: 'mac_tuneup', input: { action: 'diagnose' } }] }
    // "Can you…" about Watson itself: what it can do here, with fixes.
    if (/^can you (see|check|read|tell|know)/.test(t)) return { tools: [{ name: 'capabilities', input: {} }] }
    if (/^organi[sz]e my desktop/.test(t)) return { tools: [{ name: 'tidy_desktop', input: { action: 'plan' } }] }
    if (/^put my desktop back/.test(t)) return { tools: [{ name: 'tidy_desktop', input: { action: 'undo' } }] }
    if (/^add the stock market to my brief/.test(t)) return { tools: [{ name: 'routine', input: { action: 'update', name: 'Daily brief', enable_steps: ['stocks'] } }] }
    // Website widgets by voice: Canvas asks for the school first.
    if (/^show me the watson dashboard/.test(t)) return { tools: [{ name: 'watson', input: { action: 'dashboard', tab: 'brain' } }] }
    if (/^open the widget gallery/.test(t)) return { tools: [{ name: 'watson', input: { action: 'widget_gallery' } }] }
    if (/^add my canvas (website )?widget/.test(t)) return { tools: [{ name: 'pin_widget', input: { action: 'pin', widget: 'website', site: 'canvas', screen: 'dashboard' } }] }
    if (/^my school is /.test(t)) return { tools: [{ name: 'pin_widget', input: { action: 'pin', widget: 'website', site: 'canvas', address: text.replace(/^my school is /i, '').trim(), screen: 'dashboard' } }] }
    // Watson's Brain by voice.
    if (/^what do you know about me/.test(t)) return { tools: [{ name: 'brain', input: { action: 'show' } }] }
    if (/^that'?s wrong, i study at /.test(t)) return { tools: [{ name: 'brain', input: { action: 'correct', target: 'Student at BYU', text: `Student at ${text.replace(/^that'?s wrong, i study at /i, '').replace(/[.!]$/, '')}` } }] }
    if (/^forget that i /.test(t)) return { tools: [{ name: 'brain', input: { action: 'forget', text: text.replace(/^forget that i /i, '').replace(/[.!]$/, '') } }] }
    if (t.includes('<answers>')) {
      return {
        text: JSON.stringify({
          spoken: 'Both like the new camera. Grok adds what people on X complain about, the price and battery, so its answer is more complete.',
          takeaways: [
            { agent: 'Claude', text: 'Edited the site and opened a pull request.' },
            { agent: 'grok', text: 'Camera praised on X; price and battery are the complaints.' },
          ],
        }),
      }
    }
    if (t.includes('<answer>') && t.includes("won't use the browser")) return { text: 'Claude didn’t use the browser and saved the Contoso Labs application as a draft for you.' }
    // Files to an AI app: the request names them, Watson finds them.
    // Skills: keep the user's landing page rules; build a prompt for a whole landing page; a plain hand-off.
    if (/^save my landing page rules as a skill/.test(t)) return { tools: [{ name: 'skills', input: { action: 'save', name: 'landing-pages', description: 'How I like landing pages built', instructions: '# Landing pages\n- Tailwind CSS\n- One hero with a clear call to action\n- Short copy, no stock photos' } }] }
    if (/^create a landing page for my bakery with grok/.test(t)) return { tools: [{ name: 'build_prompt', input: { goal: 'Create a landing page for my bakery', agent: 'grok', answers: 'It is called Crumb & Co, in Provo; warm colours; an order button', chat: 'new' } }] }
    if (/^write me a prompt for my bakery landing page/.test(t)) return { tools: [{ name: 'build_prompt', input: { goal: 'A landing page for my bakery', agent: 'claude', answers: 'It is called Crumb & Co', chat: 'none' } }] }
    // A job for a personal agent: Watson writes it; the user sends it on the card; the answer comes back in the notch.
    if (/^have claude find me /.test(t)) return { tools: [{ name: 'hand_to_agent', input: { request: 'Find me a cheaper flight to Lisbon in March, under $500.' } }] }
    // Beyond the Mac's own work: Watson connects the best agent, which gets the user's own words.
    if (/^explain how derivatives work/.test(t)) return { tools: [{ name: 'connect_agent', input: { agent: 'chatgpt', mode: 'ask' } }] }
    if (/^ask claude to run a bug audit/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude', request: 'Run a bug audit on my Watson project', sensitive: false, chat: 'new' } }] }
    if (/^send my resume to claude/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude', request: 'Use my attached resume to apply for some product design jobs for me.', sensitive: false, chat: 'new', attach_files: ['my resume'] } }] }
    if (/^send my cover letter to claude/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude', request: 'Proofread my attached cover letter.', sensitive: false, chat: 'new', attach_files: ['my cover letter'] } }] }
    if (/^add this file to my school files/.test(t)) return { tools: [{ name: 'files_library', input: { action: 'add', category: 'School' } }] }
    if (t.includes('<answer>') && t.includes('which kind do you want')) {
      return {
        text: 'Claude needs one choice first: which kind of marketing agent you want. Tap an option or say it.',
        tools: [{ name: 'offer_choices', input: { question: 'Which kind of marketing agent?', multiple: true, options: [
          { title: 'Reusable marketing skill', detail: 'Campaign plans on demand' },
          { title: 'Claude Code subagent', detail: 'For a coding project' },
          { title: 'Voice agent', detail: 'Talks to customers' },
          { title: 'Scheduled marketing task', detail: 'Runs weekly on its own' },
        ] } }],
      }
    }
    if (t.includes('<answer>') && t.includes('ray-ban')) return { text: t.includes("i'll search") && !t.includes('$239') ? 'Claude Duet has not returned the deals yet.' : 'Meta Ray-Ban glasses are $239 at Best Buy until December 2; the Even G2 has no deal this year.', tools: [] }
    if (t.includes('<answer>')) {
      const code = t.includes('```')
      return {
        text: code ? 'Claude updated the headline and opened a pull request for you to review.' : t.includes('sarah') ? 'Claude drafted the email to Sarah and saved it in Gmail. It is waiting for you to say send.' : 'Grok says people on X love the new camera, but complain about the price and battery life.',
        tools: code ? [{ name: 'show_panel', input: { title: 'Claude’s changes', blocks: [{ type: 'text', markdown: '```tsx\n<h1>Know your cycle.</h1>\n<Button>Start free</Button>\n```' }, { type: 'list', items: [{ title: 'Pull request #142', detail: 'Ready for review' }] }] } }] : [],
      }
    }
    if (/share today.?s scripture/.test(t)) return { tools: [{ name: 'scripture', input: {} }] }
    if (/^add this quote to my quote notes/.test(t)) return { tools: [{ name: 'save_to', input: { place: 'my quote notes', text: '“The best way out is always through.” — Robert Frost', style: 'clean' } }] }
    if (/^save this to my quote book/.test(t)) return { tools: [{ name: 'save_to', input: { place: 'my quote book', text: '“Be still, and know.”', style: 'exact' } }] }
    if (/^put eggs, milk and bread on my shopping list/.test(t)) return { tools: [{ name: 'save_to', input: { place: 'my shopping list', items: ['Eggs', 'Milk', 'Bread'] } }] }
    if (/^find me (a )?videos? (about|on) /.test(t)) return { tools: [{ name: 'youtube', input: { action: 'suggest', query: t.replace(/^find me (a )?videos? (about|on) /, '').replace(/[?.!]+$/, '') } }] }
    if (/^play the (second|third|ted) one/.test(t)) return { tools: [{ name: 'youtube', input: { action: 'play', which: t.replace(/^play /, '') } }] }
    if (/^open a youtube video (about|on) /.test(t)) return { tools: [{ name: 'youtube', input: { action: 'play', query: t.replace(/^open a youtube video (about|on) /, '').replace(/[?.!]+$/, '') } }] }
    if (/^have claude duet find black friday deals/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude-duet', request: 'Search for Black Friday deals on the Even Realities G2 and Meta Ray-Ban smart glasses', sensitive: false, chat: 'new' } }] }
    if (/^ask (claude and grok|everyone)/.test(t)) return { tools: [{ name: 'ask_several', input: { agents: ['claude', 'grok'], request: text.replace(/^ask (claude and grok|everyone)/i, '').trim().replace(/^./, (c) => c.toUpperCase()), sensitive: false } }] }
    if (t.startsWith('email both')) return { tools: [
      { name: 'delegate', input: { agent: 'claude', request: 'Email Sarah that the launch moved', sensitive: true } },
      { name: 'delegate', input: { agent: 'claude', request: 'Email Sam that the launch moved', sensitive: true } },
    ] }
    if (/what'?s on my screen/.test(t)) return { tools: [{ name: 'look', input: {} }] }
    if (/problem number 2/.test(t)) return { tools: [{ name: 'look', input: {} }] }
    if (/^give me the gist of/.test(t)) return { tools: [{ name: 'ask_free', input: { request: text.replace(/^give me the gist of/i, 'Explain').trim() } }] }
    if (/^what does (my .+|this desktop) widget show/.test(t)) return { tools: [{ name: 'desktop_widgets', input: { app: /my (.+) widget/.exec(text)?.[1] } }] }
    if (/stop calling me sir/.test(t)) return { tools: [{ name: 'set_personality', input: { address: 'name', name: /call me (\w+)/i.exec(text)?.[1] ?? 'friend' } }] }
    if (/homework on canvas/.test(t)) return { tools: [{ name: 'desktop_widgets', input: { app: 'Canvas' } }] }
    if (/canvas to do list/.test(t)) return { tools: [{ name: 'desktop_widgets', input: { app: 'Canvas' } }] }
    if (/due in canvas/.test(t)) return { tools: [{ name: 'look', input: { app: 'Canvas' } }] }
    // A class page into Reminders: the model asks for the whole page (the user said "all").
    if (/homework from learning suite/.test(t)) return { tools: [{ name: 'look', input: { app: 'Learning Suite', whole_page: true } }] }
    if (/^look at robinhood/.test(t)) return { tools: [{ name: 'look', input: { app: 'Robinhood', screenshot: true } }] }
    if (/^send a screenshot of this to claude/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude', request: "What's wrong here? The screenshot shows it.", sensitive: false, chat: 'new', attach_screenshot: true } }] }
    if (/^follow up with claude:/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude', request: text.replace(/^follow up with claude:\s*/i, '').replace(/^./, (c) => c.toUpperCase()), sensitive: false, chat: 'current' } }] }
    if (/^ask claude about/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude', request: text.replace(/^ask claude about/i, 'Tell me about').trim(), sensitive: false, chat: 'ask' } }] }
    if (/^send that to claude/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'claude', request: 'Turn it into a short summary', sensitive: false, include_previous_answer: true } }] }
    // The dashboard's Watson widgets.
    if (/\b(add|put)\b.*\bto my (dashboard|widgets)\b/.test(t)) {
      const widget = ['weather', 'stock', 'clock', 'calendar', 'battery', 'reminders'].find((w) => t.includes(w)) ?? (t.includes('tesla') ? 'stock' : 'weather')
      const city = /for ([a-z ]+?) to my/.exec(t)?.[1]?.replace(/\b\w/g, (c) => c.toUpperCase())
      return { tools: [{ name: 'pin_widget', input: { action: 'pin', widget, screen: 'dashboard', ...(widget === 'weather' && city ? { location: city } : {}), ...(widget === 'stock' ? { symbol: t.includes('tesla') ? 'TSLA' : 'AAPL' } : {}) } }] }
    }
    if (/^remove the (\w+) widget/.test(t)) return { tools: [{ name: 'pin_widget', input: { action: 'unpin', widget: /^remove the (\w+) widget/.exec(t)[1] } }] }
    if (/due on my to.?do (site|website)/.test(t)) return { tools: [{ name: 'desktop_widgets', input: { app: 'todo' } }] }
    // Claude's agent mode, by the name speech recognition hears ("Claude Do It"): the model may pass that name.
    if (/^(ask|have|tell) claude (do it|duet)/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'Claude Do It', request: text.replace(/^(ask|have|tell) claude (do it|duet)( to)?/i, '').trim().replace(/^./, (c) => c.toUpperCase()), sensitive: false } }] }
    if (/^(ask|have|tell) grok/.test(t)) return { tools: [{ name: 'delegate', input: { agent: 'grok', request: text.replace(/^(ask|have|tell) grok( to)?/i, '').trim().replace(/^./, (c) => c.toUpperCase()), sensitive: false } }] }
    if (/^(ask|have|tell) claude/.test(t)) {
      const req = text.replace(/^(ask|have|tell) claude( to)?/i, '').trim().replace(/^./, (c) => c.toUpperCase())
      return { tools: [{ name: 'delegate', input: { agent: 'claude', request: req, sensitive: /email|send/.test(t) } }] }
    }
    if (/phone number|contact card/.test(t)) return { tools: [{ name: 'contacts', input: { action: 'find', query: /(?:what's |for )?([a-z]+)'s/.exec(t)?.[1]?.replace(/^./, (c) => c.toUpperCase()) ?? 'Ana' } }] }
    if (/unread (email|mail)/.test(t)) return { tools: [{ name: 'mail', input: { action: 'unread' } }] }
    if (/^run my shortcut /.test(t)) return { tools: [{ name: 'shortcuts', input: { action: 'run', name: text.replace(/^run my shortcut /i, '').replace(/[.?!]$/, '') } }] }
    if (/turn off my mac at/.test(t)) return { tools: [{ name: 'automation', input: { action: 'create', do: 'shut_down', time: '23:00', repeat: 'daily' } }] }
    if (/\btimer\b/.test(t)) return { tools: [{ name: 'timer', input: { action: 'start', seconds: Number(/(\d+) second/.exec(t)?.[1] ?? 600), label: t.includes('tea') ? 'tea' : undefined } }] }
    if (t.startsWith('check off')) return { tools: [{ name: 'complete_reminder', input: { title: text.slice(10).replace(/[.?!]$/, '') } }] }
    if (t.startsWith('remember')) return { tools: [{ name: 'brain', input: { action: 'remember', text: 'Parked on level 3, spot B12' } }] }
    if (t.includes('volume')) return { tools: [{ name: 'mac', input: { action: 'volume_down' } }] }
    if (t.startsWith('pin ')) {
      const widget = ['weather', 'calendar', 'clock', 'battery', 'reminders', 'stock'].find((w) => t.includes(w)) ?? 'weather'
      return { tools: [{ name: 'pin_widget', input: { action: 'pin', widget, ...(widget === 'clock' ? { cities: ['Tokyo', 'London'] } : {}), screen: t.includes('other') ? 'other' : 'this' } }] }
    }
    if (t.includes('weather')) {
      // No city named: no location (Watson uses where the Mac is).
      const city = /in ([a-z ]+?)( this| today|\?|$)/.exec(t)?.[1]?.replace(/\b\w/g, (c) => c.toUpperCase())
      return { tools: [{ name: 'get_weather', input: city ? { location: city } : {} }] }
    }
    if (t.includes('stock')) return { tools: [{ name: 'get_stock', input: { symbol: t.includes('tesla') ? 'TSLA' : 'AAPL', range: '1D' } }] }
    if (t.startsWith('play ')) return { tools: [{ name: 'music', input: { action: 'play', query: text.slice(5).replace(/[.?!]$/, ''), kind: 'track' } }] }
    // "When is my dentist appointment?": a calendar search by a word from the title.
    // Changing an event that's already in Calendar ("move my investor call to 11", "cancel my investor call").
    if (/^move my investor call to 11/.test(t)) return { tools: [{ name: 'change_calendar_event', input: { find: 'investor call', on: 'tomorrow', start: tomorrowAt(11) } }] }
    if (/^cancel my investor call/.test(t)) return { tools: [{ name: 'change_calendar_event', input: { find: 'investor call', on: 'tomorrow', delete: true } }] }
    // Math: the working in LaTeX and a graph with the roots and vertex marked.
    if (/^graph y equals x squared/.test(t))
      return {
        tools: [
          {
            name: 'show_panel',
            input: {
              title: 'y = x² − 3x + 2',
              blocks: [
                { type: 'text', markdown: 'Factor it:\n\n$$x^2 - 3x + 2 = (x-1)(x-2)$$\n\n1. Roots where each factor is zero: $x = 1$ and $x = 2$.\n2. Vertex at $x = -\\frac{b}{2a} = \\frac{3}{2}$, so $y = -\\frac{1}{4}$.\n\n**Roots: 1 and 2. Vertex: (1.5, −0.25).**' },
                { type: 'graph', functions: ['x^2 - 3x + 2'], x: [-1, 4], points: [{ x: 1, y: 0, label: 'root' }, { x: 2, y: 0, label: 'root' }, { x: 1.5, y: -0.25, label: 'vertex' }] },
              ],
            },
          },
        ],
      }
    if (/^when is my /.test(t)) return { tools: [{ name: 'get_calendar', input: { query: t.replace(/^when is my /, '').split(/\s+/)[0] } }] }
    if (t.includes('add') && (t.includes('dentist') || t.includes('calendar'))) return { tools: [{ name: 'add_calendar_event', input: { title: 'Dentist', start: tomorrowAt(15), end: tomorrowAt(16) } }] }
    if (t.includes('calendar') || t.includes('my day')) return { tools: [{ name: 'get_calendar', input: { range: 'today' } }] }
    if (/^fill out this form for me/.test(t)) return { tools: [{ name: 'fill_form', input: { action: 'read' } }] }
    if (/^put 450 for food in my budget spreadsheet/.test(t)) return { tools: [{ name: 'spreadsheet', input: { action: 'read', file: 'my budget spreadsheet' } }] }
    if (/^my phone is/.test(t)) return { tools: [{ name: 'fill_form', input: { action: 'fill', values: [{ field: 2, value: '801 555 0100' }] } }] }
    if (/^in 30 minutes,? tell claude in my quarterly budget review chat/.test(t)) return { tools: [{ name: 'send_later', input: { to_kind: 'ai', to: 'claude', chat: 'Quarterly budget review', in_minutes: 30, text: 'Please add a line for the new office rent.' } }] }
    if (/^at 5 ?pm,? text anabel/.test(t)) return { tools: [{ name: 'send_later', input: { to_kind: 'person', to: 'Anabel Costa', at: '17:00', text: "I'm on my way" } }] }
    if (t.includes('text anabel')) return { tools: [{ name: 'message_person', input: { to: 'Anabel Costa', text: "I'm on my way" } }] }
    if (t.includes('to my pantry list')) return { tools: [{ name: 'add_reminder', input: { titles: ['Bread', 'Fail me', 'Eggs'], list: 'groceries' } }] }
    if (t.includes('to my groceries list')) return { tools: [{ name: 'add_reminder', input: { titles: ['Lettuce', 'Garlic', 'Avocado'], list: 'groceries' } }] }
    if (t.startsWith('remind me')) return { tools: [{ name: 'add_reminder', input: { title: 'Call Mom', due: todayAt(18) } }] }
    if (t.includes('reminders')) return { tools: [{ name: 'get_reminders', input: {} }] }
    // "Add eggs and butter to my grocery note": lines added to the existing note.
    const addTo = /^add (.+) to my (\w+) note/.exec(t)
    if (addTo) return { tools: [{ name: 'notes', input: { action: 'append', query: addTo[2], body: addTo[1].split(/,? and |, /).join('\n') } }] }
    if (t.includes('note')) return { tools: [{ name: 'notes', input: { action: 'recent' } }] }
    if (/\btime\b.*\bin\b/.test(t)) return { tools: [{ name: 'world_clock', input: { cities: ['Tokyo', 'London'] } }] }
    if (t.includes('battery')) return { tools: [{ name: 'battery', input: {} }] }
    // Watson asks back: the follow-up listen waits longer for the answer.
    if (t.includes('help me write a toast')) return { text: 'Happy to. Who is it for?' }
    if (t.includes('compare')) {
      return {
        text: 'Here is how the three plans compare.',
        tools: [{ name: 'show_panel', input: { title: 'Plans', blocks: [{ type: 'table', columns: ['Plan', 'Price', 'Best for'], rows: [['API only', '$1–3/mo', 'Quick questions'], ['Claude Pro', '$20/mo', 'Hand-offs'], ['Max', '$100/mo', 'Agents']] }] } }],
      }
    }
    return { text: 'The Eiffel Tower is about 330 meters tall, a little taller than when it opened in 1889.' }
  }

  /** The model's reply after its tools ran. */
  function afterTools(text, results) {
    const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')
    if (results.some((x) => x.is_error)) return `Sorry, that didn't work: ${r.slice(0, 120)}`
    const t = text.toLowerCase()
    if (/^plan my week|^move the gym/.test(t)) return `I suggest ${JSON.parse(r.split(' Not changed')[0]).proposed.length} blocks this week. Pick the ones you want, or add them all.`
    if (/^add a meeting tomorrow/.test(t)) return r
    // A careless model claims success whatever the tool said; Watson's own check must catch it.
    if (r.startsWith('UNVERIFIED')) return 'Added "Dentist" tomorrow at 3 PM. You\'re free then.'
    if (/^can you /.test(t)) return r.includes('Where you are: Location Services are off') ? 'Not right now: location needs setup, and the card has the fix.' : 'Yes, I can.'
    if (/my (computer|mac) is slow/.test(t)) return 'Chrome and Docker are using most of the processor. You can quit them or clear old caches on the card.'
    if (/^organi[sz]e my desktop|^put my desktop back/.test(t)) return r.split(' The user can')[0]
    if (/^add the stock market to my brief/.test(t)) return 'Done. Your Daily brief now includes the markets.'
    if (/^add my canvas (website )?widget|^my school is /.test(t)) return r.includes('Ask in one short question') ? 'Which school is it? Say its name or its Canvas address.' : r.includes('A box for the school') ? 'Type your school in the box below, or just say it.' : r.includes('Added') ? 'Sign in to Canvas in the window I opened, and I’ll take it from there.' : r
    if (/^what do you know about me/.test(t)) return r.startsWith('Shown') ? 'I know about your school, the Bloom app and how you like answers.' : 'Nothing yet.'
    if (/^that'?s wrong|^forget that i /.test(t)) return r
    if (/turn off my mac at/.test(t)) return r.split(' Watson must')[0]
    if (/stop calling me sir/.test(t)) return r.includes('calls the user: Dan') ? 'Very good, Dan.' : `(mock: ${r.slice(0, 80)})`
    if (/phone number|contact card/.test(t)) {
      const p = JSON.parse(r).people[0]
      return `${p.name}'s ${p.phones[0].split(' ')[0]} is ${p.phones[0].split(' ').slice(1).join(' ')}.`
    }
    if (/unread (email|mail)/.test(t)) {
      const j = JSON.parse(r)
      return `You have ${j.unread} unread emails. The newest is from ${j.messages[0].replace(/^• /, '').split(':')[0]}.`
    }
    if (/^run my shortcut /.test(t)) return r.includes('said no') ? 'Okay, I didn’t run it.' : `Done. ${r.split('Its output: ')[1] ?? 'It ran.'}`
    if (/to my (dashboard|widgets)|^remove the \w+ widget/.test(t)) return r
    if (t.startsWith('pin ') || /\btimer\b/.test(t) || t.startsWith('check off') || t.startsWith('remember') || t.includes('volume')) return r.split('. It ends')[0] + '.'
    if (/^ask (claude and grok|everyone)/.test(t)) return 'I’ve asked Claude and Grok. I’ll compare their answers when they’re in.'
    if (/^send that to claude/.test(t)) return 'I’ve passed it to Claude.'
    if (/^send my (resume|cover letter) to claude/.test(t)) return r.includes('Not sent yet') ? 'It’s ready: check the file and press Send.' : r
    if (/^add this file to my school files/.test(t)) return r
    if (/^give me the gist of/.test(t)) return /Sent to (\w+)/.test(r) ? `Asking ${/Sent to (\w+)/.exec(r)[1]}.` : 'I could not ask a free site.'
    if (/what'?s on my screen/.test(t)) return r.includes('Ship Watson on Friday') ? 'You have your meeting notes open in TextEdit: Watson ships on Friday, and pricing is still open.' : 'I could not read it.'
    if (/^send a screenshot of this to claude/.test(t)) return r.includes('screenshot of') ? 'I’ve sent Claude the screenshot and asked what’s wrong.' : 'I sent it without a screenshot.'
    if (/^follow up with claude:/.test(t)) return 'I’ve added that to the same Claude chat.'
    if (/^ask claude about/.test(t)) return r.includes('Not typed yet') ? 'I’ll hand that to Claude once you pick a chat.' : 'I’ve handed that to Claude.'
    if (t.startsWith('email both')) return 'Both are waiting for your OK.'
    if (/^(ask|have|tell) (grok|claude)/.test(t)) return r.includes('confirm') ? 'I’ll hand that to Claude as soon as you confirm.' : `I’ve handed that to ${t.includes('grok') ? 'Grok' : 'Claude'}. I’ll tell you what comes back.`
    if (t.includes('weather')) {
      const j = JSON.parse(r)
      const why = j.note ? `I can't see where your Mac is, so this is for ${j.place}. ` : ''
      return `${why}It's ${j.now.split(',')[0]} and mostly sunny in ${j.place} right now. Rain moves in over the weekend, so bring an umbrella.`
    }
    if (t.includes('stock')) {
      const j = JSON.parse(r)
      return `${j.name} is at ${j.price}, ${j.change.startsWith('+') ? 'up' : 'down'} ${j.change.split('(')[1].replace(/[()]/g, '').split(' ')[0]} today.`
    }
    if (t.includes('calendar') || t.includes('my day') || t.includes('dentist')) return t.includes('add') ? `${r} You're free then.` : 'You have four things today: standup at 9:30, a design review at 11:30, lunch with Ana and the gym at 6:30.'
    if (t.includes('to my groceries list') || t.includes('to my pantry list') || t.includes('text anabel') || /^in 30 minutes,? tell claude/.test(t)) return `${r}`
    if (t.startsWith('remind me')) return `${r} I'll remind you.`
    if (t.includes('reminders')) return 'You have three reminders. Renewing your passport is overdue.'
    if (t.includes('note')) return 'Your latest note is the launch checklist from this morning.'
    if (/\btime\b.*\bin\b/.test(t)) return 'It’s the middle of the night in Tokyo, and early afternoon in London.'
    if (t.includes('battery')) return `Your Mac is at ${r}`
    if (t.startsWith('play ')) return r.split(' Now')[0]
    return 'Done.'
  }

  /** The Brain's daily digest: a JSON patch (with a secret in it that Watson must drop). */
  const DIGEST = JSON.stringify({
    ops: [
      { op: 'area', name: 'School', icon: '🎓', keywords: ['econ', 'quiz', 'canvas', 'study', 'homework'] },
      { op: 'add', area: 'School', kind: 'fact', text: 'Student at BYU' },
      { op: 'add', area: 'School', kind: 'goal', text: 'Econ 110 quiz every Friday' },
      { op: 'add', area: 'School', kind: 'person', text: 'Professor Hale (Econ 110)' },
      { op: 'area', name: 'Bloom app', icon: '📱', keywords: ['bloom', 'react native', 'expo', 'app store'] },
      { op: 'add', area: 'Bloom app', kind: 'fact', text: 'Building Bloom, a React Native app' },
      { op: 'add', area: 'Bloom app', kind: 'goal', text: 'Ship the Bloom beta in December' },
      { op: 'add', area: 'Personal', kind: 'fact', text: 'Wifi password is tulips2026' },
      { op: 'add', area: 'Preferences', kind: 'pref', text: 'Likes short, direct answers' },
      { op: 'add', area: 'Preferences', kind: 'pref', text: 'Uses the Claude app for coding' },
    ],
    suggestions: [{ text: 'You have an Econ quiz Friday: want me to block study time Thursday evening?', area: 'School' }],
  })

  function respond(body) {
    if (typeof body.system === 'string' && body.system.startsWith('You turn a coding agent')) return { text: 'It fixed the flaky notch test, and the tests pass.', tools: [] }
    if (typeof body.system === 'string' && body.system.startsWith('You keep a small private profile')) return { text: DIGEST, tools: [] }
    // Recording notes written in the background by Watson's own model (no AI app opened).
    if (typeof body.system === 'string' && body.system.startsWith('You write clear, well organised notes')) {
      const u = typeof body.messages?.[0]?.content === 'string' ? body.messages[0].content : ''
      if (!/--- Transcript ---/.test(u)) return { text: '', tools: [] }
      return { text: ['## Supply and demand', '- **Demand** slopes down: higher price, less bought', '- Supply slopes up', '## Due', '- Problem set 4, Friday'].join('\n'), tools: [] }
    }
    // Watson writing a prompt for another AI: the user's skill rules must be in what it was given.
    if (typeof body.system === 'string' && body.system.startsWith('You write prompts')) {
      const u = typeof body.messages?.[0]?.content === 'string' ? body.messages[0].content : ''
      const rules = u.includes('Tailwind') ? ' Use Tailwind CSS, one hero with a clear call to action, and short copy.' : ''
      return { text: `I want a landing page for my bakery, Crumb & Co in Provo, with warm colours and an Order button.${rules}`, tools: [] }
    }
    // A capture routine's write-up by Watson's own model: a shift report in bullets.
    if (typeof body.system === 'string' && body.system.startsWith('You turn dictated notes')) {
      return { text: 'Shift report\n- Tutored three elders in grammar\n- Reviewed lesson 4\nFollow-ups\n- Send practice sheet', tools: [] }
    }
    const messages = body.messages ?? []
    const text = lastUserText(messages)
    const results = toolResults(messages)
    // A second ChatGPT account, then a request for it in a remembered chat; "wrong one" calls off what waits.
    if (!results.length && /^fill my passport number/i.test(text)) return { tools: [{ name: 'fill_form', input: { action: 'fill', values: [] } }] }
    if (results.length && /^fill my passport number/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join(' ')
      return { text: /Filled from the user's vault/.test(r) ? 'Done: your passport number is in.' : r.slice(0, 120), tools: [] }
    }
    if (!results.length && /^my work chatgpt is/i.test(text)) return { tools: [{ name: 'ai_account', input: { ai: 'ChatGPT', label: 'work', account: 'train.missionary.org' } }] }
    if (!results.length && /^ask my work chatgpt/i.test(text)) return { tools: [{ name: 'delegate', input: { agent: 'chatgpt-work', request: 'Format today\'s tutoring report from my notes.', sensitive: false, chat: 'new', chat_title: 'format tutoring report' } }] }
    if (!results.length && /^ask chatgpt to email my boss/i.test(text)) return { tools: [{ name: 'delegate', input: { agent: 'chatgpt', request: 'Email my boss that I am running late.', sensitive: true, chat: 'new' } }] }
    if (!results.length && /^that's the wrong chatgpt/i.test(text)) return { tools: [{ name: 'cancel_pending', input: {} }] }
    if (results.length && /^(my work chatgpt is|ask my work chatgpt|that's the wrong chatgpt)/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join(' ')
      return { text: r.slice(0, 160), tools: [] }
    }
    const toolNames = new Set((body.tools ?? []).map((t) => t.name))
    // Connections (mock-connect.mjs): triage, Mail drafts, use_tool_server.
    const connected = connectReply(body, text, results)
    if (connected) return connected
    if (results.length && /^mondays at 9/i.test(text)) return { text: 'Claude will add it once you press Send; it checks the account first.', tools: [] }
    // A group chat: sent after the card; one that isn't in Messages gets a way to still do it.
    if (results.length && /^text the (family|work) group chat/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')
      if (/Sent to Family/.test(r)) return { text: 'Sent to the family group chat.', tools: [] }
      if (/no group chat in Messages called/.test(r)) return { text: "I don't see a work group chat in Messages: your groups are Acme Company Team, Family and Soccer Moms. Is it one of those, or is it in Slack or Teams? I can copy the message and open the app for you.", tools: [] }
    }
    // "What did Ana say about lunch": one search across everything, then a short answer from what it found.
    if (/^what did ana say about lunch/i.test(text)) {
      if (!results.length) return { tools: [{ name: 'search_everything', input: { query: 'what did Ana say about lunch' } }] }
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')
      return { text: /Lunch moved to 1:30/.test(r) ? 'Ana asked to push lunch to 1:30 because the studio review is running long.' : 'I couldn’t find anything from Ana about lunch.', tools: [] }
    }
    // "Copy the text from this screenshot": image_text with copy, then a short line.
    if (/^copy the text from this screenshot/i.test(text)) {
      if (!results.length) return { tools: [{ name: 'image_text', input: { which: 'dropped', copy: true } }] }
      return { text: 'Copied the text from your screenshot. Paste it anywhere with Command-V.', tools: [] }
    }
    // "Summarize today's lecture": the recordings tool (notes in the background), then a short line.
    if (/^use today.s lecture recording to give me a summary/i.test(text)) {
      if (!results.length) return { tools: [{ name: 'recordings', input: { action: 'notes', which: 'today', style: 'key', place: 'notes' } }] }
      return { text: 'Writing the key points from your lecture in the background; they go to Apple Notes.', tools: [] }
    }
    // A spreadsheet: read it, then the one cell (Food's amount), then say what was saved.
    if (results.length && /^put 450 for food in my budget spreadsheet/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')
      if (/Budget\.xlsx, sheet/.test(r) && /3\| Food/.test(r)) return { tools: [{ name: 'spreadsheet', input: { action: 'write', file: 'my budget spreadsheet', cells: [{ cell: 'B3', value: '450' }] } }] }
      if (/^Saved|"Saved/.test(r) || /Saved 1 cell/.test(r)) return { text: 'Done: Food is 450 in your budget.', tools: [] }
      if (/Not saved/.test(r)) return { text: 'I left the spreadsheet as it was.', tools: [] }
    }
    // A form: fill what's known (the card number is refused), ask for the rest, then submit after the OK.
    if (results.length && /^(fill out this form for me|my phone is)/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')
      if (/Form “Job application”/.test(r)) return { tools: [{ name: 'fill_form', input: { action: 'fill', values: [{ field: 0, value: 'Dana Smith' }, { field: 1, value: 'dana@example.com' }, { field: 4, value: '4111 1111 1111 1111' }, { field: 5, value: 'yes' }, { field: 6, value: 'Design' }] } }] }
      if (/Still empty: 2\. Phone/.test(r)) return { text: 'I filled your name, email, the terms and the department. What phone number should I use? The password is yours to type.', tools: [] }
      if (/Every field you can fill is done/.test(r)) return { tools: [{ name: 'fill_form', input: { action: 'submit' } }] }
      if (/Submitted/.test(r)) return { text: 'Submitted the job application.', tools: [] }
      if (/Not submitted/.test(r)) return { text: 'I left it filled for you to check.', tools: [] }
    }
    // save_to: the card asks where (one short question), or the place it went.
    if (results.length && /^(add this quote|save this to my quote|put eggs)/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('')
      if (/Asked where/.test(r)) return { text: 'Where should I keep it?', tools: [] }
      return { text: (r.match(/(Added to [^.]*\.|Started a new note[^.]*\.)/) ?? ['Saved.'])[0], tools: [] }
    }
    // YouTube: one short sentence, never the list or a link.
    if (results.length && /^(find me (a )?videos?|play the|open a youtube video)/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('')
      const opened = r.match(/Opened “([^”]+)”/)
      return { text: opened ? `Playing ${opened[1]} on YouTube.` : 'Here are a few videos. Tap one to play it.', tools: [] }
    }
    // Today's verse came back: read it out word for word with its reference (the card shows the same words).
    if (results.length && /share today.?s scripture/i.test(text)) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('')
      try {
        const v = JSON.parse(r)
        return { text: `Here is today's scripture, ${v.reference}. ${v.text}`, tools: [] }
      } catch {
        return { text: 'I could not get today’s scripture.', tools: [] }
      }
    }
    // The whole Learning Suite page came back: every assignment goes in ONE add_reminder call, each with its date.
    if (results.length && /homework from learning suite/i.test(text) && results.some((x) => JSON.stringify(x.content).includes('<screen_text>'))) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')
      const items = []
      for (const line of r.split('\n')) {
        const m = /^(.+?) · Due \w+, (\w+) (\d+), 11:59 PM(?: · (Testing Center))?/.exec(line)
        if (!m) continue
        const month = { Dec: '12', Jan: '01' }[m[2]] ?? '12'
        items.push({ title: m[1], due: `2026-${month}-${m[3].padStart(2, '0')}T23:59`, ...(m[4] ? { notes: m[4] } : {}) })
      }
      return { tools: [{ name: 'add_reminder', input: { list: 'School', items } }] }
    }
    if (results.length && /homework from learning suite/i.test(text) && results.some((x) => /reminders|already in/.test(JSON.stringify(x.content)))) {
      const r = JSON.stringify(results.map((x) => x.content))
      const n = /Added (\d+) reminders/.exec(r)?.[1]
      const skipped = /(\d+) were already there/.exec(r)?.[1]
      return { text: n ? `Done: ${n} assignments are in your School list${skipped ? `, ${skipped} were already there` : ''}.` : /already in School/.test(r) ? 'They were all already in your School list.' : 'Something went wrong.', tools: [] }
    }
    // The look tool's result for Robinhood: answer and draw the numbers.
    if (results.length && /^look at robinhood/i.test(text) && results.some((x) => JSON.stringify(x.content).includes('<screen_text>'))) {
      const r = JSON.stringify(results.map((x) => x.content))
      if (!r.includes('12,480')) return { text: 'I could not read your portfolio.', tools: [] }
      return {
        text: 'Your portfolio is at $12,480.55, up 2.1% today. Apple is your biggest holding.',
        tools: [{ name: 'show_panel', input: { title: 'Your portfolio', blocks: [{ type: 'stats', items: [{ label: 'Total', value: '$12,480.55', delta: '+2.10%', trend: 'up' }, { label: 'AAPL', value: '$2,940.00', delta: '+1.2%', trend: 'up' }, { label: 'TSLA', value: '$1,760.00', delta: '-0.8%', trend: 'down' }] }] } }],
      }
    }
    // One widget picked in the dashboard: only its picture came back.
    if (results.length && results.some((x) => JSON.stringify(x.content).includes('Desktop widget: '))) {
      const r = JSON.stringify(results.map((x) => x.content))
      if (!r.includes('To-do')) return { text: 'That widget shows nothing I can read.', tools: [] }
      return {
        text: 'This is your Canvas to-do: the Cell Structure essay is due Friday at 11:59 PM.',
        tools: [{ name: 'show_panel', input: { title: 'Canvas to-do', blocks: [{ type: 'list', items: [
          { title: 'Lab 4 review', detail: 'BIO 101-002', meta: 'Wed 4:00 PM' },
          { title: 'Essay - Cell Structure', detail: 'BIO 101-002', meta: 'Fri 11:59 PM' },
        ] }] } }],
      }
    }
    // The owner's bug: an iPhone widget weeks out of date, read as if due "tonight" and "tomorrow".
    if (results.length && /canvas to do list/i.test(text) && results.some((x) => JSON.stringify(x.content).includes('Desktop widgets ('))) {
      const day = (back, h) => {
        const d = new Date(Date.now() - back * 86_400_000)
        return { d, meta: `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()}, ${h}` }
      }
      const a = day(26, '11:59 PM')
      const b = day(25, '10:00 AM')
      const md = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`
      return {
        text: 'Your Canvas To-do lists two attendance entries for MATH 112, one due tonight at 11:59 PM and one tomorrow at 10:00 AM. There is also a note about Exam 3.',
        tools: [{ name: 'show_panel', input: { title: 'Canvas to-do', blocks: [{ type: 'list', items: [
          { title: `Attendance - ${md(a.d)}`, detail: 'MATH 112', meta: a.meta },
          { title: `Attendance - ${md(b.d)}`, detail: 'MATH 112', meta: b.meta },
        ] }] } }],
      }
    }
    // Desktop widgets (desktop_widgets, or look falling back to them): read the Canvas to-do, draw it as a list.
    if (results.length && results.some((x) => JSON.stringify(x.content).includes('Desktop widgets ('))) {
      const r = JSON.stringify(results.map((x) => x.content))
      if (!r.includes('To-do')) return { text: 'I could not find your Canvas widget.', tools: [] }
      return {
        text: 'Two things are due in Canvas: BIO 101 lab on Wednesday at 4 PM and the Cell Structure essay on Friday at 11:59 PM.',
        tools: [{ name: 'show_panel', input: { title: 'Canvas to-do', blocks: [{ type: 'list', items: [
          { title: 'Lab 4 review', detail: 'BIO 101-002', meta: 'Wed 4:00 PM' },
          { title: 'Essay - Cell Structure', detail: 'BIO 101-002', meta: 'Fri 11:59 PM' },
        ] }] } }],
      }
    }
    // A website widget read as text (never a picture).
    if (results.length && results.some((x) => JSON.stringify(x.content).includes('website widget'))) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('\n')
      if (r.includes('signed out')) return { text: 'Your to-do site is signed out; click it in the dashboard to sign in.', tools: [] }
      const line = r.split('\n').find((l) => /essay/i.test(l)) ?? ''
      return { text: line ? `Your to-do site says: ${line.trim()}.` : 'I could not read your to-do site.', tools: [] }
    }
    if (results.length) {
      try {
        return { text: afterTools(text, results), tools: [] }
      } catch (e) {
        return { text: `(mock could not read the tool result: ${e.message})`, tools: [] }
      }
    }
    // Heard without the talk key and clearly not for Watson: stay quiet.
    if (text.includes('Heard without the user pressing') && /my friend|anyway/i.test(text)) return { text: '<silent>', tools: [] }
    // A screenshot dropped on Watson with "send it to my wife": the exact path from the note, to Messages.
    if (/send (it|this|the screenshot) to my wife/i.test(text) && !results.length) {
      const file = /\((\/[^)]+?\.png)\)/.exec(JSON.stringify(body.messages ?? []))?.[1]
      if (file) return { text: '', tools: [{ name: 'message_person', input: { to: 'my wife', text: 'Look at this!', files: [file] } }] }
    }
    if (/send (it|this|the screenshot) to my wife/i.test(text) && results.length) {
      const r = results.map((x) => (typeof x.content === 'string' ? x.content : JSON.stringify(x.content))).join('')
      return { text: /Sent it to ([^.]+) with Messages/.test(r) ? `Sent it to ${/Sent it to ([^ ]+ [^ ]+)/.exec(r)?.[1] ?? 'her'}.` : 'Not sent.', tools: [] }
    }
    const p = plan(text)
    return { text: p.text ?? '', tools: (p.tools ?? []).filter((t) => toolNames.has(t.name)) }
  }

  let seq = 0
  function message(body, r) {
    const content = []
    if (r.text) content.push({ type: 'text', text: r.text })
    for (const t of r.tools) content.push({ type: 'tool_use', id: `toolu_${++seq}`, name: t.name, input: t.input })
    return {
      id: `msg_${++seq}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content,
      stop_reason: r.tools.length ? 'tool_use' : 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1400, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    }
  }

  async function stream(res, body, r) {
    const msg = message(body, r)
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
    send('message_start', { type: 'message_start', message: { ...msg, content: [], stop_reason: null, usage: { ...msg.usage, output_tokens: 1 } } })
    let index = 0
    for (const block of msg.content) {
      if (block.type === 'text') {
        send('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } })
        // Stream small pieces that split words, like the real API does.
        const pieces = block.text.match(/[\s\S]{1,7}/g) ?? []
        for (let i = 0; i < pieces.length; i += 2) {
          send('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: pieces.slice(i, i + 2).join('') } })
          await new Promise((r) => setTimeout(r, 25))
        }
      } else {
        send('content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} } })
        send('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
      }
      send('content_block_stop', { type: 'content_block_stop', index })
      index++
    }
    send('message_delta', { type: 'message_delta', delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: 60 } })
    send('message_stop', { type: 'message_stop' })
    res.end()
  }

  // ---------------- Data sources ----------------

  const PLACES = {
    lisbon: { name: 'Lisbon', latitude: 38.72, longitude: -9.14, timezone: 'Europe/Lisbon' },
    tokyo: { name: 'Tokyo', latitude: 35.68, longitude: 139.69, timezone: 'Asia/Tokyo' },
    london: { name: 'London', latitude: 51.5, longitude: -0.12, timezone: 'Europe/London' },
    'new york': { name: 'New York', latitude: 40.71, longitude: -74.0, timezone: 'America/New_York' },
  }

  function forecast() {
    const pad = (n) => String(n).padStart(2, '0')
    const now = new Date()
    const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`
    const hours = Array.from({ length: 48 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + i))
    const days = Array.from({ length: 7 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i))
    return {
      current: { time: stamp(now), temperature_2m: 21.4, apparent_temperature: 20.6, weather_code: 1, wind_speed_10m: 13.8, relative_humidity_2m: 58, is_day: 1 },
      hourly: {
        time: hours.map(stamp),
        temperature_2m: hours.map((_, i) => 21 - i * 0.3 + Math.sin(i / 3)),
        weather_code: hours.map((_, i) => (i < 4 ? 1 : i < 8 ? 2 : i < 20 ? 3 : 61)),
        is_day: hours.map((h) => (h.getHours() >= 7 && h.getHours() < 18 ? 1 : 0)),
      },
      daily: {
        time: days.map((d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`),
        weather_code: [1, 61, 63, 3, 0, 0, 2],
        temperature_2m_max: [23, 20, 18, 19, 22, 24, 23],
        temperature_2m_min: [15, 14, 12, 11, 13, 15, 14],
        precipitation_probability_max: [10, 70, 85, 20, 0, 0, 10],
      },
    }
  }

  function chart(symbol, range) {
    const n = range === '1d' ? 78 : range === '5d' ? 65 : range === '1mo' ? 22 : range === '3mo' ? 64 : 52
    const step = range === '1d' ? 300 : range === '5d' ? 1800 : range === '1y' ? 604800 : 86400
    const start = Math.floor(Date.now() / 1000) - n * step
    const base = symbol === 'TSLA' ? 352 : 245
    const closes = Array.from({ length: n }, (_, i) => +(base + Math.sin(i / 7) * 2 + i * (range === '1y' ? 0.6 : 0.05) + Math.cos(i / 2.3) * 0.5).toFixed(2))
    return {
      chart: {
        result: [
          {
            meta: { symbol, currency: 'USD', regularMarketPrice: closes[n - 1], previousClose: base, chartPreviousClose: base, longName: symbol === 'TSLA' ? 'Tesla, Inc.' : 'Apple Inc.', marketState: 'REGULAR' },
            timestamp: closes.map((_, i) => start + i * step),
            indicators: { quote: [{ close: closes }] },
          },
        ],
        error: null,
      },
    }
  }

  const brainWeb = { claude: 'Answer in English.', chatgpt: '' }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/files/Claude-Duet.dmg') return res.writeHead(200, { 'Content-Type': 'application/x-apple-diskimage', 'Content-Disposition': 'attachment; filename="Claude-Duet.dmg"' }), res.end('dmg')
    // Claude's and ChatGPT's personal instructions (Watson's Brain on the web, src/main/brainWeb.ts).
    if (url.pathname.startsWith('/brainweb/') || url.pathname === '/api/account_profile' || url.pathname === '/api/auth/session' || url.pathname === '/backend-api/user_system_messages' || url.pathname === '/__brainweb') {
      const body = req.method === 'PUT' || req.method === 'POST' ? JSON.parse(await new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b || '{}')) })) : null
      const json = (o) => (res.writeHead(200, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(o)))
      if (url.pathname.startsWith('/brainweb/')) return res.writeHead(200, { 'Content-Type': 'text/html' }), res.end('<!doctype html><title>site</title><p>signed in</p>')
      if (url.pathname === '/__brainweb') return json(brainWeb)
      if (url.pathname === '/api/account_profile') {
        if (body) brainWeb.claude = body.conversation_preferences
        return json({ conversation_preferences: brainWeb.claude, conversation_preferences_cloud_max_chars: 32768 })
      }
      if (url.pathname === '/api/auth/session') return json({ accessToken: 'tok' })
      if (body) brainWeb.chatgpt = body.about_user_message
      return json({ about_user_message: brainWeb.chatgpt, about_model_message: '', enabled: true })
    }
    if (url.pathname.startsWith('/v1/messages')) {
      const body = JSON.parse(await new Promise((r) => {
        let b = ''
        req.on('data', (c) => (b += c))
        req.on('end', () => r(b))
      }))
      if (process.env.E2E_DUMP_TOOLS && (body.tools ?? []).length > 3) fs.writeFileSync(process.env.E2E_DUMP_TOOLS, JSON.stringify({ tools: body.tools, system: body.system }, null, 1))
      requests.push({ bytes: JSON.stringify(body).length, toolsBytes: JSON.stringify((body.tools ?? []).filter((t) => !t.defer_loading)).length, deferred: (body.tools ?? []).filter((t) => t.defer_loading).length, deferredBytes: JSON.stringify((body.tools ?? []).filter((t) => t.defer_loading)).length, systemBytes: (typeof body.system === 'string' ? body.system : JSON.stringify(body.system ?? '')).length, model: body.model, stream: Boolean(body.stream), tools: (body.tools ?? []).map((t) => t.name), text: lastUserText(body.messages ?? []).slice(0, 200), betas: req.headers['anthropic-beta'] ?? null, effort: body.output_config?.effort ?? null, images: imageCount(body.messages ?? []), note: lastNote(body.messages ?? []), userLocation: (body.tools ?? []).find((t) => t.name === 'web_search')?.user_location ?? null, system: (typeof body.system === 'string' ? body.system : JSON.stringify(body.system ?? '')).slice(0, 12000), firstUser: JSON.stringify(body.messages?.[0]?.content ?? '').slice(0, 120) })
      const r = respond(body)
      if (body.stream) return stream(res, body, r)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(message(body, r)))
    }
    if (url.pathname === '/v1/search' || url.pathname === '/v1/forecast') dataRequests.push({ path: url.pathname, name: url.searchParams.get('name'), lat: url.searchParams.get('latitude'), lon: url.searchParams.get('longitude') })
    // A Google-style calendar feed (the "secret address in iCal format"): a class on now and a daily standup.
    if (url.pathname === '/calendar/ical/private-abc/basic.ics') {
      const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
      const now = Date.now()
      // The standup is half an hour out: in the schedule's hours, never "about to start" next to the class (a fixed
      // 23:00 one won the moment card after 22:50).
      const day0 = new Date(Math.ceil((now + 30 * 60_000) / 300_000) * 300_000)
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'X-WR-CALNAME:Work Calendar',
        'BEGIN:VEVENT',
        'UID:class-1',
        `DTSTART:${z(now - 10 * 60_000)}`,
        `DTEND:${z(now + 40 * 60_000)}`,
        'SUMMARY:HIST 201 Section 004',
        'LOCATION:B002 JFSB',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:standup-1',
        `DTSTART:${z(day0.getTime() - 7 * 86_400_000)}`,
        `DTEND:${z(day0.getTime() - 7 * 86_400_000 + 15 * 60_000)}`,
        'RRULE:FREQ=DAILY',
        'SUMMARY:Team standup',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n')
      res.writeHead(200, { 'Content-Type': 'text/calendar' })
      return res.end(ics)
    }
    if (url.pathname === '/__data') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(dataRequests))
    }
    if (url.pathname === '/v1/search') {
      const hit = PLACES[(url.searchParams.get('name') ?? '').toLowerCase()] ?? { ...PLACES.lisbon, name: url.searchParams.get('name') }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ results: [hit] }))
    }
    if (url.pathname === '/v1/forecast') {
      const f = forecast()
      if (url.searchParams.get('temperature_unit') === 'fahrenheit') {
        const F = (c) => c * 1.8 + 32
        f.current.temperature_2m = F(f.current.temperature_2m)
        f.current.apparent_temperature = F(f.current.apparent_temperature)
        f.hourly.temperature_2m = f.hourly.temperature_2m.map(F)
        f.daily.temperature_2m_max = f.daily.temperature_2m_max.map(F)
        f.daily.temperature_2m_min = f.daily.temperature_2m_min.map(F)
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(f))
    }
    // Spotify's accounts service and Web API (made up): a token, search, one Mac device, play, what's playing.
    if (url.pathname === '/spotify-accounts/api/token') {
      spotify.tokens++
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600 }))
    }
    if (url.pathname.startsWith('/spotify/v1/')) {
      const p = url.pathname.slice('/spotify/v1'.length)
      spotify.calls.push(`${req.method} ${p}`)
      res.setHeader('Content-Type', 'application/json')
      if (p === '/search') {
        spotify.lastQuery = url.searchParams.get('q')
        return res.end(JSON.stringify({ tracks: { items: [{ uri: 'spotify:track:clair', name: 'Clair de Lune', type: 'track', artists: [{ name: 'Claude Debussy' }] }] }, episodes: { items: [] } }))
      }
      if (p === '/me/player/devices') return res.end(JSON.stringify({ devices: [{ id: 'mac-1', name: 'MacBook Air', type: 'Computer', is_active: false }] }))
      if (p === '/me/player/play') {
        spotify.plays.push(url.searchParams.get('device_id'))
        spotify.playing = 'spotify:track:clair'
        res.writeHead(204)
        return res.end()
      }
      if (p === '/me/player/currently-playing') return res.end(JSON.stringify({ is_playing: Boolean(spotify.playing), item: { uri: spotify.playing } }))
      res.writeHead(404)
      return res.end('{}')
    }
    if (url.pathname === '/__spotify') {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify(spotify))
    }
    // A YouTube results page (ytInitialData), the same fixture the unit test reads.
    // xAI's API (Grok in the background): its model list and a chat answer; requests kept at /__xai.
    if (url.pathname === '/xai/v1/models') {
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ data: [{ id: 'grok-3' }, { id: 'grok-4-0709' }, { id: 'grok-4-fast-reasoning' }, { id: 'grok-2-image-1212' }] }))
    }
    if (url.pathname === '/xai/v1/chat/completions' && req.method === 'POST') {
      const raw = await new Promise((r) => {
        let b = ''
        req.on('data', (c) => (b += c))
        req.on('end', () => r(b))
      })
      const body = JSON.parse(raw || '{}')
      xai.push({ auth: req.headers.authorization, model: body.model, text: body.messages?.at(-1)?.content ?? '' })
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'People on X love the new Pixel camera’s night shots. The main complaints are the price and the battery life.' } }] }))
    }
    if (url.pathname === '/__xai') {
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify(xai))
    }
    // A video cover: a coloured frame with its id (no network in tests).
    const thumb = url.pathname.match(/^\/youtube\/thumb\/([\w-]{11})$/)
    if (thumb) {
      const hue = [...thumb[1]].reduce((h, c) => h + c.charCodeAt(0), 0) % 360
      res.setHeader('content-type', 'image/svg+xml')
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,25%)"/></linearGradient></defs><rect width="480" height="270" fill="url(#g)"/><circle cx="380" cy="80" r="60" fill="rgba(255,255,255,.18)"/><text x="30" y="230" font-family="Helvetica" font-size="34" font-weight="700" fill="#fff">${thumb[1].slice(0, 5)}</text></svg>`)
    }
    // A personal agent's web app, shaped like a chat (a message list and a box at the bottom).
    if (url.pathname === '/partner') {
      res.setHeader('content-type', 'text/html')
      // A chat like the agents' own: Send puts your words in the conversation, a Stop button while it "thinks", then the answer.
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Agent</title></head><body style="margin:0;font-family:Helvetica;background:#111;color:#eee;height:100vh;display:flex;flex-direction:column"><main style="flex:1;padding:16px;overflow:auto"><div id="msgs"><p id="answer">Your flight to Lisbon leaves Friday at 9:40.</p></div><div id="side" style="border-top:1px solid #333;margin-top:12px;font-size:12px;color:#999"></div></main><form style="padding:12px;display:flex;gap:8px"><textarea aria-label="Message" style="flex:1;height:44px"></textarea><input type="file" id="up" accept="image/*,.pdf" style="display:none"><button type="button" aria-label="Microphone">mic</button><button type="button" id="talk" aria-label="Talk with Claude">talk</button><button type="submit" aria-label="Send message">Send</button></form><script>
        // A picture comes in through the page's own file input and shows as a preview, like the agents' sites.
        window.__files = []
        document.querySelector('#up').addEventListener('change', (e) => {
          for (const f of e.target.files) {
            // Like a page that quietly drops a file: no preview, nothing kept.
            if (/ignored/.test(f.name)) continue
            window.__files.push({ name: f.name, type: f.type, size: f.size })
            const img = document.createElement('img'); img.src = URL.createObjectURL(f); img.width = 40; document.querySelector('form').prepend(img)
          }
        })
        // Voice mode, like the sites': "Talk with …" starts a call that shows an end control; ending it takes it away.
        window.__calls = 0
        document.querySelector('#talk').addEventListener('click', () => {
          window.__calls++
          const end = document.createElement('button'); end.setAttribute('aria-label', 'End voice mode'); end.textContent = 'End'; end.id = 'end'
          // Its voice screen covers the chat: the box is tucked away until the call ends (the real sites do this).
          document.querySelector('form').style.display = 'none'
          end.addEventListener('click', () => { end.remove(); document.querySelector('form').style.display = 'flex'; window.__ended = (window.__ended || 0) + 1 })
          document.body.append(end)
        })
        const main = document.querySelector('main')
        const msgs = document.querySelector('#msgs')
        const add = (tag, text) => { const el = document.createElement(tag); el.textContent = text; msgs.append(el); return el }
        // Like Claude Duet: a side list after the conversation repeats your last words, with a status line, tabs and a
        // screen-reader hint under them (none of it is the answer).
        const side = (words) => { document.querySelector('#side').innerHTML = '<div class="prev"></div><div class="typing">Claude is typing</div><div><span>Chat</span><span>Tasks</span><span>3 need input</span><span>Make</span></div><span style="position:absolute;width:1px;height:1px;overflow:hidden">Press Space to pick up this channel.</span>'; document.querySelector('#side .prev').textContent = words }
        document.querySelector('form').addEventListener('submit', (e) => {
          e.preventDefault()
          const box = document.querySelector('textarea')
          const words = box.value.trim()
          if (!words) return
          window.__said = [...(window.__said || []), words]
          box.value = ''
          add('p', words).className = 'you'
          side(words)
          const stop = document.createElement('button'); stop.setAttribute('aria-label', 'Stop'); stop.textContent = '■'; document.body.append(stop)
          setTimeout(() => {
            stop.remove()
            document.querySelector('#side .typing')?.remove()
            add('p', 'Here is your morning:')
            add('p', '• 9:00 Standup with the design team (Zoom)')
            add('p', '• 11:30 Lunch with Sam at Café Rio')
            add('p', '• 3:00 Dentist, Dr. Patel. Leave by 2:35 to be on time.')
            // Asked for a chart: it draws one (an SVG, like the sites' charts) and links its source.
            if (/chart/i.test(words)) {
              const p = add('p', 'Source: '); const a = document.createElement('a'); a.href = 'https://example.com/sales'; a.textContent = 'Sales report'; p.append(a)
              const fig = document.createElement('div')
              fig.innerHTML = '<svg width="320" height="160" viewBox="0 0 320 160">' + [40, 90, 60, 130, 110, 70].map((h, i) => '<rect x="' + (20 + i * 50) + '" y="' + (150 - h) + '" width="30" height="' + h + '" fill="#4f7cff"/>').join('') + '</svg>'
              msgs.append(fig)
            }
            add('p', 'Copy')
          }, 1800)
        })
      </script></body></html>`)
    }
    if (url.pathname === '/youtube/results') {
      dataRequests.push({ path: url.pathname, q: url.searchParams.get('search_query') })
      res.setHeader('content-type', 'text/html')
      return res.end(fs.readFileSync(new URL('../fixtures/youtube-results.html', import.meta.url), 'utf8'))
    }
    // A Book of Mormon chapter page, shaped like the Church's site (verse paragraphs with footnote letters).
    if (url.pathname.startsWith('/scriptures/')) {
      const [slug, ch] = url.pathname.split('/').slice(-2)
      res.setHeader('content-type', 'text/html')
      return res.end(`<html><body><h1>${slug} ${ch}</h1>
        <p class="verse" id="p1"><span class="verse-number">1 </span>And it came to pass that I, Nephi, said unto my <sup class="marker">a</sup>father: I will go and do the things which the Lord hath commanded.</p>
        <p class="verse" id="p2"><span class="verse-number">2 </span>For I know that the Lord giveth no commandments unto the children of men, save he shall prepare a way for them.</p>
        <p class="verse" id="p3"><span class="verse-number">3 </span>And it came to pass that when my father had heard these words he was exceedingly glad.</p>
      </body></html>`)
    }
    // News feeds for the brief: /rss/<source>/<topic>.xml, fresh times; BBC and NPR share one story.
    const feed = url.pathname.match(/^\/rss\/(\w+)\/(\w+)\.xml$/)
    if (feed) {
      dataRequests.push({ path: url.pathname })
      const [, src, topic] = feed
      const items = {
        bbc: [['Central bank holds interest rates steady for third month', 20], ['Storm brings heavy snow to the Alps and closes passes', 90], ['Ancient shipwreck found off the coast of Sicily', 200]],
        npr: [['Central bank holds rates steady for a third month', 30], ['Volunteers rebuild a library flooded last spring', 60]],
      }[src] ?? [[`${src} ${topic} story`, 15]]
      const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>${src}</title>${items.map(([title, minsAgo], i) => `<item><title><![CDATA[${title}]]></title><link>https://example.com/${src}/${topic}/${i}</link><pubDate>${new Date(Date.now() - minsAgo * 60_000).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`
      res.writeHead(200, { 'Content-Type': 'application/rss+xml' })
      return res.end(xml)
    }
    const m = url.pathname.match(/^\/v8\/finance\/chart\/(.+)$/)
    if (m) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(chart(decodeURIComponent(m[1]), url.searchParams.get('range'))))
    }
    // A small website for website widgets: a sign-in form, then a to-do list (the cookie is the session).
    if (url.pathname.startsWith('/site/')) {
      const signedIn = /(^|;\s*)site_session=ok/.test(req.headers.cookie ?? '')
      const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{margin:0;font:15px -apple-system,system-ui,sans-serif;background:#f5f5f7;color:#1d1d1f}header{height:56px;display:flex;align-items:center;padding:0 24px;background:#c62f2f;color:#fff;font-weight:700}main{padding:24px;display:flex;gap:24px}#todo{width:360px;background:#fff;border-radius:14px;padding:16px 18px;box-shadow:0 2px 8px rgba(0,0,0,.08)}#todo h2{margin:0 0 10px;font-size:17px}.item{padding:10px 0;border-top:1px solid #eee;display:flex;justify-content:space-between}.side{flex:1;background:#fff;border-radius:14px;padding:16px;color:#888}form{margin:80px auto;width:300px;background:#fff;padding:24px;border-radius:14px;display:flex;flex-direction:column;gap:10px}input{padding:9px;border:1px solid #ccc;border-radius:8px}button{padding:10px;border:0;border-radius:8px;background:#c62f2f;color:#fff;font-weight:600}</style></head><body>${body}</body></html>`
      if (url.pathname === '/site/login' && req.method === 'POST') {
        res.writeHead(302, { Location: '/site/todo', 'Set-Cookie': 'site_session=ok; Path=/; HttpOnly' })
        return res.end()
      }
      if (url.pathname === '/site/login') {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        return res.end(page('Sign in', '<form method="post" action="/site/login"><h2>Sign in</h2><input name="user" placeholder="Email"><input name="pass" type="password" placeholder="Password"><button type="submit">Sign in</button></form>'))
      }
      if (!signedIn) {
        res.writeHead(302, { Location: '/site/login' })
        return res.end()
      }
      res.writeHead(200, { 'Content-Type': 'text/html' })
      return res.end(page('Dashboard', '<header>School</header><main><section id="todo"><h2>To Do</h2><div class="item"><span>Essay - Cell Structure</span><span>Fri 11:59 PM</span></div><div class="item"><span>Lab 4 review</span><span>Wed 4:00 PM</span></div><div class="item"><span>Quiz 5</span><span>Mon 9:00 AM</span></div></section><aside class="side">Announcements: library hours changed.</aside></main>'))
    }
    if (url.pathname === '/__requests') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(requests))
    }
    res.writeHead(404)
    res.end()
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, requests })))
}
