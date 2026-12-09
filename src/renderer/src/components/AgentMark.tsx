// An AI's mark, like its app icon: the real logo where there is one (simple-icons, CC0), the icon the
// AI's own website serves for the rest (cached by the main process), else its first letter.
import { useEffect, useState, type ReactNode } from 'react'
import { siClaude, siDeepseek, siGooglechat, siGooglegemini, siMeta, siMetaai, siMistralai, siPerplexity, type SimpleIcon } from 'simple-icons'

// Marks simple-icons no longer ships (removed at the owners' request): the logo's own outline, drawn on a 24 box.
const OPENAI: SimpleIcon = {
  title: 'OpenAI',
  slug: 'openai',
  hex: '000000',
  source: 'https://openai.com/brand',
  svg: '',
  path: 'M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z',
  guidelines: undefined,
  license: undefined,
} as unknown as SimpleIcon

/** Grok's mark (a ring cut by a slash), for when grok.com's own icon can't be fetched (offline, tests). */
const GROK: SimpleIcon = {
  title: 'Grok',
  slug: 'grok',
  hex: '000000',
  source: 'https://x.ai',
  svg: '',
  path: 'M9.27 15.29l7.98-5.9c.39-.29.95-.18 1.14.27.98 2.37.54 5.22-1.41 7.17-1.95 1.95-4.67 2.38-7.15 1.4l-2.71 1.26c3.89 2.66 8.61 2 11.56-.96 2.34-2.34 3.06-5.53 2.38-8.41l.01.01c-.98-4.22.24-5.91 2.74-9.35L24 0l-3.29 3.29v-.01L9.27 15.29M7.63 16.71c-2.78-2.66-2.3-6.78.07-9.15 1.75-1.75 4.62-2.47 7.12-1.42l2.69-1.24c-.48-.35-1.1-.73-1.82-.99-3.21-1.32-7.05-.66-9.66 1.94-2.51 2.51-3.3 6.37-1.94 9.66 1.01 2.46-.65 4.2-2.32 5.96-.6.62-1.19 1.25-1.67 1.91l7.53-6.73',
} as unknown as SimpleIcon


type Mark = { icon: SimpleIcon; bg: string; fg: string; gradient?: [string, string, string]; scale?: number; /** A drawn mark instead of the icon's one path. */ draw?: ReactNode }

/** Grok Bot's app icon: a glossy white ball rising from the lower left, two slanted eyes (24 box, full bleed). */
const GROKBOT_DRAW = (
  <>
    <defs>
      <radialGradient id="am-grokbot-ball" cx="14.8" cy="12.4" r="15" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="0.55" stopColor="#E4E4E4" />
        <stop offset="1" stopColor="#A9A9A9" />
      </radialGradient>
    </defs>
    <circle cx="15.8" cy="26.4" r="22" fill="url(#am-grokbot-ball)" />
    <path d="M9.6 12.6 12.5 16.4M16.4 9.1 19 13.4" stroke="#0E0E0E" strokeWidth="2.9" strokeLinecap="round" />
  </>
)

/** Claude Duet's app icon: an orange blob with a looped black scribble running through it (24 box). */
const DUET_DRAW = (
  <>
    <path d="M11.6 4.3c3.6-.2 6.6 1.3 8 4.2 1.2 2.4 1.1 5-.5 7.3-1.7 2.4-4.6 4.4-7.6 4.2-2.9-.2-5.5-2.2-6.6-4.9C3.9 12.9 3.9 9.6 5.4 7.3c1.4-2 3.6-2.9 6.2-3Z" fill="#DB7859" />
    <path d="M2.7 14.3c1.7.6 3.6.3 4.9-.9-.7-1-.7-2.8 0-3.9.6-.9 1.6-1 2-.4.5 1-.3 3.2-1.5 4.2 1.6 1.3 3.9 1.6 5.3.8-.8-1-.7-3.2 0-4.4.6-1 1.8-1.1 2.2-.3.5 1.2-.4 3.2-1.6 4.4 1.7.7 4 .7 5.4-.4l2-1.7" fill="none" stroke="#151513" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
  </>
)

