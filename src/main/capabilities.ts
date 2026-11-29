// What Watson can and can't do on this Mac right now, for "can you…" questions: the capabilities
// tool reads permissions (one helper call), keys and settings, and shows a card with a one-tap fix
// for anything that needs setup. Nothing is guessed: what isn't checked isn't claimed.
import type { CapabilitiesData, CapabilityItem, PermissionStatus, Settings } from '@shared/types'
import { withModes } from '@shared/aiApps'

type Inputs = { settings: Settings; permissions: PermissionStatus | null; helperReady: boolean; hasKey: boolean }

const on = (v: string | boolean | undefined) => v === true || v === 'granted' || v === 'authorized'

export function capabilities({ settings, permissions: p, helperReady, hasKey }: Inputs): { text: string; data: CapabilitiesData } {
  const agents = withModes(settings.agents)
  const items: CapabilityItem[] = [
    { id: 'answers', name: 'Answers', ok: hasKey, detail: hasKey ? 'Claude answers through your API key' : 'Needs your Anthropic API key', ...(hasKey ? {} : { fix: 'settings' as const }) },
    { id: 'voice', name: 'Listening', ok: helperReady && on(p?.microphone) && on(p?.speech), detail: !helperReady ? 'The voice helper isn’t running' : on(p?.microphone) && on(p?.speech) ? 'Microphone and speech recognition are on' : 'Needs the microphone and speech recognition', ...(helperReady && !on(p?.microphone) ? { fix: 'Microphone' as const } : helperReady && !on(p?.speech) ? { fix: 'SpeechRecognition' as const } : {}) },
    { id: 'agents', name: 'Your AI apps', ok: agents.length > 0 && Boolean(p?.accessibility), detail: !agents.length ? 'None turned on' : p?.accessibility ? `Can hand requests to ${agents.map((a) => a.name).join(', ')}` : 'Needs Accessibility to type into them', ...(agents.length && !p?.accessibility ? { fix: 'Accessibility' as const } : !agents.length ? { fix: 'settings' as const } : {}) },
    { id: 'calendar', name: 'Calendar and Reminders', ok: on(p?.calendar) && on(p?.reminders), detail: on(p?.calendar) && on(p?.reminders) ? 'Can read and add events and reminders' : 'Needs access to Calendars and Reminders', ...(on(p?.calendar) ? (on(p?.reminders) ? {} : { fix: 'Reminders' as const }) : { fix: 'Calendars' as const }) },
    { id: 'screen', name: 'Seeing your screen', ok: Boolean(p?.accessibility), detail: p?.accessibility ? `Reads windows${on(p?.screenRecording) ? ' and takes screenshots when asked' : '; screenshots need Screen Recording'}` : 'Needs Accessibility', ...(p?.accessibility ? (on(p?.screenRecording) ? {} : { fix: 'ScreenCapture' as const }) : { fix: 'Accessibility' as const }) },
    { id: 'location', name: 'Where you are', ok: on(p?.location), detail: on(p?.location) ? 'Weather and local answers use this Mac’s location' : settings.homeCity ? `Uses ${settings.homeCity} (set in Settings)` : 'Location Services are off; uses the time zone', ...(on(p?.location) ? {} : { fix: 'LocationServices' as const }) },
  ]
  if (settings.holdKey !== 'off') {
    const fn = settings.holdKey === 'fn'
    const ok = fn ? Boolean(p?.inputMonitoring) : Boolean(p?.accessibility || p?.inputMonitoring)
    items.push({ id: 'hold', name: 'Hold to talk', ok, detail: ok ? `Hold ${fn ? 'Fn' : settings.holdKey === 'rightOption' ? 'Right Option' : 'Right Command'} to talk` : 'Needs Input Monitoring', ...(ok ? {} : { fix: 'InputMonitoring' as const }) })
  }
  const can = items.filter((i) => i.ok).map((i) => `${i.name}: ${i.detail}`)
  const cannot = items.filter((i) => !i.ok).map((i) => `${i.name}: ${i.detail} (needs setup; the card has a fix button)`)
  const text = [
    `Watson can do now: ${can.join('; ') || 'nothing yet'}.`,
    cannot.length ? `Needs setup: ${cannot.join('; ')}.` : '',
    'Always: timers, alarms, automations, widgets, notes, music, files, opening apps; never: buying, trading or moving money, or sending anything without the user’s OK.',
    'The user sees this as a card. Answer the question in one or two sentences; for something that needs setup, say it needs setup and that the card has the fix.',
  ]
    .filter(Boolean)
    .join('\n')
  return { text, data: { items } }
}
