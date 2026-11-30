import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyDictation, emptyDictation } from '../src/shared/dictation.ts'
import { applyWordbook, cleanWordbook, containsPhrase, isPlainWord, prepareText, replacing, tokens, wordbookVocabulary, type Wordbook } from '../src/shared/wordbook.ts'

const book: Wordbook = {
  words: ['Supabase', 'BYU', 'C++'],
  replacements: [{ from: 'cloud code', to: 'Claude Code' }, { from: 'gonna', to: 'going to' }],
  snippets: [{ trigger: 'my signature', text: 'Best,\nDan' }],
}

test('whole words only, any case, any separator between words', () => {
  assert.equal(replacing('art', 'ART', 'party art. Art!'), 'party ART. ART!')
  assert.equal(replacing('rendez vous', 'rendez-vous', 'See you at the Rendez-Vous point'), 'See you at the rendez-vous point')
  assert.equal(replacing('', 'x', 'nothing'), 'nothing')
  assert.ok(containsPhrase('cloud code', 'ask Cloud  Code please'))
  assert.ok(!containsPhrase('code', 'decoder'))
  assert.deepEqual(tokens('Rendez-vous !'), ['Rendez', 'vous'])
})

test('replacement text with $ signs stays literal', () => {
  assert.equal(replacing('price', '$1 and $&', 'the price'), 'the $1 and $&')
})

test('dictionary spellings, replacements and snippets', () => {
  assert.equal(applyWordbook('i use supabase and cloud code at byu', book), 'i use Supabase and Claude Code at BYU')
  assert.equal(applyWordbook("I'm gonna sign it: my signature", book), "I'm going to sign it: Best,\nDan")
  // Words that aren't plain (C++) never touch a lone letter.
  assert.equal(applyWordbook('plan c works', book), 'plan c works')
  assert.ok(!isPlainWord('C++') && !isPlainWord('a') && isPlainWord("O'Brien") && isPlainWord('Le Chat'))
})

test('snippets can be left out (requests to Watson) and are untouched by replacements', () => {
  assert.equal(applyWordbook('my signature please', book, { snippets: false }), 'my signature please')
  const b: Wordbook = { words: [], replacements: [{ from: 'best', to: 'BEST' }], snippets: [{ trigger: 'sig', text: 'Best wishes' }] }
  assert.equal(applyWordbook('best sig', b), 'BEST Best wishes')
  const p = prepareText('sig', b)
  assert.equal(p.text, '⟦1⟧')
  assert.deepEqual(p.snippets, { '⟦1⟧': 'Best wishes' })
})

test('typing into an app: a snippet keeps its own lines and capitals; commands still work', () => {
  const p = prepareText('thanks comma my signature', book)
  const r = applyDictation(emptyDictation(), p.text, p.snippets)
  assert.equal(r.edit.text, 'Thanks, Best,\nDan')
  // "scratch that" removes the whole phrase, snippet included, with the right number of backspaces.
  const again = applyDictation(r.state, 'scratch that')
  assert.equal(again.edit.deleteCount, 'Thanks, Best,\nDan'.length)
})

test('vocabulary and cleaning', () => {
  assert.deepEqual(wordbookVocabulary(book), ['Supabase', 'BYU', 'Claude Code', 'going to', 'my signature'])
  const c = cleanWordbook({ words: [' Supabase ', 'Supabase', ''], replacements: [{ from: '!!', to: 'x' }, { from: 'a b', to: '' }, { from: 'ok', to: 'OK' }], snippets: [{ trigger: 'sig', text: '  ' }, { trigger: 'x y', text: 'hi' }] })
  assert.deepEqual(c, { words: ['Supabase'], replacements: [{ from: 'ok', to: 'OK' }], snippets: [{ trigger: 'x y', text: 'hi' }] })
  assert.deepEqual(cleanWordbook(undefined), { words: [], replacements: [], snippets: [] })
})
