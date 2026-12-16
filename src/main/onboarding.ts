// First-run setup, as a short chat in Watson's panel: one question at a time with taps. It is
// scripted here (no API calls). Only what can't be a sensible default is asked (voice, personality
// and widgets have defaults and live in Settings). Nothing is pre-selected and every step needs a
// tap to move on; closing the panel ends setup. Finishing (or closing) sets `onboarded`.
//
// Permissions are one screen near the end: a row per permission the answers need, each with Allow, then
// checked live: macOS doesn't always keep an answer (a location "Allow" that stays undetermined, Screen
// Recording that needs a reopen, Accessibility that is only ever a switch in System Settings). A row that isn't
// on afterwards shows "Open Settings" for its exact pane (and Restart Watson for Screen Recording); while one
// waits, Watson checks every 1.5 s (for 2 minutes) only while it is in front, and again whenever it comes back.
// Nothing waits = no checking. Continue works once every row is on. The current step is saved, so a restart
// (Restart Watson, or macOS's own "Quit & Reopen") picks up where it was.
import { PURPOSES, USED_FOR, type Purpose } from './setupPlan'
import { CHARACTERS, characterOf } from '../shared/voiceCharacters.ts'
import type { AgentTarget, PermissionStatus, SetupStep, Settings } from '@shared/types'
import { assistantOf, chooseAssistant } from '@shared/aiApps'
import { PARTNER_IDS, PARTNERS, partnerOf, type PartnerId } from '@shared/partner'
import { granted, isPermRow, missingFor, PERM_STEPS, planSetup, rowsToAsk, stepAfter, stepFrom, type PermKey, type PermStepId, type StepId } from './setupPlan'

export type { PermKey }

export type SetupDeps = {
  settings: () => Settings
  save: (patch: Partial<Settings>) => void
  /** Moves Watson to the chosen shape (notch, pill or circle), gliding there. */
  setShape?: (shape: 'notch' | 'pill' | 'circle') => void
  hasApiKey: () => boolean
  saveApiKey: (key: string) => void
  /** The Claude plan was chosen: sign in to Claude if needed. */
  usePlan?: () => void
  /** Other AI apps found on this Mac (not one of the known assistants) that aren't agents yet. */
  foundApps: () => Promise<{ name: string; bundleId: string }[]>
  /** The music apps on this Mac (Apple Music is always there; Spotify when installed). */
  musicApps?: () => Promise<('spotify' | 'music')[]>
  /** Connect Spotify can be offered (Watson has a Spotify client ID). */
  spotifyReady?: () => boolean
  /** Bundle ids of the known assistants' Mac apps that are installed (null: couldn't check). */
  installedAssistants: () => Promise<string[] | null>
  addApp: (agents: AgentTarget[], app: { name: string; bundleId: string }) => AgentTarget[]
  permissions: () => Promise<PermissionStatus | null>
  /** Ask macOS for one permission (its own prompt, or nothing if it was answered before). */
  askPermission: (which: PermKey) => Promise<PermissionStatus | null>
  /** Opens System Settings at this Privacy & Security pane. */
  openSettings: (pane: string) => void
  /** A permission row came on (e.g. location: look up where the Mac is). */
  granted?: (step: PermStepId) => void
  /** Quits and reopens Watson; setup carries on at the saved step. */
  relaunch: () => void
  show: (step: SetupStep) => void
  finish: (text: string) => void
}

type Step = Omit<SetupStep, 'id' | 'index' | 'total'>

/** Each row's name on the permissions screen. */
const ROW_NAME: Record<PermStepId, string> = {
  'perm-voice': 'Microphone and speech',
  'perm-accessibility': 'Accessibility',
  'perm-calendar': 'Calendar and reminders',
  'perm-location': 'Location',
  'perm-screen': 'Screen',
}

/** What Watson can do, on the first card (Watson's own words; four at most). */
// Watson's four jobs (the mission in CLAUDE.md), one tile each.
const FEATURES: NonNullable<SetupStep['features']> = [
  { icon: 'agents', title: 'See your agents', sub: 'Who’s working, who needs you' },
  { icon: 'reach', title: 'Reach them anywhere', sub: 'From the notch: ask, call, drop a file' },
  { icon: 'control', title: 'Stay in control', sub: 'A light while one uses your Mac, one Stop' },
  { icon: 'calendar', title: 'Your day', sub: 'Song, weather, calendar, reminders' },
]

