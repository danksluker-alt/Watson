// A verse from the scriptures (Book of Mormon, Bible, Doctrine and Covenants, Pearl of Great Price), from the Church's
// own site (the text Gospel Library shows), never from the model's memory: a misquoted scripture is worse than none.
// Pure parts here (books, today's pick, links, reading verses out of a chapter page, "Alma 32:21", "D&C 5:16"); the
// fetch is src/main/tools/scripture.ts. Today's pick stays in the Book of Mormon.

/** `vol` = the site's volume folder (bofm, ot, nt, dc-testament, pgp); Book of Mormon books leave it out. */
export type Book = { slug: string; name: string; chapters: number; aliases?: string[]; vol?: string }

/** The books of the Book of Mormon with their chapter counts and the site's URL slugs. */
export const BOOK_OF_MORMON: Book[] = [
  { slug: '1-ne', name: '1 Nephi', chapters: 22, aliases: ['first nephi', '1 ne', '1ne'] },
  { slug: '2-ne', name: '2 Nephi', chapters: 33, aliases: ['second nephi', '2 ne', '2ne'] },
  { slug: 'jacob', name: 'Jacob', chapters: 7 },
  { slug: 'enos', name: 'Enos', chapters: 1 },
  { slug: 'jarom', name: 'Jarom', chapters: 1 },
  { slug: 'omni', name: 'Omni', chapters: 1 },
  { slug: 'w-of-m', name: 'Words of Mormon', chapters: 1, aliases: ['w of m'] },
  { slug: 'mosiah', name: 'Mosiah', chapters: 29 },
  { slug: 'alma', name: 'Alma', chapters: 63 },
  { slug: 'hel', name: 'Helaman', chapters: 16, aliases: ['hel'] },
  { slug: '3-ne', name: '3 Nephi', chapters: 30, aliases: ['third nephi', '3 ne', '3ne'] },
  { slug: '4-ne', name: '4 Nephi', chapters: 1, aliases: ['fourth nephi', '4 ne', '4ne'] },
  { slug: 'morm', name: 'Mormon', chapters: 9, aliases: ['morm'] },
  { slug: 'ether', name: 'Ether', chapters: 15 },
  { slug: 'moro', name: 'Moroni', chapters: 10, aliases: ['moro'] },
]
export const TOTAL_CHAPTERS = BOOK_OF_MORMON.reduce((n, b) => n + b.chapters, 0)

// [slug, name, chapters, ...aliases]
type Row = [string, string, number, ...string[]]
const vol = (v: string, rows: Row[]): Book[] => rows.map(([slug, name, chapters, ...aliases]) => ({ slug, name, chapters, vol: v, ...(aliases.length ? { aliases } : {}) }))

