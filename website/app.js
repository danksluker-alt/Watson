// Watson's website. The MacBook is a real 3D object: it opens as it comes in, leans back at the top of the page and
// straightens as you scroll to it, and turns a little toward the pointer; Watson's real panels float around it. Its
// screen plays Watson's moments (a click, a tap or ← → takes over). Below, picture tiles tilt under the pointer, the
// notch's little notes drift by, and your AIs orbit Watson.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const fine = window.matchMedia('(pointer: fine)').matches

import { startMac } from './mac.js'
import { KEYS } from './keys.js'
import { wakeFaces } from './face.js'
import { startDemos, startHero, BUDS } from './demos.js'

// ——— The screen: a live Mac (mac.js). Its moments play by themselves; a chip, a click or a key makes it yours. ———
const scenesEl = document.getElementById('scenes')
const cap = { kicker: document.getElementById('capKicker'), title: document.getElementById('capTitle'), text: document.getElementById('capText') }
let shown = -1
let chips = []
// Moment buttons: each plays one thing the notch does on the MacBook's screen.
const ICONS = {
  notch: '<path d="M3 6.5h4.2a1 1 0 0 1 1 .8l.2 1a1.6 1.6 0 0 0 1.6 1.2h4a1.6 1.6 0 0 0 1.6-1.2l.2-1a1 1 0 0 1 1-.8H21" /><rect x="3" y="4" width="18" height="16" rx="3" />',
  chat: '<path d="M5 18.5V6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H9z" />',
  spark: '<path d="M12 3.5l1.9 5 5 1.9-5 1.9-1.9 5-1.9-5-5-1.9 5-1.9z" /><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />',
  check: '<path d="M12 3.5l7 2.6v5.3c0 4.2-3 7.6-7 9.1-4-1.5-7-4.9-7-9.1V6.1z" /><path d="M8.8 12.2l2.2 2.2 4.2-4.4" />',
  phone: '<path d="M6.6 4.5l2.3-.6 1.6 3.9-1.8 1.4a10 10 0 0 0 6.1 6.1l1.4-1.8 3.9 1.6-.6 2.3a2 2 0 0 1-2.1 1.5A15.5 15.5 0 0 1 5.1 6.6a2 2 0 0 1 1.5-2.1z" />',
  file: '<path d="M7 3.5h6.5L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5A1.5 1.5 0 0 1 7 3.5z" /><path d="M13 3.5V8h5M12 17v-5.5M9.8 13.6L12 11.4l2.2 2.2" />',
  music: '<path d="M9 17.5V6l10-2v11.5" /><circle cx="6.8" cy="17.5" r="2.3" /><circle cx="16.8" cy="15.5" r="2.3" />',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.8" /><rect x="13" y="4" width="7" height="7" rx="1.8" /><rect x="4" y="13" width="7" height="7" rx="1.8" /><rect x="13" y="13" width="7" height="7" rx="1.8" />',
  timer: '<circle cx="12" cy="13" r="7.5" /><path d="M12 9v4l2.5 2M10 2.8h4" />',
}
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[k] || ''}</svg>`
// How much of the screen the close-up keeps in frame: more while a wide panel is open (fractions of 1470 × 956).
const span = { w: 0, h: 0, tw: 0, th: 0 }
const playBtn = document.getElementById('playAll')
const mac = startMac({
  reduce,
  onScene: (i, paused) => {
    scenesEl.classList.toggle('paused', paused)
    playBtn.hidden = !paused
    if (i < 0) return
    caption(i)
  },
  onIsland: (w, h) => {
    // A little room around the panel (less on a phone, where the panel already takes the width).
    const m = innerWidth < 700 ? 24 : 90
    span.tw = (w + m) / 1470
    span.th = (h + 70) / 956
  },
})
playBtn.addEventListener('click', () => {
  playBtn.hidden = true
  scenesEl.classList.remove('paused')
  mac.resume()
})
chips = mac.scenes.map((s, i) => {
  const b = document.createElement('button')
  b.className = 'scene'
  b.setAttribute('role', 'tab')
  b.title = s.title
  b.innerHTML = `${icon(s.icon)}<span>${s.chip}</span><i class="bar"><i></i></i>`
  b.addEventListener('click', () => (zoomIn(), mac.go(i)))
  scenesEl.appendChild(b)
  return b
})
caption(0)
function caption(i) {
  if (!chips.length) return
  const s = mac.scenes[i]
  chips.forEach((c, k) => {
    c.classList.toggle('on', k === i)
    c.setAttribute('aria-selected', String(k === i))
  })
  const bar = chips[i].querySelector('.bar i')
  bar.style.transition = 'none'
  bar.style.width = '0%'
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      bar.style.transition = `width ${s.ms}ms linear`
      bar.style.width = '100%'
    }),
  )
  if (i === shown) return
  const box = cap.title.parentElement
  box.classList.add('swap')
  setTimeout(() => {
    cap.kicker.textContent = s.tag
    cap.title.textContent = s.title
    cap.text.textContent = s.text
    box.classList.remove('swap')
  }, shown === -1 ? 0 : 180)
  const c = chips[i]
  scenesEl.scrollTo({ left: c.offsetLeft - (scenesEl.clientWidth - c.offsetWidth) / 2, behavior: reduce || shown === -1 ? 'auto' : 'smooth' })
  shown = i
}
document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, textarea')) return
  if (e.key === 'ArrowRight') mac.step(1)
  if (e.key === 'ArrowLeft') mac.step(-1)
})

// ——— The 3D rig: scroll leans it, the pointer turns it (smoothed). ———
const rig = document.getElementById('rig')
const scene3d = document.getElementById('scene3d')
const mac3d = document.getElementById('mac')
const sky = document.querySelector('.sky')
const glare = document.querySelector('.glare')
const target = { x: 0, y: 0 }
const now = { x: 0, y: 0, lean: 18 }
let rigVisible = true
let onScreen = false
const screenEl = document.getElementById('screen')
screenEl.addEventListener('pointerenter', () => (onScreen = true))
screenEl.addEventListener('pointerleave', () => (onScreen = false))
if (fine && !reduce) {
  addEventListener('pointermove', (e) => {
    target.x = (e.clientX / innerWidth) * 2 - 1
    target.y = (e.clientY / innerHeight) * 2 - 1
  })
}
// The demo is pinned under the menu while you scroll through it (styles.css .demo-pin): how far it has come up the
// page (1 = still low, 0 = pinned) and how far you've scrolled while it's pinned (0…1, the camera's way in).
const demoEl = document.getElementById('demo')
const pinEl = document.getElementById('demoPin')
const pinTop = () => parseFloat(getComputedStyle(pinEl).top) || 0
function leanFor() {
  // 18° while the Mac sits low on the page, 2° once it's pinned.
  const t = Math.min(1, Math.max(0, (demoEl.getBoundingClientRect().top - pinTop()) / (innerHeight * 0.7)))
  return 2 + 16 * t
}
// How close the camera is (mac3d.js focus): the whole MacBook as it arrives, the notch close up after half a screen of
// scrolling (and from then on, while the moments play).
const ZOOM_SCROLL = 0.45
function focusFor() {
  const p = (pinTop() - demoEl.getBoundingClientRect().top) / (innerHeight * ZOOM_SCROLL)
  return Math.min(1, Math.max(0, p))
}
// A moment picked while the whole MacBook shows scrolls on to the close-up first.
function zoomIn() {
  if (reduce || focusFor() > 0.95) return
  const y = scrollY + demoEl.getBoundingClientRect().top - pinTop() + innerHeight * ZOOM_SCROLL + 2
  scrollTo({ top: y, behavior: 'smooth' })
}
let fz = reduce ? 1 : 0
function frame() {
  if (rigVisible) {
    const lean = reduce ? 4 : leanFor()
    // While you use the Mac it holds almost still, so clicks land where you aim.
    fz = reduce ? 1 : fz + (focusFor() - fz) * 0.12
    // Close up, the pointer turns it far less (a small turn moves the notch a lot).
    const calm = (onScreen ? 0.18 : 1) * (1 - 0.8 * fz)
    span.w += (span.tw - span.w) * 0.08
    span.h += (span.th - span.h) * 0.08
    gl?.focus(fz, span.w, span.h)
    scene3d.classList.toggle('close', fz > 0.35)
    now.x += (target.x * calm - now.x) * 0.06
    now.y += (target.y * calm - now.y) * 0.06
    now.lean += (lean - now.lean) * 0.12
    gl?.pose(now.lean, now.x, now.y)
    rig.style.setProperty('--rx', `${(now.lean - now.y * 4).toFixed(2)}deg`)
    rig.style.setProperty('--ry', `${(now.x * 9).toFixed(2)}deg`)
    glare.style.setProperty('--gl', `${(now.x * 25).toFixed(1)}deg`)
    // The key light: highlights slide across the aluminium as the Mac turns.
    mac3d.style.setProperty('--lx', `${(50 + now.x * 38).toFixed(1)}%`)
    mac3d.style.setProperty('--ly', `${(30 + now.y * 20).toFixed(1)}%`)
  }
  // The grid floor fades as you leave the top of the page.
  sky.style.setProperty('--away', Math.min(1, scrollY / (innerHeight * 1.4)).toFixed(3))
  requestAnimationFrame(frame)
}
new IntersectionObserver(([e]) => (rigVisible = e.isIntersecting)).observe(scene3d)
requestAnimationFrame(frame)
// The real thing: a WebGL MacBook (mac3d.js) with the live screen mounted on its lid. Loaded after the page; if WebGL
// isn't there (or anything fails) the drawn CSS laptop above stays.
let gl = null
import('./mac3d.js')
  .then(({ startMac3d }) => {
    gl = startMac3d({ host: scene3d, screenEl, reduce })
    if (!gl) return
    scene3d.classList.add('gl')
    if (mac3d.classList.contains('open')) gl.open()
  })
  .catch((err) => console.warn('3D MacBook unavailable', err))
// The lid opens once the laptop is on screen.
new IntersectionObserver(
  ([e], o) => {
    if (e.isIntersecting) {
      setTimeout(() => (mac3d.classList.add('open'), gl?.open()), reduce ? 0 : 250)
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
    t.style.setProperty('--ry', `${((x - 0.5) * 7).toFixed(2)}deg`)
    t.style.setProperty('--rx', `${((0.5 - y) * 6).toFixed(2)}deg`)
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

// ——— The MacBook's keyboard: its real rows and legends; keys press as you type into the Mac. ———
// [legend, width in units, code, corner] — legend "a|b" puts a over b (shifted symbols), corner l/r pins words to a side.
function keycap([label, w, code, corner]) {
  if (code === 'touch') return `<i class="kc touch" style="--k:${w}"></i>`
  const two = label.includes('|') && label.length > 1
  const cut = label.indexOf('|', 1)
  const [a, b] = two ? [label.slice(0, cut), label.slice(cut + 1)] : [label, '']
  const cls = corner === 'g' ? 'glyph' : corner === 'm' ? 'mod' : corner ? `word ${corner}` : two ? 'two' : ''
  const text = two ? `<b>${a}</b><b>${b}</b>` : `<b>${a}</b>`
  return `<i class="kc ${cls}" style="--k:${w}" data-code="${code}">${text}</i>`
}
const arrows = '<span class="arrows"><i class="kc" data-code="ArrowUp"><b>▲</b></i><i class="kc" data-code="ArrowLeft"><b>◀</b></i><i class="kc" data-code="ArrowDown"><b>▼</b></i><i class="kc" data-code="ArrowRight"><b>▶</b></i></span>'
document.getElementById('keys').innerHTML = KEYS.map((row, r) => `<div class="krow${r ? '' : ' fn'}">${row.map((k) => (k === 'arrows' ? arrows : keycap(k))).join('')}</div>`).join('')

// ——— Ribbons: the notch's notes. ———
const logo = (k) => `<img src="img/logos/${k}.svg" alt="" />`
const NOTES_A = [
  `<span class="cover"></span><span class="nt"><b>Golden Hour</b> <small>JVKE</small></span><span class="eq"><i></i><i></i><i></i><i></i></span>`,
  `${logo('claude')}<span class="nt"><b>Claude</b> answered · <small>tap to read</small></span><span class="check">✓</span>`,
  `<span class="ring" style="--p:62%"></span><span class="nt"><b>Focus</b> · 15:32</span>`,
  `${logo('grok')}<span class="nt"><b>Grok</b> · 2 new</span><span class="ndot"></span>`,
  `<span class="icon-dot" style="background:#2c2c2e">⌘</span><span class="nt">Copied · <small>214 characters</small></span>`,
  `${BUDS}<span class="nt"><b>AirPods</b> · 74%</span><span class="bars"><i></i><i></i><i></i><i class="off"></i></span>`,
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
// Every face on the page is the app's own drawing (face.js), blinking now and then; the big ones watch the pointer.
// The moments cards play little demos (demos.js) while they're on screen.
startDemos({ reduce })
startHero({ reduce })
const faces = wakeFaces(document, { reduce })
// A big face hops and smiles (eyes squint up) when the pointer comes over it, or on a tap.
for (const f of faces.filter((f) => f.classList.contains('giant') || f.classList.contains('huge'))) {
  const hop = () => {
    if (reduce || f.classList.contains('hop')) return
    f.classList.add('hop')
    setTimeout(() => f.classList.remove('hop'), 700)
  }
  f.addEventListener('pointerenter', hop)
  f.addEventListener('click', hop)
}
// Headings, labels and lines of text rise in as they come into view (a section's parts one after another).
const rv = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), rv.unobserve(e.target))), { threshold: 0.2, rootMargin: '0px 0px -6% 0px' })
document.querySelectorAll('main section h2, main section .pill-tag, main section h2 + p, .private .chips, .get .cta').forEach((el) => {
  if (el.closest('.caption, .hero')) return
  const sib = [...el.parentElement.children].filter((c) => c.matches('h2, .pill-tag, p, .chips, .cta'))
  el.style.setProperty('--rd', `${Math.max(0, sib.indexOf(el)) * 0.08}s`)
  el.classList.add('rv')
  rv.observe(el)
})
// The hero's gradient words shimmer once on arrival.
setTimeout(() => document.querySelectorAll('.hero .grad').forEach((g) => g.classList.add('in')), reduce ? 0 : 500)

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


// ——— Up close: the lid turns very slowly (a breath of a sway, a little lean as you scroll past), and the steps under it
// follow the story playing in the notch. ———
{
  const rig = document.getElementById('cuRig')
  const steps = [...document.querySelectorAll('#cuSteps li')]
  const screen = document.querySelector('.cu-screen')
  screen?.addEventListener('demo-step', (e) => steps.forEach((li, i) => li.classList.toggle('on', i === e.detail)))
  if (rig) {
    let seen = false
    const p = { x: 0, y: 0 }
    const box = rig.parentElement
    new IntersectionObserver(([e]) => (seen = e.isIntersecting)).observe(box)
    if (fine && !reduce) {
      box.addEventListener('pointermove', (e) => {
        const r = box.getBoundingClientRect()
        p.x = ((e.clientX - r.left) / r.width) * 2 - 1
        p.y = ((e.clientY - r.top) / r.height) * 2 - 1
      })
      box.addEventListener('pointerleave', () => (p.x = p.y = 0))
    }
    const cur = { rx: 9, ry: 0 }
    const tick = (t) => {
      requestAnimationFrame(tick)
      if (!seen) return
      const r = box.getBoundingClientRect()
      const k = Math.min(1, Math.max(-1, (r.top + r.height / 2 - innerHeight / 2) / innerHeight))
      const rx = reduce ? 7 : 7 + k * 6 + Math.sin(t / 3900) * 0.8 - p.y * 1.5
      const ry = reduce ? 0 : Math.sin(t / 5200) * 4 + p.x * 3
      cur.rx += (rx - cur.rx) * 0.06
      cur.ry += (ry - cur.ry) * 0.06
      rig.style.setProperty('--rx', `${cur.rx.toFixed(2)}deg`)
      rig.style.setProperty('--ry', `${cur.ry.toFixed(2)}deg`)
    }
    requestAnimationFrame(tick)
  }
}
