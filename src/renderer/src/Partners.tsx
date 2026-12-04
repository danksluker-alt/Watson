// Dashboard → AI agents → Personal: where your personal agents live. Each chosen agent (up to three, in the order they
// sit beside Watson) has a card: its logo or buddy, what it last told you, a box that types a message into its own
// chat (you press Send there), Open chat (its real web app hangs from the notch or pill), its look, its place in line,
// and Remove. Agents not chosen yet are tiles to add. Nothing here is read from the agents' pages.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type CSSProperties } from 'react'
import type { PartnerDoorState, Settings, UIState } from '@shared/types'
import { chosenPartners, MAX_PARTNERS, PARTNER_IDS, PARTNERS, togglePartner, type PartnerId } from '@shared/partner'
import { cleanLook } from '@shared/buddy'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Mascot } from './components/Mascot'
import { BuddyEditor } from './BuddyEditor'

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}

function Face({ p, size }: { p: PartnerDoorState | { id: string; mark: string; look?: PartnerDoorState['look'] }; size: number }) {
  const look = p.look ?? cleanLook(undefined, p.id)
  return look.style === 'buddy' ? <Buddy look={look} size={size + 6} /> : <AgentMark name={p.mark} size={size} />
}

function AgentCard({ p, index, count, s, settings, save }: { p: PartnerDoorState; index: number; count: number; s: UIState; settings: Settings; save: (patch: Partial<Settings>) => void }) {
  const info = PARTNERS[p.id as PartnerId]
  const [text, setText] = useState('')
  const [sent, setSent] = useState<'' | 'typed' | 'clipboard'>('')
  const [editing, setEditing] = useState(false)
  const chosen = chosenPartners(settings)
  const move = (d: -1 | 1) => {
    const next = [...chosen]
    const i = next.indexOf(p.id as PartnerId)
    const j = i + d
    if (i < 0 || j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    save({ partnerAgents: next })
  }
  const send = () => {
    const v = text.trim()
    if (!v) return
    void window.watson.handToPartner(v, p.id).then((ok) => {
      setSent(ok ? 'typed' : 'clipboard')
      if (ok) setText('')
      setTimeout(() => setSent(''), 2600)
    })
  }
  const where = s.pillShape === 'notch' ? 'In the notch' : 'Beside Watson'
  return (
    <motion.article layout className={`pa-card${p.open ? ' open' : ''}${editing ? ' editing' : ''}`} style={{ '--tint': info.tint } as CSSProperties} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ type: 'spring', visualDuration: 0.34, bounce: 0.12 }}>
      <header className="pa-head">
        <span className="pa-face">
          <Face p={p} size={40} />
          {Boolean(p.unread) && <span className="pa-unread" title={`${p.unread} new`}>{p.unread}</span>}
        </span>
        <span className="pa-title">
          <b>{p.name}</b>
          <small>
            {info.maker} · {where}
            {count > 1 && !p.key ? ` · ${index + 1} of ${count}` : ''}
            {p.key && (
              <kbd className="pa-key" title={`Press ${p.key} anywhere to talk to ${p.name.split(' ')[0]}`}>
                {p.key}
              </kbd>
            )}
          </small>
        </span>
        <span className="pa-tools">
          {count > 1 && (
            <>
              <button className="glass-btn round quiet" disabled={index === 0} onClick={() => move(-1)} title="Move closer to Watson" aria-label={`Move ${p.name} closer to Watson`}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <button className="glass-btn round quiet" disabled={index === count - 1} onClick={() => move(1)} title="Move further from Watson" aria-label={`Move ${p.name} further from Watson`}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </>
          )}
          <button className={`glass-btn round quiet${editing ? ' on' : ''}`} onClick={() => setEditing((v) => !v)} title="Change how it looks" aria-label={`Change how ${p.name} looks`} aria-expanded={editing}>
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden><path d="M10.6 2.9l2.5 2.5-7.3 7.3-3.1.6.6-3.1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
          </button>
          <button className="glass-btn round quiet" onClick={() => save({ partnerAgents: togglePartner(chosen, p.id as PartnerId) })} title="Remove from beside Watson" aria-label={`Remove ${p.name}`}>
            <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </span>
      </header>
      <p className="pa-last">{p.last ? `${p.last.text} · ${ago(p.last.at)}` : info.pitch}</p>
      <form
        className="pa-ask"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${p.name}…`} aria-label={`Message ${p.name}`} spellCheck={false} />
        <button type="submit" className={`pa-send${text.trim() ? ' ready' : ''}`} disabled={!text.trim()} title={`Type it into ${p.name}’s chat (you press Send there)`} aria-label={`Type into ${p.name}’s chat`}>
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden><path d="M8 13V3.5M3.8 7.5L8 3.3l4.2 4.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </form>
      <AnimatePresence>
        {sent && (
          <motion.p className="pa-sent" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {sent === 'typed' ? `Typed into ${p.name} · press Send there` : `Copied · paste it into ${p.name}`}
          </motion.p>
        )}
      </AnimatePresence>
      <footer className="pa-foot">
        <button className={`btn${p.open ? '' : ' primary'} pa-open`} onClick={() => window.watson.partnerToggle(p.id)}>
          {p.open ? 'Close chat' : 'Open chat'}
        </button>
      </footer>
      <AnimatePresence initial={false}>
        {editing && (
          <motion.div className="pa-look" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', visualDuration: 0.32, bounce: 0 }}>
            <BuddyEditor agent={p.id} looks={settings.partnerLooks} onChange={(partnerLooks) => save({ partnerLooks })} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  )
}

export function PartnersPage({ s }: { s: UIState }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => {
    void window.watson.getSettings().then(setSettings)
  }, [s.partners?.map((p) => `${p.id}${p.look?.style}`).join()])
  if (!settings) return null
  const save = (patch: Partial<Settings>) => {
    setSettings({ ...settings, ...patch })
    void window.watson.setSettings(patch)
  }
  const agents = s.partners ?? []
  const chosen = chosenPartners(settings)
  const others = PARTNER_IDS.filter((id) => !chosen.includes(id))
  const full = chosen.length >= MAX_PARTNERS
  return (
    <div className="pa-page">
      {!agents.length && (
        <div className="pa-empty">
          <Mascot finish={s.faceFinish ?? 'phosphor'} mood="hello" size={44} still={Boolean(s.faceStill)} />
          <b>Just Watson for now</b>
          <small>Add up to three agents beside him</small>
        </div>
      )}
      <div className="pa-cards">
        <AnimatePresence initial={false} mode="popLayout">
          {agents.map((p, i) => (
            <AgentCard key={p.id} p={p} index={i} count={agents.length} s={s} settings={settings} save={save} />
          ))}
        </AnimatePresence>
      </div>
      {others.length > 0 && (
        <section className="pa-add" aria-label="Add an agent">
          <h3>{agents.length ? 'Add another' : 'Pick your agents'}</h3>
          <div className="pa-add-row">
            {others.map((id, i) => {
              const info = PARTNERS[id]
              return (
                <button
                  key={id}
                  className="pa-add-tile"
                  disabled={full}
                  style={{ '--tint': info.tint, '--i': i } as CSSProperties}
                  title={full ? 'Three is the most: remove one first' : info.pitch}
                  onClick={() => save({ partnerAgents: togglePartner(chosen, id) })}
                >
                  <Face p={{ id, mark: info.mark, look: cleanLook(settings.partnerLooks?.[id], id) }} size={34} />
                  <span className="pa-add-name">{info.name}</span>
                  <span className="pa-add-maker">{info.maker}</span>
                  <span className="pa-plus" aria-hidden>
                    +
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
