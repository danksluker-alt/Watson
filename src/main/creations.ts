// What Watson made for you, for the dashboard's Library: notes it wrote (in Apple Notes or as Markdown
// files) and websites you asked it to keep. Recordings are listed from their own folder (recorder.ts).
// References only: removing an entry never touches the note, the file or the site.
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { Creation } from '@shared/types'

const MAX = 500

export class Creations {
  private items: Creation[] | null = null
  constructor(private file = () => path.join(app.getPath('userData'), 'creations.json')) {}

  list(): Creation[] {
    if (!this.items) {
      try {
        this.items = (JSON.parse(fs.readFileSync(this.file(), 'utf8')) as { items: Creation[] }).items ?? []
      } catch {
        this.items = []
      }
    }
    return this.items
  }

  add(c: Omit<Creation, 'id' | 'at'> & { at?: number }): Creation {
    const items = this.list()
    // The same site again moves to the top instead of being listed twice.
    const same = c.kind === 'link' ? items.findIndex((x) => x.kind === 'link' && x.url === c.url) : -1
    if (same >= 0) items.splice(same, 1)
    const item: Creation = { ...c, id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: c.at ?? Date.now() }
    items.unshift(item)
    this.items = items.slice(0, MAX)
    fs.writeFileSync(this.file(), JSON.stringify({ items: this.items }))
    return item
  }

  /** Takes entries off the list (the note, file or site itself stays); notes of a deleted recording stay, unlinked. */
  remove(ids: string[], recordingIds: string[] = []) {
    const gone = new Set(ids)
    const recs = new Set(recordingIds)
    this.items = this.list()
      .filter((x) => !gone.has(x.id))
      .map((x) => (x.recordingId && recs.has(x.recordingId) ? { ...x, recordingId: undefined } : x))
    fs.writeFileSync(this.file(), JSON.stringify({ items: this.items }))
  }

  get(id: string): Creation | undefined {
    return this.list().find((x) => x.id === id)
  }
}
