// Which first-run setup steps to show, in order. Pure (no Electron) so it can be unit-tested.
// Permissions are one step (`permissions`), a row per permission the user's answers need; it appears only while one
// of them isn't granted, so anything already allowed is never asked. The list is worked out again after every answer.
import type { PermissionStatus } from '../shared/types'

export type PermKey = 'microphone' | 'speech' | 'accessibility' | 'calendar' | 'screen' | 'location'
/** A row of the permissions step (one or two macOS permissions that go together). */
export type PermStepId = 'perm-voice' | 'perm-accessibility' | 'perm-calendar' | 'perm-location' | 'perm-screen'
export const ROWS: PermStepId[] = ['perm-voice', 'perm-accessibility', 'perm-calendar', 'perm-location', 'perm-screen']

/** Every step there can be, in the order they are asked. */
export const ORDER = ['intro', 'address', 'name', 'voice', 'look', 'purpose', 'key', 'talk', 'wake', 'apps', 'agent', 'music', 'permissions'] as const
export type StepId = (typeof ORDER)[number]

type Field = keyof PermissionStatus

/** What each permission row asks macOS for, which fields say it is on, and their System Settings panes. */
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

export const isPermRow = (id: string): id is PermStepId => id in PERM_STEPS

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
  /** What the user said they'll use Watson for (null = not answered yet: every permission may still be asked). */
  purposes?: Purpose[] | null
  /** Music apps on this Mac (the music step only when there is a choice). */
  musicApps?: number
  /** Watson lives in the notch: the personal agent's door sits beside his face there, so setup offers one. */
  notch?: boolean
}

/** "What will you use me for?": each purpose names the permissions it needs, so only those are asked. */
export type Purpose = 'calendar' | 'apps' | 'screen' | 'local'
export const PURPOSES: { value: Purpose; label: string; sub: string }[] = [
  { value: 'calendar', label: 'My day', sub: 'Calendar, reminders, timers, the daily brief' },
  { value: 'apps', label: 'Work in my apps', sub: 'Hand off to my AIs, type, use menus, arrange windows, read notifications' },
  { value: 'screen', label: 'Questions about my screen', sub: 'Homework, a page, a chart, desktop widgets' },
  { value: 'local', label: 'Weather and nearby', sub: 'Local weather and answers about where I am' },
]

/** What each permission is used for, in the user's terms (the row's tooltip). */
export const USED_FOR: Record<PermStepId, string> = {
  'perm-voice': 'So you can talk to me and dictate anywhere. Both stay on this Mac.',
  'perm-accessibility': 'To hand off to your AIs, type and use menus in your apps, arrange windows and read notifications.',
  'perm-calendar': 'For your day: events, reminders and the daily brief.',
  'perm-location': 'For local weather and answers about where you are (roughly, never your exact spot).',
  'perm-screen': 'For questions about what’s on your screen and your desktop widgets. macOS calls it Screen Recording; nothing is recorded.',
}

/** The permission rows these answers need, in order (granted or not). */
export function wantedRows(i: PlanInput): PermStepId[] {
  const wants = (p: Purpose) => !i.purposes || i.purposes.includes(p)
  const want: Record<PermStepId, boolean> = {
    'perm-voice': true,
    'perm-accessibility': i.agentsPicked || Boolean(i.purposes?.includes('apps')),
    'perm-calendar': wants('calendar'),
    'perm-location': wants('local'),
    'perm-screen': wants('screen'),
  }
  return ROWS.filter((r) => want[r])
}

/** The rows still to turn on (none when the helper couldn't be asked: Settings has them). */
export function rowsToAsk(i: PlanInput): PermStepId[] {
  if (!i.perms) return []
  return wantedRows(i).filter((r) => missingFor(r, i.perms).length > 0)
}

export function planSetup(i: PlanInput): StepId[] {
  const show: Record<StepId, boolean> = {
    intro: true,
    address: true,
    // Watson has no voice of his own any more (the mission: the notch for your agents), so no voice, talk-mode or
    // "Hey Watson" steps: the defaults stand and Settings still has them.
    voice: false,
    look: true,
    name: i.wantsName,
    key: !i.hasApiKey,
    talk: false,
    wake: false,
    apps: i.hasAppChoices,
    purpose: true,
    // Personal agents sit beside Watson in every shape (in the notch, or as little islands beside the pill/circle).
    agent: true,
    music: (i.musicApps ?? 0) > 1,
    permissions: rowsToAsk(i).length > 0,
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
