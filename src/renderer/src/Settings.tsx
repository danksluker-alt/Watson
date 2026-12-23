// Settings, kept simple: a few plain groups, everything technical folded into Advanced.
import { CHARACTERS, type VoiceCharacter } from '@shared/voiceCharacters'
import { play } from './sounds'
import { SPOTIFY_CHANGED, SpotifyConnect, SpotifyOverride } from './widgets/SpotifyConnect'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { addAppAgent, agentName, ASSISTANT_BUNDLE_IDS, ASSISTANTS, assistantOf, chooseAssistant, isAiApp, modesOf, type InstalledApp } from '@shared/aiApps'
import type { AgentTarget, LocationInfo, NeuralStatus, PermissionStatus, SecretName, SecretStatus, Settings, VoiceInfo } from '@shared/types'
import { chosenPartners, DESK_OF, PARTNERS, type PartnerId } from '@shared/partner'
import { AgentsList } from './AgentsList'
import { LightPreview } from './light/LightPreview'
import { Calendar, Check, Checklist, Chevron, Globe, Grid, Hand, Key, Location, Lock, Mic, Monitor, Person, Sparkle, Speaker, Warning, Wave } from './components/Icons'
import { NEURAL_VOICES, neuralSpeaks } from '@shared/neuralVoices'
import { Orb } from './components/Orb'
import { FreeAnswersRow, FreeOrderRow } from './FreeSettings'
import { HOLD_KEYS } from '@shared/holdToTalk'
import { AboutGroup, ConnectGroup, ToolServersGroup } from './ConnectSettings'
import { WordbookEditor } from './WordbookSettings'
import { Collapse } from './components/Collapse'

/** Languages Watson can listen in (macOS's own recognizers). */
const SPEECH_LOCALES = ['en-US', 'en-GB', 'en-AU', 'pt-BR', 'pt-PT', 'es-MX', 'es-ES', 'fr-FR', 'de-DE', 'it-IT', 'ja-JP', 'ko-KR', 'zh-CN', 'zh-TW', 'nl-NL', 'ru-RU', 'hi-IN', 'ar-SA']
/** "pt-BR" → "Portuguese (Brazil)", in English. */
const localeName = (l: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(l) ?? l
  } catch {
    return l
  }
}
import { LookPreview } from './LookPreview'

function AddWebsite({ onAdd }: { onAdd: (name: string, url: string) => void }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const ok = name.trim() && /^https?:\/\/\S+\.\S+/.test(url.trim())
  return (
    <form
      className="secret"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ok) return
        onAdd(name.trim(), url.trim())
        setName('')
        setUrl('')
      }}
    >
      <input className="text narrow-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
      <input className="text url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
      <button className="btn small primary" disabled={!ok}>
        Add
      </button>
    </form>
  )
}

const host = (u?: string) => {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, '') : ''
  } catch {
    return u ?? ''
  }
}


type Tone = 'blue' | 'red' | 'pink' | 'purple' | 'orange' | 'green' | 'gray'

/**
 * Every segmented control under `root` gets a selection that slides to the picked button instead of jumping: its
 * spot is measured whenever a button's class changes (any control, including ones in other files' groups).
 */
function useSlidingThumbs(root: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const place = () => {
      for (const seg of el.querySelectorAll<HTMLElement>('.segmented.light')) {
        const on = seg.querySelector<HTMLElement>(':scope > button.on')
        if (!on || !on.offsetWidth) {
          seg.removeAttribute('data-thumb')
          continue
        }
        const x = `${on.offsetLeft}px`
        const w = `${on.offsetWidth}px`
        if (seg.style.getPropertyValue('--seg-x') === x && seg.style.getPropertyValue('--seg-w') === w) continue
        const first = !seg.hasAttribute('data-thumb')
        seg.style.setProperty('--seg-x', x)
        seg.style.setProperty('--seg-w', w)
        // Placed at once the first time, slides after that.
        seg.setAttribute('data-thumb', first ? 'still' : 'moving')
      }
    }
    place()
    const mo = new MutationObserver(place)
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => {
      mo.disconnect()
      ro.disconnect()
    }
  }, [root])
}

/** Which groups you folded away (remembered on this Mac only, per viewer). */
function useFolded(title?: string): [boolean, () => void] {
  const key = 'watson.settings.folded'
  const read = (): string[] => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '[]') as string[]
    } catch {
      return []
    }
  }
  const [folded, setFolded] = useState(() => Boolean(title && read().includes(title)))
  const toggle = () => {
    if (!title) return
    const next = !folded
    setFolded(next)
    try {
      const list = read().filter((t) => t !== title)
      localStorage.setItem(key, JSON.stringify(next ? [...list, title] : list))
    } catch {
      /* storage off: it just isn't remembered */
    }
  }
  return [folded, toggle]
}

/** A titled box of settings. Its title folds it away and opens it again (it grows and shrinks, nothing pops). */
function Group({ title, icon, tone = 'gray', children }: { title?: string; icon?: ReactNode; tone?: Tone; children: ReactNode }) {
  const [folded, toggle] = useFolded(title)
  return (
    <section className={folded ? 'group folded' : 'group'}>
      {title && (
        <h2
          className="group-toggle"
          role="button"
          tabIndex={0}
          aria-expanded={!folded}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              toggle()
            }
          }}
        >
          {icon && <span className={`group-icon ${tone}`}>{icon}</span>}
          {title}
          <Chevron size={10} className="group-chevron" open={!folded} />
        </h2>
      )}
      <Collapse open={!folded}>
        <div className="group-box">{children}</div>
      </Collapse>
    </section>
  )
}

/** A setting: its name on the left, the control on the right. Any explanation is a tooltip, not text. */
/** Settings → Music: Connect Spotify (hidden when this copy of Watson has no Spotify app). */
function SpotifyRow() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const load = () => void window.watson.spotifyStatus().then((st) => setReady(st.ready))
    load()
    window.addEventListener(SPOTIFY_CHANGED, load)
    return () => window.removeEventListener(SPOTIFY_CHANGED, load)
  }, [])
  if (!ready) return null
  return (
    <Row label="Spotify connection" hint="Plays exactly the song, album or episode you ask for (Spotify Premium). Without it, Watson uses the Spotify app.">
      <SpotifyConnect />
    </Row>
  )
}

