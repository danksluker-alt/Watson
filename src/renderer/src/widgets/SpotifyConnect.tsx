// Connect Spotify (its Web API, with the user's own client ID): the three steps, one box for the Client ID, and Connect.
// The same piece on the card Watson shows the first time it plays something on Spotify and in Settings → Music.
import { useEffect, useState } from 'react'
import { SPOTIFY_REDIRECT, isClientId } from '@shared/spotify'

export function SpotifyConnect({ compact = false, onSkip }: { compact?: boolean; onSkip?: () => void }) {
  const [status, setStatus] = useState<{ connected: boolean; clientId: string } | null>(null)
  const [id, setId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.watson.spotifyStatus().then((s) => {
      setStatus(s)
      setId(s.clientId)
    })
  }, [])
  const connect = async () => {
    if (!isClientId(id)) return setError('A Client ID is 32 letters and numbers, from your app’s Settings page.')
    setBusy(true)
    setError('')
    const r = await window.watson.spotifyConnect(id.trim())
    setBusy(false)
    if (r.error) setError(r.error)
    else setStatus({ connected: true, clientId: id.trim() })
  }
  if (!status) return null
  if (status.connected)
    return (
      <div className="spotify-connect done">
        <span className="spotify-ok">Connected: Watson plays exactly what you ask for.</span>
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
      <ol className="connect-steps spotify-steps">
        <li>
          <span className="connect-n">1</span>
          <span className="step-body">
            Sign in to Spotify for Developers (developer.spotify.com/dashboard) with your Spotify account.
            <button type="button" className="btn small step-btn" onClick={() => window.watson.spotifyDashboard()}>
              Open Spotify for Developers
            </button>
          </span>
        </li>
        <li>
          <span className="connect-n">2</span>
          <span className="step-body">
            Create app: any name and description. Paste this as its Redirect URI, tick Web API, and save.
            <CopyField text={SPOTIFY_REDIRECT} label="Redirect URI" />
          </span>
        </li>
        <li>
          <span className="connect-n">3</span>
          <span className="step-body">Open the app’s Settings, copy its Client ID and paste it here:</span>
        </li>
      </ol>
      <div className="spotify-row">
        <input
          className="spotify-input"
          value={id}
          placeholder="Client ID"
          spellCheck={false}
          onChange={(e) => {
            setId(e.target.value)
            setError('')
          }}
          onKeyDown={(e) => e.key === 'Enter' && void connect()}
          aria-label="Spotify Client ID"
        />
        <button className="btn primary" disabled={busy || !id.trim()} onClick={() => void connect()}>
          {busy ? 'Waiting for Spotify…' : 'Connect'}
        </button>
      </div>
      {error && <p className="spotify-error">{error}</p>}
      <div className="spotify-foot">
        {onSkip && (
          <button className="link-btn quiet" onClick={onSkip}>
            Keep using the Spotify app
          </button>
        )}
      </div>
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
          <span className="spotify-sub">Connect Spotify once and Watson picks the right song, episode or playlist every time. Until then it uses the Spotify app.</span>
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
