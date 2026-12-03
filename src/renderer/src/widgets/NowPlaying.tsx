import { useEffect, useRef, useState } from 'react'
import type { NowPlayingData } from '@shared/types'
import { Next, Pause, Play, Prev } from '../components/Icons'

const time = (s: number) => (Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––')

export function NowPlayingWidget({ data }: { data: NowPlayingData }) {
  // Advance the progress bar locally between the 5-second refreshes.
  const [pos, setPos] = useState(data.positionSec || 0)
  useEffect(() => {
    setPos(data.positionSec || 0)
    if (data.state !== 'playing') return
    const t = setInterval(() => setPos((p) => Math.min(data.durationSec, p + 1)), 1000)
    return () => clearInterval(t)
  }, [data.positionSec, data.state, data.durationSec, data.title])
  const pct = data.durationSec ? (pos / data.durationSec) * 100 : 0
  // A skip: the new track slides in from the side it came from (a brief peek), instead of popping in.
  // Only the first new title after a click peeks; the old title and later natural changes don't.
  const skipped = useRef<{ dir: 'next' | 'prev'; from: string; to?: string } | null>(null)
  if (skipped.current && !skipped.current.to && data.title !== skipped.current.from) skipped.current.to = data.title
  if (skipped.current?.to && data.title !== skipped.current.to) skipped.current = null
  const peek = skipped.current?.to === data.title ? skipped.current.dir : null
  const skip = (dir: 'next' | 'prev') => {
    skipped.current = { dir, from: data.title }
    window.watson.music(data.app, dir === 'next' ? 'next' : 'previous')
  }
  return (
    <div className="now-playing">
      {data.artworkUrl && <img className="np-backdrop" src={data.artworkUrl} alt="" />}
      <div className="np-body">
        {data.artworkUrl ? <img className="np-art" src={data.artworkUrl} alt="" /> : <div className={`np-art np-art-empty ${data.app}`} />}
        <div className="np-info">
          <div className="np-source" data-app={data.app}>
            <span className="np-source-dot" />
            {data.app === 'music' ? 'Music' : 'Spotify'}
          </div>
          <div key={data.title} className={peek ? `np-track-info peek-${peek}` : 'np-track-info'}>
            <div className="np-title">{data.title}</div>
            <div className="np-artist">{data.artist}</div>
          </div>
          {data.durationSec > 0 && <div className="np-progress">
            <span>{time(pos)}</span>
            <div className="np-track">
              <div className="np-fill" style={{ width: `${pct}%` }} />
            </div>
            <span>-{time(Math.max(0, data.durationSec - pos))}</span>
          </div>}
        </div>
        <div className="np-controls">
          <button className="np-side" onClick={() => skip('prev')} aria-label="Previous">
            <Prev size={20} />
          </button>
          <button className="np-main" onClick={() => window.watson.music(data.app, 'playpause')} aria-label={data.state === 'playing' ? 'Pause' : 'Play'}>
            {data.state === 'playing' ? <Pause size={24} /> : <Play size={24} />}
          </button>
          <button className="np-side" onClick={() => skip('next')} aria-label="Next">
            <Next size={20} />
          </button>
        </div>
      </div>
    </div>
  )
}
