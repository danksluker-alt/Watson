// #buddies: every buddy type, finish, face and what it can wear, at the sizes they're used (review page).
import { BUDDY_FINISHES, BUDDY_GLASSES, BUDDY_HATS, BUDDY_TYPES, starterLook, TYPE_COLORS, type BuddyLook } from '@shared/buddy'
import { Buddy } from './components/Buddy'
import { AgentMark } from './components/AgentMark'
import { PARTNER_IDS, PARTNERS } from '@shared/partner'

const row = { display: 'flex', gap: 14, alignItems: 'end', flexWrap: 'wrap' } as const

export function BuddiesPage() {
  const base = (i: number): BuddyLook => {
    const type = BUDDY_TYPES[i % BUDDY_TYPES.length]
    return { ...starterLook('x'), style: 'buddy', type, color: TYPE_COLORS[type] }
  }
  return (
    <div style={{ background: '#0b0b0d', minHeight: '100vh', padding: 20, display: 'grid', gap: 18 }}>
      <div style={row}>
        {PARTNER_IDS.map((id) => (
          <AgentMark key={id} name={PARTNERS[id].mark} size={72} />
        ))}
        {PARTNER_IDS.map((id) => (
          <Buddy key={id + 'b'} look={{ ...starterLook(id), style: 'buddy' }} size={72} agentMark={PARTNERS[id].mark} />
        ))}
      </div>
      {BUDDY_FINISHES.map((finish) => (
        <div key={finish} style={row}>
          {BUDDY_TYPES.map((t, i) => (
            <Buddy key={t} look={{ ...base(i), finish }} size={56} />
          ))}
        </div>
      ))}
      <div style={row}>
        {BUDDY_HATS.map((hat, i) => (
          <Buddy key={hat} look={{ ...base(i + 3), hat, face: 'mouth' }} size={64} />
        ))}
        {BUDDY_GLASSES.map((glasses, i) => (
          <Buddy key={glasses} look={{ ...base(i + 8), glasses }} size={64} />
        ))}
        <Buddy look={{ ...base(4), headphones: true, bowTie: true, accessoryColor: '#E5484D' }} size={64} />
        <Buddy look={{ ...base(5) }} size={64} state="working" />
      </div>
      <div style={{ ...row, gap: 10, background: '#000', padding: '6px 12px', borderRadius: 14, width: 'fit-content' }}>
        {BUDDY_TYPES.map((t, i) => (
          <Buddy key={t} look={{ ...base(i), finish: BUDDY_FINISHES[i % 4] }} size={20} />
        ))}
      </div>
    </div>
  )
}
