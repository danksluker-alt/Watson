// "Can you…": what Watson can do on this Mac right now, with a one-tap fix for anything that needs setup.
import type { CapabilitiesData, CapabilityItem } from '@shared/types'
import { Check } from '../components/Icons'

function fix(item: CapabilityItem) {
  if (!item.fix) return
  if (item.fix === 'settings') window.watson.openSettings()
  else window.watson.openPrivacyPane(item.fix)
}

export function CapabilitiesCard({ data }: { data: CapabilitiesData }) {
  return (
    <div className="card caps-card">
      {data.items.map((i) => (
        <div key={i.id} className={`caps-row${i.ok ? ' ok' : ''}`} data-cap={i.id}>
          <span className="caps-mark">{i.ok ? <Check size={10} /> : null}</span>
          <span className="caps-text">
            <span className="caps-name">{i.name}</span>
            <span className="caps-detail">{i.detail}</span>
          </span>
          {!i.ok && i.fix && (
            <button className="btn small caps-fix" onClick={() => fix(i)}>
              Set up
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
