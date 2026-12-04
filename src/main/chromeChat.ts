// A second account of ChatGPT ("ChatGPT (work)", signed in with train.missionary.org) used in the background: Watson
// finds the chatgpt.com tab in Google Chrome that is signed in with that account (it asks the page itself, through
// ChatGPT's own session), opens the chat asked for (or a new one), puts the request in its box, presses Send, and reads
// the answer when it's done, all through Chrome's scripting, so nothing is typed into the app you're using and the
// window doesn't come forward. The only time it does: to sign in with that account. Runs only on chatgpt.com tabs.
// Needs Chrome's View → Developer → Allow JavaScript from Apple Events (said plainly when it's off).
import { execFile } from 'node:child_process'
import { osascript } from './tools/os'

const CHROME = 'Google Chrome'
const SITE = 'chatgpt.com'
const JS_OFF = /JavaScript through AppleScript is turned off|Allow JavaScript from Apple Events|not allowed/i
const HOW_JS = `In Chrome, in the window where you use that account, choose View → Developer → Allow JavaScript from Apple Events, then ask me again.`

type Tab = { win: number; tab: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Text into a script with no quoting problems: base64, decoded on the page. */
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')
const asJs = (js: string) => js.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

/** Runs JavaScript in one tab (by its window and tab ids). */
async function inTab(t: Tab, js: string, timeoutMs = 8000): Promise<string> {
  try {
    return (await osascript(`tell application "${CHROME}" to execute (tab id ${t.tab} of window id ${t.win}) javascript "${asJs(js)}"`, timeoutMs)).trim()
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    if (JS_OFF.test(m)) throw new Error(`Chrome doesn't let Watson work in ChatGPT yet. ${HOW_JS}`)
    throw new Error(`Chrome didn't answer (${m.slice(0, 80)}).`)
  }
}

/** The signed-in account of a ChatGPT page ('' when signed out). */
const SESSION_JS = `(function(){try{var x=new XMLHttpRequest();x.open('GET','/api/auth/session',false);x.send();var j=JSON.parse(x.responseText||'{}');return (j&&j.user&&j.user.email)||'';}catch(e){return ''}})()`

export const accountMatches = (email: string, account: string) => {
  const e = email.toLowerCase().trim()
  const a = account.toLowerCase().trim().replace(/^@/, '')
  return Boolean(e) && (e === a || e.endsWith(`@${a}`) || e.endsWith(`.${a}`))
}

/** Every chatgpt.com tab in Chrome: window id, tab id. */
async function chatTabs(): Promise<Tab[]> {
  const out = await osascript(
    `if application "${CHROME}" is not running then return ""
tell application "${CHROME}"
  set r to ""
  repeat with w in windows
    repeat with t in tabs of w
      if URL of t contains "${SITE}" then set r to r & (id of w) & ":" & (id of t) & ","
    end repeat
  end repeat
  return r
end tell`,
    6000,
  ).catch(() => '')
  return out
    .split(',')
    .map((x) => x.trim().split(':').map(Number))
    .filter(([w, t]) => w && t)
    .map(([win, tab]) => ({ win, tab }))
}

/** The tab signed in with this account (remembered between requests), else null with the accounts seen. */
let known: { account: string; tab: Tab } | null = null
async function findTab(account: string): Promise<{ tab: Tab | null; seen: string[] }> {
  const seen: string[] = []
  const tabs = await chatTabs()
  if (known && known.account === account && tabs.some((t) => t.tab === known!.tab.tab && t.win === known!.tab.win)) {
    const email = await inTab(known.tab, SESSION_JS).catch((e) => (JS_OFF.test(String(e)) ? Promise.reject(e) : ''))
    if (accountMatches(email, account)) return { tab: known.tab, seen }
  }
  for (const t of tabs) {
    const email = await inTab(t, SESSION_JS)
    if (email) seen.push(email)
    if (accountMatches(email, account)) {
      known = { account, tab: t }
      return { tab: t, seen }
    }
  }
  return { tab: null, seen }
}

/** A new ChatGPT tab in Chrome's front window, in the background (Chrome isn't brought forward). */
async function openTab(): Promise<Tab | null> {
  const running = (await osascript(`application "${CHROME}" is running`, 3000).catch(() => 'false')).trim() === 'true'
  if (!running) {
    await new Promise<void>((r) => execFile('/usr/bin/open', ['-g', '-a', CHROME, `https://${SITE}/`], () => r()))
    for (let i = 0; i < 20; i++) {
      await sleep(500)
      const t = await chatTabs()
      if (t.length) return t[t.length - 1]
    }
    return null
  }
  const r = await osascript(
    `tell application "${CHROME}"
  if (count of windows) is 0 then make new window
  set w to window 1
  set t to make new tab at end of tabs of w with properties {URL:"https://${SITE}/"}
  return (id of w) & ":" & (id of t)
end tell`,
    6000,
  ).catch(() => '')
  const [win, tab] = r.trim().split(':').map(Number)
  return win && tab ? { win, tab } : null
}

/** Brings that tab forward so the user can sign in (the one time Watson shows the window). */
async function showForSignIn(t: Tab) {
  await osascript(
    `tell application "${CHROME}"
  set w to window id ${t.win}
  set i to 0
  repeat with x in tabs of w
    set i to i + 1
    if id of x is ${t.tab} then set active tab index of w to i
  end repeat
  set index of w to 1
  activate
end tell`,
    6000,
  ).catch(() => '')
}

async function waitFor(t: Tab, js: string, ms: number, signal?: AbortSignal): Promise<string> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (signal?.aborted) throw new Error('Stopped')
    const v = await inTab(t, js).catch(() => '')
    if (v && v !== 'false' && v !== 'missing value') return v
    await sleep(500)
  }
  return ''
}

