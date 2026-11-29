// A file as a small chip (a hand-off's attachment, a confirmation) and its type badge.
import { sizeLabel, type FileKind } from '@shared/files'

const BADGE: Record<FileKind, string> = { pdf: 'PDF', doc: 'DOC', sheet: 'XLS', slides: 'KEY', image: 'IMG', text: 'TXT', code: 'CODE', archive: 'ZIP', audio: 'AUD', video: 'VID', other: 'FILE' }

export function KindBadge({ kind, large }: { kind: FileKind; large?: boolean }) {
  return (
    <span className={large ? 'kind-badge large' : 'kind-badge'} data-kind={kind} aria-hidden>
      {BADGE[kind]}
    </span>
  )
}

export function FileChip({ name, kind, size, state }: { name: string; kind: FileKind; size?: number; state?: 'ok' | 'failed' }) {
  return (
    <span className={`file-chip${state ? ` ${state}` : ''}`} title={name}>
      <KindBadge kind={kind} />
      <span className="file-chip-name">{name}</span>
      {size !== undefined && size > 0 && <span className="file-chip-size">{sizeLabel(size)}</span>}
    </span>
  )
}
