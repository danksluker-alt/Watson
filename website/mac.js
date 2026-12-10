// The MacBook's screen is a live Mac, not a picture: the desktop, the menu bar, the camera notch and Watson's island
// around it, drawn at a MacBook Air's own size (1470 × 956 points, the camera housing 185 × 32) and scaled to the screen.
// The island is built the way the app builds it: a resting notch with Watson's face in the left wing and your agents in
// the right, panels that grow out of it (typing box, Watson's answer, an agent's answer and question, the call picker, a
// call, the drop zone, the dashboard), each pinned at its own width and revealed by the island's shape. Everything can be
// clicked, typed into or dragged; while nobody touches it, the moments play by themselves (the chips below pick one).
import { faceSVG } from './face.js'

export function startMac({ onScene, onIsland, reduce }) {
  const W = 1470
  const H = 956
  const HOUSING = 185
  const CAP = 32

  const AGENTS = {
    watson: { name: 'Watson' },
    claude: { name: 'Claude', logo: 'claude' },
    chatgpt: { name: 'ChatGPT', logo: 'chatgpt' },
    gemini: { name: 'Gemini', logo: 'gemini' },
  }
  const TEAM = ['claude', 'chatgpt', 'gemini']

  const screen = document.getElementById('screen')
  const os = document.getElementById('os')
  const cam = os.querySelector('.cam')
  const isl = os.querySelector('.isl')
  const dfile = os.querySelector('.dfile')

  // ——— The pointer that plays each moment (hidden the moment you touch the Mac), and the "Click the notch" cue ———
  const ghost = document.createElement('div')
  ghost.className = 'ghost'
  ghost.innerHTML = '<svg viewBox="0 0 20 28" aria-hidden="true"><path d="M2 1.5v21.2l5.2-5 3.4 7.8 3.6-1.6-3.3-7.6h7.3z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><i></i>'
  os.appendChild(ghost)
  const hint = document.createElement('div')
  hint.className = 'isl-cue'
  hint.innerHTML = '<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 5l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>Click the notch'
  os.appendChild(hint)
  let touchedNotch = false
  let autoplay = true
  /** Where an element is on the 1470-point Mac (its middle). */
  function spot(el) {
    const o = os.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const k = W / o.width
    return [(r.left + r.width / 2 - o.left) * k, (r.top + r.height / 2 - o.top) * k]
  }
  async function point(target, t, ms = 650) {
    const el = typeof target === 'string' ? isl.querySelector(target) : target instanceof Element ? target : null
    if ((typeof target === 'string' || target instanceof Element) && !el) return sleep(ms, t)
    const [x, y] = el ? spot(el) : target
    if (!ghost.classList.contains('on')) {
      ghost.style.transition = 'none'
      ghost.style.transform = `translate(${x + 140}px, ${y + 260}px)`
      void ghost.offsetWidth
      ghost.style.transition = ''
      ghost.classList.add('on')
    }
    ghost.style.transform = `translate(${x}px, ${y}px)`
    await sleep(ms, t)
  }
  async function tap(t) {
    ghost.classList.remove('tap')
    void ghost.offsetWidth
    ghost.classList.add('tap')
    await sleep(240, t)
  }
  const ghostOff = () => ghost.classList.remove('on', 'tap')
  function cue() {
    hint.classList.toggle('on', !touchedNotch && !autoplay && mode === 'rest' && !hovering)
  }

  // ——— Little drawings ———
  // Watson's face: the one drawing shared with the page (face.js), as Mascot.tsx draws it.
  const face = faceSVG
  const disc = (id, size, cls = '') =>
    id === 'watson' ? face(size, cls) : `<span class="disc ${cls}" style="--ds:${size}px"><img src="img/logos/${AGENTS[id].logo}.svg" alt="" /></span>`
  const orb = (size) => `<canvas class="orb" width="${size * 2}" height="${size * 2}" style="width:${size}px;height:${size}px"></canvas>`
  const I = {
    plus: '<svg viewBox="0 0 16 16"><path d="M8 3.5v9M3.5 8h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    send: '<svg viewBox="0 0 16 16"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mic: '<svg viewBox="0 0 16 16"><rect x="5.5" y="1.8" width="5" height="8.4" rx="2.5" fill="currentColor"/><path d="M3.2 7.6a4.8 4.8 0 0 0 9.6 0M8 12.4v2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    wave: '<svg viewBox="0 0 16 16"><path d="M2 8h.01M5 5.5v5M8 3v10M11 5.5v5M14 8h.01" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    out: '<svg viewBox="0 0 16 16"><path d="M5 11 11 5M6 5h5v5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    x: '<svg viewBox="0 0 16 16"><path d="m5 5 6 6m0-6-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 16 16"><path d="m3.5 8.4 2.8 2.8 6.2-6.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    speaker: '<svg viewBox="0 0 16 16"><path d="M2.5 6h2.2L8 3.3v9.4L4.7 10H2.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8M12.4 4a5.6 5.6 0 0 1 0 8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    side: '<svg viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M10 3.4v9.2" stroke="currentColor" stroke-width="1.3"/></svg>',
    grid: '<svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="4.4" height="4.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="9.1" y="2.5" width="4.4" height="4.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="2.5" y="9.1" width="4.4" height="4.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="9.1" y="9.1" width="4.4" height="4.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>',
    min: '<svg viewBox="0 0 16 16"><path d="M4 8h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    screen: '<svg viewBox="0 0 16 16"><rect x="2" y="2.8" width="12" height="8.4" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6 13.6h4M8 11.4v2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    hang: '<svg viewBox="0 0 16 16"><path d="M1.8 9.2c3.6-3 8.8-3 12.4 0l-1.5 1.8-2.4-1.1V8.1a8 8 0 0 0-4.6 0v1.8l-2.4 1.1z" fill="currentColor"/></svg>',
    up: '<svg viewBox="0 0 16 16"><path d="m4 10 4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    sun: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M3.5 12.5l1.1-1.1M11.4 4.6l1.1-1.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
    sparkle: '<svg viewBox="0 0 16 16"><path d="M8 2.2c.5 2.9 1.4 3.8 4.3 4.3-2.9.5-3.8 1.4-4.3 4.3-.5-2.9-1.4-3.8-4.3-4.3C6.6 6 7.5 5.1 8 2.2Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    tray: '<svg viewBox="0 0 16 16"><path d="M2.5 9.5 4 4h8l1.5 5.5V12a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z M2.5 9.5h3.2l.8 1.5h3l.8-1.5h3.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    prev: '<svg viewBox="0 0 16 16"><path d="M8 4 3 8l5 4zM14 4 9 8l5 4z" fill="currentColor"/></svg>',
    next: '<svg viewBox="0 0 16 16"><path d="m8 4 5 4-5 4zM2 4l5 4-5 4z" fill="currentColor"/></svg>',
    play: '<svg viewBox="0 0 16 16"><path d="M5 3.2 13 8l-8 4.8z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 16 16"><rect x="4" y="3" width="3" height="10" rx="1" fill="currentColor"/><rect x="9" y="3" width="3" height="10" rx="1" fill="currentColor"/></svg>',
    moon: '<svg viewBox="0 0 16 16"><path d="M12.8 10.2A5.6 5.6 0 0 1 5.8 3.2a5.6 5.6 0 1 0 7 7Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    bell: '<svg viewBox="0 0 16 16"><path d="M4 11V7.2a4 4 0 0 1 8 0V11l1.2 1.4H2.8zM6.6 13.8a1.5 1.5 0 0 0 2.8 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  }
  const DOCK = [
    ['Today', I.sun], ['Conversation', '<svg viewBox="0 0 16 16"><path d="M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.3v-2.3H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5 6.6h6M5 8.8h4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>'], ['AI agents', I.sparkle], 0,
    ['Calendar', '<svg viewBox="0 0 16 16"><rect x="2.5" y="3.2" width="11" height="10.3" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.5 6.6h11M5.6 2v2.4M10.4 2v2.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'],
    ['Reminders', '<svg viewBox="0 0 16 16"><path d="m2.5 4.6 1.2 1.2 2-2.2M2.5 10.2l1.2 1.2 2-2.2M8 5h5.5M8 10.6h5.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'],
    ['Notifications', I.bell], ['Clipboard', '<svg viewBox="0 0 16 16"><rect x="3.4" y="2.8" width="9.2" height="11" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6 2.8V2h4v.8M5.8 6.6h4.4M5.8 9.2h4.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'],
    ['Shelf', I.tray], ['Timer', '<svg viewBox="0 0 16 16"><path d="M4 2h8M4 14h8M5 2c0 3.4 6 4.6 6 6s-6 2.6-6 6M11 2c0 3.4-6 4.6-6 6s6 2.6 6 6" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'],
    ['Teleprompter', '<svg viewBox="0 0 16 16"><path d="M3 4h10M3 7h10M3 10h7M3 13h5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'], 0,
    ['Automations', '<svg viewBox="0 0 16 16"><path d="M9 1.8 3.8 9H8l-1 5.2L12.2 7H8z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>'],
    ['Library', '<svg viewBox="0 0 16 16"><path d="M3 3v10M6 3v10M9 3.4l3.4 9.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'], 0,
    ['Settings', '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.6v2M8 12.4v2M1.6 8h2M12.4 8h2M3.5 3.5l1.4 1.4M11.1 11.1l1.4 1.4M3.5 12.5l1.4-1.4M11.1 4.9l1.4-1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'],
  ]
  // The notch's dot-matrix clock (src/shared/dotMatrix.ts: a 5 × 7 font).
  const GLYPH = {
    0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
    1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
    5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
    6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
    7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
    8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
    9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
    ':': ['0', '0', '1', '0', '1', '0', '0'],
  }
  function dotClock(text) {
    const d = 2.6
    let x = 0
    let dots = ''
    for (const ch of text) {
      const g = GLYPH[ch]
      if (!g) continue
      g.forEach((row, y) => [...row].forEach((c, k) => {
        dots += `<circle cx="${(x + k) * d + d / 2}" cy="${y * d + d / 2}" r="${d * 0.38}" ${c === '1' ? '' : 'class="off"'}/>`
      }))
      x += g[0].length + 1
    }
    return `<svg class="dotclock" viewBox="0 0 ${(x - 1) * d} ${7 * d}" style="width:${(x - 1) * d}px;height:${7 * d}px">${dots}</svg>`
  }

  // ——— The island ———
  const views = {}
  // Views live in an inner layer that clips to the island's shape; the island itself draws the shoulders.
  const inner = document.createElement('div')
  inner.className = 'isl-in'
  isl.appendChild(inner)
  function view(name, width, html) {
    let v = views[name]
    if (!v) {
      v = document.createElement('div')
      v.className = `v v-${name}`
      inner.appendChild(v)
      views[name] = v
    }
    v.style.width = `${width}px`
    v.innerHTML = html
    v.dataset.w = width
    return v
  }
  let mode = 'rest'
  let hovering = false
  const rest = { w: HOUSING + 2 * 96, h: CAP }
  function place(v, extra = {}) {
    const w = +v.dataset.w
    const h = Math.max(CAP, v.offsetHeight)
    const open = h > CAP + 8
    isl.style.setProperty('--iw', `${w + (extra.hover ? 10 : 0)}px`)
    isl.style.setProperty('--ih', `${h + (extra.hover ? 4 : 0)}px`)
    isl.dataset.open = open ? '1' : ''
    onIsland?.(w, h)
    cue()
  }
  function show(name, light = '') {
    mode = name
    Object.entries(views).forEach(([k, el]) => el.classList.toggle('on', k === name))
    isl.dataset.mode = name
    isl.dataset.light = light
    place(views[name], { hover: hovering && PEEKS.has(name) })
    cam.style.setProperty('--zoom', zoomFor(name))
    startLoops()
  }
  const PEEKS = new Set(['rest', 'music', 'timer', 'work', 'shelf'])
  // The screen shows the Mac at its true size: wallpaper, menu bar, icons and the notch in a real MacBook's proportions
  // (it used to zoom 1.3–1.7× toward the notch, which made everything look oversized).
  const zoomFor = () => 1

  isl.addEventListener('pointerenter', () => {
    hovering = true
    if (PEEKS.has(mode)) place(views[mode], { hover: true })
    poke()
  })
  isl.addEventListener('wheel', (e) => {
    if (PEEKS.has(mode) && e.deltaY < -4) {
      e.preventDefault()
      user()
      openDash()
    }
  }, { passive: false })
  isl.addEventListener('pointerleave', () => {
    hovering = false
    if (PEEKS.has(mode)) place(views[mode])
  })

  // Rest: Watson's face in the left wing, your agents in the right one.
  function restView() {
    view('rest', rest.w, `<div class="wing l">${face(22, 'door')}</div><div class="wing r">${TEAM.map((a) => `<button class="door" data-agent="${a}" title="${AGENTS[a].name}">${disc(a, 22)}</button>`).join('')}</div>`)
  }
  restView()
  isl.addEventListener('click', (e) => {
    touchedNotch = true
    if (!PEEKS.has(mode)) return
    if (mode === 'music' && e.target.closest('.mcover')) return toggleSong()
    const door = e.target.closest('[data-agent]')
    user()
    openComposer(door ? door.dataset.agent : 'watson')
  })

  // A song: its cover and bars on the left, your agents on the right.
  let playing = true
  let playingShown = false
  function musicView() {
    view('music', HOUSING + 2 * 121, `<div class="wing l"><span class="mcover" title="Golden Hour · JVKE"></span><span class="meq ${playing ? 'on' : ''}"><i></i><i></i><i></i><i></i></span></div><div class="wing r">${TEAM.map((a) => `<span class="door" data-agent="${a}">${disc(a, 22)}</span>`).join('')}</div>`)
  }
  function toggleSong() {
    playing = !playing
    views.music?.querySelector('.meq')?.classList.toggle('on', playing)
    os.querySelectorAll('.mu-play').forEach((b) => (b.innerHTML = playing ? I.pause : I.play))
  }

  // A timer: its ring on the left, the dot-matrix clock on the right.
  let timerEnd = 0
  let timerLen = 0
  function timerView() {
    view('timer', HOUSING + 2 * 96, `<div class="wing l"><span class="tring"></span>${face(22, 'door')}</div><div class="wing r"><span class="mclock"></span></div>`)
    updateTimer()
  }
  function updateTimer() {
    const left = Math.max(0, Math.round((timerEnd - Date.now()) / 1000))
    const txt = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
    const v = views.timer
    if (v.dataset.txt === txt) return
    v.dataset.txt = txt
    v.querySelector('.mclock').innerHTML = dotClock(txt)
    v.querySelector('.tring').style.setProperty('--p', `${((left / timerLen) * 100).toFixed(1)}%`)
  }

  // An agent working in the background: its logo with a turning ring, "Working" on the other side.
  function workView(agent) {
    view('work', HOUSING + 2 * 96, `<div class="wing l"><span class="busy">${disc(agent, 22)}</span></div><div class="wing r"><span class="worktxt">Working<i></i><i></i><i></i></span></div>`)
  }

  // ——— Typing to Watson (or to one of your agents) ———
  let to = 'watson'
  let attached = null
  const IDEAS = ['Weather in Lisbon', 'Set a timer for 5 minutes', 'Play some music', 'Ask Claude to plan a weekend in Lisbon']
  function openComposer(recipient = 'watson', text = '') {
    to = recipient
    const who = AGENTS[to].name
    const v = view('comp', 560, `
<div class="cp-row">
  <input class="cp-in" type="text" maxlength="160" spellcheck="false" autocomplete="off" placeholder="${to === 'watson' ? 'Ask me anything…' : `Ask ${who}…`}" aria-label="Ask ${who}" />
  <span class="to-sw" role="radiogroup" aria-label="Send to">${['watson', ...TEAM].map((a) => `<button class="to ${a === to ? 'on' : ''}" data-to="${a}" title="${AGENTS[a].name}" role="radio" aria-checked="${a === to}">${disc(a, 20)}</button>`).join('')}</span>
</div>
${attached ? `<div class="cp-files"><span class="chip-file"><i class="pdf"></i>${attached}<button class="unfile" title="Remove">${I.x}</button></span></div>` : ''}
<div class="cp-ideas">${(attached ? ['What should I fix in this?', 'Summarize it'] : IDEAS).map((t) => `<button class="idea">${t}</button>`).join('')}</div>
<div class="cp-bar"><span class="dest">${disc(to, 16)}<span>To ${who}</span></span><span class="sp"></span><button class="rb" title="Talk" data-act="mic">${I.mic}</button><button class="rb" title="Live talk" data-act="live">${I.wave}</button><button class="rb send" title="Send" data-act="send">${I.send}</button></div>`)
    const input = v.querySelector('.cp-in')
    input.value = text
    syncSend(v)
    show('comp', 'listen')
    setTimeout(() => focusIn(input), 60)
    return input
  }
  function syncSend(v) {
    const input = v.querySelector('.cp-in')
    v.querySelector('.send').classList.toggle('ready', !!input.value.trim() || !!attached)
  }
  isl.addEventListener('input', (e) => {
    if (e.target.matches('.cp-in')) syncSend(views.comp)
  })
  isl.addEventListener('keydown', (e) => {
    if (e.target.matches('.cp-in') && e.key === 'Enter') sendComposer()
    if (e.target.matches('.reply-in') && e.key === 'Enter' && e.target.value.trim()) {
      const text = e.target.value.trim()
      const agent = e.target.dataset.agent
      user()
      if (agent) agentFlow(agent, text)
      else watsonFlow(text)
    }
  })
  isl.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b || PEEKS.has(mode)) return
    user()
    if (b.matches('.to')) {
      const input = views.comp.querySelector('.cp-in')
      openComposer(b.dataset.to, input.value)
    } else if (b.matches('.idea')) {
      const input = views.comp.querySelector('.cp-in')
      input.value = b.textContent
      sendComposer()
    } else if (b.matches('.unfile')) {
      attached = null
      openComposer(to, views.comp.querySelector('.cp-in').value)
    } else if (b.dataset.act === 'send') sendComposer()
    else if (b.dataset.act === 'mic') listenDemo()
    else if (b.dataset.act === 'live') openPick()
    else if (b.dataset.act === 'close') goRest()
    else if (b.dataset.act === 'dash') openDash()
    else if (b.dataset.act === 'out') goRest()
  })
  function sendComposer() {
    const input = views.comp?.querySelector('.cp-in')
    if (!input) return
    const text = input.value.trim() || (attached ? 'What should I fix in this?' : '')
    if (!text) return
    if (to === 'watson') watsonFlow(text)
    else agentFlow(to, text)
  }
  // The mic: "listening" with the bars, then the words appear as if heard.
  async function listenDemo() {
    const t = ++token
    const v = views.comp
    const input = v.querySelector('.cp-in')
    v.classList.add('hearing')
    input.value = ''
    input.placeholder = 'Listening…'
    await sleep(900, t)
    await typeInto(input, 'What’s the weather in Lisbon this weekend?', t, 38)
    await sleep(500, t)
    v.classList.remove('hearing')
    sendComposer()
  }

  // ——— Watson's own answers ———
  function header(name, status, cls = '') {
    return `<div class="ph ${cls}">${name === 'Watson' ? orb(30) : disc(name, 32)}<div class="ph-t"><b>${name === 'Watson' ? 'Watson' : AGENTS[name].name}</b>${status ? `<small>${status}</small>` : ''}</div><span class="sp"></span>${name === 'Watson' ? `<button class="ib" title="Stop talking">${I.speaker}</button><button class="ib" title="Watson on the side">${I.side}</button><button class="ib" title="Dashboard" data-act="dash">${I.grid}</button><button class="ib" title="Minimize" data-act="close">${I.min}</button>` : `<button class="ib" title="Open ${AGENTS[name].name}" data-act="out">${I.out}</button>`}<button class="ib" title="Close" data-act="close">${I.x}</button></div>`
  }
  async function watsonFlow(text) {
    const t = ++token
    const said = text.replace(/</g, '&lt;')
    const file = attached
    attached = null
    view('think', 680, `${header('Watson', '')}<p class="asked">“${said}”</p><p class="thinking">Thinking<i></i><i></i><i></i></p>`)
    show('think', 'think')
    await sleep(1100, t)
    const q = text.toLowerCase()
    const min = q.match(/(\d+)\s*(?:min|minute)/)
    if (file) return answer(t, [`Read ${file}`], 'Three things would make it stronger:', resumeCard())
    if (/weather|rain|temperature|forecast|sunny|cold|hot\b/.test(q)) {
      const city = (text.match(/in ([A-Z][\wÀ-ÿ]+(?: [A-Z][\wÀ-ÿ]+)?)/) || [, 'Lisbon'])[1]
      return answer(t, [`Checked the weather in ${city}`], `It’s 71° and mostly sunny in ${city} right now. Rain moves in over the weekend, so bring an umbrella.`, weatherCard(city))
    }
    if (/timer|focus/.test(q) || (min && !/remind/.test(q))) {
      const m = min ? Math.min(90, +min[1]) : 10
      await answer(t, [`Started a ${m} minute timer`], `Timer set for ${m} minute${m === 1 ? '' : 's'}.`)
      await sleep(2200, t)
      return startTimer(m)
    }
    if (/remind|reminder|add .* to (my )?(list|groceries)|to-?do/.test(q)) {
      const what = (text.match(/remind me to (.+?)(?: at | tomorrow| tonight|$)/i) || [, 'Call the bank'])[1]
      return answer(t, ['Added to Reminders'], `Okay, I’ll remind you to ${what.replace(/[.?!]$/, '')}.`, remindCard(what))
    }
    if (/play|music|song|spotify/.test(q)) {
      await answer(t, ['Playing on Spotify'], 'Playing Golden Hour by JVKE.')
      await sleep(1800, t)
      playing = true
      playingShown = true
      musicView()
      return show('music')
    }
    if (/dashboard|my day|today|schedule/.test(q)) return openDash()
    if (/\bcall\b|talk to/.test(q)) return openPick()
    const agent = TEAM.find((a) => q.includes(a)) || (/plan|research|write|draft|trip|book|compare|code/.test(q) ? 'claude' : null)
    if (agent) {
      await answer(t, [`Asked ${AGENTS[agent].name}`], `I asked ${AGENTS[agent].name}. I’ll show you the answer when it’s ready.`)
      await sleep(1500, t)
      return agentFlow(agent, text.replace(new RegExp(`^(hey |ask )?${agent},?\\s*(to )?`, 'i'), ''), true)
    }
    return answer(t, [], 'This Watson lives on a website, so it only knows a few tricks: try the weather, a timer, music, a reminder, or ask Claude to plan a weekend. On your Mac, it can do the rest.')
  }
  async function answer(t, steps, reply, card = '') {
    view('answer', 680, `${header('Watson', '')}${steps.map((s) => `<p class="step">${I.check}<span>${s}</span></p>`).join('')}<p class="reply">${reply}</p>${card}<label class="reply-box"><input class="reply-in" type="text" placeholder="Reply…" aria-label="Reply to Watson" /></label>`)
    show('answer', 'done')
    await sleep(10, t)
  }
  function weatherCard(city) {
    const hours = [['Now', 70, 's'], ['11AM', 70, 's'], ['12PM', 70, 's'], ['1PM', 70, 's'], ['2PM', 69, 's'], ['3PM', 69, 's'], ['4PM', 68, 's'], ['5PM', 67, 'c'], ['6PM', 66, 'c'], ['7PM', 65, 'c'], ['8PM', 64, 'c'], ['9PM', 63, 'c']]
    const days = [['Today', 59, 73, 's', 0.32, 0.92], ['Thu', 57, 68, 'r', 0.22, 0.7], ['Fri', 54, 64, 'r', 0.08, 0.52], ['Sat', 52, 66, 'c', 0, 0.6], ['Sun', 55, 72, 's', 0.14, 0.86]]
    const ic = (k) => `<i class="wx ${k}"></i>`
    return `<div class="wcard"><div class="w-top"><div><b class="w-city">${city}</b><span class="w-temp">71°</span></div><div class="w-sky">${ic('s big')}<b>Partly Cloudy</b><span>H:73° L:59°</span></div></div>
<p class="w-more">Feels like 69° · Humidity 58% · Wind 14 mph · 10% rain</p>
<div class="w-hours">${hours.map(([h, d, k]) => `<span><small>${h}</small>${ic(k)}<b>${d}°</b></span>`).join('')}</div>
<div class="w-days">${days.map(([d, lo, hi, k, a, b]) => `<div><b>${d}</b>${ic(k)}<small>${lo}°</small><span class="w-bar"><i style="left:${a * 100}%;right:${(1 - b) * 100}%"></i></span><b>${hi}°</b></div>`).join('')}</div></div>`
  }
  function remindCard(what) {
    const items = [what.replace(/[.?!]$/, ''), 'Return library books', 'Renew passport']
    return `<div class="rcard"><b class="r-head">Reminders</b>${items.map((x, i) => `<div class="r-row ${i ? '' : 'new'}"><i></i><span>${x.charAt(0).toUpperCase() + x.slice(1)}</span>${i ? '' : '<small>Today, 5:00 PM</small>'}</div>`).join('')}</div>`
  }
  function resumeCard() {
    return `<div class="tcard"><ol><li><b>Lead with results.</b> “Grew sign-ups 38% in two quarters” beats “Responsible for growth.”</li><li><b>Cut the summary</b> to two lines; recruiters skim the first six seconds.</li><li><b>One page.</b> The 2016 internship can go.</li></ol></div>`
  }

  // ——— An agent's answer, its question, a call ———
  const REPLIES = {
    plan: '<p><b>Friday</b>: check in at Memmo Alfama, sunset at Miradouro de Santa Luzia, dinner at Taberna Sal Grosso.</p><p><b>Saturday</b>: tram 28 to Belém, pastéis at Pastéis de Belém, LX Factory, fado in Alfama at night.</p><p><b>Sunday</b>: Sintra day trip (Pena Palace, then Quinta da Regaleira), late dinner in Príncipe Real.</p><p>Estimated total: about €850 for two, flights not included.</p>',
    email: '<p><b>Subject:</b> Quick update on the launch</p><p>Hi team — we’re on track for Thursday. Design is final, QA signs off tomorrow, and the press note goes out at 9 AM. Shout if anything’s blocking you.</p><p>— Dan</p>',
    booked: '<p>Done — a table for 2 on <b>Friday at 8:30 PM</b> at Taberna Sal Grosso. Confirmation <b>#4821</b>. I added it to your calendar.</p>',
  }
  function replyFor(text) {
    const q = text.toLowerCase()
    if (/email|draft|write/.test(q)) return REPLIES.email
    if (/lisbon|trip|weekend|plan|travel/.test(q)) return REPLIES.plan
    return `<p>This is where ${'{name}'}’s own answer appears, typed in its own chat on your Mac while you keep working. On this website it only knows one trick: ask it to <b>plan a weekend in Lisbon</b>.</p>`
  }
  async function agentFlow(agent, text, skipWork = false) {
    const t = ++token
    const q = text.toLowerCase()
    if (!skipWork || mode !== 'work') {
      workView(agent)
      show('work', 'work')
    }
    await sleep(2400, t)
    if (/book|reserve|table/.test(q)) return askView(agent, t)
    agentAnswer(agent, text, replyFor(text).replace('{name}', AGENTS[agent].name))
  }
  function agentAnswer(agent, asked, html, status = 'Answered') {
    view('agent', 520, `${header(agent, status, 'ok')}${asked ? `<p class="quote">“${asked.replace(/</g, '&lt;')}”</p>` : ''}<div class="acard">${html}</div><div class="reply-row"><input class="reply-in" data-agent="${agent}" type="text" placeholder="Reply to ${AGENTS[agent].name}" aria-label="Reply to ${AGENTS[agent].name}" /><button class="rb" title="Talk">${I.mic}</button></div>`)
    show('agent', 'done')
  }
  function askView(agent, t) {
    const v = view('ask', 520, `${header(agent, 'Needs you', 'needs')}<p class="ctx">I found a table for two on Friday evening. The restaurant holds it for 15 minutes.</p><p class="q">Reserve a table for 2 on Friday at 8:30 PM at Taberna Sal Grosso?</p><div class="ask-btns"><button class="ab quiet" data-ans="no">Not now</button><button class="ab go" data-ans="yes">Reserve</button></div><div class="reply-row"><input class="reply-in" data-agent="${agent}" type="text" placeholder="Reply to ${AGENTS[agent].name}" aria-label="Reply to ${AGENTS[agent].name}" /><button class="rb" title="Talk">${I.mic}</button></div>`)
    v.dataset.agent = agent
    show('ask', 'ask')
    return sleep(1, t)
  }
  isl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ans]')
    if (!b) return
    user()
    const t = ++token
    if (b.dataset.ans === 'no') return goRest()
    reserve(t).catch(() => {})
  })
  async function reserve(t) {
    const agent = views.ask.dataset.agent
    const b = views.ask.querySelector('.ab.go')
    b.classList.add('pressing')
    b.innerHTML = '<span class="mspin"></span>'
    await sleep(900, t)
    agentAnswer(agent, 'Book a table for two at Taberna Sal Grosso on Friday', REPLIES.booked, 'Done')
  }

  // The live button: who to talk with. The ring fills, then it calls by itself.
  let pickSel = 'claude'
  function openPick() {
    const t = ++token
    pickSel = 'claude'
    view('pick', 520, `<div class="pk-row">${['watson', ...TEAM].map((a) => `<button class="pk ${a === pickSel ? 'on' : ''}" data-pick="${a}"><span class="pk-ring"></span>${disc(a, 40)}<small>${AGENTS[a].name}</small></button>`).join('')}</div>`)
    show('pick', 'listen')
    sleep(1700, t).then(() => startCall(pickSel), () => {})
  }
  isl.addEventListener('click', (e) => {
    const p = e.target.closest('[data-pick]')
    if (p) {
      user()
      startCall(p.dataset.pick)
    }
    const sw = e.target.closest('[data-switch]')
    if (sw) {
      user()
      startCall(sw.dataset.switch, true)
    }
    const c = e.target.closest('[data-call]')
    if (c) {
      user()
      if (c.dataset.call === 'end') endCall()
      if (c.dataset.call === 'mute') c.classList.toggle('muted')
      if (c.dataset.call === 'screen') {
        c.classList.add('sent')
        setTimeout(() => c.classList.remove('sent'), 1600)
      }
    }
  })
  let callStart = 0
  let callWith = 'chatgpt'
  function startCall(agent, keepTime = false) {
    ++token
    callWith = agent
    if (!keepTime) callStart = Date.now()
    view('call', 500, `<div class="call">${disc(agent, 34, 'who')}<div class="call-t"><b>${AGENTS[agent].name}</b><small class="call-time">0:00</small></div><span class="dots">${'<i></i>'.repeat(5)}</span><span class="call-sw">${['watson', ...TEAM].map((a) => `<button class="${a === agent ? 'on' : ''}" data-switch="${a}" title="${AGENTS[a].name}">${disc(a, 22)}</button>`).join('')}</span><button class="cb" data-call="screen" title="Show my screen">${I.screen}</button><button class="cb" data-call="mute" title="Mute">${I.mic}</button><button class="cb end" data-call="end" title="Hang up">${I.hang}</button></div>`)
    show('call', 'listen')
  }
  async function endCall() {
    const t = ++token
    const s = Math.round((Date.now() - callStart) / 1000)
    view('call', 500, `<div class="call ended">${disc(callWith, 34, 'who')}<div class="call-t"><b>Call ended</b><small>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</small></div></div>`)
    show('call')
    await sleep(1800, t)
    goRest()
  }

  // ——— The drop zone: drag Resume.pdf from the desktop onto the notch ———
  function dropView(side = '') {
    view('drop', 460, `<div class="dz"><div class="half ${side === 'l' ? 'hot' : ''}" data-side="l"><span class="dz-ic">${I.sparkle}</span><b>${side === 'l' ? 'Let go to ask' : 'Ask about it'}</b></div>${face(26, 'eager')}<div class="half ${side === 'r' ? 'hot' : ''}" data-side="r"><span class="dz-ic">${I.plus}</span><b>${side === 'r' ? 'Let go to keep' : 'Shelf'}</b></div></div>`)
    if (mode !== 'drop') show('drop', 'drop')
    else place(views.drop)
  }
  let drag = null
  const fileHome = { x: 1040, y: 66 }
  function setFile(x, y) {
    dfile.style.left = `${x}px`
    dfile.style.top = `${y}px`
  }
  setFile(fileHome.x, fileHome.y)
  const unit = () => (screen.getBoundingClientRect().width / W) * zoomNow()
  const zoomNow = () => parseFloat(getComputedStyle(cam).getPropertyValue('--zoom')) || 1
  function sideAt(x, y) {
    if (Math.abs(x + 44 - W / 2) > 330 || y > 220) return ''
    return x + 44 < W / 2 ? 'l' : 'r'
  }
  dfile.addEventListener('pointerdown', (e) => {
    user()
    ++token
    dfile.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, fx: parseFloat(dfile.style.left), fy: parseFloat(dfile.style.top), side: '' }
    dfile.classList.add('dragging')
    e.preventDefault()
  })
  dfile.addEventListener('pointermove', (e) => {
    if (!drag) return
    const u = unit()
    const x = drag.fx + (e.clientX - drag.x) / u
    const y = drag.fy + (e.clientY - drag.y) / u
    setFile(x, y)
    const near = Math.abs(x + 44 - W / 2) < 430 && y < 300
    const side = sideAt(x, y)
    if (near && (mode !== 'drop' || side !== drag.side)) dropView(side)
    else if (!near && mode === 'drop') goRest()
    drag.side = side
  })
  dfile.addEventListener('pointerup', () => {
    if (!drag) return
    const side = drag.side
    drag = null
    dfile.classList.remove('dragging')
    fileBack()
    if (side) landed(side)
    else if (mode === 'drop') goRest()
  })
  function fileBack() {
    dfile.classList.add('home')
    setFile(fileHome.x, fileHome.y)
    setTimeout(() => dfile.classList.remove('home'), 600)
  }
  async function landed(side) {
    const t = ++token
    if (side === 'l') {
      attached = 'Resume.pdf'
      openComposer('watson')
      return
    }
    view('shelf', HOUSING + 2 * 96, `<div class="wing l"><i class="pdf"></i></div><div class="wing r"><span class="worktxt">On the shelf</span></div>`)
    show('shelf', 'done')
    await sleep(2600, t)
    goRest()
  }

  // ——— The dashboard, grown out of the notch ———
  const reminders = ['Return library books', 'Renew passport', 'Send invoice to Acme']
  let focusEnd = 0
  function openDash() {
    ++token
    const now = new Date()
    const hr = now.getHours()
    const hello = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'
    const day = now.toLocaleDateString('en-US', { weekday: 'long' })
    const date = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
    view('dash', 820, `
<div class="db-band"><span class="db-title">${I.sun}Today</span><span class="sp"></span><button class="ib" data-act="close" title="Put away">${I.up}</button></div>
<div class="db-hero">${face(44, 'bigface')}<div><h3>${hello}</h3><p>${date}</p></div><span class="sp"></span><span class="tool-dot" title="Focus">${I.moon}</span><span class="tool-dot" title="Notifications">${I.bell}</span><span class="tool-dot" title="Edit">${I.grid}</span><span class="tstack">${TEAM.map((a) => disc(a, 34)).join('')}</span></div>
<div class="db-grid">
  <div class="card mu"><span class="mu-art"></span><b>Golden Hour</b><small>JVKE</small><div class="mu-ctl"><button title="Previous">${I.prev}</button><button class="mu-play" title="Play or pause">${playing ? I.pause : I.play}</button><button title="Next">${I.next}</button></div></div>
  <div class="card wx-card"><b>Lisbon</b><span class="big">71°</span><i class="wx s"></i><span>Partly Cloudy<br />H:73° L:59°</span></div>
  <div class="card day"><div><b class="wd">${day.toUpperCase()}</b><span class="tm">${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span></div><span class="dn">${now.getDate()}</span><p><i></i>Design review<span>11:30 AM</span></p></div>
  <div class="card focus"><b>Focus</b><span class="f-ring"><span class="f-left"></span></span><div class="f-btns"><button data-focus="25" class="on">25 min</button><button data-focus="5">5</button></div></div>
  <div class="card next wide"><small class="ch">Up next</small><p><i style="--c:#0a84ff"></i>Design review<span>11:30 AM</span></p><p><i style="--c:#30d158"></i>Lunch with Ana<span>1:00 PM</span></p><p><i style="--c:#ff9f0a"></i>Gym<span>6:30 PM</span></p></div>
  <div class="card rem"><small class="ch">Reminders <span class="cnt">${reminders.length}</span></small><div class="rlist">${reminders.map((r, i) => `<button class="ritem" data-rem="${i}"><i></i><span>${r}</span></button>`).join('')}</div><p class="alldone">All done ✨</p></div>
  <div class="card news"><b class="nh"><span>N</span>News</b><p>Central bank holds interest rates steady for third month</p><small>BBC News · 20 min</small></div>
</div>
<div class="db-bottom"><div class="dock">${DOCK.map((d) => (d ? `<span class="dk ${d[0] === 'Today' ? 'on' : ''}" title="${d[0]}">${d[1]}</span>` : '<i class="sep"></i>')).join('')}</div><label class="db-ask">${face(20)}<input class="db-in" type="text" placeholder="Ask Watson…" aria-label="Ask Watson" /><span class="mic">${I.mic}</span></label></div>`)
    syncFocus()
    show('dash')
  }
  function tickReminder(r) {
    if (!r || r.classList.contains('done')) return
    r.classList.add('done')
    setTimeout(() => {
      r.remove()
      const left = views.dash.querySelectorAll('.ritem').length
      views.dash.querySelector('.cnt').textContent = left || ''
      views.dash.querySelector('.rem').classList.toggle('empty', !left)
    }, 700)
  }
  isl.addEventListener('click', (e) => {
    const r = e.target.closest('[data-rem]')
    if (r && !r.classList.contains('done')) {
      user()
      tickReminder(r)
    }
    const f = e.target.closest('[data-focus]')
    if (f) {
      user()
      startTimer(+f.dataset.focus, true)
    }
    if (e.target.closest('.mu-play')) {
      user()
      toggleSong()
    }
  })
  isl.addEventListener('keydown', (e) => {
    if (e.target.matches('.db-in') && e.key === 'Enter' && e.target.value.trim()) {
      user()
      watsonFlow(e.target.value.trim())
    }
  })
  function syncFocus() {
    const v = views.dash
    if (!v) return
    const left = Math.max(0, Math.round((focusEnd - Date.now()) / 1000))
    const ring = v.querySelector('.f-ring')
    ring.style.setProperty('--p', `${focusEnd ? (left / timerLen) * 100 : 100}%`)
    ring.classList.toggle('run', left > 0)
    v.querySelector('.f-left').textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''
  }

  function startTimer(minutes, fromDash = false) {
    timerLen = minutes * 60
    timerEnd = Date.now() + timerLen * 1000
    if (fromDash) {
      focusEnd = timerEnd
      syncFocus()
      return
    }
    timerView()
    show('timer')
  }
  function goRest(cancel = true) {
    if (cancel) ++token
    attached = null
    if (timerEnd > Date.now()) {
      timerView()
      show('timer')
    } else if (playingShown) {
      musicView()
      show('music')
    } else show('rest')
  }
  // Click the desktop, or press Esc: the panel goes away, like clicking away from the real one.
  os.querySelector('.wall').addEventListener('click', () => {
    if (!PEEKS.has(mode)) {
      user()
      goRest()
    }
  })
  os.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !PEEKS.has(mode)) {
      user()
      goRest()
    }
  })

  // ——— Typing, scripted and by hand, presses the MacBook's own keys ———
  function focusIn(input) {
    if (!autoplay) input.focus({ preventScroll: true })
  }
  const CODE = { ' ': 'Space', ',': 'Comma', '.': 'Period', '?': 'Slash', '/': 'Slash', "'": 'Quote', '’': 'Quote', '-': 'Minus', ';': 'Semicolon' }
  const codeOf = (ch) => (/[a-z]/i.test(ch) ? `Key${ch.toUpperCase()}` : /\d/.test(ch) ? `Digit${ch}` : CODE[ch])
  function press(code, shift = false) {
    const k = document.querySelector(`.keys [data-code="${code}"]`)
    if (!k) return
    k.classList.add('down')
    setTimeout(() => k.classList.remove('down'), 110)
    if (shift) press('ShiftLeft')
  }
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('#os')) press(e.code)
  })
  async function typeInto(input, text, t, ms = 55) {
    for (const ch of text) {
      await sleep(ms + Math.random() * ms * 0.8, t)
      input.value += ch
      press(codeOf(ch), /[A-Z?]/.test(ch))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }

  // ——— Little lives: the faces blink and look at the pointer, the orb turns, the clocks tick ———
  function blink() {
    os.querySelectorAll('.mface').forEach((f) => f.classList.add('blink'))
    setTimeout(() => os.querySelectorAll('.mface.blink').forEach((f) => f.classList.remove('blink')), 140)
    setTimeout(blink, 2600 + Math.random() * 3800)
  }
  setTimeout(blink, 1800)
  function poke() {
    const f = isl.querySelector('.v.on .mface')
    if (!f) return
    f.classList.remove('hop')
    void f.offsetWidth
    f.classList.add('hop')
  }
  let px = -1
  let py = -1
  screen.addEventListener('pointermove', (e) => {
    px = e.clientX
    py = e.clientY
  })
  screen.addEventListener('pointerleave', () => (px = -1))

  let loops = false
  let visible = true
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    if (visible) startLoops()
  }).observe(screen)
  let lastTick = 0
  function startLoops() {
    if (loops || !visible) return
    loops = true
    requestAnimationFrame(loop)
  }
  const orbPts = Array.from({ length: 140 }, (_, i) => {
    const y = 1 - (i / 139) * 2
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.39996
    return [Math.cos(a) * r, y, Math.sin(a) * r]
  })
  function drawOrbs(t) {
    os.querySelectorAll('.v.on canvas.orb').forEach((c) => {
      const g = c.getContext('2d')
      const s = c.width
      const fast = mode === 'think'
      const a = t / (fast ? 520 : 2600)
      g.clearRect(0, 0, s, s)
      for (const [x, y, z] of orbPts) {
        const rx = x * Math.cos(a) - z * Math.sin(a)
        const rz = x * Math.sin(a) + z * Math.cos(a)
        const k = (rz + 1.4) / 2.4
        g.fillStyle = `rgba(${Math.round(200 + 55 * k)},${Math.round(210 + 45 * k)},255,${(0.25 + 0.75 * k).toFixed(2)})`
        g.beginPath()
        g.arc(s / 2 + rx * s * 0.42, s / 2 + y * s * 0.42, s * 0.018 * (0.6 + k), 0, Math.PI * 2)
        g.fill()
      }
    })
  }
  function loop(t) {
    if (!visible) {
      loops = false
      return
    }
    drawOrbs(t)
    // Eyes follow the pointer while it's on the screen.
    os.querySelectorAll('.v.on .mface .eyes').forEach((g) => {
      let dx = 0
      let dy = 0
      if (px >= 0) {
        const r = g.closest('.mface').getBoundingClientRect()
        dx = Math.max(-1, Math.min(1, (px - (r.left + r.width / 2)) / 300)) * 5
        dy = Math.max(-1, Math.min(1, (py - (r.top + r.height / 2)) / 300)) * 3.5
      }
      g.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`
    })
    if (t - lastTick > 250) {
      lastTick = t
      tick()
    }
    requestAnimationFrame(loop)
  }
  function tick() {
    if (mode === 'timer') {
      if (timerEnd <= Date.now()) {
        timerEnd = 0
        goRest()
      } else updateTimer()
    }
    if (mode === 'call') {
      const s = Math.round((Date.now() - callStart) / 1000)
      const el = views.call.querySelector('.call-time')
      if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
    }
    if (mode === 'dash') syncFocus()
    if (focusEnd && focusEnd <= Date.now()) focusEnd = 0
    clock.textContent = new Date().toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/,/g, '')
  }
  const clock = os.querySelector('.mb-clock')

  // ——— Fitting the 1470-point Mac to the screen ———
  function fit() {
    os.style.setProperty('--s', (screen.offsetWidth / W).toFixed(5))
  }
  new ResizeObserver(fit).observe(screen)
  fit()

  // ——— The moments: each plays by itself until you touch the Mac, then it's yours ———
  let token = 0
  const STOP = Symbol('stop')
  const sleep = (ms, t) => new Promise((res, rej) => setTimeout(() => (t === token ? res() : rej(STOP)), reduce ? Math.min(ms, 400) : ms))
  function user() {
    ghostOff()
    if (autoplay) {
      autoplay = false
      onScene(-1, true)
      cue()
    }
  }
  const NOTCH = [W / 2, 18]
  const SCENES = [
    { tag: 'The notch', chip: 'Meet it', icon: 'notch', title: 'Watson lives in your notch', text: 'Its face sits by the camera, your AI agents beside it. Point at the notch and it wakes up; click it and it opens.', ms: 7600,
      run: async (t) => {
        playingShown = false; timerEnd = 0; show('rest')
        await point([W / 2 + 120, 300], t, 900)
        await point(NOTCH, t, 900); hovering = true; place(views.rest, { hover: true }); poke(); await sleep(1300, t)
        await tap(t); hovering = false; openComposer('watson'); await sleep(2600, t)
        await point([W / 2 + 160, 420], t, 700); goRest(false)
      } },
    { tag: 'Just ask', chip: 'Ask Watson', icon: 'chat', title: 'Type, or just say it', text: 'Click the notch and ask. Try “weather in Lisbon”, “set a timer for 5 minutes”, or “play some music”.', ms: 9400,
      run: async (t) => { await point(NOTCH, t); await tap(t); const input = openComposer('watson'); await point([W / 2 + 150, 300], t, 500); await typeInto(input, 'What’s the weather in Lisbon this weekend?', t); await sleep(500, t); watsonFlow(input.value) } },
    { tag: 'Your agents', chip: 'Ask an agent', icon: 'spark', title: 'Ask an agent, keep working', text: 'Click Claude’s face in the notch and ask. It types into Claude’s own chat in the background; the answer opens right here.', ms: 9600,
      run: async (t) => { show('rest'); await sleep(300, t); await point('.v-rest [data-agent="claude"]', t, 800); await tap(t); const input = openComposer('claude'); await point([W / 2 + 160, 300], t, 500); await typeInto(input, 'Plan a weekend in Lisbon for two', t); await sleep(500, t); agentFlow('claude', input.value) } },
    { tag: 'Your agents', chip: 'Approve', icon: 'check', title: 'It asks before it acts', text: 'The agent’s exact question, with its own buttons. Nothing happens until you press one.', ms: 7400,
      run: async (t) => { askView('claude', t); await sleep(1500, t); await point('.v-ask .ab.go', t, 900); await tap(t); await reserve(t) } },
    { tag: 'Your agents', chip: 'Call', icon: 'phone', title: 'Call any agent', text: 'Pick who to talk with, or wait and it calls the last one. Switch to another agent mid-call.', ms: 8400,
      run: async (t) => { openPick(); await point('.v-pick [data-pick="claude"]', t, 900) } },
    { tag: 'Your Mac', chip: 'Drop a file', icon: 'file', title: 'Drop a file on the notch', text: 'Drag a file up to the notch: the left side asks about it, the right side keeps it on a shelf.', ms: 10400,
      run: async (t) => {
        goRest(false); await sleep(300, t)
        await point([fileHome.x + 44, fileHome.y + 40], t, 800); await tap(t)
        dfile.classList.add('glide')
        const path = [[960, 110], [860, 96], [760, 60], [680, 40]]
        for (const [x, y] of path) { setFile(x, y); point([x + 44, y + 40], t, 1).catch(() => {}); await sleep(430, t); const s = sideAt(x, y); if (Math.abs(x + 44 - W / 2) < 430 && y < 300) dropView(s) }
        await sleep(700, t); dfile.classList.remove('glide'); setFile(fileHome.x, fileHome.y); fileBack()
        attached = 'Resume.pdf'; const input = openComposer('watson'); await point([W / 2 + 160, 320], t, 500)
        await typeInto(input, 'What should I fix in this?', t); await sleep(500, t); watsonFlow(input.value)
      } },
    { tag: 'Glanceable', chip: 'Music', icon: 'music', title: 'It knows what’s playing', text: 'The cover and a little equalizer beside the camera. Click the cover to pause, again to play.', ms: 7000,
      run: async (t) => { playing = true; playingShown = true; musicView(); show('music'); await sleep(1200, t); await point('.v-music .mcover', t, 800); await tap(t); toggleSong(); await sleep(1400, t); await tap(t); toggleSong(); await point([W / 2 + 200, 360], t, 700) } },
    { tag: 'Dashboard', chip: 'Dashboard', icon: 'grid', title: 'Your day, unfolded', text: 'Pull down on the notch and your day grows out of it: music, weather, up next, reminders. Tick one off.', ms: 9000,
      run: async (t) => { await point(NOTCH, t, 700); await tap(t); openDash(); await sleep(1600, t); await point('.v-dash .ritem', t, 900); await tap(t); tickReminder(views.dash.querySelector('.ritem')); await sleep(1400, t); await point([W / 2 + 300, 760], t, 700) } },
    { tag: 'Glanceable', chip: 'Timer', icon: 'timer', title: 'Timers in the notch', text: 'A dot-matrix clock beside the camera, counting down while you work.', ms: 6000,
      run: async (t) => { playingShown = false; ghostOff(); startTimer(25) } },
  ]
  let at = -1
  async function play(i, byHand) {
    at = (i + SCENES.length) % SCENES.length
    const t = ++token
    if (byHand) autoplay = false
    onScene(at, !autoplay)
    if (at !== 5) dfile.classList.remove('glide')
    try {
      await SCENES[at].run(t)
    } catch (err) {
      if (err !== STOP) throw err
    }
  }
  let next = null
  function schedule() {
    clearTimeout(next)
    if (!autoplay) return
    next = setTimeout(() => {
      if (!autoplay) return
      if (!visible) return schedule()
      play(at + 1).then(schedule)
    }, SCENES[at].ms)
  }
  play(0).then(schedule)
  return {
    scenes: SCENES,
    go: (i) => {
      clearTimeout(next)
      play(i, true)
    },
    step: (d) => {
      clearTimeout(next)
      play(at + d, true)
    },
    resume: () => {
      autoplay = true
      cue()
      clearTimeout(next)
      play(at + 1).then(schedule)
    },
  }
}
