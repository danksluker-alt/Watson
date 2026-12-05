// A personal agent, made yours: the pencil on an agent in Today's header opens this sheet. It works like Watson's face
// editor: the agent big up top, then one group per choice, each choice a tile of the agent wearing it, saved the moment
// it's picked (the notch, the dashboard tab and Today follow at once). First its real logo or a buddy; a buddy then has
// its shape, colour, texture, eyes, eye colour and an extra.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { Settings } from '@shared/types'
import { BUDDY_COLORS, BUDDY_EXTRAS, BUDDY_EYE_COLORS, BUDDY_EYES, BUDDY_NAMES, BUDDY_SHAPES, BUDDY_TEXTURES, cleanLook, eyeInk, type BuddyLook } from '@shared/buddy'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Sheet } from './TodaySheets'

export function AgentEditor({ agent, onClose }: { agent: string; onClose: () => void }) {
  const [s, setS] = useState<Settings | null>(null)
  // A change gives the big preview a little hop.
  const [hop, setHop] = useState(0)
  useEffect(() => {
    void window.watson.getSettings().then(setS)
  }, [])
  const p = partnerOf(agent)
  if (!s || !p) return null
  const look = cleanLook(s.partnerLooks?.[agent], agent)
  const set = async (patch: Partial<BuddyLook>) => {
    setS(await window.watson.setSettings({ partnerLooks: { ...(s.partnerLooks ?? {}), [agent]: { ...look, ...patch } } }))
    setHop((n) => n + 1)
  }
  const buddy = look.style === 'buddy'
  const wearing = (patch: Partial<BuddyLook>, size = 40) => <Buddy look={{ ...look, style: 'buddy', ...patch }} size={size} />

  return (
    <Sheet title={`Make ${p.name} yours`} onClose={onClose} label={`Edit ${p.name}`}>
      <div className="face-editor agent-editor" style={{ '--tint': p.tint } as CSSProperties}>
        <div className="face-stage agent-stage">
          <span key={hop} className={hop ? 'agent-stage-hop' : undefined}>
            {buddy ? <Buddy look={look} size={96} /> : <AgentMark name={p.mark} size={76} />}
          </span>
        </div>

        <Group title="Look">
          <Tile label="Logo" on={!buddy} onPick={() => void set({ style: 'logo' })} wide>
            <AgentMark name={p.mark} size={34} />
            <span>Logo</span>
          </Tile>
          <Tile label="Buddy" on={buddy} onPick={() => void set({ style: 'buddy' })} wide>
            <Buddy look={{ ...look, style: 'buddy' }} size={40} agentMark={p.mark} />
            <span>Buddy</span>
          </Tile>
        </Group>

        {buddy && (
          <>
            <Group title="Shape">
              {BUDDY_SHAPES.map((v) => (
                <Tile key={v} label={BUDDY_NAMES[v]} on={look.shape === v} onPick={() => void set({ shape: v })}>
                  {wearing({ shape: v })}
                </Tile>
              ))}
            </Group>
            <Group title="Colour" swatches>
              {BUDDY_COLORS.map((c) => (
                <button key={c} role="radio" aria-checked={look.color === c} aria-label={c} title={c} className={`ae-swatch${look.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => void set({ color: c })} />
              ))}
            </Group>
            <Group title="Texture">
              {BUDDY_TEXTURES.map((v) => (
                <Tile key={v} label={BUDDY_NAMES[v]} on={look.texture === v} onPick={() => void set({ texture: v })}>
                  {wearing({ texture: v })}
                </Tile>
              ))}
            </Group>
            <Group title="Eyes">
              {BUDDY_EYES.map((v) => (
                <Tile key={v} label={BUDDY_NAMES[v]} on={look.eyes === v} onPick={() => void set({ eyes: v })}>
                  {wearing({ eyes: v })}
                </Tile>
              ))}
            </Group>
            <Group title="Eye colour" swatches>
              {BUDDY_EYE_COLORS.map((c) => (
                <button
                  key={c}
                  role="radio"
                  aria-checked={look.eyeColor === c}
                  aria-label={c === 'auto' ? 'Automatic' : c}
                  title={c === 'auto' ? 'Automatic' : c}
                  className={`ae-swatch${look.eyeColor === c ? ' on' : ''}`}
                  style={{ background: c === 'auto' ? `linear-gradient(135deg, ${look.color} 50%, ${eyeInk({ ...look, eyeColor: 'auto' })} 50%)` : c }}
                  onClick={() => void set({ eyeColor: c })}
                />
              ))}
            </Group>
            <Group title="Extra">
              {BUDDY_EXTRAS.map((v) => (
                <Tile key={v} label={BUDDY_NAMES[v]} on={look.extra === v} onPick={() => void set({ extra: v })}>
                  {wearing({ extra: v })}
                </Tile>
              ))}
            </Group>
          </>
        )}
      </div>
    </Sheet>
  )
}

function Group({ title, swatches, children }: { title: string; swatches?: boolean; children: ReactNode }) {
  return (
    <section className="fe-group" aria-label={title}>
      <h4>{title}</h4>
      <div className={swatches ? 'ae-swatches' : 'fe-tiles'} role="radiogroup" aria-label={title}>
        {children}
      </div>
    </section>
  )
}

function Tile({ label, on, wide, onPick, children }: { label: string; on: boolean; wide?: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button className={`fe-tile${on ? ' on' : ''}${wide ? ' ae-wide' : ''}`} role="radio" aria-checked={on} aria-label={label} title={label} onClick={onPick}>
      {children}
    </button>
  )
}
