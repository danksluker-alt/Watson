// The bar on top of Watson's browser window for a website widget: where you are, that it stays on
// this Mac, and the two ways to choose what the widget shows. The site itself is below (main process).
// Added by voice, it says what Watson is waiting for ("Sign in to Canvas — I'll take it from there")
// and shows "Added" before the window closes on its own.
import { useEffect, useState } from 'react'
import { Back, Check, Crop, Expand, Lock, Refresh } from './components/Icons'

type Info = Awaited<ReturnType<typeof window.watson.webClipInfo>>

export function WebClipBar() {
  const [info, setInfo] = useState<Info>(null)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<'area' | 'page' | null>(null)

  useEffect(() => {
    const load = () => void window.watson.webClipInfo().then(setInfo)
    load()
    return window.watson.onWebClip(load)
  }, [])

  const select = async () => {
    setPicking(true)
    const ok = await window.watson.webClipSelect()
    setPicking(false)
    if (ok) setPicked('area')
  }

  const phase = info?.phase ?? null
  const added = phase === 'added'

  return (
    <div className={added ? 'clipbar added' : 'clipbar'} data-phase={phase ?? ''}>
      <div className="clipbar-nav">
        <button className="clipbar-icon" aria-label="Back" title="Back" disabled={!info?.canBack || added} onClick={() => window.watson.webClipBack()}>
          <Back size={14} />
        </button>
        <button className="clipbar-icon" aria-label="Reload" title="Reload" disabled={added} onClick={() => window.watson.webClipReload()}>
          <Refresh size={13} />
        </button>
      </div>
      <div className="clipbar-where">
        {info?.headline ? (
          <span key={phase} className="clipbar-headline">
            {added && (
              <span className="clipbar-tick">
                <Check size={10} />
              </span>
            )}
            {(phase === 'checking' || phase === 'loading') && <span className="clipbar-dot" />}
            {info.headline}
          </span>
        ) : (
          <span className="clipbar-host">{info?.host}</span>
        )}
        <span className="clipbar-private">
          <Lock size={9} /> {info?.headline ? `${info.host} · ` : ''}Stays on this Mac
        </span>
      </div>
      <div className="clipbar-actions">
        {picking ? (
          <span className="clipbar-hint">
            <Crop size={12} /> Selecting…
          </span>
        ) : (
          <>
            <button className={picked === 'area' ? 'clipbar-btn on' : 'clipbar-btn'} onClick={() => void select()}>
              <Crop size={12} /> {info?.area ? `Select ${info.area}` : 'Select Area'}
            </button>
            <button
              className={picked === 'page' ? 'clipbar-btn on' : 'clipbar-btn'}
              onClick={() => {
                window.watson.webClipWhole()
                setPicked('page')
              }}
            >
              <Expand size={12} /> Whole Page
            </button>
          </>
        )}
        <button className="clipbar-done" disabled={added || picking || (!picked && !info?.hasArea)} onClick={() => window.watson.webClipDone()}>
          <Check size={11} /> Done
        </button>
      </div>
    </div>
  )
}
