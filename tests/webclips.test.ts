import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WEB_PRESETS, normalizeUrl, pageState, presetOf, presetUrl, rectFromParam, rectToParam, textInRect } from '../src/shared/webclips.ts'

test('presets: popular first, the rest under More, Any Website last, unique ids', () => {
  const firstMore = WEB_PRESETS.findIndex((p) => p.more)
  assert.ok(firstMore > 3 && WEB_PRESETS.slice(firstMore).every((p) => p.more || p.id === 'any'))
  assert.equal(WEB_PRESETS[WEB_PRESETS.length - 1].id, 'any')
  assert.equal(new Set(WEB_PRESETS.map((p) => p.id)).size, WEB_PRESETS.length)
  for (const p of WEB_PRESETS) if (!p.ask) assert.ok(normalizeUrl(p.url), p.id)
})

test('addresses: https added, only http(s) with a real host, no passwords in the address', () => {
  assert.equal(normalizeUrl('example.com/todo'), 'https://example.com/todo')
  assert.equal(normalizeUrl('localhost:4000/site'), 'http://localhost:4000/site')
  assert.equal(normalizeUrl('http://127.0.0.1:9/x'), 'http://127.0.0.1:9/x')
  assert.equal(normalizeUrl('javascript:alert(1)'), null)
  assert.equal(normalizeUrl('file:///etc/passwd'), null)
  assert.equal(normalizeUrl('not a url'), null)
  assert.equal(normalizeUrl('intranet'), null)
  assert.equal(normalizeUrl('https://me:secret@example.com'), null)
})

test('preset addresses: a Canvas school, a flight, an optional team', () => {
  const canvas = presetOf('canvas')!
  assert.equal(presetUrl(canvas, 'byu'), 'https://byu.instructure.com/')
  assert.equal(presetUrl(canvas, 'canvas.school.edu'), 'https://canvas.school.edu/')
  assert.equal(presetUrl(canvas, ''), null)
  assert.equal(presetUrl(presetOf('flight')!, 'ua 123'), 'https://www.flightaware.com/live/flight/UA123')
  assert.equal(presetUrl(presetOf('flight')!, 'hello'), null)
  assert.equal(presetUrl(presetOf('espn')!, ''), 'https://www.espn.com/scores')
  assert.equal(presetUrl(presetOf('espn')!, 'Utah Jazz'), 'https://www.espn.com/search/_/q/Utah%20Jazz')
  assert.equal(presetUrl(presetOf('github')!), 'https://github.com/notifications')
})

test('page state: content, a sign-in page, Google refusing embedded sign-in', () => {
  assert.equal(pageState({ url: 'https://x.com/todo', text: 'To do', password: false }), 'ok')
  assert.equal(pageState({ url: 'https://x.com/todo', text: '', password: true }), 'signin')
  assert.equal(pageState({ url: 'https://x.com/login?next=/todo', text: '', password: false }), 'signin')
  assert.equal(pageState({ url: 'https://login.school.edu/', text: '', password: false }), 'signin')
  assert.equal(pageState({ url: 'https://accounts.google.com/v3/signin/rejected', text: "Couldn't sign you in. This browser or app may not be secure.", password: false }), 'blocked')
})

test('area ↔ parameter', () => {
  assert.equal(rectToParam({ x: 10.4, y: 20, w: 300, h: 200.6 }), '10,20,300,201')
  assert.deepEqual(rectFromParam('10,20,300,201'), { x: 10, y: 20, w: 300, h: 201 })
  assert.equal(rectFromParam(''), null)
  assert.equal(rectFromParam('1,2,3'), null)
  assert.equal(rectToParam(null), 'page')
  assert.equal(rectFromParam('page'), null)
})

test('the text in an area: inside only, in reading order, lines joined, clipped', () => {
  const boxes = [
    { t: 'Header outside', x: 0, y: 0, w: 200, h: 20 },
    { t: 'Due Fri', x: 260, y: 120, w: 60, h: 16 },
    { t: 'Essay – Cell Structure', x: 40, y: 121, w: 200, h: 16 },
    { t: 'Quiz 4', x: 40, y: 160, w: 80, h: 16 },
    { t: 'Quiz 4', x: 40, y: 161, w: 80, h: 16 },
    { t: '   ', x: 40, y: 190, w: 80, h: 16 },
    { t: 'Sidebar', x: 900, y: 140, w: 80, h: 16 },
  ]
  const rect = { x: 20, y: 100, w: 400, h: 200 }
  assert.equal(textInRect(boxes, rect), 'Essay – Cell Structure  Due Fri\nQuiz 4')
  assert.ok(textInRect(boxes, null).startsWith('Header outside\n'))
  assert.equal(textInRect(boxes, rect, 12), 'Essay – Cel…')
})

