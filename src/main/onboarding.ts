// First-run setup, as a short chat in Watson's panel: one question at a time with taps. It is
// scripted here (no API calls). Permissions are asked one by one, right where they are needed.
// Every step can be skipped; finishing (or closing the panel) sets `onboarded`.
import type { AgentTarget, PermissionStatus, SetupStep, Settings } from '@shared/types'

export type PermKey = 'microphone' | 'speech' | 'accessibility' | 'calendar' | 'screen'

export type SetupDeps = {
  settings: () => Settings
  save: (patch: Partial<Settings>) => void
  hasApiKey: () => boolean
  saveApiKey: (key: string) => void
  /** AI apps found on this Mac that aren't agents yet. */
  foundApps: () => Promise<{ name: string; bundleId: string }[]>
  addApp: (agents: AgentTarget[], app: { name: string; bundleId: string }) => AgentTarget[]
  permissions: () => Promise<PermissionStatus | null>
  /** Ask macOS for one permission (its own prompt, or System Settings if it was answered before). */
  askPermission: (which: PermKey) => Promise<void>
  sampleVoice: () => void
  openWidgets: () => void
  show: (step: SetupStep) => void
  finish: (text: string) => void
}

type Step = Omit<SetupStep, 'index' | 'total'> & { apply?: (values: string[], text: string) => Promise<void> | void }

const granted = (v: string | boolean | undefined) => v === true || v === 'granted'

const PERMS: { key: PermKey; question: string; field: keyof PermissionStatus }[] = [
  { key: 'microphone', question: 'To hear you, I need the microphone.', field: 'microphone' },
  { key: 'speech', question: 'And speech recognition, so I understand you. It runs on this Mac.', field: 'speech' },
  { key: 'accessibility', question: 'To type into your AI apps and read their answers, I need Accessibility.', field: 'accessibility' },
  { key: 'calendar', question: 'Want your calendar and reminders in Watson?', field: 'calendar' },
]

export class Setup {
  active = false
  private steps: Step[] = []
  private at = 0
  private name = ''

  constructor(private deps: SetupDeps) {}

  current(): SetupStep | null {
    const s = this.active ? this.steps[this.at] : undefined
    return s ? this.view(s) : null
  }

  private view(s: Step): SetupStep {
    const { apply: _apply, ...step } = s
    return { ...step, index: this.at, total: this.steps.length }
  }

