// Copies console output to ~/Library/Logs/Watson/watson.log so problems on a real Mac can be
// diagnosed after the fact. Never log keys, transcripts of other apps, or API payloads.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { format } from 'node:util'
import { withoutSecrets } from '../shared/secrets'

const MAX_BYTES = 1_000_000

export function logFile(): string {
  // Tests run against a throwaway profile; keep their logs out of the real one.
  const dir = process.env.WATSON_USER_DATA ? path.join(process.env.WATSON_USER_DATA, 'logs') : app.getPath('logs')
  return path.join(dir, 'watson.log')
}

export function installFileLog() {
  const file = logFile()
  try {
    // Only this user can read the log (0700 folder, 0600 file).
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, file + '.1')
  } catch {
    return
  }
  // Lines are written in the background (never a blocking write on the main process), and the file is
  // rotated while running too, not only at start. (Pattern from Coucou's AppLog.)
  let stream: fs.WriteStream | null = null
  let written = 0
  const open = () => {
    try {
      written = fs.existsSync(file) ? fs.statSync(file).size : 0
      stream = fs.createWriteStream(file, { flags: 'a', mode: 0o600 })
      stream.on('error', () => (stream = null))
      fs.chmodSync(file, 0o600)
    } catch {
      stream = null
    }
  }
  open()
  const write = (level: string, args: unknown[]) => {
    try {
      // Control characters escaped (one entry per line); secrets hidden in case one slipped into a message.
      const line = `${new Date().toISOString()} ${level} ${withoutSecrets(format(...args)).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '?').replace(/\n/g, '\\n')}\n`
      if (!stream) return
      stream.write(line)
      written += Buffer.byteLength(line)
      if (written > MAX_BYTES) {
        const old = stream
        stream = null
        old.end(() => {
          try {
            fs.renameSync(file, file + '.1')
          } catch {
            /* the next start rotates it */
          }
          open()
        })
      }
    } catch {
      /* logging must never break the app */
    }
  }
  for (const level of ['log', 'warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      original(...args)
      write(level, args)
    }
  }
  console.log(`[watson] started v${app.getVersion()} (${app.isPackaged ? 'app' : 'dev'}) on macOS ${process.getSystemVersion()}`)
}
