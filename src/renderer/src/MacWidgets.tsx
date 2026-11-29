// The desktop widgets (any app's, iPhone widgets included) mirrored live in the dashboard. macOS
// draws widgets only on the desktop and in Notification Center, so these are pictures of them,
// refreshed on this Mac while the dashboard is open. Pictures live in memory only.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { HistoryData, MacWidget, MacWidgets, UIState } from '@shared/types'
import { Check, Close, Monitor, Pin, Plus, Refresh } from './components/Icons'
import { Markdown } from './components/Markdown'
import { Blocks } from './widgets/Blocks'
import { INSET, MacMirror, WidgetSteps } from './widgets/MacMirror'

export const CELL = 150
export const GAP = 14
const REFRESH_MS = 90_000

/** Grid cells a widget covers, like the desktop's own grid (small 1×1, medium 2×1, large 2×2, extra large 4×2). */
const span = (pt: number) => Math.max(1, Math.min(4, Math.round((pt - INSET * 2 + 16) / 180)))

/** Live pictures while the dashboard is visible: every 90 s, and when it comes back to the front. */
function useMacWidgets(active: boolean) {
  const [data, setData] = useState<MacWidgets | null>(null)
  const [busy, setBusy] = useState(false)
  const last = useRef(0)
  const refresh = useCallback(async () => {
    last.current = Date.now()
    setBusy(true)
    try {
      setData(await window.watson.macWidgets())
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    if (!active) return
    if (Date.now() - last.current > 15_000) void refresh()
    const tick = setInterval(() => document.visibilityState === 'visible' && void refresh(), REFRESH_MS)
    const back = () => Date.now() - last.current > 15_000 && void refresh()
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      clearInterval(tick)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [active, refresh])
  return { data, busy, refresh }
}

/** Columns of the widget grid: at least four (so an extra-large widget fits), cells shrink in a narrow window. */
export function useGrid() {
  const [width, setWidth] = useState(0)
  const ro = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect()
    if (!el) return
    ro.current = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.current.observe(el)
  }, [])
  const cell = width && width < CELL * 4 + GAP * 3 ? Math.floor((width - GAP * 3) / 4) : CELL
  const cols = Math.max(4, Math.floor((width + GAP) / (cell + GAP)))
  return { ref, cell, cols }
}

type Asked = { id: number; question: string; at: number }

