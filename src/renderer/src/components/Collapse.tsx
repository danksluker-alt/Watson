// A box that opens and closes by growing to its height and back (fades with it), instead of popping in
// and out. With Reduce Motion it only fades.
import type { ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

const EASE = [0.22, 1, 0.36, 1] as const

export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const still = useReducedMotion()
  if (still)
    return (
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="collapse" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    )
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className="collapse"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1, transition: { height: { duration: 0.28, ease: EASE }, opacity: { duration: 0.2, delay: 0.04 } } }}
          exit={{ height: 0, opacity: 0, transition: { height: { duration: 0.22, ease: EASE }, opacity: { duration: 0.12 } } }}
          style={{ overflow: 'hidden' }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
