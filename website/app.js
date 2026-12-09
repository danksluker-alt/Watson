// Watson's website. The MacBook is a real 3D object: it opens as it comes in, leans back at the top of the page and
// straightens as you scroll to it, and turns a little toward the pointer; Watson's real panels float around it. Its
// screen plays Watson's moments (a click, a tap or ← → takes over). Below, picture tiles tilt under the pointer, the
// notch's little notes drift by, and your AIs orbit Watson.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const fine = window.matchMedia('(pointer: fine)').matches

// ——— The screen's moments ———
const SCENES = [
  { img: '01-notch-rest', tag: 'The notch', title: 'Watson lives in your notch', text: 'A quiet face beside the camera, your agents next to it. Click to type, or just say “Hey Watson”.', zoom: 1.6 },
  { img: '02-notch-music', tag: 'The notch', title: 'It knows what’s playing', text: 'The cover and a little equalizer. Hover for play, pause and next.', zoom: 1.6 },
  { img: '04-agent-answer', tag: 'Agents', title: 'Ask an agent, keep working', text: '“Hey Claude, plan a weekend in Lisbon.” The answer opens in the notch.', zoom: 1.75 },
  { img: '05-agent-asks', tag: 'Agents', title: 'It asks before it acts', text: 'An agent’s exact question, with its own buttons. Nothing happens until you tap.', zoom: 1.6 },
  { img: '06-call-pick', tag: 'Agents', title: 'Call any agent', text: 'Talk with Watson, Claude, ChatGPT or Gemini.', zoom: 1.8 },
  { img: '07-agent-call', tag: 'Agents', title: 'A real voice call', text: 'Hands-free, right in the notch. Switch agents mid-call.', zoom: 1.8 },
  { img: '08-watson-answer', tag: 'Your Mac', title: 'Answers you can see', text: 'Said out loud, shown in detail.', zoom: 1.55 },
  { img: '09-drop', tag: 'Your Mac', title: 'Drop a file on the notch', text: 'Let go to ask about it, or keep it on the shelf.', zoom: 1.7 },
  { img: '10-dashboard-today', tag: 'Dashboard', title: 'Your day, unfolded', text: 'Music, weather, up next, reminders, news — grown out of the notch.', zoom: 1.22 },
  { img: '12-dashboard-automations', tag: 'Automations', title: 'Routines on autopilot', text: 'Set up by voice or in two clicks.', zoom: 1.22 },
  { img: '11-tuneup', tag: 'Mac health', title: 'Keeps your Mac fast', text: 'Finds what’s slowing it down, fixes only what you tick.', zoom: 1.4 },
]
const STEP_MS = 5200

const stage = document.getElementById('stage')
const screen = document.getElementById('screen')
const scenesEl = document.getElementById('scenes')
const cap = { kicker: document.getElementById('capKicker'), title: document.getElementById('capTitle'), text: document.getElementById('capText') }

const pics = SCENES.map((s, i) => {
  const img = new Image()
  img.src = `img/${s.img}.webp`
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
  stage.style.setProperty('--zoom', reduce ? 1 : s.zoom * (innerWidth < 700 ? 1.3 : 1))
  const box = cap.title.parentElement
  box.classList.add('swap')
  setTimeout(() => {
    cap.kicker.textContent = s.tag
    cap.title.textContent = s.title
    cap.text.textContent = s.text
    box.classList.remove('swap')
  }, at === -1 ? 0 : 180)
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
  if (e.target.closest && e.target.closest('input, textarea')) return
  if (e.key === 'ArrowRight') go(at + 1, true)
  if (e.key === 'ArrowLeft') go(at - 1, true)
})
new IntersectionObserver(([e]) => {
  if (!e.isIntersecting) clearTimeout(timer)
  else if (!paused && at >= 0) restart()
}).observe(screen)

