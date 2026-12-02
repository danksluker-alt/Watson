// The face's chosen head, hat and extras for this window (set from UIState by main.tsx), so every Mascot draws only
// what's chosen (textured heads use filters: drawing all of them hidden would cost for nothing). A Mascot's own props
// win (the editor's option tiles show each choice on its own little face).
import { useSyncExternalStore } from 'react'
import type { FaceExtra, FaceHat, FaceShell } from '@shared/types'

export type FaceLook = { shell: FaceShell; hat: FaceHat; extras: FaceExtra[] }
let look: FaceLook = { shell: 'cream', hat: 'none', extras: [] }
const subs = new Set<() => void>()

export function setFaceLook(next: Partial<FaceLook>) {
  const merged = { ...look, ...next }
  if (merged.shell === look.shell && merged.hat === look.hat && merged.extras.join() === look.extras.join()) return
  look = merged
  for (const s of subs) s()
}

export function useFaceLook(): FaceLook {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => look,
  )
}
