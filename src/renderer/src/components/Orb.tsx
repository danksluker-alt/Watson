// Watson's orb: a slowly turning cloud of soft dots (canvas 2D). At rest it is a sphere that
// breathes; listening, it swells with your voice; thinking, the dots drift and morph through shapes;
// once Watson knows what a request is about, it becomes that area's shape and colour (Brain tab);
// speaking, it pulses. Every change eases each dot to its new place with a little stagger.
// It only draws while visible (paused in hidden windows and off screen), at 8-15 fps at rest
// (the dots barely move) and 60 while it changes; with reduced motion it stays a still sphere. A new size carries
// on from where the dots were (no restart, no flash).
import { useEffect, useRef } from 'react'
import type { Phase } from '@shared/types'
import { dotCount, ORB_DEFAULT_COLOR, shapePoints, type OrbShape } from '@shared/orbShapes'
import { DESIGN } from '@shared/design'

export type OrbArea = { shape: OrbShape; color: string }

/** The shapes "thinking" drifts through when it doesn't know the area yet. */
const THINK: OrbShape[] = ['icosahedron', 'torus', 'helix', 'octahedron', 'disc', 'cube']
const MORPH_MS = DESIGN.orb.morphMs
const STAGGER_MS = 320
const COLOR_MS = DESIGN.orb.colorMs
const BUCKETS = DESIGN.orb.depthBands

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

const rgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  const n = m ? parseInt(m[1], 16) : 0xa9b4ff
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** What the dots can form: an area's shape, or (while recording) a sound wave. */
type Look = OrbShape | 'wave'

/** Three soft strands across the middle, a little apart in depth: the dots ripple along them with the sound. */
function wavePoints(n: number): Float32Array {
  const out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const strand = i % 3
    const t = Math.floor(i / 3) / Math.max(1, Math.ceil(n / 3) - 1)
    out[i * 3] = -1.05 + 2.1 * t
    out[i * 3 + 1] = 0
    out[i * 3 + 2] = (strand - 1) * 0.35
  }
  return out
}

/** Points sorted top to bottom, then around: dots travel to nearby places when shapes change. */
const cache = new Map<string, Float32Array>()
function points(shape: Look, n: number): Float32Array {
  const key = `${shape}:${n}`
  const hit = cache.get(key)
  if (hit) return hit
  if (shape === 'wave') {
    const w = wavePoints(n)
    cache.set(key, w)
    return w
  }
  const raw = shapePoints(shape, n)
  const idx = Array.from({ length: n }, (_, i) => i)
  const k = (i: number) => raw[i * 3 + 1] * 4 + Math.atan2(raw[i * 3 + 2], raw[i * 3]) / Math.PI / 2
  idx.sort((a, b) => k(b) - k(a))
  const out = new Float32Array(n * 3)
  idx.forEach((from, to) => out.set(raw.subarray(from * 3, from * 3 + 3), to * 3))
  cache.set(key, out)
  return out
}

let orbSeq = 0

type Frames = { __watsonOrbFrames?: number; __watsonOrbTrace?: number[][] }

/** Where the dots were when the loop last stopped (a size change restarts it): it carries on from there. */
type Carry = { n: number; cur: Float32Array; from: Float32Array; to: Float32Array; shape: Look; morphAt: number; color: [number, number, number]; colorFrom: [number, number, number]; colorTo: [number, number, number]; colorAt: number; rot: number; thinkAt: number; thinkStep: number }

/** Whether this window is shown (main says so on hide/show; document.hidden covers occlusion). */
let windowShown = true
const wakers = new Set<() => void>()
window.watson?.onWindowVisible?.((on) => {
  windowShown = on
  wakers.forEach((w) => w())
})

