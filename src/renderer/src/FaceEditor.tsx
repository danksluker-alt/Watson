// Watson, made yours: the face's pen on Today opens this sheet. Head colour, a hat, the eyes' colour and the voice,
// each saved the moment it's picked (every window's face follows at once); the big face up top shows it live.
import { useEffect, useState } from 'react'
import type { FaceExtra, FaceHat, FaceShell, Settings } from '@shared/types'
import { CHARACTERS, type VoiceCharacter } from '@shared/voiceCharacters'
import { Mascot } from './components/Mascot'
import type { Mood } from '@shared/mascot'
import { Sheet } from './TodaySheets'

export const SHELLS: { id: FaceShell; label: string }[] = [
  { id: 'cream', label: 'Cream' },
  { id: 'white', label: 'White' },
  { id: 'graphite', label: 'Graphite' },
  { id: 'sky', label: 'Sky' },
  { id: 'mint', label: 'Mint' },
  { id: 'rose', label: 'Rose' },
  { id: 'fluffy', label: 'Fluffy' },
  { id: 'rust', label: 'Rusty metal' },
  { id: 'armor', label: 'Scratched armour' },
  { id: 'gold', label: 'Polished gold' },
]
export const HATS: { id: FaceHat; label: string }[] = [
  { id: 'none', label: 'No hat' },
  { id: 'beanie', label: 'Beanie' },
  { id: 'cap', label: 'Cap' },
  { id: 'top', label: 'Top hat' },
  { id: 'santa', label: 'Santa hat' },
  { id: 'crown', label: 'Crown' },
  { id: 'headphones', label: 'Headphones' },
]
export const EXTRAS: { id: FaceExtra; label: string }[] = [
  { id: 'mustache', label: 'Mustache' },
  { id: 'lashes', label: 'Eyelashes' },
  { id: 'cheeks', label: 'Rosy cheeks' },
  { id: 'bow', label: 'Bow' },
]
const EYES: { id: Settings['faceFinish']; label: string; colour: string }[] = [
  { id: 'phosphor', label: 'Green', colour: '#5dff9a' },
  { id: 'amber', label: 'Amber', colour: '#ffb84d' },
  { id: 'classic', label: 'Blue', colour: '#7fb6ff' },
]

export function FaceEditor({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<Settings | null>(null)
  // A change makes him react (a little hello), then back to rest.
  const [mood, setMood] = useState<Mood>('hello')
  useEffect(() => {
    void window.watson.getSettings().then(setS)
  }, [])
  useEffect(() => {
    if (mood === 'rest') return
    const t = setTimeout(() => setMood('rest'), 1300)
    return () => clearTimeout(t)
  }, [mood])
  const save = async (patch: Partial<Settings>, react: Mood = 'done') => {
    setS(await window.watson.setSettings(patch))
    setMood(react)
  }
  if (!s) return null
  const character = s.voiceCharacter ?? 'watson'
  return (
    <Sheet title="Make Watson yours" onClose={onClose} label="Edit Watson">
      <div className="face-editor">
        <div className="face-stage" data-shell={s.faceShell}>
          <Mascot mood={mood} size={96} finish={s.faceFinish ?? 'phosphor'} />
        </div>

        <section className="fe-group" aria-label="Head">
          <h4>Head</h4>
          <div className="fe-tiles" role="radiogroup">
            {SHELLS.map((x) => (
              <Tile key={x.id} label={x.label} on={(s.faceShell ?? 'cream') === x.id} onPick={() => void save({ faceShell: x.id })}>
                <Mascot mood="rest" size={40} still finish={s.faceFinish ?? 'phosphor'} shell={x.id} hat="none" extras={[]} />
              </Tile>
            ))}
          </div>
        </section>

        <section className="fe-group" aria-label="Hat">
          <h4>Hat</h4>
          <div className="fe-tiles" role="radiogroup">
            {HATS.map((x) => (
              <Tile key={x.id} label={x.label} on={(s.faceHat ?? 'none') === x.id} onPick={() => void save({ faceHat: x.id }, x.id === 'none' ? 'rest' : 'hello')}>
                <Mascot mood="rest" size={34} still finish={s.faceFinish ?? 'phosphor'} shell={s.faceShell ?? 'cream'} hat={x.id} extras={[]} />
              </Tile>
            ))}
          </div>
        </section>

        <section className="fe-group" aria-label="Extras">
          <h4>Extras</h4>
          <div className="fe-tiles">
            {EXTRAS.map((x) => {
              const on = (s.faceExtras ?? []).includes(x.id)
              return (
                <Tile key={x.id} label={x.label} on={on} check onPick={() => void save({ faceExtras: on ? (s.faceExtras ?? []).filter((e) => e !== x.id) : [...(s.faceExtras ?? []), x.id] }, on ? 'rest' : 'hello')}>
                  <Mascot mood="rest" size={46} still finish={s.faceFinish ?? 'phosphor'} shell={s.faceShell ?? 'cream'} hat="none" extras={[x.id]} />
                </Tile>
              )
            })}
          </div>
        </section>

        <section className="fe-group" aria-label="Eyes">
          <h4>Eyes</h4>
          <div className="fe-tiles" role="radiogroup">
            {EYES.map((x) => (
              <Tile key={x.id} label={`${x.label} eyes`} on={(s.faceFinish ?? 'phosphor') === x.id} onPick={() => void save({ faceFinish: x.id }, 'eager')}>
                <Mascot mood="rest" size={40} still finish={x.id} shell={s.faceShell ?? 'cream'} hat="none" extras={[]} />
              </Tile>
            ))}
          </div>
        </section>

        <section className="fe-group" aria-label="Voice">
          <h4>Voice</h4>
          <div className="fe-voices" role="radiogroup">
            {(Object.keys(CHARACTERS) as VoiceCharacter[]).map((k) => (
              <div key={k} className={character === k ? 'fe-voice on' : 'fe-voice'}>
                <button className="fe-voice-pick" role="radio" aria-checked={character === k} onClick={() => void save({ voiceCharacter: k }, 'speak')}>
                  <b>{CHARACTERS[k].name}</b>
                  <span>{CHARACTERS[k].sub}</span>
                </button>
                <button className="fe-play" aria-label={`Hear ${CHARACTERS[k].name}`} title="Hear it" onClick={() => window.watson.previewCharacter(k)}>
                  <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
                    <path d="M4.5 2.8v10.4l8.5-5.2z" fill="currentColor" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        </section>

        <label className="fe-toggle">
          <span>Show his face in the pill and the notch</span>
          <button role="switch" aria-checked={s.mascot !== false} className={s.mascot !== false ? 'toggle on' : 'toggle'} onClick={() => void save({ mascot: !(s.mascot !== false) }, 'rest')} />
        </label>
      </div>
    </Sheet>
  )
}

/** One option shown as Watson wearing it; the name is the tooltip and what a screen reader says. */
function Tile({ label, on, check, onPick, children }: { label: string; on: boolean; check?: boolean; onPick: () => void; children: React.ReactNode }) {
  return (
    <button className={on ? 'fe-tile on' : 'fe-tile'} role={check ? 'checkbox' : 'radio'} aria-checked={on} aria-label={label} title={label} onClick={onPick}>
      {children}
    </button>
  )
}
