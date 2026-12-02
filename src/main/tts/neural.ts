// Watson's natural voice: Kokoro-82M (quantized ONNX, about 90 MB) running on this Mac.
// The model is downloaded once into userData/models/kokoro (never bundled), runs in a utility
// process, and its audio is played by the helper (speak.audio) on the same voice engine as the
// Apple voice. Until it's ready, or on any error, Watson uses the Apple voice.
//
// Test seam: WATSON_TTS=apple turns it off, WATSON_TTS=fake uses a silent generator (no model,
// no download), WATSON_TTS=kokoro forces the real one. Test runs (WATSON_FAKE_OS) default to
// "apple", so they never download anything.
import { app, net, utilityProcess, type UtilityProcess } from 'electron'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { NeuralStatus } from '@shared/types'
import { characterVoice } from '@shared/voiceCharacters'
import { getSettings } from '../settings'
import { chunkForTts } from './kokoroText'
import type { WorkerIn, WorkerOut } from './worker'

/** Pinned to one revision of onnx-community/Kokoro-82M-v1.0-ONNX, checked by size and SHA-256. */
const REPO = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231'
type RemoteFile = { remote: string; local: string; size: number; sha256: string }
const MODEL: RemoteFile = { remote: 'onnx/model_quantized.onnx', local: 'model_quantized.onnx', size: 92_361_116, sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' }
const TOKENIZER: RemoteFile = { remote: 'tokenizer.json', local: 'tokenizer.json', size: 3497, sha256: '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34' }
const VOICE_SHA: Record<string, string> = {
  af_heart: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
  af_bella: 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b',
  af_nicole: 'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a',
  af_aoede: '4a004c33430762e2461eedb2013fad808ef4ab3121f5300f554476caf58d8361',
  af_kore: '9be5221b6a941c04b561959b8ff0b06e809444dcc4ab7e75a7b23606f691819e',
  af_sarah: '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a',
  am_michael: '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
  am_fenrir: 'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43',
  am_puck: 'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0',
  bf_emma: '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73',
  bf_isabella: '3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f',
  bm_george: 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc',
  bm_fable: 'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1',
}
const voiceFile = (id: string): RemoteFile => ({ remote: `voices/${id}.bin`, local: path.join('voices', `${id}.bin`), size: 522_240, sha256: VOICE_SHA[id] ?? '' })

export type TtsMode = 'kokoro' | 'fake' | 'off'
export function ttsMode(env = process.env): TtsMode {
  const v = (env.WATSON_TTS ?? '').toLowerCase()
  if (v === 'fake') return 'fake'
  if (v === 'kokoro') return 'kokoro'
  if (v === 'apple' || v === 'off') return 'off'
  return env.WATSON_FAKE_OS ? 'off' : 'kokoro'
}

// Under the helper's own 15 s wait, so the app decides first (a piece is at most ~220 characters).
const genTimeoutMs = (text: string) => 8000 + text.length * 20
const LOAD_TIMEOUT_MS = 30_000
const IDLE_UNLOAD_MS = 10 * 60_000

type Job = { resolve: (pcm: Buffer) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

export class NeuralVoice {
  readonly mode = ttsMode()
  readonly dir = path.join(app.getPath('userData'), 'models', 'kokoro')
  status: NeuralStatus = { state: this.mode === 'off' ? 'off' : this.mode === 'fake' ? 'ready' : 'missing' }
  onStatus: (s: NeuralStatus) => void = () => {}
  private downloading: Promise<void> | null = null
  private voiceDownloads = new Map<string, Promise<void>>()
  private worker: UtilityProcess | null = null
  private loaded: Promise<void> | null = null
  private jobs = new Map<number, Job>()
  private seq = 0
  private idleTimer: NodeJS.Timeout | null = null
  private failures = 0

  constructor() {
    if (this.mode === 'kokoro' && this.has(MODEL) && this.has(TOKENIZER)) this.status = { state: 'ready' }
  }

  private set(s: NeuralStatus) {
    this.status = s
    this.onStatus(s)
  }

  private has(f: RemoteFile): boolean {
    try {
      return fs.statSync(path.join(this.dir, f.local)).size === f.size
    } catch {
      return false
    }
  }

  get ready(): boolean {
    return this.status.state === 'ready'
  }

  /** The voice's own file is here (each is about half a megabyte, fetched when first chosen). */
  hasVoice(id: string): boolean {
    return this.mode === 'fake' || (this.mode === 'kokoro' && Boolean(VOICE_SHA[id]) && this.has(voiceFile(id)))
  }

  /** Downloads the model (once) and the given voice. Safe to call again while it runs. */
  download(voice: string): Promise<void> {
    if (this.mode !== 'kokoro') return Promise.resolve()
    if (this.ready) return this.ensureVoice(voice)
    if (this.downloading) return this.downloading
    const files = [MODEL, TOKENIZER, ...(VOICE_SHA[voice] ? [voiceFile(voice)] : [])].filter((f) => !this.has(f))
    const total = files.reduce((n, f) => n + f.size, 0)
    let done = 0
    let shown = -1
    const progress = (bytes: number) => {
      done += bytes
      const pct = Math.min(99, Math.floor((done / total) * 100))
      if (pct !== shown) {
        shown = pct
        this.set({ state: 'downloading', progress: pct })
      }
    }
    console.log('[watson] downloading the natural voice')
    this.set({ state: 'downloading', progress: 0 })
    this.downloading = (async () => {
      try {
        for (const f of files) await fetchFile(f, path.join(this.dir, f.local), progress)
        this.failures = 0
        console.log('[watson] natural voice ready')
        this.set({ state: 'ready' })
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        console.error(`[watson] natural voice download failed: ${message}`)
        this.set({ state: 'error', error: `Couldn’t download the natural voice (${message}).` })
        throw e
      } finally {
        this.downloading = null
      }
    })()
    return this.downloading
  }

  ensureVoice(id: string): Promise<void> {
    if (this.mode !== 'kokoro' || this.hasVoice(id)) return Promise.resolve()
    if (!VOICE_SHA[id]) return Promise.reject(new Error('unknown voice'))
    let p = this.voiceDownloads.get(id)
    if (!p) {
      p = fetchFile(voiceFile(id), path.join(this.dir, voiceFile(id).local), () => {})
        .catch((e) => {
          console.error(`[watson] natural voice ${id} download failed: ${e instanceof Error ? e.message : e}`)
          throw e
        })
        .finally(() => this.voiceDownloads.delete(id))
      this.voiceDownloads.set(id, p)
    }
    return p
  }

  /** 16-bit PCM at 24 kHz for one short piece of text. */
  async generate(text: string, voice: string, speed: number): Promise<Buffer> {
    if (this.mode === 'fake') {
      await new Promise((r) => setTimeout(r, 40))
      return Buffer.alloc(2400 * 2) // 0.1 s of silence
    }
    await this.load()
    this.keepAlive()
    const id = ++this.seq
    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.jobs.delete(id)
        reject(new Error('timed out'))
        // A stuck model is restarted next time rather than waited on.
        this.unload()
      }, genTimeoutMs(text))
      this.jobs.set(id, { resolve, reject, timer })
      this.post({ type: 'gen', id, text, voice, speed })
    })
  }

  /** Loads the model ahead of time (when you start talking), so the first answer starts sooner. */
  warm() {
    if (this.mode !== 'kokoro' || !this.ready) return
    this.load().catch(() => {})
    this.keepAlive()
  }

  /** Counts a failed sentence; after three in a row the natural voice is switched off until a retry. */
  failed(message: string) {
    console.error(`[watson] natural voice failed: ${message}`)
    if (++this.failures >= 3 && this.mode === 'kokoro') {
      this.unload()
      this.set({ state: 'error', error: `The natural voice stopped working (${message}).` })
    }
  }

  succeeded() {
    this.failures = 0
  }

  /** Retry after an error: re-check the files and download what's missing. */
  retry(voice: string): Promise<void> {
    if (this.mode !== 'kokoro') return Promise.resolve()
    this.failures = 0
    if (this.has(MODEL) && this.has(TOKENIZER)) {
      this.set({ state: 'ready' })
      return this.ensureVoice(voice)
    }
    this.set({ state: 'missing' })
    return this.download(voice)
  }

  private post(msg: WorkerIn) {
    this.worker?.postMessage(msg)
  }

  private load(): Promise<void> {
    if (this.loaded) return this.loaded
    this.loaded = new Promise<void>((resolve, reject) => {
      const w = utilityProcess.fork(path.join(__dirname, 'ttsWorker.js'), [], { serviceName: 'Watson Voice', stdio: 'ignore' })
      this.worker = w
      const timer = setTimeout(() => {
        reject(new Error('the voice model took too long to load'))
        this.unload()
      }, LOAD_TIMEOUT_MS)
      w.on('message', (msg: WorkerOut) => {
        if (msg.type === 'ready') {
          clearTimeout(timer)
          console.log(`[watson] natural voice loaded in ${msg.ms} ms`)
          resolve()
        } else if (msg.type === 'audio') {
          const job = this.jobs.get(msg.id)
          if (!job) return
          this.jobs.delete(msg.id)
          clearTimeout(job.timer)
          job.resolve(Buffer.from(msg.pcm))
        } else if (msg.type === 'error') {
          if (msg.id === undefined) {
            clearTimeout(timer)
            reject(new Error(msg.message))
            this.unload()
            return
          }
          const job = this.jobs.get(msg.id)
          if (!job) return
          this.jobs.delete(msg.id)
          clearTimeout(job.timer)
          job.reject(new Error(msg.message))
        }
      })
      w.on('exit', (code) => {
        clearTimeout(timer)
        if (this.worker !== w) return
        if (code) console.error(`[watson] natural voice process exited (${code})`)
        reject(new Error('the voice process stopped'))
        this.dropWorker(new Error('the voice process stopped'))
      })
      w.postMessage({ type: 'load', dir: this.dir } satisfies WorkerIn)
    })
    // A failed load is retried on the next sentence (failed() switches it off after three).
    this.loaded.catch(() => {})
    return this.loaded
  }

  private dropWorker(err: Error) {
    this.worker = null
    this.loaded = null
    for (const job of this.jobs.values()) {
      clearTimeout(job.timer)
      job.reject(err)
    }
    this.jobs.clear()
  }

  /** The model takes ~300 MB of memory: let it go after a while without speech. */
  private keepAlive() {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => this.unload(), IDLE_UNLOAD_MS)
  }

  unload() {
    const w = this.worker
    this.dropWorker(new Error('stopped'))
    w?.kill()
  }
}