/** `hold`: show the area's shape even at rest (the Brain page's area cards). */
/** `recording`: the dots become a sound wave that moves with what's heard ('paused': still and grey). */
export function Orb({ phase, size = 28, area, level: fixedLevel, hold = false, recording }: { phase: Phase; size?: number; area?: OrbArea | null; level?: number; hold?: boolean; recording?: 'on' | 'paused' | null }) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  // What the loop reads each frame (props change without restarting it).
  const live = useRef({ phase, area: area ?? null, fixedLevel, hold, recording: recording ?? null })
  live.current = { phase, area: area ?? null, fixedLevel, hold, recording: recording ?? null }
  const carry = useRef<Carry | null>(null)
  const disc = size <= 64

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const n = dotCount(size)
    const traceId = ++orbSeq
    let dpr = Math.min(2, window.devicePixelRatio || 1)
    const fit = () => {
      el.width = Math.round(size * dpr)
      el.height = Math.round(size * dpr)
    }
    fit()
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const light = matchMedia('(prefers-color-scheme: light)')

    // A new size (the pill turning into a circle) carries on where the dots were, mid-morph and in
    // the same colour and turn, instead of starting again from a sphere. A first mount starts
    // straight at the shape it should show (no morph from a sphere on every mount).
    const prev = carry.current
    const s0 = live.current
    const first: Look = s0.recording && !still.matches ? 'wave' : !still.matches && s0.hold && s0.area ? s0.area.shape : 'sphere'
    const same = prev && prev.n === n
    const cur = same ? new Float32Array(prev.cur) : new Float32Array(points(prev?.shape ?? first, n))
    let from = same ? prev.from : new Float32Array(cur)
    let to = same ? prev.to : points(prev?.shape ?? first, n)
    let shape: Look = prev?.shape ?? first
    let morphAt = same ? prev.morphAt : -1e9
    const delay = new Float32Array(n)
    for (let i = 0; i < n; i++) delay[i] = ((i * 0.618034) % 1) * STAGGER_MS
    let color = prev?.color ?? rgb(s0.area?.color ?? ORB_DEFAULT_COLOR)
    let colorFrom = prev?.colorFrom ?? color
    let colorTo = prev?.colorTo ?? color
    let colorAt = prev?.colorAt ?? -1e9
    let rot = prev?.rot ?? 0.6
    let level = 0
    let target = 0
    let thinkAt = prev?.thinkAt ?? 0
    let thinkStep = prev?.thinkStep ?? 0
    let last = 0
    let raf = 0
    // At rest the next frame waits on a timer, not a 60 Hz requestAnimationFrame spin that skips
    // frames: the spin alone kept the renderer and GPU process waking 60 times a second.
    let timer: ReturnType<typeof setTimeout> | 0 = 0
    let onScreen = true
    let disposed = false

    const offLevel = window.watson?.onLevel?.((v) => (target = v)) ?? (() => {})
    // The recording's loudness (the wave's height), its own source.
    let recTarget = 0
    let recLevel = 0
    let waveW = s0.recording && !still.matches ? 1 : 0
    const offRec = window.watson?.onRecordLevel?.((v) => (recTarget = v)) ?? (() => {})
    // Watson's own voice: speaking swells with the words (a steady beat when none come).
    let voiceTarget = 0
    let voice = 0
    let voiceAt = 0
    const offVoice = window.watson?.onSpeakLevel?.((v) => {
      voiceTarget = v
      voiceAt = performance.now()
    }) ?? (() => {})

    const morph = (next: Look, now: number) => {
      if (next === shape) return
      shape = next
      from = new Float32Array(cur)
      to = points(next, n)
      morphAt = now
    }

    const draw = (now: number) => {
      const s = live.current
      const reduce = still.matches
      // Where the dots are headed and in which colour.
      const want = rgb(s.recording === 'on' ? DESIGN.orb.recording : s.recording === 'paused' ? DESIGN.orb.paused : (s.area?.color ?? ORB_DEFAULT_COLOR))
      if (want.join() !== colorTo.join()) {
        colorFrom = color
        colorTo = want
        colorAt = now
      }
      const ct = Math.min(1, (now - colorAt) / COLOR_MS)
      color = colorFrom.map((c, i) => c + (colorTo[i] - c) * ease(ct)) as [number, number, number]
      let next: Look = 'sphere'
      if (!reduce && s.recording) next = 'wave'
      else if (!reduce && s.hold && s.area) next = s.area.shape
      else if (!reduce && s.phase !== 'idle' && s.phase !== 'listening') {
        if (s.area) next = s.area.shape
        else if (s.phase === 'thinking') {
          if (now - thinkAt > 2300) {
            thinkAt = now
            thinkStep = (thinkStep + 1) % THINK.length
          }
          next = THINK[thinkStep]
        }
      }
      morph(next, now)
      const mt = now - morphAt
      const moving = mt < MORPH_MS + STAGGER_MS
      for (let i = 0; i < n * 3; i++) {
        const t = moving ? ease(Math.max(0, Math.min(1, (mt - delay[(i / 3) | 0]) / MORPH_MS))) : 1
        cur[i] = from[i] + (to[i] - from[i]) * t
      }

      // Motion for the phase.
      const dt = Math.min(0.05, (now - (last || now)) / 1000)
      target *= 0.93
      level += ((s.fixedLevel ?? target) - level) * 0.22
      // The wave faces you: the turn and tilt ease away while it forms, and come back after.
      waveW += ((s.recording && !reduce ? 1 : 0) - waveW) * Math.min(1, dt * 5)
      recTarget *= 0.9
      recLevel += ((s.recording === 'on' ? recTarget : 0) - recLevel) * 0.3
      const spin = reduce ? 0 : s.phase === 'thinking' ? DESIGN.orb.spin.thinking : s.phase === 'speaking' ? DESIGN.orb.spin.speaking : s.phase === 'listening' ? DESIGN.orb.spin.listening : DESIGN.orb.spin.idle
      rot += spin * dt
      let scale = 1
      if (!reduce) {
        if (s.phase === 'idle') scale = 1 + 0.028 * Math.sin((now / 4200) * Math.PI * 2)
        else if (s.phase === 'listening') scale = 1 + Math.min(1, level) * 0.2
        else if (s.phase === 'speaking') {
          voiceTarget *= 0.86
          voice += (voiceTarget - voice) * 0.35
          scale = now - voiceAt < 400 ? 1 + Math.min(1, voice) * 0.14 : 1 + 0.035 * Math.sin(now / 150) * (0.6 + 0.4 * Math.sin(now / 410))
        }
      }
      wrap.current?.style.setProperty('--level', (s.phase === 'listening' ? Math.min(1, level) : 0).toFixed(3))

      // Draw: a soft haze, then the dots in depth bands (far = small and dim), lighter where they overlap.
      const W = el.width
      const c = W / 2
      const R = W * (disc ? 0.335 : 0.36) * scale
      ctx.clearRect(0, 0, W, W)
      const [r, g, b] = light.matches && !disc ? color.map((x) => x * 0.62) : color
      const haze = ctx.createRadialGradient(c, c, 0, c, c, W * 0.5)
      haze.addColorStop(0, `rgba(${r | 0},${g | 0},${b | 0},${disc ? 0.24 : 0.2})`)
      haze.addColorStop(0.55, `rgba(${r | 0},${g | 0},${b | 0},${disc ? 0.06 : 0.05})`)
      haze.addColorStop(1, `rgba(${r | 0},${g | 0},${b | 0},0)`)
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = haze
      ctx.fillRect(0, 0, W, W)
      ctx.globalCompositeOperation = light.matches && !disc ? 'source-over' : 'lighter'
      const flat = waveW
      const cy = Math.cos(rot * (1 - flat))
      const sy = Math.sin(rot * (1 - flat))
      const tilt = 0.38 * (1 - flat)
      const cx = Math.cos(tilt)
      const sx = Math.sin(tilt)
      const swirl = s.phase === 'thinking' && !reduce
      const jitter = s.phase === 'listening' && !reduce ? Math.min(1, level) * 0.16 : 0
      const paths = Array.from({ length: BUCKETS }, () => new Path2D())
      const glow = !disc ? new Path2D() : null
      const dot = Math.max(0.6 * dpr, (size / 135) * dpr)
      for (let i = 0; i < n; i++) {
        let x = cur[i * 3]
        let y = cur[i * 3 + 1]
        let z = cur[i * 3 + 2]
        if (swirl) {
          // Each band of dots turns at its own pace: a slow drift.
          const a = 0.35 * Math.sin(now / 950 + y * 2.6)
          const ca = Math.cos(a)
          const sa = Math.sin(a)
          ;[x, z] = [x * ca - z * sa, x * sa + z * ca]
        }
        if (flat > 0.01) {
          // Each strand ripples at its own pace; louder = taller, quiet = a calm line. Ends taper.
          const strand = i % 3
          const env = Math.max(0, 1 - x * x * 0.85)
          const amp = (0.08 + recLevel * 0.85) * env * flat
          y += amp * Math.sin(x * (4.2 + strand * 1.3) - now / (230 - strand * 40) + strand * 2.1)
          y += amp * 0.35 * Math.sin(x * 9 + now / 170 + strand)
        }
        if (jitter) {
          const k = 1 + jitter * Math.sin(now / 110 + i * 1.7)
          x *= k
          y *= k
          z *= k
        }
        // Turn around the vertical axis, then tilt towards the viewer.
        const x1 = x * cy + z * sy
        const z1 = -x * sy + z * cy
        const y2 = y * cx - z1 * sx
        const z2 = y * sx + z1 * cx
        const p = 1 + z2 * 0.16
        const px = c + x1 * R * p
        const py = c - y2 * R * p
        const d = Math.max(0, Math.min(0.999, (z2 + 1) / 2))
        const k = (d * BUCKETS) | 0
        const rad = dot * (0.5 + 0.85 * d)
        paths[k].moveTo(px + rad, py)
        paths[k].arc(px, py, rad, 0, Math.PI * 2)
        if (glow && d > 0.6) {
          glow.moveTo(px + rad * 2.8, py)
          glow.arc(px, py, rad * 2.8, 0, Math.PI * 2)
        }
      }
      const lift = light.matches && !disc ? 0 : 42
      const col = `rgb(${Math.min(255, r + lift) | 0},${Math.min(255, g + lift) | 0},${Math.min(255, b + lift) | 0})`
      ctx.fillStyle = col
      if (glow) {
        ctx.globalAlpha = 0.09
        ctx.fill(glow)
      }
      for (let k = 0; k < BUCKETS; k++) {
        const d = (k + 0.5) / BUCKETS
        ctx.globalAlpha = 0.22 + 0.78 * Math.pow(d, 1.25)
        ctx.fill(paths[k])
      }
      ctx.globalAlpha = 1
      ;(window as Frames).__watsonOrbFrames = ((window as Frames).__watsonOrbFrames ?? 0) + 1
      // Test seam (e2e): where one dot is each frame, to check morphs move it without jumps.
      ;(window as Frames).__watsonOrbTrace?.push([now, size, cur[0], cur[1], cur[2], traceId])
      return moving || ct < 1 || s.phase !== 'idle' || s.recording === 'on' || (waveW > 0.01 && waveW < 0.99)
    }

    const visible = () => !document.hidden && onScreen && windowShown
    const loop = (now: number) => {
      raf = 0
      if (disposed || !visible()) return
      const busy = live.current.phase !== 'idle' || live.current.recording === 'on'
      // 60 fps while something changes, 30 at rest (and for the little pill dots).
      // 60 fps while the dots travel, at every size (a morph at half rate looks steppy even when small).
      // At rest the dots barely move (a slow turn, a gentle breath): a small orb needs ~8 frames a
      // second for that to look smooth, a big one ~15. Most of an idle Watson's CPU was this loop.
      const gap = busy || now - morphAt < MORPH_MS + STAGGER_MS || now - colorAt < COLOR_MS ? 16 : size <= 48 ? 120 : 66
      if (now - last >= gap - 1) {
        const more = draw(now)
        last = now
        // Reduced motion and at rest: one still frame is enough.
        if (still.matches && !more) return
      }
      if (gap > 16) {
        timer = setTimeout(() => {
          timer = 0
          if (!disposed && visible()) raf = requestAnimationFrame(loop)
        }, Math.max(0, gap - (performance.now() - last) - 4))
        return
      }
      raf = requestAnimationFrame(loop)
    }
    const wake = () => {
      // A change (new phase, area, size) starts at once, even if a rest frame was waiting.
      if (timer) {
        clearTimeout(timer)
        timer = 0
      }
      if (!raf && visible() && !disposed) raf = requestAnimationFrame(loop)
    }
    document.addEventListener('visibilitychange', wake)
    wakers.add(wake)
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((e) => {
      onScreen = e.some((x) => x.isIntersecting)
      wake()
    }) : null
    io?.observe(el)
    still.addEventListener('change', wake)
    // Moved to a display with another pixel density: redraw sharp (resizing the canvas clears it,
    // so a frame is drawn right away).
    let dprQuery: MediaQueryList | null = null
    const onDpr = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1)
      fit()
      draw(performance.now())
      watchDpr()
    }
    const watchDpr = () => {
      dprQuery?.removeEventListener('change', onDpr)
      dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      dprQuery.addEventListener('change', onDpr)
    }
    watchDpr()
    // Props changed (a new phase or area) wake a still orb.
    ;(el as HTMLCanvasElement & { __wake?: () => void }).__wake = wake
    draw(performance.now())
    wake()
    return () => {
      disposed = true
      carry.current = { n, cur: new Float32Array(cur), from, to, shape, morphAt, color, colorFrom, colorTo, colorAt, rot, thinkAt, thinkStep }
      dprQuery?.removeEventListener('change', onDpr)
      offLevel()
      offRec()
      offVoice()
      cancelAnimationFrame(raf)
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      wakers.delete(wake)
      still.removeEventListener('change', wake)
      io?.disconnect()
    }
  }, [size, disc])

  useEffect(() => {
    ;(canvas.current as (HTMLCanvasElement & { __wake?: () => void }) | null)?.__wake?.()
  }, [phase, area?.shape, area?.color, recording])

  return (
    <div ref={wrap} className={disc ? 'porb disc' : 'porb'} data-phase={phase} data-shape={area?.shape ?? 'sphere'} style={{ width: size, height: size }}>
      <canvas ref={canvas} aria-hidden />
    </div>
  )
}

