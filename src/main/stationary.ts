// Keeps a window still while you swipe between desktops (Spaces): on every Space, and "stationary", so macOS
// doesn't slide it out with the old Space and back in with the new one (the pill blinking away mid-swipe).
// Electron has no switch for that, so the window's collectionBehavior is set directly through the
// Objective-C runtime (koffi). Any failure just leaves the window as Electron made it.
import type { BrowserWindow } from 'electron'

const CAN_JOIN_ALL_SPACES = 1 << 0
const MOVE_TO_ACTIVE_SPACE = 1 << 1
const MANAGED = 1 << 2
const TRANSIENT = 1 << 3
const STATIONARY = 1 << 4
const IGNORES_CYCLE = 1 << 6
const FULL_SCREEN_AUXILIARY = 1 << 8

type Objc = {
  sel: (name: string) => unknown
  sendP: (self: unknown, op: unknown) => unknown
  sendU: (self: unknown, op: unknown) => number | bigint
  setU: (self: unknown, op: unknown, v: number | bigint) => void
  decodePtr: (buf: Buffer) => unknown
}

let objc: Objc | null | undefined

async function runtime(): Promise<Objc | null> {
  if (objc !== undefined) return objc
  try {
    const koffi = (await import('koffi')).default
    const lib = koffi.load('/usr/lib/libobjc.A.dylib')
    objc = {
      sel: lib.func('void *sel_registerName(const char *name)'),
      sendP: lib.func('void *objc_msgSend(void *self, void *op)'),
      sendU: lib.func('uint64_t objc_msgSend(void *self, void *op)'),
      setU: lib.func('void objc_msgSend(void *self, void *op, uint64_t value)'),
      decodePtr: (buf: Buffer) => koffi.decode(buf, 'void *'),
    }
  } catch (e) {
    console.warn('[watson] native window settings unavailable:', e instanceof Error ? e.message.slice(0, 120) : e)
    objc = null
  }
  return objc
}

export async function keepStillAcrossSpaces(win: BrowserWindow): Promise<void> {
  if (process.platform !== 'darwin' || process.env.WATSON_FAKE_OS || win.isDestroyed()) return
  const o = await runtime()
  if (!o || win.isDestroyed()) return
  try {
    const view = o.decodePtr(win.getNativeWindowHandle())
    const nswin = o.sendP(view, o.sel('window'))
    if (!nswin) return
    const cur = BigInt(o.sendU(nswin, o.sel('collectionBehavior')))
    const next = (cur & ~BigInt(MOVE_TO_ACTIVE_SPACE | MANAGED | TRANSIENT)) | BigInt(CAN_JOIN_ALL_SPACES | STATIONARY | IGNORES_CYCLE | FULL_SCREEN_AUXILIARY)
    o.setU(nswin, o.sel('setCollectionBehavior:'), next)
    console.log('[watson] the island stays put across Spaces')
  } catch (e) {
    console.warn('[watson] could not keep the window still across Spaces:', e instanceof Error ? e.message.slice(0, 120) : e)
  }
}
