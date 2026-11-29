// The side sheet: a tall card on the right edge of the screen for long, rich answers (math,
// tables, code, charts). Copy puts the answer's Markdown on the clipboard; Close (or Esc) slides it
// away, leaving a small tab that peeks out when the pointer reaches the screen's right edge.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { SheetState } from '@shared/types'
import { Close } from './components/Icons'
import { Markdown } from './components/Markdown'
import { ChevronLeft, ChevronRight, CopyIcon, DoneIcon } from './components/RichIcons'
import { AgentMark } from './widgets/Delegation'

const SLIDE = { type: 'spring' as const, stiffness: 340, damping: 34, mass: 0.9 }
const FADE = { duration: 0.18 }

/** The pointer moves this far with the button down before the header starts dragging (a click stays a click). */
const DRAG_SLOP = 4

/**
 * Dragging by the header: after a few pixels the main process follows the pointer (so the window
 * moves smoothly even outside it); the release anywhere on the page ends it.
 */
function useHeaderDrag() {
  const [dragging, setDragging] = useState(false)
  const down = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = down.current
      if (!d || dragging || !(e.buttons & 1)) return
      if (Math.hypot(e.screenX - d.x, e.screenY - d.y) < DRAG_SLOP) return
      setDragging(true)
      window.watson.sheetDrag('start')
    }
    const up = () => {
      down.current = null
      if (dragging) {
        setDragging(false)
        window.watson.sheetDrag('end')
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('blur', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('blur', up)
    }
  }, [dragging])
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    down.current = { x: e.screenX, y: e.screenY }
  }
  const onDoubleClick = (e: ReactMouseEvent) => {
    if (!(e.target as HTMLElement).closest('button')) window.watson.sheetDock()
  }
  return { dragging, handlers: { onPointerDown, onDoubleClick } }
}

const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export function SheetView() {
  const [s, setS] = useState<SheetState | null>(null)
  const [copied, setCopied] = useState(false)
  const reduce = useReducedMotion()
  const drag = useHeaderDrag()

  useEffect(() => {
    const off = window.watson.onSheet(setS)
    void window.watson.getSheet().then((st) => setS((cur) => cur ?? st))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') window.watson.closeSheet()
      if ((e.metaKey || e.ctrlKey) && e.key === 'ArrowLeft') window.watson.sheetNav(-1)
      if ((e.metaKey || e.ctrlKey) && e.key === 'ArrowRight') window.watson.sheetNav(1)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  useEffect(() => setCopied(false), [s?.index])
  // A sheet that slides away no longer takes clicks (its mouseleave may never fire).
  useEffect(() => {
    if (s && !s.open && !s.peek) window.watson.sheetInteractive(false)
  }, [s?.open, s?.peek])

  if (!s) return null
  const item = s.items[s.index]
  const hover = { onMouseEnter: () => window.watson.sheetInteractive(true), onMouseLeave: () => window.watson.sheetInteractive(false) }
  const copy = () => {
    if (!item) return
    window.watson.copyText(item.markdown)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }
  const close = () => {
    window.watson.sheetInteractive(false)
    window.watson.closeSheet()
  }

  return (
    <div className="sheet-stage">
      <AnimatePresence>
        {s.open && item && (
          <motion.aside
            key="sheet"
            className={`sheet${drag.dragging ? ' dragging' : ''}`}
            data-docked={s.docked ? 'yes' : 'no'}
            role="complementary"
            aria-label="Answer"
            initial={reduce ? { opacity: 0 } : { x: 480, opacity: 1 }}
            animate={{ x: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { x: 480, opacity: 1 }}
            transition={reduce ? FADE : SLIDE}
            {...hover}
          >
            <header className="sheet-head" title={s.docked ? 'Drag to move' : 'Drag to move · double-click to dock'} {...drag.handlers}>
              <div className="sheet-source">
                <AgentMark name={item.provider} small />
                <span className="sheet-provider">{item.provider}</span>
                <span className="sheet-free" title="Answered by a free AI website, not Watson's own model">Free</span>
              </div>
              <div className="sheet-actions">
                {s.items.length > 1 && (
                  <div className="sheet-nav" aria-label="Earlier answers">
                    <button className="sheet-icon" onClick={() => window.watson.sheetNav(-1)} disabled={s.index <= 0} aria-label="Previous answer" title="Previous">
                      <ChevronLeft size={13} />
                    </button>
                    <span className="sheet-count">
                      {s.index + 1}/{s.items.length}
                    </span>
                    <button className="sheet-icon" onClick={() => window.watson.sheetNav(1)} disabled={s.index >= s.items.length - 1} aria-label="Next answer" title="Next">
                      <ChevronRight size={13} />
                    </button>
                  </div>
                )}
                <button className={`sheet-copy${copied ? ' done' : ''}`} onClick={copy} aria-label="Copy the answer" title="Copy as Markdown">
                  {copied ? <DoneIcon size={13} /> : <CopyIcon size={13} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button className="sheet-icon close" onClick={close} aria-label="Close" title="Close (Esc)">
                  <Close size={13} />
                </button>
              </div>
            </header>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={item.id}
                className="sheet-content"
                initial={{ opacity: 0, y: reduce ? 0 : 6 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.22 } }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
              >
                <div className="sheet-titles">
                  <h1 className="sheet-title">{item.title}</h1>
                  <div className="sheet-meta">
                    {item.kind} · {timeOf(item.at)}
                  </div>
                </div>
                <div className="sheet-scroll">
                  <div className="sheet-body">
                    <Markdown text={item.markdown} />
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </motion.aside>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {!s.open && s.peek && item && (
          <motion.button
            key="peek"
            className="sheet-peek"
            aria-label={`Show the last answer: ${item.title}`}
            title={item.title}
            initial={reduce ? { opacity: 0 } : { x: 22, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { x: 22, opacity: 0 }}
            transition={reduce ? FADE : { type: 'spring', stiffness: 420, damping: 30 }}
            onClick={() => window.watson.openSheet()}
            {...hover}
          >
            <span className="sheet-peek-grip" />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  )
}
