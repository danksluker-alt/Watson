// The personal agent's panel bar (main/partnerPanel.ts draws the agent's web app under it): the agent's logo and name,
// back, reload, "Ask Watson" (the words you selected there go into Watson's box), open in the browser, and fold it back
// into the notch. Kept small: the agent's own app is the point.
import { useEffect, useState } from 'react'
import type { UIState } from '@shared/types'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './widgets/Delegation'
import { ArrowOut, Back, Close, Refresh } from './components/Icons'
import { Mascot } from './components/Mascot'

export function PartnerBar() {
  const [s, setS] = useState<UIState | null>(null)
  const [page, setPage] = useState<{ loading: boolean; canBack?: boolean; failed?: boolean }>({ loading: true })
  const [motion, setMotion] = useState<'grow' | 'leave' | 'still'>('still')
  useEffect(() => {
    void window.watson.getState().then(setS)
    const off = window.watson.onState(setS)
    const offP = window.watson.onPartnerPage(setPage)
    let t: ReturnType<typeof setTimeout> | null = null
    const offM = window.watson.onPartnerMotion((m) => {
      if (t) clearTimeout(t)
      setMotion(m)
      if (m === 'grow') t = setTimeout(() => setMotion('still'), 600)
    })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && window.watson.partnerAction('close')
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      offP()
      offM()
      if (t) clearTimeout(t)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  const p = partnerOf(s?.partner?.id)
  if (!s || !p) return <div className="pb" />
  return (
    <div className="pb" data-motion={motion}>
      <header className="pb-head">
        <button className="pb-btn" disabled={!page.canBack} onClick={() => window.watson.partnerAction('back')} aria-label="Back" title="Back">
          <Back size={13} />
        </button>
        <span className="pb-who">
          <AgentMark name={p.mark} size={20} />
          <span className="pb-name">
            {p.name}
            <small>{page.loading ? 'Loading…' : p.maker}</small>
          </span>
        </span>
        <button className="pb-btn" onClick={() => window.watson.askWatsonAboutSelection()} aria-label="Ask Watson about what you selected" title="Ask Watson about what you selected">
          <Mascot finish={s.faceFinish ?? 'phosphor'} mood="rest" size={18} still />
        </button>
        <button className="pb-btn" onClick={() => window.watson.partnerAction('reload')} aria-label="Reload" title="Reload">
          <Refresh size={13} />
        </button>
        <button className="pb-btn" onClick={() => window.watson.partnerAction('browser')} aria-label="Open in your browser" title="Open in your browser">
          <ArrowOut size={13} />
        </button>
        <button className="pb-btn" onClick={() => window.watson.partnerAction('close')} aria-label="Back to the notch" title="Back to the notch (Esc)">
          <Close size={12} />
        </button>
      </header>
      {page.failed && (
        <div className="pb-failed">
          <AgentMark name={p.mark} size={40} />
          <p>{p.name} didn’t load.</p>
          <button className="btn primary" onClick={() => window.watson.partnerAction('reload')}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}
