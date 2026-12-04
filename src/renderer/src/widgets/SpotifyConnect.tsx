// Connect Spotify: one button. Spotify's own sign-in opens in the browser (Watson's built-in client ID, PKCE); Allow there
// and Watson plays exactly what you ask for. The same piece on the first-play card and in Settings → Music.
import { useEffect, useState } from 'react'
import { SPOTIFY_REDIRECT, isClientId } from '@shared/spotify'
import { MusicMark } from '../components/MusicMark'

type Status = { connected: boolean; ready: boolean; override: string }

export function SpotifyConnect({ compact = false, onSkip }: { compact?: boolean; onSkip?: () => void }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.watson.spotifyStatus().then(setStatus)
  }, [])
  const connect = async () => {
    setBusy(true)
    setError('')
    const r = await window.watson.spotifyConnect()
    setBusy(false)
    if (r.error) setError(r.error)
    else setStatus((st) => st && { ...st, connected: true })
  }
  if (!status?.ready) return null
  if (status.connected)
    return (
      <div className={compact ? 'spotify-connect done compact' : 'spotify-connect done'}>
        {compact && (
          <span className="spotify-ic" aria-hidden>
            <MusicMark app="spotify" size={20} />
          </span>
        )}
        {compact && <span className="spotify-name">Spotify</span>}
        <span className="spotify-ok">Connected</span>
        <button
          className="btn small"
          onClick={async () => {
            await window.watson.spotifyDisconnect()
            setStatus({ ...status, connected: false })
          }}
        >
          Disconnect
        </button>
      </div>
    )
  return (
    <div className={compact ? 'spotify-connect compact' : 'spotify-connect'}>
      <div className="spotify-row">
        {compact && (
          <span className="spotify-ic" aria-hidden>
            <MusicMark app="spotify" size={20} />
          </span>
        )}
        {compact && <span className="spotify-name">Spotify</span>}
        <button className="btn primary spotify-go" disabled={busy} onClick={() => void connect()} title="Opens Spotify’s sign-in in your browser">
          {busy ? 'Waiting for Spotify…' : compact ? 'Connect' : 'Connect Spotify'}
        </button>
        {onSkip && (
          <button className="link-btn quiet" onClick={onSkip}>
            Not now
          </button>
        )}
      </div>
      {error && <p className="spotify-error">{error}</p>}
    </div>
  )
}

/** Settings → Advanced: your own Spotify developer app's Client ID instead of Watson's (empty = Watson's). */
export function SpotifyOverride() {
  const [value, setValue] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.watson.spotifyStatus().then((s) => setValue(s.override))
  }, [])
  if (value === null) return null
  const commit = async (v: string) => {
    const id = v.trim()
    if (id && !isClientId(id)) return setError('A Client ID is 32 letters and numbers.')
    const r = await window.watson.spotifyOverride(id)
    setError(r.error ?? '')
  }
  return (
    <div className="spotify-override">
      <input
        className="spotify-input"
        value={value}
        placeholder="Client ID"
        spellCheck={false}
        aria-label="Your own Spotify Client ID"
        onChange={(e) => {
          setValue(e.target.value)
          setError('')
        }}
        onBlur={(e) => void commit(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void commit(value)}
      />
      <CopyField text={SPOTIFY_REDIRECT} label="Redirect URI" />
      {error && <p className="spotify-error">{error}</p>}
    </div>
  )
}

/** The card: shown once, the first time Watson plays something on Spotify without the connection. */
export function SpotifyCard() {
  const [skipped, setSkipped] = useState(false)
  if (skipped) return null
  return (
    <div className="card spotify-card">
      <header className="connect-head">
        <div className="connect-titles">
          <b>Play exactly what you ask for</b>
        </div>
      </header>
      <SpotifyConnect compact onSkip={() => setSkipped(true)} />
    </div>
  )
}

/** A small Copy button for an address or code the user has to paste somewhere else. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      className="copy-btn"
      title={label}
      aria-label={label}
      onClick={() => {
        window.watson.copyText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1400)
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  )
}

/**
 * An address to paste somewhere else: shown whole in a box (one click selects all of it) with a Copy button that
 * says when it's done. Clicking the box copies it too.
 */
export function CopyField({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  const copy = () => {
    window.watson.copyText(text)
    setDone(true)
    setTimeout(() => setDone(false), 1600)
  }
  return (
    <span className={done ? 'copy-field done' : 'copy-field'}>
      <input
        readOnly
        value={text}
        aria-label={label}
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onClick={(e) => {
          e.currentTarget.select()
          copy()
        }}
      />
      <button type="button" onClick={copy} aria-label={`Copy the ${label}`}>
        {done ? 'Copied ✓' : 'Copy'}
      </button>
    </span>
  )
}
