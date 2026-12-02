// connect.json in userData: whether other AI apps may use Watson, the user's local MCP servers (secret
// env values are in the Keychain via setSecret, only their names here) and the update check's state.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { SecretName } from '@shared/types'
import type { ToolServer, UpdateInfo } from '@shared/connect'
import type { AgentLink } from '@shared/connections'
import { getSecret, setSecret } from './settings'

export type ConnectData = {
  /** Off until the user turns it on (or adds Watson to Claude). */
  mcpServer: boolean
  toolServers: ToolServer[]
  /** Tool counts seen when each server was last started (shown in Settings and to the model). */
  toolCounts: Record<string, number>
  /** Each server's tools as short lines (toolDigest), kept so a request that names it needs no list call. */
  toolDigests: Record<string, string>
  /** What each AI can reach through its own connectors (learned from hand-offs or told by the user). */
  agentLinks: AgentLink[]
  lastCheck: number
  latest: UpdateInfo | null
  skipped: string
}

const DEFAULTS: ConnectData = { mcpServer: false, toolServers: [], toolCounts: {}, toolDigests: {}, agentLinks: [], lastCheck: 0, latest: null, skipped: '' }

const file = () => path.join(app.getPath('userData'), 'connect.json')

let cached: ConnectData | null = null

export function connectData(): ConnectData {
  if (!cached) {
    try {
      cached = { ...DEFAULTS, ...(JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<ConnectData>) }
    } catch {
      cached = { ...DEFAULTS }
    }
  }
  return cached
}

export function saveConnect(patch: Partial<ConnectData>): ConnectData {
  cached = { ...connectData(), ...patch }
  fs.mkdirSync(path.dirname(file()), { recursive: true })
  fs.writeFileSync(file(), JSON.stringify(cached, null, 2), { mode: 0o600 })
  return cached
}

/** Keychain names for a tool server's env values (outside the fixed SecretName list on purpose). */
const secretName = (serverId: string, key: string) => `toolEnv.${serverId}.${key}` as SecretName

// Tests (WATSON_FAKE_OS) keep these in memory: the dev Electron would otherwise ask for Watson's Keychain item.
const testSecrets = process.env.WATSON_FAKE_OS ? new Map<string, string>() : null
const put = (name: SecretName, value: string) => (testSecrets ? void (value ? testSecrets.set(name, value) : testSecrets.delete(name)) : void setSecret(name, value))
const read = (name: SecretName) => (testSecrets ? (testSecrets.get(name) ?? null) : getSecret(name))

export function setServerSecret(serverId: string, key: string, value: string) {
  put(secretName(serverId, key), value)
}

export function serverEnv(s: ToolServer): Record<string, string> {
  const env: Record<string, string> = {}
  for (const k of s.envKeys) {
    const v = read(secretName(s.id, k))
    if (v) env[k] = v
  }
  return env
}

/** One stored value of a server (its key, or its sign-in: OAUTH_* names). */
export const serverSecret = (serverId: string, key: string) => read(secretName(serverId, key))

/** Keys that aren't env values: a web server's key and its sign-in. */
export const TOKEN = '__token'
export const OAUTH_TOKENS = '__oauth_tokens'
export const OAUTH_CLIENT = '__oauth_client'

export function clearServerSecrets(s: ToolServer) {
  for (const k of [...s.envKeys, TOKEN, OAUTH_TOKENS, OAUTH_CLIENT]) put(secretName(s.id, k), '')
}
