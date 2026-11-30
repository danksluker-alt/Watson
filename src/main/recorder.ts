// Recording a lecture or a call. The helper records and transcribes on this Mac and sends finished
// sentences ({ev:"record.text"}); they are kept here and in a file as they come, so nothing is lost if
// Watson quits mid-lecture. The audio itself is never kept. Only the user's own choice sends the text
// on: as a file attached to a hand-off to one of their AIs, with Watson's usual Send card first.
import fs from 'node:fs'
import path from 'node:path'
import type { Helper } from './helper'
import type { RecordingState } from '@shared/types'
import { fileTitle, transcriptText, wordCount, type RecordKind, type RecordSegment } from '@shared/recording'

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
}

type Live = { id: string; kind: RecordKind; title: string; startedAt: number; segments: RecordSegment[]; log: string }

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
    return l ? { id: l.id, kind: l.kind, title: l.title, startedAt: l.startedAt, words: wordCount(l.segments), state: 'recording' } : null
  }

  get(id: string): Finished | undefined {
    return this.done.get(id)
  }

  private folder() {
    const dir = path.join(this.d.dir(), 'recordings')
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  /** Starts recording; throws a plain message when it can't (no permission, macOS too old). */
  async start(kind: RecordKind, title: string): Promise<RecordingState> {
    if (this.live) return this.active!
    const helper = this.d.helper()
    if (!helper) throw new Error('The voice helper isn’t running, so Watson can’t record right now.')
    const id = `r${Date.now().toString(36)}`
    const live: Live = { id, kind, title, startedAt: Date.now(), segments: [], log: path.join(this.folder(), `${id}.jsonl`) }
    this.d.show({ id, kind, title, startedAt: live.startedAt, words: 0, state: 'starting' })
    try {
      // A call: what the Mac plays (everyone else) and the mic (you). A lecture: the room.
      await helper.request('record.start', { mic: true, system: kind === 'call' }, 120_000)
    } catch (e) {
      this.d.show(null)
      throw e
    }
    live.startedAt = Date.now()
    this.live = live
    this.d.show(this.active)
    console.log(`[watson] recording a ${kind}`)
    return this.active!
  }

  onText(e: { src?: string; text?: string; at?: number }) {
    const l = this.live
    const text = (e.text ?? '').trim()
    if (!l || !text) return
    const seg: RecordSegment = { src: e.src === 'call' ? 'call' : 'mic', text, at: Number.isFinite(e.at) ? Number(e.at) : (Date.now() - l.startedAt) / 1000 }
    l.segments.push(seg)
    try {
      fs.appendFileSync(l.log, `${JSON.stringify(seg)}\n`)
    } catch {
      // The copy on disk is a safety net only.
    }
    this.d.show(this.active)
  }

  onState(state: string) {
    if (!this.live && state !== 'downloading') return
    const cur = this.active
    if (state === 'downloading') this.d.show({ ...(cur ?? { id: 'r', kind: 'lecture', title: '', startedAt: Date.now(), words: 0 }), state: 'downloading' })
  }

  /** Stops, writes the transcript file, and returns what was heard (null if nothing was recording). */
  async stop(): Promise<Finished | null> {
    const l = this.live
    if (!l) return null
    this.d.show({ ...this.active!, state: 'stopping' })
    try {
      await this.d.helper()?.request('record.stop', {}, 60_000)
    } catch (e) {
      console.warn('[watson] record.stop:', e instanceof Error ? e.message : e)
    }
    return this.close(l)
  }

  /** The helper went away mid-recording: keep what was heard so far. */
  helperGone(): Finished | null {
    return this.live ? this.close(this.live) : null
  }

  private close(l: Live): Finished {
    this.live = null
    this.d.show(null)
    const endedAt = Date.now()
    const file = path.join(this.folder(), `${fileTitle(l.title, l.startedAt)}.txt`)
    fs.writeFileSync(file, `${l.title}\n${new Date(l.startedAt).toLocaleString('en-US')}\n\n${transcriptText(l.segments, l.kind)}\n`)
    const f: Finished = { id: l.id, kind: l.kind, title: l.title, startedAt: l.startedAt, endedAt, segments: l.segments, words: wordCount(l.segments), file }
    this.done.set(f.id, f)
    console.log(`[watson] recording stopped: ${Math.round((endedAt - l.startedAt) / 60_000)} min, ${f.words} words`)
    return f
  }
}
