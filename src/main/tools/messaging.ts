// Quick messages: Messages (iMessage, else SMS) and WhatsApp. Only ever after the user's Send on a card
// that shows the person (their photo from Contacts), the number and the words. Nothing is read from
// either app; Messages sends through its own scripting, WhatsApp is opened on the chat with the words
// filled in and its send is pressed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { shell } from 'electron'
import type { ContactPerson } from '@shared/types'
import { parseChats, type GroupChat } from '@shared/groupChats'
import { asString, osascript, runOs } from './os'

export type MessageApp = 'messages' | 'whatsapp'

/** The number to write to: a mobile first, then any. */
export function pickPhone(p: ContactPerson): string | null {
  const mobile = p.phones.find((x) => /mobile|iphone|cell|whatsapp/i.test(x.label))
  return (mobile ?? p.phones[0])?.value ?? null
}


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

/** Messages' named group chats (read only: names and how many people, never a message). */
export async function groupChats(): Promise<GroupChat[]> {
  const out = await osascript(
    `-- watson:chats
tell application "Messages"
  set out to ""
  repeat with c in chats
    try
      set n to name of c
      if n is not missing value and n is not "" then set out to out & (id of c) & tab & n & tab & (count of participants of c) & linefeed
    end try
  end repeat
  return out
end tell`,
    12_000,
  )
  return parseChats(out)
}

/** Sends to a group chat by its id (after the user's Send). */
export async function sendToChat(id: string, text: string): Promise<void> {
  await osascript(`-- watson:sendchat\ntell application "Messages" to send ${asString(text)} to chat id ${asString(id)}`, 20_000)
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

/**
 * Sends files (a screenshot dropped on Watson) with Messages, then the words if any. Messages only sends files it may
 * read, so each is copied into ~/Pictures/Watson first (files elsewhere were seen to fail without an error).
 */
export async function sendIMessageFiles(to: string, text: string, files: string[]): Promise<void> {
  const dir = path.join(os.homedir(), 'Pictures', 'Watson')
  const copies: string[] = []
  if (process.env.WATSON_FAKE_OS) copies.push(...files)
  else {
    fs.mkdirSync(dir, { recursive: true })
    for (const f of files) {
      const dest = path.join(dir, `${Date.now()}-${path.basename(f)}`)
      fs.copyFileSync(f, dest)
      copies.push(dest)
    }
  }
  const sends = copies.map((c) => `send (POSIX file ${asString(c)}) to participant ${asString(to)} of svc`).join('\n    ')
  const words = text.trim() ? `\n    send ${asString(text)} to participant ${asString(to)} of svc` : ''
  await osascript(
    `-- watson:sendfiles
tell application "Messages"
  try
    set svc to 1st account whose service type = iMessage
  on error
    set svc to 1st account whose service type = SMS
  end try
    ${sends}${words}
end tell`,
    40_000,
  )
}

/** The user's own card's related names in Contacts ("wife: Ana Lima"), for "send it to my wife". */
export async function myRelatedNames(): Promise<{ label: string; name: string }[]> {
  const out = await osascript(
    `-- watson:related
set fs to character id 31
set rs to character id 30
set out to ""
tell application "Contacts"
  set me to my card
  if me is missing value then return ""
  repeat with r in related names of me
    set out to out & (label of r) & fs & (value of r) & rs
  end repeat
end tell
return out`,
    8000,
  ).catch(() => '')
  return out
    .split('\u001e')
    .filter((r) => r.includes('\u001f'))
    .map((r) => {
      const [label, name] = r.split('\u001f')
      return { label: label.trim(), name: name.trim() }
    })
}

/**
 * Opens WhatsApp on the person's chat (`phone`: digits with the country code) with the words filled in,
 * then presses Return, but only once WhatsApp itself is in front (a slow launch or another app taking the
 * front never gets the keystroke). 'ready': the words wait in WhatsApp for the user's Return.
 */
export async function sendWhatsApp(phone: string, text: string): Promise<'sent' | 'ready'> {
  const url = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(text)}`
  if (process.env.WATSON_FAKE_OS) await runOs('/usr/bin/open', [url], 5000)
  else await shell.openExternal(url)
  const out = await osascript(
    `tell application "WhatsApp" to activate
set front to ""
repeat 40 times
  delay 0.2
  tell application "System Events" to set front to name of first application process whose frontmost is true
  if front is "WhatsApp" then exit repeat
end repeat
if front is not "WhatsApp" then return "ready"
delay 0.8
tell application "System Events"
  if name of first application process whose frontmost is true is not "WhatsApp" then return "ready"
  keystroke return
end tell
return "sent"`,
    20_000,
  )
  return out.trim() === 'ready' ? 'ready' : 'sent'
}