let instance: NeuralVoice | null = null
/** The one natural voice of the app (created on first use, after the profile folder is set). */
export function neuralVoice(): NeuralVoice {
  return (instance ??= new NeuralVoice())
}

/**
 * Gets Watson's natural voice ready: downloads the model once (about 90 MB) and the voice for the
 * current settings, or does nothing if it's there. Also retries after a failed download. Resolves
 * when it's ready; progress is in `neuralVoice().status` (and UIState.naturalVoice). For the
 * first-run chat and Settings; the Apple voice speaks until it's ready.
 */
export function ensureNeuralVoice(): Promise<void> {
  const s = getSettings()
  const voice = neuralVoice()
  const id = characterVoice(s.voiceCharacter, s.voiceGender, s.neuralVoice, s.speechLocale)
  return voice.status.state === 'error' ? voice.retry(id) : voice.download(id)
}

async function fetchFile(f: RemoteFile, dest: string, onBytes: (n: number) => void) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const tmp = `${dest}.part`
  const ac = new AbortController()
  let stall: NodeJS.Timeout = setTimeout(() => ac.abort(), 30_000)
  const alive = () => {
    clearTimeout(stall)
    stall = setTimeout(() => ac.abort(), 30_000)
  }
  try {
    const res = await net.fetch(`${REPO}/${f.remote}`, { signal: ac.signal })
    if (!res.ok || !res.body) throw new Error(res.status ? `HTTP ${res.status}` : 'no answer')
    const hash = createHash('sha256')
    const out = fs.createWriteStream(tmp)
    let size = 0
    try {
      const reader = res.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        alive()
        hash.update(value)
        size += value.length
        onBytes(value.length)
        if (!out.write(value)) await new Promise((r) => out.once('drain', r))
      }
    } finally {
      await new Promise<void>((resolve) => out.end(() => resolve()))
    }
    if (size !== f.size || hash.digest('hex') !== f.sha256) throw new Error('the download was incomplete or damaged')
    fs.renameSync(tmp, dest)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    if (ac.signal.aborted) throw new Error('the download stalled')
    throw new Error(/fetch|net::|ENOTFOUND|ECONN/i.test(String(e)) ? 'no internet connection' : e instanceof Error ? e.message : String(e))
  } finally {
    clearTimeout(stall)
  }
}

