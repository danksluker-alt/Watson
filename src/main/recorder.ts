// Recording a lecture or a call. The helper records and transcribes on this Mac and sends finished
// sentences ({ev:"record.text"}); each is appended to <id>.jsonl the moment it comes (after a first line
// with the recording's details), so a crash, a quit or a power cut loses nothing: the next start finds
// the .jsonl and offers it back (`recover`). The sound is saved as <id>[-n].m4a on this Mac only.
// Sleep pauses (the capture stops, the recording stays open); Resume starts a new part.
// Only the user's own choice sends the text on, as a file in a hand-off with its usual Send card.
import fs from 'node:fs'
import path from 'node:path'
import type { Helper } from './helper'
import type { RecordingState } from '@shared/types'
import { fileTitle, transcriptText, wordCount, type RecordKind, type RecordPeople, type RecordSegment, type RecordSource } from '@shared/recording'

export type Finished = {
  id: string
  kind: RecordKind
  title: string
  startedAt: number
  endedAt: number
  segments: RecordSegment[]
  words: number
  /** The transcript as a .txt file (what goes to the AI). */
  file: string
  /** The sound, one file per part (a pause starts a new part). */
  audio: string[]
  /** Brought back after Watson stopped without finishing it. */
  recovered?: boolean
  /** You and the meeting's other invitees (from its calendar event), for naming the sides of a call. */
  people?: RecordPeople
}

type Meta = { id: string; kind: RecordKind; title: string; startedAt: number; people?: RecordPeople; source?: RecordSource }
/** What the helper listens to: a call = the mic (you) and the Mac's sound (the others); the room = the mic; the Mac = only
 * what it plays (a lecture or video you're watching; the mic would hear nothing with headphones on). */
const inputs = (kind: RecordKind, source?: RecordSource) => (source === 'mac' ? { mic: false, system: true } : { mic: true, system: kind === 'call' })
type Live = Meta & { segments: RecordSegment[]; log: string; audio: string[]; offset: number; pausedMs: number; pausedAt: number | null }

export class Recordings {
  private live: Live | null = null
  private done = new Map<string, Finished>()

  constructor(
    private d: {
      helper: () => Helper | null
      /** The pill's state; null when nothing records. */
      show: (r: RecordingState | null) => void
      dir: () => string
    },
  ) {}

  get active(): RecordingState | null {
    const l = this.live
    if (!l) return null
    return { id: l.id, kind: l.kind, title: l.title, startedAt: l.startedAt, words: wordCount(l.segments), state: l.pausedAt ? 'paused' : 'recording', pausedMs: l.pausedMs, pausedAt: l.pausedAt }
  }

  get(id: string): Finished | undefined {
    return this.done.get(id) ?? this.load(id)
  }

