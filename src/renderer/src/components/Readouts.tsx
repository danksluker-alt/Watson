// Small readouts for the notch and pill: an LED dot-matrix clock for timers, and battery bars for headphones.
// Both are still drawings (no animation): they change only when their number does.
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