/** The status fields one macOS request answers. */
const ASKS: Record<PermKey, (keyof PermissionStatus)[]> = {
  microphone: ['microphone'],
  speech: ['speech'],
  accessibility: ['accessibility'],
  calendar: ['calendar', 'reminders'],
  location: ['location'],
  screen: ['screenRecording'],
}

const POLL_MS = 1500
const POLL_FOR_MS = 120_000

export class Setup {
  active = false
  private at: StepId = 'intro'
  private plan: StepId[] = []
  private name = ''
  private wantsName = false
  private agentsPicked = false
  private purposes: Purpose[] | null = null
  private perms: PermissionStatus | null = null
  private appOptions: SetupStep['options'] = []
  private found: { name: string; bundleId: string }[] = []
  private installed: string[] | null = null
  /** The permissions screen's rows (fixed when it opens, so a row turning on stays as a tick). */
  private rows: PermStepId[] = []
  /** Rows that asked macOS and now wait for the switch in System Settings. */
  private waitingRows = new Set<PermStepId>()
  /** Watson is in front (checking runs only then). */
  private focused = true
  private musicApps: ('spotify' | 'music')[] = []
  /** Spotify was picked on the music step: the same step offers Connect Spotify. */
  private musicConnect = false
  private poll: ReturnType<typeof setInterval> | null = null
  private pollUntil = 0
  private checking = false
  private busy = false
  /** Saving the key failed (no Keychain access): the key step stays open and says why. */
  private keyError = ''

  constructor(private deps: SetupDeps) {}

  current(): SetupStep | null {
    return this.active ? this.view() : null
  }

  /** `resume`: carry on at the step saved before a restart (Watson's own start-up). */
  async start(opts: { resume?: boolean } = {}) {
    const d = this.deps
    this.stopPolling()
    const s = d.settings()
    const resumeAt = opts.resume ? s.setupAt : undefined
    this.perms = await d.permissions().catch(() => null)
    this.found = await d.foundApps().catch(() => [])
    this.installed = await d.installedAssistants().catch(() => null)
    this.musicApps = (await d.musicApps?.().catch(() => null)) ?? []
    this.musicConnect = false
    this.rows = []
    this.waitingRows.clear()
    const hasApp = (a: AgentTarget) => Boolean(this.installed && assistantOf(a)?.bundleIds.some((b) => this.installed!.includes(b)))
    // One chip per assistant (its Mac app if installed, else its website); installed apps first.
    const ordered = [...s.agents.filter(hasApp), ...s.agents.filter((a) => !hasApp(a))]
    this.appOptions = [
      ...ordered.map((a) => ({ value: `agent:${a.id}`, label: assistantOf(a)?.label ?? a.name, ...(hasApp(a) ? { hint: 'app' as const } : {}) })),
      ...this.found.map((a) => ({ value: `app:${a.bundleId}`, label: a.name, hint: 'app' as const })),
    ]
    this.name = resumeAt && s.address === 'name' ? s.userName : ''
    this.wantsName = Boolean(resumeAt) && s.address === 'name'
    // What it's for, as answered before a restart (else asked again).
    this.purposes = resumeAt ? (s.setupPurposes ?? null) : null
    // Before the assistants are picked, Accessibility isn't planned (unless there is nothing to pick).
    this.agentsPicked = (Boolean(resumeAt) || !this.appOptions.length) && s.agents.some((a) => a.enabled)
    this.replan()
    const first = stepFrom(this.plan, resumeAt)
    this.active = true
    if (!first) return this.done()
    if (resumeAt) console.log(`[watson] setup resumed at ${first}`)
    this.go(first)
  }

  private replan() {
    this.plan = planSetup({
      hasApiKey: this.deps.hasApiKey(),
      perms: this.perms,
      hasAppChoices: this.appOptions.length > 0,
      wantsName: this.wantsName,
      agentsPicked: this.agentsPicked,
      purposes: this.purposes,
      musicApps: this.musicApps.length,
    })
  }

  private planInput() {
    return { hasApiKey: this.deps.hasApiKey(), perms: this.perms, hasAppChoices: this.appOptions.length > 0, wantsName: this.wantsName, agentsPicked: this.agentsPicked, purposes: this.purposes, musicApps: this.musicApps.length, notch: this.deps.settings().pillShape === 'notch' }
  }

  private go(id: StepId) {
    this.at = id
    this.waitingRows.clear()
    this.musicConnect = false
    this.stopPolling()
    if (id === 'permissions') this.rows = rowsToAsk(this.planInput())
    // Saved with the step: a restart (or quitting) in the middle carries on here next time.
    this.deps.save({ setupAt: id, onboarded: false })
    this.deps.show(this.view())
  }

