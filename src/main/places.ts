// Places the user named once ("my quote notes" → the note "Quotes"), kept in userData/places.json so the next
// "add this to my quote book" goes straight there. Keys are `placeKey`s (src/shared/places.ts).
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { Place } from '@shared/places'

const file = () => path.join(process.env.WATSON_USER_DATA ?? app.getPath('userData'), 'places.json')

export class Places {
  private map: Record<string, Place> = {}
  constructor() {
    try {
      this.map = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, Place>
    } catch {
      this.map = {}
    }
  }
  get(key: string): Place | undefined {
    return this.map[key]
  }
  set(key: string, place: Place) {
    this.map[key] = place
    this.save()
  }
  forget(key: string) {
    delete this.map[key]
    this.save()
  }
  all(): Record<string, Place> {
    return { ...this.map }
  }
  private save() {
    try {
      fs.writeFileSync(file(), JSON.stringify(this.map, null, 2))
    } catch (e) {
      console.warn('[watson] places not saved:', e instanceof Error ? e.message : e)
    }
  }
}
