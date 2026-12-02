// YouTube suggestions in the panel: covers with titles in one row you swipe (two fingers), drag, or step through with the
// arrows; a click plays that video on YouTube. The one playing is marked. No addresses anywhere.
import { useEffect, useRef, useState } from 'react'
import type { Video } from '@shared/youtube'

type Data = { query: string; items: Video[]; playing?: string }

export function VideosCard({ data }: { data: Data }) {
  const row = useRef<HTMLDivElement>(null)
  const [ends, setEnds] = useState({ start: true, end: false })
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)

  const measure = () => {
    const el = row.current
    if (!el) return
    setEnds({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 4 })
  }
  useEffect(() => {
    measure()
    const el = row.current
    if (!el) return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [data.items.length])

  // The one playing comes into view.
  useEffect(() => {
    if (!data.playing) return
    row.current?.querySelector<HTMLElement>(`[data-id="${data.playing}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
  }, [data.playing])

  const step = (dir: 1 | -1) => {
    const el = row.current
    if (!el) return
    const card = el.querySelector<HTMLElement>('.video-tile')
    el.scrollBy({ left: dir * ((card?.offsetWidth ?? 180) + 10) * 2, behavior: 'smooth' })
  }

  return (
    <div className="card videos-card" onWheel={(e) => Math.abs(e.deltaX) > Math.abs(e.deltaY) && e.stopPropagation()}>
      <header className="videos-head">
        <span className="yt-mark" aria-hidden>
          <svg viewBox="0 0 24 24" width="14" height="14">
            <path fill="#ff0033" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8z" />
            <path fill="#fff" d="M9.6 15.6 15.8 12 9.6 8.4z" />
          </svg>
        </span>
        <span className="videos-title">{data.query}</span>
        <span className="videos-count">{data.items.length} videos</span>
      </header>
      <div className="videos-wrap" data-start={ends.start ? '' : undefined} data-end={ends.end ? '' : undefined}>
        <div
          className="videos-row"
          ref={row}
          onScroll={measure}
          onPointerDown={(e) => {
            if (e.pointerType !== 'mouse' || e.button !== 0) return
            drag.current = { x: e.clientX, left: row.current?.scrollLeft ?? 0, moved: false }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d || !row.current) return
            const dx = e.clientX - d.x
            if (!d.moved && Math.abs(dx) < 6) return
            if (!d.moved) row.current.setPointerCapture(e.pointerId)
            d.moved = true
            row.current.classList.add('dragging')
            row.current.scrollLeft = d.left - dx
          }}
          onPointerUp={(e) => {
            row.current?.classList.remove('dragging')
            if (row.current?.hasPointerCapture(e.pointerId)) row.current.releasePointerCapture(e.pointerId)
            // A drag that moved isn't a click on the cover under the pointer.
            if (drag.current?.moved) {
              const stop = (ev: Event) => {
                ev.stopPropagation()
                ev.preventDefault()
              }
              window.addEventListener('click', stop, { capture: true, once: true })
              setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0)
            }
            drag.current = null
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') step(1)
            if (e.key === 'ArrowLeft') step(-1)
          }}
        >
          {data.items.map((v, i) => (
            <button
              key={v.id}
              data-id={v.id}
              className={v.id === data.playing ? 'video-tile playing' : 'video-tile'}
              onClick={() => window.watson.openVideo(v.id)}
              title={`${v.title} · ${v.channel}`}
              aria-label={`Play ${v.title} by ${v.channel}${v.duration ? `, ${v.duration}` : ''}`}
            >
              <span className="video-cover">
                <img src={v.thumb} alt="" loading={i < 4 ? 'eager' : 'lazy'} draggable={false} />
                {v.id === data.playing ? <span className="video-badge playing">▶ Playing</span> : v.duration && <span className="video-badge">{v.duration}</span>}
                <span className="video-play" aria-hidden>
                  <svg viewBox="0 0 24 24" width="18" height="18">
                    <path fill="currentColor" d="M8 5.5v13l11-6.5z" />
                  </svg>
                </span>
              </span>
              <span className="video-title">{v.title}</span>
              <span className="video-meta">
                {v.channel}
                {v.views ? ` · ${v.views.replace(/ views?$/, '')}` : ''}
              </span>
            </button>
          ))}
        </div>
        <button className="videos-arrow prev" aria-label="Earlier videos" onClick={() => step(-1)} tabIndex={-1}>
          ‹
        </button>
        <button className="videos-arrow next" aria-label="More videos" onClick={() => step(1)} tabIndex={-1}>
          ›
        </button>
      </div>
    </div>
  )
}