  private step(id: StepId): Step {
    switch (id) {
      case 'intro':
        return { question: 'Hi, I’m Watson.', note: 'A few quick questions and I’m ready: about a minute.', features: FEATURES, options: [{ value: 'go', label: 'Let’s go' }] }
      case 'agent':
        return {
          question: this.deps.settings().pillShape === 'notch' ? 'Would you like personal agents beside me in the notch? Up to three.' : 'Would you like personal agents beside me? Up to three.',
          note: 'They handle email, research and bookings on the web; I take care of your Mac.',
          multiple: true,
          max: 3,
          options: [
            ...PARTNER_IDS.map((id) => ({ value: id, label: PARTNERS[id].name, sub: PARTNERS[id].pitch, mark: PARTNERS[id].mark })),
            { value: 'none', label: 'Just you, Watson', sub: 'Add them any time from the dashboard' },
          ],
        }
      case 'music':
        if (this.musicConnect)
          return { question: 'Connect Spotify so I play exactly what you ask for?', spotify: true, options: [{ value: 'done', label: 'Continue' }] }
        return {
          question: 'Which music app do you use?',
          options: this.musicApps.map((m) => ({ value: m, label: m === 'spotify' ? 'Spotify' : 'Apple Music' })),
        }
      case 'permissions': {
        const perms = this.rows.map((r) => {
          const p = PERM_STEPS[r]
          const on = missingFor(r, this.perms).length === 0
          return { id: r, name: ROW_NAME[r], usedFor: USED_FOR[r], on, waiting: !on && this.waitingRows.has(r), ...(p.restart ? { restart: true } : {}) }
        })
        return { question: 'Last, a few switches on your Mac.', perms, options: [{ value: 'continue', label: 'Continue', ...(perms.every((x) => x.on) ? {} : { off: true }) }] }
      }
      case 'voice':
        return {
          question: 'Which voice shall I speak with? Tap ▶ to hear each one.',
          options: (Object.keys(CHARACTERS) as (keyof typeof CHARACTERS)[]).map((k) => ({ value: k, label: CHARACTERS[k].name, sub: CHARACTERS[k].sub, preview: true })),
        }
      case 'look':
        return {
          question: 'Where shall I live on your screen?',
          options: [
            { value: 'notch', label: 'In the notch', sub: 'At the top, around the camera' },
            { value: 'pill', label: 'A pill', sub: 'A small bar you can move' },
            { value: 'circle', label: 'A circle', sub: 'Just my face, anywhere' },
          ],
        }
      case 'address':
        return {
          question: 'Lovely to meet you. How shall I address you?',
          options: [
            { value: 'sir', label: 'Sir' },
            { value: 'maam', label: 'Ma’am' },
            { value: 'name', label: 'By my name' },
            { value: 'none', label: 'Neither' },
          ],
        }
      case 'name':
        return { question: 'Very good. And what is your name?', input: { placeholder: 'Your name' }, options: [{ value: 'ok', label: 'Continue' }] }
      case 'key':
        return {
          question: 'To think, I use Claude: on your Claude plan, or with an Anthropic API key (it stays in your Mac’s Keychain).',
          input: { placeholder: 'sk-ant-…', secret: true },
          link: { label: 'Get a key', url: 'https://console.anthropic.com/settings/keys' },
          ...(this.keyError ? { note: this.keyError } : {}),
          options: [{ value: 'plan', label: 'Use my Claude plan' }, { value: 'ok', label: 'Save key' }],
        }
      case 'talk':
        return {
          question: 'When you click me and speak, shall I…',
          options: [
            { value: 'review', label: 'Show your words, then you send' },
            { value: 'live', label: 'Answer as soon as you stop' },
          ],
        }
      case 'wake':
        return {
          question: 'Shall I listen for “Hey Watson” so you can call me hands-free?',
          options: [
            { value: 'on', label: 'Yes, listen for it' },
            { value: 'off', label: 'No, I’ll click' },
          ],
        }
      case 'purpose':
        return {
          question: 'What will you use me for? Pick any; I’ll only ask for what those need.',
          multiple: true,
          options: [...PURPOSES.map((p) => ({ value: p.value, label: p.label, sub: p.sub })), { value: 'talk', label: 'Just talking', sub: 'Questions, answers and dictation' }],
        }
      case 'apps':
        return {
          question: 'Which AI assistants do you use? I can pass requests to them for you.',
          multiple: true,
          options: [...this.appOptions, { value: 'none', label: 'None of these' }],
        }
    }
  }

