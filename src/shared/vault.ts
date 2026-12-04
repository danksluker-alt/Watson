// The vault: ID numbers from your documents (passport, Social Security card, driver's license, tax forms), read on
// this Mac, confirmed by you one by one, kept encrypted (src/main/vault.ts), and typed into forms by Watson itself after
// a card that shows which value goes where. The model never sees a value, only labels. Pure rules here
// (tests/vault.test.ts): what to look for in a document's text, and which form field takes which value.

export type VaultKey = 'ssn' | 'passport_number' | 'passport_expiry' | 'drivers_license' | 'license_expiry' | 'dob' | 'ein' | 'itin' | 'a_number' | 'green_card_number' | 'green_card_expiry'

export const VAULT_LABEL: Record<VaultKey, string> = {
  ssn: 'Social Security number',
  passport_number: 'Passport number',
  passport_expiry: 'Passport expiration date',
  drivers_license: "Driver's license number",
  license_expiry: "Driver's license expiration date",
  dob: 'Date of birth',
  ein: 'Employer ID number (EIN)',
  itin: 'Taxpayer ID (ITIN)',
  a_number: 'USCIS number (A-number)',
  green_card_number: 'Green card number',
  green_card_expiry: 'Green card expiration date',
}

export const VAULT_KEYS = Object.keys(VAULT_LABEL) as VaultKey[]

export type Found = { key: VaultKey; value: string }

/** Documents worth offering to read: by their name (a chip from Keep handy names them too). */
export const ID_DOC = /passport|social[ -]?security|\bssn\b|driver'?s?[ -]?licen[cs]e|\blicen[cs]e\b|\bdl\b|\bid card\b|identity|green card|\bvisa\b|w-?2|w-?9|1099|1040|\btax\b|\bitin\b|\bein\b/i

const DATE = String.raw`(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})`

/** "YYMMDD" from a passport's machine-readable line, as MM/DD/YYYY (a birth date in the past, an expiry ahead). */
function mrzDate(yymmdd: string, future: boolean, now: Date): string {
  const yy = Number(yymmdd.slice(0, 2))
  const mm = yymmdd.slice(2, 4)
  const dd = yymmdd.slice(4, 6)
  const cy = now.getFullYear() % 100
  const year = future ? 2000 + yy : yy > cy ? 1900 + yy : 2000 + yy
  return `${mm}/${dd}/${year}`
}

/**
 * The numbers a document's text holds, each once: Social Security, passport (its number, birth date and expiry from the
 * machine-readable lines when there are any), driver's license, date of birth, EIN/ITIN. Only clear matches; a masked
 * number ("XXX-XX-1234") is never taken.
 */
