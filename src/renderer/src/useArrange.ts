// Hold an agent in the notch (a moment) and slide it sideways to put it somewhere else in the row: it lifts and wiggles,
// the others hop out of the way as it passes them, every one shows its key (Option+2 for the first…), and letting go
// saves the new order (and so the keys). A quick click is still a click. Used by the notch's doors and the dashboard tab.
import { useEffect, useRef, useState } from 'react'

const HOLD_MS = 280

export function useArrange(ids: string[], save: (ids: string[]) => void) {
  const [order, setOrder] = useState(ids)
  const [lifted, setLifted] = useState<string | null>(null)
  const st = useRef<{ id: string; timer: ReturnType<typeof setTimeout> | null; on: boolean; row: HTMLElement | null; pointer: number; el: HTMLElement } | null>(null)
  const key = ids.join()
  useEffect(() => {
    if (!lifted) setOrder(ids)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const orderRef = useRef(order)
  orderRef.current = order

  const move = (e: PointerEvent) => {
    const s = st.current
    if (!s?.on || !s.row) return
    // The slot whose middle is nearest the pointer is where it goes. Measured where each slot is laid out (offsetLeft),
    // not where it's drawn mid-slide, so a quick move lands where the pointer is.
    const slots = [...s.row.querySelectorAll<HTMLElement>('[data-door]')]
    const parent = (slots[0]?.offsetParent as HTMLElement | null) ?? s.row
    const x = e.clientX - parent.getBoundingClientRect().left
    let best = -1
    let bestD = Infinity
    slots.forEach((el, i) => {
      const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - x)
      if (d < bestD) {
        bestD = d
        best = i
      }
    })
    const cur = orderRef.current
    const from = cur.indexOf(s.id)
    if (best < 0 || best === from) return
    const next = cur.filter((x) => x !== s.id)
    next.splice(best, 0, s.id)
    setOrder(next)
  }
  const end = () => {
    const s = st.current
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    if (!s) return
    if (s.timer) clearTimeout(s.timer)
    try {
      s.el.releasePointerCapture(s.pointer)
    } catch {
      /* already released */
    }
    if (s.on) {
      setLifted(null)
      if (orderRef.current.join() !== key) save(orderRef.current)
      // The click that follows a drag isn't a click.
      const stop = (ev: Event) => {
        ev.stopPropagation()
        ev.preventDefault()
      }
      window.addEventListener('click', stop, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 50)
    }
    st.current = null
  }
  /** Spread on each door: a hold lifts it; the row is the element with `data-door-row`. */
  const press = (id: string) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const el = e.currentTarget
    st.current = {
      id,
      on: false,
      row: el.closest<HTMLElement>('[data-door-row]'),
      pointer: e.pointerId,
      el,
      timer: setTimeout(() => {
        const s = st.current
        if (!s) return
        s.on = true
        s.timer = null
        try {
          el.setPointerCapture(s.pointer)
        } catch {
          /* fine without */
        }
        setLifted(id)
      }, HOLD_MS),
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  useEffect(() => () => end(), []) // eslint-disable-line react-hooks/exhaustive-deps
  return { order, lifted, press }
}
