// A calendar source's logo: Apple Calendar and Outlook use their real app icons read from this Mac (`appIcon`);
// Google Calendar and iCloud use their real logos (simple-icons, CC0). Without the app (or in tests) a small drawing
// of our own stands in: a page-a-day calendar, or a blue "O" tile.
import { useEffect, useState } from 'react'
import { siGooglecalendar, siIcloud } from 'simple-icons'
import type { AppMarkName } from '@shared/types'

export type CalSource = 'apple' | 'google' | 'outlook' | 'icloud' | 'other'

const icons = new Map<AppMarkName, Promise<string | undefined>>()
function useAppIcon(name: AppMarkName | null): string | undefined {
  const [url, setUrl] = useState<string | undefined>()
  useEffect(() => {
    if (!name) return
    if (!icons.has(name)) icons.set(name, window.watson.appIcon(name).catch(() => undefined))
    let live = true
    void icons.get(name)!.then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [name])
  return url
}

export function CalLogo({ src, size = 30 }: { src: CalSource; size?: number }) {
  const app: AppMarkName | null = src === 'apple' ? 'calendar' : src === 'outlook' ? 'outlook' : null
  const icon = useAppIcon(app)
  if (icon) return <img className="cal-logo app" src={icon} alt="" width={size} height={size} draggable={false} />
  const brand = src === 'google' ? siGooglecalendar : src === 'icloud' ? siIcloud : null
  if (brand)
    return (
      <span className="cal-logo tile" style={{ width: size, height: size }} aria-hidden>
        <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6}>
          <path d={brand.path} fill={`#${src === 'icloud' ? '3693F3' : brand.hex}`} />
        </svg>
      </span>
    )
  const day = new Date()
  return (
    <svg className="cal-logo drawn" width={size} height={size} viewBox="0 0 30 30" aria-hidden>
      {src === 'outlook' ? (
        <>
          <rect x="1" y="1" width="28" height="28" rx="7" fill="#0f6cbd" />
          <rect x="13" y="9" width="12" height="12" rx="1.5" fill="#50a0ef" />
          <path d="M13.5 10l5.5 4.5 5.5-4.5" stroke="#fff" strokeWidth="1.2" fill="none" />
          <rect x="5" y="7" width="12" height="16" rx="2" fill="#0a4f96" />
          <ellipse cx="11" cy="15" rx="3.2" ry="4" stroke="#fff" strokeWidth="1.8" fill="none" />
        </>
      ) : src === 'apple' ? (
        <>
          <rect x="1" y="1" width="28" height="28" rx="7" fill="#fff" />
          <text x="15" y="10.5" textAnchor="middle" fontSize="6" fontWeight="600" fill="#ff3b30" fontFamily="-apple-system, system-ui, sans-serif">
            {day.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}
          </text>
          <text x="15" y="24" textAnchor="middle" fontSize="13" fontWeight="300" fill="#1c1c1e" fontFamily="-apple-system, system-ui, sans-serif">
            {day.getDate()}
          </text>
        </>
      ) : (
        <>
          <rect x="1" y="1" width="28" height="28" rx="7" fill="#48484e" />
          <rect x="8" y="9" width="14" height="13" rx="2" stroke="#fff" strokeWidth="1.6" fill="none" />
          <path d="M8 13h14M12 7.5v3M18 7.5v3" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
    </svg>
  )
}
