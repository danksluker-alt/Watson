// Pictures of every worker pose and idle activity (#workers) for design review: the whole page, plus a few desks.
// Usage: npm run build && xvfb-run -a node scripts/shot-workers.mjs /path/to/workers.png  (on a Mac, without xvfb-run)
import path from 'node:path'
import { _electron } from 'playwright'
const out = process.argv[2]
const app = await _electron.launch({ args: [path.resolve('scripts/lights-main.cjs')] })
await app.firstWindow()
const next = app.waitForEvent('window')
await app.evaluate(() => {
  globalThis.openLights('workers')
})
const page = await next
await page.setViewportSize({ width: 1100, height: 900 })
await page.waitForSelector('.desk')
await page.waitForTimeout(1500)
await page.screenshot({ path: out, fullPage: true })
const all = page.locator('.desk')
for (const i of [2, 4, 10]) await all.nth(i).screenshot({ path: out.replace('.png', `-d${i}.png`) })
await app.close()