  private view(): SetupStep {
    const st = this.step(this.at)
    // The hello before the questions isn't one of them: the dots count only the questions.
    const skip = this.plan[0] === 'intro' ? 1 : 0
    const index = Math.max(0, this.plan.indexOf(this.at) - skip)
    return { id: this.at, index, total: Math.max(this.plan.length - skip, index + 1), ...st }
  }

  /** A tap on the card. A step needs a real answer: an empty pick, or an empty box, keeps it open. */
  async answer(stepId: string, values: string[], text = '') {
    // A check that is moving the step on finishes first; a tap meant for the old step is then dropped.
    for (let i = 0; this.checking && i < 100; i++) await new Promise((r) => setTimeout(r, 50))
    if (!this.active || this.busy || stepId !== this.at) return
    const step = this.step(this.at)
    if (this.at === 'permissions') return this.permAnswer(values[0] ?? '')
    // The key step can also be answered by choosing the Claude plan instead of a key.
    const valid = step.input ? text.trim().length > 0 || (values[0] === 'plan' && step.options.some((o) => o.value === 'plan')) : values.length > 0 && values.every((v) => step.options.some((o) => o.value === v))
    if (!valid) return
    this.busy = true
    try {
      const stay = await this.apply(this.at, values, text)
      if (stay || !this.active) return
      await this.advance()
    } catch (e) {
      console.warn(`[watson] setup step ${stepId}:`, e instanceof Error ? e.message : e)
      await this.advance()
    } finally {
      this.busy = false
    }
  }

  /** Returns true when the step stays open (a permission that isn't on yet). */
  private async apply(id: StepId, values: string[], text: string): Promise<boolean> {
    const d = this.deps
    const v = values[0]
    switch (id) {
      case 'intro':
        return false
      case 'music':
        if (this.musicConnect) return false
        d.save({ musicApp: v === 'spotify' ? 'spotify' : 'music' })
        if (v === 'spotify' && d.spotifyReady?.()) {
          this.musicConnect = true
          d.show(this.view())
          return true
        }
        return false
      case 'agent':
        d.save({ partnerAgents: values.filter((x): x is PartnerId => Boolean(partnerOf(x))).slice(0, 3) })
        return false
      case 'permissions':
        return true
      case 'voice':
        d.save({ voiceCharacter: characterOf(v) })
        return false
      case 'look': {
        const shape = v === 'notch' || v === 'pill' || v === 'circle' ? v : 'circle'
        d.setShape?.(shape)
        return false
      }
      case 'address': {
        const address = (['sir', 'maam', 'name', 'none'] as const).find((a) => a === v) ?? 'none'
        d.save({ address })
        this.wantsName = address === 'name'
        return false
      }
      case 'name': {
        const n = text.trim().slice(0, 40)
        if (!n) d.save({ address: 'none' })
        else {
          this.name = n
          d.save({ userName: n, address: 'name' })
        }
        return false
      }
      case 'key':
        if (values[0] === 'plan' && !text.trim()) {
          d.save({ modelSource: 'plan' })
          d.usePlan?.()
          return false
        }
        if (text.trim()) {
          try {
            d.saveApiKey(text.trim())
            this.keyError = ''
          } catch (e) {
            console.warn('[watson] setup: the API key could not be saved:', e instanceof Error ? e.message : e)
            this.keyError = 'I couldn’t save the key in the Keychain. Try again, or add it later in Settings.'
            d.show(this.view())
            return true
          }
        }
        return false
      case 'talk':
        d.save({ inputMode: v === 'live' ? 'live' : 'review' })
        return false
      case 'wake':
        d.save({ wakeWord: v === 'on' })
        return false
      case 'purpose': {
        // "Just talking" alone = none of the extras (only the microphone is asked).
        this.purposes = PURPOSES.map((p) => p.value).filter((p) => values.includes(p))
        d.save({ setupPurposes: this.purposes })
        return false
      }
      case 'apps': {
        const s = d.settings()
        let next = s.agents.map((a) => (values.includes(`agent:${a.id}`) ? chooseAssistant(a, this.installed) : { ...a, enabled: false }))
        for (const a of this.found) if (values.includes(`app:${a.bundleId}`)) next = d.addApp(next, a)
        const enabled = next.filter((a) => a.enabled)
        const patch: Partial<Settings> = { agents: next }
        if (enabled.length && !enabled.some((a) => a.id === s.defaultAgent)) patch.defaultAgent = enabled[0].id
        d.save(patch)
        this.agentsPicked = enabled.length > 0
        return false
      }
    }
    return false
  }

