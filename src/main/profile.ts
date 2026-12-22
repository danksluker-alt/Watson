// Watson's Brain: what Watson knows about the user, in brain.json on this Mac (never sent anywhere
// except as the short lines in Watson's own system prompt and, when the user allows it, a short
// "Context about me" paragraph on hand-offs to their AI apps).
//
// Learning is cheap: no per-turn work. At most once a day, and only after DIGEST_MIN_TURNS new turns,
// one Haiku call reads the new turns (clipped to ~3k tokens) and the current profile (~1k tokens)
// and answers with a JSON patch, which is validated and capped (shared/profile.ts). "Remember
// that…" still saves at once. The old memory tool's facts (memory.json) are folded in once.
import { PARTNERS } from '@shared/partner'
import { normalizeRequest, repeatedRequests, repeatSuggestion } from '../shared/repeats'
import { app, ipcMain, type BrowserWindow } from 'electron'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { BrainEdit, HistoryTurn } from '@shared/types'
import type { NoteChange } from '@shared/brainFiles'
import { BrainShare } from './brainShare'
import {
  DIGEST_SYSTEM,
  PERSONAL_AREA,
  addItem,
  PREFS_AREA,
  applyPatch,
  contextFor,
  areaActivity,
  digestDue,
  digestSummary,
  digestTurns,
  emptyProfile,
  findArea,
  keepable,
  matchArea,
  matchItems,
  mergeAreas,
  normalizeProfile,
  parsePatch,
  promptLines,
  removeItem,
  renameArea,
  styleArea,
  updateItem,
  type BrainItem,
  type BrainProfile,
  type BrainView,
  type ItemKind,
} from '@shared/profile'
import { FREE_PROVIDERS } from '@shared/freeAnswer'
import { getSettings } from './settings'

const file = () => path.join(app.getPath('userData'), 'brain.json')
const legacyFile = () => path.join(app.getPath('userData'), 'memory.json')

/** Test seam: the e2e moves the clock forward a day (only with the fake OS). */
let clockOffset = 0
export const now = () => Date.now() + (process.env.WATSON_FAKE_OS ? clockOffset : 0)

export type DigestRunner = (system: string, user: string) => Promise<{ text: string; usd: number }>

export class Profile extends EventEmitter {
  private p: BrainProfile = emptyProfile()
  private prompt = ''
  private loaded = false
  private running: Promise<{ ok: boolean; changed: number; usd: number; message: string }> | null = null

  private load() {
    if (this.loaded) return
    this.loaded = true
    try {
      this.p = normalizeProfile(JSON.parse(fs.readFileSync(file(), 'utf8')))
    } catch {
      this.p = emptyProfile()
    }
    if (!this.p.migrated) this.migrate()
    this.prompt = promptLines(this.p)
  }

