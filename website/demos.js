// Little demos for the "moments" cards: a small Mac screen (wallpaper, menu bar, the notch) and a pointer that uses
// Watson the way a person would. Each demo is a short script that loops while its card is on screen and stops when it
// isn't. With Reduce Motion, each shows its last frame and nothing moves.
import { wakeFaces } from './face.js'

const LOGO = (id) => `<img class="mlogo" src="img/logos/${id}.svg" alt="" draggable="false" />`
const FACE = (cls = '') => `<span class="face ${cls}" data-size="16"></span>`
// The app's own AirPods glyph (components/Readouts.tsx BudsGlyph).
export const BUDS = `<svg class="mbuds" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 2.5a2.3 2.3 0 0 1 2.3 2.4c0 1.2-.9 2-1.6 2.3v5.6a.9.9 0 0 1-1.8 0V6.9A2.3 2.3 0 0 1 4.2 2.5z"/><path d="M11.8 2.5a2.3 2.3 0 0 0-2.3 2.4c0 1.2.9 2 1.6 2.3v5.6a.9.9 0 0 0 1.8 0V6.9a2.3 2.3 0 0 0-1.1-4.4z"/></svg>`
const CURSOR = `<svg class="mcur" viewBox="0 0 20 28" aria-hidden="true"><path d="M2 1.5v21.2l5.2-5 3.4 7.8 3.6-1.6-3.3-7.6h7.3z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`
const SPARKLE = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l1.6 4.2 4.4 1.3-4.4 1.3L8 12.5 6.4 8.3 2 7l4.4-1.3z" fill="currentColor"/></svg>`
const MIC = `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" fill="currentColor"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`
const SCREEN = `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="8.5" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 14h5M8 11v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`
const PHONE = `<svg viewBox="2 4 20 16" aria-hidden="true"><path d="M3.5 14.2c4.6-4.3 12.4-4.3 17 0l-1.9 2.6a1.2 1.2 0 0 1-1.6.3l-2.3-1.5a1.2 1.2 0 0 1-.5-1.1l.2-1.6a12 12 0 0 0-4.8 0l.2 1.6a1.2 1.2 0 0 1-.5 1.1L7 17.1a1.2 1.2 0 0 1-1.6-.3z" fill="currentColor"/></svg>`
const DOTS = '<span class="mdots"><i></i><i></i><i></i></span>'
const BARS = (n = 9) => `<span class="mlevel">${'<i></i>'.repeat(n)}</span>`

/** One small desktop: wallpaper, menu bar, a notch (views inside it) and the pointer. */
/** The menu bar's right side, like a MacBook's: battery, Wi-Fi, Control Center. */
const STATUS = `<svg viewBox="0 0 25 12" class="mbat"><rect x="0.5" y="0.5" width="21" height="11" rx="3" fill="none" stroke="currentColor" opacity=".55"/><rect x="2" y="2" width="15" height="8" rx="1.6" fill="currentColor"/><rect x="22.6" y="4" width="1.6" height="4" rx=".8" fill="currentColor" opacity=".55"/></svg><svg viewBox="0 0 16 12" class="mwifi"><path d="M8 11.2 5.6 8.6a3.4 3.4 0 0 1 4.8 0z M3.6 6.6a6.2 6.2 0 0 1 8.8 0l-1.2 1.3a4.5 4.5 0 0 0-6.4 0z M1.4 4.4a9.4 9.4 0 0 1 13.2 0l-1.2 1.2a7.7 7.7 0 0 0-10.8 0z" fill="currentColor"/></svg><svg viewBox="0 0 14 12" class="mcc"><rect x=".7" y=".7" width="12.6" height="4.4" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="10.8" cy="2.9" r="1.4" fill="currentColor"/><rect x=".7" y="6.9" width="12.6" height="4.4" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="3.2" cy="9.1" r="1.4" fill="currentColor"/></svg>`

