// Interface sounds, synthesized with Web Audio so there are no audio files.
// Soft and short, in the spirit of macOS system sounds.
let ctx: AudioContext | null = null
let rest: ReturnType<typeof setTimeout> | undefined

// Opening the Mac's sound output (new AudioContext) blocks the page for ~0.7 s the first time: it froze the notch
// right as it slid up to hide (the sleep chirp). So the context is made ahead of time, while the page is idle, and kept
// suspended between sounds (resuming is asynchronous and costs nothing while silent).
export function warmAudio() {
  const make = () => {
    if (ctx) return
    try {
      ctx = new AudioContext()
      void ctx.suspend()
    } catch {
      ctx = null
    }
  }
  if ('requestIdleCallback' in window) requestIdleCallback(make, { timeout: 4000 })
  else setTimeout(make, 1500)
}

function audio(): AudioContext {
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  // Quiet again after a few seconds: a running context keeps the sound hardware busy.
  clearTimeout(rest)
  rest = setTimeout(() => void ctx?.suspend(), 4000)
  return ctx
}

function tone(freq: number, start: number, dur: number, gain = 0.07, type: OscillatorType = 'sine', glideTo?: number) {
  const a = audio()
  const t = a.currentTime + start
  const osc = a.createOscillator()
  const g = a.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  // A touch of shimmer: a quiet octave above.
  const osc2 = a.createOscillator()
  const g2 = a.createGain()
  osc2.type = 'sine'
  osc2.frequency.setValueAtTime(freq * 2, t)
  g2.gain.setValueAtTime(0, t)
  g2.gain.linearRampToValueAtTime(gain * 0.18, t + 0.01)
  g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.7)
  osc.connect(g).connect(a.destination)
  osc2.connect(g2).connect(a.destination)
  osc.start(t)
  osc2.start(t)
  osc.stop(t + dur + 0.05)
  osc2.stop(t + dur + 0.05)
}

export type Sound = 'listen' | 'done-listening' | 'sent' | 'arrived' | 'error' | 'ring' | 'ask' | 'hello' | 'sleep' | 'check' | 'calling' | 'connected' | 'hangup'
export type SoundStyle = 'chimes' | 'chirps'

/** A little robot chirp: a slide from f0 to f1, with an optional warble (Watson's own voice, no recordings). */
function chirp(f0: number, f1: number, start: number, dur: number, gain = 0.07, type: OscillatorType = 'triangle', vib = 0) {
  const a = audio()
  const t = a.currentTime + start
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.setValueAtTime(f0, t)
  o.frequency.exponentialRampToValueAtTime(f1, t + dur)
  if (vib) {
    const l = a.createOscillator()
    const lg = a.createGain()
    l.frequency.value = vib
    lg.gain.value = f0 * 0.04
    l.connect(lg).connect(o.frequency)
    l.start(t)
    l.stop(t + dur)
  }
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur)
  o.connect(g).connect(a.destination)
  o.start(t)
  o.stop(t + dur + 0.02)
}

/** Watson's chirps (Settings → Sound style → Chirps): short, soft, never a loop. A timer still rings the bell. */
function chirps(sound: Sound) {
  switch (sound) {
    case 'listen': // a blip up: the mic is on
      chirp(520, 980, 0, 0.09, 0.06, 'sine')
      break
    case 'done-listening': // a soft "got it"
      chirp(900, 640, 0, 0.08, 0.05, 'sine')
      break
    case 'sent': // a quick upward whoop as it goes
      chirp(440, 1400, 0, 0.16, 0.05)
      break
    case 'arrived': // a bright little arpeggio: it worked
      chirp(660, 660, 0, 0.08, 0.06)
      chirp(880, 880, 0.09, 0.08, 0.06)
      chirp(1320, 1320, 0.18, 0.16, 0.06)
      break
    case 'error': // a gentle "aww", never a buzz
      chirp(520, 210, 0, 0.4, 0.06, 'triangle', 9)
      break
    case 'ask': // a questioning two-note lift
      chirp(520, 520, 0, 0.1, 0.055)
      chirp(620, 900, 0.12, 0.18, 0.055)
      break
    case 'hello': // two friendly chirps, up then higher
      chirp(700, 1100, 0, 0.1, 0.055)
      chirp(900, 1500, 0.13, 0.14, 0.055)
      break
    case 'sleep': // a slow sigh down
      chirp(500, 160, 0, 0.7, 0.045, 'sine')
      break
    case 'check': // a reminder ticked off: a soft little "pip-pop" up, quieter than "it worked"
      chirp(620, 880, 0, 0.07, 0.04, 'sine')
      chirp(1050, 1180, 0.075, 0.16, 0.035, 'sine')
      break
    case 'ring':
      for (const [i, f] of [1046.5, 1318.5, 1568].entries()) tone(f, i * 0.16, 0.55, 0.09)
      tone(2093, 0.48, 0.7, 0.05)
      break
  }
}

/** A soft rounded note: slow in, slow out (no click, no chirp). */
function soft(freq: number, start: number, dur: number, gain: number) {
  const a = audio()
  const t = a.currentTime + start
  const g = a.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.07)
  g.gain.setValueAtTime(gain, t + dur * 0.45)
  g.gain.linearRampToValueAtTime(0, t + dur)
  g.connect(a.destination)
  for (const f of [freq, freq * 1.25]) {
    const o = a.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(f, t)
    o.connect(g)
    o.start(t)
    o.stop(t + dur + 0.02)
  }
}

export function play(sound: Sound, style: SoundStyle = 'chimes') {
  try {
    // A live call sounds the same in both styles: two quiet low notes while it rings, a lift when it's picked up, a fall at
    // the end.
    if (sound === 'calling') {
      soft(392, 0, 0.42, 0.022)
      soft(392, 0.56, 0.42, 0.022)
      return
    }
    if (sound === 'connected') {
      soft(440, 0, 0.22, 0.02)
      soft(587, 0.13, 0.34, 0.02)
      return
    }
    if (sound === 'hangup') {
      soft(440, 0, 0.2, 0.016)
      soft(330, 0.13, 0.34, 0.016)
      return
    }
    if (style === 'chirps') return chirps(sound)
    switch (sound) {
      case 'listen':
        tone(880, 0, 0.16)
        tone(1318.5, 0.085, 0.22)
        break
      case 'done-listening':
        tone(1174.7, 0, 0.14, 0.05)
        tone(784, 0.07, 0.2, 0.05)
        break
      case 'sent':
        tone(660, 0, 0.22, 0.05, 'sine', 1320)
        break
      case 'arrived':
        tone(784, 0, 0.18, 0.06)
        tone(988, 0.09, 0.18, 0.06)
        tone(1318.5, 0.18, 0.32, 0.06)
        break
      case 'ask':
        tone(988, 0, 0.14, 0.04)
        tone(1174.7, 0.09, 0.2, 0.04)
        break
      case 'ring':
        // A bright three-note bell, like the Clock app's "Radial" but shorter.
        for (const [i, f] of [1046.5, 1318.5, 1568].entries()) tone(f, i * 0.16, 0.55, 0.09)
        tone(2093, 0.48, 0.7, 0.05)
        break
      case 'error':
        tone(330, 0, 0.18, 0.06, 'triangle')
        tone(262, 0.12, 0.26, 0.06, 'triangle')
        break
      case 'check':
        // Two soft notes up, like a fifth: done.
        tone(1046.5, 0, 0.12, 0.035)
        tone(1568, 0.07, 0.3, 0.03)
        break
      // hello and sleep are quiet with chimes
    }
  } catch {
    /* audio unavailable */
  }
}
