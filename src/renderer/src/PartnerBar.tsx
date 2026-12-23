// The personal agent's panel bar (main/partnerPanel.ts draws the agent's web app under it): the agent's logo and name,
// back, reload, "Ask Watson" (the words you selected there go into Watson's box), open in the browser, and fold it back
// into the notch. Kept small: the agent's own app is the point. Tinted with the agent's own colour; a thin shimmer runs
// under it only while the page loads; "Typed in · press Send" shows for a moment after Watson hands something over.
import { useEffect, useState, type CSSProperties } from 'react'
import type { UIState } from '@shared/types'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { ArrowOut, Back, Close, Refresh } from './components/Icons'
import { Mascot } from './components/Mascot'
import { Buddy } from './components/Buddy'

type Page = { loading: boolean; canBack?: boolean; failed?: boolean }

export function PartnerBar() {
  const [s, setS] = useState<UIState | null>(null)
  const [page, setPage] = useState<Page>({ loading: true })
  const [motion, setMotion] = useState<'grow' | 'leave' | 'still'>('still')
  const [typed, setTyped] = useState(0)
  useEffect(() => {
    void window.watson.getState().then(setS)
    const off = window.watson.onState(setS)
    const offP = window.watson.onPartnerPage(setPage)
    let t: ReturnType<typeof setTimeout> | null = null
    let tt: ReturnType<typeof setTimeout> | null = null
    const offM = window.watson.onPartnerMotion((m) => {
      if (m === 'typed') {
        if (tt) clearTimeout(tt)
        setTyped(Date.now())
        tt = setTimeout(() => setTyped(0), 2600)
        return
      }
      if (t) clearTimeout(t)
      setMotion(m)
      if (m === 'grow') t = setTimeout(() => setMotion('still'), 700)
    })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && window.watson.partnerAction('close')
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      offP()
      offM()
      if (t) clearTimeout(t)
      if (tt) clearTimeout(tt)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  // The agent this panel shows (the open one; else the first).
  const me = s?.partners?.find((x) => x.id === s?.partnerShown) ?? (s?.partnerShown ? undefined : (s?.partners?.find((x) => x.open) ?? s?.partners?.[0]))
  const p = partnerOf(s?.partnerShown ?? me?.id)
  // Leaving the page (back, reload) would hang up a call running in it.
  const inCall = s?.agentCall?.id === p?.id && (s?.agentCall?.step === 'live' || s?.agentCall?.step === 'connecting')
  if (!s || !p) return <div className="pb" />
  return (
    <div className="pb" data-motion={motion} style={{ '--tint': p.tint } as CSSProperties}>
      <header className="pb-head">
        <button className="pb-btn" disabled={!page.canBack || inCall} onClick={() => window.watson.partnerAction('back')} aria-label="Back" title="Back">
          <Back size={13} />
        </button>
        <span className="pb-who">
          <span className="pb-logo">
            {me?.look?.style === 'buddy' ? <Buddy look={me.look} size={30} agentMark={p.mark} agent={me.id} /> : <AgentMark name={p.mark} size={22} />}
          </span>
          <span className="pb-name">
            {p.name}
            <small key={typed ? 'typed' : page.loading ? 'loading' : 'maker'} className={typed ? 'typed' : undefined}>
              {typed ? 'Typed in · press Send' : page.loading ? 'Opening…' : p.maker}
            </small>
          </span>
        </span>
        <button className="pb-btn" onClick={() => window.watson.askWatsonAboutSelection()} aria-label="Ask Watson about what you selected" title="Ask Watson about what you selected">
          <Mascot finish={s.faceFinish ?? 'phosphor'} mood="rest" size={18} still />
        </button>
        <span className="pb-sep" aria-hidden />
        <button className="pb-btn" disabled={inCall} onClick={() => window.watson.partnerAction('reload')} aria-label="Reload" title={inCall ? 'Reload (after the call)' : 'Reload'}>
          <Refresh size={13} />
        </button>
        <button className="pb-btn" onClick={() => window.watson.partnerAction('browser')} aria-label="Open in your browser" title="Open in your browser">
          <ArrowOut size={13} />
        </button>
        <button className="pb-btn" onClick={() => window.watson.partnerAction('close')} aria-label="Back to the notch" title="Back to the notch (Esc)">
          <Close size={12} />
        </button>
        {page.loading && !page.failed && <span className="pb-loading" aria-hidden />}
      </header>
      {page.failed && (
        <div className="pb-failed">
          <span className="pb-failed-mark">
            <AgentMark name={p.mark} size={48} />
          </span>
          <b>{p.name} didn’t open</b>
          <p>Check your internet connection, then try again.</p>
          <button className="btn primary" onClick={() => window.watson.partnerAction('reload')}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}
