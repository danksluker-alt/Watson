// #buddies: every buddy shape, eyes and extra at the sizes they're used (review page; scripts/look-buddies.mjs).
import { BUDDY_COLORS, BUDDY_EXTRAS, BUDDY_EYES, BUDDY_SHAPES, type BuddyLook } from '@shared/buddy'
import { Buddy } from './components/Buddy'

export function BuddiesPage() {
  const base = (i: number): BuddyLook => ({ style: 'buddy', shape: BUDDY_SHAPES[i % 5], color: BUDDY_COLORS[i % BUDDY_COLORS.length], eyes: BUDDY_EYES[i % 5], extra: BUDDY_EXTRAS[i % 6] })
  return (
    <div style={{ background: '#0b0b0d', minHeight: '100vh', padding: 20, display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'end' }}>
        {BUDDY_SHAPES.map((shape, i) => (
          <Buddy key={shape} look={{ ...base(i), shape, extra: 'none', eyes: 'dots' }} size={72} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'end' }}>
        {BUDDY_EYES.map((eyes, i) => (
          <Buddy key={eyes} look={{ ...base(i + 1), eyes, extra: 'none' }} size={72} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'end' }}>
        {BUDDY_EXTRAS.map((extra, i) => (
          <Buddy key={extra} look={{ ...base(i + 2), extra }} size={72} agentMark="Claude Duet" />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'end', background: '#000', padding: '6px 12px', borderRadius: 14, width: 'fit-content' }}>
        {BUDDY_SHAPES.map((shape, i) => (
          <Buddy key={shape} look={{ ...base(i + 3), shape }} size={20} />
        ))}
      </div>
    </div>
  )
}
