// Settings live in ~/Library/Application Support/Watson/settings.json.
// API keys never go there: they are encrypted with macOS Keychain-backed
// safeStorage and written to secrets.json as ciphertext only.
import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import { cleanWordbook } from '@shared/wordbook'
import path from 'node:path'
import type { AgentTarget, SecretName, SecretStatus, Settings } from '@shared/types'
import { ASSISTANTS, assistantAgent, foldAgents } from '@shared/aiApps'
import { migrateHomeCity } from '@shared/place'
import { FREE_PROVIDERS } from '@shared/freeAnswer'

// One agent per assistant (shared/aiApps.ts). New installs start with Claude's app and Grok's website on;
// setup picks the app or the website for whatever the user chooses.
export const AGENT_PRESETS: AgentTarget[] = ASSISTANTS.map((x) => {
  const a = assistantAgent(x, x.id === 'claude' || x.id === 'chatgpt' ? x.bundleIds : [])
  return { ...a, enabled: x.id === 'claude' || x.id === 'grok' }
})

/** Celsius everywhere except the few places that use Fahrenheit. */
function unitsFromLocale(): 'C' | 'F' {
  const region = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[1] ?? 'US'
  return ['US', 'LR', 'MM', 'BS', 'BZ', 'KY', 'PW'].includes(region.toUpperCase()) ? 'F' : 'C'
}

export const DEFAULT_SETTINGS: Settings = {
  hotkey: 'Alt+Space',
  reviewHotkey: 'Alt+Shift+Space',
  // ⌥T ("T for toolbox"): two keys, not taken by macOS, clear of the talk keys and ⌃⌘V. Held by Watson, so it no longer
  // types "†" in other apps.
  toolboxHotkey: 'Alt+T',
  toolboxOptCmd: true,
  agentKeys: true,
  clickOpens: 'type',
  prompterSpeed: 1,
  // Click or ⌥Space opens dictation: nothing is sent until you press Send.
  inputMode: 'review',
  wakeWord: false,
  // New installs get Watson's natural male voice; a saved choice is kept.
  voiceGender: 'male',
  voiceCharacter: 'watson',
  soundStyle: 'chirps',
  // Watson has no voice of his own by default (the mission: the notch for your agents; sounds stay). Settings → Voice
  // turns it back on, for someone with no agents.
  muted: true,
  watchAgents: true,
  skillTips: true,
  sounds: true,
  musicApp: 'spotify',
  mascot: true,
  faceFinish: 'phosphor',
  partnerAgent: 'none',
  faceShell: 'cream',
  faceHat: 'none',
  faceExtras: [],
  spotifyClientId: '',
  spotifyOffered: false,
  browserBundleId: '',
  pinned: [],
  // Empty = wherever the Mac is (Location Services); a city here overrides it.
  homeCity: '',
  units: unitsFromLocale(),
  speechLocale: 'en-US',
  speechLocale2: '',
  voiceId: '',
  speechRate: 0.52,
  // The natural voice is used as soon as it's downloaded (once, about 90 MB); the Apple voice until then.
  voiceEngine: 'neural',
  neuralVoice: '',
  neuralSpeed: 1,
  echoCancellation: true,
  followUpSeconds: 6,
  liveIdleSeconds: 45,
  smartRouting: true,
  modelSource: 'key',
  webSearch: true,
  dailyBudgetUsd: 0.5,
  confirmHandoffs: false,
  returnFocusAfterHandoff: true,
  defaultAgent: 'claude',
  agents: AGENT_PRESETS,
  pillShape: 'circle',
  lightIntensity: 'normal',
  appearance: 'dark',
  accent: 'blue',
  feedbackCopy: true,
  clipboardHistory: true,
  watchNotifications: true,
  alertMode: 'on',
  alertMuted: [],
  alertLabels: {},
  hoverDelay: 'normal',
  feedbackScreenshots: true,
  feedbackCharging: true,
  delight: true,
  muteWhileDictating: true,
  openWindowOnConfirm: true,
  pillPlace: null,
  onboarded: false,
  personality: 'butler',
  customPersonality: '',
  address: 'sir',
  userName: '',
  hidden: false,
  hiddenTiles: [],
  // Simple questions go to a free AI website when one is turned on (ChatGPT, Gemini, Perplexity, Copilot).
  freeAnswers: true,
  freeProviders: [...FREE_PROVIDERS],
  workdayStart: 9,
  workdayEnd: 18,
  learnAboutMe: true,
  shareContext: true,
  brainToAgents: true,
  // Hold-to-talk is off until chosen (a held key that suddenly listens would be a surprise).
  holdKey: 'off',
  holdTarget: 'watson',
  wordbook: { words: [], replacements: [], snippets: [] },
}