/** The AIs your agents list already covers (their desks): not listed again under Other AI apps. */
const COVERED = new Set(Object.values(DESK_OF).concat('claude-duet'))

function Row({ label, hint, icon, children }: { label: string; hint?: ReactNode; icon?: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      {icon && <span className="row-lead">{icon}</span>}
      {label ? (
        <div className="row-label" title={typeof hint === 'string' ? hint : undefined}>
          <span>{label}</span>
        </div>
      ) : null}
      {/* A row without a label (a follow-on control) gets the whole width. */}
      <div className={label ? 'row-control' : 'row-control wide'}>{children}</div>
    </div>
  )
}

/** Delete all history: a second click within a few seconds confirms (no native dialog, nothing at one click). */
/** Your vault: each number masked, Show for a few seconds (only here, on your screen), Remove with a second click. */
function VaultList() {
  const [items, setItems] = useState<{ key: string; label: string; masked: string; source: string }[] | null>(null)
  const [shown, setShown] = useState<{ key: string; value: string } | null>(null)
  const [sure, setSure] = useState<string | null>(null)
  useEffect(() => {
    const load = () => void window.watson.vault.list().then(setItems).catch(() => setItems([]))
    load()
    return window.watson.vault.onChanged(load)
  }, [])
  useEffect(() => {
    if (!shown) return
    const t = setTimeout(() => setShown(null), 6000)
    return () => clearTimeout(t)
  }, [shown])
  if (!items) return null
  if (!items.length)
    return (
      <div className="row vault-empty" title="Put your passport, Social Security card or tax forms on the shelf and Watson offers to read them.">
        <div className="row-label">
          <span>Nothing kept yet</span>
        </div>
      </div>
    )
  return (
    <ul className="vault-list">
      {items.map((i) => (
        <li key={i.key} className="vault-row">
          <span className="vault-label">
            <b>{i.label}</b>
            <span className="muted small">from {i.source}</span>
          </span>
          <code className="vault-value">{shown?.key === i.key ? shown.value : i.masked}</code>
          <button className="link subtle" onClick={async () => (shown?.key === i.key ? setShown(null) : setShown({ key: i.key, value: (await window.watson.vault.reveal(i.key)) ?? '' }))}>
            {shown?.key === i.key ? 'Hide' : 'Show'}
          </button>
          <button
            className={sure === i.key ? 'link danger' : 'link subtle'}
            onClick={() => {
              if (sure !== i.key) return setSure(i.key)
              setSure(null)
              window.watson.vault.remove(i.key)
            }}
            onBlur={() => setSure(null)}
          >
            {sure === i.key ? 'Remove it?' : 'Remove'}
          </button>
        </li>
      ))}
    </ul>
  )
}

function ClearHistoryButton() {
  const [armed, setArmed] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  if (done) return <span className="saved"><Check size={12} /> Deleted</span>
  return (
    <button
      className={armed ? 'btn small danger' : 'btn small'}
      onClick={() => {
        if (!armed) return setArmed(true)
        window.watson.clearHistory()
        setArmed(false)
        setDone(true)
      }}
    >
      {armed ? 'Click again to delete all' : 'Delete all history…'}
    </button>
  )
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button role="switch" aria-checked={on} className={on ? 'toggle on' : 'toggle'} onClick={() => onChange(!on)} />
}

