// An app's logo on a card: its real icon from the Mac when Watson could read it (`icon`), else a small drawing of
// our own in the app's colours (a notepad, a checklist, a speech bubble), never anyone's artwork.
import type { AppMarkName } from '@shared/types'

export function AppMark({ app, icon, size = 28 }: { app: AppMarkName; icon?: string; size?: number }) {
  if (icon) return <img className="app-mark" src={icon} alt="" width={size} height={size} draggable={false} />
  return (
    <svg className="app-mark drawn" width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      {app === 'notes' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#fff" />
          <path d="M1 7.5A6.5 6.5 0 0 1 7.5 1h13A6.5 6.5 0 0 1 27 7.5V9H1z" fill="#f7c544" />
          <path d="M6 14h16M6 18h16M6 22h11" stroke="#c9c9cf" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {app === 'reminders' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#fff" />
          <circle cx="7.5" cy="8.5" r="2.2" fill="#0a84ff" />
          <circle cx="7.5" cy="14" r="2.2" fill="#ff3b30" />
          <circle cx="7.5" cy="19.5" r="2.2" fill="#ff9500" />
          <path d="M12 8.5h10M12 14h10M12 19.5h10" stroke="#c9c9cf" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {(app === 'messages' || app === 'whatsapp') && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill={app === 'whatsapp' ? '#25d366' : '#34c759'} />
          <path d="M14 7c-4.4 0-8 2.8-8 6.4 0 2 1.1 3.8 2.9 5l-.7 2.8 3.1-1.7c.9.2 1.8.3 2.7.3 4.4 0 8-2.8 8-6.4S18.4 7 14 7z" fill="#fff" />
        </>
      )}
      {app === 'calendar' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#fff" />
          <path d="M1 7.5A6.5 6.5 0 0 1 7.5 1h13A6.5 6.5 0 0 1 27 7.5V9H1z" fill="#ff3b30" />
          <text x="14" y="22" textAnchor="middle" fontSize="12" fontWeight="600" fill="#1d1d1f" fontFamily="-apple-system, system-ui, sans-serif">{new Date().getDate()}</text>
        </>
      )}
      {app === 'contacts' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#d9a066" />
          <circle cx="14" cy="11.5" r="4" fill="#fff" />
          <path d="M7 22c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5z" fill="#fff" />
        </>
      )}
      {app === 'music' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#fa2d48" />
          <path d="M11.5 18.5V9l9-2v9.5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinejoin="round" />
          <circle cx="9.8" cy="18.8" r="2.2" fill="#fff" />
          <circle cx="18.8" cy="16.8" r="2.2" fill="#fff" />
        </>
      )}
      {app === 'shortcuts' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#5e5ce6" />
          <rect x="7" y="7" width="10" height="10" rx="3" fill="#ff6482" transform="rotate(-8 12 12)" />
          <rect x="11" y="11" width="10" height="10" rx="3" fill="#64d2ff" fillOpacity="0.9" transform="rotate(8 16 16)" />
        </>
      )}
      {app === 'widgets' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#2c2c2e" />
          <rect x="6" y="6" width="7" height="7" rx="2" fill="#0a84ff" />
          <rect x="15" y="6" width="7" height="7" rx="2" fill="#30d158" />
          <rect x="6" y="15" width="16" height="7" rx="2" fill="#ff9f0a" />
        </>
      )}
      {app === 'mail' && (
        <>
          <rect x="1" y="1" width="26" height="26" rx="6.5" fill="#1e88ff" />
          <rect x="6" y="9" width="16" height="11" rx="1.6" fill="#fff" />
          <path d="M6.5 9.6 14 15l7.5-5.4" stroke="#1e88ff" strokeWidth="1.3" fill="none" />
        </>
      )}
    </svg>
  )
}