const READY_JS = `!!document.querySelector('#prompt-textarea')`
const STATE_JS = `(function(){var m=document.querySelectorAll('[data-message-author-role="assistant"]');var busy=!!document.querySelector('[data-testid="stop-button"],button[aria-label*="Stop"]');var last=m.length?m[m.length-1].innerText:'';return JSON.stringify({n:m.length,busy:busy,text:last});})()`

/**
 * Asks ChatGPT with that account and returns its answer. `chat`: a chat's title in its sidebar (else a new chat).
 * Throws with words meant for the user (sign in, turn on JavaScript from Apple Events, no chat by that name…).
 */
export async function chromeAsk(account: string, prompt: string, chat: string | undefined, signal?: AbortSignal): Promise<string> {
  if (process.env.WATSON_FAKE_OS) {
    ;((globalThis as { __watsonChrome?: { account: string; prompt: string; chat?: string }[] }).__watsonChrome ??= []).push({ account, prompt, ...(chat ? { chat } : {}) })
    return `Done in ChatGPT (${account}).`
  }
  let { tab, seen } = await findTab(account)
  if (!tab) {
    const t = await openTab()
    if (!t) throw new Error(`I couldn't open ChatGPT in Chrome.`)
    await waitFor(t, `document.readyState==='complete'`, 15_000, signal)
    const email = await inTab(t, SESSION_JS).catch((e) => Promise.reject(e))
    if (!accountMatches(email, account)) {
      await showForSignIn(t)
      const other = email || seen[0]
      throw new Error(
        `I opened ChatGPT in Chrome for you to sign in with your ${account} account${other ? ` (it's signed in as ${other} there)` : ''}. If that account lives in another Chrome profile, open chatgpt.com in that profile instead. Then say try again.`,
      )
    }
    tab = t
    known = { account, tab: t }
  }
  // The chat asked for (its title in the sidebar), or a new one.
  if (chat?.trim()) {
    const go = await inTab(
      tab,
      `(function(){var want=decodeURIComponent(escape(atob('${b64(chat.trim().toLowerCase())}')));var links=[].slice.call(document.querySelectorAll('nav a[href*="/c/"]'));var hit=links.find(function(a){return a.innerText.trim().toLowerCase()===want})||links.find(function(a){return a.innerText.trim().toLowerCase().indexOf(want)>=0});if(!hit)return 'none|'+links.slice(0,12).map(function(a){return a.innerText.trim()}).join(' · ');if(location.pathname!==new URL(hit.href).pathname)location.href=hit.href;return 'ok';})()`,
    )
    if (go.startsWith('none|')) {
      const list = go.slice(5)
      throw new Error(`There's no chat called "${chat}" in your ${account} ChatGPT.${list ? ` Its recent chats: ${list}.` : ''} Which one should I use, or should I start a new chat?`)
    }
  } else {
    await inTab(tab, `(function(){if(location.pathname!=='/'){location.href='https://${SITE}/';}return 'ok'})()`)
  }
  await sleep(900)
  if (!(await waitFor(tab, READY_JS, 20_000, signal))) throw new Error(`ChatGPT's message box didn't show up in Chrome. Is the page still loading?`)
  const before = JSON.parse((await inTab(tab, STATE_JS)) || '{"n":0}') as { n: number }
  // The words into its box (as typing would), then Send.
  const put = await inTab(
    tab,
    `(function(){var text=decodeURIComponent(escape(atob('${b64(prompt)}')));var el=document.querySelector('#prompt-textarea');if(!el)return 'nobox';el.focus();var ok=false;try{ok=document.execCommand('insertText',false,text)}catch(e){}if(!ok||!el.innerText.trim()){el.innerHTML='';text.split('\\n').forEach(function(line){var p=document.createElement('p');p.textContent=line;el.appendChild(p)});el.dispatchEvent(new InputEvent('input',{bubbles:true}))}return el.innerText.trim()?'ok':'empty';})()`,
  )
  if (put !== 'ok') throw new Error(`I couldn't put your request in ChatGPT's box.`)
  await sleep(500)
  const sent = await inTab(tab, `(function(){var b=document.querySelector('[data-testid="send-button"],#composer-submit-button');if(!b||b.disabled)return 'nobutton';b.click();return 'ok'})()`)
  if (sent !== 'ok') throw new Error(`ChatGPT's Send button wasn't ready, so nothing was sent.`)
  // Its answer: a new message, no Stop button, and the words still for two looks in a row.
  let last = ''
  let still = 0
  const end = Date.now() + 5 * 60_000
  while (Date.now() < end) {
    if (signal?.aborted) throw new Error('Stopped')
    await sleep(1500)
    const s = JSON.parse((await inTab(tab, STATE_JS).catch(() => '')) || '{"n":0}') as { n: number; busy: boolean; text: string }
    if (s.n > before.n && !s.busy && s.text.trim()) {
      still = s.text === last ? still + 1 : 0
      last = s.text
      if (still >= 1) return s.text.trim()
    }
  }
  if (last.trim()) return last.trim()
  throw new Error(`ChatGPT didn't answer within 5 minutes.`)
}
