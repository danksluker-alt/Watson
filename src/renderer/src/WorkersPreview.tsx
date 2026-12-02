// #workers: every AI's worker in every pose and idle activity, for design review (like #lights). No data, no IPC.
import { activityCaption, caption, lookOf, type Activity, type Pose } from '@shared/agentRoom'
import { Worker } from './components/Worker'

const POSES: Pose[] = ['grab', 'thinking', 'typing', 'handing', 'cheer', 'asking', 'waitingOnYou', 'stuck']
const ACTIVITIES: Activity[] = ['hello', 'gaming', 'reading', 'coffee', 'music', 'sleeping', 'away']
const AIS = ['claude-duet', 'claude', 'chatgpt', 'gemini', 'grok', 'perplexity', 'copilot', 'deepseek', 'le-chat']

function Sample({ id, pose, activity, at, done = 0 }: { id: string; pose: Pose; activity?: Activity; at?: number; done?: number }) {
  const say = activity ? activityCaption(activity) : caption(pose)
  return (
    <div className={`desk pose-${pose}${activity ? ` act-${activity}` : ' live'}`}>
      <div className="desk-scene">
        {say && (
          <span className={`desk-bubble${activity ? ' quiet' : ''}`}>
            <span>{say}</span>
          </span>
        )}
        <Worker pose={pose} activity={activity} look={lookOf(id)} live={!activity} now={at} done={done} />
      </div>
      <div className="desk-plate">
        <div className="desk-text">
          <span className="desk-name">{id}</span>
          <span className="desk-status">{activity ?? pose}</span>
        </div>
      </div>
    </div>
  )
}

/** A time today at that hour (the window's sky and the wall clock follow it). */
const today = (h: number) => {
  const d = new Date()
  d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0)
  return d.getTime()
}

export function WorkersPage() {
  return (
    <div className="home agents-page agent-room room-awake" style={{ padding: 20, background: '#101116', minHeight: '100vh' }}>
      <h3 className="agents-title">Working</h3>
      <div className="room-floor">
        {POSES.map((p, i) => (
          <Sample key={p} id={AIS[i % AIS.length]} pose={p} done={i} at={today(10 + i)} />
        ))}
      </div>
      <h3 className="agents-title">Idle</h3>
      <div className="room-floor">
        {ACTIVITIES.map((a, i) => (
          <Sample key={a} id={AIS[(i + 2) % AIS.length]} pose="idle" activity={a} done={i % 3} at={today(a === 'sleeping' ? 23 : a === 'hello' ? 7 : 12 + i * 1.5)} />
        ))}
      </div>
    </div>
  )
}
