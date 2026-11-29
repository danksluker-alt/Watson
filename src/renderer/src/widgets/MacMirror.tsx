// A desktop widget's live picture (dashboard tiles and pinned mirrors).
import type { CSSProperties } from 'react'
import type { MacWidget } from '@shared/types'
import { Drag, PointerClick } from '../components/Icons'

/** The widget window has a clear 7.5 pt margin around the widget itself. */
export const INSET = 7.5

/** A widget's picture, cropped to the widget (its own rounded shape comes with the PNG). */
export function MacMirror({ w, radius = 22, style, className }: { w: MacWidget; radius?: number; style?: CSSProperties; className?: string }) {
  const cw = w.width - INSET * 2
  const ch = w.height - INSET * 2
  return (
    <div className={`mirror ${className ?? ''}`} style={{ aspectRatio: `${cw} / ${ch}`, borderRadius: radius, ...style }}>
      {w.image && (
        <img
          src={`data:image/${w.format === 'jpeg' ? 'jpeg' : 'png'};base64,${w.image}`}
          alt=""
          draggable={false}
          style={{ left: `${(-INSET / cw) * 100}%`, top: `${(-INSET / ch) * 100}%`, width: `${(w.width / cw) * 100}%`, height: `${(w.height / ch) * 100}%` }}
        />
      )}
    </div>
  )
}


/** How a widget gets onto the desktop, in three pictures: right-click the desktop → Edit Widgets → drag it out. */
export function WidgetSteps() {
  return (
    <span className="mw-steps">
      <span className="mw-step">
        <PointerClick size={22} />
        <small>Right-click desktop</small>
      </span>
      <span className="mw-step">
        <span className="mw-chip">Edit Widgets</span>
        <small>Choose</small>
      </span>
      <span className="mw-step">
        <Drag size={22} />
        <small>Drag out</small>
      </span>
    </span>
  )
}
