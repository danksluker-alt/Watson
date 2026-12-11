// A dithered wave of light behind a voice: fine grain dots (an ordered 4×4 Bayer dither, drawn crisp at 2 px) that flow
// like water. Its height follows whoever is talking (your mic, Watson's voice, or an agent on a call), its colours say who
// it is, and while Watson thinks it drifts slowly in violet with no sound at all. One canvas, drawn only while mounted;
// Reduce Motion = one still frame.
import { useEffect, useRef } from 'react'

export type FieldWho = 'you' | 'watson' | 'thinking' | 'call'

/** Colours (left → right) per voice. `accent` is read from the page, so the user's accent colour leads. */
const PALETTE: Record<Exclude<FieldWho, 'call'>, [string, string]> = {
  you: ['accent', '120, 230, 214'],
  watson: ['150, 236, 200', '170, 210, 255'],
  thinking: ['167, 139, 250', '236, 132, 214'],
}

// The 4×4 Bayer matrix, as thresholds 0…1.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)

const CELL = 2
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
    const small = document.createElement('canvas')
    const sctx = small.getContext('2d')
    if (!sctx) return
    let cols = 0
    let rows = 0
    let img: ImageData | null = null
    let dpr = 1
    const fit = () => {
      const r = canvas.getBoundingClientRect()
      const w = Math.max(1, Math.round(r.width))
      const h = Math.max(1, Math.round(r.height))
      dpr = Math.min(3, window.devicePixelRatio || 1)
      canvas.width = w * dpr
      canvas.height = h * dpr
      cols = Math.ceil(w / CELL)
      rows = Math.ceil(h / CELL)
      small.width = cols
      small.height = rows
      img = sctx.createImageData(cols, rows)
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
    const y0 = new Float32Array(4096)
    const thick = new Float32Array(4096)
    const glow = new Float32Array(4096)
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
      const top = fresh ? Math.max(0.05, ...bands) : 1
      // Calm line in silence, a breathing swell while thinking, a tall bright wave with a voice.
      const think = mixThink
      for (let x = 0; x < cols; x++) {
        const u = x / Math.max(1, cols - 1)
        const env = Math.pow(Math.sin(Math.PI * u), 0.8)
        const band = fresh ? Math.pow((bands[Math.round(u * (bands.length - 1))] ?? 0) / top, 1.5) : 0.6 + 0.4 * Math.sin(u * 7 + t * 2.2)
        const voice = level * (0.45 + 0.55 * band)
        const dir = speaker === 'you' ? 1 : -1
        const amp = (0.04 + voice * 0.2 + think * (0.08 + 0.04 * Math.sin(t * 0.9))) * env
        const wave =
          Math.sin(u * Math.PI * 2.2 - t * (1.6 + voice * 2.5) * dir) * 0.65 +
          Math.sin(u * Math.PI * 4.6 + t * (1.1 + think * 0.4) * dir + 1.7) * 0.35
        y0[x] = 0.74 + wave * amp
        thick[x] = (0.03 + voice * 0.12 + think * 0.05) * (0.35 + 0.65 * env)
        // While thinking, a slow bright pulse travels along the wave.
        const pulse = think * Math.exp(-Math.pow(((u - ((t * 0.22) % 1.4) + 0.2) * 5), 2)) * 0.6
        glow[x] = env * (0.5 + voice * 0.9 + think * 0.25 + pulse)
      }
      if (!img) return
      const data = img.data
      for (let y = 0; y < rows; y++) {
        const v = y / Math.max(1, rows - 1)
        for (let x = 0; x < cols; x++) {
          const d = Math.abs(v - y0[x]) / thick[x]
          // A bright core with a soft tail: the dither turns the tail into thinning grain.
          const core = Math.exp(-d * d)
          const tail = Math.exp(-d * 0.9) * 0.45
          const inten = Math.min(1, (core + tail) * glow[x])
          const i = (y * cols + x) * 4
          if (inten > BAYER[(y & 3) * 4 + (x & 3)]) {
            const u = x / Math.max(1, cols - 1)
            data[i] = col[0][0] + (col[1][0] - col[0][0]) * u
            data[i + 1] = col[0][1] + (col[1][1] - col[0][1]) * u
            data[i + 2] = col[0][2] + (col[1][2] - col[0][2]) * u
            data[i + 3] = 120 + inten * 135
          } else data[i + 3] = 0
        }
      }
      sctx.putImageData(img, 0, 0)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      // First a soft glow of the same wave (the smooth voice light), then the crisp grain on top of it.
      ctx.imageSmoothingEnabled = true
      ctx.filter = `blur(${Math.round(7 * dpr)}px)`
      ctx.globalAlpha = 0.7
      ctx.drawImage(small, 0, 0, cols * CELL * dpr, rows * CELL * dpr)
      ctx.filter = 'none'
      ctx.globalAlpha = 1
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(small, 0, 0, cols * CELL * dpr, rows * CELL * dpr)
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
