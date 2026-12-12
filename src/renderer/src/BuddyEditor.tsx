// Settings → AI apps → under Personal agent: how the agent looks in the notch. Its real logo, or a buddy the user
// dresses up; every choice is a tile of the buddy wearing it (like Watson's face editor, but a bot, not a screen).
import type { CSSProperties } from 'react'
import { BUDDY_ACCESSORY_COLORS, BUDDY_COLORS, BUDDY_FACES, BUDDY_FINISHES, BUDDY_GLASSES, BUDDY_HATS, BUDDY_TYPES, cleanLook, nameOf, withType, type BuddyLook } from '@shared/buddy'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'

export function BuddyEditor({ agent, looks, onChange }: { agent: string; looks: Record<string, BuddyLook> | undefined; onChange: (looks: Record<string, BuddyLook>) => void }) {
  const p = partnerOf(agent)
  if (!p) return null
  const look = cleanLook(looks?.[agent], agent)
  const set = (patch: Partial<BuddyLook>) => onChange({ ...(looks ?? {}), [agent]: { ...look, ...patch } })
  const row = <K extends 'type' | 'finish' | 'face' | 'hat' | 'glasses'>(key: K, list: readonly BuddyLook[K][], label: string) => (
    <div className="be-row" role="radiogroup" aria-label={label} data-label={label}>
      {list.map((v) => {
        const next = key === 'type' ? withType(look, v as BuddyLook['type']) : { ...look, [key]: v }
        const name = nameOf(v as string, key === 'glasses')
        return (
          <button key={v as string} role="radio" aria-checked={look[key] === v} className={`pp-tile${look[key] === v ? ' on' : ''}`} title={name} aria-label={name} onClick={() => set(next)}>
            <Buddy look={{ ...next, style: 'buddy' }} size={40} />
          </button>
        )
      })}
    </div>
  )
  const worn = look.hat !== 'none' || look.glasses !== 'none' || look.headphones || look.bowTie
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
          {row('type', BUDDY_TYPES, 'Type')}
          <div className="be-row colors" role="radiogroup" aria-label="Colour" data-label="Colour">
            {BUDDY_COLORS.map((c) => (
              <button key={c} role="radio" aria-checked={look.color === c} aria-label={c} className={`be-swatch${look.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => set({ color: c })} />
            ))}
          </div>
          {row('finish', BUDDY_FINISHES, 'Finish')}
          {row('face', BUDDY_FACES, 'Face')}
          {row('hat', BUDDY_HATS, 'Hat')}
          {row('glasses', BUDDY_GLASSES, 'Glasses')}
          <div className="be-row" role="group" aria-label="Extras" data-label="Extras">
            {(['headphones', 'bowTie'] as const).map((k) => (
              <button key={k} role="checkbox" aria-checked={look[k]} className={`pp-tile${look[k] ? ' on' : ''}`} title={nameOf(k)} aria-label={nameOf(k)} onClick={() => set({ [k]: !look[k] })}>
                <Buddy look={{ ...look, style: 'buddy', [k]: true }} size={40} />
              </button>
            ))}
          </div>
          {worn && (
            <div className="be-row colors" role="radiogroup" aria-label="What it wears" data-label="What it wears">
              {BUDDY_ACCESSORY_COLORS.map((c) => (
                <button
                  key={c}
                  role="radio"
                  aria-checked={look.accessoryColor === c}
                  aria-label={c === 'auto' ? 'Automatic' : c}
                  title={c === 'auto' ? 'Automatic' : undefined}
                  className={`be-swatch${c === 'auto' ? ' auto' : ''}${look.accessoryColor === c ? ' on' : ''}`}
                  style={{ background: c === 'auto' ? 'conic-gradient(#E5484D, #FFC21A, #2FCB7A, #3B82F6, #9A62FF, #E5484D)' : c }}
                  onClick={() => set({ accessoryColor: c })}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