/** The Old and New Testaments, Doctrine and Covenants and Pearl of Great Price (the site's slugs). */
export const OTHER_BOOKS: Book[] = [
  ...vol('ot', [
    ['gen', 'Genesis', 50, 'gen'], ['ex', 'Exodus', 40, 'ex', 'exod'], ['lev', 'Leviticus', 27, 'lev'], ['num', 'Numbers', 36, 'num'],
    ['deut', 'Deuteronomy', 34, 'deut'], ['josh', 'Joshua', 24, 'josh'], ['judg', 'Judges', 21, 'judg'], ['ruth', 'Ruth', 4],
    ['1-sam', '1 Samuel', 31, 'first samuel', '1 sam'], ['2-sam', '2 Samuel', 24, 'second samuel', '2 sam'],
    ['1-kgs', '1 Kings', 22, 'first kings', '1 kgs'], ['2-kgs', '2 Kings', 25, 'second kings', '2 kgs'],
    ['1-chr', '1 Chronicles', 29, 'first chronicles', '1 chr'], ['2-chr', '2 Chronicles', 36, 'second chronicles', '2 chr'],
    ['ezra', 'Ezra', 10], ['neh', 'Nehemiah', 13, 'neh'], ['esth', 'Esther', 10, 'esth'], ['job', 'Job', 42],
    ['ps', 'Psalms', 150, 'psalm', 'ps', 'psa'], ['prov', 'Proverbs', 31, 'prov'], ['eccl', 'Ecclesiastes', 12, 'eccl'],
    ['song', 'Song of Solomon', 8, 'song of songs', 'song'], ['isa', 'Isaiah', 66, 'isa'], ['jer', 'Jeremiah', 52, 'jer'],
    ['lam', 'Lamentations', 5, 'lam'], ['ezek', 'Ezekiel', 48, 'ezek'], ['dan', 'Daniel', 12, 'dan'], ['hosea', 'Hosea', 14],
    ['joel', 'Joel', 3], ['amos', 'Amos', 9], ['obad', 'Obadiah', 1, 'obad'], ['jonah', 'Jonah', 4], ['micah', 'Micah', 7],
    ['nahum', 'Nahum', 3], ['hab', 'Habakkuk', 3, 'hab'], ['zeph', 'Zephaniah', 3, 'zeph'], ['hag', 'Haggai', 2, 'hag'],
    ['zech', 'Zechariah', 14, 'zech'], ['mal', 'Malachi', 4, 'mal'],
  ]),
  ...vol('nt', [
    ['matt', 'Matthew', 28, 'matt'], ['mark', 'Mark', 16], ['luke', 'Luke', 24], ['john', 'John', 21], ['acts', 'Acts', 28],
    ['rom', 'Romans', 16, 'rom'], ['1-cor', '1 Corinthians', 16, 'first corinthians', '1 cor'], ['2-cor', '2 Corinthians', 13, 'second corinthians', '2 cor'],
    ['gal', 'Galatians', 6, 'gal'], ['eph', 'Ephesians', 6, 'eph'], ['philip', 'Philippians', 4, 'phil', 'philip'], ['col', 'Colossians', 4, 'col'],
    ['1-thes', '1 Thessalonians', 5, 'first thessalonians', '1 thes', '1 thess'], ['2-thes', '2 Thessalonians', 3, 'second thessalonians', '2 thes', '2 thess'],
    ['1-tim', '1 Timothy', 6, 'first timothy', '1 tim'], ['2-tim', '2 Timothy', 4, 'second timothy', '2 tim'], ['titus', 'Titus', 3],
    ['philem', 'Philemon', 1, 'philem'], ['heb', 'Hebrews', 13, 'heb'], ['james', 'James', 5, 'jas'],
    ['1-pet', '1 Peter', 5, 'first peter', '1 pet'], ['2-pet', '2 Peter', 3, 'second peter', '2 pet'],
    ['1-jn', '1 John', 5, 'first john', '1 jn'], ['2-jn', '2 John', 1, 'second john', '2 jn'], ['3-jn', '3 John', 1, 'third john', '3 jn'],
    ['jude', 'Jude', 1], ['rev', 'Revelation', 22, 'revelations', 'rev'],
  ]),
  ...vol('dc-testament', [['dc', 'Doctrine and Covenants', 138, 'd&c', 'd and c', 'dc', 'doctrine & covenants', 'doctrine and covenants section', 'd&c section']]),
  ...vol('pgp', [
    ['moses', 'Moses', 8], ['abr', 'Abraham', 5, 'abr'], ['js-m', 'Joseph Smith—Matthew', 1, 'joseph smith matthew', 'js-m', 'jsm'],
    ['js-h', 'Joseph Smith—History', 1, 'joseph smith history', 'js-h', 'jsh'], ['a-of-f', 'Articles of Faith', 1, 'a of f'],
  ]),
]
const ALL_BOOKS = [...BOOK_OF_MORMON, ...OTHER_BOOKS]

const SITE = 'https://www.churchofjesuschrist.org/study/scriptures'

/** The site path of a chapter, e.g. "bofm/alma/32", "dc-testament/dc/5". */
export function chapterPath(book: Book, chapter: number): string {
  return `${book.vol ?? 'bofm'}/${book.slug}/${chapter}`
}

export function chapterUrl(book: Book, chapter: number): string {
  return `${SITE}/${chapterPath(book, chapter)}?lang=eng`
}

