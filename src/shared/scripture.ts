// A verse from the Book of Mormon, from the Church's own site (the text Gospel Library shows), never from the
// model's memory: a misquoted scripture is worse than none. Pure parts here (books, today's pick, links,
// reading verses out of a chapter page, "Alma 32:21"); the fetch is src/main/tools/scripture.ts.

export type Book = { slug: string; name: string; chapters: number; aliases?: string[] }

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

const SITE = 'https://www.churchofjesuschrist.org/study/scriptures/bofm'

export function chapterUrl(slug: string, chapter: number): string {
  return `${SITE}/${slug}/${chapter}?lang=eng`
}

/** Opens at the verse (in Gospel Library when it's installed, else the website). */
export function verseUrl(slug: string, chapter: number, verse: number): string {
  return `${chapterUrl(slug, chapter)}&id=p${verse}#p${verse}`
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

/** "Alma 32:21", "1 Nephi 3:7", "moroni 10" → book, chapter, verse (verse optional); null if not a reference. */
export function parseReference(ref: string): { book: Book; chapter: number; verse?: number } | null {
  const m = /^\s*(.+?)\s+(\d+)(?::(\d+))?\s*$/.exec(ref.toLowerCase().replace(/\./g, ''))
  if (!m) return null
  const name = m[1].replace(/\s+/g, ' ')
  const book = BOOK_OF_MORMON.find((b) => b.name.toLowerCase() === name || b.slug === name || (b.aliases ?? []).includes(name))
  const chapter = Number(m[2])
  if (!book || chapter < 1 || chapter > book.chapters) return null
  return { book, chapter, ...(m[3] ? { verse: Number(m[3]) } : {}) }
}
