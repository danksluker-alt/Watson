/**
 * Hides secrets (API keys, tokens, private keys, card numbers…) in text before it goes to the model or
 * is saved to disk. Patterns go from most specific to most generic. Each match becomes `[hidden:<type>]`
 * (a `.env` line keeps its name, "Bearer" keeps its word).
 *
 * Ported from Coucou's brain/src/mask.ts (MIT, Louis Raillé: THIRD_PARTY_NOTICES.md).
 */

type Pattern = { type: string; regex: RegExp }

const PATTERNS: Pattern[] = [
  { type: 'private-key', regex: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+ )?PRIVATE KEY-----/g },
  { type: 'anthropic-key', regex: /\bsk-ant-[a-zA-Z0-9\-_]{20,}/g },
  { type: 'openai-key', regex: /\bsk-proj-[a-zA-Z0-9\-_]{20,}/g },
  { type: 'stripe-key', regex: /\b(?:sk|rk)_(?:live|test)_[a-zA-Z0-9]{20,}/g },
  { type: 'stripe-webhook-secret', regex: /\bwhsec_[a-zA-Z0-9]{20,}/g },
  // Generic sk- keys after the specific ones (20+ characters: "sk-learn" stays).
  { type: 'api-key', regex: /\bsk-[a-zA-Z0-9]{20,}/g },
  { type: 'github-token', regex: /\b(?:github_pat_[a-zA-Z0-9_]{36,}|gh[pousr]_[a-zA-Z0-9]{36,})/g },
  { type: 'aws-key', regex: /\bAKIA[A-Z0-9]{16}\b/g },
  { type: 'google-key', regex: /\bAIza[0-9A-Za-z\-_]{30,}/g },
  { type: 'slack-token', regex: /\bxox[bporas]-[a-zA-Z0-9-]{20,}/g },
  { type: 'jwt', regex: /\beyJ[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}/g },
  { type: 'bearer-token', regex: /\bBearer\s+[a-zA-Z0-9_\-.]{20,}/g },
  { type: 'url-with-password', regex: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp|https?|ftp):\/\/[^:/\s@]+:[^@\s]{3,}@[^\s"']*/g },
  // .env lines with a sensitive name: the name is kept. '[' excluded so hidden values aren't hidden twice.
  {
    type: 'env-secret',
    regex: /^([A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|PASS|PRIVATE|AUTH|CREDENTIAL|CERT|SIGNING)[A-Z0-9_]*)=([^\s#[]{3,})$/gm,
  },
  // IBAN: nothing alphanumeric on either side (base64 blobs would match otherwise).
  { type: 'iban', regex: /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,6}(?:\s?[A-Z0-9]{1,4})?(?![A-Za-z0-9])/g },
  // Card numbers only as 4×4 with spaces (dashed = UUID pieces, 16 digits in a row = social media ids).
  { type: 'card-number', regex: /\b(?:\d{4} ){3}\d{4}\b/g },
]

export type Hidden = { text: string; hidden: Record<string, number> }

/** The text with its secrets hidden, and how many of each kind (for a log line: kinds and counts only). */
export function hideSecrets(input: string): Hidden {
  const hidden: Record<string, number> = {}
  let text = input
  for (const { type, regex } of PATTERNS) {
    regex.lastIndex = 0
    text = text.replace(regex, (match) => {
      hidden[type] = (hidden[type] ?? 0) + 1
      if (type === 'bearer-token') return `Bearer [hidden:${type}]`
      if (type === 'env-secret') return `${match.slice(0, match.indexOf('=') + 1)}[hidden:${type}]`
      return `[hidden:${type}]`
    })
  }
  return { text, hidden }
}

/** Just the text, secrets hidden. Cheap to call on anything: most text has no candidate at all. */
export function withoutSecrets(input: string): string {
  return input ? hideSecrets(input).text : input
}
