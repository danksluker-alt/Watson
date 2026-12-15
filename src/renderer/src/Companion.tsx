// Watson on the side (the "companion" window, main/companion.ts): the conversation with its graphs, formulas and cards,
// beside whatever you're reading, on any screen. Drag it by its header, resize it from any edge, ask from the box at
// the bottom (or the mic); "Back to the notch" flies it back where it came from.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { Block, HistoryData, HistoryTurn, UIState } from '@shared/types'
import { pastBlocks } from '@shared/waiting'
import { Blocks } from './widgets/Blocks'
import { Markdown } from './components/Markdown'
import { Orb } from './components/Orb'
import { Mic } from './components/Icons'
import { AgentMark } from './widgets/Delegation'
import { AttachChips, askText, useAttach } from './Attach'

const status = (s: UIState) =>
  s.phase === 'listening' ? 'Listening…' : s.phase === 'thinking' ? 'Thinking…' : s.phase === 'speaking' ? 'Speaking…' : 'Watson'

function Turn({ t, live }: { t: HistoryTurn; live?: Block[] }) {
  return (
    <div className="cp-turn">
      {t.you.trim() && <div className="cp-you">{t.you}</div>}
      {t.watson.trim() && (
        <div className="cp-watson">
          <Markdown text={t.watson} />
        </div>
      )}
      {pastBlocks(t.blocks, live).length ? <Blocks blocks={pastBlocks(t.blocks, live)} appear={false} /> : null}
    </div>
  )
}

export function CompanionView() {
  const [s, setS] = useState<UIState | null>(null)
  const [h, setH] = useState<HistoryData | null>(null)
  const [text, setText] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  // "Hand to <agent>": a quick check mark when the words landed in the agent's box.
  const [handed, setHanded] = useState('')
  useEffect(() => window.watson.onCompanionDraft((t) => setText(t)), [])
  // Files and pictures dropped on the window or pasted in the box go with the next question.
  const attach = useAttach()
  // The window's own motion (main/companion.ts): the page fades its words in after a grow, keeps them while lifted off
  // the dashboard, and blurs them away into the notch's black before it shrinks.
  const [motionPhase, setMotionPhase] = useState<'lift' | 'grow' | 'leave' | 'still'>('still')
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null
    const off = window.watson.onCompanionMotion((phase) => {
      if (t) clearTimeout(t)
      setMotionPhase(phase)
      if (phase !== 'leave') t = setTimeout(() => setMotionPhase('still'), 700)
    })
    return () => {
      off()
      if (t) clearTimeout(t)
    }
  }, [])

  useEffect(() => {
    void window.watson.getState().then(setS)
    const off = window.watson.onState(setS)
    void window.watson.getHistory().then(setH)
    const offH = window.watson.onHistory(setH)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && window.watson.companionBack()
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      offH()
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // Newest at the bottom, like a chat: it follows new words as they arrive.
  const busy = Boolean(s && s.phase !== 'idle')
  const turns = (h?.turns ?? []).filter((t) => t.you.trim() || t.watson.trim()).slice(-8)
  // While a turn is live its words show below; once its saved copy is in the history, that copy takes its place as it
  // is (never twice, and nothing fades out over it: the two side by side for a moment read as a flicker).
  const liveFrom = useRef(0)
  if (busy && !liveFrom.current) liveFrom.current = Date.now()
  if (!busy) liveFrom.current = 0
  const newest = turns.at(-1)
  const landed = Boolean(busy && s?.transcript.trim() && newest && newest.you === s.transcript && newest.at >= liveFrom.current - 1000)
  const live = busy && !landed
  const shownTurns = turns
  // It follows only while you're at the bottom (scrolled up to reread = left alone), and only when the conversation
  // itself changes: a state push (a song, a "Copied" flash) is a fresh object every time.
  const pinned = useRef(true)
  const panelKey = (s?.panel?.blocks ?? []).map((b) => b.type).join(',')
  useEffect(() => {
    const el = scroll.current
    if (!el) return
    const onScroll = () => (pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [s === null])
  useEffect(() => {
    const el = scroll.current
    if (el && pinned.current) el.scrollTo({ top: el.scrollHeight, behavior: reduce ? 'auto' : 'smooth' })
  }, [turns.length, s?.reply, panelKey, s?.transcript, reduce])

  if (!s) return null
  const send = () => {
    const v = askText(text, attach.files)
    if (!v) return
    pinned.current = true // your own question always brings the answer into view
    if (attach.files.length) window.watson.askFiles(v, attach.files.map((f) => f.path))
    else window.watson.ask(v)
    attach.clear()
    setText('')
  }
  return (
    <div className="cp" data-motion={motionPhase} {...attach.dropProps}>
      <header className="cp-head">
        <span className="cp-orb">
          <Orb phase={s.phase} size={22} />
        </span>
        <span className={`cp-title${s.phase === 'thinking' ? ' shimmer' : ''}`}>{status(s)}</span>
        <button className="cp-back" onClick={() => window.watson.companionBack()} title="Back to the notch (Esc)" aria-label="Back to the notch">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M3 9.5L8 4.5l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 12.5h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span>Back to the notch</span>
        </button>
      </header>
      <div className="cp-scroll" ref={scroll}>
        {!shownTurns.length && !live && <p className="cp-empty" title="Answers, graphs and formulas stay here beside what you’re reading.">Ask anything</p>}
        {shownTurns.map((t) => (
          <Turn key={t.id} t={t} live={s.panel?.blocks} />
        ))}
        <AnimatePresence initial={false}>
          {live && (
            <motion.div key="live" className="cp-turn live" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }}>
              {s.transcript.trim() && <div className="cp-you">{s.transcript}</div>}
              {s.reply.trim() && (
                <div className="cp-watson">
                  <Markdown text={s.reply} />
                </div>
              )}
              {s.panel?.blocks?.length ? <Blocks blocks={s.panel.blocks} /> : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <AttachChips files={attach.files} onRemove={attach.remove} />
      <form
        className={attach.over ? 'cp-ask drop-over' : 'cp-ask'}
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} onPaste={attach.onPaste} placeholder={attach.files.length ? 'Ask about this…' : 'Ask Watson…'} aria-label="Ask Watson" spellCheck={false} />
        {(s.partners ?? []).map((p) => (
          <button
            key={p.id}
            type="button"
            className={`cp-hand${handed === p.id ? ' sent' : ''}`}
            onClick={() => {
              void window.watson.handToPartner(text, p.id).then((ok) => {
                if (!ok) return
                setText('')
                setHanded(p.id)
                setTimeout(() => setHanded(''), 1400)
              })
            }}
            aria-label={`Hand to ${p.name}`}
            title={text.trim() ? `Put this in ${p.name}’s box` : `Put Watson’s last answer in ${p.name}’s box`}
          >
            <AgentMark name={p.mark} size={16} />
          </button>
        ))}
        <button type="button" className={`cp-mic${s.phase === 'listening' ? ' on' : ''}`} onClick={() => window.watson.toggleListen()} aria-label="Talk" title="Talk">
          <Mic size={14} />
        </button>
      </form>
    </div>
  )
}