function stage(views, extra = '') {
  return `<div class="mini-in">
  <div class="mbar"><span class="mapple"></span><b>Finder</b><span>File</span><span>Edit</span><span>View</span><span class="mwide">Go</span><span class="mwide">Window</span><span class="mwide">Help</span><span class="mstat">${STATUS}</span><span class="mclock">Thu 9:41</span></div>
  ${extra}
  <div class="mn" data-v="rest"><div class="mclip">${views}</div></div>
  <div class="mptr">${CURSOR}<span class="mripple"></span></div>
</div>`
}
const view = (name, html) => `<div class="mv" data-for="${name}">${html}</div>`
const rest = view('rest', `<div class="mrow center">${FACE()}</div>`)
const wings = view('wings', `<div class="mrow apart"><span class="mbtn dash"><i></i><i></i><i></i><i></i></span>${FACE()}<span class="mbtn live">${BARS(4)}</span></div>`)

/** Each notch view's size, in em (the stage's font size follows the card). */
const SIZES = {
  rest: [8.6, 1.7],
  wings: [12.5, 2.1],
  doors: [15.4, 2.3],
  panel: [25, 18.6],
  note: [15.5, 2.3],
  ask: [19.5, 9.6],
  done: [16.5, 2.3],
  pick: [17, 5.6],
  call: [21, 3.9],
  listen: [24, 4.2],
  answer: [26.5, 11],
  drop: [24, 6.2],
  compose: [24, 7.4],
  dans: [24, 6.4],
  timer: [11.5, 2.3],
  song: [17.5, 2.3],
  buds: [15, 2.3],
  open: [26, 15.5],
  work: [17.5, 2.3],
  flights: [25, 13.4],
  confirm: [22, 8.4],
  booked: [19, 2.3],
}