  /** The old memory tool's facts become the user's own items (once; memory.json is renamed, not read again). */
  private migrate() {
    let moved = 0
    try {
      const old = JSON.parse(fs.readFileSync(legacyFile(), 'utf8')) as { text?: string; at?: number }[]
      for (const m of Array.isArray(old) ? old : []) if (typeof m?.text === 'string' && addItem(this.p, PERSONAL_AREA, 'fact', m.text, 'you', m.at || now())) moved++
      fs.renameSync(legacyFile(), path.join(app.getPath('userData'), 'memory.migrated.json'))
    } catch {
      /* no old memories */
    }
    this.p.migrated = true
    this.save()
    if (moved) console.log(`[watson] brain: ${moved} remembered facts moved in`)
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(file()), { recursive: true })
      fs.writeFileSync(file(), JSON.stringify(this.p, null, 1), { mode: 0o600 })
    } catch (e) {
      console.warn('[watson] brain: could not save:', e instanceof Error ? e.message : e)
    }
  }

  /** Saves, rebuilds the prompt lines (only now: the cached system prompt stays the same otherwise), tells the page. */
  private changed() {
    this.save()
    const next = promptLines(this.p)
    if (next !== this.prompt) {
      this.prompt = next
      console.log('[watson] brain: prompt lines changed')
    }
    this.emit('change')
  }

  get(): BrainProfile {
    this.load()
    return this.p
  }

  /** The system-prompt lines (empty when Watson knows nothing yet). */
  promptLines(): string {
    this.load()
    return this.prompt
  }

  view(turns: HistoryTurn[]): BrainView {
    this.load()
    const s = getSettings()
    const recent = turns.filter((t) => t.you.trim()).slice(-200).map((t) => t.you)
    return { profile: this.p, activity: areaActivity(this.p, recent), newTurns: digestTurns(turns, this.p.digestedThrough).count, learning: s.learnAboutMe, shareContext: s.shareContext }
  }

  // ---- Voice: remember, forget, correct ----

  remember(text: string, area?: string): BrainItem {
    this.load()
    if (!keepable(text, 'you')) throw new Error("That looks like a password, key or account number, so it wasn't saved. Watson never keeps those.")
    const where = area?.trim() || matchArea(this.p, text)?.name || PERSONAL_AREA
    const item = addItem(this.p, where, 'fact', text, 'you', now()) ?? addItem(this.p, PERSONAL_AREA, 'fact', text, 'you', now())
    if (!item) throw new Error('The Brain is full there. Forget something first.')
    this.changed()
    return item
  }

  matches(words: string): BrainItem[] {
    this.load()
    return matchItems(this.p, words)
  }

  forget(ids: string[]): BrainItem[] {
    this.load()
    const gone = ids.map((id) => removeItem(this.p, id, 'you')).filter((x): x is BrainItem => Boolean(x))
    if (gone.length) this.changed()
    return gone
  }

  /** "That's wrong, I study at…": the best match is replaced (or the fact is added if nothing matched). */
  correct(target: string, text: string): { old?: string; item: BrainItem } {
    this.load()
    if (!keepable(text, 'you')) throw new Error("That looks like a password, key or account number, so it wasn't saved.")
    const hit = target.trim() ? matchItems(this.p, target)[0] : undefined
    if (hit && updateItem(this.p, hit.id, text, 'you', now())) {
      this.changed()
      return { old: hit.text, item: hit }
    }
    return { item: this.remember(text) }
  }

  forgetAll() {
    this.load()
    this.p = { ...emptyProfile(), migrated: true, digestedThrough: this.p.digestedThrough, lastDigestAt: this.p.lastDigestAt }
    this.changed()
    console.log('[watson] brain: forgot everything')
  }

  /** One gentle suggestion not offered yet (for a daily brief); it's marked so it's offered only once. */
  /** One suggestion for a daily brief: the digest's first, else a request the user keeps repeating (local). */
  nextSuggestion(turns: HistoryTurn[] = []): string | null {
    this.load()
    const s = this.p.suggestions.find((x) => !x.offered)
    if (s) {
      s.offered = true
      this.save()
      return s.text
    }
    const offered = new Set(this.p.offeredRepeats ?? [])
    const r = repeatedRequests(turns, Date.now()).find((x) => !offered.has(normalizeRequest(x.text)))
    if (!r) return null
    this.p.offeredRepeats = [...offered, normalizeRequest(r.text)].slice(-50)
    this.save()
    return repeatSuggestion(r)
  }

  // ---- The Brain page ----

  /** Your edits in the brain's notes (~/Watson Brain): lines added or changed there are yours, deleted ones forgotten. */
  fromNotes(groups: { area: string | 'prefs'; changes: NoteChange[] }[]) {
    this.load()
    const p = this.p
    let n = 0
    for (const g of groups)
      for (const c of g.changes) {
        if (c.type === 'update') n += updateItem(p, c.id, c.text, 'you', now()) ? 1 : 0
        else if (c.type === 'remove') n += removeItem(p, c.id, 'you') ? 1 : 0
        else n += addItem(p, g.area === 'prefs' ? PREFS_AREA : g.area, g.area === 'prefs' ? 'pref' : c.kind, c.text, 'you', now()) ? 1 : 0
      }
    if (n) {
      p.updatedAt = now()
      this.changed()
    }
  }

  edit(e: BrainEdit) {
    this.load()
    const p = this.p
    let ok = false
    switch (e.type) {
      case 'update':
        ok = updateItem(p, e.id, e.text, 'you', now())
        break
      case 'remove':
        ok = Boolean(removeItem(p, e.id, 'you'))
        break
      case 'add': {
        const kind: ItemKind = ['fact', 'pref', 'person', 'goal', 'task'].includes(e.kind) ? e.kind : 'fact'
        ok = Boolean(addItem(p, findArea(p, e.area)?.name ?? e.area, kind, e.text, 'you', now()))
        break
      }
      case 'renameArea':
        ok = renameArea(p, e.id, e.name)
        break
      case 'mergeArea':
        ok = mergeAreas(p, e.from, e.into)
        break
      case 'removeArea':
        p.areas = p.areas.filter((a) => a.id !== e.id)
        ok = true
        break
      case 'styleArea':
        ok = styleArea(p, e.id, e)
        break
      case 'dismissSuggestion':
        p.suggestions = p.suggestions.filter((s) => s.id !== e.id)
        ok = true
        break
    }
    if (ok) {
      p.updatedAt = now()
      this.changed()
    }
    return ok
  }

  // ---- Learning ----

  /**
   * One digest: the new turns since the last one and the current profile, one Haiku call, a JSON
   * patch applied with every cap. `force` (Update now) skips the once-a-day rule but still needs a
   * new turn. Only one runs at a time.
   */
  digest(turns: HistoryTurn[], run: DigestRunner, force = false): Promise<{ ok: boolean; changed: number; usd: number; message: string }> {
    this.load()
    if (this.running) return this.running
    this.running = this.doDigest(turns, run, force).finally(() => (this.running = null))
    return this.running
  }

  /** When the last automatic digest failed (memory only): a plan at its limit was retried every 30 minutes all day. */
  private failedAt = 0

  private async doDigest(turns: HistoryTurn[], run: DigestRunner, force: boolean) {
    const t = now()
    if (!force && t - this.failedAt < DIGEST_RETRY_MS) return { ok: true, changed: 0, usd: 0, message: 'Not due yet.' }
    const fresh = digestTurns(turns, this.p.digestedThrough, undefined, (a) => (PARTNERS as Record<string, { name: string }>)[a]?.name ?? a)
    if (!fresh.count) return { ok: true, changed: 0, usd: 0, message: 'Nothing new to learn from yet.' }
    if (!force && !digestDue(this.p, fresh.count, t)) return { ok: true, changed: 0, usd: 0, message: 'Not due yet.' }
    const today = new Date(t).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    const user = `Current profile (ids in brackets):\n<profile>\n${digestSummary(this.p)}\n</profile>\n\nNew turns with Watson and with the user's AI agents (oldest first):\n<turns>\n${fresh.text}\n</turns>\n\nToday is ${today}. Answer with the JSON patch only.`
    try {
      const { text, usd } = await run(DIGEST_SYSTEM, user)
      const patch = parsePatch(text)
      if (!patch) throw new Error('the answer was not JSON')
      const { changed, skipped } = applyPatch(this.p, patch, t)
      this.p.digestedThrough = fresh.through
      this.p.lastDigestAt = t
      this.p.lastDigestUsd = usd
      this.p.digests++
      this.changed()
      console.log(`[watson] brain: digest of ${fresh.count} turns, ${changed} changes, ${skipped} skipped, $${usd.toFixed(5)}`)
      return { ok: true, changed, usd, message: changed ? `Learned ${changed} thing${changed === 1 ? '' : 's'}.` : 'Nothing new worth keeping.' }
    } catch (e) {
      this.failedAt = t
      console.warn('[watson] brain: digest failed:', e instanceof Error ? e.message.slice(0, 200) : e)
      return { ok: false, changed: 0, usd: 0, message: e instanceof Error && /budget/i.test(e.message) ? e.message : 'Couldn’t update just now.' }
    }
  }
}

