// The album cover of the song playing (or the last one), for the pill, the notch, the toolbox and the dashboard. Main
// keeps one small JPEG in userData (albumArt.ts); `art` in UIState.lastSong changes when a new one is stored, and the
// picture itself only travels through IPC (`music:art`). Without a cover for this very song: the app's own mark.
import { useEffect, useState } from 'react'
import type { UIState } from '@shared/types'
import { MusicMark } from './MusicMark'

/** The stored cover as a data URL (re-read when `version` changes). */
export function useCover(version: number | undefined) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void window.watson
      .albumArt()
      .then((u) => live && setSrc(u))
      .catch(() => live && setSrc(null))
    return () => {
      live = false
    }
  }, [version])
  return src
}

/** A small rounded cover for `title` when the stored one is that song's, else the app's mark (never another song's art). */
export function SongCover({ app, title, last, size = 16 }: { app: 'spotify' | 'music'; title?: string; last?: UIState['lastSong']; size?: number }) {
  const mine = Boolean(title && last?.title === title && last.art)
  const src = useCover(mine ? last!.art : undefined)
  if (!mine || !src) return <MusicMark app={app} size={size} />
  return <img className="song-cover" src={src} alt="" draggable={false} style={{ width: size, height: size, borderRadius: Math.max(3, Math.round(size * 0.24)) }} />
}
