// Files and pictures for a question typed in the dashboard's Conversation or Watson on the side: dragged in from Finder
// (or a screenshot's thumbnail), or pasted (⌘V after a screenshot to the clipboard). Shown as chips with ×; sent with
// the words through `askFiles`, the same way as files dropped on the notch.
import { useState, type ClipboardEvent, type DragEvent } from 'react'
import { kindOf } from '@shared/files'
import { FileChip } from './components/FileChip'

export type Attached = { path: string; name: string }

/** A file from a drop or a paste: its own path, else (a picture out of an app, a screenshot on the clipboard) saved. */
async function pathOf(f: File): Promise<string | null> {
  const p = window.watson.files.pathFor(f)
  if (p) return p
  if (!f.size) return null
  const name = f.name && f.name !== 'image.png' ? f.name : `Pasted ${f.type.includes('png') ? 'picture.png' : f.type.includes('jpeg') ? 'picture.jpg' : 'file'}`
  return window.watson.dropData(name, await f.arrayBuffer()).catch(() => null)
}

export function useAttach(max = 5) {
  const [files, setFiles] = useState<Attached[]>([])
  const [over, setOver] = useState(false)
  const add = async (list: File[]) => {
    const got: Attached[] = []
    for (const f of list) {
      const p = await pathOf(f)
      if (p) got.push({ path: p, name: p.split('/').pop() ?? f.name })
    }
    if (got.length) setFiles((cur) => [...cur, ...got].filter((x, i, a) => a.findIndex((y) => y.path === x.path) === i).slice(0, max))
    return got.length
  }
  const dropProps = {
    // A drop target inside the page (the Files page's own drop area) handled it already: never a second copy here.
    onDragOver: (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      if (!over) setOver(true)
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      setOver(false)
      const list = Array.from(e.dataTransfer.files)
      void (async () => {
        const n = await add(list)
        // A screenshot dragged from its floating thumbnail isn't a file yet: the one just saved stands in for it.
        if (!n) {
          const shot = await window.watson.lastScreenshot().catch(() => null)
          if (shot) setFiles((cur) => [...cur.filter((f) => f.path !== shot), { path: shot, name: shot.split('/').pop() ?? 'Screenshot' }].slice(0, max))
        }
      })()
    },
  }
  /** On the text box: a pasted picture or file becomes a chip (pasted words stay words). */
  const onPaste = (e: ClipboardEvent) => {
    const list = Array.from(e.clipboardData.files)
    if (!list.length) return
    e.preventDefault()
    void add(list)
  }
  const remove = (path: string) => setFiles((cur) => cur.filter((f) => f.path !== path))
  const clear = () => setFiles([])
  return { files, over, dropProps, onPaste, remove, clear }
}

export function AttachChips({ files, onRemove }: { files: Attached[]; onRemove: (path: string) => void }) {
  if (!files.length) return null
  return (
    <div className="attach-chips">
      {files.map((f) => (
        <span key={f.path} className="attach-chip">
          <FileChip name={f.name} kind={kindOf(f.name)} />
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(f.path)}>
            ×
          </button>
        </span>
      ))}
    </div>
  )
}

/** What's sent when only files were added: a plain request to look at them. */
export const askText = (text: string, files: Attached[]) => text.trim() || (files.length ? (files.length === 1 ? 'Take a look at this.' : 'Take a look at these.') : '')
