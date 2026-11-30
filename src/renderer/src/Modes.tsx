// The dashboard's Modes tab: starters that give Watson a job for a while (Study Buddy, Quiz Night…),
// each with the orb in its own shape and colour, plus your own modes, shared as small JSON files.
import { useEffect, useState } from 'react'
import type { Mode } from '@shared/modes'
import type { UIState } from '@shared/types'
import { Orb } from './components/Orb'
import { Close, Plus } from './components/Icons'

export function ModesPage({ s }: { s: UIState | null }) {
  const [list, setList] = useState<Mode[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [making, setMaking] = useState(false)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    const load = () =>
      void window.watson.modes().then((r) => {
        setList(r.modes)
        setActive(r.active)
      })
    load()
    return window.watson.onModes(load)
  }, [])
  // The pill's mode is the truth (a voice switch changes it too).
  const on = s ? (s.mode?.id ?? null) : active

  const flash = (t: string) => {
    setNote(t)
    setTimeout(() => setNote((x) => (x === t ? null : x)), 5000)
  }
  const save = async () => {
    const r = await window.watson.saveMode(name, desc)
    if (!r.ok) return flash(r.error ?? 'Couldn’t save it.')
    setMaking(false)
    setName('')
    setDesc('')
  }
  const add = async () => {
    const r = await window.watson.importMode()
    if (r.ok) flash(`Added ${r.name}.`)
    else if (r.error) flash(r.error)
  }

  return (
    <div className="modes-page">
      <div className="modes-grid">
        {list.map((m) => {
          const isOn = on === m.id
          return (
            <section key={m.id} className={`mode-card${isOn ? ' on' : ''}`} data-mode-id={m.id} style={{ ['--mode' as string]: m.color }}>
              <div className="mode-orb">
                <Orb phase={isOn ? 'speaking' : 'idle'} size={52} area={{ shape: m.shape, color: m.color }} hold />
              </div>
              <div className="mode-name">{m.name}</div>
              <div className="mode-desc">{m.description}</div>
              <div className="mode-actions">
                <button className={isOn ? 'btn small' : 'btn small primary'} onClick={() => (isOn ? window.watson.stopMode() : window.watson.startMode(m.id))}>
                  {isOn ? 'Stop' : 'Start'}
                </button>
                {m.custom && (
                  <>
                    <button className="btn small ghost" onClick={() => void window.watson.exportMode(m.id).then((ok) => ok && flash(`Saved ${m.name} as a file to share.`))}>
                      Share
                    </button>
                    <button className="icon-btn mode-remove" aria-label={`Remove ${m.name}`} title="Remove" onClick={() => window.watson.removeMode(m.id)}>
                      <Close size={10} />
                    </button>
                  </>
                )}
              </div>
            </section>
          )
        })}
        {making ? (
          <section className="mode-card new editing">
            <input className="mode-input" placeholder="Name" maxLength={40} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            <textarea className="mode-input" placeholder="What should Watson do in this mode?" rows={4} value={desc} onChange={(e) => setDesc(e.target.value)} />
            <div className="mode-actions">
              <button className="btn small ghost" onClick={() => setMaking(false)}>
                Cancel
              </button>
              <button className="btn small primary" disabled={!desc.trim()} onClick={() => void save()}>
                Save
              </button>
            </div>
          </section>
        ) : (
          <section className="mode-card new">
            <button className="mode-new" onClick={() => setMaking(true)}>
              <span className="mode-new-icon">
                <Plus size={14} />
              </span>
              <span className="mode-name">Your own</span>
              <span className="mode-desc">Describe a mode in your words.</span>
            </button>
            <button className="btn small ghost mode-import" onClick={() => void add()}>
              Add from file…
            </button>
          </section>
        )}
      </div>
      {note && <div className="modes-note">{note}</div>}
    </div>
  )
}
