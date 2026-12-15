import { useState } from 'react'
import { copyableText } from '@shared/quick'
import { Check, Clipboard } from '../components/Icons'
import { ElicitCard } from './Elicit'
import { AgentAskCard } from './AgentAsk'
import { RecordAskCard, RecordLiveCard, RecordingCard } from './Recording'
import { motion } from 'motion/react'
import { PINNABLE, type Block } from '@shared/types'
import { INSET, MacMirror } from './MacMirror'
import { SetupCard, SetupDone, SetupIntro } from './Setup'
import { Pin } from '../components/Icons'
import { BatteryWidget, CalendarWidget, ClockWidget, ContactsWidget, MailWidget, NotesWidget, RemindersWidget, ShortcutsWidget } from './Apple'
import { BarChart, LineChart } from '../components/Charts'
import { Graph } from '../components/Graph'
import { Markdown } from '../components/Markdown'
import { ChoicesCard } from './Choices'
import { CompareCard } from './Compare'
import { FormCard } from './Form'
import { ConnectCard } from './ConnectCard'
import { SpotifyCard } from './SpotifyConnect'
import { VideosCard } from './Videos'
import { SearchResults } from './Search'
import { DelegationCard } from './Delegation'
import { NowPlayingWidget } from './NowPlaying'
import { SheetLinkCard } from './SheetLink'
import { StockWidget } from './Stock'
import { TimersWidget } from './Timers'
import { WeatherWidget } from './Weather'
import { BriefCard, HealthCard, TidyCard, WeekCard } from './Chores'
import { CapabilitiesCard } from './Capabilities'
import { AskCard } from './Ask'
import { MailDraftCard, TriageCard, UpdateCard } from './Connect'
import { cardPoints } from '@shared/cardPoints'
import type { CSSProperties } from 'react'

type InfoCard = Extract<Block, { type: 'cards' }>['items'][number]
const LEAD_EMOJI = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u

/** Info cards: icon + title, a quiet subtitle, then short points (or one sentence). Long run-on bodies become points. */
function InfoCards({ items }: { items: InfoCard[] }) {
  return (
    // Even rows: one card alone, two and four in pairs, three, five and six in threes (fewer on a narrow window).
    <div className="card-grid" data-cols={items.length === 1 ? 1 : items.length === 2 || items.length === 4 ? 2 : 3}>
      {items.map((c, i) => {
        const lead = !c.icon ? LEAD_EMOJI.exec(c.title) : null
        const icon = c.icon || lead?.[1]
        const title = lead ? c.title.slice(lead[0].length) : c.title
        const points = c.points?.length ? c.points : cardPoints(c.body)
        return (
          <div key={i} className="card mini info-card" data-accent={c.accent ? '' : undefined} style={c.accent ? ({ '--card-accent': c.accent } as CSSProperties) : undefined}>
            <div className="mini-head">
              {icon && <span className="mini-icon" aria-hidden>{icon}</span>}
              <div className="mini-names">
                <div className="mini-title">{title}</div>
                {c.subtitle && <div className="mini-sub">{c.subtitle}</div>}
              </div>
            </div>
            {points ? (
              <ul className="mini-points">{points.map((p, j) => <li key={j}>{p}</li>)}</ul>
            ) : c.body ? <div className="mini-body">{c.body}</div> : null}
          </div>
        )
      })}
    </div>
  )
}

