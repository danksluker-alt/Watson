// Watson's beam (the `border-beam` library from libraries.dev, MIT, by Jakub Antalik): light that rides an edge. It
// always means the same thing, wherever it shows, so it can be read at a glance:
//   working  — a colourful beam travelling round the border: an AI is working for you
//   thinking — the same in blue: Watson itself is working on your words (blue = thinking, as in the voice glow)
//   needs    — a soft gold pulse inside the border: something waits for your OK
// Drawn as a layer over its parent (absolute, never takes clicks), so it never changes a layout. In the notch the
// beam runs only along the lower edge (nothing ever draws across the notch's top). Only mounted while it means
// something: at rest nothing animates.
import { BorderBeam } from 'border-beam'

export type BeamKind = 'working' | 'thinking' | 'needs'

export function Beam({ kind, radius, notch, strength }: { kind: BeamKind; radius: number; notch?: boolean; strength?: number }) {
  const size = kind === 'needs' ? 'pulse-inner' : notch ? 'line' : 'md'
  const colorVariant = kind === 'needs' ? 'gold' : kind === 'thinking' ? 'ocean' : 'colorful'
  return (
    <span className={notch ? 'beam-layer notch' : 'beam-layer'} data-beam={kind} aria-hidden>
      <BorderBeam size={size} colorVariant={colorVariant} theme="dark" borderRadius={radius} strength={strength ?? (kind === 'needs' ? 0.85 : 0.9)}
        // Gold stays gold (the hue drift turns it green); the travelling beam is a touch brighter so it reads on a small pill.
        staticColors={kind === 'needs'}
        brightness={kind === 'needs' ? undefined : 1.6}
        glowSize={kind === 'needs' ? undefined : 1.2}
        className="beam-wrap"
      >
        <span className="beam-host" style={{ borderRadius: radius }} />
      </BorderBeam>
    </span>
  )
}
