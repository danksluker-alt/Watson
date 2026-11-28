// Runs the Kokoro voice model in its own process (an Electron utility process, or a plain
// Node child for the packaging smoke test), so heavy inference or a native crash never
// touches the app. One request at a time: {type:'load', dir} then {type:'gen', id, text, ...}.
import fs from 'node:fs'
import path from 'node:path'
import type * as Ort from 'onnxruntime-node'
import { fixPhonemes, normalizeText, splitPunctuation, styleOffset, toPcm16, tokenize } from './kokoroText'

export type WorkerIn =
  | { type: 'load'; dir: string }
  | { type: 'gen'; id: number; text: string; voice: string; speed: number }
export type WorkerOut =
  | { type: 'ready'; ms: number }
  | { type: 'audio'; id: number; pcm: Uint8Array; sampleRate: number; ms: number }
  | { type: 'error'; id?: number; message: string }

export const SAMPLE_RATE = 24_000

let ort: typeof Ort
let session: Ort.InferenceSession | null = null
let vocab: Record<string, number> = {}
let phonemize: (text: string, lang: string) => Promise<string[]>
let modelDir = ''
const voices = new Map<string, Float32Array>()

const port = process.parentPort
function send(msg: WorkerOut) {
  if (port) port.postMessage(msg)
  else process.send?.(msg)
}

async function load(dir: string) {
  const started = Date.now()
  modelDir = dir
  ort = require('onnxruntime-node')
  // The phonemizer (espeak-ng in WebAssembly) installs process-wide handlers that rethrow
  // every error; take them off again so one bad request can't end this process.
  const before = new Set([...process.listeners('uncaughtException'), ...process.listeners('unhandledRejection')])
  phonemize = require('phonemizer').phonemize
  for (const ev of ['uncaughtException', 'unhandledRejection'] as const) {
    for (const l of process.listeners(ev)) if (!before.has(l)) process.off(ev, l as never)
  }
  vocab = JSON.parse(fs.readFileSync(path.join(dir, 'tokenizer.json'), 'utf8')).model.vocab
  // Four threads: fast enough (about 6× real time on an M1) without taking every core.
  session = await ort.InferenceSession.create(path.join(dir, 'model_quantized.onnx'), { intraOpNumThreads: 4, interOpNumThreads: 1 })
  send({ type: 'ready', ms: Date.now() - started })
}

function voiceData(id: string): Float32Array {
  let v = voices.get(id)
  if (!v) {
    if (!/^[a-z]{2}_[a-z]+$/.test(id)) throw new Error('bad voice')
    const buf = fs.readFileSync(path.join(modelDir, 'voices', `${id}.bin`))
    v = new Float32Array(new Uint8Array(buf).buffer)
    voices.set(id, v)
  }
  return v
}

async function generate(text: string, voice: string, speed: number): Promise<Float32Array> {
  if (!session) throw new Error('not loaded')
  const american = !voice.startsWith('b')
  const lang = american ? 'en-us' : 'en'
  const parts = splitPunctuation(normalizeText(text))
  const phonemes = (await Promise.all(parts.map(async (p) => (p.punct ? p.text : (await phonemize(p.text, lang)).join(' '))))).join('')
  const ids = tokenize(fixPhonemes(phonemes, american), vocab)
  const off = styleOffset(ids.length)
  const style = voiceData(voice).slice(off, off + 256)
  const out = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, (n) => BigInt(n)), [1, ids.length]),
    style: new ort.Tensor('float32', style, [1, 256]),
    speed: new ort.Tensor('float32', new Float32Array([speed]), [1]),
  })
  return out.waveform.data as Float32Array
}

let chain = Promise.resolve()
function handle(msg: WorkerIn) {
  chain = chain.then(async () => {
    if (msg.type === 'load') {
      await load(msg.dir).catch((e) => send({ type: 'error', message: e instanceof Error ? e.message : String(e) }))
      return
    }
    if (msg.type === 'gen') {
      const started = Date.now()
      try {
        const wave = await generate(msg.text, msg.voice, msg.speed)
        send({ type: 'audio', id: msg.id, pcm: new Uint8Array(toPcm16(wave)), sampleRate: SAMPLE_RATE, ms: Date.now() - started })
      } catch (e) {
        send({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) })
      }
    }
  })
}

if (port) port.on('message', (e) => handle(e.data as WorkerIn))
else process.on('message', (m) => handle(m as WorkerIn))
