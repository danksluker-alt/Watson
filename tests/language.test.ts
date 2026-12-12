import { test } from 'node:test'
import assert from 'node:assert/strict'
import { looksForeign } from '../src/shared/language.ts'

test('sentences in other languages are told apart from English', () => {
  for (const t of ['Claro, posso te ajudar com isso agora.', 'Hola, ¿cómo estás? Estoy muy bien, gracias.', 'Bonjour, je suis très content de vous voir.', '今日はいい天気ですね。', 'Das ist nicht so einfach, aber wir schaffen das.'])
    assert.equal(looksForeign(t), true, t)
  for (const t of ['Sure, I can help you with that right now.', 'It is 72 degrees in Provo.', 'Playing Despacito by Luis Fonsi.', 'Okay.', 'The café on Main Street opens at nine.', 'Now playing La La Land by Justin Hurwitz.', 'Playing La Vie en Rose by Édith Piaf.', 'Up next: Que Sera Sera.'])
    assert.equal(looksForeign(t), false, t)
})