  folder() {
    const dir = path.join(this.d.dir(), 'recordings')
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  private audioPath(l: Live) {
    return path.join(this.folder(), `${l.id}${l.audio.length ? `-${l.audio.length + 1}` : ''}.m4a`)
  }

  /** Starts recording; throws a plain message when it can't (no permission, macOS too old). */
  async start(kind: RecordKind, title: string, people?: RecordPeople, source?: RecordSource): Promise<RecordingState> {
    if (this.live) return this.active!
    const helper = this.d.helper()
    if (!helper) throw new Error('The voice helper isn’t running, so Watson can’t record right now.')
    const id = `r${Date.now().toString(36)}`
    const live: Live = { id, kind, title, ...(people ? { people } : {}), ...(source === 'mac' ? { source } : {}), startedAt: Date.now(), segments: [], log: path.join(this.folder(), `${id}.jsonl`), audio: [], offset: 0, pausedMs: 0, pausedAt: null }
    this.d.show({ id, kind, title, startedAt: live.startedAt, words: 0, state: 'starting' })
    const audio = this.audioPath(live)
    try {
      // A call: what the Mac plays (everyone else) and the mic (you). A lecture: the room.
      await helper.request('record.start', { ...inputs(kind, source), audio }, 120_000)
    } catch (e) {
      this.d.show(null)
      throw e
    }
    live.startedAt = Date.now()
    live.audio.push(audio)
    fs.writeFileSync(live.log, `${JSON.stringify({ meta: { id, kind, title, startedAt: live.startedAt, ...(people ? { people } : {}), ...(source === 'mac' ? { source } : {}) } })}\n`)
    this.live = live
    this.d.show(this.active)
    console.log(`[watson] recording a ${kind}${source === 'mac' ? ' (the Mac’s sound)' : ''}`)
    return this.active!
  }

  onText(e: { src?: string; text?: string; at?: number }) {
    const l = this.live
    const text = (e.text ?? '').trim()
    if (!l || !text || l.pausedAt) return
    // Each part's times start at 0: placed after the time already recorded.
    const at = l.offset + (Number.isFinite(e.at) ? Number(e.at) : (Date.now() - l.startedAt - l.pausedMs) / 1000 - l.offset)
    const seg: RecordSegment = { src: e.src === 'call' ? 'call' : 'mic', text, at }
    l.segments.push(seg)
    try {
      fs.appendFileSync(l.log, `${JSON.stringify(seg)}\n`)
    } catch {
      // The copy in memory still has it.
    }
    this.d.show(this.active)
  }

  onState(state: string) {
    if (!this.live && state !== 'downloading') return
    const cur = this.active
    if (state === 'downloading') this.d.show({ ...(cur ?? { id: 'r', kind: 'lecture', title: '', startedAt: Date.now(), words: 0 }), state: 'downloading' })
  }

  /** The Mac is going to sleep (or the user paused): stop capturing, keep everything, stay open. */
  async pause(): Promise<void> {
    const l = this.live
    if (!l || l.pausedAt) return
    l.pausedAt = Date.now()
    this.d.show(this.active)
    try {
      await this.d.helper()?.request('record.stop', {}, 20_000)
    } catch (e) {
      console.warn('[watson] record pause:', e instanceof Error ? e.message : e)
    }
    console.log('[watson] recording paused')
  }

  async resume(): Promise<void> {
    const l = this.live
    if (!l || !l.pausedAt) return
    const helper = this.d.helper()
    if (!helper) throw new Error('The voice helper isn’t running, so Watson can’t record right now.')
    const audio = this.audioPath(l)
    await helper.request('record.start', { ...inputs(l.kind, l.source), audio }, 60_000)
    l.pausedMs += Date.now() - l.pausedAt
    l.pausedAt = null
    l.offset = (Date.now() - l.startedAt - l.pausedMs) / 1000
    l.audio.push(audio)
    this.d.show(this.active)
    console.log('[watson] recording resumed')
  }

  /** Stops, writes the transcript file, and returns what was heard (null if nothing was recording). */
  async stop(): Promise<Finished | null> {
    const l = this.live
    if (!l) return null
    this.d.show({ ...this.active!, state: 'stopping' })
    if (!l.pausedAt) {
      try {
        await this.d.helper()?.request('record.stop', {}, 60_000)
      } catch (e) {
        console.warn('[watson] record.stop:', e instanceof Error ? e.message : e)
      }
    }
    return this.close(l)
  }

  /** Watson is quitting or the helper went away: keep what was heard so far (no waiting). */
  saveNow(): Finished | null {
    return this.live ? this.close(this.live) : null
  }

  private close(l: Live, endedAt = Date.now(), recovered = false): Finished {
    if (this.live === l) {
      this.live = null
      this.d.show(null)
    }
    const file = path.join(this.folder(), `${fileTitle(l.title, l.startedAt)}${recovered ? ' (recovered)' : ''}.txt`)
    fs.writeFileSync(file, `${l.title}\n${new Date(l.startedAt).toLocaleString('en-US')}\n\n${transcriptText(l.segments, l.kind, l.people)}\n`)
    const audio = l.audio.filter((a) => fs.existsSync(a) && fs.statSync(a).size > 0)
    const f: Finished = { id: l.id, kind: l.kind, title: l.title, startedAt: l.startedAt, endedAt, segments: l.segments, words: wordCount(l.segments), file, audio, ...(l.people ? { people: l.people } : {}), ...(recovered ? { recovered } : {}) }
    fs.writeFileSync(path.join(this.folder(), `${l.id}.json`), JSON.stringify(f))
    fs.rmSync(l.log, { force: true })
    this.done.set(f.id, f)
    console.log(`[watson] recording ${recovered ? 'recovered' : 'stopped'}: ${Math.round((endedAt - l.startedAt - l.pausedMs) / 60_000)} min, ${f.words} words`)
    return f
  }

  private load(id: string): Finished | undefined {
    try {
      const f = JSON.parse(fs.readFileSync(path.join(this.folder(), `${id}.json`), 'utf8')) as Finished
      this.done.set(id, f)
      return f
    } catch {
      return undefined
    }
  }

  /** Every file of a finished recording (its record, transcript and sound), for deleting it; never the live one. */
  filesOf(id: string): string[] {
    const f = this.get(id)
    if (!f || this.live?.id === id) return []
    return [path.join(this.folder(), `${id}.json`), f.file, ...f.audio].filter((p) => fs.existsSync(p))
  }

  /** Forgets a recording whose files are gone. */
  forget(id: string) {
    this.done.delete(id)
  }

  /** Every finished recording, newest first (for the dashboard's Library). */
  list(): Finished[] {
    const dir = this.folder()
    return fs
      .readdirSync(dir)
      .filter((n) => /^r[0-9a-z]+\.json$/.test(n))
      .map((n) => this.get(n.replace(/\.json$/, '')))
      .filter((f): f is Finished => Boolean(f))
      .sort((a, b) => b.startedAt - a.startedAt)
  }

  /** Recordings Watson stopped without finishing (a crash, a quit, the power): made whole again. */
  recover(): Finished[] {
    const dir = this.folder()
    const out: Finished[] = []
    for (const n of fs.readdirSync(dir).filter((x) => /^r[0-9a-z]+\.jsonl$/.test(x))) {
      const log = path.join(dir, n)
      try {
        const lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x) as { meta?: Meta } & Partial<RecordSegment>)
        const id = n.replace(/\.jsonl$/, '')
        const st = fs.statSync(log)
        const meta: Meta = lines.find((x) => x.meta)?.meta ?? { id, kind: 'lecture', title: 'Recording', startedAt: st.birthtimeMs || st.mtimeMs }
        const segments = lines.filter((x): x is RecordSegment & { meta?: undefined } => !x.meta && typeof x.text === 'string')
        const audio = fs.readdirSync(dir).filter((x) => x.startsWith(id) && x.endsWith('.m4a')).map((x) => path.join(dir, x))
        if (!segments.length && !audio.length) {
          fs.rmSync(log, { force: true })
          continue
        }
        out.push(this.close({ ...meta, segments, log, audio, offset: 0, pausedMs: 0, pausedAt: null }, st.mtimeMs, true))
      } catch (e) {
        console.warn('[watson] a recording could not be recovered:', e instanceof Error ? e.message.slice(0, 120) : e)
      }
    }
    return out
  }
}
