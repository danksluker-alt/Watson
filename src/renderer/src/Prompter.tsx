// The teleprompter under the notch: the script in big lines that glide up past a reading line (marked at both sides)
// at the speed you set, so you read it while looking at the camera. It never starts by itself; Space plays and pauses,
// ↑/↓ change the speed, ←/→ go by section, R restarts, the wheel scrolls by hand (and pauses), Esc closes (Overlay).
// Only a requestAnimationFrame loop while playing moves it: paused or idle, nothing runs. Rules in shared/prompter.ts.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useReducedMotion } from 'motion/react'
import type { UIState } from '@shared/types'
import { advance, BASE_WPM, clampPos, clampSpeed, endPos, jumpSection, parseScript, readingTime, restPos, sectionAt, speedLabel, stepSpeed, timeline, visualPos } from '@shared/prompter'
import { Back, Chevron, Close, Minus, Pause, Play, Plus, ToStart } from './components/Icons'

/** One row of text (px), the rows' widest line (px) and where the reading line's centre sits in the view. */
const LH = 40
const TEXT_W = 560
const READ_Y = 48

let measureCtx: CanvasRenderingContext2D | null = null
/** The width of a line as the lines are drawn (bold 28 px display type). */
function measurer(): (s: string) => number {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  const ctx = measureCtx
  if (!ctx) return (s) => s.length * 15
  const family = getComputedStyle(document.documentElement).getPropertyValue('--display').trim() || 'sans-serif'
  ctx.font = `700 28px ${family}`
  // A hair of room for letter-spacing and rounding: a line never touches the edge.
  return (s) => ctx.measureText(s).width * 1.02
}

type Loaded = { text: string; title: string; speed: number }

