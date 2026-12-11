// The voice in light: a few soft ribbons of light that flow and cross like a voice, glowing, behind the words. Their height
// follows whoever is talking (your mic, Watson's voice, or an agent on a call), their colours say who it is, and while
// Watson thinks they drift slowly in violet with a light travelling along them. One canvas, drawn only while mounted;
// Reduce Motion = one still frame.
import { useEffect, useRef } from 'react'

export type FieldWho = 'you' | 'watson' | 'thinking' | 'call'

/** Colours (left → right) per voice. `accent` is read from the page, so the user's accent colour leads. */
const PALETTE: Record<Exclude<FieldWho, 'call'>, [string, string]> = {
  you: ['accent', '120, 230, 214'],
  watson: ['150, 236, 200', '170, 210, 255'],
  thinking: ['167, 139, 250', '236, 132, 214'],
}

/** The ribbons: how many waves across, how fast, their phase, thickness and brightness (front one brightest). */
const RIBBONS = [
  { k: 1.7, speed: 1.5, phase: 0, thick: 1, alpha: 0.95 },
  { k: 2.6, speed: -1.1, phase: 2.2, thick: 0.7, alpha: 0.55 },
  { k: 1.2, speed: 0.8, phase: 4.1, thick: 1.3, alpha: 0.35 },
]
const STEP = 4
const rgb = (s: string) => s.split(',').map((n) => Number(n.trim()) || 0)
const hexRgb = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '255, 255, 255'
  const n = parseInt(m[1], 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

export function VoiceField({ who, tint, className }: { who: FieldWho; tint?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  // The latest `who`/`tint` without restarting the loop (a restart would jump the waves).
  const whoRef = useRef(who)
  const tintRef = useRef(tint)
  whoRef.current = who
  tintRef.current = tint
  const redraw = useRef<() => void>(() => {})
  // Reduce Motion draws one frame at a time: a new voice draws it again.
  useEffect(() => redraw.current(), [who, tint])
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim() || '100, 210, 255'
    let cw = 1
    let ch = 1
    let dpr = 1
    const fit = () => {
      const r = canvas.getBoundingClientRect()
      cw = Math.max(1, Math.round(r.width))
      ch = Math.max(1, Math.round(r.height))
      dpr = Math.min(3, window.devicePixelRatio || 1)
      canvas.width = cw * dpr
      canvas.height = ch * dpr
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(canvas)

    // Voices: rising fast, falling slowly, so the wave reads as speech, not flicker.
    let you = 0
    let them = 0
    let youIn = 0
    let themIn = 0
    let bands: number[] = []
    let bandsAt = 0
    const offs = [
      window.watson.onLevel((v) => (youIn = Math.max(youIn, Math.min(1, v * 1.8)))),
      window.watson.onBands((b) => {
        bands = b
        bandsAt = performance.now()
      }),
      window.watson.onSpeakLevel((v) => (themIn = Math.max(themIn, Math.min(1, v * 1.5)))),
      window.watson.onAgentCallLevel((l) => {
        youIn = Math.max(youIn, Math.min(1, Math.pow(Math.min(1, l.you * 5), 0.7)))
        themIn = Math.max(themIn, Math.min(1, Math.pow(Math.min(1, l.agent * 5), 0.7)))
      }),
    ]
    // Colours ease from one voice to the next instead of switching.
    const col = [rgb(accent), rgb(PALETTE.you[1])]
    let mixThink = whoRef.current === 'thinking' ? 1 : 0
    let raf = 0
    let last = performance.now()
    let t = 0
    const draw = (now: number) => {
      // In silence the line barely moves: 30 frames a second is enough there (less work on battery).
      if (!reduce && now - last < 30 && you < 0.03 && them < 0.03 && youIn < 0.03 && themIn < 0.03 && mixThink < 0.05 && whoRef.current !== 'thinking') {
        raf = requestAnimationFrame(draw)
        return
      }
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      t += dt
      const w = whoRef.current
      you += (youIn - you) * (youIn > you ? 0.5 : 0.08)
      them += (themIn - them) * (themIn > them ? 0.5 : 0.08)
      youIn *= 0.82
      themIn *= 0.82
      // Who the wave belongs to right now: on a call, whoever is louder.
      const speaker: Exclude<FieldWho, 'call'> =
        w === 'call' ? (them > you + 0.04 ? 'watson' : 'you') : w
      const pair: [string, string] =
        w === 'call' && speaker === 'watson' ? [hexRgb(tintRef.current ?? '#ffffff'), '255, 255, 255'] : PALETTE[speaker]
      const target = [rgb(pair[0] === 'accent' ? accent : pair[0]), rgb(pair[1])]
      const ease = reduce ? 1 : 0.06
      for (let i = 0; i < 2; i++) for (let k = 0; k < 3; k++) col[i][k] += (target[i][k] - col[i][k]) * ease
      mixThink += ((w === 'thinking' ? 1 : 0) - mixThink) * (reduce ? 1 : 0.05)
      const level = w === 'thinking' ? 0 : w === 'watson' ? them : w === 'you' ? you : Math.max(you, them)
      const fresh = (w === 'you' || (w === 'call' && speaker === 'you')) && now - bandsAt < 300 && bands.length > 0
      const top0 = fresh ? Math.max(0.05, ...bands) : 1
      // Calm thin light in silence, a breathing swell while thinking, tall bright ribbons with a voice.
      const think = mixThink
      const dir = speaker === 'you' ? 1 : -1
      const n = Math.ceil(cw / STEP) + 1
      const base = ch * 0.72
      const c0 = `${col[0].map(Math.round).join(',')}`
      const c1 = `${col[1].map(Math.round).join(',')}`
      // A light that travels along the ribbons while thinking (0…1 across, off the ends between passes).
      const pulse = ((t * 0.28) % 1.5) - 0.25
      const paint = () => {
        for (const r of RIBBONS) {
          const top: number[] = []
          const bot: number[] = []
          for (let i = 0; i < n; i++) {
            const u = Math.min(1, (i * STEP) / cw)
            const env = Math.pow(Math.sin(Math.PI * u), 1.2)
            const band = fresh ? Math.pow((bands[Math.round(u * (bands.length - 1))] ?? 0) / top0, 1.4) : 0.65 + 0.35 * Math.sin(u * 6 + t * 1.8 + r.phase)
            const voice = level * (0.4 + 0.6 * band)
            const amp = ch * (0.03 + voice * 0.26 + think * (0.1 + 0.04 * Math.sin(t * 0.9 + r.phase))) * env
            const y = base + Math.sin(u * Math.PI * r.k - t * (r.speed + voice * 2) * dir + r.phase) * amp
            const half = (0.6 + voice * ch * 0.09 + think * 2.2) * r.thick * (0.25 + 0.75 * env)
            top.push(y - half)
            bot.push(y + half)
          }
          const g = ctx.createLinearGradient(0, 0, cw, 0)
          g.addColorStop(0, `rgba(${c0},0)`)
          g.addColorStop(0.2, `rgba(${c0},${r.alpha})`)
          if (think > 0.05 && pulse > 0.05 && pulse < 0.95) {
            const lit = `rgba(${c0.split(',').map((v, i) => Math.round(+v + (255 - +v) * 0.6 * think * (i === 2 ? 0.8 : 1))).join(',')},1)`
            g.addColorStop(Math.max(0.21, pulse - 0.08), `rgba(${c0},${r.alpha})`)
            g.addColorStop(pulse, lit)
            g.addColorStop(Math.min(0.79, pulse + 0.08), `rgba(${c1},${r.alpha})`)
          }
          g.addColorStop(0.8, `rgba(${c1},${r.alpha})`)
          g.addColorStop(1, `rgba(${c1},0)`)
          ctx.fillStyle = g
          ctx.beginPath()
          // Smooth edges: quadratic curves through the midpoints.
          ctx.moveTo(0, top[0])
          for (let i = 1; i < n; i++) ctx.quadraticCurveTo((i - 1) * STEP, top[i - 1], (i - 0.5) * STEP, (top[i - 1] + top[i]) / 2)
          ctx.lineTo((n - 1) * STEP, bot[n - 1])
          for (let i = n - 1; i > 0; i--) ctx.quadraticCurveTo(i * STEP, bot[i], (i - 0.5) * STEP, (bot[i] + bot[i - 1]) / 2)
          ctx.closePath()
          ctx.fill()
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cw, ch)
      ctx.globalCompositeOperation = 'lighter'
      // The glow: the same ribbons, wide and soft, then the ribbons themselves.
      ctx.filter = `blur(${8 + level * 6}px)`
      ctx.globalAlpha = 0.9
      paint()
      ctx.filter = 'none'
      ctx.globalAlpha = 1
      paint()
      ctx.globalCompositeOperation = 'source-over'
      if (!reduce) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    if (reduce) redraw.current = () => requestAnimationFrame(draw)
    return () => {
      redraw.current = () => {}
      cancelAnimationFrame(raf)
      ro.disconnect()
      offs.forEach((off) => off())
    }
  }, [])
  return <canvas ref={ref} className={className ? `voice-field ${className}` : 'voice-field'} aria-hidden />
}
