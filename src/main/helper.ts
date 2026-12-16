// Starts the Swift helper and speaks its line-delimited JSON protocol.
import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'

export type HelperEvent =
  | { ev: 'ready'; permissions: unknown }
  | { ev: 'listening'; session: number }
  /** `speaking`: heard while Watson talks (the app decides whether it's the user or Watson's own
   *  voice); `voice`: a voice louder than the playback was heard; `echo`: echo cancellation is on. */
  | { ev: 'partial'; text: string; session: number; speaking?: boolean; voice?: boolean; echo?: boolean }
  | { ev: 'final'; text: string; session: number; lang?: string }
  | { ev: 'nospeech'; session: number }
  | { ev: 'level'; value: number; bands?: number[] }
  | { ev: 'bargein' }
  /** Echo cancellation came on or went off for the mic (the plain-mic fallback, or a retry that worked). */
  | { ev: 'mic'; echo: boolean }
  /** Watson's voice goes to headphones: the mic can't hear it, so talking over Watson works without echo cancellation. */
  | { ev: 'output'; headphones: boolean; silent?: boolean }
  | { ev: 'wake'; continued?: boolean; session?: number; name?: string }
  /** The hold-to-talk key went down or up, or another key was pressed while it was held. */
  | { ev: 'ptt'; state: 'down' | 'up' | 'other' }
  | { ev: 'combo'; name: string }
  | { ev: 'combo.unavailable'; reason: string }
  /** The hold-to-talk key can't be watched (Input Monitoring is off). */
  | { ev: 'ptt.unavailable'; reason?: string }
  /** Location Services were turned on or off for Watson. */
  | { ev: 'location'; status: string }
  | { ev: 'speak.start'; id: string }
  | { ev: 'speak.idle'; stopped?: boolean }
  | { ev: 'error'; message: string }
  | { ev: 'log'; message: string }
  /** A finished sentence of a recording: `src` mic (the room, you) or call (what the Mac played). */
  | { ev: 'record.text'; src: 'mic' | 'call'; text: string; at: number }
  | { ev: 'record.state'; state: 'downloading' | 'call-audio-lost' }
  /** Bluetooth headphones (AirPods…) just connected. */
  | { ev: 'accessory'; name: string; kind: string; battery?: number }
  | { ev: 'agentWindows'; list: import('../shared/agentWatch').AgentWindow[]; front?: { bundleId?: string; app?: string; title?: string } }
  | { ev: 'nowPlaying'; app: string; state: string; title?: string; artist?: string }
  | { ev: 'calendarChanged' }
  /** How loud the recording is (0..1), ~12 a second while recording. */
  | { ev: 'record.level'; value: number }
  /** How loud Watson's own voice is as it plays (0..1), ~16 a second while speaking. */
  | { ev: 'speak.level'; value: number }
  /** A full-screen app's menu bar came down (or went back up) while Watson is a notch. */
  | { ev: 'menubar'; shown: boolean; height: number }
  /** Watson is hidden and the pointer rests at the top edge. */
  | { ev: 'topedge' }
  /** Files are being dragged somewhere on screen (start), or the drag ended. */
  | { ev: 'drag'; state: 'start' | 'end' }
  /** The user copied something: its kind and size only (characters, files), never what. */
  | { ev: 'notification'; key: string; desc: string; texts: { id: string; text: string }[] }
  | { ev: 'clipboard'; kind: 'text' | 'image' | 'file'; size: number; private?: boolean; app?: string }

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

export class Helper extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null
  private pending = new Map<string, Pending>()
  private seq = 0
  private buffer = ''
  private restarts = 0
  ready = false

  static binaryPath(): string {
    return app.isPackaged
      ? path.join(process.resourcesPath, 'watson-helper')
      : path.join(app.getAppPath(), 'helper', 'build', 'watson-helper')
  }

  /** Tests and development can swap in another helper, e.g. WATSON_HELPER_CMD="node tests/fake-helper.mjs". */
  private static override(): string[] | null {
    const cmd = process.env.WATSON_HELPER_CMD
    return cmd ? cmd.split(' ').filter(Boolean) : null
  }

  get available(): boolean {
    return Boolean(Helper.override()) || (process.platform === 'darwin' && fs.existsSync(Helper.binaryPath()))
  }

  start() {
    if (!this.available) {
      console.warn(`[watson] helper not found at ${Helper.binaryPath()} — run "npm run helper". Voice is off; typing still works.`)
      return
    }
    const [bin, ...args] = Helper.override() ?? [Helper.binaryPath()]
    const proc = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] })
    this.proc = proc
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (chunk: string) => this.onData(chunk))
    proc.stderr.on('data', (d) => console.error('[helper]', String(d).trim()))
    proc.on('exit', (code) => {
      this.ready = false
      this.proc = null
      for (const p of this.pending.values()) p.reject(new Error('helper exited'))
      this.pending.clear()
      this.emit('exit', code)
      if (this.restarts++ < 5) setTimeout(() => this.start(), 1000 * this.restarts)
    })
  }

  stop() {
    this.restarts = 99
    this.proc?.kill()
  }

  private onData(chunk: string) {
    this.buffer += chunk
    let nl: number
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl).trim()
      this.buffer = this.buffer.slice(nl + 1)
      if (!line) continue
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (msg.ev === 'result' && typeof msg.id === 'string') {
        const p = this.pending.get(msg.id)
        if (!p) continue
        this.pending.delete(msg.id)
        clearTimeout(p.timer)
        if (msg.ok) p.resolve(msg.data)
        else p.reject(new Error(String(msg.error ?? 'helper error')))
        continue
      }
      if (msg.ev === 'ready') {
        this.ready = true
        this.restarts = 0
        this.emit('ready')
      }
      if (msg.ev === 'log') console.log('[helper]', msg.message)
      this.emit('event', msg as HelperEvent)
    }
  }

  /**
   * A request went unanswered: is the helper still answering at all? If a ping gets no reply either, its main thread is
   * stuck (a microphone deadlock once left every "listen" timing out until Watson was quit), so it's stopped and
   * started again; a frozen helper is never left in place.
   */
  private checking = false
  private checkAlive() {
    if (this.checking || !this.proc) return
    this.checking = true
    const proc = this.proc
    this.request('ping', {}, 4000)
      .catch(() => {
        if (this.proc !== proc) return
        console.error('[watson] the helper stopped answering; restarting it')
        this.restarts = 0
        proc.kill('SIGTERM')
        setTimeout(() => proc.exitCode === null && proc.signalCode === null && proc.kill('SIGKILL'), 2000)
      })
      .finally(() => (this.checking = false))
  }

  /** Fire-and-forget command. */
  send(cmd: string, args: Record<string, unknown> = {}) {
    if (!this.proc) return
    this.proc.stdin.write(JSON.stringify({ cmd, ...args }) + '\n')
  }

  /** Command that waits for its result. */
  request<T = unknown>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<T> {
    if (!this.proc) return Promise.reject(new Error('Voice helper is not running.'))
    const id = `r${++this.seq}`
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${cmd} timed out`))
        if (cmd !== 'ping') this.checkAlive()
      }, timeoutMs)
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
      // id and cmd last: an argument named `id` must never replace the request id.
      this.proc!.stdin.write(JSON.stringify({ ...args, id, cmd }) + '\n')
    })
  }
}
