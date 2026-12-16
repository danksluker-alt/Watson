// Small readouts for the notch and pill: an LED dot-matrix clock for timers, and battery bars for headphones.
// Both are still drawings (no animation): they change only when their number does.
import { useEffect, useRef } from 'react'
import { dotMatrix } from '@shared/dotMatrix'

/** "4:05" as lit dots on a faint grid, with a soft glow (light.css-free: the glow is a CSS drop-shadow). */
export function DotClock({ text, height = 11 }: { text: string; height?: number }) {
  const { dots, width } = dotMatrix(text)
  if (!width) return null
  const pitch = height / 7
  return (
    <svg className="dot-clock" width={width * pitch} height={height} viewBox={`0 0 ${width} 7`} role="img" aria-label={text}>
      <title>{text}</title>
      {dots.map((d, i) => (
        <circle key={i} cx={d.x + 0.5} cy={d.y + 0.5} r={0.36} className={d.on ? 'on' : 'off'} />
      ))}
    </svg>
  )
}

/** Five bars, lit up to the level (0–100): green, amber at 20% and under. */
export function BatteryBars({ level }: { level: number }) {
  const lit = Math.max(1, Math.round((Math.max(0, Math.min(100, level)) / 100) * 5))
  return (
    <span className={`battery-bars${level <= 20 ? ' low' : ''}`} role="img" aria-label={`Battery ${level}%`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} className={i < lit ? 'on' : ''} />
      ))}
    </span>
  )
}

/**
 * The notch's music bars. While a song plays they dance to a beat (about 12 steps a second, set from a
 * timer, no CSS animation, so the window only redraws when a bar moves: the idle-cost rule). They follow
 * a beat pattern, not the actual sound (reading the sound would need Screen Recording). Paused: low and still.
 */
const EQ_SHAPE = [0.55, 1, 0.75, 0.45]
export function EqBars({ playing, still }: { playing: boolean; still?: boolean }) {
  const bars = useRef<(HTMLElement | null)[]>([])
  useEffect(() => {
    if (!playing || still) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const level = EQ_SHAPE.map((v) => v)
    const started = performance.now()
    const tick = () => {
      if (!document.hidden) {
        const t = (performance.now() - started) / 1000
        // ~120 bpm: a kick every 0.5 s, decaying; each bar adds its own wobble.
        const beat = Math.exp(-((t % 0.5) / 0.16))
        level.forEach((_, i) => {
          const wobble = 0.5 + 0.5 * Math.sin(t * (5.1 + i * 2.3) + i * 1.7)
          const target = Math.min(1, 0.18 + EQ_SHAPE[i] * (0.35 * beat + 0.45 * wobble) + Math.random() * 0.18)
          level[i] = level[i] * 0.35 + target * 0.65
          const el = bars.current[i]
          if (el) el.style.transform = `scaleY(${level[i].toFixed(2)})`
        })
      }
      timer = setTimeout(tick, 83)
    }
    // After the bars' first rise.
    timer = setTimeout(tick, 600)
    return () => {
      clearTimeout(timer)
      bars.current.forEach((el) => el && (el.style.transform = ''))
    }
  }, [playing, still])
  return (
    <span className={playing ? 'peek-eq' : 'peek-eq paused'} aria-hidden>
      {EQ_SHAPE.map((_, i) => (
        <i key={i} ref={(el) => void (bars.current[i] = el)} />
      ))}
    </span>
  )
}

/** Two little earbuds: headphones just connected (a quiet note; macOS shows its own). */
export function BudsGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
      <path d="M4.2 2.5a2.3 2.3 0 0 1 2.3 2.4c0 1.2-.9 2-1.6 2.3v5.6a.9.9 0 0 1-1.8 0V6.9A2.3 2.3 0 0 1 4.2 2.5z" fill="currentColor" />
      <path d="M11.8 2.5a2.3 2.3 0 0 0-2.3 2.4c0 1.2.9 2 1.6 2.3v5.6a.9.9 0 0 0 1.8 0V6.9a2.3 2.3 0 0 0-1.1-4.4z" fill="currentColor" />
    </svg>
  )
}

/** Three dots after "Claude is working on…": the lit one steps along ~3 times a second (a timer, never an endless CSS
 *  animation, so the GPU rests between steps). Still: all three dim (Reduce Motion, a hidden notch). */
export function WorkDots({ still }: { still?: boolean }) {
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (still) return
    let i = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = () => {
      if (!document.hidden && box.current) box.current.dataset.step = String((i = (i + 1) % 3))
      timer = setTimeout(tick, 340)
    }
    timer = setTimeout(tick, 340)
    return () => clearTimeout(timer)
  }, [still])
  return (
    <span className="work-dots" ref={box} data-step="0" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  )
}
