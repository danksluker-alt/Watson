// #buddies: every buddy shape, texture, eyes, eye colour and extra at the sizes they're used (review page).
import { BUDDY_COLORS, BUDDY_EXTRAS, BUDDY_EYE_COLORS, BUDDY_EYES, BUDDY_SHAPES, BUDDY_TEXTURES, type BuddyLook } from '@shared/buddy'
import { Buddy } from './components/Buddy'
import { AgentMark } from './components/AgentMark'
import { PARTNER_IDS, PARTNERS } from '@shared/partner'

const row = { display: 'flex', gap: 14, alignItems: 'end', flexWrap: 'wrap' } as const

export function BuddiesPage() {
  const base = (i: number): BuddyLook => ({
    style: 'buddy',
    shape: BUDDY_SHAPES[i % BUDDY_SHAPES.length],
    color: BUDDY_COLORS[i % BUDDY_COLORS.length],
    eyes: BUDDY_EYES[i % BUDDY_EYES.length],
    extra: 'none',
    texture: 'plain',
    eyeColor: 'auto',
  })
  // The owner's examples: grey pebble, blue triangle, orange cloud, black ball, green capsule, brown blob.
  const examples: BuddyLook[] = [
    { ...base(0), shape: 'pebble', color: '#7A7A7A', eyes: 'pills' },
    { ...base(0), shape: 'triangle', color: '#3B82F6', eyes: 'pills' },
    { ...base(0), shape: 'cloud', color: '#F0732E', eyes: 'slant' },
    { ...base(0), shape: 'ball', color: '#111113', eyes: 'slant', texture: 'glossy' },
    { ...base(0), shape: 'capsule', color: '#5BC77B', eyes: 'pills' },
    { ...base(0), shape: 'blob', color: '#8B6540', eyes: 'slant' },
  ]
  return (
    <div style={{ background: '#0b0b0d', minHeight: '100vh', padding: 20, display: 'grid', gap: 18 }}>
      <div style={row}>
        {PARTNER_IDS.map((id) => (
          <AgentMark key={id} name={PARTNERS[id].mark} size={72} />
        ))}
        {PARTNER_IDS.map((id) => (
          <AgentMark key={id + 's'} name={PARTNERS[id].mark} size={20} />
        ))}
      </div>
      <div style={{ ...row, background: '#fff', padding: 14, borderRadius: 16, width: 'fit-content' }}>
        {examples.map((l, i) => (
          <Buddy key={i} look={l} size={72} />
        ))}
      </div>
      <div style={row}>
        {BUDDY_SHAPES.map((shape, i) => (
          <Buddy key={shape} look={{ ...base(i), shape, eyes: 'pills' }} size={64} />
        ))}
      </div>
      {BUDDY_TEXTURES.map((texture) => (
        <div key={texture} style={row}>
          {['#3B82F6', '#F0732E', '#5BC77B', '#7A7A7A', '#111113', '#F23BB5'].map((color, i) => (
            <Buddy key={color} look={{ ...base(i * 3 + 1), color, texture, eyes: 'slant' }} size={64} />
          ))}
        </div>
      ))}
      <div style={row}>
        {BUDDY_EYES.map((eyes, i) => (
          <Buddy key={eyes} look={{ ...base(i + 1), eyes, texture: 'glossy' }} size={64} />
        ))}
      </div>
      <div style={row}>
        {BUDDY_EYE_COLORS.map((eyeColor, i) => (
          <Buddy key={eyeColor} look={{ ...base(2), shape: 'ball', color: '#111113', eyes: i % 2 ? 'pills' : 'dots', eyeColor, texture: 'glossy' }} size={56} />
        ))}
      </div>
      <div style={row}>
        {BUDDY_EXTRAS.map((extra, i) => (
          <Buddy key={extra} look={{ ...base(i + 2), extra, texture: 'plush' }} size={64} agentMark="Claude Duet" />
        ))}
      </div>
      <div style={{ ...row, gap: 10, background: '#000', padding: '6px 12px', borderRadius: 14, width: 'fit-content' }}>
        {BUDDY_SHAPES.map((shape, i) => (
          <Buddy key={shape} look={{ ...base(i + 3), shape, texture: BUDDY_TEXTURES[i % 4] }} size={20} />
        ))}
      </div>
    </div>
  )
}
