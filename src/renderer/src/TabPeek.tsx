// The notch's sideways peek (a timer, an AI at work, a song), drawn as the dashboard's tab. It copies the overlay's
// `.notch-peek` markup so the hand-over between the floating notch and the dashboard changes nothing on screen.
import type { LiveItem } from './pill'
import type { PartnerDoorState, UIState } from '@shared/types'
import { busyAgents } from '@shared/settle'
import { clockIn } from '@shared/dotMatrix'
import { notchDepth, notchFace } from '@shared/notchSize'
import { AgentMark, UnreadMark } from './widgets/Delegation'
import { SongCover } from './components/Cover'
import { Mascot } from './components/Mascot'
import { BatteryBars, BudsGlyph, DotClock, EqBars, WorkDots } from './components/Readouts'
import { TabDoors } from './TabDoors'

export function TabPeek({ item, st, face, realNotch, agents, doorSize }: { item: LiveItem; st: UIState; face: boolean; realNotch: boolean; agents: PartnerDoorState[]; doorSize: number }) {
  const rest = notchDepth(st.layout.bar).rest
  const doors = item.music && agents.length > 0
  const still = Boolean(st.faceStill)
  return (
    <span className={`notch-peek tab-peek${item.quiet ? ' quiet' : ''}`} aria-label={item.text}>
      <span className="peek-left">
        {item.icon === 'headphones' ? (
          <span className="pill-flash-icon headphones">
            <BudsGlyph />
          </span>
        ) : item.music ? (
          <>
            <SongCover app={item.music.app} title={item.music.title} last={st.lastSong} size={Math.min(18, rest - 6)} />
            {doors && <EqBars playing={item.music.playing} still={still} />}
          </>
        ) : item.agents?.length ? (
          item.unread ? <UnreadMark name={item.agents[0]} count={item.unread} /> : item.agents.slice(0, 2).map((a) => <AgentMark key={a} name={a} size={16} />)
        ) : (
          <span className="pill-timer-dot" />
        )}
      </span>
      {face && <span className="tab-peek-face"><Mascot finish={st.faceFinish ?? 'phosphor'} mood="rest" size={notchFace(rest)} still={still} trick={st.trick} /></span>}
      {item.music ? (
        <span className="peek-right-music">
          {!doors && <EqBars playing={item.music.playing} still={still} />}
          {doors && (
            <span className="door-row peek-doors">
              <TabDoors agents={agents} all={(st.partners ?? []).map((p) => p.id)} size={doorSize} busy={busyAgents(st)} />
            </span>
          )}
        </span>
      ) : (
        <span className="peek-right">
          {item.battery != null && <BatteryBars level={item.battery} />}
          {item.battery != null && (realNotch || item.quiet) ? null : item.tone === 'timer' && clockIn(item.peek ?? '') ? <DotClock text={clockIn(item.peek ?? '')!} /> : item.busy ? <WorkDots still={still} /> : item.unread ? <span className="peek-new"><i aria-hidden />{item.peek}</span> : item.peek}
        </span>
      )}
    </span>
  )
}
