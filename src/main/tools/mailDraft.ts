// A new email in Apple Mail, left open as a draft for the user. Watson never sends it: the script
// (draftScript in shared/connect.ts) has no `send`, and sending stays the user's click in Mail.
import { draftScript, sendLines } from '@shared/connect'
import { appScript } from './os'

export async function createDraft(d: { to: string; subject: string; body: string }): Promise<void> {
  const script = draftScript(d)
  if (sendLines(script).length) throw new Error('Watson only writes drafts.')
  await appScript('Mail', 'writing a draft in')(script, 20_000)
}

export const openMail = () => appScript('Mail', 'opening')('tell application "Mail" to activate', 8000)
