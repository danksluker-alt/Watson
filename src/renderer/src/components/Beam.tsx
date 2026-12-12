// Watson's beam (the `border-beam` library from libraries.dev, MIT, by Jakub Antalik): light that rides a card's edge. It
// always means the same thing, wherever it shows, so it can be read at a glance:
//   working  — a colourful beam travelling round the border: an AI is working for you
//   thinking — the same in blue: Watson itself is working on your words (blue = thinking, as in the voice glow)
//   needs    — a soft gold pulse inside the border: something waits for your OK
// Only on the dashboard's dark grey cards (and the website): on the island's pure black it turned murky, so the island
// keeps its own light (light/), which was made for black and for the notch's shape. Drawn as a layer over its parent
// (absolute, never takes clicks), so it never changes a layout. Only mounted while it means something.
import { BorderBeam } from 'border-beam'

export type BeamKind = 'working' | 'thinking' | 'needs'

export function Beam({ kind, radius, strength }: { kind: BeamKind; radius: number; strength?: number }) {
  const needs = kind === 'needs'
  return (
    <span className="beam-layer" data-beam={kind} aria-hidden>
      <BorderBeam
        size={needs ? 'pulse-inner' : 'md'}
        colorVariant={needs ? 'gold' : kind === 'thinking' ? 'ocean' : 'colorful'}
        theme="dark"
        borderRadius={radius}
        strength={strength ?? (needs ? 0.85 : 0.8)}
        // Gold stays gold and blue stays blue (the library's hue drift turns them green and pink); only the AI's colourful
        // beam may wander.
        staticColors={kind !== 'working'}
        brightness={needs ? undefined : 1.6}
        glowSize={needs ? undefined : 1.2}
        className="beam-wrap"
      >
        <span className="beam-host" style={{ borderRadius: radius }} />
      </BorderBeam>
    </span>
  )
}
