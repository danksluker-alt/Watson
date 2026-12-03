// When a reminder is due: quick picks (Later today, Tonight, Tomorrow, This weekend, Next week), or a date and a time of
// your own. Opens in place under the reminder (or the add box) in Today's reminders card. Rules: shared/reminderDue.ts.
import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { clockLabel, dueLabel, quickDues, ymd, type Due } from '@shared/reminderDue'

const same = (a: Due | null | undefined, b: Due) => Boolean(a && a.date === b.date && (a.time ?? '') === (b.time ?? ''))

export function DuePicker({ value, onPick, onClose }: { value: Due | null; onPick: (d: Due | null) => void; onClose: () => void }) {
  const now = useMemo(() => new Date(), [])
  const quick = useMemo(() => quickDues(now), [now])
  const tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  const [date, setDate] = useState(value?.date ?? tomorrow)
  const [time, setTime] = useState(value?.time ?? '09:00')
  const [withTime, setWithTime] = useState(value ? Boolean(value.time) : true)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current
    // The first quick pick takes the keyboard, so Tab / Enter work at once.
    el?.querySelector<HTMLButtonElement>('.due-quick button')?.focus({ preventScroll: true })
  }, [])
  // Once it has opened to its full height, all of it comes into view. The dashboard's Ask box floats over the page's
  // lower edge, so the page is scrolled by hand to clear it.
  const reveal = () => {
    const el = root.current
    const page = el?.closest('.home-scroll')
    if (!el || !page) return el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    const over = el.getBoundingClientRect().bottom - (page.getBoundingClientRect().bottom - 96)
    if (over > 0) page.scrollBy({ top: over, behavior: 'smooth' })
  }
  const custom: Due = { date, ...(withTime ? { time } : {}) }
  return (
    <motion.div
      ref={root}
      className="due-pick"
      role="dialog"
      aria-label="When"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ type: 'spring', visualDuration: 0.28, bounce: 0 }}
      onAnimationComplete={(def) => {
        if (def !== 'exit') reveal()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="due-inner">
        <div className="due-quick">
          {quick.map((q) => (
            <button key={q.id} type="button" className={same(value, q.due) ? 'on' : ''} onClick={() => onPick(q.due)}>
              <b>{q.label}</b>
              <span>{q.id === 'later' || q.id === 'tonight' || q.id === 'tomorrow' ? clockLabel(q.due.time!) : dueLabel(q.due, now)}</span>
            </button>
          ))}
        </div>
        <div className="due-custom">
          <label className="due-field">
            <input type="date" value={date} min={ymd(now)} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
          </label>
          <label className={`due-field${withTime ? '' : ' off'}`}>
            <input type="time" value={time} step={300} disabled={!withTime} onChange={(e) => e.target.value && setTime(e.target.value)} aria-label="Time" />
          </label>
          <button type="button" className={`due-time-toggle${withTime ? ' on' : ''}`} role="switch" aria-checked={withTime} onClick={() => setWithTime(!withTime)}>
            <span className={`due-switch${withTime ? ' on' : ''}`} aria-hidden>
              <i />
            </span>
            At a time
          </button>
          <button type="button" className="glass-btn due-set" onClick={() => onPick(custom)}>
            Set
          </button>
        </div>
        <div className="due-foot">
          <span>{dueLabel(custom, now)}</span>
          {value && (
            <button type="button" className="due-clear" onClick={() => onPick(null)}>
              No date
            </button>
          )}
          <button type="button" className="due-close" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </motion.div>
  )
}
