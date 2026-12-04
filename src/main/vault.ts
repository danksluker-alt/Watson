// The vault's storage: each confirmed number encrypted with macOS's own encryption (safeStorage, the Keychain-held key
// Watson's API keys use) in userData/vault.json (owner-only). Values leave this file only to be typed into a form after
// the user's OK, or shown to the user when they ask on their own screen; never logged, never sent to a model.
// Tests (WATSON_FAKE_OS) keep it in memory. Rules for finding and matching numbers: src/shared/vault.ts.
import fs from 'node:fs'
import path from 'node:path'
import { app, safeStorage } from 'electron'
import { masked, VAULT_KEYS, VAULT_LABEL, type VaultKey } from '@shared/vault'

type Entry = { enc: string; source: string; at: number }
type File = Partial<Record<VaultKey, Entry>>

const test = () => Boolean(process.env.WATSON_FAKE_OS)
const memory = new Map<VaultKey, { value: string; source: string; at: number }>()
const file = () => path.join(app.getPath('userData'), 'vault.json')

function read(): File {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8')) as File
  } catch {
    return {}
  }
}

function write(all: File) {
  fs.writeFileSync(file(), JSON.stringify(all), { mode: 0o600 })
  try {
    fs.chmodSync(file(), 0o600)
  } catch {
    /* best effort */
  }
}

export type VaultItem = { key: VaultKey; label: string; masked: string; source: string; at: number }

/** What's kept, masked (for lists, cards and the model's "what do you have"). */
export function vaultList(): VaultItem[] {
  if (test()) return [...memory.entries()].map(([key, v]) => ({ key, label: VAULT_LABEL[key], masked: masked(v.value), source: v.source, at: v.at }))
  const all = read()
  return VAULT_KEYS.filter((k) => all[k]).map((k) => {
    const v = vaultGet(k) ?? ''
    return { key: k, label: VAULT_LABEL[k], masked: masked(v), source: all[k]!.source, at: all[k]!.at }
  })
}

/** One value, decrypted (main process only: for a form fill after an OK, or the user's own Show). */
export function vaultGet(key: VaultKey): string | null {
  if (test()) return memory.get(key)?.value ?? null
  const e = read()[key]
  if (!e) return null
  try {
    return safeStorage.decryptString(Buffer.from(e.enc, 'base64'))
  } catch {
    return null
  }
}

export function vaultSet(key: VaultKey, value: string, source: string) {
  const v = value.trim().slice(0, 40)
  if (!v) return
  if (test()) return void memory.set(key, { value: v, source, at: Date.now() })
  if (!safeStorage.isEncryptionAvailable()) throw new Error('macOS encryption is not available yet, so nothing was kept.')
  const all = read()
  all[key] = { enc: safeStorage.encryptString(v).toString('base64'), source: source.slice(0, 80), at: Date.now() }
  write(all)
}

export function vaultRemove(key: VaultKey) {
  if (test()) return void memory.delete(key)
  const all = read()
  delete all[key]
  write(all)
}
