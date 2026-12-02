// Pictures of the pill / circle / notch while the dashboard is open, for design review: the dashboard hanging from it,
// then talking to Watson with the dashboard still open (listening, an answer), then back to rest. Runs the real app
// with the e2e fakes (fake helper, mock API) in visible windows and captures the whole screen each step.
// Usage: npm run build && xvfb-run -a -s "-screen 0 1512x982x24" node scripts/look-dashboard.mjs /path/to/out [notch|pill|circle]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { startMockApi } from '../tests/e2e/mock-api.mjs'

const require = createRequire(import.meta.url)
const { _electron } = require('playwright')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(process.argv[2] ?? 'screenshots/dashboard-look')
const shapes = process.argv[3] ? [process.argv[3]] : ['notch', 'pill', 'circle']
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const API_PORT = Number(process.env.E2E_API_PORT ?? 47961)
const HELPER_PORT = Number(process.env.E2E_HELPER_PORT ?? 47962)
const { server } = await startMockApi(API_PORT)

for (const shape of shapes) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-look-'))
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ onboarded: true, pillShape: shape, mascot: true }))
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
  if (shape === 'notch') await app.evaluate(() => globalThis.__watsonHousing?.(32, 185))
  await sleep(1500)
  // Each window on its own (with transparency), put back together at its real place on a dark desktop.
  const grab = async (name) => {
    await sleep(700)
    const parts = []
    for (const page of app.windows()) {
      const url = page.url()
      if (!(url.endsWith('index.html') || url.includes('#home'))) continue
      const b = await app.evaluate(({ BrowserWindow }, u) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL() === u)
        return w && w.isVisible() ? w.getBounds() : null
      }, url)
      if (!b) continue
      const png = await page.screenshot({ omitBackground: true }).catch(() => null)
      if (png) parts.push({ b, src: `data:image/png;base64,${png.toString('base64')}`, top: !url.includes('#home') })
    }
    const png = await app.evaluate(async ({ BrowserWindow, screen }, parts) => {
      const { width, height } = screen.getPrimaryDisplay().size
      const w = new BrowserWindow({ width, height, show: false, frame: false, paintWhenInitiallyHidden: true, webPreferences: { offscreen: true } })
      const imgs = [...parts].sort((a, b) => Number(a.top) - Number(b.top)).map((p) => `<img src="${p.src}" style="position:absolute;left:${p.b.x}px;top:${p.b.y}px;width:${p.b.width}px;height:${p.b.height}px">`).join('')
      await w.loadURL(`data:text/html,${encodeURIComponent(`<body style="margin:0;width:${width}px;height:${height}px;background:linear-gradient(160deg,#1f3b73,#3b2a66 45%,#b4577a);overflow:hidden">${imgs}</body>`)}`)
      await new Promise((r) => setTimeout(r, 400))
      const img = await w.webContents.capturePage()
      w.destroy()
      return img.toPNG().toString('base64')
    }, parts)
    fs.writeFileSync(path.join(out, `${shape}-${name}.png`), Buffer.from(png, 'base64'))
    console.log(`${shape}-${name}`)
  }
  await grab('0-rest')
  const opened = app.waitForEvent('window', { timeout: 15_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const home = await opened
  await home.waitForSelector('.today-hero h1', { timeout: 15_000 })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.focus())
  await sleep(1500)
  await grab('1-dashboard')
  // Every place in the sidebar (the dashboard window alone, as it looks).
  if (process.env.LOOK_PAGES) {
    for (const name of ['Today', 'Conversation', 'AI agents', 'Widgets', 'Library']) {
      await home.click(`.home-side nav button:has-text("${name}")`).catch(() => {})
      await sleep(900)
      await home.screenshot({ path: path.join(out, `${shape}-page-${name.replace(/ /g, '-').toLowerCase()}.png`) }).catch(() => {})
    }
    await home.click('.home-side nav button:has-text("Today")').catch(() => {})
    await sleep(600)
  }
  // Talk with the dashboard open: listening, then a typed question's answer, then rest again.
  await overlay.evaluate(() => window.watson.toggleListen())
  await sleep(900)
  await grab('2-listening')
  await overlay.evaluate(() => window.watson.cancel?.())
  await overlay.evaluate(() => window.watson.ask('How tall is the Eiffel Tower?'))
  await sleep(3500)
  await grab('3-answer')
  await overlay.evaluate(() => window.watson.dismiss?.())
  await sleep(1500)
  await grab('4-back')
  // Switching shape from the dashboard's own Settings path: the island glides to the new spot and stays there.
  if (process.env.LOOK_SWITCH) {
    const other = shape === 'notch' ? 'pill' : 'notch'
    await overlay.evaluate((k) => window.watson.setSettings({ pillShape: k }), other)
    await sleep(1400)
    await grab(`5-switched-to-${other}`)
    await overlay.evaluate((k) => window.watson.setSettings({ pillShape: k }), shape)
    await sleep(1400)
    await grab('6-switched-back')
  }
  await app.close()
}
server.close()
