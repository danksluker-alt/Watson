// Soft light around the island, driven only by a mode (and the voice level). CSS and one tiny SVG,
// no canvas and no JavaScript animation loop: at rest every layer is transparent and nothing runs.
// Modes cross-fade (each layer's opacity and the rim colour transition), so it never hard-cuts.
import { useEffect, useRef, type CSSProperties } from 'react'
import type { LightMode } from '@shared/light'
import { lightVars, type LightIntensity } from './tokens'
import './light.css'

type Props = {
  mode: LightMode
  /** 0..1, e.g. the mic level. */
  level?: number
  /** Or a subscription that pushes levels straight into the light (no React re-render per level). */
  levelSource?: (cb: (v: number) => void) => () => void
  /** While speaking: Watson's own voice level (else the mic's). */
  speakSource?: (cb: (v: number) => void) => () => void
  /** Which way the bleed spills: below the island (down) or above it (up, when it sits low). */
  dir?: 'down' | 'up'
  /** Live talk glows in colour; dictation (review) stays calm and pale. */
  capture?: 'live' | 'review'
  /** The island's corner radius, for the line that runs around its edge. */
  radius?: number
  intensity?: LightIntensity
  /** The mic is on while another light shows (approve while listening for "send"): the bleed shows too. */
  hearing?: boolean
  /** The island is a circle (no straight edge for the thinking highlight). */
  round?: boolean
  /** A notch: no light across its top (it stays joined to the screen); its shoulders and the screen's top edge
   *  carry the outline light instead. */
  notch?: boolean
  className?: string
  style?: CSSProperties
}

export function Light({ mode, level, levelSource, speakSource, dir = 'down', capture = 'live', radius = 19, intensity = 'normal', hearing, round, notch, className, style }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const cur = useRef(0)
  const set = (v: number) => {
    // Rises with the voice at once, falls back gently.
    const next = v > cur.current ? v : cur.current * 0.7 + v * 0.3
    cur.current = Math.max(0, Math.min(1, next))
    ref.current?.style.setProperty('--lvl', cur.current.toFixed(3))
  }
  useEffect(() => {
    if (typeof level === 'number') set(level)
  }, [level])
  const listens = mode === 'listening' || mode === 'speaking' || Boolean(hearing)
  const source = mode === 'speaking' && speakSource ? speakSource : levelSource
  useEffect(() => {
    if (!source || !listens) return
    const off = source(set)
    return () => {
      off()
      cur.current = 0
      ref.current?.style.setProperty('--lvl', '0')
    }
  }, [source, listens])

  return (
    <div
      ref={ref}
      className={`light${className ? ` ${className}` : ''}`}
      data-light={mode}
      data-dir={dir}
      data-capture={capture}
      data-round={round ? '' : undefined}
      data-notch={notch ? '' : undefined}
      data-hearing={hearing && mode !== 'listening' ? '' : undefined}
      aria-hidden
      style={{ ...lightVars(intensity), '--r': `${radius}px`, ...style } as CSSProperties}
    >
      <div className="light-bleed">
        <i className="b1" />
        <i className="b2" />
        <i className="b3" />
        <i className="b4" />
      </div>
      <div className="light-halo" />
      <div className="light-spill" />
      <div className="light-rim" />
      <div className="light-edge" />
      <svg className="light-trace">
        <rect pathLength={100} />
      </svg>
      <div className="light-sheen" />
      {notch && (
        <>
          <div className="light-shoulder l" />
          <div className="light-shoulder r" />
          <div className="light-edgeline l" />
          <div className="light-edgeline r" />
        </>
      )}
    </div>
  )
}
