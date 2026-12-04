// A YouTube video in Chrome or Safari, controlled by voice: the tab's <video> through the browser's own scripting
// (exact seconds, pause, speed…), else YouTube's keys sent to that browser only (helper `keys.send`). Never brings the
// browser forward, never touches other tabs or sites. Pure rules: src/shared/video.ts.
import type { Helper } from '../helper'
import { osascript } from './os'
import { videoKeys, videoSaid, videoScript, type VideoCommand } from '@shared/video'

const BROWSERS = [
  { name: 'Google Chrome', id: 'com.google.Chrome', chromium: true },
  { name: 'Safari', id: 'com.apple.Safari', chromium: false },
] as const

const YT = `(URL of t contains "youtube.com/watch" or URL of t contains "youtube.com/shorts" or URL of t contains "youtube.com/live" or URL of t contains "youtube.com/embed" or URL of t contains "youtu.be/")`

/** Finds the YouTube tab (the front window's tab first, then any) and runs the script there. "none" = no such tab. */
function appleScript(b: (typeof BROWSERS)[number], js: string): string {
  const q = js.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const tabs = b.chromium ? 'tabs of w' : 'tabs of w'
  const current = b.chromium ? 'active tab of w' : 'current tab of w'
  const run = b.chromium ? `execute found javascript "${q}"` : `do JavaScript "${q}" in found`
  return `if application "${b.name}" is not running then return "none"
tell application "${b.name}"
  set found to missing value
  set inFront to false
  repeat with i from 1 to count of windows
    try
      set w to window i
      set t to ${current}
      if ${YT} then
        set found to t
        if i is 1 then set inFront to true
        exit repeat
      end if
    end try
  end repeat
  if found is missing value then
    repeat with w in windows
      repeat with t in ${tabs}
        if ${YT} then
          set found to t
          exit repeat
        end if
      end repeat
      if found is not missing value then exit repeat
    end repeat
  end if
  if found is missing value then return "none"
  try
    return "ok|" & (${run})
  on error
    if inFront then return "nojs|front"
    return "nojs|back"
  end try
end tell`
}

/** Says what happened, in words for the user ("Skipped ahead 20 seconds, now at 3:24.", "No YouTube video is open."). */
export async function controlVideo(c: VideoCommand, helper: Helper | null): Promise<{ said: string; ok: boolean }> {
  if (process.env.WATSON_FAKE_OS) {
    ;((globalThis as { __watsonVideo?: VideoCommand[] }).__watsonVideo ??= []).push(c)
    return { said: videoSaid(c), ok: true }
  }
  for (const b of BROWSERS) {
    const r = (await osascript(appleScript(b, videoScript(c)), 6000).catch(() => 'none')).trim()
    if (r === 'none') continue
    if (r.startsWith('ok|')) {
      const [state, at, , rate] = r.slice(3).split('|')
      if (state === 'novideo') return { said: 'That YouTube page has no video playing.', ok: false }
      return { said: videoSaid(c, { paused: state === 'paused', at: Number(at) || 0, rate: Number(rate) || 1 }), ok: true }
    }
    // The browser doesn't let Watson run JavaScript on pages: YouTube's own keys, sent to that browser only, and only
    // when the YouTube tab is the one in front (keys go to the tab you see: a Gmail tab would get them). Pause and play
    // are one toggling key whose state can't be read, so they're never guessed.
    const keys = c.kind === 'pause' || c.kind === 'play' ? [] : videoKeys(c)
    const howTo = `turn on "Allow JavaScript from Apple Events" in ${b.name} (${b.chromium ? 'View → Developer' : 'Safari Settings → Advanced → Show features for web developers, then Develop'})`
    if (!keys.length || !helper?.ready) return { said: `I can't do that in ${b.name} yet: ${howTo} and ask again.`, ok: false }
    if (!r.endsWith('|front')) return { said: `The YouTube tab isn't the one in front in ${b.name}. Bring it forward, or ${howTo}.`, ok: false }
    const sent = await helper.request('keys.send', { bundleId: b.id, keys }, 4000).then(() => true, () => false)
    if (!sent) return { said: `${b.name} didn't take the keys.`, ok: false }
    // The keys move 10 s or 5 s a press (at most 10 presses): say what really happened.
    const moved = c.kind === 'seek' ? keys.reduce((n, k) => n + (k.code === 37 || k.code === 38 ? 10 : 5), 0) * Math.sign(c.seconds) : 0
    return { said: videoSaid(c.kind === 'seek' ? { kind: 'seek', seconds: moved } : c), ok: true }
  }
  return { said: 'No YouTube video is open in Chrome or Safari.', ok: false }
}
