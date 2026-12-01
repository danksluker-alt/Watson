// #workers: every AI's worker in every pose, for design review (like #lights). No data, no IPC.
import { caption, lookOf, type Pose } from '@shared/agentRoom'
import { Worker } from './components/Worker'

const POSES: Pose[] = ['idle', 'grab', 'thinking', 'typing', 'handing', 'cheer', 'asking', 'waitingOnYou', 'stuck']
const AIS = ['claude-duet', 'claude', 'chatgpt', 'gemini', 'grok', 'perplexity', 'copilot', 'deepseek', 'le-chat']

export function WorkersPage() {
  return (
    <div className="home agents-page" style={{ padding: 20, background: '#101116', minHeight: '100vh' }}>
      <div className="room-floor">
        {POSES.map((p, i) => (
          <div key={p} className={`desk pose-${p}${p === 'idle' ? '' : ' live'}`}>
            <div className="desk-scene">
              {caption(p) && <span className="desk-bubble">{caption(p)}</span>}
              <Worker pose={p} look={lookOf(AIS[i])} live={p !== 'idle'} />
            </div>
            <div className="desk-plate">
              <div className="desk-text">
                <span className="desk-name">{AIS[i]}</span>
                <span className="desk-status">{p}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
