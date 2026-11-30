// Films each light mode for review: screenshots/lights/<mode>.webm and an index.html that plays them.
// Usage: npm run build && node scripts/record-lights.mjs
import fs from 'node:fs'
import path from 'node:path'
import { _electron } from 'playwright'

// <mode> = as it looks in use; <mode>:circle = on the resting circle.
const MODES = ['listening', 'thinking', 'speaking', 'working', 'approve', 'done', 'error', 'notice', 'listening:circle', 'done:circle', 'approve:circle', 'approve:notch', 'working:notch', 'done:notch', 'notice:notch']
const out = path.resolve('screenshots/lights')
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const app = await _electron.launch({
  args: [path.resolve('scripts/lights-main.cjs')],
  recordVideo: { dir: out, size: { width: 760, height: 300 } },
})
const first = await app.firstWindow()
await first.waitForSelector('.light-preview')
for (const mode of MODES) {
  const next = app.waitForEvent('window')
  await app.evaluate((_e, h) => globalThis.openLights(h), `lights=${mode}`)
  const page = await next
  await page.waitForSelector('.sample-island')
  await sleep(/^(listening|speaking)/.test(mode) ? 5000 : 4200)
  const video = page.video()
  await page.close()
  await video.saveAs(path.join(out, `${mode.replace(':', '-')}.webm`))
  await video.delete()
  console.log(`recorded ${mode}`)
}
const all = first.video()
await first.close()
await all.saveAs(path.join(out, 'all.webm'))
await all.delete()
await app.close()

fs.writeFileSync(
  path.join(out, 'index.html'),
  `<!doctype html><meta charset="utf-8"><title>Watson lights</title>
<style>body{margin:0;padding:24px;background:#111;color:#eee;font:14px -apple-system,sans-serif}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(480px,1fr));gap:18px}
figure{margin:0}video{width:100%;border-radius:10px;display:block}figcaption{margin:6px 2px;opacity:.7}</style>
<h2>Watson light modes</h2><div class="grid">${MODES.map((m) => `<figure><video src="${m.replace(':', '-')}.webm" autoplay loop muted playsinline></video><figcaption>${m.replace(':', ' · ')}</figcaption></figure>`).join('')}</div>`,
)
console.log(`saved to ${out}`)
