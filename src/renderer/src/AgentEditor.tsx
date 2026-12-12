// A personal agent, made yours: the pencil on an agent in Today's header opens this sheet. It works like Watson's face
// editor: the agent big up top, then one group per choice, each choice a tile of the agent wearing it, saved the moment
// it's picked (the notch, the dashboard tab and Today follow at once). First its real logo or a buddy; a buddy then has
// its type, colour, finish, face, hat, glasses, headphones/bow tie and their colour. The stage's buddy is live: it
// breathes, blinks and hops when you poke it.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { Settings } from '@shared/types'
import { BUDDY_ACCESSORY_COLORS, BUDDY_COLORS, BUDDY_FACES, BUDDY_FINISHES, BUDDY_GLASSES, BUDDY_HATS, BUDDY_TYPES, cleanLook, nameOf, withType, type BuddyLook } from '@shared/buddy'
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
            {buddy ? <Buddy look={look} size={96} live /> : <AgentMark name={p.mark} size={76} />}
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
            <Group title="Type">
              {BUDDY_TYPES.map((v) => (
                <Tile key={v} label={nameOf(v)} on={look.type === v} onPick={() => void set(withType(look, v))}>
                  {wearing(withType(look, v))}
                </Tile>
              ))}
            </Group>
            <Group title="Colour" swatches>
              {BUDDY_COLORS.map((c) => (
                <button key={c} role="radio" aria-checked={look.color === c} aria-label={c} title={c} className={`ae-swatch${look.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => void set({ color: c })} />
              ))}
            </Group>
            <Group title="Finish">
              {BUDDY_FINISHES.map((v) => (
                <Tile key={v} label={nameOf(v)} on={look.finish === v} onPick={() => void set({ finish: v })}>
                  {wearing({ finish: v })}
                </Tile>
              ))}
            </Group>
            <Group title="Face">
              {BUDDY_FACES.map((v) => (
                <Tile key={v} label={nameOf(v)} on={look.face === v} onPick={() => void set({ face: v })}>
                  {wearing({ face: v })}
                </Tile>
              ))}
            </Group>
            <Group title="Hat">
              {BUDDY_HATS.map((v) => (
                <Tile key={v} label={nameOf(v)} on={look.hat === v} onPick={() => void set({ hat: v })}>
                  {wearing({ hat: v })}
                </Tile>
              ))}
            </Group>
            <Group title="Glasses">
              {BUDDY_GLASSES.map((v) => (
                <Tile key={v} label={nameOf(v, true)} on={look.glasses === v} onPick={() => void set({ glasses: v })}>
                  {wearing({ glasses: v })}
                </Tile>
              ))}
            </Group>
            <Group title="Extras" multi>
              <Tile label="Headphones" on={look.headphones} onPick={() => void set({ headphones: !look.headphones })} check>
                {wearing({ headphones: true })}
              </Tile>
              <Tile label="Bow tie" on={look.bowTie} onPick={() => void set({ bowTie: !look.bowTie })} check>
                {wearing({ bowTie: true })}
              </Tile>
            </Group>
            {(look.hat !== 'none' || look.glasses !== 'none' || look.headphones || look.bowTie) && (
              <Group title="What it wears" swatches>
                {BUDDY_ACCESSORY_COLORS.map((c) => (
                  <button
                    key={c}
                    role="radio"
                    aria-checked={look.accessoryColor === c}
                    aria-label={c === 'auto' ? 'Automatic' : c}
                    title={c === 'auto' ? 'Automatic' : c}
                    className={`ae-swatch${c === 'auto' ? ' auto' : ''}${look.accessoryColor === c ? ' on' : ''}`}
                    style={{ background: c === 'auto' ? `conic-gradient(#E5484D, #FFC21A, #2FCB7A, #3B82F6, #9A62FF, #E5484D)` : c }}
                    onClick={() => void set({ accessoryColor: c })}
                  />
                ))}
              </Group>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}

function Group({ title, swatches, multi, children }: { title: string; swatches?: boolean; multi?: boolean; children: ReactNode }) {
  return (
    <section className="fe-group" aria-label={title}>
      <h4>{title}</h4>
      <div className={swatches ? 'ae-swatches' : 'fe-tiles'} role={multi ? 'group' : 'radiogroup'} aria-label={title}>
        {children}
      </div>
    </section>
  )
}

function Tile({ label, on, wide, check, onPick, children }: { label: string; on: boolean; wide?: boolean; check?: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button className={`fe-tile${on ? ' on' : ''}${wide ? ' ae-wide' : ''}`} role={check ? 'checkbox' : 'radio'} aria-checked={on} aria-label={label} title={label} onClick={onPick}>
      {children}
    </button>
  )
}
