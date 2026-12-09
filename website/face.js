// Watson's face, drawn exactly as the app's Mascot.tsx draws it: a cream shell, a shield-shaped glass visor, two phosphor
// eyes and a small lamp. One drawing for the Mac's screen and for the page around it, so they never differ.
export const VISOR = 'M24 31 H76 Q87 31 87 42 V54 Q87 73 50 75 Q13 73 13 54 V42 Q13 31 24 31 Z'
let fid = 0
export function faceSVG(size, cls = '') {
  const id = `wf${++fid}`
  return `<span class="mface ${cls}" style="--fs:${size}px" aria-hidden="true"><svg viewBox="0 0 100 100">
<defs>
<radialGradient id="${id}s" cx="38%" cy="28%" r="80%"><stop offset="0" stop-color="#f4efe2"/><stop offset=".55" stop-color="#f4efe2" stop-opacity=".93"/><stop offset="1" stop-color="#b9ae95"/></radialGradient>
<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1a12"/><stop offset="1" stop-color="#020604"/></linearGradient>
<linearGradient id="${id}h" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<filter id="${id}w" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="1.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<clipPath id="${id}c"><path d="${VISOR}"/></clipPath>
<pattern id="${id}l" width="2" height="1.6" patternUnits="userSpaceOnUse"><rect width="2" height=".6" fill="#000"/></pattern>
</defs>
<g class="mh">
<ellipse cx="50" cy="50" rx="45" ry="45" fill="url(#${id}s)"/>
<ellipse cx="50" cy="50" rx="44.4" ry="44.4" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width=".9"/>
<path d="M10 50 Q50 58 90 50" fill="none" stroke="#000" stroke-opacity=".07" stroke-width=".8"/>
<circle cx="9.5" cy="50" r="1.2" fill="#000" opacity=".12"/><circle cx="90.5" cy="50" r="1.2" fill="#000" opacity=".12"/>
<circle class="lamp" cx="74" cy="19" r="2.6"/>
<path d="${VISOR}" fill="url(#${id}g)"/>
<g clip-path="url(#${id}c)">
<rect class="scr" x="13" y="31" width="74" height="44"/>
<g class="eyes" filter="url(#${id}w)"><rect class="eye" x="32" y="41" width="12" height="17" rx="5.5"/><rect class="eye" x="56" y="41" width="12" height="17" rx="5.5"/></g>
${size >= 30 ? `<rect x="13" y="31" width="74" height="44" fill="url(#${id}l)" opacity=".5"/>` : ''}
</g>
<path d="${VISOR}" fill="none" stroke="#000" stroke-opacity=".4" stroke-width=".8"/>
<rect x="22" y="33.5" width="56" height="7" rx="3.5" fill="url(#${id}h)"/>
</g></svg></span>`
}

const SIZE = { huge: 64, giant: 116 }
/**
 * Every `<span class="face">` placeholder on the page becomes the real face. Faces blink now and then (each on its own
 * timer, never in step), and the big ones look toward the pointer, as the app's face does.
 */
export function wakeFaces(root = document, { reduce = false } = {}) {
  const faces = []
  for (const el of root.querySelectorAll('span.face')) {
    const size = SIZE[[...el.classList].find((c) => SIZE[c])] || Number(el.dataset.size) || 24
    const tmp = document.createElement('div')
    tmp.innerHTML = faceSVG(size, [...el.classList].filter((c) => c !== 'face').join(' '))
    const f = tmp.firstElementChild
    f.classList.add('face-on-page')
    el.replaceWith(f)
    faces.push(f)
  }
  if (reduce) return faces
  for (const f of faces) {
    const blink = () => {
      if (!document.hidden) {
        f.classList.add('blink')
        setTimeout(() => f.classList.remove('blink'), 130)
        if (Math.random() < 0.25) setTimeout(() => (f.classList.add('blink'), setTimeout(() => f.classList.remove('blink'), 120)), 260)
      }
      setTimeout(blink, 2600 + Math.random() * 4200)
    }
    setTimeout(blink, 800 + Math.random() * 3000)
  }
  const big = faces.filter((f) => parseFloat(f.style.getPropertyValue('--fs')) >= 60)
  if (big.length) {
    let raf = 0
    addEventListener('pointermove', (e) => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        for (const f of big) {
          const r = f.getBoundingClientRect()
          const dx = e.clientX - (r.left + r.width / 2)
          const dy = e.clientY - (r.top + r.height / 2)
          const d = Math.hypot(dx, dy) || 1
          const k = Math.min(1, d / 500)
          f.querySelector('.eyes').style.transform = `translate(${((dx / d) * 5 * k).toFixed(2)}px, ${((dy / d) * 3.5 * k).toFixed(2)}px)`
        }
      })
    }, { passive: true })
  }
  return faces
}
