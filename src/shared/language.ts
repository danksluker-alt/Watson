// Is a sentence in a language other than English? The natural voice (Kokoro) speaks English only: a sentence in
// Portuguese, Spanish, Japanese… goes to the Mac's own voice for that language instead (the helper picks it).
// Pure and cheap: other scripts outright, and for Latin script, common short words of each language against English's.

const OTHER_SCRIPT = /[぀-ヿ㐀-鿿가-힯Ѐ-ӿ؀-ۿऀ-ॿ֐-׿฀-๿]/

const ENGLISH = new Set(
  "the and is are you to of it that this with for on was have be not what your can will do my me we a i in at by from it's i'll here there's now playing up next after song songs by an so just".split(' '),
)
const OTHERS = new Set(
  [
    // Spanish / Portuguese
    'el la los las un una que de del y es por para con no se lo le su sus muy más pero como está estoy hola gracias usted',
    'o os as um uma não você é são do da dos das em no na nos nas com mas também obrigado obrigada olá está estou isso',
    // French
    'le les des du et est une je tu il elle nous vous ils pas avec pour sur dans mais oui merci bonjour très c\'est',
    // German / Italian
    'der die das und ist nicht ich du wir sie mit auf für ein eine danke ja il gli di che è per sono ciao grazie',
  ]
    .join(' ')
    .split(' '),
)

export function looksForeign(text: string): boolean {
  if (OTHER_SCRIPT.test(text)) return true
  const words = text.toLowerCase().match(/[a-zà-ÿ']+/g) ?? []
  // A short sentence or a stray title ("Playing La Vie en Rose by Édith Piaf") stays English: it takes a real run of
  // another language's words to switch voices (a switch mid-answer sounds robotic).
  if (words.length < 4) return false
  let en = 0
  let other = 0
  for (const w of words) {
    if (ENGLISH.has(w)) en++
    else if (OTHERS.has(w)) other++
  }
  // Accented letters English rarely uses tip a close call.
  const accents = (text.match(/[ãõçñéèêáàâíóôúü]/gi) ?? []).length
  return other >= 2 && other + Math.min(accents, 3) * 0.5 > 2 * en + 1
}