const SECRET_NAMES: SecretName[] = ['anthropic', 'xai', 'spotify']

const file = (name: string) => path.join(app.getPath('userData'), name)

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8')) as T
  } catch {
    return fallback
  }
}

function writeJson(name: string, value: unknown) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(file(name), JSON.stringify(value, null, 2), { mode: 0o600 })
}

let cached: Settings | null = null

export function getSettings(): Settings {
  if (!cached) {
    const saved = readJson<Partial<Settings>>('settings.json', {})
    cached = { ...DEFAULT_SETTINGS, ...saved }
    cached.wordbook = cleanWordbook(saved.wordbook)
    // The old default filled in the time-zone guess ("Denver" for Utah): that means automatic.
    cached.homeCity = migrateHomeCity(saved.homeCity)
    // Dec 16: Watson stopped talking by default. Once, an older profile is muted too (sounds stay; Settings can undo it).
    if (!saved.voiceRetired && !process.env.WATSON_FAKE_OS) {
      cached.muted = true
      cached.voiceRetired = true
      try {
        writeJson('settings.json', cached)
      } catch {
        /* read-only profile: it applies for this run */
      }
    }
    // The first default (⌃⌥T, three keys) becomes the new two-key one.
    if (saved.toolboxHotkey === 'Control+Alt+T') cached.toolboxHotkey = 'Alt+T'
    // Older settings files have agents without a kind. "Claude" and "Claude (web)" fold into one
    // agent per assistant (enabled flags and the default kept); every assistant gets a row.
    const agents = (saved.agents ?? AGENT_PRESETS).map((a) => ({ ...a, kind: a.kind ?? 'app' }) as AgentTarget)
    const folded = foldAgents(agents, cached.defaultAgent)
    cached.agents = folded.agents
    cached.defaultAgent = folded.defaultAgent
  }
  return cached
}

export function updateSettings(patch: Partial<Settings>): Settings {
  cached = { ...getSettings(), ...patch }
  if (patch.wordbook) cached.wordbook = cleanWordbook(patch.wordbook)
  writeJson('settings.json', cached)
  return cached
}

type SecretFile = Partial<Record<SecretName, string>>

// Tests (WATSON_FAKE_OS) keep keys in memory only: they never ask macOS's keychain for anything.
const testSecrets = new Map<SecretName, string>()
const testMode = () => Boolean(process.env.WATSON_FAKE_OS)

export function getSecret(name: SecretName): string | null {
  if (testMode()) return testSecrets.get(name) ?? (name === 'anthropic' ? (process.env.ANTHROPIC_API_KEY ?? null) : null)
  const enc = readJson<SecretFile>('secrets.json', {})[name]
  // Developers and tests can supply the API key through the environment instead.
  if (!enc) return name === 'anthropic' ? (process.env.ANTHROPIC_API_KEY ?? null) : null
  if (!safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

export function setSecret(name: SecretName, value: string): SecretStatus {
  const trimmed = value.trim()
  if (testMode()) {
    if (trimmed) testSecrets.set(name, trimmed)
    else testSecrets.delete(name)
    return secretStatus()
  }
  const all = readJson<SecretFile>('secrets.json', {})
  if (!trimmed) delete all[name]
  else {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('macOS encryption is not available yet.')
    all[name] = safeStorage.encryptString(trimmed).toString('base64')
  }
  writeJson('secrets.json', all)
  return secretStatus()
}

export function secretStatus(): SecretStatus {
  const all: SecretFile = testMode() ? Object.fromEntries(testSecrets) : readJson<SecretFile>('secrets.json', {})
  const status = Object.fromEntries(SECRET_NAMES.map((n) => [n, Boolean(all[n])])) as SecretStatus
  if (!status.anthropic && process.env.ANTHROPIC_API_KEY) status.anthropic = true
  return status
}