/** Dots, ChatGPT's agent: three glowing dots in a gentle arc on black (never ChatGPT's own knot, so the two read apart). */
const DOTS_DRAW = (
  <>
    <defs>
      <radialGradient id="am-dots-glow" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#FFFFFF" />
        <stop offset="0.6" stopColor="#7CF2C9" />
        <stop offset="1" stopColor="#10A37F" />
      </radialGradient>
    </defs>
    <circle cx="6.2" cy="14.2" r="2.6" fill="url(#am-dots-glow)" />
    <circle cx="12" cy="10.4" r="3" fill="url(#am-dots-glow)" />
    <circle cx="17.8" cy="14.2" r="2.6" fill="url(#am-dots-glow)" />
  </>
)

/** Muse's app icon (the owner's picture): a thick blue scribble "M" on white, darker at the start, brighter at the tail. */
const MUSE_DRAW = (
  <>
    <defs>
      <linearGradient id="am-muse-ink" x1="3" y1="5" x2="21" y2="19" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#0A4FE6" />
        <stop offset="1" stopColor="#1E8BFF" />
      </linearGradient>
    </defs>
    <path d="M3.9 11.2C5.3 8.6 6.5 6.4 7.4 6.6 8.6 6.9 7.6 16.2 8.4 17.2 9.3 18.3 11.4 7.6 12.9 7.6 14.4 7.6 12.9 16.9 14.4 17.5 15.6 18 18.1 14 20.2 12.6" fill="none" stroke="url(#am-muse-ink)" strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round" />
  </>
)

const MARKS: Record<string, Mark> = {
  muse: { icon: siClaude, bg: '#FFFFFF', fg: '#1E6BF5', scale: 1, draw: MUSE_DRAW },
  claude: { icon: siClaude, bg: '#D97757', fg: '#FFFFFF' },
  grokbot: { icon: siClaude, bg: '#141414', fg: '#FFFFFF', scale: 1, draw: GROKBOT_DRAW },
  duet: { icon: siClaude, bg: '#F9F8F6', fg: '#DB7859', scale: 0.9, draw: DUET_DRAW },
  dots: { icon: siClaude, bg: '#0D0D0D', fg: '#FFFFFF', scale: 1, draw: DOTS_DRAW },
  gemini: { icon: siGooglegemini, bg: '#FFFFFF', fg: '#8E75B2', gradient: ['#4796E3', '#9177C7', '#D96570'] },
  perplexity: { icon: siPerplexity, bg: '#0B1F21', fg: '#20B8CD' },
  deepseek: { icon: siDeepseek, bg: '#FFFFFF', fg: '#4D6BFE' },
  meta: { icon: siMeta, bg: '#FFFFFF', fg: '#0467DF' },
  metaai: { icon: siMetaai, bg: '#0E0E14', fg: '#9844FF', gradient: ['#0082FB', '#9844FF', '#E8559F'], scale: 0.62 },
  chatgpt: { icon: OPENAI, bg: '#FFFFFF', fg: '#0D0D0D', scale: 0.62 },
  openai: { icon: OPENAI, bg: '#FFFFFF', fg: '#0D0D0D', scale: 0.62 },
  le: { icon: siMistralai, bg: '#FFFFFF', fg: '#FA520F', scale: 0.62 },
  // Not an AI: Google Chat's logo for work chat messages on the pill.
  googlechat: { icon: siGooglechat, bg: '#FFFFFF', fg: '#00AC47', scale: 0.64 },
}

/** Drawn while the site's own icon isn't there (offline, tests). */
const FALLBACK: Record<string, Mark> = {
  grok: { icon: GROK, bg: '#0B0B0B', fg: '#FFFFFF', scale: 0.56 },
}

/** No public mark to bundle: the site's own icon (its apple-touch-icon) instead. */
const SITES: Record<string, string> = {
  grok: 'https://grok.com/',
  copilot: 'https://copilot.microsoft.com/',
}

