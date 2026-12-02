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