// ——— The 3D rig: scroll leans it, the pointer turns it (smoothed). ———
const rig = document.getElementById('rig')
const scene3d = document.getElementById('scene3d')
const mac = document.getElementById('mac')
const sky = document.querySelector('.sky')
const glare = document.querySelector('.glare')
const target = { x: 0, y: 0 }
const now = { x: 0, y: 0, lean: 18 }
let rigVisible = true
if (fine && !reduce) {
  addEventListener('pointermove', (e) => {
    target.x = (e.clientX / innerWidth) * 2 - 1
    target.y = (e.clientY / innerHeight) * 2 - 1
  })
}
function leanFor() {
  // 18° when the Mac sits low on the page, 0° once its middle reaches the middle of the window.
  const r = scene3d.getBoundingClientRect()
  const mid = r.top + r.height / 2
  const t = Math.min(1, Math.max(0, (mid - innerHeight * 0.5) / (innerHeight * 0.6)))
  return 2 + 16 * t
}
function frame() {
  if (rigVisible) {
    const lean = reduce ? 4 : leanFor()
    now.x += (target.x - now.x) * 0.06
    now.y += (target.y - now.y) * 0.06
    now.lean += (lean - now.lean) * 0.12
    rig.style.setProperty('--rx', `${(now.lean - now.y * 4).toFixed(2)}deg`)
    rig.style.setProperty('--ry', `${(now.x * 9).toFixed(2)}deg`)
    glare.style.setProperty('--gl', `${(now.x * 25).toFixed(1)}deg`)
  }
  // The grid floor fades as you leave the top of the page.
  sky.style.setProperty('--away', Math.min(1, scrollY / (innerHeight * 1.4)).toFixed(3))
  requestAnimationFrame(frame)
}
new IntersectionObserver(([e]) => (rigVisible = e.isIntersecting)).observe(scene3d)
requestAnimationFrame(frame)
// The lid opens once the laptop is on screen.
new IntersectionObserver(
  ([e], o) => {
    if (e.isIntersecting) {
      setTimeout(() => mac.classList.add('open'), reduce ? 0 : 250)
      o.disconnect()
    }
  },
  { threshold: 0.25 },
).observe(scene3d)

// ——— Tiles: rise in, and tilt toward the pointer with a light that follows it. ———
const io = new IntersectionObserver(
  (entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), io.unobserve(e.target))),
  { threshold: 0.12 },
)
document.querySelectorAll('.tile').forEach((t, i) => {
  t.style.transitionDelay = `0s, 0s, ${(i % 4) * 0.07}s, ${(i % 4) * 0.07}s`
  io.observe(t)
  if (!fine || reduce) return
  t.addEventListener('pointermove', (e) => {
    const r = t.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    t.classList.add('tilting')
    t.style.setProperty('--ry', `${((x - 0.5) * 10).toFixed(2)}deg`)
    t.style.setProperty('--rx', `${((0.5 - y) * 10).toFixed(2)}deg`)
    t.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`)
    t.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`)
  })
  t.addEventListener('pointerleave', () => {
    t.classList.remove('tilting')
    t.style.setProperty('--rx', '0deg')
    t.style.setProperty('--ry', '0deg')
  })
})
document.querySelectorAll('.agents-copy, .private, .get').forEach((el) => {
  el.classList.add('rise')
  io.observe(el)
})

