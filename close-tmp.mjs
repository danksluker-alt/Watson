import { chromium } from 'playwright'
const b = await chromium.connectOverCDP('http://localhost:9334')
const home = b.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('#home'))
console.log(await home.evaluate(() => document.querySelector('.home-frame').className + ' ' + document.visibilityState))
await new Promise((r) => setTimeout(r, Number(process.argv[2] || 0)))
await home.evaluate(() => window.watson.closeHome())
await b.close()