function SecretField({ name, saved, placeholder, onSaved }: { name: SecretName; saved: boolean; placeholder: string; onSaved: (s: SecretStatus) => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(!saved)
  useEffect(() => setEditing(!saved), [saved])
  if (!editing) {
    return (
      <span className="saved">
        <Check size={12} /> Saved in Keychain
        <button className="link" onClick={() => setEditing(true)}>
          Change
        </button>
      </span>
    )
  }
  return (
    <form
      className="secret"
      onSubmit={async (e) => {
        e.preventDefault()
        setError('')
        try {
          onSaved(await window.watson.setSecret(name, value))
          setValue('')
        } catch (err) {
          // Electron wraps errors from the main process; keep only the readable part.
          setError(String(err instanceof Error ? err.message : err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
        }
      }}
    >
      <input type="password" value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} autoComplete="off" spellCheck={false} />
      <button className="btn small primary" disabled={!value.trim()}>
        Save
      </button>
      {saved && (
        <button type="button" className="link" onClick={() => setEditing(false)}>
          Cancel
        </button>
      )}
      {error && (
        <span className="perm" role="alert">
          <Warning size={12} /> {error}
        </span>
      )}
    </form>
  )
}

const PERSONALITIES: [Settings['personality'], string][] = [
  ['butler', 'Butler'],
  ['friendly', 'Friendly'],
  ['direct', 'Direct'],
  ['custom', 'Custom'],
]

const ADDRESSES: [Settings['address'], string][] = [
  ['sir', 'Sir'],
  ['maam', 'Ma’am'],
  ['name', 'Name'],
  ['none', 'None'],
]

type Pane = Parameters<Window['watson']['openPrivacyPane']>[0]

const PERMS: { key: keyof PermissionStatus; label: string; pane: Pane; icon: ReactNode }[] = [
  { key: 'microphone', label: 'Microphone', pane: 'Microphone', icon: <Mic size={14} /> },
  { key: 'speech', label: 'Speech Recognition', pane: 'SpeechRecognition', icon: <Wave size={14} /> },
  { key: 'accessibility', label: 'Accessibility', pane: 'Accessibility', icon: <Hand size={14} /> },
  { key: 'calendar', label: 'Calendars', pane: 'Calendars', icon: <Calendar size={14} /> },
  { key: 'reminders', label: 'Reminders', pane: 'Reminders', icon: <Checklist size={14} /> },
  { key: 'screenRecording', label: 'Screen Recording', pane: 'ScreenCapture', icon: <Monitor size={14} /> },
  { key: 'location', label: 'Location', pane: 'LocationServices', icon: <Location size={13} /> },
]

const allowed = (v: string | boolean | undefined) => v === true || v === 'granted'

function PermissionRow({ label, state, pane, icon }: { label: string; state: string | boolean | undefined; pane: Pane; icon: ReactNode }) {
  const ok = allowed(state)
  return (
    <Row label={label} icon={icon}>
      {ok ? (
        <span className="perm ok">
          <Check size={12} /> Allowed
        </span>
      ) : (
        <button className="btn small" onClick={() => window.watson.openPrivacyPane(pane)}>
          Allow
        </button>
      )}
    </Row>
  )
}

export function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null)
  const [secrets, setSecrets] = useState<SecretStatus | null>(null)
  const [plan, setPlan] = useState<{ installed: boolean; signedIn: boolean } | null>(null)
  // Claude Code's state, read when the plan is chosen and whenever Settings comes back into focus (after signing in).
  useEffect(() => {
    if (s?.modelSource !== 'plan' || plan) return
    void window.watson.planStatus().then(setPlan)
  }, [s?.modelSource, plan])
  useEffect(() => {
    const again = () => setPlan(null)
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [])
  const [duetInstalled, setDuetInstalled] = useState(false)
  useEffect(() => void window.watson.getState().then((u) => setDuetInstalled(Boolean(u.duetInstalled))), [])
  const [voices, setVoices] = useState<VoiceInfo[]>([])
  const [installed, setInstalled] = useState<InstalledApp[]>([])
  const [perm, setPerm] = useState<PermissionStatus | null>(null)
  const [assistantApps, setAssistantApps] = useState<string[] | null>(null)
  const [where, setWhere] = useState<LocationInfo | null>(null)
  const [allLights, setAllLights] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useSlidingThumbs(root)
  const [advanced, setAdvanced] = useState(false)

  useEffect(() => {
    void window.watson.getSettings().then(setS)
    void window.watson.secretStatus().then(setSecrets)
    void window.watson.voices().then(setVoices)
    void window.watson.installedApps().then(setInstalled)
    void window.watson.installedAssistants().then(setAssistantApps)
    void window.watson.location().then(setWhere)
    const poll = () => void window.watson.permissions().then(setPerm)
    poll()
    const t = setInterval(poll, 3000)
    // Voices downloaded in System Settings show up when you come back.
    const refresh = () => {
      void window.watson.voices().then(setVoices)
      // Watson may have changed some by voice ("call me Dan").
      void window.watson.getSettings().then(setS)
    }
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(t)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const save = async (patch: Partial<Settings>) => setS(await window.watson.setSettings(patch))
  // A new voice is heard right away.
  const saveVoice = async (patch: Partial<Settings>) => {
    await save(patch)
    window.watson.testVoice()
  }

  const lang = s?.speechLocale.slice(0, 2) ?? 'en'
  const voiceOptions = useMemo(() => {
    // Most human-sounding first; novelty and robotic voices are left out.
    const rank = { siri: 0, premium: 1, enhanced: 2, default: 3 } as const
    const novelty = /speech\.synthesis\.voice|eloquence/
    const g = s?.voiceGender ?? 'any'
    return voices
      .filter((v) => v.language.startsWith(lang) && !novelty.test(v.id) && (g === 'any' || v.gender === g || !v.gender))
      .sort((a, b) => rank[a.quality as keyof typeof rank] - rank[b.quality as keyof typeof rank] || a.name.localeCompare(b.name))
  }, [voices, lang, s?.voiceGender])
  const naturalMale = voices.some((v) => v.language.startsWith(lang) && v.gender === 'male' && ['siri', 'premium', 'enhanced'].includes(v.quality))

  const [neural, setNeural] = useState<NeuralStatus | null>(null)
  useEffect(() => {
    void window.watson.neuralStatus().then(setNeural)
    return window.watson.onNeuralStatus(setNeural)
  }, [])

  if (!s || !secrets) return <div className="settings" ref={root} />

  // One voice picker: Watson's natural voices (English) first, then the Mac's voices.
  const natural = s.voiceEngine === 'neural' && neuralSpeaks(s.speechLocale) && neural?.state !== 'off'
  const naturalOptions = NEURAL_VOICES.filter((v) => s.voiceGender === 'any' || v.gender === s.voiceGender)
  const pickedVoice = natural ? `n:${naturalOptions.some((v) => v.id === s.neuralVoice) ? s.neuralVoice : ''}` : `a:${voiceOptions.some((v) => v.id === s.voiceId) ? s.voiceId : ''}`
  const pickVoice = (value: string) => {
    const [kind, id] = [value.slice(0, 1), value.slice(2)]
    // A voice picked by name is exactly what's heard: the characters other than Watson bring their own voice, so picking
    // one here goes back to Watson (the character that speaks in your chosen voice).
    const own = (s.voiceCharacter ?? 'watson') === 'watson' ? {} : { voiceCharacter: 'watson' as const }
    void saveVoice(kind === 'n' ? { voiceEngine: 'neural', neuralVoice: id, ...own } : { voiceEngine: 'apple', voiceId: id, ...own })
  }
  const voiceHint =
    natural && neural?.state === 'downloading'
      ? `Getting Watson’s natural voice… ${neural.progress ?? 0}%`
      : natural && neural?.state === 'error'
        ? (neural.error ?? 'Couldn’t get Watson’s natural voice.')
        : !natural && s.voiceGender === 'male' && !naturalMale
          ? 'Your Mac only has basic male voices.'
          : undefined

  // The known assistants each have a row already; this is for other AI apps (Codex, Cursor…).
  const assistantNames = new Set(ASSISTANTS.map((x) => x.name.toLowerCase()))
  const foundAi = installed.filter((a) => isAiApp(a) && !ASSISTANT_BUNDLE_IDS.includes(a.bundleId) && !assistantNames.has(agentName(a).toLowerCase()) && !s.agents.some((g) => g.bundleId === a.bundleId))
  // Turning an assistant on uses its Mac app if installed, else its website.
  const setEnabled = (id: string, on: boolean) => save({ agents: s.agents.map((a) => (a.id !== id ? a : on ? chooseAssistant(a, assistantApps) : { ...a, enabled: false })) })
  const hasApp = (a: AgentTarget) => Boolean(assistantApps && assistantOf(a)?.bundleIds.some((b) => assistantApps.includes(b)))
  const agentRows = [...s.agents.filter(hasApp), ...s.agents.filter((a) => !hasApp(a))]

  const missing = perm ? PERMS.filter((p) => !allowed(perm[p.key])) : []
  const keys = s.hotkey.replace('Alt', '⌥').replace('Shift', '⇧').replace('Command', '⌘').split('+')

  return (
    <div className="settings" ref={root}>
      <div className="drag" />
      <header className="settings-hero">
        <Orb phase="idle" size={48} />
        <div className="hero-text">
          <h1>Watson</h1>
          <p>
            {keys.map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </p>
        </div>
        <button className="btn small" onClick={() => window.watson.startSetup()}>
          Set up again
        </button>
      </header>

      {/* What matters first (the mission: the notch for your agents); everything else is in Advanced. */}
      <Group title="Your agents" icon={<Sparkle size={11} />} tone="purple">
        {/* The one list: the same agents (and order, and keys) as Today, the typing box and the AI agents page. */}
        <AgentsList list={chosenPartners(s)} />
        {/* Only your agents: Watson has no voice of his own (with no agents the live button is his live talk). */}
        {chosenPartners(s).length > 1 && (
        <Row label="Live button calls first" hint="The live talk button on the notch picks this agent first. During a call, tap another face to switch.">
          <select value={chosenPartners(s).includes(s.liveAgent as PartnerId) ? s.liveAgent : chosenPartners(s)[0]} onChange={(e) => save({ liveAgent: e.target.value })}>
            {chosenPartners(s).map((id) => (
              <option key={id} value={id}>
                {PARTNERS[id].name}
              </option>
            ))}
          </select>
        </Row>
        )}
        {duetInstalled && chosenPartners(s).includes('duet') && (
          <Row label="Use Claude Duet’s Mac app" hint="Calls, questions and jobs go to the app, which can use your Mac; its logo opens it under the notch. Off: its web chat, which can’t.">
            <Toggle on={s.duetApp !== false} onChange={(v) => save({ duetApp: v })} />
          </Row>
        )}
      </Group>

      <Group title="Look" icon={<Sparkle size={11} />} tone="purple">
        <LookPreview s={s} />
        <Row label="Shape" hint="At rest: a pill, a small circle, or a notch hanging from the top of the screen.">
          <div className="segmented light">
            {(['pill', 'circle', 'notch'] as const).map((k) => (
              <button key={k} className={s.pillShape === k ? 'on' : ''} onClick={() => void save({ pillShape: k })}>
                {k === 'pill' ? 'Pill' : k === 'circle' ? 'Circle' : 'Notch'}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Style" hint="Dark, or frosted glass you can see through (a notch stays black, to match the screen's edge).">
          <div className="segmented light">
            {(['dark', 'glass'] as const).map((k) => (
              <button key={k} className={(s.appearance ?? 'dark') === k ? 'on' : ''} onClick={() => void save({ appearance: k })}>
                {k === 'dark' ? 'Dark' : 'Glass'}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Accent" hint="The colour of Watson's buttons, selections and highlights.">
          <div className="accent-swatches" role="radiogroup" aria-label="Accent colour">
            {(['blue', 'purple', 'pink', 'orange', 'green', 'graphite'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={(s.accent ?? 'blue') === k} aria-label={k} title={k.charAt(0).toUpperCase() + k.slice(1)} className={`swatch ${k}${(s.accent ?? 'blue') === k ? ' on' : ''}`} onClick={() => void save({ accent: k })} />
            ))}
          </div>
        </Row>
        <Row label="Light" hint="How strongly Watson glows while it listens, works or needs you.">
          <div className="segmented light">
            {(['subtle', 'normal', 'vivid'] as const).map((k) => (
              <button key={k} className={s.lightIntensity === k ? 'on' : ''} onClick={() => void save({ lightIntensity: k })}>
                {k === 'subtle' ? 'Subtle' : k === 'normal' ? 'Normal' : 'Vivid'}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Watson's face" hint="A small face beside the orb in the pill and the notch, and on the dashboard. It shows what Watson is doing.">
          <Toggle on={s.mascot !== false} onChange={(v) => save({ mascot: v })} />
        </Row>
        {s.mascot !== false && (
          <Row label="Face screen" hint="The colour of Watson's eyes: green phosphor, amber terminal, or the classic blue.">
            <div className="segmented light">
              {(['phosphor', 'amber', 'classic'] as const).map((k) => (
                <button key={k} className={(s.faceFinish ?? 'phosphor') === k ? 'on' : ''} onClick={() => void save({ faceFinish: k })}>
                  {k === 'phosphor' ? 'Green' : k === 'amber' ? 'Amber' : 'Classic'}
                </button>
              ))}
            </div>
          </Row>
        )}
        <Row label="Every light, side by side">
          <button className="btn small" aria-expanded={allLights} onClick={() => setAllLights((v) => !v)}>
            {allLights ? 'Hide' : 'Show'}
          </button>
        </Row>
        <Collapse open={allLights}>
          <div className="look-preview">
            <LightPreview intensity={s.lightIntensity ?? 'normal'} />
          </div>
        </Collapse>
      </Group>

      <Group title="On the pill" icon={<Grid size={11} />} tone="gray">
        <Row label="Watch light" hint="When an AI agent is controlling your Mac (Skydive, Codex, Claude), the notch glows violet with a Stop button. Amber if a private app is open meanwhile.">
          <Toggle on={s.watchAgents !== false} onChange={(v) => void save({ watchAgents: v })} />
        </Row>
        <Row label="Skill tips" hint="When what you ask Claude Code or Codex fits one of your skills, the notch shows it; a tap copies it to paste there.">
          <Toggle on={s.skillTips !== false} onChange={(v) => void save({ skillTips: v })} />
        </Row>
        <Row label="A click on Watson" hint="The hotkeys always start talking right away.">
          <div className="segmented light">
            {(
              [
                ['type', 'Opens the typing box'],
                ['talk', 'Starts talking'],
              ] as const
            ).map(([v, label]) => (
              <button key={v} className={(s.clickOpens ?? 'type') === v ? 'on' : ''} onClick={() => void save({ clickOpens: v })}>
                {label}
              </button>
            ))}
          </div>
        </Row>
        {/* Three separate switches (a segmented control read as one choice among three). */}
        {(
          [
            ['feedbackCopy', 'Note when I copy something'],
            ['feedbackScreenshots', 'Note when I take a screenshot'],
            ['feedbackCharging', 'Note when I plug in to charge'],
          ] as const
        ).map(([k, label]) => (
          <Row key={k} label={label} hint="A short note on the pill for a moment, nothing spoken.">
            <Toggle on={s[k]} onChange={(v) => void save({ [k]: v })} />
          </Row>
        ))}
        <Row label="Little surprises" hint="Watson cheers when a focus session ends or today’s reminders are done, blushes when you say thanks, celebrates streaks, wears a hat on holidays and yawns late at night. Nothing spoken, no AI used.">
          <Toggle on={s.delight !== false} onChange={(v) => void save({ delight: v })} />
        </Row>
        <Row label="Pill shortcuts appear" hint="How long the pointer rests on the pill before its shortcuts show. Two fingers on the trackpad: pull down for the dashboard, push up to put an answer away, sideways over a song to skip.">
          <div className="segmented light">
            {(['quick', 'normal', 'relaxed'] as const).map((k) => (
              <button key={k} className={(s.hoverDelay ?? 'normal') === k ? 'on' : ''} onClick={() => void save({ hoverDelay: k })}>
                {k === 'quick' ? 'Quickly' : k === 'normal' ? 'Normal' : 'Relaxed'}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Watch my notifications" hint="New banners show on the pill for a moment, and Watson can tell you what you missed or open one. Kept two hours, only in memory. Needs Accessibility.">
          <Toggle on={s.watchNotifications} onChange={(v) => void save({ watchNotifications: v })} />
        </Row>
        <Row label="Remember what I copy" hint="Text only, with passwords and keys left out, kept 24 hours on this Mac. Lets you say “send what I copied earlier to Claude”.">
          <span className="connect-actions">
            <button className="btn small" onClick={() => void window.watson.clearClips()}>
              Clear
            </button>
            <Toggle on={s.clipboardHistory} onChange={(v) => void save({ clipboardHistory: v })} />
          </span>
        </Row>
      </Group>

      <Group title="Permissions" icon={<Lock size={12} />} tone="blue">
        {!perm ? (
          <Row label="Voice helper">
            <span className="perm">
              <Warning size={12} /> Not running
            </span>
          </Row>
        ) : missing.length === 0 ? (
          <Row label="Everything Watson needs">
            <span className="perm ok">
              <Check size={12} /> Allowed
            </span>
          </Row>
        ) : (
          missing.map((p) => <PermissionRow key={p.key} label={p.label} state={perm[p.key]} pane={p.pane} icon={p.icon} />)
        )}
      </Group>

      {/* Advanced grows open and folds away (the native <details> only popped); the summary is its button. */}
      <details className="advanced" open>
        <summary
          aria-expanded={advanced}
          className={advanced ? 'on' : undefined}
          onClick={(e) => {
            e.preventDefault()
            setAdvanced((v) => !v)
          }}
        >
          <Chevron size={11} open={advanced} /> Advanced
        </summary>
        <Collapse open={advanced}>

        <Group title="Personality" icon={<Person size={12} />} tone="green">
          <Row label="Manner">
            <div className="segmented light">
              {PERSONALITIES.map(([v, label]) => (
                <button key={v} className={s.personality === v ? 'on' : ''} onClick={() => save({ personality: v })}>
                  {label}
                </button>
              ))}
            </div>
          </Row>
          {s.personality === 'custom' && (
            <Row label="In your words">
              <input key={s.customPersonality} className="text" maxLength={200} placeholder="e.g. a cheerful pirate" defaultValue={s.customPersonality} onBlur={(e) => save({ customPersonality: e.target.value.trim() })} />
            </Row>
          )}
          <Row label="Call me">
            <div className="segmented light">
              {ADDRESSES.map(([v, label]) => (
                <button key={v} className={s.address === v ? 'on' : ''} onClick={() => save({ address: v })}>
                  {label}
                </button>
              ))}
            </div>
          </Row>
          {s.address === 'name' && (
            <Row label="Name">
              <input key={s.userName} className="text" maxLength={40} placeholder="Your name" defaultValue={s.userName} onBlur={(e) => save({ userName: e.target.value.trim() })} />
            </Row>
          )}
        </Group>

        <Group title="Voice" icon={<Speaker size={12} />} tone="pink">
          <Row label="Mute Watson" hint="Watson answers in text and sends a notification instead of speaking. Live talk still speaks, since that’s a conversation. Your Mac’s sound isn’t changed.">
            <Toggle on={s.muted} onChange={(v) => { window.watson.setMuted(v); setS({ ...s, muted: v }) }} />
          </Row>
          <Row label="Character" hint="Who speaks: Watson the butler, Sparky (bright and quick), Terminal (a calm retro computer) or Whisper (soft, for late at night). Each has its own voice, pace and manner.">
            <div className="segmented light">
              {(Object.keys(CHARACTERS) as VoiceCharacter[]).map((k) => (
                <button key={k} className={(s.voiceCharacter ?? 'watson') === k ? 'on' : ''} title={CHARACTERS[k].sub} onClick={() => void saveVoice({ voiceCharacter: k })}>
                  {CHARACTERS[k].name}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Voice" hint={voiceHint}>
            <div className="segmented light">
              {(['male', 'female', 'any'] as const).map((g) => (
                <button key={g} className={s.voiceGender === g ? 'on' : ''} onClick={() => saveVoice({ voiceGender: g, voiceId: '', neuralVoice: '' })}>
                  {g === 'male' ? 'Male' : g === 'female' ? 'Female' : 'Any'}
                </button>
              ))}
            </div>
          </Row>
          <Row label="">
            <select value={pickedVoice} onChange={(e) => pickVoice(e.target.value)}>
              {neuralSpeaks(s.speechLocale) && neural?.state !== 'off' && (
                <optgroup label="Watson’s natural voices">
                  <option value="n:">Most natural</option>
                  {naturalOptions.map((v) => (
                    <option key={v.id} value={`n:${v.id}`}>
                      {v.name} ({v.accent === 'UK' ? 'British' : 'American'})
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Mac voices">
                <option value="a:">Most natural Mac voice</option>
                {voiceOptions.map((v) => (
                  <option key={v.id} value={`a:${v.id}`}>
                    {v.name} ({v.language}){v.quality === 'premium' ? ' · Premium' : v.quality === 'enhanced' ? ' · Enhanced' : v.quality === 'siri' ? '' : ' · Basic'}
                  </option>
                ))}
              </optgroup>
            </select>
            <button className="btn small" onClick={() => window.watson.testVoice()}>
              Test
            </button>
            {natural && neural?.state === 'error' && (
              <button className="btn small" onClick={() => window.watson.downloadNeural()}>
                Try again
              </button>
            )}
            {!natural && (
              <button className="btn small" onClick={() => window.watson.openVoiceSettings()}>
                Get more voices
              </button>
            )}
          </Row>
          <Row label="Speaking rate">
            <span className="range-ends">Slower</span>
            {natural ? (
              <RangeSetting key="n" min={0.8} max={1.25} step={0.05} value={s.neuralSpeed} onSave={(v) => void saveVoice({ neuralSpeed: v })} />
            ) : (
              <RangeSetting key="a" min={0.4} max={0.62} step={0.01} value={s.speechRate} onSave={(v) => void saveVoice({ speechRate: v })} />
            )}
            <span className="range-ends">Faster</span>
          </Row>
          <Row label="Language">
            <select value={s.speechLocale} onChange={(e) => save({ speechLocale: e.target.value, ...(s.speechLocale2 === e.target.value ? { speechLocale2: '' } : {}) })}>
              {SPEECH_LOCALES.map((l) => (
                <option key={l} value={l}>
                  {localeName(l)}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Also understand" hint="A second language Watson listens for at the same time">
            <select value={s.speechLocale2 ?? ''} onChange={(e) => save({ speechLocale2: e.target.value })}>
              <option value="">None</option>
              {SPEECH_LOCALES.filter((l) => l !== s.speechLocale).map((l) => (
                <option key={l} value={l}>
                  {localeName(l)}
                </option>
              ))}
            </select>
          </Row>
        </Group>

        <Group title="Talking" icon={<Mic size={12} />} tone="red">
          <Row label="When I click Watson" hint={s.inputMode === 'review' ? 'See and edit your words first' : 'Watson answers as soon as you stop'}>
            <div className="segmented light">
              <button className={s.inputMode === 'review' ? 'on' : ''} onClick={() => save({ inputMode: 'review' })}>
                Dictate, then send
              </button>
              <button className={s.inputMode === 'live' ? 'on' : ''} onClick={() => save({ inputMode: 'live' })}>
                Talk live
              </button>
            </div>
          </Row>
          <Row label="Listen for “Hey Watson”" hint="Say it to start a live conversation. Listens on this Mac only, so the orange microphone dot stays on while Watson is idle.">
            <Toggle on={s.wakeWord} onChange={(v) => save({ wakeWord: v })} />
          </Row>
          <Row label="Hold to talk" hint="Hold the key and talk; let go to send. Double-tap for hands-free, tap again to finish. For Fn, set Keyboard → “Press 🌐 key to” Do Nothing.">
            <div className="segmented light hold-key">
              <button className={s.holdKey === 'off' ? 'on' : ''} onClick={() => save({ holdKey: 'off' })}>
                Off
              </button>
              {HOLD_KEYS.map((k) => (
                <button key={k.id} className={s.holdKey === k.id ? 'on' : ''} onClick={() => save({ holdKey: k.id })}>
                  {k.id === 'fn' ? 'Fn' : k.id === 'rightOption' ? 'Right ⌥' : 'Right ⌘'}
                </button>
              ))}
            </div>
          </Row>
          {s.holdKey !== 'off' && (
            <Row label="Holding it" hint="Type into my app: your words go where the cursor is. Say “comma”, “new line”, “scratch that”, “capitalize that”.">
              <div className="segmented light">
                <button className={s.holdTarget === 'watson' ? 'on' : ''} onClick={() => save({ holdTarget: 'watson' })}>
                  Talks to Watson
                </button>
                <button className={s.holdTarget === 'app' ? 'on' : ''} onClick={() => save({ holdTarget: 'app' })}>
                  Types into my app
                </button>
              </div>
            </Row>
          )}
          <Row label="Quiet music while I talk" hint="Dictating mutes the Mac; talking live turns music down. Both come back as they were.">
            <Toggle on={s.muteWhileDictating ?? true} onChange={(v) => void save({ muteWhileDictating: v })} />
          </Row>
          {s.holdKey === 'fn' && perm && !perm.inputMonitoring && <PermissionRow label="Input Monitoring" state={perm.inputMonitoring} pane="InputMonitoring" icon={<Key size={13} />} />}
        </Group>

        <Group title="Your words" icon={<Checklist size={12} />} tone="gray">
          <WordbookEditor value={s.wordbook} onSave={(wordbook) => void save({ wordbook })} />
        </Group>

        <Group title="Claude" icon={<Key size={12} />} tone="orange">
          <Row label="Thinks with" hint="Your Claude plan goes through Claude Code on this Mac: nothing is billed per question, it's a little slower to start, and the plan's usage limits apply.">
            <div className="segmented light">
              <button className={s.modelSource === 'plan' ? 'on' : ''} onClick={() => void save({ modelSource: 'plan' }).then(() => setPlan(null))}>
                My Claude plan
              </button>
              <button className={s.modelSource !== 'plan' ? 'on' : ''} onClick={() => save({ modelSource: 'key' })}>
                API key
              </button>
            </div>
          </Row>
          {s.modelSource === 'plan' ? (
            <Row label="Claude Code">
              <span className="muted">{!plan ? '…' : !plan.installed ? 'Not installed' : plan.signedIn ? 'Signed in' : 'Not signed in'}</span>
              {plan && !plan.installed && (
                <button className="link" onClick={() => window.watson.openExternal('https://claude.com/product/claude-code')}>
                  Get Claude Code
                </button>
              )}
              {plan?.installed && !plan.signedIn && (
                <button className="btn small" onClick={() => void window.watson.planSignIn()}>
                  Sign in
                </button>
              )}
            </Row>
          ) : (
            <Row label="API key">
              <SecretField name="anthropic" saved={secrets.anthropic} placeholder="sk-ant-…" onSaved={setSecrets} />
              {!secrets.anthropic && (
                <button className="link" onClick={() => window.watson.openExternal('https://console.anthropic.com/settings/keys')}>
                  Get a key
                </button>
              )}
            </Row>
          )}
        </Group>

        <Group title="Other AI apps" icon={<Monitor size={11} />} tone="purple">
          {/* AIs that aren't agents in the notch (Copilot, DeepSeek, coding apps…): Watson can still hand work to them. */}
          <Row label="Hand-offs go to" hint="When you ask Watson to hand something to “an AI” without naming one">
            <select value={s.defaultAgent} onChange={(e) => save({ defaultAgent: e.target.value })}>
              {s.agents.filter((a) => a.enabled).map((a) => (
                <option key={a.id} value={a.id}>
                  {assistantOf(a)?.label ?? a.name}
                </option>
              ))}
            </select>
          </Row>
          {agentRows.filter((a) => !COVERED.has(a.id)).map((a) => (
            <Row key={a.id} label={assistantOf(a)?.label ?? a.name} hint={a.kind === 'web' ? host(a.url) : modesOf(a).length ? `Mac app · also ${modesOf(a).map((m) => m.name).join(', ')}` : 'Mac app'} icon={a.kind === 'web' ? <Globe size={14} /> : <Monitor size={14} />}>
              <Toggle on={a.enabled} onChange={(v) => setEnabled(a.id, v)} />
            </Row>
          ))}
          {foundAi.map((a) => (
            <Row key={a.bundleId} label={a.name} icon={<Monitor size={14} />}>
              <button className="btn small primary" onClick={() => void save({ agents: addAppAgent(s.agents, a) })}>
                Add
              </button>
            </Row>
          ))}
          {s.agents.some((a) => a.enabled && /^grok/.test(a.id)) && (
            <Row label="Grok in the background" hint="With your xAI API key, Watson asks Grok directly: nothing opens on your screen and the answer comes back to Watson. Without it, Watson uses the Grok app or website.">
              <SecretField name="xai" saved={secrets.xai} placeholder="xAI API key (xai-…)" onSaved={setSecrets} />
              {!secrets.xai && (
                <button className="link" onClick={() => window.watson.openExternal('https://console.x.ai')}>
                  Get a key
                </button>
              )}
            </Row>
          )}
          <FreeAnswersRow s={s} save={(p) => void save(p)} Row={Row} Toggle={Toggle} />
        </Group>

        <Group title="Widgets" icon={<Grid size={11} />} tone="orange">
          <Row label="Home city" hint="Empty: wherever your Mac is (Location Services). A city here is used instead.">
            <input
              key={s.homeCity}
              className="text"
              defaultValue={s.homeCity}
              placeholder={where?.label && where.source === 'device' ? `Automatic · ${where.label}` : 'Automatic'}
              onBlur={(e) => {
                const v = e.target.value.trim()
                if (v !== s.homeCity) void save({ homeCity: v }).then(() => window.watson.location().then(setWhere))
              }}
            />
          </Row>
          <Row label="Units">
            <div className="segmented light">
              {(['F', 'C'] as const).map((u) => (
                <button key={u} className={s.units === u ? 'on' : ''} onClick={() => save({ units: u })}>
                  °{u}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Music app">
            <div className="segmented light">
              <button className={s.musicApp === 'spotify' ? 'on' : ''} onClick={() => save({ musicApp: 'spotify' })}>
                Spotify
              </button>
              <button className={s.musicApp === 'music' ? 'on' : ''} onClick={() => save({ musicApp: 'music' })}>
                Apple Music
              </button>
            </div>
          </Row>
          {s.musicApp === 'spotify' && (
            <SpotifyRow />
          )}
          <Row label="Desktop widgets">
            <button className="btn small" onClick={() => window.watson.openWindow('widgets')}>
              Show
            </button>
          </Row>
        </Group>

        <Group title="Your vault" icon={<Lock size={11} />} tone="gray">
          <VaultList />
        </Group>

        <ConnectGroup ui={{ Group, Row, Toggle }} />


        <Group title="Spotify">
          <Row label="Your own Spotify app" hint="Optional: the Client ID of your own app at developer.spotify.com (Redirect URI below, Web API ticked). Empty = Watson's own connection.">
            <SpotifyOverride />
          </Row>
        </Group>

        <Group title="Shortcuts and listening">
        <Row label="Talk shortcut" hint="e.g. Alt+Space, Command+Shift+Space">
          <input className="text" defaultValue={s.hotkey} onBlur={(e) => e.target.value.trim() && save({ hotkey: e.target.value.trim() })} />
        </Row>
        <Row label={s.inputMode === 'review' ? 'Talk live shortcut' : 'Dictate shortcut'} hint="The other way of talking, on its own shortcut">
          <input className="text" defaultValue={s.reviewHotkey} onBlur={(e) => e.target.value.trim() && save({ reviewHotkey: e.target.value.trim() })} />
        </Row>
        <Row label="Toolbox shortcut" hint="Opens the toolbox under the pill: now playing, your AIs, alerts, clipboard, shelf, reminders, calendar and timers. Option+T by default. Empty = no shortcut.">
          <input className="text" defaultValue={s.toolboxHotkey ?? ''} onBlur={(e) => save({ toolboxHotkey: e.target.value.trim() })} />
        </Row>
        <Row label="Agent shortcuts" hint="Option+1, Option+2 and Option+3 talk to your agents, in their order on Today. Press again to send.">
          <Toggle on={s.agentKeys !== false} onChange={(v) => save({ agentKeys: v })} />
        </Row>
        <Row label="Sounds" hint="Soft chimes when Watson listens and answers">
          <Toggle on={s.sounds} onChange={(v) => save({ sounds: v })} />
        </Row>
        {s.sounds && (
          <Row label="Sound style" hint="Soft chimes, or Watson's own little robot chirps (a hello, a curious hmm, a happy done).">
            <div className="segmented light">
              {(['chirps', 'chimes'] as const).map((k) => (
                <button
                  key={k}
                  className={(s.soundStyle ?? 'chirps') === k ? 'on' : ''}
                  onClick={() => {
                    void save({ soundStyle: k })
                    play('arrived', k)
                  }}
                >
                  {k === 'chirps' ? 'Chirps' : 'Chimes'}
                </button>
              ))}
            </div>
          </Row>
        )}
        <Row label="Let me talk over Watson on speakers" hint="Echo cancellation: the mic ignores Watson's own voice">
          <Toggle on={s.echoCancellation} onChange={(v) => save({ echoCancellation: v })} />
        </Row>
        <Row label="Live talk waits for you" hint="Seconds of quiet before a live conversation ends">
          <SecondsInput value={s.liveIdleSeconds} min={10} max={300} fallback={45} onSave={(v) => save({ liveIdleSeconds: v })} />
        </Row>
        </Group>

        <Group title="Cost">
          <Row label="Use the stronger model only when needed" hint="Sonnet for hard requests, the cheaper Haiku for the rest">
            <Toggle on={s.smartRouting} onChange={(v) => save({ smartRouting: v })} />
          </Row>
          <Row label="Web search" hint="About $0.01 per search">
            <Toggle on={s.webSearch} onChange={(v) => save({ webSearch: v })} />
          </Row>
          <Row label="Spend at most, per day" hint="Watson stops calling the Claude API after this">
            <span className="money">
              $
              <SecondsInput value={s.dailyBudgetUsd} min={0} max={1000} step={0.1} fallback={s.dailyBudgetUsd} onSave={(v) => save({ dailyBudgetUsd: v })} />
            </span>
          </Row>
        </Group>

        <Group title="History">
          <Row label="Conversation history" hint="Your conversation with Watson and the AI agents' answers, kept on this Mac">
            <ClearHistoryButton />
          </Row>
        </Group>

        <Group title="Hand-offs">
          <Row label="Ask before every hand-off">
            <Toggle on={s.confirmHandoffs} onChange={(v) => save({ confirmHandoffs: v })} />
          </Row>
          <Row label="Open the dashboard when something needs my OK">
            <Toggle on={s.openWindowOnConfirm} onChange={(v) => save({ openWindowOnConfirm: v })} />
          </Row>
          <Row label="Share context with your AI apps" hint="A short line from Watson’s Brain, never sent to free sites">
            <Toggle on={s.shareContext} onChange={(v) => save({ shareContext: v })} />
          </Row>
          <Row label="Ask in the background when possible" hint="When an AI's own command-line tool is installed (Claude Code, Codex, Gemini CLI), plain requests go through it: nothing opens on your screen.">
            <Toggle on={s.backgroundHandoffs !== false} onChange={(v) => save({ backgroundHandoffs: v })} />
          </Row>
          <Row label="Return to my app after sending">
            <Toggle on={s.returnFocusAfterHandoff} onChange={(v) => save({ returnFocusAfterHandoff: v })} />
          </Row>
          {s.freeAnswers && <FreeOrderRow s={s} save={(p) => void save(p)} Row={Row} />}
          <Row label="Add an app">
            <select
              value=""
              onChange={(e) => {
                const app = installed.find((x) => x.bundleId === e.target.value)
                if (app) void save({ agents: addAppAgent(s.agents, app) })
              }}
            >
              <option value="">Choose…</option>
              {installed
                .filter((a) => !s.agents.some((g) => g.bundleId === a.bundleId))
                .map((a) => (
                  <option key={a.bundleId} value={a.bundleId}>
                    {a.name}
                  </option>
                ))}
            </select>
          </Row>
          <Row label="Add a website">
            <AddWebsite
              onAdd={(name, url) => {
                const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-web`
                void save({ agents: [...s.agents.filter((a) => a.id !== id), { id, name, kind: 'web', url, enabled: true }] })
              }}
            />
          </Row>
        </Group>

        <ToolServersGroup ui={{ Group, Row, Toggle }} />

        {perm && (
          <Group title="All permissions">
            {PERMS.map((p) => (
              <PermissionRow key={p.key} label={p.label} state={perm[p.key]} pane={p.pane} icon={p.icon} />
            ))}
            <Row label="Ask for missing permissions">
              <button className="btn small" onClick={() => void window.watson.requestPermissions().then(setPerm)}>
                Ask
              </button>
            </Row>
          </Group>
        )}
        </Collapse>
      </details>

      <AboutGroup ui={{ Group, Row, Toggle }} />
    </div>
  )
}

/** A number box that lets you type freely (no clamping per keystroke: "60" used to become 10, then 100) and saves the
 *  clamped value on blur or Enter. */
function SecondsInput({ value, min, max, step = 1, fallback, onSave }: { value: number; min: number; max: number; step?: number; fallback: number; onSave: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    // An empty or unreadable box keeps what was there (an emptied budget box once saved $0 mid-typing).
    const n = text.trim() === '' || !Number.isFinite(Number(text)) ? fallback : Number(text)
    const places = (String(step).split('.')[1] ?? '').length
    const v = Number(Math.max(min, Math.min(max, Math.round(n / step) * step)).toFixed(places))
    setText(String(v))
    if (v !== value) onSave(v)
  }
  return (
    <input
      type="number"
      className="narrow"
      min={min}
      max={max}
      step={step}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
      }}
    />
  )
}

/** A slider that moves freely and saves once, when you let go (it used to save, and re-render, on every step). */
function RangeSetting({ value, min, max, step, onSave }: { value: number; min: number; max: number; step: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(value)
  const held = useRef(false)
  useEffect(() => {
    if (!held.current) setV(value)
  }, [value])
  const commit = (next: number) => {
    held.current = false
    if (Math.abs(next - value) > step / 2) onSave(next)
  }
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={v}
      onPointerDown={() => (held.current = true)}
      onChange={(e) => {
        const next = Number(e.target.value)
        setV(next)
        // Arrow keys: no pointer, so each step saves.
        if (!held.current) commit(next)
      }}
      onPointerUp={(e) => commit(Number((e.target as HTMLInputElement).value))}
      onPointerCancel={(e) => commit(Number((e.target as HTMLInputElement).value))}
    />
  )
}