const keyOf = (name: string) => {
  if (/^google chat\b/i.test(name.trim())) return 'googlechat'
  if (/^muse\b/i.test(name.trim())) return 'muse'
  if (/^meta ai\b/i.test(name.trim())) return 'metaai'
  if (/^claude[\s-]duet\b/i.test(name.trim())) return 'duet'
  if (/^grok[\s-]?bot\b/i.test(name.trim())) return 'grokbot'
  if (/^dots\b/i.test(name.trim())) return 'dots'
  const k = name.toLowerCase().split(/[\s(]/)[0]
  return k === 'microsoft' ? 'copilot' : k === 'mistral' ? 'le' : k
}

const icons = new Map<string, string | null>()
const waiting = new Map<string, Promise<string | null>>()
function useSiteIcon(url: string | undefined) {
  const [src, setSrc] = useState(() => (url ? icons.get(url) ?? null : null))
  useEffect(() => {
    if (!url || icons.has(url)) return
    let on = true
    const p = waiting.get(url) ?? window.watson.siteIcon(url).catch(() => null)
    waiting.set(url, p)
    void p.then((v) => {
      if (v) icons.set(url, v)
      waiting.delete(url)
      if (on) setSrc(v)
    })
    return () => {
      on = false
    }
  }, [url])
  return src
}

/**
 * An agent's logo with an unread badge (a blue dot, or the count past one), as on the notch's "new message" note. The
 * badge pops and one ring ripples out when it arrives; after that nothing moves (no endless animation at rest).
 */
export function UnreadMark({ name, count, size = 16 }: { name: string; count: number; size?: number }) {
  return (
    <span className="unread-mark" key={`${name}-${count}`}>
      <AgentMark name={name} size={size} />
      <i className={`unread-badge${count > 1 ? ' count' : ''}`} aria-hidden>
        {count > 1 ? (count > 9 ? '9+' : count) : null}
      </i>
    </span>
  )
}

export function AgentMark({ name, small, size }: { name: string; small?: boolean; size?: number }) {
  // A notification's place ("src:<id>|<label>"): the app's or website's own icon.
  if (name.startsWith('src:')) return <SourceMark id={name.slice(4).split('|')[0]} label={name.split('|')[1] ?? ''} small={small} size={size} />
  return <AiMark name={name} small={small} size={size} />
}

const sourceIcons = new Map<string, Promise<string | null>>()
/** An app's or a website's icon (from the main process, cached), else its first letter on a quiet tile. */
export function SourceMark({ id, label, small, size }: { id: string; label: string; small?: boolean; size?: number }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!sourceIcons.has(id)) sourceIcons.set(id, window.watson.alertIcon(id).catch(() => null))
    let on = true
    void sourceIcons.get(id)!.then((v) => {
      if (!v) sourceIcons.delete(id) // a miss is asked again next time
      if (on) setSrc(v)
    })
    return () => {
      on = false
    }
  }, [id])
  const cls = small ? 'agent-mark small' : 'agent-mark'
  const style = size ? { width: size, height: size, borderRadius: size * 0.3, fontSize: Math.round(size * 0.48) } : undefined
  if (src) return <img className={`${cls} source-icon`} src={src} alt="" style={style} aria-label={label} draggable={false} />
  return (
    <span className={`${cls} letter`} style={style} aria-label={label} role="img">
      {(label.trim()[0] ?? '•').toUpperCase()}
    </span>
  )
}

function AiMark({ name, small, size }: { name: string; small?: boolean; size?: number }) {
  const key = keyOf(name)
  const site = useSiteIcon(MARKS[key] ? undefined : SITES[key])
  const mark = MARKS[key] ?? (site ? undefined : FALLBACK[key])
  const cls = small ? 'agent-mark small' : 'agent-mark'
  const style = size ? { width: size, height: size, borderRadius: size * 0.3 } : undefined
  if (mark) {
    const id = `am-${key}`
    return (
      <span className={`${cls} logo`} data-agent={key} style={{ ...style, background: mark.bg, ...(mark.draw ? { overflow: 'hidden' } : {}) }} aria-label={name} role="img">
        <svg viewBox="0 0 24 24" width={`${(mark.scale ?? 0.58) * 100}%`} height={`${(mark.scale ?? 0.58) * 100}%`} aria-hidden>
          {mark.gradient && (
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor={mark.gradient[0]} />
                <stop offset="0.5" stopColor={mark.gradient[1]} />
                <stop offset="1" stopColor={mark.gradient[2]} />
              </linearGradient>
            </defs>
          )}
          {mark.draw ?? <path d={mark.icon.path} fill={mark.gradient ? `url(#${id})` : mark.fg} />}
        </svg>
      </span>
    )
  }
  if (site) {
    return (
      <span className={`${cls} logo site`} data-agent={key} style={style} aria-label={name} role="img">
        <img src={site} alt="" draggable={false} />
      </span>
    )
  }
  return (
    <span className={cls} data-agent={key} style={style}>
      {name.slice(0, 1)}
    </span>
  )
}