const DEMOS = {
  // The pointer reaches the top edge, the notch shows your agents, a click on Claude, a question, the answer.
  ask: {
    html: () =>
      stage(
        rest +
          view('doors', `<div class="mrow center gap">${FACE()}<span class="msep"></span>${LOGO('claude')}${LOGO('chatgpt')}${LOGO('gemini')}${LOGO('perplexity')}</div>`) +
          view(
            'panel',
            `<div class="mpanel">
  <div class="mhead">${LOGO('claude')}<b>Claude</b><span class="mstate"></span></div>
  <div class="mchat">
    <p class="mme">Plan a weekend in Lisbon</p>
    <div class="mans">${DOTS}
      <p><b>Saturday</b> Alfama in the morning, tram 28, sunset at Senhora do Monte.</p>
      <p><b>Sunday</b> Belém and pastéis at 10, LX Factory after lunch.</p>
      <p><b>Book now</b> Ramiro, Sat 8 PM. It fills up.</p>
    </div>
  </div>
  <div class="mbox"><span class="mtype"></span><span class="mcaret"></span><span class="msend">↑</span></div>
</div>`,
          ),
      ),
    async run(d) {
      d.reset()
      d.ptr(0.74, 0.86, 0)
      await d.wait(700)
      await d.ptr(0.5, 0.03, 1100)
      d.notch('doors')
      await d.wait(900)
      await d.aim(d.q('[data-for=doors] .mlogo'), 700)
      await d.click()
      d.notch('panel')
      d.q('.mstate').textContent = ''
      await d.wait(650)
      await d.ptr(0.8, 0.9, 900)
      await d.type(d.q('.mtype'), 'Plan a weekend in Lisbon', 55)
      await d.wait(350)
      d.flash(d.q('.msend'))
      d.q('.mtype').textContent = ''
      d.on('.mme')
      d.q('.mstate').textContent = 'thinking'
      d.on('.mdots')
      await d.wait(1300)
      d.off('.mdots')
      d.q('.mstate').textContent = 'answered'
      for (const p of d.all('.mans p')) {
        p.classList.add('on')
        await d.wait(520)
      }
      await d.wait(3200)
      d.notch('rest')
      await d.wait(1400)
    },
    final(d) {
      d.notch('panel')
      d.on('.mme')
      d.q('.mstate').textContent = 'answered'
      d.all('.mans p').forEach((p) => p.classList.add('on'))
      d.ptr(0.8, 0.9, 0)
    },
  },

  // Claude needs your OK: its own buttons, one click.
  asks: {
    html: () =>
      stage(
        rest +
          view('note', `<div class="mrow center gap"><span class="mamber"></span>${LOGO('claude')}<span class="mtxt"><b>Claude</b> needs you</span></div>`) +
          view(
            'ask',
            `<div class="mcard">
  <div class="mhead">${LOGO('claude')}<b>Claude</b><span class="mbadge">Needs you</span></div>
  <p class="mq">Reserve Ramiro for 2, Saturday at 8 PM?</p>
  <div class="mbtns"><span class="mb quiet">Not now</span><span class="mb go">Reserve</span></div>
</div>`,
          ) +
          view('done', `<div class="mrow center gap"><span class="mcheck">✓</span><span class="mtxt"><b>Reserved</b> · Ramiro, Sat 8 PM</span></div>`),
      ),
    async run(d) {
      d.reset()
      d.ptr(0.72, 0.9, 0)
      await d.wait(900)
      d.notch('note')
      await d.wait(900)
      await d.ptr(0.5, 0.06, 900)
      await d.click()
      d.notch('ask')
      await d.wait(900)
      await d.aim(d.q('.mb.go'), 700)
      await d.wait(250)
      await d.click()
      d.q('.mb.go').classList.add('pressed')
      await d.wait(600)
      d.notch('done')
      await d.ptr(0.76, 0.86, 800)
      await d.wait(2400)
      d.notch('rest')
      await d.wait(1200)
    },
    final(d) {
      d.notch('ask')
      d.ptr(0.72, 0.9, 0)
    },
  },

  // The live button, the picker (the last agent you called is picked, its ring fills, the call starts), then the call bar.
  call: {
    html: () =>
      stage(
        rest +
          wings +
          view(
            'pick',
            `<div class="mpicker"><span class="mwho"><span class="mface-slot">${FACE()}</span><small>Watson</small></span><span class="mwho sel"><span class="mface-slot">${LOGO('chatgpt')}<svg class="mring" viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/></svg></span><small>ChatGPT</small></span><span class="mwho"><span class="mface-slot">${LOGO('claude')}</span><small>Claude</small></span></div>`,
          ) +
          view(
            'call',
            `<div class="mcall"><span class="mcface"><i class="mhalo"></i>${LOGO('chatgpt')}</span><span class="mctext"><b>ChatGPT</b><small class="mtime">Calling…</small></span><span class="myou"><i></i><i></i><i></i><i></i><i></i></span><span class="mcb">${SCREEN}</span><span class="mcb">${MIC}</span><span class="mcb end">${PHONE}</span></div>`,
          ),
      ),
    async run(d) {
      d.reset()
      d.ptr(0.72, 0.9, 0)
      await d.wait(700)
      await d.ptr(0.53, 0.05, 900)
      d.notch('wings')
      await d.wait(450)
      await d.aim(d.q('[data-for=wings] .mbtn.live'), 450)
      await d.click()
      d.notch('pick')
      await d.ptr(0.76, 0.88, 800)
      d.on('.mwho.sel')
      await d.wait(1650)
      d.notch('call')
      const time = d.q('.mtime')
      time.textContent = 'Calling…'
      await d.wait(900)
      d.on('.mcall')
      const t0 = Date.now()
      const tick = setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000)
        time.textContent = `0:${String(s).padStart(2, '0')}`
      }, 250)
      d.later(() => clearInterval(tick))
      await d.wait(5200)
      await d.aim(d.q('.mcb.end'), 800)
      await d.click()
      clearInterval(tick)
      d.off('.mcall')
      d.q('.mcall').classList.add('ended')
      time.textContent = `Call ended · ${time.textContent}`
      await d.ptr(0.76, 0.88, 700)
      await d.wait(1600)
      d.notch('rest')
      d.off('.mwho.sel')
      await d.wait(500)
      d.q('.mcall').classList.remove('ended')
      await d.wait(700)
    },
    final(d) {
      d.notch('call')
      d.on('.mcall')
      d.q('.mtime').textContent = '0:42'
      d.ptr(0.76, 0.88, 0)
    },
  },

  // Live talk: a click, a sentence, and the calendar and Sam are both taken care of.
  talk: {
    html: () =>
      stage(
        rest +
          wings +
          view('listen', `<div class="mrow mpad gap">${FACE('listen')}<span class="mwave"><i></i><i></i><i></i><i></i><i></i></span><span class="mheard"></span></div>`) +
          view(
            'answer',
            `<div class="mpanel">
  <div class="mhead">${FACE()}<b>Watson</b><span class="mstate">done</span></div>
  <p class="msaid">Done. Your review with Sam is tomorrow at 3, and I let him know.</p>
  <div class="mcards">
    <div class="mev"><span class="mcal"><b>FRI</b>14</span><span><b>Design review</b><s>Today 3:00 PM</s> <em>Tomorrow 3:00 PM</em></span></div>
    <div class="mmsg"><span class="mto">To Sam</span><span class="mbub">Moved our review to tomorrow at 3. See you then!</span></div>
  </div>
</div>`,
          ),
      ),
    async run(d) {
      d.reset()
      d.ptr(0.68, 0.92, 0)
      await d.wait(700)
      await d.ptr(0.52, 0.05, 900)
      d.notch('wings')
      await d.wait(450)
      await d.aim(d.q('[data-for=wings] .mbtn.live'), 450)
      await d.click()
      d.notch('listen')
      d.on('.mwave')
      await d.ptr(0.72, 0.88, 800)
      await d.words(d.q('.mheard'), 'Move my 3 PM with Sam to tomorrow, and let him know.', 210)
      await d.wait(700)
      d.off('.mwave')
      d.notch('answer')
      await d.wait(700)
      d.on('.mev')
      await d.wait(900)
      d.on('.mev s')
      await d.wait(700)
      d.on('.mmsg')
      await d.wait(3600)
      d.notch('rest')
      await d.wait(1200)
    },
    final(d) {
      d.notch('answer')
      d.on('.mev')
      d.on('.mev s')
      d.on('.mmsg')
      d.ptr(0.72, 0.88, 0)
    },
  },

  // A file dragged toward the notch: the drop zone opens (Ask about it · Watson · Shelf), lights the half under it, then the
  // typing box holds the file and the answer comes back.
  drop: {
    html: () =>
      stage(
        rest +
          view(
            'drop',
            `<div class="mdropz"><i class="mglow"></i><span class="mhalf ask"><i>${SPARKLE}</i><b>Ask about it</b></span><span class="mdface">${FACE()}</span><span class="mhalf keep"><i>+</i><b>Shelf</b></span></div>`,
          ) +
          view(
            'compose',
            `<div class="mcompose">
  <span class="mchip"><span class="mpdf">PDF</span>Lease.pdf<small>184 KB</small></span>
  <p class="mtext"><span class="mtype"></span><span class="mcaret"></span><span class="mph">Ask me anything…</span></p>
  <div class="mcbar"><span class="mdest">${FACE()}Watson ▾</span><span class="mround">${MIC}</span><span class="mround send">↑</span></div>
</div>`,
          ) +
          view(
            'dans',
            `<div class="mpanel"><div class="mhead">${FACE()}<b>Watson</b><span class="mchip small"><span class="mpdf">PDF</span>Lease.pdf</span></div><p class="mreply"><b>Yes.</b> With 60 days’ notice once you’re past month 6. It’s on page 4.</p></div>`,
          ),
        `<div class="mfile"><span class="mdoc"><span class="mpdf">PDF</span></span><span class="mname">Lease.pdf</span></div>`,
      ),
    async run(d) {
      d.reset()
      const file = d.q('.mfile')
      d.ptr(0.6, 0.92, 0)
      await d.wait(600)
      await d.aim(file.querySelector('.mdoc'), 900)
      d.press(true)
      file.classList.add('held')
      await d.wait(250)
      d.carry(file)
      await d.ptr(0.45, 0.34, 800)
      d.notch('drop')
      await d.ptr(0.44, 0.24, 500)
      d.on('.mdropz')
      await d.ptr(0.43, 0.15, 450)
      d.on('.mhalf.ask')
      d.q('.mhalf.ask b').textContent = 'Let go to ask'
      await d.wait(600)
      d.press(false)
      d.carry(null)
      file.classList.add('gone')
      d.notch('compose')
      await d.wait(500)
      await d.ptr(0.8, 0.9, 800)
      d.on('.mph')
      await d.wait(400)
      d.off('.mph')
      await d.type(d.q('[data-for=compose] .mtype'), 'Can I move out early?', 60)
      d.on('.mround.send')
      await d.wait(350)
      d.flash(d.q('.mround.send'))
      await d.wait(300)
      d.notch('dans')
      await d.wait(900)
      d.on('.mreply')
      await d.wait(3600)
      d.notch('rest')
      await d.wait(500)
      file.classList.remove('gone', 'held')
      file.style.transform = ''
      d.q('.mhalf.ask b').textContent = 'Ask about it'
      await d.wait(900)
    },
    final(d) {
      d.q('.mfile').classList.add('gone')
      d.notch('dans')
      d.on('.mreply')
      d.ptr(0.8, 0.9, 0)
    },
  },

  // The notch at a glance: a timer, a song, AirPods.
  glance: {
    html: () =>
      stage(
        rest +
          view('timer', `<div class="mrow apart mpad"><span class="mtring"></span><span class="mled">24:59</span></div>`) +
          view(
            'song',
            `<div class="mrow apart mpad"><span class="mcover"></span><span class="mtxt"><b>Married Life</b> Michael Giacchino</span><span class="meq"><i></i><i></i><i></i><i></i></span></div>`,
          ) +
          view('buds', `<div class="mrow apart mpad">${BUDS}<span class="mtxt"><b>AirPods Pro</b></span><span class="mbatt"><i></i><i></i><i></i><i class="off"></i></span><span class="mpct">74%</span></div>`),
      ),
    async run(d) {
      d.reset()
      d.hidePtr()
      const show = (v) => d.notch(v)
      let left = 24 * 60 + 59
      const led = d.q('.mled')
      const ring = d.q('.mtring')
      const tick = setInterval(() => {
        left--
        led.textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`
        ring.style.setProperty('--p', `${((left / 1500) * 100).toFixed(1)}%`)
      }, 1000)
      d.later(() => clearInterval(tick))
      await d.wait(500)
      show('timer', 0)
      await d.wait(3600)
      show('song', 1)
      d.on('.meq')
      await d.wait(3600)
      d.off('.meq')
      show('buds', 2)
      await d.wait(3600)
      clearInterval(tick)
      show('rest', -1)
      await d.wait(900)
    },
    final(d) {
      d.hidePtr()
      d.notch('buds')
    },
  },

  // The close-up section: one story by the camera. Grok works in the background, its flights open out of the notch, a
  // click picks one, Watson asks before it books, booked; then AirPods connect and a song comes on. Each step tells the
  // page (`demo-step`) so the list beside it can follow.
  closeup: {
    html: () =>
      stage(
        rest +
          view('work', `<div class="mrow mpad mwork"><span class="mbusy">${LOGO('grok')}</span><span class="mtxt"><b>Grok</b> searching flights</span>${DOTS}</div>`) +
          view(
            'flights',
            `<div class="mcard">
  <div class="mhead">${LOGO('grok')}<b>Grok</b><span class="mbadge mok">Found 3</span></div>
  <p class="mq">Flights to Lisbon on Friday, under $450</p>
  <div class="mfls">
    <div class="mfl best"><span class="mair">TAP</span><span class="mtm">9:40 AM → 9:05 PM</span><b>$389</b></div>
    <div class="mfl"><span class="mair">United</span><span class="mtm">2:15 PM → 6:30 AM</span><b>$412</b></div>
    <div class="mfl"><span class="mair">Delta</span><span class="mtm">6:50 PM → 9:10 AM</span><b>$436</b></div>
  </div>
  <div class="mbtns"><span class="mb quiet">More</span><span class="mb go">Book the 9:40</span></div>
</div>`,
          ) +
          view(
            'confirm',
            `<div class="mcard">
  <div class="mhead">${FACE()}<b>Watson</b><span class="mbadge">Needs your OK</span></div>
  <p class="mq">Book TAP 9:40 AM to Lisbon for <b>$389</b>, with your saved card?</p>
  <div class="mbtns"><span class="mb quiet">Not now</span><span class="mb go">Book it</span></div>
</div>`,
          ) +
          view('booked', `<div class="mrow center gap"><span class="mcheck">✓</span><span class="mtxt"><b>Booked</b> · TAP, Fri 9:40 AM</span></div>`) +
          view('buds', `<div class="mrow apart mpad">${BUDS}<span class="mtxt"><b>AirPods Pro</b></span><span class="mbatt"><i></i><i></i><i></i><i class="off"></i></span><span class="mpct">74%</span></div>`) +
          view('song', `<div class="mrow apart mpad"><span class="mcover"></span><span class="mtxt"><b>Married Life</b> Michael Giacchino</span><span class="meq"><i></i><i></i><i></i><i></i></span></div>`),
      ),
    async run(d) {
      d.reset()
      d.step(0)
      d.ptr(0.78, 0.92, 0)
      await d.wait(1100)
      d.notch('work')
      await d.wait(2600)
      d.step(1)
      d.notch('flights')
      await d.wait(1500)
      await d.aim(d.q('.mfl.best'), 900)
      d.q('.mfl.best').classList.add('on')
      await d.wait(500)
      await d.aim(d.q('[data-for="flights"] .mb.go'), 700)
      await d.click()
      d.q('[data-for="flights"] .mb.go').classList.add('pressed')
      await d.wait(500)
      d.step(2)
      d.notch('confirm')
      await d.wait(1500)
      await d.aim(d.q('[data-for="confirm"] .mb.go'), 800)
      await d.click()
      d.q('[data-for="confirm"] .mb.go').classList.add('pressed')
      await d.wait(450)
      d.notch('booked')
      await d.ptr(0.8, 0.9, 900)
      await d.wait(2200)
      d.step(3)
      d.notch('buds')
      await d.wait(2600)
      d.notch('song')
      d.on('.meq')
      await d.wait(3800)
      d.off('.meq')
      d.notch('rest')
      await d.wait(1400)
    },
    final(d) {
      d.hidePtr()
      d.step(1)
      d.notch('flights')
    },
  },

  // A click on the notch, and the day unfolds out of it.
  today: {
    html: () => stage(rest, `<div class="munfold"><img src="img/cut/today.webp" alt="Today, grown out of the notch" draggable="false" /></div>`),
    async run(d) {
      d.reset()
      d.ptr(0.7, 0.9, 0)
      await d.wait(700)
      await d.ptr(0.5, 0.04, 900)
      await d.click()
      d.on('.munfold')
      await d.ptr(0.86, 0.92, 900)
      await d.wait(3800)
      d.off('.munfold')
      await d.wait(450)
      d.notch('rest')
      await d.wait(1400)
    },
    final(d) {
      d.on('.munfold')
      d.hidePtr()
    },
  },
}

class Stop extends Error {}

function director(root, reduce) {
  const inner = root.firstElementChild
  const notchEl = inner.querySelector('.mn')
  const clipEl = notchEl.firstElementChild
  const ptrEl = inner.querySelector('.mptr')
  let gen = 0
  let visible = false
  let carried = null
  let cleanups = []
  let px = 0
  let py = 0
  // Each view is pinned at its final size, centred under the top edge: the notch only reveals or clips it.
  for (const el of clipEl.children) {
    const [w, h] = SIZES[el.dataset.for] || [0, 0]
    el.style.width = `${w}em`
    el.style.height = `${h}em`
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const d = {
    q: (s) => inner.querySelector(s),
    all: (s) => [...inner.querySelectorAll(s)],
    on: (s) => d.all(s).forEach((e) => e.classList.add('on')),
    off: (s) => d.all(s).forEach((e) => e.classList.remove('on')),
    later: (fn) => cleanups.push(fn),
    async wait(ms) {
      const me = gen
      await sleep(ms)
      while (!visible && me === gen) await sleep(250)
      if (me !== gen) throw new Stop()
    },
    notch(v) {
      notchEl.dataset.v = v
      for (const el of clipEl.children) el.classList.toggle('cur', el.dataset.for === v)
      const [w, h] = SIZES[v] || [0, 0]
      notchEl.style.setProperty('--w', `${w}em`)
      notchEl.style.setProperty('--h', `${h}em`)
    },
    ptr(fx, fy, ms) {
      const W = inner.clientWidth
      const H = inner.clientHeight
      px = fx * W
      py = fy * H
      ptrEl.classList.remove('gone')
      ptrEl.style.transitionDuration = `${ms}ms`
      ptrEl.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`
      if (carried) {
        carried.style.transitionDuration = `${ms}ms`
        carried.style.transform = `translate(${(px - carried._ox).toFixed(1)}px, ${(py - carried._oy).toFixed(1)}px) rotate(-6deg) scale(.92)`
      }
      return ms ? d.wait(ms) : Promise.resolve()
    },
    aim(el, ms) {
      const r = el.getBoundingClientRect()
      const b = inner.getBoundingClientRect()
      return d.ptr((r.left + r.width * 0.55 - b.left) / b.width, (r.top + r.height * 0.6 - b.top) / b.height, ms)
    },
    press(down) {
      ptrEl.classList.toggle('down', down)
    },
    async click() {
      ptrEl.classList.add('down')
      ptrEl.classList.remove('clicked')
      void ptrEl.offsetWidth
      ptrEl.classList.add('clicked')
      await d.wait(140)
      ptrEl.classList.remove('down')
      await d.wait(120)
    },
    carry(el) {
      if (el) {
        const r = el.getBoundingClientRect()
        const b = inner.getBoundingClientRect()
        el._ox = r.left - b.left + r.width / 2
        el._oy = r.top - b.top + r.height / 2
        el.style.transitionDuration = '0ms'
        el.style.transform = `translate(${(px - el._ox).toFixed(1)}px, ${(py - el._oy).toFixed(1)}px) rotate(-6deg) scale(.92)`
      }
      carried = el
    },
    hidePtr: () => ptrEl.classList.add('gone'),
    step: (i) => root.dispatchEvent(new CustomEvent('demo-step', { detail: i, bubbles: true })),
    flash(el) {
      el.classList.remove('flash')
      void el.offsetWidth
      el.classList.add('flash')
    },
    async type(el, text, ms) {
      el.closest('.mbox')?.classList.add('typing')
      for (let i = 1; i <= text.length; i++) {
        el.textContent = text.slice(0, i)
        await d.wait(ms * (text[i - 1] === ' ' ? 1.6 : 0.7 + Math.random() * 0.6))
      }
      el.closest('.mbox')?.classList.remove('typing')
    },
    async words(el, text, ms) {
      el.innerHTML = ''
      for (const w of text.split(' ')) {
        const s = document.createElement('span')
        s.textContent = `${w} `
        el.append(s)
        await d.wait(ms * (0.75 + Math.random() * 0.5))
      }
    },
    reset() {
      cleanups.forEach((f) => f())
      cleanups = []
      carried = null
      inner.querySelectorAll('.on, .pressed, .held, .gone, .flash').forEach((e) => {
        if (e !== ptrEl) e.classList.remove('on', 'pressed', 'held', 'gone', 'flash')
      })
      inner.querySelectorAll('.mfile').forEach((f) => (f.style.transform = ''))
      inner.querySelectorAll('.mtype, .mheard').forEach((e) => (e.textContent = ''))
      d.notch('rest')
    },
  }
  return {
    d,
    show(v) {
      visible = v
    },
    async loop(demo) {
      if (reduce) {
        d.reset()
        demo.final(d)
        return
      }
      for (;;) {
        const me = ++gen
        try {
          while (!visible) await sleep(250)
          await demo.run(d)
        } catch (e) {
          if (!(e instanceof Stop)) throw e
          if (me !== gen) return
        }
      }
    },
    stop() {
      gen++
      cleanups.forEach((f) => f())
    },
  }
}

/** Fill every `[data-demo]` with its little Mac and start it when it scrolls into view. */
export function startDemos({ reduce = false } = {}) {
  const els = [...document.querySelectorAll('[data-demo]')].filter((el) => DEMOS[el.dataset.demo])
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => ((e.target._seen = e.isIntersecting), e.target._dir?.show(e.isIntersecting && !document.hidden))),
    { threshold: 0.35 },
  )
  for (const el of els) {
    const demo = DEMOS[el.dataset.demo]
    el.classList.add('mini')
    el.innerHTML = demo.html()
    wakeFaces(el, { reduce })
    const dir = director(el, reduce)
    el._dir = dir
    io.observe(el)
    // Wait for layout before the first pointer move (it measures the stage).
    requestAnimationFrame(() => dir.loop(demo))
  }
  document.addEventListener('visibilitychange', () => {
    els.forEach((el) => el._dir.show(!!el._seen && !document.hidden))
  })
}

