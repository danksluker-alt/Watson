import { createRoot } from 'react-dom/client'
import { HomePage } from './Home'
import { Overlay } from './Overlay'
import { SettingsPage } from './Settings'
import { TrayPage } from './Tray'
import { WidgetWindow } from './WidgetWindow'
import './styles.css'

const hash = location.hash.replace('#', '')
const widgetId = hash.startsWith('widget=') ? hash.slice('widget='.length) : null
const view = hash === 'settings' ? 'settings' : hash === 'home' ? 'home' : hash.startsWith('tray') ? 'tray' : widgetId ? 'widget' : 'overlay'
document.documentElement.dataset.view = view
createRoot(document.getElementById('root')!).render(view === 'settings' ? <SettingsPage /> : view === 'tray' ? <TrayPage /> : view === 'home' ? <HomePage /> : widgetId ? <WidgetWindow id={widgetId} /> : <Overlay />)
