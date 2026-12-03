// An AI's mark, like its app icon: the real logo where there is one (simple-icons, CC0), the icon the
// AI's own website serves for the rest (cached by the main process), else its first letter.
import { useEffect, useState } from 'react'
import { siClaude, siDeepseek, siGooglechat, siGooglegemini, siMeta, siMistralai, siPerplexity, type SimpleIcon } from 'simple-icons'

type Mark = { icon: SimpleIcon; bg: string; fg: string; gradient?: [string, string, string]; scale?: number }

const MARKS: Record<string, Mark> = {
  claude: { icon: siClaude, bg: '#D97757', fg: '#FFFFFF' },
  gemini: { icon: siGooglegemini, bg: '#FFFFFF', fg: '#8E75B2', gradient: ['#4796E3', '#9177C7', '#D96570'] },
  perplexity: { icon: siPerplexity, bg: '#0B1F21', fg: '#20B8CD' },
  deepseek: { icon: siDeepseek, bg: '#FFFFFF', fg: '#4D6BFE' },
  meta: { icon: siMeta, bg: '#FFFFFF', fg: '#0467DF' },
  le: { icon: siMistralai, bg: '#FFFFFF', fg: '#FA520F', scale: 0.62 },
  // Not an AI: Google Chat's logo for work chat messages on the pill.
  googlechat: { icon: siGooglechat, bg: '#FFFFFF', fg: '#00AC47', scale: 0.64 },
}

/** No public mark to bundle: the site's own icon (its apple-touch-icon) instead. */
const SITES: Record<string, string> = {
  chatgpt: 'https://chatgpt.com/',
  grok: 'https://grok.com/',
  copilot: 'https://copilot.microsoft.com/',
}

const keyOf = (name: string) => {
  if (/^google chat\b/i.test(name.trim())) return 'googlechat'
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
  const mark = MARKS[key]
  const site = useSiteIcon(mark ? undefined : SITES[key])
  const cls = small ? 'agent-mark small' : 'agent-mark'
  const style = size ? { width: size, height: size, borderRadius: size * 0.3 } : undefined
  if (mark) {
    const id = `am-${key}`
    return (
      <span className={`${cls} logo`} data-agent={key} style={{ ...style, background: mark.bg }} aria-label={name} role="img">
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
          <path d={mark.icon.path} fill={mark.gradient ? `url(#${id})` : mark.fg} />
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
