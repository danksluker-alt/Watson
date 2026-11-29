import assert from 'node:assert/strict'
import { test } from 'node:test'
import { freePrompt, freeRoute, parseChartBlock, placeHint, privateScreen, sheetKind, sheetRoute, speakable, spokenLead, withoutHint } from '../src/shared/freeAnswer.ts'
import { readDisplay, splitMath } from '../src/shared/mathText.ts'
import { copiedMatches, detectLimit, retryAt } from '../src/main/freeLimits.ts'

test('easy, non-personal questions go to a free site without a model call', () => {
  for (const q of [
    'Solve x^2 - 5x + 6 = 0 step by step',
    'Solve 2x + 3 = 11 for me',
    'Find the derivative of sin(x) * x^2',
    'Simplify (3x^2 + 6x) / 3x',
    'Define ubiquitous',
    'What does serendipity mean?',
    'Explain how photosynthesis works',
    'Why is the sky blue?',
    'How does a refrigerator work?',
    'Walk me through long division step by step',
  ])
    assert.deepEqual(freeRoute(q), { kind: 'ask' }, q)
  assert.deepEqual(freeRoute("Summarize what's on my screen"), { kind: 'screen' })
  assert.deepEqual(freeRoute('Summarize this page'), { kind: 'screen' })
})

test('anything personal, actionable, or for another agent stays with Watson', () => {
  for (const q of [
    'How does my day look?',
    'What is the weather in Lisbon?',
    'How tall is the Eiffel Tower?',
    'Explain my calendar for tomorrow',
    'Ask Claude to explain this code',
    'Ask ChatGPT why the sky is blue',
    'Calculate my taxes',
    'Explain this email to me',
    'Send Sarah the definition of done',
    'Remind me to study',
    "What's on my screen?",
    'Open Safari',
    '',
  ])
    assert.equal(freeRoute(q), null, q)
})

test('where to show it: the user’s words, then the answer’s shape', () => {
  assert.equal(placeHint('Explain entropy and show it on the side'), 'side')
  assert.equal(placeHint('Define entropy, keep it in the panel'), 'panel')
  assert.equal(placeHint('Define entropy'), null)
  assert.equal(withoutHint('Explain entropy and show it on the side.'), 'Explain entropy.')
  assert.equal(sheetRoute('Ubiquitous means present everywhere.'), 'panel')
  assert.equal(sheetRoute('Short.', 'side'), 'side')
  assert.equal(sheetRoute('x'.repeat(700)), 'side')
  assert.equal(sheetRoute(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].join('\n')), 'side')
  assert.equal(sheetRoute('The roots are:\n$$x = 2$$'), 'side')
  assert.equal(sheetRoute('Use:\n```js\nx()\n```'), 'side')
  assert.equal(sheetRoute('| a | b |\n|---|---|\n| 1 | 2 |'), 'side')
  assert.equal(sheetRoute('1. Add.\n2. Divide.\n3. Check.'), 'side')
  assert.equal(sheetRoute('The answer is $x = 4$.'), 'panel')
  assert.equal(sheetKind('**Step 1:** factor\n**Step 2:** solve'), 'Step-by-step solution')
  assert.equal(sheetKind('Here:\n```chart\n{}\n```'), 'Answer with a chart')
  assert.equal(sheetKind('| a | b |\n|---|---|'), 'Answer with a table')
})

test('the prompt carries the question, the screen text when asked, and the short format note', () => {
  const p = freePrompt('Solve 2x = 4')
  assert.ok(p.startsWith('Solve 2x = 4\n\n(Answer in Markdown.'))
  assert.ok(p.includes('```chart'))
  const s = freePrompt('Summarize this', { text: 'Line one\nLine two', of: 'Safari · Article' })
  assert.ok(s.includes('Here is the text on my screen (Safari · Article):\n"""\nLine one\nLine two\n"""'))
  assert.ok(freePrompt('x', { text: 'a'.repeat(9000), of: 'X' }).includes('[…cut]'))
})

test('private screens never go to a website', () => {
  assert.ok(privateScreen({ bundleId: 'com.apple.mail' }))
  assert.ok(privateScreen({ bundleId: 'com.google.Chrome', title: 'Inbox (3) - dana@gmail.com - Gmail' }))
  assert.ok(privateScreen({ bundleId: 'com.apple.Safari', url: 'https://robinhood.com/' }))
  assert.ok(privateScreen({ bundleId: 'com.1password.1password' }))
  assert.ok(!privateScreen({ bundleId: 'com.apple.Safari', title: 'Photosynthesis - Wikipedia', url: 'https://en.wikipedia.org/wiki/Photosynthesis' }))
  assert.ok(!privateScreen({ bundleId: 'com.apple.TextEdit', title: 'Essay draft.txt' }))
})

test('chart blocks: the asked-for shape, and the shapes sites actually write', () => {
  assert.deepEqual(parseChartBlock('{"type":"bar","labels":["A","B"],"series":[{"name":"n","values":[1,2]}]}'), { type: 'bar', labels: ['A', 'B'], series: [{ name: 'n', values: [1, 2] }] })
  const loose = parseChartBlock("{type: 'line', labels: ['x0','x1','x2'], series: [{name: 'y', values: [0, 1, 4],}],}")
  assert.deepEqual(loose?.series[0].values, [0, 1, 4])
  assert.equal(loose?.type, 'line')
  const pts = parseChartBlock('{"series":[{"name":"y","points":[{"x":"1","y":2},{"x":"2","y":3}]}]}')
  assert.deepEqual(pts?.labels, ['1', '2'])
  assert.deepEqual(parseChartBlock('{"data":[3,5,8]}')?.labels, ['1', '2', '3'])
  assert.deepEqual(parseChartBlock('{"labels":["a"],"series":[{"name":"s","values":["1,200","5%"]}]}')?.series[0].values, [1200, 5])
  assert.equal(parseChartBlock('{"series":[{"values":[1]}]}'), null, 'one point is not a chart')
  assert.equal(parseChartBlock('{"series":[{"values":[1,"x"]}]}'), null, 'not numbers')
  assert.equal(parseChartBlock('not json at all'), null)
})

