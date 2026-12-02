// "Send it to my wife": who that is comes from the user's own card in Contacts (its related names: Spouse, Mother,
// Partner…, or a label they typed, like "wife"). Pure, unit-tested.

/** Contacts' own labels for a related name, by the words people say. */
const LABELS: Record<string, string[]> = {
  spouse: ['wife', 'husband', 'spouse', 'hubby', 'missus'],
  partner: ['partner', 'girlfriend', 'boyfriend', 'fiancé', 'fiance', 'fiancée', 'fiancee'],
  mother: ['mom', 'mum', 'mother', 'mommy', 'mama'],
  father: ['dad', 'father', 'daddy', 'papa'],
  parent: ['parent'],
  brother: ['brother', 'bro'],
  sister: ['sister', 'sis'],
  child: ['son', 'daughter', 'kid', 'child'],
  friend: ['best friend', 'friend'],
  manager: ['boss', 'manager'],
  assistant: ['assistant'],
}

/** The relation in "my wife" / "to my mom" / "wife", or null for a name ("Ana"). */
export function relationOf(to: string): { word: string; label: string } | null {
  const t = to.trim().toLowerCase().replace(/^(to )?(my|our) /, '').replace(/[.!?]+$/, '')
  for (const [label, words] of Object.entries(LABELS)) if (words.includes(t)) return { word: t, label }
  return null
}

/**
 * Which of the user's related names the word means: a custom label equal to the word ("wife"), else Contacts' own
 * label (_$!<Spouse>!$_ → spouse). Several (two children) = all of them, so Watson asks which.
 */
export function relatedFor(word: string, related: { label: string; name: string }[]): string[] {
  const w = word.toLowerCase()
  const own = (l: string) => l.replace(/^_\$!<(.+)>!\$_$/, '$1').toLowerCase()
  const rel = relationOf(w)
  const exact = related.filter((r) => own(r.label) === w)
  const hits = exact.length ? exact : related.filter((r) => rel && (own(r.label) === rel.label || LABELS[rel.label]?.includes(own(r.label))))
  return [...new Set(hits.map((r) => r.name.trim()).filter(Boolean))]
}