export function MacWidgetsSection({ query, focusId, h, s }: { query: string; focusId?: number; h: HistoryData; s: UIState | null }) {
  const { data, busy, refresh } = useMacWidgets(true)
  const grid = useGrid()
  const [how, setHow] = useState(false)
  const [asked, setAsked] = useState<Asked | null>(null)
  const [pinned, setPinned] = useState<number | null>(null)

  const q = query.trim().toLowerCase()
  const list = (data?.widgets ?? []).filter((w) => !q || w.label.toLowerCase().includes(q))
  const open = asked ? data?.widgets.find((w) => w.id === asked.id) : undefined

  const ask = async (w: MacWidget) => {
    const at = Date.now()
    setAsked({ id: w.id, question: '', at })
    const question = await window.watson.askMacWidget(w.id)
    setAsked({ id: w.id, question, at })
  }
  const pin = (w: MacWidget) => {
    window.watson.pinMacWidget(w.id)
    setPinned(w.id)
    setTimeout(() => setPinned((p) => (p === w.id ? null : p)), 1600)
  }

  const k = grid.cell / (180 - INSET * 2)
  return (
    <section className="w-section">
      <header className="w-section-head">
        <span className="w-section-icon mac">
          <Monitor size={13} />
        </span>
        <h3>On this Mac</h3>
        {data?.allowed !== false && (
          <button className={busy ? 'icon-btn spinning' : 'icon-btn'} aria-label="Refresh" title="Refresh" onClick={() => void refresh()}>
            <Refresh size={14} />
          </button>
        )}
      </header>

      {data && data.helper && !data.allowed ? (
        <div className="mw-allow">
          <span className="mw-allow-icon">
            <Monitor size={18} />
          </span>
          <div className="mw-allow-text">
            <strong>Screen Recording</strong>
            <span>Needed to mirror your widgets</span>
          </div>
          <button
            className="btn primary"
            onClick={() => {
              void window.watson.requestPermissions()
              window.watson.openPrivacyPane('ScreenCapture')
            }}
          >
            Open Settings
          </button>
        </div>
      ) : (
        <div ref={grid.ref} className="mw-grid" style={{ gridTemplateColumns: `repeat(${grid.cols}, ${grid.cell}px)`, gridAutoRows: `${grid.cell}px`, gap: GAP }}>
          {!data &&
            [2, 1, 1].map((c, i) => <div key={i} className="mw-tile ghost" style={{ gridColumn: `span ${c}`, borderRadius: 22 * k }} />)}
          {list.map((w) => (
            <div
              key={w.id}
              className={`mw-tile${focusId === w.id ? ' focus' : ''}`}
              data-id={w.id}
              title={w.label}
              role="button"
              aria-label={w.label}
              style={{ gridColumn: `span ${span(w.width)}`, gridRow: `span ${span(w.height)}` }}
              onClick={() => void ask(w)}
            >
              {w.image ? <MacMirror w={w} radius={22 * k} /> : <div className="mw-blank" style={{ borderRadius: 22 * k }} />}
              <button
                className={pinned === w.id ? 'mw-pin done' : 'mw-pin'}
                aria-label="Pin to screen"
                title="Pin to screen"
                onClick={(e) => {
                  e.stopPropagation()
                  pin(w)
                }}
              >
                {pinned === w.id ? <Check size={12} /> : <Pin size={12} />}
              </button>
            </div>
          ))}
          {data && !q && (
            <button
              className={how ? 'mw-add how' : 'mw-add'}
              style={{ gridColumn: `span ${how ? 2 : 1}`, borderRadius: 22 * k }}
              aria-label="Add widget"
              title="Add widget"
              onClick={() => setHow(!how)}
            >
              {how ? (
                <WidgetSteps />
              ) : (
                <Plus size={22} />
              )}
            </button>
          )}
        </div>
      )}

      {asked && open && <WidgetSheet w={open} asked={asked} h={h} s={s} onClose={() => setAsked(null)} onPin={() => pin(open)} pinned={pinned === open.id} />}
    </section>
  )
}

/** One widget, bigger, with Watson's reading of it. */
function WidgetSheet({ w, asked, h, s, onClose, onPin, pinned }: { w: MacWidget; asked: Asked; h: HistoryData; s: UIState | null; onClose: () => void; onPin: () => void; pinned: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const turn = asked.question ? [...h.turns].reverse().find((t) => t.you === asked.question && t.at >= asked.at - 3000) : undefined
  const live = !turn && s && s.phase !== 'idle' && s.transcript === asked.question
  const wide = w.width > 400
  return (
    <div className="mw-sheet-back" onClick={onClose}>
      <div className={wide ? 'mw-sheet wide' : 'mw-sheet'} role="dialog" aria-label={w.label} onClick={(e) => e.stopPropagation()}>
        <div className="mw-sheet-top">
          <span className="mw-sheet-title">{w.label}</span>
          <button className={pinned ? 'icon-btn done' : 'icon-btn'} aria-label="Pin to screen" title="Pin to screen" onClick={onPin}>
            {pinned ? <Check size={14} /> : <Pin size={14} />}
          </button>
          <button className="icon-btn" aria-label="Close" title="Close" onClick={onClose}>
            <Close size={13} />
          </button>
        </div>
        <div className="mw-sheet-body">
          <MacMirror w={w} className="mw-sheet-mirror" style={{ width: Math.min(w.width - INSET * 2, wide ? 640 : 300) }} />
          <div className="mw-answer">
            {turn ? (
              <>
                {turn.watson && <div className={turn.watson.startsWith('⚠︎') ? 'mw-answer-text err' : 'mw-answer-text'}><Markdown text={turn.watson} /></div>}
                {turn.blocks && turn.blocks.length > 0 && <Blocks blocks={turn.blocks} />}
              </>
            ) : live && s?.reply ? (
              <div className="mw-answer-text">
                <Markdown text={s.reply} />
              </div>
            ) : (
              <div className="mw-reading">
                <span className="shimmer">Reading…</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