test('what Watson says: the first sentence, with math read as words', () => {
  assert.equal(speakable('The roots are $x^2 = 4$ and **two**.'), 'The roots are x squared equals 4 and two.')
  assert.equal(speakable('$\\frac{1}{2} + \\sqrt{9}$'), '1 over 2 plus the square root of 9')
  assert.equal(spokenLead('## Solution\n\nFactor the quadratic: $(x-2)(x-3)=0$. So the roots are 2 and 3. Then check.'), 'Factor the quadratic: (x minus 2)(x minus 3) equals 0. So the roots are 2 and 3.')
  assert.equal(spokenLead('Ubiquitous means present everywhere.'), 'Ubiquitous means present everywhere.')
  assert.ok(spokenLead('word '.repeat(200)).length <= 221)
  assert.equal(spokenLead('```js\ncode()\n```\nRun it once.'), 'Run it once.')
})

test('math in text: $…$, \\(…\\), $$…$$ and \\[…\\]; prices stay text', () => {
  assert.deepEqual(splitMath('Let $x^2$ be'), [{ t: 'text', v: 'Let ' }, { t: 'math', v: 'x^2', display: false }, { t: 'text', v: ' be' }])
  assert.deepEqual(splitMath('It costs $5 and $10 now'), [{ t: 'text', v: 'It costs $5 and $10 now' }])
  assert.deepEqual(splitMath('A \\(a+b\\) B'), [{ t: 'text', v: 'A ' }, { t: 'math', v: 'a+b', display: false }, { t: 'text', v: ' B' }])
  assert.deepEqual(splitMath('so $$x=1$$ ok'), [{ t: 'text', v: 'so ' }, { t: 'math', v: 'x=1', display: true }, { t: 'text', v: ' ok' }])
  assert.deepEqual(splitMath('\\[\\int_0^1 x\\,dx\\]'), [{ t: 'math', v: '\\int_0^1 x\\,dx', display: true }])
  assert.deepEqual(splitMath('Pay \\$20 today'), [{ t: 'text', v: 'Pay $20 today' }])
  assert.deepEqual(splitMath('$ not math $'), [{ t: 'text', v: '$ not math $' }])
  assert.deepEqual(readDisplay(['$$', 'a \\\\', 'b', '$$', 'after'], 0), { tex: 'a \\\\\nb', next: 4 })
  assert.deepEqual(readDisplay(['\\[ x = 1 \\]'], 0), { tex: 'x = 1', next: 1 })
  assert.equal(readDisplay(['$$ never closed'], 0), null)
  assert.equal(readDisplay(['plain'], 0), null)
})

test('limit walls, sign-in walls and errors are told apart from answers', () => {
  const now = new Date(2026, 10, 28, 10, 0).getTime()
  const l = detectLimit("You've reached your limit for GPT-5. Responses will use another model until it resets after 4:30 PM.", now)
  assert.equal(l?.reason, 'hit its free limit')
  assert.equal(new Date(l!.until).getHours(), 16)
  assert.equal(new Date(l!.until).getMinutes(), 30)
  assert.equal(detectLimit("You've hit the free plan limit.", now)?.until, now + 3 * 3600_000)
  assert.equal(detectLimit('Log in to continue chatting', now)?.reason, 'wants you to sign in')
  assert.equal(detectLimit('Verify you are human by completing the action below.', now)?.reason, 'wants a human check')
  assert.equal(detectLimit('Too many requests. Try again in 20 minutes.', now)?.until, now + 20 * 60_000)
  assert.equal(detectLimit('Upgrade to Plus to keep chatting', now)?.reason, 'wants an upgrade')
  assert.equal(detectLimit('Something went wrong. Please try again.', now)?.until, now + 30 * 60_000)
  // Real answers: calculus limits, a long answer that mentions signing in later on.
  assert.equal(detectLimit('The limit as x approaches 0 of sin(x)/x is 1, so the limit exists.', now), null)
  assert.equal(detectLimit(`${'Photosynthesis turns light into sugar. '.repeat(30)}You can sign in to continue reading on the site.`, now), null)
  assert.equal(detectLimit('', now), null)
})

test('retry times: relative, clock, date, tomorrow', () => {
  const now = new Date(2026, 10, 28, 10, 0).getTime()
  assert.equal(retryAt('try again in 2 hours', now), now + 2 * 3600_000)
  assert.equal(new Date(retryAt('until 9:15 am', now)!).getDate(), 29, 'a time already past is tomorrow')
  assert.equal(new Date(retryAt('resets after Dec 3', now)!).getMonth(), 11)
  assert.equal(new Date(retryAt('come back tomorrow', now)!).getDate(), 29)
  assert.equal(retryAt('no time here', now), null)
})

test('a copied answer must match the answer on screen', () => {
  const screen = 'To solve the equation, factor the quadratic into two binomials and set each factor equal to zero.'
  assert.ok(copiedMatches(screen, 'To **solve** the equation, factor the quadratic into two binomials:\n$$(x-2)(x-3)=0$$\nSet each factor equal to zero.'))
  assert.ok(!copiedMatches(screen, 'Totally different text that was on the clipboard before, about groceries and errands.'))
  assert.ok(!copiedMatches(screen, ''))
  assert.ok(copiedMatches('Yes.', 'Yes.'))
})
