// Pictures of the Settings window for design review: the whole page in slices, then the Look group after each change.
// Runs the real app with the e2e fakes (fake helper, mock API) in visible windows.
// Usage: npm run build && xvfb-run -a -s "-screen 0 1512x982x24" node scripts/look-settings.mjs /path/to/out
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { startMockApi } from '../tests/e2e/mock-api.mjs'

const require = createRequire(import.meta.url)
const { _electron } = require('playwright')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(process.argv[2] ?? 'screenshots/settings-look')
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const API_PORT = Number(process.env.E2E_API_PORT ?? 47963)
const HELPER_PORT = Number(process.env.E2E_HELPER_PORT ?? 47964)
const { server } = await startMockApi(API_PORT)
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-settings-'))
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ onboarded: true, pillShape: 'notch', mascot: true, musicApp: 'spotify' }))
const app = await _electron.launch({
  executablePath: require('electron'),
  args: ['--no-sandbox', root],
  env: {
    ...process.env,
    ANTHROPIC_API_KEY: 'test-key',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${API_PORT}`,
    WATSON_MOCK_DATA: `http://127.0.0.1:${API_PORT}`,
    WATSON_HELPER_CMD: `node ${path.join(root, 'tests/e2e/fake-helper.mjs')}`,
    FAKE_HELPER_PORT: String(HELPER_PORT),
    WATSON_FAKE_OS: '1',
    WATSON_USER_DATA: userData,
    WATSON_TTS: 'fake',
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
  },
})
const overlay = await app.firstWindow()
await overlay.waitForSelector('.island', { timeout: 60_000, state: 'attached' })
const opened = app.waitForEvent('window', { timeout: 15_000 })
await overlay.evaluate(() => window.watson.openSettings())
const page = await opened
await page.waitForSelector('.settings .group', { timeout: 15_000 })
await sleep(1200)
const scroller = '.settings'
const total = await page.evaluate(() => document.scrollingElement.scrollHeight)
const view = await page.evaluate(() => window.innerHeight)
let i = 0
for (let y = 0; y < total; y += view - 60) {
  await page.evaluate((y) => window.scrollTo(0, y), y)
  await sleep(250)
  await page.screenshot({ path: path.join(out, `settings-${String(i++).padStart(2, '0')}.png`) })
}
// Each Look change, with the group in view.
const steps = process.env.LOOK_STEPS ? JSON.parse(process.env.LOOK_STEPS) : []
for (const [name, selector] of steps) {
  await page.click(selector)
  await sleep(700)
  await page.screenshot({ path: path.join(out, `look-${name}.png`) })
}
console.log(`${i} slices, ${total}px`)
void scroller
await app.close()
server.close()
