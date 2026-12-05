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
  cls: (name: string) => unknown
  sendI64: (self: unknown, op: unknown, v: number | bigint) => unknown
  sendObj: (self: unknown, op: unknown, v: unknown) => unknown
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
      cls: lib.func('void *objc_getClass(const char *name)'),
      sendI64: lib.func('void *objc_msgSend(void *self, void *op, int64_t value)'),
      sendObj: lib.func('void *objc_msgSend(void *self, void *op, void *value)'),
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
    await ownSpace(o, nswin)
  } catch (e) {
    console.warn('[watson] could not keep the window still across Spaces:', e instanceof Error ? e.message.slice(0, 120) : e)
  }
}

/**
 * A window that comes to the desktop (Space) you're on whenever it's brought forward, instead of macOS switching you
 * back to the Space it was last shown on (the dashboard is kept hidden between uses, so it remembered its old Space).
 */
export async function followActiveSpace(win: BrowserWindow): Promise<void> {
  if (process.platform !== 'darwin' || process.env.WATSON_FAKE_OS || win.isDestroyed()) return
  const o = await runtime()
  if (!o || win.isDestroyed()) return
  try {
    const view = o.decodePtr(win.getNativeWindowHandle())
    const nswin = o.sendP(view, o.sel('window'))
    if (!nswin) return
    const cur = BigInt(o.sendU(nswin, o.sel('collectionBehavior')))
    o.setU(nswin, o.sel('setCollectionBehavior:'), (cur & ~BigInt(CAN_JOIN_ALL_SPACES | STATIONARY)) | BigInt(MOVE_TO_ACTIVE_SPACE))
  } catch (e) {
    console.warn('[watson] could not let the window follow the Space:', e instanceof Error ? e.message.slice(0, 120) : e)
  }
}

/** Whether the window still has the behaviour set above (false: something reset it; null: can't tell here). */
export async function stillAcrossSpaces(win: BrowserWindow): Promise<boolean | null> {
  if (process.platform !== 'darwin' || process.env.WATSON_FAKE_OS || win.isDestroyed()) return null
  const o = await runtime()
  if (!o || win.isDestroyed()) return null
  try {
    const nswin = o.sendP(o.decodePtr(win.getNativeWindowHandle()), o.sel('window'))
    if (!nswin) return null
    const cur = BigInt(o.sendU(nswin, o.sel('collectionBehavior')))
    const want = BigInt(CAN_JOIN_ALL_SPACES | STATIONARY | IGNORES_CYCLE | FULL_SCREEN_AUXILIARY)
    return (cur & want) === want && (cur & BigInt(MOVE_TO_ACTIVE_SPACE | MANAGED)) === 0n
  } catch {
    return null
  }
}

/**
 * The collection behaviour alone still lets macOS draw the island out and back in during a swipe. Like the
 * notch apps (NotchDrop's CGSSpace), the window also goes into a Space of its own that sits above the others at
 * a fixed level: that Space never takes part in the swipe, so the island stays on screen throughout. Private
 * WindowServer calls (CoreGraphics' CGS*), so every step is guarded; a failure leaves the window as it was.
 */
let space: bigint | null = null
let logged: bigint | null = null
async function ownSpace(o: Objc, nswin: unknown): Promise<void> {
  try {
    const koffi = (await import('koffi')).default
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
    const conn = cg.func('int CGSMainConnectionID()')
    const create = cg.func('uint64_t CGSSpaceCreate(int cid, int flag, void *options)')
    const level = cg.func('int CGSSpaceSetAbsoluteLevel(int cid, uint64_t space, int level)')
    const add = cg.func('void CGSAddWindowsToSpaces(int cid, void *windows, void *spaces)')
    const show = cg.func('void CGSShowSpaces(int cid, void *spaces)')
    const cid = conn() as number
    if (space === null) {
      space = BigInt(create(cid, 1, null) as number | bigint)
      if (!space) throw new Error('no space')
      level(cid, space, 2147483647)
      show(cid, numbers(o, [space]))
    }
    const windowNumber = BigInt(o.sendU(nswin, o.sel('windowNumber')))
    // Not on screen yet (no number): tried again once it shows.
    if (windowNumber <= 0n || windowNumber > 0x7fffffffn) return
    add(cid, numbers(o, [windowNumber]), numbers(o, [space]))
    if (logged !== windowNumber) console.log('[watson] the island has a Space of its own')
    logged = windowNumber
  } catch (e) {
    console.warn('[watson] no Space of its own for the island:', e instanceof Error ? e.message.slice(0, 120) : e)
  }
}

/** An NSArray of NSNumbers (toll-free bridged to the CFArray the CGS calls take). */
function numbers(o: Objc, values: bigint[]): unknown {
  const n = values.map((v) => o.sendI64(o.cls('NSNumber'), o.sel('numberWithLongLong:'), v))
  if (n.length !== 1) throw new Error('one value at a time')
  return o.sendObj(o.cls('NSArray'), o.sel('arrayWithObject:'), n[0])
}

/** Is this window on the Space being shown right now (null when that can't be told)? */
export async function onActiveSpace(win: BrowserWindow): Promise<boolean | null> {
  if (process.platform !== 'darwin' || process.env.WATSON_FAKE_OS || win.isDestroyed()) return null
  const o = await runtime()
  if (!o) return null
  try {
    const view = o.decodePtr(win.getNativeWindowHandle())
    const nswin = o.sendP(view, o.sel('window'))
    if (!nswin) return null
    return (BigInt(o.sendU(nswin, o.sel('isOnActiveSpace'))) & 0xffn) !== 0n
  } catch {
    return null
  }
}

/** NSWindowAnimationBehaviorNone. */
const NO_ANIMATION = 2
/**
 * No macOS window animation when the window shows or hides: AppKit's own "pop" (the window grows from ~98 % and
 * shrinks back, moving a few points) played on top of the panel's grow and fold and made both look abrupt and jumpy.
 */
export async function noWindowAnimation(win: BrowserWindow): Promise<void> {
  if (process.platform !== 'darwin' || process.env.WATSON_FAKE_OS || win.isDestroyed()) return
  const o = await runtime()
  if (!o || win.isDestroyed()) return
  try {
    const nswin = o.sendP(o.decodePtr(win.getNativeWindowHandle()), o.sel('window'))
    if (nswin) o.setU(nswin, o.sel('setAnimationBehavior:'), NO_ANIMATION)
  } catch (e) {
    console.warn('[watson] could not turn off the window animation:', e instanceof Error ? e.message.slice(0, 120) : e)
  }
}
