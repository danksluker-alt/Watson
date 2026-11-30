// Settings → Your words: spellings Watson always gets right, replacements and snippets (src/shared/wordbook.ts).
// Edited locally and saved on Enter or when a field loses focus; half-filled rows stay here until complete.
import { useState } from 'react'
import type { Wordbook } from '@shared/wordbook'

const blank = (): Wordbook => ({ words: [], replacements: [], snippets: [] })

export function WordbookEditor({ value, onSave }: { value: Wordbook | undefined; onSave: (b: Wordbook) => void }) {
  const [book, setBook] = useState<Wordbook>(() => structuredClone(value ?? blank()))
  const [word, setWord] = useState('')
  const commit = (next: Wordbook = book) => onSave(next)
  const update = (next: Wordbook, save = false) => {
    setBook(next)
    if (save) commit(next)
  }
  const addWord = () => {
    const w = word.trim()
    if (!w || book.words.includes(w)) return setWord('')
    setWord('')
    update({ ...book, words: [...book.words, w] }, true)
  }
  const enter = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) (e.target as HTMLElement).blur()
  }

  return (
    <div className="wordbook">
      <div className="wb-section">
        <div className="wb-head" title="Names and words Watson should always spell your way, like Supabase or Ngozi. Also helps it hear them.">
          Spellings
        </div>
        <div className="wb-chips">
          {book.words.map((w) => (
            <span key={w} className="wb-chip">
              {w}
              <button aria-label={`Remove ${w}`} onClick={() => update({ ...book, words: book.words.filter((x) => x !== w) }, true)}>
                ×
              </button>
            </span>
          ))}
          <input
            className="text wb-add-word"
            placeholder="Add a word"
            value={word}
            maxLength={60}
            onChange={(e) => setWord(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addWord()}
            onBlur={addWord}
          />
        </div>
      </div>

      <div className="wb-section">
        <div className="wb-head" title="When Watson hears the first, it writes the second. Whole words only, any capitals.">
          Replacements
        </div>
        {book.replacements.map((r, i) => (
          <div key={i} className="wb-pair">
            <input
              className="text"
              aria-label="When I say"
              placeholder="When I say"
              value={r.from}
              maxLength={80}
              onChange={(e) => update({ ...book, replacements: book.replacements.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)) })}
              onBlur={() => commit()}
              onKeyDown={enter}
            />
            <span className="wb-arrow" aria-hidden>
              →
            </span>
            <input
              className="text"
              aria-label="Write"
              placeholder="Write"
              value={r.to}
              maxLength={200}
              onChange={(e) => update({ ...book, replacements: book.replacements.map((x, k) => (k === i ? { ...x, to: e.target.value } : x)) })}
              onBlur={() => commit()}
              onKeyDown={enter}
            />
            <button className="wb-remove" aria-label="Remove replacement" onClick={() => update({ ...book, replacements: book.replacements.filter((_, k) => k !== i) }, true)}>
              ×
            </button>
          </div>
        ))}
        <button className="link wb-new" onClick={() => update({ ...book, replacements: [...book.replacements, { from: '', to: '' }] })}>
          + Add a replacement
        </button>
      </div>

      <div className="wb-section">
        <div className="wb-head" title="Say the short phrase while dictating, get the whole text: an address, a signature, a sign-off. Only when dictating, never in requests to Watson.">
          Snippets
        </div>
        {book.snippets.map((s, i) => (
          <div key={i} className="wb-snippet">
            <div className="wb-pair">
              <input
                className="text"
                aria-label="Say"
                placeholder="Say, e.g. my address"
                value={s.trigger}
                maxLength={80}
                onChange={(e) => update({ ...book, snippets: book.snippets.map((x, k) => (k === i ? { ...x, trigger: e.target.value } : x)) })}
                onBlur={() => commit()}
                onKeyDown={enter}
              />
              <button className="wb-remove" aria-label="Remove snippet" onClick={() => update({ ...book, snippets: book.snippets.filter((_, k) => k !== i) }, true)}>
                ×
              </button>
            </div>
            <textarea
              aria-label="Get"
              placeholder="The text it becomes"
              rows={2}
              value={s.text}
              maxLength={4000}
              onChange={(e) => update({ ...book, snippets: book.snippets.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)) })}
              onBlur={() => commit()}
            />
          </div>
        ))}
        <button className="link wb-new" onClick={() => update({ ...book, snippets: [...book.snippets, { trigger: '', text: '' }] })}>
          + Add a snippet
        </button>
      </div>
    </div>
  )
}
