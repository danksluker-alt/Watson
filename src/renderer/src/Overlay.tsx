// The island: a black pill at the top of the screen that springs open into
// a live caption while you talk, into an editor when you dictate to review,
// and into a full panel when there's something to see.
import { HOVER_DELAY, newWheel, wheelGesture } from '@shared/gestures'
import type { MenuEntry } from '@shared/menus'
import { ServiceMark } from './components/ServiceMark'
import { Mascot } from './components/Mascot'
import { moodOf } from '@shared/mascot'
import { lateNight } from '@shared/delight'
import { doorRoom, notchBase, notchCorners, notchDepth, notchFace, notchWidths } from '@shared/notchSize'
import { blockWaits } from '@shared/waiting'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { busyAgents } from '@shared/settle'
import { MAX_DOORS, MAX_PARTNERS, partnerOf } from '@shared/partner'
import { AgentPicker } from './AgentPicker'
import { AgentTalkView } from './AgentTalk'
import { AgentCallView, CallPicker, CallSwitch, callPickWidth } from './AgentCall'
import { useArrange } from './useArrange'
import { Buddy } from './components/Buddy'
import type { PartnerDoorState, UIState } from '@shared/types'
import { WIDTH, isReviewing, modeOf, type Mode } from './islandMode'
import { readable } from '@shared/linkText'
import { AppMark } from './components/AppMark'
import { ArrowUp, Bell, Bolt, Paperclip, Check, Close, Crop, Grid, InsertText, Keyboard, Mic, Next, Pause, Pencil, Play, Plus, Power, Sparkle, Speaker, Trash, Warning, Wave } from './components/Icons'
import { BatteryBars, BudsGlyph, DotClock, EqBars, WorkDots } from './components/Readouts'
import { clockIn } from '@shared/dotMatrix'
import { SongCover } from './components/Cover'
import { Markdown } from './components/Markdown'
import { replyRepeatsPanel } from '@shared/sayOrShow'
import { Bars, Orb } from './components/Orb'
import { IslandRadius, VoiceField } from './components/VoiceField'
import { play, warmAudio } from './sounds'
import { Blocks } from './widgets/Blocks'
import { AgentMark, UnreadMark } from './widgets/Delegation'
import { RingingCard } from './widgets/Timers'
import { FileChip, KindBadge } from './components/FileChip'
import { SpokenLine, Words } from './components/Words'
import { canDismiss, hoverLine, pageFor, pillWidth, useHoldToMove, useLive, type LiveItem } from './pill'
import { Light } from './light/Light'
import { Prompter } from './Prompter'
import { lightMode } from '@shared/light'

const SPRING = { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.9 }
// The island's shape. Opening and closing are calm: a critically damped spring (~0.42 s) that never overshoots, so the
// island reads as part of the Mac. Only the pointer arriving or leaving gets a little life (HOVER). Reduce Motion: a
// short ease. Growing goes wide first, then tall; shrinking folds up first, then narrows, like a sheet being put away.
const OPEN = { type: 'spring' as const, visualDuration: 0.42, bounce: 0 }
// A notch's lower corners and the shoulders where it meets the
// screen's edge are CSS (--notch-sh from --sh-rest / --sh-open). All of them come from `notchCorners`: in proportion to
// the Mac's own notch depth (or its menu bar's), the way Apple draws the camera notch.
const HOVER = { type: 'spring' as const, visualDuration: 0.34, bounce: 0.28 }
// Putting the island away: a touch slower than opening, with a soft settle at the end (bounce 0.14), so a panel full of
// cards folds into the notch or pill like it's being tucked in rather than snapping shut.
const CLOSE = { type: 'spring' as const, visualDuration: 0.5, bounce: 0.14 }
// A notch, or anything closing into a note, closes without a bounce: a settle past the note's size and back read as
// the island jumping (narrower and shallower than the note for a moment, then catching up).
const NOTCH_CLOSE = { type: 'spring' as const, visualDuration: 0.48, bounce: 0 }
const QUIET = { duration: 0.15, ease: [0.4, 0, 0.2, 1] as const }
type IslandMove = 'open' | 'hover' | 'reduced'
const islandTransition = (growing: boolean, move: IslandMove) => {
  if (move === 'reduced') return { default: QUIET, scale: QUIET }
  if (move === 'hover') return { default: HOVER, scale: SPRING }
  return growing
    ? { default: OPEN, left: OPEN, width: OPEN, height: { ...OPEN, delay: 0.05 }, borderRadius: OPEN, scale: SPRING }
    : { default: CLOSE, left: { ...CLOSE, delay: 0.06 }, width: { ...CLOSE, delay: 0.06 }, height: CLOSE, borderRadius: CLOSE, scale: SPRING }
}
// What's inside cross-fades: the old view leaves quickly, the new one arrives once the shape is on its way.
const EASE_OUT = [0.22, 1, 0.36, 1] as const
const contentMotion = {
  initial: { opacity: 0, scale: 0.97, filter: 'blur(6px)' },
  // pointerEvents comes back at once: a view that re-enters while still fading out (Esc, then a click
  // within 140 ms) would otherwise keep the exit's "none", and clicks would fall through to the island.
  animate: { opacity: 1, scale: 1, filter: 'blur(0px)', pointerEvents: 'auto' as const, transition: { duration: 0.34, delay: 0.07, ease: EASE_OUT, pointerEvents: { duration: 0, delay: 0 } } },
  // Leaving, the old view shrinks a little and blurs as it fades, travelling with the shape instead of blinking out while
  // an empty box closes behind it.
  exit: { opacity: 0, scale: 0.94, filter: 'blur(6px)', pointerEvents: 'none' as const, transition: { duration: 0.24, ease: [0.32, 0, 0.67, 0] as const, opacity: { duration: 0.2, ease: [0.4, 0, 1, 1] as const } } }
}
/** Room the two hover shortcuts (dashboard, live talk) take at the ends: a 28 px button, 9 px in, a clear gap. */
const QUICK_ROOM = 76
/** With words in the pill, each end needs room for its button plus a clear gap (46 a side); the × beside live
 *  talk adds the same on both sides, so the centred words never run under it. */
const NOTE_ROOM = 92

function useMeasuredHeight(mode: string) {
  const [h, setH] = useState(0)
  const observer = useRef<ResizeObserver | null>(null)
  const watched = useRef<Element | null>(null)
  // The layer of the current mode is measured (each layer says which it is in data-layer). Not "the newest to mount":
  // a brief layer that came and went while the panel stayed once left the island measuring a removed element (0 px),
  // folded down to its header while a card waited. An old layer fading out is never measured.
  const layers = useRef(new Map<string, HTMLDivElement>())
  const current = useRef(mode)
  const sync = useCallback(() => {
    const el = layers.current.get(current.current)
    if (!el || !el.isConnected || el === watched.current) return
    watched.current = el
    // Read the new layer's height now (this runs in a layout effect, before paint): waiting for the observer gave the
    // island one frame aimed at the old layer's height, then a second target, so closing into a note started twice.
    // offsetHeight ignores the layer's entrance scale.
    if (el instanceof HTMLElement && el.offsetHeight > 0) setH(el.offsetHeight)
    observer.current?.disconnect()
    observer.current = new ResizeObserver(([e]) => {
      // offsetHeight, like the first read in sync (a rounding apart by one would retarget the spring by a pixel).
      if (e.target.isConnected) setH((e.target as HTMLElement).offsetHeight || Math.ceil(e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height))
    })
    observer.current.observe(el)
  }, [])
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el?.dataset.layer) return
      layers.current.set(el.dataset.layer, el)
      sync()
    },
    [sync],
  )
  useLayoutEffect(() => {
    current.current = mode
    sync()
  }, [mode, sync])
  return [ref, h] as const
}

function statusText(s: UIState): string {
  // A card waits for you: say so, never "Thinking…" (the card itself asks the question; a message card has none).
  if (s.confirm) return s.confirm.contact ? `Send to ${s.confirm.contact.name}?` : 'Needs your OK'
  const running = [...s.activity].reverse().find((a) => a.status === 'running')
  switch (s.phase) {
    case 'listening':
      // While quietly waiting for a follow-up, keep the panel's own title.
      if (!s.transcript && s.panel) return s.panel.title ?? 'Watson'
      return s.transcript ? 'Listening' : 'Listening…'
    case 'thinking':
      return running?.text ? `${running.text}…` : 'Thinking…'
    case 'speaking':
      // Reading a brief or an answer with a card: its title ("Daily brief", "Apple"), else Watson.
      return s.panel?.title ?? 'Watson'
    default:
      return s.panel?.title ?? 'Watson'
  }
}

const appName = (s: UIState) => s.insertTargetName || (s.insertTarget ? (s.insertTarget.split('.').pop() ?? 'your app') : 'your app')