test('voice: the site named → a preset and its page, or what it still needs', async () => {
  const { resolveSite, looksSignedOut, CANVAS_FINDER } = await import('../src/shared/webclips.ts')
  assert.equal(resolveSite('my Canvas widget')?.preset.id, 'canvas')
  assert.equal(resolveSite('canvas')?.url, null)
  assert.equal(resolveSite('canvas', 'byu')?.url, 'https://byu.instructure.com/')
  assert.equal(resolveSite('canvas.byu.edu')?.url, 'https://canvas.byu.edu/')
  assert.equal(resolveSite('canvas', "don't know")?.url, CANVAS_FINDER)
  assert.equal(resolveSite('github notifications')?.url, 'https://github.com/notifications')
  assert.equal(resolveSite('tesla.com')?.preset.id, 'tesla')
  assert.equal(resolveSite('my email')?.preset.id, 'gmail')
  assert.equal(resolveSite('hacker news')?.preset.id, 'hn')
  const any = resolveSite('news.example.org/today')
  assert.equal(any?.preset.id, 'any')
  assert.equal(any?.url, 'https://news.example.org/today')
  assert.equal(any?.name, 'news.example.org')
  assert.equal(resolveSite('something nice'), null)
  assert.equal(resolveSite('javascript:alert(1)'), null)
  assert.ok(looksSignedOut('Welcome to Robinhood. Sign up  Log in'))
  assert.ok(!looksSignedOut('Portfolio $12,480  Account  Log out'))
  assert.ok(!looksSignedOut('To Do  Essay due Friday'))
})

test('a site icon: apple-touch-icon first, then the largest icon, then the usual fallbacks', async () => {
  const { iconCandidates } = await import('../src/shared/webclips.ts')
  const html = `<link rel="icon" href="/favicon-16.png" sizes="16x16"><link rel="icon" type="image/png" sizes="192x192" href="icon-192.png">
    <link rel="apple-touch-icon" href="https://cdn.example.com/touch.png?a=1&amp;b=2"><link rel="mask-icon" href="/mask.svg"><link rel="icon" href="data:image/png;base64,AA">`
  assert.deepEqual(iconCandidates(html, 'https://hills.example/home'), [
    'https://cdn.example.com/touch.png?a=1&b=2',
    'https://hills.example/icon-192.png',
    'https://hills.example/favicon-16.png',
    'https://hills.example/apple-touch-icon.png',
    'https://hills.example/favicon.ico',
  ])
  assert.deepEqual(iconCandidates('', 'not a url'), [])
})

test('website widgets stay signed in: session cookies are kept 30 days, others untouched', async () => {
  const { keepCookie } = await import('../src/shared/webclips.ts')
  const now = Date.UTC(2026, 11, 1)
  const kept = keepCookie({ name: 'sid', value: 'x', domain: '.robinhood.com', path: '/', secure: true, httpOnly: true, session: true, sameSite: 'lax' }, now)
  assert.deepEqual(kept, { url: 'https://robinhood.com/', name: 'sid', value: 'x', domain: '.robinhood.com', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: now / 1000 + 30 * 86_400 })
  assert.equal(keepCookie({ name: 'a', value: 'b', domain: 'x.com', session: false, expirationDate: 123 }, now), null)
  const host = keepCookie({ name: '__Host-token', value: 'v', domain: 'learningsuite.byu.edu', path: '/', secure: true, session: true, hostOnly: true }, now)!
  assert.equal(host.domain, undefined)
  assert.equal(host.url, 'https://learningsuite.byu.edu/')
})

test('a website widget area turns into a clean figure', async () => {
  const { areaFigures } = await import('../src/shared/webclips.ts')
  const f = areaFigures('Investing\n$12,480.55\n+$256.10 (2.10%) Today\n1D 1W 1M 3M YTD 1Y ALL\nBuying power $310.22')
  assert.deepEqual(f, { headline: '$12,480.55', label: 'Investing', sub: '+$256.10 (2.10%) Today', lines: ['1D 1W 1M 3M YTD 1Y ALL', 'Buying power $310.22'] })
  assert.equal(areaFigures('Current grade\n94.2%\nHIST 201')?.headline, '94.2%')
  assert.equal(areaFigures('Welcome back\nSign in to continue'), null)
})

test('withoutSessionKey drops an expiring session code from the first folder only', async () => {
  const { withoutSessionKey } = await import('../src/shared/webclips.ts')
  assert.equal(withoutSessionKey('https://learningsuite.byu.edu/.IqAf/student/top/prioritizer'), 'https://learningsuite.byu.edu/student/top/prioritizer')
  assert.equal(withoutSessionKey('https://learningsuite.byu.edu/.IqAf'), 'https://learningsuite.byu.edu/')
  assert.equal(withoutSessionKey('https://example.com/student/.hidden/x'), 'https://example.com/student/.hidden/x')
  assert.equal(withoutSessionKey('https://byu.instructure.com/courses/1'), 'https://byu.instructure.com/courses/1')
  assert.equal(withoutSessionKey('not a url'), 'not a url')
})