export function findIds(text: string, now = new Date()): Found[] {
  const out: Found[] = []
  const add = (key: VaultKey, value: string) => {
    const v = value.trim()
    if (v && !out.some((f) => f.key === key)) out.push({ key, value: v })
  }
  const t = text.replace(/ /g, ' ')
  // Passport machine-readable zone: line 2 starts with the number, then nationality, birth date, sex, expiry.
  const mrz = /\b([A-Z0-9<]{9})\d([A-Z<]{3})(\d{6})\d[MF<](\d{6})\d/.exec(t.replace(/\s+/g, ''))
  if (/P<[A-Z<]{3}/.test(t.replace(/\s+/g, '')) && mrz) {
    add('passport_number', mrz[1].replace(/</g, ''))
    add('dob', mrzDate(mrz[3], false, now))
    add('passport_expiry', mrzDate(mrz[4], true, now))
  }
  // A green card (Permanent Resident Card): USCIS# / A-number, its card number (3 letters + 10 digits), "Card Expires".
  const greenCard = /permanent resident|resident card|green card|uscis/i.test(t)
  const anum = /(?:USCIS\s*#|USCIS\s*(?:No\.?|Number)|A[- ]?Number|Alien\s+(?:Registration\s+)?(?:No\.?|Number|#))\s*[:#.]?\s*A?[- ]?(\d{3})[- ]?(\d{3})[- ]?(\d{3})\b/i.exec(t)
  if (anum) add('a_number', `A${anum[1]}${anum[2]}${anum[3]}`)
  const card = /\b((?:EAC|WAC|LIN|SRC|IOE|MSC|NBC|YSC|ZLA|NCR|NSC|TSC|VSC|CSC)\d{10})\b/.exec(t) ?? (greenCard ? /Card\s*(?:#|No\.?|Number)\s*[:#.]?\s*([A-Z]{3}\d{10})\b/i.exec(t) : null)
  if (card) add('green_card_number', card[1].toUpperCase())
  if (greenCard) {
    const cexp = new RegExp(String.raw`card expires\s*[:.]?\s*` + DATE, 'i').exec(t)
    if (cexp) add('green_card_expiry', cexp[1])
  }
  const ssn = /\b(?!000|666|9\d\d)(\d{3})[- ](?!00)(\d{2})[- ](?!0000)(\d{4})\b/.exec(t)
  if (ssn && /social security|\bssn\b|SOCIAL|employee'?s social/i.test(t)) add('ssn', `${ssn[1]}-${ssn[2]}-${ssn[3]}`)
  const pass = /passport\s*(?:no\.?|number|#|n[º°o])\s*[:.]?\s*([A-Z0-9]{6,9})\b/i.exec(t)
  if (pass && /\d/.test(pass[1])) add('passport_number', pass[1].toUpperCase())
  const dl = /(?:\bDL\b|driver'?s?\s+licen[cs]e(?:\s+(?:no\.?|number|#))?|\bLIC(?:ENSE)?\s*(?:NO\.?|#|NUMBER))\s*[:#.]?\s*([A-Z0-9-]{5,16})\b/i.exec(t)
  if (dl && /\d/.test(dl[1])) add('drivers_license', dl[1].toUpperCase())
  const dob = new RegExp(String.raw`(?:\bDOB\b|date of birth|birth ?date)\s*[:.]?\s*` + DATE, 'i').exec(t)
  if (dob) add('dob', dob[1])
  const exp = new RegExp(String.raw`(?:\bEXP\b|expir(?:es|ation)(?: date)?|date of expiration)\s*[:.]?\s*` + DATE, 'i').exec(t)
  if (exp && !greenCard) add(/passport/i.test(t) ? 'passport_expiry' : 'license_expiry', exp[1])
  const ein = /(?:\bEIN\b|employer identification number|employer'?s? (?:federal )?ID number)[^0-9]{0,40}(\d{2}-\d{7})\b/i.exec(t)
  if (ein) add('ein', ein[1])
  const itin = /\b(9\d{2})[- ]((?:5[0-9]|6[0-5]|7\d|8[0-8]|9[0-2]|9[4-9]))[- ](\d{4})\b/.exec(t)
  if (itin && /\bITIN\b|individual taxpayer/i.test(t)) add('itin', `${itin[1]}-${itin[2]}-${itin[3]}`)
  return out
}

/** Which vault value a form field takes, by its label (null: not one of them). */
export function vaultKeyFor(label: string): VaultKey | null {
  const l = label.toLowerCase()
  if (/\bssn\b|social security/.test(l)) return 'ssn'
  if (/\ba[- ]?(number|no\b|#)|alien (registration )?(number|no|#)|uscis (number|no|#)|uscis online account/.test(l)) return 'a_number'
  if (/green card|permanent resident card|resident card|form i-551/.test(l)) return /exp|valid until/.test(l) ? 'green_card_expiry' : /number|no\b|#|receipt/.test(l) ? 'green_card_number' : null
  if (/passport/.test(l)) return /exp|valid until/.test(l) ? 'passport_expiry' : /number|no\b|#|^passport$/.test(l.trim()) || l.trim() === 'passport' ? 'passport_number' : null
  if (/driver'?s?\s*licen[cs]e|\bdl\b|licen[cs]e (number|no|#)/.test(l)) return /exp/.test(l) ? 'license_expiry' : 'drivers_license'
  if (/date of birth|birth ?date|\bdob\b/.test(l)) return 'dob'
  if (/\bein\b|employer identification/.test(l)) return 'ein'
  if (/\bitin\b|individual taxpayer/.test(l)) return 'itin'
  return null
}

/** Shown on a card at fill time: enough to recognise it, not the whole number. */
export function masked(value: string): string {
  const v = value.trim()
  const tail = v.replace(/[^A-Za-z0-9]/g, '').slice(-4)
  return v.length <= 4 ? '••••' : `•••• ${tail}`
}

/** The confirm card's editable text: one "Label: value" line per number found. */
export function toLines(found: Found[]): string {
  return found.map((f) => `${VAULT_LABEL[f.key]}: ${f.value}`).join('\n')
}

/** Back from the (maybe edited) card: the lines whose label is one of the vault's, with a value. */
export function fromLines(text: string): Found[] {
  const out: Found[] = []
  for (const line of text.split('\n')) {
    const m = /^\s*([^:]+):\s*(.+?)\s*$/.exec(line)
    if (!m) continue
    const key = VAULT_KEYS.find((k) => VAULT_LABEL[k].toLowerCase() === m[1].trim().toLowerCase())
    if (key && m[2] && !out.some((f) => f.key === key)) out.push({ key, value: m[2].slice(0, 40) })
  }
  return out
}