/**
 * The cards around the laptop each play a small moment on their own beat (Claude asks and gets an Allow, a reminder comes
 * in and one is ticked off, ChatGPT answers, the Mac's memory gauge eases down). Only while the laptop is on screen;
 * Reduce Motion shows each finished.
 */
export function startHero({ reduce = false } = {}) {
  const scene = document.getElementById('scene3d')
  if (!scene) return
  const q = (s) => scene.querySelector(s)
  const ask = q('.hc-ask')
  const rem = q('.hc-rem')
  const chat = q('.hc-chat')
  const tune = q('.hc-tune')
  if (!ask || !rem || !chat || !tune) return
  const rows = rem.querySelectorAll('li')
  const pct = tune.querySelector('.hc-pct')
  const gauge = (v) => {
    tune.style.setProperty('--g', String(v))
    pct.textContent = `${Math.round(v * 100)}%`
  }
  if (reduce) {
    ask.classList.add('done')
    ask.querySelector('.hc-badge').textContent = 'Done'
    rows[0].classList.add('ticked')
    rows[2].classList.add('in')
    chat.classList.add('asked', 'answered')
    tune.classList.add('fixed')
    tune.querySelectorAll('li').forEach((l) => l.classList.add('in'))
    gauge(0.48)
    return
  }
  let visible = false
  new IntersectionObserver((e) => (visible = e[0].isIntersecting), { threshold: 0.2 }).observe(scene)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const wait = async (ms) => {
    await sleep(ms)
    while (!visible || document.hidden) await sleep(300)
  }
  const loop = async (start, fn) => {
    await sleep(start)
    for (;;) await fn()
  }
  const badge = ask.querySelector('.hc-badge')
  loop(1400, async () => {
    ask.classList.remove('press', 'done')
    badge.textContent = 'Needs you'
    await wait(2600)
    ask.classList.add('press')
    await wait(260)
    ask.classList.remove('press')
    ask.classList.add('done')
    badge.textContent = 'Done'
    await wait(3600)
  })
  loop(2200, async () => {
    rows.forEach((r) => r.classList.remove('ticked', 'in'))
    await wait(1800)
    rows[2].classList.add('in')
    await wait(1800)
    rows[0].classList.add('ticked')
    await wait(3400)
  })
  loop(800, async () => {
    chat.classList.remove('thinking', 'answered')
    await wait(500)
    chat.classList.add('thinking')
    await wait(1300)
    chat.classList.remove('thinking')
    chat.classList.add('answered')
    await wait(4200)
  })
  const items = tune.querySelectorAll('li')
  loop(3000, async () => {
    tune.classList.remove('fixed')
    items.forEach((l) => l.classList.remove('in'))
    tune.querySelector('.hc-state').textContent = 'Memory is tight'
    gauge(0.86)
    await wait(2000)
    items[0].classList.add('in')
    await wait(700)
    items[1].classList.add('in')
    // The number counts down with the ring.
    for (let v = 86; v >= 48; v -= 2) {
      pct.textContent = `${v}%`
      if (v === 86) tune.style.setProperty('--g', '0.48')
      await wait(40)
    }
    gauge(0.48)
    tune.classList.add('fixed')
    tune.querySelector('.hc-state').textContent = 'Running smoothly'
    await wait(4200)
  })
}
