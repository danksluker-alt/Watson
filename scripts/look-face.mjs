// Watson's face with each hat and extra, and the editor on Today (for design review).
// Usage: npm run build && xvfb-run -a -s "-screen 0 1512x982x24" node scripts/look-face.mjs /path/to/out
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { startMockApi } from '../tests/e2e/mock-api.mjs'

const require = createRequire(import.meta.url)
const { _electron } = require('playwright')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(process.argv[2] ?? 'screenshots/face-look')
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const API_PORT = 47965
const { server } = await startMockApi(API_PORT)
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-face-'))
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ onboarded: true, pillShape: 'pill', mascot: true }))
const app = await _electron.launch({
  executablePath: require('electron'),
  args: ['--no-sandbox', '--force-device-scale-factor=2', root],
  env: { ...process.env, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${API_PORT}`, WATSON_MOCK_DATA: `http://127.0.0.1:${API_PORT}`, WATSON_HELPER_CMD: `node ${path.join(root, 'tests/e2e/fake-helper.mjs')}`, FAKE_HELPER_PORT: '47966', WATSON_FAKE_OS: '1', WATSON_USER_DATA: userData, WATSON_TTS: 'fake' },
})
const overlay = await app.firstWindow()
await overlay.waitForSelector('.island', { timeout: 60_000, state: 'attached' })
const opened = app.waitForEvent('window', { timeout: 15_000 })
await overlay.evaluate(() => window.watson.openWindow())
const home = await opened
await home.waitForSelector('.today-face', { timeout: 15_000 })
await sleep(1200)
await home.hover('.today-face')
await sleep(500)
await home.locator('.today-hero').screenshot({ path: path.join(out, 'hero-hover.png') })
await home.click('.today-face-tap')
await sleep(250)
await home.locator('.today-hero').screenshot({ path: path.join(out, 'hero-tap.png') })
await home.click('.today-face-pen')
await home.waitForSelector('.face-editor', { timeout: 5000 })
await sleep(800)
await home.locator('.today-sheet').screenshot({ path: path.join(out, 'editor.png') })
await home.evaluate(() => document.querySelector('.today-sheet-body')?.scrollTo(0, 400))
await sleep(500)
await home.locator('.today-sheet').screenshot({ path: path.join(out, 'editor-2.png') })
const combos = [
  ['plain', {}],
  ['beanie-sky', { faceHat: 'beanie', faceShell: 'sky' }],
  ['top-graphite-mustache', { faceHat: 'top', faceShell: 'graphite', faceExtras: ['mustache'] }],
  ['cap-mustache', { faceHat: 'cap', faceShell: 'cream', faceExtras: ['mustache'] }],
  ['santa', { faceHat: 'santa', faceShell: 'white', faceExtras: ['cheeks'] }],
  ['crown-gold', { faceHat: 'crown', faceShell: 'gold', faceExtras: [] }],
  ['headphones-mint', { faceHat: 'headphones', faceShell: 'mint' }],
  ['girl-rose', { faceHat: 'none', faceShell: 'rose', faceExtras: ['bow', 'lashes', 'cheeks'] }],
  ['girl-bow-beanie', { faceHat: 'beanie', faceShell: 'white', faceExtras: ['bow', 'lashes'] }],
  ['amber-lashes', { faceHat: 'none', faceShell: 'cream', faceFinish: 'amber', faceExtras: ['lashes', 'cheeks'] }],
  ['fluffy', { faceShell: 'fluffy', faceExtras: ['cheeks'] }],
  ['rust', { faceShell: 'rust', faceHat: 'top' }],
  ['armor', { faceShell: 'armor', faceHat: 'none', faceExtras: ['mustache'] }],
  ['gold-crown', { faceShell: 'gold', faceHat: 'crown' }],
]
for (const [name, patch] of combos) {
  await home.evaluate((p) => window.watson.setSettings({ faceHat: 'none', faceShell: 'cream', faceExtras: [], faceFinish: 'phosphor', ...p }), patch)
  await sleep(1700)
  await home.locator('.face-stage').screenshot({ path: path.join(out, `face-${name}.png`) })
}
// The pill with a hat and extras (small sizes must still read well).
await home.keyboard.press('Escape')
await home.evaluate(() => window.watson.setSettings({ faceHat: 'cap', faceShell: 'cream', faceExtras: ['mustache'], faceFinish: 'phosphor' }))
await sleep(1500)
await overlay.locator('.island').screenshot({ path: path.join(out, 'pill-cap-mustache.png') }).catch(() => {})
console.log('done')
await app.close()
server.close()
