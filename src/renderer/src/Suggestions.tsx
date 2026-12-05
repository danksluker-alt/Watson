// Today's suggestions: a small pill with a few overlapping coloured icons and one line; opened, a row per suggestion
// with Start and ×. They come from the day (shared/suggestions.ts) and are gone when nothing fits.
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { SuggestIcon, Suggestion } from '@shared/suggestions'
import { suggestLine } from '@shared/suggestions'
import { Collapse } from './components/Collapse'
import { Check, Checklist, Chevron, Clock, Close, Envelope, Mic, Monitor, Note, Sparkle } from './components/Icons'

const GLYPH: Record<SuggestIcon, (size: number) => React.ReactNode> = {
  record: (s) => <Mic size={s} />,
  join: (s) => <Monitor size={s} />,
  late: (s) => <Clock size={s} />,
  homework: (s) => <Checklist size={s} />,
  followup: (s) => <Envelope size={s} />,
  notes: (s) => <Note size={s} />,
  prep: (s) => <Sparkle size={s} />,
  due: (s) => <Check size={s} />,
}

function Disc({ icon, size = 26 }: { icon: SuggestIcon; size?: number }) {
  return (
    <span className={`sg-disc i-${icon}`} style={{ width: size, height: size }} aria-hidden>
      {GLYPH[icon](Math.round(size * 0.5))}
    </span>
  )
}

/** Start: each kind of suggestion has one path, ending in something you see (a question, a card, a box). */
function start(s: Suggestion, openBox: () => void) {
  const a = s.action
  if (a.type === 'record') window.watson.askRecording(a.title, a.room)
  else if (a.type === 'join') window.watson.openExternal(a.url)
  else if (a.type === 'ask') window.watson.ask(a.text)
  else if (a.type === 'recording') window.watson.openLibrary('recording', a.id, 'card')
  else if (a.type === 'addTo') openBox()
  else if (a.type === 'show') document.querySelector(`.today-card2.k-${a.card}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

/** The "Any homework?" box: each Enter adds one reminder to that list; the words stay until it's really saved. */
function AddBox({ list, placeholder }: { list: string; placeholder: string }) {
  const [text, setText] = useState('')
  const [added, setAdded] = useState<string[]>([])
  const [err, setErr] = useState('')
  const busy = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const add = async () => {
    const t = text.trim()
    if (!t || busy.current) return
    busy.current = true
    setErr('')
    const r = await window.watson.addTodayReminder(t, list).finally(() => (busy.current = false))
    if (r.ok) {
      setText((now) => (now.trim() === t ? '' : now))
      setAdded((x) => [...x, t])
    } else setErr(r.error ?? 'Couldn’t add it.')
  }
  return (
    <form
      className="sg-box"
      onSubmit={(e) => {
        e.preventDefault()
        if (!(e.nativeEvent as unknown as { isComposing?: boolean }).isComposing) void add()
      }}
    >
      <input ref={ref} value={text} onChange={(e) => (setText(e.target.value), setErr(''))} placeholder={placeholder} aria-label={`Add to ${list}`} />
      {added.length > 0 && (
        <span className="sg-added">
          <Check size={10} /> {added.length === 1 ? `Added to ${list}` : `${added.length} added to ${list}`}
        </span>
      )}
      {err && <span className="sg-err">{err}</span>}
    </form>
  )
}

export function SuggestPill({ list, onDismiss }: { list: Suggestion[]; onDismiss: (key: string) => void }) {
  const [open, setOpen] = useState(false)
  const [box, setBox] = useState<string | null>(null)
  // The pill closes itself when the last suggestion goes.
  useEffect(() => {
    if (!list.length) setOpen(false)
    if (box && !list.some((s) => s.key === box)) setBox(null)
  }, [list, box])
  if (!list.length) return null
  const areas = new Set(list.map((s) => s.area))
  return (
    <section className={`sg${open ? ' open' : ''}`} data-area={areas.size === 1 ? [...areas][0] : 'mixed'} aria-label="Suggestions">
      <button type="button" className="sg-pill" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="sg-stack" aria-hidden>
          {list.map((s, i) => (
            <span key={s.key} className="sg-stack-item" style={{ zIndex: list.length - i }}>
              <Disc icon={s.icon} size={24} />
            </span>
          ))}
        </span>
        <span className="sg-line">{suggestLine(list)}</span>
        <span className="sg-chev" aria-hidden>
          <Chevron size={11} open={open} />
        </span>
      </button>
      <Collapse open={open}>
        <div className="sg-rows" role="list">
          <AnimatePresence initial={false}>
            {list.map((s) => (
              <motion.div
                key={s.key}
                role="listitem"
                className={`sg-row a-${s.area}`}
                data-key={s.key}
                layout="position"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }}
                transition={{ duration: 0.22, ease: [0.2, 0.9, 0.3, 1] }}
              >
                <Disc icon={s.icon} size={32} />
                <span className="sg-text">
                  <b>{s.title}</b>
                  <span>{s.detail}</span>
                  {box === s.key && s.action.type === 'addTo' && <AddBox list={s.action.list} placeholder={s.action.placeholder} />}
                </span>
                <span className="sg-acts">
                  {box !== s.key && (
                    <button type="button" className={`sg-go${s.icon === 'record' ? ' rec' : ''}`} onClick={() => start(s, () => setBox(s.key))}>
                      {s.icon === 'record' && <i aria-hidden />}
                      {s.go}
                    </button>
                  )}
                  <button type="button" className="sg-x" aria-label={`Not now: ${s.title}`} title="Not now" onClick={() => onDismiss(s.key)}>
                    <Close size={9} />
                  </button>
                </span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </Collapse>
    </section>
  )
}
