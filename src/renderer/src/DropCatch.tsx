import { useEffect } from 'react'

/**
 * The drop catcher's page: an invisible sheet (1% drawn, so macOS counts it as there) over the island's area that takes any
 * file dragged onto it. Where it's held is sent along so the island lights the half under it; the drop sends the files'
 * paths (or, for a promised screenshot or a picture out of an app, its bytes saved by Watson first).
 */
export function DropCatch() {
  useEffect(() => {
    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
    let last = 0
    const over = (e: DragEvent) => {
      if (!e.dataTransfer) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      const now = Date.now()
      if (now - last > 50) {
        last = now
        window.watson.dropCatchOver(e.screenX)
      }
    }
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) window.watson.dropCatchOver(null)
    }
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer) return
      e.preventDefault()
      window.watson.dropStarted()
      const x = e.screenX
      const files = Array.from(e.dataTransfer.files)
      void (async () => {
        const paths: string[] = []
        for (const f of files) {
          const p = window.watson.files.pathFor(f)
          if (p) paths.push(p)
          else if (f.size > 0) {
            const saved = await window.watson.dropData(f.name || 'Dropped image.png', await f.arrayBuffer()).catch(() => null)
            if (saved) paths.push(saved)
          }
        }
        window.watson.dropCatchDrop(paths, x)
      })()
    }
    window.addEventListener('dragenter', over)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', over)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return <div aria-hidden style={{ position: "fixed", inset: 0, background: "rgba(0, 0, 0, 0.01)" }} />
}