  async start() {
    const d = this.deps
    const s = d.settings()
    const perms = await d.permissions().catch(() => null)
    const found = await d.foundApps().catch(() => [])
    const perm = (key: PermKey): Step[] => {
      const p = PERMS.find((x) => x.key === key)!
      if (!perms || granted(perms[p.field])) return []
      return [{ id: `perm-${key}`, question: p.question, visual: 'permission', options: [{ value: 'allow', label: 'Allow' }], apply: async (v) => void (v[0] === 'allow' && (await d.askPermission(key))) }]
    }
    const agents = s.agents
    const nameStep: Step = {
      id: 'name',
      question: 'Splendid. And your name?',
      input: { placeholder: 'Your name' },
      options: [{ value: 'ok', label: 'Continue' }],
      apply: (_v, text) => {
        const n = text.trim().slice(0, 40)
        if (!n) return d.save({ address: 'none' })
        this.name = n
        d.save({ userName: n, address: 'name' })
      },
    }
    this.steps = [
      {
        id: 'address',
        question: 'Good day. I’m Watson, at your service. How shall I address you?',
        options: [
          { value: 'sir', label: 'Sir', on: s.address === 'sir' },
          { value: 'maam', label: 'Ma’am', on: s.address === 'maam' },
          { value: 'name', label: 'By name', on: s.address === 'name' },
          { value: 'none', label: 'Neither', on: s.address === 'none' },
        ],
        apply: (v) => {
          const address = (['sir', 'maam', 'name', 'none'] as const).find((a) => a === v[0]) ?? 'sir'
          d.save({ address })
          if (address === 'name') this.insertNext(nameStep)
        },
      },
      {
        id: 'personality',
        question: 'And how would you like me to be?',
        options: [
          { value: 'keep', label: 'Keep me as I am', on: true },
          { value: 'friendly', label: 'Friendly' },
          { value: 'direct', label: 'Straight to the point' },
        ],
        apply: (v) => {
          if (v[0] === 'friendly' || v[0] === 'direct') d.save({ personality: v[0] })
        },
      },
      ...(d.hasApiKey()
        ? []
        : [
            {
              id: 'key',
              question: 'Paste your Anthropic API key. It stays in your Mac’s Keychain.',
              input: { placeholder: 'sk-ant-…', secret: true },
              link: { label: 'Get a key', url: 'https://console.anthropic.com/settings/keys' },
              options: [{ value: 'ok', label: 'Save' }],
              apply: (_v: string[], text: string) => void (text.trim() && d.saveApiKey(text.trim())),
            } satisfies Step,
          ]),
      {
        id: 'voice',
        question: 'Which voice do you like?',
        options: [
          { value: 'male', label: 'Male', on: true },
          { value: 'female', label: 'Female' },
        ],
        apply: (v) => {
          d.save({ voiceGender: v[0] === 'female' ? 'female' : 'male', voiceId: '' })
          d.sampleVoice()
        },
      },
      {
        id: 'talk',
        question: 'When you click me, should I…',
        options: [
          { value: 'review', label: 'Show your words first', on: s.inputMode === 'review' },
          { value: 'live', label: 'Answer right away', on: s.inputMode === 'live' },
        ],
        apply: (v) => d.save({ inputMode: v[0] === 'live' ? 'live' : 'review' }),
      },
      ...perm('microphone'),
      ...perm('speech'),
      {
        id: 'wake',
        question: 'Should I listen for “Hey Watson”?',
        options: [
          { value: 'on', label: 'Yes', on: s.wakeWord },
          { value: 'off', label: 'Not now', on: !s.wakeWord },
        ],
        apply: (v) => d.save({ wakeWord: v[0] === 'on' }),
      },
      {
        id: 'apps',
        question: 'Which AI apps do you use? I can hand things to them.',
        multiple: true,
        options: [
          ...agents.map((a) => ({ value: `agent:${a.id}`, label: a.name, on: a.enabled })),
          ...found.map((a) => ({ value: `app:${a.bundleId}`, label: a.name, on: true })),
        ],
        apply: (v) => {
          let next = agents.map((a) => ({ ...a, enabled: v.includes(`agent:${a.id}`) }))
          for (const a of found) if (v.includes(`app:${a.bundleId}`)) next = d.addApp(next, a)
          const enabled = next.filter((a) => a.enabled)
          const patch: Partial<Settings> = { agents: next }
          if (enabled.length && !enabled.some((a) => a.id === s.defaultAgent)) patch.defaultAgent = enabled[0].id
          d.save(patch)
        },
      },
      ...perm('accessibility'),
      ...perm('calendar'),
      {
        id: 'widgets',
        question: 'Want Canvas or other app widgets in Watson? Put them on your desktop.',
        visual: 'widgets',
        options: [{ value: 'open', label: 'Show me' }],
        apply: async (v) => {
          if (v[0] !== 'open') return
          if (perms && !granted(perms.screenRecording)) await d.askPermission('screen')
          d.openWidgets()
        },
      },
    ]
    this.at = 0
    this.active = true
    d.show(this.view(this.steps[0]))
  }

  /** A tap on the card. `skip` moves on without changing anything. */
  async answer(stepId: string, values: string[], text = '') {
    const step = this.steps[this.at]
    if (!this.active || !step || step.id !== stepId) return
    if (values[0] !== 'skip') {
      try {
        await step.apply?.(values, text)
      } catch (e) {
        console.warn(`[watson] setup step ${step.id}:`, e instanceof Error ? e.message : e)
      }
    }
    this.at++
    if (this.at >= this.steps.length) return this.done()
    this.deps.show(this.view(this.steps[this.at]))
  }

  /** A follow-up question right after the current one (e.g. the name after "By name"). */
  private insertNext(step: Step) {
    if (this.steps[this.at + 1]?.id !== step.id) this.steps.splice(this.at + 1, 0, step)
  }

  /** Another request took over the panel: setup carries on next time Watson starts. */
  pause() {
    this.active = false
  }

  /** Closed (Esc or ×): that skips the rest; Settings → Set up again brings it back. */
  close() {
    if (!this.active) return
    this.active = false
    this.deps.save({ onboarded: true })
  }

  private done() {
    this.active = false
    this.deps.save({ onboarded: true })
    const s = this.deps.settings()
    const key = s.hotkey.replace('Alt', '⌥').replace('Shift', '⇧').replace('Command', '⌘').replace(/\+/g, ' ')
    const who = this.name || (s.address === 'sir' ? 'sir' : s.address === 'maam' ? 'ma’am' : '')
    this.deps.finish(`All set${who ? `, ${who}` : ''}. Click me or press ${key} whenever you need me.`)
  }
}
