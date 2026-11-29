// Checks that the natural voice (Kokoro) loads and speaks, in dev or in the packaged app.
//
//   ELECTRON_RUN_AS_NODE=1 <Electron or Watson.app/Contents/MacOS/Watson> scripts/tts-smoke.mjs \
//     <path to ttsWorker.js> <model dir> [--play <watson-helper>]
//
// The model dir must hold model_quantized.onnx, tokenizer.json and voices/am_michael.bin
// (Watson downloads them to ~/Library/Application Support/Watson/models/kokoro). With --play,
// the sentence is also spoken out loud through the helper's speak.audio, and the time to the
// first sound is printed. Logs timings only.
import { fork, spawn } from 'node:child_process'
import readline from 'node:readline'

const [workerPath, dir] = process.argv.slice(2)
const playAt = process.argv.indexOf('--play')
const helperPath = playAt > 0 ? process.argv[playAt + 1] : null
if (!workerPath || !dir) {
  console.error('usage: tts-smoke.mjs <ttsWorker.js> <model dir> [--play <watson-helper>]')
  process.exit(2)
}

const t0 = performance.now()
const ms = () => Math.round(performance.now() - t0)
const worker = fork(workerPath, [], { serialization: 'advanced', stdio: 'inherit' })
const next = (type) => new Promise((resolve, reject) => {
  const on = (m) => {
    if (m.type === type || m.type === 'error') {
      worker.off('message', on)
      m.type === 'error' ? reject(new Error(m.message)) : resolve(m)
    }
  }
  worker.on('message', on)
})

let helper = null
let started = null
if (helperPath) {
  helper = spawn(helperPath, [], { stdio: ['pipe', 'pipe', 'inherit'] })
  const rl = readline.createInterface({ input: helper.stdout })
  started = new Promise((resolve) => rl.on('line', (line) => {
    try {
      const ev = JSON.parse(line)
      if (ev.ev === 'speak.start') resolve(ms())
      if (ev.ev === 'speak.idle') helper.emit('idle')
    } catch {}
  }))
}

worker.send({ type: 'load', dir })
const ready = await next('ready')
console.log(`model loaded in ${ready.ms} ms`)
const text = "Hi, I'm Watson."
for (let round = 1; round <= 2; round++) {
  const asked = ms()
  if (helper && round === 2) helper.stdin.write(JSON.stringify({ cmd: 'speak.audio', speakId: 'smoke', text }) + '\n')
  worker.send({ type: 'gen', id: round, text, voice: 'am_michael', speed: 1 })
  const audio = await next('audio')
  const seconds = audio.pcm.length / 2 / audio.sampleRate
  console.log(`round ${round}: ${audio.ms} ms to make ${seconds.toFixed(2)} s of audio (${(audio.ms / 1000 / seconds).toFixed(2)}× real time)`)
  if (helper && round === 2) {
    helper.stdin.write(JSON.stringify({ cmd: 'speak.audio.data', speakId: 'smoke', pcm: Buffer.from(audio.pcm).toString('base64'), sampleRate: audio.sampleRate }) + '\n')
    const first = await started
    console.log(`first audio ${first - asked} ms after the sentence was asked for`)
    await new Promise((r) => helper.once('idle', r))
  }
}
worker.kill()
helper?.kill()
console.log('ok')
