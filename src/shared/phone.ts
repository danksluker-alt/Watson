// Phone numbers as people say and save them: "(801) 555-1234", "+351 912 345 678", "07700 900123".

/** Whether what the user gave as "who" is a phone number rather than a name (7+ digits, only number characters). */
export function looksLikePhone(s: string): boolean {
  const t = s.trim()
  return /^\+?[\d\s().-]+$/.test(t) && (t.match(/\d/g) ?? []).length >= 7
}

/** Country calling codes for the regions Watson is most likely used in (the Mac's region picks one). */
const CALLING: Record<string, string> = {
  US: '1', CA: '1', PR: '1', GB: '44', IE: '353', PT: '351', ES: '34', FR: '33', DE: '49', IT: '39', NL: '31', BE: '32',
  CH: '41', AT: '43', SE: '46', NO: '47', DK: '45', FI: '358', PL: '48', BR: '55', MX: '52', AR: '54', CL: '56', CO: '57',
  PE: '51', AU: '61', NZ: '64', IN: '91', JP: '81', KR: '82', CN: '86', PH: '63', ZA: '27', NG: '234', KE: '254',
}

/**
 * The number as WhatsApp's link wants it: digits with the country code. A number saved without one
 * ("(801) 555-1234", "07700 900123") gets the Mac's region's code, its leading trunk 0 dropped.
 * Null when it can't be made complete (no "+", and the region is unknown).
 */
export function whatsAppNumber(n: string, region: string | undefined): string | null {
  const t = n.trim()
  const digits = t.replace(/\D/g, '')
  if (!digits) return null
  if (t.startsWith('+')) return digits
  if (t.startsWith('00')) return digits.slice(2)
  const code = region ? CALLING[region.toUpperCase()] : undefined
  if (!code) return null
  // Already written with the region's code ("1 801 555 1234", "351 912 345 678").
  if (digits.startsWith(code) && digits.length >= code.length + 9) return digits
  return code + digits.replace(/^0+/, '')
}
