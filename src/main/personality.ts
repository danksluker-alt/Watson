// Watson's manner: a short line in the system prompt built only from settings, so it stays the
// same between requests (prompt caching keeps working). It never makes answers longer, and it
// never applies to what Watson writes to other AIs on the user's behalf.
import type { Settings } from '@shared/types'
import { characterOf, CHARACTERS } from '../shared/voiceCharacters.ts'

export type Personality = Settings['personality']
export type Address = Settings['address']

const STYLE: Record<Exclude<Personality, 'custom'>, string> = {
  butler:
    'Your manner: a refined English butler to a gentleman-hero: elegant, wise, warm, dryly witty and unfailingly polite, never fawning.',
  friendly: 'Your manner: warm, relaxed and friendly, like a good friend who happens to know everything.',
  direct: 'Your manner: straight to the point. No pleasantries or filler; just the answer.',
}

/** How the user wants to be called, in a few words for the model. */
export function addressLine(address: Address, name: string): string {
  const n = name.trim()
  if (address === 'sir') return 'Address the user as "sir", sparingly.'
  if (address === 'maam') return 'Address the user as "ma\'am", sparingly.'
  if (address === 'name' && n) return `Call the user ${n}, sparingly.`
  return 'Don\'t use "sir", "ma\'am" or other forms of address.'
}

/** The personality line for the system prompt (1–3 short sentences). */
export function personalityLine(s: Pick<Settings, 'personality' | 'customPersonality' | 'address' | 'userName'> & { voiceCharacter?: Settings['voiceCharacter'] }): string {
  const custom = s.customPersonality.replace(/\s+/g, ' ').trim().slice(0, 200)
  const style = s.personality === 'custom' && custom ? `Your manner: ${custom}.`.replace(/\.\.$/, '.') : STYLE[s.personality === 'custom' ? 'butler' : s.personality] ?? STYLE.butler
  return [
    style,
    addressLine(s.address, s.userName),
    CHARACTERS[characterOf(s.voiceCharacter)].manner,
    'Stay just as brief. Text you write for the user\'s other AIs (delegate, ask_several) is in the user\'s own plain words, without this manner.',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Settings changes from set_personality ("stop calling me sir, call me Dan", "be more casual", "reset"). */
export function personalityPatch(input: { style?: string; custom?: string; address?: string; name?: string; reset?: boolean; character?: string }): Partial<Settings> {
  if (input.reset) return { personality: 'butler', customPersonality: '', address: 'sir', voiceCharacter: 'watson' }
  const patch: Partial<Settings> = {}
  if (input.character && input.character in CHARACTERS) patch.voiceCharacter = input.character as Settings['voiceCharacter']
  if (input.style === 'butler' || input.style === 'friendly' || input.style === 'direct') patch.personality = input.style
  if (input.style === 'custom' || (input.custom && !input.style)) {
    const c = (input.custom ?? '').trim().slice(0, 200)
    if (c) Object.assign(patch, { personality: 'custom', customPersonality: c })
  }
  const name = input.name?.trim().slice(0, 40)
  if (name) Object.assign(patch, { userName: name, address: 'name' })
  if (input.address === 'sir' || input.address === 'maam' || (input.address === 'none' && !name)) patch.address = input.address
  if (input.address === 'name') patch.address = 'name'
  return patch
}

/** One short line confirming the change, in plain words. */
export function describePersonality(s: Pick<Settings, 'personality' | 'customPersonality' | 'address' | 'userName'>): string {
  const style = s.personality === 'custom' ? `custom (${s.customPersonality})` : s.personality === 'direct' ? 'straight to the point' : s.personality
  const who = s.address === 'name' ? (s.userName || 'by name') : s.address === 'maam' ? "ma'am" : s.address === 'sir' ? 'sir' : 'no form of address'
  return `Personality: ${style}; calls the user: ${who}.`
}
