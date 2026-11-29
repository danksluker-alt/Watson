// First-run setup, as a short chat in Watson's panel: one question at a time with taps. It is
// scripted here (no API calls). Permissions are asked one by one, right where they are needed.
// Only what can't be a sensible default is asked (voice, personality and widgets have defaults and
// live in Settings). Nothing is pre-selected and every step needs a tap to move on; closing the panel
// ends setup. Finishing (or closing) sets `onboarded`.
import type { AgentTarget, PermissionStatus, SetupStep, Settings } from '@shared/types'
import { assistantOf, chooseAssistant } from '@shared/aiApps'

export type PermKey = 'microphone' | 'speech' | 'accessibility' | 'calendar' | 'screen' | 'location'

export type SetupDeps = {
  settings: () => Settings
  save: (patch: Partial<Settings>) => void
  hasApiKey: () => boolean
  saveApiKey: (key: string) => void
  /** Other AI apps found on this Mac (not one of the known assistants) that aren't agents yet. */
  foundApps: () => Promise<{ name: string; bundleId: string }[]>
  /** Bundle ids of the known assistants' Mac apps that are installed (null: couldn't check). */
  installedAssistants: () => Promise<string[] | null>
  addApp: (agents: AgentTarget[], app: { name: string; bundleId: string }) => AgentTarget[]
  permissions: () => Promise<PermissionStatus | null>
  /** Ask macOS for one permission (its own prompt, or System Settings if it was answered before). */
  askPermission: (which: PermKey) => Promise<void>
  show: (step: SetupStep) => void
  finish: (text: string) => void
}

type Step = Omit<SetupStep, 'index' | 'total'> & { apply?: (values: string[], text: string) => Promise<void> | void }

const granted = (v: string | boolean | undefined) => v === true || v === 'granted'

