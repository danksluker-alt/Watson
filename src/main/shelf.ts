// The file shelf on the pill: files you dropped to keep for a moment and drag out later (into an email, a
// chat, a folder). References only, never copies; kept in shelf.json so a restart doesn't lose them.
import fs from 'node:fs'
import path from 'node:path'
import { app, nativeImage } from 'electron'
import type { ShelfItem } from '@shared/types'
import { attachedFile } from './library'

const MAX = 12

export class Shelf {
  private items: ShelfItem[] | null = null
  constructor(
    private onChange: (items: ShelfItem[]) => void,
    private file = () => path.join(app.getPath('userData'), 'shelf.json'),
  ) {}

  list(): ShelfItem[] {
    if (!this.items) {
      try {
        const saved = (JSON.parse(fs.readFileSync(this.file(), 'utf8')) as { items: ShelfItem[] }).items ?? []
        // Files moved or deleted since: off the shelf.
        this.items = saved.filter((i) => fs.existsSync(i.path))
      } catch {
        this.items = []
      }
    }
    return this.items
  }

  private save() {
    const items = this.list()
    try {
      fs.writeFileSync(this.file(), JSON.stringify({ items }))
    } catch {
      // The shelf in memory still works.
    }
    this.onChange(items)
  }

  /** A small picture for the tile: the image itself, else the file's own icon. */
  private async thumb(p: string, kind: string): Promise<string | undefined> {
    if (process.env.WATSON_FAKE_OS) return undefined
    try {
      if (kind === 'image' || kind === 'pdf' || kind === 'video') {
        const img = await nativeImage.createThumbnailFromPath(p, { width: 128, height: 128 })
        if (!img.isEmpty()) return img.toDataURL()
      }
      const icon = await app.getFileIcon(p, { size: 'large' })
      return icon.isEmpty() ? undefined : icon.toDataURL()
    } catch {
      return undefined
    }
  }

  async add(paths: string[]): Promise<number> {
    const items = this.list()
    let added = 0
    for (const p of paths) {
      const f = attachedFile(p)
      if (!f || f.isDir || items.some((i) => i.path === f.path)) continue
      const { isDir: _d, ...file } = f
      items.unshift({ ...file, at: Date.now(), thumb: await this.thumb(f.path, f.kind) })
      added++
    }
    this.items = items.slice(0, MAX)
    this.save()
    return added
  }

  remove(p: string) {
    this.items = this.list().filter((i) => i.path !== p)
    this.save()
  }

  clear() {
    this.items = []
    this.save()
  }

  /** The picture shown under the pointer while a tile is dragged out. */
  dragIcon(p: string): Electron.NativeImage {
    const it = this.list().find((i) => i.path === p)
    const img = it?.thumb ? nativeImage.createFromDataURL(it.thumb) : nativeImage.createEmpty()
    if (!img.isEmpty()) return img.resize({ width: 64 })
    // Never empty (startDrag needs a picture): a small dot.
    return nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAFklEQVR42mNkYPhfz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC')
  }
}
