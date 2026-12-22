// Watson's Brain, out where you and your AI tools can use it (rules in src/shared/brainFiles.ts).
//
// 1. The notes: ~/Watson Brain holds one Markdown note per area, Preferences and "About me" (open it in Finder, or as an
//    Obsidian vault). Watson rewrites a note only when its content changed; a note you edited is read back (lines added
//    = yours, changed = yours, deleted = forgotten). Notes of areas that are gone are removed only if Watson wrote them
//    and you haven't touched them since (.watson.json keeps what Watson last wrote).
// 2. Your AI tools: the short "About me" block goes into the memory file each installed tool reads on every chat:
//    Claude Code (~/.claude/CLAUDE.md, also the Claude app's Code tab), Codex (~/.codex/AGENTS.md), Gemini CLI
//    (~/.gemini/GEMINI.md). Only between Watson's two markers; the file is copied to userData/backups before Watson
//    first writes to it. Settings: shareContext (the Brain page's "Share with your AIs") and brainToAgents.
// Logs say what was written where, never the words.
import { app, shell } from 'electron'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { agentBlock, areaOfNote, BRAIN_FOLDER, brainNotes, noteChanges, prefItems, readNote, WEB_END, WEB_START, webBlock, withBlock } from '@shared/brainFiles'
import { shareOnSite, WEB_SITES, type WebResult } from './brainWeb'
import type { BrainProfile } from '@shared/profile'
import { getSettings } from './settings'
import { homeDir } from './tuneup'

export const brainFolder = () => path.join(homeDir(), BRAIN_FOLDER)
const manifestFile = () => path.join(brainFolder(), '.watson.json')
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)

/** The AI tools whose own memory file gets the block (only when the tool's folder exists: it's installed). */
export const BRAIN_TARGETS = [
  { id: 'claude', name: 'Claude Code', dir: '.claude', file: 'CLAUDE.md' },
  { id: 'codex', name: 'Codex', dir: '.codex', file: 'AGENTS.md' },
  { id: 'gemini', name: 'Gemini CLI', dir: '.gemini', file: 'GEMINI.md' },
] as const

export type BrainTargetState = { id: string; name: string; installed: boolean; shared: boolean; at?: number; web?: boolean; signedOut?: boolean }
export type BrainShareView = { folder: string; notes: number; targets: BrainTargetState[] }

type WebState = { state: WebResult; hash: string; tried: number; at?: number }
type Manifest = { notes: Record<string, string>; shared: Record<string, number>; web: Record<string, WebState> }

export class BrainShare {
  private manifest: Manifest = { notes: {}, shared: {}, web: {} }
  private webRunning: Promise<void> | null = null
  private loaded = false
  private watcher: fs.FSWatcher | null = null
  private readTimer: NodeJS.Timeout | null = null
  private writeTimer: NodeJS.Timeout | null = null

  constructor(private deps: { get: () => BrainProfile; apply: (changes: { area: string | 'prefs'; changes: import('@shared/brainFiles').NoteChange[] }[]) => void }) {}

  private load() {
    if (this.loaded) return
    this.loaded = true
    try {
      const m = JSON.parse(fs.readFileSync(manifestFile(), 'utf8')) as Partial<Manifest>
      this.manifest = { notes: m.notes ?? {}, shared: m.shared ?? {}, web: m.web ?? {} }
    } catch {
      /* first run */
    }
  }
  private saveManifest() {
    try {
      fs.writeFileSync(manifestFile(), JSON.stringify(this.manifest), { mode: 0o600 })
    } catch {
      /* the folder is gone: written again next time */
    }
  }

