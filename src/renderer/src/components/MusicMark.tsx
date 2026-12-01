// The music app's mark for the pill and the notch: Spotify's green disc or Apple Music's red tile, with the
// real logos (simple-icons, CC0).
import { siApplemusic, siSpotify } from 'simple-icons'

export function MusicMark({ app, size = 16 }: { app: 'spotify' | 'music'; size?: number }) {
  const spotify = app === 'spotify'
  const icon = spotify ? siSpotify : siApplemusic
  return (
    <span className={`music-mark ${app}`} style={{ width: size, height: size, borderRadius: spotify ? '50%' : size * 0.28 }} role="img" aria-label={spotify ? 'Spotify' : 'Music'}>
      <svg viewBox="0 0 24 24" width={spotify ? '100%' : '62%'} height={spotify ? '100%' : '62%'} aria-hidden>
        <path d={icon.path} fill={spotify ? '#1ED760' : '#fff'} />
      </svg>
    </span>
  )
}
