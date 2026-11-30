// Headphones that just connected, drawn here (not Apple's artwork): two earbuds (or over-ear
// headphones) as separate layers in a 3D scene that turns once and catches the light.
import type { AccessoryKind } from '@shared/types'

const shade = (id: string) => (
  <defs>
    <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#ffffff" />
      <stop offset="0.55" stopColor="#eef0f4" />
      <stop offset="1" stopColor="#b9bdc6" />
    </linearGradient>
    <radialGradient id={`${id}-tip`} cx="0.4" cy="0.35" r="0.7">
      <stop offset="0" stopColor="#d9dce2" />
      <stop offset="1" stopColor="#8d929c" />
    </radialGradient>
  </defs>
)

/** One earbud facing right; `pro` = short stem with a soft tip, else the longer stem. */
function Bud({ pro, id }: { pro: boolean; id: string }) {
  return (
    <svg viewBox="0 0 40 64" className="bud-svg" aria-hidden>
      {shade(id)}
      {pro && <ellipse cx="29" cy="15" rx="7" ry="8.5" fill={`url(#${id}-tip)`} />}
      <path d="M10 6c8-4 19-2 22 7 3 8-2 15-9 17-4 1-6 3-6 7v19c0 3-2 5-4.5 5S8 59 8 56V31C4 27 1 21 2 15 3 10 6 8 10 6z" fill={`url(#${id}-body)`} transform={pro ? 'translate(0 0) scale(1 0.86)' : undefined} />
      <ellipse cx="18" cy="14" rx="5" ry="3.2" fill="#2a2d33" opacity="0.85" />
      <rect x="11" y={pro ? 44 : 50} width="3" height="5" rx="1.5" fill="#9aa0aa" opacity="0.7" />
      <path d="M8 10c3-3 9-5 14-4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity="0.9" />
    </svg>
  )
}

function OverEar({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 64 64" className="max-svg" aria-hidden>
      {shade(id)}
      <path d="M12 34V26C12 14 21 6 32 6s20 8 20 20v8" stroke={`url(#${id}-body)`} strokeWidth="5" fill="none" strokeLinecap="round" />
      <rect x="6" y="30" width="15" height="24" rx="7" fill={`url(#${id}-body)`} />
      <rect x="43" y="30" width="15" height="24" rx="7" fill={`url(#${id}-body)`} />
      <rect x="17" y="33" width="4" height="18" rx="2" fill="#2a2d33" opacity="0.6" />
      <rect x="43" y="33" width="4" height="18" rx="2" fill="#2a2d33" opacity="0.6" />
    </svg>
  )
}

export function Earbuds({ kind }: { kind: AccessoryKind }) {
  const overEar = kind === 'airpods-max' || kind === 'headphones' || kind === 'beats'
  return (
    <div className="earbuds" data-kind={kind} aria-hidden>
      <div className="earbuds-stage">
        {overEar ? (
          <div className="bud solo">
            <OverEar id="eb-max" />
          </div>
        ) : (
          <>
            <div className="bud left">
              <Bud pro={kind === 'airpods-pro'} id="eb-l" />
            </div>
            <div className="bud right">
              <Bud pro={kind === 'airpods-pro'} id="eb-r" />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
