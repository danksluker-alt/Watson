// Today, step by step, for design review: the page, hovering Watson's face, Edit, a size change, the gallery, the
// view's settings, a new view, Focus, the setup steps and the calendar picker. Each step is a picture; a step that
// can't be done (a button missing or not working) is reported instead of stopping.
// Usage: npm run build && xvfb-run -a -s "-screen 0 1512x982x24" node scripts/look-today.mjs /path/to/out
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { startMockApi } from '../tests/e2e/mock-api.mjs'

const require = createRequire(import.meta.url)
const { _electron } = require('playwright')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(process.argv[2] ?? 'screenshots/today-look')
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const API_PORT = Number(process.env.E2E_API_PORT ?? 47967)
const { server } = await startMockApi(API_PORT)
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-today-'))
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ onboarded: true, pillShape: 'pill', mascot: true }))
const app = await _electron.launch({
  executablePath: require('electron'),
  args: ['--no-sandbox', root],
  env: {
    ...process.env,
    ANTHROPIC_API_KEY: 'test-key',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${API_PORT}`,
    WATSON_MOCK_DATA: `http://127.0.0.1:${API_PORT}`,
    WATSON_HELPER_CMD: `node ${path.join(root, 'tests/e2e/fake-helper.mjs')}`,
    FAKE_HELPER_PORT: String(Number(process.env.E2E_HELPER_PORT ?? 47968)),
    WATSON_FAKE_OS: '1',
    WATSON_USER_DATA: userData,
    WATSON_TTS: 'fake',
  },
})
const overlay = await app.firstWindow()
await overlay.waitForSelector('.island', { timeout: 60_000, state: 'attached' })
const opened = app.waitForEvent('window', { timeout: 15_000 })
await overlay.evaluate(() => window.watson.openWindow())
const home = await opened
await home.setViewportSize({ width: 1000, height: 900 }).catch(() => {})
await home.waitForSelector('.today-hero', { timeout: 15_000 })
await sleep(2500)
const notes = []
let n = 0
const shot = async (name) => {
  await sleep(450)
  await home.screenshot({ path: path.join(out, `${String(n++).padStart(2, '0')}-${name}.png`) })
}
const step = async (name, fn) => {
  try {
    await fn()
    await shot(name)
  } catch (e) {
    notes.push(`${name}: ${String(e).split('\n')[0].slice(0, 200)}`)
  }
}
const esc = async () => {
  await home.keyboard.press('Escape')
  await sleep(300)
}
await shot('page')
await step('face-hover', () => home.hover('.today-face'))
await step('face-menu', () => home.click('.today-face-tap'))
await step('face-menu-new', () => home.click('.face-menu .face-mode.add'))
await esc()
await step('edit', () => home.click('.today-edit'))
await step('edit-resize', () => home.click('.today-card2:first-child .size-switch button:not(.on)'))
await step('gallery', () => home.click('.today-add'))
await esc()
await step('done-editing', () => home.click('.today-edit'))
await step('view-sheet', () => home.click('.view-chip.on'))
await esc()
await step('new-view', () => home.click('.view-chip.add'))
await esc()
await step('focus-sheet', () => home.click('.focus-chip'))
await esc()
await step('setup-calendars', () => home.click('.setup-step[data-step="calendars"]'))
await esc()
await step('setup-people', () => home.click('.setup-step[data-step="people"]'))
await esc()
await step('calendar-picker', () => home.click('.k-events .cal-dots, .k-events .card-action, .k-events [aria-label*="alendar"]'))
await step('scrolled', () => home.evaluate(() => document.querySelector('.home-scroll')?.scrollTo(0, 600)))
fs.writeFileSync(path.join(out, 'notes.txt'), notes.join('\n') || 'every step worked')
console.log(notes.join('\n') || 'every step worked')
await app.close()
server.close()