// ——— The timer tile counts down. ———
const led = document.getElementById('led')
let left = 24 * 60 + 59
setInterval(() => {
  left = left > 0 ? left - 1 : 25 * 60
  led.textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`
  led.parentElement.querySelector('.ring').style.setProperty('--p', `${((left / (25 * 60)) * 100).toFixed(1)}%`)
}, 1000)

// ——— The MacBook's keyboard: its real rows, key widths in units. ———
const KEY_ROWS = [
  [1.5, ...Array(12).fill(1), 'touch'],
  [...Array(13).fill(1), 1.5],
  [1.5, ...Array(12).fill(1), 1],
  [1.8, ...Array(11).fill(1), 1.8],
  [2.35, ...Array(10).fill(1), 2.35],
  [1, 1, 1, 1.25, 5, 1.25, 1, 'arrows'],
]
document.getElementById('keys').innerHTML = KEY_ROWS.map((row, r) => `<div class="krow${r ? '' : ' fn'}">${row
  .map((k) => (k === 'touch' ? '<i class="touch"></i>' : k === 'arrows' ? '<span class="arrows"><i></i><i></i><i></i><i></i></span>' : `<i style="--k:${k}"></i>`))
  .join('')}</div>`).join('')

// ——— Ribbons: the notch's notes. ———
const logo = (k) => `<img src="img/logos/${k}.svg" alt="" />`
const NOTES_A = [
  `<span class="cover"></span><span class="nt"><b>Golden Hour</b> <small>JVKE</small></span><span class="eq"><i></i><i></i><i></i><i></i></span>`,
  `${logo('claude')}<span class="nt"><b>Claude</b> answered · <small>tap to read</small></span><span class="check">✓</span>`,
  `<span class="ring" style="--p:62%"></span><span class="nt"><b>Focus</b> · 15:32</span>`,
  `${logo('grok')}<span class="nt"><b>Grok</b> · 2 new</span><span class="ndot"></span>`,
  `<span class="icon-dot" style="background:#2c2c2e">⌘</span><span class="nt">Copied · <small>214 characters</small></span>`,
  `<span class="buds"></span><span class="nt"><b>AirPods</b> · 74%</span><span class="bars"><i></i><i></i><i></i><i class="off"></i></span>`,
  `${logo('chatgpt')}<span class="nt"><b>ChatGPT</b> working</span><span class="spin"></span>`,
]
const NOTES_B = [
  `<span class="ndot red"></span><span class="nt"><b>Recording</b> · Design review · 12:04</span>`,
  `${logo('gemini')}<span class="nt"><b>Gemini</b> needs your OK</span><span class="icon-dot" style="background:#ff9f0a;color:#000">!</span>`,
  `<span class="icon-dot" style="background:#1c3b2a;color:#5fe3a1">◉</span><span class="nt">Screenshot saved</span>`,
  `<span class="face"><i></i><i></i></span><span class="nt">“Good morning — 3 things today”</span>`,
  `<span class="icon-dot" style="background:#ff453a">9</span><span class="nt"><b>Design review</b> · in 10 min · <small>Join</small></span>`,
  `${logo('perplexity')}<span class="nt"><b>Perplexity</b> found 6 sources</span>`,
  `<span class="icon-dot" style="background:#30d158;color:#000">✓</span><span class="nt">Added to <b>Groceries</b></span>`,
]
function fill(id, notes) {
  const el = document.getElementById(id)
  // Twice over, so the loop never shows a seam.
  el.innerHTML = [...notes, ...notes, ...notes, ...notes].map((n) => `<div class="notch">${n}</div>`).join('')
}
fill('ribbonA', NOTES_A)
fill('ribbonB', NOTES_B)

// ——— Agents orbit Watson: a tilted ring, nearer logos larger and in front. ———
const orbit = document.querySelector('.orbit')
const logos = [...document.querySelectorAll('#carousel img')]
let orbitOn = false
new IntersectionObserver(([e]) => (orbitOn = e.isIntersecting)).observe(orbit)
const t0 = performance.now()
function spin(t) {
  if (orbitOn || t - t0 < 50) {
    const R = Math.min(220, orbit.clientWidth * 0.42)
    const a0 = reduce ? 0 : (t - t0) / 5200
    logos.forEach((img, i) => {
      const a = a0 + (i / logos.length) * Math.PI * 2
      const x = Math.cos(a) * R
      const z = Math.sin(a)
      const y = z * R * 0.3
      const s = 0.72 + (z + 1) * 0.22
      img.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(3)})`
      img.style.zIndex = z > 0 ? 60 : 10
      img.style.opacity = (0.55 + (z + 1) * 0.225).toFixed(2)
    })
  }
  requestAnimationFrame(spin)
}
requestAnimationFrame(spin)

go(0)
