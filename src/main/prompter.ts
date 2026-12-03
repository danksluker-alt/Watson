// The teleprompter's last script (userData/prompter.json, 0600): "open the teleprompter" with no source shows it again.
// The words are the user's own; they're never logged.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export type PrompterScript = { text: string; title: string; at: number }

/** Plenty for a long talk; anything past it is cut. */
export const SCRIPT_MAX = 60_000

const file = () => path.join(app.getPath('userData'), 'prompter.json')

export function lastScript(): PrompterScript | null {
  try {
    const s = JSON.parse(fs.readFileSync(file(), 'utf8')) as Partial<PrompterScript>
    return typeof s.text === 'string' && s.text.trim() ? { text: s.text, title: typeof s.title === 'string' ? s.title : '', at: Number(s.at) || 0 } : null
  } catch {
    return null
  }
}

export function saveScript(text: string, title: string): PrompterScript {
  const s = { text: text.slice(0, SCRIPT_MAX), title: title.slice(0, 120), at: Date.now() }
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file(), JSON.stringify(s), { mode: 0o600 })
    fs.chmodSync(file(), 0o600)
  } catch (e) {
    console.warn('[watson] teleprompter script not saved:', e instanceof Error ? e.message : e)
  }
  return s
}
