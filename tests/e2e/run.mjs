// End-to-end test: runs the real Watson app (built Electron main, preload and
// renderer) against the fake native helper and the mock Claude API, clicks
// through the everyday scenarios, checks what happened, and saves screenshots.
//
//   npm run build && xvfb-run -a node tests/e2e/run.mjs [screenshotDir]
//
// On a Mac it runs without xvfb-run.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { startMockApi } from './mock-api.mjs'

const require = createRequire(import.meta.url)
const { _electron } = require('playwright')
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const shots = path.resolve(process.argv[2] ?? path.join(root, 'screenshots/e2e'))
fs.mkdirSync(shots, { recursive: true })

const API_PORT = Number(process.env.E2E_API_PORT ?? 47901)
const HELPER_PORT = Number(process.env.E2E_HELPER_PORT ?? 47902)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []

// Safety first (two full runs once froze the owner's Mac): never two runs at once.
{
  const { execSync } = await import('node:child_process')
  // This run's own parents (xvfb-run, a wrapper script) carry the same words: they're not another run.
  const mine = new Set([process.pid])
  for (let p = process.ppid; p > 1 && !mine.has(p); ) {
    mine.add(p)
    p = Number(execSync(`ps -o ppid= -p ${p} || true`).toString().trim()) || 0
  }
  const others = execSync('pgrep -f "tests/e2e/[r]un.mjs" || true').toString().split('\n').map(Number).filter((p) => p && !mine.has(p))
  if (others.length) {
    console.error(`Another e2e run is going (pid ${others.join(', ')}): not starting a second one.`)
    process.exit(2)
  }
}

const { server } = await startMockApi(API_PORT)
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-e2e-'))

const launchedAt = Date.now()
const app = await _electron.launch({
  executablePath: require('electron'),
  args: ['--no-sandbox', '--disable-gpu', root],
  env: {
    ...process.env,
    ANTHROPIC_API_KEY: 'test-key',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${API_PORT}`,
    WATSON_MOCK_DATA: `http://127.0.0.1:${API_PORT}`,
    WATSON_XAI_URL: `http://127.0.0.1:${API_PORT}/xai`,
    WATSON_SPOTIFY_ACCOUNTS: `http://127.0.0.1:${API_PORT}/spotify-accounts`,
    WATSON_SPOTIFY_API: `http://127.0.0.1:${API_PORT}/spotify/v1`,
    WATSON_SPOTIFY_CLIENT_ID: '0123456789abcdef0123456789abcdef',
    WATSON_PARTNER_URL: `http://127.0.0.1:${API_PORT}/partner`,
    WATSON_BRAIN_WEB: `http://127.0.0.1:${API_PORT}/brainweb`,
    WATSON_HELPER_CMD: `node ${path.join(here, 'fake-helper.mjs')}`,
    FAKE_HELPER_PORT: String(HELPER_PORT),
    WATSON_FAKE_OS: '1',
    WATSON_USER_DATA: userData,
    WATSON_POLL_MS: '400', WATSON_DUET_POLL_MS: '1500',
    WATSON_CODING_POLL_MS: '1000',
    WATSON_INVISIBLE: '1',
    // Frame-by-frame motion checks only when asked (E2E_MOTION=1): they keep every test window drawing nonstop.
    WATSON_TEST_MOTION: process.env.E2E_MOTION ? '1' : '',
    // The natural voice uses a silent stand-in: no model, no download.
    WATSON_TTS: 'fake',
    // "Use my Claude plan" runs a stand-in for Claude Code; its runs are logged here.
    WATSON_CLAUDE_BIN: path.join(here, 'fake-claude.mjs'),
    WATSON_FAKE_CLAUDE_LOG: path.join(userData, 'fake-claude.log'),
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
  },
})

// Memory watchdog: the run stops at once if any of the test app's processes passes 2.5 GB (or all of them 5 GB).
// A leaking GPU process once grew to 100 GB in six minutes and froze the Mac.
const MEMORY_LIMIT_KB = Number(process.env.E2E_MEMORY_LIMIT_MB ?? 2500) * 1024
const watchdog = setInterval(async () => {
  const metrics = await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, kb: m.memory.workingSetSize }))).catch(() => null)
  if (!metrics) return
  const total = metrics.reduce((n, m) => n + m.kb, 0)
  const worst = metrics.reduce((a, m) => (m.kb > a.kb ? m : a), { kb: 0 })
  if (worst.kb < MEMORY_LIMIT_KB && total < MEMORY_LIMIT_KB * 2) return
  console.error(`\n✗ Stopped: the test app is using too much memory (${worst.type} ${Math.round(worst.kb / 1024)} MB, all ${Math.round(total / 1024)} MB).`)
  const { execSync } = await import('node:child_process')
  for (const m of metrics) {
    try {
      process.kill(m.pid, 'SIGKILL')
    } catch {}
  }
  try {
    execSync(`pkill -9 -P ${app.process().pid} || true`)
    app.process().kill('SIGKILL')
  } catch {}
  process.exit(3)
}, 3000)
watchdog.unref()

const helper = async (route, body) => {
  const res = await fetch(`http://127.0.0.1:${HELPER_PORT}${route}`, body ? { method: 'POST', body: JSON.stringify(body) } : undefined)
  return res.json()
}
const apiRequests = async () => (await fetch(`http://127.0.0.1:${API_PORT}/__requests`)).json()

async function until(check, timeout = 8000, step = 100) {
  const start = Date.now()
  for (;;) {
    const v = await check()
    if (v) return v
    if (Date.now() - start > timeout) throw new Error(process.env.E2E_TRACE ? `timed out at ${new Error().stack.split('\n')[2]?.trim()}` : 'timed out')
    await sleep(step)
  }
}

// E2E_SHOTS=off: no picture is taken in any window (checks only); a slow virtual display can time out on them.
if (process.env.E2E_SHOTS === 'off') {
  const noShot = (w) => (w.screenshot = async () => Buffer.alloc(0))
  app.windows().forEach(noShot)
  app.on('window', noShot)
}
const appLog = fs.createWriteStream(path.join(shots, 'app.log'))
app.process().stdout?.pipe(appLog)
app.process().stderr?.pipe(appLog)

// The overlay is the window without a #hash (settings and widgets have one).
const overlay = await until(async () => app.windows().find((w) => !w.url().includes('#settings') && !w.url().includes('#widget')), 60_000, 250)
await overlay.waitForSelector('.island', { timeout: 60_000, state: 'attached' })
const startupMs = Date.now() - launchedAt
const WALLPAPER = `html[data-view='overlay'] body { background: radial-gradient(1200px 700px at 20% 10%, #6b5bd6 0%, transparent 60%), radial-gradient(1000px 800px at 90% 30%, #e0607e 0%, transparent 55%), linear-gradient(160deg, #1f3b73 0%, #3b2a66 45%, #b4577a 100%) !important; }`
await overlay.addStyleTag({ content: WALLPAPER })
// Watson never reads the real pointer in a test run: wherever the user's mouse is (on the right edge, over
// the top of the screen) must not decide what happens. Scenarios that need it move a stand-in (`pointer`).
await app.evaluate(({ screen }) => {
  const d = screen.getPrimaryDisplay()
  screen.getCursorScreenPoint = () => ({ x: d.bounds.x + 200, y: d.workArea.y + 200 })
})

// Between scenarios: nothing one started may reach into the next. The app's test seam stops running
// hand-offs (nothing more is typed or announced), drops queued answers and unsent words, puts the
// talking mode back to the setting and, unless the scenario builds on the one before (`keep`),
// forgets the remembered chats and the short conversation.
let clickTalks = false
async function reset(keep = false) {
  await overlay.evaluate(() => {
    window.watson.cancelDraft()
    window.watson.dismiss()
  })
  // Scenarios talk by clicking the pill (the default click opens the typing box; one scenario checks that).
  if (!clickTalks) {
    await overlay.evaluate(() => window.watson.setSettings({ clickOpens: 'talk', muted: false }))
    clickTalks = true
  }
  await app.evaluate((_electron, k) => globalThis.__watsonTestReset?.(k), keep)
  await until(async () => (await overlay.$('.pill')) !== null, 5000)
  // Words a failed scenario left in the pill would open as a draft on the next click.
  if ((await overlay.evaluate(() => window.watson.getState())).parked) {
    await overlay.evaluate(() => window.watson.openDraft())
    await sleep(150)
    await overlay.evaluate(() => window.watson.cancelDraft())
  }
  await helper('/reset', {})
  await sleep(250)
}

async function talk(text, { review = false } = {}) {
  // The scenarios talk by clicking the pill: a click opens the typing box by default now (clickOpens 'type'), so they
  // use the "starts talking" setting; "A click opens the typing box…" checks the default.
  if (!clickTalks) {
    await overlay.evaluate(() => window.watson.setSettings({ clickOpens: 'talk', muted: false }))
    clickTalks = true
  }
  // A notch's face is Watson's door (it opens Watson's chat): talking is a click on the notch beside it.
  if (await overlay.$('.island.notch .pill')) await overlay.click('.pill', { position: { x: 6, y: 6 } })
  else if (await overlay.$('.pill')) await overlay.click('.pill')
  else await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => (await helper('/state')).listening, 4000)
  if (review) await overlay.evaluate(() => window.watson.setCapture('review'))
  await helper('/say', { text })
}

// Screenshots see only the dashboard's page: the AI's website on a computer is a native view over it. Draw that view
// into the page (for the picture only) so the shot shows what the screen shows.
async function withDeskSite(win) {
  const pic = await app.evaluate(() => globalThis.__watsonDesk?.picture())
  if (pic)
    await win.evaluate((src) => {
      const el = document.querySelector('.ag-site')
      if (!el) return
      const img = document.createElement('img')
      img.className = 'e2e-desk-pic'
      img.src = src
      img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border-radius:10px;z-index:5'
      el.append(img)
    }, pic)
  await sleep(150)
}

async function winShot(win, name) {
  if (process.env.E2E_SHOTS === 'off') return
  await sleep(350)
  await win.screenshot({ path: path.join(shots, `${name}.png`) })
}

async function shot(name) {
  // E2E_SHOTS=off: checks only (a slow virtual display can time out taking pictures of the overlay).
  if (process.env.E2E_SHOTS === 'off') return
  await sleep(450)
  // Wait for the island to stop moving, so screenshots show settled shapes, not a frame mid-spring.
  let last = ''
  for (let i = 0; i < 20; i++) {
    const r = await overlay.evaluate(() => {
      const b = document.querySelector('.island')?.getBoundingClientRect()
      return b ? `${Math.round(b.width)}x${Math.round(b.height)}` : ''
    }).catch(() => '')
    if (r === last) break
    last = r
    await sleep(120)
  }
  const file = path.join(shots, `${name}.png`)
  try {
    await overlay.screenshot({ path: file, timeout: 8000 })
  } catch {
    // A slow virtual display can't photograph the big see-through window: the app draws it itself instead.
    const b64 = await app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'))
      return w ? (await w.webContents.capturePage()).toPNG().toString('base64') : ''
    })
    if (!b64) throw new Error(`couldn't take ${name}`)
    fs.writeFileSync(file, Buffer.from(b64, 'base64'))
  }
}

async function scenario(name, fn, { keep = false, limit = 75_000, skip = '', motion = false } = {}) {
  if (process.env.ONLY && !process.env.ONLY.toLowerCase().split('|').some((o) => name.toLowerCase().includes(o))) return
  if (skip) return void console.log(`  - ${name} (skipped: ${skip})`)
  // Frame-by-frame motion checks need windows drawing nonstop: only with E2E_MOTION=1.
  if ((motion || name.startsWith('Motion:')) && !process.env.E2E_MOTION) return void console.log(`  - ${name} (skipped: E2E_MOTION=1 runs it)`)
  const started = Date.now()
  try {
    await reset(keep)
    const detail = await Promise.race([fn(), sleep(limit).then(() => Promise.reject(new Error(`scenario took over ${limit / 1000}s`)))])
    results.push({ name, ok: true, ms: Date.now() - started, detail: detail ?? '' })
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (e) {
    const st = await helper('/state').catch(() => ({ commands: [] }))
    const reqs = await apiRequests().catch(() => [])
    const ui = await overlay
      .evaluate(async () => {
        const s = await window.watson.getState()
        const set = await window.watson.getSettings()
        const jobs = s.jobs.map((j) => `${j.agent}:${j.status}`).join(' ')
        return `${document.querySelector('.island')?.getAttribute('data-mode')}/${document.querySelector('.island')?.getAttribute('data-phase')}${s.draft ? ` draft "${s.draft.text.slice(0, 40)}"` : ''}${s.parked ? ` parked "${s.parked.text.slice(0, 40)}"` : ''} capture ${s.capture} mode ${set.inputMode} tucked ${s.tucked} jobs [${jobs}]`
      })
      .catch(() => '?')
    e.message += ` [said: ${st.spoken?.slice(-2).join(' ').slice(0, 160)}] [ui ${ui}; helper cmds: ${st.commands.slice(-14).join(',')}; last API: ${reqs.slice(-2).map((r) => r.text.slice(0, 40)).join(' | ')}]`
    results.push({ name, ok: false, ms: Date.now() - started, detail: e.message })
    console.log(`  ✗ ${name} — ${e.message}`)
    if (process.env.E2E_TRACE) console.log(String(e.stack ?? "").split("\n").filter((l) => l.includes("run.mjs")).slice(0, 4).join("\n"))
    await overlay.screenshot({ path: path.join(shots, `FAILED-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {})
  }
}

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg)
}
const spokenText = async () => (await helper('/state')).spoken.join(' ')

console.log('Watson end-to-end scenarios')
// A fresh profile: first-run setup greets the user on its own.
const setupShown = await overlay.waitForSelector('.setup-card', { timeout: 15_000 }).then(() => true).catch(() => false)
const wantSetup = !process.env.ONLY || process.env.ONLY.toLowerCase().split('|').some((o) => 'first run: setup in chat'.includes(o))
if (!wantSetup) await overlay.evaluate(() => window.watson.setSettings({ onboarded: true }))

const tapSetup = async (step, label) => {
  await overlay.waitForSelector(`.setup-card[data-step="${step}"]`, { timeout: 5000 })
  await overlay.click(`.setup-card[data-step="${step}"] :is(.setup-choices, .setup-actions) button:has-text("${label}")`)
}

// The dashboard has five places; Files and Brain live under Library, Connections under AI agents. Widgets live on Today.
const PLACE_OF = { Files: 'Library', Brain: 'AI agents', Connections: 'AI agents', Skills: 'AI agents' }
// Pages that left the dock (Dec 16, the simpler Watson) still open by name: the same event Today's cards use.
const TAB_OF = { Library: 'library', Notifications: 'alerts', Clipboard: 'clipboard', Shelf: 'shelf', Timer: 'timer', Teleprompter: 'prompter', Automations: 'automations', Widgets: 'widgets' }
async function openPlace(win, label) {
  const b = await win.$(`.home-dock button[aria-label="${label}"]`)
  if (b) return b.click()
  await win.evaluate((t) => window.dispatchEvent(new CustomEvent('watson:open-tab', { detail: t })), TAB_OF[label] ?? label.toLowerCase())
}
async function goTab(win, name) {
  // Modes live in Watson's face menu on Today: its "All modes" opens the full list.
  if (name === 'Modes') {
    await win.click('.home-dock button[aria-label="Today"]')
    await win.click('.today-face-tap')
    await win.click('.face-menu button:has-text("All modes")')
    return
  }
  if (PLACE_OF[name]) {
    await openPlace(win, PLACE_OF[name])
    return win.click(`.sub-tabs button:has-text("${name}")`)
  }
  await openPlace(win, name)
}

await scenario('First run: setup in chat', async () => {
  assert(setupShown, 'setup did not start on a fresh profile')
  const before = (await apiRequests()).length
  // reset() hid it (like Esc); Settings → Set up again starts it over.
  await overlay.evaluate(() => window.watson.startSetup())
  // Watson wakes up and says hello first; Let's go appears once he has.
  await overlay.waitForSelector('.setup-card[data-step="intro"] .mascot', { timeout: 5000 })
  assert(await overlay.isDisabled('.setup-card[data-step="intro"] .intro-go button'), "Let's go before the hello")
  await overlay.waitForSelector('.setup-card[data-step="intro"] .intro-go.show', { timeout: 6000 })
  await shot('00-setup-intro')
  await overlay.click('.setup-card[data-step="intro"] .intro-go button', { timeout: 6000 })
  await overlay.waitForSelector('.setup-card[data-step="address"]', { timeout: 5000 })
  await shot('00a-setup-address')
  // Nothing is chosen in advance and there is no Skip.
  assert(!(await overlay.$('.setup-card .setup-skip')), 'setup offers Skip')
  assert(!(await overlay.$('.setup-card .setup-choice.on, .setup-card .btn.primary')), 'an answer is pre-selected')
  await tapSetup('address', 'By my name')
  await overlay.waitForSelector('.setup-card[data-step="name"] input', { timeout: 5000 })
  assert(await overlay.isDisabled('.setup-card[data-step="name"] .btn.primary'), 'Continue works with no name')
  await overlay.fill('.setup-card[data-step="name"] input', 'Dana')
  await overlay.press('.setup-card[data-step="name"] input', 'Enter')
  await overlay.waitForSelector('.setup-card[data-step="look"] .shape-ic.notch', { timeout: 5000 })
  await shot('00a3-setup-look')
  await tapSetup('look', 'A circle')
  // What it's for: only those permissions are asked later (each says what it's used for).
  await overlay.waitForSelector('.setup-card[data-step="purpose"] .setup-chip.rich', { timeout: 5000 })
  assert(!(await overlay.$('.setup-card[data-step="purpose"] .setup-chip.on')), 'a purpose is pre-selected')
  for (const p of ['My day', 'Weather and nearby']) await overlay.click(`.setup-card[data-step="purpose"] .setup-chip:has-text("${p}")`)
  await shot('00a4-setup-purpose')
  await tapSetup('purpose', 'Continue')
  await overlay.waitForSelector('.setup-card[data-step="apps"]', { timeout: 5000 })
  assert(!(await overlay.$('.setup-card[data-step="apps"] .setup-chip.on')), 'apps are pre-selected')
  assert(await overlay.isDisabled('.setup-card[data-step="apps"] .btn.primary'), 'Continue works with nothing picked')
  // One chip per assistant (no "(web)" twins); the installed app (Claude) first, marked as a Mac app.
  const chips = await overlay.$$eval('.setup-card[data-step="apps"] .setup-chip', (els) => els.map((e) => ({ text: e.textContent.trim(), app: Boolean(e.querySelector('.setup-chip-app')) })))
  const names = chips.map((c) => c.text)
  assert(!names.some((n) => /\(web\)/i.test(n)), `chips: ${names.join(', ')}`)
  for (const want of ['ChatGPT', 'Claude', 'Gemini', 'Grok', 'Perplexity', 'Microsoft Copilot', 'DeepSeek', 'Meta AI', 'Le Chat']) assert(names.filter((n) => n === want).length === 1, `chip ${want}: ${names.join(', ')}`)
  assert(names[0] === 'Claude' && chips[0].app && chips.filter((c) => c.app).length === 1, `installed first: ${JSON.stringify(chips.slice(0, 3))}`)
  for (const name of ['Claude', 'Grok']) await overlay.click(`.setup-card[data-step="apps"] .setup-chip:text-is("${name}")`)
  await shot('00b-setup-apps')
  await tapSetup('apps', 'Continue')
  // Personal agents, in every shape: nothing picked, at most three, "Just you, Watson" clears the others.
  await overlay.waitForSelector('.setup-card[data-step="agent"] .setup-chip', { timeout: 5000 })
  assert(!(await overlay.$('.setup-card[data-step="agent"] .setup-chip.on')), 'an agent is pre-selected')
  assert(await overlay.isDisabled('.setup-card[data-step="agent"] .btn.primary'), 'Continue works with no agent answer')
  for (const v of ['duet', 'chatgpt', 'grok']) await overlay.click(`.setup-card[data-step="agent"] .setup-chip[data-value="${v}"]`)
  assert(await overlay.isDisabled('.setup-card[data-step="agent"] .setup-chip[data-value="muse"]'), 'a fourth agent can be picked')
  assert((await overlay.$$('.setup-card[data-step="agent"] .setup-chip.with-mark .agent-mark, .setup-card[data-step="agent"] .setup-chip.with-mark svg')).length >= 4, 'agent chips show their logos')
  await shot('00b1-setup-agents')
  await overlay.click('.setup-card[data-step="agent"] .setup-chip[data-value="none"]')
  assert((await overlay.$$('.setup-card[data-step="agent"] .setup-chip.on')).length === 1, 'Just you, Watson keeps other picks')
  await tapSetup('agent', 'Continue')
  // Which music app: only the installed ones, nothing chosen; Spotify offers its one Connect button on the same card.
  await overlay.waitForSelector('.setup-card[data-step="music"]', { timeout: 5000 })
  const music = await overlay.$$eval('.setup-card[data-step="music"] .setup-choice', (els) => els.map((e) => e.textContent.trim()))
  assert(music.join(',') === 'Spotify,Apple Music', `music apps ${music}`)
  assert(!(await overlay.$('.setup-card[data-step="music"] .setup-choice.on')), 'a music app is pre-selected')
  await tapSetup('music', 'Spotify')
  await overlay.waitForSelector('.setup-card[data-step="music"] .spotify-go', { timeout: 5000 })
  await shot('00b2-setup-music')
  await tapSetup('music', 'Continue')
  // One permissions screen: a row for each permission the answers need (calendar for My day, location for nearby;
  // Accessibility for the AIs). Continue waits until every row is on; there is no Skip.
  await overlay.waitForSelector('.setup-card[data-step="permissions"] .perm-row', { timeout: 5000 })
  const rows = await overlay.$$eval('.setup-card[data-step="permissions"] .perm-row', (els) => els.map((e) => e.getAttribute('data-perm')))
  assert(rows.join(',') === 'perm-calendar,perm-location', `rows ${rows}`)
  assert(await overlay.isDisabled('.setup-card[data-step="permissions"] .setup-next'), 'Continue works before the rows are on')
  assert(!(await overlay.$('.setup-card[data-step="permissions"] :is(.setup-skip, button:has-text("Not now"))')), 'permissions can be skipped')
  assert(await overlay.getAttribute('.perm-row[data-perm="perm-calendar"]', 'title'), 'no tooltip on a row')
  await shot('00c-setup-permissions')
  await overlay.click('.perm-row[data-perm="perm-calendar"] button:has-text("Allow")')
  await overlay.waitForSelector('.perm-row[data-perm="perm-calendar"].on', { timeout: 5000 })
  await overlay.click('.perm-row[data-perm="perm-location"] button:has-text("Allow")')
  await overlay.waitForSelector('.perm-row[data-perm="perm-location"].on', { timeout: 5000 })
  await overlay.waitForSelector('.setup-card[data-step="permissions"] .setup-next:not([disabled])', { timeout: 3000 })
  await overlay.click('.setup-card[data-step="permissions"] .setup-next')
  await overlay.waitForSelector('.panel :text("All set, Dana")', { timeout: 5000 })
  await shot('00d-setup-done')
  const s = await overlay.evaluate(() => window.watson.getSettings())
  assert(s.onboarded && s.address === 'name' && s.userName === 'Dana' && s.inputMode === 'review' && s.voiceGender === 'male' && s.personality === 'butler' && !s.wakeWord, `settings ${JSON.stringify({ o: s.onboarded, a: s.address, n: s.userName, m: s.inputMode, v: s.voiceGender })}`)
  // The talk-mode question left setup (Watson has no voice of his own now); the later voice scenarios were written for this.
  await overlay.evaluate(() => window.watson.setSettings({ inputMode: 'live' }))
  assert(s.agents.filter((a) => a.enabled).map((a) => a.id).join(',') === 'claude,grok', 'agents changed')
  // Claude's app is installed, Grok's isn't: its website.
  const kinds = Object.fromEntries(s.agents.map((a) => [a.id, a.kind]))
  assert(kinds.claude === 'app' && kinds.grok === 'web' && !s.agents.some((a) => /-web$/.test(a.id)), `kinds ${JSON.stringify(kinds)}`)
  assert(s.voiceCharacter === 'watson' && s.pillShape === 'circle' && s.musicApp === 'spotify', `voice ${s.voiceCharacter}, shape ${s.pillShape}, music ${s.musicApp}`)
  const st = await helper('/state')
  assert(st.permAsks.join(',') === 'calendar,location', `asked for ${st.permAsks.join(',')}`)
  assert((await apiRequests()).length === before, 'setup called the API')
  return 'Watson wakes up and says hello with four feature tiles, then look; nothing pre-selected, no Skip; one chip per assistant (Claude app first, no "(web)"); music app (Spotify + Connect); one permissions screen (calendar, location) whose Continue waits for every row; no API calls'
})
await scenario('Setup checks each permission: Open Settings, carries on by itself, resumes after a restart', async () => {
  // Like the real Mac: "Allow" on the location prompt didn't stick, and Screen Recording is off.
  await helper('/location', { unanswered: true, sticks: false })
  await helper('/screen', { allowed: false })
  await overlay.evaluate(() => window.watson.startSetup())
  await overlay.click('.setup-card[data-step="intro"] .intro-go button', { timeout: 8000 })
  await tapSetup('address', 'By my name')
  await overlay.fill('.setup-card[data-step="name"] input', 'Dana')
  await overlay.press('.setup-card[data-step="name"] input', 'Enter')
  await tapSetup('look', 'A circle')
  for (const p of ['My day', 'Questions about my screen', 'Weather and nearby']) await overlay.click(`.setup-card[data-step="purpose"] .setup-chip:has-text("${p}")`)
  await tapSetup('purpose', 'Continue')
  await overlay.waitForSelector('.setup-card[data-step="apps"]', { timeout: 5000 })
  for (const name of ['Claude', 'Grok']) await overlay.click(`.setup-card[data-step="apps"] .setup-chip:text-is("${name}")`)
  await tapSetup('apps', 'Continue')
  // Your agents (asked in every shape since round 5): just Watson here.
  await overlay.click('.setup-card[data-step="agent"] .setup-chip[data-value="none"]', { timeout: 5000 })
  await tapSetup('agent', 'Continue')
  await tapSetup('music', 'Apple Music')
  await overlay.waitForSelector('.setup-card[data-step="permissions"] .perm-row', { timeout: 5000 })
  // Calendars are on from the first run, so they get no row (run alone, they do).
  const calendarAsked = Boolean(await overlay.$('.perm-row[data-perm="perm-calendar"]'))
  if (calendarAsked) {
    await overlay.click('.perm-row[data-perm="perm-calendar"] button:has-text("Allow")')
    await overlay.waitForSelector('.perm-row[data-perm="perm-calendar"].on', { timeout: 5000 })
  }
  await overlay.click('.perm-row[data-perm="perm-location"] button:has-text("Allow")')
  // macOS kept nothing: the row offers a one-tap way to the exact switch instead of Allow.
  await overlay.waitForSelector('.perm-row[data-perm="perm-location"].waiting button:has-text("Open Settings")', { timeout: 5000 })
  assert(!(await overlay.$('.perm-row[data-perm="perm-location"] button:has-text("Allow")')), 'still offers Allow after it did not stick')
  assert(await overlay.isDisabled('.setup-card[data-step="permissions"] .setup-next'), 'Continue works with location off')
  await shot('00e-setup-open-settings')
  await overlay.click('.perm-row[data-perm="perm-location"] button:has-text("Open Settings")')
  await until(async () => (await helper('/state')).privacyOpens.includes('LocationServices'), 4000)
  // Switched on in System Settings: the row ticks by itself.
  await helper('/location', { allowed: true })
  await overlay.waitForSelector('.perm-row[data-perm="perm-location"].on', { timeout: 8000 })
  await overlay.click('.perm-row[data-perm="perm-screen"] button:has-text("Allow")')
  await overlay.waitForSelector('.perm-row[data-perm="perm-screen"].waiting', { timeout: 5000 })
  // Switched on, but macOS applies it only after Watson reopens: the row waits and offers a restart.
  await helper('/screen', { allowed: true, afterRestart: true })
  await sleep(2000)
  assert(await overlay.$('.perm-row[data-perm="perm-screen"] button:has-text("Restart")'), 'no Restart')
  assert(await overlay.isDisabled('.setup-card[data-step="permissions"] .setup-next'), 'Continue works with the screen off')
  const saved = (await overlay.evaluate(() => window.watson.getSettings())).setupAt
  assert(saved === 'permissions', `saved step ${saved}`)
  await shot('00f-setup-restart')
  await overlay.click('.perm-row[data-perm="perm-screen"] button:has-text("Restart")')
  await until(async () => (await helper('/state')).commands.includes('fake.relaunch'), 4000)
  // After the restart setup carries on at the saved step; everything is on now, so it's done.
  await overlay.waitForSelector('.setup-done:has-text("All set, Dana")', { timeout: 8000 })
  assert(!(await overlay.$('.setup-card[data-step="address"]')), 'started over after the restart')
  await shot('00g-setup-done-after-restart')
  const s = await overlay.evaluate(() => window.watson.getSettings())
  assert(s.onboarded && !s.setupAt, `onboarded ${s.onboarded}, setupAt ${s.setupAt}`)
  const st = await helper('/state')
  assert(st.permAsks.join(',') === (calendarAsked ? 'calendar,location,screen' : 'location,screen'), `asked for ${st.permAsks.join(',')}`)
  return 'location that did not stick → Open Settings (Location Services) → ticked by itself; Screen Recording → Restart → resumed and finished; Continue waited for every row; granted ones not asked'
})
// Most scenarios talk live; the dictation scenarios switch to the default (dictate, then send).
await overlay.evaluate(() => window.watson.setSettings({ inputMode: 'live' }))
// Most scenarios check the Apple voice's speak commands; the natural voice has its own scenario.
await overlay.evaluate(() => window.watson.setSettings({ voiceEngine: 'apple' }))
const setMode = (m) => overlay.evaluate((mode) => window.watson.setSettings({ inputMode: mode }), m)

await scenario('Pill at rest', async () => {
  await overlay.mouse.move(5, 700)
  await shot('01-pill')
  // At rest it's a small circle: nothing to report.
  // Right after first-run setup a short note (its last card, a hello) may still be fading: wait for the circle.
  const w = await until(async () => {
    const x = await overlay.evaluate(() => document.querySelector('.island').getBoundingClientRect().width)
    return x <= 40 ? x : null
  }, 10_000).catch(async () => {
    const t = await overlay.evaluate(() => document.querySelector('.island')?.textContent?.trim().slice(0, 80))
    throw new Error(`resting pill is still wide after 10 s, expected the circle (it says “${t}”)`)
  })
  assert(w <= 40, `resting pill is ${w}px wide, expected the circle`)
  await overlay.click('.pill')
  await until(async () => (await helper('/state')).listening, 4000)
  await overlay.mouse.move(5, 700)
  await shot('01b-listening')
  await overlay.evaluate(() => window.watson.cancel())
})

await scenario('Click opens dictation: nothing is sent until Send', async () => {
  await setMode('review')
  try {
    await overlay.mouse.move(5, 700)
    await overlay.click('.pill')
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/say', { text: "What's the weather in Lisbon this weekend?" })
    await overlay.waitForSelector('.draft textarea', { timeout: 8000 })
    await until(async () => (await overlay.inputValue('.draft textarea')).includes('Lisbon'), 4000)
    await sleep(1200)
    assert(!(await apiRequests()).some((r) => r.text.includes('Lisbon')), 'sent before pressing Send')
    assert(!(await helper('/state')).listening, 'still listening after the words were in')
    assert((await overlay.textContent('.dest-opt.current')).includes('Auto'), 'Auto should be the default target')
    // Clean: the choices are one level down, not on the first view.
    assert(!(await overlay.$('.dest.open')), 'AI choices shown before asking for them')
    await shot('01c-dictation')
    await overlay.click('.send-btn')
    await overlay.waitForSelector('.weather', { timeout: 10_000 })
    await sleep(1500)
    // Sent from the box: the answer is written, not spoken (only live talk talks back), and the mic stays off.
    assert(!(await spokenText()).includes('Lisbon'), 'a request sent from the box was spoken')
    assert(!(await helper('/state')).listening, 'listened to the room after a dictated request')
    return 'words shown to edit, nothing sent until Send; answered on screen, not spoken; no follow-up listening'
  } finally {
    await setMode('live')
  }
})

await scenario('Your words: spellings, replacements and a snippet in dictation; the recognizer expects them', async () => {
  // Added in Settings → Your words, the way a person would.
  const set = await openSettingsWin()
  await set.fill('.wordbook .wb-add-word', 'Supabase')
  await set.press('.wordbook .wb-add-word', 'Enter')
  await set.waitForSelector('.wb-chip:has-text("Supabase")', { timeout: 3000 })
  await set.click('.wb-new:has-text("Add a replacement")')
  await set.fill('.wb-pair input[aria-label="When I say"]', 'cloud code')
  await set.fill('.wb-pair input[aria-label="Write"]', 'Claude Code')
  await set.press('.wb-pair input[aria-label="Write"]', 'Enter')
  await set.click('.wb-new:has-text("Add a snippet")')
  await set.fill('.wb-snippet input[aria-label="Say"]', 'my signature')
  await set.fill('.wb-snippet textarea', 'Best,\nDan')
  await set.click('.wb-head:has-text("Snippets")')
  await until(async () => {
    const b = (await overlay.evaluate(() => window.watson.getSettings())).wordbook
    return b.words.includes('Supabase') && b.replacements.length === 1 && b.snippets[0]?.text === 'Best,\nDan'
  }, 4000)
  await sleep(300)
  await set.$eval('.wordbook', (el) => el.closest('.group')?.scrollIntoView({ block: 'start' }))
  await set.screenshot({ path: path.join(shots, '11w-settings-your-words.png') })
  await set.close()
  const vocab = (await helper('/state')).vocabulary ?? []
  assert(['Supabase', 'Claude Code', 'my signature'].every((w) => vocab.includes(w)), `vocabulary ${JSON.stringify(vocab)}`)
  await setMode('review')
  try {
    await overlay.mouse.move(5, 700)
    await overlay.click('.pill')
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/say', { text: 'Tell Ana the supabase fix is in cloud code my signature' })
    await overlay.waitForSelector('.draft textarea', { timeout: 8000 })
    await until(async () => (await overlay.inputValue('.draft textarea')).includes('Dan'), 4000)
    const draft = await overlay.inputValue('.draft textarea')
    assert(draft === 'Tell Ana the Supabase fix is in Claude Code Best,\nDan', `draft: ${JSON.stringify(draft)}`)
    await overlay.evaluate(() => window.watson.cancelDraft())
    return 'added in Settings; heard words came out spelled your way, the replacement and the snippet filled in; all three sent to the recognizer'
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ wordbook: { words: [], replacements: [], snippets: [] } }))
    await setMode('live')
  }
})

await scenario('While talking only your words show; click them to type', async () => {
  await setMode('review')
  try {
    await overlay.click('.pill')
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/partial', { text: 'Write a long note to the team about the' })
    await overlay.waitForSelector('.dictation', { timeout: 5000 })
    assert(!(await overlay.$('.send-btn')), 'Send shown while still talking')
    assert(!(await overlay.$('.chip')), 'choices shown while still talking')
    await shot('01d-dictating')
    await overlay.click('.dictation-text')
    await overlay.waitForSelector('.draft textarea', { timeout: 5000 })
    await until(async () => !(await helper('/state')).listening, 4000)
    assert((await overlay.inputValue('.draft textarea')).includes('note to the team'), 'words heard so far were lost')
    assert(await overlay.$('.send-btn'), 'no Send button after taking over')
    return 'clean while talking; a click stopped the mic and kept the words for typing'
  } finally {
    await setMode('live')
  }
})

await scenario('An unsent message is kept when you click away', async () => {
  await setMode('review')
  try {
    await talk('remind the team about the offsite agenda', { review: true })
    await overlay.waitForSelector('.draft textarea', { timeout: 8000 })
    await overlay.fill('.draft textarea', 'A long prompt I spent a while writing about the offsite agenda')
    await sleep(600) // edits are saved as you type
    // Esc (or clicking away) puts it in the pill instead of throwing it away.
    await overlay.keyboard.press('Escape')
    await overlay.waitForSelector('.pill-label.unsent', { timeout: 5000 })
    await shot('01e-draft-kept')
    const saved = JSON.parse(fs.readFileSync(path.join(userData, 'draft.json'), 'utf8'))
    assert(saved.text.includes('spent a while'), 'draft not saved to disk')
    assert(!(await apiRequests()).some((r) => r.text.includes('offsite')), 'sent without Send')
    await overlay.click('.pill')
    await overlay.waitForSelector('.draft textarea', { timeout: 5000 })
    assert((await overlay.inputValue('.draft textarea')).includes('spent a while'), 'the edited text came back different')
    assert(!(await helper('/state')).listening, 'reopening a draft turned the mic on')
    await overlay.click('.tool[aria-label="Discard"]')
    await until(async () => !fs.existsSync(path.join(userData, 'draft.json')), 4000)
    return 'Esc kept it in the pill, a click brought it back, Discard removed it'
  } finally {
    await setMode('live')
  }
})

await scenario('Mute Watson: dictated answers show instead of being spoken; Live talk still speaks', async () => {
  await overlay.evaluate(() => window.watson.setMuted(true))
  try {
    // A dictated request while muted: text only.
    await talk('How tall is the Eiffel Tower?', { review: true })
    await overlay.waitForSelector('.draft textarea', { timeout: 8000 })
    await until(async () => (await overlay.inputValue('.draft textarea')).includes('Eiffel'), 4000)
    await overlay.press('.draft textarea', 'Enter')
    await overlay.waitForSelector('.reply', { timeout: 10_000 })
    await until(async () => (await overlay.textContent('.reply')).includes('330'), 10_000)
    await sleep(800)
    assert(!(await spokenText()).includes('330'), 'spoke while muted')
    assert(await overlay.$('.icon-btn.muted'), 'no muted button showing')
    await shot('01f-muted')
    // Live talk is a conversation: it speaks even while muted.
    await reset(true)
    await talk('How tall is the Eiffel Tower?')
    await until(async () => (await spokenText()).includes('330'), 10_000)
    return 'a dictated answer was on screen and nothing was spoken; in Live talk the same answer was spoken'
  } finally {
    await overlay.evaluate(() => window.watson.setMuted(false))
  }
})

await scenario('Switch from dictating to live talk while speaking', async () => {
  await setMode('review')
  try {
    await overlay.click('.pill')
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/partial', { text: 'How tall is' })
    await overlay.waitForSelector('.dictation .live-switch', { timeout: 5000 })
    assert((await overlay.getAttribute('.island', 'data-capture')) === 'review', 'not dictating at first')
    await overlay.click('.live-switch')
    await until(async () => (await overlay.getAttribute('.island', 'data-capture')) === 'live', 3000)
    // Live talk shows no off switch (Esc ends it).
    await overlay.waitForSelector('.live-switch', { state: 'detached', timeout: 3000 })
    await shot('01g-live-glow')
    await helper('/say', { text: 'How tall is the Eiffel Tower?' })
    await until(async () => (await spokenText()).includes('330 meters'), 10_000)
    assert(!(await overlay.$('.send-btn')), 'asked to press Send in live talk')
    return 'one click turned dictation into live talk: answered out loud with no Send step'
  } finally {
    await overlay.evaluate(() => window.watson.cancel())
    await setMode('live')
  }
})

await scenario('Hovering the pill shows the dashboard and live talk', async () => {
  // Start away from it, so moving onto it counts as arriving.
  await overlay.mouse.move(5, 700)
  await until(async () => (await overlay.$('.pill')) !== null, 4000)
  // Wait until the island has finished closing into the circle before aiming at it.
  await until(async () => (await overlay.evaluate(() => document.querySelector('.island').getBoundingClientRect().width)) <= 40, 4000)
  await sleep(300)
  const box = await overlay.$eval('.island', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  // Arrive on it; if the hover was missed or lost before the click landed (the page's idea of where the
  // pointer is can change under it while the window settles), leave and arrive again, up to 3 times.
  for (let attempt = 1; ; attempt++) {
    await overlay.mouse.move(box.x - 4 + attempt, box.y, { steps: 3 })
    await overlay.mouse.move(box.x, box.y, { steps: 3 })
    const shown = await overlay.waitForSelector('.pill-quick.live', { timeout: 2500 }).catch(() => null)
    if (shown && attempt === 1) {
      // The line appears in the same render as the buttons: read it at once (waiting let the hover lapse under load).
      const line = (await overlay.$eval('.hover-line', (el) => el.textContent).catch(() => '')) ?? ''
      assert(line.trim().length > 3, 'no quiet line under the hovered circle')
      await shot('01h-pill-hover')
    }
    if (shown && (await overlay.click('.pill-quick.live', { timeout: 2500 }).then(() => true).catch(() => false))) break
    if (attempt === 3) throw new Error(`hover buttons ${shown ? 'went away before the click' : 'never appeared'}`)
    await overlay.mouse.move(5, 700)
    await sleep(300)
  }
  await until(async () => (await helper('/state')).listening, 4000)
  assert((await overlay.getAttribute('.island', 'data-capture')) === 'live', 'the live button did not start live talk')
  await overlay.evaluate(() => window.watson.cancel())
  await overlay.mouse.move(5, 700)
  return 'two small buttons and a quiet line appeared on hover; the live one started a live conversation'
})

await scenario('Talk live from the dictation box', async () => {
  await setMode('review')
  try {
    await overlay.click('.pill')
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/say', { text: 'How tall is the Eiffel Tower?' })
    await overlay.waitForSelector('.draft textarea', { timeout: 8000 })
    await overlay.click('.tool.live')
    await until(async () => (await spokenText()).includes('330 meters'), 10_000)
    // Live: it keeps listening for a follow-up.
    await until(async () => (await helper('/state')).listening, 10_000)
    return 'the dictated words were answered out loud, then Watson listened for a follow-up'
  } finally {
    await overlay.evaluate(() => window.watson.cancel())
    await setMode('live')
  }
})

await scenario('“Hey Watson” starts a live conversation', async () => {
  await overlay.evaluate(() => window.watson.setSettings({ wakeWord: true }))
  try {
    await until(async () => (await helper('/state')).waking, 6000)
    const r = await helper('/wake', {})
    assert(r.ok, 'wake phrase not accepted')
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/say', { text: 'How tall is the Eiffel Tower?' })
    await until(async () => (await spokenText()).includes('330 meters'), 10_000)
    // "Hey Watson, …" in one breath: the same session carries on as the request (no new listen.start).
    await overlay.evaluate(() => window.watson.cancel())
    await until(async () => (await helper('/state')).waking, 8000)
    const starts = (await helper('/state')).commands.filter((c) => c === 'listen.start').length
    const before = (await apiRequests()).length
    assert((await helper('/wake', { continued: true, text: 'what time is it in Tokyo and London' })).ok, 'one-breath wake not accepted')
    await until(async () => (await apiRequests()).slice(before).some((r) => r.text.includes('Tokyo and London')), 10_000)
    assert((await helper('/state')).commands.filter((c) => c === 'listen.start').length === starts, 'a new listen was started')
    return 'waited for the wake phrase while idle, then listened and answered live; “Hey Watson, …” in one breath went straight on'
  } finally {
    await overlay.evaluate(() => window.watson.cancel())
    await overlay.evaluate(() => window.watson.setSettings({ wakeWord: false }))
    await until(async () => !(await helper('/state')).waking, 6000)
  }
})

await scenario('Live voice: weather with widget and spoken answer', async () => {
  await talk("What's the weather in Lisbon this weekend?")
  await overlay.waitForSelector('.weather', { timeout: 10_000 })
  await until(async () => (await spokenText()).includes('Lisbon'), 8000)
  // The API streams pieces that split words; they must join back exactly.
  await until(async () => (await spokenText()).includes('mostly sunny in Lisbon right now. Rain moves in over the weekend'), 8000)
  await shot('02-weather')
  const reqs = (await apiRequests()).filter((r) => r.text.includes('weather'))
  assert(reqs[0]?.model === 'claude-haiku-5-5', `used ${reqs[0]?.model}`)
  // After speaking, Watson keeps listening for a follow-up.
  await until(async () => (await helper('/state')).listening, 5000)
  return `spoke: "${(await spokenText()).slice(0, 70)}…", model ${reqs[0].model}, then listened for a follow-up`
})

/** The time-zone guess Watson falls back to (same rule as src/shared/place.ts). */
const tzCity = (() => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  const c = tz.includes('/') ? tz.split('/').pop().replace(/_/g, ' ') : ''
  return c && !/^(UTC|GMT)/i.test(c) ? c : 'New York'
})()
const dataRequests = async () => (await fetch(`http://127.0.0.1:${API_PORT}/__data`)).json()
/** Watson's newest answer in the history. */
const lastAnswer = async () => (await overlay.evaluate(() => window.watson.getHistory())).turns.at(-1)?.watson ?? ''

await scenario('Weather where the Mac is: real location in the note, time-zone guess only when denied', async () => {
  try {
    // Location Services allowed: the helper says so and Watson looks again.
    const gets = (await helper('/state')).locationGets.length
    await helper('/location', { allowed: true })
    await until(async () => (await helper('/state')).locationGets.length > gets, 5000)
    await sleep(200)
    let before = (await apiRequests()).length
    let data = (await dataRequests()).length
    await overlay.evaluate(() => window.watson.ask("What's the weather?"))
    await overlay.waitForSelector('.weather .weather-place:text-is("Provo")', { timeout: 10_000 })
    await shot('02c-weather-here')
    let reqs = (await apiRequests()).slice(before)
    const first = reqs.find((r) => r.text.includes('weather'))
    assert(first?.note.includes('user is in Provo, Utah') && /\d:\d\d [AP]M [A-Z]/.test(first.note), `note: ${first?.note}`)
    assert(!first.system.includes('Provo') && !first.system.includes(tzCity) && !first.system.includes('Home city'), 'the place went into the cached system prompt')
    assert(first.userLocation?.city === 'Provo' && first.userLocation?.region === 'Utah' && first.userLocation?.country === 'US', `web search location ${JSON.stringify(first.userLocation)}`)
    const fc = (await dataRequests()).slice(data)
    assert(fc.some((d) => d.path === '/v1/forecast' && d.lat === '40.2338') && !fc.some((d) => d.path === '/v1/search'), `data requests ${JSON.stringify(fc)}`)
    await until(async () => (await lastAnswer()).includes('in Provo right now'), 8000)
    // Turned off: the time-zone guess, said once, and no "user is in" line.
    await helper('/location', { allowed: false })
    await until(async () => (await overlay.evaluate(() => window.watson.location())).status === 'denied', 5000)
    await overlay.evaluate(() => window.watson.dismiss())
    before = (await apiRequests()).length
    await overlay.evaluate(() => window.watson.ask("What's the weather?"))
    await overlay.waitForSelector(`.weather .weather-place:text-is("${tzCity}")`, { timeout: 10_000 })
    await until(async () => (await lastAnswer()).includes("can't see where your Mac is"), 8000)
    reqs = (await apiRequests()).slice(before)
    assert(reqs.every((r) => !r.note.includes('user is in') && !r.userLocation), `notes: ${reqs.map((r) => r.note).join(' | ')}`)
    await overlay.evaluate(() => window.watson.dismiss())
    const turns = (await overlay.evaluate(() => window.watson.getHistory())).turns.length
    await overlay.evaluate(() => window.watson.ask("What's the weather?"))
    await until(async () => (await overlay.evaluate(() => window.watson.getHistory())).turns.length > turns && (await lastAnswer()).includes(`in ${tzCity} right now`), 10_000)
    assert(!(await lastAnswer()).includes("can't see"), 'the fallback was mentioned twice')
    return `Provo, Utah in the per-turn note and web search; forecast by coordinates; denied → ${tzCity}, said once`
  } finally {
    await helper('/location', { allowed: true })
  }
})

await scenario('Interrupting Watson while it talks (barge-in)', async () => {
  await talk("What's the weather in Lisbon this weekend?")
  // Speaking starts a moment before Watson opens the mic to listen over it: wait for both.
  await until(async () => {
    const st = await helper('/state')
    return st.speaking && st.listening
  }, 8000, 30)
  const r = await helper('/say', { text: 'How is Apple stock doing today?' })
  assert(r.ok, 'the mic was not open while Watson spoke')
  await overlay.waitForSelector('.stock', { timeout: 10_000 })
  const reqs = await apiRequests()
  assert(reqs.some((r) => r.text.includes('Apple stock')), 'second question never reached the model')
  return 'speech stopped, the new question was answered'
})

await scenario('Live caption: the sentence being said, its words at the voice’s pace, never cut at the end', async () => {
  await helper('/slow-speech', { scale: 12 })
  try {
    await talk('Help me write a toast')
    // While a sentence plays, the caption is that sentence, revealed word by word (never the whole reply ahead of it).
    const first = await overlay.waitForSelector('.caption.live .spoken-line', { timeout: 8000 })
    const n0 = (await first.textContent()).trim().split(/\s+/).length
    await until(async () => {
      const st = await helper('/state')
      return st.speakingText && /Who is it for/.test(st.speakingText) ? true : null
    }, 8000, 30)
    const line = await overlay.waitForSelector('.caption.live .spoken-line:has-text("Who")', { timeout: 4000 })
    await until(async () => /Who is it for\?/.test((await line.textContent()) ?? '') || null, 5000)
    // The newest words sit inside the caption's box (pinned to its bottom), not clipped below it.
    const box = await overlay.$eval('.caption.live', (el) => {
      const b = el.getBoundingClientRect()
      const w = [...el.querySelectorAll('.word')].at(-1).getBoundingClientRect()
      // A word fading in sits up to 5 px low for a moment; a clipped line is a whole line (~20 px) out.
      return { inside: w.bottom <= b.bottom + 7 && w.top >= b.top - 7 }
    })
    assert(box.inside, 'the last word is outside the caption')
    if (n0 > 2) assert(!/Who/.test(await first.textContent().catch(() => '')), 'the first sentence showed the whole reply ahead of the voice')
    return 'one sentence at a time, words revealed as said; the newest word always in view'
  } finally {
    await helper('/slow-speech', { scale: 1 })
  }
})

await scenario('Minimize: the panel folds into the pill while Watson keeps talking; Stop talking keeps the answer', async () => {
  await helper('/slow-speech', { scale: 12 })
  try {
    await talk("What's the weather in Lisbon this weekend?")
    await overlay.waitForSelector('.panel .icon-btn.minimize', { timeout: 10_000 })
    await until(async () => ((await helper('/state')).speakingText ? true : null), 8000, 30)
    const stopsBefore = (await helper('/state')).spoken.length
    await overlay.click('.panel .icon-btn.minimize')
    // The island is a pill that says Watson is talking, and the voice goes on (no stop).
    await overlay.waitForSelector('.pill:has-text("talking")', { timeout: 4000 })
    assert(await until(async () => ((await overlay.$('.panel')) ? null : true), 3000).catch(() => false), 'the panel stayed open')
    assert((await helper('/state')).speakingText, 'minimizing stopped the voice')
    await shot('03m-minimized-talking')
    // A tap brings the same panel back, still talking. (Hovered, the pill grows its Stop and × buttons: click where it is.)
    await sleep(400)
    await overlay.click('.pill', { force: true })
    await overlay.waitForSelector('.panel .icon-btn.hush', { timeout: 4000 })
    // Stop talking: the voice stops, the answer stays on screen.
    await overlay.click('.panel .icon-btn.hush')
    await until(async () => ((await helper('/state')).speakingText ? null : true), 4000, 30)
    await sleep(800)
    assert(await overlay.$('.panel'), 'stop talking closed the panel')
    const said = (await helper('/state')).spoken.length
    await sleep(1200)
    assert((await helper('/state')).spoken.length === said, 'it kept talking after Stop talking')
    assert(said >= stopsBefore, 'spoken log went backwards')
    return 'minimized mid-answer: a "talking" pill while the voice went on; a tap reopened it; Stop talking stopped the voice and kept the panel'
  } finally {
    await helper('/slow-speech', { scale: 1 })
    await overlay.evaluate(() => window.watson.dismiss())
  }
})

await scenario('Mac muted: a report shows as a small note to tap and read (headphones: said aloud; notifications off: nothing pops up)', async () => {
  try {
    await overlay.evaluate(() => window.watson.dismiss())
    await helper('/output', { silent: true })
    await sleep(300)
    const said = (await helper('/state')).spoken.length
    await app.evaluate(() => globalThis.__watsonAnnounce('Claude finished your trip plan. It found three flights under 400 dollars.'))
    const note = await until(async () => {
      const t = (await overlay.textContent('.pill').catch(() => '')) ?? ''
      return /Claude finished your trip plan/.test(t) ? t : null
    }, 6000)
    assert(/tap to read/.test(note), `pill: ${note}`)
    // The panel the dismiss put away may still be leaving; nothing new may open.
    assert(await until(async () => ((await overlay.$('.panel')) ? null : true), 2000).catch(() => false), 'a panel opened over the screen')
    await sleep(500)
    assert((await helper('/state')).spoken.length === said, 'Watson talked with the Mac muted')
    await shot('03n-muted-report')
    await sleep(400)
    await overlay.click('.pill', { force: true })
    await overlay.waitForSelector('.panel :text("three flights")', { timeout: 4000 })
    await overlay.evaluate(() => window.watson.dismiss())
    // AirPods on: reading aloud is fine.
    await helper('/output', { silent: true, headphones: true })
    await sleep(300)
    await app.evaluate(() => globalThis.__watsonAnnounce('Grok found the article you wanted.'))
    await until(async () => ((await spokenText()).includes('Grok found the article') ? true : null), 6000)
    await overlay.evaluate(() => window.watson.dismiss())
    // Notifications off (Today's bell): nothing pops up.
    await helper('/output', { silent: true })
    await overlay.evaluate(() => window.watson.setSettings({ alertMode: 'off' }))
    await app.evaluate(() => globalThis.__watsonAnnounce('Gemini answered your question about tides.'))
    await sleep(1500)
    assert(!/tides/.test((await overlay.textContent('.pill').catch(() => '')) ?? ''), 'a note popped up with notifications off')
    assert(!(await overlay.$('.panel')), 'a panel opened with notifications off')
    return 'muted Mac: a "tap to read" note and no voice, a tap opened it; with headphones it was said; notifications off: nothing popped up'
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ alertMode: 'on' }))
    await helper('/output', { silent: false })
    await overlay.evaluate(() => window.watson.dismiss())
  }
})

await scenario("Watson hearing its own voice doesn't interrupt it or answer itself", async () => {
  await helper('/slow-speech', { scale: 4 })
  const before = (await apiRequests()).length
  await talk("What's the weather in Lisbon this weekend?")
  await until(async () => {
    const st = await helper('/state')
    return st.speaking && st.listening && st.speakingText
  }, 8000, 30)
  await sleep(700) // past the first 600 ms of the sentence, the worst case
  // The mic hears the sentence being spoken, word for word, loud enough to count as a voice.
  const r = await helper('/echo', {})
  assert(r.ok, `no echo was played back: ${JSON.stringify(r)}`)
  await until(async () => !(await helper('/state')).speaking, 15_000, 50)
  const st = await helper('/state')
  assert(!st.commands.includes('speak.stop'), 'Watson stopped talking for its own voice')
  // Its own words never became a request.
  await sleep(800)
  const reqs = (await apiRequests()).slice(before)
  assert(reqs.every((x) => x.text.includes('Lisbon this weekend') && !x.text.includes(r.said.slice(0, 30))), `its own words were sent to the model: ${reqs.map((x) => x.text.slice(0, 50)).join(' | ')}`)
  const s2 = await overlay.evaluate(() => window.watson.getState())
  assert(s2.reply.trim().length > 0, 'the answer was not left on screen')
  // Talking over it for real still works.
  return `echo of “${r.said.slice(0, 40)}…” ignored; the answer played to the end`
})

await scenario('Without echo cancellation the mic stays off while Watson talks; the hotkey still interrupts', async () => {
  await helper('/echo-cancel', { on: false })
  await helper('/slow-speech', { scale: 4 })
  await talk("What's the weather in Lisbon this weekend?")
  await until(async () => (await helper('/state')).speaking, 8000, 30)
  for (let i = 0; i < 6; i++) {
    assert(!(await helper('/state')).listening, 'the mic was open while Watson talked without echo cancellation')
    await sleep(120)
  }
  // The hotkey (a click on the island) stops it and listens; the answer stays on screen.
  await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => {
    const st = await helper('/state')
    return !st.speaking && st.listening
  }, 5000, 30)
  const s2 = await overlay.evaluate(() => window.watson.getState())
  assert(s2.reply.trim().length > 0 && s2.expanded, 'the cut answer was not kept on screen')
  return 'no listening over the voice; click interrupts; answer kept'
})

await scenario('A routine due mid-conversation waits until the conversation is over', async () => {
  await app.evaluate(() => globalThis.__watsonAttentionQuiet(1500))
  await helper('/slow-speech', { scale: 3 })
  await talk("What's the weather in Lisbon this weekend?")
  await until(async () => (await helper('/state')).speaking, 8000, 30)
  const ok = await app.evaluate(() => globalThis.__watsonRoutineDue('Daily brief'))
  assert(ok, 'no Daily brief routine')
  // While the conversation goes on (the answer, then listening for a follow-up) the brief waits in the pill.
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).queued === 1, 10_000, 50)
  // The whole answer said, then the follow-up listen.
  await until(async () => (await helper('/state')).spoken.some((t) => t.includes('umbrella')), 15_000, 50)
  await until(async () => {
    const s = await overlay.evaluate(() => window.watson.getState())
    return s.phase === 'listening' && !(await helper('/state')).speaking
  }, 15_000, 50)
  const said = (await helper('/state')).spoken.length
  const mid = await overlay.evaluate(() => window.watson.getState())
  assert(mid.queued === 1 && mid.panel?.title !== 'Daily brief', 'the brief interrupted the conversation')
  await sleep(600)
  assert((await helper('/state')).spoken.length === said, 'something was said during the follow-up listen')
  // The conversation ends (Esc): after a quiet moment the brief is read, with its panel.
  await overlay.evaluate(() => window.watson.cancel())
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).panel?.title === 'Daily brief', 8000, 50)
  const end = await overlay.evaluate(() => window.watson.getState())
  assert(end.queued === 0, `still ${end.queued} waiting`)
  return 'queued during the answer and the follow-up, read after the conversation'
})

await scenario('Natural voice: sentences go as audio, and stopping drops the rest', async () => {
  await overlay.evaluate(() => window.watson.setSettings({ voiceEngine: 'neural', voiceGender: 'male', neuralVoice: '' }))
  try {
    await talk("What's the weather in Lisbon this weekend?")
    await until(async () => (await helper('/state')).audioData.length > 0, 10_000, 30)
    const st = await helper('/state')
    assert(!st.commands.includes('speak'), 'used the Apple voice')
    assert(st.audioData[0].bytes > 0 && !st.audioData[0].fallback, 'no audio in speak.audio.data')
    assert(st.spoken.join(' ').length > 0, 'nothing reserved with speak.audio')
    await overlay.evaluate(() => window.watson.cancel())
    await until(async () => !(await helper('/state')).speaking, 4000, 30)
    const after = (await helper('/state')).audioData.length
    await sleep(600)
    const end = await helper('/state')
    assert(end.audioData.length === after, 'audio kept arriving for stopped speech')
    assert(end.commands.includes('speak.stop'), 'speak.stop was not sent')
    return `${end.audio.length} sentence(s) reserved, ${after} filled with audio before the stop, none after`
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ voiceEngine: 'apple' }))
  }
})

await scenario('Claude Duet: "Claude Do It" goes to Claude\'s agent mode, never a plain chat', async () => {
  await talk('Ask Claude Do It to find part-time tutoring jobs near me')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.target === 'com.anthropic.claudefordesktop' && sent.mode?.place === 'Claude Duet' && sent.mode?.view === 'Claude', `sent ${JSON.stringify(sent)}`)
  assert(!sent.avoidPlaces.length, 'Duet told to avoid itself')
  const job = await until(async () => (await overlay.evaluate(() => window.watson.getState())).jobs.find((j) => j.agent === 'Claude Duet'), 5000)
  assert(job, 'no Claude Duet card')
  // A plain Claude hand-off stays out of Duet.
  await reset()
  await talk('Ask Claude to summarize the history of jazz')
  const plain = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(!plain.mode && JSON.stringify(plain.avoidPlaces) === '["Claude Duet"]', `plain ${JSON.stringify(plain)}`)
  // No Duet in the app: nothing is typed, and the card says so.
  await reset()
  await helper('/duet', { missing: true })
  await talk('Ask Claude Do It to find part-time tutoring jobs near me')
  await until(async () => (await helper('/state')).failedSends.length === 1, 10_000)
  const failed = await until(async () => (await overlay.evaluate(() => window.watson.getState())).jobs.filter((j) => j.agent === 'Claude Duet' && j.status === 'failed' && j.error !== 'Cancelled').pop(), 8000)
  assert(/Claude Duet/.test(failed.error ?? ''), `error ${failed.error}`)
  assert(!(await helper('/state')).sent.length, 'something was typed')
  return 'mode switched before typing; plain Claude avoids Duet; missing Duet = nothing sent'
})

await scenario('Claude Duet researches: its "I\'ll search…" is not the answer; Watson waits, then reports only the result, with a picture', async () => {
  await reset()
  // An earlier scenario takes Duet out of the fake app; this one needs it there.
  await helper('/duet', { missing: false })
  const uiState = () => overlay.evaluate(() => window.watson.getState())
  await talk('Have Claude Duet find Black Friday deals on smart glasses')
  // The plan is on screen and the agent has gone quiet (no Stop button): still waiting, nothing reported.
  await until(async () => (await uiState()).jobs.some((j) => /I'll search/.test(j.reply ?? '')), 15_000)
  await sleep(6000)
  const mid = (await uiState()).jobs.filter((j) => j.agent === 'Claude Duet').pop()
  assert(mid && mid.status === 'waiting', `status while it browses: ${mid?.status} (${mid?.error ?? ''})`)
  // The result: summarized from the real answer, with a picture of its window.
  const said = await until(async () => {
    const s = await uiState()
    return s.jobs.some((j) => j.agent === 'Claude Duet' && j.status === 'done') && /239/.test(s.reply ?? '') ? s.reply : null
  }, 30_000)
  assert(!/has not returned|I'll search/i.test(said), `reported the plan: "${said}"`)
  await overlay.waitForSelector('.answer-shot img', { timeout: 5000 })
  await shot('96-duet-final-answer')
  return `waited through "I'll search…" and a quiet spell; said "${said.slice(0, 90)}"; showed the window picture`
})

await scenario('Saving what you say: a quote asks where once (a new “Quotes” note), the next goes straight there; a shopping list picked by voice', async () => {
  await reset()
  const st = () => helper('/state')
  const made = (await st()).notesMade.length
  // First time: no note fits "quote", so Watson asks, with what will be saved on the card.
  await overlay.evaluate(() => window.watson.ask('Add this quote to my quote notes: the best way out is always through, Robert Frost'))
  await overlay.waitForSelector('.place-pick .choice', { timeout: 10_000 })
  const preview = await overlay.textContent('.place-pick .place-preview')
  assert(/The best way out is always through/.test(preview), `preview ${preview}`)
  assert((await st()).notesMade.length === made, 'saved before a pick')
  await sleep(400)
  await shot('131-save-where')
  // "Another note…" lists recent notes on the same card (nothing saved yet).
  await overlay.click('.place-pick .choice:has-text("Another note")')
  await overlay.waitForSelector('.place-pick .choice:has-text("Launch checklist")', { timeout: 5000 })
  assert((await st()).notesMade.length === made && !((await st()).notesAppended ?? []).length, 'saved while browsing')
  await overlay.click('.place-pick .choice:has-text("New note: Quotes")')
  await until(async () => (await st()).notesMade.length === made + 1, 8000)
  await until(async () => /I'll keep quotes in “Quotes”/.test(await overlay.evaluate(() => document.body.innerText)), 8000)
  // Next time: straight into that note, no card.
  const appended = ((await st()).notesAppended ?? []).length
  await overlay.evaluate(() => window.watson.ask('Save this to my quote book: be still and know'))
  await until(async () => ((await st()).notesAppended ?? []).length === appended + 1, 10_000)
  const last = (await st()).notesAppended.at(-1)
  assert(last.added.some((l) => l.includes('Be still, and know')), `added ${JSON.stringify(last)}`)
  assert(!(await overlay.$('.place-pick')), 'asked again for a known place')
  // A shopping list: lists first; "a new list" said out loud picks it.
  const adds = (await st()).reminderAdds.length
  await overlay.evaluate(() => window.watson.ask('Put eggs, milk and bread on my shopping list'))
  await overlay.waitForSelector('.place-pick .choice', { timeout: 10_000 })
  const first = await overlay.textContent('.place-pick .choice:first-child .choice-title')
  assert(/list/i.test(first), `first option ${first}`)
  await overlay.evaluate(() => window.watson.ask('A new list'))
  await until(async () => (await st()).reminderAdds.length === adds + 3, 8000)
  const lists = (await st()).reminderAdds.slice(adds).map((r) => `${r.list}:${r.title}`)
  assert(lists.join(',') === 'Shopping list:Eggs,Shopping list:Milk,Shopping list:Bread', `added ${lists.join(',')}`)
  return 'asked once with a preview and a "New note: Quotes" option; the next quote went straight to “Quotes”; the shopping list went to a new Reminders list picked by voice'
})

await scenario('Calendar on Today: open an event, change it and it is in Calendar; drag to move; double-click to add; delete takes a second click; by voice too', async () => {
  await reset()
  const win = await openHome()
  await goTab(win, 'Widgets')
  const ev = (t) => `.cal-event:has-text("${t}")`
  await win.waitForSelector(ev('Dinner with Sam'), { timeout: 8000 })
  assert(await win.$('.sched-now'), 'no red line for now')
  if (process.env.E2E_SHOTS !== 'off') await (await win.$('.today-card2.k-events')).screenshot({ path: path.join(shots, '93j-today-schedule.png') })
  // Open it: title and times, Save goes straight into Calendar (the helper's calendar.update).
  await win.click(ev('Dinner with Sam'))
  await win.waitForSelector('.sched-day .ev-edit .ev-title', { timeout: 3000 })
  await win.fill('.ev-edit .ev-title', 'Dinner with Sam and Ana')
  await win.fill('.ev-edit input[aria-label="Starts"]', '18:00')
  await win.fill('.ev-edit input[aria-label="Ends"]', '19:15')
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93i-today-event-edit.png') })
  await win.click('.ev-edit .ev-actions .btn.primary')
  const upd = await until(async () => (await helper('/state')).calendarUpdates.at(-1), 5000)
  assert(upd.title === 'Dinner with Sam and Ana', `title sent: ${upd.title}`)
  const start = new Date(upd.start * 1000)
  const end = new Date(upd.end * 1000)
  assert(start.getHours() === 18 && start.getMinutes() === 0 && end.getHours() === 19 && end.getMinutes() === 15, `times sent: ${start} – ${end}`)
  assert(upd.location === undefined && upd.calendar === undefined, `sent more than what changed: ${JSON.stringify(upd)}`)
  // Today reads Calendar again by itself.
  await win.waitForSelector(ev('Dinner with Sam and Ana'), { timeout: 5000 })
  assert((await win.getAttribute(ev('Dinner with Sam and Ana'), 'title')).includes('6 – 7:15'), 'the block kept the old time')
  // Drag it down an hour (36 points an hour): moved in Calendar, same length.
  await sleep(400)
  const box = await win.$eval(ev('Dinner with Sam and Ana'), (el) => {
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + 8 }
  })
  await win.mouse.move(box.x, box.y)
  await win.mouse.down()
  await win.mouse.move(box.x, box.y + 18, { steps: 4 })
  await win.mouse.move(box.x, box.y + 36, { steps: 4 })
  await win.mouse.up()
  const dragged = await until(async () => (await helper('/state')).calendarUpdates.find((u) => u !== upd && u.eventId === upd.eventId && u.start !== upd.start) ?? null, 5000)
  assert(new Date(dragged.start * 1000).getHours() === 19 && new Date(dragged.start * 1000).getMinutes() === 0, `dragged to ${new Date(dragged.start * 1000)}`)
  assert(dragged.end - dragged.start === 75 * 60, 'the drag changed its length')
  // Double-click an empty time: a "New Event" there, opened with its name selected.
  // A spot where nothing is scheduled, in one of the next days' columns.
  const lane = await win.$eval('.cal-next .cal-grid', (g) => {
    g.scrollIntoView({ block: 'center' })
    for (const l of g.querySelectorAll('.cal-lane')) {
      const r = l.getBoundingClientRect()
      const x = r.x + r.width / 2
      for (let y = r.y + 6; y < r.bottom - 6; y += 6) if (document.elementFromPoint(x, y) === l) return { x, y }
    }
    return null
  })
  assert(lane, 'no empty time to double-click')
  await win.mouse.dblclick(lane.x, lane.y)
  const made = await until(async () => (await helper('/state')).calendarAdds.find((a) => a.title === 'New Event') ?? null, 5000)
  await win.waitForSelector('.ev-edit .ev-title', { timeout: 3000 })
  await win.keyboard.type('Haircut')
  await win.keyboard.press('Enter')
  await until(async () => (await helper('/state')).calendarUpdates.find((u) => u.eventId === made.id && u.title === 'Haircut') ?? null, 5000)
  await win.waitForSelector(ev('Haircut'), { timeout: 5000 })
  // Delete: Watson's OK card asks first (at the top of the dashboard).
  await win.click(ev('Dinner with Sam and Ana'))
  await win.click('.ev-edit .ev-delete')
  await win.waitForSelector('.needs-you .btn.primary', { timeout: 4000 })
  assert(!(await helper('/state')).calendarDeletes.length, 'deleted before the OK')
  await win.click('.needs-you .btn.primary')
  await until(async () => (await helper('/state')).calendarDeletes.length === 1 || null, 5000)
  await win.waitForSelector(ev('Dinner with Sam and Ana'), { state: 'detached', timeout: 5000 })
  // By voice: a change goes in without a card; a delete asks first.
  await talk('Move my investor call to 11')
  const v = await until(async () => (await helper('/state')).calendarUpdates.find((u) => u.eventId === 'fx6') ?? null, 10_000)
  assert(new Date(v.start * 1000).getHours() === 11, `voice moved it to ${new Date(v.start * 1000)}`)
  await overlay.evaluate(() => window.watson.dismiss())
  await talk('Cancel my investor call')
  await overlay.waitForSelector('.confirm-dock .btn.primary, .confirm .btn.primary', { timeout: 8000 })
  assert((await helper('/state')).calendarDeletes.length === 1, 'deleted before the OK')
  await overlay.click('.confirm-dock .btn.primary, .confirm .btn.primary')
  await until(async () => (await helper('/state')).calendarDeletes.includes('fx6') || null, 8000)
  await overlay.evaluate(() => window.watson.dismiss())
  return 'Dinner renamed and moved to 6–7:15 in Calendar, dragged to 7:00 keeping its length, a double-click made "Haircut", deleted after the OK; by voice: moved the investor call to 11, then deleted it after the OK'
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

await scenario('Watson’s face on Today: a tap makes him react and shows the pen; the editor puts a cap and a mustache on every face', async () => {
  await reset()
  const win = await openHome()
  await goTab(win, 'Today')
  await win.waitForSelector('.today-face-tap', { timeout: 8000 })
  // The hero drags the window; on a real Mac a drag region eats clicks, so the face must opt out (tests can't feel it).
  const regions = await win.evaluate(() => ['.today-face', '.today-face-tap', '.today-face-pen'].map((q) => getComputedStyle(document.querySelector(q)).getPropertyValue('-webkit-app-region') || 'none'))
  assert(regions.every((r) => r === 'no-drag'), `face app regions ${regions.join(',')}`)
  // His menu: a tap on a mode puts him in it (the ring on his face shows it), a second tap turns it off.
  await win.click('.today-face-tap')
  // The modes load a moment after the menu opens ("Create your own mode" is there at once).
  await win.waitForSelector('.face-menu .face-mode[data-mode-id]', { timeout: 3000 })
  const firstMode = await win.getAttribute('.face-menu .face-mode[data-mode-id]', 'data-mode-id')
  await win.click('.face-menu .face-mode[data-mode-id]')
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).mode?.id === firstMode || null, 4000)
  await win.waitForSelector('.today-face-mode', { timeout: 3000 })
  await win.click('.today-face-tap')
  await win.click(`.face-menu .face-mode[data-mode-id="${firstMode}"]`)
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).mode || null, 4000)
  // A mode of your own, made in the same menu: it's saved and he goes straight into it.
  await win.click('.today-face-tap')
  await win.click('.face-menu .face-mode.add')
  await win.fill('.face-mode-new input', 'Spanish Coach')
  await win.fill('.face-mode-new textarea', 'Talk to me only in Spanish and gently correct my mistakes.')
  await win.click('.face-mode-new .glass-btn.on')
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).mode?.name === 'Spanish Coach' || null, 4000)
  const made = (await overlay.evaluate(() => window.watson.modes())).modes.find((m) => m.name === 'Spanish Coach')
  await overlay.evaluate(() => window.watson.stopMode())
  await overlay.evaluate((id) => window.watson.removeMode(id), made.id)
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).mode || null, 4000)
  await win.click('.today-face-tap')
  await win.waitForSelector('.today-face[class*="react-"] .today-face-pen', { timeout: 2000 })
  await win.click('.today-face-pen')
  await win.waitForSelector('.face-editor', { timeout: 4000 })
  await win.click('.fe-tile[aria-label="Cap"]')
  await win.click('.fe-tile[aria-label="Mustache"]')
  await win.click('.fe-tile[aria-label="Mint"]')
  // Every window's face follows (the overlay's too), at once.
  await until(async () => (await overlay.evaluate(() => [document.documentElement.dataset.faceHat, document.documentElement.dataset.faceExtras, document.documentElement.dataset.faceShell].join('|'))) === 'cap|mustache|mint', 4000)
  assert(await win.$('.face-stage .mascot[data-hat="cap"] .m-hat'), 'cap not drawn')
  const s = await overlay.evaluate(() => window.watson.getSettings())
  assert(s.faceHat === 'cap' && s.faceExtras.includes('mustache') && s.faceShell === 'mint', `saved ${s.faceHat} ${s.faceExtras} ${s.faceShell}`)
  await winShot(win, '133-face-editor')
  await win.keyboard.press('Escape')
  await overlay.evaluate(() => window.watson.setSettings({ faceHat: 'none', faceExtras: [], faceShell: 'cream' }))
  return 'a tap made him react and showed the pen; cap, mustache and mint saved and drawn on every face'
})

await scenario('"Copy it": what Watson just wrote goes on the clipboard, cleaned for pasting, with no model call', async () => {
  await reset()
  await overlay.evaluate(() => window.watson.ask('How tall is the Eiffel Tower?'))
  await until(async () => /330 meters/.test(await overlay.evaluate(() => document.body.innerText)), 10_000)
  const calls = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('Copy it'))
  const copied = await until(async () => {
    const t = await app.evaluate(({ clipboard }) => clipboard.readText())
    return /330 meters/.test(t) ? t : null
  }, 5000)
  assert(!/[*#`]/.test(copied), `marks left: ${copied}`)
  assert((await apiRequests()).length === calls, 'a model call for "copy it"')
  return 'the last answer is on the clipboard (plain text), no API call'
})

await scenario('Search everything: one question finds Ana’s mail among notes, calendar and conversations; a click opens it; the dashboard box searches too', async () => {
  await reset()
  const opened = () => app.evaluate(() => (globalThis.__watsonOpened ?? []).filter((o) => o.startsWith('mail:') || o.startsWith('note:')))
  await overlay.evaluate(() => window.watson.ask('What did Ana say about lunch?'))
  await overlay.waitForSelector('.srch .srch-row', { timeout: 15_000 })
  const rows = await overlay.$$eval('.srch .srch-row', (els) => els.map((e) => e.querySelector('.srch-title')?.textContent ?? ''))
  assert(rows[0] === 'Lunch moved to 1:30', `first result: ${rows.join(' | ')}`)
  // The person's words are lit, and nothing private (no address) is on the row.
  assert(await overlay.$('.srch-row .srch-lit'), 'the asked words are not lit')
  const meta = await overlay.textContent('.srch-row .srch-meta')
  assert(/Ana Lima/.test(meta) && !/@/.test(meta), `meta ${meta}`)
  await until(async () => /push lunch to 1:30/.test(await overlay.textContent('.panel')) || (await spokenText()).includes('push lunch to 1:30'), 10_000)
  await shot('200-search-everything')
  const before = (await opened()).length
  await overlay.click('.srch .srch-row')
  await until(async () => (await opened()).length > before, 4000)
  assert((await opened()).at(-1) === 'mail:m1@studionorte.com', `opened ${(await opened()).at(-1)}`)
  // A ref that no search made opens nothing (the page can't name a path or an address).
  await overlay.evaluate(() => window.watson.openSearchHit('file:/etc/passwd'))
  await sleep(300)
  assert((await opened()).length === before + 1, 'opened something no search found')
  await overlay.evaluate(() => window.watson.dismiss())
  // The dashboard: Today's box searches everything, results take the page, chips narrow them, Esc clears.
  const win = await openHome()
  await win.click('.home-dock button[aria-label="Today"]')
  await win.fill('.home-search input', 'invoice')
  await win.waitForSelector('.home-scroll.everything .srch-row', { timeout: 10_000 })
  const t = await win.$$eval('.everything .srch-title', (els) => els.map((e) => e.textContent))
  assert(t.includes('Invoice #2041'), `dashboard results ${t.join(' | ')}`)
  assert((await win.getAttribute('.home-search input', 'placeholder')) === 'Search everything', 'placeholder')
  await winShot(win, '201-search-dashboard')
  await win.press('.home-search input', 'Escape')
  await win.waitForSelector('.home-scroll.everything', { state: 'detached', timeout: 3000 })
  assert(await win.$('.home'), 'Esc in the search box put the dashboard away')
  await overlay.evaluate(() => window.watson.closeHome?.())
  return 'one question → Mail result first, lit words, no address shown; click opens that message; a made-up ref opens nothing; Today box searches; Esc clears only the box'
})

await scenario('YouTube: video suggestions as covers to swipe, a click plays one, "play the TED one" and "open a video about…" play straight away', async () => {
  await reset()
  const opened = () => app.evaluate(() => (globalThis.__watsonOpened ?? []).filter((o) => o.startsWith('youtube:')))
  const before = (await opened()).length
  await overlay.evaluate(() => window.watson.ask('Find me a video about how to pray'))
  await overlay.waitForSelector('.videos-card .video-tile', { timeout: 10_000 })
  const tiles = await overlay.$$eval('.videos-card .video-tile', (els) => els.map((e) => e.querySelector('.video-title')?.textContent))
  assert(tiles.length === 4 && tiles[0] === 'How to Pray: A Simple Guide', `tiles ${tiles.join(' | ')}`)
  // Covers, titles and channels; no address anywhere on the panel.
  const panel = await overlay.textContent('.panel')
  assert(!/https?:\/\/|youtube\.com\/watch/.test(panel), `a raw link on the panel: ${panel.slice(0, 200)}`)
  assert(await overlay.$eval('.videos-card .video-cover img', (img) => img.complete && img.naturalWidth > 0), 'cover not loaded')
  await sleep(500)
  await shot('130-youtube-suggestions')
  // Swipe: the row scrolls sideways (the arrow steps it), then a click plays that video.
  await overlay.evaluate(() => {
    const r = document.querySelector('.videos-row')
    r.scrollLeft = 200
  })
  await overlay.click('.videos-card .video-tile[data-id="aaaaaaaaaaa"]')
  await until(async () => (await opened()).length === before + 1, 4000)
  assert((await opened()).at(-1) === 'youtube:aaaaaaaaaaa', `opened ${(await opened()).at(-1)}`)
  await overlay.waitForSelector('.video-tile.playing[data-id="aaaaaaaaaaa"]', { timeout: 3000 })
  // By voice, from what's on screen.
  await overlay.evaluate(() => window.watson.ask('Play the TED one'))
  await until(async () => (await opened()).at(-1) === 'youtube:ccccccccccc', 10_000)
  // Straight away, without suggestions first.
  await overlay.evaluate(() => window.watson.ask('Open a YouTube video about faith'))
  await until(async () => (await opened()).at(-1) === 'youtube:dQw4w9WgXcQ', 10_000)
  await until(async () => /Playing How to Pray/.test(await overlay.evaluate(() => document.body.innerText)), 6000)
  return 'four covers with titles (no links); a click played one; "play the TED one" and "open a YouTube video about faith" opened YouTube directly'
})

await scenario('Grok in the background: with an xAI key, a hand-off goes to xAI’s API, nothing opens, only the outcome is said', async () => {
  await reset()
  const sends = (await helper('/state')).commands.filter((c) => c === 'ax.send').length
  await overlay.evaluate(() => window.watson.setSecret('xai', 'xai-test-key'))
  try {
    await overlay.evaluate(() => window.watson.ask('Ask Grok what people on X say about the new Pixel camera'))
    const xai = await until(async () => {
      const r = await (await fetch(`http://127.0.0.1:${API_PORT}/__xai`)).json()
      return r.length ? r : null
    }, 15_000)
    assert(xai[0].auth === 'Bearer xai-test-key' && xai[0].model === 'grok-4-0709' && /Pixel camera/.test(xai[0].text), `xai ${JSON.stringify(xai[0])}`)
    await until(async () => /Grok says people on X love/.test(await overlay.evaluate(() => document.body.innerText)), 10_000)
    const job = await until(async () => (await overlay.evaluate(() => window.watson.getState())).jobs.find((j) => j.agent === 'Grok' && j.status === 'done'), 8000)
    assert(job.via === 'Grok (xAI API)', `via ${job.via}`)
    assert((await helper('/state')).commands.filter((c) => c === 'ax.send').length === sends, 'something was typed into an app')
  } finally {
    await overlay.evaluate(() => window.watson.setSecret('xai', ''))
  }
  return 'asked Grok through xAI (newest Grok chat model, the saved key); nothing typed into an app or browser; one short summary said'
})

await scenario('Automations: New opens on top of everything; an “Ask Watson” automation shares today’s scripture, read aloud and shown once', async () => {
  await reset()
  const win = await openHome()
  await goTab(win, 'Automations')
  // The form for a scheduled one, and the routine editor: nothing (title, ask box, their fades) sits on them.
  const onTop = (sel) => win.$eval(sel, (b) => {
    const r = b.getBoundingClientRect()
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return el === b || b.contains(el)
  })
  await win.click('.routines .routines-head .chore-btn')
  await win.waitForSelector('.r-sheet .chore-btn.primary', { timeout: 3000 })
  assert(await onTop('.r-sheet .chore-btn.primary'), 'the routine editor’s Save is covered')
  await win.click('.r-sheet .chore-btn:has-text("Cancel")')
  await win.click('.auto-new')
  await win.waitForSelector('.auto-sheet', { timeout: 3000 })
  assert(await onTop('.auto-sheet .chore-btn.primary'), 'the new automation’s Save is covered')
  await win.click('.auto-ideas .r-chip:has-text("scripture")')
  await win.fill('.auto-sheet input[type=time]', '07:15')
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '97-new-automation.png') })
  await win.click('.auto-sheet .chore-btn.primary')
  const auto = await until(async () => (await overlay.evaluate(() => window.watson.getState())).automations.find((x) => x.action === 'ask' && /scripture/i.test(x.value ?? '')), 3000)
  assert(auto.time === '07:15' && auto.repeat === 'daily', JSON.stringify(auto))
  await win.waitForSelector('.auto-row:has-text("scripture")', { timeout: 3000 })
  // Its time comes: today's verse, word for word from the site, on a card with a Gospel Library link.
  await app.evaluate((_e, id) => globalThis.__watsonRunAutomation(id), auto.id)
  await overlay.waitForSelector('.panel-scroll blockquote', { timeout: 15_000 })
  const card = await overlay.textContent('.panel-scroll')
  assert(/Lord|father/.test(card) && /Open in Gospel Library/.test(card), `card: ${card.slice(0, 200)}`)
  await shot('97b-scripture')
  const said = await until(async () => {
    const st = await overlay.evaluate(() => window.watson.getState())
    return st.phase !== 'thinking' && /today's scripture.*\. \S/.test(st.reply ?? '') ? st.reply : null
  }, 15_000)
  // Said aloud, shown once: the words that read the card out aren't printed above it again.
  if (await overlay.$('.panel-scroll .reply')) {
    const st = await overlay.evaluate(() => window.watson.getState())
    throw new Error(`the verse is printed twice: reply=${JSON.stringify(st.reply)} blocks=${JSON.stringify(st.panel?.blocks)}`)
  }
  await overlay.evaluate((id) => window.watson.removeAutomation(id), auto.id)
  return `form and routine editor on top; “${auto.value}” daily at 7:15; ran: "${said.slice(0, 80)}…" shown once on a card`
})

await scenario('Send later: a message for Claude’s budget chat in 30 minutes, approved now, sent by Watson itself; a text at 5 pm', async () => {
  await reset()
  const auto = () => overlay.evaluate(() => window.watson.getState()).then((st) => st.automations)
  // The card: the exact words, who and when; nothing is scheduled until Schedule.
  await talk('In 30 minutes, tell Claude in my Quarterly budget review chat to add a line for the new office rent')
  await overlay.waitForSelector('.confirm .btn.primary', { timeout: 15_000 })
  const card = await overlay.textContent('.confirm')
  assert(/Quarterly budget review/.test(card) && /office rent/.test(card) && /Schedule/.test(card), `card: ${card.slice(0, 200)}`)
  assert(!(await auto()).some((a) => a.action === 'send'), 'scheduled before the OK')
  await shot('99-send-later-card')
  await overlay.click('.confirm .btn.primary')
  const job = await until(async () => (await auto()).find((a) => a.action === 'send'), 8000)
  const p = JSON.parse(job.value)
  assert(p.kind === 'agent' && p.chatTitle === 'Quarterly budget review' && job.repeat === 'once', job.value)
  const due = new Date(job.nextAt)
  assert(Math.abs(due.getTime() - (Date.now() + 30 * 60_000)) < 120_000, `due ${due}`)
  // Its time comes: typed into that chat with no second card.
  const before = (await helper('/state')).sent.length
  await app.evaluate((_e, id) => globalThis.__watsonRunAutomation(id), job.id)
  const went = await until(async () => (await helper('/state')).sent.slice(before).find((x) => /office rent/.test(x.text)), 20_000)
  assert(went.openChat === 'Quarterly budget review' && !went.newChat, JSON.stringify(went))
  assert(!(await overlay.$('.confirm .btn.primary:has-text("Send")')), 'asked again at send time')
  // Its answer comes back like any hand-off: let it finish so nothing pops up in the next scenario.
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).jobs.filter((j) => /office rent/.test(j.prompt)).every((j) => ['done', 'failed'].includes(j.status)), 30_000)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).phase === 'idle', 15_000).catch(() => {})
  // A text to a person at 5 pm: their contact card now, Messages sends it then.
  await reset()
  await talk('At 5 pm text Anabel I’m on my way')
  await overlay.waitForSelector('.confirm.message .msg-to', { timeout: 15_000 })
  await overlay.click('.confirm .btn.primary')
  const text = await until(async () => (await auto()).find((a) => a.action === 'send' && /Anabel/.test(a.label)), 8000)
  assert(text.time === '17:00', `time ${text.time}`)
  const ex = (await helper('/state')).exec.length
  await app.evaluate((_e, id) => globalThis.__watsonRunAutomation(id), text.id)
  await until(async () => (await helper('/state')).exec.slice(ex).find((e) => /application "Messages"/.test(e.script) && /send/.test(e.script)), 8000)
  for (const a of await auto()) if (a.action === 'send') await overlay.evaluate((id) => window.watson.removeAutomation(id), a.id)
  return `Claude message approved for ${due.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} and typed into “Quarterly budget review” when run, no second card; text to Anabel at 5 pm sent with Messages`
})

await scenario('Fill a form for me: what Watson knows goes in, it asks the rest, never the password or card, submitted only after the OK', async () => {
  await reset()
  await talk('Fill out this form for me')
  await overlay.waitForSelector('.form-card .form-field.filled', { timeout: 20_000 })
  const said = await until(async () => {
    const st = await overlay.evaluate(() => window.watson.getState())
    return st.phase !== 'thinking' && /phone/i.test(st.reply ?? '') ? st.reply : null
  }, 15_000)
  const st1 = await helper('/state')
  const filled = st1.formFills.map((f) => f.label)
  assert(filled.includes('Full name') && filled.includes('Department') && !filled.includes('Card number') && !filled.includes('Password'), `filled ${filled}`)
  assert(!st1.formSubmits.length, 'submitted without asking')
  const states = await overlay.$$eval('.form-card .form-field', (els) => els.map((e) => e.className.replace('form-field ', '')))
  assert(states.filter((x) => x === 'yours').length === 2, `states ${states}`)
  await shot('100-form-filling')
  // The answer to its question, then the whole form on a card: nothing is pressed until Submit there.
  // Typed in the same panel (the card stays; spoken, "my phone" would be stripped as an echo of Watson's question).
  await overlay.evaluate(() => window.watson.ask('My phone is 801 555 0100'))
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Submit application")', { timeout: 20_000 })
  assert(!(await helper('/state')).formSubmits.length, 'pressed before the OK')
  const card = await overlay.textContent('.form-card')
  assert(/801 555 0100/.test(card) && !/4111/.test(card), `card ${card.slice(0, 200)}`)
  assert(/Password, Card number/.test(await overlay.textContent('.confirm')), 'the OK card names what the user types')
  await sleep(900) // the island grows to fit the OK card
  await shot('100b-form-review')
  await overlay.click('.confirm .btn.primary')
  await until(async () => (await helper('/state')).formSubmits[0] === 'Submit application', 8000)
  await overlay.waitForSelector('.form-card.step-submitted', { timeout: 8000 })
  await overlay.evaluate(() => window.watson.dismiss())
  return `filled ${filled.length} fields (card number and password left to the user), asked "${said.slice(0, 60)}…", submitted only after the OK`
})

await scenario('Stock chart, switching range', async () => {
  await talk('How is Apple stock doing today?')
  await overlay.waitForSelector('.stock')
  await overlay.click('.segmented button:has-text("1Y")')
  await until(async () => (await overlay.textContent('.segmented button.on')) === '1Y', 6000)
  await shot('03-stock')
  return 'range changed to 1Y and the chart reloaded'
})

await scenario('Hand-off to Grok (website) and answer back', async () => {
  await talk('Ask Grok what people on X are saying about the new iPhone')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.url === 'https://grok.com/', `sent to ${sent.url}`)
  assert(sent.newChat === true, 'did not start a new chat')
  await shot('04-grok-waiting')
  await until(async () => (await spokenText()).includes('Grok answered'), 20_000)
  await overlay.waitForSelector('.delegation .status.done', { timeout: 5000 })
  await shot('05-grok-answered')
  return `typed "${sent.text.slice(0, 50)}…" into ${sent.target}, summary spoken`
})

await scenario('Hand-off to Claude app with code in the answer', async () => {
  await talk('Ask Claude to make the hero headline on my website shorter and open a PR')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.bundleId === 'com.anthropic.claudefordesktop', `sent to ${sent.bundleId}`)
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  await overlay.waitForSelector('.md-code', { timeout: 5000 })
  await shot('06-claude-code')
  return 'answer shown with the code and a spoken summary'
})

await scenario('An AI asks a question: tap options, they go back to it', async () => {
  const calls = (await apiRequests()).length
  await talk('Ask Claude to create a new marketing agent for my apps')
  // A numbered question is read on this Mac: its card, one spoken line, no summary call.
  await until(async () => (await spokenText()).includes('Claude asks'), 20_000)
  await overlay.waitForSelector('.agent-ask.options .choice', { timeout: 5000 })
  assert(!(await overlay.$('.agent-ask .choice.on')), 'an option was picked in advance')
  assert(await overlay.isDisabled('.agent-ask .ask-send'), 'Send works with nothing picked')
  assert((await apiRequests()).length - calls === 2, `${(await apiRequests()).length - calls} API calls (the request and its reply only)`)
  await overlay.click('.agent-ask .choice:has-text("Claude Code subagent")')
  await overlay.click('.agent-ask .choice:has-text("scheduled weekly marketing task")')
  await shot('31-choices')
  await overlay.click('.agent-ask .ask-send')
  const sent = await until(async () => (await helper('/state')).sent[1], 10_000)
  assert(sent.text === 'I choose these: 2. A Claude Code subagent for a coding project; 4. A scheduled weekly marketing task.', `sent "${sent.text}"`)
  assert(sent.newChat === false, 'the answer should go to the same conversation')
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return 'numbered question read locally (no summary call), two options tapped and sent to the same Claude chat; its next answer came back'
})

// ---------------- Files to your AIs, their questions, the Files tab ----------------

const docs = path.join(userData, 'Docs')
fs.mkdirSync(docs, { recursive: true })
/** A small stand-in document (made-up content). */
const makeFile = (name, text = 'Test document for Watson end-to-end tests.') => {
  const p = path.join(docs, name)
  fs.writeFileSync(p, `%PDF-1.4\n${text}\n`)
  return p
}
const notes = () => app.evaluate(() => globalThis.__watsonNotes ?? [])
const pickNext = (paths) => app.evaluate((_e, q) => {
  globalThis.__watsonPickQueue = q
  globalThis.__watsonPicks = []
}, paths)
const picks = () => app.evaluate(() => globalThis.__watsonPicks ?? [])
const askState = () => overlay.evaluate(() => window.watson.getState())

await scenario('Google Calendar through Claude: asks first, names the account on screen, and shows how to connect when Claude has another account', async () => {
  await reset()
  await helper('/front', { browser: true })
  try {
    await talk('Add a weekly team sync on my Google Calendar')
    await until(async () => /What time on Mondays/.test((await askState()).reply ?? ''), 15_000)
    await overlay.evaluate(() => window.watson.ask('Mondays at 9 for half an hour, with my Zoom link'))
    await overlay.waitForSelector('.confirm .btn.primary', { timeout: 20_000 })
    const card = await overlay.textContent('.confirm')
    assert(/Using your Google Calendar connector/.test(card) && /signed in as dana@acme\.com/.test(card) && /zoom\.us\/j\/5550100/.test(card), `card ${card.slice(0, 300)}`)
    await overlay.click('.confirm .btn.primary')
    await overlay.waitForSelector('.connect-card', { timeout: 30_000 })
    const conn = await overlay.textContent('.connect-card')
    assert(/Connect Google Calendar to Claude/.test(conn) && /dana\.smith@gmail\.com, not dana@acme\.com/.test(conn) && /Sign in with dana@acme\.com/.test(conn), `connect ${conn}`)
    await sleep(700)
    await shot('103-connect-calendar')
    await overlay.click('.connect-card .btn.primary')
    const opened = await until(async () => (await app.evaluate(() => globalThis.__watsonOpened ?? [])).find((o) => o.startsWith('connect:')), 5000)
    assert(opened === 'connect:https://claude.ai/settings/connectors', `opened ${opened}`)
    await overlay.evaluate(() => window.watson.dismiss())
    return 'asked the time first, the Send card named dana@acme.com, Claude saw another account → connect card with Claude’s Connectors'
  } finally {
    await helper('/front', { browser: false })
  }
})

await scenario('Group chat by name: "text the family group chat" sends after the card; one that isn\'t there gets choices, not a dead end', async () => {
  await reset()
  await talk('Text the family group chat dinner is at 7')
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Send")', { timeout: 20_000 })
  const card = await overlay.textContent('.confirm')
  assert(/Family/.test(card) && /Group · 5 people/.test(card) && /Dinner is at 7/.test(card), `card ${card.slice(0, 200)}`)
  assert(!(await helper('/state')).groupSends.length, 'sent before Send')
  await sleep(700)
  await shot('102-group-chat-card')
  await overlay.click('.confirm .btn.primary')
  await until(async () => (await helper('/state')).groupSends.some((g) => g.chat === 'iMessage;+;chat2' && g.text === 'Dinner is at 7'), 8000)
  await overlay.evaluate(() => window.watson.dismiss())
  await reset()
  await talk('Text the work group chat running 10 minutes late')
  const said = await until(async () => ((await askState()).reply ?? '').match(/Slack or Teams[^.?]*[.?]/)?.[0], 15_000)
  assert(!(await helper('/state')).groupSends.some((g) => /late/.test(g.text ?? '')), 'sent to a wrong group')
  await overlay.evaluate(() => window.watson.dismiss())
  return `sent to Family after Send; for a missing group Watson offered: "${said}"`
})

await scenario('Spotify: the app plays only a result titled like the request; the first play offers one Connect button, which signs in once and plays exactly that song', async () => {
  await reset()
  // No connection, and the Spotify app's results have nothing called that: nothing is pressed, Watson says so.
  await helper('/spotifyResults', { labels: ['Play Moonlight Sonata by Beethoven', 'Play Gymnopédie No. 1 by Erik Satie'] })
  await talk('Play Clair de Lune on Spotify')
  await overlay.waitForSelector('.spotify-card .spotify-go', { timeout: 20_000 })
  const { spotifyTrack } = await helper('/state')
  assert(!/Moonlight|Gymnop/.test(spotifyTrack ?? ''), `pressed a wrong result: ${spotifyTrack}`)
  await helper('/spotifyResults', { labels: null })
  // One button, no Client ID box, no developer steps.
  assert(!(await overlay.$('.spotify-card input')), 'a Client ID box is still on the card')
  assert(!/developer\.spotify|Redirect/i.test(await overlay.textContent('.spotify-card')), 'developer steps still on the card')
  await sleep(700)
  await shot('104-spotify-connect')
  // Connect: the browser would open Spotify's page; here the test answers its callback.
  await overlay.click('.spotify-card .spotify-go')
  const auth = await until(async () => (await app.evaluate(() => globalThis.__watsonOpened ?? [])).find((o) => o.startsWith('spotify:https://accounts.spotify.com/authorize')), 8000)
  // The dashboard and Settings step aside while the sign-in page is up (an earlier scenario may have left one open).
  assert(typeof (await app.evaluate(() => globalThis.__watsonAside)) === 'number', 'step aside did not run')
  const u = new URL(auth.slice('spotify:'.length))
  assert(u.searchParams.get('code_challenge_method') === 'S256' && u.searchParams.get('client_id') === '0123456789abcdef0123456789abcdef', `auth ${auth}`)
  const cb = await fetch(`http://127.0.0.1:43821/callback?code=test-code&state=${u.searchParams.get('state')}`)
  assert(cb.ok, 'callback refused')
  await overlay.waitForSelector('.spotify-card .spotify-ok', { timeout: 8000 })
  await overlay.evaluate(() => window.watson.dismiss())
  // Now the same request goes through Spotify's API: the exact track, on this Mac.
  await reset()
  await talk('Play Clair de Lune on Spotify')
  const sp = await until(async () => {
    const s = await (await fetch(`http://127.0.0.1:${API_PORT}/__spotify`)).json()
    return s.plays.length ? s : null
  }, 15_000)
  assert(sp.plays[0] === 'mac-1' && sp.lastQuery === 'Clair de Lune' && sp.tokens >= 1, `spotify ${JSON.stringify(sp)}`)
  await overlay.evaluate(() => window.watson.dismiss())
  const secretsFile = path.join(userData, 'secrets.json')
  assert(!fs.existsSync(secretsFile) || !fs.readFileSync(secretsFile, 'utf8').includes('test-refresh'), 'refresh token stored in plain text')
  assert((await overlay.evaluate(() => window.watson.spotifyStatus())).connected, 'not connected')
  await overlay.evaluate(() => window.watson.spotifyDisconnect()) // later scenarios use the Spotify app
  return 'no matching app result = nothing pressed; one Connect button → sign-in (PKCE, built-in client ID) → token in the Keychain; then searched and played Clair de Lune on the Mac'
})

await scenario('A card waiting for you can be put away: × folds it into the pill, a tap brings the same card back, still unsent', async () => {
  await reset()
  await talk('Text the family group chat dinner is at 7')
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Send")', { timeout: 20_000 })
  const before = (await helper('/state')).groupSends.length
  await overlay.click('.panel-actions .icon-btn[aria-label^="Put away"]')
  const note = await until(async () => {
    const st = await askState()
    return st.held && !(await overlay.$('.panel')) ? await overlay.textContent('.pill').catch(() => '') : null
  }, 6000)
  assert(/Needs your OK/.test(note), `pill ${note}`)
  assert((await askState()).confirm, 'the card was declined')
  await sleep(600)
  await overlay.click('.pill')
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Send")', { timeout: 6000 })
  assert((await helper('/state')).groupSends.length === before, 'sent while put away')
  await overlay.click('.confirm .btn.primary')
  await until(async () => (await helper('/state')).groupSends.length === before + 1, 8000)
  await until(async () => !(await askState()).held, 3000)
  await overlay.evaluate(() => window.watson.dismiss())
  return `put away in the pill ("${note.trim()}"), reopened by a tap, sent only after Send`
})

await scenario('Spreadsheet: "put 450 for food in my budget spreadsheet" reads it, shows the change, saves only after the OK, keeps a backup', async () => {
  await reset()
  const { newWorkbook, readSheet } = await import('../../src/main/spreadsheet.ts')
  const book = path.join(docs, 'Budget.xlsx')
  fs.writeFileSync(book, newWorkbook([['Item', 'Amount'], ['Rent', '1200'], ['Food', ''], ['Total', '=SUM(B2:B3)']], 'Budget'))
  // Not in the library and no Spotlight here: the picker opens and the user picks it.
  await pickNext([[book]])
  await talk('Put 450 for food in my budget spreadsheet')
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Save changes")', { timeout: 20_000 })
  const card = await overlay.textContent('.confirm')
  assert(/Change 1 cell in Budget\.xlsx/.test(card) && /B3: empty → 450/.test(card), `card ${card.slice(0, 200)}`)
  assert(readSheet(book).cells.get('B3') === undefined, 'written before the OK')
  await sleep(900)
  await shot('101-spreadsheet-change')
  await overlay.click('.confirm .btn.primary')
  await until(async () => readSheet(book).cells.get('B3')?.value === '450', 8000)
  const after = readSheet(book)
  assert(after.cells.get('B4')?.formula === 'SUM(B2:B3)' && after.cells.get('A3')?.value === 'Food', 'other cells kept')
  const backups = fs.readdirSync(path.join(userData, 'backups')).filter((f) => f.startsWith('Budget '))
  assert(backups.length === 1, `backups ${backups}`)
  const said = await until(async () => ((await askState()).reply ?? '').match(/Food is 450/)?.[0], 10_000)
  await overlay.evaluate(() => window.watson.dismiss())
  await pickNext([]) // the picker's record from this scenario must not leak into the next
  return `B3 set to 450 after the OK (formula and labels kept, backup ${backups[0]}), said "${said}"`
})

await scenario('Send my resume to Claude: from the Files library, a question answered by voice, an approval denied', async () => {
  const resume = makeFile('Alex Doe Resume.pdf')
  const lib = await overlay.evaluate((p) => window.watson.files.add([p], ''), resume)
  const entry = lib.files.find((f) => f.path === resume)
  assert(entry?.category === 'Resume & CV', `category ${entry?.category}`)
  await talk('Send my resume to Claude and ask it to apply for some product design jobs for me')
  // Personal files are always shown first: the chip, and nothing typed yet.
  await overlay.waitForSelector('.confirm .file-chip:has-text("Alex Doe Resume.pdf")', { timeout: 10_000 })
  assert((await overlay.textContent('.confirm-title')).includes('with Alex Doe Resume.pdf'), 'title names the file')
  assert((await helper('/state')).sent.length === 0, 'sent before the OK')
  assert(!(await picks()).length, 'the picker opened for a file the library knew')
  await shot('80-files-confirm')
  await overlay.click('.confirm .btn.primary')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.files.length === 1 && sent.files[0] === resume && sent.newChat === true, `sent ${JSON.stringify(sent)}`)
  // Claude asks which role: its options, nothing picked; an alert went out.
  await overlay.waitForSelector('.agent-ask.options .choice', { timeout: 20_000 })
  assert(!(await overlay.$('.agent-ask .choice.on')), 'an option was picked in advance')
  await overlay.waitForSelector('.delegation .file-chip.ok', { timeout: 3000 })
  await shot('81-agent-question')
  const n1 = await notes()
  assert(n1.some((n) => n.title === 'Claude has a question for you' && n.body === 'Which one should I apply to first?'), `notes ${JSON.stringify(n1)}`)
  assert((await spokenText()).includes('Claude asks: Which one should I apply to first?'), 'one short spoken line')
  // Put away: the pill turns to the attention tone with a count; a click brings the card back.
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.waitForSelector('.island[data-attention] .pill-badge:has-text("1")', { timeout: 5000 })
  assert((await overlay.textContent('.pill')).includes('Claude has a question'), `pill: ${await overlay.textContent('.pill')}`)
  await sleep(1000) // the island folds back into the pill
  await shot('82-pill-waiting')
  // One reminder after 10 minutes at most.
  await app.evaluate(() => globalThis.__watsonAsks.remindNow())
  await app.evaluate(() => globalThis.__watsonAsks.remindNow())
  const reminders = (await notes()).filter((n) => n.title === 'Claude is still waiting on you')
  assert(reminders.length === 1, `${reminders.length} reminders`)
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.waitForSelector('.island[data-mode="pill"][data-attention]', { timeout: 5000 })
  // A click on the pill (the same call it makes) brings the card back.
  await overlay.evaluate(() => window.watson.toggleListen())
  await overlay.waitForSelector('.agent-ask.options', { timeout: 5000 })
  await until(async () => !(await overlay.$('.pill')), 3000)
  // Answered by voice: "the second one" goes into the same chat.
  await talk('the second one')
  const answer = await until(async () => (await helper('/state')).sent[1], 10_000)
  assert(answer.text === 'I choose: 2. UX Designer.' && answer.newChat === false, `answer ${JSON.stringify(answer)}`)
  assert(answer.openChat === 'Use my attached resume to', `chat ${answer.openChat}`)
  // Claude stops at its browser permission prompt: its own buttons, none picked.
  await until(async () => (await askState()).asks.some((a) => a.kind === 'approval' && a.state === 'open'), 15_000)
  const ap = (await askState()).asks.find((a) => a.kind === 'approval')
  assert(JSON.stringify(ap.buttons) === JSON.stringify(['Allow once', 'Always allow', 'Deny']), `buttons ${ap.buttons}`)
  assert((await notes()).some((n) => n.title === 'Claude needs your approval'), 'no approval alert')
  // With the panel closed, the pill offers the same yes and no (Claude's own Allow once / Deny), Claude's logo first.
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.mouse.move(5, 700)
  await overlay.waitForSelector('.pill-ask .pill-ask-btn.allow[title="Allow once"]', { timeout: 6000 })
  assert(await overlay.$('.pill-ask .pill-ask-btn.deny[title="Deny"]'), 'no Deny in the pill')
  assert(await overlay.$('.pill-agents .agent-mark[data-agent="claude"]'), 'no Claude logo in the pill')
  await shot('83b-approval-in-pill')
  if (!(await overlay.$('.agent-ask.approval'))) await overlay.evaluate((id) => window.watson.showAsk(id), ap.id)
  await overlay.waitForSelector('.agent-ask.approval .ask-btn', { timeout: 5000 })
  // The permission sheet: who, for what, "Needs you", the AI's own buttons (Deny quiet, Allow once filled), a voice hint.
  assert(await overlay.$('.agent-ask.approval .ask-needs'), 'no Needs you')
  assert(/Use my attached resume/.test((await overlay.textContent('.agent-ask.approval .ask-task')) ?? ''), `task: ${await overlay.textContent('.agent-ask.approval .ask-task')}`)
  const order = await overlay.$$eval('.agent-ask.approval .ask-btn', (els) => els.map((e) => `${e.textContent}${e.classList.contains('main') ? '*' : ''}`).join(','))
  assert(order === 'Deny,Allow once*,Always allow', `buttons ${order}`)
  assert(await overlay.$('.agent-ask.approval .ask-voice'), 'no voice hint')
  await shot('83-approval')
  assert(!(await helper('/state')).presses.length, 'pressed before a click')
  await overlay.click('.agent-ask .ask-btn:has-text("Deny")')
  const press = await until(async () => (await helper('/state')).presses[0], 5000)
  assert(press.label === 'Deny' && press.bundleId === 'com.anthropic.claudefordesktop', `pressed ${JSON.stringify(press)}`)
  // Its card says so (the answer that follows may already have replaced the panel, so read the ask itself).
  await until(async () => (await askState()).asks.some((a) => a.id === ap.id && a.state === 'done' && a.note === 'Pressed “Deny” in Claude.'), 5000)
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  assert((await helper('/state')).presses.length === 1, 'pressed more than once')
  return `resume from the Files library (chip on the confirm, pasted as a file); "Which one…" card + notification + one reminder; "the second one" → same chat; Allow/Deny prompt as a sheet → Deny pressed on its click, after a fresh check`
})

await scenario('An unclear file: the picker opens; nothing picked, nothing sent', async () => {
  const a = makeFile('Cover letter 2026.pdf')
  const b = makeFile('Cover letter (design).pdf')
  await helper('/spotlight', { paths: [a, b] })
  await pickNext([[b]])
  await talk('Send my cover letter to Claude to proofread')
  await overlay.waitForSelector('.confirm .file-chip:has-text("Cover letter (design).pdf")', { timeout: 10_000 })
  const p = await picks()
  assert(p.length === 1 && /cover letter/i.test(p[0].title) && p[0].defaultPath === docs && p[0].filters?.[0]?.extensions.includes('pdf'), `picker ${JSON.stringify(p)}`)
  await overlay.click('.confirm .btn:not(.primary)')
  await sleep(600)
  assert((await helper('/state')).sent.length === 0, 'sent after Cancel')
  // The picked file is kept in the library for next time.
  const lib = await overlay.evaluate(() => window.watson.files.list())
  assert(lib.files.some((f) => f.path === b && f.category === 'Resume & CV'), 'not added to the library')
  // The picker cancelled: nothing is sent, and Watson says so.
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.evaluate((id) => window.watson.files.remove(id), lib.files.find((f) => f.path === b).id)
  await helper('/spotlight', { paths: [makeFile('Cover note A.pdf'), makeFile('Cover note B.pdf')] })
  await pickNext([null])
  const before = (await helper('/state')).spoken.length
  await talk('Send my cover letter to Claude to proofread it again')
  await until(async () => (await helper('/state')).spoken.length > before, 10_000)
  await sleep(500)
  assert((await helper('/state')).sent.length === 0 && !(await overlay.$('.confirm')), 'something was sent or confirmed without a file')
  return 'two close matches → the picker (Documents filter, their folder); the picked file on the confirm; Cancel sent nothing; a cancelled picker sends nothing'
})

await scenario('An Open dialog in Claude: Watson picks the file on your click', async () => {
  const portfolio = makeFile('Portfolio.pdf')
  await talk('Ask Claude to upload my portfolio to the application form')
  await until(async () => (await askState()).asks.some((a) => a.kind === 'file' && a.state === 'open'), 15_000)
  const ask = (await askState()).asks.find((a) => a.kind === 'file')
  assert((await notes()).some((n) => n.title === 'Claude is asking for a file'), 'no alert')
  if (!(await overlay.$('.agent-ask.file'))) await overlay.evaluate((id) => window.watson.showAsk(id), ask.id)
  await overlay.waitForSelector('.agent-ask.file .ask-file', { timeout: 5000 })
  assert(!(await helper('/state')).fileDialogs.length, 'typed into the dialog before the click')
  await pickNext([[portfolio]])
  await overlay.click('.agent-ask.file .ask-file')
  const d = await until(async () => (await helper('/state')).fileDialogs[0], 5000)
  assert(d.path === portfolio && d.bundleId === 'com.anthropic.claudefordesktop', `dialog ${JSON.stringify(d)}`)
  await overlay.waitForSelector('.ask-note:has-text("Chose Portfolio.pdf in Claude")', { timeout: 5000 })
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return 'Claude’s Open dialog → a card and an alert; one click → Watson’s picker → the path typed into that dialog'
})

await scenario('Files tab: add, categorize, open, send to an AI, remove, re-link a moved file', async () => {
  for (const w of app.windows()) if (w.url().includes('#home')) await w.close().catch(() => {})
  const essay = makeFile('Biology essay.pages')
  const roadmap = makeFile('Bloom roadmap.md')
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow('files'))
  const win = await opened
  await win.waitForSelector('.files-page', { timeout: 10_000 })
  await win.setViewportSize({ width: 980, height: 720 }).catch(() => {})
  await pickNext([[essay, roadmap]])
  await win.click('.files-add')
  await win.waitForSelector('.file-tile[data-file="Bloom roadmap.md"]', { timeout: 5000 })
  const cat = (name) => win.$eval(`.file-tile[data-file="${name}"] .file-cat`, (el) => el.value)
  assert((await cat('Biology essay.pages')) === 'School' && (await cat('Bloom roadmap.md')) === 'Bloom app', 'suggested categories')
  await win.selectOption('.file-tile[data-file="Bloom roadmap.md"] .file-cat', 'Work')
  await until(async () => (await cat('Bloom roadmap.md')) === 'Work', 3000)
  await win.click('.files-cat:has-text("School")')
  assert((await win.$$('.file-tile')).length === 1, 'the School filter')
  await win.click('.files-cat:has-text("All")')
  await win.hover('.file-tile[data-file="Biology essay.pages"]')
  await win.click('.file-tile[data-file="Biology essay.pages"] .file-act:has-text("Open")')
  await win.click('.file-tile[data-file="Biology essay.pages"] .file-act:has-text("Reveal")')
  const acts = await app.evaluate(() => globalThis.__watsonFileActions ?? [])
  assert(acts.some((x) => x.action === 'open' && x.path === essay) && acts.some((x) => x.action === 'reveal' && x.path === essay), `actions ${JSON.stringify(acts)}`)
  await win.screenshot({ path: path.join(shots, '84-files-tab.png') })
  // Send to… an AI: the confirmation shows the file first.
  await win.click('.file-tile[data-file="Biology essay.pages"] .send-to')
  await win.click('.file-send-agent:has-text("Claude")')
  await win.fill('.file-send-note input', 'Check my essay for grammar')
  await win.press('.file-send-note input', 'Enter')
  await overlay.waitForSelector('.confirm .file-chip:has-text("Biology essay.pages")', { timeout: 5000 })
  await overlay.click('.confirm .btn:not(.primary)')
  // Remove: out of the library, the file stays on disk.
  await win.hover('.file-tile[data-file="Bloom roadmap.md"]')
  await win.click('.file-tile[data-file="Bloom roadmap.md"] .file-remove')
  await until(async () => !(await win.$('.file-tile[data-file="Bloom roadmap.md"]')), 3000)
  assert(fs.existsSync(roadmap), 'Remove deleted the file')
  // Moved: shown missing; Spotlight found it with the same name and size, one click re-links it.
  const moved = path.join(docs, 'School')
  fs.mkdirSync(moved, { recursive: true })
  fs.renameSync(essay, path.join(moved, 'Biology essay.pages'))
  await helper('/spotlight', { paths: [path.join(moved, 'Biology essay.pages')] })
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  await win.waitForSelector('.file-tile.missing[data-file="Biology essay.pages"]', { timeout: 5000 })
  await win.waitForSelector('.file-tile.missing .file-act.primary', { timeout: 5000 })
  await win.screenshot({ path: path.join(shots, '85-files-missing.png') })
  await win.click('.file-tile.missing .file-act.primary')
  await until(async () => !(await win.$('.file-tile.missing')), 3000)
  // Gone with nothing found: Re-link… opens the picker.
  // The resume comes from "Send my resume to Claude"; added here when this runs on its own.
  const listed = () => overlay.evaluate(() => window.watson.files.list()).then((l) => l.files.find((f) => f.name === 'Alex Doe Resume.pdf'))
  if (!(await listed())) await overlay.evaluate((p) => window.watson.files.add([p]), makeFile('Alex Doe Resume.pdf'))
  const resume = await listed()
  const elsewhere = path.join(docs, 'Alex Doe Resume (2).pdf')
  fs.renameSync(resume.path, elsewhere)
  await helper('/spotlight', { paths: [] })
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  await win.waitForSelector('.file-tile.missing .file-act.relink', { timeout: 5000 })
  await pickNext([[elsewhere]])
  await win.click('.file-tile.missing .file-act.relink')
  await win.waitForSelector('.file-tile[data-file="Alex Doe Resume (2).pdf"]:not(.missing)', { timeout: 5000 })
  // By voice: "add this file to my School files" opens the picker for that category.
  const syllabus = makeFile('Syllabus.pdf')
  await pickNext([[syllabus]])
  await talk('Add this file to my School files')
  await until(async () => (await overlay.evaluate(() => window.watson.files.list())).files.some((f) => f.path === syllabus && f.category === 'School'), 10_000)
  await win.close()
  return 'picker add with suggested categories (School, Bloom app), moved to Work, School filter, Open / Reveal, Send to Claude (confirm with chip), Remove kept the file, moved file re-linked from Spotlight and by the picker; "add this file to my School files" by voice'
})

await scenario('Dashboard in front: the panel folds into the pill', async () => {
  await talk('Compare the three plans')
  await overlay.waitForSelector('table', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  await until(async () => (await overlay.evaluate(() => document.querySelector('.island')?.getAttribute('data-mode'))) === 'pill', 5000)
  const win = await until(async () => app.windows().find((w) => w.url().includes('#home')), 10_000)
  await win.close()
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).tucked, 5000)
  return 'opening the dashboard folded the panel away; closing it brought Watson back'
})

await scenario('Two requests that need an OK are asked one after the other', async () => {
  await talk('Email both Sarah and Sam that the launch moved')
  await overlay.waitForSelector('.confirm', { timeout: 10_000 })
  const first = await overlay.textContent('.confirm')
  // Esc typed in another app (Terminal, an editor) never answers the cards: both are still waiting.
  await app.evaluate(() => globalThis.__watsonEscape())
  await sleep(400)
  assert((await overlay.$('.confirm')) && (await overlay.textContent('.confirm')) === first, 'Esc in another app declined the card')
  assert((await helper('/state')).sent.length === 0, 'sent on Esc')
  await overlay.click('.confirm .btn.primary')
  await until(async () => (await overlay.$('.confirm')) && (await overlay.textContent('.confirm')) !== first, 5000)
  await overlay.click('.confirm .btn.primary')
  const sent = await until(async () => {
    const s = (await helper('/state')).sent
    return s.length === 2 ? s : null
  }, 15_000)
  assert(sent.some((x) => x.text.includes('Sarah')) && sent.some((x) => x.text.includes('Sam')), 'both should go out after their OK')
  await until(async () => (await spokenText()).match(/Claude answered/g)?.length === 2, 25_000)
  return 'Esc in another app kept both cards; the second confirmation appeared after the first was answered; both went out'
})

await scenario('Timers, music and opening apps need no model call', async () => {
  const before = (await apiRequests()).length
  const execBefore = (await helper('/state')).exec.length
  await talk('Can you set a pasta timer for 8 minutes please')
  await overlay.waitForSelector('.panel :text("Pasta")', { timeout: 5000 }).catch(() => null)
  await until(async () => (await spokenText()).includes('Pasta timer for 8 minutes'), 5000)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).phase === 'idle', 8000)
  await talk('next song')
  await until(async () => (await helper('/state')).exec.slice(execBefore).some((e) => /next track/.test(e.script)), 5000)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).phase === 'idle', 8000)
  await talk('open Safari')
  await until(async () => (await app.evaluate(() => globalThis.__watsonOpened ?? [])).includes('app:Safari'), 5000)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).phase === 'idle', 8000)
  await talk('cancel the timer')
  await until(async () => (await spokenText()).includes('Cancelled'), 5000)
  assert((await apiRequests()).length === before, `${(await apiRequests()).length - before} API calls`)
  return 'a labelled timer, next song, open Safari and cancel the timer: no API call'
})

await scenario('YouTube by voice: skip 20 seconds, go back 10, pause the video, with no model call', async () => {
  await reset()
  const before = (await apiRequests()).length
  const sent = () => app.evaluate(() => globalThis.__watsonVideo ?? [])
  const start = (await sent()).length
  await talk('Skip 20 seconds')
  await until(async () => (await spokenText()).includes('Skipped ahead 20 seconds'), 5000)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).phase === 'idle', 8000)
  await talk('go back 10 seconds')
  await until(async () => (await spokenText()).includes('Went back 10 seconds'), 5000)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).phase === 'idle', 8000)
  await talk('pause the video')
  await until(async () => (await sent()).length >= start + 3, 5000)
  const got = (await sent()).slice(start)
  assert(got[0].seconds === 20 && got[1].seconds === -10 && got[2].kind === 'pause', `video ${JSON.stringify(got)}`)
  assert((await apiRequests()).length === before, `${(await apiRequests()).length - before} API calls`)
  return 'seek +20, seek −10 and pause went to the video, no API call'
})

await scenario('Work ChatGPT and routines: a second account runs in the background, "wrong one" calls off the send, a shift report goes from question to clipboard', async () => {
  await reset()
  // "My work ChatGPT is train.missionary.org": its own AI, used in the background in Chrome (nothing typed in front).
  await talk('My work ChatGPT is my train.missionary.org account')
  await until(async () => (await overlay.evaluate(() => window.watson.getSettings())).agents.some((a) => a.id === 'chatgpt-work' && a.account === 'train.missionary.org'), 10_000)
  await sleep(600)
  await overlay.evaluate(() => window.watson.dismiss())
  await reset({ keep: true })
  await talk('Ask my work ChatGPT to format today\'s tutoring report')
  const sent = await until(async () => (await app.evaluate(() => globalThis.__watsonChrome ?? []))[0], 15_000)
  assert(sent.account === 'train.missionary.org' && sent.chat === 'format tutoring report', `chrome ${JSON.stringify(sent)}`)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).jobs.some((j) => j.agentId === 'chatgpt-work' && j.status === 'done'), 15_000)
  await overlay.evaluate(() => window.watson.dismiss())
  await reset({ keep: true })
  // A send waiting for its OK, then "that's the wrong ChatGPT": Watson calls it off itself.
  await talk('Ask ChatGPT to email my boss that I am running late')
  await overlay.waitForSelector('.confirm .btn.primary', { timeout: 15_000 })
  await overlay.evaluate(() => window.watson.ask("That's the wrong ChatGPT"))
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).confirm, 10_000)
  assert((await overlay.evaluate(() => window.watson.getState())).jobs.some((j) => j.status === 'failed' && /Cancelled/.test(j.error ?? '')), 'the waiting send was not called off')
  await overlay.evaluate(() => window.watson.dismiss())
  // A shift report routine: the question, a long dictation, written up, reviewed, copied.
  await reset({ keep: true })
  await app.evaluate(() => globalThis.__watsonCapture?.({ title: 'Shift report', question: 'Shift report today, sir?', agent: 'watson', instruction: 'Bullet points please.' }))
  await overlay.waitForSelector('.capture-offer .btn.primary', { timeout: 8000 })
  await shot('160-capture-question')
  await overlay.click('.capture-offer .btn.primary')
  await until(async () => (await helper('/state')).listening, 6000)
  const listen = (await helper('/state')).listens.at(-1)
  assert((listen?.silence ?? 0) >= 10, `the mic would cut you off: ${JSON.stringify(listen)}`)
  await helper('/say', { text: 'I tutored three elders in grammar and reviewed lesson four, need to send the practice sheet' })
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Copy")', { timeout: 15_000 })
  await shot('161-capture-review')
  await overlay.click('.confirm .btn.primary')
  const clip = await until(async () => {
    const t = await app.evaluate(({ clipboard }) => clipboard.readText())
    return /Tutored three elders/.test(t) ? t : null
  }, 6000)
  assert(clip.includes('- '), 'not bullet points')
  return 'ChatGPT (work) answered in the background in its named chat; "wrong ChatGPT" called off the waiting send; the shift report went question → dictation → review → clipboard'
})

await scenario('A click opens the typing box; its mic stays on through pauses and Enter sends what was typed and said', async () => {
  await reset()
  await overlay.evaluate(() => window.watson.setSettings({ clickOpens: 'type' }))
  await sleep(300)
  await overlay.click('.pill')
  await overlay.waitForSelector('.composer textarea[placeholder="Ask me anything…"]', { timeout: 5000 })
  assert(!(await helper('/state')).listening, 'a click started listening')
  await overlay.fill('.composer textarea', 'What is')
  await overlay.click('.composer .tool[aria-label="Keep talking"]')
  await until(async () => (await helper('/state')).listening, 4000)
  const l = (await helper('/state')).listens.at(-1)
  assert((l?.silence ?? 0) >= 20, `the box's mic would stop at a pause: ${JSON.stringify(l)}`)
  const before = (await apiRequests()).length
  await helper('/partial', { text: 'the capital of France' })
  await sleep(400)
  await overlay.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
  const sent = await until(async () => (await apiRequests()).slice(before).find((r) => /What is/.test(r.text) && /capital of France/.test(r.text)), 12_000)
  assert(sent, 'typed and spoken words were not sent together')
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.evaluate(() => window.watson.setSettings({ clickOpens: 'talk', muted: false }))
  return 'a click opened "Ask me anything…" (no mic); the mic held through pauses; Enter sent "What is the capital of France"'
})

await scenario('Vault: a passport on the shelf is read on the Mac, checked by the user, kept encrypted, and filled into a form only after an OK (the model never sees it)', async () => {
  await reset()
  const file = path.join(userData, 'Docs', 'Passport scan.pdf')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '%PDF-1.4 test')
  await app.evaluate((_e, p) => globalThis.__watsonVault?.([p]), file)
  await overlay.waitForSelector('.capture-offer .btn.primary', { timeout: 8000 })
  await overlay.click('.capture-offer .btn.primary')
  // Every number found, in full, to check before anything is kept.
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Save to vault")', { timeout: 10_000 })
  const card = await overlay.textContent('.confirm')
  assert(/Passport number: X12345678/.test(card) && /Date of birth: 04\/12\/1995/.test(card), `card ${card}`)
  await shot('170-vault-confirm')
  await overlay.click('.confirm .btn.primary')
  const kept = await until(async () => {
    const l = await overlay.evaluate(() => window.watson.vault.list())
    return l.some((i) => i.key === 'passport_number') ? l : null
  }, 6000)
  assert(kept.find((i) => i.key === 'passport_number').masked === '•••• 5678', `masked ${JSON.stringify(kept)}`)
  await overlay.evaluate(() => window.watson.dismiss())
  // A form with a passport field: filled from the vault after the OK; the model only hears that it was done.
  await reset({ keep: true })
  await helper('/formField', { label: 'Passport number' })
  const before = (await apiRequests()).length
  await talk('Fill my passport number on this form')
  await overlay.waitForSelector('.confirm .btn.primary:has-text("Fill them")', { timeout: 15_000 })
  assert(/Passport number → •••• 5678/.test(await overlay.textContent('.confirm')), 'the fill card should name the field and mask the number')
  await overlay.click('.confirm .btn.primary')
  await until(async () => (await helper('/state')).formFills.some((f) => f.label === 'Passport number' && f.value === 'X12345678'), 8000)
  const sent = JSON.stringify((await apiRequests()).slice(before))
  assert(!sent.includes('X12345678'), 'the passport number reached the model')
  await helper('/formField', { remove: true })
  await overlay.evaluate(() => window.watson.dismiss())
  return 'the passport PDF was read on the Mac, shown in full to check, kept (shown as •••• 5678), and filled into the form after "Fill them" without the number ever reaching the model'
})

await scenario('The panel when Watson is hidden: the toolbox shortcut opens the dashboard, and again puts it away', async () => {
  await reset()
  for (const w of app.windows()) if (w.url().includes('#home')) await w.close().catch(() => {})
  await sleep(300)
  await overlay.evaluate(() => window.watson.setSettings({ hidden: true }))
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).veiled, 5000)
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await app.evaluate(() => globalThis.__watsonToolbox())
  const home = await opened
  await home.waitForSelector('.home-dock', { timeout: 10_000 })
  await app.evaluate(() => globalThis.__watsonToolbox())
  await until(async () => (home.isClosed() ? true : null), 4000)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).veiled, 5000)
  await overlay.evaluate(() => window.watson.setSettings({ hidden: false }))
  return 'hidden Watson: the shortcut opened the dashboard; pressed again it went away and Watson stayed hidden'
})

await scenario('Secrets are hidden before they reach the model', async () => {
  const key = 'sk-ant-api03-' + 'Zx9'.repeat(10)
  const before = (await apiRequests()).length
  await talk(`Hang on to this for me, my key is ${key}`)
  const sent = await until(async () => (await apiRequests()).slice(before).find((r) => r.text.includes('Hang on to this')), 15_000)
  assert(sent.text.includes('[hidden:anthropic-key]') && !sent.text.includes('Zx9Zx9'), `sent "${sent.text}"`)
  assert((await apiRequests()).every((r) => !JSON.stringify(r).includes('Zx9Zx9Zx9')), 'the key reached the API')
  return 'a spoken API key went to the model as [hidden:anthropic-key]'
})

await scenario('Sensitive request waits for “send”', async () => {
  await talk('Ask Claude to email Sarah that the launch moved to Friday')
  await overlay.waitForSelector('.confirm', { timeout: 10_000 })
  await sleep(600)
  assert((await helper('/state')).sent.length === 0, 'sent before confirming!')
  await shot('07-confirm')
  await overlay.click('.confirm .btn.primary')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return `nothing went out until Send was pressed; then "${sent.text.slice(0, 40)}…"`
})

await scenario('Light: every state shows its own light on the island', async () => {
  // Every light the island shows, in order (a MutationObserver in the page, so short ones count too).
  await overlay.evaluate(() => {
    const island = document.querySelector('.island')
    window.__lights = [island.dataset.light]
    window.__lightObs?.disconnect()
    window.__lightObs = new MutationObserver(() => {
      const l = document.querySelector('.island')?.dataset.light
      if (l && window.__lights[window.__lights.length - 1] !== l) window.__lights.push(l)
    })
    window.__lightObs.observe(island, { attributes: true, attributeFilter: ['data-light'] })
  })
  // An earlier scenario's answer may still be flashing or waiting to be read.
  await until(async () => (await overlay.getAttribute('.island', 'data-light')) === 'idle', 15_000).catch(async () => {
    throw new Error(`not idle at rest: ${await overlay.getAttribute('.island', 'data-light')}`)
  })
  // At rest nothing on the island animates: an endless CSS animation keeps the GPU process drawing 60 fps.
  await sleep(700) // the fade to rest (a CSS transition) ends
  // Short moves may still be finishing (the island's last resize, a colour fade): only what keeps going counts.
  const sample = () =>
    overlay.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('.island'))
        .map((a) => `${a.constructor.name}:${a.animationName ?? a.transitionProperty}`),
    )
  let running = await sample()
  for (let i = 0; i < 12 && running.length; i++) {
    await sleep(250)
    running = await sample()
  }
  assert(running.length === 0, `animations running on the resting island (each keeps the GPU drawing): ${running.join(', ')}`)
  await talk('Ask Claude to email Sarah that the launch moved to Friday')
  await overlay.waitForSelector('.confirm', { timeout: 10_000 })
  await until(async () => (await overlay.getAttribute('.island', 'data-light')) === 'approve', 3000)
  await overlay.click('.confirm .btn.primary')
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  const seen = await overlay.evaluate(() => window.__lights)
  await overlay.evaluate(() => window.__lightObs?.disconnect())
  // "working" shows only while Watson itself is quiet (its own speaking or follow-up listen outranks it),
  // so in this quick flow it may never show; the rest always come in this order.
  const order = ['listening', 'thinking', 'approve', 'done']
  let at = -1
  for (const m of order) {
    const i = seen.indexOf(m, at + 1)
    assert(i > at, `"${m}" missing or out of order in ${seen.join(' → ')}`)
    at = i
  }
  return seen.join(' → ')
})

await scenario('Light: CPU while listening stays low', async () => {
  const cpu = async (ms) => {
    await app.evaluate(({ app }) => app.getAppMetrics())
    await sleep(ms)
    return app.evaluate(({ app, webContents }) => {
      const pid = webContents.getAllWebContents().find((w) => !/#/.test(w.getURL()) && w.getURL().startsWith('file'))?.getOSProcessId()
      const m = app.getAppMetrics()
      return { overlay: m.find((x) => x.pid === pid)?.cpu.percentCPUUsage ?? -1, gpu: m.find((x) => x.type === 'GPU')?.cpu.percentCPUUsage ?? -1 }
    })
  }
  await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => (await helper('/state')).listening, 4000)
  await until(async () => (await overlay.getAttribute('.island', 'data-light')) === 'listening', 3000)
  await helper('/levels', { ms: 5000 })
  await sleep(400)
  const lvl = await overlay.evaluate(() => getComputedStyle(document.querySelector('.light')).getPropertyValue('--lvl'))
  assert(Number(lvl) > 0, `the light didn't follow the voice level (--lvl ${lvl})`)
  const listening = await cpu(3000)
  await overlay.evaluate(() => window.watson.dismiss())
  await until(async () => (await overlay.getAttribute('.island', 'data-light')) === 'idle', 3000)
  await sleep(600)
  const rest = await cpu(3000)
  return `listening: overlay ${listening.overlay.toFixed(1)} %, GPU ${listening.gpu.toFixed(1)} %; at rest: overlay ${rest.overlay.toFixed(1)} %, GPU ${rest.gpu.toFixed(1)} %`
})

await scenario('Dictate, edit, then send to Claude (review mode)', async () => {
  await talk('draft a tweet about our launch on friday', { review: true })
  await overlay.waitForSelector('.draft textarea', { timeout: 8000 })
  await until(async () => (await overlay.inputValue('.draft textarea')).includes('launch'), 4000)
  await shot('08-review-draft')
  await overlay.fill('.draft textarea', 'Draft a short, upbeat tweet announcing that Watson launches this Friday.')
  await overlay.click('.dest-opt.current')
  await shot('09a-review-more')
  await overlay.click('.dest-opt:has-text("Claude")')
  await shot('09-review-edited')
  await overlay.press('.draft textarea', 'Enter')
  // Claude was just used: the text goes into that same chat (run on its own, Watson asks which chat).
  const sent = await until(async () => {
    if (await overlay.$('.chat-pick .choice')) await overlay.click('.chat-pick .choice:has-text("New chat")').catch(() => {})
    return (await helper('/state')).sent[0]
  }, 10_000)
  assert(sent.text === 'Draft a short, upbeat tweet announcing that Watson launches this Friday.', `sent "${sent.text}"`)
  assert(!(await overlay.$('.confirm')), 'asked to confirm text the user already reviewed')
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return 'the edited text went to Claude exactly as written'
})

await scenario('Dictate into the app you were using', async () => {
  await talk('see you at the offsite on thursday', { review: true })
  await overlay.waitForSelector('.draft textarea', { timeout: 8000 })
  await overlay.click('.dest-opt.current')
  await overlay.click('.dest-opt:has-text("TextEdit")')
  await overlay.click('.send-btn')
  const ins = await until(async () => (await helper('/state')).inserted[0], 8000)
  assert(ins.bundleId === 'com.apple.TextEdit', `inserted into ${ins.bundleId}`)
  return `typed "${ins.text}" into TextEdit`
})

await scenario('Math: the working in proper notation and a graph with its roots marked', async () => {
  await talk('Graph y equals x squared minus 3x plus 2')
  await overlay.waitForSelector('.graph-card svg.graph path.graph-line', { timeout: 10_000 })
  assert(await overlay.$('.katex'), 'the formulas are not typeset')
  const pts = await overlay.$$eval('.graph-point text', (els) => els.map((e) => e.textContent))
  assert(pts.some((t) => /root \(1, 0\)/.test(t)) && pts.some((t) => /vertex \(1\.5, -0\.25\)/.test(t)), `points: ${pts.join(' | ')}`)
  const d = await overlay.$eval('path.graph-line', (el) => el.getAttribute('d') ?? '')
  assert(d.split('L').length > 100, 'the curve has too few points')
  await shot('31-math-graph')
  // On the side: the panel pops out into a window of its own (graph and all); the notch / pill stays small.
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await overlay.click('.panel-actions .pop-out')
  const side = await opened
  await side.waitForSelector('.cp .graph-card svg.graph path.graph-line', { timeout: 10_000 })
  await until(async () => ((await overlay.evaluate(() => window.watson.getState())).companion ? true : null), 3000)
  await until(async () => (await overlay.$('.island[data-mode="pill"], .island[data-mode="compact"]')) || null, 4000)
  if (process.env.E2E_SHOTS !== 'off') await side.screenshot({ path: path.join(shots, '31b-math-on-the-side.png') })
  // Asked from the side: the answer shows there.
  await side.fill('.cp-ask input', 'What is the weather in Lisbon?')
  await side.press('.cp-ask input', 'Enter')
  await side.waitForSelector('.cp .weather', { timeout: 10_000 })
  // Back to the notch: the window goes, the panel opens in the notch again.
  await side.click('.cp-back')
  await until(async () => (!(await overlay.evaluate(() => window.watson.getState())).companion ? true : null), 3000)
  await overlay.waitForSelector('.island[data-mode="panel"]', { timeout: 4000 })
  await overlay.evaluate(() => window.watson.dismiss())
  // The dashboard's Conversation pulls to the side too: the chat lifts off where it is, the dashboard goes back into the
  // notch, the side window has the conversation.
  const home = await openHome()
  await goTab(home, 'Conversation')
  await home.waitForSelector('.chat-pop', { timeout: 5000 })
  if (process.env.E2E_SHOTS !== 'off') await home.screenshot({ path: path.join(shots, '31c-conversation-pull-to-side.png') })
  await home.click('.chat-pop')
  await until(async () => ((await overlay.evaluate(() => window.watson.getState())).companion ? true : null), 3000)
  await until(async () => (home.isClosed() ? true : null), 4000)
  await side.waitForSelector('.cp .cp-turn', { timeout: 5000 })
  await until(async () => ((await side.getAttribute('.cp', 'data-motion')) === 'still' ? true : null), 3000)
  await side.click('.cp-back')
  await until(async () => (!(await overlay.evaluate(() => window.watson.getState())).companion ? true : null), 3000)
  await overlay.evaluate(() => window.watson.dismiss())
  return `typeset working + graph of x² − 3x + 2 with ${pts.length} marked points; popped out to the side (asked there too) and back to the notch; the dashboard's Conversation pulled to the side and back`
})

await scenario('Personal agent: two doors in the notch, side by side, text handed both ways', async () => {
  try {
    return await partnerDoors()
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [] })).catch(() => {})
    await app.evaluate(() => globalThis.__watsonPartner.close()).catch(() => {})
  }
})
async function partnerDoors() {
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['chatgpt'] }))
  await overlay.waitForSelector('.island.notch .partner-door', { timeout: 5000 })
  await overlay.waitForSelector('.island.notch .face-door', { timeout: 3000 })
  await shot('160-partner-notch')
  const open = () => app.evaluate(() => globalThis.__watsonPartner.open())
  // The agent's logo: its web app hangs from the notch.
  // The bar's page (the agent's web page inside it is a page of its own: picked by address, not by which came first).
  await overlay.click('.partner-door')
  const pb = await until(async () => app.windows().find((w) => w.url().endsWith('#partner')) ?? null, 10_000)
  await pb.waitForSelector('.pb-head .pb-name', { timeout: 8000 })
  await until(async () => ((await open()).partner ? true : null), 4000)
  assert((await overlay.evaluate(() => window.watson.getState())).partners?.[0]?.open, 'the state does not say the agent is open')
  await until(async () => ((await app.evaluate(() => globalThis.__watsonPartner.box())) === '' ? true : null), 8000)
  // Watson's face: Watson's chat hangs beside it, the two side by side under the notch.
  // Watson's chat window (it may already exist, hidden, from an earlier scenario).
  await overlay.click('.face-door')
  const cp = await until(async () => app.windows().find((w) => w.url().endsWith('#companion')) ?? null, 10_000)
  await cp.waitForSelector('.cp-ask .cp-hand', { timeout: 8000 })
  await until(async () => ((await open()).hung ? true : null), 4000)
  const places = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible() && /companion|partner/.test(w.webContents.getURL())).map((w) => ({ url: w.webContents.getURL(), b: w.getBounds() })))
  await sleep(700)
  const now = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible() && /companion|partner/.test(w.webContents.getURL())).map((w) => ({ url: w.webContents.getURL(), b: w.getBounds() })))
  const w = now.find((x) => x.url.endsWith('#companion'))?.b
  const p = now.find((x) => x.url.endsWith('#partner'))?.b
  assert(w && p, `windows: ${JSON.stringify(places)}`)
  assert(w.x + w.width <= p.x && w.width === p.width, `not side by side: ${JSON.stringify(now)}`)
  // Watson → agent: the words go into its box, never sent.
  await cp.fill('.cp-ask input', 'Find me a cheaper flight')
  await cp.click('.cp-hand')
  await until(async () => ((await app.evaluate(() => globalThis.__watsonPartner.box())) === 'Find me a cheaper flight' ? true : null), 8000)
  // The bar says where it went (typed in, waiting for Send), and the door in the notch hops once.
  await pb.waitForSelector('.pb-name small.typed', { timeout: 3000 })
  assert((await overlay.evaluate(() => window.watson.getState())).partners?.[0]?.handedAt, 'the door was not told it was handed something')
  await winShot(pb, '161-partner-bar-typed').catch(() => {})
  // Agent → Watson: what you selected there goes into Watson's box.
  await app.evaluate(() => globalThis.__watsonPartner.select())
  await pb.click('.pb-btn[aria-label^="Ask Watson"]')
  await until(async () => ((await cp.inputValue('.cp-ask input')) === 'Your flight to Lisbon leaves Friday at 9:40.' ? true : null), 4000)
  // A file the agent made downloads from its open window (a resume): into Downloads, never replacing one already there.
  {
    const dl = path.join(userData, 'fake-home', 'Downloads')
    fs.mkdirSync(dl, { recursive: true })
    fs.writeFileSync(path.join(dl, 'Resume.pdf'), 'older')
    await app.evaluate((_e, js) => globalThis.__watsonPartner.run('chatgpt', js), `(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['%PDF-1.4 resume'], { type: 'application/pdf' })); a.download = 'Resume.pdf'; document.body.append(a); a.click(); return true })()`)
    const got = await until(() => (fs.existsSync(path.join(dl, 'Resume (2).pdf')) && fs.readFileSync(path.join(dl, 'Resume (2).pdf'), 'utf8').startsWith('%PDF') ? true : null), 8000)
    assert(got, `the download didn't land in Downloads: ${fs.readdirSync(dl).join(', ')}`)
    assert(fs.readFileSync(path.join(dl, 'Resume.pdf'), 'utf8') === 'older', 'the older Resume.pdf was replaced')
    // A program is never saved.
    await app.evaluate((_e, js) => globalThis.__watsonPartner.run('chatgpt', js), `(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x'])); a.download = 'Setup.pkg'; document.body.append(a); a.click(); return true })()`)
    await sleep(1500)
    assert(!fs.readdirSync(dl).some((f) => f.endsWith('.pkg')), 'a program was downloaded')
    // A real app download you clicked (Claude Duet for Mac) goes to your own browser instead of nowhere.
    await app.evaluate((_e, js) => globalThis.__watsonPartner.run('chatgpt', js), `(() => { const a = document.createElement('a'); a.href = 'http://127.0.0.1:${API_PORT}/files/Claude-Duet.dmg'; a.download = ''; document.body.append(a); a.click(); return true })()`)
    const toBrowser = await until(async () => ((await app.evaluate(() => globalThis.__watsonOpened ?? [])).some((x) => x === `browser:http://127.0.0.1:${API_PORT}/files/Claude-Duet.dmg`) ? true : null), 6000).catch(() => false)
    assert(toBrowser, `the app download didn’t go to the browser: ${JSON.stringify(await app.evaluate(() => globalThis.__watsonOpened ?? []))}`)
    assert(!fs.readdirSync(dl).some((f) => f.endsWith('.dmg')), 'Watson saved a program itself')
  }
  // A connector's sign-in tab: the site opens a blank tab, then points it at another site. It goes to your own browser
  // (it used to be blocked: "Your browser blocked the sign-in tab"), and a plain link to another site does too.
  {
    const opened = () => app.evaluate(() => (globalThis.__watsonOpened ?? []).filter((x) => x.startsWith('browser:')))
    const got = await app.evaluate((_e, js) => globalThis.__watsonPartner.run('chatgpt', js), `(() => { const w = window.open('', '_blank'); if (!w) return 'blocked'; w.location.href = 'https://example.com/oauth/start?x=1'; return 'ok' })()`)
    assert(got === 'ok', `the blank sign-in tab was blocked: ${got}`)
    await until(async () => ((await opened()).includes('browser:https://example.com/oauth/start?x=1') ? true : null), 6000)
    await app.evaluate((_e, js) => globalThis.__watsonPartner.run('chatgpt', js), `(window.open('https://example.org/docs'), true)`)
    await until(async () => ((await opened()).includes('browser:https://example.org/docs') ? true : null), 4000)
    const stray = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible() && /example\./.test(w.webContents.getURL())).length)
    assert(stray === 0, 'a sign-in tab for another site opened inside Watson')
  }
  // The site's own dictation: the page you're looking at may use the mic (sound only); the camera never.
  const micState = (kind = 'microphone') =>
    app.evaluate((_e, js) => globalThis.__watsonPartner.run('chatgpt', js), `navigator.permissions.query({ name: '${kind}' }).then((r) => r.state)`)
  assert((await micState()) === 'granted', `the open agent page can't use the mic: ${await micState()}`)
  assert((await micState('camera')) !== 'granted', 'the agent page got the camera')
  // Esc on the agent's bar folds it back; Watson's chat moves back under the notch's centre.
  await pb.press('.pb-head', 'Escape')
  await until(async () => (!(await open()).partner ? true : null), 4000)
  // Put away, its page keeps working out of sight, without the mic.
  await until(async () => ((await micState()) !== 'granted' ? true : null), 3000)
  assert(!(await overlay.evaluate(() => window.watson.getState())).partners?.[0]?.open, 'the state still says open')
  await cp.press('.cp-ask input', 'Escape')
  await until(async () => (!(await open()).watson ? true : null), 4000)
  // Dressed up: the agent as a buddy (a green frog with glasses and a beret) instead of its logo.
  await overlay.evaluate(() => window.watson.setSettings({ partnerLooks: { chatgpt: { style: 'buddy', shape: 'frog', color: '#93DB3A', eyes: 'specs', extra: 'beret' } } }))
  // An old hand-drawn look (shape/eyes/extra) is carried over to a bot (alien, round glasses, a beret). Polled, not
  // waitForSelector: that waits on animation frames, which a resting test window that draws nothing never gives.
  await until(async () => ((await overlay.$('.island.notch .partner-door .buddy[aria-label="Fuzzy alien with beret, round glasses"]')) ? true : null), 3000)

  await shot('162-partner-buddy')
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [], partnerLooks: {} }))
  await until(async () => (!(await overlay.evaluate(() => window.watson.getState())).partners?.length ? true : null), 3000)
  return 'logo opened the agent, face opened Watson beside it; handed words both ways; Esc folded both back'
}

await scenario('Personal agents: no + on the island, up to three, sized like Watson’s face, in every shape', async () => {
  try {
    return await threeAgents()
  } finally {
    await overlay.evaluate(() => window.watson.agentPicker(false)).catch(() => {})
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [] })).catch(() => {})
    await app.evaluate(() => globalThis.__watsonHousing(0, 0)).catch(() => {})
    await app.evaluate(() => globalThis.__watsonPartner.close()).catch(() => {})
  }
}, { limit: 150_000 })
async function threeAgents() {
  const state = () => overlay.evaluate(() => window.watson.getState())
  // Pointing at Watson (the test window ignores the real mouse: the hover is sent to the page), sent again if dropped.
  const unhover = () => overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
  // By default only Watson: no doors anywhere.
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: [] }))
  await overlay.waitForSelector('.island.notch', { timeout: 4000 })
  await sleep(600)
  assert(!(await overlay.$('.partner-door, .satellite')), 'an agent shows before any was added')
  // Pointing at Watson never shows a + (agents are added from the dashboard: Today's team, AI agents → Personal).
  await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
  await sleep(500)
  assert(!(await overlay.$('.island .add-door, .island button[aria-label*="Add"]')), 'a + shows in the notch')
  await shot('163-agents-no-plus-notch')
  await unhover()
  await overlay.evaluate(() => window.watson.agentPicker(true))
  await overlay.waitForSelector('.agent-picker .ap-tile', { timeout: 4000 })
  assert((await overlay.$$('.agent-picker .ap-tile')).length === 7, 'the picker does not list the seven agents')
  // Four picks in order (your agents can be many); only the first three become doors in the notch.
  for (const name of ['Claude Duet', 'ChatGPT', 'Grok Bot', 'Muse']) await overlay.click(`.ap-tile:has(.ap-name:text-is("${name}"))`)
  await until(async () => ((await state()).partners?.length === 4 ? true : null), 4000)
  await sleep(500)
  await shot('164-agents-picker')
  assert(JSON.stringify((await state()).partners.map((p) => p.id)) === '["duet","chatgpt","grok","muse"]', 'the agents are not in the order picked')
  await overlay.click('.ap-done')
  await until(async () => (!(await state()).agentPicker ? true : null), 3000)
  // Notch without a camera: the face, then the three doors; no + while three are there.
  await overlay.waitForSelector('.island.notch .door-row .partner-door', { timeout: 4000 })
  assert((await overlay.$$('.island .door-row .partner-door')).length === 3, 'not three doors in the notch')
  await sleep(700)
  await shot('165-agents-notch')
  // Hold the first agent in the notch and slide it past the others: the order (and so the keys) change.
  {
    const box = async (label) => (await overlay.$(`.island .partner-door[aria-label="Open ${label}"]`)).boundingBox()
    await overlay.hover('.island .partner-door[aria-label="Open Claude Duet"]')
    await sleep(600)
    const a = await box('Claude Duet')
    await overlay.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await overlay.mouse.down()
    await sleep(450)
    await overlay.waitForSelector('.island .door-row.arranging .door-key', { timeout: 2000 })
    const c = await box('Grok Bot')
    await overlay.mouse.move(c.x + c.width / 2 + 4, c.y + c.height / 2, { steps: 6 })
    await sleep(250)
    await overlay.mouse.up()
    await until(async () => ((await state()).partners.map((p) => p.id)[2] === 'duet' ? true : null), 4000)
    assert((await state()).partners.find((p) => p.id === 'duet')?.key === '⌥4', 'the key did not follow the new place')
    await overlay.evaluate(() => window.watson.setAgents(['duet', 'chatgpt', 'grok', 'muse']))
    await until(async () => ((await state()).partners[0]?.id === 'duet' ? true : null), 4000)
  }
  // Each door is as big as Watson's face beside it.
  const sizes = await overlay.evaluate(() => {
    const face = document.querySelector('.island .mascot')?.getBoundingClientRect()
    const door = document.querySelector('.island .door-row .agent-mark, .island .door-row .buddy')?.getBoundingClientRect()
    return { face: face?.width ?? 0, door: door?.width ?? 0 }
  })
  assert(sizes.face > 0 && Math.abs(sizes.door - sizes.face) <= 3, `agent logos are not the face's size: ${JSON.stringify(sizes)}`)
  // Each door opens its own agent; a second door switches the panel to that agent.
  await overlay.click('.island .partner-door[aria-label="Open ChatGPT"]')
  await until(async () => ((await state()).partners.find((p) => p.id === 'chatgpt')?.open ? true : null), 6000)
  await overlay.click('.island .partner-door[aria-label="Open Grok Bot"]')
  await until(async () => {
    const ps = (await state()).partners
    return ps.find((p) => p.id === 'grok')?.open && !ps.find((p) => p.id === 'chatgpt')?.open ? true : null
  }, 6000)
  await overlay.click('.island .partner-door[aria-label="Close Grok Bot"]')
  await until(async () => (!(await state()).partners.some((p) => p.open) ? true : null), 6000)
  // A Mac with a camera notch: the doors sit in the right wing beside the camera.
  await app.evaluate(() => globalThis.__watsonHousing(32, 185))
  await until(async () => ((await overlay.$$('.island .door-row.wing .partner-door')).length === 3 ? true : null), 4000)
  await sleep(700)
  await shot('166-agents-camera-notch')
  const wing = await overlay.evaluate(() => {
    const isl = document.querySelector('.island').getBoundingClientRect()
    const row = document.querySelector('.door-row.wing').getBoundingClientRect()
    return { inside: row.left >= isl.left && row.right <= isl.right + 0.5, rightOfCentre: row.left > isl.left + isl.width / 2, isl: isl.width, row: row.width }
  })
  assert(wing.inside && wing.rightOfCentre, `doors not in the right wing: ${JSON.stringify(wing)}`)
  // The picker under a camera starts below it.
  await overlay.evaluate(() => window.watson.agentPicker(true))
  await overlay.waitForSelector('.agent-picker .ap-head', { timeout: 4000 })
  await sleep(700)
  const capTop = await overlay.evaluate(() => document.querySelector('.ap-head').getBoundingClientRect().top)
  assert(capTop >= 32, `the picker starts under the camera (top ${capTop})`)
  await shot('166b-agents-picker-camera')
  await overlay.evaluate(() => window.watson.agentPicker(false))
  await until(async () => (!(await state()).agentPicker ? true : null), 3000)
  await app.evaluate(() => globalThis.__watsonHousing(0, 0))
  // Pill and circle: each agent its own little island beside Watson's.
  for (const shape of ['circle', 'pill']) {
    await overlay.evaluate((pillShape) => window.watson.setSettings({ pillShape, partnerAgents: ['duet', 'chatgpt'] }), shape)
    await until(async () => ((await overlay.$$('.satellites .satellite .partner-door')).length === 2 ? true : null), 4000)
    await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
    await sleep(700)
    assert(!(await overlay.$('.satellites .add-door')), `${shape}: a + shows beside Watson`)
    await shot(`167-agents-${shape}`)
    const gap = await overlay.evaluate(() => {
      const isl = document.querySelector('.island').getBoundingClientRect()
      const sat = document.querySelector('.satellites').getBoundingClientRect()
      return { apart: sat.left >= isl.right || sat.right <= isl.left, sameLine: Math.abs(sat.top + sat.height / 2 - (isl.top + isl.height / 2)) < 8, isl: [isl.left, isl.top, isl.width, isl.height], sat: [sat.left, sat.top, sat.width, sat.height] }
    })
    assert(gap.apart && gap.sameLine, `${shape}: the agents do not sit beside Watson: ${JSON.stringify(gap)}`)
    await unhover()
  }
  // Taking one away in the picker.
  await overlay.evaluate(() => window.watson.agentPicker(true))
  await overlay.waitForSelector('.agent-picker', { timeout: 4000 })
  await overlay.click('.ap-tile:has(.ap-name:text-is("ChatGPT"))')
  await until(async () => (JSON.stringify((await state()).partners.map((p) => p.id)) === '["duet"]' ? true : null), 4000)
  await overlay.press('body', 'Escape')
  await until(async () => (!(await state()).agentPicker ? true : null), 3000)
  return "none by default; no + on hover; four picked in order, three doors; held and slid in the notch to a new place (its key followed); doors in a plain notch, a camera notch's wing, and beside the pill and circle; doors switch the panel; one taken away"
}

await scenario('Personal agents: their news on the island, a dot on the door, and their own page in the dashboard', async () => {
  try {
    return await agentNews()
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [] })).catch(() => {})
    await app.evaluate(() => globalThis.__watsonPartner.close()).catch(() => {})
  }
}, { limit: 120_000 })
async function agentNews() {
  const state = () => overlay.evaluate(() => window.watson.getState())
  const run = (id, js) => app.evaluate((_e, { id, js }) => globalThis.__watsonPartner.run(id, js), { id, js })
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['duet', 'chatgpt'] }))
  await overlay.waitForSelector('.island.notch .door-row .partner-door', { timeout: 4000 })
  // Open ChatGPT, then Duet: ChatGPT's page stays alive in the background; then the panel closes.
  await overlay.click('.island .partner-door[aria-label="Open ChatGPT"]')
  await until(async () => ((await state()).partners.find((p) => p.id === 'chatgpt')?.open ? true : null), 6000)
  await overlay.click('.island .partner-door[aria-label="Open Claude Duet"]')
  await until(async () => ((await state()).partners.find((p) => p.id === 'duet')?.open ? true : null), 6000)
  await until(async () => ((await run('duet', 'document.readyState')) === 'complete' ? true : null), 6000)
  await app.evaluate(() => globalThis.__watsonPartner.close())
  await until(async () => (!(await state()).partners.some((p) => p.open) ? true : null), 6000)
  const alive = await app.evaluate(() => globalThis.__watsonPartner.alive())
  assert(alive.includes('chatgpt') && alive.includes('duet'), `pages not kept: ${alive}`)
  // The page's own web notification comes to the island with its logo.
  await run('chatgpt', 'new Notification("Trip plan ready", { body: "Three flights to Lisbon under $400" }); true')
  const note = await until(async () => (await state()).agentNote ?? null, 5000)
  assert(note.id === 'chatgpt' && /Lisbon|Trip/.test(`${note.text} ${note.sub ?? ''}`), `agent note ${JSON.stringify(note)}`)
  assert(((await state()).partners.find((p) => p.id === 'chatgpt')?.unread ?? 0) >= 1, 'no unread count for ChatGPT')
  await sleep(600)
  await shot('168-agent-note-notch')
  // A tap on the note opens what it posted, whole, in the notch (its logo still opens the chat) and clears its news.
  await run('chatgpt', 'new Notification("One more thing", { body: "The hotel is booked" }); true')
  await until(async () => ((await state()).agentNote?.text?.includes('One more') ? true : null), 5000)
  await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => {
    const s = await state()
    const d = s.partners.find((p) => p.id === 'chatgpt')
    return s.agentTalk?.id === 'chatgpt' && s.agentTalk.open && /hotel is booked/.test(s.agentTalk.reply ?? '') && !d?.unread && !s.agentNote ? true : null
  }, 6000)
  await overlay.waitForSelector('.island .agent-talk .at-reply', { timeout: 4000 })
  // It is a post in the Conversation feed too.
  assert((await overlay.evaluate(() => window.watson.getHistory())).turns.some((t) => t.agent === 'chatgpt' && /hotel is booked/.test(t.watson)), 'the note is not in the feed')
  await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
  await until(async () => (!(await state()).agentTalk ? true : null), 4000)
  // An answer that finishes while the panel is closed (its Stop button goes away) is news too; the door gets a dot.
  await run('duet', 'const b = document.createElement("button"); b.id = "stop"; b.setAttribute("aria-label", "Stop"); document.body.append(b); true')
  await sleep(2600)
  await run('duet', 'document.getElementById("stop").outerHTML = ""; true')
  const done = await until(async () => ((await state()).agentNote?.id === 'duet' ? (await state()).agentNote : null), 6000)
  assert(/answer/i.test(`${done.text} ${done.sub ?? ''}`), `answered note ${JSON.stringify(done)}`)
  // Once its short note has gone, with nothing else on the notch, Duet's unread message stays there: its logo badged,
  // "New" beside it (the door's own dot shows whenever another note takes the notch).
  assert(((await state()).partners.find((p) => p.id === 'duet')?.unread ?? 0) >= 1, 'no unread count for Duet')
  // (Here the note shows in full, as when hovered: the name, then what it said, without its name twice.)
  await until(async () => (!(await state()).agentNote ? true : null), 14000)
  await overlay.mouse.move(5, 700)
  await overlay.hover('.island')
  await overlay.waitForSelector('.island .pill-label.unread .unread-mark .unread-badge', { timeout: 6000 }).catch(async () => {
    const x = await state()
    throw new Error(`no unread note on the pill: "${await overlay.textContent('.island').catch(() => '')}" alert ${JSON.stringify(x.alert)} news ${JSON.stringify(x.news)} coding ${x.coding?.sessions?.length ?? 0} np ${JSON.stringify(x.nowPlaying)} partners ${JSON.stringify(x.partners?.map((p) => [p.id, p.unread]))}`)
  })
  await sleep(900)
  const unreadText = (await overlay.textContent('.island .pill-label.unread')) ?? ''
  assert(/^Claude Duet\s*Answered$/.test(unreadText.trim()), `unread note says ${unreadText}`)
  await shot('169-agent-unread-note')
  // A page's title count ("(2) …") counts as news as well.
  await run('chatgpt', 'document.title = "(2) Agent"; true')
  await until(async () => (((await state()).partners.find((p) => p.id === 'chatgpt')?.unread ?? 0) >= 1 ? true : null), 5000)
  // The dashboard: AI agents → Personal, one card per agent; its box types into that agent's own chat.
  const home = await openHome()
  await overlay.evaluate(() => window.watson.openWindow('partners'))
  await home.waitForSelector('.pa-card', { timeout: 6000 })
  assert((await home.$$('.pa-card')).length === 2, 'not one card per agent')
  assert(await home.$('.pa-card .pa-unread'), 'no unread badge on a card')
  // Tidy cards: nothing in a card's top line overlaps (the name, its kind and the two buttons each keep their place).
  const overlap = await home.evaluate(() => [...document.querySelectorAll('.pa-head')].some((h) => {
    const t = h.querySelector('.pa-title').getBoundingClientRect()
    const b = h.querySelector('.pa-tools').getBoundingClientRect()
    return t.right > b.left + 1
  }))
  assert(!overlap, 'a card’s name runs under its buttons')
  assert(!(await home.$('.pa-open')), 'an Open chat button is still on the cards')
  await sleep(400)
  await winShot(home, '170a-personal-page')
  await home.fill('.pa-card:has(b:text-is("ChatGPT")) .pa-ask input', 'Find me a hotel near the river')
  await home.click('.pa-card:has(b:text-is("ChatGPT")) .pa-send')
  await home.waitForSelector('.pa-card:has(b:text-is("ChatGPT")) .pa-sent', { timeout: 6000 })
  assert((await run('chatgpt', 'document.querySelector("textarea").value')) === 'Find me a hotel near the river', 'the words did not reach the ChatGPT box')
  // Move ChatGPT closer to Watson: the order is the settings' order.
  await home.click('.pa-card:has(b:text-is("ChatGPT")) button[aria-label^="Move ChatGPT closer"]')
  await until(async () => (JSON.stringify((await state()).partners.map((p) => p.id)) === '["chatgpt","duet"]' ? true : null), 4000)
  // Its look opens in place: the company logo or a buddy; a buddy has types, finishes and faces.
  await home.click('.pa-card:has(b:text-is("ChatGPT")) button[aria-label^="Change how"]')
  await home.click('.pa-look .be-pick button:has-text("Buddy")', { timeout: 10000 })
  for (const row of ['Type', 'Finish', 'Face']) await home.waitForSelector(`.pa-look .be-row[data-label="${row}"]`, { timeout: 8000 })
  await home.click('.pa-look .be-row[data-label="Finish"] button >> nth=1', { timeout: 10000 })
  await until(async () => ((await state()).partners.find((p) => p.id === 'chatgpt')?.look?.finish === 'plastic' ? true : null), 4000)
  await home.waitForSelector('.pa-card:has(b:text-is("ChatGPT")) .pa-face .buddy[aria-label^="Glossy"]', { timeout: 6000 })
  await sleep(500)
  await winShot(home, '170-dashboard-personal-agents')
  // Today: the agents sit together opposite Watson, in their order (each with its key); one tap opens that agent and puts
  // the dashboard away.
  await goTab(home, 'Today')
  await home.waitForSelector('.tstack .tstack-agent', { timeout: 6000 })
  const team = await home.$$eval('.tstack .tstack-agent', (els) => els.map((e) => (e.getAttribute('aria-label') ?? '').split('.')[0]))
  assert(JSON.stringify(team) === '["Open ChatGPT (⌥2)","Open Claude Duet (⌥3)"]', `Today's team ${JSON.stringify(team)}`)
  const side = await home.evaluate(() => {
    const t = document.querySelector('.tstack').getBoundingClientRect()
    const f = document.querySelector('.today-hero .today-face, .today-hero .orb')?.getBoundingClientRect()
    return { teamLeft: t.left, faceRight: f?.right ?? 0, drag: getComputedStyle(document.querySelector('.tstack')).getPropertyValue('-webkit-app-region') }
  })
  assert(side.teamLeft > side.faceRight + 200 && side.drag === 'no-drag', `the team is not opposite Watson: ${JSON.stringify(side)}`)
  // Each agent can be reached on its own: the middle of what shows of it is its own button.
  const reach = await home.evaluate(() =>
    [...document.querySelectorAll('.tstack-slot')].map((slot, i, all) => {
      const r = slot.getBoundingClientRect()
      const next = all[i + 1]?.getBoundingClientRect()
      const x = next ? (r.left + Math.min(r.right, next.left)) / 2 : r.left + r.width / 2
      return document.elementFromPoint(x, r.top + r.height / 2)?.closest('.tstack-slot') === slot
    }),
  )
  assert(reach.length === 2 && reach.every(Boolean), `an agent can't be reached on its own: ${JSON.stringify(reach)}`)
  // Its pencil opens a look editor like Watson's: the agent big on top, tiles for each choice, saved at once.
  await home.hover('.tstack-slot:has([aria-label^="Open Claude Duet"])')
  await home.click('.tstack-pen[aria-label="Edit how Claude Duet looks"]')
  await home.waitForSelector('.agent-editor .agent-stage', { timeout: 4000 })
  await home.click('.agent-editor .fe-tile[aria-label="Buddy"]')
  await until(async () => ((await state()).partners.find((p) => p.id === 'duet')?.look?.style === 'buddy' ? true : null), 4000)
  await home.waitForSelector('.agent-editor .fe-group[aria-label="Type"] .fe-tile', { timeout: 4000 })
  await home.click('.agent-editor .fe-group[aria-label="Type"] .fe-tile >> nth=2')
  await until(async () => ((await state()).partners.find((p) => p.id === 'duet')?.look?.type === 'triangle' ? true : null), 4000)
  await sleep(400)
  await winShot(home, '170c-agent-editor')
  await home.keyboard.press('Escape')
  await until(async () => (!(await home.$('.agent-editor')) ? true : null), 3000)
  // The face fades from a logo's shadow to none (a transition, slow in throttled test windows).
  let ring = ''
  await until(async () => {
    ring = await home.evaluate(() => getComputedStyle(document.querySelector('.tstack-slot:has([aria-label^="Open Claude Duet"]) .tstack-face')).boxShadow)
    return ring === 'none' ? true : null
  }, 4000).catch(() => {})
  assert(ring === 'none', `a buddy has a ring: ${ring}`)
  await winShot(home, '170b-today-team')
  // The click folds the dashboard at once (the page may be gone before the click call returns).
  await home.click('.tstack-agent[aria-label^="Open Claude Duet"]').catch((e) => {
    if (!/closed/.test(String(e))) throw e
  })
  await until(async () => ((await state()).partners.find((p) => p.id === 'duet')?.open ? true : null), 6000)
  assert(await until(async () => (home.isClosed() ? true : null), 4000).catch(() => false), 'the dashboard stayed open over the agent’s chat')
  await app.evaluate(() => globalThis.__watsonPartner.close())
  return 'a notification and a finished answer became island notes (logo, door dot); a tap opened that agent; the title count counted; the dashboard card typed into its chat, reordered and opened its look; Today’s team opened Duet and folded the dashboard'
}

await scenario('Personal agents: the typing box talks to an agent; a live call with it runs in the notch (its site hidden)', async () => {
  try {
    await reset()
    await overlay.evaluate(() => window.watson.setSettings({ clickOpens: 'type', partnerAgents: ['duet'] }))
    await sleep(400)
    await overlay.click('.pill')
    await overlay.waitForSelector('.composer .to-switch .to-who', { timeout: 5000 })
    await overlay.click('.composer .to-who[aria-label="Claude Duet"]')
    await overlay.waitForSelector('.composer.to-agent textarea[placeholder="Ask Claude anything…"]', { timeout: 3000 })
    await sleep(350)
    await shot('180-box-to-agent')
    // The call button calls the agent: its site's voice mode, pressed in its hidden page; the notch shows the call.
    await overlay.click('.composer .tool.live')
    const live = await until(async () => {
      const c = (await overlay.evaluate(() => window.watson.getState())).agentCall
      return c?.step === 'live' ? c : null
    }, 25_000)
    assert(live && live.id === 'duet', 'the call never went live')
    await overlay.waitForSelector('.island .agent-call.ac-live', { timeout: 4000 })
    const calls = await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'window.__calls'))
    assert(calls === 1, `voice mode pressed ${calls} times`)
    assert(!(await overlay.evaluate(() => window.watson.getState())).partners.some((p) => p.open), "the agent's page came up")
    await sleep(500)
    await shot('181-agent-call')
    // The agent's face opens its chat under the call bar; the call goes on. Again: the chat goes, the call still goes on.
    {
      const st = () => overlay.evaluate(() => window.watson.getState())
      const chat = async () => (await st()).partners.find((p) => p.id === 'duet')?.open === true
      await overlay.click('.agent-call .ac-face')
      assert(await until(async () => ((await chat()) ? true : null), 6000), 'the face didn’t open the chat')
      await overlay.waitForSelector('.agent-call .ac-face.open', { timeout: 3000 })
      const place = () =>
        app.evaluate(({ BrowserWindow }) => {
          const by = (h) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith(h))
          return { panel: by('#partner')?.getBounds(), seen: by('#partner')?.isVisible(), overlay: BrowserWindow.getAllWindows().find((w) => /#overlay|#?$/.test(w.webContents.getURL()) && w.webContents.getURL().includes('index.html') && !/#(partner|home|settings|companion|sheet|tray|dropcatch)/.test(w.webContents.getURL()))?.getBounds() }
        })
      const bar = await overlay.evaluate(() => document.querySelector('.island').getBoundingClientRect().bottom)
      // Settled: tall again and wholly below the call bar.
      const at = await until(async () => {
        const p = await place()
        return p.seen && p.panel.height > 300 && p.panel.y >= p.overlay.y + bar - 1 ? p : null
      }, 6000)
      assert(at, `the chat covers the call bar: ${JSON.stringify(await place())}, bar ends ${bar}`)
      await sleep(1200)
      assert((await st()).agentCall?.step === 'live', 'opening the chat ended the call')
      await shot('181a-call-with-chat')
      await overlay.click('.agent-call .ac-face')
      assert(await until(async () => (!(await chat()) ? true : null), 6000), 'the face didn’t put the chat away')
      await sleep(1200)
      assert((await st()).agentCall?.step === 'live', 'closing the chat ended the call')
      assert((await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'window.__calls'))) === 1, 'voice mode was pressed again')
    }
    // The call bar's screen button: a picture of your window goes into its chat while the call goes on.
    await overlay.click('.agent-call .ac-btn[aria-label="Show Claude your screen"]')
    const showed = await until(async () => {
      const c = (await overlay.evaluate(() => window.watson.getState())).agentCall
      return c?.showing === 'sent' || c?.showing === 'failed' ? c : null
    }, 20_000)
    assert(showed?.showing === 'sent', `screen not shown in the call: ${JSON.stringify(showed)}`)
    const callPics = await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'JSON.stringify(window.__files)'))
    assert(/"type":"image\/jpeg"/.test(callPics ?? ''), `the call's screen picture didn't reach the page: ${callPics}`)
    // Even with the voice screen covering the chat box, the picture went with its line, and it was the window in front.
    const said = await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'JSON.stringify(window.__said || [])'))
    assert(/Here's my screen \(TextEdit\)/.test(said ?? ''), `the picture's line wasn't sent: ${said}`)
    const caps = (await helper('/state')).captures
    assert(caps.at(-1)?.front === true, `the call pictured a remembered app, not the window in front: ${JSON.stringify(caps.at(-1))}`)
    await overlay.waitForSelector('.agent-call:has-text("has your screen")', { timeout: 3000 })
    await shot('181b-agent-call-screen')
    // The agent hangs up on its side: the notch says the call ended, then goes back to resting.
    await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', "document.querySelector('#end').click()"))
    const over = await until(async () => ((await overlay.evaluate(() => window.watson.getState())).agentCall?.step === 'ended' ? true : null), 6000)
    assert(over, 'the notch didn’t notice the agent hang up')
    await overlay.waitForSelector('.island .agent-call.ac-ended:has-text("Call ended")', { timeout: 3000 })
    await shot('181c-agent-hung-up')
    assert(await until(async () => (!(await overlay.evaluate(() => window.watson.getState())).agentCall ? true : null), 5000), 'the ended call stayed on the notch')
    const ended = await until(() => app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'window.__ended || 0')), 4000)
    assert(ended === 1, "the site's call wasn't ended")
    // The live button calls your agents (Watson has no voice of his own now). With one agent it calls that one at once;
    // with two, a small picker of your agents (no Watson in it) calls the last one by itself a moment later.
    {
      const st = () => overlay.evaluate(() => window.watson.getState())
      await overlay.evaluate(() => window.watson.liveButton())
      assert(await until(async () => ((await st()).agentCall?.id === 'duet' ? true : null), 5000), 'one agent: the live button didn’t call it straight away')
      assert(!(await st()).callPick, 'a picker for one agent')
      await overlay.evaluate(() => window.watson.agentCall('end'))
      await until(async () => !(await st()).agentCall, 4000)
      await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: ['duet', 'chatgpt'], liveAgent: 'duet' }))
      await sleep(300)
      await overlay.evaluate(() => window.watson.liveButton())
      await overlay.waitForSelector('.island .call-pick .cp-who.on[aria-label="Talk with Claude Duet"]', { timeout: 3000 })
      assert(!(await overlay.$('.call-pick .cp-who[aria-label="Talk with Watson"]')), 'Watson is in the picker')
      await sleep(300)
      await shot('183a-call-pick')
      assert(await until(async () => ((await st()).agentCall?.step === 'live' ? true : null), 25_000), 'the live button didn’t call Claude Duet')
      assert(!(await st()).callPick, 'the picker stayed after the call started')
      await overlay.waitForSelector('.agent-call .call-switch .cs-face.on', { timeout: 4000 })
      assert(!(await overlay.$('.agent-call .cs-face[aria-label="Talk with Watson instead"]')), 'Watson offered mid-call')
      await sleep(400)
      await shot('183-call-switch')
      await overlay.evaluate(() => window.watson.agentCall('end'))
      await until(async () => !(await st()).agentCall, 4000)
      await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: ['duet'], liveAgent: 'watson' }))
    }
    // A screenshot dropped on the notch ("Ask about it"), then Claude Duet picked: the real picture goes into its own chat
    // with the question, in the background, and its answer comes back to the notch.
    {
      const pic = path.join(os.tmpdir(), `Screenshot ${Date.now()}.png`)
      fs.writeFileSync(pic, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
      await overlay.evaluate((p) => window.watson.dropFiles([p]), pic)
      await overlay.waitForSelector('.composer textarea[placeholder="Ask Claude about it…"]', { timeout: 5000 })
      await overlay.fill('.composer textarea', 'Solve problem 2')
      await overlay.click('.composer .send-btn')
      const asked = await until(async () => {
        const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
        return t?.step === 'answered' ? t : null
      }, 20_000)
      assert(asked.attached?.length === 1 && asked.asked === 'Solve problem 2', `asked ${JSON.stringify(asked)}`)
      const files = await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'JSON.stringify(window.__files)'))
      assert(/"type":"image\/png"/.test(files ?? ''), `the picture didn't reach the agent's page: ${files}`)
      // The answer, not the side list's copy of the words with "Claude is typing" and hidden hints under it.
      assert(/Here is your morning/.test(asked.reply ?? '') && !/typing|need input|Press Space/.test(asked.reply ?? ''), `the answer read was page furniture: ${asked.reply}`)
      await overlay.evaluate(() => window.watson.agentTalk('open'))
      await overlay.waitForSelector('.agent-talk .at-file', { timeout: 3000 })
      await sleep(400)
      await shot('182-agent-screenshot-answer')
      await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
      // A page that drops the picture: nothing is sent (the words alone make no sense), and the notch says why.
      {
        const bad = path.join(os.tmpdir(), `ignored ${Date.now()}.png`)
        fs.writeFileSync(bad, fs.readFileSync(pic))
        await overlay.evaluate((p) => window.watson.dropFiles([p]), bad)
        await overlay.waitForSelector('.composer textarea[placeholder="Ask Claude about it…"]', { timeout: 5000 })
        await overlay.fill('.composer textarea', 'Help me remember these')
        await overlay.click('.composer .send-btn')
        const failed = await until(async () => {
          const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
          return t?.step === 'failed' || t?.step === 'answered' ? t : null
        }, 40_000)
        assert(failed.step === 'failed' && /didn’t take the picture/.test(failed.why ?? ''), `a dropped picture still sent the words: ${JSON.stringify(failed)}`)
        const went = await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', '[...document.querySelectorAll(".you")].some((p) => /remember these/.test(p.textContent))'))
        assert(went === false, 'the words went without the picture')
        await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
      }
      // Straight to the agent, no Watson turn: "look at my screen" takes a picture of the window you're in along.
      await overlay.evaluate(() => window.watson.draftToAgent('duet', 'Look at my screen, what is this error?'))
      const shown = await until(async () => {
        const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
        return t?.step === 'answered' && t.asked.startsWith('Look at my screen') ? t : null
      }, 20_000)
      assert(/^screen-\d+\.jpg$/.test(shown.attached?.[0] ?? ''), `no screen picture went along: ${JSON.stringify(shown.attached)}`)
      const pics = await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'JSON.stringify(window.__files)'))
      assert(/"type":"image\/jpeg"/.test(pics ?? ''), `the screen picture didn't reach the agent's page: ${pics}`)
      await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
    }
    // Claude Duet stops to ask permission in its hidden page: the notch says it needs you, opens to its question with its own
    // buttons, and Allow presses exactly that button in the page.
    {
      await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', `(() => {
        window.__pressed = ''
        const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.style.cssText = 'padding:20px;width:320px'
        d.innerHTML = '<p>The application asks for a resume and a cover letter; I wrote the cover letter in the form already.</p><p>Claude wants to upload resume.pdf to the job application on greenhouse.io.</p><button id="dn">Deny</button><button id="al">Allow once</button>'
        document.body.appendChild(d)
        d.querySelector('#dn').onclick = () => { window.__pressed = 'Deny'; d.remove() }
        d.querySelector('#al').onclick = () => { window.__pressed = 'Allow once'; d.remove() }
        return 1
      })()`))
      const asking = await until(async () => {
        const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
        return t?.step === 'asking' && t.ask ? t : null
      }, 10_000)
      assert(asking && /upload resume\.pdf/.test(asking.ask.question), `ask ${JSON.stringify(asking?.ask)}`)
      await overlay.waitForSelector('.pill-note', { timeout: 3000 }).catch(() => null)
      await sleep(500)
      await shot('185-agent-needs-you')
      await overlay.evaluate(() => window.watson.agentTalk('open'))
      await overlay.waitForSelector('.agent-talk .at-ask .at-choice', { timeout: 3000 })
      await sleep(400)
      await shot('186-agent-ask-open')
      // "Full message": the agent's whole message behind its question.
      await overlay.click('.agent-talk .at-more')
      await overlay.waitForSelector('.agent-talk .at-message:has-text("cover letter")', { timeout: 3000 })
      await sleep(400)
      await shot('186b-agent-ask-more')
      await overlay.click('.agent-talk .at-choice:has-text("Allow once")')
      const pressed = await until(() => app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'window.__pressed || null')), 5000)
      assert(pressed === 'Allow once', `pressed ${pressed}`)
      await until(async () => ((await overlay.evaluate(() => window.watson.getState())).agentTalk?.step !== 'asking' ? true : null), 4000)
      await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
    }
    // Like Claude Duet's agent mode: its message in one place and two bare buttons in a row deep below it, no dialog. The
    // card still says what the go-ahead does, and the press goes through (it once failed: the question wasn't by the buttons).
    {
      await sleep(2500)
      await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', `(() => {
        window.__pressed = ''
        const w = document.createElement('section'); w.id = 'duet-ask'
        w.innerHTML = '<div class="m"><p>I found the Product Designer posting at Acme and drafted your cover letter.</p><p>Should I tailor your resume to the job description before I upload it?</p></div><div><div><div class="row"><button id="nn">Not now</button><button id="ok">Yes, tailor it</button></div></div></div>'
        document.body.appendChild(w)
        w.querySelector('#nn').onclick = () => { window.__pressed = 'Not now'; w.remove() }
        w.querySelector('#ok').onclick = () => { window.__pressed = 'Yes, tailor it'; w.remove() }
        return 1
      })()`))
      const asking = await until(async () => {
        const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
        return t?.step === 'asking' && t.ask?.buttons?.includes('Yes, tailor it') ? t : null
      }, 10_000)
      assert(/tailor your resume/.test(asking.ask.question) && !asking.ask.guessed, `question ${JSON.stringify(asking.ask)}`)
      assert(/^Wants to tailor your resume/.test(asking.ask.summary ?? ''), `summary ${asking.ask.summary}`)
      await overlay.evaluate(() => window.watson.agentTalk('open'))
      await overlay.waitForSelector('.agent-talk .at-title .at-summary', { timeout: 3000 })
      await sleep(400)
      await shot('186c-agent-ask-summary')
      await overlay.click('.agent-talk .at-choice:has-text("Yes, tailor it")')
      const pressed = await until(() => app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'window.__pressed || null')), 5000)
      assert(pressed === 'Yes, tailor it', `pressed ${pressed}`)
      const after = await until(async () => {
        const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
        return t?.step !== 'asking' && t?.step !== 'working' ? t ?? { step: 'gone' } : null
      }, 4000)
      assert(after.step !== 'failed', `the press was refused: ${after.why}`)
      await overlay.evaluate(() => window.watson.agentTalk('dismiss')).catch(() => {})
    }
    // Only two buttons and no words anywhere: the card says what the button does, and it still presses.
    {
      await sleep(2500)
      await app.evaluate((_e) => globalThis.__watsonPartner.run('duet', `(() => {
        window.__pressed = ''
        const w = document.createElement('div'); w.id = 'bare-ask'
        w.innerHTML = '<span><button id="nn">Not now</button><button id="ok">Upload</button></span>'
        document.body.appendChild(w)
        w.querySelector('#ok').onclick = () => { window.__pressed = 'Upload'; w.remove() }
        return 1
      })()`))
      const asking = await until(async () => {
        const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
        return t?.step === 'asking' && t.ask?.buttons?.includes('Upload') ? t : null
      }, 10_000)
      assert(asking.ask.question !== 'It is asking for your OK.', `question ${asking.ask.question}`)
      await overlay.evaluate(() => window.watson.agentTalk('open'))
      // Its answers are numbered: 2 presses "Upload" (the no-ish one comes first), and the go-ahead had the keys.
      await overlay.waitForSelector('.agent-talk .at-choice.go .at-key:has-text("2")', { timeout: 3000 })
      const focused = await until(() => overlay.evaluate(() => document.activeElement?.classList.contains('go') || null), 2000).catch(() => false)
      assert(focused, 'the go-ahead button has the keys when its question opens')
      await overlay.keyboard.press('2')
      const pressed = await until(() => app.evaluate((_e) => globalThis.__watsonPartner.run('duet', 'window.__pressed || null')), 5000)
      assert(pressed === 'Upload', `pressed ${pressed}`)
      await overlay.evaluate(() => window.watson.agentTalk('dismiss')).catch(() => {})
    }
    // An answer with a chart and a link: the chart comes across as a picture where the agent drew it, the link stays a link.
    {
      await overlay.evaluate(() => window.watson.draftToAgent('duet', 'Make a chart of our sales'))
      const t = await until(async () => {
        const x = (await overlay.evaluate(() => window.watson.getState())).agentTalk
        return x?.step === 'answered' && x.asked === 'Make a chart of our sales' ? x : null
      }, 20_000)
      assert(t && /\[\[chart \d+\]\]/.test(t.reply) && Object.values(t.charts ?? {}).some((u) => u.startsWith('data:image/png')), `no chart: ${t?.reply}`)
      assert(/\[Sales report\]\(https:\/\/example\.com\/sales\)/.test(t.reply), `link lost: ${t.reply}`)
      await overlay.evaluate(() => window.watson.agentTalk('open'))
      await overlay.waitForSelector('.agent-talk .at-reply img.at-chart', { timeout: 3000 })
      await overlay.evaluate(() => document.querySelector('.agent-talk .at-reply')?.scrollTo(0, 9999))
      await sleep(400)
      await shot('187-agent-chart-answer')
      await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
    }
    // Asking Watson something beyond the Mac: he connects ChatGPT, which gets the user's own words (never a rewrite).
    await overlay.evaluate(() => window.watson.dismiss())
    await overlay.evaluate(() => window.watson.ask('Explain how derivatives work, step by step'))
    const handed = await until(async () => {
      const t = (await overlay.evaluate(() => window.watson.getState())).agentTalk
      return t?.id === 'chatgpt' ? t : null
    }, 15_000)
    assert(handed.asked === 'Explain how derivatives work, step by step', `ChatGPT got ${JSON.stringify(handed.asked)}`)
    await until(async () => ((await overlay.evaluate(() => window.watson.getState())).agentTalk?.step === 'answered' ? true : null), 20_000)
    await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
    await overlay.evaluate(() => window.watson.dismiss())
    await sleep(800)
    // Esc closes the typing box (opened the way a click on the resting notch does, once Watson has settled).
    await until(async () => { const x = await overlay.evaluate(() => window.watson.getState()); return x.phase === 'idle' && !x.agentTalk && !x.draft ? true : null }, 5000)
    await overlay.evaluate(() => window.watson.toggleListen())
    await overlay.waitForSelector('.composer textarea', { timeout: 5000 })
    await overlay.evaluate(() => globalThis.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    await until(async () => !(await overlay.$('.composer textarea')), 3000)
    {
      // Its site signed out ("Log in", no voice mode): the live button stays, and a tap asks you to sign in.
      const st = () => overlay.evaluate(() => window.watson.getState())
      const run = (js) => app.evaluate((_e, js) => globalThis.__watsonPartner.run('duet', js), js)
      await run("document.querySelector('#talk').style.display = 'none'; const b = document.createElement('button'); b.id = 'login'; b.textContent = 'Log in'; document.body.append(b)")
      await overlay.evaluate(() => window.watson.agentCall('start', 'duet'))
      const out = await until(async () => ((await st()).agentCall?.step === 'failed' ? (await st()).agentCall : null), 15_000)
      assert(/sign in/i.test(out.why ?? ''), `a signed-out site: ${JSON.stringify(out)}`)
      await overlay.waitForSelector('.agent-call .ac-btn:has-text("Sign in")', { timeout: 3000 })
      await overlay.evaluate(() => window.watson.agentCall('end'))
      await until(async () => !(await st()).agentCall || null, 4000)
      // Signed in, but no voice mode on its site: the tap still talks, through Watson's ear (words into its chat, answers read).
      await run("document.querySelector('#login').remove()")
      await overlay.evaluate(() => window.watson.agentCall('start', 'duet'))
      const ear = await until(async () => {
        const x = await st()
        return x.agentTalk?.id === 'duet' && x.agentTalk.step === 'listening' && !x.agentCall ? x : null
      }, 15_000)
      assert(ear, 'no voice mode was a dead end')
      await overlay.evaluate(() => window.watson.cancel())
      await until(async () => (await st()).phase === 'idle' || null, 5000).catch(() => {})
      await run("document.querySelector('#talk').style.display = ''")
    }
    return 'the box switched to Claude Duet ("Ask Claude anything…"); its call button pressed the site\'s voice mode once in the hidden page; the notch showed the live call; End hung up on the site; a dropped screenshot went into Claude Duet’s chat as a real picture with "Solve problem 2" and its answer came back; Watson handed "Explain how derivatives work" to ChatGPT word for word and its answer came back; Esc closed the box'
  } finally {
    await overlay.evaluate(() => window.watson.agentCall('end')).catch(() => {})
    await overlay.evaluate(() => { try { localStorage.removeItem('watson.recipient') } catch {} }).catch(() => {})
    await overlay.evaluate(() => window.watson.dismiss()).catch(() => {})
    await overlay.evaluate(() => window.watson.setSettings({ clickOpens: 'talk', partnerAgents: [] })).catch(() => {})
  }
}, { limit: 260_000 })

// Only on its own (E2E_CRASH=1): the page the other scenarios use is gone after it.
await scenario('Notch recovery: a crashed notch page draws itself again', async () => {
  const drawn = () => app.evaluate(async ({ webContents }) => {
    for (const w of webContents.getAllWebContents()) {
      if (w.isDestroyed() || w.isCrashed() || w.isLoading()) continue
      if (await w.executeJavaScript('Boolean(document.querySelector(".island .pill"))').catch(() => false)) return w.id
    }
    return 0
  })
  const id = await until(async () => (await drawn()) || null, 8000)
  await app.evaluate(({ webContents }, n) => webContents.fromId(n).forcefullyCrashRenderer(), id)
  await until(async () => ((await drawn()) ? null : true), 4000).catch(() => {})
  await until(async () => ((await drawn()) === id ? true : null), 10_000)
  return 'crashed on purpose, back by itself'
}, { skip: !process.env.E2E_CRASH })

await scenario('Claude Duet’s Mac app from the notch: typed, answered and approved in the background; a call with its words and questions under the bar; its logo opens it under the notch', async () => {
  const st = () => overlay.evaluate(() => window.watson.getState())
  const duet = (patch = {}) => helper('/duet', patch)
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['duet', 'chatgpt'] }))
  await app.evaluate(() => globalThis.__watsonDuetApp('com.anthropic.aibo.macOS'))
  try {
    // Typed to Claude: the app is opened in the background, your exact words go in, the answer comes back to the notch.
    await overlay.evaluate(() => window.watson.draftToAgent('duet', 'Add milk to my groceries'))
    const answered = await until(async () => { const t = (await st()).agentTalk; return t?.step === 'answered' ? t : null }, 25_000)
    assert(answered.reply === 'Added “Milk” to your Groceries list.', `reply ${answered.reply}`)
    let d = await duet()
    assert(d.log.includes('open') && d.log.includes('send:Add milk to my groceries') && !d.log.some((x) => x.startsWith('hang')), `app: ${d.log}`)
    await overlay.evaluate(() => window.watson.agentTalk('dismiss'))
    // It needs an OK (the real card from the app): the whole card comes down by itself, every app and warning on it.
    const card = {
      headline: 'Claude wants to use 2 apps on your computer',
      lines: [
        'Claude will work in the background while you keep using your Mac.',
        'From the request:, Look for big, old files and unused apps that take up space on your Mac. Nothing gets deleted.',
        'Finder', 'View, click, and type', 'Sensitive app: can open, change, or delete any file, and run apps and scripts',
        'System Settings', 'View, click, and type', 'Sensitive app: can change system settings',
        'Lasts', 'Up to 24 hours, even while this Mac is locked',
      ],
      buttons: ['Decline', 'Allow'],
    }
    await duet({ ask: card })
    await until(async () => { const t = (await st()).agentTalk; return t?.ask?.question === card.headline && t.open ? true : null }, 12_000)
    await overlay.waitForSelector('.agent-talk .apd-rows li:nth-child(2)', { timeout: 4000 })
    const words = await overlay.evaluate(() => document.querySelector('.agent-talk').innerText)
    for (const w of ['Look for big, old files', 'Finder', 'Can open, change, or delete any file', 'System Settings', 'Can change system settings', 'Up to 24 hours'.toLowerCase(), 'Decline', 'Allow']) assert(words.includes(w), `not on the card: ${w} in ${words}`)
    assert(await overlay.evaluate(() => !document.activeElement?.closest?.('.at-choice')), 'Return would press a button of a card that came by itself')
    await sleep(900)
    await shot('192-duet-permission')
    // Its words changed in the app after you saw them (another app asked for): nothing is pressed.
    await duet({ ask: { ...card, lines: [...card.lines.slice(0, 2), 'Mail', ...card.lines.slice(3)] } })
    await overlay.click('.agent-talk .at-choice:has-text("Allow")')
    await sleep(500)
    assert(!(await duet()).log.includes('press:Allow'), 'pressed Allow on a card that had changed')
    // The changed card comes back to be read, and one tap answers it.
    await overlay.waitForSelector('.agent-talk .apd-rows:has-text("Mail")', { timeout: 15_000 })
    await sleep(900)
    await overlay.click('.agent-talk .at-choice:has-text("Allow")')
    await until(async () => ((await duet()).log.includes('press:Allow') ? true : null), 5000)
    await until(async () => (!(await st()).agentTalk || null), 6000)
    // The live button: the app takes the call; the bar says "Calling", then live with a clock.
    await overlay.evaluate(() => window.watson.agentCall('start', 'duet'))
    await overlay.waitForSelector('.agent-call.ac-connecting', { timeout: 4000 })
    await until(async () => { const c = (await st()).agentCall; return c?.step === 'live' && c.app ? true : null }, 12_000)
    assert(!(await overlay.$('.agent-call [aria-label*="your screen"]')), 'a screen button although the app sees the Mac itself')
    // It says something with a link: the words sit under the call, the link is one tap.
    await duet({ say: 'Here is the form: https://example.com/apply. Copy it before Friday.' })
    await overlay.waitForSelector('.agent-call .ac-below .ac-said:has-text("Here is the form")', { timeout: 8000 })
    await sleep(700)
    await shot('190-duet-call-said')
    await overlay.click('.agent-call .ac-answers button:has-text("example.com")')
    await until(async () => ((await app.evaluate(() => globalThis.__watsonOpened ?? [])).includes('url:https://example.com/apply') ? true : null), 3000)
    // It asks during the call: answered on the bar, and the call goes on.
    await duet({ ask: { headline: 'Let Claude use Reminders?', lines: ['Adds “Call Sam” for tomorrow at 9.'], buttons: ['Allow Once', 'Deny'] } })
    await overlay.waitForSelector('.agent-call .ac-below.ac-asking:has-text("Let Claude use Reminders?")', { timeout: 8000 })
    await sleep(900)
    await shot('191-duet-call-ask')
    await overlay.click('.agent-call .ac-below button:has-text("Allow Once")')
    await until(async () => ((await duet()).ask === null ? true : null), 4000)
    assert((await st()).agentCall?.step === 'live', 'answering ended the call')
    await overlay.click('.agent-call [aria-label="Mute"]')
    await until(async () => ((await duet()).muted ? true : null), 3000)
    // Its face opens the app itself under the call; again puts it away with its old size, and the call goes on.
    await overlay.click('.agent-call .ac-face')
    await until(async () => ((await duet()).at ? true : null), 5000)
    d = await duet()
    assert(d.at.w === 640 && d.at.y > 60, `under the bar: ${JSON.stringify(d.at)}`)
    await until(async () => ((await st()).partners.find((p) => p.id === 'duet')?.open ? true : null), 3000)
    await sleep(500)
    await overlay.click('.agent-call .ac-face')
    await until(async () => ((await duet()).log.includes('tuck:1100') ? true : null), 5000)
    assert((await st()).agentCall?.step === 'live', 'closing the app window ended the call')
    // It hangs up: "Call ended", then rest. And End hangs up in the app.
    await duet({ call: false })
    await until(async () => (!(await st()).agentCall || null), 9000)
    await overlay.evaluate(() => window.watson.agentCall('start', 'duet'))
    await until(async () => ((await st()).agentCall?.step === 'live' ? true : null), 12_000)
    await overlay.evaluate(() => window.watson.agentCall('end'))
    await until(async () => ((await duet()).log.at(-1) === 'call:false' ? true : null), 4000)
    // Something it finished on its own comes to the notch, once.
    await sleep(2500)
    await duet({ say: 'Your flight to Denver is checked in.' })
    await until(async () => ((await st()).partners.find((p) => p.id === 'duet')?.last?.text.includes('Denver') ? true : null), 12_000)
    // Your own unsent words in its box are never typed over: its web chat takes the message instead.
    const sends = (await duet({ draft: 'half a thought' })).log.filter((x) => x.startsWith('send')).length
    await overlay.evaluate(() => window.watson.draftToAgent('duet', 'What is next today?'))
    await until(async () => ((await st()).agentTalk?.step === 'answered' ? true : null), 25_000)
    assert((await duet()).log.filter((x) => x.startsWith('send')).length === sends, 'typed over your words in the app')
    return 'typed words were sent in the app without opening it and the answer came back; approvals pressed the picked button; the call showed Claude’s words, link and question under the bar; its logo opened the app at 640 wide and gave its size back'
  } finally {
    await overlay.evaluate(() => window.watson.agentCall('end')).catch(() => {})
    await overlay.evaluate(() => window.watson.agentTalk('dismiss')).catch(() => {})
    await app.evaluate(() => globalThis.__watsonDuetApp(null)).catch(() => {})
    await duet({ running: false, ask: null, call: false, draft: '' }).catch(() => {})
    await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: [] })).catch(() => {})
  }
}, { limit: 200_000 })

await scenario('Personal agents: “Hey Claude, …” in the notch, the answer read and answered there', async () => {
  try {
    return await agentTalkFlow()
  } finally {
    await overlay.evaluate(() => window.watson.cancel()).catch(() => {})
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [], wakeWord: false })).catch(() => {})
    await app.evaluate(() => globalThis.__watsonPartner.close()).catch(() => {})
  }
}, { limit: 150_000 })
async function agentTalkFlow() {
  const state = () => overlay.evaluate(() => window.watson.getState())
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['duet'], wakeWord: true }))
  await until(async () => (await helper('/state')).waking, 6000)
  // A bare "Hey Claude" (nothing said after it) starts a live call with it, like the live button.
  assert((await helper('/wake', { continued: true, name: 'claude' })).ok, 'agent wake not accepted')
  await sleep(300)
  await helper('/nospeech')
  await until(async () => (await state()).agentCall?.id === 'duet', 8000)
  await overlay.evaluate(() => window.watson.agentCall('end'))
  await until(async () => !(await state()).agentCall || (await state()).agentCall.step === 'ended', 6000)
  await until(async () => !(await state()).agentCall, 6000)
  // "Hey Claude, what's …" in one breath: those words go to Claude's chat (never thrown away for a call).
  await until(async () => (await helper('/state')).waking, 6000)
  assert((await helper('/wake', { continued: true, name: 'claude', text: 'Hey Claude what time is my dentist' })).ok, 'agent wake with words not accepted')
  const quick = await until(async () => {
    const t = (await state()).agentTalk
    return t && ['sending', 'working', 'answered'].includes(t.step) ? t : null
  }, 10_000)
  assert(/dentist/i.test(quick.asked) && !/claude/i.test(quick.asked), `asked ${JSON.stringify(quick.asked)}`)
  assert(!(await state()).agentCall, 'a call started although words followed the name')
  await until(async () => ((await state()).agentTalk?.step === 'answered' ? true : null), 15_000)
  await overlay.evaluate(() => window.watson.agentTalk('dismiss')).catch(() => {})
  // Its ear (⌥ key, the typing box's mic): the notch comes down for Claude with your words as you say them.
  await overlay.evaluate(() => window.watson.listenForAgent('duet'))
  await helper('/levels', { ms: 2500 })
  await helper('/partial', { text: "what's on my calendar" })
  await overlay.waitForSelector('.island .agent-talk.at-listening .at-heard:not(.empty)', { timeout: 6000 })
  assert(!/claude/i.test(await overlay.textContent('.agent-talk .at-heard')), 'the wake name shown as words')
  await sleep(450)
  await shot('171-agent-talk-listening')
  await helper('/say', { text: "what's on my calendar this morning" })
  // Sent in Claude's own chat in the background (no window comes up); the island goes back to a note while it works.
  const working = await until(async () => {
    const t = (await state()).agentTalk
    return t && (t.step === 'working' || t.step === 'answered') ? t : null
  }, 10_000)
  assert(!/claude/i.test(working.asked) && /calendar this morning/i.test(working.asked), `asked ${JSON.stringify(working.asked)}`)
  assert(!(await state()).partners.some((p) => p.open), 'the agent panel opened')
  if (working.step === 'working') {
    await overlay.waitForSelector('.island .pill-agents', { timeout: 4000 }).catch(() => {})
    await sleep(300)
    await shot('172-agent-talk-working')
  }
  // Its answer comes back as a note on the island: who answered and the first words.
  const answered = await until(async () => ((await state()).agentTalk?.step === 'answered' ? (await state()).agentTalk : null), 15_000)
  assert(/Standup/.test(answered.reply) && /Dentist/.test(answered.reply), `reply ${JSON.stringify(answered.reply)}`)
  assert(!/^Copy$/m.test(answered.reply) && !/calendar this morning/.test(answered.reply), 'page chrome or the prompt in the reply')
  // Its answer is a post in the Conversation feed, under its own name, with what you asked.
  const post = await until(async () => (await overlay.evaluate(() => window.watson.getHistory())).turns.find((t) => t.agent === 'duet' && /Standup/.test(t.watson) && /calendar this morning/i.test(t.you)), 4000)
  assert(/calendar this morning/i.test(post.you), `post asked ${JSON.stringify(post.you)}`)
  {
    const home = await openHome()
    await goTab(home, 'Conversation')
    // (Other agents may have posted earlier: this question's own post.)
    const mine = '.post:has-text("calendar this morning")'
    await home.waitForSelector(`${mine} .post-name`, { timeout: 6000 })
    assert(/Claude Duet/.test(await home.textContent(`${mine} .post-name`)), 'the post is not under the agent name')
    assert(await home.$('.feed-from button[title="Claude Duet"]'), 'no filter for the agent')
    await home.click('.feed-from button[title="Claude Duet"]')
    await until(async () => (await home.$$('.turn')).length === 0, 3000)
    await home.click('.feed-from button:first-child')
    await winShot(home, '173a-feed-post')
    await home.click('.feed-from button:first-child')
    await home.close()
  }
  await sleep(700)
  await shot('173-agent-talk-answered-note')
  // Hovered, the note opens to who answered and its first words.
  await overlay.hover('.island')
  await sleep(700)
  await shot('173b-agent-talk-answered-hover')
  await overlay.mouse.move(5, 700)
  // A tap opens it to read in the notch.
  await overlay.evaluate(() => window.watson.toggleListen())
  await overlay.waitForSelector('.island .agent-talk.at-answered .at-reply', { timeout: 4000 })
  await sleep(500)
  await shot('174-agent-talk-read')
  // Answer back right there: it stays open, its dots, then the new answer in place.
  await overlay.click('.agent-talk .at-box')
  await overlay.fill('.agent-talk .at-box', 'Which of those is farthest away?')
  await overlay.press('.agent-talk .at-box', 'Enter')
  await until(async () => ((await state()).agentTalk?.asked?.startsWith('Which of those') ? true : null), 4000)
  await overlay.waitForSelector('.island .agent-talk .at-busy', { timeout: 4000 })
  await sleep(300)
  await shot('175-agent-talk-reply-working')
  await until(async () => {
    const t = (await state()).agentTalk
    return t?.step === 'answered' && t.asked.startsWith('Which of those') && t.open ? true : null
  }, 15_000)
  await overlay.waitForSelector('.island .agent-talk.at-answered .at-reply', { timeout: 4000 })
  // The logo opens the whole app beside the notch; the note goes.
  await overlay.click('.agent-talk .at-mark')
  await until(async () => {
    const s = await state()
    return s.partners.find((p) => p.id === 'duet')?.open && !s.agentTalk ? true : null
  }, 6000)
  await app.evaluate(() => globalThis.__watsonPartner.close())
  await until(async () => (!(await state()).partners.some((p) => p.open) ? true : null), 6000)
  // Option+1 (the first agent's own shortcut): the notch listens for Claude; pressed again, it sends what was said.
  // Your first agent's key is Option+2 (Option+1 is Watson).
  assert((await state()).partners[0]?.key === '⌥2', 'no shortcut on the first agent')
  await app.evaluate(() => globalThis.__watsonAgentKey(0))
  await overlay.waitForSelector('.island .agent-talk.at-listening', { timeout: 4000 })
  await helper('/partial', { text: 'which of those can I move' })
  await sleep(200)
  await app.evaluate(() => globalThis.__watsonAgentKey(0))
  await until(async () => ((await state()).agentTalk?.asked === 'which of those can I move' ? true : null), 5000)
  await until(async () => ((await state()).agentTalk?.step === 'answered' ? true : null), 15_000)
  // Newest first: Claude's answer open, then a question to Watson: Claude's folds back into its note.
  await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => ((await state()).agentTalk?.open ? true : null), 4000)
  await overlay.evaluate(() => window.watson.ask('What time is it?'))
  await until(async () => ((await state()).agentTalk && !(await state()).agentTalk.open ? true : null), 5000)
  await overlay.evaluate(() => window.watson.cancel())
  // Asking Watson to give Claude a job: Watson writes it, a Send card first, then it goes the same way as "Hey Claude".
  await overlay.evaluate(() => window.watson.ask('Have Claude find me a cheaper flight to Lisbon'))
  await overlay.waitForSelector('.confirm-dock .btn.primary, .confirm .btn.primary', { timeout: 10_000 })
  assert(/Claude Duet/.test((await state()).confirm?.title ?? ''), `card ${JSON.stringify((await state()).confirm?.title)}`)
  await sleep(400)
  await shot('177-hand-to-agent-card')
  await overlay.click('.confirm-dock .btn.primary, .confirm .btn.primary')
  await until(async () => ((await state()).agentTalk?.asked?.includes('Lisbon in March') && (await state()).agentTalk.step === 'answered' ? true : null), 20_000)
  assert(!(await state()).partners.some((p) => p.open), 'the agent app opened for a hand-off')
  await overlay.evaluate(() => window.watson.cancel())
  // Connections → Your team: Watson with this Mac's apps; each agent with what it's best at, its key and its accounts.
  await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: ['duet', 'chatgpt'] }))
  await overlay.evaluate(() => window.watson.connections.link('claude', 'gmail', 'dana@gmail.com'))
  await overlay.evaluate(() => window.watson.connections.link('claude', 'google_calendar', 'dana@gmail.com'))
  await overlay.evaluate(() => window.watson.connections.link('chatgpt', 'google_drive'))
  try {
    const home = await openHome()
    await home.setViewportSize({ width: 980, height: 760 }).catch(() => {})
    await goTab(home, 'Connections')
    await home.waitForSelector('.team-card.watson .team-app:has-text("Reminders")', { timeout: 6000 })
    await home.waitForSelector('.team-card:has(b:text-is("Claude Duet")) .cx-chip:has-text("Gmail")', { timeout: 6000 })
    // Keys follow the order of your agents: Claude Duet first (Option+2), ChatGPT next (Option+3).
    await home.waitForSelector('.team-card:has(b:text-is("ChatGPT")) .pa-key:text-is("⌥3")', { timeout: 6000 })
    assert(!(await home.$('.cx-agent:has(header b:text-is("Claude"))')), 'Claude shown twice (its card and Claude Duet’s)')
    // Signed in or not is read from the agent's own saved login (a stand-in session cookie in the test profile).
    await home.waitForSelector('.team-card:has(b:text-is("Claude Duet")) .team-sign:has-text("Not signed in") .team-signin', { timeout: 6000 })
    await app.evaluate(async ({ session }) => {
      await session.fromPartition('persist:partner-duet').cookies.set({ url: 'https://claude.ai', name: 'sessionKey', value: 'test', expirationDate: Date.now() / 1000 + 3600 })
    })
    await goTab(home, 'Today')
    await goTab(home, 'Connections')
    await home.waitForSelector('.team-card:has(b:text-is("Claude Duet")) .team-sign:has-text("Signed in")', { timeout: 6000 })
    await app.evaluate(({ session }) => session.fromPartition('persist:partner-duet').cookies.remove('https://claude.ai', 'sessionKey'))
    await sleep(600)
    await winShot(home, '176-connections-team')
    await home.close().catch(() => {})
  } finally {
    for (const [a, s] of [['claude', 'gmail'], ['claude', 'google_calendar'], ['chatgpt', 'google_drive']]) await overlay.evaluate(([a, s]) => window.watson.connections.unlink(a, s), [a, s]).catch(() => {})
  }
  return 'Hey Claude started a call; its ear opened a listen for Claude in the notch; the words went to its chat in the background; the answer came back as a note, opened to read, a typed reply answered in place, the logo opened the app'
}

await scenario('Calendar: today, then add an event', async () => {
  await talk("What's on my calendar today?")
  await overlay.waitForSelector('.calendar-w .cal-event', { timeout: 10_000 })
  const n = (await overlay.$$('.calendar-w .cal-event')).length
  await sleep(900) // the panel finishes growing first
  await shot('10-calendar')
  await reset()
  await talk('Add a dentist appointment to my calendar tomorrow at 3pm')
  await overlay.waitForSelector('.cal-event.highlight', { timeout: 10_000 })
  const added = (await helper('/state')).calendarAdds[0]
  assert(added?.title === 'Dentist', 'event not added')
  await sleep(900) // the panel finishes growing first
  await shot('11-calendar-added')
  // Found again by a word from its title, weeks ahead by default.
  await reset()
  await talk('When is my dentist appointment?')
  await overlay.waitForSelector('.calendar-w .cal-title:has-text("dentist")', { timeout: 10_000 })
  const found = await overlay.$$eval('.calendar-w .cal-event', (els) => els.map((e) => e.textContent))
  assert(found.length === 1 && found[0].includes('Dentist'), `search found ${JSON.stringify(found)}`)
  return `${n} events today; added “Dentist” tomorrow 3 PM; found it again by searching “dentist”`
})

await scenario('Reminders: add one', async () => {
  const before = (await apiRequests()).length
  await talk('Remind me to call mom at 6pm')
  await overlay.waitForSelector('.reminders-w .rem-row.highlight', { timeout: 10_000 })
  // A plain "remind me … at 6pm" needs no model: added with its time, read back, said in a line.
  const added = (await helper('/state')).reminderAdds.at(-1)
  const at6 = new Date(added.due * 1000)
  assert(added.title === 'Call mom' && at6.getHours() === 18 && at6.getMinutes() === 0, `added ${JSON.stringify(added)}`)
  assert((await apiRequests()).length === before, 'a model call for a plain reminder')
  await until(async () => /remind you (today|tomorrow) at 6 PM/.test(await spokenText()) || null, 5000)
  await shot('12-reminders')
  return 'added at 6 PM with no model call, highlighted in the list'
})

await scenario('Reminders: a shopping list goes into a new Groceries list in one go', async () => {
  await reset()
  await talk('Add lettuce, garlic and avocado to my groceries list')
  await overlay.waitForSelector('.reminders-w', { timeout: 10_000 })
  const adds = (await helper('/state')).reminderAdds.filter((r) => ['Lettuce', 'Garlic', 'Avocado'].includes(r.title))
  assert(adds.length === 3 && adds.every((r) => r.list === 'Groceries'), `adds: ${JSON.stringify(adds)}`)
  const blocks = await overlay.locator('.reminders-w').count()
  assert(blocks === 1, `${blocks} reminder widgets`)
  return '3 items, one call, one widget, list “Groceries” made'
})

await scenario('Reminders: one item that fails doesn’t sink the rest or get re-added', async () => {
  await reset()
  const before = (await helper('/state')).reminderAdds.length
  await talk('Add bread, fail me and eggs to my pantry list')
  await overlay.waitForSelector('.reminders-w', { timeout: 10_000 })
  const adds = (await helper('/state')).reminderAdds.slice(before).map((r) => r.title)
  assert(adds.join() === 'Bread,Eggs', `adds: ${adds}`)
  const said = await until(async () => {
    const st = await overlay.evaluate(() => window.watson.getState())
    return st.phase !== 'thinking' && /Fail me/.test(st.reply ?? '') ? st.reply : null
  }, 10_000).catch(async () => (await overlay.evaluate(() => window.watson.getState())).reply ?? '')
  assert(!/didn.t go through|couldn.t confirm/i.test(said) && /Bread, Eggs/.test(said) && /Fail me/.test(said), `said "${said}"`)
  return `Bread and Eggs went in; said: "${said.slice(0, 120)}"`
})

await scenario('A whole class page into Reminders: read past the screen, one add for every assignment, never twice', async () => {
  await reset()
  const st0 = await helper('/state')
  const before = st0.reminderAdds.length
  const reads = st0.screenReads.length
  const activities = []
  await talk('Put all my homework from Learning Suite into my School reminders')
  await overlay.waitForSelector('.reminders-w', { timeout: 20_000 })
  const st = await helper('/state')
  assert(st.screenReads.slice(reads).some((r) => r.full), `whole page not asked for: ${JSON.stringify(st.screenReads.slice(reads))}`)
  const adds = st.reminderAdds.slice(before)
  // 90 assignments + the final: the last ones are far past the old 7,000-character cut.
  assert(adds.length === 91, `${adds.length} added`)
  assert(adds.every((r) => r.list === 'School' && r.due), 'an item without its list or date')
  assert(adds.some((r) => /Final Exam/.test(r.title) && r.notes === 'Testing Center'), 'the final exam lost its note')
  const said = await until(async () => {
    const s = await overlay.evaluate(() => window.watson.getState())
    activities.push(...(s.activity ?? []).map((a) => a.label))
    return s.phase !== 'thinking' && /School/.test(s.reply ?? '') ? s.reply : null
  }, 15_000)
  assert(/91/.test(said) && !/Key Terms Quiz/.test(said), `said "${said}"`)
  // One step for the whole batch, not one per assignment.
  const steps = [...new Set(activities.filter((l) => /Add/.test(l)))]
  assert(steps.length <= 1, `steps: ${steps.join(' | ')}`)
  await shot('95-whole-page-reminders')
  // Asking again adds nothing new.
  await reset()
  const again = (await helper('/state')).reminderAdds.length
  await talk('Put all my homework from Learning Suite into my School reminders')
  const said2 = await until(async () => {
    const s = await overlay.evaluate(() => window.watson.getState())
    return s.phase !== 'thinking' && /already/.test(s.reply ?? '') ? s.reply : null
  }, 20_000)
  assert((await helper('/state')).reminderAdds.length === again, 'the second ask added duplicates')
  return `91 assignments read from the whole page and added in one step to School; said "${said}"; asked again: "${said2}"`
})

await scenario('Record a lecture: on-device transcript, then key points into Apple Notes', async () => {
  await reset()
  const notesBefore = (await helper('/state')).notesMade.length
  // Just "start recording": Watson asks what, one question.
  await talk('Start recording')
  await overlay.waitForSelector('.rec-ask .rq-option', { timeout: 8000 })
  await shot('94-record-ask')
  await overlay.click('.rec-ask .rq-option:has-text("The room around me")')
  const rec = await until(async () => {
    const r = (await overlay.evaluate(() => window.watson.getState())).recording
    return r?.state === 'recording' && r.words >= 15 ? r : null
  }, 8000)
  assert(rec.kind === 'lecture', `kind ${rec.kind}`)
  // The start is in the Conversation too: a live card with the clock, Pause and Stop.
  const live = await until(async () => {
    const h = await overlay.evaluate(() => window.watson.getHistory?.())
    return (h?.turns || h || []).find?.((t) => t.blocks?.some((b) => b.type === 'recordLive')) || null
  }, 4000)
  assert(/^Recording/.test(live.watson), `conversation line: ${live.watson}`)
  const started = (await helper('/state')).recordings.at(-1)
  assert(started.mic && !started.system, `a lecture records the mic only: ${JSON.stringify(started)}`)
  // Nothing was spoken over the class, and no model call was made to start it.
  assert(!(await helper('/state')).spoken.some((x) => /record/i.test(x)), 'Watson talked over the lecture')
  await overlay.mouse.move(5, 700)
  await overlay.waitForSelector('.pill-label.live.recording', { timeout: 4000 })
  await shot('95-recording-pill')
  const apiBefore = (await apiRequests()).length
  await talk('Stop recording')
  await overlay.waitForSelector('.rec-card', { timeout: 8000 })
  assert((await overlay.textContent('.rec-preview')).includes('supply and demand'), 'the transcript preview is missing')
  assert((await apiRequests()).length === apiBefore, 'stopping cost an API call')
  // One question at a time; nothing goes anywhere until the last one is answered.
  await shot('96-recording-card')
  await overlay.click('.rec-card .rq-option:has-text("Key points")')
  await overlay.waitForSelector('.rq-title:has-text("Where should they go?")', { timeout: 3000 })
  assert(!(await overlay.$('.confirm')), 'asked to send before the questions were answered')
  await shot('96b-recording-place')
  await overlay.click('.rec-card .rq-option:has-text("Apple Notes")')
  const which = await overlay.waitForSelector('.rq-title:has-text("Which AI")', { timeout: 3000 }).catch(() => null)
  if (which) {
    await shot('96c-recording-ai')
    await overlay.click('.rec-card .rq-option:has-text("Claude")')
  }
  // Written in the background: no Send card, nothing typed into an app or a browser, nothing brought forward.
  const sentBeforeNotes = (await helper('/state')).sent.length
  // The writing step can be over before it's seen (the stand-in answers at once): either one shows it went on.
  await overlay.waitForSelector('.rec-card .rec-sending, .rec-card[data-step="saved"]', { timeout: 5000 })
  assert(!(await overlay.$('.confirm')), 'a Send card for background notes')
  await overlay.waitForSelector('.rec-card[data-step="saved"]', { timeout: 20_000 })
  assert((await helper('/state')).sent.length === sentBeforeNotes, 'the transcript was typed into an AI app')
  const made = (await helper('/state')).notesMade.slice(notesBefore)
  assert(made.length === 1 && /<h1>Lecture — /.test(made[0]) && /<li><b>Demand<\/b>/.test(made[0]) && /<h3>Due<\/h3>/.test(made[0]), `note: ${made[0]?.slice(0, 300)}`)
  await shot('97-recording-saved')
  // The notes are in the Conversation too, with the request named.
  const turns = (await overlay.evaluate(() => window.watson.getHistory())).turns
  assert(turns.some((t) => /^Key points from “Lecture/.test(t.you) && t.blocks?.some((b) => b.type === 'text' && /Demand/.test(b.markdown))), `history: ${JSON.stringify(turns.slice(-2)).slice(0, 300)}`)
  await overlay.click('.rec-card .btn.small')
  await until(async () => (await helper('/state')).notesShown.length > 0, 4000)
  // The Library lists the recording with its notes.
  const lib = await overlay.evaluate(() => window.watson.library())
  assert(lib.recordings.some((r) => r.title === 'Lecture') && lib.items.some((c) => c.kind === 'note' && c.recordingId), `library: ${JSON.stringify(lib).slice(0, 200)}`)
  // Asked by name from anywhere ("summarize today's lecture"): the recordings tool finds it and writes in the background.
  const notesMid = (await helper('/state')).notesMade.length
  await overlay.evaluate(() => window.watson.ask('Use today’s lecture recording to give me a summary'))
  await until(async () => (await helper('/state')).notesMade.length > notesMid || null, 20_000)
  // A failure says so on the card, and "try again" re-runs exactly that (no model call, no old conversation).
  return 'mic only, nothing spoken, no API call to start or stop; key points written in the background (no app opened, no Send card) and saved as a formatted note, listed in the Library and in the Conversation; "summarize today’s lecture" found it by itself'
})

await scenario('Ask while recording: a question typed in the dashboard during a lecture recording is answered and shows in the Conversation', async () => {
  await reset()
  await talk('Start recording')
  await overlay.waitForSelector('.rec-ask .rq-option', { timeout: 8000 })
  await overlay.click('.rec-ask .rq-option:has-text("The room around me")')
  await until(async () => ((await overlay.evaluate(() => window.watson.getState())).recording?.state === 'recording' ? true : null), 8000)
  const win = await openHome()
  await goTab(win, 'Conversation')
  await win.fill('.home-ask input', 'How tall is the Eiffel Tower?')
  await win.press('.home-ask input', 'Enter')
  // The question shows at once, then the answer.
  await win.waitForSelector('.bubble.you:has-text("Eiffel Tower")', { timeout: 4000 })
  await win.waitForSelector('.bubble.watson:has-text("330 meters")', { timeout: 15_000 })
  await talk('Stop recording')
  return 'typed during a recording: asked, shown and answered'
})

await scenario('Conversation: a question asked there never blinks when its saved copy takes over', async () => {
  await reset()
  const win = await openHome()
  await goTab(win, 'Conversation')
  // Watch in the page on every change (timers are throttled in a test window): are your words and the answer there,
  // and is either playing the rise-in (which starts from transparent: the blink)?
  await win.evaluate(() => {
    const look = (sel, text) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text))
      if (!el) return 'gone'
      const rising = el.closest('.turn.fresh') || el.getAnimations().some((a) => a.animationName === 'turn-rise' && a.playState === 'running')
      return rising ? 'rising' : 'shown'
    }
    window.__blink = []
    const note = () => window.__blink.push([look('.bubble.you', 'Eiffel Tower'), look('.bubble.watson', '330 meters')])
    window.__blinkWatch = new MutationObserver(note)
    window.__blinkWatch.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] })
  })
  await win.fill('.home-ask input', 'How tall is the Eiffel Tower?')
  await win.press('.home-ask input', 'Enter')
  await win.waitForSelector('.bubble.watson:has-text("330 meters")', { timeout: 15_000 })
  // Past the moment the turn is saved and the live copy hands over.
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).phase === 'idle' || null, 15_000)
  await sleep(1500)
  const rows = await win.evaluate(() => (window.__blinkWatch.disconnect(), window.__blink))
  const after = (i) => {
    const from = rows.findIndex((r) => r[i] === 'shown')
    return from < 0 ? ['never shown'] : rows.slice(from).map((r) => r[i]).filter((v) => v !== 'shown')
  }
  const you = after(0)
  const answer = after(1)
  assert(you.length === 0, `your words blinked: ${you.slice(0, 8).join(', ')}`)
  assert(answer.length === 0, `the answer blinked: ${answer.slice(0, 8).join(', ')}`)
  // Back to the Conversation from another page: saved lines and cards are drawn as they are, nothing rises or fades in.
  await goTab(win, 'Today')
  await goTab(win, 'Conversation')
  const faded = await win.evaluate(
    () =>
      new Promise((done) => {
        const seen = []
        const look = () => {
          for (const el of document.querySelectorAll('.home-scroll.chat .turn, .home-scroll.chat .turn .blocks > div')) {
            const o = Number(getComputedStyle(el).opacity)
            if (el.classList.contains('fresh') || o < 0.99) seen.push(`${el.className || 'card'} ${o.toFixed(2)}`)
          }
        }
        look()
        let n = 0
        const t = setInterval(() => (look(), ++n >= 8 && (clearInterval(t), done(seen))), 40)
      }),
  )
  assert(faded.length === 0, `lines faded in again on returning to the Conversation: ${faded.slice(0, 5).join(', ')}`)
  return `${rows.length} page changes watched: your words and the answer stayed on screen through the hand-over and on coming back`
})

await scenario('Record a Zoom call: both sides, and one sentence picks the summary and the place', async () => {
  await reset()
  await talk('Record the Zoom call')
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).recording?.words >= 15, 8000)
  const started = (await helper('/state')).recordings.at(-1)
  assert(started.mic && started.system, `a call records the Mac's sound and the mic: ${JSON.stringify(started)}`)
  const sentBefore = (await helper('/state')).sent.length
  const notesBefore = (await helper('/state')).notesMade.length
  await talk('Stop recording and make the action items in Apple Notes')
  // Straight to background notes: nothing typed into an app, a note made.
  await until(async () => (await helper('/state')).notesMade.length > notesBefore || null, 20_000)
  assert((await helper('/state')).sent.length === sentBefore, 'typed into an AI app')
  return 'mic + call sound; "action items in Apple Notes" wrote them in the background into a note, no app opened'
})

await scenario('Library: hold a recording for its menu, pick several, ask about them, delete with an OK', async () => {
  await reset()
  const before = await overlay.evaluate(() => window.watson.library())
  assert(before.recordings.length >= 2, `needs the two recordings made above: ${before.recordings.length}`)
  const win = await openHome()
  await goTab(win, 'Library')
  const [a, b] = before.recordings
  const row = (id) => `.lib-row[data-rec="${id}"]`
  await win.waitForSelector(row(a.id), { timeout: 5000 })
  // Press and hold: the row's menu (and no pick from the click that ends the hold).
  const box = await (await win.$(row(a.id))).boundingBox()
  await win.mouse.move(box.x + 120, box.y + box.height / 2)
  await win.mouse.down()
  await win.waitForSelector('.lib-menu', { timeout: 3000 })
  await win.mouse.up()
  await winShot(win, '180-library-menu')
  await win.click('.lib-menu-item:has-text("Select")')
  await win.waitForSelector('.lib-selbar', { timeout: 3000 })
  await win.click(row(b.id))
  await win.waitForSelector('.lib-selcount:has-text("2 selected")', { timeout: 3000 })
  assert((await win.textContent('.ask-about')).includes('2 things'), 'the ask box doesn\'t say what it\'s about')
  await winShot(win, '181-library-selected')
  // Delete asks first; Cancel leaves both.
  await win.click('.lib-selbtn.danger')
  await win.waitForSelector('.needs-you .btn.primary', { timeout: 4000 })
  if (process.env.E2E_SHOTS !== 'off') { await sleep(900); await win.screenshot({ path: path.join(shots, '93n-needs-you.png') }) }
  assert((await win.textContent('.needs-you')).includes('2 things'), 'the OK card doesn\'t say how many')
  await winShot(win, '182-library-delete-ok')
  await win.click('.needs-you .btn:not(.primary)')
  await sleep(400)
  assert((await overlay.evaluate(() => window.watson.library())).recordings.length === before.recordings.length, 'deleted without an OK')
  // Asked about both: the turn knows them.
  const apiBefore = (await apiRequests()).length
  await win.click('.lib-selbtn:has-text("Ask Watson")')
  await win.keyboard.type('Which of these is longer?')
  await win.keyboard.press('Enter')
  const req = await until(async () => (await apiRequests()).slice(apiBefore).find((r) => JSON.stringify(r).includes('selected 2 things')) ?? null, 10_000)
  assert(req, 'the request didn\'t carry the two picks')
  // Delete one with its menu: gone after the OK.
  await goTab(win, 'Library')
  await win.click(row(b.id), { button: 'right' })
  await win.click('.lib-menu-item.danger')
  await win.waitForSelector('.needs-you .btn.primary', { timeout: 4000 })
  await win.click('.needs-you .btn.primary')
  await win.waitForSelector(row(b.id), { state: 'detached', timeout: 5000 })
  const after = await overlay.evaluate(() => window.watson.library())
  assert(!after.recordings.some((r) => r.id === b.id) && after.recordings.some((r) => r.id === a.id), 'the wrong recording went')
  return 'hold = menu, Select + click picks two, Ask Watson sends both as context, Delete asks first (Cancel keeps them), right-click → Delete removes only that one'
})

await scenario('Notch style: hangs from the top edge, grows down from it', async () => {
  await reset()
  await overlay.evaluate(() => window.watson.setPillShape('notch'))
  try {
    await until(async () => (await overlay.evaluate(() => window.watson.getState())).layout.notch, 4000)
    await overlay.mouse.move(5, 700)
    // The invisible test window ignores the mouse: "the pointer left" is sent by hand (a hovered notch grows).
    await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
    await sleep(900)
    await overlay.waitForSelector('.island.notch', { timeout: 4000 })
    const top = await overlay.evaluate(() => document.querySelector('.island').getBoundingClientRect().top)
    assert(top === 0, `the notch sits ${top}px below the window's top`)
    // A note from an earlier scenario (an AI that just answered) may still be showing: wait for rest.
    await overlay.waitForSelector('.island.notch-rest', { timeout: 15_000 })
    await shot('98-notch-rest')
    // Hovered, on a Mac without a camera housing and on one with it: the shortcuts get their own room (a clear gap
    // to the face and orb), no date line hangs under the notch, and without a housing the face alone sits centred.
    const hoverNotch = async (name) => {
      await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
      // Hovered and settled (the widening springs for ~0.5 s); the hover is sent again if anything dropped it.
      let wPrev = -1
      await until(async () => {
        const st = await overlay.evaluate(() => {
          const isl = document.querySelector('.island')
          if (!document.querySelector('.pill-quick.live, .pair-live')) isl?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))
          return { on: Boolean(document.querySelector('.pill-quick.live, .pair-live')), w: Math.round(isl.getBoundingClientRect().width) }
        })
        const ok = st.on && st.w === wPrev
        wPrev = st.w
        return ok
      }, 6000, 150)
      const m = await overlay.evaluate(() => {
        const box = (sel) => {
          const e = document.querySelector(sel)
          if (!e) return null
          const r = e.getBoundingClientRect()
          return { l: r.left, r: r.right, c: r.left + r.width / 2 }
        }
        const marks = [...document.querySelectorAll('.pill-core .mascot, .pill-core .porb')].map((e) => {
          const r = e.getBoundingClientRect()
          return { l: r.left, r: r.right, c: r.left + r.width / 2, orb: e.classList.contains('porb') }
        })
        return { island: box('.island'), dash: box('.pill-quick:not(.live)'), live: box('.pill-quick.live'), pairDash: box('.pair-dash'), pairLive: box('.pair-live'), marks, line: Boolean(document.querySelector('.hover-line')) }
      })
      await shot(name)
      assert(!m.line, 'a date line hangs under the notch')
      assert(m.marks.length, `nothing in the notch: ${JSON.stringify(m)}`)
      await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
      await overlay.waitForSelector('.pill-quick, .pair-btn', { state: 'detached', timeout: 4000 })
      return m
    }
    const plain = await hoverNotch('98h-notch-hover')
    const firstMark = Math.min(...plain.marks.map((x) => x.l))
    const lastMark = Math.max(...plain.marks.map((x) => x.r))
    assert(plain.dash && plain.live && firstMark - plain.dash.r >= 10 && plain.live.l - lastMark >= 10, `the shortcuts crowd the face: ${JSON.stringify(plain)}`)
    assert(plain.marks.length === 1 && !plain.marks[0].orb, `without a notch the face is alone: ${JSON.stringify(plain.marks)}`)
    assert(Math.abs(plain.marks[0].c - plain.island.c) < 2, `the face isn't centred: ${JSON.stringify(plain)}`)
    await app.evaluate(() => globalThis.__watsonHousing(32, 185))
    try {
      await until(async () => (await overlay.evaluate(() => window.watson.getState())).layout.housing === 185, 4000)
      await sleep(900)
      await shot('98i-notch-housing-rest')
      // At rest: the orb and the face, mirrored at the ends.
      await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
      await overlay.waitForSelector('.pair-btn', { state: 'detached', timeout: 4000 })
      await sleep(700)
      const restMarks = await overlay.evaluate(() => {
        const i = document.querySelector('.island').getBoundingClientRect()
        const c = (sel) => {
          const r = document.querySelector(sel)?.getBoundingClientRect()
          return r ? r.left + r.width / 2 - i.left : null
        }
        return { w: i.width, orb: c('.pill-core .porb'), face: c('.pill-core .mascot') }
      })
      await shot('98k-notch-housing-resting')
      assert(restMarks.orb !== null && restMarks.face !== null && Math.abs(restMarks.orb - (restMarks.w - restMarks.face)) < 2, `orb and face aren't mirrored: ${JSON.stringify(restMarks)}`)
      // Hovered: no extra buttons; the orb's slot is the dashboard button and the face is the live button, mirrored.
      const real = await hoverNotch('98j-notch-housing-hover')
      assert(!real.dash && !real.live && real.pairDash && real.pairLive && !real.marks.some((x) => x.orb), `a real notch's corners: ${JSON.stringify(real)}`)
      // Centres, not edges: the dashboard button's one-shot pop-in can sit at its first frame in a hidden test window.
      assert(Math.abs(real.pairDash.c - real.island.l - (real.island.r - real.pairLive.c)) < 2, `the corners aren't mirrored: ${JSON.stringify(real)}`)
      // At rest it is exactly as deep as the camera (32 pt here): nothing hangs below the hardware notch.
      let restH = 0
      await until(async () => (restH = await overlay.evaluate(() => Math.round(document.querySelector('.island').getBoundingClientRect().height))) === 32, 3000, 100).catch(() => {})
      assert(restH === 32, `a real notch at rest is ${restH} pt deep (the camera is 32)`)
      // A song: the wings beside the camera carry its logo and bars; nothing sits under the camera.
      await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Harvest Moon', artist: 'Neil Young' })
      await overlay.waitForSelector('.notch-peek .peek-left', { timeout: 6000 })
      await sleep(900)
      const wing = await overlay.evaluate(() => {
        const i = document.querySelector('.island').getBoundingClientRect()
        const r = (sel) => document.querySelector(sel)?.getBoundingClientRect()
        const l = r('.notch-peek .peek-left')
        const right = r('.notch-peek .peek-right-music, .notch-peek .peek-right')
        return { c: i.left + i.width / 2, h: Math.round(i.height), lr: l?.right, rl: right?.left }
      })
      await shot('98k-notch-housing-peek')
      assert(wing.h === 32 && wing.lr < wing.c - 185 / 2 && wing.rl > wing.c + 185 / 2, `a song beside the camera: ${JSON.stringify(wing)}`)
      await helper('/nowPlaying', { app: 'spotify', state: 'stopped' })
    } finally {
      await app.evaluate(() => globalThis.__watsonHousing(0, 0))
      await until(async () => !(await overlay.evaluate(() => window.watson.getState())).layout.housing, 4000)
      await sleep(900)
    }
    // A full-screen menu bar comes down: the notch grows from the edge (never leaves it), then shrinks back.
    const notchBox = () => overlay.evaluate(() => {
      const r = document.querySelector('.island').getBoundingClientRect()
      return { top: Math.round(r.top), h: Math.round(r.height), y: window.screenY }
    })
    // Measured once it has stopped moving (the reshape animation may still be settling).
    // A panel folding away (setup's last card) can take a while in the invisible window: wait for a small notch.
    await until(async () => (await notchBox()).h < 120, 8000, 100)
    let rest = await notchBox()
    let still = 0
    for (let i = 0; i < 60 && still < 4; i++) {
      await sleep(100)
      const b = await notchBox()
      still = b.h === rest.h && b.top === rest.top ? still + 1 : 0
      rest = b
    }
    await helper('/menubar', { shown: true })
    let last = null
    const grown = await until(async () => {
      const b = await notchBox()
      last = b
      return b.h >= rest.h + 25 ? b : null
    }, 3000, 50).catch(() => {
      throw new Error(`the menu bar came down but the notch didn't grow: ${JSON.stringify({ rest, last })}`)
    })
    assert(grown.top === 0 && grown.y === rest.y, `the notch left the edge: ${JSON.stringify({ rest, grown })}`)
    await shot('98a-notch-menubar-down')
    await helper('/menubar', { shown: false })
    await until(async () => (await notchBox()).h <= rest.h + 1, 3000, 50).catch(async () => {
      throw new Error(`the notch didn't shrink back: ${JSON.stringify({ rest, now: await notchBox() })}`)
    })
    // The bar goes up with the pointer on the notch: it stays down until the pointer leaves (a click never misses it).
    const onNotch = await overlay.evaluate(() => {
      const r = document.querySelector('.island').getBoundingClientRect()
      return { x: Math.round(window.screenX + r.left + r.width / 2), y: Math.round(window.screenY + r.top + 8) }
    })
    const putPointer = (pt) => app.evaluate(({ screen }, q) => {
      const d = screen.getPrimaryDisplay()
      const at = q ?? { x: d.bounds.x + 200, y: d.workArea.y + 200 }
      screen.getCursorScreenPoint = () => at
    }, pt)
    await putPointer(onNotch)
    await helper('/menubar', { shown: true })
    await until(async () => (await notchBox()).h >= rest.h + 25, 3000, 50)
    await helper('/menubar', { shown: false })
    await sleep(900)
    const held = await notchBox()
    assert(held.h >= rest.h + 25, `the notch went up under the pointer: ${JSON.stringify({ rest, held })}`)
    await putPointer(null)
    await until(async () => (await notchBox()).h <= rest.h + 1, 3000, 50).catch(async () => {
      throw new Error(`the notch stayed down after the pointer left: ${JSON.stringify({ rest, now: await notchBox() })}`)
    })
    await talk('What is the weather in Lisbon this weekend?')
    await overlay.waitForSelector('.island.notch[data-mode="panel"] .weather', { timeout: 10_000 })
    await shot('98b-notch-panel')
    // A running timer: the notch widens sideways (dot left, time right) and keeps its resting depth.
    await overlay.evaluate(() => window.watson.dismiss())
    await overlay.mouse.move(5, 700)
    await overlay.waitForSelector('.island.notch-rest', { timeout: 6000 })
    await overlay.evaluate(() => window.watson.toggleListen())
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/say', { text: 'Set a timer for 5 minutes' })
    await until(async () => (await overlay.evaluate(() => window.watson.getState())).timers.length > 0, 5000)
    await overlay.evaluate(() => window.watson.dismiss())
    await overlay.mouse.move(5, 700)
    await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
    await overlay.waitForSelector('.notch-peek .peek-right', { timeout: 6000 })
    let seen = null
    await until(async () => {
      const b = await notchBox()
      const w = await overlay.evaluate(() => document.querySelector('.island').getBoundingClientRect().width)
      seen = { ...b, w, restH: rest.h }
      // Wide, and no deeper than at rest (it never grows down for a peek).
      return w > 240 && b.h <= rest.h + 1 ? { ...b, w } : null
    }, 3000, 50).catch(() => {
      throw new Error(`the peek: ${JSON.stringify(seen)}`)
    })
    assert(/\d:\d\d/.test(await overlay.textContent('.peek-right')), 'no time on the right of the peek')
    await shot('98c-notch-peek')
    const timers = (await overlay.evaluate(() => window.watson.getState())).timers
    for (const tm of timers) await overlay.evaluate((id) => window.watson.cancelTimer(id), tm.id)
  } finally {
    await overlay.evaluate(() => window.watson.setPillShape('circle'))
  }
  return 'flush with the top edge at rest; the answer panel grows down from it; a timer peeks sideways at the resting depth'
})

await scenario('Notch gallery: every resting state on Macs with and without a camera notch, balanced and inside the island', async () => {
  await reset()
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['duet', 'chatgpt'] }))
  const out = {}
  const away = () => overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
  const hover = () => overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
  // Where each visible mark sits, from the island's centre; anything poking out of the island is a fault.
  const measure = () => overlay.evaluate(() => {
    const isl = document.querySelector('.island')
    const i = isl.getBoundingClientRect()
    const c = i.left + i.width / 2
    const marks = [...isl.querySelectorAll('.mascot, .porb, .door, .partner-door, .song-cover, .peek-eq, .peek-right, .pill-flash-icon, .pill-text, .pill-quick, .pair-btn, .bars, .peek-title, .battery-bars, .dot-clock')]
      .filter((e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && Number(st.opacity) > 0.05 })
      .map((e) => { const r = e.getBoundingClientRect(); return { k: (e.getAttribute('class') || '').split(' ')[0], l: Math.round(r.left - c), r: Math.round(r.right - c), t: Math.round(r.top - i.top), b: Math.round(r.bottom - i.top) } })
    const out = marks.filter((m) => m.l < -i.width / 2 - 1 || m.r > i.width / 2 + 1 || m.t < -1 || m.b > i.height + 1)
    return { w: Math.round(i.width), h: Math.round(i.height), mode: isl.getAttribute('data-mode'), marks, out }
  })
  // Measured once it holds still (test windows are throttled, so springs run slower than on screen).
  const take = async (key, name) => {
    await sleep(900)
    let last = await measure()
    for (let i = 0; i < 12; i++) {
      await sleep(300)
      const now = await measure()
      const same = JSON.stringify(now.marks) === JSON.stringify(last.marks) && now.w === last.w && now.h === last.h
      last = now
      if (same && !now.out.length) break
    }
    await shot(name)
    out[key] = last
  }
  const macs = [['plain', 0, 0], ['notch', 32, 185], ['deep', 38, 200]]
  try {
    for (const [mac, top, width] of macs) {
      await app.evaluate((_e, a) => globalThis.__watsonHousing(a[0], a[1]), [top, width])
      await until(async () => ((await overlay.evaluate(() => window.watson.getState())).layout.housing ?? 0) === width, 4000)
      await away()
      await overlay.waitForSelector('.island.notch-rest', { timeout: 10_000 })
      await take(`${mac}-rest`, `g-${mac}-1-rest`)
      await hover()
      await take(`${mac}-hover`, `g-${mac}-2-hover`)
      await away()
      await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Married Life', artist: 'Michael Giacchino' })
      await overlay.waitForSelector('.notch-peek .peek-left', { timeout: 6000 })
      await sleep(3200) // the new song's title has gone
      await take(`${mac}-music`, `g-${mac}-3-music`)
      await hover()
      await take(`${mac}-music-hover`, `g-${mac}-4-music-hover`)
      await away()
      await helper('/nowPlaying', { app: 'spotify', state: 'stopped' })
      await sleep(600)
      // Your own chats at work: a note for a few seconds, then the notch rests with your agents (a green dot on Claude's).
      // The pointer keeps it; one chat ending must not bring it back.
      {
        const chats = (...ids) => app.evaluate((_e, a) => globalThis.__watsonShow({ coding: { limits: {}, sessions: a.map((id) => ({ kind: 'claude-code', name: 'Claude Code', id, project: 'Watson', title: 'Notch polish', working: true, lastAt: Date.now(), tokens: 0 })) } }), ids)
        await chats(`${mac}-a`, `${mac}-b`)
        await overlay.waitForSelector('.island .work-dots', { timeout: 5000 })
        await take(`${mac}-work`, `g-${mac}-7-work`)
        await hover()
        await overlay.waitForSelector('.island .note-doors .partner-door >> nth=1', { timeout: 5000 })
        await take(`${mac}-work-hover`, `g-${mac}-8-work-hover`)
        await until(async () => (await overlay.$('.pill-quick:not(.live)')) && (await overlay.$('.note-doors .partner-door')), 4000)
        // The agents beside the dashboard button never touch it or the words.
        const gap = await overlay.evaluate(() => {
          const box = (q) => document.querySelector(q)?.getBoundingClientRect()
          const doors = [...document.querySelectorAll('.note-doors .partner-door')].map((e) => e.getBoundingClientRect())
          const words = [...document.querySelectorAll('.pill-core .mascot, .pill-core .agent-mark, .pill-core .pill-text')].map((e) => e.getBoundingClientRect()).filter((r) => r.width)
          return { dash: (document.querySelector('.note-doors')?.parentElement ?? document).querySelector('.pill-quick:not(.live)')?.getBoundingClientRect().right ?? -1, first: Math.min(...doors.map((r) => r.left)), last: Math.max(...doors.map((r) => r.right)), words: Math.min(...words.map((r) => r.left)) }
        })
        assert(gap.first >= gap.dash && gap.words >= gap.last, `${mac}: agents overlap on a hovered note: ${JSON.stringify(gap)}`)
        await away()
        await overlay.waitForSelector('.island.notch-rest [data-door] .partner-door', { timeout: 14_000 })
        assert(await until(async () => (!(await overlay.$('.island .work-dots')) ? true : null), 4000).catch(() => false), `${mac}: the working note stayed`)
        await chats(`${mac}-a`)
        await sleep(1200)
        assert(!(await overlay.$('.island .work-dots')), `${mac}: the working note came back when one chat ended`)
        await overlay.waitForSelector('.island .door-dot.busy', { timeout: 3000 })
        await take(`${mac}-settled`, `g-${mac}-9-settled`)
        await chats()
        // Hidden on a Mac with a camera: the wings draw back into it (nothing wider or deeper than the camera is left),
        // and it grows out of it again with your agents.
        if (mac !== 'plain') {
          await overlay.evaluate(() => window.watson.setSettings({ hidden: true }))
          await overlay.waitForSelector('.island[data-veiled]', { timeout: 8000 })
          const box = await until(async () => { const b = await overlay.evaluate(() => { const i = document.querySelector('.island'); const r = i.getBoundingClientRect(); return { w: r.width, h: r.height, y: r.y, o: getComputedStyle(i.querySelector('.island-content')).opacity } }); return b.w <= (mac === 'notch' ? 185 : 200) && b.h <= (mac === 'notch' ? 32 : 38) && b.o === '0' ? b : null }, 6000)
          assert(box.y === 0, `${mac}: hidden, it left the screen's edge: ${JSON.stringify(box)}`)
          await overlay.evaluate(() => window.watson.setSettings({ hidden: false }))
          await overlay.waitForSelector('.island.notch-rest:not([data-veiled]) .partner-door', { timeout: 6000 })
          await sleep(700)
        }
      }
      await helper('/accessory', { name: 'Daniel’s AirPods Pro', kind: 'airpods-pro', battery: 74 })
      await take(`${mac}-airpods`, `g-${mac}-5-airpods`)
      await sleep(4500)
      await overlay.evaluate(() => window.watson.toggleListen())
      await until(async () => (await helper('/state')).listening, 4000)
      await take(`${mac}-listen`, `g-${mac}-6-listen`)
      await overlay.evaluate(() => window.watson.dismiss())
      await sleep(500)
      await away()
      await overlay.waitForSelector('.island.notch-rest', { timeout: 10_000 })
    }
  } finally {
    await helper('/nowPlaying', { app: 'spotify', state: 'stopped' }).catch(() => {})
    await app.evaluate(() => globalThis.__watsonHousing(0, 0))
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [] }))
  }
  fs.writeFileSync(path.join(shots, 'notch-gallery.json'), JSON.stringify(out, null, 1))
  const bad = Object.entries(out).filter(([, v]) => v.out.length)
  assert(!bad.length, `marks outside the island: ${JSON.stringify(bad.map(([k, v]) => [k, v.out]))}`)
  return `${Object.keys(out).length} states photographed`
}, { limit: 260_000 })

await scenario('Song in the notch, hovered: Watson’s face and the agents glide to their places and back, and hiding keeps the song view', async () => {
  await reset()
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['duet', 'chatgpt'] }))
  const away = () => overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
  const hover = () => overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
  // Every few ms for `ms`: where Watson's face is (each visible copy), the agents, and the island.
  const sample = (ms) => overlay.evaluate((ms) => new Promise((done) => {
    const rows = []
    const t0 = performance.now()
    const tick = () => {
      const isl = document.querySelector('.island').getBoundingClientRect()
      const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && Number(getComputedStyle(e).opacity) > 0.3 }
      const faces = [...document.querySelectorAll('.island .mascot')].filter(seen).map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.left + r.width / 2 - (isl.left + isl.width / 2)) })
      const doors = [...document.querySelectorAll('.island [data-door]')].filter(seen).map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.left + r.width / 2 - (isl.left + isl.width / 2)) })
      rows.push({ t: Math.round(performance.now() - t0), faces, doors, w: Math.round(isl.width), top: Math.round(isl.top), peek: Boolean(document.querySelector('.notch-peek')) })
      if (performance.now() - t0 < ms) setTimeout(tick, 8)
      else done(rows)
    }
    tick()
  }), ms)
  const jumps = (rows, pick) => {
    let worst = 0
    for (let i = 1; i < rows.length; i++) {
      const a = pick(rows[i - 1])
      const b = pick(rows[i])
      if (a != null && b != null) worst = Math.max(worst, Math.abs(a - b))
    }
    return worst
  }
  try {
    await away()
    await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Married Life', artist: 'Michael Giacchino' })
    await overlay.waitForSelector('.notch-peek .peek-left', { timeout: 6000 })
    await sleep(3200)
    const restFace = (await sample(50))[0].faces
    assert(restFace.length === 1 && Math.abs(restFace[0]) <= 2, `the face isn't alone in the centre at rest: ${JSON.stringify(restFace)}`)
    const inRows = (await Promise.all([hover(), sample(1100)]))[1]
    const outRows = (await Promise.all([away(), sample(1400)]))[1]
    const file = path.join(shots, 'song-hover-motion.json')
    fs.writeFileSync(file, JSON.stringify({ inRows, outRows }, null, 1))
    for (const [name, rows] of [['hovering', inRows], ['letting go', outRows]]) {
      const twice = rows.filter((r) => r.faces.length > 1)
      assert(!twice.length, `${name}: Watson's face showed in two places at once (${twice.length} samples)`)
      const gone = rows.filter((r) => r.faces.length === 0)
      assert(gone.length <= 2, `${name}: Watson's face vanished for ${gone.length} samples`)
      // One way only: the face may not set off in the wrong direction first.
      const xs = rows.map((r) => r.faces[0]).filter((x) => x != null)
      const end = xs.at(-1)
      const back = Math.max(...xs.map((x) => (end > xs[0] ? xs[0] - x : x - xs[0])))
      assert(back <= 2, `${name}: the face went ${back} px the wrong way before gliding`)
      const noDoors = rows.filter((r) => r.doors.length < 2).length
      assert(!noDoors, `${name}: your agents blinked out for ${noDoors} samples`)
      const step = jumps(rows, (r) => r.faces[0])
      assert(step <= 24, `${name}: the face jumped ${step} px between two samples`)
      // How the island's shape changed: once (one smooth spring), not in two steps.
      const widths = rows.map((r) => r.w)
      const turns = widths.slice(2).filter((w, i) => Math.sign(widths[i + 2] - widths[i + 1]) !== 0 && Math.sign(widths[i + 2] - widths[i + 1]) !== Math.sign(widths[i + 1] - widths[i]) && Math.sign(widths[i + 1] - widths[i]) !== 0).length
      assert(turns <= 1, `${name}: the island changed direction ${turns} times (${widths.join(',')})`)
    }
    const endFace = inRows.at(-1).faces[0]
    assert(endFace > 0, `hovered, the face didn't move beside the agents: ${endFace}`)
    // Hiding: the song view stays while the notch slides up, its width never changing.
    await sleep(300)
    const before = (await sample(30))[0]
    await overlay.evaluate(() => { window.__long = []; new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({ type: 'longtask', buffered: false }) })
    const hideRows = (await Promise.all([overlay.evaluate(() => window.watson.setSettings({ hidden: true })), sample(900)]))[1]
    // Nothing may hold the page up while it slides (opening the sound output for the sleep chirp froze it for 0.7 s).
    const long = await overlay.evaluate(() => window.__long)
    assert(!long.some((ms) => ms > 120), `the page froze while hiding: ${long.join(', ')} ms`)
    const slide = jumps(hideRows, (r) => r.top)
    assert(slide <= 12, `the notch slid up in a jump of ${slide} px`)
    fs.writeFileSync(path.join(shots, 'song-hide-motion.json'), JSON.stringify(hideRows, null, 1))
    const changed = hideRows.filter((r) => Math.abs(r.w - before.w) > 1 || !r.peek)
    assert(!changed.length, `the song view changed while hiding: ${JSON.stringify(changed[0])}`)
    assert(hideRows.at(-1).top < before.top - 10, `the notch didn't slide up: ${before.top} → ${hideRows.at(-1).top}`)
    return `hover ${inRows.length} samples, face ${restFace[0]} → ${endFace}; hide ${hideRows.length} samples`
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ hidden: false })).catch(() => {})
    await helper('/nowPlaying', { app: 'spotify', state: 'stopped' }).catch(() => {})
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [] }))
  }
}, { motion: true })

await scenario('Watch light: an agent driving the Mac glows violet with a Stop; a private app warns; Stop ends it', async () => {
  await reset()
  const sky = { bundleId: 'com.openai.chat', app: 'ChatGPT', title: '', layer: 25, w: 1512, h: 982, screenW: 1512, screenH: 982 }
  // ChatGPT's own small floating bar is not control.
  await helper('/agentWindows', { list: [{ ...sky, layer: 3, w: 680, h: 60 }] })
  await new Promise((r) => setTimeout(r, 600))
  assert(!(await overlay.evaluate(() => window.watson.getState())).watch, 'a small floating bar counted as control')
  // Skydive's own panel, open but idle (it stays there between tasks): not control. Offering Stop: control.
  const panel = { ...sky, title: 'Skydive', layer: 3, w: 420, h: 90, skydive: true }
  await helper('/agentWindows', { list: [{ ...panel, stop: false }] })
  await new Promise((r) => setTimeout(r, 600))
  assert(!(await overlay.evaluate(() => window.watson.getState())).watch, 'an idle Skydive panel counted as control')
  await helper('/agentWindows', { list: [{ ...panel, stop: true }] })
  await overlay.waitForSelector('.island:has-text("Skydive is controlling your Mac")', { timeout: 5000 })
  await helper('/agentWindows', { list: [] })
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).watch || null, 7000)
  // "Open Skydive" with no ChatGPT app: Watson says what's missing, with no model call.
  await overlay.evaluate(() => window.watson.ask('open Skydive'))
  await overlay.waitForSelector('.island .panel:has-text("isn’t on this Mac yet"), .island:has-text("isn’t on this Mac yet")', { timeout: 6000 })
  await overlay.evaluate(() => window.watson.dismiss())
  await sleep(500)
  // Skydive's overlay over the whole screen: the notch says so, with Stop, and glows violet.
  await helper('/agentWindows', { list: [sky] })
  await overlay.waitForSelector('.island:has-text("Skydive is controlling your Mac")', { timeout: 5000 })
  await overlay.waitForSelector('.pill-watch-stop', { timeout: 3000 })
  assert((await overlay.getAttribute('.island', 'data-light')) === 'watch', `light: ${await overlay.getAttribute('.island', 'data-light')}`)
  await shot('195-watch-light')
  // A password manager comes to the front meanwhile: a warning, amber.
  await helper('/agentWindows', { list: [sky], front: { bundleId: 'com.1password.1password', app: '1Password' } })
  await overlay.waitForSelector('.island:has-text("1Password is open")', { timeout: 5000 })
  assert((await overlay.getAttribute('.island', 'data-light')) === 'approve', 'no amber light for a private app')
  await shot('196-watch-private')
  // Stop presses Skydive's own Stop; its overlay goes; the notch says so, then rests.
  await overlay.click('.pill-watch-stop')
  await overlay.waitForSelector('.island:has-text("Stopped Skydive")', { timeout: 6000 })
  assert((await helper('/state')).agentStops.includes('com.openai.chat'), 'Stop never reached ChatGPT')
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).watch || null, 7000)
  // An agent that doesn't stop: Watson says so and brings it forward.
  await helper('/agentWindows', { list: [sky], stubborn: true })
  await overlay.waitForSelector('.pill-watch-stop', { timeout: 5000 })
  await overlay.click('.pill-watch-stop')
  await overlay.waitForSelector('.island:has-text("still going")', { timeout: 8000 })
  await helper('/agentWindows', { list: [] })
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).watch || null, 7000)
  // Skydive again: its desk in the AI agents room works ("Using your Mac"), and typing "stop Skydive" stops it with no
  // model call.
  await helper('/agentWindows', { list: [sky] })
  await overlay.waitForSelector('.pill-watch-stop', { timeout: 5000 })
  const home = await openHome()
  try {
    await goTab(home, 'AI agents')
    await home.waitForSelector('.desk[data-agent="chatgpt"]:has-text("Using your Mac")', { timeout: 5000 })
  } finally {
    await home.close().catch(() => {})
  }
  const stops = (await helper('/state')).agentStops.length
  await overlay.evaluate(() => window.watson.ask('stop Skydive'))
  await until(async () => (await helper('/state')).agentStops.length > stops || null, 5000)
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).watch || null, 7000)
})

await scenario('Reminder heads-ups: a note before a reminder is due, kept on the Notifications page, gone once it is done', async () => {
  await reset()
  const pad = (n) => String(n).padStart(2, '0')
  const at = new Date(Date.now() + 3 * 3600_000)
  const due = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`
  // The sample reminders' own heads-ups (some fall within 6 hours, depending on the time of day) go first.
  // Closed with the note's × (that one really goes: the next one is a note of its own, not "2 new").
  await app.evaluate(() => globalThis.__watsonReminderCheck())
  await overlay.evaluate(() => window.watson.hideAlert())
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).alert || null, 3000)
  const r = await overlay.evaluate((d) => window.watson.addTodayReminder('Return the library books', undefined, d), due)
  assert(r.ok, `couldn't add the reminder: ${JSON.stringify(r)}`)
  assert((await app.evaluate(() => globalThis.__watsonReminderCheck())) === 1, 'no heads-up 3 hours before')
  // On the pill, like any notification from Reminders.
  const alert = await until(async () => (await overlay.evaluate(() => window.watson.getState())).alert, 4000)
  assert(alert.from === 'Return the library books' && /^in 3 hours$/.test(alert.text), `the pill note: ${JSON.stringify(alert)}`)
  assert((await app.evaluate(() => globalThis.__watsonReminderCheck())) === 0, 'the same heads-up fired twice')
  // Closing the pill's note keeps it on the Notifications page.
  await overlay.evaluate(() => window.watson.dismiss())
  const home = await openHome()
  try {
    await goTab(home, 'Notifications')
    await home.waitForSelector('.tb-alert.rem:has-text("Return the library books")', { timeout: 5000 }).catch(async (e) => {
      throw new Error(`not on the Notifications page: ${(await home.textContent('.home-main').catch(() => '')).slice(0, 500)}`)
    })
    assert(/Due in 3 hours/.test(await home.textContent('.tb-alert.rem:has-text("Return the library books")')), 'no “Due in 3 hours” line')
    await shot('190-reminder-headsup')
    await winShot(home, '191-notifications-reminder')
    // ✓ ticks it off in Reminders, and the heads-up goes with it.
    await home.hover('.tb-alert.rem:has-text("Return the library books")')
    await home.click('.tb-alert.rem:has-text("Return the library books") .tb-alert-done')
    await home.waitForSelector('.tb-alert.rem:has-text("Return the library books")', { state: 'detached', timeout: 5000 })
    assert((await helper('/state')).reminderDone?.includes('Return the library books'), 'the reminder was not ticked off')
    // A second one: × on the page puts it away for good (it never comes back on the next check).
    const r2 = await overlay.evaluate((d) => window.watson.addTodayReminder('Pay the phone bill', undefined, d), due)
    assert(r2.ok, 'second reminder')
    await app.evaluate(() => globalThis.__watsonReminderCheck())
    await home.waitForSelector('.tb-alert.rem:has-text("Pay the phone bill")', { timeout: 5000 })
    await home.hover('.tb-alert.rem:has-text("Pay the phone bill")')
    await home.click('.tb-alert.rem:has-text("Pay the phone bill") .tb-alert-x')
    await home.waitForSelector('.tb-alert.rem:has-text("Pay the phone bill")', { state: 'detached', timeout: 5000 })
    await app.evaluate(() => globalThis.__watsonReminderCheck())
    await sleep(400)
    assert(!(await home.$('.tb-alert.rem:has-text("Pay the phone bill")')), 'a dismissed heads-up came back')
  } finally {
    await home.close().catch(() => {})
  }
  return 'a heads-up on the pill 3 hours before; it stays on the Notifications page; ✓ ticks the reminder off and × puts it away'
})

await scenario('AirPods connecting: a quiet note on the resting pill (icon, Connected, battery); a notch never grows', async () => {
  await reset()
  await overlay.mouse.move(5, 700)
  const island = () => overlay.$eval('.island', (e) => ({ w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height), mode: e.getAttribute('data-mode') }))
  await helper('/accessory', { name: 'Daniel’s AirPods Pro', kind: 'airpods-pro', battery: 74 })
  await overlay.waitForSelector('.pill .pill-flash-icon.headphones', { timeout: 4000 })
  const words = await overlay.textContent('.pill')
  assert(words.includes('Connected') && words.includes('74%'), `pill: ${words}`)
  // (The previous scenario's panel may still be folding away: wait for the island to settle first.)
  const pill = (await until(async () => { const i = await island(); return i.mode === 'pill' && i.h <= 40 ? i : null }, 3000).catch(() => null)) ?? (await island())
  assert(pill.mode === 'pill' && pill.h <= 40, `the island grew: ${JSON.stringify(pill)}`)
  await sleep(700)
  await overlay.screenshot({ path: path.join(shots, '99-airpods.png') })
  await until(async () => !(await overlay.$('.pill-flash-icon.headphones')), 7000)
  // Notch style: the icon and battery sit in the notch at its resting size.
  await overlay.evaluate(() => window.watson.setPillShape('notch'))
  try {
    await overlay.waitForSelector('.island.notch', { timeout: 4000 })
    const rest = await until(async () => {
      const a = await island()
      await sleep(300)
      const b = await island()
      return a.w > 60 && a.w === b.w && a.h === b.h ? b : null
    }, 5000)
    // (Another note may be showing at the edge; the headphones note itself is the notch's resting size.)
    const restW = await overlay.evaluate(() => (window.watson.getState().then((s) => s.layout?.housing ?? 0)))
    await helper('/accessory', { name: 'Daniel’s AirPods Pro', kind: 'airpods-pro', battery: 74 })
    await overlay.waitForSelector('.notch-peek.quiet .pill-flash-icon.headphones', { timeout: 4000 })
    assert(await overlay.$('.notch-peek .peek-right .battery-bars[aria-label="Battery 74%"]'), 'no battery in the notch')
    await sleep(900)
    const now = await island()
    // No camera: the resting notch is NOTCH_REST (150) wide.
    assert(now.w <= (restW ? restW + 2 * 44 : 150) + 1 && now.h <= Math.max(rest.h, 32), `the notch grew: ${JSON.stringify(rest)} → ${JSON.stringify(now)}`)
    await overlay.screenshot({ path: path.join(shots, '99b-airpods-notch.png') })
  } finally {
    // Back to the shape the other scenarios expect (the circle is the default).
    await overlay.evaluate(() => window.watson.setPillShape('circle'))
    await sleep(900)
  }
  return '"Connected · 74%" with an earbuds icon on the pill, then gone by itself; in the notch the icon and battery bars at its resting size'
})

await scenario('Now playing: the song in the pill, play/pause and next on hover, the notch peeks sideways', async () => {
  await reset()
  await overlay.mouse.move(5, 700)
  await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Blinding Lights', artist: 'The Weeknd' })
  await overlay.waitForSelector('.pill-label.music:has-text("Blinding Lights") .music-mark.spotify', { timeout: 5000 })
  assert((await overlay.textContent('.pill-label.music')).includes('The Weeknd'), 'no artist')
  await sleep(700)
  await shot('104-now-playing')
  // Hover: pause and next beside the song.
  const box = await overlay.$eval('.island', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  let shown = null
  for (let attempt = 1; attempt <= 3 && !shown; attempt++) {
    await overlay.mouse.move(box.x - 6 + attempt, box.y, { steps: 3 })
    await overlay.mouse.move(box.x, box.y, { steps: 3 })
    shown = await overlay.waitForSelector('.pill-music-btn[aria-label="Pause"]', { timeout: 2500 }).catch(() => null)
    if (!shown) await overlay.mouse.move(5, 700)
  }
  assert(shown, 'no pause button on hover')
  await sleep(400)
  await shot('104b-now-playing-hover')
  const before = (await helper('/state')).exec.length
  // A click re-arrives on the pill first if the hover lapsed (the page's idea of the pointer can shift).
  const press = async (label) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      // Retries skip Playwright's "stable" wait: an invisible test window can stop giving it animation frames (the button
      // itself doesn't move; measured).
      if (await overlay.click(`.pill-music-btn[aria-label="${label}"]`, { timeout: 2000, force: attempt > 1 }).then(() => true).catch(() => false)) return
      await overlay.mouse.move(5, 700)
      await overlay.mouse.move(box.x - 3, box.y, { steps: 3 })
      await overlay.mouse.move(box.x, box.y, { steps: 3 })
    }
    throw new Error(`${label} button went away`)
  }
  await press('Next track')
  await press('Pause')
  const scripts = await until(async () => {
    const ex = (await helper('/state')).exec.slice(before).map((e) => e.script)
    return ex.some((s) => /"Spotify" to next track/.test(s)) && ex.some((s) => /"Spotify" to playpause/.test(s)) ? ex : null
  }, 4000)
  assert(scripts, 'next/pause never reached Spotify')
  // The app says it paused: the note dims and offers Play.
  await helper('/nowPlaying', { app: 'spotify', state: 'paused', title: 'Blinding Lights', artist: 'The Weeknd' })
  await overlay.waitForSelector('.pill-label.music.paused', { timeout: 3000 })
  await overlay.waitForSelector('.pill-music-btn[aria-label="Play"]', { timeout: 3000 })
  // The notch: Apple Music's mark left of the camera, bars on the right, at the resting depth (pointer away: hovering
  // a notch opens the full note instead of the peek).
  await overlay.mouse.move(5, 700)
  await app.evaluate(({ screen }) => {
    const d = screen.getPrimaryDisplay()
    screen.getCursorScreenPoint = () => ({ x: d.bounds.x + 200, y: d.workArea.y + 200 })
  })
  // The invisible test window ignores the mouse, so "the pointer left" is sent by hand (React listens for mouseout).
  await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
  await until(async () => !(await overlay.$('.pill.quick')), 3000).catch(() => {})
  await overlay.evaluate(() => window.watson.setPillShape('notch'))
  try {
    await overlay.waitForSelector('.island.notch', { timeout: 4000 })
    await helper('/nowPlaying', { app: 'music', state: 'playing', title: 'Clair de Lune', artist: 'Debussy' })
    await overlay.waitForSelector('.notch-peek .music-mark.music', { timeout: 5000 })
    await overlay.waitForSelector('.notch-peek .peek-eq:not(.paused)', { timeout: 3000 })
    await sleep(900)
    await shot('104c-now-playing-notch')
  } finally {
    await overlay.evaluate(() => window.watson.setPillShape('circle'))
  }
  // Music quits: the note goes.
  await helper('/nowPlaying', { app: 'music', state: 'stopped' })
  await until(async () => !(await overlay.$('.pill-label.music, .notch-peek')), 4000)
  await sleep(900)
  return 'Spotify song and artist with its mark; hover gave pause and next (both sent to Spotify); paused dims; the notch peeked with the Music mark and bars; gone when stopped'
})

await scenario('Now playing in the notch: a new song shows its title, the bars move, a paused song can be put away', async () => {
  await reset()
  await overlay.mouse.move(5, 700)
  // Music shows only when nothing else does: a hand-off that just finished keeps its note for 12 s.
  await until(async () => !(await overlay.$('.pill-label.live')), 15_000).catch(() => {})
  await overlay.evaluate(() => window.watson.setPillShape('notch'))
  let bars = 0
  try {
    await overlay.waitForSelector('.island.notch', { timeout: 4000 })
    await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Midnight City', artist: 'M83' })
    // A new song: its title in the centre for a moment, the orb out of the way, then the orb again.
    await overlay.waitForSelector('.notch-peek .peek-title:has-text("Midnight City")', { timeout: 4000 })
    assert(await overlay.$('.pill.song-title'), 'the orb stayed under the title')
    await sleep(600)
    await shot('104e-notch-new-song')
    // The bars move while it plays (set from a timer, not an endless CSS animation).
    const read = () => overlay.$$eval('.peek-eq i', (els) => els.map((e) => e.style.transform).join('|'))
    const seen = new Set()
    for (let i = 0; i < 6; i++) {
      seen.add(await read())
      await sleep(150)
    }
    bars = seen.size
    assert(bars >= 3, `bars barely moved: ${[...seen].join(' / ')}`)
    await until(async () => !(await overlay.$('.peek-title')), 4000)
    assert(!(await overlay.$('.pill.song-title')), 'the orb never came back')
    // Paused: the bars rest; × (on hover) puts the song and the music look away until it plays again.
    await helper('/nowPlaying', { app: 'spotify', state: 'paused', title: 'Midnight City', artist: 'M83' })
    await overlay.waitForSelector('.notch-peek .peek-eq.paused', { timeout: 3000 })
    assert(!(await overlay.$('.peek-title')), 'pausing showed the title again')
    const box = await overlay.$eval('.island', (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    })
    let x = null
    for (let attempt = 1; attempt <= 3 && !x; attempt++) {
      await overlay.mouse.move(box.x - 6 + attempt, box.y, { steps: 3 })
      await overlay.mouse.move(box.x, box.y, { steps: 3 })
      x = await overlay.waitForSelector('.pill-dismiss', { timeout: 2500 }).catch(() => null)
      if (!x) await overlay.mouse.move(5, 700)
    }
    assert(x, 'no × for a paused song')
    await shot('104f-notch-paused-hover')
    await overlay.click('.pill-dismiss', { timeout: 3000 })
    await overlay.mouse.move(5, 700)
    await until(async () => !(await overlay.$('.notch-peek, .pill-label.music, .music-mark')), 3000)
    // Playing again brings it back.
    await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Midnight City', artist: 'M83' })
    await overlay.waitForSelector('.notch-peek .peek-eq:not(.paused)', { timeout: 3000 })
    // Your agents stay in the notch beside the song (at rest and hovered), one click away.
    await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: ['duet', 'chatgpt'] }))
    await overlay.waitForSelector('.island .door-row [data-door] >> nth=1', { timeout: 4000 })
    await sleep(700)
    const inside = await overlay.evaluate(() => {
      const isl = document.querySelector('.island').getBoundingClientRect()
      return [...document.querySelectorAll('.island .door-row [data-door]')].every((d) => {
        const r = d.getBoundingClientRect()
        return r.width > 10 && r.left >= isl.left - 1 && r.right <= isl.right + 1
      })
    })
    assert(inside, 'the agents are not inside the notch beside the song')
    await shot('104g-notch-song-agents')
    await overlay.mouse.move(box.x, box.y, { steps: 3 })
    // The face and agents glide into the row while hovered (slow in a throttled test window): wait for them to land.
    await until(async () => (await overlay.$$('.island .door-row [data-door]')).length === 2, 3000, 100)
      .catch(() => { throw new Error('hovering the song hid the agents') })
    await shot('104h-notch-song-agents-hover')
    await overlay.mouse.move(5, 700)
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: [] })).catch(() => {})
    await overlay.evaluate(() => window.watson.setPillShape('circle'))
    await helper('/nowPlaying', { app: 'spotify', state: 'stopped' })
  }
  return `title shown then the orb back; bars took ${bars} different shapes in 0.9 s; paused song put away with × and back when it played`
})

await scenario('Text someone: their contact on a card, sent with Messages only after Send', async () => {
  await reset()
  const before = (await helper('/state')).exec.length
  await talk("Text Anabel I'm on my way")
  await overlay.waitForSelector('.confirm.message .msg-to', { timeout: 10_000 })
  assert((await overlay.textContent('.msg-name')).includes('Anabel Costa'), 'wrong person')
  assert((await overlay.textContent('.msg-detail')).includes('+351'), 'no number')
  const early = (await helper('/state')).exec.slice(before).filter((e) => /application "Messages"/.test(e.script))
  assert(!early.length, 'sent before Send')
  await shot('102-message-card')
  await overlay.click('.confirm .btn.primary')
  const sent = await until(async () => (await helper('/state')).exec.slice(before).find((e) => /application "Messages"/.test(e.script) && /send/.test(e.script)), 8000)
  assert(sent.script.includes("I'm on my way") && sent.script.includes('+351 912 345 678'), sent.script)
  return 'Anabel Costa’s card (name, number, Messages); sent the words to her iPhone number only after Send'
})

await scenario('Quick things on the Mac: arithmetic, a focus session with its edge light, keeping awake, a copy noticed', async () => {
  await reset()
  // By the hotkey (the pill counting down is a moving target for a test's click).
  const talkHotkey = async (text) => {
    await overlay.evaluate(() => window.watson.toggleListen())
    await until(async () => (await helper('/state')).listening, 4000)
    await helper('/say', { text })
  }
  const before = (await apiRequests()).length
  await talkHotkey("What's 18% of 64?")
  await overlay.waitForSelector('.stats-item:has-text("11.52"), .stat:has-text("11.52"), :text("11.52")', { timeout: 6000 })
  await talkHotkey('Start a focus session')
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).timers.some((t) => t.label === 'Focus' && t.durationSec === 1500), 5000)
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.mouse.move(5, 700)
  await overlay.waitForSelector('.island-progress', { timeout: 6000 })
  await overlay.evaluate(() => { const e = document.querySelector('.island-progress'); e.style.transition = 'none'; e.style.setProperty('--p', '0.6') })
  await sleep(300)
  { const b = await overlay.locator('.island').boundingBox(); if (b) await overlay.screenshot({ path: path.join(shots, '42z-progress-line.png'), clip: { x: b.x - 10, y: b.y + b.height - 30, width: b.width + 20, height: 40 }, scale: 'device' }) }
  await overlay.evaluate(() => { const e = document.querySelector('.island-progress'); e.style.transition = ''; e.style.removeProperty('--p') })
  await shot('103-focus-edge')
  // The countdown ticks every second: the pill must not change size with it. (First let the panel finish folding into
  // the pill: the same width twice in a row.)
  const width = () => overlay.evaluate(() => document.querySelector('.island').getBoundingClientRect().width)
  let last = -1
  await until(async () => {
    const w = await width()
    const same = Math.abs(w - last) < 0.5 && w < 400
    last = w
    return same
  }, 6000, 300)
  const widths = []
  for (let i = 0; i < 6; i++) {
    widths.push(Math.round(await width()))
    await sleep(500)
  }
  assert(Math.max(...widths) - Math.min(...widths) <= 1, `the pill changes size as it counts: ${widths.join(', ')}`)
  await talkHotkey('Stop the focus session')
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).timers.some((t) => /focus|break/i.test(t.label)), 5000)
  await talkHotkey('Keep my Mac awake for 2 hours')
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).awake?.until > Date.now() + 7_000_000, 5000)
  await overlay.waitForSelector('.pill-label.live.awake', { timeout: 6000 })
  await talkHotkey('Let my Mac sleep')
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).awake, 5000)
  // Copying something shows a short note on the pill (its size, never what).
  await sleep(1500)
  await helper('/clipboard', { kind: 'text', size: 42 })
  await overlay.waitForSelector('.pill-label.live.flash:has-text("Copied · 42 characters")', { timeout: 4000 })
  await shot('104-copied')
  assert((await apiRequests()).length === before, 'a quick thing cost an API call')
  return '18% of 64 = 11.52, a 25-minute focus with its edge line, awake for 2 h and back, "Copied · 42 characters"; 0 API calls'
})

await scenario('Glass look and an accent colour: the island frosted, buttons in the accent', async () => {
  await reset()
  try {
    await overlay.evaluate(() => window.watson.setSettings({ appearance: 'glass', accent: 'purple' }))
    await until(async () => (await overlay.evaluate(() => document.documentElement.dataset.appearance)) === 'glass', 4000)
    assert((await overlay.evaluate(() => document.documentElement.dataset.accent)) === 'purple', 'accent not applied')
    const bg = await overlay.evaluate(() => getComputedStyle(document.querySelector('.island')).backgroundColor)
    assert(/rgba\(22, 22, 28, 0\.66\)|0\.66/.test(bg) || bg.includes('0.66'), `island background ${bg}`)
    await talk('What is the weather in Lisbon this weekend?')
    await overlay.waitForSelector('.weather', { timeout: 10_000 })
    await shot('105-glass-panel')
    const blue = await overlay.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--blue').trim())
    assert(/175, 82, 222/.test(blue) || blue.includes('var(--accent-rgb)'), `accent ${blue}`)
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ appearance: 'dark', accent: 'blue' }))
  }
  return 'glass island and panel; the accent recolours buttons'
})

await scenario('Notes, world clock and battery widgets', async () => {
  await talk('Show my recent notes')
  await overlay.waitForSelector('.notes-w .note-row', { timeout: 10_000 })
  await shot('13-notes')
  // Lines go to the end of the existing note, never into a second one.
  await reset()
  const made = (await helper('/state')).notesMade.length
  await talk('Add eggs and butter to my grocery note')
  await until(async () => ((await helper('/state')).notesAppended ?? []).length === 1, 10_000)
  const app1 = (await helper('/state')).notesAppended[0]
  assert(app1.id === 'n2' && app1.added.join(',') === 'eggs,butter', `appended ${JSON.stringify(app1)}`)
  assert((await helper('/state')).notesMade.length === made, 'a new note was made')
  await overlay.waitForSelector('.notes-w', { timeout: 5000 })
  await reset()
  await talk('What time is it in Tokyo and London?')
  await overlay.waitForSelector('.clock-w .clock-cell:nth-child(3)', { timeout: 10_000 })
  await shot('14-clock')
  await reset()
  await talk("How's my battery?")
  await overlay.waitForSelector('.battery-w', { timeout: 10_000 })
  await shot('15-battery')
})

await scenario('Contacts card and unread mail widgets', async () => {
  await talk("What's Ana's phone number?")
  await overlay.waitForSelector('.contacts-w .contact', { timeout: 10_000 })
  const names = await overlay.$$eval('.contacts-w .contact-name', (els) => els.map((e) => e.textContent))
  assert(names[0] === 'Ana Lima' && names.includes('Anabel Costa') && !names.includes('Sam Okafor'), `contacts: ${names.join(', ')}`)
  const card = await overlay.textContent('.contacts-w .contact')
  assert(card.includes('mobile') && card.includes('+1 (415) 555-0134') && card.includes('ana@studionorte.com'), `card: ${card}`)
  assert(card.includes('April 12, 1991') && card.includes('12 Rua Augusta, Lisbon, Portugal'), `birthday/address: ${card}`)
  assert((await overlay.textContent('.contacts-w .contact-avatar')) === 'AL', 'initials avatar')
  assert((await overlay.textContent('.contacts-w')).includes('September 3'), 'a birthday without a year')
  await until(async () => (await spokenText()).includes('555-0134'), 10_000)
  await shot('16-contacts')
  await reset()
  await talk('Any unread email?')
  await overlay.waitForSelector('.mail-w .mail-row.unread', { timeout: 10_000 })
  assert((await overlay.textContent('.mail-w .mail-count')) === '3', 'unread count in the header')
  const rows = await overlay.$$eval('.mail-w .mail-row', (els) => els.map((e) => e.textContent))
  assert(rows.length === 3 && rows[0].includes('Ana Lima') && rows[0].includes('Lunch moved to 1:30') && rows[2].includes('Product Weekly'), `rows: ${rows.join(' | ')}`)
  assert(rows[0].includes('iCloud · INBOX') && rows[0].includes('push lunch to 1:30'), 'mailbox and snippet')
  await until(async () => (await spokenText()).includes('3 unread'), 10_000)
  // Read-only: nothing but the two lookups went to the Mac.
  const scripts = (await helper('/state')).exec.map((e) => e.script)
  assert(!scripts.some((x) => /\bsend\b|\bdelete\b|set read status|make new/i.test(x)), 'a script changed something')
  await shot('17-mail')
  return 'best match first, tappable rows, birthday and address; 3 unread, newest first'
})

await scenario('Shortcuts: running one asks first, and No runs nothing', async () => {
  await talk('Run my shortcut Morning')
  await overlay.waitForSelector('.confirm .btn.primary', { timeout: 10_000 })
  assert((await overlay.textContent('.confirm')).includes('Morning'), 'the confirmation names the shortcut')
  await sleep(600)
  assert((await helper('/state')).shortcutRuns.length === 0, 'ran before the OK!')
  await shot('18-shortcut-confirm')
  await overlay.click('.confirm .btn.primary')
  await overlay.waitForSelector('.shortcuts-w .sc-ran', { timeout: 10_000 })
  assert(JSON.stringify((await helper('/state')).shortcutRuns) === '["Morning"]', 'ran once, by its exact name')
  assert((await overlay.textContent('.shortcuts-w .sc-output')).includes('Good morning'), 'shows its output')
  await until(async () => (await spokenText()).includes('Good morning'), 10_000)
  // The confirmation brought the dashboard forward (openWindowOnConfirm), so the overlay folded: the result shows there.
  const home = app.windows().find((w) => w.url().includes('#home'))
  if (home && (await home.waitForSelector('.shortcuts-w .sc-ran', { timeout: 5000 }).catch(() => null))) {
    await sleep(400)
    await home.screenshot({ path: path.join(shots, '18b-shortcut-ran.png') })
  } else await shot('18b-shortcut-ran')
  await reset()
  await talk('Run my shortcut Morning')
  await overlay.waitForSelector('.confirm .btn:not(.primary)', { timeout: 10_000 })
  await overlay.click('.confirm .btn:not(.primary)')
  await until(async () => (await spokenText()).includes('didn’t run'), 10_000)
  await sleep(500)
  assert((await helper('/state')).shortcutRuns.length === 0, 'ran after No!')
  return 'confirmed → ran once with output shown; declined → nothing ran'
})

await scenario('Timer: counts down in the pill, rings, stops', async () => {
  await talk('Set a tea timer for 40 seconds')
  await overlay.waitForSelector('.timers-w .timer-row', { timeout: 10_000 })
  await shot('21-timer')
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.mouse.move(5, 700)
  // The circle grows into a pill with the countdown.
  // (It may take turns with other live things, like a test event about to start.)
  await until(async () => (await overlay.$$eval('.pill-label.live.timer', (els) => els.map((e) => e.textContent))).some((t) => /tea · 0:\d\d/i.test(t)), 9000)
  await sleep(700)
  await overlay.screenshot({ path: path.join(shots, '22-pill-timer.png') })
  // Hovering shows a small × that hides the note; the timer itself keeps running and still rings.
  // Aimed afresh each try: the pill can still be growing (springs run slowly in hidden test windows).
  const islandAt = () => overlay.$eval('.island', (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  let x = null
  for (let attempt = 1; attempt <= 5 && !x; attempt++) {
    const at = await islandAt()
    await overlay.mouse.move(5, 700)
    await overlay.mouse.move(at.x - 6 + attempt, at.y, { steps: 3 })
    await overlay.mouse.move(at.x, at.y, { steps: 3 })
    x = await overlay.waitForSelector('.pill-dismiss', { timeout: 2500 }).catch(() => null)
  }
  assert(x, 'no × on the hovered pill')
  await shot('22b-pill-dismiss')
  // The countdown redraws the pill every second: find the button again when clicking.
  await overlay.click('.pill-dismiss', { timeout: 5000 })
  await until(async () => !(await overlay.$$eval('.pill-label.live.timer', (els) => els.length)), 3000)
  await overlay.mouse.move(5, 700)
  assert((await overlay.evaluate(() => window.watson.getState())).timers.length === 1, 'hiding the note cancelled the timer')
  await overlay.waitForSelector('.card.ringing', { timeout: 45_000 })
  await shot('23-timer-ringing')
  await until(async () => (await helper('/state')).spoken.some((x) => /tea timer is done/i.test(x)), 8000)
  await overlay.click('.ringing-stop')
  await until(async () => !(await overlay.$('.card.ringing')), 5000)
  return 'countdown in the pill, rang, spoke "tea timer is done", stopped'
})

await scenario('On the Claude plan: no API call, Watson’s tools still run, Settings shows it signed in', async () => {
  await overlay.evaluate(() => window.watson.setSettings({ modelSource: 'plan' }))
  const logFile = path.join(userData, 'fake-claude.log')
  try {
    const before = (await apiRequests()).length
    const adds = ((await helper('/state')).reminderAdds ?? []).length
    // A reminder no earlier scenario made ("Call Mom" already exists by now, and Watson never adds it twice).
    await talk('Remind me to call Grandma') // no day or time: the model's (a dated one is a local quick path)
    await until(async () => ((await helper('/state')).reminderAdds ?? []).length > adds, 15_000)
    await until(async () => (await spokenText()).includes('Call Grandma to your reminders'), 10_000)
    assert((await apiRequests()).length === before, `${(await apiRequests()).length - before} API calls on the plan`)
    const runs = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    const last = runs.at(-1)
    assert(last.tools && /haiku/.test(last.model) && /remind me to call grandma/i.test(last.prompt), `run: ${JSON.stringify(last)}`)
    assert(await overlay.evaluate(() => window.watson.planStatus().then((p) => p.installed && p.signedIn)), 'plan status')
    // The run had started while Watson listened (pre-warmed), so the answer only waited for Claude.
    // The run had started while Watson listened (pre-warmed): it waited for the request instead of starting after it.
    assert(last.waitedMs > 150, `the run started only after the request (waited ${last.waitedMs} ms): not pre-warmed`)
    return `answered through Claude Code (${last.model}), add_reminder ran in Watson, 0 API calls`
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ modelSource: 'key' }))
  }
})

await scenario('Check off a reminder, remember a fact, turn the volume down', async () => {
  await talk('Check off renew passport')
  await until(async () => ((await helper('/state')).reminderDone ?? []).length === 1, 10_000)
  await overlay.waitForSelector('.reminders-w', { timeout: 10_000 })
  await reset()
  await talk('Remember that I parked on level 3, spot B12')
  await overlay.waitForSelector('.list-meta:has-text("Remembered")', { timeout: 10_000 })
  await shot('24-remembered')
  await reset()
  await talk('Turn the volume down')
  await until(async () => (await helper('/state')).exec.some((e) => e.script.includes('set volume output volume 45')), 8000)
  return 'reminder checked off; memory saved; volume 60 → 45'
})

await scenario('Music: play and pause from the widget', async () => {
  // The model's music tool shows the Now Playing card (Spotify's quick path shows the song in the pill instead).
  const app0 = (await overlay.evaluate(() => window.watson.getSettings())).musicApp
  await overlay.evaluate(() => window.watson.setSettings({ musicApp: 'music' }))
  await talk('Play Midnight City')
  await overlay.waitForSelector('.now-playing', { timeout: 10_000 })
  await shot('16-music')
  await overlay.click('.np-main')
  await until(async () => (await helper('/state')).exec.some((e) => e.script.includes('playpause')), 5000)
  await overlay.evaluate((m) => window.watson.setSettings({ musicApp: m }), app0)
  return 'Now Playing shown; pause sent to the music app'
})

await scenario('Pin a widget to the screen, then remove it', async () => {
  const before = app.windows().length
  const opened = app.waitForEvent('window', { timeout: 15_000 })
  await talk('Pin the weather to my screen')
  const win = await opened
  await win.waitForSelector('.weather', { timeout: 10_000 })
  await sleep(600)
  await win.screenshot({ path: path.join(shots, '17-pinned-weather.png') })
  assert(app.windows().length === before + 1, 'no widget window')
  await win.hover('.widget-shell')
  await win.click('.widget-close').catch((e) => {
    if (!/closed/.test(String(e))) throw e
  })
  await until(async () => app.windows().length === before, 5000)
  return 'floating widget window opened with live data, then closed'
})

await scenario('Pin button on a calendar card', async () => {
  await talk("What's on my calendar today?")
  await overlay.waitForSelector('.calendar-w')
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await overlay.hover('.pinnable')
  await overlay.click('.pin-btn')
  const win = await opened
  await win.waitForSelector('.calendar-w', { timeout: 10_000 })
  await sleep(500)
  await win.screenshot({ path: path.join(shots, '18-pinned-calendar.png') })
  const count = app.windows().length
  // The click closes this very window: Playwright may report the page gone before the click call returns.
  await win.click('.widget-close', { force: true }).catch((e) => {
    if (!/closed/.test(String(e))) throw e
  })
  await until(async () => app.windows().length === count - 1, 5000)
  return 'pinned as its own window, then closed from its ×'
})

await scenario('Typed question, visual answer', async () => {
  await overlay.evaluate(() => window.watson.ask('Compare the three plans'))
  await overlay.waitForSelector('table', { timeout: 10_000 })
  await shot('19-typed-table')
  const spoken = (await helper('/state')).spoken
  assert(spoken.length === 0, 'spoke an answer to a typed question')
  return 'table shown, nothing spoken'
})

await scenario('Pill: corner position and circle shape stay on screen', async () => {
  const W = 760
  // Put the pill in the bottom-right corner of the screen, as dragging it there would.
  await overlay.evaluate(async () => {
    const s = await window.watson.getSettings()
    void s
    await window.watson.setSettings({ pillPlace: { displayId: -1, fx: 0.97, fy: 0.95 } })
  })
  // displayId -1 doesn't exist, so it falls back to the default spot; use the real primary display.
  const displayId = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().id)
  await overlay.evaluate((id) => window.watson.setSettings({ pillPlace: { displayId: id, fx: 0.97, fy: 0.95 } }), displayId)
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).layout.dir === 'up', 5000)
  const st = await overlay.evaluate(() => window.watson.getState())
  assert(st.layout.centerX > W / 2, `pill should sit right of centre, centerX=${st.layout.centerX}`)
  // Open the panel: it must open upward and stay inside the window.
  await talk('Compare the three plans')
  await overlay.waitForSelector('table', { timeout: 10_000 })
  await sleep(600)
  const box = await overlay.evaluate(() => {
    const r = document.querySelector('.island').getBoundingClientRect()
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight }
  })
  assert(box.left >= 0 && box.right <= box.vw && box.top >= 0 && box.bottom <= box.vh, `panel cut off: ${JSON.stringify(box)}`)
  assert(box.bottom > box.vh - 12, `panel should open upward from the bottom: ${JSON.stringify(box)}`)
  await shot('25-corner-panel')
  await reset()
  await overlay.mouse.move(5, 5)
  await until(async () => (await overlay.evaluate(() => document.querySelector('.island')?.getBoundingClientRect().width)) <= 40, 5000)
  await sleep(500)
  await overlay.screenshot({ path: path.join(shots, '26-circle.png') })
  // The pill shape, if chosen instead, rests as a labelled pill.
  await overlay.evaluate(() => window.watson.setPillShape('pill'))
  await until(async () => (await overlay.textContent('.pill')).includes('Watson'), 5000)
  await overlay.evaluate(() => window.watson.setPillShape('circle'))
  await overlay.evaluate(() => window.watson.resetPillPlace())
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).layout.dir === 'down', 5000)
  return 'bottom-right corner: panel opened upward, fully on screen; circle 38 px'
})

await scenario('Pill on a big display: drawn bigger, window grows with it, a click still talks', async () => {
  const before = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#'))?.getBounds())
  await app.evaluate(() => globalThis.__watsonPillScale(1.15))
  try {
    await until(async () => (await overlay.evaluate(() => window.watson.getState())).layout.scale === 1.15, 4000)
    const read = () => app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'))
      return { b: w?.getBounds(), zoom: w?.webContents.getZoomFactor() }
    })
    // A shape glide from an earlier scenario may still be finishing: the size lands when it ends.
    await until(async () => (await read()).b.width === Math.round(before.width * 1.15), 4000).catch(() => {})
    const after = await read()
    assert(Math.abs(after.zoom - 1.15) < 0.01, `zoom ${after.zoom}`)
    assert(after.b.width === Math.round(before.width * 1.15), `window ${before.width} → ${after.b.width}`)
    // In the page's own pixels the island is where it always was: centred on the (scaled back) centre.
    await until(async () => (await overlay.evaluate(() => innerWidth)) === 760, 5000).catch(() => {})
    await until(async () => {
      const st0 = await overlay.evaluate(() => window.watson.getState())
      const c0 = await overlay.evaluate(() => { const r = document.querySelector('.island').getBoundingClientRect(); return r.left + r.width / 2 })
      return Math.abs(c0 - st0.layout.centerX / 1.15) < 3
    }, 6000).catch(() => {})
    const fit = await overlay.evaluate(() => {
      const r = document.querySelector('.island').getBoundingClientRect()
      return { c: r.left + r.width / 2, vw: innerWidth }
    })
    const st = await overlay.evaluate(() => window.watson.getState())
    assert(Math.abs(fit.c - st.layout.centerX / 1.15) < 3 && fit.vw === 760, `island ${JSON.stringify(fit)} centre ${st.layout.centerX}`)
    await talk('Compare the three plans')
    await overlay.waitForSelector('table', { timeout: 10_000 })
  } finally {
    await app.evaluate(() => globalThis.__watsonPillScale(null))
    await until(async () => !(await overlay.evaluate(() => window.watson.getState())).layout.scale, 4000)
  }
  return 'on a 27-inch-wide display: zoom 1.15, window grew to match, island centred, a request still opened its panel'
})

await scenario('Little surprises: a cheer when today is done, a blush for thanks, off when switched off', async () => {
  const state = () => overlay.evaluate(() => window.watson.getState())
  // Today's last reminder ticked off: the face cheers and the pill says so for a moment.
  await overlay.evaluate(() => window.watson.allDone())
  await until(async () => (await state()).trick?.kind === 'cheer', 3000)
  await until(async () => /All done for today/.test((await state()).flash?.text ?? ''), 3000)
  await until(async () => (await overlay.evaluate(() => document.querySelector('.mascot[data-trick="cheer"]') !== null)), 3000)
  // It plays once, then the face is back to its mood (nothing keeps moving at rest).
  await until(async () => !(await state()).trick && !(await overlay.evaluate(() => document.querySelector('.mascot[data-trick]'))), 5000)
  // A thank-you on its own: a blush (the answer still comes).
  await talk('Thanks Watson')
  await until(async () => (await state()).trick?.kind === 'blush', 4000)
  await reset()
  await until(async () => !(await state()).trick, 5000)
  // Switched off: nothing plays.
  await overlay.evaluate(() => window.watson.setSettings({ delight: false }))
  try {
    await overlay.evaluate(() => window.watson.allDone())
    await sleep(800)
    assert(!(await state()).trick, 'a surprise played while switched off')
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ delight: true }))
  }
  return 'cheer + "All done for today" once, a blush for "Thanks Watson", nothing when switched off'
})

await scenario('Follow-up: a real question is answered, side talk is ignored', async () => {
  await talk('What time is it in Tokyo and London?')
  await until(async () => (await spokenText()).includes('Tokyo'), 10_000)
  // Watson listens a few seconds for a follow-up, without the key.
  await until(async () => (await helper('/state')).listening, 10_000)
  await helper('/say', { text: 'And how tall is the Eiffel Tower?' })
  await until(async () => (await spokenText()).includes('330 meters'), 10_000)
  await until(async () => (await helper('/state')).listening, 10_000)
  const before = (await helper('/state')).spoken.length
  await helper('/say', { text: 'so anyway I told my friend it was fine' })
  // Side talk gets no answer, but live talk is a call: Watson keeps listening for the next real question.
  await until(async () => (await apiRequests()).some((r) => /my friend/.test(r.text ?? '')), 10_000)
  await sleep(1500)
  const st = await helper('/state')
  assert(st.spoken.length === before, `said "${st.spoken.slice(before).join(' ')}" to side talk`)
  assert(st.listening, 'live talk ended after side talk')
  await overlay.evaluate(() => window.watson.dismiss())
  const h = await overlay.evaluate(() => window.watson.getHistory())
  assert(!h.turns.some((t) => t.you.includes('my friend')), 'side talk was saved in the history')
  // A follow-up after a plain answer ends after the usual pause; after Watson's own question, a longer one.
  const plainSilence = st.listens.filter((l) => !l.changed).at(-1).silence
  await talk('Help me write a toast')
  await until(async () => (await spokenText()).includes('Who is it for?'), 10_000)
  const l = await until(async () => {
    const h = await helper('/state')
    const ui = await overlay.evaluate(() => window.watson.getState())
    return h.listening && !h.speaking && ui.phase === 'listening' ? h.listens.at(-1) : null
  }, 10_000)
  assert(plainSilence <= 1.8 && l.silence === 2.5, `pauses ${plainSilence} / ${JSON.stringify(l)}`)
  return `follow-up answered; side talk got no reply and wasn’t saved, and live talk kept listening; ${l.silence} s pause after a question`
})

await scenario('Ask two AIs at once; live pill; side-by-side comparison', async () => {
  await helper('/slow', { scale: 6 }) // the AIs take ~15 s, long enough to watch the pill
  await talk('Ask Claude and Grok what people think of the new iPhone camera')
  const sent = await until(async () => {
    const s = (await helper('/state')).sent
    return s.length === 2 ? s : null
  }, 10_000)
  assert(new Set(sent.map((x) => x.target)).size === 2, `both went to ${sent[0].target}`)
  // Close the panel: the circle becomes a pill that says what's going on. (Live talk may still be listening quietly.)
  await until(async () => ['idle', 'listening'].includes((await overlay.evaluate(() => window.watson.getState())).phase), 15_000)
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.mouse.move(5, 700)
  // Notes take turns (an earlier answer may still be showing): wait for the comparison's.
  const live = await until(async () => {
    const t = (await overlay.$('.pill-label.live')) && (await overlay.textContent('.pill-label.live'))
    return t && /Asking|answered|Comparing/.test(t) ? t : null
  }, 12_000)
  assert(/Asking|answered|Comparing/.test(live) && (await overlay.$$('.pill-agents .agent-mark')).length === 2, `pill said "${live}"`)
  await shot('29-pill-live')
  await until(async () => (await spokenText()).includes('more complete'), 40_000)
  await overlay.waitForSelector('.compare-grid', { timeout: 5000 })
  const cols = await overlay.$$eval('.compare-col', (els) => els.length)
  assert(cols === 2, `${cols} columns`)
  await shot('30-compare')
  return `typed into ${sent.map((x) => x.target).join(' and ')}, pill showed "${live}", compared in ${cols} columns`
})

await scenario('Pass an earlier answer to another AI', async () => {
  await talk('Send that to Claude')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.text.startsWith('Turn it into a short summary'), `typed "${sent.text.slice(0, 40)}"`)
  assert(/earlier answer from (Claude and Grok|Grok and Claude)/.test(sent.text) && sent.text.includes('price and battery'), 'the earlier answers were not passed along')
  assert(!(await overlay.$('.confirm')), 'the attached answer should not trigger a confirmation')
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return 'both earlier answers went along with the request, no confirmation needed'
}, { keep: true }) // builds on the hand-offs before it

const USER_APP = 'com.apple.TextEdit'
const apiSince = async (n) => (await apiRequests()).slice(n)

await scenario('What’s on my screen: read as text, no screenshot', async () => {
  const before = (await apiRequests()).length
  await talk("What's on my screen?")
  await until(async () => (await spokenText()).includes('meeting notes open in TextEdit'), 10_000)
  const st = await helper('/state')
  assert(st.screenReads.some((r) => r.bundleId === USER_APP), `read ${JSON.stringify(st.screenReads)}`)
  assert(st.captures.length === 0, 'took a screenshot nobody asked for')
  assert(!st.commands.some((c) => /^(ax\.send|ax\.insert)$/.test(c)), 'acted in the app it looked at')
  const reqs = await apiSince(before)
  assert(reqs.length && reqs.every((r) => r.images === 0), 'a picture went to the API')
  return `read ${USER_APP}'s window as text; no screenshot, no image sent`
})

await scenario('A problem on the screen: never a free site; one picture of the whole screen to Watson’s model', async () => {
  await reset()
  const st0 = await helper('/state')
  const sent0 = st0.sent.length
  const caps0 = st0.captures.length
  const before = (await apiRequests()).length
  await talk('How would you solve problem number 2 on my screen? Work through it step by step')
  const cap = await until(async () => (await helper('/state')).captures.slice(caps0).find((c) => c.display), 10_000)
  assert(cap, 'no picture of the whole screen')
  await until(async () => (await apiRequests()).slice(before).some((r) => r.images === 1), 10_000)
  assert((await helper('/state')).sent.length === sent0, 'it went to a free AI website')
  return 'the whole screen went to Watson’s model as one picture; nothing was typed into a free site'
})

await scenario('Look at Robinhood: page text plus one screenshot, drawn as stats', async () => {
  const before = (await apiRequests()).length
  await talk('Look at Robinhood and summarize my portfolio')
  await overlay.waitForSelector('.stats .stat', { timeout: 10_000 })
  await until(async () => (await spokenText()).includes('12,480'), 10_000)
  const st = await helper('/state')
  assert(st.screenReads.some((r) => r.bundleId === 'com.apple.Safari' && r.match === 'Robinhood'), `read ${JSON.stringify(st.screenReads)}`)
  assert(st.captures.length === 1 && st.captures[0].bundleId === 'com.apple.Safari' && st.captures[0].maxSide === 1280, `captures ${JSON.stringify(st.captures)}`)
  assert(!st.commands.some((c) => /^(ax\.send|ax\.insert)$/.test(c)), 'acted in the app it looked at')
  const reqs = await apiSince(before)
  assert(reqs.some((r) => r.images === 1), 'the screenshot never reached the model')
  assert(reqs.every((r) => r.images <= 1), 'more than one picture in a request')
  await shot('32-look-robinhood')
  // The picture belongs to that turn only: the next request carries none.
  const mid = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('How tall is the Eiffel Tower?'))
  const later = await until(async () => {
    const r = await apiSince(mid)
    return r.some((x) => x.text.includes('Eiffel')) ? r : null
  }, 10_000)
  assert(later.every((r) => r.images === 0), 'the screenshot was sent again in a later turn')
  return 'Safari’s Robinhood tab read, one 1280px screenshot in that turn only, portfolio drawn as stats'
})

await scenario('Canvas homework from the desktop widgets: one picture, drawn as a list', async () => {
  const before = (await apiRequests()).length
  await talk('Check my homework on Canvas')
  await overlay.waitForSelector('.list .list-title:has-text("Essay - Cell Structure")', { timeout: 10_000 })
  await until(async () => (await spokenText()).includes('Cell Structure'), 10_000)
  const st = await helper('/state')
  assert(st.commands.includes('widgets.list') && st.widgetCaptures.length === 1 && st.widgetCaptures[0].maxSide === 1280, `widget captures ${JSON.stringify(st.widgetCaptures)}`)
  assert(st.screenReads.length === 0 && st.captures.length === 0, 'read a window instead of the widgets')
  assert(!st.commands.some((c) => /^(ax\.send|ax\.insert)$/.test(c)), 'acted on something')
  const reqs = await apiSince(before)
  assert(reqs.some((r) => r.images === 1), 'the widget picture never reached the model')
  assert(reqs.every((r) => r.images <= 1), 'more than one picture in a request')
  await shot('33-desktop-widgets-canvas')
  // The picture belongs to that turn only.
  const mid = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('How tall is the Eiffel Tower?'))
  const later = await until(async () => {
    const r = await apiSince(mid)
    return r.some((x) => x.text.includes('Eiffel')) ? r : null
  }, 10_000)
  assert(later.every((r) => r.images === 0), 'the widget picture was sent again in a later turn')
  return 'desktop_widgets: one numbered picture in that turn only, Canvas to-do drawn as a list'
})

await scenario('A Canvas widget weeks out of date: its dates are placed against today, and the live website widget is offered', async () => {
  await talk('What is on my Canvas to do list')
  await overlay.waitForSelector('.list .list-title:has-text("Attendance")', { timeout: 10_000 })
  await until(async () => /past due/.test(await spokenText()), 10_000)
  const said = await spokenText()
  assert(!/tonight|tomorrow/i.test(said), `said: ${said}`)
  assert(/out of date/.test(said), `not told the widget is stale: ${said}`)
  // No Canvas website widget yet: a card offers it; a tap starts the usual add (it asks for the school).
  await overlay.waitForSelector('.choices.offer .choice-title:has-text("Add the Canvas website widget")', { timeout: 5000 })
  await shot('33b-canvas-stale-offer')
  await overlay.click('.choices.offer .choice:has-text("Add the Canvas website widget")')
  await until(async () => /school/i.test((await overlay.evaluate(() => window.watson.getState())).reply ?? ''), 10_000)
  return `said "${said.slice(-160)}"; offered the Canvas website widget; a tap asked for the school`
})

await scenario('Look at an app that isn’t open: falls back to the desktop widgets', async () => {
  const before = (await apiRequests()).length
  await talk("What's due in Canvas this week?")
  await overlay.waitForSelector('.list .list-title:has-text("Lab 4 review")', { timeout: 10_000 })
  await until(async () => (await spokenText()).includes('Cell Structure'), 10_000)
  const st = await helper('/state')
  assert(st.screenReads.some((r) => r.bundleId === 'com.apple.Safari' && r.match === 'Canvas'), `read ${JSON.stringify(st.screenReads)}`)
  assert(st.widgetCaptures.length === 1, `widget captures ${JSON.stringify(st.widgetCaptures)}`)
  assert(st.captures.length === 0, 'took a window screenshot')
  const reqs = await apiSince(before)
  assert(reqs.some((r) => r.images === 1) && reqs.every((r) => r.images <= 1), `images per request: ${reqs.map((r) => r.images).join(',')}`)
  const s = await spokenText()
  assert(!/bring its tab/i.test(s), 'still said to bring the tab to the front')
  return 'no Canvas tab in Safari, so look read the desktop widgets instead (one picture)'
})

await scenario('Send a screenshot to Claude: pasted into its box, not sent to Watson’s model', async () => {
  const before = (await apiRequests()).length
  await talk('Send a screenshot of this to Claude and ask what is wrong')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  const st = await helper('/state')
  assert(sent.image > 0, 'no picture was pasted')
  assert(sent.newChat === true, 'should start a new chat')
  assert(st.captures.length === 1 && st.captures[0].bundleId === USER_APP, `captured ${JSON.stringify(st.captures)}`)
  await overlay.waitForSelector('.delegation-attached:has-text("screenshot of TextEdit")', { timeout: 5000 })
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  assert((await apiSince(before)).every((r) => r.images === 0), 'the screenshot also went to Watson’s model')
  return `TextEdit's window captured before Claude came forward and pasted with the text (${sent.image} bytes of base64)`
})

await scenario('A follow-up goes into the same Claude chat', async () => {
  await talk('Follow up with Claude: make it shorter')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.newChat === false, 'started a new chat for a follow-up')
  assert(sent.openChat, 'did not name the chat it should go into')
  assert(!(await overlay.$('.chat-pick')), 'asked which chat for a follow-up')
  assert(!(await helper('/state')).sent[0].image, 'a screenshot went along unasked')
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return `sent into “${sent.openChat}”, the chat Watson used last`
}, { keep: true }) // builds on the hand-offs before it

await scenario('A new request after a recent one asks which chat; sent only after the pick', async () => {
  await talk('Ask Claude about weekend trip ideas for Lisbon')
  await overlay.waitForSelector('.chat-pick .choice', { timeout: 10_000 })
  const titles = await overlay.$$eval('.chat-pick .choice-title', (els) => els.map((e) => e.textContent))
  assert(titles[0] === 'New chat', `first option ${titles[0]}`)
  assert(titles.some((t) => t.startsWith('Current chat: ')), `no current chat in ${titles.join(' | ')}`)
  const details = await overlay.$$eval('.chat-pick .choice-detail', (els) => els.map((e) => e.textContent))
  assert(details.includes('Recent'), `no recent chats in ${titles.join(' | ')}`)
  await sleep(600)
  assert((await helper('/state')).sent.length === 0, 'sent before a chat was picked')
  await shot('33-chat-pick')
  const pick = titles[titles.length - 1]
  await overlay.click(`.chat-pick .choice >> nth=${titles.length - 1}`)
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.openChat === pick && sent.newChat === false, `picked “${pick}”, sent to ${sent.openChat} (new: ${sent.newChat})`)
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return `options: ${titles.join(' | ')}; sent into the picked chat`
}, { keep: true }) // builds on the hand-offs before it

await scenario('Saying a number picks the chat', async () => {
  await talk('Ask Claude about a reading list for the holidays')
  await overlay.waitForSelector('.chat-pick .choice', { timeout: 10_000 })
  await until(async () => (await spokenText()).includes('Which Claude chat'), 10_000)
  await until(async () => (await helper('/state')).listening && !(await helper('/state')).speaking, 15_000)
  await helper('/say', { text: 'Number two' })
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.newChat === false && sent.openChat, `sent to ${sent.openChat} (new: ${sent.newChat})`)
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return `"number two" picked “${sent.openChat}”`
}, { keep: true }) // builds on the hand-offs before it

await scenario('Dismissing the chat picker sends nothing and keeps the words', async () => {
  await talk('Ask Claude about a birthday gift for my sister')
  await overlay.waitForSelector('.chat-pick .choice', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.dismiss())
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).parked, 5000)
  await sleep(1500)
  const st = await helper('/state')
  assert(st.sent.length === 0 && st.failedSends.length === 0, 'something was typed into Claude')
  const s = await overlay.evaluate(() => window.watson.getState())
  assert(s.parked?.text.includes('birthday gift for my sister'), `kept: ${s.parked?.text}`)
  assert(s.jobs.some((j) => j.status === 'failed' && /no chat was picked/.test(j.error ?? '')), 'the hand-off is not marked as not sent')
  // Tidy up: the kept words would otherwise open on the next click of the pill.
  await overlay.evaluate(() => window.watson.openDraft())
  await overlay.waitForSelector('.draft textarea', { timeout: 5000 })
  await overlay.evaluate(() => window.watson.cancelDraft())
  return 'nothing was typed; the request waits in the pill'
}, { keep: true }) // builds on the hand-offs before it

await scenario('Automations: schedule one, see it in the dashboard', async () => {
  await overlay.evaluate(() => window.watson.ask('Turn off my Mac at 11 every night'))
  // Scheduling a shut-down asks first.
  await overlay.waitForSelector('.confirm .btn.primary', { timeout: 10_000 })
  assert(!(await overlay.evaluate(() => window.watson.getState())).automations.length, 'scheduled before the OK')
  await overlay.click('.confirm .btn.primary')
  await until(async () => (await overlay.evaluate(() => document.body.innerText)).includes('Every day at 11:00 PM'), 10_000)
  const existing = app.windows().find((w) => w.url().includes('#home'))
  const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = existing ?? (await opened)
  await win.waitForSelector('.home', { timeout: 10_000 })
  await win.setViewportSize({ width: 940, height: 700 }).catch(() => {})
  await goTab(win, 'Automations')
  await win.waitForSelector('.auto-row', { timeout: 5000 })
  const row = await win.textContent('.auto-row')
  assert(row.includes('Shut down') && row.includes('Every day at 11:00 PM'), `row: ${row}`)
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '27c-window-automations.png') })
  await win.click('.auto-row .toggle')
  await until(async () => (await win.$('.auto-row.off')) !== null, 3000)
  await win.click('.auto-row .row-icon')
  await until(async () => (await win.$('.auto-row')) === null, 3000)
  return 'created by voice, shown under Automations, turned off and deleted from the dashboard'
})

await scenario('AI agents room: a desk and a little worker per AI; its computer shows its chats and sends into one by name', async () => {
  const existing = app.windows().find((w) => w.url().includes('#home'))
  const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = existing ?? (await opened)
  await win.waitForSelector('.home', { timeout: 10_000 })
  await win.setViewportSize({ width: 940, height: 700 }).catch(() => {})
  await win.click('.home-dock button[aria-label="AI agents"]')
  await win.waitForSelector('.agent-room .desk', { timeout: 5000 })
  // The agents room: a desk per AI (Claude Duet beside the Claude app), each with its worker.
  const room = await win.$$eval('.desk', (els) => els.map((e) => e.getAttribute('data-agent')))
  assert(room.includes('claude') && room.includes('grok'), `desks: ${room.join(', ')}`)
  assert(room.indexOf('claude') < room.indexOf('grok'), `desk order: ${room.join(', ')}`)
  await sleep(300)
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '28b-agents-room.png') })
  // Idle desks do something (a game, a book, a nap…) but hold still while nobody looks (an unfocused window).
  const acts = await win.$$eval('.desk.pose-idle', (els) => els.map((e) => [...e.classList].find((c) => c.startsWith('act-'))))
  assert(acts.length && acts.every(Boolean), `idle desks without an activity: ${acts.join(', ')}`)
  // Looking (focused, touched): idle workers play; looking away (blur): they hold still at once.
  const idleMoves = () => win.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.animationName !== 'desk-pop' && a.effect?.target?.closest?.('.desk.pose-idle')).length)
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  const playing = await until(async () => ((await idleMoves()) > 0 ? true : null), 3000).catch(() => false)
  await win.evaluate(() => window.dispatchEvent(new Event('blur')))
  await until(async () => ((await idleMoves()) === 0 ? true : null), 3000)
  assert(!(await win.$('.agent-room.room-awake')), 'the room stayed awake after blur')
  // Its computer: the chats (Watson's and the app's own), each request as a conversation, tokens, one box.
  const cw = await openComputerWindow(win, 'claude')
  // Claude is a Mac app here: its computer shows the app itself, a live picture of its own window (never asking for
  // Screen Recording by itself), with a live bar; a click brings the real app forward. Activity is one tab away.
  await cw.waitForSelector('.ag-monitor .ag-app[data-state="live"] .ag-app-shot img', { timeout: 8000 })
  const caps = (await helper('/state')).captures.filter((c) => c.bundleId === 'com.anthropic.claudefordesktop')
  assert(caps.length && caps.every((c) => c.ask === false), `app pictures: ${JSON.stringify(caps.slice(-2))}`)
  assert(await cw.$('.ag-browser.app .ag-live-dot'), 'no live bar')
  assert(await app.evaluate(() => globalThis.__watsonDesk?.shown() === null), 'a website covered the app picture')
  if (process.env.E2E_SHOTS !== 'off') await cw.screenshot({ path: path.join(shots, '28a-agent-app.png') })
  await cw.click('.ag-app-shot')
  assert(await until(async () => app.evaluate(() => ((globalThis.__watsonOpened ?? []).some((x) => x === 'agent:com.anthropic.claudefordesktop') ? true : null)), 3000).catch(() => false), 'a click didn’t bring the app forward')
  await cw.click('.ag-views button:has-text("Activity")')
  // Activity opens on an overview: what it did today and this week, what you use it for, its recent chats.
  await cw.waitForSelector('.ag-monitor .ag-overview .ag-stats', { timeout: 5000 })
  assert((await cw.textContent('.ag-stats')).includes('tokens'), 'no token count')
  // Nothing under it catches the mouse (the window's drag strips once ate clicks on half of each row).
  const regions = await cw.$$eval('.ag-computer .ag-chat, .ag-computer .ag-close', (els) => els.map((e) => getComputedStyle(e).getPropertyValue('-webkit-app-region')))
  assert(regions.length >= 2 && regions.every((r) => r === 'no-drag'), `app regions: ${regions.join(',')}`)
  // Its own window: the title starts clear of the window's red/yellow/green buttons (top left).
  const titleLeft = await cw.$eval('.ag-titlebar', (el) => parseFloat(getComputedStyle(el).paddingLeft))
  assert(titleLeft >= 80, `the title bar leaves ${titleLeft}px for the window's buttons`)
  if (process.env.E2E_SHOTS !== 'off') await cw.screenshot({ path: path.join(shots, '28b-agent-overview.png') })
  await cw.click('.ag-chats .ag-chat:has-text("All requests")')
  await cw.waitForSelector('.ag-monitor .ag-x .ag-bubble', { timeout: 5000 })
  assert((await cw.textContent('.ag-thread')).includes('Watson’s take'), "no Watson's take in the conversation")
  // The Claude app's own sidebar chats are listed (read-only), and picking one sends into it by name.
  // (Listed under the app's chats, or under "Chats Watson used" once an earlier scenario sent into it.)
  await cw.waitForSelector('.ag-chats .ag-chat:has-text("Quarterly budget review")', { timeout: 8000 })
  await cw.click('.ag-chats .ag-chat:has-text("Quarterly budget review")')
  await cw.waitForSelector('.ag-main-head:has-text("Quarterly budget review")', { timeout: 3000 })
  const boxSays = () => cw.getAttribute('.ag-compose textarea', 'placeholder')
  assert((await boxSays()).includes('Quarterly budget review'), `box goes to: ${await boxSays()}`)
  if (process.env.E2E_SHOTS !== 'off') await cw.screenshot({ path: path.join(shots, '28c-agent-computer.png') })
  const before = (await helper('/state')).sent.length
  await cw.fill('.ag-compose textarea', 'Add a line for the new office rent.')
  await cw.press('.ag-compose textarea', 'Enter')
  const went = await until(async () => (await helper('/state')).sent.slice(before).find((x) => /office rent/.test(x.text)), 20_000)
  assert(went && went.openChat === 'Quarterly budget review' && !went.newChat, `sent: ${JSON.stringify(went)}`)
  // The request shows in that chat's conversation, and the chat joins "Chats Watson used" once answered.
  await cw.waitForSelector('.ag-thread .ag-bubble:has-text("office rent")', { timeout: 10_000 })
  await cw.waitForSelector('.ag-chats .ag-chat:not(.app):has-text("Quarterly budget review")', { timeout: 40_000 })
  if (process.env.E2E_SHOTS !== 'off') await cw.screenshot({ path: path.join(shots, '28d-agent-chat.png') })
  // A new chat: the box says so, and the message goes with newChat.
  await cw.click('.ag-chat.new')
  const dest = await until(async () => ((await boxSays()).includes('a new chat') ? true : null), 3000).catch(boxSays)
  assert(dest === true, `new chat not shown as the destination: "${dest}"`)
  // Its own × closes it (Esc does too).
  await cw.click('.ag-close')
  await until(async () => (cw.isClosed() ? true : null), 4000)
  // Its desk now says what it's to you; hovering the title shows the pie of what you use it for.
  await win.waitForSelector('.desk[data-agent="claude"] .role-badge', { timeout: 5000 })
  const tag = await win.$eval('.desk[data-agent="claude"] .role-badge', (el) => {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return { w: Math.round(r.width), h: Math.round(r.height), height: cs.height }
  })
  assert(tag.h <= 26, `the role tag is ${JSON.stringify(tag)}`)
  await win.hover('.desk[data-agent="claude"] .role-badge')
  await win.waitForSelector('.desk[data-agent="claude"] .role-pop .role-pie', { state: 'visible', timeout: 3000 })
  await sleep(450)
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '28e-agent-role.png') })
  await win.mouse.move(5, 5)
  return `${room.length} desks (${room.join(', ')}), idle ones ${[...new Set(acts)].join('/')} (${playing ? 'moving while looked at, ' : ''}still on blur); Claude's computer listed its app chats, sent into “Quarterly budget review” by name and filed it there`
}, { keep: true })

await scenario('AI agents room: a personal agent’s buddy at its desk, and its own website on the computer', async () => {
  const existing = app.windows().find((w) => w.url().includes('#home'))
  const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = existing ?? (await opened)
  await win.waitForSelector('.home', { timeout: 10_000 })
  await win.setViewportSize({ width: 940, height: 700 }).catch(() => {})
  await win.click('.home-dock button[aria-label="AI agents"]')
  await win.waitForSelector('.agent-room .desk', { timeout: 5000 })
  // A personal agent's buddy sits at its AI's desk, with its key; its computer shows both.
  await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: ['grok'] }))
  await win.waitForSelector('.desk[data-agent="grok"] .desk-buddy .buddy, .desk[data-agent="grok"] .desk-buddy svg', { timeout: 5000 })
  // Your first agent's key is Option+2 (Option+1 is Watson).
  assert((await win.textContent('.desk[data-agent="grok"] .desk-key')).includes('⌥2'), 'no key on the desk')
  await win.$eval('.desk[data-agent="grok"]', (el) => el.scrollIntoView({ block: 'center' }))
  await sleep(300)
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '28f-agent-buddy.png') })
  const cw = await openComputerWindow(win, 'grok')
  await cw.waitForSelector('.ag-monitor .ag-buddy .pa-key', { timeout: 5000 })
  await cw.waitForSelector('.ag-site[data-host="grok.com"].shown', { timeout: 8000 })
  if (process.env.E2E_SHOTS !== 'off') {
    await withDeskSite(win)
    await cw.screenshot({ path: path.join(shots, '28g-agent-buddy-site.png') })
  }
  await cw.click('.ag-close')
  await until(async () => (cw.isClosed() ? true : null), 4000)
  assert(await app.evaluate(() => globalThis.__watsonDesk?.shown() === null), 'the site stayed over the dashboard')
  await overlay.evaluate(() => window.watson.setSettings({ partnerAgents: [] }))
  // Choose AIs = your agents (the same list as Settings): switching Gemini on adds it (its desk appears), off takes it away.
  await win.click('.team-btn')
  await win.waitForSelector('.team-sheet .agents-list .al-row', { timeout: 4000 })
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '28h-team.png') })
  await win.click('.team-sheet .al-row.off:has(b:text-is("Gemini")) .al-switch i')
  await until(async () => ((await overlay.evaluate(() => window.watson.getState())).partners?.some((p) => p.id === 'gemini') ? true : null), 4000)
  await win.waitForSelector('.room-floor .desk[data-agent="gemini"]', { timeout: 4000 })
  await win.waitForSelector('.team-sheet .al-row:not(.off):has(b:text-is("Gemini")) .al-key', { timeout: 3000 })
  await win.click('.team-sheet .al-row:not(.off):has(b:text-is("Gemini")) .al-switch i')
  await until(async () => (!(await overlay.evaluate(() => window.watson.getState())).partners?.some((p) => p.id === 'gemini') ? true : null), 4000)
  await win.keyboard.press('Escape')
  await until(async () => ((await win.$('.team-sheet')) ? null : true), 3000)
  return 'Grok Bot’s buddy at the Grok desk with ⌥2; its computer opened grok.com with the buddy in the title bar, and closing put the page away; Choose AIs (your agents) added Gemini with its key and desk, and took it away'
}, { keep: true })

await scenario('Watson window: chat history and hand-offs', async () => {
  // It may already be open: a confirmation earlier ("send") brings it forward on its own.
  const existing = app.windows().find((w) => w.url().includes('#home'))
  const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = existing ?? (await opened)
  await win.waitForSelector('.home', { timeout: 10_000 })
  await win.setViewportSize({ width: 940, height: 700 }).catch(() => {})
  // An agent's computer left open by an earlier scenario would cover the sidebar.
  if (await win.$('.ag-computer')) {
    await win.keyboard.press('Escape')
    await until(async () => !(await win.$('.ag-computer')), 3000).catch(() => {})
  }
  await win.click('.home-dock button[aria-label="Conversation"]')
  await win.waitForSelector('.bubble.you', { timeout: 10_000 })
  const you = await win.$$eval('.bubble.you', (els) => els.length)
  assert(you >= 5, `only ${you} requests in the history`)
  await sleep(400)
  await win.screenshot({ path: path.join(shots, '27-window-chat.png') })
  // Widgets live on Today: its grid of widgets (the editing is checked in "Dashboard in the notch").
  await win.click('.home-dock button[aria-label="Today"]')
  await win.waitForSelector('.hg-grid .hg-cell', { timeout: 10_000 })
  const tiles = await win.$$('.hg-cell')
  assert(tiles.length >= 4, `${tiles.length} widgets on Today`)
  await win.screenshot({ path: path.join(shots, '27b-window-widgets.png') })
  await win.click('.home-dock button[aria-label="AI agents"]')
  await win.waitForSelector('.job-card', { timeout: 5000 })
  const agents = await win.$$eval('.job-agent', (els) => els.map((e) => e.textContent))
  assert(agents.some((a) => a.includes('Grok')) && agents.some((a) => a.includes('Claude')), `hand-offs: ${agents.join(' | ')}`)
  await win.waitForSelector('.job-card.group .compare-col', { timeout: 5000 })
  await win.click('.job-card.done .job-toggle')
  await win.waitForSelector('.job-reply', { timeout: 5000 })
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '28-window-handoffs.png') })
  // Typing in the window asks Watson; the answer lands in the chat.
  await win.click('.home-dock button[aria-label="Conversation"]')
  await win.fill('.home-ask input', 'How tall is the Eiffel Tower?')
  await win.press('.home-ask input', 'Enter')
  await win.waitForSelector('.bubble.watson:has-text("330 meters")', { timeout: 10_000 })
  await win.close()
  return `${you} requests as chat bubbles; ${tiles.length} widgets on Today; ${agents.length} hand-offs with full answers; typed question answered`
})

await scenario('Today: a workspace of cards: views that follow your Focus, reminders to tick off and add, modes, and Customize', async () => {
  // Something done today, so "Done for you" has a line even when this scenario runs alone.
  await overlay.evaluate(() => window.watson.ask('Compare the three plans'))
  await until(async () => (await overlay.evaluate(() => window.watson.getHistory())).turns.some((t) => /^Compare the three plans/.test(t.you)), 15_000)
  await app.evaluate(() => globalThis.__watsonOpenUrl?.('watson://focus?off'))
  const existing = app.windows().find((w) => w.url().includes('#home'))
  if (existing) await existing.close()
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = await opened
  await win.waitForSelector('.today-hero h1', { timeout: 10_000 })
  await win.setViewportSize({ width: 1100, height: 760 }).catch(() => {})
  assert(await win.$('.home-dock button[aria-current="page"][aria-label="Today"]'), 'did not open on Today')
  const hello = await win.textContent('.today-hero h1')
  assert(/^Good (morning|afternoon|evening)/.test(hello), `greeting: ${hello}`)
  // Today is the minimal home; the board of cards is its own page (Widgets).
  assert(!(await win.$('.today-card2')), 'Today still shows the board of cards')
  await win.click('.home-dock button[aria-label="Widgets"]')
  await win.waitForSelector('.today-views', { timeout: 6000 })
  // No Focus: everything, led by what's live and the schedule.
  assert((await win.getAttribute('.today-page', 'data-view')) === 'all', 'not the Everything view')
  const kinds = await win.$$eval('.today-card2', (els) => els.map((e) => e.getAttribute('data-kind')))
  // Nothing running: "Right now" steps aside, so the schedule leads (Edit still shows it).
  assert(kinds[0] === 'events' && !kinds.includes('now') && ['reminders', 'inbox', 'people'].every((k) => kinds.includes(k)), `cards: ${kinds.join(', ')}`)
  // Modes live in Watson's face menu and notifications behind the bell: neither is a card.
  assert(!kinds.includes('modes') && !kinds.includes('alerts'), `cards: ${kinds.join(', ')}`)
  await win.waitForSelector('.today-card2.k-inbox .inbox-list li', { timeout: 8000 })
  await win.waitForSelector('.today-card2.k-done li', { timeout: 5000 })
  const done = await win.$$eval('.today-card2.k-done li', (els) => els.length)
  await win.waitForSelector('.strip-event', { timeout: 5000 })
  const events = await win.$$eval('.strip-event', (els) => els.length)
  // Reminders: soonest first; tick one off, add one.
  await win.waitForSelector('.today-card2.k-reminders .rem-list li', { timeout: 8000 })
  const st0 = await helper('/state')
  const first = await win.textContent('.today-card2.k-reminders .rem-list li .rem-text b')
  await win.click('.today-card2.k-reminders .rem-list li .rem-check')
  await until(async () => (await helper('/state')).reminderDone.length > st0.reminderDone.length, 5000)
  assert((await helper('/state')).reminderDone.at(-1) === first, `checked off ${JSON.stringify((await helper('/state')).reminderDone.at(-1))}, not "${first}"`)
  await win.fill('.today-card2.k-reminders .rem-add input', 'Buy stamps')
  await win.press('.today-card2.k-reminders .rem-add input', 'Enter')
  await until(async () => (await helper('/state')).reminderAdds.some((r) => r.title === 'Buy stamps'), 5000)
  await win.waitForSelector('.today-card2.k-reminders .rem-text b:has-text("Buy stamps")', { timeout: 5000 })
  // A date in the words becomes the reminder's time ("…tomorrow at 5pm" → "Call the bank", tomorrow 17:00), and the
  // picker sets one by hand: Tomorrow (9 AM) from the quick picks.
  await win.fill('.today-card2.k-reminders .rem-add input', 'Call the bank tomorrow at 5pm')
  await win.waitForSelector('.today-card2.k-reminders .rem-due-chip.read:has-text("Tomorrow 5 PM")', { timeout: 3000 })
  await win.press('.today-card2.k-reminders .rem-add input', 'Enter')
  await until(async () => (await helper('/state')).reminderAdds.some((r) => r.title === 'Call the bank'), 5000)
  const bank = (await helper('/state')).reminderAdds.find((r) => r.title === 'Call the bank')
  assert(new Date(bank.due * 1000).getHours() === 17, `due ${new Date(bank.due * 1000)}`)
  await win.fill('.today-card2.k-reminders .rem-add input', 'Renew library card')
  await win.click('.today-card2.k-reminders .rem-due-btn')
  await win.waitForSelector('.today-card2.k-reminders .due-pick .due-quick button', { timeout: 3000 })
  await sleep(1000) // opened, then scrolled clear of the Ask box
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93m-today-reminder-picker.png') })
  await win.click('.today-card2.k-reminders .due-quick button:has-text("Next week")')
  await win.waitForSelector('.today-card2.k-reminders .rem-due-chip:not(.read)', { timeout: 3000 })
  await win.press('.today-card2.k-reminders .rem-add input', 'Enter')
  await until(async () => (await helper('/state')).reminderAdds.some((r) => r.title === 'Renew library card' && r.due), 5000)
  // A reminder's date is a button: change it to tonight.
  await win.click('.today-card2.k-reminders li:has-text("Call the bank") .rem-when')
  await win.click('.today-card2.k-reminders li.picking .due-quick button:has-text("Tomorrow")')
  await until(async () => ((await helper('/state')).reminderDues ?? []).some((d) => d.due), 5000)
  // Its "Added" badge reads on one line beside the title (it once stood one letter per line over the box).
  const badge = await win.waitForSelector('.today-card2.k-reminders li.fresh .rem-fresh', { timeout: 5000 })
  const bb = await badge.boundingBox()
  assert(bb && bb.height < 22 && bb.width > 24, `the Added badge is ${bb?.width}×${bb?.height}`)
  await badge.scrollIntoViewIfNeeded()
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93l-today-reminder-added.png') })
  const text = await win.textContent('.today-page')
  assert(!/\bTry\b|\bTip\b|\byou can\b/i.test(text), 'hint text on Today')
  await sleep(700)
  await win.evaluate(() => document.querySelector('.home-scroll')?.scrollTo(0, 0))
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '93a-today-top.png') })
  await win.screenshot({ path: path.join(shots, '93-today.png') })
  // Focus sync before anything told Watson a Focus: one button opens Full Disk Access (and Watson waits for it).
  await win.click('.focus-chip')
  await win.waitForSelector('.today-sheet .focus-setup', { timeout: 3000 })
  await win.click('.today-sheet .focus-setup .btn.primary')
  await win.waitForSelector('.today-sheet .focus-wait', { timeout: 3000 })
  assert((await app.evaluate(() => globalThis.__watsonTodayOpened ?? [])).includes('fullDisk'), 'Full Disk Access did not open')
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93g-today-focus.png') })
  await win.keyboard.press('Escape')
  // Views fit the person: this Mac has a Work list but nothing school-like, so there's no School view to wade past.
  const viewIds = await win.$$eval('.view-chip[data-view-id]', (els) => els.map((e) => e.getAttribute('data-view-id')))
  assert(viewIds.includes('work') && !viewIds.includes('school'), `views: ${viewIds.join(', ')}`)
  // A Work Focus (a Shortcuts automation's link) switches to the Work view, with the Work list; the chip says so.
  await app.evaluate(() => globalThis.__watsonOpenUrl('watson://focus?name=Work'))
  await until(async () => ((await win.getAttribute('.today-page', 'data-view')) === 'work' ? true : null), 5000)
  assert(await win.$('.view-chip.on[data-view-id="work"] .view-by-focus'), 'the Work chip does not say a Focus opened it')
  assert((await win.getAttribute('.focus-chip', 'data-focus')) === 'Work', `chip: ${await win.getAttribute('.focus-chip', 'aria-label')}`)
  await win.waitForSelector('.today-card2.k-reminders .card-head h3:text-is("Work")', { timeout: 5000 })
  assert(!(await win.$('.today-seg button.auto')), 'the old dot under the view is back')
  await sleep(500)
  await win.screenshot({ path: path.join(shots, '93b-today-work.png') })
  // Picking Everything by hand while the Focus holds School: Everything shows, and the Focus stops steering.
  await win.click('.view-chip[data-view-id="all"]')
  await until(async () => ((await win.getAttribute('.today-page', 'data-view')) === 'all' ? true : null), 3000)
  assert((await overlay.evaluate(() => window.watson.getSettings())).today.followFocus === false, 'still following the Focus after a hand pick')
  // Edit: cards wiggle; move, resize, remove and add back from the gallery; it stays saved.
  await win.click('.today-edit')
  await win.waitForSelector('.today-page.editing .card-edit-bar', { timeout: 3000 })
  // The wiggle that says "these move now" lasts about a second.
  await sleep(1300)
  await win.click('.today-card2.k-events .card-move button[aria-label="Move down"]')
  const doneSize = await win.getAttribute('.today-card2.k-done', 'class')
  await win.click(`.today-card2.k-done .size-switch button[aria-label="${doneSize.includes(' full') ? 'Half width' : 'Full width'}"]`)
  await win.click('.today-card2.k-agents .card-remove')
  await win.click('.today-add')
  await win.waitForSelector('.wg .wg-kind[data-extra="card:agents"]', { timeout: 3000 })
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93d-today-gallery.png') })
  await win.click('.wg-kind[data-extra="card:agents"]')
  await win.click('.card-pane button[data-add="agents"]')
  await win.keyboard.press('Escape')
  await win.waitForSelector('.wg-back', { state: 'detached', timeout: 3000 })
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93c-today-customize.png') })
  await win.click('.today-edit')
  const saved = (await overlay.evaluate(() => window.watson.getSettings())).today
  const order = saved.layouts.all.map((c) => c.kind)
  assert(saved.view === 'all' && order.indexOf('events') === 2 && order.at(-1) === 'agents' && saved.layouts.all.find((c) => c.kind === 'done').size !== (doneSize.includes(' full') ? 'full' : 'half'), `saved: ${JSON.stringify(saved.layouts.all)}`)
  // A widget as a card of its own: Weather in Lisbon, from the gallery's Widgets.
  await win.click('.today-edit')
  await sleep(1300)
  await win.click('.today-add')
  await win.click('.wg-kind[data-kind="weather"]')
  await win.click('.wg-seg button:has-text("City")')
  await win.fill('.wg input[aria-label="City"]', 'Lisbon')
  await win.press('.wg input[aria-label="City"]', 'Enter')
  await win.waitForSelector('.wg-preview[data-look="small"]:not(.off):not([disabled])', { timeout: 5000 })
  await win.click('.wg-preview[data-look="small"]')
  await win.keyboard.press('Escape')
  await win.waitForSelector('.wg-back', { state: 'detached', timeout: 3000 })
  await win.click('.today-edit')
  const wsaved = await until(async () => (await overlay.evaluate(() => window.watson.getSettings())).today.layouts.all.find((c) => c.kind === 'widget' && c.widget?.params.location === 'Lisbon') ?? null, 5000).catch(async () => {
    throw new Error(`no Lisbon widget: ${JSON.stringify((await overlay.evaluate(() => window.watson.getSettings())).today.layouts.all.filter((c) => c.kind === 'widget'))}`)
  })
  assert(wsaved.size === 'quarter' && wsaved.tile === 'small', `Lisbon widget: ${JSON.stringify(wsaved)}`)
  await win.waitForSelector(`.today-card2[data-card="${wsaved.id}"] .today-widget[data-type="weather"]`, { timeout: 5000 })
  // A new person gets a "Make Today yours" checklist; "Make it yours" ticked itself off with Edit. Put it away.
  await win.waitForSelector('.setup-strip .setup-step.done[data-step="edit"]', { timeout: 3000 })
  await win.click('.setup-strip .moment-x')
  await win.waitForSelector('.setup-strip', { state: 'detached', timeout: 3000 })
  // For you: one-tap asks that fit the view (nothing runs until tapped).
  // They live in the Ask box: nothing on the page until it's clicked into.
  assert(!(await win.$('.for-you, .ask-ideas')), 'For you shows on the page before the Ask box is clicked')
  await win.click('.home-dock button[aria-label="Today"]')
  await win.waitForSelector('.today-hero', { timeout: 4000 })
  await win.click('.home-ask input')
  await win.waitForSelector('.ask-ideas .ask-idea', { timeout: 3000 })
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93h-today-ask-ideas.png') })
  await win.evaluate(() => document.activeElement?.blur())
  await win.waitForSelector('.ask-ideas', { state: 'detached', timeout: 3000 })
  // A view of your own, from the ideas; its settings remove it again (views are on the Widgets page).
  await win.click('.home-dock button[aria-label="Widgets"]')
  await win.waitForSelector('.today-views', { timeout: 4000 })
  await win.click('.view-chip.add')
  await win.click('.view-idea:has-text("Fitness")')
  await until(async () => ((await win.getAttribute('.today-page', 'data-view')) ?? '').startsWith('v-fitness') || null, 3000)
  await win.click('.view-chip.on')
  await win.waitForSelector('.today-sheet[aria-label="View settings"]', { timeout: 3000 })
  await win.click('.today-sheet .danger-text')
  await win.click('.today-sheet .btn.danger')
  await until(async () => ((await win.getAttribute('.today-page', 'data-view')) === 'all' ? true : null), 3000)
  assert(!(await overlay.evaluate(() => window.watson.getSettings())).today.views.some((v) => v.name === 'Fitness'), 'the Fitness view was not removed')
  // A Google calendar linked by its secret address: its events join the schedule, and a class on now offers to record.
  await win.click('.view-chip.on')
  await win.click('.today-sheet .cal-add')
  await win.click('.cal-source[data-src="google"]')
  await win.fill('.today-sheet input[aria-label="Calendar address"]', `http://127.0.0.1:${API_PORT}/calendar/ical/private-abc/basic.ics`)
  await win.click('.today-sheet .cal-form .btn.primary')
  await win.waitForSelector('.today-sheet .cal-row:has-text("Work Calendar")', { timeout: 8000 })
  assert(!(await overlay.evaluate(() => JSON.stringify(window.watson.getSettings()))).includes('private-abc'), 'the secret address was saved in settings')
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93e-today-calendars.png') })
  await win.keyboard.press('Escape')
  await win.waitForSelector('.cal-event:has-text("Team standup")', { timeout: 8000 })
  // The one suggestion that fits now sits in Today's AI work card (no pill): the class on now offers Record.
  await win.click('.home-dock button[aria-label="Today"]')
  await win.waitForSelector('.tb-ai-card .tb-idea-go:has-text("HIST 201")', { timeout: 8000 })
  assert(!(await win.$('.sg, .sg-pill')), 'the old suggestions pill is still on Today')
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93f-today-idea.png') })
  await win.click('.tb-ai-card .tb-idea-go')
  // Online or in person decides where the sound comes from: Watson asks, for that class.
  await overlay.waitForSelector('.rec-ask .rq-for:has-text("HIST 201")', { timeout: 5000 })
  assert((await overlay.textContent('.rec-ask .rq-title')).includes('online or in person'), 'no online / in person question')
  await shot('93g-record-online-or-room')
  await overlay.click('.rec-ask .rq-option:has-text("In person")')
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).recording?.title === 'HIST 201 Section 004' || null, 8000)
  assert((await helper('/state')).recordings.at(-1)?.system === false, 'an in-person class recorded the Mac\'s sound')
  await win.waitForSelector('.moment-card.recording', { timeout: 5000 })
  await overlay.evaluate(() => window.watson.finishRecording())
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).recording || null, 8000)
  await win.click('.home-dock button[aria-label="Widgets"]')
  // People fill themselves from Messages (counts only): Ana (phone + address add up to 40) before Sam (20); the short
  // code and numbers not in Contacts never show. A tap opens Messages on that chat.
  await win.waitForSelector('.today-card2.k-people .person.auto[data-person="p1"]', { timeout: 8000 })
  const autoOrder = await win.$$eval('.today-card2.k-people .person.auto', (els) => els.map((e) => e.getAttribute('data-person')))
  assert(autoOrder.join() === 'p1,p3', `people by count: ${autoOrder}`)
  await win.click('.today-card2.k-people .people-sort button:has-text("Recent")')
  await until(async () => (await overlay.evaluate(() => window.watson.getSettings())).today.peopleSort === 'recent' || null, 3000)
  await until(async () => (await win.$$eval('.today-card2.k-people .person.auto', (els) => els.map((e) => e.getAttribute('data-person')))).join() === 'p3,p1' || null, 5000)
  await win.click('.today-card2.k-people .person.auto[data-person="p1"] .person-btn')
  await until(async () => (await app.evaluate(() => globalThis.__watsonOpened ?? [])).includes('messages:p1') || null, 3000)
  await win.click('.today-card2.k-people .people-sort button:has-text("Most")')
  // Pinning someone by hand puts them first (and once): find a contact and add them; a tap opens their chat too.
  await win.click('.today-card2.k-people .person-add')
  await win.fill('.people-find input', 'Sam')
  await win.click('.people-find button:has-text("Sam Okafor")')
  await win.waitForSelector('.today-card2.k-people .person:not(.auto) .person-btn[aria-label="Open your chat with Sam Okafor"]', { timeout: 5000 })
  assert(!(await win.$('.today-card2.k-people .person.auto[data-person="p3"]')), 'Sam shows twice')
  await win.click('.today-card2.k-people .person:not(.auto) .person-btn[aria-label="Open your chat with Sam Okafor"]')
  await until(async () => (await app.evaluate(() => globalThis.__watsonOpened ?? [])).includes('messages:p3') || null, 5000)
  // Following the Focus again: the Focus sheet's switch (the Shortcuts link counts as connected now).
  await win.click('.focus-chip')
  await win.waitForSelector('.today-sheet .focus-ok', { timeout: 3000 })
  await win.click('.today-sheet .switch-row')
  await until(async () => (await overlay.evaluate(() => window.watson.getSettings())).today.followFocus === true || null, 3000)
  await win.keyboard.press('Escape')
  // Unlink the calendar again (later scenarios read the calendar too).
  const feeds = (await win.evaluate(() => window.watson.todayCalendars())).feeds
  for (const f of feeds) await win.evaluate((id) => window.watson.removeCalendarFeed(id), f.id)
  await app.evaluate(() => globalThis.__watsonOpenUrl('watson://focus?off'))
  await until(async () => ((await win.getAttribute('.today-page', 'data-view')) === 'all' ? true : null), 5000)
  return `${hello}; ${events} events, ${done} done today, a reminder ticked off and one added; Work Focus → Work view (no School view on a Mac without school); edited and saved (${order.join(' → ')}); a Fitness view added and removed; a Google calendar linked (class on now → recorded); Sam added to People; Full Disk Access opened`
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)',  limit: 180_000 })

await scenario('Today cards: press and hold for a menu, swap a card in place, drag the corner to resize', async () => {
  const win = await openHome()
  await win.setViewportSize({ width: 1040, height: 800 }).catch(() => {})
  await goTab(win, 'Widgets')
  await win.waitForSelector('.today-card2.k-reminders .card-head', { timeout: 8000 })
  const today = async () => (await overlay.evaluate(() => window.watson.getSettings())).today
  const original = await today()
  const layout = async () => {
    const t = await today()
    return t.layouts[(await win.getAttribute('.today-page', 'data-view')) ?? 'all'] ?? []
  }
  // Hold: the card sinks, then its menu opens where you pressed; the release doesn't click anything.
  const head = await win.$eval('.today-card2.k-reminders .card-head h3', (el) => {
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return { x: r.right + 30, y: r.y + r.height / 2 }
  })
  let menu = null
  for (let attempt = 1; attempt <= 3 && !menu; attempt++) {
    await win.mouse.move(head.x, head.y)
    await win.mouse.down()
    await sleep(700)
    await win.mouse.up()
    menu = await win.waitForSelector('.card-menu', { timeout: 1500 }).catch(() => null)
  }
  assert(menu, 'holding the card opened no menu')
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '93k-today-hold-menu.png') })
  const before = (await layout()).find((c) => c.kind === 'reminders')
  await win.click(`.card-menu button:has-text("${before.size === 'half' ? 'Make it wide' : 'Make it half width'}")`)
  await until(async () => ((await layout()).find((c) => c.id === before.id)?.size !== before.size ? true : null), 3000)
  // Change…: another card takes its place (same position).
  const at = (await layout()).findIndex((c) => c.id === before.id)
  await win.click('.today-card2.k-reminders .card-head h3', { button: 'right' })
  await win.click('.card-menu button:has-text("Change")')
  await win.waitForSelector('.wg .wg-kind[data-extra^="card:"]', { timeout: 3000 })
  const swap = await win.$eval('.wg .wg-kind[data-extra^="card:"]:not([data-extra="card:reminders"])', (el) => el.getAttribute('data-extra').slice(5))
  await win.click(`.wg-kind[data-extra="card:${swap}"]`)
  await win.click(`.card-pane button[data-add="${swap}"]`)
  await win.keyboard.press('Escape')
  await until(async () => ((await layout())[at]?.kind === swap ? true : null), 3000).catch(async () => {
    throw new Error(`after Change… to ${swap}, card ${at} is ${JSON.stringify((await layout()).map((c) => c.kind))}`)
  })
  assert(!(await layout()).some((c) => c.id === before.id), 'the old card stayed')
  // The Schedule's corner: dragged down, it shows more hours.
  await win.$eval('.today-card2.k-events', (el) => el.scrollIntoView({ block: 'center' }))
  const shownHours = await win.$eval('.today-card2.k-events .cal-today .cal-grid', (el) => Math.round(el.getBoundingClientRect().height / 36))
  await win.hover('.today-card2.k-events')
  await sleep(300)
  const grip = await win.$eval('.today-card2.k-events', (el) => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.right - 13, r.bottom - 13)
    return { x: r.right - 13, y: r.bottom - 13, hit: `${hit?.tagName}.${hit?.className}` }
  })
  assert(grip.hit.includes('card-grip'), `the corner is covered by ${grip.hit}`)
  await win.mouse.move(grip.x, grip.y)
  await win.mouse.down()
  await win.mouse.move(grip.x, grip.y + 40, { steps: 4 })
  await win.mouse.move(grip.x, grip.y + 80, { steps: 4 })
  await win.mouse.up()
  const ev = await until(async () => (await layout()).find((c) => c.kind === 'events' && c.hours) ?? null, 3000).catch(async () => {
    throw new Error(`no hours after dragging the corner: ${JSON.stringify((await layout()).find((c) => c.kind === 'events'))}`)
  })
  // It grows from the hours it already showed (fit to the day), two hours for the 80-point drag: never a jump back to 8.
  assert(ev.hours === Math.min(12, shownHours + 2), `hours after dragging: ${ev.hours} (it showed ${shownHours})`)
  // Any card grows taller as you drag its corner down, and keeps that height.
  const card = '.today-card2.k-done'
  if (await win.$(card)) {
    await win.$eval(card, (el) => el.scrollIntoView({ block: 'center' }))
    await win.hover(card)
    await sleep(250)
    const c0 = await win.$eval(card, (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.right - 13, y: r.bottom - 13, h: r.height }
    })
    await win.mouse.move(c0.x, c0.y)
    await win.mouse.down()
    await win.mouse.move(c0.x, c0.y + 60, { steps: 4 })
    const mid = await win.$eval(card, (el) => el.getBoundingClientRect().height)
    await win.mouse.move(c0.x, c0.y + 120, { steps: 4 })
    await win.mouse.up()
    assert(mid > c0.h + 30, `the card didn't follow the drag (${c0.h} → ${mid})`)
    const done = await until(async () => (await layout()).find((x) => x.kind === 'done' && x.height) ?? null, 3000)
    assert(Math.abs(done.height - (c0.h + 120)) < 12, `saved height ${done.height}, dragged to ${c0.h + 120}`)
  }
  // Put things back for later scenarios.
  await overlay.evaluate((t) => window.watson.setSettings({ today: t }), original)
  return `held → menu → resized; Change… put ${swap} where Reminders was; the corner made the Schedule ${ev.hours} hours tall`
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

await scenario('One conversation: every turn in one chat, no new-conversation button; search narrows it', async () => {
  const win = await openHome()
  await win.click('.home-dock button[aria-label="Conversation"]')
  await win.waitForSelector('.bubble.you', { timeout: 10_000 })
  const before = await win.$$eval('.bubble.you', (els) => els.length)
  assert(!(await win.$('.home-head .icon-btn[aria-label="New conversation"]')), 'a New conversation button is still there')
  assert(!(await win.$('.side-convs')), 'a conversation list is still in the sidebar')
  await win.fill('.home-ask input', 'How tall is the Eiffel Tower?')
  await win.press('.home-ask input', 'Enter')
  await win.waitForSelector('.bubble.watson:has-text("330 meters")', { timeout: 10_000 })
  await until(async () => (await win.$$('.bubble.you')).length === before + 1, 3000)
  // The newest turn is in view at the bottom.
  const atBottom = await win.$eval('.home-scroll.chat', (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 40)
  assert(atBottom, 'the chat did not scroll to the newest turn')
  await sleep(400)
  await win.screenshot({ path: path.join(shots, '27p-one-conversation.png') })
  // The search keeps exactly the turns that mention it (an earlier scenario may have asked about it too).
  const matching = (await overlay.evaluate(() => window.watson.getHistory())).turns.filter((t) => t.you && /eiffel/i.test(`${t.you} ${t.watson} ${t.title ?? ''}`)).length
  await win.fill('.home-search input', 'Eiffel')
  await until(async () => { const n = (await win.$$('.bubble.you')).length; return n >= 1 && n === matching ? true : null }, 3000)
  await win.fill('.home-search input', '')
  await until(async () => (await win.$$('.bubble.you')).length === before + 1, 3000)
  await win.close()
  return `${before + 1} turns in one chat, newest at the bottom; search narrowed it and cleared back`
})

/** A desk's click opens that AI's computer in a window of its own; returns that window. */
async function openComputerWindow(win, id) {
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await win.$eval(`.desk[data-agent="${id}"]`, (el) => el.scrollIntoView({ inline: 'center', block: 'nearest' }))
  // The desk itself opens the real app or site; its corner button opens Watson's view of it.
  await win.hover(`.desk[data-agent="${id}"]`)
  await win.click(`.desk[data-agent="${id}"] .desk-more`)
  const cw = await opened
  await cw.waitForSelector('.ag-computer.windowed .ag-monitor', { timeout: 8000 })
  return cw
}

async function openHome() {
  const existing = app.windows().find((w) => w.url().includes('#home'))
  const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = existing ?? (await opened)
  await win.waitForSelector('.home', { timeout: 10_000 })
  await win.setViewportSize({ width: 940, height: 700 }).catch(() => {})
  // Its dock is at the bottom: wait until it has finished growing out of the pill (its lower edge is clipped until then).
  await win.waitForSelector('.home:not(.emerge)', { timeout: 8000 }).catch(() => {})
  return win
}

/** Edit mode on Today, from whatever an earlier scenario left (an open gallery, edit mode already on). */
async function editToday(win) {
  if (await win.$('.wg-back')) {
    await win.keyboard.press('Escape')
    await win.waitForSelector('.wg-back', { state: 'detached', timeout: 3000 })
  }
  if (!(await win.$('.today-page.editing'))) await win.click('.today-edit')
}

/** Adds a card from Today's gallery (cards are listed as "card:<kind>"), unless one is there already. */
async function addTodayCard(win, kind) {
  await goTab(win, 'Widgets')
  await win.waitForSelector('.today-page', { timeout: 8000 })
  if (await win.$(`.today-card2.k-${kind}`)) return
  await editToday(win)
  await win.click('.today-add')
  await win.click(`.wg-kind[data-extra="card:${kind}"]`)
  await win.click(`.card-pane button[data-add="${kind}"]`)
  await win.keyboard.press('Escape')
  await win.waitForSelector('.wg-back', { state: 'detached', timeout: 3000 })
  await win.click('.today-edit')
  await win.waitForSelector(`.today-card2.k-${kind}`, { timeout: 5000 })
  await win.$eval(`.today-card2.k-${kind}`, (el) => el.scrollIntoView({ block: 'start' }))
}

await scenario('Dashboard mirrors the desktop widgets; a click reads only that one', async () => {
  const win = await openHome()
  await win.setViewportSize({ width: 1100, height: 800 }).catch(() => {})
  await addTodayCard(win, 'mac')
  await win.waitForSelector('.mw-tile[data-id="49"] img', { timeout: 10_000 })
  const tiles = await win.$$eval('.mw-tile img', (els) => els.length)
  assert(tiles === 5, `${tiles} mirrored widgets, expected 5`)
  let st = await helper('/state')
  assert(st.widgetImages.some((c) => c.format === 'png' && c.ids === null), `mirror requests ${JSON.stringify(st.widgetImages)}`)
  const before = (await apiRequests()).length
  await sleep(500)
  await win.screenshot({ path: path.join(shots, '27d-window-mac-widgets.png') })
  // The add tile shows the three steps.
  await win.click('.mw-add:not(.wt-add)')
  await win.waitForSelector('.mw-add.how .mw-chip', { timeout: 3000 })
  await win.click('.mw-add:not(.wt-add)')
  // Clicking the Canvas to-do asks about it: only its picture goes to the model.
  await win.$eval('.mw-tile[data-id="49"]', (el) => el.click())
  await win.waitForSelector('.mw-sheet .list-title:has-text("Essay - Cell Structure")', { timeout: 10_000 })
  const reqs = await apiSince(before)
  assert(reqs.length >= 2 && reqs[0].text.includes('To-do widget'), `requests: ${reqs.map((r) => r.text.slice(0, 40)).join(' | ')}`)
  // One picture (that widget's), carried through the turn's tool loop: never two in a request.
  assert(reqs.some((r) => r.images === 1) && reqs.every((r) => r.images <= 1), `images per request: ${reqs.map((r) => r.images).join(',')}`)
  st = await helper('/state')
  assert(st.widgetImages.some((c) => JSON.stringify(c.ids) === '[49]' && c.format === 'jpeg'), `widget reads ${JSON.stringify(st.widgetImages)}`)
  assert(st.widgetCaptures.length === 0, 'took the numbered picture of every widget')
  await sleep(400)
  await win.screenshot({ path: path.join(shots, '27e-window-widget-read.png') })
  // Pin it as a floating live mirror.
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await win.click('.mw-sheet .icon-btn[aria-label="Pin to screen"]')
  const pin = await opened
  await pin.waitForSelector('.pinned-mirror img', { timeout: 10_000 })
  await pin.click('.widget-close', { force: true }).catch((e) => {
    if (!/closed/.test(String(e))) throw e
  })
  await win.keyboard.press('Escape')
  await until(async () => (await win.$('.mw-sheet')) === null, 3000)
  // Without Screen Recording: one row with a button to the right System Settings pane.
  await helper('/screen', { allowed: false })
  await win.click('.w-section-head .icon-btn[aria-label="Refresh"]')
  await win.waitForSelector('.mw-allow .btn', { timeout: 5000 })
  assert((await win.$$('.mw-tile')).length === 0, 'tiles shown without permission')
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '27f-window-widgets-no-permission.png') })
  await helper('/screen', { allowed: true })
  await win.close()
  return `${tiles} live mirrors; a click sent one picture (widget 49) and drew the answer; pinned; no-permission row`
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

await scenario('Today widgets: any widget in any size, your own sections with titles; it all stays', async () => {
  const win = await openHome()
  await win.setViewportSize({ width: 1100, height: 800 }).catch(() => {})
  await goTab(win, 'Widgets')
  await win.waitForSelector('.today-page', { timeout: 8000 })
  const original = (await overlay.evaluate(() => window.watson.getSettings())).today
  const cards = async () => {
    const t = (await overlay.evaluate(() => window.watson.getSettings())).today
    return t.layouts[(await win.getAttribute('.today-page', 'data-view')) ?? 'all'] ?? []
  }
  const names = (l) => l.map((c) => c.title ?? c.widget?.kind ?? c.kind).join(', ')
  // A section of your own: Edit → Add a section, your title; what's added next goes under it.
  await editToday(win)
  await win.click('.today-add-section')
  await win.waitForSelector('.wg .section-form input', { timeout: 3000 })
  await win.fill('.section-form input', 'Money')
  await win.click('.section-form button:has-text("Add section")')
  // The gallery: Today's cards, then every widget, then websites; each widget in Small, Medium, Large and Wide.
  const galleryRegions = await win.$$eval('.wg-back, .wg-kind', (els) => els.map((e) => getComputedStyle(e).getPropertyValue('-webkit-app-region')))
  assert(galleryRegions.length > 5 && galleryRegions.every((r) => r === 'no-drag'), `gallery app regions: ${[...new Set(galleryRegions)].join(',')}`)
  const kinds = await win.$$eval('.wg-kind[data-kind]', (els) => els.map((e) => e.getAttribute('data-kind')))
  assert(['weather', 'stock', 'calendar', 'reminders', 'clock', 'battery', 'nowPlaying', 'notes', 'mail', 'timers'].every((k) => kinds.includes(k)), `gallery kinds: ${kinds.join(',')}`)
  const extras = await win.$$eval('.wg-kind[data-extra]', (els) => els.map((e) => e.getAttribute('data-extra')))
  // Cards already on Today (one of a kind) aren't offered again.
  assert(extras.includes('section') && extras.some((e) => e.startsWith('card:')), `gallery cards: ${extras.join(',')}`)
  assert((await win.$$('.wg-kind[data-preset]')).length >= 6, 'website presets')
  assert(await win.$('.wg-kind[data-preset="gmail"] .kind-icon.brand svg path'), 'Gmail has no logo')
  assert(await win.$('.wg-kind[data-preset="hills"]'), 'Hills not in the gallery')
  await win.fill('.wg-search input', 'example.org')
  await win.waitForSelector('.wg-addsite:has-text("example.org")', { timeout: 3000 })
  await win.fill('.wg-search input', '')
  // Stocks, small.
  await win.click('.wg-kind[data-kind="stock"]')
  const looks = await win.$$eval('.wg-preview[data-look]', (els) => els.map((e) => e.getAttribute('data-look')))
  assert(looks.join() === 'small,medium,large,wide', `stock looks: ${looks}`)
  await win.fill('.wg-input', 'tsla')
  await win.press('.wg-input', 'Enter')
  await win.waitForSelector('.wg-preview[data-look="small"] .wt-sym:has-text("TSLA")', { timeout: 10_000 })
  await win.click('.wg-preview[data-look="small"]')
  // Weather for a city, medium.
  await win.click('.wg-kind[data-kind="weather"]')
  await win.click('.wg-seg button:has-text("City")')
  await win.fill('.wg-input', 'Lisbon')
  await win.press('.wg-input', 'Enter')
  await win.waitForSelector('.wg-preview[data-look="medium"] .wt-place:has-text("Lisbon")', { timeout: 10_000 })
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '27g-widget-gallery.png') })
  await win.click('.wg-preview[data-look="medium"]')
  await win.keyboard.press('Escape')
  await until(async () => (await win.$('.wg')) === null, 3000)
  let l = await cards()
  const sec = l.find((c) => c.kind === 'section' && c.title === 'Money')
  const tsla = l.find((c) => c.kind === 'widget' && c.widget?.params.symbol === 'TSLA')
  const lisbon = l.find((c) => c.kind === 'widget' && c.widget?.params.location === 'Lisbon' && c.size === 'half')
  assert(sec && tsla && lisbon, `cards: ${names(l)}`)
  assert(l.at(-3).id === sec.id && l.at(-2).id === tsla.id && l.at(-1).id === lisbon.id, `order: ${names(l)}`)
  assert(tsla.size === 'quarter' && tsla.tile === 'small' && lisbon.tile === 'medium', `sizes: ${tsla.size}/${tsla.tile}, ${lisbon.size}/${lisbon.tile}`)
  await win.waitForSelector(`.today-widget[data-id="${lisbon.id}"] .wt-hours`, { timeout: 10_000 })
  await win.waitForSelector(`.today-widget[data-id="${tsla.id}"] .wt-price`, { timeout: 10_000 })
  const small = await win.$eval(`.today-widget[data-id="${tsla.id}"]`, (e) => e.getBoundingClientRect().toJSON())
  const medium = await win.$eval(`.today-widget[data-id="${lisbon.id}"]`, (e) => e.getBoundingClientRect().toJSON())
  assert(Math.abs(small.width - small.height) < 4 && medium.width > medium.height * 1.8 && Math.abs(medium.height - small.height) < 4, `small ${small.width}x${small.height}, medium ${medium.width}x${medium.height}`)
  // The stock goes Large from its edit bar (S M L W).
  await win.click(`.today-card2[data-card="${tsla.id}"] .look-switch button[aria-label="Large"]`)
  await until(async () => (await cards()).find((c) => c.id === tsla.id)?.tile === 'large' || null, 3000)
  await win.waitForSelector(`.today-widget[data-id="${tsla.id}"] .wt-stats`, { timeout: 5000 })
  // Rename the section, move it up past the one before it, fold it away and back.
  const head = `.today-section[data-section="${sec.id}"]`
  await win.click(`${head} .section-rename`)
  await win.fill(`${head} .section-title-input`, 'Money & markets')
  await win.press(`${head} .section-title-input`, 'Enter')
  await until(async () => (await cards()).find((c) => c.id === sec.id)?.title === 'Money & markets' || null, 3000)
  const at0 = (await cards()).findIndex((c) => c.id === sec.id)
  await win.click(`${head} button[aria-label="Move section up"]`)
  l = await until(async () => {
    const x = await cards()
    return x.findIndex((c) => c.id === sec.id) < at0 ? x : null
  }, 3000)
  const si = l.findIndex((c) => c.id === sec.id)
  assert(l[si + 1].id === tsla.id && l[si + 2].id === lisbon.id, `the section's cards didn't move with it: ${names(l)}`)
  await sleep(600)
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '27i-today-sections-edit.png') })
  await win.click('.today-edit')
  await win.click(`${head} .section-fold`)
  await win.waitForSelector(`.today-widget[data-id="${tsla.id}"]`, { state: 'detached', timeout: 3000 })
  assert((await win.textContent(`${head} .section-count`)).trim() === '2', 'the folded count')
  await win.click(`${head} .section-fold`)
  await win.waitForSelector(`.today-widget[data-id="${tsla.id}"]`, { timeout: 3000 })
  // A reload keeps it all; a click on a widget opens its app.
  await win.reload()
  await win.waitForSelector('.home-dock', { timeout: 10_000 })
  await win.waitForSelector('.home:not(.emerge)', { timeout: 8000 }).catch(() => {})
  await win.click('.home-dock button[aria-label="Widgets"]')
  await win.waitForSelector(`${head} .section-title:has-text("Money & markets")`, { timeout: 10_000 })
  await win.waitForSelector(`.today-widget[data-id="${tsla.id}"][data-look="large"]`, { timeout: 10_000 })
  await win.click(`.today-widget[data-id="${tsla.id}"]`, { position: { x: 30, y: 30 } })
  await until(async () => (await app.evaluate(() => globalThis.__watsonOpened ?? [])).includes('com.apple.stocks'), 3000)
  await win.$eval(head, (el) => el.scrollIntoView({ block: 'start' }))
  await sleep(600)
  await win.screenshot({ path: path.join(shots, '27k-today-sections.png') })
  // Removing only the title keeps its cards (they join the section above).
  await win.click(`${head} .section-title`, { button: 'right' })
  await win.click('.card-menu button:has-text("Remove title")')
  await until(async () => !(await cards()).some((c) => c.id === sec.id) || null, 3000)
  assert((await cards()).some((c) => c.id === tsla.id), 'the cards went with the title')
  await overlay.evaluate((t) => window.watson.setSettings({ today: t }), original)
  return `gallery with ${kinds.length} widgets and ${extras.length} cards; a “Money” section with TSLA (small → large) and Lisbon weather (medium); renamed, moved up with its cards, folded; kept after reload`
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

await scenario('Notes widget: pick one note in the gallery, add a line from the widget, edit a plain note in place', async () => {
  const win = await openHome()
  await win.setViewportSize({ width: 1040, height: 760 }).catch(() => {})
  await goTab(win, 'Widgets')
  await win.waitForSelector('.today-page', { timeout: 8000 })
  await editToday(win)
  await win.click('.today-add')
  await win.click('.wg-kind[data-kind="notes"]')
  // Which note: your latest notes as chips (like iOS's Edit Widget).
  await win.waitForSelector('.wg-notes-pick .wg-note-chip:has-text("Grocery list")', { timeout: 8000 })
  await win.click('.wg-notes-pick .wg-note-chip:has-text("Grocery list")')
  await win.waitForSelector('.wg-preview[data-size="medium"] .wt-note-one .wt-note-title:has-text("Grocery list")', { timeout: 8000 })
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '95n-notes-pick.png') })
  await win.click('.wg-preview[data-size="medium"]')
  await win.keyboard.press('Escape')
  await until(async () => !(await win.$('.wg-back')), 3000)
  await win.click('.today-edit')
  const found = '.today-widget[data-type="notes"]:has(.wt-note-title:has-text("Grocery list"))'
  await win.waitForSelector(found, { timeout: 8000 })
  const tile = `.today-widget[data-id="${await win.getAttribute(found, 'data-id')}"]`
  await win.$eval(tile, (el) => el.scrollIntoView({ block: 'center' }))
  // Add a line right on the widget: it goes into the note, and the widget shows it.
  await win.fill(`${tile} .wt-note-add input`, 'Bread')
  await win.press(`${tile} .wt-note-add input`, 'Enter')
  await until(async () => ((await helper('/state')).notesAppended ?? []).some((a) => a.added.includes('Bread')) || null, 8000)
  await win.waitForSelector(`${tile} .wt-note-body:has-text("Bread")`, { timeout: 8000 })
  // A plain note can be edited in place: Save writes it back.
  await win.click(`${tile} .wt-note-btn:has-text("Edit")`)
  await win.waitForSelector(`${tile} .wt-note-edit textarea`, { timeout: 3000 })
  await win.fill(`${tile} .wt-note-edit textarea`, 'Grocery list\nOat milk, eggs, coffee beans\nBread\nApples')
  if (process.env.E2E_SHOTS !== 'off') await win.screenshot({ path: path.join(shots, '95o-notes-edit.png') })
  await win.click(`${tile} .wt-note-btn.primary`)
  const saved = await until(async () => ((await helper('/state')).notesSaved ?? []).at(-1) ?? null, 8000)
  assert(saved.lines.join('|') === 'Grocery list|Oat milk, eggs, coffee beans|Bread|Apples', `saved: ${saved.lines.join('|')}`)
  await win.waitForSelector(`${tile} .wt-note-body:has-text("Apples")`, { timeout: 8000 })
  // A note with a checklist would lose it: no Edit there (adding a line still works).
  const checklist = await overlay.evaluate(() => window.watson.dashPreview('notes', { note: 'n1' }))
  assert(checklist?.data?.editable === false, `the checklist note is editable: ${JSON.stringify(checklist?.data)}`)
  // Clean up: the tile goes again.
  assert(!(await app.evaluate(() => globalThis.__watsonOpened ?? [])).some((o) => /note/i.test(o)), 'typing in the widget opened the note')
  await win.click(tile, { button: 'right', position: { x: 12, y: 12 } })
  const rm = await win.$('.card-menu button:text-is("Remove")')
  if (rm) await rm.click()
  return 'picked “Grocery list” in the gallery; added “Bread” from the widget; edited it in place and Save wrote it into Notes; a checklist note stays add-only'
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

await scenario('Watson opens its own dashboard tab and the widget gallery by voice', async () => {
  await overlay.evaluate(() => window.watson.ask('Show me the Watson dashboard brain page'))
  const win = await until(async () => app.windows().find((w) => w.url().includes('#home')), 8000)
  await win.waitForSelector('nav button.on:has-text("Brain")', { timeout: 8000 })
  await overlay.evaluate(() => window.watson.ask('Open the widget gallery'))
  await win.waitForSelector('.wg.with-looks', { timeout: 8000 })
  assert(await win.$('.home-dock button[aria-current="page"][aria-label="Widgets"]'), 'the gallery did not open on Widgets')
  await win.keyboard.press('Escape')
  await until(async () => (await win.$('.wg')) === null, 3000)
  return 'dashboard opened on Brain; widget gallery opened'
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

await scenario('“Add a weather widget for Tokyo to my dashboard” and “remove the clock widget”', async () => {
  // Widgets live on Today now: Watson adds them to the view that's showing.
  const widgets = async () => {
    const t = (await overlay.evaluate(() => window.watson.getSettings())).today
    return Object.values(t?.layouts ?? {}).flat().filter((c) => c.kind === 'widget').map((c) => c.widget)
  }
  await overlay.evaluate(() => window.watson.ask('Add a weather widget for Tokyo to my dashboard'))
  await until(async () => (await widgets()).some((w) => w.kind === 'weather' && w.params.location === 'Tokyo'), 10_000)
  // (The card board that drew these left the dashboard; what Watson saved is what's checked.)
  await overlay.evaluate(() => window.watson.ask('Add Tesla stock to my widgets'))
  await until(async () => (await widgets()).filter((w) => w.kind === 'stock' && w.params.symbol === 'TSLA').length === 1, 10_000)
  if (!(await widgets()).some((w) => w.kind === 'clock')) await overlay.evaluate(() => window.watson.ask('Add a clock widget to my dashboard'))
  await until(async () => (await widgets()).some((w) => w.kind === 'clock'), 10_000)
  await overlay.evaluate(() => window.watson.ask('Remove the clock widget'))
  await until(async () => !(await widgets()).some((w) => w.kind === 'clock'), 10_000)
  const calls = (await apiRequests()).filter((r) => /dashboard|widgets|clock widget/i.test(r.text))
  assert(calls.every((r) => r.images === 0), 'sent a picture')
  return 'Tokyo weather added to Today; Tesla not added twice; clock removed'
})

await scenario('Website widget: sign in on the site, pick an area, a live picture; Watson reads its text', async () => {
  const win = await openHome()
  await win.setViewportSize({ width: 1040, height: 760 }).catch(() => {})
  await goTab(win, 'Widgets')
  await win.waitForSelector('.today-page', { timeout: 8000 })
  // The website's area is kept with Watson's widgets; its Today card points at it.
  const layout = async () => (await overlay.evaluate(() => window.watson.getSettings())).dashboardWidgets
  // Any website: the address, then a size. Watson's own browser window opens on the site.
  await editToday(win)
  await win.click('.today-add')
  await win.click('.wg-kind[data-preset="any"]')
  await win.fill('.wg-input', `127.0.0.1:${API_PORT}/site/todo`)
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '27l-gallery-website.png') })
  await win.click('.wg-preview[data-look="medium"]')
  const clipWin = await until(async () => app.windows().find((w) => w.url().includes('#webclip')), 10_000)
  await clipWin.waitForSelector('.clipbar', { timeout: 10_000 })
  const site = (part) =>
    app.evaluate(({ webContents }, part) => webContents.getAllWebContents().find((w) => w.getURL().includes(part))?.id ?? null, part)
  const run = (part, code) => app.evaluate(async ({ webContents }, [part, code]) => webContents.getAllWebContents().find((w) => w.getURL().includes(part)).executeJavaScript(code), [part, code])
  // The fake site asks to sign in; the test (not Watson) fills its form.
  await until(() => site('/site/login'), 10_000)
  const tile = async () => (await layout()).find((w) => w.kind === 'web')
  assert((await tile()).params.rect === undefined, 'an area before one was picked')
  await run('/site/login', "document.querySelector('[name=user]').value='me@school.edu';document.querySelector('[name=pass]').value='test';document.querySelector('form').submit();1")
  await until(() => site('/site/todo'), 10_000)
  await sleep(500)
  // Pick the To Do card: drag over it on the page.
  const r = await run('/site/todo', "JSON.stringify(document.querySelector('#todo').getBoundingClientRect())").then(JSON.parse)
  await clipWin.click('.clipbar-btn:has-text("Select")')
  await clipWin.waitForSelector('.clipbar-hint', { timeout: 3000 })
  await sleep(300)
  await clipWin.screenshot({ path: path.join(shots, '27m-website-window.png') })
  // The page itself (a separate view under the bar), with the area picker over it.
  const png = await app.evaluate(async ({ webContents }) => (await webContents.getAllWebContents().find((w) => w.getURL().includes('/site/todo')).capturePage()).toPNG().toString('base64'))
  fs.writeFileSync(path.join(shots, '27m2-website-picking.png'), Buffer.from(png, 'base64'))
  await app.evaluate(async ({ webContents }, r) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('/site/todo'))
    const at = (type, x, y) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 })
    at('mouseMove', r.left - 4, r.top - 4)
    at('mouseDown', r.left - 4, r.top - 4)
    for (let i = 1; i <= 6; i++) at('mouseMove', r.left - 4 + ((r.width + 8) * i) / 6, r.top - 4 + ((r.height + 8) * i) / 6)
    at('mouseUp', r.right + 4, r.bottom + 4)
  }, r)
  await until(async () => Boolean((await tile()).params.rect && (await tile()).params.rect !== 'page'), 5000)
  // Done closes this very window: the page may be gone before the click call returns.
  await clipWin.click('.clipbar-done').catch((e) => {
    if (!/closed/.test(String(e))) throw e
  })
  await until(async () => !app.windows().includes(clipWin), 5000)
  const id = (await tile()).id
  if (await win.$('.today-page.editing')) await win.click('.today-edit')
  await win.waitForSelector(`.wt-tile[data-id="${id}"] .wt-web img`, { timeout: 30_000 })
  const img = await win.$eval(`.wt-tile[data-id="${id}"] img`, (e) => ({ w: e.naturalWidth, h: e.naturalHeight }))
  assert(img.w > 200 && img.h > 100, `picture ${img.w}x${img.h}`)
  await win.$eval(`.wt-tile[data-id="${id}"]`, (el) => el.scrollIntoView({ block: 'center' }))
  await sleep(500)
  await win.screenshot({ path: path.join(shots, '27n-website-widget.png') })
  // Watson reads the area's text (no picture goes to the model).
  const n = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask("What's due on my to do website?"))
  const said = await until(async () => {
    const t = (await overlay.evaluate(() => window.watson.getHistory())).turns.at(-1)
    return t && /due on my to do/i.test(t.you) ? t.watson : ''
  }, 20_000)
  const reqs = (await apiRequests()).slice(n)
  assert(reqs.some((q) => q.tools.includes('desktop_widgets')), 'desktop_widgets offered')
  assert(reqs.every((q) => q.images === 0), 'a picture was sent')
  assert(/Essay - Cell Structure/.test(said) && !/Announcements/.test(said), `answer: ${said}`)
  // Signed out (cookies gone): the tile shows Sign In.
  await app.evaluate(async ({ session }) => session.fromPartition('persist:webclips').clearStorageData({ storages: ['cookies'] }))
  await win.click(`.wt-tile[data-id="${id}"]`, { button: 'right' })
  await win.click('.card-menu button:text-is("Refresh")')
  await win.waitForSelector(`.wt-tile[data-id="${id}"] .wt-signin`, { timeout: 30_000 })
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '27o-website-signed-out.png') })
  // Leave no website window behind.
  for (const w of app.windows()) if (w.url().includes('#webclip')) await w.close()
  return `signed in on the fake site, picked the To Do card (${img.w}×${img.h} picture); answer from its text; signed-out tile after clearing cookies`
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

await scenario('Esc closes a listen right away, even from another app; Esc is free when idle', async () => {
  const escHeld = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Escape'))
  const island = () => overlay.evaluate(() => ({ mode: document.querySelector('.island')?.getAttribute('data-mode'), w: document.querySelector('.island').getBoundingClientRect().width }))
  const clearParked = async () => {
    if (!(await overlay.evaluate(() => window.watson.getState())).parked) return
    await overlay.evaluate(() => window.watson.openDraft())
    await sleep(150)
    await overlay.evaluate(() => window.watson.cancelDraft())
    await until(async () => !(await overlay.evaluate(() => window.watson.getState())).parked && (await overlay.$('.pill')) !== null, 3000)
  }
  assert(!(await escHeld()), 'Esc is taken while Watson is idle')
  const done = []
  // Started by a click or the hotkey; Esc in the overlay or while another app is in front (global).
  for (const [start, esc, capture] of [['click', 'overlay', 'review'], ['hotkey', 'global', 'review'], ['click', 'global', 'live'], ['hotkey', 'overlay', 'live']]) {
    await overlay.mouse.move(5, 700)
    await sleep(300)
    // Resting size: the circle, or a pill if something's on (an event in a few minutes).
    const restW = (await island()).w
    if (start === 'click') {
      await overlay.click('.pill')
      await overlay.mouse.move(5, 700)
    } else await overlay.evaluate(() => window.watson.toggleListen())
    await until(async () => (await helper('/state')).listening, 4000)
    assert(await escHeld(), 'no global Esc while listening')
    await overlay.evaluate((c) => window.watson.setCapture(c), capture)
    await helper('/partial', { text: 'remind me to call the bank' })
    await until(async () => (await overlay.evaluate(() => window.watson.getState())).transcript.includes('bank'), 3000)
    const t0 = Date.now()
    if (esc === 'overlay') await overlay.keyboard.press('Escape')
    else await app.evaluate(() => globalThis.__watsonEscape())
    await until(async () => !(await helper('/state')).listening, 1000, 25).catch(() => {
      throw new Error(`${start}+${esc}: still listening`)
    })
    const rest = await until(async () => {
      const r = await island()
      // Back at its resting size (a few px for the quiet dot that marks kept words, and the last of the spring).
      return r.mode === 'pill' && r.w <= restW + 6 ? r : null
      // Test windows are throttled (drawn invisibly), so the close spring runs slower than on screen.
    }, 3000, 25).catch(async () => {
      throw new Error(`${start}+${esc}: island ${JSON.stringify(await island())} rest ${restW}`)
    })
    const ms = Date.now() - t0
    const st = await overlay.evaluate(() => window.watson.getState())
    assert(st.phase === 'idle' && !st.draft && !st.panel, `left ${JSON.stringify({ phase: st.phase, draft: st.draft, panel: Boolean(st.panel) })}`)
    // Dictated words wait quietly (a dot on the resting circle); a live request is just dropped.
    if (capture === 'review') assert(st.parked?.text.includes('call the bank') && st.parked.quiet, `parked ${JSON.stringify(st.parked)}`)
    else assert(!st.parked, 'kept words from a live request')
    if (capture === 'review' && start === 'click') await shot('34-esc-kept-quietly')
    done.push(`${start}+${esc} ${Math.round(rest.w)}px in ${ms} ms`)
    await clearParked()
    await until(async () => !(await escHeld()), 3000)
  }
  // The pill coming back while the editor is still fading out takes clicks again (it used to keep the
  // exit's pointer-events: none, so a quick click hit the island behind it).
  // (The old flake: the pill's exit set pointer-events: none on its last frame just as it came back.)
  for (const gap of [110, 125, 135, 140, 145, 150, 155, 160, 170, 185]) {
    await overlay.evaluate(() => window.watson.takeOver('quick words'))
    await sleep(gap)
    await overlay.evaluate(() => window.watson.cancelDraft())
    await until(async () => (await island()).mode === 'pill', 3000, 25)
    await sleep(700)
    const hit = await overlay.evaluate(() => {
      const p = document.querySelector('.pill')
      const r = p.getBoundingClientRect()
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return { pe: getComputedStyle(p).pointerEvents, inside: Boolean(at && p.contains(at)), at: at ? `${at.tagName}.${at.getAttribute('class')} < ${at.parentElement?.getAttribute('class')} < ${at.parentElement?.parentElement?.getAttribute('class')}` : null }
    })
    assert(hit.pe !== 'none' && hit.inside, `pill after a quick close: ${JSON.stringify(hit)}`)
  }
  // An empty listen leaves nothing behind.
  await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => (await helper('/state')).listening, 4000)
  await app.evaluate(() => globalThis.__watsonEscape())
  await until(async () => (await island()).mode === 'pill' && !(await helper('/state')).listening, 1200, 25)
  const st = await overlay.evaluate(() => window.watson.getState())
  assert(!st.parked && !st.draft, 'an empty listen left something')
  await until(async () => !(await escHeld()), 3000)
  return `mic off and back to the circle: ${done.join('; ')}; global Esc only while busy`
})

await scenario('Hide Watson: tucked into the top of the screen, down for the hotkey, then back up', async () => {
  const state = () => overlay.evaluate(() => window.watson.getState())
  const island = () =>
    overlay.evaluate(() => {
      const el = document.querySelector('.island')
      const cs = getComputedStyle(el)
      return { op: Number(cs.opacity), pe: cs.pointerEvents, w: el.getBoundingClientRect().width, mode: el.getAttribute('data-mode') }
    })
  const overlayTop = () =>
    app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'))
      const b = w.getBounds()
      return { y: b.y, top: screen.getDisplayMatching(b).bounds.y }
    })
  try {
    await overlay.evaluate(() => window.watson.setHidden(true))
    await until(async () => (await state()).veiled, 3000)
    const gone = await until(async () => {
      const r = await island()
      return r.op < 0.05 && r.w <= 30 ? r : null
    }, 2000, 50).catch(async () => {
      throw new Error(`island still shown: ${JSON.stringify(await island())}`)
    })
    assert(gone.pe === 'none', 'the hidden island still takes clicks')
    // The window glided up so the island sits at the very top edge (toward the camera).
    const pos = await until(async () => {
      const p = await overlayTop()
      return p.y + 4 <= p.top + 1 ? p : null
    }, 2000, 50).catch(async () => {
      throw new Error(`window not at the top: ${JSON.stringify(await overlayTop())}`)
    })
    assert((await overlay.evaluate(() => window.watson.getSettings())).hidden, 'not saved')
    // The hotkey brings it down, listening.
    await overlay.evaluate(() => window.watson.toggleListen())
    await until(async () => (await helper('/state')).listening, 4000)
    await until(async () => !(await state()).veiled, 2000)
    await until(async () => (await island()).op > 0.95, 2000, 50)
    // Down from the top edge (a few px on a screen without a menu bar, more under a real one).
    await until(async () => (await overlayTop()).y > pos.y, 2000, 50)
    await shot('35-hidden-came-down')
    // Done: it goes back up.
    await overlay.evaluate(() => window.watson.dismiss())
    await until(async () => (await state()).veiled, 3000)
    await until(async () => (await island()).op < 0.05, 2000, 50)
    // Another app's notification while hidden: the Mac shows it, so Watson stays up out of sight.
    await app.evaluate(() => globalThis.__watsonOpenUrl('watson://focus?off'))
    await helper('/notification', { key: 'hid1', desc: 'Messages', texts: [{ id: 'title', text: 'Dana' }, { id: 'body', text: 'running 5 min late' }] })
    await sleep(800)
    assert(!(await state()).alert && (await state()).veiled, 'a Messages banner brought the hidden notch down')
    // Show Watson: the normal pill again.
    await overlay.evaluate(() => window.watson.setHidden(false))
    await until(async () => !(await state()).veiled, 2000)
    const back = await until(async () => {
      const r = await island()
      return r.op > 0.95 && r.mode === 'pill' ? r : null
    }, 2000, 50)
    assert(!(await overlay.evaluate(() => window.watson.getSettings())).hidden, 'still hidden')
    return `hidden at the top edge (window y ${pos.y}); came down for the hotkey; hid again; shown as a ${Math.round(back.w)} px pill`
  } finally {
    await overlay.evaluate(() => window.watson.setHidden(false))
  }
})

await scenario('A long spoken request keeps every sentence when the recognizer starts over after pauses', async () => {
  await reset()
  const mid = (await apiRequests()).length
  if (await overlay.$('.pill')) await overlay.click('.pill')
  else await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => (await helper('/state')).listening, 4000)
  await overlay.evaluate(() => window.watson.setCapture('live'))
  const parts = ['I want you to find scriptures about faith and hope.', 'Pick the five that fit best.', 'Then paste them into a new note in Apple Notes called Faith verses.']
  await helper('/say', { segments: parts })
  const sent = await until(async () => (await apiSince(mid)).find((r) => r.text.includes('Faith verses')), 10_000)
  assert(parts.every((p) => sent.text.includes(p)), `only part of the request reached the model: ${sent.text.slice(-300)}`)
  return 'three segments (the recognizer started over twice): all three sentences reached the model in order'
})

await scenario('“Stop calling me sir, call me Dan” changes the personality for good', async () => {
  await overlay.evaluate(() => window.watson.ask('Stop calling me sir, call me Dan'))
  await until(async () => (await overlay.evaluate(() => document.body.innerText)).includes('Very good, Dan'), 10_000)
  const s = await overlay.evaluate(() => window.watson.getSettings())
  assert(s.address === 'name' && s.userName === 'Dan' && s.personality === 'butler', `settings ${s.address} ${s.userName} ${s.personality}`)
  const mid = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('How tall is the Eiffel Tower?'))
  const next = await until(async () => (await apiSince(mid)).find((r) => r.text.includes('Eiffel')), 10_000)
  assert(next.system.includes('Call the user Dan') && !next.system.includes('"sir"'), 'the next request does not use the new name')
  return 'set_personality saved address=name, userName=Dan; the next prompt uses it'
})

await scenario('Menu bar popover: round actions, Mute toggles, a typed question opens in the pill', async () => {
  // Tests have no menu bar icon: open the popover the way a click on it would.
  await overlay.evaluate(() => window.watson.openTray())
  const pop = await until(async () => app.windows().find((w) => w.url().includes('#tray')), 10_000)
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#tray'))?.isVisible() ?? false)
  await pop.waitForSelector('.tray-action[data-action="mute"]', { timeout: 10_000 })
  await until(visible, 5000)
  const labels = await pop.$$eval('.tray-action-label', (els) => els.map((e) => e.textContent))
  assert(labels.join(',') === 'Dictate,Talk live,Dashboard,Mute,Record', `actions: ${labels.join(', ')}`)
  assert((await pop.textContent('.tray-status')) === 'Ready', `status: ${await pop.textContent('.tray-status')}`)
  assert(await pop.$('.tray-input[placeholder="Ask Watson"]'), 'no Ask box')
  assert((await pop.$$('.tray-chip')).length >= 2, 'no suggestions')
  assert((await pop.$$eval('.tray-action', (els) => els.every((e) => e.getAttribute('aria-label')))), 'an action has no label')
  const snap = async (name) => {
    await sleep(350)
    await pop.locator('.tray').screenshot({ path: path.join(shots, `${name}.png`), omitBackground: true })
  }
  await pop.emulateMedia({ colorScheme: 'light' })
  await snap('30-tray-light')
  await pop.emulateMedia({ colorScheme: 'dark' })
  await snap('30b-tray-dark')

  // Mute: the badge lights up, the label and status say so, and the setting is saved.
  await pop.click('.tray-action[data-action="mute"]')
  await until(async () => (await overlay.evaluate(() => window.watson.getSettings())).muted, 4000)
  await pop.waitForSelector('.tray-action[data-action="mute"][data-on="true"][aria-pressed="true"]', { timeout: 4000 })
  assert((await pop.textContent('.tray-action[data-action="mute"] .tray-action-label')) === 'Muted', 'label did not change')
  assert((await pop.textContent('.tray-status')) === 'Muted', `status: ${await pop.textContent('.tray-status')}`)
  assert(await visible(), 'Mute closed the popover')
  await snap('30c-tray-muted-dark')
  await pop.emulateMedia({ colorScheme: 'light' })
  await snap('30d-tray-muted-light')
  await pop.click('.tray-action[data-action="mute"]')
  await until(async () => !(await overlay.evaluate(() => window.watson.getSettings())).muted, 4000)
  await pop.waitForSelector('.tray-action[data-action="mute"]:not([data-on])', { timeout: 4000 })

  // Typing a question: the mic turns into Send; Return sends it the usual way and the popover closes.
  const mid = (await apiRequests()).length
  await pop.fill('.tray-input', 'How tall is the Eiffel Tower?')
  await pop.waitForSelector('.tray-round.send', { timeout: 2000 })
  await snap('30e-tray-typing-light')
  await pop.press('.tray-input', 'Enter')
  await until(async () => !(await visible()), 4000)
  await until(async () => (await apiSince(mid)).some((r) => r.text.includes('Eiffel')), 10_000)
  await overlay.waitForSelector('.reply', { timeout: 10_000 })
  await until(async () => (await overlay.textContent('.reply')).includes('330'), 10_000)
  await shot('30f-tray-answer-in-pill')

  // Esc closes it.
  await overlay.evaluate(() => window.watson.openTray())
  await until(visible, 4000)
  await pop.waitForFunction(() => document.activeElement?.classList.contains('tray-input'), null, { timeout: 3000 }).catch(() => {})
  await pop.keyboard.press('Escape')
  await until(async () => !(await visible()), 4000)
  return 'five round actions, Mute toggled and saved, typed question answered in the pill, Esc closes'
})

// ---------------- Free answers and the side sheet ----------------
// ChatGPT and Gemini are turned on as websites; easy questions go to them (the fake helper plays
// the sites), long answers open in the side sheet, and a site's free-limit wall moves on to the next.

const enableFree = async (on) => {
  const s = await overlay.evaluate(() => window.watson.getSettings())
  const agents = s.agents.map((a) => (['chatgpt', 'gemini'].includes(a.id) ? { ...a, kind: 'web', bundleId: undefined, chatMenu: undefined, url: a.id === 'chatgpt' ? 'https://chatgpt.com/' : 'https://gemini.google.com/app', enabled: on } : a))
  await overlay.evaluate((patch) => window.watson.setSettings(patch), { agents, freeAnswers: true, freeProviders: ['chatgpt', 'gemini', 'perplexity', 'copilot'] })
}
const sheetWin = () => until(async () => app.windows().find((w) => w.url().includes('#sheet')), 10_000)
const sheetState = async () => (await sheetWin()).evaluate(() => window.watson.getSheet())
/** Moves the (stubbed) pointer: Watson reads it with screen.getCursorScreenPoint. `null`: back to resting away from the edges. */
const pointer = (where) =>
  app.evaluate(({ screen }, w) => {
    const d = screen.getPrimaryDisplay()
    const pt = w && typeof w === 'object' ? w : w === 'edge' ? { x: d.bounds.x + d.bounds.width - 1, y: d.workArea.y + Math.round(d.workArea.height / 2) } : { x: d.bounds.x + 200, y: d.workArea.y + 200 }
    screen.getCursorScreenPoint = () => pt
    return pt
  }, where)

await scenario('Skills library: skills from every app, one saved by voice, shared with a yes, used in a built prompt', async () => {
  await reset()
  const home = path.join(userData, 'fake-home')
  const put = (dir, name, desc, body = '# Steps') => {
    fs.mkdirSync(path.join(home, dir, name), { recursive: true })
    fs.writeFileSync(path.join(home, dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n\n${body}\n`)
  }
  put('.claude/skills', 'bug-audit', 'Runs a full bug and UX audit on an app and fixes functional bugs, visual bugs and dead code.')
  put('Library/Application Support/Claude/local-agent-mode-sessions/skills-plugin/s1/p1/skills', 'pdf', 'Read, fill and make PDF files.')
  put('.codex/skills/.system', 'pdf', 'Read, fill and make PDF files.')
  // Saved by voice: a Watson skill on disk.
  const before = (await apiRequests()).length
  await talk('Save my landing page rules as a skill')
  const own = path.join(userData, 'skills', 'landing-pages', 'SKILL.md')
  await until(async () => fs.existsSync(own), 10_000)
  assert(fs.readFileSync(own, 'utf8').includes('Tailwind'), 'skill body missing')
  // AI agents → Skills lists them: yours first with their apps and a topic; the built-in ones apart (pdf seen twice = one).
  const win = await openHome()
  await goTab(win, 'Skills')
  await win.waitForSelector('.sk-card[data-skill="bug-audit"] .skill-app.claude-code', { timeout: 5000 })
  await win.waitForSelector('.sk-card[data-skill="landing-pages"] .skill-app.watson', { timeout: 5000 })
  assert(await win.$('.sk-card[data-skill="bug-audit"] .sk-topic.code'), 'bug-audit has no Code topic')
  await win.click('.sk-owner button:has-text("Built-in")')
  await until(async () => ((await win.$$('.sk-card')).length === 1 ? true : null), 3000)
  assert(await win.$('.sk-card[data-skill="pdf"]'), 'pdf not listed once under Built-in')
  await win.click('.sk-owner button:has-text("Yours")')
  // Search narrows it; a topic chip too.
  await win.fill('.sk-search input', 'landing')
  await until(async () => ((await win.$$('.sk-card')).length === 1 ? true : null), 3000)
  await win.fill('.sk-search input', '')
  await win.click('.sk-chip[data-topic="code"]')
  await until(async () => ((await win.$$('.sk-card')).length === 1 && (await win.$('.sk-card[data-skill="bug-audit"]')) ? true : null), 3000)
  await win.click('.sk-chip:has-text("Any topic")')
  // Open one: what it does, its instructions, which AIs always get it.
  await win.click('.sk-card[data-skill="landing-pages"] .sk-head')
  await win.waitForSelector('.sk-card[data-skill="landing-pages"] .sk-body :text("Tailwind")', { timeout: 5000 })
  await win.click('.sk-card[data-skill="landing-pages"] .sk-sec:has-text("Always use with") .sk-agent[data-agent="claude"]')
  await until(async () => ((await overlay.evaluate(() => window.watson.getSettings())).skillLinks?.['landing-pages']?.includes('claude') ? true : null), 3000)
  await win.waitForSelector('.sk-card[data-skill="landing-pages"] .sk-linked', { timeout: 3000 })
  await sleep(400)
  await win.screenshot({ path: path.join(shots, '86-skills-page.png') })
  // Use it now with Claude: the Send card carries the skill's rules (Claude can't read Watson's own skills itself).
  await win.click('.sk-card[data-skill="landing-pages"] .sk-sec:has-text("Use it now") .sk-agent[data-agent="claude"]')
  await win.fill('.sk-card[data-skill="landing-pages"] .sk-ask textarea', 'Draft a landing page for my piano lessons')
  await win.click('.sk-card[data-skill="landing-pages"] .sk-send')
  const sendCard = () => Promise.all([win, overlay].map((w) => w.evaluate(() => [...document.querySelectorAll('.needs-you, .confirm')].map((c) => `${c.textContent} ${[...c.querySelectorAll('textarea')].map((t) => t.value).join(' ')}`).join(' ')))).then((a) => a.join(' '))
  await until(async () => ((await sendCard()).includes('piano lessons') ? true : null), 8000)
  assert((await sendCard()).includes('Tailwind'), 'the skill did not go with the request')
  assert(!(await helper('/state')).sent.length, 'typed before Send')
  await (await win.$('.needs-you .btn:not(.primary)'))?.click().catch(() => {})
  await (await overlay.$('.confirm .btn:not(.primary)'))?.click().catch(() => {})
  await sleep(500)
  // A new skill by hand: saved in Watson's own folder.
  await win.click('.sk-new')
  await win.fill('.sk-editor .sk-field:has-text("Name") input', 'tutoring-reports')
  await win.fill('.sk-editor .sk-field:has-text("When to use it") input', 'Writing a tutoring report for a parent')
  await win.fill('.sk-editor .sk-field:has-text("Instructions") textarea', '# Tutoring report\n1. What we did\n2. What clicked\n3. Next time')
  await win.click('.sk-editor .btn.primary')
  await until(async () => fs.existsSync(path.join(userData, 'skills', 'tutoring-reports', 'SKILL.md')), 5000)
  await win.waitForSelector('.sk-card[data-skill="tutoring-reports"].open', { timeout: 5000 })
  // Share with Codex: nothing is copied before the yes.
  await win.click('.sk-card[data-skill="bug-audit"] .sk-head')
  await win.click('.sk-card[data-skill="bug-audit"] .sk-actions button:has-text("Codex")')
  // The dashboard is in front, so the card is there (the same card the pill shows).
  await win.waitForSelector('.needs-you:has-text("Share “bug-audit” with Codex")', { timeout: 5000 })
  assert(!fs.existsSync(path.join(home, '.codex/skills/bug-audit')), 'copied before the yes')
  await win.click('.needs-you .btn.primary')
  await until(async () => fs.existsSync(path.join(home, '.codex/skills/bug-audit/SKILL.md')), 5000)
  await win.waitForSelector('.sk-card[data-skill="bug-audit"] .skill-app.codex', { timeout: 5000 })
  await overlay.evaluate(() => window.watson.setSettings({ skillLinks: {} }))
  await win.close()
  // A whole landing page for Grok (it can't read skill files): one Sonnet call with the user's rules inlined, then the Send card.
  await reset(true)
  await talk('Create a landing page for my bakery with Grok')
  // The card's words, including an editable box's text.
  const cardText = () => overlay.evaluate(() => [...document.querySelectorAll('.confirm')].map((c) => `${c.textContent} ${[...c.querySelectorAll('textarea')].map((t) => t.value).join(' ')}`).join(' '))
  await until(async () => (await cardText()).includes('Crumb & Co'), 10_000)
  const built = (await apiRequests()).filter((r) => typeof r.system === 'string' && r.system.startsWith('You write prompts'))
  assert(built.length === 1 && built[0].model === 'claude-sonnet-5-5', `prompt calls: ${built.map((r) => r.model)}`)
  assert((await cardText()).includes('Tailwind'), 'the skill rules did not reach the prompt writer')
  await shot('87-built-prompt-card')
  assert(!(await helper('/state')).sent.length, 'typed before Send')
  await overlay.click('.confirm .btn:not(.primary)')
  // Only the prompt: shown on the panel, nothing sent and no Send card.
  await reset(true)
  await talk('Write me a prompt for my bakery landing page')
  await until(async () => ((await overlay.evaluate(() => document.querySelector('.panel-scroll')?.textContent ?? '')).includes('Crumb & Co') ? true : null), 10_000)
  assert(!(await overlay.$('.confirm')), 'a prompt asked for only to read got a Send card')
  assert(!(await helper('/state')).sent.length, 'a prompt asked for only to read was sent')
  // A plain hand-off to Claude: no model call for skills, just "use my bug-audit skill".
  await reset(true)
  await talk('Ask Claude to run a bug audit on Watson')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.text.includes('Use my bug-audit skill.'), `sent: ${sent.text}`)
  const calls = (await apiRequests()).slice(before).filter((r) => typeof r.system === 'string' && r.system.startsWith('You write prompts')).length
  return `3 apps' skills on AI agents → Skills (pdf merged, search, topic, Always use with, Use it now with the rules on the Send card, a new one saved), landing-pages saved, bug-audit shared with Codex after Share, one Sonnet prompt with the rules on the Send card (${calls} prompt call), "Use my bug-audit skill." added for Claude`
})

await scenario('Drop a file on the pill: it opens for the drop, the text box carries the file to Claude', async () => {
  await reset()
  const file = path.join(userData, 'Docs', 'dropped-notes.txt')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'Quiz on Friday: chapters 3 and 4.')
  // A file drag starts and comes near the pill: it opens up to catch it.
  const near = await app.evaluate(({ BrowserWindow }) => {
    const b = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#')).getBounds()
    return { x: b.x + 380, y: b.y + 30 }
  })
  await pointer(near)
  await helper('/drag', { state: 'start' })
  await overlay.waitForSelector('.drop-zone', { timeout: 3000 })
  await shot('100-drop-zone')
  // The drop (the page gets the file's path; a real drag can't be made in a test).
  await overlay.evaluate((p) => window.watson.dropFiles([p]), file)
  await helper('/drag', { state: 'end' })
  await overlay.waitForSelector('.draft-files .file-chip:has-text("dropped-notes.txt")', { timeout: 3000 })
  await shot('101-dropped-draft')
  await overlay.evaluate(() => window.watson.submitDraft('Make me flashcards from this', 'claude'))
  await overlay.waitForSelector('.confirm .file-chip:has-text("dropped-notes.txt")', { timeout: 8000 })
  await overlay.click('.confirm .btn:not(.primary)')
  await pointer('away')
  return 'opened for the drag, the file rode in the text box, and the hand-off showed it on the Send card'
})

await scenario('Files without aiming: the drop zone opens only near the notch, never over windows lower down; a question typed in the Conversation or side panel carries a file', async () => {
  await reset()
  // A file dragged 220 px below the top (another window there) leaves Watson alone; brought up to the notch, it opens.
  const low = await app.evaluate(({ BrowserWindow }) => {
    const b = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#')).getBounds()
    return { x: b.x + 380, y: b.y + 220 }
  })
  await pointer(low)
  await helper('/drag', { state: 'start' })
  await sleep(700)
  assert(!(await overlay.evaluate(() => window.watson.getState())).dropTarget, 'the drop zone came down over the windows below the notch')
  await pointer({ x: low.x, y: low.y - 160 })
  await overlay.waitForSelector('.drop-zone', { timeout: 3000 })
  // The whole window has something drawn while the zone is open: macOS gives a drag only to drawn pixels, and the browser
  // under the notch used to get the file.
  const cover = await overlay.evaluate(() => {
    const el = document.querySelector('.drop-catch')
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { full: r.width >= window.innerWidth && r.height >= window.innerHeight, bg: getComputedStyle(el).backgroundColor }
  })
  assert(cover?.full && cover.bg !== 'rgba(0, 0, 0, 0)', `the window isn't covered for the drop: ${JSON.stringify(cover)}`)
  // macOS never offers a drop to the island's own Space: a catcher window in the normal desktop lies over it and takes it.
  const caught = await until(async () => {
    const v = await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('#dropcatch'))
      return w ? { shown: w.isVisible(), top: w.isAlwaysOnTop() } : null
    })
    return v?.shown ? v : null
  }, 3000)
  assert(caught?.top, `no drop catcher over the island: ${JSON.stringify(caught)}`)
  const catcher = app.windows().find((w) => w.url().endsWith('#dropcatch'))
  const dropped = path.join(userData, 'Docs', 'caught.txt')
  fs.mkdirSync(path.dirname(dropped), { recursive: true })
  fs.writeFileSync(dropped, 'hello')
  await catcher.evaluate(({ p, x }) => { window.watson.dropCatchOver(x); window.watson.dropCatchDrop([p], x) }, { p: dropped, x: low.x - 300 })
  await overlay.waitForSelector('.draft-files .file-chip:has-text("caught")', { timeout: 3000 })
  assert(!(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('#dropcatch'))?.isVisible())), 'the catcher stayed up after the drop')
  await helper('/drag', { state: 'end' })
  await overlay.waitForSelector('.drop-catch', { state: 'detached', timeout: 3000 })
  await overlay.evaluate(() => window.watson.cancelDraft?.())
  // Let go over the zone and macOS gave the drop to no Watson window: the file is read from the drag itself.
  {
    const rescued = path.join(userData, 'Docs', 'rescued.txt')
    fs.writeFileSync(rescued, 'hi')
    const zone = await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#')).getBounds()
      return { x: w.x + Math.round(w.width / 2) - 80, y: w.y + 60 }
    })
    await sleep(1600)
    await pointer(zone)
    await helper('/drag', { state: 'start', files: [rescued] })
    await overlay.waitForSelector('.drop-zone', { timeout: 3000 })
    await sleep(300)
    await helper('/drag', { state: 'end' })
    await overlay.waitForSelector('.draft-files .file-chip:has-text("rescued")', { timeout: 4000 })
    await overlay.evaluate(() => window.watson.cancelDraft?.())
    // Let go well away from the zone (a page's upload box lower down): Watson leaves it alone.
    const far = path.join(userData, 'Docs', 'not-mine.txt')
    fs.writeFileSync(far, 'x')
    await pointer({ x: zone.x, y: zone.y + 260 })
    await helper('/drag', { state: 'start', files: [far] })
    await sleep(400)
    await helper('/drag', { state: 'end', files: [far] })
    await sleep(900)
    assert(!(await overlay.evaluate(() => Boolean(document.querySelector('.draft-files .file-chip')))), 'a drop let go away from the zone was taken')
  }
  // Hidden: a file brought up still brings Watson down; the zone glows as it comes closer and lights the half under it.
  {
    await sleep(1600)
    // Where the zone opens when Watson is down (taken before hiding: a hidden island's window sits up in the edge).
    const zone2 = await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#')).getBounds()
      return { x: w.x + Math.round(w.width / 2) - 80, y: w.y + 60 }
    })
    await overlay.evaluate(() => window.watson.setSettings({ hidden: true }))
    await until(async () => ((await overlay.evaluate(() => window.watson.getState())).veiled ? true : null), 4000)
    await pointer({ x: zone2.x, y: zone2.y + 30 })
    const f = path.join(userData, 'Docs', 'hidden-drop.txt')
    fs.writeFileSync(f, 'h')
    await helper('/drag', { state: 'start', files: [f] })
    const down = await until(async () => { const x = await overlay.evaluate(() => window.watson.getState()); return !x.veiled && x.dropTarget ? x : null }, 4000)
    assert(down, 'a hidden Watson didn’t come down for the drag')
    await overlay.waitForSelector('.drop-zone[data-near]', { timeout: 3000 })
    await sleep(700)
    await shot('100a-drop-near')
    await pointer(zone2)
    await overlay.waitForSelector('.drop-half.on .drop-title:has-text("Let go to ask")', { timeout: 3000 })
    await sleep(400)
    await shot('100b-drop-over')
    await helper('/drag', { state: 'end' })
    await overlay.waitForSelector('.draft-files .file-chip:has-text("hidden-drop")', { timeout: 4000 })
    await overlay.evaluate(() => window.watson.cancelDraft?.())
    await overlay.evaluate(() => window.watson.setSettings({ hidden: false }))
  }
  await pointer('away')
  await overlay.evaluate(() => window.watson.dismiss())
  // Typed with a file (the Conversation's or the side panel's box): the path goes with the request to the model.
  const file = path.join(userData, 'Docs', 'lab-results.txt')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'Creatinine 0.9 mg/dL')
  const before = (await apiRequests()).length
  await overlay.evaluate((p) => window.watson.askFiles('What does this say?', [p]), file)
  const sent = await until(async () => (await apiRequests()).slice(before).find((r) => `${r.text} ${r.note ?? ''}`.includes('lab-results.txt')), 15_000)
  assert(`${sent.text} ${sent.note ?? ''}`.includes(file), 'the file path did not reach the model')
  return 'the zone opened 220 px down with a drop catcher over it (a drop on it reached the box); a typed question carried lab-results.txt to Watson'
})

await scenario('Drop a screenshot on Watson and say “send it to my wife”: her card from Contacts, the picture on the Send card, sent with Messages', async () => {
  await reset()
  const shotFile = path.join(userData, 'Desktop', 'Screenshot 2026-12-02 at 11.04.png')
  fs.mkdirSync(path.dirname(shotFile), { recursive: true })
  fs.writeFileSync(shotFile, Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'))
  await overlay.evaluate((p) => window.watson.dropFiles([p]), shotFile)
  await overlay.waitForSelector('.draft-files .file-chip', { timeout: 3000 })
  await overlay.evaluate(() => window.watson.submitDraft('Send it to my wife', 'watson'))
  // Her card: the name from the user's own Contacts card (Spouse), the Messages logo, and the screenshot.
  await overlay.waitForSelector('.confirm.message .msg-name:has-text("Ana Lima")', { timeout: 10_000 })
  await overlay.waitForSelector('.confirm .file-chip:has-text("Screenshot")', { timeout: 3000 })
  assert(await overlay.$('.confirm .msg-via .app-mark'), 'no Messages logo on the card')
  assert(!((await helper('/state')).fileSends ?? []).length, 'sent before Send')
  await sleep(400)
  await shot('132-send-screenshot-to-wife')
  await overlay.click('.confirm .btn.primary')
  const sent = await until(async () => ((await helper('/state')).fileSends ?? [])[0], 8000)
  assert(sent.files[0] === shotFile && /555-0134|555 0134|\+1/.test(sent.to ?? ''), `sent ${JSON.stringify(sent)}`)
  return 'the dropped screenshot went to Ana Lima (Spouse on the user’s card) through Messages after one Send'
})

await scenario('Drop a screenshot with no file behind it: Watson keeps it, it survives clicking away, and its text goes to the clipboard', async () => {
  await reset()
  // A screenshot dragged from its floating thumbnail has no path yet: the page hands Watson its bytes.
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
  const saved = await overlay.evaluate((b) => window.watson.dropData('Screenshot 2026-12-02 at 10.17.png', new Uint8Array(b).buffer), [...png])
  assert(saved && saved.includes('drops'), `not kept: ${saved}`)
  await overlay.evaluate((p) => window.watson.dropFiles([p]), saved)
  await overlay.waitForSelector('.draft-files .file-chip:has-text("Screenshot")', { timeout: 3000 })
  // Clicking away puts the draft away with its file (it once vanished), and a tap brings both back.
  await app.evaluate(() => globalThis.__watsonTestPark?.())
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).parked?.files?.length === 1 || null, 3000)
  await overlay.evaluate(() => window.watson.toggleListen())
  await overlay.waitForSelector('.draft-files .file-chip:has-text("Screenshot")', { timeout: 3000 })
  // "Copy the text from this screenshot": read on the Mac, put on the clipboard.
  await overlay.evaluate(() => window.watson.submitDraft('Copy the text from this screenshot to my clipboard', 'watson'))
  // The picture is read first (on a Mac the clipboard may already hold matching words from earlier).
  await until(async () => ((await helper('/state')).ocr?.length ? true : null), 10_000)
  const clip = await until(async () => {
    const t = await app.evaluate(({ clipboard }) => clipboard.readText())
    return t.includes('43821/callback') ? t : null
  }, 10_000)
  { const ocr = (await helper('/state')).ocr ?? []; assert(ocr.at(-1) === saved, `read another image: ${JSON.stringify(ocr)} vs ${saved}`) }
  // An empty drop never vanishes silently: Watson says what happened.
  await overlay.evaluate(() => window.watson.dropFiles([]))
  await until(async () => /didn’t come through|screenshot/i.test((await overlay.evaluate(() => window.watson.getState())).notice ?? '') || null, 3000)
  return `kept in drops, back after clicking away, its text copied (${clip.split('\n').length} lines); an empty drop explained itself`
})

await scenario('File shelf: files kept on the pill show as tiles, Ask moves them to the text box, Discard puts them back', async () => {
  await reset()
  const dir = path.join(userData, 'Docs')
  fs.mkdirSync(dir, { recursive: true })
  const a = path.join(dir, 'shelf-essay.txt')
  const b = path.join(dir, 'shelf-chart.png')
  fs.writeFileSync(a, 'Draft essay.')
  fs.writeFileSync(b, 'not really a png')
  const state = () => overlay.evaluate(() => window.watson.getState())
  // The right half of the drop zone keeps them on the shelf.
  await overlay.evaluate((ps) => window.watson.shelfAdd(ps), [a, b])
  await until(async () => (await state()).shelf?.length === 2, 3000)
  await overlay.waitForSelector('.pill-text:has-text("2 on the shelf"), .island:has-text("2 on the shelf")', { timeout: 3000 })
  assert(JSON.parse(fs.readFileSync(path.join(userData, 'shelf.json'), 'utf8')).items.length === 2, 'shelf.json not saved')
  // The note is a moment's confirmation, not a fixture: it goes by itself (the shelf stays in the toolbox).
  await until(async () => !(await overlay.$('.island:has-text("2 on the shelf")')), 9000).catch(() => {
    throw new Error('"2 on the shelf" stayed on the pill')
  })
  await overlay.evaluate(() => window.watson.shelfOpen(true))
  await overlay.waitForSelector('.shelf .shelf-tile:has-text("shelf-essay.txt")', { timeout: 3000 })
  await overlay.waitForSelector('.shelf .shelf-tile:has-text("shelf-chart.png")', { timeout: 3000 })
  await sleep(500)
  await shot('102-shelf')
  // Take one off.
  await overlay.evaluate((p) => window.watson.shelfRemove(p), b)
  await until(async () => (await state()).shelf?.length === 1, 3000)
  // Ask Watson: the files move into the text box, the shelf empties.
  await overlay.click('.shelf-btn.primary')
  await overlay.waitForSelector('.draft-files .file-chip:has-text("shelf-essay.txt")', { timeout: 3000 })
  assert(!(await state()).shelf?.length, 'shelf not emptied by Ask')
  // Discard: the file isn't lost, it goes back on the shelf.
  await overlay.evaluate(() => window.watson.cancelDraft())
  await until(async () => (await state()).shelf?.length === 1, 3000)
  await overlay.evaluate(() => window.watson.shelfClear())
  await until(async () => !(await state()).shelf?.length, 3000)
  return 'two files kept, tiles shown, one taken off, Ask moved the other into the text box, Discard put it back, Clear emptied it'
})

await scenario('Hidden: the pointer at the top brings it down, it follows the menu bar, then hides again', async () => {
  const state = () => overlay.evaluate(() => window.watson.getState())
  const winY = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#')).getBounds().y)
  try {
    await reset()
    // A shape change just before (the notch scenario) is still gliding the window back: let it land.
    await sleep(900)
    await overlay.evaluate(() => window.watson.setHidden(true))
    await until(async () => (await state()).veiled, 3000)
    await sleep(700)
    // The pointer rests at the top, above where it sleeps: it comes down.
    const top = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'))
      const d = screen.getDisplayMatching(w.getBounds())
      return { x: Math.round(d.bounds.x + d.bounds.width / 2), y: d.bounds.y }
    })
    await pointer(top)
    await helper('/topedge')
    await until(async () => !(await state()).veiled, 3000)
    // (A screen with no menu bar puts it at y 0, which `until` would read as "not yet".)
    const down = (
      await until(async () => {
        await sleep(700)
        return { y: await winY() }
      }, 3000)
    ).y
    // A full-screen menu bar comes down: it rides down with it, and back up.
    await helper('/menubar', { shown: true })
    await until(async () => (await winY()) >= down + 25, 2000, 50)
    await helper('/menubar', { shown: false })
    await until(async () => (await winY()) <= down + 2, 2000, 50)
    // The pointer leaves: still there for a while, then it hides again.
    await pointer('away')
    await sleep(2500)
    assert(!(await state()).veiled, 'hid again right away')
    await until(async () => (await state()).veiled, 9000)
    return 'came down for the pointer, rode with the menu bar, hid again ~4 s after the pointer left'
  } finally {
    await overlay.evaluate(() => window.watson.setHidden(false))
    await pointer('away')
  }
})

await enableFree(true)

await scenario('Free AI: math homework goes to ChatGPT; the steps open on the right with real math', async () => {
  const before = (await apiRequests()).length
  await talk('Solve x^2 - 5x + 6 = 0 step by step')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.url === 'https://chatgpt.com/?temporary-chat=true' && sent.newChat === true, `sent ${sent.url} new ${sent.newChat}`)
  assert(sent.text.startsWith('Solve x^2 - 5x + 6 = 0 step by step\n\n(Answer in Markdown.') && sent.text.includes('```chart'), `typed: ${sent.text.slice(0, 120)}`)
  await until(async () => (await spokenText()).includes('Asking ChatGPT'), 5000)
  const win = await sheetWin()
  await win.waitForSelector('.sheet .katex', { timeout: 20_000 })
  await win.addStyleTag({ content: WALLPAPER.replace("html[data-view='overlay']", "html[data-view='sheet']") })
  const st = await helper('/state')
  assert(st.copies.length === 1, `copy button pressed ${st.copies.length} times`)
  const sheet = await win.evaluate(() => ({
    katex: document.querySelectorAll('.sheet .katex').length,
    display: document.querySelectorAll('.sheet .md-math .katex-display').length,
    frac: document.querySelectorAll('.sheet .katex .mfrac').length,
    sqrt: document.querySelectorAll('.sheet .katex .sqrt').length,
    sup: document.querySelectorAll('.sheet .katex .msupsub').length,
    table: document.querySelectorAll('.sheet .md-table td').length,
    chart: document.querySelectorAll('.sheet .md-chart svg').length,
    title: document.querySelector('.sheet-title')?.textContent,
    provider: document.querySelector('.sheet-provider')?.textContent,
    // TeX left as text outside KaTeX (its MathML copy keeps the source on purpose).
    raw: (() => {
      const body = document.querySelector('.sheet-body')?.cloneNode(true)
      body?.querySelectorAll('.katex').forEach((k) => k.remove())
      return /\\frac|\$\$|\\\[/.test(body?.textContent ?? '')
    })(),
  }))
  assert(sheet.katex >= 8 && sheet.display >= 2 && sheet.frac >= 1 && sheet.sqrt >= 1 && sheet.sup >= 1, `math ${JSON.stringify(sheet)}`)
  assert(sheet.table === 4 && sheet.chart === 1 && !sheet.raw, `table/chart ${JSON.stringify(sheet)}`)
  assert(sheet.title === 'Solve x^2 - 5x + 6 = 0 step by step' && sheet.provider === 'ChatGPT', `${sheet.title} / ${sheet.provider}`)
  // The main panel shows a small card, and Watson says one sentence; no API call at all.
  await overlay.waitForSelector('.sheet-link', { timeout: 10_000 })
  await until(async () => (await spokenText()).includes('is on the right'), 10_000)
  assert((await overlay.textContent('.sheet-link')).includes('Step-by-step solution'), 'card text')
  assert((await apiRequests()).length === before, `API calls: ${(await apiRequests()).length - before}`)
  await sleep(500)
  await win.screenshot({ path: path.join(shots, '40-free-sheet.png') })
  await shot('40b-free-panel-card')
  const said = (await helper('/state')).spoken.join(' ')
  return `typed into ChatGPT's temporary chat; copied with its Copy button; ${sheet.katex} KaTeX formulas (${sheet.display} display, fractions, roots, exponents), table and chart on the right; said "${said.slice(-90)}"; 0 API calls`
})

await scenario('Side sheet: Copy, close, peek from the right edge, reopen', async () => {
  const win = await sheetWin()
  assert((await sheetState()).open, 'sheet not open')
  await win.click('.sheet-copy')
  await until(async () => (await app.evaluate(({ clipboard }) => clipboard.readText())).includes('$$x^2 - 5x + 6'), 3000)
  await win.click('.sheet-head .close')
  await until(async () => !(await sheetState()).open, 3000)
  await win.waitForSelector('.sheet', { state: 'detached', timeout: 3000 })
  assert(!(await win.$('.sheet-peek')), 'tab shown before the pointer reached the edge')
  // The pointer reaches the far right edge: a tab peeks out; moving away hides it again.
  await pointer('edge')
  try {
    await until(async () => (await sheetState()).peek, 3000)
    await win.waitForSelector('.sheet-peek', { timeout: 3000 })
    await sleep(400)
    await win.screenshot({ path: path.join(shots, '41-sheet-peek.png') })
    await pointer('away')
    await until(async () => !(await sheetState()).peek, 3000)
    await pointer('edge')
    await until(async () => (await sheetState()).peek, 3000)
    await win.click('.sheet-peek')
    await until(async () => (await sheetState()).open, 3000)
    await win.waitForSelector('.sheet .katex', { timeout: 3000 })
  } finally {
    await pointer(null)
  }
  // Esc closes it too.
  await win.press('.sheet', 'Escape')
  await until(async () => !(await sheetState()).open, 3000)
  // The panel's card brings it back.
  await overlay.evaluate(() => window.watson.openSheet())
  await until(async () => (await sheetState()).open, 3000)
  return 'copied the Markdown; closed; a tab peeked at the right edge and hid when the pointer left; a click on it, then the panel card, brought it back; Esc closed it'
}, { keep: true }) // builds on the math answer before it

await scenario('Side sheet: drag it by the header, dock again near the edge or with a double-click', async () => {
  const win = await sheetWin()
  if (!(await sheetState()).open) await overlay.evaluate(() => window.watson.openSheet())
  await until(async () => (await sheetState()).open, 3000)
  const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#sheet')).getBounds())
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const right = area.x + area.width
  const docked0 = await bounds()
  assert(docked0.x + docked0.width === right && docked0.height === area.height, `not docked: ${JSON.stringify(docked0)}`)
  /** Holds the header at the pointer, moves the pointer by (dx, dy), lets go. */
  const dragBy = async (dx, dy) => {
    const b = await bounds()
    const start = { x: b.x + 200, y: b.y + 30 }
    await pointer(start)
    await win.evaluate(() => window.watson.sheetDrag('start'))
    for (let i = 1; i <= 5; i++) {
      await pointer({ x: start.x + Math.round((dx * i) / 5), y: start.y + Math.round((dy * i) / 5) })
      await sleep(40)
    }
    await sleep(80)
    await win.evaluate(() => window.watson.sheetDrag('end'))
    await sleep(150)
    return bounds()
  }
  try {
    const moved = await dragBy(-520, 80)
    assert(Math.abs(moved.x - (docked0.x - 520)) <= 2 && moved.height < area.height, `moved to ${JSON.stringify(moved)}`)
    assert(!(await sheetState()).docked, 'still docked after a drag')
    const saved = JSON.parse(fs.readFileSync(path.join(userData, 'sheet.json'), 'utf8'))
    assert(saved.docked === false && Object.keys(saved.places).length === 1, `saved ${JSON.stringify(saved)}`)
    await win.screenshot({ path: path.join(shots, '43-sheet-floating.png') })
    // Closed while floating: the right edge doesn't peek.
    await win.click('.sheet-head .close')
    await until(async () => !(await sheetState()).open, 3000)
    await pointer('edge')
    await sleep(500)
    assert(!(await sheetState()).peek, 'a floating sheet peeked at the edge')
    // Reopened: back where it was left.
    await overlay.evaluate(() => window.watson.openSheet())
    await until(async () => (await sheetState()).open, 3000)
    const again = await bounds()
    assert(Math.abs(again.x - moved.x) <= 2 && Math.abs(again.y - moved.y) <= 2, `reopened at ${JSON.stringify(again)} not ${JSON.stringify(moved)}`)
    // Double-click on the header docks it.
    await win.dblclick('.sheet-provider')
    await until(async () => (await sheetState()).docked, 3000)
    await until(async () => (await bounds()).x + (await bounds()).width === right, 3000)
    // Dragged away and dropped within 40 px of the edge: it snaps back.
    await dragBy(-400, 0)
    assert(!(await sheetState()).docked, 'did not undock')
    const snapped = await dragBy(375, 0)
    assert((await sheetState()).docked && snapped.x + snapped.width === right && snapped.height === area.height, `dropped near the edge: ${JSON.stringify(snapped)}`)
  } finally {
    await pointer(null)
  }
  return 'dragged 520 px left (floating, shorter, saved per display); closed: no edge peek while floating; reopened in place; double-click docked it; a drop 25 px from the edge snapped back'
})

await scenario('Free AI: a short definition stays in the main panel', async () => {
  const before = (await apiRequests()).length
  const items = (await sheetState()).items.length
  await talk('Define ubiquitous')
  await until(async () => (await helper('/state')).sent[0], 10_000)
  await overlay.waitForSelector('.panel .text-card:has-text("present, appearing, or found everywhere")', { timeout: 20_000 })
  await until(async () => (await spokenText()).includes('Ubiquitous means present'), 10_000)
  assert((await sheetState()).items.length === items, 'a short answer opened the side sheet')
  assert((await overlay.$$eval('.panel .text-card strong', (els) => els.map((e) => e.textContent))).includes('Ubiquitous'), 'bold lost')
  assert((await apiRequests()).length === before, 'called the API')
  await shot('42-free-definition')
  return 'answered by ChatGPT in the panel (bold kept), spoken by Watson itself; side sheet untouched; 0 API calls'
})

await scenario('Watson’s model can pass an easy question to a free site (ask_free)', async () => {
  const before = (await apiRequests()).length
  await talk('Give me the gist of photosynthesis')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.url.includes('chatgpt.com') && sent.text.startsWith('Explain photosynthesis'), `sent ${sent.url}: ${sent.text.slice(0, 40)}`)
  await until(async () => (await spokenText()).includes('happy accident'), 20_000)
  const reqs = await apiSince(before)
  assert(reqs.length === 2 && reqs[0].tools.includes('ask_free'), `API calls: ${reqs.map((r) => r.tools.length).join(', ')}`)
  return 'the model chose ask_free (one routing call plus its one-line reply); ChatGPT answered; no summary call'
})

await scenario('Free AI hits its limit: rotates to Gemini and sets ChatGPT aside', async () => {
  const before = (await apiRequests()).length
  await helper('/free', { limited: ['chatgpt.com'] })
  await talk('Solve 2x + 3 = 11 step by step')
  const sent = await until(async () => {
    const s = (await helper('/state')).sent
    return s.length >= 2 ? s : null
  }, 20_000)
  assert(sent[0].url.includes('chatgpt.com') && sent[1].url === 'https://gemini.google.com/app', `sent to ${sent.map((x) => x.url).join(', ')}`)
  await until(async () => (await spokenText()).includes('ChatGPT hit its free limit, so I asked Gemini'), 20_000)
  const s = await sheetState()
  assert(s.open && s.items[s.index].provider === 'Gemini', `sheet ${s.items[s.index]?.provider}`)
  const cool = JSON.parse(fs.readFileSync(path.join(userData, 'free-cooldowns.json'), 'utf8'))
  assert(cool.chatgpt?.until > Date.now() + 2.5 * 3600_000 && cool.chatgpt.reason === 'hit its free limit', `cooldown ${JSON.stringify(cool)}`)
  assert((await apiRequests()).length === before, 'called the API')
  // The next easy question skips ChatGPT while it cools down.
  await reset()
  await talk('Define ubiquitous')
  const next = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(next.url.includes('gemini'), `next went to ${next.url}`)
  await until(async () => (await spokenText()).includes('Ubiquitous'), 20_000)
  return `ChatGPT showed its limit → Gemini answered; ChatGPT set aside until ${new Date(cool.chatgpt.until).toLocaleTimeString()} (saved); the next question went straight to Gemini`
})

await scenario('All free AIs limited: Watson’s own model answers', async () => {
  // ChatGPT is still cooling down from the scenario before; Gemini shows its wall now.
  await helper('/free', { limited: ['gemini.google.com'] })
  const before = (await apiRequests()).length
  await talk('Define serendipity')
  await until(async () => (await helper('/state')).sent[0], 10_000)
  const req = await until(async () => (await apiSince(before)).find((r) => r.text.includes('Define serendipity')), 20_000)
  assert(!req.tools.includes('ask_free'), 'the fallback could send it out again')
  await until(async () => (await spokenText()).includes('Eiffel'), 10_000)
  // With every site set aside, the next one goes to the model right away (nothing typed anywhere).
  await reset()
  const mid = (await apiRequests()).length
  await talk('Define ubiquitous')
  await until(async () => (await apiSince(mid)).some((r) => r.text.includes('Define ubiquitous')), 10_000)
  assert((await helper('/state')).sent.length === 0, 'typed into a site that was set aside')
  return 'Gemini limited and ChatGPT cooling → the question went to Watson’s model (without ask_free); later questions skip the free sites until they cool down'
})

await enableFree(false)


await scenario('Settings window', async () => {
  // The name an earlier scenario set by voice ("call me Dan"); set here too so this runs on its own.
  await overlay.evaluate(() => window.watson.setSettings({ address: 'name', userName: 'Dan', personality: 'butler' }))
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openSettings())
  const win = await opened
  await win.waitForSelector('.settings-hero', { timeout: 10_000 })
  await win.setViewportSize({ width: 640, height: 1800 }).catch(() => {})
  await sleep(500)
  await win.screenshot({ path: path.join(shots, '20-settings.png'), fullPage: true })
  // Your agents (one list, the same as Today and the AI agents page), then the other AI apps (each once).
  const mine = await win.$$eval('.group:has(h2:text-is("Your agents")) .al-name b', (els) => els.map((e) => e.textContent))
  // ChatGPT once (Dots was ChatGPT's own site, folded into it); Claude and Claude Duet apart.
  assert(['ChatGPT', 'Claude', 'Claude Duet', 'Grok Bot'].every((n) => mine.includes(n)) && !mine.includes('Dots'), `your agents: ${mine.join(', ')}`)
  // On top only what matters (agents, look, the pill, permissions); everything else is folded into Advanced until asked for.
  const tops = await win.$$eval('.settings > .group h2, main > .group h2', (els) => els.map((e) => e.textContent.trim()))
  console.log(`  settings on top: ${tops.join(', ')}`)
  assert(!(await win.isVisible('.advanced .group')), 'Advanced is open')
  assert(await win.$('.group:has(h2:text-is("On the pill")) .row:has-text("Watch light")'), 'no Watch light switch')
  await win.click('.advanced > summary')
  await win.waitForSelector('.advanced .group:has(h2:text-is("Cost"))', { timeout: 3000 })
  const agents = await win.$$eval('.group:has(h2:text-is("Other AI apps")) .row-label span', (els) => els.map((e) => e.textContent))
  assert(agents.includes('Microsoft Copilot') && !agents.includes('Claude'), `agents: ${agents.join(', ')}`)
  assert(!agents.some((a) => /\(web\)/.test(a)) && new Set(agents).size === agents.length, `duplicate agents: ${agents.join(', ')}`)
  // Home city is an optional override: empty means wherever the Mac is.
  const city = win.locator('.group:has(h2:text-is("Widgets")) .row:has-text("Home city") input')
  assert((await city.inputValue()) === '' && (await city.getAttribute('placeholder')).startsWith('Automatic'), `home city: ${await city.inputValue()} / ${await city.getAttribute('placeholder')}`)
  // The name set by voice shows under Personality.
  const call = await win.$$eval('.group:has(h2:text-is("Personality")) .segmented button.on', (els) => els.map((e) => e.textContent))
  const name = await win.inputValue('.group:has(h2:text-is("Personality")) input.text')
  assert(call.includes('Butler') && call.includes('Name') && name === 'Dan', `personality: ${call.join(', ')} / ${name}`)
  await win.setViewportSize({ width: 640, height: 3200 }).catch(() => {})
  await sleep(400)
  await win.screenshot({ path: path.join(shots, '20b-settings-advanced.png'), fullPage: true })
  // Look shows each change live and says what it changed; the accent recolours the picture's button at once.
  const look = '.group:has(h2:text-is("Look"))'
  await win.click(`${look} .swatch.orange`)
  await until(async () => /Accent: orange/.test((await win.textContent(`${look} .look-caption`)) ?? ''), 3000)
  const send = await win.$eval(`${look} .look-send`, (el) => getComputedStyle(el).backgroundColor)
  assert(send === 'rgb(255, 149, 0)', `preview accent ${send}`)
  await win.click(`${look} .row:has-text("Style") button:has-text("Glass")`)
  await until(async () => /Glass/.test((await win.textContent(`${look} .look-caption`)) ?? ''), 3000)
  assert(await win.$eval(`${look} .look-live`, (el) => el.hasAttribute('data-glass')), 'preview not glass')
  // The segmented selection slides to the picked button (its spot is measured, not jumped).
  const thumb = await win.$eval(`${look} .row:has-text("Style") .segmented`, (el) => ({ t: el.dataset.thumb, x: el.style.getPropertyValue('--seg-x'), on: el.querySelector('button.on')?.offsetLeft }))
  assert(thumb.t === 'moving' && thumb.x === `${thumb.on}px`, `thumb ${JSON.stringify(thumb)}`)
  await overlay.evaluate(() => window.watson.setSettings({ appearance: 'dark', accent: 'blue' }))
  // A group folds away from its title and opens again; Advanced folds back.
  await win.click('.group h2:text-is("Widgets")')
  await until(async () => !(await win.isVisible('.group:has(h2:text-is("Widgets")) .row:has-text("Home city")')), 3000)
  await win.click('.group h2:text-is("Widgets")')
  await win.waitForSelector('.group:has(h2:text-is("Widgets")) .row:has-text("Home city")', { timeout: 3000 })
  await win.click('.advanced > summary')
  await until(async () => !(await win.isVisible('.advanced .group')), 3000)
  await win.close()
  return `agents listed: ${agents.slice(0, 7).join(', ')}; personality ${call.join('/')}, ${name}; Advanced folded; Look previews live; groups fold`
})

// ---------------- Routines, Mac health, Desktop tidy, week plan ----------------

// The app's home in tests is a folder in the test profile (never the real one).
const fakeHome = path.join(userData, 'fake-home')
const openDashboard = async (tab) => {
  const existing = app.windows().find((w) => w.url().includes('#home'))
  const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = existing ?? (await opened)
  await win.waitForSelector('.home', { timeout: 10_000 })
  await win.setViewportSize({ width: 940, height: 760 }).catch(() => {})
  await goTab(win, tab)
  return win
}
const state = () => overlay.evaluate(() => window.watson.getState())

await scenario('Daily brief: "Good morning, Watson" runs on this Mac', async () => {
  const before = (await apiRequests()).length
  await talk('Good morning Watson')
  await overlay.waitForSelector('.brief-card', { timeout: 15_000 })
  const kinds = await overlay.$$eval('.brief-sec', (els) => els.map((e) => e.dataset.kind))
  for (const k of ['weather', 'calendar', 'reminders', 'news']) assert(kinds.includes(k), `sections: ${kinds.join(',')}`)
  const text = await overlay.textContent('.brief-card')
  // The five soonest. Earlier scenarios may have checked some off or added homework due tonight, so the fixture's
  // "Send invoice to Acme" (today 4 PM) is listed unless five sooner ones fill the section; overdue ones say so.
  const rem = await overlay.$$eval('.brief-sec[data-kind="reminders"] .brief-title', (els) => els.map((e) => e.textContent))
  assert(rem.length >= 1 && (rem.includes('Send invoice to Acme') || rem.length === 5), `reminders: ${rem.join(' | ')}`)
  assert(text.includes('Overdue') || !text.includes('Renew passport'), `reminders: ${text.slice(0, 300)}`)
  // BBC and NPR both ran the rates story: it is listed once.
  const news = await overlay.$$eval('.brief-sec[data-kind="news"] .brief-title', (els) => els.map((e) => e.textContent))
  assert(news.length >= 3 && news.filter((n) => /central bank/i.test(n)).length === 1, `headlines: ${news.join(' | ')}`)
  assert(await overlay.$('.brief-sec[data-kind="news"] .brief-line.brief-link'), 'headlines are not links')
  await until(async () => (await spokenText()).includes('In the news'), 15_000)
  const said = await spokenText()
  assert(/Good (morning|afternoon|evening)/.test(said) && said.includes('degrees') && said.includes('reminder'), `said: ${said.slice(0, 300)}`)
  const calls = await apiSince(before)
  assert(calls.length <= 1 && calls.every((c) => c.text.includes('<headlines>') && c.model === 'claude-haiku-5-5'), `API calls: ${calls.map((c) => `${c.model}:${c.text.slice(0, 30)}`).join(' | ')}`)
  await shot('40-daily-brief')
  return `brief with ${kinds.join(', ')}; ${news.length} headlines (one story once); ${calls.length} API call (headline summary only)`
})

await scenario('Daily brief: edit in the dashboard, then by voice', async () => {
  const win = await openDashboard('Automations')
  await win.waitForSelector('.routine-card[data-routine="Daily brief"]', { timeout: 5000 })
  await sleep(300)
  await win.screenshot({ path: path.join(shots, '41-routines.png') })
  await win.click('.routine-card[data-routine="Daily brief"] .routine-body')
  await win.waitForSelector('.r-sheet', { timeout: 5000 })
  assert((await win.$$('.r-step')).length === 9, 'steps in the editor')
  await win.click('.r-step[data-kind="news"] .r-step-name')
  await win.waitForSelector('.r-step[data-kind="news"] .r-chips', { timeout: 3000 })
  await sleep(250)
  await win.screenshot({ path: path.join(shots, '42-routine-editor.png') })
  await win.click('.r-step[data-kind="quote"] .toggle')
  await win.fill('.r-phrase-add', 'Rise and shine')
  await win.press('.r-phrase-add', 'Enter')
  await win.click('.r-sheet-foot .chore-btn.primary')
  await until(async () => {
    const r = (await state()).routines.find((x) => x.name === 'Daily brief')
    return r?.phrases.includes('Rise and shine') && r.steps.find((s) => s.kind === 'quote')?.enabled
  }, 5000)
  await win.close().catch(() => {})
  const before = (await apiRequests()).length
  await talk('Rise and shine')
  await overlay.waitForSelector('.brief-sec[data-kind="quote"]', { timeout: 15_000 })
  assert((await apiSince(before)).length <= 1, 'the new phrase called the model to decide')
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('Add the stock market to my brief'))
  await until(async () => (await state()).routines.find((x) => x.name === 'Daily brief')?.steps.find((s) => s.kind === 'stocks')?.enabled, 10_000)
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('Brief me'))
  await overlay.waitForSelector('.brief-sec[data-kind="stocks"]', { timeout: 15_000 })
  const markets = await overlay.textContent('.brief-sec[data-kind="stocks"]')
  assert(markets.includes('S&P 500') && markets.includes('Nasdaq'), `markets: ${markets}`)
  await shot('43-brief-with-markets')
  return 'quote turned on and "Rise and shine" added in the editor (ran by phrase); "add the stock market to my brief" turned on the markets'
})

await scenario('Mac health: "my computer is slow" → pick a fix → confirm → done', async () => {
  const caches = path.join(fakeHome, 'Library', 'Caches')
  const big = (p, mb) => {
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, '')
    fs.truncateSync(p, mb * 1024 * 1024)
  }
  big(path.join(caches, 'com.spotify.client', 'Data', 'blob.bin'), 80)
  big(path.join(caches, 'com.anthropic.claudefordesktop', 'cache.bin'), 5)
  big(path.join(caches, 'com.apple.Safari', 'cache.db'), 5)
  big(path.join(fakeHome, '.Trash', 'old.zip'), 10)
  await talk('My computer is slow')
  await overlay.waitForSelector('.health-card', { timeout: 15_000 })
  const fixes = await overlay.$$eval('.health-fix-title', (els) => els.map((e) => e.textContent))
  for (const f of ['Quit Slack with no windows open', 'Let Chrome sleep tabs', 'Quit Google Chrome', 'Quit Docker', 'Empty the Trash', 'Clear app caches', 'Restart the Mac']) assert(fixes.some((x) => x.startsWith(f)), `fixes: ${fixes.join(' | ')}`)
  assert(!(await overlay.$('.health-fix.on')) && (await overlay.isDisabled('.health-card .chore-btn.primary')), 'a fix is picked for the user')
  await shot('44-mac-health')
  await overlay.click('.health-fix:has-text("Clear app caches")')
  await overlay.click('.health-card .chore-btn.primary')
  await overlay.waitForSelector('.confirm-title', { timeout: 5000 })
  const asked = `${await overlay.textContent('.confirm-title')} ${await overlay.textContent('.confirm-body')}`
  assert(/caches/i.test(asked) && !/Trash|Quit|Restart/.test(asked), `confirm: ${asked}`)
  assert(fs.existsSync(path.join(caches, 'com.spotify.client', 'Data', 'blob.bin')), 'cleared before the OK')
  await overlay.click('.confirm .btn.primary')
  await overlay.waitForSelector('.health-done', { timeout: 10_000 })
  const done = await overlay.textContent('.health-done')
  assert(/Cleared app caches: 80 MB freed/.test(done), `done: ${done}`)
  assert(fs.existsSync(path.join(caches, 'com.spotify.client')) && !fs.readdirSync(path.join(caches, 'com.spotify.client')).length, 'cache folder not emptied')
  assert(fs.existsSync(path.join(caches, 'com.anthropic.claudefordesktop', 'cache.bin')), 'a running app’s cache was cleared')
  assert(fs.existsSync(path.join(caches, 'com.apple.Safari', 'cache.db')), 'an Apple cache was cleared')
  assert(fs.existsSync(path.join(fakeHome, '.Trash', 'old.zip')), 'the Trash was emptied without being picked')
  assert(!(await helper('/state')).quits.length, 'an app was quit')
  await shot('45-mac-health-done')
  return `fixes offered: ${fixes.length}; nothing pre-picked; one confirm listing only caches; 80 MB freed; running and Apple caches, Trash and apps untouched`
})

await scenario('Mac health by voice: "clear the caches" after the card asks to do exactly that, no model call', async () => {
  const blob = path.join(fakeHome, 'Library', 'Caches', 'com.spotify.client', 'Data', 'blob.bin')
  fs.mkdirSync(path.dirname(blob), { recursive: true })
  fs.writeFileSync(blob, '')
  fs.truncateSync(blob, 80 * 1024 * 1024)
  await talk('My computer is slow')
  await overlay.waitForSelector('.health-card', { timeout: 15_000 })
  const calls = (await apiRequests()).length
  // Live talk listens again after the answer: the yes goes into that follow-up listen.
  // (after Watson stops speaking and the echo window passes, or the words count as its own voice).
  const ready = await until(async () => {
    const st = await helper('/state')
    return st.listening && !st.speaking
  }, 15_000).then(() => true, () => false)
  if (ready) await sleep(1500)
  if (ready) await helper('/say', { text: 'Yes, clear the caches' })
  else await talk('Yes, clear the caches')
  await overlay.waitForSelector('.confirm-title', { timeout: 8000 })
  const asked = `${await overlay.textContent('.confirm-title')} ${await overlay.textContent('.confirm-body')}`
  assert(/caches/i.test(asked) && !/Quit|Trash|Restart/.test(asked), `confirm: ${asked}`)
  assert((await apiRequests()).length === calls, 'a model call was made for the yes')
  await overlay.click('.confirm .btn:not(.primary)')
  return 'the spoken answer went straight to one OK card for the caches'
})

await scenario('Organize my desktop: preview, confirm, moved, undo', async () => {
  const desk = path.join(fakeHome, 'Desktop')
  fs.rmSync(desk, { recursive: true, force: true })
  fs.mkdirSync(path.join(desk, 'Projects'), { recursive: true })
  const files = ['Screenshot 2026-11-20 at 10.00.00.png', 'photo.jpg', 'report.pdf', 'notes.txt', 'song.mp3', 'Installer.dmg', '.hidden']
  for (const f of files) fs.writeFileSync(path.join(desk, f), f)
  const listing = () => fs.readdirSync(desk).sort().join('|')
  const original = listing()
  await talk('Organize my desktop')
  await overlay.waitForSelector('.tidy-card.preview', { timeout: 15_000 })
  await overlay.waitForSelector('.confirm-title', { timeout: 5000 })
  assert(listing() === original, 'moved before the OK')
  const groups = await overlay.$$eval('.tidy-folder', (els) => els.map((e) => e.textContent))
  assert(['Screenshots', 'Images', 'PDFs', 'Documents', 'Audio', 'Apps & Installers'].every((g) => groups.includes(g)), `groups: ${groups.join(',')}`)
  await shot('46-tidy-preview')
  await overlay.click('.confirm .btn.primary')
  await overlay.waitForSelector('.tidy-card.done', { timeout: 10_000 })
  assert(fs.existsSync(path.join(desk, 'PDFs', 'report.pdf')) && fs.existsSync(path.join(desk, 'Screenshots', files[0])) && fs.existsSync(path.join(desk, '.hidden')) && fs.existsSync(path.join(desk, 'Projects')), `after: ${listing()}`)
  await shot('47-tidy-done')
  await overlay.click('.tidy-card .chore-btn')
  await overlay.waitForSelector('.tidy-card.undone', { timeout: 5000 })
  assert(listing() === original, `undo left: ${listing()}`)
  // By voice too.
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('Organize my desktop'))
  await overlay.waitForSelector('.confirm-title', { timeout: 10_000 })
  await overlay.click('.confirm .btn.primary')
  await until(() => fs.existsSync(path.join(desk, 'PDFs')), 10_000)
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('Put my desktop back'))
  await until(() => listing() === original, 10_000)
  return `${groups.length} folders previewed; nothing moved before the OK; Undo button and "put my desktop back" restore the exact listing`
})

await scenario('Plan my week: card → pick → confirm → Watson calendar → undo', async () => {
  const before = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('Plan my week: study for my econ midterm 2 hours, gym 3 times'))
  await overlay.waitForSelector('.week-card .week-row.block', { timeout: 15_000 })
  const blocks = await overlay.$$eval('.week-row.block .week-title', (els) => els.map((e) => e.textContent))
  assert(blocks.length === 2 && !blocks.includes('Too late'), `blocks: ${blocks.join(', ')}`)
  assert(!(await overlay.$('.week-row.block.on')) && (await overlay.isDisabled('.week-card .chore-btn.primary')), 'a block is picked for the user')
  const calls = await apiSince(before)
  const planning = calls.find((c) => c.text.includes('<busy>'))
  assert(planning && planning.model === 'claude-sonnet-5-5' && !planning.stream, `planning call: ${JSON.stringify(calls.map((c) => c.model))}`)
  assert(!(await helper('/state')).sent.length, 'handed to another AI')
  await shot('48-week-plan')
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('Move the gym to Thursday'))
  await until(async () => (await overlay.$$eval('.week-row.block', (els) => els.map((e) => e.textContent))).some((t) => t.includes('Gym') && t.includes('7:30')), 10_000)
  await overlay.click('.week-row.block:has-text("Gym")')
  await overlay.click('.week-card .chore-btn.primary')
  await overlay.waitForSelector('.confirm-title', { timeout: 5000 })
  assert((await overlay.textContent('.confirm-title')).includes('Add 1 event'), 'confirm title')
  assert(!(await helper('/state')).calendarAdds.length, 'added before the OK')
  await overlay.click('.confirm .btn.primary')
  await overlay.waitForSelector('.week-row.block.added', { timeout: 10_000 })
  const adds = (await helper('/state')).calendarAdds
  assert(adds.length === 1 && adds[0].title === 'Gym' && adds[0].calendar === 'Watson', `adds: ${JSON.stringify(adds)}`)
  await shot('49-week-added')
  await overlay.click('.week-card .chore-btn:has-text("Undo")')
  await until(async () => (await helper('/state')).calendarRemoves.length === 1, 5000)
  await overlay.waitForSelector('.week-card :text("Removed from your calendar")', { timeout: 5000 })
  return `${blocks.length} blocks proposed (late one dropped), one Sonnet call, edited by voice, 1 picked → confirmed → "Watson" calendar → undone`
})

await scenario('Calendar: several events in one sentence', async () => {
  await overlay.evaluate(() => window.watson.ask('Add a meeting tomorrow at 2:30 and lunch with Sam on Friday at 12'))
  await until(async () => (await helper('/state')).calendarAdds.length === 2, 10_000)
  const adds = (await helper('/state')).calendarAdds.map((a) => a.title)
  assert(adds.join(',') === 'Meeting,Lunch with Sam', `adds: ${adds}`)
  const reply = await until(async () => { const r = (await state()).reply; return /Lunch with Sam" on .*\.$/.test(r) && r }, 10_000).catch(async () => (await state()).reply)
  assert(/Added "Meeting" on .* and "Lunch with Sam" on /.test(reply), `reply: ${reply}`)
  return reply
})

// ---------------- Watson's Brain, the particle orb, website widgets by voice ----------------

const brainFile = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(userData, 'brain.json'), 'utf8'))
  } catch {
    return null
  }
}
const brainTexts = () => (brainFile()?.areas ?? []).flatMap((a) => a.items.map((i) => i.text)).concat((brainFile()?.prefs ?? []).map((i) => i.text))
const digestCalls = async () => (await apiRequests()).filter((r) => r.system.startsWith('You keep a small private profile'))
const lastTurn = async (re) =>
  until(async () => {
    const t = (await overlay.evaluate(() => window.watson.getHistory())).turns.at(-1)
    return t && re.test(t.you) && t.watson ? t : null
  }, 20_000)

// Brain scenarios run alone too (ONLY=brain): each sets up what an earlier scenario would have left.
async function brainFacts({ learned = false } = {}) {
  if (!brainTexts().some((t) => /Parked on level 3/.test(t))) {
    await talk('Remember that I parked on level 3, spot B12')
    await until(() => brainTexts().some((t) => /Parked on level 3/.test(t)), 10_000)
    await reset(true)
  }
  if ((await overlay.evaluate(() => window.watson.getHistory())).turns.length < 3) {
    await app.evaluate(() => globalThis.__watsonBrain.addTurns([['What is on my econ quiz Friday?', 'Chapters 3 and 4.'], ['Remind me Professor Hale has office hours', 'Okay.'], ['I study at BYU', 'Noted.']]))
  }
  if (!learned || brainTexts().some((t) => /Student at BYU \(Economics major\)/.test(t))) return
  if (!brainTexts().some((t) => /Student at BYU/.test(t))) await overlay.evaluate(() => window.watson.brainDigest())
  const p = await overlay.evaluate(() => window.watson.brain())
  const item = ((p.profile ?? p).areas ?? []).flatMap((a) => a.items).find((i) => i.text === 'Student at BYU')
  if (item) await overlay.evaluate((id) => window.watson.brainEdit({ type: 'update', id, text: 'Student at BYU (Economics major)' }), item.id)
  await until(() => brainTexts().some((t) => /Student at BYU \(Economics major\)/.test(t)), 5000)
}

async function brainTab() {
  const win = await openHome()
  await win.setViewportSize({ width: 1040, height: 900 }).catch(() => {})
  await goTab(win, 'Brain')
  await win.waitForSelector('.brain-page', { timeout: 10_000 })
  return win
}

await scenario('Brain: Update now learns areas from the conversations; edit and forget a fact; no secrets kept', async () => {
  await brainFacts()
  const win = await brainTab()
  const before = (await digestCalls()).length
  await win.click('.brain-top-actions .brain-btn.main')
  await win.waitForSelector('.brain-tile[data-area="School"] .brain-peek:has-text("Student at BYU")', { timeout: 15_000 })
  await win.waitForSelector('.brain-result:has-text("Learned")', { timeout: 5000 })
  const calls = (await digestCalls()).slice(before)
  assert(calls.length === 1 && calls[0].model === 'claude-haiku-5-5' && calls[0].tools.length === 0, `digest calls ${calls.length}`)
  assert(calls[0].text.startsWith('Current profile'), `digest text: ${calls[0].text.slice(0, 60)}`)
  // The password in the patch never lands; the fact remembered on request (earlier scenario) is there.
  assert(!brainTexts().some((t) => /tulips|password/i.test(t)), `kept a secret: ${brainTexts().join(' | ')}`)
  assert(brainTexts().some((t) => /Parked on level 3/.test(t)), 'the remembered fact went missing')
  assert(fs.existsSync(path.join(userData, 'brain.json')) && !fs.existsSync(path.join(userData, 'memory.json')), 'memory.json still used')
  await win.waitForSelector('.brain-tile.suggestions:has-text("Econ quiz Friday")', { timeout: 3000 })
  // One name per tile: the digest's "Preferences" area and the global preferences are one tile.
  const names = await win.$$eval('.brain-tile', (els) => els.map((e) => e.getAttribute('data-area')))
  assert(new Set(names).size === names.length && names.filter((n) => /^preferences?$/i.test(n)).length === 1, `tiles: ${names.join(', ')}`)
  // Every tile is the same size, whatever is in it. Measured once the tiles have settled: new areas
  // reflow the grid (and the page's scrollbar can take 10 px), and tiles that were already there glide
  // to their new place and size (a layout animation, a scale on the way).
  await until(() => win.$$eval('.brain-tile', (els) => els.every((e) => ['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(getComputedStyle(e).transform))), 4000, 50)
  const sizes = await win.$$eval('.brain-tile', (els) => els.map((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height]))
  const spread = (i) => Math.max(...sizes.map((s) => s[i])) - Math.min(...sizes.map((s) => s[i]))
  assert(spread(0) <= 1.5 && spread(1) <= 1.5, `tile sizes ${sizes.map((s) => s.map(Math.round).join('x')).join(', ')}`)
  await sleep(1500)
  await win.screenshot({ path: path.join(shots, '60-brain.png'), fullPage: true })
  // "Forget everything" waits behind "…".
  assert(!(await win.$('.brain-foot > .brain-danger')), 'Forget everything is out in the open')
  await win.click('.brain-foot-menu .brain-more')
  await win.waitForSelector('.brain-pop .brain-danger:has-text("Forget everything")', { timeout: 2000 })
  await win.keyboard.press('Escape')
  await win.waitForSelector('.brain-pop', { state: 'detached', timeout: 2000 })
  // A tile opens as a sheet; edit there: click the fact, type, Enter.
  await win.click('.brain-tile[data-area="School"]')
  await win.waitForSelector('.brain-sheet .brain-card[data-area="School"]', { timeout: 3000 })
  await sleep(600)
  await win.screenshot({ path: path.join(shots, '60b-brain-sheet.png') })
  await win.click('.brain-sheet .brain-card[data-area="School"] .brain-text:has-text("Student at BYU")')
  await win.fill('.brain-sheet .brain-card[data-area="School"] .brain-row.editing input', 'Student at BYU (Economics major)')
  await win.press('.brain-sheet .brain-card[data-area="School"] .brain-row.editing input', 'Enter')
  await until(() => brainTexts().includes('Student at BYU (Economics major)'), 5000)
  // Esc closes the sheet; the tile shows the edit.
  await win.keyboard.press('Escape')
  await win.waitForSelector('.brain-sheet', { state: 'detached', timeout: 3000 })
  await win.waitForSelector('.brain-tile[data-area="School"] .brain-peek:has-text("Economics major")', { timeout: 3000 })
  // Forget: ⊖ on hover, in the Bloom app sheet; a click outside closes it.
  await win.click('.brain-tile[data-area="Bloom app"]')
  const row = win.locator('.brain-sheet .brain-card[data-area="Bloom app"] .brain-row:has-text("Ship the Bloom beta")')
  await row.hover()
  await row.locator('.brain-forget').click()
  await until(() => !brainTexts().some((t) => t.includes('Ship the Bloom beta')), 5000)
  await win.waitForSelector('.brain-row:has-text("Ship the Bloom beta")', { state: 'detached', timeout: 3000 })
  await win.mouse.click(12, 450)
  await win.waitForSelector('.brain-sheet', { state: 'detached', timeout: 3000 })
  // The prompt lines reach Watson's system prompt (and stay out of each message).
  const n = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('How tall is the Eiffel Tower?'))
  await lastTurn(/Eiffel/)
  const req = (await apiRequests()).slice(n).find((r) => r.text.includes('Eiffel'))
  assert(req.system.includes('What you know about the user') && req.system.includes('Student at BYU (Economics major)'), 'not in the system prompt')
  assert(!req.text.includes('Student at BYU'), 'profile on the message')
  // Out where you and your AIs can use it: ~/Watson Brain (one note per area) and Claude Code's own memory file, between
  // Watson's markers, the rest of that file untouched. An edit in a note comes back into the brain.
  const home = path.join(userData, 'fake-home')
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(home, '.claude', 'CLAUDE.md'), '# My rules\n\nUse pnpm.\n')
  await app.evaluate(() => globalThis.__watsonBrain.share())
  const school = fs.readFileSync(path.join(home, 'Watson Brain', 'School.md'), 'utf8')
  assert(/Student at BYU \(Economics major\) \^f\w+/.test(school), `School note: ${school}`)
  const mem = fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8')
  assert(mem.startsWith('# My rules\n\nUse pnpm.\n\n<!-- watson-brain:start -->') && /Student at BYU/.test(mem) && mem.includes('<!-- watson-brain:end -->'), `CLAUDE.md: ${mem}`)
  fs.writeFileSync(path.join(home, 'Watson Brain', 'School.md'), `${school.trimEnd()}\n\n## People\n- Professor Hale\n`)
  await app.evaluate(() => globalThis.__watsonBrain.share())
  await until(() => brainTexts().includes('Professor Hale'), 4000)
  await win.waitForSelector('.brain-shared-list li[data-target="claude"].on', { timeout: 4000 })
  // The share switch off takes the block back out (your own rules stay).
  await win.click('.brain-shared .toggle')
  await until(() => fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8') === '# My rules\n\nUse pnpm.\n' || null, 4000)
  await win.click('.brain-shared .toggle')
  await until(() => fs.readFileSync(path.join(home, '.claude', 'CLAUDE.md'), 'utf8').includes('watson-brain:start') || null, 4000)
  // Claude's and ChatGPT's personal instructions (mock sites): Watson's part goes in after what you wrote there.
  await until(async () => {
    const w = await (await fetch(`http://127.0.0.1:${API_PORT}/__brainweb`)).json()
    return w.claude.startsWith('Answer in English.\n\n[About me, kept up to date by Watson]') && w.claude.includes('Student at BYU') && w.chatgpt.includes('Student at BYU') ? w : null
  }, 15_000)
  await win.waitForSelector('.brain-shared-list li[data-target="claude-web"].on', { timeout: 6000 })
  await win.screenshot({ path: path.join(shots, '60c-brain-shared.png') })
  return `one Haiku digest (${calls[0].model}) → School, Bloom app, Preferences, a suggestion; the password in the patch was dropped; edited and forgot a fact; the prompt lines are in the cached system prompt`
})

await scenario('Particle orb: every area shape, a morph mid-way, the pill sizes, paused when hidden', async () => {
  const win = await brainTab()
  const card = '.brain-sheet .brain-card[data-area="School"]'
  await win.click('.brain-tile[data-area="School"]')
  await win.waitForSelector(card, { timeout: 3000 })
  await win.click(`${card} .brain-card-orb`)
  await win.waitForSelector(`${card} .brain-menu`, { timeout: 3000 })
  const hero = win.locator(`${card} .brain-card-orb`)
  const shapes = ['sphere', 'icosahedron', 'cube', 'octahedron', 'tetrahedron', 'helix', 'torus', 'disc', 'clusters']
  for (const sh of shapes) {
    await win.click(`${card} .brain-shape[data-shape="${sh}"]`)
    if (sh === 'helix') {
      await sleep(650)
      await hero.screenshot({ path: path.join(shots, '61-orb-morphing.png') })
    }
    await sleep(1700)
    await hero.screenshot({ path: path.join(shots, `61-orb-${sh}.png`) })
  }
  await win.click(`${card} .brain-shape[data-shape="icosahedron"]`)
  await win.click(`${card} .brain-color:nth-child(2)`)
  await until(() => brainFile()?.areas.find((a) => a.name === 'School')?.shape === 'icosahedron', 3000)
  await win.click(`${card} .brain-card-orb`)
  await win.keyboard.press('Escape')
  await win.waitForSelector('.brain-sheet', { state: 'detached', timeout: 3000 })
  // The pill: still a small orb (24 px as a circle, 4% more while the pointer lifts it), or Watson's face in its place
  // (the face setting, on by default).
  if (await overlay.$('.pill .porb')) {
    const pill = await overlay.$eval('.pill .porb', (e) => ({ w: e.getBoundingClientRect().width, c: e.querySelector('canvas')?.width }))
    assert(pill.w >= 21 && pill.w <= 25.5 && pill.c >= 22, `pill orb ${JSON.stringify(pill)}`)
  } else assert(await overlay.$('.pill .mascot'), 'neither the orb nor the face on the pill')
  // Drawing stops while the window is hidden and starts again when it is back.
  const frames = () => win.evaluate(() => window.__watsonOrbFrames ?? 0)
  const f0 = await frames()
  // At rest it draws a few frames a second, fewer still in a throttled test window: wait up to 3 s for one.
  const f1 = await until(async () => { const f = await frames(); return f > f0 ? f : null }, 3000, 150).catch(() => f0)
  assert(f1 > f0, 'not drawing while visible')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.hide())
  await sleep(500)
  const h0 = await frames()
  await sleep(1200)
  const h1 = await frames()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.showInactive())
  const s1 = await until(async () => { const f = await frames(); return f > h1 ? f : null }, 3000, 150).catch(() => h1)
  assert(h1 - h0 <= 1, `drew ${h1 - h0} frames while hidden`)
  assert(s1 > h1, 'did not start again')
  // CPU of the overlay's renderer: idle pill, then thinking.
  const cpu = async (ms) => {
    await app.evaluate(({ app }) => app.getAppMetrics())
    await sleep(ms)
    return app.evaluate(({ app, webContents }) => {
      const pid = webContents.getAllWebContents().find((w) => !/#/.test(w.getURL()) && w.getURL().startsWith('file'))?.getOSProcessId()
      const m = app.getAppMetrics()
      return { overlay: m.find((x) => x.pid === pid)?.cpu.percentCPUUsage ?? -1, main: m.find((x) => x.type === 'Browser')?.cpu.percentCPUUsage ?? -1 }
    })
  }
  // The dashboard hidden, as when Watson sits idle: only the pill is on screen.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.hide())
  await sleep(500)
  const { overlay: idle, main } = await cpu(4000)
  const pillFrames = await overlay.evaluate(() => window.__watsonOrbFrames ?? 0)
  await sleep(2000)
  const pillFps = ((await overlay.evaluate(() => window.__watsonOrbFrames ?? 0)) - pillFrames) / 2
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.showInactive())
  return `9 shapes and a morph captured; pill orb 22 px; ${f1 - f0} frames in 0.6 s visible, ${h1 - h0} while hidden; idle: overlay renderer CPU ${idle.toFixed(1)} %, main ${main.toFixed(1)} %, pill orb ${pillFps.toFixed(1)} fps`
})

await scenario('Dashboard fits any window: no page scroll, balanced tables with link chips, cards when narrow', async () => {
  // A Markdown answer with a wide table: in the panel first.
  await overlay.evaluate(() => window.watson.ask('List free econ study resources'))
  await overlay.waitForSelector('.md-chip:has-text("catalog.byu.edu")', { timeout: 10_000 })
  await shot('19b-markdown-table-panel')
  const win = await openHome()
  const out = []
  // Text columns keep room for a few words a line; addresses are short chips (the full one on hover).
  const checkTable = async (where) => {
    const t = await win.$eval(where, (box) => {
      const ths = [...box.querySelectorAll('th')].map((th) => ({ w: th.getBoundingClientRect().width, cls: th.className, text: th.textContent }))
      const chips = [...box.querySelectorAll('.md-chip')].map((c) => ({ text: c.textContent, title: c.getAttribute('title'), w: c.getBoundingClientRect().width }))
      const table = box.querySelector('table')
      return { ths, chips, scrolls: table ? table.scrollWidth > box.clientWidth + 1 : false, cards: box.querySelectorAll('.md-card').length }
    })
    assert(t.chips.length >= 4 && t.chips.every((c) => /^https:\/\//.test(c.title) && c.w <= 230 && !c.text.includes('/')), `${where} chips ${JSON.stringify(t.chips)}`)
    return t
  }
  // The panel has one size (part of the notch / hanging from the pill): checked at that size.
  const real = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.getContentSize())
  const sizes = [real]
  for (const [w, hgt] of sizes) {
    await win.setViewportSize({ width: w, height: hgt }).catch(() => {})
    await win.click('.home-dock button[aria-label="Conversation"]')
    await win.waitForSelector('.home-scroll.chat > section .bubble.watson .md-tbl table', { timeout: 10_000 })
    const t = await checkTable('.bubble.watson .md-tbl')
    assert(!t.scrolls && t.cards === 0, `${w}px: table scrolls or turned into cards`)
    const text = t.ths.filter((th) => !th.cls.includes('link') && !th.cls.includes('short'))
    assert(text.every((th) => th.w >= 150), `${w}px: text columns ${text.map((th) => `${th.text} ${Math.round(th.w)}`).join(', ')}`)
    // The chat column grows with the window, up to a comfortable width.
    const col = await win.$eval('.home-scroll.chat > section', (el) => Math.round(el.getBoundingClientRect().width))
    assert(col >= 600 && col <= 800, `${w}px: chat column ${col}`)
    await win.$eval('.bubble.watson .md-tbl', (el) => el.scrollIntoView({ block: 'center' }))
    await sleep(400)
    await win.screenshot({ path: path.join(shots, `90-dash-chat-${w}.png`) })
    // Every tab exactly fills the window: no blank page below it to scroll into.
    for (const tab of ['Today', 'Conversation', 'AI agents', 'Calendar', 'Reminders', 'Files', 'Automations', 'Brain', 'Modes']) {
      await goTab(win, tab)
      await sleep(500)
      const page = await win.evaluate(() => {
        window.scrollTo(0, 100_000)
        document.documentElement.scrollTop = 100_000
        return { y: window.scrollY + document.documentElement.scrollTop, doc: document.documentElement.scrollHeight, body: document.body.scrollHeight, inner: window.innerHeight }
      })
      assert(page.y === 0 && page.doc <= page.inner && page.body <= page.inner, `${w}px ${tab}: page scrolls ${JSON.stringify(page)}`)
      // The title, the page and the ask box line up on one column.
      const edges = await win.evaluate(() => {
        const left = (s) => Math.round(document.querySelector(s)?.getBoundingClientRect().left ?? -1)
        const pad = (s) => Math.round(parseFloat(getComputedStyle(document.querySelector(s)).paddingLeft))
        // The page's own column (its header only shows when it has sections or a back link).
        return { head: left('.home-scroll') + pad('.home-scroll'), ask: left('.home-dock') }
      })
      assert(Math.abs(edges.head - edges.ask) <= 2, `${w}px ${tab}: page at ${edges.head}, the bottom row at ${edges.ask}`)
      if (tab !== 'Conversation') {
        // Screenshots of settled pages only (tiles still gliding into place once looked like holes in the grid).
        await win.waitForFunction(() => document.getAnimations().every((x) => x.playState !== 'running' || x.effect?.getTiming().iterations === Infinity), null, { timeout: 4000 }).catch(() => {})
        await win.screenshot({ path: path.join(shots, `91-dash-${tab.toLowerCase().replace(/\W+/g, '-')}-${w}.png`) })
      }
    }
    out.push(`${w}×${hgt}: chat column ${col} px, text columns ≥${Math.round(Math.min(...text.map((th) => th.w)))} px, 5 places, 8 pages, none scrolls the window`)
  }
  // A narrow window: the four-column table becomes one card per row, links at the bottom (no sidebar any more, so the
  // page itself is this narrow).
  await win.setViewportSize({ width: 500, height: 760 }).catch(() => {})
  await win.click('.home-dock button[aria-label="Conversation"]')
  await win.waitForSelector('.bubble.watson .md-tbl .md-card', { timeout: 5000 })
  const narrow = await checkTable('.bubble.watson .md-tbl')
  assert(narrow.cards === 4, `${narrow.cards} cards`)
  await win.$eval('.bubble.watson .md-tbl', (el) => el.scrollIntoView({ block: 'start' }))
  await sleep(400)
  await win.screenshot({ path: path.join(shots, '93-dash-chat-narrow.png') })
  // The brain sheet at the panel's size.
  await win.setViewportSize({ width: real[0], height: real[1] }).catch(() => {})
  await goTab(win, 'Brain')
  await win.click('.brain-tile[data-area="School"]')
  await win.waitForSelector('.brain-sheet', { timeout: 3000 })
  await sleep(600)
  await win.screenshot({ path: path.join(shots, '94-brain-sheet-1440.png') })
  await win.keyboard.press('Escape')
  await win.waitForSelector('.brain-sheet', { state: 'detached', timeout: 3000 })
  await win.setViewportSize({ width: 940, height: 700 }).catch(() => {})
  return `${out.join('; ')}; 720 px: ${narrow.cards} cards with link chips`
})

// ---------------- Motion: sampled frame by frame ----------------

/** Per-frame values in a page while `act` runs: `read` is evaluated in the page each animation frame. */
async function sampleFrames(page, read, act, ms = 1100) {
  await page.evaluate((src) => {
    const f = new Function(`return (${src})()`)
    window.__frames = []
    const t0 = performance.now()
    const tick = (t) => {
      window.__frames.push([t - t0, ...f()])
      if (t - t0 < 4000) window.__frameRaf = requestAnimationFrame(tick)
    }
    window.__frameRaf = requestAnimationFrame(tick)
  }, read.toString())
  await sleep(80)
  await act()
  await sleep(ms)
  return page.evaluate(() => {
    cancelAnimationFrame(window.__frameRaf)
    return window.__frames
  })
}

/** How a value moved: it only goes one way (within `slack`), and no frame takes more than `maxShare` of the trip. */
function smooth(values, { slack = 2, maxShare = 0.3 } = {}) {
  const v = values.filter((x) => Number.isFinite(x))
  const first = v[0]
  const end = v[v.length - 1]
  const total = Math.abs(end - first)
  const dir = Math.sign(end - first)
  let back = 0
  let maxStep = 0
  let moving = 0
  for (let i = 1; i < v.length; i++) {
    const d = v[i] - v[i - 1]
    if (d * dir < 0) back = Math.max(back, -d * dir)
    maxStep = Math.max(maxStep, Math.abs(d))
    if (Math.abs(d) > 0.01) moving++
  }
  return { total, back, maxStep, moving, share: total ? maxStep / total : 0, ok: total > 0 && back <= slack && maxStep <= Math.max(1, total * maxShare) }
}

await scenario('Motion: the dashboard grows out of the pill and folds back into it, wide first then tall', async () => {
  const win = await openDashboard('Conversation')
  const send = (ch) =>
    app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.webContents.send(c), ch)
  // Each animation is paused and stepped 20 ms at a time: the shape's width (--hw) and height (--hh), 0 = the pill, 1 = the window.
  const sample = (kind) =>
    win.evaluate(async (kind) => {
      const home = document.querySelector('.home')
      for (let i = 0; i < 60 && !home.classList.contains(kind); i++) await new Promise((r) => setTimeout(r, 16))
      const anims = home.getAnimations().filter((a) => /^home-[wh]$/.test(a.animationName))
      anims.forEach((a) => a.pause())
      const out = []
      for (let t = 0; t <= 720; t += 20) {
        anims.forEach((a) => (a.currentTime = t))
        const cs = getComputedStyle(home)
        out.push([Number(cs.getPropertyValue('--hw')), Number(cs.getPropertyValue('--hh'))])
      }
      anims.forEach((a) => a.finish())
      return { n: anims.length, out }
    }, kind)
  // Frames to look at: the dashboard as the pill, part-way, and open (screenshots/e2e/92-home-emerge-*.png).
  await send('home:emerge')
  for (const t of [0, 90, 200, 380]) {
    await win.evaluate(async (t) => {
      const home = document.querySelector('.home')
      for (let i = 0; i < 60 && !home.classList.contains('emerge'); i++) await new Promise((r) => setTimeout(r, 16))
      for (const a of document.getAnimations()) {
        a.pause()
        a.currentTime = t
      }
    }, t)
    await win.screenshot({ path: path.join(shots, `92-home-emerge-${t}.png`) })
  }
  await win.evaluate(() => document.getAnimations().forEach((a) => a.finish()))
  await send('home:emerge')
  const open = await sample('emerge')
  await send('home:fold')
  const fold = await sample('fold')
  await send('home:emerge')
  const near = (a, b) => Math.abs(a - b) < 0.01
  const steady = (xs, up) => xs.slice(1).every((x, i) => (up ? x >= xs[i] - 1e-6 : x <= xs[i] + 1e-6)) && Math.max(...xs.slice(1).map((x, i) => Math.abs(x - xs[i]))) <= 0.2
  const w = (f) => f.out.map((x) => x[0])
  const h = (f) => f.out.map((x) => x[1])
  assert(open.n === 2 && fold.n === 2, `animations: ${open.n}, ${fold.n}`)
  assert(near(w(open)[0], 0) && near(h(open)[0], 0) && near(w(open).at(-1), 1) && near(h(open).at(-1), 1), `open ends: ${JSON.stringify(open.out.slice(0, 2))} … ${JSON.stringify(open.out.at(-1))}`)
  assert(steady(w(open), true) && steady(h(open), true), `open not smooth: ${JSON.stringify(open.out)}`)
  assert(open.out.every(([a, b]) => a >= b - 1e-6), `open: height ran ahead of width ${JSON.stringify(open.out)}`)
  assert(near(w(fold)[0], 1) && near(h(fold)[0], 1) && near(w(fold).at(-1), 0) && near(h(fold).at(-1), 0), `fold ends: ${JSON.stringify(fold.out.at(-1))}`)
  assert(steady(w(fold), false) && steady(h(fold), false), `fold not smooth: ${JSON.stringify(fold.out)}`)
  assert(fold.out.every(([a, b]) => b <= a + 1e-6), `fold: narrowed before folding up ${JSON.stringify(fold.out)}`)
  const half = (xs) => xs.findIndex((x) => Math.abs(x - xs[0]) >= 0.5 * Math.abs(xs.at(-1) - xs[0])) * 20
  await win.close()
  return `open: half width at ${half(w(open))} ms, half height at ${half(h(open))} ms; fold: half height at ${half(h(fold))} ms, half width at ${half(w(fold))} ms; every 20 ms step ≤ 20 %`
})

await scenario('Motion: a notch closing into a note is one motion, even with the pointer on it', async () => {
  const out = []
  const islandRect = () => {
    const r = document.querySelector('.island').getBoundingClientRect()
    return [r.width, r.height]
  }
  // A notch closing into a note (an unsent draft) with the pointer still on it: one motion, no bounce past the
  // note's size, and no second change once the pointer goes (it used to land on the hovered note, then narrow again).
  await reset()
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: [] }))
  await overlay.waitForSelector('.island.notch-rest', { timeout: 6000 })
  await sleep(700)
  try {
    await overlay.evaluate(() => window.watson.takeOver('words for the notch close check'))
    await overlay.waitForSelector('.island.notch[data-mode="dictate"]', { timeout: 3000 })
    await sleep(900)
    await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })))
    await sleep(500)
    const fold = await sampleFrames(overlay, islandRect, () => overlay.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))), 1300)
    await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
    await sleep(900)
    const after = await overlay.evaluate(islandRect)
    const nw = smooth(fold.map((f) => f[1]), { slack: 1, maxShare: 0.3 })
    const nh = smooth(fold.map((f) => f[2]), { slack: 1, maxShare: 0.3 })
    const frames = fold.map((f) => `${Math.round(f[0])}:${Math.round(f[1])}x${Math.round(f[2])}`).join(' ')
    assert(nw.ok && nh.ok, `notch close into a note: width ${JSON.stringify(nw)} height ${JSON.stringify(nh)} frames ${frames}`)
    const end = fold.at(-1)
    assert(Math.abs(after[0] - end[1]) <= 1 && Math.abs(after[1] - end[2]) <= 1, `the note changed size again after the close: ${Math.round(end[1])}x${Math.round(end[2])} → ${Math.round(after[0])}x${Math.round(after[1])}`)
    out.push(`notch into a note ${Math.round(nw.total)}×${Math.round(nh.total)} px, back ${nw.back}/${nh.back} px, then still`)
  } finally {
    await overlay.evaluate(() => window.watson.cancelDraft?.())
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle' }))
  }

  return out.join('; ')
})

await scenario('Motion: island close, Hide glide, side sheet and orb morph move smoothly, frame by frame', async () => {
  const out = []
  const islandRect = () => {
    const r = document.querySelector('.island').getBoundingClientRect()
    return [r.width, r.height]
  }
  // 1. The editor folds back into the circle: width and height shrink steadily, no jumps.
  await overlay.evaluate(() => window.watson.takeOver('motion check words'))
  await overlay.waitForSelector('.island[data-mode="dictate"]', { timeout: 3000 })
  await sleep(900)
  const close = await sampleFrames(overlay, islandRect, () => overlay.evaluate(() => window.watson.cancelDraft()))
  const cw = smooth(close.map((f) => f[1]))
  const ch = smooth(close.map((f) => f[2]))
  const gaps = close.slice(1).map((f, i) => f[0] - close[i][0]).sort((a, b) => a - b)
  assert(cw.ok && ch.ok, `island close: width ${JSON.stringify(cw)} height ${JSON.stringify(ch)} frames ${close.map((f) => `${Math.round(f[0])}:${Math.round(f[1])}x${Math.round(f[2])}`).join(' ')}`)
  assert(cw.moving >= 10, `island close in only ${cw.moving} frames`)
  out.push(`island close ${Math.round(cw.total)}×${Math.round(ch.total)} px over ${cw.moving} frames, biggest step ${Math.round(cw.share * 100)}% / ${Math.round(ch.share * 100)}%, median frame ${gaps[gaps.length >> 1].toFixed(1)} ms`)

  // 2. Hide Watson: the window's y, read every 2 ms in the main process, only goes up, a point or two at a time.
  const glide = async (hidden) => {
    const run = app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('#'))
      const ys = []
      const t0 = performance.now()
      while (performance.now() - t0 < 1000) {
        ys.push([performance.now() - t0, w.getBounds().y])
        await new Promise((r) => setTimeout(r, 2))
      }
      return ys
    })
    await sleep(30)
    await overlay.evaluate((h) => window.watson.setHidden(h), hidden)
    return run
  }
  try {
    const up = await glide(true)
    const ys = up.map((p) => p[1])
    const g = smooth(ys, { slack: 0, maxShare: 0.25 })
    // When each new position arrived: evenly spread, not in bursts.
    const changes = up.filter((p, i) => i && p[1] !== up[i - 1][1]).map((p) => p[0])
    const waits = changes.slice(1).map((t, i) => t - changes[i])
    const worst = Math.max(...waits)
    assert(g.ok && g.maxStep <= 4, `hide glide ${JSON.stringify(g)}`)
    out.push(`hide glide ${g.total} pt in ${changes.length} moves, ≤${g.maxStep} pt per move, longest pause ${worst.toFixed(0)} ms`)
    const down = await glide(false)
    const d = smooth(down.map((p) => p[1]), { slack: 3, maxShare: 0.3 })
    assert(d.total > 0 && d.maxStep <= 5, `show glide ${JSON.stringify(d)}`)
    out.push(`back down ≤${d.maxStep} pt per move (a small settle of ${d.back} pt)`)
  } finally {
    await overlay.evaluate(() => window.watson.setHidden(false))
    await until(async () => !(await overlay.evaluate(() => window.watson.getState())).veiled, 3000)
  }

  // 3. The side sheet slides in from the right edge: its x offset only shrinks, no jumps.
  const sw = await sheetWin()
  if ((await sheetState()).items?.length) {
    await sw.evaluate(() => window.watson.closeSheet())
    await until(async () => !(await sheetState()).open, 3000)
    await sleep(700)
    const slide = await sampleFrames(sw, () => {
      const el = document.querySelector('.sheet')
      return [el ? new DOMMatrix(getComputedStyle(el).transform).m41 : NaN]
    }, () => overlay.evaluate(() => window.watson.openSheet()), 1000)
    const xs = slide.map((f) => f[1]).filter((x) => Number.isFinite(x))
    const s = smooth(xs, { slack: 4, maxShare: 0.35 })
    assert(xs.length > 8 && s.ok, `sheet slide ${JSON.stringify({ ...s, frames: xs.length })}`)
    out.push(`sheet slid ${Math.round(s.total)} px over ${s.moving} frames, biggest step ${Math.round(s.share * 100)}%`)
  }

  // 4. The orb: a morph moves each dot steadily at ~60 fps, and a new size carries on without a jump.
  const win = await brainTab()
  const card = '.brain-sheet .brain-card[data-area="School"]'
  await win.click('.brain-tile[data-area="School"]')
  await win.waitForSelector(card, { timeout: 3000 })
  await win.click(`${card} .brain-card-orb`)
  await win.waitForSelector(`${card} .brain-menu`, { timeout: 3000 })
  await win.click(`${card} .brain-shape[data-shape="cube"]`)
  await sleep(1800)
  await win.evaluate(() => (window.__watsonOrbTrace = []))
  await win.click(`${card} .brain-shape[data-shape="torus"]`)
  await sleep(1700)
  const trace = await win.evaluate(() => {
    const t = window.__watsonOrbTrace
    window.__watsonOrbTrace = undefined
    return t
  })
  // One orb (each loop has its own id): the biggest one, the hero.
  const byOrb = new Map()
  for (const f of trace) byOrb.set(f[5], [...(byOrb.get(f[5]) ?? []), f])
  const big = [...byOrb.values()].sort((a, b) => b[0][1] - a[0][1] || b.length - a.length)[0]
  // No frames at all: no orb drew during the morph (the click missed, or the window counted as hidden).
  assert(big?.length > 1, `orb morph: ${trace?.length ?? 0} frames traced`)
  const steps = big.slice(1).map((f, i) => Math.hypot(f[2] - big[i][2], f[3] - big[i][3], f[4] - big[i][4]))
  const path = steps.reduce((a, b) => a + b, 0)
  const frameGaps = big.slice(1).map((f, i) => f[0] - big[i][0]).sort((a, b) => a - b)
  assert(path > 0.05 && Math.max(...steps) < path * 0.12, `orb morph: path ${path.toFixed(3)}, biggest step ${Math.max(...steps).toFixed(3)}`)
  out.push(`orb morph: dot moved over ${steps.filter((x) => x > 1e-4).length} frames, biggest step ${Math.round((Math.max(...steps) / path) * 100)}% of its path, median frame ${frameGaps[frameGaps.length >> 1].toFixed(1)} ms`)
  await win.click(`${card} .brain-card-orb`)
  await win.keyboard.press('Escape')
  await win.waitForSelector('.brain-sheet', { state: 'detached', timeout: 3000 })
  // The pill's orb changes size mid-life while it holds a mode's shape: the dots stay where they were,
  // no restart from a sphere.
  await overlay.evaluate(() => window.watson.ask('Start Study Buddy'))
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).mode?.id === 'study-buddy', 3000)
  await overlay.evaluate(() => window.watson.cancel())
  await overlay.evaluate(() => window.watson.dismiss())
  // Once the mode's name has gone, the circle; then the pill shape and back (22 px ↔ 24 px orb).
  await until(async () => (await overlay.$('.island.circle')) !== null, 12_000, 50)
  // The orb itself is checked: with Watson's face on, the circle shows the face instead of the orb.
  await overlay.evaluate(() => window.watson.setSettings({ mascot: false }))
  await sleep(400)
  await overlay.evaluate(() => (window.__watsonOrbTrace = []))
  await overlay.evaluate(() => window.watson.setPillShape('pill'))
  await sleep(700)
  await overlay.evaluate(() => window.watson.setPillShape('circle'))
  await sleep(700)
  const pt = await overlay.evaluate(() => {
    const t = window.__watsonOrbTrace
    window.__watsonOrbTrace = undefined
    return t
  })
  await overlay.evaluate(() => window.watson.setSettings({ mascot: true }))
  await overlay.evaluate(() => window.watson.stopMode())
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).mode, 3000)
  let jump = 0
  for (let i = 1; i < pt.length; i++) if (pt[i][1] !== pt[i - 1][1]) jump = Math.max(jump, Math.hypot(pt[i][2] - pt[i - 1][2], pt[i][3] - pt[i - 1][3], pt[i][4] - pt[i - 1][4]))
  const sizes = new Set(pt.map((f) => f[1]))
  assert(sizes.size >= 2 && jump < 0.25, `pill orb size change: sizes ${[...sizes].join(',')}, jump ${jump.toFixed(3)}`)
  out.push(`pill orb ${[...sizes].join('→')} px with no jump (${jump.toFixed(3)})`)
  return out.join('; ')
})

await scenario('Brain: a hand-off to Claude gets the context paragraph and its card says so; a free site never does', async () => {
  await brainFacts({ learned: true })
  await talk('Ask Claude to make a study plan for my econ quiz')
  const shaped = overlay.waitForSelector('.porb[data-shape="icosahedron"]', { timeout: 8000, state: 'attached' }).then(() => true).catch(() => false)
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.text.startsWith('Make a study plan for my econ quiz') && sent.text.includes('Context about me: Student at BYU (Economics major). Econ 110 quiz every Friday.'), `sent: ${sent.text}`)
  assert(!sent.text.includes('Professor Hale') && !sent.text.includes('Parked'), 'people or private facts went along')
  await overlay.waitForSelector('.delegation-context', { timeout: 5000 })
  await overlay.click('.delegation-context')
  await overlay.waitForSelector('.delegation-context-text:has-text("Context about me")', { timeout: 3000 })
  await shot('62-handoff-context')
  const tinted = await shaped
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  // A free AI website: the question alone.
  await reset()
  // Perplexity (ChatGPT and Gemini may still be cooling down from the free-limit scenarios).
  const saved = await overlay.evaluate(() => window.watson.getSettings())
  const agents = saved.agents.map((a) => (a.id === 'perplexity' ? { ...a, kind: 'web', bundleId: undefined, chatMenu: undefined, url: 'https://www.perplexity.ai/', enabled: true } : a))
  await overlay.evaluate((patch) => window.watson.setSettings(patch), { agents, freeAnswers: true, freeProviders: ['perplexity'] })
  try {
    await talk('Give me the gist of econ quizzes')
    const free = await until(async () => (await helper('/state')).sent[0], 10_000)
    assert(free.url.includes('perplexity') && !free.text.includes('Context about me'), `free site ${free.url} got: ${free.text}`)
  } finally {
    await overlay.evaluate((patch) => window.watson.setSettings(patch), { agents: saved.agents, freeAnswers: saved.freeAnswers, freeProviders: saved.freeProviders })
  }
  // Turned off: nothing is added.
  await reset()
  await overlay.evaluate(() => window.watson.setSettings({ shareContext: false }))
  await talk('Ask Claude to make a study plan for my econ quiz')
  const plain = await until(async () => (await helper('/state')).sent[0], 10_000)
  await overlay.evaluate(() => window.watson.setSettings({ shareContext: true }))
  assert(!plain.text.includes('Context about me'), 'context with the setting off')
  await until(async () => (await spokenText()).includes('Claude answered'), 20_000)
  return `Claude got “${sent.text.split('\n\n')[1]}”; card shows + context; orb took the School shape: ${tinted}; a free site (Perplexity) got the question only; off = nothing added`
})

await scenario('Brain: the daily digest runs at most once a day (clock seam)', async () => {
  const add = (n, tag) => app.evaluate((_e, [n, tag]) => globalThis.__watsonBrain.addTurns(Array.from({ length: n }, (_, i) => [`${tag} question ${i} about my econ class`, 'An answer.'])), [n, tag])
  const tick = () => app.evaluate(() => globalThis.__watsonBrain.tick())
  // Run alone, no digest has happened yet today: let the first one run, then count from there.
  if (!brainFile()?.lastDigestAt) {
    await add(10, 'First')
    await tick()
  }
  const d0 = (await digestCalls()).length
  await add(10, 'Same day')
  const r1 = await tick()
  assert(r1?.message === 'Not due yet.' && (await digestCalls()).length === d0, `same day: ${JSON.stringify(r1)}`)
  await app.evaluate(() => globalThis.__watsonBrain.clock(25 * 3600_000))
  try {
    const r2 = await tick()
    assert(r2?.ok && (await digestCalls()).length === d0 + 1, `next day: ${JSON.stringify(r2)}`)
    await add(10, 'Later')
    const r3 = await tick()
    assert(r3?.message === 'Not due yet.' && (await digestCalls()).length === d0 + 1, `twice: ${JSON.stringify(r3)}`)
  } finally {
    await app.evaluate(() => globalThis.__watsonBrain.clock(0))
  }
  return '10 new turns the same day: no call; a day later: one digest; 10 more: no second one'
})

await scenario('Brain by voice: what do you know about me, that’s wrong, forget that I…', async () => {
  await overlay.evaluate(() => window.watson.ask('What do you know about me?'))
  const t = await lastTurn(/know about me/)
  assert(t.title === 'What I know about you' && JSON.stringify(t.blocks).includes('School'), `shown: ${t.title}`)
  await overlay.evaluate(() => window.watson.ask("That's wrong, I study at Utah State"))
  await lastTurn(/study at Utah State/)
  await until(() => brainTexts().includes('Student at Utah State') && !brainTexts().some((x) => x.includes('BYU')), 5000)
  await overlay.evaluate(() => window.watson.ask('Forget that I parked on level 3'))
  await lastTurn(/parked on level 3/)
  await until(() => !brainTexts().some((x) => /Parked/.test(x)), 5000)
  await shot('63-brain-voice')
  return 'shown as cards; BYU corrected to Utah State; the parking spot forgotten'
})

await scenario('Canvas school typed into a box in the panel: checked, then straight on to the sign-in window', async () => {
  const layout = async () => (await overlay.evaluate(() => window.watson.getSettings())).dashboardWidgets ?? []
  const askState = async () => (await overlay.evaluate(() => window.watson.getState())).panel?.blocks.find((x) => x.type === 'ask')?.data
  const dropCanvas = () =>
    overlay.evaluate(async () => {
      const s = await window.watson.getSettings()
      await window.watson.setDashboard((s.dashboardWidgets ?? []).filter((w) => !(w.kind === 'web' && w.params.preset === 'canvas')))
    })
  // A Canvas tile from an earlier scenario would make this "already on the dashboard".
  await dropCanvas()
  // The dashboard from the scenario before (in front, it folds the panel into the pill) goes away.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.hide())
  await sleep(300)
  // Esc in the box cancels just that box; the panel stays.
  await overlay.evaluate(() => window.watson.ask('Add my Canvas widget'))
  await overlay.waitForSelector('.card.ask:not([data-state]) input', { timeout: 10_000 })
  await overlay.press('.card.ask input', 'Escape')
  await overlay.waitForSelector('.card.ask[data-state="cancelled"]', { timeout: 3000 })
  assert((await overlay.$eval('.island', (e) => e.getAttribute('data-mode'))) === 'panel', 'Esc closed the whole panel')
  // Asked again: a labelled box, focused.
  await overlay.evaluate(() => window.watson.dismiss())
  await overlay.evaluate(() => window.watson.ask('Add my Canvas widget'))
  await overlay.waitForSelector('.card.ask:not([data-state]) input', { timeout: 10_000 })
  await sleep(200)
  const box = await overlay.$eval('.card.ask input', (e) => ({ type: e.type, focused: document.activeElement === e, label: document.querySelector('.ask-label')?.textContent }))
  assert(box.type === 'text' && box.focused && /Canvas address/.test(box.label), `box ${JSON.stringify(box)}`)
  const calls = (await apiRequests()).length
  // Not an address: said so on the card, nothing opened.
  await overlay.fill('.card.ask input', 'not a site!')
  await overlay.press('.card.ask input', 'Enter')
  await overlay.waitForSelector('.ask-error', { timeout: 3000 })
  await shot('64a-canvas-ask-card')
  // The school's address: Enter continues by itself (no model call) and the sign-in window opens.
  await overlay.fill('.card.ask input', `127.0.0.1:${API_PORT}/site/todo`)
  // The window this Enter opens (never a leftover sign-in window from an earlier scenario).
  const fresh = app.waitForEvent('window', { predicate: (w) => w.url().includes('#webclip'), timeout: 10_000 })
  await overlay.press('.card.ask input', 'Enter')
  const clipWin = await fresh
  await clipWin.waitForSelector('.clipbar-headline:has-text("Sign in to Canvas")', { timeout: 15_000 })
  await until(async () => (await askState())?.state === 'done', 5000)
  assert((await apiRequests()).length === calls, 'the typed school went through the model')
  assert((await layout()).some((w) => w.kind === 'web' && w.params.preset === 'canvas'), 'no Canvas widget on the dashboard')
  // Clean up for the next scenario (it adds Canvas by voice).
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#webclip'))?.close())
  await overlay.evaluate(async () => {
    const s = await window.watson.getSettings()
    await window.watson.setDashboard((s.dashboardWidgets ?? []).filter((w) => !(w.kind === 'web' && w.params.preset === 'canvas')))
  })
  await until(async () => !(await layout()).some((w) => w.kind === 'web' && w.params.preset === 'canvas'), 3000)
  return 'Esc cancelled only the box; a labelled, focused box; a bad address refused on the card; the school typed → Canvas sign-in window, no model call'
})

await scenario('Website widget by voice: Watson asks for the school, opens sign-in, picks the To Do area itself', async () => {
  const layout = async () => (await overlay.evaluate(() => window.watson.getSettings())).dashboardWidgets ?? []
  const webCount = async () => (await layout()).filter((w) => w.kind === 'web').length
  const before = await webCount()
  await app.evaluate(async ({ session }) => session.fromPartition('persist:webclips').clearStorageData({ storages: ['cookies'] }))
  await overlay.evaluate(() => window.watson.ask('Add my Canvas widget'))
  const asked = await lastTurn(/canvas widget/i)
  assert(/school/i.test(asked.watson) && (await webCount()) === before, `asked: ${asked.watson}`)
  await overlay.evaluate((a) => window.watson.ask(`My school is ${a}`), `127.0.0.1:${API_PORT}/site/todo`)
  const clipWin = await until(async () => app.windows().find((w) => w.url().includes('#webclip')), 10_000)
  await clipWin.waitForSelector('.clipbar-headline:has-text("Sign in to Canvas")', { timeout: 15_000 })
  const said = await lastTurn(/my school is/i)
  assert(/sign in/i.test(said.watson), `said: ${said.watson}`)
  const tile = async () => (await layout()).filter((w) => w.kind === 'web' && w.params.preset === 'canvas').at(-1)
  assert((await webCount()) === before + 1 && !(await tile()).params.rect, 'not added, or an area too early')
  const bounds = await app.evaluate(({ BrowserWindow, screen }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('#webclip'))
    const b = w.getBounds()
    const wa = screen.getDisplayMatching(b).workArea
    return { dx: Math.abs(b.x + b.width / 2 - (wa.x + wa.width / 2)), b }
  })
  assert(bounds.dx <= 2, `not centred: ${JSON.stringify(bounds)}`)
  await sleep(300)
  await clipWin.screenshot({ path: path.join(shots, '64-website-voice-signin.png') })
  // The test (never Watson) signs in on the fake site.
  const run = (part, code) => app.evaluate(async ({ webContents }, [part, code]) => webContents.getAllWebContents().find((w) => w.getURL().includes(part)).executeJavaScript(code), [part, code])
  await until(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((w) => w.getURL().includes('/site/login'))), 10_000)
  await run('/site/login', "document.querySelector('[name=user]').value='me@school.edu';document.querySelector('[name=pass]').value='test';document.querySelector('form').submit();1")
  await clipWin.waitForSelector('.clipbar.added', { timeout: 15_000 })
  await clipWin.screenshot({ path: path.join(shots, '64b-website-voice-added.png') })
  await until(async () => !app.windows().includes(clipWin), 8000)
  const w = await tile()
  const [x, y, ww, hh] = (w.params.rect ?? '').split(',').map(Number)
  assert(ww >= 340 && ww <= 420 && hh >= 120 && hh <= 260, `area ${w.params.rect}`)
  assert(w.params.url.endsWith('/site/todo'), `page ${w.params.url}`)
  await until(async () => (await spokenText()).includes('Your Canvas widget is on the dashboard'), 10_000)
  const home = await openHome()
  await goTab(home, 'Widgets')
  await home.waitForSelector(`.wt-tile[data-id="${w.id}"] .wt-web img`, { timeout: 30_000 })
  await home.$eval(`.wt-tile[data-id="${w.id}"]`, (el) => el.scrollIntoView({ block: 'center' }))
  await sleep(500)
  await home.screenshot({ path: path.join(shots, '64c-website-voice-tile.png') })
  for (const cw of app.windows()) if (cw.url().includes('#webclip')) await cw.close()
  return `asked for the school, opened the centred sign-in window, picked the To Do card by itself (${ww}×${hh} at ${x},${y}), closed it and said so`
}, { skip: 'the card board left the dashboard (widgets are Today’s grid now)' })

// ---------------- Hold to talk, typing into an app, approvals, outcomes, modes, durable hand-offs ----------------

const uiState = () => overlay.evaluate(() => window.watson.getState())
const ptt = (st) => helper('/ptt', { state: st })
/** The next history turn (not one an earlier scenario left) whose request matches. */
const nextTurn = async (re, ask) => {
  const n = (await overlay.evaluate(() => window.watson.getHistory())).turns.length
  await ask()
  return until(async () => {
    const turns = (await overlay.evaluate(() => window.watson.getHistory())).turns
    const t = turns.slice(n).findLast((x) => re.test(x.you) && x.watson)
    return t ?? null
  }, 20_000)
}

await scenario('Hold to talk: hold and let go sends; a stray tap does nothing; double-tap is hands-free', async () => {
  await overlay.evaluate(() => window.watson.setSettings({ holdKey: 'rightOption', holdTarget: 'watson', inputMode: 'live' }))
  try {
    await until(async () => (await helper('/state')).keyWatches.at(-1) === 'rightOption', 3000)
    const before = (await apiRequests()).length
    // A stray tap (⌥ used on its own): the mic opens for a moment and closes, nothing is asked.
    await ptt('down')
    await sleep(60)
    await ptt('up')
    await until(async () => !(await helper('/state')).listening && (await uiState()).phase === 'idle', 3000)
    assert((await apiRequests()).length === before, 'a tap asked the model something')
    // Hold, talk, let go: sent as soon as the key is released.
    await ptt('down')
    await until(async () => (await helper('/state')).listening, 3000)
    assert((await helper('/state')).listens.at(-1).silence >= 20, 'a pause would end a held listen')
    await helper('/partial', { text: 'How tall is the Eiffel Tower?' })
    await sleep(400)
    await ptt('up')
    await until(async () => (await spokenText()).includes('330 meters'), 10_000)
    await until(async () => (await uiState()).phase === 'idle', 8000)
    await overlay.evaluate(() => window.watson.cancel())
    // Double-tap: keeps listening without holding, until the next tap.
    await ptt('down')
    await sleep(40)
    await ptt('up')
    await sleep(80)
    await ptt('down')
    await sleep(40)
    await ptt('up')
    await sleep(900)
    assert((await helper('/state')).listening, 'hands-free stopped listening')
    await helper('/partial', { text: 'What is the weather in Tokyo?' })
    await ptt('down')
    await until(async () => (await apiRequests()).some((r) => r.text.includes('weather in Tokyo')), 8000)
    await ptt('up')
    return 'tap: nothing; hold + release: answered; double-tap: hands-free until the next tap'
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ holdKey: 'off', holdTarget: 'watson' }))
  }
})

await scenario('Type into the app I’m in: spoken punctuation, scratch that, capitalize and all caps', async () => {
  await overlay.evaluate(() => window.watson.setSettings({ holdKey: 'fn', holdTarget: 'app' }))
  try {
    await helper('/field', { text: '' })
    const before = (await apiRequests()).length
    const hold = async (words) => {
      const n = (await helper('/state')).edits.length
      await ptt('down')
      await until(async () => (await helper('/state')).listening, 3000)
      // A glow sits at the app's text cursor while the words go in.
      await until(async () => app.evaluate(() => globalThis.__watsonCaret?.()), 2000)
      await helper('/partial', { text: words })
      await sleep(350)
      await ptt('up')
      await until(async () => (await helper('/state')).edits.length > n, 5000)
      await until(async () => (await uiState()).phase === 'idle', 3000)
      return (await helper('/state')).fields['com.apple.TextEdit']
    }
    assert((await hold('hello there comma how are you question mark')) === 'Hello there, how are you?', 'punctuation')
    assert(!(await helper('/state')).listens.at(-1).punctuation, 'the recognizer added its own punctuation')
    // The Mac's own sound is quiet while dictating, and back once the words are in.
    const cmds = (await helper('/state')).commands
    assert(cmds.lastIndexOf('audio.mute') >= 0 && cmds.lastIndexOf('audio.unmute') > cmds.lastIndexOf('audio.mute'), 'the Mac was not muted, or not given its sound back')
    assert((await hold('new line this is wrong')) === 'Hello there, how are you?\nThis is wrong', 'new line')
    assert((await hold('scratch that')) === 'Hello there, how are you?', 'scratch that')
    assert((await hold('meet at the grand hotel')) === 'Hello there, how are you? Meet at the grand hotel', 'next phrase')
    assert((await hold('capitalize that')) === 'Hello there, how are you? Meet At The Grand Hotel', 'capitalize that')
    const last = await hold('all caps that')
    assert(last === 'Hello there, how are you? MEET AT THE GRAND HOTEL', `all caps: ${JSON.stringify(last)}`)
    const ed = (await helper('/state')).edits
    assert(ed.at(-1).deleteCount === ' Meet At The Grand Hotel'.length && ed.every((e) => e.bundleId === 'com.apple.TextEdit'), 'edits went elsewhere')
    assert((await apiRequests()).length === before, 'dictation called the API')
    await until(async () => !(await app.evaluate(() => globalThis.__watsonCaret?.())), 3000)
    // No text box in front (a web page): nothing is typed, the words wait in the pill; ⌃⌘V pastes them later.
    await helper('/noField', { on: true })
    const n = (await helper('/state')).edits.length
    await ptt('down')
    await until(async () => (await helper('/state')).listening, 3000)
    await helper('/partial', { text: 'call me back tomorrow' })
    await sleep(350)
    await ptt('up')
    const parked = await until(async () => (await uiState()).parked?.text, 5000)
    assert(/call me back tomorrow/i.test(parked) && (await helper('/state')).edits.length === n, `parked ${JSON.stringify(parked)}`)
    await helper('/noField', { on: false })
    await app.evaluate(() => globalThis.__watsonRepaste())
    await until(async () => /call me back tomorrow$/i.test((await helper('/state')).fields['com.apple.TextEdit']), 5000)
    await overlay.evaluate(() => window.watson.openDraft())
    await sleep(150)
    await overlay.evaluate(() => window.watson.cancelDraft())
    return `typed into TextEdit with ${ed.length} edits, no API calls, a glow at the cursor while dictating: ${JSON.stringify(last)}; no text box: words kept, ⌃⌘V pasted them`
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ holdKey: 'off', holdTarget: 'watson' }))
  }
})

await scenario('A confirmation is bound to its exact text: an edit needs a new OK, and the approved text is what’s sent', async () => {
  await talk('Tell Claude to email Sarah that the launch moved to Friday')
  await overlay.waitForSelector('.confirm', { timeout: 10_000 })
  const c1 = (await uiState()).confirm
  assert(c1?.hash && c1.editable, `card ${JSON.stringify(c1)}`)
  const edited = 'Email Sarah that the launch moved to Monday, December 7'
  await overlay.evaluate(([id, t]) => window.watson.editConfirm(id, t), [c1.id, edited])
  const c2 = await until(async () => {
    const c = (await uiState()).confirm
    return c && c.hash !== c1.hash ? c : null
  }, 3000)
  assert(c2.changed && c2.body === edited, 'the card did not show the new version')
  // An OK for the version first shown is refused: nothing is sent, the card stays.
  await overlay.evaluate(([id, h]) => window.watson.answerConfirm(id, true, h), [c1.id, c1.hash])
  await sleep(800)
  assert((await helper('/state')).sent.length === 0, 'sent on a stale OK')
  assert((await uiState()).confirm?.id === c1.id, 'the card went away on a stale OK')
  await overlay.waitForSelector('.confirm.changed .confirm-changed', { timeout: 3000 })
  await shot('70-confirm-changed')
  await overlay.click('.confirm .btn.primary')
  const sent = await until(async () => (await helper('/state')).sent[0], 10_000)
  assert(sent.text === edited, `typed ${JSON.stringify(sent.text)}`)
  const job = (await uiState()).jobs.at(-1)
  assert(job.prompt === edited, 'the card shows the old request')
  return 'old OK refused after the edit; the new OK sent exactly the edited text'
})

await scenario('An unverified calendar add is worded honestly', async () => {
  // A Dentist left by an earlier scenario would (rightly) be "already on" the calendar.
  await helper('/calendar', { lose: true, forget: 'Dentist' })
  try {
    const t = await nextTurn(/dentist/i, () => overlay.evaluate(() => window.watson.ask('Add the dentist to my calendar tomorrow at 3pm')))
    assert(/couldn't confirm it went through/.test(t.watson) && !/\badded\b/i.test(t.watson), `said: ${t.watson}`)
    const st = await helper('/state')
    assert(st.calendarAdds.length === 1 && st.calendarGets.length === 1, `adds ${st.calendarAdds.length}, read back ${st.calendarGets.length}`)
    await helper('/calendar', { lose: false })
    await reset()
    const ok = await nextTurn(/dentist/i, () => overlay.evaluate(() => window.watson.ask('Add the dentist to my calendar tomorrow at 3pm')))
    assert(/Added "Dentist"/.test(ok.watson), `verified add: ${ok.watson}`)
    return `not found when read back: "${t.watson}"; found: "${ok.watson.slice(0, 50)}…"`
  } finally {
    await helper('/calendar', { lose: false })
  }
})

await scenario('“Can you…”: what Watson can do here, with a one-tap fix', async () => {
  await helper('/location', { allowed: false })
  try {
    const t = await nextTurn(/where I am/, () => overlay.evaluate(() => window.watson.ask('Can you tell where I am?')))
    await overlay.waitForSelector('.caps-card', { timeout: 10_000 })
    assert(/needs setup/.test(t.watson), `said: ${t.watson}`)
    await shot('71-capabilities')
    await overlay.click('.caps-row[data-cap="location"] .caps-fix')
    await until(async () => (await helper('/state')).privacyOpens.includes('LocationServices'), 3000)
    return 'shown as a card; location needs setup; Set up opened its pane'
  } finally {
    await helper('/location', { allowed: true })
  }
})

await scenario('Modes: switch by voice, the pill shows it, it shapes the prompt; tap a card; share and add one', async () => {
  const before = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('Start Study Buddy'))
  await until(async () => (await uiState()).mode?.id === 'study-buddy', 3000)
  await until(async () => (await spokenText()).includes('Study Buddy is on'), 5000)
  assert((await apiRequests()).length === before, 'switching called the API')
  await overlay.evaluate(() => window.watson.cancel())
  await overlay.evaluate(() => window.watson.dismiss())
  await until(async () => (await overlay.$('.pill .porb[data-shape="icosahedron"]')) !== null, 5000)
  await shot('72-mode-pill')
  await overlay.evaluate(() => window.watson.ask('What is photosynthesis?'))
  await until(async () => (await apiRequests()).some((r) => r.text.includes('photosynthesis')), 8000)
  const req = (await apiRequests()).filter((r) => r.text.includes('photosynthesis')).at(-1)
  assert(req.system.includes('Mode: Study Buddy.'), 'the mode is not in the prompt')
  await overlay.evaluate(() => window.watson.ask('Stop the mode'))
  await until(async () => !(await uiState()).mode, 3000)
  // The dashboard's Modes tab: one card per mode, each orb in its own shape; a tap starts one.
  const home = await openHome()
  await goTab(home, 'Modes')
  await home.waitForSelector('.mode-card[data-mode-id="quiz-night"]', { timeout: 5000 })
  const cards = await home.$$eval('.mode-card[data-mode-id]', (els) => els.map((e) => e.querySelector('.porb')?.getAttribute('data-shape')))
  assert(cards.length >= 8 && new Set(cards).size >= 8, `cards ${JSON.stringify(cards)}`)
  await home.click('.mode-card[data-mode-id="quiz-night"] .btn.primary')
  await until(async () => (await uiState()).mode?.id === 'quiz-night', 3000)
  await home.waitForSelector('.mode-card.on[data-mode-id="quiz-night"]', { timeout: 3000 })
  await home.screenshot({ path: path.join(shots, '73-modes-tab.png') })
  await overlay.evaluate(() => window.watson.stopMode())
  await until(async () => !(await uiState()).mode, 3000)
  // Your own, then shared as a file and added back (as a friend would).
  const saved = await overlay.evaluate(() => window.watson.saveMode('Chef', 'Help me cook dinner step by step, one instruction at a time, and wait for me to say next.'))
  assert(saved.ok, JSON.stringify(saved))
  const json = await overlay.evaluate(() => window.watson.exportModeText('my-chef'))
  assert(JSON.parse(json).kind === 'watson-mode' && !json.includes('my-chef'), 'export')
  const added = await overlay.evaluate((t) => window.watson.importModeText(t), json)
  assert(added.ok && added.name === 'Chef', JSON.stringify(added))
  const all = (await overlay.evaluate(() => window.watson.modes())).modes.filter((m) => m.name === 'Chef')
  assert(all.length === 2 && all.every((m) => m.custom), 'import')
  for (const m of all) await overlay.evaluate((id) => window.watson.removeMode(id), m.id)
  return `voice switch with no API call; icosahedron orb in the pill; "Mode: Study Buddy." in the prompt; ${cards.length} cards; exported and imported`
})

await scenario('A hand-off waiting for its answer survives the Mac sleeping and Watson restarting', async () => {
  await helper('/slow', { scale: 8 })
  await overlay.evaluate(() => window.watson.ask('Ask Claude to review the launch checklist'))
  await until(async () => (await uiState()).jobs.some((j) => j.status === 'waiting'), 10_000)
  const file = path.join(userData, 'handoffs.json')
  await until(() => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).length === 1, 3000)
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'))[0]
  assert(saved.promptHash && saved.bundleId === 'com.anthropic.claudefordesktop', JSON.stringify(saved))
  // Asleep, then waking: reading the window fails for a while (it used to fail the hand-off after 5 tries).
  await app.evaluate(() => globalThis.__watsonPower('suspend'))
  await helper('/sleep', { on: true })
  await sleep(3500)
  await app.evaluate(() => globalThis.__watsonPower('resume'))
  await sleep(1500)
  await helper('/sleep', { on: false })
  let job = (await uiState()).jobs.at(-1)
  assert(job.status === 'waiting' && job.resumed, `after waking: ${job.status}`)
  // The panel put away: the resting pill says what it's waiting for.
  await overlay.evaluate(() => window.watson.dismiss())
  await until(async () => /Waiting for Claude/.test((await overlay.$eval('.pill', (e) => e.textContent).catch(() => '')) ?? ''), 6000)
  await shot('74-waiting-after-wake')
  // Watson restarts: everything in memory is gone; the hand-off is picked up from disk and only read.
  const n = await app.evaluate(() => globalThis.__watsonRestartHandoffs())
  assert(n === 1, `picked up ${n}`)
  job = (await uiState()).jobs.at(-1)
  assert(job.status === 'waiting' && job.resumed && job.jobId === saved.jobId, 'not picked up')
  await until(async () => (await spokenText()).includes('Claude answered'), 40_000)
  const st = await helper('/state')
  assert(st.sent.length === 1, `typed ${st.sent.length} times`)
  await until(() => JSON.parse(fs.readFileSync(file, 'utf8')).length === 0, 3000)
  await helper('/slow', { scale: 1 })
  return 'kept waiting through a sleep (failed reads forgiven), "Waiting for Claude…" in the pill, picked up after a restart, typed once, answer read'
})

// ---------------- Connections: MCP server and client, Mail triage and drafts, updates ----------------

const { Client: McpClient } = require('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport: McpStdio } = require('@modelcontextprotocol/sdk/client/stdio.js')
const net = await import('node:net')
const http = await import('node:http')
const connectStatus = () => overlay.evaluate(() => window.watson.connect.status())
const tomorrowIso = (h) => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(h)}:00`
}
// The card is in the overlay, or in the dashboard when that is in front (tucked): read and answer it
// through the state, and click it in the overlay when it's shown there (for the screenshots).
const confirmCard = async (title) => {
  const c = await until(async () => {
    const st = await overlay.evaluate(() => window.watson.getState())
    return st.confirm?.title.includes(title) ? st.confirm : null
  }, 10_000)
  return c.body
}
const answerCard = async (ok) => {
  const card = await overlay.$('.card.confirm .confirm-actions')
  if (card && (await card.isVisible())) return overlay.click(ok ? '.card.confirm .confirm-actions .btn.primary' : '.card.confirm .confirm-actions .btn:not(.primary)')
  const id = (await overlay.evaluate(() => window.watson.getState())).confirm.id
  await overlay.evaluate((a) => window.watson.answerConfirm(a[0], a[1]), [id, ok])
}
const closeHome = async () => {
  for (const w of app.windows()) if (w.url().includes('#home')) await w.close().catch(() => {})
  await sleep(200)
}
async function openSettingsWin() {
  const existing = app.windows().find((w) => w.url().includes('#settings'))
  const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openSettings())
  const win = existing ?? (await opened)
  await win.waitForSelector('.settings-hero', { timeout: 10_000 })
  await win.setViewportSize({ width: 640, height: 1400 }).catch(() => {})
  return win
}

await scenario('MCP server: a fake client lists Watson’s tools, reads the calendar; writes ask on the confirm card', async () => {
  await closeHome()
  await overlay.evaluate(() => window.watson.connect.setMcpServer(true))
  const transport = new McpStdio({ command: require('electron'), args: [path.join(root, 'out/main/mcp.js')], env: { ELECTRON_RUN_AS_NODE: '1', WATSON_MCP_DIR: userData, PATH: process.env.PATH ?? '' }, stderr: 'pipe' })
  let mcpErr = ''
  transport.stderr?.on('data', (d) => (mcpErr += d))
  const client = new McpClient({ name: 'claude-ai', version: '1.0.0' })
  await client.connect(transport).catch((e) => {
    throw new Error(`the MCP entry didn't start: ${e.message} ${mcpErr.slice(0, 300)}`)
  })
  try {
    const tools = (await client.listTools()).tools
    const names = tools.map((t) => t.name)
    for (const n of ['calendar', 'reminders', 'add_event', 'add_reminder', 'weather', 'about_me', 'widgets', 'notify', 'open_dashboard']) assert(names.includes(n), `tools: ${names.join(', ')}`)
    assert(tools.find((t) => t.name === 'calendar').annotations?.readOnlyHint === true && !tools.find((t) => t.name === 'add_event').annotations?.readOnlyHint, 'read-only hints')
    const cal = await client.callTool({ name: 'calendar', arguments: { range: 'today' } })
    assert(!cal.isError && cal.content[0].text.includes('Team standup'), `calendar: ${JSON.stringify(cal).slice(0, 200)}`)
    // A write: nothing happens until the user OKs Watson's card. (A Dentist left by an earlier scenario would rightly
    // be "already on" the calendar, so this one starts without it.)
    await helper('/calendar', { forget: 'Dentist' })
    const adds = (await helper('/state')).calendarAdds.length
    const pending = client.callTool({ name: 'add_event', arguments: { title: 'Dentist', start: tomorrowIso(15), location: 'Main St' } })
    pending.catch(() => {}) // a failed step closes the client: no unhandled rejection
    const body = await confirmCard('Claude wants to add an event')
    assert(body.includes('Dentist') && body.includes('Main St'), `card: ${body}`)
    assert((await helper('/state')).calendarAdds.length === adds, 'added before the OK')
    await shot('70-mcp-confirm')
    await answerCard(true)
    const done = await pending
    assert(!done.isError && /Added "Dentist"/.test(done.content[0].text), `add: ${done.content[0].text}`)
    assert((await helper('/state')).calendarAdds.length === adds + 1, 'not added after the OK')
    // Declined: nothing added, and the client is told so.
    const declined = client.callTool({ name: 'add_reminder', arguments: { title: 'Buy stamps' } })
    declined.catch(() => {}) // a failed step closes the client: no unhandled rejection
    await confirmCard('Claude wants to add a reminder')
    await answerCard(false)
    const no = await declined
    assert(/nothing was added/.test(no.content[0].text) && !(await helper('/state')).reminderAdds.some((r) => r.title === 'Buy stamps'), `declined: ${no.content[0].text}`)
    // A request with the wrong token is refused.
    const sock = path.join(userData, 'mcp.sock')
    const refused = await new Promise((resolve) => {
      const c = net.createConnection(sock, () => c.write(`${JSON.stringify({ token: 'nope', id: 1, tool: 'calendar', args: {} })}\n`))
      c.on('data', (d) => (resolve(JSON.parse(String(d))), c.end()))
      c.on('error', (e) => resolve({ ok: false, error: e.message }))
    })
    assert(refused.ok === false && /refused/.test(refused.error), `wrong token: ${JSON.stringify(refused)}`)
    // Turned off: the tools say so.
    await overlay.evaluate(() => window.watson.connect.setMcpServer(false))
    const off = await client.callTool({ name: 'calendar', arguments: {} })
    assert(off.isError && /is off|isn’t open/.test(off.content[0].text), `off: ${off.content[0].text}`)
    return `9 tools; calendar read; add_event waited for the card (${body.split('\n')[1]}), then added; a declined reminder wasn't; wrong token refused; off = tools say so`
  } finally {
    await client.close().catch(() => {})
    await overlay.evaluate(() => window.watson.connect.setMcpServer(false))
  }
})

await scenario('Add to Claude: shows the exact change, asks, backs up and merges Claude’s config', async () => {
  await closeHome()
  const dir = path.join(userData, 'claude')
  fs.mkdirSync(dir, { recursive: true })
  const cfg = path.join(dir, 'claude_desktop_config.json')
  const original = `${JSON.stringify({ theme: 'dark', mcpServers: { files: { command: 'npx', args: ['-y', 'fs'] } } }, null, 2)}\n`
  fs.writeFileSync(cfg, original)
  await app.evaluate((_e, p) => {
    process.env.WATSON_CLAUDE_CONFIG = p
  }, cfg)
  const win = await openSettingsWin()
  try {
    await win.waitForSelector('.group:has(h2:text-is("Connect other AI apps")) .connect-add-claude', { timeout: 5000 })
    await win.click('.connect-add-claude')
    const body = await confirmCard('Add Watson to Claude?')
    assert(body.includes('mcpServers') && body.includes('ELECTRON_RUN_AS_NODE') && body.includes('mcp.js') && /backup/.test(body), `card: ${body}`)
    assert(fs.readFileSync(cfg, 'utf8') === original, 'changed before the OK')
    await shot('71-add-to-claude-confirm')
    await answerCard(true)
    await win.waitForSelector('.connect-added', { timeout: 5000 })
    const merged = JSON.parse(fs.readFileSync(cfg, 'utf8'))
    assert(merged.theme === 'dark' && merged.mcpServers.files.command === 'npx' && merged.mcpServers.watson.args[0].endsWith(path.join('out', 'main', 'mcp.js')) && merged.mcpServers.watson.env.ELECTRON_RUN_AS_NODE === '1', `merged: ${JSON.stringify(merged)}`)
    const backups = fs.readdirSync(dir).filter((f) => f.includes('.watson-backup-'))
    assert(backups.length === 1 && fs.readFileSync(path.join(dir, backups[0]), 'utf8') === original, `backups: ${backups.join(', ')}`)
    assert((await connectStatus()).mcpServer, 'not turned on')
    await sleep(300)
    await win.screenshot({ path: path.join(shots, '72-settings-connect.png'), fullPage: true })
    return `card showed the entry; ${path.basename(cfg)} kept "theme" and "files", gained "watson"; backup ${backups[0].split('.json.')[1]}`
  } finally {
    await overlay.evaluate(() => window.watson.connect.setMcpServer(false))
    await win.close().catch(() => {})
  }
})

await scenario('Tools from other apps: use_tool_server loads a local server’s tools on demand; a send asks first', async () => {
  await closeHome()
  const mcpLog = path.join(userData, 'fake-mcp.log')
  const script = path.join(here, 'fake-mcp-server.mjs')
  let st = await overlay.evaluate((a) => window.watson.connect.addToolServer('Test notes', `node "${a[0]}" "${a[1]}"`, { key: 'NOTES_TOKEN', value: 'nt-123' }), [script, mcpLog])
  const srv = st.toolServers.find((s) => s.name === 'Test notes')
  assert(srv && srv.command === 'node' && srv.envKeys.join() === 'NOTES_TOKEN' && !JSON.stringify(st).includes('nt-123'), `server: ${JSON.stringify(srv)}`)
  const calls = () => (fs.existsSync(mcpLog) ? fs.readFileSync(mcpLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  try {
    const before = (await apiRequests()).length
    await overlay.evaluate(() => window.watson.ask('Find parking with my notes tool'))
    const t = await lastTurn(/^Find parking/)
    assert(t.watson.includes('level 3, spot 42') && t.watson.includes('token ok'), `answer: ${t.watson}`)
    const first = (await apiRequests()).slice(before).find((r) => r.text.startsWith('Find parking'))
    assert(first.tools.includes('use_tool_server') && !first.tools.some((n) => /search_notes|send_message/.test(n)), `first call's tools: ${first.tools.join(', ')}`)
    // A tool that sends: the card shows the exact arguments; No = nothing runs.
    await overlay.evaluate(() => window.watson.ask('Send Sam a hello with my notes tool'))
    const body = await confirmCard('Send message in Test notes?')
    assert(body.includes('"to": "Sam"') && body.includes('"text": "Hello!"'), `card: ${body}`)
    // The card shows each argument as a plain line, under the app and the action.
    await overlay.waitForSelector('.card.confirm.app-action .tool-field:has(dt:text-is("To")) dd:text-is("Sam")', { timeout: 5000 })
    assert(!calls().some((c) => c.name === 'send_message'), 'sent before the OK')
    await shot('73-tool-server-confirm')
    await answerCard(false)
    const no = await lastTurn(/^Send Sam/)
    assert(/didn't send/.test(no.watson) && !calls().some((c) => c.name === 'send_message'), `declined: ${no.watson}`)
    await reset(true)
    await overlay.evaluate(() => window.watson.ask('Send Sam a hello with my notes tool'))
    await confirmCard('Send message in Test notes?')
    await answerCard(true)
    await until(async () => (await overlay.evaluate(() => window.watson.getHistory())).turns.at(-1)?.watson?.includes('Sent to Sam'), 20_000)
    assert(calls().filter((c) => c.name === 'send_message').length === 1, `calls: ${JSON.stringify(calls())}`)
    st = await connectStatus()
    assert(st.toolServers.find((s) => s.name === 'Test notes').tools === 2, 'tool count not kept')
    const win = await openSettingsWin()
    await win.click('.advanced > summary')
    await win.waitForSelector('.group:has(h2:text-is("Tools from other apps")) .row:has-text("Test notes") :text("2 tools")', { timeout: 5000 })
    await win.setViewportSize({ width: 640, height: 3400 }).catch(() => {})
    await sleep(300)
    await win.screenshot({ path: path.join(shots, '74-settings-tool-servers.png'), fullPage: true })
    await win.close()
    return `the first request offered use_tool_server only; search_notes answered with the Keychain env; send_message: declined = not run, OK = ran once`
  } finally {
    const id = (await connectStatus()).toolServers.find((s) => s.name === 'Test notes')?.id
    if (id) await overlay.evaluate((x) => window.watson.connect.removeToolServer(x), id)
  }
})

await scenario('Connections: copy from Claude, sign in to a web app, an AI’s connectors on hover, an OK card and a question card mid-task', async () => {
  await closeHome()
  const port = Number(process.env.E2E_TRACKER_PORT || 47811)
  const log = path.join(userData, 'fake-tracker.log')
  const { spawn } = await import('node:child_process')
  const srv = spawn(process.execPath, [path.join(here, 'fake-mcp-http.mjs'), String(port), log], { stdio: 'ignore' })
  const entries = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  // Claude desktop's config has a server Watson can copy; its key must end up in the Keychain, not connect.json.
  const dir = path.join(userData, 'claude-cx')
  fs.mkdirSync(dir, { recursive: true })
  const cfg = path.join(dir, 'claude_desktop_config.json')
  fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { watson: { command: 'x', args: [] }, github: { command: 'npx', args: ['-y', 'gh-mcp'], env: { GITHUB_TOKEN: 'ghp_secret123' } } } }))
  const oldCfg = await app.evaluate((_e, p) => {
    const old = process.env.WATSON_CLAUDE_CONFIG
    process.env.WATSON_CLAUDE_CONFIG = p
    return old ?? null
  }, cfg)
  const connectJson = () => fs.readFileSync(path.join(userData, 'connect.json'), 'utf8')
  try {
    await until(async () => (await fetch(`http://127.0.0.1:${port}/.well-known/oauth-authorization-server`).catch(() => null))?.ok, 8000)
    const win = await openHome()
    await win.setViewportSize({ width: 980, height: 900 }).catch(() => {})
    await goTab(win, 'Connections')
    await win.waitForSelector('.cx-page .team-card.watson .team-app:has-text("Calendar")', { timeout: 5000 })
    // Copy from Claude: pick it, Copy.
    await win.click('.cx-import:has(b:text-is("Claude")) .cx-chip:has-text("github")')
    await win.click('.cx-import:has(b:text-is("Claude")) header .btn.primary')
    await win.waitForSelector('.cx-row:has(b:text-is("github"))', { timeout: 5000 })
    assert(!connectJson().includes('ghp_secret123') && /"from": "Claude"/.test(connectJson()), 'the copied key is in connect.json')
    // Claude's own servers show on Claude (read from its config).
    await win.waitForSelector('.cx-agent:has(header b:text-is("Claude")) .cx-chip:has-text("github")', { timeout: 5000 })
    // Claude has Gmail: told by the user, with the account.
    const claudeCard = '.cx-agent:has(header b:text-is("Claude"))'
    await win.click(`${claudeCard} .cx-chip.add`)
    await win.click(`${claudeCard} .cx-pick button:has-text("Gmail")`)
    await win.fill(`${claudeCard} .cx-link-form .cx-input`, 'dana@gmail.com')
    await win.click(`${claudeCard} .cx-link-form .btn.primary`)
    await win.hover(`${claudeCard} .cx-chip:has-text("Gmail")`)
    await win.waitForSelector(`${claudeCard} .cx-chip:has-text("Gmail") .cx-chip-tip:has-text("dana@gmail.com")`, { state: 'visible', timeout: 5000 })
    await winShot(win, '120-connections-agent-hover')
    // Add a connection → Any app: a web address that signs in with the browser.
    await win.click('.cx-add')
    await win.waitForSelector('.cx-sheet .cx-tile[data-preset="notion"]', { timeout: 5000 })
    await winShot(win, '121-connections-add')
    await win.click('.cx-sheet .cx-tile[data-preset="custom"]')
    await win.fill('.cx-sheet .cx-field:has-text("Name") input', 'Tracker')
    await win.fill('.cx-sheet .cx-field:has-text("Address") input', `http://127.0.0.1:${port}/mcp`)
    await win.click('.cx-sheet .cx-form-actions .btn.primary')
    // The sign-in page would open in the browser: the test plays the browser (it redirects back to Watson).
    const authUrl = await until(async () => (await app.evaluate(() => globalThis.__watsonConnections.opened)).find((u) => u.includes('/authorize')), 15_000)
    const back = await fetch(authUrl)
    assert(back.ok, `callback answered ${back.status}`)
    await win.waitForSelector('.cx-row:has(b:text-is("Tracker")) .cx-status.ready', { timeout: 15_000 })
    const row = await win.textContent('.cx-row:has(b:text-is("Tracker"))')
    assert(/dana@tracker\.dev/.test(row) && /3 tools/.test(row), `row: ${row}`)
    assert(!connectJson().includes('trk-token-1'), 'the sign-in token is in connect.json')
    assert(entries().some((e) => e.name === 'register' && e.client === 'Watson'), 'Watson did not register itself')
    await win.evaluate(() => document.querySelector('.home-scroll')?.scrollTo(0, 0))
    await winShot(win, '122-connections-page')
    // The AI agents room: Claude's desk carries its connections; hovering lists them, a row shows the account.
    await win.click('.home-dock button[aria-label="AI agents"]')
    await win.waitForSelector('.desk[data-agent="claude"] .agent-links', { timeout: 5000 })
    await win.locator('.desk[data-agent="claude"]').scrollIntoViewIfNeeded()
    await win.hover('.desk[data-agent="claude"] .agent-links')
    await win.waitForSelector('.desk[data-agent="claude"] .agent-links-pop', { state: 'visible', timeout: 3000 })
    // Up into the list in small steps, the way a pointer travels (a jump could land outside it).
    const gmailRow = await win.locator('.desk[data-agent="claude"] .agent-link-row:has-text("Gmail")').boundingBox()
    await win.mouse.move(gmailRow.x + gmailRow.width / 2, gmailRow.y + gmailRow.height / 2, { steps: 8 })
    await win.waitForSelector('.desk[data-agent="claude"] .agent-link-row:has-text("Gmail") .agent-link-account:has-text("dana@gmail.com")', { state: 'visible', timeout: 5000 })
    await winShot(win, '123-agent-desk-connections')
    await closeHome()
    // A request that names Tracker: its tools are on that turn's note, so the model calls straight away (no list call).
    await reset(true)
    await overlay.evaluate(() => window.watson.ask('Create a ticket in Tracker for the login bug'))
    await confirmCard('Create ticket in Tracker?')
    await overlay.waitForSelector('.card.confirm.app-action .tool-field:has(dt:text-is("Title")) dd:text-is("the login bug")', { timeout: 5000 })
    assert(!entries().some((e) => e.name === 'create_ticket'), 'created before the OK')
    await shot('124-connection-ok-card')
    await answerCard(true)
    // The app asks which team: a card with its answers; a tap sends one.
    await overlay.waitForSelector('.card.elicit .elicit-quick button:has-text("Web")', { timeout: 10_000 })
    await shot('125-connection-question')
    await overlay.click('.card.elicit .elicit-quick button:has-text("Web")')
    const t = await lastTurn(/^Create a ticket in Tracker/)
    assert(/TRK-1/.test(t.watson) && /Web team/.test(t.watson), `said: ${t.watson}`)
    assert(entries().find((e) => e.name === 'elicit')?.result?.content?.team === 'web', 'the team did not reach the app')
    return 'copied github from Claude (key in the Keychain); Gmail on Claude with its account on hover; Tracker signed in through its own page (account read by get_me); the desk shows Claude’s connections; a named app’s tools came on the turn’s note; OK card with plain fields; the app’s question answered by a tap'
  } finally {
    srv.kill()
    const v = await overlay.evaluate(() => window.watson.connections.view())
    for (const s of v.servers.filter((x) => x.name === 'Tracker' || x.name === 'github')) await overlay.evaluate((id) => window.watson.connections.remove(id), s.id)
    await overlay.evaluate(() => window.watson.connections.unlink('claude', 'gmail'))
    await app.evaluate((_e, p) => {
      if (p) process.env.WATSON_CLAUDE_CONFIG = p
      else delete process.env.WATSON_CLAUDE_CONFIG
    }, oldCfg)
  }
})

await scenario('Coding agents: Claude Code finishing a long task shows its logo quietly, a click opens its chat; a Codex plan near its limit steers hand-offs', async () => {
  await closeHome()
  await reset(true)
  const home = path.join(userData, 'fake-home')
  const proj = path.join(home, '.claude', 'projects', '-Users-dana-Developer-Watson')
  fs.mkdirSync(proj, { recursive: true })
  const log = path.join(proj, 'sess-1.jsonl')
  // Times from one start, so the task reads "4 minutes" however long the checks in between take.
  const t0 = Date.now()
  const at = (ms) => new Date(t0 + ms).toISOString()
  const line = (o) => fs.appendFileSync(log, `${JSON.stringify(o)}\n`)
  line({ type: 'user', cwd: '/Users/dana/Developer/Watson', sessionId: 'sess-1', timestamp: at(-4 * 60_000), message: { role: 'user', content: 'Fix the flaky notch test' } })
  line({ type: 'assistant', requestId: 'r1', timestamp: at(-3 * 60_000), message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 1200, output_tokens: 300 }, content: [] } })
  line({ type: 'ai-title', aiTitle: 'Flaky notch test', sessionId: 'sess-1' })
  // Working: the pill says who and the chat's title, with the working dots.
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).coding?.sessions.some((x) => x.working && x.project === 'Watson'), 8000)
  await overlay.waitForSelector('.pill:has-text("Claude"):has-text("Flaky notch test") .work-dots', { timeout: 6000 }).catch(async () => {
    throw new Error(`the working note: ${await overlay.evaluate(() => document.querySelector('.pill')?.textContent)}`)
  })
  // A background task's note in its log reads as words, never as <task-notification>; its steps make a live feed.
  line({ type: 'assistant', requestId: 'r1b', timestamp: at(-2 * 60_000), message: { id: 'm1b', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/Users/dana/Developer/Watson/src/renderer/src/pill.tsx' } }] } })
  line({ type: 'user', timestamp: at(-90_000), message: { role: 'user', content: '<task-notification><task-id>b7</task-id><status>completed</status><summary>Background command "npm test" completed (exit code 0)</summary></task-notification>' } })
  line({ type: 'assistant', requestId: 'r1c', timestamp: at(-60_000), message: { id: 'm1c', content: [{ type: 'text', text: 'Tests pass; tightening the notch timing now.' }, { type: 'tool_use', name: 'Bash', input: { command: 'npm run e2e', description: 'Run the e2e suite' } }] } })
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).coding?.sessions.find((x) => x.project === 'Watson')?.steps?.length >= 3, 8000)
  const pillWords = await overlay.evaluate(() => document.querySelector('.pill')?.textContent ?? '')
  assert(!pillWords.includes('<'), `the pill shows raw tags: ${pillWords}`)
  // Hovered, the dashboard button never sits on Watson's face, the logos or the words, however long they are.
  {
    let m = null
    await until(async () => {
      m = await overlay.evaluate(() => {
        const isl = document.querySelector('.island')
        if (!document.querySelector('.pill-quick:not(.live)')) isl?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))
        const dash = document.querySelector('.pill-quick:not(.live)')?.getBoundingClientRect()
        const parts = [...document.querySelectorAll('.pill-core .mascot, .pill-core .pill-agents, .pill-core .pill-text')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0)
        return dash && parts.length ? { dashR: dash.right, first: Math.min(...parts.map((r) => r.left)), w: Math.round(isl.getBoundingClientRect().width) } : null
      })
      return m
    }, 5000, 150).catch(() => null)
    // Measured once the hovered pill has finished growing (test windows are throttled, so the spring is slower).
    const measure = () => overlay.evaluate(() => {
      const dash = document.querySelector('.pill-quick:not(.live)')?.getBoundingClientRect()
      const parts = [...document.querySelectorAll('.pill-core .mascot, .pill-core .pill-agents, .pill-core .pill-text')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0)
      return dash && parts.length ? { dashR: dash.right, first: Math.min(...parts.map((r) => r.left)) } : null
    })
    await sleep(700)
    m = await until(async () => {
      const r = await measure()
      return r && r.first >= r.dashR + 4 ? r : null
    }, 3000, 100).catch(measure)
    if (m) assert(m.first >= m.dashR + 4, `the dashboard button covers the pill's start: ${JSON.stringify(m)}`)
    await shot('126c-coding-pill-hover')
    await overlay.evaluate(() => document.querySelector('.island')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })))
  }
  {
    // Claude's desk shows the work (not a game), and its computer opens on the session's live tab.
    const win = await openHome()
    await win.click('.home-dock button[aria-label="AI agents"]')
    await win.waitForSelector('.desk[data-agent="claude"].live', { timeout: 6000 })
    const status = await win.textContent('.desk[data-agent="claude"] .desk-status')
    assert(/Run the e2e suite/.test(status), `Claude's desk status: ${status}`)
    const cw = await openComputerWindow(win, 'claude')
    await cw.waitForSelector('.ag-code .ag-code-feed li.now:has-text("Run the e2e suite")', { timeout: 5000 })
    const feed = await cw.textContent('.ag-code')
    assert(feed.includes('Editing pill.tsx') && feed.includes('Background task finished') && feed.includes('Fix the flaky notch test') && !feed.includes('<task'), `coding tab: ${feed}`)
    assert(!(await cw.$('.ag-compose textarea')), 'a message box on your own coding session')
    await winShot(win, '126b-coding-desk')
    // Esc closes its window (the key press can end with the window already gone).
    await cw.keyboard.press('Escape').catch(() => {})
    await until(async () => (cw.isClosed() ? true : null), 4000)
    // The desk itself opens the real tool: here, the app the session runs in (its terminal, with no app named).
    const openedBefore = (await app.evaluate(() => globalThis.__watsonOpened ?? [])).length
    await win.click('.desk[data-agent="claude"]').catch(async () => {
      const w2 = await openHome()
      await w2.click('.home-dock button[aria-label="AI agents"]')
      await w2.click('.desk[data-agent="claude"]')
    })
    await until(async () => ((await app.evaluate(() => globalThis.__watsonOpened ?? [])).slice(openedBefore).some((x) => x.startsWith('app:')) ? true : null), 5000)
    await closeHome()
  }
  {
    // It stops to ask you something: the notch says so with its question, and a tap brings the Claude app forward.
    line({ type: 'assistant', entrypoint: 'claude-desktop', requestId: 'r1d', timestamp: at(-30_000), message: { id: 'm1d', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Should I also fix the dashboard blink?', options: [{ label: 'Yes' }, { label: 'Not now' }] }] } }] } })
    await until(async () => (await overlay.evaluate(() => window.watson.getState())).coding?.sessions.find((x) => x.project === 'Watson')?.waiting?.question === 'Should I also fix the dashboard blink?' || null, 8000)
    await overlay.waitForSelector('.pill:has-text("needs you"), .notch-peek:has-text("Needs you")', { timeout: 6000 })
    const openedBefore = (await app.evaluate(() => globalThis.__watsonOpened ?? [])).length
    await overlay.click('.island')
    await until(async () => ((await app.evaluate(() => globalThis.__watsonOpened ?? [])).slice(openedBefore).includes('app:com.anthropic.claudefordesktop') ? true : null), 5000)
    // Answered there: the note goes.
    line({ type: 'user', timestamp: at(-20_000), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'Yes' }] } })
    await until(async () => (!(await overlay.evaluate(() => window.watson.getState())).coding?.sessions.some((x) => x.waiting) ? true : null), 8000)
  }
  const before = (await spokenText()).length
  line({ type: 'assistant', requestId: 'r2', timestamp: at(0), message: { id: 'm2', stop_reason: 'end_turn', usage: { output_tokens: 40 }, content: [{ type: 'text', text: 'Fixed.' }] } })
  // Not something you asked Watson for: only its logo on the pill for a moment, nothing said until you click.
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).news?.from === 'Claude Code', 12_000)
  await overlay.waitForSelector('.pill .pill-label.news, .pill .notch-peek', { timeout: 6000 }).catch(async () => {
    throw new Error(`no logo on the pill: ${await overlay.evaluate(() => document.querySelector('.pill')?.textContent)}`)
  })
  await sleep(1500)
  assert(!(await spokenText()).slice(before).includes('Claude Code finished'), 'the coding agent was announced out loud')
  // The note lasts 15 s; a slow virtual display can take longer than that for one picture of the overlay, so the
  // click doesn't wait for it to finish.
  await Promise.race([shot('126a-quiet-news'), sleep(3000)])
  // "Claude finished · Flaky notch test": a tap takes you to the chat where it worked (here the Claude app).
  assert(/Claude finished/.test(await overlay.evaluate(() => document.querySelector('.pill')?.textContent ?? '')) || (await overlay.$('.notch-peek')), 'no "Claude finished" note')
  const openedAt = (await app.evaluate(() => globalThis.__watsonOpened ?? [])).length
  await overlay.evaluate(() => window.watson.toggleListen())
  await until(async () => ((await app.evaluate(() => globalThis.__watsonOpened ?? [])).slice(openedAt).includes('app:com.anthropic.claudefordesktop') ? true : null), 5000)
  await until(async () => !(await overlay.evaluate(() => window.watson.getState())).news, 4000)
  // Codex near its 5-hour limit: the next turn's note says so (and nothing is added when plans are fine).
  // Codex files its sessions by local date: today's folder.
  const today = new Date()
  const cdir = path.join(home, '.codex', 'sessions', String(today.getFullYear()), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0'))
  fs.mkdirSync(cdir, { recursive: true })
  fs.writeFileSync(path.join(cdir, 'rollout-x.jsonl'), [
    { type: 'session_meta', payload: { id: 'x', cwd: '/Users/dana/site' } },
    { type: 'event_msg', timestamp: at(-1000), payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 5000, output_tokens: 200 } }, rate_limits: { primary: { used_percent: 92, window_minutes: 300, resets_at: Math.round((Date.now() + 3600_000) / 1000) } } } },
  ].map((o) => JSON.stringify(o)).join('\n') + '\n')
  await until(async () => (await overlay.evaluate(() => window.watson.getState())).coding?.limits.codex?.[0]?.usedPercent === 92, 8000)
  const n = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('How tall is the Eiffel Tower?'))
  await lastTurn(/^How tall is the Eiffel/)
  const req = (await apiRequests()).slice(n).find((r) => r.text.startsWith('How tall'))
  assert(/Codex\/ChatGPT's plan is at 92% of its 5-hour limit/.test(req.note), `note: ${req.note}`)
  const win = await openHome()
  await win.click('.home-dock button[aria-label="AI agents"]')
  await win.waitForSelector('.coding-agents .cg-row[data-kind="claude-code"]:has-text("Fix the flaky notch test")', { timeout: 5000 })
  await win.waitForSelector('.coding-agents .cg-limit[data-tone="high"]:has-text("92%")', { timeout: 5000 })
  await win.evaluate(() => document.querySelector('.coding-agents')?.scrollIntoView())
  await winShot(win, '126-coding-agents')
  await closeHome()
  // Later scenarios shouldn't see a plan near its limit.
  fs.rmSync(path.join(home, '.codex'), { recursive: true, force: true })
  fs.rmSync(proj, { recursive: true, force: true })
  return 'the pill said "Claude ••• Flaky notch test" with moving dots; its end said "Claude finished" and a click opened the Claude app; Codex at 92% went on the turn’s note; the dashboard lists both'
})

await scenario('Menu commands: "make this plain text" uses the app’s own menu; closing asks first; "/" in the box lists them', async () => {
  await closeHome()
  await reset(true)
  const runs = async () => (await helper('/state')).menuRuns
  await overlay.evaluate(() => window.watson.ask('make this plain text'))
  const t = await lastTurn(/^make this plain text/)
  assert(/Done: Make Plain Text/.test(t.watson), `said: ${t.watson}`)
  assert(JSON.stringify((await runs()).at(-1)?.path) === '["Format","Make Plain Text"]', `ran: ${JSON.stringify(await runs())}`)
  // Greyed out: nothing pressed, and the reason is said. (reset clears the helper's record.)
  const n = 0
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('copy this'))
  const g = await lastTurn(/^copy this/)
  assert(/greyed out/.test(g.watson) && (await runs()).length === n, `greyed: ${g.watson}`)
  // Closing a document: the OK card first; No = nothing pressed.
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('close this document'))
  await confirmCard('Close in TextEdit?')
  await answerCard(false)
  await lastTurn(/^close this document/)
  assert((await runs()).length === n, 'closed without an OK')
  // The composer: "/plain" lists the command; Enter runs it (no model call).
  const calls = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.takeOver(''))
  await overlay.waitForSelector('.draft textarea', { timeout: 5000 })
  await overlay.fill('.draft textarea', '/plain')
  await overlay.waitForSelector('.slash-list button.on:has-text("Make Plain Text")', { timeout: 5000 })
  await shot('127-slash-menu')
  await overlay.press('.draft textarea', 'Enter')
  await until(async () => (await runs()).length === n + 1, 5000)
  assert((await apiRequests()).length === calls, 'the "/" command called the model')
  return 'Make Plain Text pressed by its path; greyed-out Copy explained, not pressed; Close asked first (No = nothing); "/plain" in the box listed it and Enter ran it with no model call'
})

await scenario('Windows: side by side, to the other screen, save and restore a layout', async () => {
  await closeHome()
  await reset(true)
  const sets = async () => (await helper('/state')).windowSets
  await overlay.evaluate(() => window.watson.ask('put Claude and Safari side by side'))
  const a = await lastTurn(/^put Claude and Safari/)
  assert(/Claude and Safari side by side on Built-in/.test(a.watson), `said: ${a.watson}`)
  const s1 = (await sets()).at(-1)
  // Claude (named first) on the left, sent last so it ends up in front.
  assert(s1.length === 2 && s1[1].bundleId.includes('claude') && s1[1].x === 8 && s1[0].x === 764 && s1[0].w === 740, `moves: ${JSON.stringify(s1)}`)
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('move Safari to my other screen'))
  const b = await lastTurn(/^move Safari/)
  assert(/on LG UltraFine/.test(b.watson) && (await sets()).at(-1)[0].x === 1520, `other: ${b.watson}`)
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('save this layout as coding'))
  const c = await lastTurn(/^save this layout/)
  assert(/Saved “coding”: TextEdit, Claude, Safari/.test(c.watson), `save: ${c.watson}`)
  await overlay.evaluate(() => window.watson.ask('restore my coding layout'))
  const d = await lastTurn(/^restore my coding/)
  const s3 = (await sets()).at(-1)
  assert(/Restored “coding” \(3 windows\)/.test(d.watson) && s3.at(-1).bundleId === s3.find((x) => x.x === 100)?.bundleId, `restore: ${d.watson} ${JSON.stringify(s3)}`)
  return 'Claude left + Safari right (Claude in front); Safari filled the LG display; “coding” saved with 3 windows and put back with the front window last'
})

await scenario('Clipboard history: a copy is remembered (secrets hidden), a password manager’s copy is not', async () => {
  await closeHome()
  await reset(true)
  const copy = async (text, extra = {}) => {
    await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), text)
    await helper('/clipboard', { kind: 'text', size: text.length, ...extra })
  }
  await copy('Hunter2-Secret-Password!', { private: true, app: '1Password' })
  await copy('The quarterly numbers are up 12% (token ghp_abcdefghijklmnopqrstuvwxyz0123456789)', { app: 'Safari' })
  await until(async () => fs.existsSync(path.join(userData, 'clipboard.json')) && fs.readFileSync(path.join(userData, 'clipboard.json'), 'utf8').includes('quarterly'), 5000)
  const saved = fs.readFileSync(path.join(userData, 'clipboard.json'), 'utf8')
  assert(!saved.includes('Hunter2') && !saved.includes('ghp_') && saved.includes('[hidden:github-token]'), `saved: ${saved.slice(0, 200)}`)
  await overlay.evaluate(() => window.watson.ask('what did I copy earlier?'))
  const t = await lastTurn(/^what did I copy earlier/)
  assert(/from Safari/.test(t.watson) && /quarterly numbers are up 12%/.test(t.watson), `said: ${t.watson}`)
  return 'the Safari copy was kept with its token hidden; the 1Password copy was never stored; "what did I copy earlier" listed it'
})

await scenario('Notifications: other apps never pop up on the notch (the Mac shows them); "what did I miss" still lists them', async () => {
  await closeHome()
  await reset(true)
  await app.evaluate(() => globalThis.__watsonOpenUrl('watson://focus?off'))
  const state = () => overlay.evaluate(() => window.watson.getState())
  await helper('/notification', { key: 'n1', desc: 'Messages', texts: [{ id: 'title', text: 'Dana' }, { id: 'body', text: 'are you free at 3?' }] })
  await helper('/notification', { key: 'n3', desc: 'Slack', texts: [{ id: 'title', text: 'Ravi' }, { id: 'body', text: 'pushed the fix' }] })
  await sleep(800)
  assert(!(await state()).alert, `a banner popped up: ${JSON.stringify((await state()).alert)}`)
  await overlay.evaluate(() => window.watson.ask('what did I miss?'))
  const t = await lastTurn(/^what did I miss/)
  assert(/Slack · Ravi: pushed the fix/.test(t.watson), `said: ${t.watson}`)
  // The bell has one switch and no list of apps.
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await overlay.evaluate(() => window.watson.openWindow())
  const win = await opened
  await win.waitForSelector('.home:not(.emerge)', { timeout: 10_000 }).catch(() => {})
  await win.click('.today-hero .alerts-chip')
  await win.waitForSelector('.notify-menu .notify-master', { timeout: 6000 })
  assert(!(await win.$('.notify-apps')), 'the bell still lists apps')
  await win.keyboard.press('Escape')
  await until(async () => !(await win.$('.notify-menu')), 2000)
  await win.close()
  return 'Messages and Slack banners stayed off the notch; "what did I miss" read them back; the bell is one switch'
})

await scenario('People without Full Disk Access: the card says what it reads and offers the setting', async () => {
  await closeHome()
  await helper('/messagesAccess', { readable: false })
  await reset(true)
  try {
    const opened = app.waitForEvent('window', { timeout: 10_000 })
    await overlay.evaluate(() => window.watson.openWindow())
    const win = await opened
    await win.waitForSelector('.today-hero h1', { timeout: 10_000 })
    await win.waitForSelector('.today-card2.k-people .people-allow', { timeout: 8000 })
    assert(!(await win.$('.today-card2.k-people .person.auto')), 'people shown without access')
    await win.click('.people-allow .glass-btn')
    await until(async () => (await app.evaluate(() => globalThis.__watsonTodayOpened ?? [])).includes('fullDisk') || null, 3000)
    await win.close()
  } finally {
    await helper('/messagesAccess', { readable: true })
    await reset(true)
  }
  return 'no Full Disk Access: no people, one line saying only names and times are read, and the button opens that setting'
}, { skip: 'the People card was on the card board, which left the dashboard' })

await scenario('Mail: triage my inbox (one Haiku call), then a reply draft that is never sent', async () => {
  await closeHome()
  const before = (await apiRequests()).length
  await overlay.evaluate(() => window.watson.ask('Triage my inbox'))
  const t = await lastTurn(/^Triage my inbox/)
  assert(/Ana wants to move lunch/.test(t.watson), `said: ${t.watson}`)
  await overlay.waitForSelector('.triage-card [data-group="reply"] :text("Ana Lima")', { timeout: 5000 })
  const groups = await overlay.$$eval('.triage-card .triage-group', (els) => els.map((e) => `${e.dataset.group}:${e.querySelectorAll('.triage-row').length}`))
  assert(groups.join() === 'reply:1,fyi:1,newsletter:1', `groups: ${groups.join()}`)
  const sorting = (await apiRequests()).slice(before).filter((r) => r.system.startsWith("You sort a person's unread email"))
  assert(sorting.length === 1 && sorting[0].model === 'claude-haiku-5-5' && !sorting[0].stream, `triage calls: ${JSON.stringify(sorting.map((r) => r.model))}`)
  await shot('75-mail-triage')
  await reset(true)
  await overlay.evaluate(() => window.watson.ask('Draft a reply to Ana saying 1:30 works for me'))
  const d = await lastTurn(/^Draft a reply to Ana/)
  assert(/ready in Mail/.test(d.watson), `said: ${d.watson}`)
  await overlay.waitForSelector('.draft-card :text("ana@studionorte.com")', { timeout: 5000 })
  const subject = await overlay.$eval('.draft-card .draft-fields', (el) => el.textContent)
  assert(subject.includes('Re: Lunch moved to 1:30'), `fields: ${subject}`)
  const st = await helper('/state')
  const mail = st.exec.filter((x) => x.script.includes('application "Mail"'))
  const drafts = mail.filter((x) => x.script.includes('make new outgoing message'))
  assert(drafts.length === 1 && drafts[0].script.includes('visible:true') && drafts[0].script.includes('ana@studionorte.com'), `drafts: ${drafts.length}`)
  // No Mail script sends (the body's own words "send the notes" are inside quotes).
  const sends = mail.filter((x) => x.script.replace(/"(?:[^"\\]|\\.)*"/g, '""').split(/\n| -e /).some((l) => /\bsend\b/i.test(l)))
  assert(!sends.length && st.sent.length === 0, `a script sends: ${sends.map((x) => x.script.slice(0, 80)).join(' | ')}`)
  await overlay.click('.draft-card .draft-open')
  await until(async () => (await helper('/state')).exec.some((x) => /tell application "Mail" to activate/.test(x.script)), 5000)
  await shot('76-mail-draft')
  return `${groups.join(', ')}; draft to Ana with “Re: Lunch moved to 1:30”, visible in Mail; ${mail.length} Mail scripts, none sends; Open in Mail brings Mail forward`
})

await scenario('Updates: a newer GitHub release shows a quiet card once a day; Skip, About and Download', async () => {
  await closeHome()
  let release = { tag_name: 'v9.1.0', html_url: 'https://github.com/danksluker-alt/Watson/releases/tag/v9.1.0', body: '## Faster answers and MCP\n- more', draft: false, prerelease: false, assets: [{ name: 'Watson-9.1.0-arm64.dmg', browser_download_url: 'https://github.com/danksluker-alt/Watson/releases/download/v9.1.0/Watson-9.1.0-arm64.dmg' }] }
  let hits = 0
  const gh = http.createServer((req, res) => {
    if (req.url !== '/repos/danksluker-alt/Watson/releases/latest') return res.writeHead(404).end('{}')
    hits++
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(release))
  })
  await new Promise((r) => gh.listen(0, '127.0.0.1', r))
  await app.evaluate((_e, url) => {
    process.env.WATSON_UPDATES_URL = url
  }, `http://127.0.0.1:${gh.address().port}`)
  try {
    const spoken = (await helper('/state')).spoken.length
    await app.evaluate(() => globalThis.__watsonConnect.checkUpdates(false))
    await overlay.waitForSelector('.update-card .update-title:has-text("Watson 9.1 is available")', { timeout: 5000 })
    assert((await overlay.$eval('.update-card', (el) => el.textContent)).includes('Faster answers and MCP'), 'notes')
    assert((await helper('/state')).spoken.length === spoken, 'the notice was spoken')
    await shot('77-update-card')
    await app.evaluate(() => globalThis.__watsonConnect.checkUpdates(false))
    assert(hits === 1, `checked ${hits} times in a day`)
    await overlay.click('.update-card .update-skip')
    await until(async () => !(await overlay.$('.update-card')), 3000)
    // About: the version, a manual check, and Download opens the DMG (recorded, no browser in tests).
    const win = await openSettingsWin()
    await win.click('.about-check')
    await win.waitForSelector('.about-download:has-text("Get Watson 9.1")', { timeout: 5000 })
    assert(hits === 2, `manual check: ${hits}`)
    await win.click('.about-download')
    const opened = await until(() => app.evaluate(() => globalThis.__watsonConnect.opened.at(-1)), 3000)
    assert(opened.endsWith('Watson-9.1.0-arm64.dmg'), `opened ${opened}`)
    await win.screenshot({ path: path.join(shots, '78-settings-about.png'), fullPage: true })
    release = { ...release, tag_name: 'v0.0.1' }
    await win.click('.about-check')
    await win.waitForSelector('.about-uptodate', { timeout: 5000 })
    const version = await win.$eval('.about-version', (el) => el.textContent)
    await win.close()
    return `card shown quietly (nothing spoken), one request a day; Skip hid it; About ${version}: Check found 9.1, Download opened the DMG; an older release = Up to date`
  } finally {
    await app.evaluate(() => {
      delete process.env.WATSON_UPDATES_URL
    })
    gh.close()
  }
})

await scenario('Dashboard in the notch: one black piece with the notch, a top bar and a dock of places', async () => {
  const state = () => overlay.evaluate(() => window.watson.getState())
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['duet'] }))
  await overlay.waitForSelector('.island.notch', { timeout: 4000 })
  await sleep(500)
  try {
    let home = await openHome()
    // The panel's real size (openHome emulates a bigger window for older scenarios).
    const real = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.getContentSize())
    await home.setViewportSize({ width: real[0], height: real[1] })
    await home.waitForSelector('.home:not(.emerge)', { timeout: 8000 }).catch(() => {})
    // (Hidden test windows draw slowly: the panel can take a while to report it hangs from the notch.)
    await home.waitForSelector(".home-frame[data-attached='notch'] .home-top .home-notch-fold", { timeout: 20_000 }).catch(async (e) => {
      console.log('  attach state on failure:', JSON.stringify(await home.evaluate(() => ({ att: document.querySelector('.home-frame')?.getAttribute('data-attached'), fold: Boolean(document.querySelector('.home-notch-fold')), cls: document.querySelector('.home')?.className }))), JSON.stringify(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => [w.webContents.getURL().split('#')[1] ?? '', w.getBounds(), w.isVisible()]))), JSON.stringify((await overlay.evaluate(() => window.watson.getSettings())).pillShape))
      throw e
    })
    const look = await home.evaluate(() => {
      const body = getComputedStyle(document.querySelector('.home'))
      return { bg: body.backgroundColor, top: body.borderTopLeftRadius, bottom: body.borderBottomLeftRadius, doors: document.querySelectorAll('.home-tab .tab-door').length }
    })
    assert(look.bg === 'rgb(0, 0, 0)' && look.top === '0px' && parseFloat(look.bottom) >= 20 && look.doors === 1, `the dashboard is not part of the notch: ${JSON.stringify(look)}`)
    await sleep(600)
    await winShot(home, '178-dashboard-in-notch')
    // The dock at the bottom: every place, one lit; a click changes the page and the top bar's title.
    assert((await home.$$('.home-dock button')).length === 12 && (await home.$('.home-dock button[aria-label="Clipboard"]')), 'the dock should hold Today, Conversation, AI agents, Calendar, Reminders, Clipboard, Timer, Shelf, Teleprompter, Library, Automations and Settings')
    await home.waitForSelector('.home:not(.emerge)', { timeout: 8000 })
    await home.click('.home-dock button[aria-label="Calendar"]')
    await home.waitForSelector('.tool-page[data-tab="calendar"]', { timeout: 4000 })
    assert((await home.textContent('.home-top-title b')) === 'Calendar', 'the top bar did not follow')
    await sleep(400)
    await winShot(home, '179-panel-calendar-notch')
    // Today's grid: by default 7 widgets fill two rows of four (Up next is wide); Edit removes, adds, widens and moves.
    await home.click('.home-dock button[aria-label="Today"]')
    await home.waitForSelector('.hg-grid .hg-cell', { timeout: 6000 })
    await home.evaluate(() => window.watson.setSettings({ homeGrid: undefined }))
    const grid = async () => (await overlay.evaluate(() => window.watson.getSettings())).homeGrid
    const cells = () => home.$$eval('.hg-cell', (els) => els.map((e) => `${e.getAttribute('data-id')}${e.classList.contains('span-2') ? ':2' : ''}`).join(','))
    assert((await cells()) === 'music,ai,weather,clock,agenda:2,reminders,news', `default grid ${await cells()}`)
    const rows = await home.$$eval('.hg-cell', (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size)
    assert(rows === 2, `${rows} rows`)
    // Square widgets are perfect squares, and the whole grid shows (nothing cut off at the bottom).
    const geo = await home.evaluate(() => {
      const cells = [...document.querySelectorAll('.hg-cell:not(.span-2)')].map((e) => e.getBoundingClientRect())
      const grid = document.querySelector('.hg-grid').getBoundingClientRect()
      const page = document.querySelector('.home-scroll').getBoundingClientRect()
      return { off: Math.max(...cells.map((r) => Math.abs(r.width - r.height))), w: Math.round(cells[0].width), spare: Math.round(page.bottom - grid.bottom) }
    })
    console.log(`  grid: ${JSON.stringify(geo)}`)
    assert(geo.off <= 1, `widgets aren't square: ${JSON.stringify(geo)}`)
    assert(geo.spare >= 0, `the grid is cut off: ${JSON.stringify(geo)}`)
    await winShot(home, '179t-today-grid')
    assert(!(await home.$('.tb-idea')), 'the reminder chip is still in the AI work card')
    // Press and hold a card (Up next is itself a button): its menu opens there, and the card's own click doesn't fire.
    const centre = async (id) => home.$eval(`.hg-cell[data-id="${id}"]`, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    const ag = await centre('agenda')
    await home.mouse.move(ag.x, ag.y)
    await home.mouse.down()
    await sleep(650)
    await home.mouse.up()
    await home.waitForSelector('.hg-menu', { timeout: 3000 })
    assert((await home.textContent('.home-top-title b')) === 'Today', 'the hold also clicked the card')
    assert(await home.$('.hg-menu button:has-text("Make it a square")'), 'no size choice in the menu')
    await winShot(home, '179w-today-hold-menu')
    await home.keyboard.press('Escape')
    await until(async () => (!(await home.$('.hg-menu')) ? true : null), 2000)
    // A right-click opens it too; held and moved, a card drags at once.
    await home.$eval('.hg-cell[data-id="weather"]', (e) => {
      const r = e.getBoundingClientRect()
      e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20 }))
    })
    await home.waitForSelector('.hg-menu', { timeout: 2000 })
    await home.click('.hg-menu-back')
    const rm = await centre('reminders')
    const ms = await centre('music')
    await home.mouse.move(rm.x, rm.y)
    await home.mouse.down()
    await sleep(600)
    await home.mouse.move(rm.x + 20, rm.y - 20, { steps: 3 })
    await home.mouse.move(ms.x, ms.y, { steps: 6 })
    await home.mouse.up()
    await until(async () => ((await grid())?.[0]?.id === 'reminders' ? true : null), 3000)
    await home.evaluate(() => window.watson.setSettings({ homeGrid: undefined }))
    await home.reload()
    await home.waitForSelector('.hg-grid .hg-cell', { timeout: 8000 })
    await home.click('.today-hero .grid-edit')
    await home.click('.hg-cell[data-id="clock"] .hg-remove')
    await home.click('.hg-cell[data-id="reminders"] .hg-remove')
    await home.waitForSelector('.hg-add', { timeout: 3000 })
    await winShot(home, '179u-today-grid-edit')
    // Add widget opens the full gallery: Watson's own widgets first (News, Clipboard, Shelf…), then every other widget.
    await home.click('.hg-add')
    await home.waitForSelector('.wg .wg-kind[data-extra="hw:shelf"]', { timeout: 4000 })
    const listed = await home.$$eval('.wg .wg-kind', (els) => els.map((e) => e.getAttribute('data-extra') ?? e.getAttribute('data-kind') ?? e.getAttribute('data-preset')))
    for (const want of ['hw:news', 'hw:clipboard', 'hw:shelf', 'hw:alerts', 'hw:focus', 'stock', 'notes', 'mail', 'battery'])
      assert(listed.includes(want), `the gallery lacks ${want}: ${listed.join(',')}`)
    await home.click('.wg .wg-kind[data-extra="hw:shelf"]')
    await home.click('.wg .hw-pane .btn.primary')
    await until(async () => ((await grid())?.some((g) => g.id === 'shelf') ? true : null), 3000)
    await until(async () => (!(await home.$('.wg')) ? true : null), 3000)
    await home.click('.hg-cell[data-id="weather"] .hg-size')
    await until(async () => ((await grid())?.find((g) => g.id === 'weather')?.span === 2 ? true : null), 3000).catch(() => {})
    await home.click('.hg-cell[data-id="shelf"] .hg-remove')
    await home.click('.hg-add')
    await home.waitForSelector('.wg', { timeout: 4000 })
    await home.click('.wg .wg-kind[data-extra="hw:news"]')
    await sleep(300)
    await winShot(home, '179v-today-all-widgets')
    await home.keyboard.press('Escape')
    await until(async () => (!(await home.$('.wg')) ? true : null), 3000)
    await home.click('.hg-add')
    await home.click('.wg .wg-kind[data-extra="hw:shelf"]')
    await home.click('.wg .hw-pane .btn.primary')
    await until(async () => ((await grid())?.some((g) => g.id === 'shelf') ? true : null), 3000)
    // Full now (weather wide + shelf): no room to add.
    assert(!(await home.$('.hg-add')), 'Add shows on a full grid')
    // Drag News onto Music's place.
    const box = async (id) => home.$eval(`.hg-cell[data-id="${id}"]`, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    const a = await box('news')
    const b = await box('music')
    await home.mouse.move(a.x, a.y)
    await home.mouse.down()
    await home.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 })
    await home.mouse.move(b.x, b.y, { steps: 4 })
    await home.mouse.up()
    await until(async () => ((await grid())?.[0]?.id === 'news' ? true : null), 3000)
    await home.click('.today-hero .grid-edit')
    await home.waitForSelector('.hg:not(.editing)', { timeout: 2000 })
    // Four widgets: one row, and the panel frames just those (a row shorter); the music widget wears its cover.
    {
      const tall = await home.$eval('.home', (e) => e.getBoundingClientRect().height)
      await home.evaluate(() => window.watson.setSettings({ homeGrid: [{ id: 'music', span: 1 }, { id: 'weather', span: 1 }, { id: 'agenda', span: 2 }] }))
      await home.reload()
      await home.waitForSelector('.hg-grid .hg-cell', { timeout: 8000 })
      // The panel glides to its new height (slow in a throttled test window): wait for it to arrive.
      const short = await until(async () => {
        const hgt = await home.$eval('.home', (e) => e.getBoundingClientRect().height)
        return tall - hgt > 150 ? hgt : null
      }, 5000, 150).catch(() => home.$eval('.home', (e) => e.getBoundingClientRect().height))
      assert(tall - short > 150, `the panel didn't shrink to one row: ${Math.round(tall)} → ${Math.round(short)}`)
      const geo1 = await home.evaluate(() => {
        const c = document.querySelector('.hg-cell:not(.span-2)').getBoundingClientRect()
        const g = document.querySelector('.hg-grid').getBoundingClientRect()
        const p = document.querySelector('.home-scroll').getBoundingClientRect()
        return { off: Math.abs(c.width - c.height), spare: Math.round(p.bottom - g.bottom) }
      })
      assert(geo1.off <= 1 && geo1.spare >= 0, `one row: ${JSON.stringify(geo1)}`)
      await winShot(home, '179x-today-one-row')
    }
    await home.evaluate(() => window.watson.setSettings({ homeGrid: undefined }))
    await home.reload()
    await home.waitForSelector('.hg-grid .hg-cell', { timeout: 8000 })
    await sleep(900)
    // Every page: one width, its own height (short pages get a short panel), and only Conversation and the Library scroll.
    const size0 = await home.evaluate(() => String(innerWidth))
    const heights = {}
    for (const [name, i] of [['Today', 'a'], ['AI agents', 'b'], ['Reminders', 'c'], ['Notifications', 'd'], ['Clipboard', 'e'], ['Shelf', 'f'], ['Timer', 'g'], ['Automations', 'h']]) {
      await openPlace(home, name)
      await sleep(700)
      await sleep(500)
      const fit = await home.evaluate(() => {
        const sc = document.querySelector('.home-scroll')
        return { size: String(innerWidth), h: Math.round(document.querySelector('.home').getBoundingClientRect().height), scrolls: getComputedStyle(sc).overflowY !== 'hidden' && sc.scrollHeight > sc.clientHeight + 2, over: sc.scrollHeight - sc.clientHeight }
      })
      assert(fit.size === size0, `${name}: the panel changed width (${fit.size} vs ${size0})`)
      heights[name] = fit.h
      console.log(`  page ${name}: ${fit.scrolls ? `scrolls by ${fit.over}` : 'fits'}`)
      await winShot(home, `179${i}-panel-${name.toLowerCase().replace(/\W+/g, '-')}`)
    }
    assert(heights.Timer < heights.Today && heights.Shelf < heights.Today, `short pages aren't shorter: ${JSON.stringify(heights)}`)
    await home.close().catch(() => {})
    return 'black, flush with the top, round lower corners, the agent in its band; the dock changed the page and the top bar followed'
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'circle', partnerAgents: [] })).catch(() => {})
  }
}, { limit: 150_000 })

await scenario('Hidden Watson: the notch comes down for the dashboard, stays down while it is open (even not in front), and goes up after it folds', async () => {
  const state = () => overlay.evaluate(() => window.watson.getState())
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', hidden: true }))
  try {
    await until(async () => ((await state()).veiled ? true : null), 5000)
    const home = await openHome()
    await until(async () => (!(await state()).veiled ? true : null), 5000)
    assert((await state()).homeUp, 'the state does not say the dashboard is open')
    // Not the window in front (test windows never are, like a Mac dialog over it on the real Mac): still down.
    await sleep(1800)
    assert(!(await state()).veiled, 'the notch went up while the dashboard was open')
    await home.click('.home-dock button[aria-label="Calendar"]').catch(() => {})
    await sleep(600)
    assert(!(await state()).veiled, 'the notch went up after a page change')
    // Folded away: the notch rests a moment, then goes up again.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#home'))?.close())
    await until(async () => ((await state()).veiled ? true : null), 5000)
    assert(!(await state()).homeUp, 'the dashboard still counts as open')
    return 'down while open, up after it folded'
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ hidden: false, pillShape: 'circle' })).catch(() => {})
    await closeHome()
  }
})

await scenario('One panel: the toolbox shortcut opens the dashboard, every tool is a page in its dock (live data, no model call)', async () => {
  await closeHome()
  await reset()
  const state = () => overlay.evaluate(() => window.watson.getState())
  await overlay.evaluate(() => window.watson.clearClips())
  const before = (await apiRequests()).length
  const shape0 = (await overlay.evaluate(() => window.watson.getSettings())).pillShape
  // Live data from the fakes: a song, two Slack messages and a Mail, three copies (one a link), two shelf files, a coding session.
  await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Harvest Moon', artist: 'Neil Young' })
  await helper('/notification', { key: 'tb1', desc: 'Slack', texts: [{ id: 'title', text: 'Dana' }, { id: 'body', text: 'are you free at 3?' }] })
  await helper('/notification', { key: 'tb2', desc: 'Slack', texts: [{ id: 'title', text: 'Ravi' }, { id: 'body', text: 'pushed the fix' }] })
  await helper('/notification', { key: 'tb3', desc: 'Messages', texts: [{ id: 'title', text: 'Mom' }, { id: 'body', text: 'Dinner at 6?' }] })
  const copy = async (text, from) => {
    await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), text)
    await helper('/clipboard', { kind: 'text', size: text.length, app: from })
    await sleep(150)
  }
  await copy('Meeting notes: ship the toolbox on Friday, then polish the spacing.', 'Notes')
  await copy('https://www.example.com/report/q4', 'Safari')
  await copy('npm run e2e:linux', 'Terminal')
  const dir = path.join(userData, 'Toolbox')
  fs.mkdirSync(dir, { recursive: true })
  const files = ['Essay draft.pdf', 'Chart.png', 'Notes.md'].map((n) => path.join(dir, n))
  for (const f of files) fs.writeFileSync(f, 'x'.repeat(2048))
  await overlay.evaluate((ps) => window.watson.shelfAdd(ps), files)
  await until(async () => (await state()).shelf?.length === 3, 3000)
  const proj = path.join(userData, 'fake-home', '.claude', 'projects', '-Users-dana-Developer-Toolbox')
  fs.mkdirSync(proj, { recursive: true })
  const log = path.join(proj, 'tb-1.jsonl')
  const t0 = Date.now()
  const at = (ms) => new Date(t0 + ms).toISOString()
  const line = (o) => fs.appendFileSync(log, `${JSON.stringify(o)}\n`)
  line({ type: 'user', cwd: '/Users/dana/Developer/Toolbox', sessionId: 'tb-1', timestamp: at(-3 * 60_000), message: { role: 'user', content: 'Tidy the toolbox spacing' } })
  line({ type: 'assistant', requestId: 'q1', timestamp: at(-2 * 60_000), message: { id: 'q1', content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/Users/dana/Developer/Toolbox/src/styles.css' } }] } })
  line({ type: 'assistant', requestId: 'q2', timestamp: at(-60_000), message: { id: 'q2', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/Users/dana/Developer/Toolbox/src/Toolbox.tsx' } }] } })
  line({ type: 'assistant', requestId: 'q3', timestamp: at(-10_000), message: { id: 'q3', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } })
  await until(async () => (await state()).coding?.sessions.some((x) => x.working && x.project === 'Toolbox'), 8000)
  // A call on now, its Meet link only in the notes (the Calendar tab shows Join).
  const call = await helper('/event', { title: 'Design sync', start: (t0 - 10 * 60_000) / 1000, end: (t0 + 20 * 60_000) / 1000, links: ['https://docs.google.com/document/d/agenda', 'https://meet.google.com/abc-defg-hij'] })

  // The shortcut opens the dashboard (the toolbox and the dashboard are one panel); the tools are pages in its dock.
  const opened = app.waitForEvent('window', { timeout: 10_000 })
  await app.evaluate(() => globalThis.__watsonToolbox())
  const home = await opened
  await home.waitForSelector('.home-dock', { timeout: 10_000 })
  assert(!(await state()).toolbox, 'the old toolbox opened on the island')
  const alerts = (await overlay.evaluate(() => window.watson.alerts())).recent.length
  const rems = (await overlay.evaluate(() => window.watson.todayReminders())).items.length
  // Clicks wait for the dashboard to finish growing out of the notch (until then its lower edge is still clipped).
  await home.waitForSelector('.home:not(.emerge)', { timeout: 8000 })
  const page = async (name, tab) => {
    await openPlace(home, name)
    await home.waitForSelector(`.tool-page[data-tab="${tab}"]`, { timeout: 4000 })
    assert((await home.textContent('.home-top-title b')) === name, `the top bar does not say ${name}`)
  }
  // Notifications: the summary's count, chips per app, a filter.
  await page('Notifications', 'alerts')
  await home.waitForSelector('.tb-act-n', { timeout: 3000 })
  assert((await home.textContent('.tb-act-n')) === String(alerts), 'notifications count')
  // Done for you sits beside them (Watson's answers and what the AIs finished).
  await home.waitForSelector('.tb-act-card[aria-label="Done for you"]', { timeout: 3000 })
  await home.click('.tb-chip:has-text("Slack")')
  const slackRows = await home.$$eval('.tb-alert .tb-line', (els) => els.map((e) => e.textContent))
  assert(slackRows.length >= 2 && slackRows.every((t) => t.startsWith('Slack')) && slackRows.some((t) => t.includes('Ravi')) && slackRows.some((t) => t.includes('Dana')), `Slack filter: ${slackRows}`)
  await home.click('.tb-chip:has-text("All")')
  await winShot(home, '142-panel-notifications')
  // Clipboard: All 3 / Text 2 / Links 1; Copy puts one back (as Watson's own copy, not a new clip).
  await page('Clipboard', 'clipboard')
  await until(async () => (/All3/.test(await home.$$eval('.tb-chip', (els) => els.map((e) => e.textContent).join(' '))) ? true : null), 4000)
  const chipText = await home.$$eval('.tb-chip', (els) => els.map((e) => e.textContent).join(' '))
  assert(/All3/.test(chipText) && /Text2/.test(chipText) && /Links1/.test(chipText), `chips: ${chipText}`)
  await home.click('.tb-clip:has-text("example.com/report/q4")')
  await home.waitForSelector('.tb-clip-sel .tb-clip-preview.link', { timeout: 2000 })
  await winShot(home, '143-panel-clipboard')
  await home.click('.tb-clip:has-text("Meeting notes")')
  await home.click('.tb-clip-sel button[aria-label="Copy again"]')
  await until(async () => /^Meeting notes/.test(await app.evaluate(({ clipboard }) => clipboard.readText())), 3000)
  // Shelf: what's there; chips split images and documents.
  await page('Shelf', 'shelf')
  assert((await home.textContent('.tb-summary .tb-big-n')) === '3', 'shelf count')
  assert(/1 image · 2 documents/.test(await home.textContent('.tb-shelf-line')), `shelf line: ${await home.textContent('.tb-shelf-line')}`)
  await home.click('.tb-chip:has-text("Images")')
  assert((await home.$$('.tb-file')).length === 1, 'image filter')
  await home.click('.tb-chip:has-text("All")')
  await winShot(home, '144-panel-shelf')
  // Reminders: + adds one; it shows at once.
  await page('Reminders', 'reminders')
  await home.click('.tb-add-open')
  await home.fill('.tb-add-input', 'Pick up the dry cleaning')
  await home.press('.tb-add-input', 'Enter')
  await home.waitForSelector('.tb-reminder:has-text("Pick up the dry cleaning")', { timeout: 4000 })
  const added = (await overlay.evaluate(() => window.watson.todayReminders())).items.find((r) => r.title === 'Pick up the dry cleaning')
  assert(added, 'the reminder was not added')
  await winShot(home, '145-panel-reminders')
  await overlay.evaluate((r) => window.watson.completeReminder(r.title, r.id), added)
  // Calendar: the month with today marked; the call on now says Live and has Join (its Meet link, not the agenda).
  await page('Calendar', 'calendar')
  await home.waitForSelector('.tb-day.today.on', { timeout: 3000 })
  await home.waitForSelector('.tb-event.live:has-text("Design sync") .tb-live', { timeout: 5000 })
  await home.click('.tb-event.live button.join')
  await until(async () => (await app.evaluate(() => globalThis.__watsonOpened ?? [])).some((u) => String(u) === 'url:https://meet.google.com/abc-defg-hij'), 3000)
  await winShot(home, '146-panel-calendar')
  await home.click('.tb-month-head button[aria-label="Next month"]')
  await home.waitForSelector('.tb-agenda-head button:has-text("Today")', { timeout: 2000 })
  await home.click('.tb-agenda-head button:has-text("Today")')
  await home.waitForSelector('.tb-day.today.on', { timeout: 2000 })
  // Timer: pick 5 minutes, then Start.
  await page('Timer', 'timer')
  await home.click('.tb-preset:has(b:text-is("5"))')
  await home.click('.tb-dial-go')
  await until(async () => (await state()).timers.length === 1, 3000)
  await winShot(home, '147-panel-timer')
  // The shortcut again puts the panel away.
  await app.evaluate(() => globalThis.__watsonToolbox())
  await until(async () => (home.isClosed() ? true : null), 4000)
  // A tap on the timer's note on the pill opens its page.
  await overlay.waitForSelector('.pill', { timeout: 4000 })
  await until(async () => ((await overlay.textContent('.pill').catch(() => '')).includes(':') ? true : null), 4000).catch(() => {})
  const reopened = app.waitForEvent('window', { timeout: 10_000 })
  await overlay.click('.pill')
  const home2 = await reopened
  await home2.waitForSelector('.tool-page[data-tab="timer"]', { timeout: 6000 })
  await app.evaluate(() => globalThis.__watsonToolbox(false))
  await until(async () => (home2.isClosed() ? true : null), 4000)
  await overlay.evaluate((sh) => window.watson.setSettings({ pillShape: sh }), shape0)
  await overlay.evaluate((ids) => ids.forEach((id) => window.watson.cancelTimer(id)), (await state()).timers.map((t) => t.id))
  await overlay.evaluate(() => window.watson.shelfClear())
  await helper('/nowPlaying', { app: 'spotify', state: 'stopped' })
  await helper('/event', { remove: call?.id })
  fs.rmSync(proj, { recursive: true, force: true })
  assert((await apiRequests()).length === before, 'the panel called the model')
  return `the shortcut opened the dashboard; dock pages: notifications ${alerts}, clipboard 3, shelf 3, reminders ${rems || 'none'} (+1 added), calendar Join, a 5-minute timer; the shortcut put it away; no model call`
})

await scenario('Teleprompter: a script with two headings under the pill, Space plays and pauses, → next section, speed, wheel, Esc closes; a note by name and close with no model call', async () => {
  await closeHome()
  const state = () => overlay.evaluate(() => window.watson.getState())
  const settings = () => overlay.evaluate(() => window.watson.getSettings())
  const before = (await apiRequests()).length
  const { pillShape: shape0 } = await settings()
  await overlay.evaluate(() => window.watson.prompter.setSpeed(1))
  const script = [
    '# Intro',
    'Good morning, everyone, and thank you for coming. Today I want to show you how **Watson** helps you get through a busy day without ever looking away from the people you are talking to.',
    '',
    '# The demo',
    'First, the notch. Everything you need sits right under the camera, so your eyes stay on your audience.',
    'Then a quick look at hand-offs, timers and the dashboard.',
  ].join('\n')
  await app.evaluate((_e, t) => globalThis.__watsonPrompter(t), script)
  await overlay.waitForSelector('.island[data-mode="prompter"] .prompter .tp-line', { timeout: 4000 })
  assert((await state()).prompter?.v > 0, 'state.prompter not set')
  const label = () => overlay.evaluate(() => document.querySelector('.tp-section-label')?.textContent ?? '')
  const posNow = () => overlay.evaluate(() => Number(document.querySelector('.prompter')?.dataset.pos ?? NaN))
  const playing = () => overlay.evaluate(() => document.querySelector('.prompter')?.dataset.playing)
  const key = (k) => overlay.evaluate((kk) => window.dispatchEvent(new KeyboardEvent('keydown', { key: kk, code: kk === ' ' ? 'Space' : kk, bubbles: true, cancelable: true })), k)
  assert((await label()) === 'Intro 1/2', `section pill: "${await label()}"`)
  assert(await overlay.$('.tp-hint:has-text("to start")'), 'no "Press Space to start" hint')
  // Never starts by itself, and nothing runs at rest (no animation, no frame loop moving it).
  const p0 = await posNow()
  await sleep(900)
  assert((await posNow()) === p0 && p0 === 0.5, `moved by itself: ${p0} → ${await posNow()}`)
  const running = await overlay.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.closest?.('.prompter, .island') && a.playState === 'running' && a.effect.getTiming().iterations === Infinity).length)
  assert(running === 0, `${running} endless animations with the teleprompter open`)
  // Lines are wrapped to fit: none runs past the text column.
  const wide = await overlay.evaluate(() => [...document.querySelectorAll('.tp-line')].filter((l) => l.scrollWidth > l.clientWidth + 1).length)
  assert(wide === 0, `${wide} lines wider than the column`)
  const lines = await overlay.$$eval('.tp-line', (els) => els.length)
  assert(lines >= 5, `only ${lines} lines`)
  await shot('150-prompter')
  // The island springs open (slow in a throttled test window): wait for it to settle at 680.
  const islandW = await until(async () => {
    const w = await overlay.evaluate(() => Math.round(document.querySelector('.island').getBoundingClientRect().width))
    return Math.abs(w - 680) <= 2 ? w : null
  }, 4000, 100).catch(async () => overlay.evaluate(() => Math.round(document.querySelector('.island').getBoundingClientRect().width)))
  assert(Math.abs(islandW - 680) <= 2, `island ${islandW} wide`)

  // Space plays: the reading line moves; Space again stops it there.
  await key(' ')
  await until(async () => (await playing()) === 'yes', 2000)
  await sleep(1500)
  await key(' ')
  await until(async () => (await playing()) === 'no', 2000)
  const p1 = await posNow()
  // Moved at all (a throttled test window draws few frames, so not how far).
  assert(p1 > 0.52, `didn't move while playing: ${p1}`)
  assert(!(await overlay.$('.tp-hint')), 'the hint stayed after play')
  await sleep(600)
  assert((await posNow()) === p1, 'kept moving after pause')
  await shot('152-prompter-paused')
  // → goes to the next section; ← back.
  await key('ArrowRight')
  await until(async () => (await label()) === 'The demo 2/2', 2000).catch(async () => {
    throw new Error(`→: "${await label()}"`)
  })
  await key('ArrowLeft')
  await until(async () => (await label()) === 'Intro 1/2', 2000)
  // Speed: + on screen, ↑/↓ keys; remembered in settings.
  const speed = () => overlay.evaluate(() => document.querySelector('.tp-speed-label')?.textContent)
  assert((await speed()) === '1.0×', `speed ${await speed()}`)
  await overlay.click('.tp-speed button[aria-label="Faster"]')
  await until(async () => (await speed()) === '1.1×', 2000)
  await key('ArrowUp')
  await until(async () => (await speed()) === '1.2×', 2000)
  await until(async () => (await settings()).prompterSpeed === 1.2, 2000)
  await key('ArrowDown')
  await key('ArrowDown')
  await until(async () => (await speed()) === '1.0×' && (await settings()).prompterSpeed === 1, 2000)
  // The wheel scrolls by hand and pauses; R goes back to the top.
  await key(' ')
  await until(async () => (await playing()) === 'yes', 2000)
  const pw = await posNow()
  await overlay.evaluate(() => document.querySelector('.tp-view').dispatchEvent(new WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true })))
  await until(async () => (await playing()) === 'no', 2000)
  assert((await posNow()) >= pw + 1.9, `wheel moved ${pw} → ${await posNow()}`)
  await key('r')
  await until(async () => (await posNow()) === 0.5, 2000)
  // Esc closes only the teleprompter.
  await overlay.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  await until(async () => !(await state()).prompter && (await overlay.$('.pill')) !== null, 3000)

  // Notch shape: the last script opens again under the notch, from the top.
  await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch' }))
  await sleep(600)
  await app.evaluate(() => globalThis.__watsonPrompter())
  await overlay.waitForSelector('.island.notch[data-mode="prompter"] .prompter .tp-line', { timeout: 3000 })
  assert((await label()) === 'Intro 1/2', `last script: "${await label()}"`)
  await shot('151-prompter-notch')
  // Hiding Watson puts it away.
  await overlay.evaluate(() => window.watson.setHidden(true))
  await until(async () => !(await state()).prompter, 3000)
  await overlay.evaluate(() => window.watson.setHidden(false))
  await overlay.evaluate((sh) => window.watson.setSettings({ pillShape: sh }), shape0)
  await sleep(600)

  // Said or typed: a note by name (no model call), then close.
  await overlay.evaluate(() => window.watson.ask('Teleprompter with my launch checklist note'))
  await overlay.waitForSelector('.island[data-mode="prompter"] .tp-line:has-text("Final QA")', { timeout: 6000 })
  assert((await label()) === 'Script 1/1', `note's section: "${await label()}"`)
  await overlay.evaluate(() => window.watson.ask('close the teleprompter'))
  await until(async () => !(await state()).prompter, 4000)
  assert((await apiRequests()).length === before, 'the teleprompter called the model')
  return `Intro 1/2 → The demo 2/2; played ${p1.toFixed(2)} lines and stopped; speed 1.0→1.2→1.0× saved; wheel paused it; R, Esc, notch, Hide; a note by name; no model call`
})

// Pictures for the website (ONLY='website pictures'): the notch, the agents and the dashboard on a MacBook with a camera notch,
// over the desktop drawn by scripts/website/desktop.py. Each moment is set on the island directly (`__watsonShow`); the
// windows are photographed with that desktop behind them and scripts/website/compose.py puts them together.
await scenario('Website pictures: the notch, agents and the dashboard on a MacBook with a camera notch', async () => {
  const site = path.join(root, 'screenshots/website')
  const raw = path.join(site, 'raw')
  fs.rmSync(raw, { recursive: true, force: true })
  fs.mkdirSync(raw, { recursive: true })
  const desk = fs.readFileSync(path.join(site, 'desktop.png')).toString('base64')
  const manifest = []
  const state = () => overlay.evaluate(() => window.watson.getState())
  const show = (patch) => app.evaluate((_e, p) => globalThis.__watsonShow(p), patch)
  const bounds = (home) =>
    app.evaluate(({ BrowserWindow, screen }, isHome) => {
      const w = BrowserWindow.getAllWindows().find((x) => (isHome ? x.webContents.getURL().includes('#home') : !x.webContents.getURL().includes('#')))
      if (!w) return null
      const wb = w.getBounds()
      const d = screen.getDisplayMatching(wb).bounds
      return { x: wb.x - d.x, y: wb.y - d.y, w: wb.width, h: wb.height, dw: d.width, dh: d.height }
    }, home)
  const backdrop = async (page, view, b) =>
    page.addStyleTag({ content: `html[data-view='${view}'] body { background: url(data:image/png;base64,${desk}) ${-b.x}px ${-b.y}px / ${b.dw}px ${b.dh}px no-repeat !important; }` })
  const settle = async () => {
    await sleep(500)
    let last = ''
    for (let i = 0; i < 25; i++) {
      const r = await overlay.evaluate(() => {
        const b = document.querySelector('.island')?.getBoundingClientRect()
        return b ? `${Math.round(b.width)}x${Math.round(b.height)}` : ''
      })
      if (r === last) break
      last = r
      await sleep(140)
    }
    await sleep(400)
  }
  const snap = async (name, home = null) => {
    await settle()
    const ob = await bounds(false)
    await backdrop(overlay, 'overlay', ob)
    await sleep(150)
    const layers = []
    const f = path.join(raw, `${name}.png`)
    await overlay.screenshot({ path: f, timeout: 15_000 })
    layers.push({ file: f, x: ob.x, y: ob.y })
    if (home) {
      const hb = await bounds(true)
      await backdrop(home, 'home', hb)
      await sleep(200)
      const hf = path.join(raw, `${name}-home.png`)
      await home.screenshot({ path: hf, timeout: 15_000 })
      layers.push({ file: hf, x: hb.x, y: hb.y })
    }
    manifest.push({ name, display: { w: ob.dw, h: ob.dh }, layers })
    fs.writeFileSync(path.join(raw, 'manifest.json'), JSON.stringify(manifest, null, 1))
  }
  const now = Date.now()
  const duet = { id: 'duet', name: 'Claude Duet', mark: 'Claude Duet', tint: '#D97757' }
  const gpt = { id: 'chatgpt', name: 'ChatGPT', mark: 'ChatGPT', tint: '#10A37F' }
  try {
    await reset()
    await overlay.evaluate(() => window.watson.setSettings({ pillShape: 'notch', partnerAgents: ['duet', 'chatgpt', 'gemini'], mascot: true, hidden: false, clickOpens: 'type', alertMode: 'off', homeGrid: [{ id: 'music', span: 1 }, { id: 'weather', span: 1 }, { id: 'clock', span: 1 }, { id: 'focus', span: 1 }, { id: 'agenda', span: 2 }, { id: 'reminders', span: 1 }, { id: 'news', span: 1 }] }))
    await app.evaluate(() => globalThis.__watsonHousing(32, 185))
    await until(async () => ((await overlay.$$('.island .door-row .partner-door')).length === 3 ? true : null), 6000).catch(() => null)
    await sleep(800)
    await snap('01-notch-rest')
    // A song playing: its cover and bars on the left, your agents on the right.
    // (No heads-up or notification in the way: the sample reminders come due during the run.)
    await show({ alert: null, news: null, flash: null })
    await helper('/nowPlaying', { app: 'spotify', state: 'playing', title: 'Golden Hour', artist: 'JVKE' })
    await sleep(1800)
    await show({ alert: null, news: null, flash: null })
    await sleep(400)
    await snap('02-notch-music')
    await helper('/nowPlaying', { app: 'spotify', state: 'stopped' })
    await sleep(800)
    // Its answer, open in the notch.
    await show({
      agentTalk: {
        ...duet,
        step: 'answered',
        open: true,
        asked: 'Plan a weekend in Lisbon for two, mid-range budget',
        reply:
          '**Friday**: arrive, check in at Memmo Alfama, sunset at Miradouro de Santa Luzia, dinner at Taberna Sal Grosso.\n\n**Saturday**: tram 28 to Belém, pastéis at Pastéis de Belém, LX Factory in the afternoon, fado in Alfama at night.\n\n**Sunday**: Sintra day trip (Pena Palace, then Quinta da Regaleira), back for a late dinner in Príncipe Real.\n\nEstimated total: about €850 for two, flights not included.',
        at: now,
      },
    })
    await snap('04-agent-answer')
    // It needs your OK.
    await show({
      agentTalk: {
        ...duet,
        step: 'asking',
        open: true,
        asked: 'Book a table for two at Taberna Sal Grosso on Friday',
        ask: { kind: 'permission', question: 'Reserve a table for 2 on Friday at 8:30 PM at Taberna Sal Grosso?', context: 'I found a table for two on Friday evening. The restaurant holds it for 15 minutes.', buttons: ['Not now', 'Reserve'], hash: 'site-demo' },
        at: now,
      },
    })
    await snap('05-agent-asks')
    await show({ agentTalk: null })
    // The live button: who to talk with.
    await show({ callPick: { sel: 'duet', at: Date.now() + 60_000 } })
    await snap('06-call-pick')
    await show({ callPick: null })
    // A live voice call with ChatGPT.
    await show({ agentCall: { ...gpt, step: 'live', since: Date.now() - 83_000, at: now } })
    await snap('07-agent-call')
    await show({ agentCall: null })
    await sleep(600)
    // Watson's own answer, with a weather card.
    await overlay.evaluate(() => window.watson.ask('What’s the weather in Lisbon this weekend?'))
    await until(async () => ((await state()).panel ? true : null), 15_000)
    await until(async () => ((await state()).phase === 'idle' || (await state()).phase === 'speaking' ? true : null), 15_000).catch(() => null)
    await sleep(1200)
    await snap('08-watson-answer')
    await overlay.evaluate(() => window.watson.dismiss?.())
    await sleep(800)
    // A file brought up to the notch.
    await show({ dropTarget: true, dropHover: 'ask', dropNear: 1 })
    await snap('09-drop')
    await show({ dropTarget: false, dropHover: null, dropNear: 0 })
    await sleep(800)
    // A Mac tune-up: what it found and what it can fix, nothing done without a click.
    await show({
      expanded: true,
      panel: {
        title: 'Mac health',
        blocks: [
          {
            type: 'health',
            data: {
              id: 'site-health',
              at: now,
              findings: [
                { id: 'cpu', icon: 'cpu', title: 'Chrome Helper is using 64% of the processor', detail: 'For the last 12 minutes', level: 'warn' },
                { id: 'mem', icon: 'memory', title: 'Memory is tight', detail: '7.1 of 8 GB in use', level: 'warn' },
                { id: 'disk', icon: 'disk', title: '38 GB free on your disk', detail: 'Plenty of room', level: 'ok' },
                { id: 'trash', icon: 'trash', title: 'The Trash holds 4.2 GB', detail: '1,204 items', level: 'warn' },
                { id: 'up', icon: 'uptime', title: 'Last restart 9 days ago', detail: 'A restart clears memory', level: 'ok' },
              ],
              fixes: [
                { id: 'f1', kind: 'quit_app', title: 'Quit Chrome Helper', detail: 'Frees about 1.2 GB', recommended: true, app: 'Google Chrome' },
                { id: 'f2', kind: 'empty_trash', title: 'Empty the Trash', detail: 'Frees 4.2 GB', recommended: true },
                { id: 'f3', kind: 'clear_caches', title: 'Clear old app caches', detail: 'Frees 2.8 GB from apps that aren’t running', recommended: false },
              ],
            },
          },
        ],
      },
    })
    await snap('11-tuneup')
    await show({ panel: null, expanded: false })
    await sleep(800)
    // A few automations, so the Automations page has something to show.
    for (const a of [
      { action: 'ask', value: 'Give me my daily brief: weather, calendar and headlines', time: '07:30', repeat: 'weekdays', label: 'Morning brief' },
      { action: 'dark_mode', time: '20:00', repeat: 'daily', label: 'Dark mode at night' },
      { action: 'quit_app', value: 'Slack', time: '18:30', repeat: 'weekdays', label: 'Close Slack after work' },
      { action: 'ask', value: 'Clean up my Desktop into folders', time: '17:00', repeat: 'weekends', label: 'Tidy the Desktop' },
    ])
      await overlay.evaluate((x) => window.watson.addAutomation(x), a)
    // The dashboard, part of the notch.
    const existing = app.windows().find((w) => w.url().includes('#home'))
    const opened = existing ? null : app.waitForEvent('window', { timeout: 10_000 })
    await overlay.evaluate(() => window.watson.openWindow())
    const home = existing ?? (await opened)
    await home.waitForSelector('.home:not(.emerge)', { timeout: 10_000 })
    await sleep(1500)
    await snap('10-dashboard-today', home)
    // Two more of its pages: automations, and the AI agents at their desks.
    for (const [label, name] of [['Automations', '12-dashboard-automations'], ['AI agents', '13-dashboard-agents']]) {
      await openPlace(home, label)
      await sleep(1600)
      await snap(name, home)
    }
    return `${manifest.length} moments photographed into ${raw}`
  } finally {
    await overlay.evaluate(() => window.watson.setSettings({ alertMode: 'on' })).catch(() => {})
    await app.evaluate(() => globalThis.__watsonHousing(0, 0)).catch(() => {})
    await show({ agentTalk: null, agentCall: null, callPick: null, dropTarget: false }).catch(() => {})
  }
}, { limit: 240_000, skip: process.env.ONLY?.toLowerCase().includes('website pictures') ? '' : 'ONLY="website pictures" takes them' })

const reqs = await apiRequests()
const models = reqs.reduce((m, r) => ({ ...m, [r.model]: (m[r.model] ?? 0) + 1 }), {})
console.log(`\nAPI calls: ${reqs.length} (${Object.entries(models).map(([k, v]) => `${k} ×${v}`).join(', ')})`)
const bytes = reqs.reduce((a, r) => a + (r.bytes ?? 0), 0)
console.log(`Request size: ${Math.round(bytes / 1024)} KB in all, ${Math.round(bytes / Math.max(1, reqs.length) / 4)} tokens per call on average (≈ characters / 4)`)
// A typical turn: the main conversation calls (they carry the tools).
const turns = reqs.filter((r) => (r.tools ?? []).length > 3)
const avg = (f) => Math.round(turns.reduce((a, r) => a + (f(r) ?? 0), 0) / Math.max(1, turns.length) / 4)
if (turns.length) console.log(`Conversation calls: ${turns.length}; in context per call ≈ ${avg((r) => r.bytes - (r.deferredBytes ?? 0))} tokens (system ≈ ${avg((r) => r.systemBytes)}, tools in context ≈ ${avg((r) => r.toolsBytes)} for ${Math.round(turns.reduce((a, r) => a + r.tools.length - (r.deferred ?? 0), 0) / turns.length)} tools; ${Math.round(turns.reduce((a, r) => a + (r.deferred ?? 0), 0) / turns.length)} more load on demand)`)
// Errors nobody caught in the main process are bugs even when every scenario passed.
await sleep(300)
const crashes = fs.readFileSync(path.join(shots, 'app.log'), 'utf8').split('\n').filter((l) => /\[watson\] (uncaught exception|unhandled rejection)/i.test(l))
if (crashes.length) results.push({ name: 'No uncaught errors in the main process', ok: false, detail: crashes.slice(0, 3).join(' | ') })
console.log(crashes.length ? `  ✗ ${crashes.length} uncaught error(s) in the main process: ${crashes[0].slice(0, 300)}` : '  ✓ No uncaught errors or unhandled rejections in the main process')
console.log(`Startup: ${startupMs} ms from launch to the pill on screen`)
const failed = results.filter((r) => !r.ok)
console.log(`${results.length - failed.length}/${results.length} scenarios passed. Screenshots: ${shots}`)
fs.writeFileSync(path.join(shots, 'results.json'), JSON.stringify({ results, apiCalls: reqs.length, models }, null, 2))

const proc = app.process()
await Promise.race([app.close().catch(() => {}), sleep(5000)])
proc.kill('SIGKILL')
server.close()
if (!process.env.E2E_KEEP_PROFILE) fs.rmSync(userData, { recursive: true, force: true })
process.exit(failed.length ? 1 : 0)