export function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case 'text':
      return (
        <div className="card text-card">
          <CardCopy text={block.markdown} />
          <Markdown text={block.markdown} />
        </div>
      )
    case 'cards':
      return <InfoCards items={block.items} />
    case 'list': {
      return (
        <div className="card list">
          {block.items.map((it, i) => (
            <div key={i} className="list-row">
              {block.ordered && <span className="list-num">{i + 1}</span>}
              <div className="list-main">
                <div className="list-title">{it.title}</div>
                {it.detail && <div className="list-detail">{it.detail}</div>}
              </div>
              {it.meta && <span className="list-meta">{it.meta}</span>}
            </div>
          ))}
        </div>
      )
    }
    case 'search':
      return <SearchResults data={block.data} />
    case 'table':
      return (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                {block.columns.map((c, i) => (
                  <th key={i}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j} className={typeof v === 'number' ? 'num' : undefined}>
                      {typeof v === 'number' ? v.toLocaleString() : v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'stats':
      return (
        <div className="stats">
          {block.items.map((s, i) => (
            <div key={i} className="card stat">
              <div className="stat-label">{s.label}</div>
              <div className="stat-value">{s.value}</div>
              {s.delta && <div className={`stat-delta ${s.trend ?? 'flat'}`}>{s.trend === 'up' ? '▲' : s.trend === 'down' ? '▼' : '•'} {s.delta}</div>}
            </div>
          ))}
        </div>
      )
    case 'chart': {
      const labels = block.series[0]?.points.map((p) => p.x) ?? []
      const series = block.series.map((s) => ({ name: s.name, values: s.points.map((p) => p.y) }))
      return (
        <div className="card">
          {block.yLabel && <div className="muted small chart-ylabel">{block.yLabel}</div>}
          {block.kind === 'bar' ? <BarChart labels={labels} series={series} /> : <LineChart labels={labels} series={series} />}
        </div>
      )
    }
    case 'graph':
      return <Graph functions={block.functions} x={block.x} points={block.points} yLabel={block.yLabel} />
    case 'weather':
      return <WeatherWidget data={block.data} />
    case 'stock':
      return <StockWidget data={block.data} />
    case 'nowPlaying':
      return <NowPlayingWidget data={block.data} />
    case 'delegation':
      return <DelegationCard data={block.data} />
    case 'compare':
      return <CompareCard data={block.data} />
    case 'form':
      return <FormCard data={block.data} />
    case 'connect':
      return <ConnectCard data={block.data} />
    case 'spotifyConnect':
      return <SpotifyCard />
    case 'captureOffer':
      return <CaptureOfferCard id={block.id} question={block.question} detail={block.detail} yes={block.yes} no={block.no} />
    case 'videos':
      return <VideosCard data={block.data} />
    case 'image':
      return (
        <figure className="card answer-shot">
          <img src={block.data.src} alt={block.data.caption ?? 'Picture'} />
          {block.data.caption && <figcaption>{block.data.caption}</figcaption>}
        </figure>
      )
    case 'ask':
      return <AskCard data={block.data} />
    case 'elicit':
      return <ElicitCard data={block.data} />
    case 'choices':
      return <ChoicesCard data={block.data} />
    case 'agentAsk':
      return <AgentAskCard data={block.data} />
    case 'recording':
      return <RecordingCard data={block.data} />
    case 'recordAsk':
      return <RecordAskCard data={block.data} />
    case 'recordLive':
      return <RecordLiveCard data={block.data} />
    case 'calendar':
      return <CalendarWidget data={block.data} />
    case 'reminders':
      return <RemindersWidget data={block.data} />
    case 'notes':
      return <NotesWidget data={block.data} />
    case 'contacts':
      return <ContactsWidget data={block.data} />
    case 'mail':
      return <MailWidget data={block.data} />
    case 'shortcuts':
      return <ShortcutsWidget data={block.data} />
    case 'clock':
      return <ClockWidget data={block.data} />
    case 'battery':
      return <BatteryWidget data={block.data} />
    case 'timers':
      return <TimersWidget data={block.data} />
    case 'sheet':
      return <SheetLinkCard data={block.data} />
    case 'setup':
      return block.data.id === 'done' ? <SetupDone key="done" text={block.data.question} /> : block.data.id === 'intro' ? <SetupIntro key="intro" data={block.data} /> : <SetupCard key={`${block.data.id}${block.data.waiting ? '-waiting' : ''}`} data={block.data} />
    case 'macWidget':
      return <MacMirror w={block.data} className="pinned-mirror" style={{ width: block.data.width - INSET * 2 }} />
    case 'brief':
      return <BriefCard data={block.data} />
    case 'health':
      return <HealthCard data={block.data} />
    case 'tidy':
      return <TidyCard data={block.data} />
    case 'week':
      return <WeekCard data={block.data} />
    case 'capabilities':
      return <CapabilitiesCard data={block.data} />
    case 'mailTriage':
      return <TriageCard data={block.data} />
    case 'mailDraft':
      return <MailDraftCard data={block.data} />
    case 'update':
      return <UpdateCard data={block.data} />
  }
}

/**
 * `appear`: new cards rise in (a live answer). Saved cards (the Conversation's history, Watson on the side) are drawn as
 * they are: they used to start invisible and fade in every time the page was shown or a live turn was swapped for its
 * saved copy, which read as cards vanishing and coming back.
 */
export function Blocks({ blocks, appear = true }: { blocks: Block[]; appear?: boolean }) {
  return (
    <div className="blocks">
      {blocks.map((b, i) => (
        <motion.div
          key={`${b.type}-${i}`}
          initial={appear ? { opacity: 0, y: 10, scale: 0.98 } : false}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30, delay: i * 0.05 }}
          className={PINNABLE.includes(b.type) ? 'pinnable' : undefined}
        >
          <BlockView block={b} />
          {PINNABLE.includes(b.type) && (
            <button className="pin-btn" onClick={() => window.watson.pin(b)} title="Pin to screen" aria-label="Pin to screen">
              <Pin size={13} />
            </button>
          )}
        </motion.div>
      ))}
    </div>
  )
}

/** "Shift report today, sir?": Yes opens the mic for a long dictation; or Watson offering to make it a routine. */
function CaptureOfferCard({ id, question, detail, yes, no }: { id: string; question: string; detail?: string; yes: string; no: string }) {
  const [done, setDone] = useState(false)
  const answer = (v: boolean) => {
    if (done) return
    setDone(true)
    window.watson.captureAnswer(id, v)
  }
  return (
    // The question itself is Watson's words just above (spoken and shown once): the card holds the answer buttons.
    <div className="card capture-offer" aria-label={question}>
      {detail && <div className="muted small">{detail}</div>}
      <div className="capture-actions">
        <button className="btn" disabled={done} onClick={() => answer(false)}>
          {no}
        </button>
        <button className="btn primary" disabled={done} onClick={() => answer(true)}>
          {yes}
        </button>
      </div>
    </div>
  )
}

/**
 * Copy for a whole written answer (notes, a draft, a summary): a small button in the card's corner. What's copied reads
 * well when pasted: no Markdown marks, links as their titles (copyableText, the same as "copy it").
 */
export function CardCopy({ text, min = 60 }: { text: string; min?: number }) {
  const [done, setDone] = useState(false)
  if (String(text ?? '').trim().length < min) return null
  return (
    <button
      type="button"
      className={done ? 'card-copy done' : 'card-copy'}
      aria-label={done ? 'Copied' : 'Copy all of it'}
      title={done ? 'Copied' : 'Copy'}
      onClick={() => {
        window.watson.copyText(copyableText(text))
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? <Check size={12} /> : <Clipboard size={12} />}
      <span>{done ? 'Copied' : 'Copy'}</span>
    </button>
  )
}
