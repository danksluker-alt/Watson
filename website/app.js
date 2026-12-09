// Watson's website. The MacBook is a real 3D object: it opens as it comes in, leans back at the top of the page and
// straightens as you scroll to it, and turns a little toward the pointer; Watson's real panels float around it. Its
// screen plays Watson's moments (a click, a tap or ← → takes over). Below, picture tiles tilt under the pointer, the
// notch's little notes drift by, and your AIs orbit Watson.
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const fine = window.matchMedia('(pointer: fine)').matches

import { startMac } from './mac.js'
import { KEYS } from './keys.js'
import { wakeFaces } from './face.js'

// ——— The screen: a live Mac (mac.js). Its moments play by themselves; a chip, a click or a key makes it yours. ———
const scenesEl = document.getElementById('scenes')
const cap = { kicker: document.getElementById('capKicker'), title: document.getElementById('capTitle'), text: document.getElementById('capText') }
let shown = -1
let chips = []
const mac = startMac({
  reduce,
  onScene: (i, paused) => {
    scenesEl.classList.toggle('paused', paused)
    if (i < 0) return
    caption(i)
  },
})
chips = mac.scenes.map((s, i) => {
  const b = document.createElement('button')
  b.className = 'scene'
  b.setAttribute('role', 'tab')
  b.innerHTML = `<span>${s.title}</span><i class="bar"><i></i></i>`
  b.addEventListener('click', () => mac.go(i))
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
    // While you use the Mac it holds almost still, so clicks land where you aim.
    const calm = onScreen ? 0.18 : 1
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
// Every face on the page is the app's own drawing (face.js), blinking now and then; the big ones watch the pointer.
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
  if (el.id === 'capTitle' || el.closest('.hero')) return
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

