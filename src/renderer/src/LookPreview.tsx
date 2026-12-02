// Settings → Look: a small live picture of Watson that changes the moment a setting does, and says what just changed.
// The shape at the top of a little desktop (a notch flush with the edge), the face and its screen colour, the light
// (cycling through listening, thinking and done at the chosen strength), and an answer panel below in the chosen style
// (dark or see-through glass over the wallpaper) with the accent on its button, its selection and its link.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Settings } from '@shared/types'
import type { LightMode } from '@shared/light'
import { Light } from './light/Light'
import { Mascot } from './components/Mascot'

export const ACCENT_RGB: Record<string, string> = {
  blue: '10, 132, 255',
  purple: '175, 82, 222',
  pink: '255, 55, 95',
  orange: '255, 149, 0',
  green: '48, 209, 88',
  graphite: '142, 142, 147',
}

/** What each Look setting changes, in a few words (said under the picture right after you change it). */
const WHAT: Record<string, (s: Settings) => string> = {
  pillShape: (s) =>
    s.pillShape === 'notch' ? 'Notch: hangs from the top edge of the screen, joined to it' : s.pillShape === 'circle' ? 'Circle: a small round button that stays out of the way' : 'Pill: a small capsule that shows what Watson is doing',
  mascot: (s) => (s.mascot !== false ? 'Face on: it shows what Watson is doing' : 'Face off: only the orb'),
  faceFinish: (s) => `Face screen: ${s.faceFinish === 'amber' ? 'amber terminal' : s.faceFinish === 'classic' ? 'classic blue' : 'green phosphor'} eyes`,
  lightIntensity: (s) => `Light: ${s.lightIntensity ?? 'normal'} glow while Watson listens, works or needs you`,
  appearance: (s) =>
    (s.appearance ?? 'dark') === 'glass'
      ? `Glass: see-through panels and pill${s.pillShape === 'notch' ? ' (the notch itself stays black)' : ''}`
      : 'Dark: solid panels and pill',
  accent: (s) => `Accent: ${s.accent ?? 'blue'} buttons, selections and links`,
}
/** Which part of the picture to point at for each change. */
const TARGET: Record<string, string> = { pillShape: 'island', mascot: 'face', faceFinish: 'face', lightIntensity: 'island', appearance: 'panel', accent: 'accent' }

const CYCLE: LightMode[] = ['listening', 'thinking', 'done']

export function LookPreview({ s }: { s: Settings }) {
  const shape = s.pillShape ?? 'pill'
  const notch = shape === 'notch'
  const circle = shape === 'circle'
  const face = s.mascot !== false
  const glass = (s.appearance ?? 'dark') === 'glass'
  const ref = useRef<HTMLDivElement>(null)

  // The light goes round its moments, only while the picture is on screen.
  const [step, setStep] = useState(0)
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!visible) return
    const id = setInterval(() => setStep((n) => n + 1), 2600)
    return () => clearInterval(id)
  }, [visible])
  const mode = CYCLE[step % CYCLE.length]
  const [level, setLevel] = useState(0.3)
  useEffect(() => {
    if (mode !== 'listening' || !visible) return
    let t = 0
    const id = setInterval(() => {
      t += 1
      setLevel(Math.min(1, 0.2 + Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 0.23 + 1)) * 0.8))
    }, 110)
    return () => clearInterval(id)
  }, [mode, visible])

  // What just changed: a line under the picture and a soft ring on the part it changed.
  const prev = useRef(s)
  const [changed, setChanged] = useState<{ key: string; n: number } | null>(null)
  useEffect(() => {
    const before = prev.current
    prev.current = s
    const key = (Object.keys(WHAT) as (keyof Settings)[]).find((k) => before[k] !== s[k])
    if (!key) return
    setChanged((c) => ({ key, n: (c?.n ?? 0) + 1 }))
  }, [s])
  useEffect(() => {
    if (!changed) return
    const id = setTimeout(() => setChanged(null), 3200)
    return () => clearTimeout(id)
  }, [changed])
  const ring = changed ? TARGET[changed.key] : null

  const islandW = notch ? 168 : circle ? 38 : 150
  return (
    <div className="look-live" ref={ref} style={{ '--accent-rgb': ACCENT_RGB[s.accent ?? 'blue'] ?? ACCENT_RGB.blue } as CSSProperties} data-glass={glass ? '' : undefined}>
      <div className="look-stage" data-shape={shape}>
        <div className="look-menubar" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <div className={`look-island${notch ? ' notch' : circle ? ' circle' : ''}${ring === 'island' ? ' ring' : ''}`} style={{ width: islandW }} key={`island-${ring === 'island' ? changed?.n : 0}`}>
          <Light mode={mode} level={level} intensity={s.lightIntensity ?? 'normal'} radius={notch ? 16 : 19} round={circle} notch={notch} />
          {notch && (
            <>
              <i className="look-shoulder l" />
              <i className="look-shoulder r" />
            </>
          )}
          {!circle && <span className="sample-orb" />}
          {!circle && !notch && <span className="look-island-text">{mode === 'listening' ? 'Listening…' : mode === 'thinking' ? 'Thinking…' : 'Done'}</span>}
          {face ? (
            <span className={ring === 'face' ? 'look-face ring' : 'look-face'} key={`face-${ring === 'face' ? changed?.n : 0}`}>
              <Mascot mood={mode === 'listening' ? 'listen' : mode === 'thinking' ? 'think' : 'done'} size={circle ? 26 : 22} finish={s.faceFinish ?? 'phosphor'} still />
            </span>
          ) : (
            circle && <span className="sample-orb" />
          )}
        </div>
        <div className={`look-panel${ring === 'panel' ? ' ring' : ''}`} key={`panel-${ring === 'panel' ? changed?.n : 0}`}>
          <div className="look-panel-head">
            <span className="sample-orb small" />
            <b>Watson</b>
          </div>
          <p>Your 3 pm with Sam moved to 4. Shall I tell Claude to push the review?</p>
          <div className={`look-panel-foot${ring === 'accent' ? ' ring' : ''}`} key={`accent-${ring === 'accent' ? changed?.n : 0}`}>
            <span className="look-chip on">Tomorrow</span>
            <span className="look-chip">Friday</span>
            <span className="look-link">Details</span>
            <span className="look-send">Send</span>
          </div>
        </div>
      </div>
      <div className="look-caption" aria-live="polite">
        {changed ? (
          <span key={changed.n} className="look-caption-text">
            {WHAT[changed.key](s)}
          </span>
        ) : (
          <span className="look-caption-text quiet">Changes show here as you make them</span>
        )}
      </div>
    </div>
  )
}