/**
 * Speaks sentences with the natural voice: each piece is reserved in the helper's queue right
 * away (speak.audio, so the order and "speaking" state stay right), then filled with audio as
 * soon as it's made (speak.audio.data). One piece is made at a time, while the one before plays.
 * Any failure says that piece with the Apple voice instead.
 */
export class NeuralSpeech {
  private queue: { speakId: string; text: string; voice: string; speed: number }[] = []
  private busy = false
  private gen = 0

  constructor(
    private voice: NeuralVoice,
    private send: (cmd: string, args: Record<string, unknown>) => void,
  ) {}

  speak(speakId: string, text: string, voice: string, speed: number) {
    const pieces = chunkForTts(text)
    pieces.forEach((piece, i) => {
      const id = pieces.length > 1 ? `${speakId}.${i}` : speakId
      this.send('speak.audio', { speakId: id, text: piece })
      this.queue.push({ speakId: id, text: piece, voice, speed })
    })
    void this.pump()
  }

  /** Speech was stopped: drop what's waiting (audio still being made is thrown away). */
  cancel() {
    this.gen++
    this.queue = []
  }

  get pending(): boolean {
    return this.busy || this.queue.length > 0
  }

  private async pump() {
    if (this.busy) return
    this.busy = true
    try {
      while (this.queue.length) {
        const item = this.queue.shift()!
        const gen = this.gen
        // Switched off after repeated failures: the rest is said with the Apple voice.
        if (!this.voice.ready) {
          this.send('speak.audio.data', { speakId: item.speakId, fallback: true })
          continue
        }
        try {
          const pcm = await this.voice.generate(item.text, item.voice, item.speed)
          if (gen !== this.gen) continue
          this.voice.succeeded()
          this.send('speak.audio.data', { speakId: item.speakId, pcm: pcm.toString('base64'), sampleRate: 24_000 })
        } catch (e) {
          if (gen !== this.gen) continue
          this.voice.failed(e instanceof Error ? e.message : String(e))
          this.send('speak.audio.data', { speakId: item.speakId, fallback: true })
        }
      }
    } finally {
      this.busy = false
    }
  }
}