// `essential`: Watson can't do its job without it, so the only way on is Allow.
const PERMS: { key: PermKey; question: string; field: keyof PermissionStatus; essential?: boolean }[] = [
  { key: 'microphone', question: 'To hear you, I’ll need your microphone.', field: 'microphone', essential: true },
  { key: 'speech', question: 'And speech recognition, so I understand you. It stays on this Mac.', field: 'speech', essential: true },
  { key: 'accessibility', question: 'To pass requests to your AI apps and read their answers, I’ll need Accessibility.', field: 'accessibility' },
  { key: 'calendar', question: 'Shall I keep an eye on your calendar and reminders?', field: 'calendar' },
  { key: 'location', question: 'Shall I use your location for weather and local answers?', field: 'location' },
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
    const installed = await d.installedAssistants().catch(() => null)
    const perm = (key: PermKey): Step[] => {
      const p = PERMS.find((x) => x.key === key)!
      if (!perms || granted(perms[p.field])) return []
      return [
        {
          id: `perm-${key}`,
          question: p.question,
          visual: 'permission',
          options: [{ value: 'allow', label: 'Allow' }, ...(p.essential ? [] : [{ value: 'later', label: 'Not now' }])],
          apply: async (v) => void (v[0] === 'allow' && (await d.askPermission(key))),
        },
      ]
    }
    const agents = s.agents
    const nameStep: Step = {
      id: 'name',
      question: 'Very good. And what is your name?',
      input: { placeholder: 'Your name' },
      options: [{ value: 'ok', label: 'Continue' }],
      apply: (_v, text) => {
        const n = text.trim().slice(0, 40)
        if (!n) return d.save({ address: 'none' })
        this.name = n
        d.save({ userName: n, address: 'name' })
      },
    }
    // Hand-offs need Accessibility, so it is asked right after the apps, and only if some were chosen.
    const accessStep = perm('accessibility')
    // One chip per assistant (its Mac app if installed, else its website); installed apps first.
    const hasApp = (a: AgentTarget) => Boolean(installed && assistantOf(a)?.bundleIds.some((b) => installed.includes(b)))
    const ordered = [...agents.filter(hasApp), ...agents.filter((a) => !hasApp(a))]
    const appOptions = [
      ...ordered.map((a) => ({ value: `agent:${a.id}`, label: assistantOf(a)?.label ?? a.name, ...(hasApp(a) ? { hint: 'app' as const } : {}) })),
      ...found.map((a) => ({ value: `app:${a.bundleId}`, label: a.name, hint: 'app' as const })),
    ]
    this.steps = [
      {
        id: 'address',
        question: 'Good day. I’m Watson, at your service. How shall I address you?',
        options: [
          { value: 'sir', label: 'Sir' },
          { value: 'maam', label: 'Ma’am' },
          { value: 'name', label: 'By my name' },
          { value: 'none', label: 'Neither' },
        ],
        apply: (v) => {
          const address = (['sir', 'maam', 'name', 'none'] as const).find((a) => a === v[0]) ?? 'none'
          d.save({ address })
          if (address === 'name') this.insertNext(nameStep)
        },
      },
      ...(d.hasApiKey()
        ? []
        : [
            {
              id: 'key',
              question: 'To think, I use Claude. Paste your Anthropic API key; it stays in your Mac’s Keychain.',
              input: { placeholder: 'sk-ant-…', secret: true },
              link: { label: 'Get a key', url: 'https://console.anthropic.com/settings/keys' },
              options: [{ value: 'ok', label: 'Save' }],
              apply: (_v: string[], text: string) => void (text.trim() && d.saveApiKey(text.trim())),
            } satisfies Step,
          ]),
      ...perm('microphone'),
      ...perm('speech'),
      {
        id: 'talk',
        question: 'When you click me and speak, shall I…',
        options: [
          { value: 'review', label: 'Show your words, then you send' },
          { value: 'live', label: 'Answer as soon as you stop' },
        ],
        apply: (v) => d.save({ inputMode: v[0] === 'live' ? 'live' : 'review' }),
      },
      {
        id: 'wake',
        question: 'Shall I listen for “Hey Watson” so you can call me hands-free?',
        options: [
          { value: 'on', label: 'Yes, listen for it' },
          { value: 'off', label: 'No, I’ll click' },
        ],
        apply: (v) => d.save({ wakeWord: v[0] === 'on' }),
      },
      ...(appOptions.length
        ? [
            {
              id: 'apps',
              question: 'Which AI assistants do you use? I can pass requests to them for you.',
              multiple: true,
              options: [...appOptions, { value: 'none', label: 'None of these' }],
              apply: (v: string[]) => {
                let next = agents.map((a) => (v.includes(`agent:${a.id}`) ? chooseAssistant(a, installed) : { ...a, enabled: false }))
                for (const a of found) if (v.includes(`app:${a.bundleId}`)) next = d.addApp(next, a)
                const enabled = next.filter((a) => a.enabled)
                const patch: Partial<Settings> = { agents: next }
                if (enabled.length && !enabled.some((a) => a.id === s.defaultAgent)) patch.defaultAgent = enabled[0].id
                d.save(patch)
                if (enabled.length && accessStep.length) this.insertNext(accessStep[0])
              },
            } satisfies Step,
          ]
        : accessStep),
      ...perm('calendar'),
      ...perm('location'),
    ]
    this.at = 0
    this.active = true
    d.show(this.view(this.steps[0]))
  }

  /** A tap on the card. A step needs a real answer: an empty pick, or an empty box, keeps it open. */
  async answer(stepId: string, values: string[], text = '') {
    const step = this.steps[this.at]
    if (!this.active || !step || step.id !== stepId) return
    const valid = step.input ? text.trim().length > 0 : values.length > 0 && values.every((v) => step.options.some((o) => o.value === v))
    if (!valid) return
    try {
      await step.apply?.(values, text)
    } catch (e) {
      console.warn(`[watson] setup step ${step.id}:`, e instanceof Error ? e.message : e)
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
