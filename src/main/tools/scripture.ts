// A Book of Mormon verse, word for word from the Church's site (the text Gospel Library shows). Today's pick
// changes daily (shared/scripture.ts); a reference ("Alma 32:21") reads that verse. The chapter page is
// read first; if it has no verse paragraphs (a page drawn by script), the site's content API is tried.
import { chapterUrl, dailyChapter, dailyVerse, parseReference, parseVerses, verseUrl } from '@shared/scripture'
import { fetchRetry } from './net'

// WATSON_MOCK_DATA points every data source at a local mock server (tests only).
const MOCK = process.env.WATSON_MOCK_DATA
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Watson', Accept: 'text/html,application/json' }

async function chapterVerses(slug: string, chapter: number): Promise<{ n: number; text: string }[]> {
  if (MOCK) {
    const res = await fetchRetry(`${MOCK}/scriptures/bofm/${slug}/${chapter}`)
    return parseVerses(await res.text())
  }
  const page = await fetchRetry(chapterUrl(slug, chapter), { headers: HEADERS }, { timeoutMs: 8000 }).catch(() => null)
  const fromPage = page?.ok ? parseVerses(await page.text()) : []
  if (fromPage.length) return fromPage
  const api = await fetchRetry(`https://www.churchofjesuschrist.org/study/api/v3/language-pages/type/content?lang=eng&uri=/scriptures/bofm/${slug}/${chapter}`, { headers: HEADERS }, { timeoutMs: 8000 })
  if (!api.ok) throw new Error(`The scriptures site answered ${api.status}.`)
  const j = (await api.json()) as { content?: { body?: string } }
  return parseVerses(j.content?.body ?? '')
}

export type Verse = { reference: string; text: string; url: string }

export async function bookOfMormonVerse(reference?: string, now = new Date()): Promise<Verse> {
  const asked = reference?.trim() ? parseReference(reference) : null
  if (reference?.trim() && !asked) throw new Error(`“${reference}” isn't a Book of Mormon reference I know (for example “Alma 32:21”).`)
  const { book, chapter } = asked ?? dailyChapter(now)
  const verses = await chapterVerses(book.slug, chapter)
  if (!verses.length) throw new Error(`I couldn't read ${book.name} ${chapter} from the scriptures site.`)
  const want = asked?.verse ?? verses[dailyVerse(now, verses.length) - 1]?.n
  const v = verses.find((x) => x.n === want) ?? verses[0]
  return { reference: `${book.name} ${chapter}:${v.n}`, text: v.text, url: verseUrl(book.slug, chapter, v.n) }
}
