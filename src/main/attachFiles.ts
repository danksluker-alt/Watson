// "Send my resume to Claude": which file is meant. The Files library first, then Spotlight; a clear
// best match is used (and shown on the confirmation before anything is sent), otherwise the file
// picker opens on the likeliest folder. Never a silent guess.
import os from 'node:os'
import path from 'node:path'
import { attachProblem, pickerFilters, queryWords, resolveFile, suggestCategory, type AttachedFile, type Candidate } from '@shared/files'
import { attachedFile, type FileLibrary, type PickOptions } from './library'
import { findFiles } from './tools/files'

type Deps = { library: FileLibrary; pick: (o: PickOptions) => Promise<string[]> }

const expand = (p: string) => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p)

/** Spotlight candidates for a request's words (documents only). */
async function spotlight(query: string): Promise<Candidate[]> {
  const words = queryWords(query)
  if (!words.length) return []
  let found = await findFiles(words.join(' '), 10).catch(() => [])
  if (!found.length && words.length > 1) found = await findFiles(words.sort((a, b) => b.length - a.length)[0], 10).catch(() => [])
  return found.filter((f) => f.kind !== 'folder' && f.kind !== 'app').map((f) => ({ name: f.name, path: f.path, modified: f.modified, source: 'spotlight' as const }))
}

export type Resolved = { files: AttachedFile[]; notes: string[] }

export async function resolveAttachments(names: string[], deps: Deps): Promise<Resolved> {
  const files: AttachedFile[] = []
  const notes: string[] = []
  for (const raw of names.map((n) => n.trim()).filter(Boolean).slice(0, 5)) {
    let p: string | null = null
    const direct = expand(raw)
    if (path.isAbsolute(direct) && attachedFile(direct)) p = direct
    if (!p) {
      const r = resolveFile(raw, deps.library.candidates(), await spotlight(raw))
      if (r.pick) p = r.pick.path
      else {
        const picked = await deps.pick({
          title: r.why === 'ambiguous' ? `Which file is ${raw.replace(/^my /i, 'your ')}?` : `Choose ${raw.replace(/^my /i, 'your ')}`,
          defaultPath: r.options[0] ? path.dirname(r.options[0].path) : path.join(os.homedir(), 'Documents'),
          filters: pickerFilters(raw),
        })
        if (!picked[0]) throw new Error(`No file was picked for “${raw}”, so nothing was sent.`)
        p = picked[0]
        // Kept in the Files library, so next time "my resume" finds it without asking.
        if (!deps.library.candidates().some((c) => c.path === p)) {
          const cat = suggestCategory(path.basename(p), p, deps.library.categories)
          const { added } = deps.library.add([p], cat || undefined)
          if (added[0]) notes.push(`${added[0].name} is now in the Files library under ${added[0].category}.`)
        }
      }
    }
    const a = attachedFile(p)
    if (!a) throw new Error(`I couldn't open “${path.basename(p)}”, so nothing was sent.`)
    const problem = attachProblem(a)
    if (problem) throw new Error(`${problem} Nothing was sent.`)
    if (!files.some((f) => f.path === a.path)) files.push({ name: a.name, path: a.path, size: a.size, kind: a.kind })
  }
  return { files, notes }
}
