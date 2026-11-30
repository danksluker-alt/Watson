// Quick messages: Messages (iMessage, else SMS) and WhatsApp. Only ever after the user's Send on a card
// that shows the person (their photo from Contacts), the number and the words. Nothing is read from
// either app; Messages sends through its own scripting, WhatsApp is opened on the chat with the words
// filled in and its send is pressed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { shell } from 'electron'
import type { ContactPerson } from '@shared/types'
import { asString, osascript, runOs } from './os'

export type MessageApp = 'messages' | 'whatsapp'

/** The number to write to: a mobile first, then any. */
export function pickPhone(p: ContactPerson): string | null {
  const mobile = p.phones.find((x) => /mobile|iphone|cell|whatsapp/i.test(x.label))
  return (mobile ?? p.phones[0])?.value ?? null
}

/** Digits only (with the country code if the number had one), for WhatsApp's link. */
export const digits = (n: string) => n.replace(/[^\d]/g, '')

/** The person's picture from Contacts, small, as a data URL (none if they have no picture). */
export async function contactPhoto(id: string): Promise<string | undefined> {
  if (process.env.WATSON_FAKE_OS) return undefined
  try {
    const out = await osascript(`tell application "Contacts" to get image of person id ${asString(id)}`, 6000)
    const hex = /«data TIFF([0-9A-Fa-f]+)»/.exec(out)?.[1]
    if (!hex) return undefined
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-photo-'))
    const tiff = path.join(dir, 'p.tiff')
    const jpg = path.join(dir, 'p.jpg')
    fs.writeFileSync(tiff, Buffer.from(hex, 'hex'))
    await runOs('/usr/bin/sips', ['-s', 'format', 'jpeg', '-Z', '120', tiff, '--out', jpg], 6000)
    const data = fs.readFileSync(jpg).toString('base64')
    fs.rmSync(dir, { recursive: true, force: true })
    return `data:image/jpeg;base64,${data}`
  } catch {
    return undefined
  }
}

/** Sends with Messages: iMessage when the number has it, else as a text message (SMS). */
export async function sendIMessage(to: string, text: string): Promise<void> {
  await osascript(
    `tell application "Messages"
  try
    set svc to 1st account whose service type = iMessage
    send ${asString(text)} to participant ${asString(to)} of svc
  on error
    set svc to 1st account whose service type = SMS
    send ${asString(text)} to participant ${asString(to)} of svc
  end try
end tell`,
    20_000,
  )
}

/** Opens WhatsApp on the person's chat with the words filled in, then presses its send. */
export async function sendWhatsApp(to: string, text: string): Promise<void> {
  const url = `whatsapp://send?phone=${digits(to)}&text=${encodeURIComponent(text)}`
  if (process.env.WATSON_FAKE_OS) await runOs('/usr/bin/open', [url], 5000)
  else await shell.openExternal(url)
  await new Promise((r) => setTimeout(r, 1800))
  await osascript(
    `tell application "WhatsApp" to activate
delay 0.5
tell application "System Events" to keystroke return`,
    10_000,
  )
}
