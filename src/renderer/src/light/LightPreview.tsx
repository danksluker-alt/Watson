// Every light mode on a small sample island, playing on its own: the Settings preview and the
// #lights page (scripts/record-lights.mjs films it). Its pretend voice level ticks only while shown.
import { useEffect, useState } from 'react'
import { LIGHT_MODES, type LightMode } from '@shared/light'
import { Light } from './Light'
import type { LightIntensity } from './tokens'
import { Mascot } from '../components/Mascot'
import { BatteryBars, DotClock } from '../components/Readouts'

const LABEL: Record<LightMode, string> = {
  idle: 'At rest',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  working: 'AI working',
  approve: 'Needs your OK',
  done: 'Done',
  error: 'Error',
  notice: 'Answer waiting',
  watch: 'An agent is controlling your Mac',
}
// What the island says in each state, as in the app: listening, thinking and speaking are the wide bar.
const PILL_TEXT: Partial<Record<LightMode, string>> = {
  listening: 'How tall is the Eiffel Tower',
  thinking: 'Checking the weather in Lisbon',
  speaking: 'It’s 71° and mostly sunny',
  working: 'Claude · 0:42',
  approve: 'Claude · needs your OK',
  done: 'Claude answered',
  notice: 'Claude answered · tap to hear',
  error: 'Couldn’t reach Claude',
  watch: 'Skydive is controlling your Mac',
}
/** One-shot lights replay every few seconds in the preview. */
const ONE_SHOT = new Set<LightMode>(['done', 'error', 'notice'])

/** A wandering pretend voice level, like someone talking. */
function useFakeLevel(on: boolean) {
  const [lvl, setLvl] = useState(0)
  useEffect(() => {
    if (!on) return
    let t = 0
    const id = setInterval(() => {
      t += 1
      const syllable = Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 0.23 + 1))
      setLvl(Math.min(1, 0.15 + syllable * 0.85 + Math.random() * 0.1))
    }, 90)
    return () => clearInterval(id)
  }, [on])
  return lvl
}

export function SampleIsland({ mode, intensity, big, circle, notch }: { mode: LightMode; intensity?: LightIntensity; big?: boolean; circle?: boolean; notch?: boolean }) {
  const [round, setRound] = useState(0)
  useEffect(() => {
    if (!ONE_SHOT.has(mode)) return
    const id = setInterval(() => setRound((r) => r + 1), 2600)
    return () => clearInterval(id)
  }, [mode])
  const level = useFakeLevel(mode === 'listening' || mode === 'speaking')
  const text = circle || notch ? undefined : PILL_TEXT[mode]
  return (
    <div className={`sample-island${big ? ' big' : ''}${notch ? ' notch' : text ? '' : ' circle'}`}>
      <Light key={ONE_SHOT.has(mode) ? round : 0} mode={mode} level={level} intensity={intensity} radius={notch ? 18 : 19} round={!text && !notch} notch={notch} />
      <span className="sample-orb" data-mode={mode} />
      {text && <span className="sample-text">{text}</span>}
    </div>
  )
}

export function LightPreview({ intensity }: { intensity?: LightIntensity }) {
  return (
    <div className="light-preview">
      {LIGHT_MODES.filter((m) => m !== 'idle').map((m) => (
        <div key={m} className="light-preview-cell" data-mode={m}>
          <SampleIsland mode={m} intensity={intensity} />
          <span className="light-preview-label">{LABEL[m]}</span>
        </div>
      ))}
    </div>
  )
}

/** #lights (all modes) or #lights=<mode> (one, large): for review videos. */
export function LightsPage({ only, circle, notch }: { only?: LightMode; circle?: boolean; notch?: boolean }) {
  if ((only as string) === 'status') return <StatusPage />
  return <div className={notch ? 'lights-page notch-stage' : 'lights-page'}>{only ? <SampleIsland mode={only} big={!notch} circle={circle} notch={notch} /> : <LightPreview />}</div>
}

/** #lights=status: the face's corner badges and the notch readouts (battery bars, LED timer), for review shots. */
function StatusPage() {
  return (
    <div className="lights-page status-page">
      {(['wait', 'ok', 'done', 'error'] as const).map((m) => (
        <div key={m} className="sample-island">
          <span className="sample-text">{m}</span>
          <Mascot mood={m} size={26} still badge />
        </div>
      ))}
      <div className="sample-island">
        <span className="sample-text">Connected</span>
        <BatteryBars level={74} />
        <span className="sample-text">74%</span>
      </div>
      <div className="sample-island">
        <BatteryBars level={15} />
        <DotClock text="4:05" />
      </div>
    </div>
  )
}