/** Seven bars that follow the voice: each one a frequency band from the helper (low to high), scaled by the
 *  mic level; they rise fast and fall slowly. Without bands (an older helper) they wobble with the level. */
/**
 * Listening: three soft waves made of dots (particles), calm and nearly flat in silence, rising where your voice is
 * strongest as you speak. The voice's shape comes from the helper's seven bands (low → high across the width), its
 * height from the level; fast to rise, slow to settle. Drawn on a small canvas only while it's on screen.
 */
export function Bars() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const W = 60
    const H = 22
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.scale(dpr, dpr)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim() || '100, 210, 255'
    let level = 0
    let raf = 0
    let bands: number[] = []
    let bandsAt = 0
    const N = 7
    const shown = new Array(N).fill(0)
    let energy = 0
    const offLevel = window.watson.onLevel((v) => {
      level = Math.max(level, v)
    })
    const offBands = window.watson.onBands((b) => {
      bands = b
      bandsAt = performance.now()
    })
    const DOTS = 21
    // Three waves: different speeds, phases and colours (accent → violet → white), the front one brightest.
    const WAVES = [
      { k: 2.1, speed: 2.4, phase: 0, rgb: accent, alpha: 0.95, size: 1.3 },
      { k: 1.6, speed: -1.7, phase: 2.1, rgb: '191, 90, 242', alpha: 0.6, size: 1.05 },
      { k: 2.8, speed: 3.1, phase: 4.2, rgb: '255, 255, 255', alpha: 0.35, size: 0.75 },
    ]
    // The voice's height at x (0…1), smoothly between the bands.
    const at = (x: number) => {
      const f = x * (N - 1)
      const i = Math.floor(f)
      const r = f - i
      return (shown[i] ?? 0) * (1 - r) + (shown[Math.min(N - 1, i + 1)] ?? 0) * r
    }
    const draw = (t: number) => {
      level *= 0.9
      const fresh = t - bandsAt < 300 && bands.length > 0
      const top = fresh ? Math.max(0.05, ...bands) : 1
      for (let i = 0; i < N; i++) {
        const shape = fresh ? Math.pow((bands[Math.round((i * (bands.length - 1)) / (N - 1))] ?? 0) / top, 2) : 0.55 + 0.45 * Math.sin(t / 260 + i * 1.1)
        const target = Math.min(1, level * 1.7 * (0.35 + 0.65 * shape))
        // Fast attack, slow release.
        shown[i] += (target - shown[i]) * (target > shown[i] ? 0.55 : 0.1)
      }
      energy += (Math.min(1, level * 1.6) - energy) * 0.12
      ctx.clearRect(0, 0, W, H)
      const s = reduce ? 0 : t / 1000
      for (const w of WAVES) {
        for (let d = 0; d < DOTS; d++) {
          const x = d / (DOTS - 1)
          // Tapered at both ends, so the wave fades into the island.
          const env = Math.sin(Math.PI * x)
          const amp = (0.9 + at(x) * 8.5) * env
          const y = H / 2 + Math.sin(x * Math.PI * w.k + s * w.speed + w.phase) * amp
          const lift = Math.min(1, at(x) * 1.4)
          const r = w.size * (0.55 + 0.45 * env) * (0.85 + lift * 0.5)
          ctx.globalAlpha = w.alpha * (0.35 + 0.65 * env) * (0.55 + 0.45 * Math.max(lift, energy))
          ctx.fillStyle = `rgb(${w.rgb})`
          ctx.beginPath()
          ctx.arc(2 + x * (W - 4), y, r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => {
      offLevel()
      offBands()
      cancelAnimationFrame(raf)
    }
  }, [])
  return <canvas ref={ref} className="bars" aria-hidden />
}
