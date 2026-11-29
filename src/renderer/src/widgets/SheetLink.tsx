// The main panel's card for an answer that opened in the side sheet: a click slides it back in.
import type { SheetLink } from '@shared/types'
import { SideIcon } from '../components/RichIcons'
import { AgentMark } from './Delegation'

export function SheetLinkCard({ data }: { data: SheetLink }) {
  return (
    <button className="card sheet-link" onClick={() => window.watson.openSheet(data.id)} aria-label={`Show ${data.kind.toLowerCase()} on the right`}>
      <AgentMark name={data.provider} small />
      <span className="sheet-link-text">
        <span className="sheet-link-title">Opened on the right · {data.kind}</span>
        <span className="sheet-link-sub">From {data.provider} · free</span>
      </span>
      <SideIcon size={17} className="sheet-link-icon" />
    </button>
  )
}
