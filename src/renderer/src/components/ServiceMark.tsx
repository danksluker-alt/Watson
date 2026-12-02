// A connected app's mark: the real logo for the ones we know (simple-icons, CC0), the site's own icon for any other
// web address (cached by the main process), else its first letter on a quiet tile.
import { useEffect, useState } from 'react'
import { siApple, siAsana, siAtlassian, siFigma, siGithub, siGmail, siGooglecalendar, siGoogledrive, siHuggingface, siLinear, siNotion, siSentry, type SimpleIcon } from 'simple-icons'

type Mark = { icon: SimpleIcon; bg: string; fg: string }

const MARKS: Record<string, Mark> = {
  notion: { icon: siNotion, bg: '#FFFFFF', fg: '#000000' },
  linear: { icon: siLinear, bg: '#5E6AD2', fg: '#FFFFFF' },
  github: { icon: siGithub, bg: '#FFFFFF', fg: '#181717' },
  gmail: { icon: siGmail, bg: '#FFFFFF', fg: '#EA4335' },
  google_calendar: { icon: siGooglecalendar, bg: '#FFFFFF', fg: '#4285F4' },
  google_drive: { icon: siGoogledrive, bg: '#FFFFFF', fg: '#1FA463' },
  asana: { icon: siAsana, bg: '#FFFFFF', fg: '#F06A6A' },
  atlassian: { icon: siAtlassian, bg: '#0052CC', fg: '#FFFFFF' },
  sentry: { icon: siSentry, bg: '#362D59', fg: '#FFFFFF' },
  figma: { icon: siFigma, bg: '#1E1E1E', fg: '#F24E1E' },
  huggingface: { icon: siHuggingface, bg: '#FFD21E', fg: '#1A1A1A' },
  files: { icon: siApple, bg: '#2C2C2E', fg: '#FFFFFF' },
}

/** Names, sites and ids that mean the same app ("Google Calendar", "calendar.google.com", "google_calendar"). */
export function markKey(name: string, site?: string): string {
  const k = `${name} ${site ?? ''}`.toLowerCase()
  if (/gmail|mail\.google/.test(k)) return 'gmail'
  if (/google ?calendar|calendar\.google|google_calendar/.test(k)) return 'google_calendar'
  if (/drive|docs\.google|google_drive/.test(k)) return 'google_drive'
  if (/jira|confluence|atlassian/.test(k)) return 'atlassian'
  if (/hugging/.test(k)) return 'huggingface'
  for (const id of ['notion', 'linear', 'github', 'asana', 'sentry', 'figma', 'slack']) if (k.includes(id)) return id
  if (/folder|files|filesystem/.test(k)) return 'files'
  return ''
}

const icons = new Map<string, string | null>()
function useSiteIcon(url: string | undefined) {
  const [src, setSrc] = useState(() => (url ? (icons.get(url) ?? null) : null))
  useEffect(() => {
    if (!url || icons.has(url)) return
    let on = true
    void window.watson
      .siteIcon(url)
      .catch(() => null)
      .then((v) => {
        icons.set(url, v)
        if (on) setSrc(v)
      })
    return () => {
      on = false
    }
  }, [url])
  return src
}

export function ServiceMark({ name, site, size = 22 }: { name: string; site?: string; size?: number }) {
  const key = markKey(name, site)
  const mark = MARKS[key]
  const icon = useSiteIcon(mark || !site ? undefined : `https://${site}/`)
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.28) }
  if (mark)
    return (
      <span className="svc-mark logo" data-svc={key} style={{ ...style, background: mark.bg }} role="img" aria-label={name}>
        <svg viewBox="0 0 24 24" width="60%" height="60%" aria-hidden>
          <path d={mark.icon.path} fill={mark.fg} />
        </svg>
      </span>
    )
  if (icon)
    return (
      <span className="svc-mark site" style={style} role="img" aria-label={name}>
        <img src={icon} alt="" />
      </span>
    )
  return (
    <span className="svc-mark letter" style={{ ...style, fontSize: Math.round(size * 0.46) }} role="img" aria-label={name}>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}
