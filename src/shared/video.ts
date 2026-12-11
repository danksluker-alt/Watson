// Voice control of a YouTube video playing in the browser ("skip 20 seconds", "go back 10 seconds", "pause the video",
// "next video", "play it at 1.5 speed"): what was asked, with no model call (pure, tested). The browser part is
// src/main/tools/video.ts: the video element directly (JavaScript through AppleScript), else YouTube's own keys.

export type VideoCommand =
  | { kind: 'seek'; seconds: number }
  | { kind: 'pause' }
  | { kind: 'play' }
  | { kind: 'restart' }
  | { kind: 'speed'; rate?: number; step?: number }
  | { kind: 'mute'; on: boolean }
  | { kind: 'next' }
  | { kind: 'fullscreen' }

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90, half: 0.5 }
const amount = (n: string) => (/^\d+(\.\d+)?$/.test(n) ? Number(n) : (NUM[n] ?? NaN))

const clean = (t: string) =>
  t
    .toLowerCase()
    .replace(/[,!?]+|\.(?!\d)/g, ' ')
    .replace(/^(?:hey |ok |okay )?watson\s+/, '')
    .replace(/^(?:(?:can|could|would|will) you |please |just |go ahead and )+/, '')
    .replace(/\s+(?:please|for me|now|thanks|thank you)$/, '')
    .replace(/\s+/g, ' ')
    .trim()

const VIDEO = /\b(video|youtube|clip)\b/

export function matchVideo(text: string): VideoCommand | null {
  const t = clean(text)
  // Seeking: "skip/jump/go forward 20 seconds", "fast forward a minute", "go back 10 seconds", "rewind 30".
  const fwd = /^(?:skip|jump|go|move|fast forward|forward|advance)(?: (?:ahead|forward|forwards))?(?: by)? ([\w.]+(?: (?:and a half|five))?) ?(seconds?|secs?|minutes?|mins?)?(?: (?:ahead|forward))?(?: (?:in|on) (?:the )?(?:video|youtube))?$/.exec(t)
  const back = /^(?:go back|rewind|back up|jump back|skip back|move back|return|go backwards?|back)(?: by)? ([\w.]+) ?(seconds?|secs?|minutes?|mins?)?(?: back)?(?: (?:in|on) (?:the )?(?:video|youtube))?$/.exec(t)
  const m = fwd ?? back
  if (m) {
    let n = amount(m[1])
    if (!Number.isFinite(n) || n <= 0) return null
    // A bare number is seconds ("rewind 30"); a minute is 60 s.
    if (m[2] && /^min/.test(m[2])) n *= 60
    else if (!m[2] && n < 3) return null // "skip one" is about a song, not a video
    return { kind: 'seek', seconds: Math.round(n) * (back && !fwd ? -1 : 1) }
  }
  if (/^(?:skip|go|jump) (?:ahead|forward) a (?:little|bit)(?: in the video)?$|^skip ahead$/.test(t)) return { kind: 'seek', seconds: 10 }
  if (/^(?:go back|rewind|back up|jump back) a (?:little|bit)(?: in the video)?$|^(?:rewind|go back)(?: the video)?$/.test(t)) return { kind: 'seek', seconds: -10 }
  if (!VIDEO.test(t)) return null
  if (/^(?:pause|stop)(?: the| this)? (?:video|youtube|clip)$/.test(t)) return { kind: 'pause' }
  if (/^(?:play|resume|continue|unpause|keep playing)(?: the| this)? (?:video|youtube|clip)$/.test(t)) return { kind: 'play' }
  if (/^(?:restart|replay)(?: the| this)? (?:video|clip)$|^(?:start|play)(?: the| this)? (?:video|clip) (?:over|again|from the (?:beginning|start))$/.test(t)) return { kind: 'restart' }
  if (/^(?:next|skip)(?: to the next)? (?:video|clip)$|^skip (?:this|the) (?:video|clip)$|^(?:play )?the next video$/.test(t)) return { kind: 'next' }
  if (/^(?:unmute)(?: the| this)? (?:video|youtube)$/.test(t)) return { kind: 'mute', on: false }
  if (/^(?:mute)(?: the| this)? (?:video|youtube)$/.test(t)) return { kind: 'mute', on: true }
  // Commands only: "how do I make a youtube video full screen?" is a question for the model.
  if (/^(?:(?:make|put|turn)(?: the| this)? (?:video|youtube|clip) )?(?:go |enter |exit |leave )?full ?screen(?: (?:the|this) (?:video|youtube|clip)| mode)?$|^(?:make|put)(?: the| this)? (?:video|youtube|clip) (?:in |to )?full ?screen$/.test(t)) return { kind: 'fullscreen' }
  if (/^speed up(?: the| this)? (?:video|clip)$|^(?:make )?(?:the )?video faster$/.test(t)) return { kind: 'speed', step: 0.25 }
  if (/^slow down(?: the| this)? (?:video|clip)$|^(?:make )?(?:the )?video slower$/.test(t)) return { kind: 'speed', step: -0.25 }
  if (/^(?:(?:go )?back to |set (?:it |the video )?(?:back )?to |play (?:it |the video )?at )?normal speed(?: (?:for )?(?:the|this) (?:video|youtube|clip))?$|^(?:the )?(?:video|youtube) (?:at|to) normal speed$/.test(t)) return { kind: 'speed', rate: 1 }
  const rate = /\b(?:at |to )?([\d.]+) ?(?:x|times)?(?: speed)?\b/.exec(t.replace(/\b(?:video|youtube|play|the|set|speed)\b/g, ' ').trim())
  if (/\bspeed\b|\bx\b/.test(t) && rate) {
    const r = Number(rate[1])
    if (r >= 0.25 && r <= 3) return { kind: 'speed', rate: r }
  }
  return null
}

