// The demo: real pictures of Watson on a MacBook screen. Each moment zooms to where it happens (the notch, or the
// whole dashboard), with a short caption. Plays by itself; a click, a tap on the screen or ← → takes over.
const SCENES = [
  { img: '01-notch-rest', tag: 'The notch', title: 'Watson lives in your notch', text: 'A quiet face beside the camera, with your AI agents next to it. Click it to type, or just say “Hey Watson”.', zoom: 1.6 },
  { img: '02-notch-music', tag: 'The notch', title: 'It knows what’s playing', text: 'The album cover and a little equalizer on one side, your agents on the other. Hover for play, pause and next.', zoom: 1.6 },
  { img: '04-agent-answer', tag: 'Agents', title: 'Ask an agent, keep working', text: '“Hey Claude, plan a weekend in Lisbon.” Watson types it into Claude’s own chat in the background. The answer opens in the notch.', zoom: 1.75 },
  { img: '05-agent-asks', tag: 'Agents', title: 'It asks before it acts', text: 'When an agent wants to book, buy or send, you see its exact question and its own buttons. Nothing happens until you tap.', zoom: 1.6 },
  { img: '06-call-pick', tag: 'Agents', title: 'Call any agent', text: 'The live button lets you pick who to talk with: Watson, Claude, ChatGPT or Gemini.', zoom: 1.8 },
  { img: '07-agent-call', tag: 'Agents', title: 'A real voice call, in the notch', text: 'Talk with ChatGPT hands-free, show it your screen, or switch to another agent mid-call.', zoom: 1.8 },
  { img: '08-watson-answer', tag: 'Your Mac', title: 'Answers you can see', text: 'Watson answers out loud and shows the details: a forecast, your calendar, a chart, the steps.', zoom: 1.55 },
  { img: '09-drop', tag: 'Your Mac', title: 'Drop a file on the notch', text: 'Bring a screenshot or a PDF up to the notch. Let go to ask about it, or keep it on the shelf.', zoom: 1.7 },
  { img: '10-dashboard-today', tag: 'Dashboard', title: 'Your day, unfolded', text: 'The dashboard grows out of the notch: music, weather, up next, reminders, news and your AIs at work.', zoom: 1.22 },
  { img: '12-dashboard-automations', tag: 'Automations', title: 'Routines on autopilot', text: 'A morning brief, dark mode at night, Slack closed after work. Set up by voice or in two clicks.', zoom: 1.22 },
  { img: '11-tuneup', tag: 'Mac health', title: 'Keeps your Mac fast', text: 'Watson finds what’s slowing your Mac down and fixes only what you tick.', zoom: 1.4 },
]
const STEP_MS = 5200

const stage = document.getElementById('stage')
const screen = document.getElementById('screen')
const scenesEl = document.getElementById('scenes')
const cap = { kicker: document.getElementById('capKicker'), title: document.getElementById('capTitle'), text: document.getElementById('capText') }
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

// One picture per moment, all stacked; only the current one shows.
const pics = SCENES.map((s, i) => {
  const img = new Image()
  img.src = `img/${s.img}.jpg`
  img.alt = s.title
  img.decoding = 'async'
  if (i > 1) img.loading = 'lazy'
  stage.appendChild(img)
  return img
})
const chips = SCENES.map((s, i) => {
  const b = document.createElement('button')
  b.className = 'scene'
  b.setAttribute('role', 'tab')
  b.innerHTML = `<span>${s.title}</span><i class="bar"><i></i></i>`
  b.addEventListener('click', () => go(i, true))
  scenesEl.appendChild(b)
  return b
})

let at = -1
let timer = null
let paused = false
function go(i, byHand = false) {
  i = (i + SCENES.length) % SCENES.length
  const s = SCENES[i]
  pics.forEach((p, k) => p.classList.toggle('on', k === i))
  chips.forEach((c, k) => {
    c.classList.toggle('on', k === i)
    c.setAttribute('aria-selected', String(k === i))
  })
  // On a phone the screen is small: a closer look (the dashboard still fits).
  stage.style.setProperty('--zoom', reduce ? 1 : s.zoom * (innerWidth < 700 ? 1.3 : 1))
  // Caption: fades out, swaps, fades in.
  const box = cap.title.parentElement
  box.classList.add('swap')
  setTimeout(() => {
    cap.kicker.textContent = s.tag
    cap.title.textContent = s.title
    cap.text.textContent = s.text
    box.classList.remove('swap')
  }, at === -1 ? 0 : 180)
  // Only the row of moments scrolls (scrollIntoView would move the whole page to the demo).
  const c = chips[i]
  scenesEl.scrollTo({ left: c.offsetLeft - (scenesEl.clientWidth - c.offsetWidth) / 2, behavior: reduce || at === -1 ? 'auto' : 'smooth' })
  at = i
  if (byHand) paused = true
  restart()
}
function restart() {
  clearTimeout(timer)
  scenesEl.classList.toggle('paused', paused)
  if (paused) return
  // The bar under the current moment fills while it plays.
  const bar = chips[at].querySelector('.bar i')
  bar.style.transition = 'none'
  bar.style.width = '0%'
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      bar.style.transition = `width ${STEP_MS}ms linear`
      bar.style.width = '100%'
    }),
  )
  timer = setTimeout(() => go(at + 1), STEP_MS)
}

screen.addEventListener('click', () => go(at + 1, true))
document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') go(at + 1, true)
  if (e.key === 'ArrowLeft') go(at - 1, true)
})
// Plays only while the MacBook is on screen.
new IntersectionObserver(([e]) => {
  if (!e.isIntersecting) clearTimeout(timer)
  else if (!paused && at >= 0) restart()
}).observe(screen)

// The laptop opens a touch as it comes into view, and the sections rise in as you scroll.
const mac = document.getElementById('mac')
requestAnimationFrame(() => mac.classList.add('open'))
const io = new IntersectionObserver(
  (entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), io.unobserve(e.target))),
  { threshold: 0.18 },
)
document.querySelectorAll('.feature, .private, .strip, .get').forEach((el) => io.observe(el))

go(0)
