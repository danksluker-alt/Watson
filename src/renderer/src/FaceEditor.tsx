// Watson, made yours: the face's pen on Today opens this sheet. Head colour, a hat, the eyes' colour and the voice,
// each saved the moment it's picked (every window's face follows at once); the big face up top shows it live.
import { useEffect, useState } from 'react'
import type { FaceExtra, FaceHat, FaceShell, Settings } from '@shared/types'
import { CHARACTERS, type VoiceCharacter } from '@shared/voiceCharacters'
import { Mascot } from './components/Mascot'
import type { Mood } from '@shared/mascot'
import { Sheet } from './TodaySheets'

export const SHELLS: { id: FaceShell; label: string; colour: string }[] = [
  { id: 'cream', label: 'Cream', colour: '#ece4cf' },
  { id: 'white', label: 'White', colour: '#f7f8fb' },
  { id: 'graphite', label: 'Graphite', colour: '#55595f' },
  { id: 'sky', label: 'Sky', colour: '#9fcbf7' },
  { id: 'mint', label: 'Mint', colour: '#a9e5c6' },
  { id: 'rose', label: 'Rose', colour: '#f6b9c6' },
  { id: 'gold', label: 'Gold', colour: '#f2cf72' },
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

        <section className="fe-group" aria-label="Head colour">
          <h4>Head</h4>
          <div className="fe-swatches" role="radiogroup">
            {SHELLS.map((x) => (
              <button
                key={x.id}
                role="radio"
                aria-checked={(s.faceShell ?? 'cream') === x.id}
                className={(s.faceShell ?? 'cream') === x.id ? 'fe-swatch on' : 'fe-swatch'}
                style={{ background: x.colour }}
                title={x.label}
                aria-label={x.label}
                onClick={() => void save({ faceShell: x.id })}
              />
            ))}
          </div>
        </section>

        <section className="fe-group" aria-label="Hat">
          <h4>Hat</h4>
          <div className="fe-chips" role="radiogroup">
            {HATS.map((x) => (
              <button key={x.id} role="radio" aria-checked={(s.faceHat ?? 'none') === x.id} className={(s.faceHat ?? 'none') === x.id ? 'fe-chip on' : 'fe-chip'} onClick={() => void save({ faceHat: x.id }, x.id === 'none' ? 'rest' : 'hello')}>
                {x.label}
              </button>
            ))}
          </div>
        </section>

        <section className="fe-group" aria-label="Extras">
          <h4>Extras</h4>
          <div className="fe-chips">
            {EXTRAS.map((x) => {
              const on = (s.faceExtras ?? []).includes(x.id)
              return (
                <button key={x.id} role="checkbox" aria-checked={on} className={on ? 'fe-chip on' : 'fe-chip'} onClick={() => void save({ faceExtras: on ? (s.faceExtras ?? []).filter((e) => e !== x.id) : [...(s.faceExtras ?? []), x.id] }, on ? 'rest' : 'hello')}>
                  {x.label}
                </button>
              )
            })}
          </div>
        </section>

        <section className="fe-group" aria-label="Eyes">
          <h4>Eyes</h4>
          <div className="fe-chips" role="radiogroup">
            {EYES.map((x) => (
              <button key={x.id} role="radio" aria-checked={(s.faceFinish ?? 'phosphor') === x.id} className={(s.faceFinish ?? 'phosphor') === x.id ? 'fe-chip on' : 'fe-chip'} onClick={() => void save({ faceFinish: x.id }, 'eager')}>
                <i className="fe-dot" style={{ background: x.colour }} />
                {x.label}
              </button>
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
