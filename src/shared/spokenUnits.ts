// Temperatures said the way people say them (pure, tested): "45°F", "45 °F", "45° F", "45 degrees F" and "45°" are all
// "45 degrees", "-3°C" is "minus 3 degrees", "1°" is "1 degree". The unit letter is never read out: the user's own unit
// is the one Watson uses, so "F" or "Fahrenheit" only adds noise when spoken. Applied to every sentence the voice says.

const TEMP = /(^|[^\w.])([-−–]?)(\d+(?:\.\d+)?)(?:\s*°(?:\s*(?:[FC](?![a-z])|fahrenheit|celsius))?|\s+degrees?\s+(?:[FC](?![a-z])|fahrenheit|celsius))/gi

/** File extensions said aloud as nothing: "Green Card.pdf" → "Green Card". */
const FILE_EXT = /(\S)\.(?:pdf|png|jpe?g|heic|gif|webp|tiff?|docx?|xlsx?|pptx?|pages|numbers|key|txt|md|csv|rtf|zip|mov|mp4|m4a|mp3|wav|json|html?)\b/gi
/** Code-like names ("pdf.text", "ax.send", "~/Library/…") never belong in a sentence: dropped. */
const CODEISH = /\b[a-z]+\.[a-z]+(?:\.[a-z]+)*\b(?=\s+(?:timed out|failed|error))/g
const PATH = /(?:~|\/Users)\/[^\s,;]+/g

export function spokenUnits(text: string): string {
  return text
    .replace(TEMP, (_m, lead: string, minus: string, n: string) => `${lead}${minus ? 'minus ' : ''}${n} ${n === '1' && !minus ? 'degree' : 'degrees'}`)
    .replace(FILE_EXT, '$1')
    .replace(PATH, 'that file')
    .replace(CODEISH, 'it')
    .replace(/\s{2,}/g, ' ')
}