/** Opens at the verse (in Gospel Library when it's installed, else the website). */
export function verseUrl(book: Book, chapter: number, verse: number): string {
  return `${chapterUrl(book, chapter)}&id=p${verse}#p${verse}`
}

/** Days since 2000-01-01 in local time: the same pick all day, a new one tomorrow. */
export function dayNumber(d: Date): number {
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2000, 0, 1)) / 86_400_000)
}

/** Today's chapter: a different one each day, walking the whole book in a scattered order (not 1 Nephi 1 forever). */
export function dailyChapter(d: Date): { book: Book; chapter: number } {
  // 97 shares no factor with 239 chapters, so every chapter comes round once before any repeats.
  let i = (dayNumber(d) * 97) % TOTAL_CHAPTERS
  for (const book of BOOK_OF_MORMON) {
    if (i < book.chapters) return { book, chapter: i + 1 }
    i -= book.chapters
  }
  return { book: BOOK_OF_MORMON[0], chapter: 1 }
}

/** Today's verse among `count` (steady for the day). */
export function dailyVerse(d: Date, count: number): number {
  return count > 0 ? ((dayNumber(d) * 31 + 7) % count) + 1 : 1
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' }
const decode = (t: string) => t.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => (ENTITIES[e.toLowerCase()] ?? (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : m)))

/**
 * The verses of a chapter page: each `<p class="verse" … id="p21">` (or `data-aid` verse paragraphs), without
 * its number and the footnote letters (`<sup class="marker">`). Tolerant of attribute order and nesting.
 */
export function parseVerses(html: string): { n: number; text: string }[] {
  const out: { n: number; text: string }[] = []
  const re = /<p\b([^>]*\bclass="[^"]*\bverse\b[^"]*"[^>]*)>([\s\S]*?)<\/p>/gi
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const attrs = m[1]
    let body = m[2]
      .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
      .replace(/<span\b[^>]*class="[^"]*verse-number[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
      .replace(/<[^>]+>/g, '')
    body = decode(body).replace(/\s+/g, ' ').trim()
    const id = /\bid="p(\d+)"/.exec(attrs)?.[1]
    const lead = /^(\d+)\s+/.exec(body)
    const n = id ? Number(id) : lead ? Number(lead[1]) : out.length + 1
    if (lead) body = body.slice(lead[0].length)
    if (body) out.push({ n, text: body })
  }
  return out
}

/** Spoken book numbers ("first", "1st") as digits, so "First Corinthians 13" and "1st Nephi 3" are found. */
const ORDINAL: Record<string, string> = { first: '1', '1st': '1', second: '2', '2nd': '2', third: '3', '3rd': '3', fourth: '4', '4th': '4' }

/** "Alma 32:21", "1 Nephi 3:7", "D&C 5:16", "Isaiah 55:8", "moroni 10" → book, chapter, verse (verse optional); null if not a reference. */
export function parseReference(ref: string): { book: Book; chapter: number; verse?: number } | null {
  const clean = ref
    .toLowerCase()
    .replace(/[.,]/g, '')
    .replace(/\b(the )?(bible|book of mormon|kjv)\b/g, '')
    .replace(/[–—]/g, ' ')
    .replace(/^\s*(first|1st|second|2nd|third|3rd|fourth|4th)\b/, (w) => ORDINAL[w.trim()] ?? w)
  const m = /^\s*(.+?)\s*(\d+)(?:\s*:\s*(\d+))?(?:\s*-\s*\d+)?\s*$/.exec(clean)
  if (!m) return null
  const name = m[1].replace(/\s+/g, ' ').trim()
  const key = (t: string) => t.toLowerCase().replace(/[—–]/g, ' ').replace(/\s+/g, ' ')
  const book = ALL_BOOKS.find((b) => key(b.name) === name || b.slug === name || (b.aliases ?? []).includes(name))
  const chapter = Number(m[2])
  if (!book || chapter < 1 || chapter > book.chapters) return null
  return { book, chapter, ...(m[3] ? { verse: Number(m[3]) } : {}) }
}