/** A failed automatic digest waits this long before trying again (Update now still runs at once). */
const DIGEST_RETRY_MS = 6 * 3600_000

export const profile = new Profile()

/**
 * The Brain page's IPC, the automatic digest (checked every 30 minutes, run only when due and
 * Watson is idle) and the e2e's seams (with the fake OS: no timer; the test ticks and moves the clock).
 */
export function startBrain(deps: { home: () => BrowserWindow | null; turns: () => HistoryTurn[]; run: DigestRunner; idle: () => boolean; addTurn: (you: string, watson: string) => void }) {
  const share = new BrainShare({ get: () => profile.get(), apply: (g) => profile.fromNotes(g) })
  const view = () => ({ ...profile.view(deps.turns()), share: share.view() })
  const push = () => {
    const w = deps.home()
    if (w && !w.isDestroyed()) w.webContents.send('brain:changed')
  }
  profile.on('change', push)
  // The notes and your AI tools' memory files follow every change (a few seconds later, once).
  profile.on('change', () => share.schedule())
  share.onWeb = push
  ipcMain.on('brain:openFolder', () => share.open())
  ipcMain.handle('brain:shareNow', () => {
    share.sync()
    return view()
  })
  ipcMain.handle('brain:get', () => view())
  ipcMain.handle('brain:edit', (_e, edit: BrainEdit) => {
    if (edit && typeof edit === 'object' && typeof edit.type === 'string') profile.edit(edit)
    return view()
  })
  ipcMain.handle('brain:digest', () => profile.digest(deps.turns(), deps.run, true))
  ipcMain.handle('brain:forgetAll', () => {
    profile.forgetAll()
    return view()
  })
  const tick = async () => {
    if (!getSettings().learnAboutMe || !deps.idle()) return null
    return profile.digest(deps.turns(), deps.run)
  }
  if (process.env.WATSON_FAKE_OS) {
    ;(globalThis as { __watsonBrain?: unknown }).__watsonBrain = {
      tick,
      clock: (ms: number) => (clockOffset = ms),
      addTurns: (items: [string, string][]) => items.forEach(([you, watson]) => deps.addTurn(you, watson)),
      share: () => share.sync(),
    }
  } else {
    setTimeout(() => {
      share.sync()
      share.watch()
    }, 20_000)
    setTimeout(() => void tick(), 3 * 60_000)
    setInterval(() => void tick(), 30 * 60_000)
  }
}

/**
 * The "Context about me" paragraph for a request handed to one of the user's AI apps, or '' (the
 * setting is off, nothing matches, a follow-up in the same chat, or a free AI website: personal
 * details never go to those). Picked locally, no API call.
 */
export function handoffContext(agentIds: string[], request: string, chat?: string): string {
  const s = getSettings()
  if (!s.shareContext || chat === 'current') return ''
  // ChatGPT, Gemini, Perplexity and Copilot websites are the free sites (their Mac apps are the user's own).
  const free = (id: string) => (FREE_PROVIDERS as readonly string[]).includes(id) && s.agents.find((a) => a.id === id)?.kind !== 'app'
  if (agentIds.some(free)) return ''
  return contextFor(profile.get(), request)
}

/**
 * "Context about me" for one of the user's personal agents (their own signed-in Claude, ChatGPT, Grok…): the same pick as
 * handoffContext, without the free-website rule, since these are the user's own accounts. '' when sharing is off.
 */
export function agentContext(request: string): string {
  if (!getSettings().shareContext) return ''
  return contextFor(profile.get(), request)
}
