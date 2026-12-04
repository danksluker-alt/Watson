import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BOOK_OF_MORMON, TOTAL_CHAPTERS, chapterPath, dailyChapter, dailyVerse, parseReference, parseVerses, verseUrl } from '../src/shared/scripture.ts'

test('the Book of Mormon has 239 chapters and every one comes round', () => {
  assert.equal(TOTAL_CHAPTERS, 239)
  const seen = new Set<string>()
  const d = new Date(2026, 0, 1)
  for (let i = 0; i < 239; i++) {
    const { book, chapter } = dailyChapter(new Date(d.getFullYear(), d.getMonth(), d.getDate() + i))
    seen.add(`${book.slug} ${chapter}`)
    assert.ok(chapter >= 1 && chapter <= book.chapters)
  }
  assert.equal(seen.size, 239)
  // Same day, same pick.
  assert.deepEqual(dailyChapter(new Date(2026, 11, 1, 8)), dailyChapter(new Date(2026, 11, 1, 21)))
  const v = dailyVerse(new Date(2026, 11, 1), 30)
  assert.ok(v >= 1 && v <= 30)
})

test('verses come out of a chapter page without numbers or footnote letters', () => {
  const html = `<header><h1>Alma 32</h1></header>
  <p class="title-number">Chapter 32</p>
  <p class="verse" data-aid="1" id="p21"><span class="verse-number">21 </span>And now as I said concerning faith—<a class="study-note-ref" href="#note21a"><sup class="marker" data-value="a"></sup>faith</a> is not to have a perfect <a class="study-note-ref"><sup class="marker">b</sup>knowledge</a> of things; therefore if ye have faith ye hope for things which are &lt;not seen&gt;, which are true.</p>
  <p data-aid="2" id="p22" class="verse"><span class="verse-number">22 </span>And now, behold, I say unto you, and I would that ye should remember, that God is &#8217;merciful&#8217; unto all.</p>`
  const v = parseVerses(html)
  assert.deepEqual(v.map((x) => x.n), [21, 22])
  assert.equal(v[0].text, 'And now as I said concerning faith—faith is not to have a perfect knowledge of things; therefore if ye have faith ye hope for things which are <not seen>, which are true.')
  assert.ok(v[1].text.includes('’merciful’'))
  assert.deepEqual(parseVerses('<p class="verse">5 Plain verse.</p>'), [{ n: 5, text: 'Plain verse.' }])
})

test('references and links', () => {
  const r = parseReference('Alma 32:21')!
  assert.equal(r.book.slug, 'alma')
  assert.equal(r.chapter, 32)
  assert.equal(r.verse, 21)
  assert.equal(parseReference('1 Nephi 3:7')?.book.name, '1 Nephi')
  assert.equal(parseReference('moroni 10')?.verse, undefined)
  assert.equal(parseReference('Alma 99'), null)
  assert.equal(parseReference('Alma 99'), null)
  const dc = parseReference('D&C 5:16')!
  assert.equal(chapterPath(dc.book, dc.chapter), 'dc-testament/dc/5')
  assert.equal(dc.verse, 16)
  assert.equal(parseReference('Doctrine and Covenants 4:2')?.book.slug, 'dc')
  assert.equal(chapterPath(parseReference('Isaiah 55:8 Bible')!.book, 55), 'ot/isa/55')
  assert.equal(parseReference('John 3:16')?.book.vol, 'nt')
  assert.equal(parseReference('First Corinthians 13:4')?.book.slug, '1-cor')
  assert.equal(parseReference('1st Nephi 3:7')?.book.slug, '1-ne')
  assert.equal(parseReference('Psalm 23')?.book.slug, 'ps')
  assert.equal(parseReference('Moses 1:39')?.book.vol, 'pgp')
  assert.equal(parseReference('Joseph Smith—History 1:17')?.book.slug, 'js-h')
  assert.equal(parseReference('John 3:16-17')?.verse, 16)
  assert.equal(parseReference('D&C 139'), null)
  assert.equal(parseReference('hello there'), null)
  assert.equal(verseUrl(r.book, 32, 21), 'https://www.churchofjesuschrist.org/study/scriptures/bofm/alma/32?lang=eng&id=p21#p21')
  assert.equal(BOOK_OF_MORMON.length, 15)
})
