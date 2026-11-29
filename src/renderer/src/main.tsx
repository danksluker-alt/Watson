import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { HomePage } from './Home'
import { Overlay } from './Overlay'
import { SettingsPage } from './Settings'
import { SheetView } from './Sheet'
import { TrayPage } from './Tray'
import { WebClipBar } from './WebClipBar'
import { WidgetWindow } from './WidgetWindow'
import './styles.css'

const hash = location.hash.replace('#', '')
const widgetId = hash.startsWith('widget=') ? hash.slice('widget='.length) : null
const view = hash === 'settings' ? 'settings' : hash === 'home' ? 'home' : hash === 'sheet' ? 'sheet' : hash.startsWith('tray') ? 'tray' : hash === 'webclip' ? 'webclip' : widgetId ? 'widget' : 'overlay'
document.documentElement.dataset.view = view
const page = view === 'settings' ? <SettingsPage /> : view === 'home' ? <HomePage /> : view === 'sheet' ? <SheetView /> : view === 'tray' ? <TrayPage /> : view === 'webclip' ? <WebClipBar /> : widgetId ? <WidgetWindow id={widgetId} /> : <Overlay />
// Reduce Motion: motion/react skips transform and layout movement (fades stay), like the CSS does.
createRoot(document.getElementById('root')!).render(<MotionConfig reducedMotion="user">{page}</MotionConfig>)