  /** Soon after a change (quick changes in a row write once). */
  schedule(ms = 4000) {
    if (this.writeTimer) clearTimeout(this.writeTimer)
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null
      this.sync()
    }, ms)
  }

  /** Notes and AI tools brought up to date now. */
  sync() {
    this.load()
    // Your edits first, so a rewrite never overwrites a note you just changed.
    this.readBack()
    const p = this.deps.get()
    this.writeNotes(p)
    this.shareWithTools(p)
    this.saveManifest()
    void this.shareOnWeb(p)
  }

  /**
   * Claude's and ChatGPT's personal instructions (brainWeb.ts): only what changed, one site at a time. Signed out = tried
   * again after 30 minutes (signing in later is picked up); a site that refused = after 6 hours.
   */
  shareOnWeb(p: BrainProfile): Promise<void> {
    if (this.webRunning) return this.webRunning
    this.webRunning = (async () => {
      const s = getSettings()
      const on = s.shareContext && s.brainToAgents !== false
      for (const site of WEB_SITES) {
        const block = on ? webBlock(p, site.max) : ''
        const h = hash(block)
        const last = this.manifest.web[site.id]
        const t = Date.now()
        if (last && last.hash === h && last.state === 'shared') continue
        if (!block && (!last || !last.at)) continue
        if (last && last.hash === h && last.state === 'signedout' && t - last.tried < 30 * 60_000) continue
        if (last && last.hash === h && last.state === 'failed' && t - last.tried < 6 * 3600_000) continue
        const r = await shareOnSite(site.id, block, WEB_START, WEB_END)
        this.manifest.web[site.id] = { state: r, hash: h, tried: t, ...(r === 'shared' ? (block ? { at: t } : {}) : last?.at ? { at: last.at } : {}) }
        if (r !== 'signedout') console.log(`[watson] brain: ${site.name} ${r === 'shared' ? (block ? 'has it' : 'taken out') : 'couldn’t be updated'}`)
      }
      this.saveManifest()
      this.onWeb?.()
    })().finally(() => (this.webRunning = null))
    return this.webRunning
  }
  /** Called when a website's state changed (the page refreshes its chips). */
  onWeb?: () => void

  private writeNotes(p: BrainProfile) {
    const dir = brainFolder()
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    } catch (e) {
      return console.warn('[watson] brain notes: no folder:', e instanceof Error ? e.message : e)
    }
    const notes = brainNotes(p)
    let wrote = 0
    for (const [name, text] of notes) {
      const f = path.join(dir, name)
      let now: string | null = null
      try {
        now = fs.readFileSync(f, 'utf8')
      } catch {
        /* new */
      }
      if (now !== text) {
        fs.writeFileSync(f, text, { mode: 0o600 })
        wrote++
      }
      this.manifest.notes[name] = hash(text)
    }
    // Notes of areas that went away: only Watson's own, untouched since Watson wrote them.
    for (const name of Object.keys(this.manifest.notes)) {
      if (notes.has(name)) continue
      const f = path.join(dir, name)
      try {
        if (hash(fs.readFileSync(f, 'utf8')) === this.manifest.notes[name]) fs.rmSync(f)
      } catch {
        /* already gone */
      }
      delete this.manifest.notes[name]
    }
    if (wrote) console.log(`[watson] brain notes: ${wrote} written`)
  }

  /** Notes you changed since Watson wrote them: back into the brain. */
  private readBack() {
    const p = this.deps.get()
    const out: { area: string | 'prefs'; changes: import('@shared/brainFiles').NoteChange[] }[] = []
    for (const [name, h] of Object.entries(this.manifest.notes)) {
      let text: string
      try {
        text = fs.readFileSync(path.join(brainFolder(), name), 'utf8')
      } catch {
        continue
      }
      if (hash(text) === h) continue
      const area = areaOfNote(p, name)
      if (!area) continue
      const items = area === 'prefs' ? prefItems(p) : area.items
      const changes = noteChanges(items, readNote(text))
      // A note emptied by accident (or a sync tool's blank copy) never wipes an area.
      if (changes.length && changes.every((c) => c.type === 'remove') && items.length > 2) {
        console.warn('[watson] brain notes: a note lost every line; not applied')
        continue
      }
      if (changes.length) out.push({ area: area === 'prefs' ? 'prefs' : area.name, changes })
      this.manifest.notes[name] = hash(text)
    }
    if (out.length) {
      console.log(`[watson] brain notes: ${out.reduce((n, x) => n + x.changes.length, 0)} edits read back`)
      this.deps.apply(out)
    }
  }

  private shareWithTools(p: BrainProfile) {
    const s = getSettings()
    const block = s.shareContext && s.brainToAgents !== false ? agentBlock(p) : ''
    for (const t of BRAIN_TARGETS) {
      const dir = path.join(homeDir(), t.dir)
      if (!fs.existsSync(dir)) continue
      const f = path.join(dir, t.file)
      let now = ''
      try {
        now = fs.readFileSync(f, 'utf8')
      } catch {
        /* no file yet */
      }
      const next = withBlock(now, block)
      if (next === now) {
        if (!block) delete this.manifest.shared[t.id]
        continue
      }
      try {
        // Your own file is copied once, before Watson first changes it.
        if (now && !this.manifest.shared[t.id]) {
          const bak = path.join(app.getPath('userData'), 'backups')
          fs.mkdirSync(bak, { recursive: true })
          fs.writeFileSync(path.join(bak, `${t.id}-${t.file}.${Date.now()}`), now, { mode: 0o600 })
        }
        fs.writeFileSync(f, next)
        if (block) this.manifest.shared[t.id] = Date.now()
        else delete this.manifest.shared[t.id]
        console.log(`[watson] brain: ${block ? 'shared with' : 'taken out of'} ${t.name}`)
      } catch (e) {
        console.warn(`[watson] brain: couldn't update ${t.name}:`, e instanceof Error ? e.message : e)
      }
    }
  }

  view(): BrainShareView {
    this.load()
    const s = getSettings()
    const on = s.shareContext && s.brainToAgents !== false
    return {
      folder: brainFolder(),
      notes: Object.keys(this.manifest.notes).length,
      targets: BRAIN_TARGETS.map((t): BrainTargetState => {
        const installed = fs.existsSync(path.join(homeDir(), t.dir))
        const at = this.manifest.shared[t.id]
        return { id: t.id, name: t.name, installed, shared: Boolean(on && installed && at), ...(at ? { at } : {}) }
      }).concat(
        WEB_SITES.map((w): BrainTargetState => {
          const st = this.manifest.web[w.id]
          return { id: `${w.id}-web`, name: w.name, installed: true, web: true, shared: Boolean(on && st?.state === 'shared' && st.at), signedOut: st?.state === 'signedout', ...(st?.at ? { at: st.at } : {}) }
        }),
      ),
    }
  }

  /** Your edits in the folder are noticed within a second or two. */
  watch() {
    if (this.watcher) return
    try {
      fs.mkdirSync(brainFolder(), { recursive: true, mode: 0o700 })
      this.watcher = fs.watch(brainFolder(), (_ev, name) => {
        if (!name || !String(name).endsWith('.md')) return
        if (this.readTimer) clearTimeout(this.readTimer)
        this.readTimer = setTimeout(() => {
          this.readTimer = null
          this.load()
          this.readBack()
          this.saveManifest()
        }, 1200)
      })
    } catch (e) {
      console.warn('[watson] brain notes: not watching:', e instanceof Error ? e.message : e)
    }
  }

  stop() {
    this.watcher?.close()
    this.watcher = null
  }

  open() {
    this.sync()
    if (process.env.WATSON_FAKE_OS) return void ((globalThis as { __watsonOpened?: string[] }).__watsonOpened ??= []).push('brain:folder')
    void shell.openPath(brainFolder())
  }
}