export function Prompter({ s }: { s: UIState }) {
  const v = s.prompter?.v ?? 0
  const [script, setScript] = useState<Loaded | null | 'loading'>('loading')
  const [speed, setSpeedState] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [started, setStarted] = useState(false)
  const [section, setSection] = useState(0)
  const reduce = Boolean(useReducedMotion())
  const pos = useRef(restPos(0))
  const sectionRef = useRef(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)

  // A new script (or the same one opened again): from the top, paused.
  useEffect(() => {
    let live = true
    setScript('loading')
    void window.watson.prompter
      .get()
      .then((r) => {
        if (!live) return
        setScript(r)
        if (r) setSpeedState(clampSpeed(r.speed))
        // The same words opened again keep their lines: put them back at the top.
        requestAnimationFrame(() => live && applyRef.current())
      })
      .catch(() => live && setScript(null))
    pos.current = restPos(0)
    sectionRef.current = 0
    setSection(0)
    setPlaying(false)
    setStarted(false)
    return () => {
      live = false
    }
  }, [v])

  const text = script && script !== 'loading' ? script.text : ''
  const { sections, lines } = useMemo(() => parseScript(text, TEXT_W, measurer()), [text])
  const cum = useMemo(() => timeline(lines, BASE_WPM * speed), [lines, speed])
  const n = lines.length

  /** Draws the current position: one transform and one variable (the lines' fades read it), no re-render. */
  const apply = useCallback(() => {
    const p = pos.current
    const shown = reduce ? Math.min(Math.max(0, n - 1), Math.floor(p)) : visualPos(p)
    const el = trackRef.current
    if (el) {
      el.style.setProperty('--pos', shown.toFixed(4))
      el.style.transform = `translate3d(0, ${(-shown * LH).toFixed(2)}px, 0)`
    }
    if (rootRef.current) rootRef.current.dataset.pos = p.toFixed(3)
    const sec = sectionAt(sections, Math.floor(p))
    if (sec !== sectionRef.current) {
      sectionRef.current = sec
      setSection(sec)
    }
  }, [reduce, n, sections])
  useEffect(() => apply(), [apply])
  const applyRef = useRef(apply)
  applyRef.current = apply

  // Playing: a frame loop moves the reading line at the speed's pace and stops at the end.
  useEffect(() => {
    if (!playing || !n) return
    let last = performance.now()
    let raf = 0
    const end = endPos(n)
    const tick = (t: number) => {
      const dt = Math.min(0.25, Math.max(0, (t - last) / 1000))
      last = t
      pos.current = Math.min(end, advance(pos.current, dt, cum))
      apply()
      if (pos.current >= end) return setPlaying(false)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, n, cum, apply])

  const playingRef = useRef(false)
  playingRef.current = playing
  const toggle = useCallback(() => {
    if (!n) return
    setStarted(true)
    // At the end, play starts over.
    if (!playingRef.current && pos.current >= endPos(n) - 1e-6) {
      pos.current = restPos(0)
      apply()
    }
    setPlaying(!playingRef.current)
  }, [n, apply])
  const restart = useCallback(() => {
    pos.current = restPos(0)
    apply()
  }, [apply])
  const goSection = useCallback(
    (dir: -1 | 1) => {
      pos.current = jumpSection(sections, pos.current, dir)
      apply()
    },
    [sections, apply],
  )
  const changeSpeed = useCallback((dir: -1 | 1) => {
    setSpeedState((x) => {
      const next = stepSpeed(x, dir)
      if (next !== x) window.watson.prompter.setSpeed(next)
      return next
    })
  }, [])

  // The keys (Esc is the overlay's: it closes only the teleprompter).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key
      if (k === ' ' || e.code === 'Space') toggle()
      else if (k === 'ArrowUp') changeSpeed(1)
      else if (k === 'ArrowDown') changeSpeed(-1)
      else if (k === 'ArrowLeft') goSection(-1)
      else if (k === 'ArrowRight') goSection(1)
      else if (k === 'r' || k === 'R') restart()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle, changeSpeed, goSection, restart])

  // By hand: the wheel or trackpad moves the script (and pauses it); play carries on from there.
  const onWheel = (e: React.WheelEvent) => {
    e.stopPropagation()
    if (!n) return
    setPlaying(false)
    const px = e.deltaMode === 1 ? e.deltaY * LH : e.deltaY
    pos.current = clampPos(pos.current + px / LH, n)
    apply()
  }

  // Buttons never take focus from a click, so Space keeps meaning play/pause.
  const noFocus = (e: React.MouseEvent) => e.preventDefault()
  const sec = sections[section]
  const loading = script === 'loading'

  return (
    <div className="prompter" ref={rootRef} data-playing={playing ? 'yes' : 'no'} data-reduce={reduce ? 'yes' : undefined} style={{ '--tp-lh': `${LH}px`, '--tp-read': `${READ_Y}px`, '--tp-text': `${TEXT_W}px` } as CSSProperties}>
      <div className="tp-head">
        {sec ? (
          <div className="tp-section" title="← → change section">
            <button className="tb-btn tp-small" onMouseDown={noFocus} onClick={() => goSection(-1)} disabled={section === 0} aria-label="Previous section">
              <Back size={12} />
            </button>
            <span className="tp-section-label">
              <span className="tp-section-name">{sec.title}</span> <span className="tp-section-n">{`${section + 1}/${sections.length}`}</span>
            </span>
            <button className="tb-btn tp-small" onMouseDown={noFocus} onClick={() => goSection(1)} disabled={section >= sections.length - 1} aria-label="Next section">
              <Chevron size={12} />
            </button>
          </div>
        ) : (
          <div className="tp-section tp-section-empty">
            <span className="tp-section-label">Teleprompter</span>
          </div>
        )}
        <button className="tb-close tp-close" onMouseDown={noFocus} onClick={() => window.watson.prompter.close()} aria-label="Close the teleprompter" title="Close (Esc)">
          <Close size={9} />
        </button>
      </div>

      <div className="tp-view" onWheel={onWheel}>
        {n ? (
          <>
            <div className="tp-track" ref={trackRef}>
              {lines.map((l, i) => (
                <div key={i} className="tp-line" style={{ '--i': i } as CSSProperties}>
                  {l.text}
                </div>
              ))}
            </div>
            <span className="tp-mark left" aria-hidden />
            <span className="tp-mark right" aria-hidden />
          </>
        ) : (
          <div className="tp-empty">
            {loading ? null : (
              <>
                <div className="tp-empty-title">No script yet</div>
                <div className="tp-empty-sub">Ask Watson to put a note or a few words on the teleprompter.</div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="tp-foot">
        <div className="tp-group">
          <button className="tb-btn main" onMouseDown={noFocus} onClick={toggle} disabled={!n} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
            {playing ? <Pause size={12} /> : <Play size={12} />}
          </button>
          <button className="tb-btn tp-restart" onMouseDown={noFocus} onClick={restart} disabled={!n} aria-label="Restart" title="Restart (R)">
            <ToStart size={11} />
          </button>
        </div>
        {n > 0 && !started && (
          <div className="tp-hint">
            Press <kbd>Space</kbd> to start
          </div>
        )}
        <div className="tp-group tp-speed" title={n ? `${readingTime(lines, speed)} at this speed · ↑ ↓` : '↑ ↓'}>
          <button className="tb-btn" onMouseDown={noFocus} onClick={() => changeSpeed(-1)} disabled={speed <= 0.5} aria-label="Slower">
            <Minus size={11} />
          </button>
          <span className="tp-speed-label" aria-live="polite">
            {speedLabel(speed)}
          </span>
          <button className="tb-btn" onMouseDown={noFocus} onClick={() => changeSpeed(1)} disabled={speed >= 3} aria-label="Faster">
            <Plus size={11} />
          </button>
        </div>
      </div>
    </div>
  )
}