  private async advance() {
    if (!this.active) return
    this.perms = (await this.deps.permissions().catch(() => null)) ?? this.perms
    this.replan()
    const next = stepAfter(this.plan, this.at)
    if (!next) return this.done()
    this.go(next)
  }

  /** A row's button: Allow (macOS's own prompts, then a check), Open Settings, Restart Watson; or Continue. */
  private async permAnswer(value: string) {
    const d = this.deps
    const [what, row] = value.split(':') as [string, string | undefined]
    if (what === 'continue') {
      if (this.rows.some((r) => missingFor(r, this.perms).length)) return
      this.stopPolling()
      return this.advance()
    }
    if (!row || !isPermRow(row) || !this.rows.includes(row)) return
    if (what === 'restart') {
      if (!PERM_STEPS[row].restart) return
      console.log('[watson] setup: restarting to apply a permission')
      return d.relaunch()
    }
    if (what === 'open') {
      const off = missingFor(row, this.perms)
      d.openSettings((off[0] ?? PERM_STEPS[row].fields[0]).pane)
      this.waitingRows.add(row)
      d.show(this.view())
      return this.startPolling()
    }
    if (what !== 'allow') return
    this.busy = true
    try {
      for (const key of PERM_STEPS[row].asks) {
        // Already on (e.g. the microphone, with only speech recognition missing): not asked again.
        if (this.perms && ASKS[key].every((f) => granted(this.perms![f]))) continue
        const p = await d.askPermission(key).catch(() => null)
        if (p) this.perms = p
      }
    } finally {
      this.busy = false
    }
    if (!this.active || this.at !== 'permissions') return
    if (!missingFor(row, this.perms).length) {
      d.granted?.(row)
      this.waitingRows.delete(row)
    } else {
      console.log(`[watson] setup: ${row} not on after asking`)
      this.waitingRows.add(row)
      this.startPolling()
    }
    d.show(this.view())
  }

  /** Checks run only while a row waits for System Settings and Watson is in front. */
  private startPolling() {
    if (!this.waitingRows.size || !this.focused) return
    this.pollUntil = Date.now() + POLL_FOR_MS
    if (this.poll) return
    this.poll = setInterval(() => {
      if (Date.now() > this.pollUntil || !this.waitingRows.size || !this.focused) return this.stopPolling()
      void this.recheck()
    }, POLL_MS)
  }

  private stopPolling() {
    if (this.poll) clearInterval(this.poll)
    this.poll = null
  }

  /** Watson left the front (checking stops) or came back (one check now, and checking again while a row waits). */
  setFocused(on: boolean) {
    this.focused = on
    if (!on) return this.stopPolling()
    void this.recheck()
    this.startPolling()
  }

  /** Looks again at the rows waiting for System Settings; a row that came on turns into a tick. */
  async recheck() {
    if (!this.active || this.at !== 'permissions' || !this.waitingRows.size || this.checking || this.busy) return
    this.checking = true
    try {
      const p = await this.deps.permissions().catch(() => null)
      if (!this.active || this.at !== 'permissions' || this.busy || !p) return
      this.perms = p
      let changed = false
      for (const r of [...this.waitingRows]) {
        if (missingFor(r, p).length) continue
        console.log(`[watson] setup: ${r} is on now`)
        this.deps.granted?.(r)
        this.waitingRows.delete(r)
        changed = true
      }
      if (!this.waitingRows.size) this.stopPolling()
      if (changed) this.deps.show(this.view())
    } finally {
      this.checking = false
    }
  }

  /** Another request took over the panel: setup carries on next time Watson starts. */
  pause() {
    this.active = false
    this.stopPolling()
  }

  /** Closed (Esc or ×): that skips the rest; Settings → Set up again brings it back. */
  close() {
    if (!this.active) return
    this.active = false
    this.stopPolling()
    this.deps.save({ onboarded: true, setupAt: undefined })
  }

  private done() {
    this.active = false
    this.stopPolling()
    this.deps.save({ onboarded: true, setupAt: undefined })
    const s = this.deps.settings()
    const key = s.hotkey.replace('Alt', '⌥').replace('Shift', '⇧').replace('Command', '⌘').replace(/\+/g, ' ')
    const who = this.name || (s.address === 'sir' ? 'sir' : s.address === 'maam' ? 'ma’am' : '')
    this.deps.finish(`All set${who ? `, ${who}` : ''}. Click me or press ${key} whenever you need me.`)
  }
}
