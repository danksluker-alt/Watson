import { MotionConfig } from 'motion/react'
import type { ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import './design.css'
import './styles.css'
import { setFaceLook } from './faceLook'
import { setBuddyStill, setBusyAgents } from './components/Buddy'
import { holidayHat } from '@shared/delight'
import type { FaceExtra, FaceHat, FaceShell } from '@shared/types'

const hash = location.hash.replace('#', '')
const widgetId = hash.startsWith('widget=') ? hash.slice('widget='.length) : null
const view = hash === 'workers' ? 'workers' : hash === 'buddies' ? 'buddies' : hash.startsWith('lights') ? 'lights' : hash === 'settings' ? 'settings' : hash === 'home' ? 'home' : hash === 'sheet' ? 'sheet' : hash === 'companion' ? 'companion' : hash === 'partner' ? 'partner' : hash.startsWith('tray') ? 'tray' : hash === 'webclip' ? 'webclip' : hash.startsWith('computer=') ? 'computer' : hash === 'dropcatch' ? 'dropcatch' : widgetId ? 'widget' : 'overlay'
document.documentElement.dataset.view = view

// The look chosen in Settings (accent colour, glass or dark) applies to every Watson window.
const applyLook = (st: { agentTalk?: { id: string; step: string } | null; agentCall?: { id: string; step: string } | null; accent?: string; appearance?: string; faceShell?: string; faceHat?: string; faceExtras?: string[]; delight?: boolean; faceStill?: boolean } | null) => {
  if (!st) return
  setBuddyStill(!!st.faceStill)
  setBusyAgents([st.agentTalk && ['sending', 'working'].includes(st.agentTalk.step) ? st.agentTalk.id : '', st.agentCall && ['connecting', 'live'].includes(st.agentCall.step) ? st.agentCall.id : ''].filter(Boolean))
  const de = document.documentElement
  if (st.accent) de.dataset.accent = st.accent
  if (st.appearance) de.dataset.appearance = st.appearance
  // Watson's face everywhere (pill, notch, dashboard): its head, hat and extras (components/Mascot.tsx draws them).
  if (st.faceShell) de.dataset.faceShell = st.faceShell
  if (st.faceHat) de.dataset.faceHat = st.faceHat
  if (st.faceExtras) de.dataset.faceExtras = st.faceExtras.join(' ')
  // A seasonal hat (Christmas week, New Year) when none is chosen and little surprises are on.
  const hat = (st.faceHat ?? 'none') as FaceHat
  const seasonal = st.delight !== false && !st.faceStill ? holidayHat(new Date(), hat) : null
  setFaceLook({ ...(st.faceShell ? { shell: st.faceShell as FaceShell } : {}), hat: seasonal ?? hat, ...(st.faceExtras ? { extras: st.faceExtras as FaceExtra[] } : {}) })
}
void window.watson?.getState?.().then(applyLook).catch(() => {})
window.watson?.onState?.(applyLook)

/** Each window loads only its own page's code (the pill starts faster; Settings' code stays out of it). */
async function page(): Promise<ReactElement> {
  switch (view) {
    case 'settings': {
      const { SettingsPage } = await import('./Settings')
      return <SettingsPage />
    }
    case 'home': {
      const { HomePage } = await import('./Home')
      return <HomePage />
    }
    case 'sheet': {
      const { SheetView } = await import('./Sheet')
      return <SheetView />
    }
    case 'companion': {
      const { CompanionView } = await import('./Companion')
      return <CompanionView />
    }
    case 'dropcatch': {
      const { DropCatch } = await import('./DropCatch')
      return <DropCatch />
    }
    case 'tray': {
      const { TrayPage } = await import('./Tray')
      return <TrayPage />
    }
    case 'partner': {
      const { PartnerBar } = await import('./PartnerBar')
      return <PartnerBar />
    }
    case 'computer': {
      // One AI's computer in its own window (its desk was clicked).
      const { ComputerWindow } = await import('./AgentRoom')
      return <ComputerWindow deskId={decodeURIComponent(hash.slice('computer='.length))} />
    }
    case 'webclip': {
      const { WebClipBar } = await import('./WebClipBar')
      return <WebClipBar />
    }
    case 'widget': {
      const { WidgetWindow } = await import('./WidgetWindow')
      return <WidgetWindow id={widgetId!} />
    }
    case 'buddies': {
      const { BuddiesPage } = await import('./BuddyPreview')
      return <BuddiesPage />
    }
    case 'workers': {
      const { WorkersPage } = await import('./WorkersPreview')
      return <WorkersPage />
    }
    case 'lights': {
      const { LightsPage } = await import('./light/LightPreview')
      // #lights=<mode> or #lights=<mode>:circle (the resting circle instead of the bar it is in use).
      const [only, shape] = (hash.split('=')[1] ?? '').split(':') as [import('@shared/light').LightMode | '', string | undefined]
      return <LightsPage only={only || undefined} circle={shape === 'circle'} notch={shape === 'notch'} />
    }
    default: {
      const { Overlay } = await import('./Overlay')
      return <Overlay />
    }
  }
}

// Reduce Motion: motion/react skips transform and layout movement (fades stay), like the CSS does.
void page().then((p) => createRoot(document.getElementById('root')!).render(<MotionConfig reducedMotion="user">{p}</MotionConfig>))
