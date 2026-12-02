// Which first-run setup steps to show, in order. Pure (no Electron) so it can be unit-tested.
// A permission step appears only while that permission isn't granted, so anything already allowed
// is never asked; the list is worked out again after every answer.
import type { PermissionStatus } from '../shared/types'

export type PermKey = 'microphone' | 'speech' | 'accessibility' | 'calendar' | 'screen' | 'location'
export type PermStepId = 'perm-voice' | 'perm-accessibility' | 'perm-calendar' | 'perm-location' | 'perm-screen'

/** Every step there can be, in the order they are asked. */
export const ORDER = ['intro', 'address', 'name', 'voice', 'look', 'key', 'perm-voice', 'talk', 'wake', 'apps', 'perm-accessibility', 'perm-calendar', 'perm-location', 'perm-screen'] as const
export type StepId = (typeof ORDER)[number]

type Field = keyof PermissionStatus

/** What each permission step asks macOS for, which fields say it is on, and their System Settings panes. */
export const PERM_STEPS: Record<PermStepId, { asks: PermKey[]; fields: { field: Field; pane: string; name: string }[]; essential?: boolean; restart?: boolean }> = {
  'perm-voice': {
    asks: ['microphone', 'speech'],
    fields: [
      { field: 'microphone', pane: 'Microphone', name: 'Microphone' },
      { field: 'speech', pane: 'SpeechRecognition', name: 'Speech Recognition' },
    ],
    essential: true,
  },
  'perm-accessibility': { asks: ['accessibility'], fields: [{ field: 'accessibility', pane: 'Accessibility', name: 'Accessibility' }] },
  'perm-calendar': {
    asks: ['calendar'],
    fields: [
      { field: 'calendar', pane: 'Calendars', name: 'Calendars' },
      { field: 'reminders', pane: 'Reminders', name: 'Reminders' },
    ],
  },
  'perm-location': { asks: ['location'], fields: [{ field: 'location', pane: 'LocationServices', name: 'Location Services' }] },
  // macOS often applies Screen Recording only after the app is reopened.
  'perm-screen': { asks: ['screen'], fields: [{ field: 'screenRecording', pane: 'ScreenCapture', name: 'Screen Recording' }], restart: true },
}

export const isPermStep = (id: string): id is PermStepId => id in PERM_STEPS

export const granted = (v: string | boolean | undefined) => v === true || v === 'granted'

/** The permissions of a step that aren't on yet (all of them when the status is unknown). */
export function missingFor(id: PermStepId, perms: PermissionStatus | null): { field: Field; pane: string; name: string }[] {
  return PERM_STEPS[id].fields.filter((f) => !perms || !granted(perms[f.field]))
}

export type PlanInput = {
  hasApiKey: boolean
  /** Null when the helper couldn't be asked: permission steps are left out (Settings has them). */
  perms: PermissionStatus | null
  /** There are assistants to choose from. */
  hasAppChoices: boolean
  /** "By my name" was chosen. */
  wantsName: boolean
  /** Some AI assistant was picked (hand-offs need Accessibility). */
  agentsPicked: boolean
}

export function planSetup(i: PlanInput): StepId[] {
  const need = (id: PermStepId) => Boolean(i.perms) && missingFor(id, i.perms).length > 0
  const show: Record<StepId, boolean> = {
    intro: true,
    address: true,
    voice: true,
    look: true,
    name: i.wantsName,
    key: !i.hasApiKey,
    'perm-voice': need('perm-voice'),
    talk: true,
    wake: true,
    apps: i.hasAppChoices,
    'perm-accessibility': i.agentsPicked && need('perm-accessibility'),
    'perm-calendar': need('perm-calendar'),
    'perm-location': need('perm-location'),
    'perm-screen': need('perm-screen'),
  }
  return ORDER.filter((id) => show[id])
}

/** The first planned step at or after `from` in the setup order (resuming after a restart). */
export function stepFrom(plan: StepId[], from: string | undefined): StepId | undefined {
  const at = ORDER.indexOf(from as StepId)
  if (at < 0) return plan[0]
  return plan.find((id) => ORDER.indexOf(id) >= at)
}

/** The planned step that comes after `current`. */
export function stepAfter(plan: StepId[], current: StepId): StepId | undefined {
  const at = ORDER.indexOf(current)
  return plan.find((id) => ORDER.indexOf(id) > at)
}
