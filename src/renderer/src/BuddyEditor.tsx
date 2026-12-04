// Settings → AI apps → under Personal agent: how the agent looks in the notch. Its real logo, or a buddy the user
// dresses up; every choice is a tile of the buddy wearing it (like Watson's face editor, but a plush, not a screen).
import type { CSSProperties } from 'react'
import { BUDDY_COLORS, BUDDY_EXTRAS, BUDDY_EYE_COLORS, BUDDY_EYES, BUDDY_NAMES, BUDDY_SHAPES, BUDDY_TEXTURES, cleanLook, eyeInk, type BuddyLook } from '@shared/buddy'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'

export function BuddyEditor({ agent, looks, onChange }: { agent: string; looks: Record<string, BuddyLook> | undefined; onChange: (looks: Record<string, BuddyLook>) => void }) {
  const p = partnerOf(agent)
  if (!p) return null
  const look = cleanLook(looks?.[agent], agent)
  const set = (patch: Partial<BuddyLook>) => onChange({ ...(looks ?? {}), [agent]: { ...look, ...patch } })
  const row = <K extends 'shape' | 'eyes' | 'extra' | 'texture'>(key: K, list: readonly BuddyLook[K][], label: string) => (
    <div className="be-row" role="radiogroup" aria-label={label} data-label={label}>
      {list.map((v) => (
        <button key={v} role="radio" aria-checked={look[key] === v} className={`pp-tile${look[key] === v ? ' on' : ''}`} title={BUDDY_NAMES[v]} aria-label={BUDDY_NAMES[v]} onClick={() => set({ [key]: v } as Partial<BuddyLook>)}>
          <Buddy look={{ ...look, style: 'buddy', [key]: v }} size={40} />
        </button>
      ))}
    </div>
  )
  return (
    <div className="buddy-editor" style={{ '--tint': p.tint } as CSSProperties}>
      <div className="be-pick" role="radiogroup" aria-label={`How ${p.name} looks`}>
        <button role="radio" aria-checked={look.style === 'logo'} className={`pp-tile big${look.style === 'logo' ? ' on' : ''}`} onClick={() => set({ style: 'logo' })}>
          <AgentMark name={p.mark} size={36} />
          <span>Logo</span>
        </button>
        <button role="radio" aria-checked={look.style === 'buddy'} className={`pp-tile big${look.style === 'buddy' ? ' on' : ''}`} onClick={() => set({ style: 'buddy' })}>
          <Buddy look={{ ...look, style: 'buddy' }} size={44} agentMark={p.mark} />
          <span>Buddy</span>
        </button>
      </div>
      {look.style === 'buddy' && (
        <div className="be-parts">
          {row('shape', BUDDY_SHAPES, 'Shape')}
          <div className="be-row colors" role="radiogroup" aria-label="Colour" data-label="Colour">
            {BUDDY_COLORS.map((c) => (
              <button key={c} role="radio" aria-checked={look.color === c} aria-label={c} className={`be-swatch${look.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => set({ color: c })} />
            ))}
          </div>
          {row('texture', BUDDY_TEXTURES, 'Texture')}
          {row('eyes', BUDDY_EYES, 'Eyes')}
          <div className="be-row colors" role="radiogroup" aria-label="Eye colour" data-label="Eye colour">
            {BUDDY_EYE_COLORS.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={look.eyeColor === c}
                aria-label={c === 'auto' ? 'Automatic' : c}
                title={c === 'auto' ? 'Automatic: whatever shows on the colour' : undefined}
                className={`be-swatch eye${c === 'auto' ? ' auto' : ''}${look.eyeColor === c ? ' on' : ''}`}
                style={{ background: c === 'auto' ? `linear-gradient(135deg, ${look.color} 50%, ${eyeInk({ ...look, eyeColor: 'auto' })} 50%)` : c }}
                onClick={() => set({ eyeColor: c })}
              />
            ))}
          </div>
          {row('extra', BUDDY_EXTRAS, 'Extra')}
        </div>
      )}
    </div>
  )
}