/** Plays a sound when the state crosses an interesting edge. */
function useSounds(s: UIState | null) {
  const prev = useRef<UIState | null>(null)
  useEffect(() => {
    const p = prev.current
    prev.current = s
    if (!s || !p || !s.sounds) return
    const style = s.soundStyle ?? 'chirps'
    const say = (x: Parameters<typeof play>[0]) => play(x, style)
    if (p.phase === 'idle' && s.phase === 'listening') say('listen')
    if (p.phase === 'listening' && s.phase === 'thinking') say('done-listening')
    if (!p.draft && s.draft) say('done-listening')
    if (!p.error && s.error) say('error')
    if (!p.confirm && s.confirm) say('ask')
    if (!p.greeting && s.greeting) say('hello')
    if (!p.veiled && s.veiled) say('sleep')
    // A little dance out of the blue comes with a soft chirp (never while muted: s.sounds already covers it).
    if (s.trick?.kind === 'dance' && p.trick?.at !== s.trick.at && !s.muted) say('hello')
    // A call picked up, or over.
    if (p.agentCall?.step === 'connecting' && s.agentCall?.step === 'live') say('connected')
    if (p.agentCall?.step === 'live' && (!s.agentCall || s.agentCall.step === 'ended')) say('hangup')
    const was = (id: string) => p.jobs.find((x) => x.jobId === id)?.status
    if (s.jobs.some((j) => j.status === 'waiting' && was(j.jobId) === 'sending')) say('sent')
    if (s.jobs.some((j) => j.status === 'done' && was(j.jobId) !== 'done')) say('arrived')
  }, [s])

  // Calling an agent: a soft ring until it picks up (or doesn't).
  const calling = s?.sounds && s.agentCall?.step === 'connecting' ? s.agentCall.at : 0
  useEffect(() => {
    if (!calling) return
    const first = setTimeout(() => play('calling'), 200)
    const t = setInterval(() => play('calling'), 2600)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [calling])

  // A timer that went off rings every 2.5 s until it's stopped, even with interface sounds off.
  const ringing = s?.ringing?.id
  useEffect(() => {
    if (!ringing) return
    play('ring')
    const t = setInterval(() => play('ring'), 2500)
    return () => clearInterval(t)
  }, [ringing])
}

// ---------------- Dictation ----------------

/**
 * While you talk: only your words. Click them to take over by typing (the mic stops).
 * When you stop: the text is editable, with Send and Discard. Where it goes and the
 * other ways of talking are one click further, under the destination button.
 */
/**
 * A card waiting for an OK. Its OK is bound to the exact payload (the hash on the card). An editable
 * card (a hand-off's text) can be changed in place; Send then approves the text as it stands.
 */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')

function ConfirmCard({ c }: { c: NonNullable<UIState['confirm']> }) {
  const [text, setText] = useState(c.body)
  const [editing, setEditing] = useState(false)
  // One answer per card: a double click (or OK then Cancel) never sends two.
  const [answered, setAnswered] = useState(false)
  // The payload changed under the card (a new version arrived): show the new text, and it can be answered again.
  useEffect(() => {
    setText(c.body)
    setAnswered(false)
  }, [c.hash]) // eslint-disable-line react-hooks/exhaustive-deps
  const ok = () => {
    if (answered) return
    setAnswered(true)
    window.watson.answerConfirm(c.id, true, c.hash, c.editable && text !== c.body ? text : undefined)
  }
  const cancel = () => {
    if (answered) return
    setAnswered(true)
    window.watson.answerConfirm(c.id, false)
  }
  return (
    <motion.div className={`card confirm${c.changed ? ' changed' : ''}${c.contact ? ' message' : ''}${c.tool ? ' app-action' : ''}`} data-hash={c.hash} initial={{ scale: 0.97, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={SPRING}>
      {c.contact ? (
        <div className="msg-to">
          <span className="msg-photo">{c.contact.photo ? <img src={c.contact.photo} alt="" draggable={false} /> : <span className="msg-initials">{initials(c.contact.name)}</span>}</span>
          <span className="msg-who">
            <span className="msg-name">{c.contact.name}</span>
            <span className="msg-detail">{c.contact.detail}</span>
          </span>
          <span className={`msg-via ${c.contact.via === 'WhatsApp' ? 'wa' : c.contact.via === 'Email' ? 'mail' : 'im'}`}>
            <AppMark app={c.contact.via === 'WhatsApp' ? 'whatsapp' : c.contact.via === 'Email' ? 'mail' : 'messages'} icon={c.contact.appIcon} size={16} />
            {c.contact.via}
          </span>
        </div>
      ) : c.tool ? (
        <div className="tool-head">
          <ServiceMark name={c.tool.app} site={c.tool.site} size={30} />
          <span className="tool-who">
            <span className="tool-action">{c.tool.action}</span>
            <span className="tool-app">
              {c.tool.app}
              {c.tool.account ? ` · ${c.tool.account}` : ''}
            </span>
          </span>
        </div>
      ) : (
        <div className="confirm-title">{c.title}</div>
      )}
      {c.contact?.images && c.contact.images.length > 0 && (
        <div className="msg-images">
          {c.contact.images.map((src, i) => (
            <img key={i} src={src} alt="" draggable={false} />
          ))}
        </div>
      )}
      {c.tool ? (
        <dl className="tool-fields">
          {c.tool.fields.map((f) => (
            <div key={f.label} className="tool-field">
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
          {!c.tool.fields.length && <div className="tool-field none">Nothing else to fill in.</div>}
        </dl>
      ) : c.editable && editing ? (
        <textarea className="confirm-edit" value={text} rows={Math.min(8, Math.max(2, text.split('\n').length + 1))} autoFocus onFocus={() => window.watson.focus()} onChange={(e) => setText(e.target.value)} onBlur={() => text !== c.body && window.watson.editConfirm(c.id, text)} />
      ) : (
        <div className={`confirm-body${c.editable ? ' editable' : ''}`} onClick={() => c.editable && setEditing(true)}>
          {text}
        </div>
      )}
      {c.files && c.files.length > 0 && !(c.contact?.images?.length && c.contact.images.length === c.files.length) && (
        <div className="file-chips">
          {c.files.map((f) => (
            <FileChip key={f.name} name={f.name} kind={f.kind} size={f.size} />
          ))}
        </div>
      )}
      {c.warning && <div className="confirm-warning">{c.warning}</div>}
      {c.changed && <div className="confirm-changed">Updated: check it before you OK</div>}
      <div className="confirm-actions">
        {c.editable && !editing && (
          <button className="btn ghost confirm-edit-btn" disabled={answered} onClick={() => setEditing(true)}>
            <Pencil size={12} /> Edit
          </button>
        )}
        <button className="btn confirm-no" disabled={answered} onClick={cancel}>
          Cancel
        </button>
        <button className="btn primary confirm-yes" disabled={answered} onMouseDown={(e) => e.preventDefault()} onClick={ok}>
          {c.actionLabel}
        </button>
      </div>
    </motion.div>
  )
}

/** "/words" in the composer: the front app's menu commands that match (main caches them briefly), run with Enter. */
function useSlashCommands(text: string, clear: () => void) {
  const q = text.startsWith('/') ? text.slice(1).trim() : null
  const [found, setFound] = useState<{ app: string; items: MenuEntry[]; q?: string }>({ app: '', items: [] })
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (q === null) return setFound({ app: '', items: [] })
    let on = true
    const t = setTimeout(() => void window.watson.menuSearch(q).then((r) => on && (setFound({ ...r, q }), setAt(0))).catch(() => {}), 120)
    return () => {
      on = false
      clearTimeout(t)
    }
  }, [q])
  // Only the list for what's typed now: Enter never runs a command from the previous search.
  const items = q === null || found.q !== q ? [] : found.items
  return {
    app: found.app,
    items,
    at,
    set: setAt,
    move: (d: number) => setAt((i) => (i + d + items.length) % items.length),
    run: (i = at) => {
      const m = items[i]
      if (!m) return
      window.watson.menuRun(m.path)
      clear()
    },
  }
}

/** Sends the open draft's newest text right away (Esc must not lose the last keystrokes). */
let flushOpenDraft: (() => void) | null = null

function DraftEditor({ s, dropping = false }: { s: UIState; dropping?: boolean }) {
  const [text, setText] = useState(s.draft?.text ?? '')
  const [more, setMore] = useState(false)
  const [target, setTarget] = useState<string>(() => {
    try {
      return localStorage.getItem('watson.target') ?? 'watson'
    } catch {
      return 'watson'
    }
  })
  // Who the box talks to: Watson (who may hand it on), or one of your personal agents directly (typed words, the mic and
  // the call button all go to it). Remembered on this Mac.
  const [who, setWho] = useState<string>(() => {
    try {
      return localStorage.getItem('watson.recipient') ?? 'watson'
    } catch {
      return 'watson'
    }
  })
  // Your agents, in your order (the same list as Today's row and the keys: ⌥2 the first, ⌥3 the next…).
  const partners = s.partners ?? []
  const agentTo = partners.find((p) => p.id === who) ?? null
  // Picking an agent loads its page hidden right away (a call or a question then starts fast) and finds out whether its
  // site has a voice mode (the call button shows only then).
  useEffect(() => {
    if (agentTo) window.watson.warmAgent(agentTo.id)
  }, [agentTo?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const pickWho = (id: string) => {
    setWho(id)
    try {
      localStorage.setItem('watson.recipient', id)
    } catch {
      /* per-viewer convenience only */
    }
    area.current?.focus()
  }
  const area = useRef<HTMLTextAreaElement>(null)
  const listening = s.phase === 'listening'
  const draftId = s.draft?.id

  // New dictation arrives as a new draft id; local edits are kept otherwise.
  useEffect(() => {
    if (s.draft) setText(s.draft.text)
  }, [draftId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Focus the text whenever it becomes editable.
  useEffect(() => {
    if (listening) return
    window.watson.focus()
    const t = setTimeout(() => {
      const el = area.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }, 140)
    return () => clearTimeout(t)
  }, [draftId, listening])

  // Edits are kept by the main process (and on disk), so clicking away never loses them.
  // A short pause batches keystrokes; anything not yet sent goes when the box closes or listens.
  const latest = useRef({ text, sent: text })
  latest.current.text = text
  const flush = () => {
    if (latest.current.text === latest.current.sent) return
    latest.current.sent = latest.current.text
    window.watson.draftText(latest.current.text)
  }
  useEffect(() => {
    if (listening) return flush()
    const t = setTimeout(flush, 300)
    return () => clearTimeout(t)
  }, [text, listening]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    flushOpenDraft = flush
    return () => {
      flush()
      flushOpenDraft = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    latest.current.sent = s.draft?.text ?? ''
  }, [draftId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.min(220, Math.max(52, el.scrollHeight))}px`
  }, [text, listening])

  const choose = (t: string) => {
    setTarget(t)
    setMore(false)
    try {
      localStorage.setItem('watson.target', t)
    } catch {
      /* per-viewer convenience only */
    }
  }
  const valid = target === 'watson' || target === 'insert' || s.agents.some((a) => a.id === target)
  const to = valid ? target : 'watson'
  const hasFiles = Boolean(s.draft?.files?.length)
  const send = () => {
    // A picture alone can go to an agent ("help me with this"); Watson still needs a few words.
    if (agentTo && (text.trim() || hasFiles)) return window.watson.draftToAgent(agentTo.id, text)
    if (!text.trim()) return
    window.watson.submitDraft(text, to)
  }
  const agent = s.agents.find((a) => a.id === to)
  const label = agentTo ? `Send to ${agentTo.name}` : to === 'watson' ? 'Send' : to === 'insert' ? 'Type it' : `Send to ${agent?.name}`

  // Before the early return below: hooks must run in the same order every render.
  const slash = useSlashCommands(text, () => setText(''))

  if (listening) {
    return (
      <div className="dictation" onMouseDown={(e) => { e.preventDefault(); window.watson.takeOver(text) }} title="Click to type">
        <Orb phase="listening" size={26} />
        <div className="dictation-text">
          {text.trim() && <span className="prior">{text.trim()} </span>}
          <span className={s.transcript ? '' : 'placeholder'}>{s.transcript ? <Words text={s.transcript} /> : text.trim() ? '' : 'Listening…'}</span>
          <span className="caret" />
        </div>
        <Bars />
        {s.dictating ? <span className="dictating-into" title="Typing at the cursor">{s.dictating.app}</span> : <LiveSwitch s={s} text={text} />}
      </div>
    )
  }

  const destIcon = (id: string, size = 13) => {
    if (id === 'watson') return <Sparkle size={size} />
    if (id === 'insert') return <InsertText size={size} />
    return <AgentMark name={s.agents.find((a) => a.id === id)?.name ?? ''} small />
  }
  const destName = (id: string) => (id === 'watson' ? 'Auto' : id === 'insert' ? appName(s) : (s.agents.find((a) => a.id === id)?.name ?? ''))
  const dests = ['watson', ...s.agents.map((a) => a.id), 'insert']

  return (
    <div className="draft">
      <div className={`composer${agentTo ? ' to-agent' : ''}${dropping ? ' attaching' : ''}`} style={{ '--who-n': partners.length ? partners.length + 1 : 0, ...(agentTo ? { '--tint': partnerOf(agentTo.id)?.tint ?? '#fff' } : {}) } as CSSProperties}>
        {partners.length > 0 && (
          <div className="to-switch" role="radiogroup" aria-label="Talk to">
            {[{ id: 'watson', name: 'Watson' }, ...partners].map((p) => {
              const on = (agentTo?.id ?? 'watson') === p.id
              const door = partners.find((x) => x.id === p.id)
              return (
                <button key={p.id} role="radio" aria-checked={on} className={on ? 'to-who on' : 'to-who'} onClick={() => pickWho(p.id)} title={p.id === 'watson' ? 'Watson' : `${p.name}${door?.callKey ? ` · ${door.callKey} to call` : ''}`} aria-label={p.name}>
                  {on && <motion.span layoutId="to-who-lit" className="to-who-lit" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
                  <span className="to-who-face">
                    {p.id === 'watson' ? (
                      <Mascot finish={s.faceFinish ?? 'phosphor'} mood="rest" size={18} still />
                    ) : door?.look?.style === 'buddy' ? (
                      <Buddy look={door.look} size={24} agent={door.id} />
                    ) : (
                      <AgentMark name={door?.mark ?? p.name} size={22} />
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {/* A file held over the box: the edge lights, a dashed slot shows where it will land, and a small badge says
            letting go attaches it. A dropped file pops into its chip (nothing moves at rest). */}
        <AnimatePresence>
          {dropping && (
            <motion.div key="attach" className="attach-cue" aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
              <motion.span className="attach-badge" initial={{ y: -6, scale: 0.92 }} animate={{ y: 0, scale: 1 }} exit={{ y: -4, scale: 0.96 }} transition={{ type: 'spring', visualDuration: 0.28, bounce: 0.35 }}>
                <span className="attach-face">
                  <Mascot finish={s.faceFinish ?? 'phosphor'} mood="eager" size={18} still />
                </span>
                <Paperclip size={13} />
                <span>Let go to attach</span>
              </motion.span>
            </motion.div>
          )}
        </AnimatePresence>
        {(Boolean(s.draft?.files?.length) || dropping) && (
          <div className="draft-files">
            <AnimatePresence initial={false}>
              {(s.draft?.files ?? []).map((f) => (
                <motion.span key={f.path} className="draft-file" layout initial={{ opacity: 0, scale: 0.6, y: 6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.7 }} transition={{ type: 'spring', visualDuration: 0.34, bounce: 0.4 }}>
                  <FileChip name={f.name} kind={f.kind} size={f.size} />
                  <button className="draft-file-x" onClick={() => window.watson.removeDraftFile(f.path)} aria-label={`Remove ${f.name}`} title="Remove">
                    <Close size={8} />
                  </button>
                </motion.span>
              ))}
              {dropping && (s.draft?.files?.length ?? 0) < 5 && (
                <motion.span key="ghost" className="attach-ghost" layout initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} transition={{ duration: 0.18 }}>
                  <Paperclip size={12} />
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        )}
        <textarea
          ref={area}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // "/" + words: the front app's menu commands; ↑↓ pick, Enter runs one (no model call).
            if (slash.items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault()
              slash.move(e.key === 'ArrowDown' ? 1 : -1)
              return
            }
            // Enter that confirms a Chinese/Japanese/Korean conversion isn't a send.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (slash.items.length) return slash.run()
              send()
            }
          }}
          placeholder={hasFiles ? (agentTo ? `Ask ${agentTo.name.split(' ')[0]} about it…` : 'Ask about it…') : agentTo ? `Ask ${agentTo.name.split(' ')[0]} anything…` : 'Ask me anything…'}
          spellCheck
        />
        {slash.items.length > 0 && (
          <div className="slash-list" role="listbox" aria-label={`${slash.app} menu commands`}>
            {slash.items.map((m, i) => (
              <button key={m.path.join('>')} role="option" aria-selected={i === slash.at} className={i === slash.at ? 'on' : ''} onMouseEnter={() => slash.set(i)} onClick={() => slash.run(i)}>
                <span className="slash-path">{m.path.slice(0, -1).join(' › ')}</span>
                <span className="slash-title">{m.path.at(-1)}</span>
                {m.keys && <kbd>{m.keys}</kbd>}
              </button>
            ))}
          </div>
        )}
        <div className="composer-bar">
          {agentTo ? (
            <span className="dest-agent">
              <AgentMark name={agentTo.mark} small />
              <span>{agentTo.name}</span>
            </span>
          ) : (
          <motion.div layout className={more ? 'dest open' : 'dest'} transition={{ type: 'spring', stiffness: 520, damping: 38 }}>
            {more ? (
              dests.map((id) => (
                <motion.button
                  key={id}
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className={to === id ? 'dest-opt on' : 'dest-opt'}
                  onClick={() => choose(id)}
                  title={id === 'watson' ? 'Auto: Watson answers or picks the best AI' : id === 'insert' ? `Type into ${appName(s)}` : `Send to ${destName(id)}`}
                >
                  {destIcon(id)}
                  <span>{destName(id)}</span>
                </motion.button>
              ))
            ) : (
              <motion.button layout className="dest-opt current" onClick={() => setMore(true)} aria-label="Where it goes" title="Where it goes">
                {destIcon(to)}
                <span>{destName(to)}</span>
                <svg className="route-chev" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </motion.button>
            )}
          </motion.div>
          )}
          <span className="flex" />
          <AnimatePresence initial={false}>
            {!more && (
              <motion.div
                key="tools"
                className="tools"
                initial={{ opacity: 0, x: 8, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 8, scale: 0.96 }}
                transition={{ type: 'spring', visualDuration: 0.3, bounce: 0.15 }}
              >
                <button
                  className="tool"
                  onClick={() => (agentTo ? window.watson.listenForAgent(agentTo.id) : window.watson.dictate(text))}
                  aria-label={agentTo ? `Talk to ${agentTo.name}` : 'Keep talking'}
                  title={agentTo ? `Say it to ${agentTo.name}` : 'Keep talking'}
                >
                  <Mic size={15} />
                </button>
                {/* Always there for an agent: a tap signs in first when needed, or talks through Watson when its site has no voice mode. */}
                {(
                  <button
                    className="tool live"
                    onClick={() => (agentTo ? window.watson.agentCall('start', agentTo.id) : window.watson.talkLive(to === 'watson' ? text : ''))}
                    aria-label={agentTo ? `Call ${agentTo.name}` : 'Talk live'}
                    title={agentTo ? `Call ${agentTo.name}${agentTo.callKey ? ` (${agentTo.callKey})` : ''}` : 'Talk live'}
                  >
                    <Wave size={15} />
                  </button>
                )}
                <span className="tool-sep" />
                <button className="tool danger" onClick={() => window.watson.cancelDraft()} aria-label="Discard" title="Discard">
                  <Trash size={15} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          <button
            className={text.trim() || (agentTo && hasFiles) ? 'send-round send-btn ready' : 'send-round send-btn'}
            onClick={send}
            disabled={!text.trim() && !(agentTo && hasFiles)}
            aria-label={label}
            title={`${label} (Return)`}
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------- Island ----------------

/** A card on the panel that waits for the user (the × then puts it away instead of closing it). */
const waitingBlock = (s: UIState) => Boolean(s.panel?.blocks.some(blockWaits))

/** While Watson listens: switch between dictating (Send when done) and a live conversation. */
function LiveSwitch({ s, text = '' }: { s: UIState; text?: string }) {
  const live = s.capture === 'live'
  return (
    <button
      className={live ? 'live-switch on' : 'live-switch'}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        if (live) return window.watson.setCapture('review')
        // Earlier words waiting in the box go along; otherwise this sentence just continues live.
        if (text.trim()) window.watson.talkLive(`${text.trim()} ${s.transcript}`.trim())
        else window.watson.setCapture('live')
      }}
      aria-label={live ? 'Switch to dictation' : 'Switch to live talk'}
      title={live ? 'Live talk · click to dictate instead' : 'Talk live'}
    >
      <Wave size={14} />
    </button>
  )
}

function MuteButton({ s }: { s: UIState }) {
  // Live talk always speaks, muted or not: while it does, the speaker shows on (it showed off while Watson talked).
  const speaks = !s.muted || s.phase === 'speaking' || (s.capture === 'live' && s.phase !== 'idle')
  const label = s.muted ? (speaks ? 'Live talk speaks · click to unmute for everything' : 'Unmute Watson') : 'Mute Watson'
  return (
    <button
      className={speaks ? 'icon-btn' : 'icon-btn muted'}
      onClick={(e) => {
        e.stopPropagation()
        window.watson.setMuted(!s.muted)
      }}
      aria-label={label}
      title={label}
    >
      <Speaker size={16} off={!speaks} />
    </button>
  )
}

/**
 * True while the pointer is within ~120 px of the island and getting closer (the overlay forwards
 * mouse moves even while it lets clicks through). Sampled at most every 50 ms; state changes only
 * when the answer does, so moving the mouse around costs next to nothing.
 */
function useApproach(): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    let last = 0
    let prev = Infinity
    let cur = false
    const onMove = (e: MouseEvent) => {
      const now = performance.now()
      if (now - last < 50) return
      last = now
      const r = document.querySelector('.island')?.getBoundingClientRect()
      if (!r) return
      const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right)
      const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)
      const d = Math.hypot(dx, dy)
      const next = d < 120 && (d <= prev || d === 0)
      prev = d
      if (next !== cur) setNear((cur = next))
    }
    window.addEventListener('mousemove', onMove, { passive: true })
    return () => window.removeEventListener('mousemove', onMove)
  }, [])
  return near
}

let lastYawn = 0

/** The personal agent's door in the notch: its logo; a click hangs its web app from the notch (again = folds back). */
function PartnerDoor({ partner, size, press, busy }: { partner: PartnerDoorState; size: number; busy?: boolean; press?: (e: React.PointerEvent<HTMLElement>) => void }) {
  // One-shot moments: a pop and spin as its panel opens, a little hop when Watson types something in for you.
  // Keyed by the moment so each plays once; nothing moves at rest.
  const tint = partnerOf(partner.id)?.tint ?? '#ffffff'
  const fresh = partner.handedAt && Date.now() - partner.handedAt < 1500 ? partner.handedAt : 0
  return (
    <button
      className={`partner-door${partner.open ? ' open' : ''}`}
      style={{ '--tint': tint } as CSSProperties}
      onPointerDown={(e) => {
        e.stopPropagation()
        press?.(e)
      }}
      onClick={(e) => {
        e.stopPropagation()
        window.watson.partnerToggle(partner.id)
      }}
      aria-label={partner.open ? `Close ${partner.name}` : `Open ${partner.name}`}
      title={`${partner.name}${partner.unread ? ` · ${partner.unread} new` : busy ? ' · working' : ''}${partner.key ? ` · ${partner.key} to call` : ''}`}
    >
      {Boolean(partner.unread) && !partner.open && <span className="door-dot" key={`dot${partner.unread}`} aria-hidden />}
      {busy && !(partner.unread && !partner.open) && <span className="door-dot busy" aria-hidden />}
      <span key={`${partner.open ? 'o' : 'c'}${fresh}`} className={`door-mark${fresh ? ' handed' : partner.open ? ' opening' : ''}`}>
        {partner.look?.style === 'buddy' ? <Buddy look={partner.look} size={Math.round(size / 0.7)} agent={partner.id} /> : <AgentMark name={partner.mark} size={size} />}
      </span>
    </button>
  )
}

export function Overlay() {
  const [s, setS] = useState<UIState | null>(null)
  const [hoverLongState, setHoverLong] = useState(false)
  // The agents in the notch can be held and slid into a new order (and new keys): the first few of your list at rest, all
  // of them while the pointer rests on it.
  const allAgents = (s?.partners ?? []).map((p) => p.id)
  const arrange = useArrange(allAgents.slice(0, hoverLongState ? MAX_PARTNERS : MAX_DOORS), (doors) => void window.watson.setAgents([...doors, ...allAgents.filter((id) => !doors.includes(id))]))
  const [pointerIn, setHover] = useState(false)
  // Closing into the pill or a note with the pointer still where the panel was must land on the resting shape. Counting
  // that pointer as a hover gave the note its wider hovered shape first and a second narrowing a moment later, when
  // the pointer left: the close looked like it jumped. The hover counts again once the pointer moves over the island.
  const hoverArmed = useRef(true)
  const armMode = useRef<string>('pill')
  const [hoverEpoch, setHoverEpoch] = useState(0)
  const modeHere = s ? modeOf(s) : 'pill'
  if (modeHere !== armMode.current) {
    if (modeHere === 'pill') hoverArmed.current = false
    armMode.current = modeHere
  }
  if (!pointerIn) hoverArmed.current = true
  const hover = pointerIn && hoverArmed.current
  const rearmHover = () => {
    if (!pointerIn || hoverArmed.current) return
    hoverArmed.current = true
    setHoverLong(false)
    setHoverEpoch((n) => n + 1)
  }
  const [dropOver, setDropOver] = useState(false)
  const [dropSide, setDropSide] = useState<'ask' | 'shelf'>('ask')
  // A file over the drop catcher (its own window over the island) lights the half it's over, like one over the island.
  const litDrop = dropOver || Boolean(s?.dropHover)
  const litSide = s?.dropHover ?? dropSide
  // Files dropped (on the island or anywhere around it while the drop zone is open): asked about, or kept on the shelf.
  const dropIn = (files: File[], side: 'ask' | 'shelf') => {
    window.watson.dropStarted()
    // The typing box is open: whatever lands joins the message (there are no halves to pick from).
    if (s && isReviewing(s)) side = 'ask'
    void (async () => {
      const paths: string[] = []
      for (const f of files) {
        const p = window.watson.files.pathFor(f)
        // No path behind it (a promised file or an image out of an app): its bytes are saved by Watson instead.
        if (p) paths.push(p)
        else if (f.size > 0) {
          const saved = await window.watson.dropData(f.name || 'Dropped image.png', await f.arrayBuffer()).catch(() => null)
          if (saved) paths.push(saved)
        }
      }
      // Always tells main, even with nothing: it clears the drop zone and says what happened (never silently gone).
      if (side === 'shelf' && paths.length) window.watson.shelfAdd(paths)
      else window.watson.dropFiles(paths)
    })()
  }
  // While the drop zone is open, the whole window catches the file: letting go a little below or beside the zone still
  // counts (the side is the half of the screen around the island's centre), so you never have to hit it exactly.
  useEffect(() => {
    if (!s?.dropTarget) return
    // The island's centre in page pixels (main gives window points; a big display zooms the page by layout.scale).
    const mid = (s.layout?.centerX ?? window.innerWidth / 2) / (s.layout?.scale ?? 1)
    const side = (x: number) => (x > mid ? 'shelf' : 'ask')
    // Any drag counts while the zone is open: a screenshot's floating thumbnail is a promised file that the page may not
    // see as "Files", and refusing it let the window under Watson (a browser's address bar) take the drop instead.
    const over = (e: DragEvent) => {
      if (!e.dataTransfer) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDropOver(true)
      const sd = side(e.clientX)
      setDropSide((cur) => (cur === sd ? cur : sd))
    }
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer) return
      e.preventDefault()
      setDropOver(false)
      dropIn(Array.from(e.dataTransfer.files), side(e.clientX))
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
      // The zone closed (a drop, or the file taken away): it never opens next time already lit.
      setDropOver(false)
    }
  }, [s?.dropTarget, s?.layout?.centerX, s?.layout?.scale])
  // Only while the hover counts (see hoverArmed): the state is cleared by an effect, a frame after the close began.
  const hoverLong = hoverLongState && hover
  const near = useApproach()
  // Late at night the face yawns once when the pointer comes by (at most once an hour; a little surprise).
  const [yawn, setYawn] = useState<{ kind: 'yawn'; at: number } | null>(null)
  useEffect(() => {
    if (!hover || !s || s.delight === false || s.faceStill || s.phase !== 'idle' || !lateNight(new Date())) return
    if (Date.now() - lastYawn < 3600_000) return
    lastYawn = Date.now()
    setYawn({ kind: 'yawn', at: lastYawn })
  }, [hover, s?.delight, s?.faceStill, s?.phase])
  useEffect(() => {
    if (!hover) return setHoverLong(false)
    // Heading for the pill: the shortcuts are ready almost at once.
    const t = setTimeout(() => setHoverLong(true), near ? 60 : HOVER_DELAY[s?.hoverDelay ?? 'normal'])
    return () => clearTimeout(t)
  }, [hover, near, s?.hoverDelay, hoverEpoch])
  // Trackpad gestures over the island (shared/gestures.ts): pull down = dashboard, push up = put an answer away,
  // sideways over a song = next / previous.
  const wheel = useRef(newWheel())
  // When the panel's own scrolling last reached its end: a swipe's momentum carrying on past it isn't a new gesture.
  const bottomAt = useRef(0)
  const onWheel = (e: React.WheelEvent) => {
    if (!s) return
    const m = modeOf(s)
    const music = m === 'pill' && Boolean(s.nowPlaying?.title) && !s.panel
    // Only a plain answer is put away this way: never a card that waits for the user, never setup.
    const waits = Boolean(s.panel?.blocks.some((b) => blockWaits(b) || b.type === 'setup' || b.type === 'choices'))
    const open = m === 'panel' && s.phase === 'idle' && !s.confirm && !s.held && !waits
    // A panel's own scrolling comes first: only when it can't scroll further does a push up close it.
    const el = scrollRef.current
    if (m === 'panel' && el) {
      if (el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
        bottomAt.current = performance.now()
        return
      }
      if (performance.now() - bottomAt.current < 400) {
        bottomAt.current = performance.now()
        return
      }
    }
    if (m !== 'pill' && !open) return
    const r = wheelGesture(wheel.current, e.deltaX, e.deltaY, performance.now(), { music, open })
    wheel.current = r.state
    if (r.gesture === 'open') window.watson.openWindow()
    // close (not dismiss): anything still waiting would be put away in the pill, never declined.
    else if (r.gesture === 'close') window.watson.close()
    else if ((r.gesture === 'next' || r.gesture === 'previous') && s.nowPlaying) window.watson.music(s.nowPlaying.app, r.gesture)
  }
  const [contentRef, contentH] = useMeasuredHeight(s ? modeOf(s) : 'pill')
  // A card that waits for a pick (choices, an AI's question) is scrolled fully into view when it appears:
  // its options and Send button must never sit under the fade at the bottom.
  const scrollRef = useRef<HTMLDivElement>(null)
  // Every state push is a fresh object, so the effect keys on what the blocks are (not their identity): a song changing
  // or a "Copied" flash never yanks the panel back while you're reading further up.
  const panelBlocks = (s?.panel?.blocks ?? []).map((b) => b.type).join(',')
  useEffect(() => {
    const area = scrollRef.current
    if (!area) return
    const show = () => {
      const cards = area.querySelectorAll<HTMLElement>('.card.choices, .card.agent-ask[data-state="open"]')
      const card = cards[cards.length - 1]
      if (!card) return
      const box = area.getBoundingClientRect()
      const r = card.getBoundingClientRect()
      // Its bottom in view (a little room for the fade); a tall card shows from its top instead.
      const by = r.height + 24 > box.height ? r.top - box.top - 8 : r.bottom - box.bottom + 24
      if (by > 0 || r.top < box.top) area.scrollTop += r.height + 24 > box.height ? r.top - box.top - 8 : Math.max(0, by)
    }
    const raf = requestAnimationFrame(show)
    const later = setTimeout(show, 420) // after the island has grown
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(later)
    }
  }, [panelBlocks])
  const prevArea = useRef(0)
  const growDir = useRef(true)
  const moveKind = useRef<IslandMove>('open')
  const lastHoverState = useRef('')

  useEffect(() => {
    const off = window.watson.onState(setS)
    // Ask for the current state too, in case the first push happened before we subscribed.
    void window.watson.getState().then((st) => setS((cur) => cur ?? st))
    return off
  }, [])
  useSounds(s)
  // Talking into the typing box (its mic on): Enter sends what was typed and heard, in one go.
  const boxMic = Boolean(s && s.phase === 'listening' && s.capture === 'review' && s.draft)
  useEffect(() => {
    if (!boxMic) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
      e.preventDefault()
      window.watson.dictateSend()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [boxMic])
  const { item: live, dismiss: dismissLive } = useLive(s)
  const pickerShown = useRef(false)
  pickerShown.current = Boolean(s && modeOf(s) === 'agents')
  // The same for the teleprompter: Esc closes only it.
  const prompterShown = useRef(false)
  prompterShown.current = Boolean(s && modeOf(s) === 'prompter')
  useEffect(() => {
    const escape = () => {
      if (pickerShown.current) return window.watson.agentPicker(false)
      if (prompterShown.current) return window.watson.prompter.close()
      flushOpenDraft?.()
      window.watson.setArranging(false)
      window.watson.dismiss()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && escape()
    window.addEventListener('keydown', onKey)
    // Esc while another app is in front (Watson holds a global Esc only while it's busy).
    const off = window.watson.onEscape(escape)
    return () => {
      window.removeEventListener('keydown', onKey)
      off()
    }
  }, [])
  const mode: Mode = s ? modeOf(s) : 'pill'
  // Main hears what the island is doing: a notch that opens (a card, an answer, listening) while the dashboard hangs from
  // it folds the dashboard away first, so the two never sit on top of each other.
  useEffect(() => window.watson.islandMode(mode), [mode])
  // The note on the pill when it's tapped: some open their page of the dashboard (a reminder → Reminders).
  const tappedNote = useRef<LiveItem | null>(null)
  const tap = () => {
    const page = mode === 'pill' ? pageFor(tappedNote.current) : null
    if (page) return window.watson.openWindow(page)
    // An agent's unread message on the notch: a tap opens what it posted, whole, in the notch (else its chat).
    const unread = mode === 'pill' ? /^unread-(.+)-\d+$/.exec(tappedNote.current?.key ?? '') : null
    if (unread) return window.watson.showAgentPost(unread[1])
    // A coding agent waiting on you: its app comes forward (the Claude app, your terminal or editor).
    const coding = mode === 'pill' ? /^codingask-(.+)-\d+$/.exec(tappedNote.current?.key ?? '') : null
    if (coding) return window.watson.openCoding(coding[1])
    // Your coding agent at work: the same, its app comes forward.
    const work = mode === 'pill' ? /^coding-([^-]+(?:-[^-]+)*)$/.exec(tappedNote.current?.key ?? '') : null
    if (work) return window.watson.openCoding(work[1])
    // A coding agent controlling your Mac (the watch light): a tap shows you its chat (Stop stays on the ■).
    const driving = mode === 'pill' ? /^watch-coding:([0-9a-f-]+?)(?:-private)?$/i.exec(tappedNote.current?.key ?? '') : null
    if (driving) return window.watson.openCoding(driving[1])
    window.watson.toggleListen()
  }
  const hold = useHoldToMove(tap, mode === 'pill', s?.pillShape !== 'notch')
  const reduceMotion = useReducedMotion()
  // The hover lift waits until the island has finished folding into the pill: closing with the
  // pointer on it (Discard, Send) used to puff it up 4% while it shrank.
  const [pillSettled, setPillSettled] = useState(true)
  // The sound output is opened while idle, never in the middle of a motion (see warmAudio).
  useEffect(() => warmAudio(), [])
  useEffect(() => {
    if (mode !== 'pill') return setPillSettled(false)
    const t = setTimeout(() => setPillSettled(true), 600)
    return () => clearTimeout(t)
  }, [mode])

  // The hand-over to the dashboard is instant (it draws the same pill on that spot); other fades stay soft.
  const attachedNow = Boolean(s?.homeAttached)
  const lastAttached = useRef(attachedNow)
  const handing = lastAttached.current !== attachedNow
  useEffect(() => {
    lastAttached.current = attachedNow
  }, [attachedNow])
  // A new song: its title shows in the notch's centre for a moment (the orb steps aside), then the orb returns.
  const songKey = live?.music ? live.key.replace(/:paused$/, '') : null
  const [songShown, setSongShown] = useState<string | null>(null)
  useEffect(() => {
    if (!songKey) return
    setSongShown(songKey)
    const t = setTimeout(() => setSongShown(null), 2600)
    return () => clearTimeout(t)
  }, [songKey])
  // A small hello: the pointer arriving on the resting island makes Watson's face light up and hop once
  // (at most every 20 s, so passing over it again and again stays calm).
  const [hi, setHi] = useState(false)
  const lastHi = useRef(0)
  const hiTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (!hover || mode !== 'pill' || s?.phase !== 'idle' || s.faceStill || Date.now() - lastHi.current < 20_000) return
    lastHi.current = Date.now()
    setHi(true)
    clearTimeout(hiTimer.current)
    hiTimer.current = setTimeout(() => setHi(false), 1300)
  }, [hover])
  useEffect(() => () => clearTimeout(hiTimer.current), [])
  // The pill note's tone on the last frame drawn (the face's glide skips the step after a song).
  const lastTone = useRef<string | undefined>(undefined)
  const toneNow = useRef<string | undefined>(undefined)
  useEffect(() => {
    lastTone.current = toneNow.current
  })
  // The hover's leave grace (see `leave`).
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
  }, [])
  // The dashboard button just appeared: build the dashboard hidden now, so the click shows it at once.
  const pillHovered = Boolean(s && hoverLong && !s.prompter)
  useEffect(() => {
    if (pillHovered) window.watson.prewarmHome?.()
  }, [pillHovered])
  if (!s) return null
  const liveSwitchable = (s.partners ?? []).length > 0

  const jobs = s.jobs.filter((j) => !['done', 'failed'].includes(j.status))
  const waitingCount = (s.asks ?? []).filter((a) => a.state === 'open').length
  // At rest it's a circle (unless the user chose the pill); it grows to say what's going on.
  const shown = s.arranging ? null : live
  tappedNote.current = shown
  // Hovering the pill shows two small shortcuts beside it: the dashboard and live talk.
  // Never while the teleprompter is open (it may be a pill for a moment: a card, a ringing timer).
  const quick = mode === 'pill' && hoverLong && !s.arranging && !hold.holding && !s.prompter
  // The panel is open and Watson waits for more (no words heard yet).
  const followUp = s.phase === 'listening' && !s.transcript
  // Notch: hangs from the screen's top edge; at rest a wide dark tab with the orb, like a camera notch.
  const notch = s.pillShape === 'notch' && Boolean(s.layout.notch)
  const cap = notch ? (s.layout.cap ?? 0) : 0
  // The island's centre in this page's pixels (main gives window points; a big display zooms the page by layout.scale).
  const cx = s.layout.centerX / (s.layout.scale ?? 1)
  // Sideways peek: a notch with a hand-off or a timer running grows wide, never down: the AI's logo left of
  // the camera, the time right of it. Hovering it opens the full note.
  // It stays while handed over to the dashboard, which draws the same peek as its tab (switching layouts at the hand-over
  // was a jump each time the dashboard opened or folded). It ends with the hover's own shape (`hoverLong`), so hovering a song is one
  // change, not two (the peek used to end the instant the pointer arrived and the buttons came 0.2 s later), and it
  // holds while the notch slides up into hiding (switching layouts mid-slide looked choppy); its bars stop meanwhile.
  const peek = notch && mode === 'pill' && Boolean(shown?.peek) && !hoverLong && !s.arranging
  // A new song's title shows in the notch's centre for a moment (not on a real notch: that's the camera).
  const songTitle = peek && shown?.music && songShown === songKey && !(s.layout.housing ?? 0) ? shown.text : null
  const circle = mode === 'pill' && (s.pillShape === 'circle' || notch) && (!shown || peek)
  // A notch answers the pointer like Apple's: a touch wider and deeper, its top never leaving the edge.
  const notchHover = notch && mode === 'pill' && hover && !s.arranging
  const pillText = shown?.text ?? 'Watson'
  // The count badge beside the words takes its own room (16 + gap).
  const base = notch ? notchBase(s.layout) : undefined
  const nw = notchWidths(notch ? s.layout.housing : 0, base)
  const NOTCH_RADIUS = notchCorners(base)
  // Without a camera housing the notch is as deep as the menu bar (it reads as part of it), 4 pt more hovered.
  const nd = notchDepth(s.layout.bar)
  // A notch that wraps a real camera housing (nw.min > 0) vs the compact one drawn on Macs without it.
  const realNotch = notch && nw.min > 0
  // Watson's face (Settings → Look): its mood from what's going on; still in tests and with Reduce Motion.
  const face = s.face !== false
  // Without a camera housing the face is Watson's one mark in the notch (no orb beside it): centred at rest,
  // leading any words. A real notch keeps the orb at rest, and only when nothing else shows.
  const faceOnly = face && notch && !realNotch
  const faceStill = Boolean(s.faceStill || reduceMotion)
  // A surprise from main (cheer, blush) wins over the late-night yawn.
  const faceTrick = s.trick ?? yawn
  // The face glides between the centre and its place before the words, except next to a song (CSS moves it then).
  const glideFace = faceOnly && !reduceMotion && shown?.tone !== 'music' && lastTone.current !== 'music'
  toneNow.current = shown?.tone
  // What moves the face and words sideways: rest vs words, a different note, different words.
  const glideKey = `${circle}|${shown?.key ?? ''}|${pillText}|${shown?.sub ?? ''}`
  const mood = moodOf({ phase: s.phase, error: Boolean(s.error), needsYou: Boolean(s.confirm || s.held), tone: shown?.tone, musicPlaying: Boolean(s.nowPlaying?.playing), hidden: Boolean(s.veiled), modeColor: s.mode?.color ?? s.turnArea?.color })
  const faceMood = hi && mood === 'rest' ? 'hello' : mood
  // A real notch hovered: no extra buttons at the ends. The orb's place becomes the dashboard button and Watson's
  // face becomes the live talk button, so both corners mirror each other.
  // Two doors in a resting notch: Watson's face opens Watson's own chat under the notch, the personal agent's logo (when one
  // is chosen) opens its web app beside it. Hovering keeps them as they are (no dashboard/live swap on a real notch).
  // The agents ride along while a hidden notch slides up into the edge (and back down): taking them out as it starts
  // moving changed its width mid-slide.
  // While a song plays in a notch without a camera, your agents stay beside it (after the bars at rest, after Watson's face
  // when hovered), so they're one click away even with music on.
  const musicDoors = notch && mode === 'pill' && shown?.tone === 'music' && !s.arranging
  const doors = (notch && mode === 'pill' && circle && !peek && !s.arranging) || musicDoors
  // The first few of your agents sit beside Watson in the notch.
  const agents = arrange.order.map((id) => s.partners?.find((p) => p.id === id)).filter((p): p is PartnerDoorState => Boolean(p))
  const doorAgents = doors ? agents : []
  // A small green dot on whoever is at work (its note only stays a few seconds).
  const atWork = busyAgents(s)
  const barsLeft = musicDoors && doorAgents.length > 0
  const partner = doorAgents.length > 0
  // Agents are added from the dashboard (Today's team, AI agents → Personal), never with a + on the island.
  // Beside a pill or circle the agents are islands of their own: they stay whenever Watson's is a pill (words or not).
  const besidePill = !notch && mode === 'pill' && !s.veiled && !s.arranging
  const pairQuick = quick && realNotch && circle && !peek && !partner
  // With words in the pill, Watson's mark (the orb or the face) is also a way to the dashboard; at rest a click
  // on the circle still talks (the dashboard button shows on hover).
  // Watson's face is Watson's door: a click hangs Watson's chat from the notch or pill (again = it folds back). Not the
  // plain resting circle, where the face is the whole button and a click talks.
  const faceDoor = mode === 'pill' && (notch || !circle)
    ? {
        title: 'Watson',
        role: 'button',
        'aria-label': 'Open Watson',
        onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation(),
        onClick: (e: { stopPropagation(): void }) => {
          e.stopPropagation()
          window.watson.watsonPanel()
        },
      }
    : null
  const toDash = !circle && mode === 'pill'
    ? {
        className: 'to-dash',
        title: 'Dashboard',
        onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation(),
        onClick: (e: { stopPropagation(): void }) => {
          e.stopPropagation()
          window.watson.openWindow()
        },
      }
    : null
  // A pill with words gets the face after them.
  // While a song's controls show on hover they take the face's place at the end (it steps aside, then comes back).
  const faceAside = quick && shown?.tone === 'music'
  const faceW = face && mode === 'pill' && !circle && !faceAside && !faceOnly ? 32 : 0
  // Extra buttons beside live talk on hover (×, resume, song controls): the pill grows by their room.
  const quickExtra = shown?.min === 'speaking' ? 78 : s.recording?.state === 'paused' ? 52 : shown?.tone === 'music' ? (canDismiss(shown) ? 78 : 52) : canDismiss(shown) || shown?.tone === 'recording' || shown?.tone === 'shelf' ? 52 : 0
  // Hovering a note in the notch brings your agents too, beside the dashboard button: one click away whatever it's saying.
  const noteAgents = notch && quick && !circle && shown?.tone !== 'music' ? agents : []
  const noteDoorSize = 20
  // Their room on the left, mirrored on the right (which already holds × and live), so the words stay centred.
  const noteDoorsW = noteAgents.length ? 45 + noteAgents.length * (noteDoorSize + 6) + 8 : 0
  const noteExtra = Math.max(0, 2 * noteDoorsW - NOTE_ROOM - quickExtra)
  // The words need more room than the widest pill gives (pillWidth stops at 360).
  let width = mode === 'pill' ? faceW + Math.max(notch ? nw.min : 0, circle ? (notch ? (peek ? (shown?.quiet ? nw.rest : nw.peek) : quick && !pairQuick ? nw.rest + QUICK_ROOM : notchHover ? nw.hover : nw.rest) : 38) : pillWidth(shown?.sub ? `${pillText}  ${shown.sub}` : pillText, shown?.agents?.length ? 18 + (Math.min(3, shown.agents.length) - 1) * 11 + 10 - (faceOnly ? 0 : 31) : shown?.tone === 'music' ? 23 - 31 : shown?.tone === 'timer' || shown?.tone === 'event' ? 13 : shown && ['flash', 'awake'].includes(shown.tone) ? 24 : shown && ['done', 'attention', 'unsent'].includes(shown.tone) ? 18 : 0) + (shown?.sub ? 10 : 0) + (waitingCount > 0 ? 22 : 0) + (shown?.ask ? 62 : 0) + (shown?.stop ? 32 : 0) + (shown?.battery != null ? 31 : 0) + (shown?.busy ? 17 : 0)) + (quick && !(notch && circle) ? (circle ? QUICK_ROOM : NOTE_ROOM + noteExtra) + quickExtra : 0) : mode === 'callPick' ? callPickWidth(Math.max(1, s.partners?.length ?? 0)) : WIDTH[mode]
  // Agents in the notch take room: beside a camera the right wing holds them (both wings grow alike, so the notch stays
  // centred on the camera); without one they sit in a row after Watson's face.
  // As big as Watson's head (it fills 90% of the face's box), so face and agents read as one row of equals.
  const doorSize = Math.round((realNotch ? 22 : notchFace(nd.rest)) * 0.9)
  // A hovered song: Watson's face joins the agents' row (first) instead of stepping out of sight.
  const faceInRow = faceAside && face && partner && !peek
  // With a song and your agents, the face in the notch's centre and the one in the agents' row are one face: it glides
  // from one place to the other (and back) instead of fading out here and popping in there.
  // The agents do the same between the song's right end and their row beside the song's words: each is one element
  // (layoutId) that glides, and the rows swap at once around them instead of fading and blurring them.
  const doorTravel = musicDoors && !reduceMotion
  const faceTravel = musicDoors && partner && face && !reduceMotion ? 'watson-face' : undefined
  const doorExtra = musicDoors ? (doorAgents.length ? (doorAgents.length + (faceInRow ? 1 : 0)) * (doorSize + 6) + 10 : 0) : doors ? doorRoom(doorAgents.length, realNotch, nw.rest, s.layout.housing ?? 0, NOTCH_RADIUS.rest) : 0
  // The width without the hover's extra room (the words are laid out for this one, hovered or not).
  width += doorExtra
  const restWidth = width - doorExtra - (quick && !(notch && circle) ? (circle ? QUICK_ROOM : NOTE_ROOM + noteExtra) + quickExtra : 0)
  // Keep the island inside the window: near a screen edge it shifts instead of being cut off.
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, cx - width / 2))
  const up = s.layout.dir === 'up'
  // A real notch at rest (or peeking) is exactly as deep as the camera housing, its marks in the wings beside it; it
  // grows 4 pt on hover. Without a housing the notch is as deep as the menu bar.
  const wings = realNotch && circle && cap > 0
  const height = wings ? cap + (notchHover ? 4 : 0) : (circle ? (notch ? (notchHover ? nd.hover : nd.rest) : 38) : contentH || 38) + cap
  const area = width * height
  // Re-renders at the same size keep the direction the island is already moving in.
  // What the size change is (decided when the size changes, kept until the next one): the pointer arriving or leaving a
  // resting pill/notch (lively), anything else (calm, no overshoot).
  const hoverState = `${mode}|${quick}|${notchHover}`
  if (area !== prevArea.current) {
    growDir.current = area > prevArea.current
    moveKind.current = reduceMotion ? 'reduced' : mode === 'pill' && lastHoverState.current.startsWith('pill|') && lastHoverState.current !== hoverState && (!shown || circle) ? 'hover' : 'open'
  }
  prevArea.current = area
  lastHoverState.current = hoverState
  const growing = growDir.current

  // Every view sits centred at its own final width, anchored to the edge the island grows from. While
  // the island changes size it simply reveals or clips them, so nothing inside reflows or jumps.
  const layer = (w: number): CSSProperties => ({
    width: w,
    marginLeft: -w / 2,
    ...(up ? { bottom: 0, transformOrigin: '50% 100%' } : { top: cap, transformOrigin: '50% 0%' })
  })

  // The pill instead stretches with the island itself, its orb and words held in the centre, so when
  // the hover buttons fade away the island narrows around them without anything sliding.
  // A resting notch: the layer stretches with the island as it springs (top and bottom pinned), so the orb
  // glides with the hover instead of jumping to the new middle.
  // A notch without a camera: the layer rides the island's lower edge at a fixed depth, so when the menu bar comes down
  // (a deeper cap) or the pointer arrives the face moves with the island's one spring instead of two edges at once.
  // A notch's words ride its lower edge too (a menu bar coming down deepens the notch from the top): pinned to the top
  // they slid down on their own curve and were cut off at the bottom for a moment.
  const pillLayer: CSSProperties = {
    left: 0,
    right: 0,
    ...(up ? { bottom: 0 } : { top: wings ? 0 : cap }),
    ...(notch && circle ? (wings ? { bottom: 0, height: 'auto' } : { top: 'auto', bottom: 0, height: notchHover ? nd.hover : nd.rest }) : notch && !up ? { top: 'auto', bottom: 0 } : {}),
  }

  // Leaving lets go after a short grace: a pointer resting on the island's edge (which moves as it reshapes) never
  // flickers it between its hovered and resting shapes.
  const enter = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
    leaveTimer.current = null
    setHover(true)
    window.watson.setInteractive(true)
  }
  const leave = () => {
    window.watson.setInteractive(false)
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => {
      leaveTimer.current = null
      setHover(false)
    }, 220)
  }

  // Typing goes into the same editor as dictation: one place for unsent words.
  const startTyping = () => window.watson.takeOver('')

  // A notch's lower corners: fully round at rest (half its depth), generous when it opens.
  const radius = notch ? (mode === 'pill' ? (notchHover ? NOTCH_RADIUS.hover : NOTCH_RADIUS.rest) : mode === 'compact' || mode === 'agentCall' || mode === 'callPick' || mode === 'drop' || mode === 'shelf' ? NOTCH_RADIUS.compact : NOTCH_RADIUS.open) : circle ? 19 : mode === 'pill' ? 19 : mode === 'compact' || mode === 'agentCall' || mode === 'callPick' || mode === 'drop' ? 31 : mode === 'dictate' || mode === 'shelf' || mode === 'prompter' || mode === 'agents' || mode === 'agentTalk' ? 26 : 28
  // A notch is flat where it meets the screen's edge and rounded below.
  const corners = notch
    ? { borderTopLeftRadius: 0, borderTopRightRadius: 0, borderBottomLeftRadius: radius, borderBottomRightRadius: radius }
    : { borderRadius: radius }
  const light = lightMode(s, Date.now())

  // The dashboard hangs from the pill and draws it as its own tab: the floating pill steps aside.
  const handedOver = Boolean(s.homeAttached) && mode === 'pill'

  // Hidden: the window glides up to the camera while the island narrows into a dark sliver and fades.
  const veiled = s.veiled
  // Hiding: a notch folds straight up into the screen's edge (narrowing a little, its top staying flat);
  // a pill or circle narrows into a dark sliver at the top centre.
  const veil = reduceMotion
    ? { left, width, height, borderRadius: 19, scale: 1, opacity: 0 }
    : realNotch
      ? // Around a real camera: the wings draw back into it, and only the Mac's own notch is left. It grows out of it again.
        { left: cx - (s.layout.housing ?? 0) / 2 + NOTCH_RADIUS.shoulder, width: Math.max(40, (s.layout.housing ?? 0) - 2 * NOTCH_RADIUS.shoulder), height: Math.max(20, (s.layout.housingDepth ?? s.layout.cap ?? 32) - 1), ...corners, y: 0, scale: 1, opacity: 1 }
      : notch
      ? // The whole notch (its curves, light and orb with it) slides up into the edge in one piece.
        { left, width, height, ...corners, y: -(height + 12), scale: 1, opacity: 1 }
      : { left: cx - 14, width: 28, height: 5, borderRadius: 3, y: 0, scale: 1, opacity: 0 }

  return (
    <div className="stage">
      {/* While the drop zone is open the whole window takes the drop. macOS passes a drag straight through the fully
          see-through parts of a window, so they get an invisible 1% layer (the browser under the notch got the file). */}
      {s.dropTarget && <div className="drop-catch" aria-hidden />}
      <motion.div
        className={`island${hold.holding ? ' lifted' : ''}${circle && !notch ? ' circle' : ''}${notch ? ' notch' : ''}${notch && circle ? ' notch-rest' : ''}${wings ? ' notch-wings' : ''}${s.homeAttached && mode !== 'pill' ? ' over-home' : ''}`}
        data-mode={mode}
        data-phase={s.phase}
        data-capture={s.capture}
        data-attention={waitingCount > 0 && mode === 'pill' ? '' : undefined}
        onMouseEnter={enter}
        onMouseLeave={leave}
        onMouseMove={rearmHover}
        onWheel={onWheel}
        // Files dropped anywhere on the island go to the text box, attached.
        onDragEnter={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDropOver(true)
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          // Left half: ask Watson about them; right half: keep them on the shelf.
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
          const side = e.clientX > r.left + r.width / 2 ? 'shelf' : 'ask'
          if (side !== dropSide) setDropSide(side)
        }}
        // Moving between the island's own parts isn't leaving it (that flickered the cue on and off).
        onDragLeave={(e) => {
          if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
          setDropOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDropOver(false)
          dropIn(Array.from(e.dataTransfer.files), dropSide)
        }}
        initial={false}
        style={{ ...(up ? { bottom: 4, top: 'auto', transformOrigin: '50% 100%' } : { top: notch ? 0 : 4, bottom: 'auto', transformOrigin: '50% 0%' }), pointerEvents: veiled || handedOver ? 'none' : undefined, ...(notch ? { '--sh-rest': `${NOTCH_RADIUS.shoulder}px`, '--sh-open': `${NOTCH_RADIUS.shoulderOpen}px`, '--pair-pad': `${Math.max(2, NOTCH_RADIUS.rest - 14)}px`, '--pair-pad-hover': `${Math.max(3, NOTCH_RADIUS.hover - 14)}px` } : {}) } as CSSProperties}
        // Handed over to the dashboard: the pill hides (and comes back) on the very frame the dashboard's own
        // drawing of it appears (or folds back into it), so there's one pill on screen at all times.
        animate={veiled ? veil : { left, width, height, ...corners, y: 0, scale: hold.holding ? 1.08 : 1, opacity: handedOver ? 0 : 1 }}
        whileHover={mode === 'pill' && pillSettled && !hold.holding && !veiled && !notch ? { scale: 1.04 } : undefined}
        transition={
          veiled
            ? notch
              ? { type: 'spring', visualDuration: 0.5, bounce: 0 }
              : { type: 'spring', stiffness: 160, damping: 24, opacity: { duration: 0.55, ease: [0.5, 0, 0.9, 0.6] } }
            : notch && !growing && moveKind.current === 'open'
              ? // A notch closes in one smooth motion (width and depth together), no folding in two steps, settling softly.
                { ...NOTCH_CLOSE, opacity: { duration: handing ? 0 : 0.18 } }
              : !growing && moveKind.current === 'open' && mode === 'pill' && !circle
                ? // Closing into a note (words in the pill): no settle past its size, which cut the words for a moment.
                  { default: NOTCH_CLOSE, left: NOTCH_CLOSE, width: NOTCH_CLOSE, height: NOTCH_CLOSE, borderRadius: NOTCH_CLOSE, scale: SPRING, opacity: { duration: handing ? 0 : 0.18 } }
                : {
                  ...islandTransition(growing, moveKind.current),
                  opacity: { duration: handing ? 0 : 0.18 },
                  // A notch coming back down (the hotkey while hidden) never bounces past the screen's edge: the lively grow
                  // spring overshot its slide and showed a sliver of the screen above it for a moment.
                  ...(notch ? { y: { type: 'spring', visualDuration: 0.42, bounce: 0 } } : {}),
                }
        }
        data-veiled={veiled ? '' : undefined}
        data-camera={realNotch ? '' : undefined}
        data-light={light}
        data-near={near ? '' : undefined}
      >
        {/* A countdown fills a fine line of light along the island's lower edge. */}
        {mode === 'pill' && !circle && typeof shown?.progress === 'number' && (
          <span className="island-progress" aria-hidden style={{ '--p': shown.progress } as CSSProperties} />
        )}
        <Light mode={light} levelSource={window.watson.onLevel} speakSource={window.watson.onSpeakLevel} dir={up ? 'up' : 'down'} capture={s.capture} radius={radius} hearing={s.phase === 'listening'} round={circle && !notch} notch={notch} intensity={s.lightIntensity ?? 'normal'} />
        <IslandRadius.Provider value={radius}>
        <div className="island-content">
          <AnimatePresence initial={false}>
            {mode === 'pill' && (
              <motion.div
                key="pill"
                data-layer="pill"
                ref={contentRef}
                style={pillLayer}
                role="button"
                tabIndex={0}
                aria-label="Talk to Watson"
                onKeyDown={(e) => {
                  // Only the pill itself: Enter on one of its own buttons (dashboard, live, ×) must not also start the mic.
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) window.watson.toggleListen()
                }}
                className={`pill${notch && circle && !wings ? ' rest-layer' : ''}${quick ? ' quick' : ''}${quick && realNotch && partner && circle && !peek ? ' wing-quick' : ''}${songTitle ? ' song-title' : ''}${!circle && shown?.tone === 'music' ? ' music-on' : ''}${!circle && shown?.agents?.length ? ' logos-on' : ''}${quick && !circle && shown?.tone === 'music' ? ' music-quick' : ''}${shown?.music && !shown.music.playing ? ' music-paused' : ''}${doorTravel ? ' travel' : ''}`}
                {...hold.handlers}
                onContextMenu={(e) => {
                  e.preventDefault()
                  window.watson.pillMenu()
                }}
                {...contentMotion}
                title="Click to talk · right-click for more · hold to move"
              >
                <AnimatePresence initial={false}>
                  {quick && !pairQuick && (
                    <motion.button
                      key="dash"
                      className="pill-quick"
                      initial={{ opacity: 0, scale: 0.5, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.3, delay: 0.06, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.5, filter: 'blur(3px)', transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.watson.openWindow()
                      }}
                      aria-label="Open the dashboard"
                      title="Dashboard"
                    >
                      <Grid size={13} />
                    </motion.button>
                  )}
                </AnimatePresence>
                <AnimatePresence initial={false}>
                  {noteAgents.length > 0 && (
                    <motion.span
                      key="note-doors"
                      className="door-row note-doors"
                      initial={{ opacity: 0, scale: 0.8, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.28, delay: 0.08, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.85, filter: 'blur(3px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                    >
                      {noteAgents.map((p) => (
                        <span key={p.id} className="door-slot">
                          <PartnerDoor partner={p} size={noteDoorSize} busy={atWork.has(p.id)} />
                        </span>
                      ))}
                    </motion.span>
                  )}
                </AnimatePresence>
                <AnimatePresence initial={false}>
                  {peek && shown && (
                    <motion.span
                      key="peek"
                      className={`notch-peek${shown.quiet ? ' quiet' : ''}`}
                      aria-label={pillText}
                      // With agents gliding into it, the song view is laid out at the notch's final width from the start
                      // (stretching with the island, their place at its right end moved while they travelled there).
                      style={doorTravel ? { inset: 'auto', top: 0, bottom: 0, left: '50%', width, marginLeft: -width / 2 } : undefined}
                      // With agents gliding into it, the song view itself is there at once (its fade dimmed them on their
                      // way); only the cover fades in (`.peek-left.cover-in`).
                      initial={doorTravel ? false : { opacity: 0, filter: 'blur(4px)' }}
                      animate={{ opacity: 1, filter: 'blur(0px)', transition: { duration: 0.3, delay: 0.12, ease: EASE_OUT } }}
                      exit={{ opacity: 0, filter: 'blur(4px)', transition: { duration: 0.12 } }}
                    >
                      <span className={`peek-left${doorTravel ? ' cover-in' : ''}`}>
                        {shown.icon === 'headphones' ? (
                          <span className="pill-flash-icon headphones">
                            <BudsGlyph />
                          </span>
                        ) : shown.music ? (
                          <>
                            <SongCover app={shown.music.app} title={shown.music.title} last={s.lastSong} size={notch ? Math.min(18, nd.rest - 6) : 18} />
                            {/* With your agents at the right end, the bars sit beside the cover: one mark each side. */}
                            {barsLeft && <EqBars key={songKey ?? shown.key} playing={shown.music.playing} still={Boolean(reduceMotion || s.veiled)} />}
                          </>
                        ) : shown.agents?.length ? (
                          shown.unread ? <UnreadMark name={shown.agents[0]} count={shown.unread} /> : shown.agents.slice(0, 2).map((a) => <AgentMark key={a} name={a} size={16} />)
                        ) : (
                          <span className={shown.tone === 'recording' ? 'pill-timer-dot rec' : 'pill-timer-dot'} />
                        )}
                      </span>
                      <AnimatePresence>
                        {songTitle && (
                          <motion.span
                            key={`title-${shown.key}`}
                            className="peek-title"
                            initial={{ opacity: 0, filter: 'blur(6px)', y: 3 }}
                            animate={{ opacity: 1, filter: 'blur(0px)', y: 0, transition: { duration: 0.4, delay: 0.15, ease: EASE_OUT } }}
                            exit={{ opacity: 0, filter: 'blur(6px)', transition: { duration: 0.3 } }}
                          >
                            {songTitle}
                          </motion.span>
                        )}
                      </AnimatePresence>
                      {shown.music ? (
                        <span className="peek-right-music">
                          {!barsLeft && <EqBars key={songKey ?? shown.key} playing={shown.music.playing} still={Boolean(reduceMotion || s.veiled)} />}
                          {/* Your agents at the notch's right end, after the bars: one click away while a song plays. */}
                          {/* They arrive like the wing's row leaves (it used to be a jump when a song started). */}
                          <AnimatePresence initial={false}>
                            {musicDoors && doorAgents.length > 0 && (
                              <motion.span
                                key="peek-doors"
                                className="door-row peek-doors"
                                data-door-row
                                initial={doorTravel ? false : { opacity: 0, scale: 0.8, filter: 'blur(3px)' }}
                                animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.28, delay: 0.06, ease: EASE_OUT } }}
                                exit={doorTravel ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.85, filter: 'blur(3px)', transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
                              >
                                {doorAgents.map((p) => (
                                  <motion.span key={p.id} data-door className="door-slot" layoutId={doorTravel ? `door-${p.id}` : undefined}
                                    layoutCrossfade={false} transition={{ type: 'spring', visualDuration: 0.46, bounce: 0 }}>
                                    <PartnerDoor partner={p} size={doorSize} press={arrange.press(p.id)} busy={atWork.has(p.id)} />
                                  </motion.span>
                                ))}
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </span>
                      ) : (
                        <span className="peek-right">
                          {shown.battery != null && <BatteryBars level={shown.battery} />}
                          {/* A notch's wing (beside the camera, or beside the face at the resting width) has room for
                              the bars or the number, not both. */}
                          {shown.battery != null && (realNotch || shown.quiet) ? null : (shown.tone === 'timer' || shown.tone === 'recording') && clockIn(shown.peek ?? '') ? <DotClock text={clockIn(shown.peek ?? '')!} /> : shown.busy ? <WorkDots still={Boolean(reduceMotion || s.veiled)} /> : shown.unread ? <span className="peek-new"><i aria-hidden />{shown.peek}</span> : shown.peek}
                        </span>
                      )}
                    </motion.span>
                  )}
                </AnimatePresence>
                {/* Beside a real camera the marks sit in the wings (even the orb alone, with the face turned off). */}
                <span
                  className={(face || wings) && realNotch && circle && !peek ? 'pill-core pair' : 'pill-core'}
                  // Hovered words: the hover buttons sit 9 px in from each end (28 px wide), so the words, the face and the
                  // logos keep clear of them however long the text is (a long note used to slide under the dashboard button).
                  // A note's words keep one width, in points, from the island's resting width: hovering (wider) or letting go
                  // (narrowing back) never re-measures them, so nothing re-truncates or re-centres while the island moves.
                  // (A limit relative to the island's width this frame cut the words the instant the pointer came or went.)
                  // A song's row likewise takes its room from the island's final width (the CSS used a share of the island as it grew,
                  // which shifted Watson's face and the agents a few points the wrong way at the start of their glide).
                  style={!circle && shown?.tone !== 'music' ? { maxWidth: Math.max(60, restWidth - 28) } : !circle ? { maxWidth: Math.max(60, width - (quick ? (shown?.music && !shown.music.playing ? 180 : 154) : 24)) } : undefined}
                >
                  {realNotch && peek ? null : (face && circle && !notch) || (faceOnly && !faceInRow) ? (
                    <motion.span
                      layoutId={faceTravel}
                      layoutCrossfade={false}
                      {...(toDash ?? {})}
                      {...(faceDoor ?? {})}
                      className={`pill-orb pill-mark${toDash ? ' to-dash' : ''}${faceDoor ? ' face-door' : ''}`}
                      // Words coming or going move the face between its place before them and the centre: it glides
                      // there with the island's own spring instead of jumping (not around a song: CSS moves it then).
                      layout={glideFace ? 'position' : false}
                      layoutDependency={glideKey}
                      transition={{ layout: { type: 'spring', visualDuration: 0.46, bounce: 0 } }}
                    >
                      <Mascot finish={s.faceFinish ?? 'phosphor'} mood={faceMood} size={notch ? (circle ? notchFace(nd.rest) : 24) : 26} modeColor={s.mode?.color ?? s.turnArea?.color} still={faceStill} badge trick={faceTrick} />
                    </motion.span>
                  ) : partner && realNotch && face && !faceInRow ? (
                    // Beside a camera: Watson's face in the left wing, the agent in the right one.
                    <span {...(faceDoor ?? {})} className="pill-face-slot face-door">
                      <Mascot finish={s.faceFinish ?? 'phosphor'} className="pill-face" mood={faceMood} size={22} modeColor={s.mode?.color ?? s.turnArea?.color} still={faceStill} badge trick={faceTrick} />
                    </span>
                  ) : pairQuick ? (
                    <button
                      className="pair-btn pair-dash"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.watson.openWindow()
                      }}
                      aria-label="Open the dashboard"
                      title="Dashboard"
                    >
                      <Grid size={13} />
                    </button>
                  ) : (
                  <span {...(toDash ?? {})} className={`pill-orb${toDash ? ' to-dash' : ''}`}>
                    {/* Stepped aside for AI logos or a song: not drawn at all (a hidden canvas still ran its frames). */}
                    {!(!circle && (shown?.agents?.length || shown?.tone === 'music')) && (
                      <Orb
                        phase={shown?.tone === 'job' ? 'thinking' : 'idle'}
                        size={notch && circle ? 20 : circle ? 24 : 22}
                        area={s.mode ? { shape: s.mode.shape, color: s.mode.color } : null}
                        hold={Boolean(s.mode)}
                        recording={s.recording?.state === 'recording' ? 'on' : s.recording?.state === 'paused' ? 'paused' : null}
                      />
                    )}
                  </span>
                  )}
                  {s.parked?.quiet && !shown && <span className="pill-unsent-dot" aria-label="Unsent words" />}
                  {shown?.ask && (
                    <span className="pill-ask" onPointerDown={(e) => e.stopPropagation()}>
                      <button
                        className="pill-ask-btn deny"
                        onClick={(e) => {
                          e.stopPropagation()
                          window.watson.answerAgentAsk(shown.ask!.id, shown.ask!.hash, { type: 'button', label: shown.ask!.deny })
                        }}
                        aria-label={shown.ask.deny}
                        title={shown.ask.deny}
                      >
                        <Close size={9} />
                      </button>
                      <button
                        className="pill-ask-btn allow"
                        onClick={(e) => {
                          e.stopPropagation()
                          window.watson.answerAgentAsk(shown.ask!.id, shown.ask!.hash, { type: 'button', label: shown.ask!.allow })
                        }}
                        aria-label={shown.ask.allow}
                        title={shown.ask.allow}
                      >
                        <Check size={10} />
                      </button>
                    </span>
                  )}
                  {waitingCount > 0 && (
                    <span className="pill-badge" aria-label={`${waitingCount} waiting on you`}>
                      {waitingCount}
                    </span>
                  )}
                  <AnimatePresence mode="popLayout" initial={false}>
                    {!circle && (
                      <motion.span
                        key={shown?.key ?? pillText}
                        // When other words take the room (a new note, a ticking time), the words glide to their new
                        // place with the island's spring instead of snapping there.
                        layout={glideFace ? 'position' : false}
                        layoutDependency={glideKey}
                        className={`pill-label${shown ? ` live ${shown.tone}` : ''}${shown?.music && !shown.music.playing ? ' paused' : ''}${shown?.unread ? ' unread' : ''}`}
                        // A hello comes in from a soft blur and leaves the same way; other notes slide.
                        initial={shown?.tone === 'greet' || shown?.tone === 'flash' ? { opacity: 0, filter: 'blur(8px)', x: -4 } : { opacity: 0, y: up ? -8 : 8 }}
                        animate={shown?.tone === 'greet' || shown?.tone === 'flash' ? { opacity: 1, filter: 'blur(0px)', x: 0, transition: { duration: shown.tone === 'flash' ? 0.4 : 0.6, delay: shown.tone === 'flash' ? 0.1 : 0.18, ease: EASE_OUT } } : { opacity: 1, y: 0 }}
                        exit={shown?.tone === 'greet' || shown?.tone === 'flash' ? { opacity: 0, filter: 'blur(6px)', transition: { duration: 0.3 } } : { opacity: 0, y: up ? 8 : -8 }}
                        transition={{ duration: 0.28, layout: { type: 'spring', visualDuration: 0.46, bounce: 0 } }}
                      >
                        {Boolean(shown?.agents?.length) && (
                          <span className="pill-agents" aria-hidden>
                            {shown!.unread ? (
                              <UnreadMark name={shown!.agents![0]} count={shown!.unread} />
                            ) : (
                              shown!.agents!.slice(0, shown!.agents!.length > 3 ? 2 : 3).map((a) => <AgentMark key={a} name={a} size={16} />)
                            )}
                            {shown!.agents!.length > 3 && <span className="more">+{shown!.agents!.length - 2}</span>}
                          </span>
                        )}
                        {shown?.tone === 'flash' && (
                          <span className={`pill-flash-icon ${shown.icon}`}>{shown.icon === 'headphones' ? <BudsGlyph /> : shown.icon === 'charging' ? <Bolt size={11} /> : shown.icon === 'screenshot' ? <Crop size={11} /> : shown.icon === 'note' ? <Bell size={11} /> : shown.icon === 'delight' ? <Sparkle size={11} /> : <Check size={11} />}</span>
                        )}
                        {shown?.tone === 'music' && shown.music && <SongCover app={shown.music.app} title={shown.music.title} last={s.lastSong} size={16} />}
                        {shown?.tone === 'timer' && <span className="pill-timer-dot" />}
                        {shown?.tone === 'awake' && (
                          <span className="pill-flash-icon awake">
                            <Power size={10} />
                          </span>
                        )}
                        {shown?.tone === 'done' && <Check size={11} />}
                        {shown?.tone === 'attention' && !shown.agents?.length && <Warning size={11} />}
                        {shown?.tone === 'event' && <span className="pill-event-dot" />}
                        {shown?.tone === 'unsent' && <Pencil size={11} />}
                        <span className="pill-text">{pillText}</span>
                        {shown?.busy && <WorkDots still={Boolean(reduceMotion || s.veiled)} />}
                        {shown?.battery != null && <BatteryBars level={shown.battery} />}
                        {shown?.sub && <span className="pill-sub">{shown.sub}</span>}
                      </motion.span>
                    )}
                  </AnimatePresence>
                  {shown?.stop && (
                    <span className="pill-ask" onPointerDown={(e) => e.stopPropagation()}>
                      <button
                        className="pill-watch-stop"
                        onClick={(e) => {
                          e.stopPropagation()
                          window.watson.stopWatch(shown.stop === true ? undefined : shown.stop)
                        }}
                        aria-label="Stop"
                        title="Stop"
                      >
                        <i aria-hidden="true" />
                      </button>
                    </span>
                  )}
                  {/* Watson's face on the other side of the orb: after the words in a pill, at the far end of a notch at rest. */}
                  {(() => {
                    const ends = (
                      <>
                  {face && !faceOnly && !(partner && realNotch) && (notch || !circle) && !(notch && peek) && !faceAside && (
                        <span
                          {...(toDash ?? {})}
                          {...(!pairQuick && faceDoor ? faceDoor : {})}
                          className={`pill-face-slot${toDash ? ' to-dash' : ''}${pairQuick ? ' pair-btn pair-live' : ''}`}
                          {...(pairQuick
                            ? {
                                role: 'button',
                                'aria-label': 'Talk live',
                                title: 'Talk live',
                                onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation(),
                                onClick: (e: { stopPropagation(): void }) => {
                                  e.stopPropagation()
                                  window.watson.liveButton()
                                },
                              }
                            : {})}
                        >
                          <Mascot finish={s.faceFinish ?? 'phosphor'} className="pill-face" mood={faceMood} size={notch && circle ? 22 : 24} modeColor={s.mode?.color ?? s.turnArea?.color} still={faceStill} badge trick={faceTrick} />
                        </span>
                      )}
                      {/* A real notch with the face turned off: the right corner is still live talk on hover. */}
                      {!face && pairQuick && (
                        <button
                          className="pair-btn pair-dash pair-live-wave"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            window.watson.liveButton()
                          }}
                          aria-label="Talk live"
                          title="Talk live"
                        >
                          <Wave size={13} />
                        </button>
                      )}
                      </>
                    )
                    // The agents in one row: the right wing beside a camera, after the face without one. The row fades and
                    // eases in and out with the notch's own spring (a peek, hiding, a panel), never popping; an agent added or
                    // removed fades in place while the others slide over.
                    return (
                      <>
                        {!partner && ends}
                        {/* A hovered song: Watson's face takes the first place in the agents' row. It's the same face
                            as the centre's (shared layoutId), so it glides there and back, untouched by the row's fade. */}
                        {faceInRow && (
                          <motion.span
                            className="door-slot row-face"
                            style={{ width: doorSize, height: doorSize }}
                            layoutId={faceTravel}
                      layoutCrossfade={false}
                            initial={faceTravel && faceOnly ? false : { opacity: 0, scale: 0.6 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ type: 'spring', visualDuration: 0.46, bounce: 0 }}
                            {...(faceDoor ?? {})}
                          >
                            <Mascot finish={s.faceFinish ?? 'phosphor'} className="pill-face" mood={faceMood} size={Math.round(doorSize / 0.9)} modeColor={s.mode?.color ?? s.turnArea?.color} still={faceStill} trick={faceTrick} />
                          </motion.span>
                        )}
                        {/* popLayout: a leaving row steps out of the line at once (while it fades), so it never pushes
                            Watson's face aside for a frame (letting go of a hovered song started the face 26 px off). */}
                        <AnimatePresence initial={false} mode="popLayout">
                          {partner && !peek && (
                            <motion.span
                              key="doors"
                              className={`door-row${faceInRow ? ' after-face' : ''}${realNotch ? ' wing' : ''}${arrange.lifted ? ' arranging' : ''}`}
                              data-door-row
                              initial={doorTravel ? false : { opacity: 0, scale: 0.8, filter: 'blur(3px)' }}
                              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.28, delay: 0.06, ease: EASE_OUT } }}
                              exit={doorTravel ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.85, filter: 'blur(3px)', transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
                            >
                              <AnimatePresence initial={false} mode="popLayout">
                                {doorAgents.map((p, i) => (
                                  <motion.span
                                    key={p.id}
                                    data-door
                                    className={`door-slot${arrange.lifted === p.id ? ' lifted' : ''}`}
                                    layout="position"
                                    layoutId={doorTravel ? `door-${p.id}` : undefined}
                                    layoutCrossfade={false}
                                    initial={{ opacity: 0, scale: 0.6 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    exit={{ opacity: 0, scale: 0.6 }}
                                    transition={{ type: 'spring', visualDuration: doorTravel ? 0.46 : 0.36, bounce: doorTravel ? 0 : 0.15 }}
                                  >
                                    <PartnerDoor partner={p} size={doorSize} press={arrange.press(p.id)} busy={atWork.has(p.id)} />
                                    {arrange.lifted && <span className="door-key">{i + 2}</span>}
                                  </motion.span>
                                ))}
                              </AnimatePresence>
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </>
                    )
                  })()}
                </span>
                <AnimatePresence initial={false}>
                  {quick && !circle && shown?.tone === 'music' && shown.music && (
                    <motion.span
                      key="music-controls"
                      className="pill-music"
                      initial={{ opacity: 0, scale: 0.5, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.26, delay: 0.1, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.5, filter: 'blur(3px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <button
                        className="pill-music-btn"
                        onClick={(e) => {
                          e.stopPropagation()
                          window.watson.music(shown.music!.app, 'playpause')
                        }}
                        aria-label={shown.music.playing ? 'Pause' : 'Play'}
                        title={shown.music.playing ? 'Pause' : 'Play'}
                      >
                        {shown.music.playing ? <Pause size={10} /> : <Play size={10} />}
                      </button>
                      <button
                        className="pill-music-btn"
                        onClick={(e) => {
                          e.stopPropagation()
                          window.watson.music(shown.music!.app, 'next')
                        }}
                        aria-label="Next track"
                        title="Next track"
                      >
                        <Next size={11} />
                      </button>
                    </motion.span>
                  )}
                  {quick && !circle && shown?.tone === 'recording' && s.recording?.state === 'paused' && (
                    <motion.button
                      key="resume-recording"
                      className="pill-dismiss pill-resume"
                      initial={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.26, delay: 0.1, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.4, filter: 'blur(3px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.watson.resumeRecording()
                      }}
                      aria-label="Resume recording"
                      title="Resume recording"
                    >
                      <Play size={9} />
                    </motion.button>
                  )}
                  {quick && !circle && shown?.tone === 'recording' && (s.recording?.state === 'recording' || s.recording?.state === 'paused') && (
                    <motion.button
                      key="finish-recording"
                      className="pill-dismiss pill-stop"
                      initial={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.26, delay: 0.1, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.4, filter: 'blur(3px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.watson.finishRecording()
                      }}
                      aria-label="Finish recording"
                      title="Finish recording"
                    >
                      <span className="stop-square" />
                    </motion.button>
                  )}
                  {quick && !circle && shown?.min === 'speaking' && (
                    <motion.button
                      key="stop-talking"
                      className="pill-dismiss pill-resume pill-hush"
                      initial={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.26, delay: 0.1, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.4, filter: 'blur(3px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.watson.stopTalking()
                      }}
                      aria-label="Stop talking"
                      title="Stop talking (the answer stays)"
                    >
                      <span className="stop-square" />
                    </motion.button>
                  )}
                  {quick && !circle && shown?.tone === 'shelf' && (
                    <motion.button
                      key="open-shelf"
                      className="pill-dismiss pill-shelf"
                      initial={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.26, delay: 0.1, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.4, filter: 'blur(3px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.watson.shelfOpen(true)
                      }}
                      aria-label="Open the shelf"
                      title="Open the shelf"
                    >
                      <Grid size={9} />
                    </motion.button>
                  )}
                  {/* Hovered words that run under the buttons on the right fade into the island's dark, so the
                      buttons never sit on letters (a song has its own fade). */}
                  <AnimatePresence>
                    {quick && !circle && shown?.tone !== 'music' && (
                      <motion.span
                        key="fade"
                        className="pill-fade"
                        aria-hidden
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: { duration: 0.22 } }}
                        exit={{ opacity: 0, transition: { duration: 0.3 } }}
                        style={{ '--solid': `${s.recording?.state === 'paused' || shown?.min === 'speaking' ? 88 : canDismiss(shown) || shown?.tone === 'recording' || shown?.tone === 'shelf' ? 66 : 38}px` } as CSSProperties}
                      />
                    )}
                  </AnimatePresence>
                  {quick && !circle && canDismiss(shown) && (
                    <motion.button
                      key="hide-note"
                      className="pill-dismiss"
                      initial={{ opacity: 0, scale: 0.4, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.26, delay: 0.1, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.4, filter: 'blur(3px)', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        // The minimized panel: × closes it for real (voice and all), like the panel's own ×.
                        if (shown?.min) window.watson.dismiss()
                        else {
                          // A notification note is closed for real: a later one from the same app would otherwise join this
                          // hidden one ("2 new") and never show.
                          if (shown?.key.startsWith('alert-')) window.watson.hideAlert()
                          dismissLive()
                        }
                      }}
                      aria-label={shown?.min ? 'Close' : 'Hide this note'}
                      title={shown?.min ? 'Close' : 'Hide'}
                    >
                      <Close size={9} />
                    </motion.button>
                  )}
                </AnimatePresence>
                <AnimatePresence initial={false}>
                  {quick && !pairQuick && (
                    <motion.button
                      key="live"
                      className="pill-quick live"
                      initial={{ opacity: 0, scale: 0.5, filter: 'blur(3px)' }}
                      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.3, delay: 0.06, ease: EASE_OUT } }}
                      exit={{ opacity: 0, scale: 0.5, filter: 'blur(3px)', transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.watson.liveButton()
                      }}
                      aria-label="Talk live"
                      title="Talk live"
                    >
                      <Wave size={13} />
                    </motion.button>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {mode === 'compact' && (
              <motion.div
                key="compact"
                data-layer="compact"
                ref={contentRef}
                style={layer(WIDTH.compact)}
                className="compact"
                onClick={() => window.watson.toggleListen()}
                {...contentMotion}
              >
                {/* The voice in light along the lower edge: yours while you talk, Watson's while it speaks, a sweeping beam while it thinks. */}
                <VoiceField who={s.phase === 'listening' ? 'you' : s.phase === 'speaking' ? 'watson' : 'thinking'} />
                <Orb phase={s.phase} size={34} area={s.turnArea ?? (s.mode ? { shape: s.mode.shape, color: s.mode.color } : null)} />
                <div
                  className={s.phase === 'listening' ? 'compact-text typeable' : 'compact-text'}
                  onClick={(e) => {
                    // Click your words to finish by typing.
                    if (s.phase !== 'listening') return
                    e.stopPropagation()
                    startTyping()
                  }}
                >
                  {s.phase === 'listening' && (
                    <div className={s.transcript ? 'transcript' : 'transcript placeholder'}>
                      {s.transcript ? <Words text={s.transcript} /> : s.capture === 'live' && s.reply ? 'Your turn…' : 'Listening…'}
                    </div>
                  )}
                  {s.phase === 'thinking' && (
                    <>
                      {s.transcript && <div className="you">{s.transcript}</div>}
                      <div className="shimmer">{statusText(s)}</div>
                    </>
                  )}
                  {s.phase === 'speaking' &&
                    (s.saying ? (
                      <div className={s.saying.text.length > 110 ? 'caption live long' : 'caption live'}>
                        <SpokenLine text={s.saying.text} at={s.saying.at} ms={s.saying.ms} />
                      </div>
                    ) : (
                      <div className="caption"><Words text={readable(s.reply)} maxChars={160} /></div>
                    ))}
                </div>
                {/* Live talk has no off switch here (Esc ends it); dictating still gets the switch that turns live talk on. */}
                {s.phase === 'listening' && s.capture !== 'live' && <LiveSwitch s={s} />}
                {s.phase === 'speaking' && <MuteButton s={s} />}
                {/* Live talk: Watson's face sits in the row of who you can talk to, so a tap moves the call to an agent. */}
                {s.capture === 'live' && liveSwitchable ? (
                  <CallSwitch s={s} current="watson" />
                ) : (
                  face && <Mascot finish={s.faceFinish ?? 'phosphor'} className="compact-face" mood={mood} size={28} modeColor={s.mode?.color ?? s.turnArea?.color} still={faceStill} trick={faceTrick} />
                )}
              </motion.div>
            )}

            {mode === 'drop' && (
              <motion.div key="drop" data-layer="drop" ref={contentRef} style={layer(WIDTH.drop)} className={litDrop ? 'drop-zone over' : 'drop-zone'} data-side={litSide} {...contentMotion} data-near={(s.dropNear ?? 0) > 0 ? '' : undefined}>
                <span className="drop-glow" aria-hidden style={{ opacity: litDrop ? 1 : Math.min(0.85, s.dropNear ?? 0) }} />
                <span className={litDrop && litSide === 'ask' ? 'drop-half on' : 'drop-half'}>
                  <span className="drop-icon" aria-hidden>
                    <Sparkle size={15} />
                  </span>
                  <span className="drop-text">
                    <span className="drop-title">{litDrop && litSide === 'ask' ? 'Let go to ask' : 'Ask about it'}</span>
                  </span>
                </span>
                {face ? (
                  <span className="drop-face" aria-hidden>
                    <Mascot finish={s.faceFinish ?? 'phosphor'} mood={litDrop ? 'hello' : 'eager'} size={34} still={faceStill} lookAt={litDrop ? { x: litSide === 'ask' ? -1 : 1, y: 0.2 } : { x: 0, y: -0.6 }} />
                  </span>
                ) : (
                  <span className="drop-divider" aria-hidden />
                )}
                <span className={litDrop && litSide === 'shelf' ? 'drop-half on' : 'drop-half'}>
                  <span className="drop-icon" aria-hidden>
                    <Plus size={15} />
                  </span>
                  <span className="drop-text">
                    <span className="drop-title">{litDrop && litSide === 'shelf' ? 'Let go to keep' : 'Shelf'}</span>
                  </span>
                </span>
              </motion.div>
            )}

            {mode === 'shelf' && s.shelf && (
              <motion.div key="shelf" data-layer="shelf" ref={contentRef} style={layer(WIDTH.shelf)} className="shelf" {...contentMotion}>
                <div className="shelf-head">
                  <span className="shelf-title">Shelf</span>
                  <span className="shelf-actions">
                    <button className="shelf-btn primary" onClick={() => window.watson.shelfAsk()}>
                      <Sparkle size={11} /> Ask Watson
                    </button>
                    <button className="shelf-btn" onClick={() => window.watson.shelfClear()}>
                      Clear
                    </button>
                    <button className="shelf-close" onClick={() => window.watson.shelfOpen(false)} aria-label="Close the shelf">
                      <Close size={9} />
                    </button>
                  </span>
                </div>
                <div className="shelf-tiles">
                  {s.shelf.map((f) => (
                    <div
                      key={f.path}
                      className="shelf-tile"
                      draggable
                      title={f.name}
                      onDragStart={(e) => {
                        e.preventDefault()
                        window.watson.shelfDrag(f.path)
                      }}
                    >
                      <span className="shelf-thumb">{f.thumb ? <img src={f.thumb} alt="" draggable={false} /> : <KindBadge kind={f.kind} large />}</span>
                      <span className="shelf-name">{f.name}</span>
                      <button className="shelf-x" onClick={() => window.watson.shelfRemove(f.path)} aria-label={`Take ${f.name} off the shelf`}>
                        <Close size={8} />
                      </button>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {mode === 'agentCall' && (
              <motion.div key="agentCall" data-layer="agentCall" ref={contentRef} style={layer(WIDTH.agentCall)} {...contentMotion}>
                <AgentCallView s={s} />
              </motion.div>
            )}

            {mode === 'agentTalk' && (
              <motion.div key="agentTalk" data-layer="agentTalk" ref={contentRef} style={layer(WIDTH.agentTalk)} {...contentMotion}>
                <AgentTalkView s={s} />
              </motion.div>
            )}

            {mode === 'callPick' && (
              <motion.div key="callPick" data-layer="callPick" ref={contentRef} style={layer(WIDTH.callPick)} {...contentMotion}>
                <CallPicker s={s} />
              </motion.div>
            )}

            {mode === 'agents' && (
              <motion.div key="agents" data-layer="agents" ref={contentRef} style={layer(WIDTH.agents)} {...contentMotion}>
                <AgentPicker s={s} />
              </motion.div>
            )}

            {mode === 'prompter' && (
              <motion.div key="prompter" data-layer="prompter" ref={contentRef} style={layer(WIDTH.prompter)} {...contentMotion}>
                <Prompter s={s} />
              </motion.div>
            )}

            {mode === 'dictate' && (
              <motion.div
                key="dictate"
                data-layer="dictate"
                ref={contentRef}
                style={layer(WIDTH.dictate)}
                className="dictate"
                {...contentMotion}
              >
                {s.error && <ErrorCard message={s.error} />}
                {s.notice && <div className="card notice">{s.notice}</div>}
                <DraftEditor s={s} dropping={litDrop} />
              </motion.div>
            )}

            {mode === 'panel' && (
              <motion.div
                key="panel"
                data-layer="panel"
                ref={contentRef}
                style={layer(WIDTH.panel)}
                className="panel"
                {...contentMotion}
              >
                {/* The voice in light along the panel's lower edge while Watson listens, thinks or speaks. */}
                {s.phase !== 'idle' && !s.confirm && <VoiceField who={s.phase === 'listening' ? 'you' : s.phase === 'speaking' ? 'watson' : 'thinking'} />}
                <header className="panel-head">
                  <button className="orb-btn" onClick={() => window.watson.toggleListen()} aria-label="Talk">
                    <Orb phase={s.phase} size={30} area={s.turnArea ?? (s.mode ? { shape: s.mode.shape, color: s.mode.color } : null)} />
                  </button>
                  <div className="panel-titles">
                    <div key={statusText(s)} className={s.phase === 'thinking' && !s.confirm ? 'panel-title shimmer' : 'panel-title blur-in'}>{statusText(s)}</div>
                    {s.panel?.subtitle && s.phase === 'idle' && <div className="panel-sub">{s.panel.subtitle}</div>}
                  </div>
                  <div className="panel-actions">
                    <MuteButton s={s} />
                    {/* Watson on the side: this panel in a window of its own, beside what you're reading. */}
                    <button className="icon-btn pop-out" onClick={() => window.watson.companionOpen()} aria-label="Open Watson on the side" title="Open on the side">
                      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
                        <rect x="2" y="3" width="12" height="10" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
                        <path d="M10 3.5v9" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                    </button>
                    <button className="icon-btn" onClick={() => window.watson.openWindow()} aria-label="Open the dashboard" title="Dashboard">
                      <Grid size={15} />
                    </button>
                    {s.phase === 'speaking' && (
                      <button className="icon-btn hush" onClick={() => window.watson.stopTalking()} aria-label="Stop talking" title="Stop talking · the answer stays">
                        <span className="stop-square" />
                      </button>
                    )}
                    {!s.confirm && (
                      <button className="icon-btn minimize" onClick={() => window.watson.minimize()} aria-label="Minimize" title="Minimize · Watson keeps talking">
                        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
                          <path d="M4 8h8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                        </svg>
                      </button>
                    )}
                    <button
                      className="icon-btn"
                      onClick={() => window.watson.close()}
                      aria-label={s.confirm || waitingBlock(s) ? 'Put away (it waits in the pill)' : 'Close'}
                      title={s.confirm || waitingBlock(s) ? 'Put away · it waits in the pill' : undefined}
                    >
                      <Close size={15} />
                    </button>
                  </div>
                </header>

                <>
                    {(s.activity.length > 0 || followUp) && (
                      <div className="steps">
                        {/* popLayout: a finished step that fades out no longer holds its place (the next one used to sit indented). */}
                        <AnimatePresence initial={false} mode="popLayout">
                          {s.activity.map((a) => (
                            <motion.span
                              key={a.id}
                              className={`step ${a.status}`}
                              initial={{ opacity: 0, scale: 0.9, x: -6 }}
                              animate={{ opacity: 1, scale: 1, x: 0 }}
                              exit={{ opacity: 0, scale: 0.9 }}
                              transition={SPRING}
                            >
                              {a.status === 'running' ? s.confirm ? <span className="wait-dot" /> : <span className="spinner" /> : a.status === 'done' ? <Check size={11} /> : <Warning size={11} />}
                              {a.text}
                            </motion.span>
                          ))}
                        </AnimatePresence>
                        {/* Listening for a follow-up sits beside the steps, on the same line. */}
                        {followUp && (
                          <span className="follow-up">
                            <span className="follow-dot" /> Listening for a follow-up…
                          </span>
                        )}
                      </div>
                    )}

                    <div ref={scrollRef} className={s.confirm ? 'panel-scroll with-confirm' : 'panel-scroll'}>
                      {s.transcript && s.phase !== 'listening' && <div className="you-bubble">{s.transcript}</div>}
                      {s.phase === 'listening' && s.transcript && (
                        <div className="listening-row">
                          <Bars />
                          <span className="transcript"><Words text={s.transcript} /></span>
                        </div>
                      )}

                      {/* Said aloud, and already on a card below: not printed twice (while it's still coming in beside a
                          card, its first few words wait until it's clear whether they only repeat the card). */}
                      {s.reply && !replyRepeatsPanel(s.reply, s.panel?.blocks) && !(s.phase === 'thinking' && s.panel && s.reply.trim().split(/\s+/).length < 8) && (
                        <div className="reply">
                          <Markdown text={s.reply} />
                        </div>
                      )}

                      {s.ringing && <RingingCard t={s.ringing} />}
                      {s.error && <ErrorCard message={s.error} />}
                      {s.notice && <div className="card notice">{s.notice}</div>}
                      {s.panel && <Blocks blocks={s.confirm ? s.panel.blocks.filter((b) => !(b.type === 'delegation' && b.data.status === 'confirming')) : s.panel.blocks} />}

                      {jobs.length > 0 && !s.panel?.blocks.some((b) => b.type === 'delegation') && (
                        <div className="jobs">
                          {jobs.map((j) => (
                            <div key={j.jobId} className="job-row">
                              <AgentMark name={j.agent} />
                              <span className="job-text">{j.prompt}</span>
                              <span className="spinner" />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                </>

                {s.confirm && (
                  <div className="confirm-dock">
                    <ConfirmCard key={s.confirm.id} c={s.confirm} />
                  </div>
                )}

                <footer className="panel-foot">
                  <button className="reply-bar" onClick={startTyping} aria-label="Type a reply">
                    <Keyboard size={14} />
                    <span>Reply…</span>
                  </button>
                  {/* On the Claude plan there's no API spend: "$0.000" there read as if nothing were counted. */}
                  {!s.onPlan && <span className="cost" title="Spent on the Claude API today">${s.usageTodayUsd.toFixed(3)}</span>}
                </footer>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        </IslandRadius.Provider>
      </motion.div>
      {/* Pill and circle (no notch): the agents float beside Watson as their own little islands, like a split Dynamic
          Island. Same height, same black, the same spring; the + joins them while you point at Watson. */}
      <AnimatePresence>
        {besidePill && !handedOver && agents.length > 0 && (() => {
          const items = agents.length
          const room = items * 38 + (items - 1) * 6
          const rightSide = left + width + 8 + room <= window.innerWidth - 8
          return (
            <motion.div
              key="satellites"
              className="satellites"
              style={up ? { bottom: 4, top: 'auto' } : { top: 4, bottom: 'auto' }}
              initial={{ opacity: 0, scale: 0.6, left: rightSide ? left + width - 30 : left - room + 30 }}
              animate={{ opacity: 1, scale: 1, left: rightSide ? left + width + 8 : left - room - 8 }}
              exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.16 } }}
              transition={islandTransition(true, 'hover')}
              onMouseEnter={enter}
              onMouseLeave={leave}
            >
              <AnimatePresence initial={false} mode="popLayout">
                {agents.map((p) => (
                  <motion.span key={p.id} layout className="satellite" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.4 }} transition={SPRING}>
                    <PartnerDoor partner={p} size={22} />
                  </motion.span>
                ))}
              </AnimatePresence>
            </motion.div>
          )
        })()}
      </AnimatePresence>
      {/* Hovering the resting circle: one quiet line under it (the next event today, else the date). Never under a
          notch: it stays one clean shape at the screen's edge (the date is on the dashboard's Today). */}
      <AnimatePresence>
        {quick && circle && !notch && !veiled && !handedOver && (
          <motion.div
            key="hover-line"
            className="hover-line"
            aria-hidden
            style={{ left: cx, ...(up ? { bottom: height + 12 } : { top: (notch ? 0 : 4) + height + 8 }) }}
            initial={{ opacity: 0, y: up ? 4 : -4, x: '-50%', filter: 'blur(3px)' }}
            animate={{ opacity: 1, y: 0, x: '-50%', filter: 'blur(0px)', transition: { duration: 0.28, delay: 0.08, ease: EASE_OUT } }}
            exit={{ opacity: 0, x: '-50%', filter: 'blur(3px)', transition: { duration: 0.14 } }}
          >
            {hoverLine(s)}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {s.arranging && !hold.holding && (
          <motion.div
            className="arrange-bar"
            style={{ left: Math.max(8, Math.min(window.innerWidth - 300 - 8, cx - 150)), ...(up ? { bottom: 52 } : { top: 52 }) }}
            initial={{ opacity: 0, y: up ? 6 : -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={SPRING}
            onMouseEnter={enter}
            onMouseLeave={leave}
          >
            <div className="segmented-dark">
              <button className={s.pillShape === 'pill' ? 'on' : ''} onClick={() => window.watson.setPillShape('pill')}>
                Pill
              </button>
              <button className={s.pillShape === 'circle' ? 'on' : ''} onClick={() => window.watson.setPillShape('circle')}>
                Circle
              </button>
              <button className={s.pillShape === 'notch' ? 'on' : ''} onClick={() => window.watson.setPillShape('notch')}>
                Notch
              </button>
            </div>
            <button className="arrange-link" onClick={() => window.watson.resetPillPlace()}>
              Reset
            </button>
            <button className="arrange-done" onClick={() => window.watson.setArranging(false)}>
              Done
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function ErrorCard({ message }: { message: string }) {
  return (
    <div className="card error-card">
      <Warning size={16} />
      <span>{message}</span>
      {/key|settings|helper|permission|accessibility/i.test(message) && (
        <button className="btn small" onClick={() => window.watson.openSettings()}>
          Settings
        </button>
      )}
    </div>
  )
}

/** Three bars beside the notch's camera while music plays: they rise into place once (on a new song) and then
 *  hold still (an endless animation here kept the GPU drawing every frame); paused, they lie low. */
