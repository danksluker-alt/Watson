// The voice in light: the `voice-glow` library's VoiceBeam (libraries.dev/voice, MIT, by Jakub Antalik), the owner's pick.
// A colourful glow along the island's lower edge that rises and blooms with whoever is talking: your mic, Watson's voice,
// or an agent on a call. While Watson (or an agent) thinks, the glow gathers into one blue-violet beam that sweeps the edge
// (our own sweep through the library's `motion`; its "processing" hook is a paid extra). Levels come from the helper over
// IPC, read by a getter every frame, so nothing here re-renders while it moves.
import { createContext, useContext, useEffect, useRef } from 'react'
import { VoiceBeam, type VoiceBeamMotion } from 'voice-glow'

export type FieldWho = 'you' | 'watson' | 'thinking' | 'call'

/** The island's corner radius right now, so the glow follows its lower corners. */
export const IslandRadius = createContext(31)

const REST: VoiceBeamMotion = { gather: 0 }

export function VoiceField({ who, className }: { who: FieldWho; tint?: string; className?: string }) {
  const radius = useContext(IslandRadius)
  const whoRef = useRef(who)
  whoRef.current = who
  const levels = useRef({ you: 0, them: 0 })
  useEffect(() => {
    const l = levels.current
    const offs = [
      window.watson.onLevel((v) => (l.you = Math.max(l.you, Math.min(1, v * 1.8)))),
      window.watson.onSpeakLevel((v) => (l.them = Math.max(l.them, Math.min(1, Math.pow(Math.max(0, v), 0.8) * 1.6)))),
      window.watson.onAgentCallLevel((c) => {
        l.you = Math.max(l.you, Math.min(1, Math.pow(Math.min(1, c.you * 5), 0.7)))
        l.them = Math.max(l.them, Math.min(1, Math.pow(Math.min(1, c.agent * 5), 0.7)))
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [])
  // Sampled every frame by the library: the newest level, then let go (it has its own attack and release).
  const level = useRef(() => {
    const l = levels.current
    const w = whoRef.current
    const v = w === 'thinking' ? 0 : w === 'you' ? l.you : w === 'watson' ? l.them : Math.max(l.you, l.them)
    l.you *= 0.85
    l.them *= 0.85
    return v
  }).current
  // Thinking: the glow gathers into a beam that travels the edge and back, easing at each end; voice = the glow at rest.
  const sweep = useRef({ g: 0, t: 0, at: 0 })
  const motion = useRef((): VoiceBeamMotion => {
    const m = sweep.current
    const now = performance.now()
    const dt = m.at ? Math.min(0.05, (now - m.at) / 1000) : 0
    m.at = now
    const on = whoRef.current === 'thinking'
    m.g += ((on ? 1 : 0) - m.g) * Math.min(1, dt * 4)
    if (m.g < 0.002) return REST
    m.t += dt
    const phase = Math.sin(m.t * 1.6)
    return { gather: m.g, offset: phase * 0.75 * m.g, stretch: Math.abs(Math.cos(m.t * 1.6)) * 0.35 * m.g, heldLevel: 0.5 }
  }).current
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <span className={className ? `voice-field ${className}` : 'voice-field'} aria-hidden>
      <VoiceBeam
        type="pill"
        scale={1.15}
        level={level}
        motion={motion}
        borderRadius={radius}
        colorVariant={who === 'thinking' ? 'ocean' : 'colorful'}
        idle={who === 'thinking' ? 0.18 : 0.12}
        // A voice moves it word by word: quick to rise, quick to let go, and its colours flow sideways while someone
        // talks (the library's defaults, 0.33 s up and 0.86 s down, only swelled and faded once per sentence).
        attack={who === 'thinking' ? undefined : 0.07}
        release={who === 'thinking' ? undefined : 0.24}
        flow={who === 'thinking' ? undefined : 90}
        reach={who === 'thinking' ? undefined : 1.6}
        paused={reduce}
        strength={0.95}
      >
        <span className="voice-field-host" />
      </VoiceBeam>
    </span>
  )
}