/** The JavaScript that does it on the page's video (one expression, single quotes only, so AppleScript can carry it). */
export function videoScript(c: VideoCommand): string {
  const op =
    c.kind === 'seek'
      ? `v.currentTime=Math.max(0,Math.min((v.duration||1e9)-1,v.currentTime+(${c.seconds})))`
      : c.kind === 'pause'
        ? 'v.pause()'
        : c.kind === 'play'
          ? 'v.play()'
          : c.kind === 'restart'
            ? 'v.currentTime=0;v.play()'
            : c.kind === 'speed'
              ? `v.playbackRate=Math.max(0.25,Math.min(3,${c.rate ?? `v.playbackRate+(${c.step ?? 0})`}))`
              : c.kind === 'mute'
                ? `v.muted=${c.on}`
                : c.kind === 'next'
                  ? `(document.querySelector('.ytp-next-button')||{click(){}}).click()`
                  : `(document.querySelector('.ytp-fullscreen-button')||{click(){}}).click()`
  return `(function(){var v=document.querySelector('video');if(!v)return 'novideo';${op};return [v.paused?'paused':'playing',Math.round(v.currentTime),Math.round(v.duration||0),v.playbackRate].join('|')})()`
}

/** YouTube's own keys for it (when the browser won't run JavaScript from Watson): J/L = 10 s, arrows = 5 s, K pause. */
export function videoKeys(c: VideoCommand): { code: number; shift?: boolean }[] {
  const J = 38, K = 40, L = 37, LEFT = 123, RIGHT = 124, F = 3, M = 46, N = 45, PERIOD = 47, COMMA = 43
  if (c.kind === 'seek') {
    const n = Math.abs(c.seconds)
    const tens = Math.min(10, Math.floor(n / 10))
    const fives = n % 10 >= 5 ? 1 : 0
    const back = c.seconds < 0
    return [...Array(tens).fill({ code: back ? J : L }), ...Array(fives).fill({ code: back ? LEFT : RIGHT })]
  }
  if (c.kind === 'pause' || c.kind === 'play') return [{ code: K }]
  if (c.kind === 'restart') return [] // no key for it in the helper's short list: needs the page's video
  if (c.kind === 'mute') return [{ code: M }]
  if (c.kind === 'next') return [{ code: N, shift: true }]
  if (c.kind === 'fullscreen') return [{ code: F }]
  if (c.kind === 'speed') return [{ code: (c.step ?? (c.rate ?? 1) - 1) >= 0 ? PERIOD : COMMA, shift: true }]
  return []
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** What Watson says after it worked ("Skipped ahead 20 seconds, now at 3:24."). */
export function videoSaid(c: VideoCommand, state?: { paused: boolean; at: number; rate: number }): string {
  const at = state ? `, now at ${clock(state.at)}` : ''
  if (c.kind === 'seek') {
    const n = Math.abs(c.seconds)
    const amt = n >= 60 && n % 60 === 0 ? `${n / 60} minute${n === 60 ? '' : 's'}` : `${n} seconds`
    return `${c.seconds > 0 ? 'Skipped ahead' : 'Went back'} ${amt}${at}.`
  }
  if (c.kind === 'pause') return 'Paused.'
  if (c.kind === 'play') return 'Playing.'
  if (c.kind === 'restart') return 'From the start.'
  if (c.kind === 'mute') return c.on ? 'Muted the video.' : 'Sound back on.'
  if (c.kind === 'next') return 'Next video.'
  if (c.kind === 'fullscreen') return 'Full screen.'
  return state ? `Playing at ${state.rate}×.` : 'Done.'
}
