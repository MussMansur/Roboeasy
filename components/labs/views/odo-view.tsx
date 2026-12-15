'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { real: 'робот', est: 'оценка программы', base: 'база', ice: 'скользко', wall: 'стена', line: 'линия', lost: 'гироскоп потерян', none: 'нет оценки (x, y)', screen: 'Экран' },
  kk: { real: 'робот', est: 'бағдарлама бағалауы', base: 'база', ice: 'тайғақ', wall: 'қабырға', line: 'сызық', lost: 'гироскоп жоғалды', none: 'бағалау жоқ (x, y)', screen: 'Экран' },
  en: { real: 'robot', est: 'program estimate', base: 'base', ice: 'slippery', wall: 'wall', line: 'line', lost: 'gyro lost', none: 'no estimate (x, y)', screen: 'Screen' },
}

type F = { x?: number; y?: number; head?: number; ex?: number | null; ey?: number | null; eh?: number | null; slip?: { x0: number; x1: number; side?: string; dir?: number }[]; lines?: number[]; wall?: number | null; lost?: boolean; screen?: string }

/** Top view of the floor: true robot (body and heading) vs the program's estimate (diamond). 1 px = 2.5 mm. */
export default function OdoView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const W = 560
  const H = 300
  const S = 0.4
  const ox = 90
  const oy = H / 2
  const px = (x: number) => ox + x * S
  const py = (y: number) => oy - y * S
  const x = f.x ?? 0
  const y = f.y ?? 0
  const has = f.ex !== null && f.ex !== undefined
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label="odometry map">
      {/* grid every 100 mm */}
      {Array.from({ length: 13 }, (_, i) => (i - 2) * 100).map((g) => (
        <line key={`v${g}`} x1={px(g)} y1={0} x2={px(g)} y2={H} stroke="currentColor" strokeOpacity={g === 0 ? 0.35 : 0.08} />
      ))}
      {Array.from({ length: 7 }, (_, i) => (i - 3) * 100).map((g) => (
        <line key={`h${g}`} x1={0} y1={py(g)} x2={W} y2={py(g)} stroke="currentColor" strokeOpacity={g === 0 ? 0.35 : 0.08} />
      ))}
      {(f.slip ?? []).map((z, i) => (
        <g key={i}>
          <rect x={px(Math.max(-220, z.x0))} y={z.side === 'right' ? oy : 0} width={(Math.min(1150, z.x1) - Math.max(-220, z.x0)) * S} height={z.side === 'left' || z.side === 'right' ? H / 2 : H} fill="#a2d2ff" fillOpacity={0.35} />
          <text x={px(Math.max(-220, z.x0)) + 4} y={14} fontSize={11} fill="#1d3557">
            {t.ice}
            {z.dir === 1 ? ' →' : ''}
          </text>
        </g>
      ))}
      {(f.lines ?? []).map((lx) => (
        <rect key={lx} x={px(lx) - 4} y={0} width={8} height={H} fill="#111" />
      ))}
      {f.wall !== null && f.wall !== undefined && <rect x={px(f.wall)} y={0} width={10} height={H} fill="#8d6e63" />}
      <circle cx={px(0)} cy={py(0)} r={8} fill="none" stroke="#2a9d8f" strokeWidth={3} />
      <text x={px(0) - 10} y={py(0) + 24} fontSize={11} fill="#2a9d8f">
        {t.base}
      </text>
      {/* true robot */}
      <g transform={`translate(${px(x)} ${py(y)}) rotate(${-(f.head ?? 0)})`}>
        <rect x={-30 * S * 2} y={-70 * S} width={120 * S} height={140 * S} rx={6} fill="#ffd166" stroke="#333" />
        <line x1={0} y1={0} x2={70 * S} y2={0} stroke="#d00000" strokeWidth={3} />
      </g>
      {has && <polygon points={`${px(f.ex!)},${py(f.ey ?? 0) - 9} ${px(f.ex!) + 9},${py(f.ey ?? 0)} ${px(f.ex!)},${py(f.ey ?? 0) + 9} ${px(f.ex!) - 9},${py(f.ey ?? 0)}`} fill="none" stroke="#7b2cbf" strokeWidth={2.5} />}
      <text x={10} y={H - 28} fontSize={12} fill="currentColor">
        {t.real}: x {Math.round(x)}, y {Math.round(y)}, h {Math.round(f.head ?? 0)}°
      </text>
      <text x={10} y={H - 10} fontSize={12} fill="#7b2cbf">
        {has ? `◇ ${t.est}: x ${Math.round(f.ex!)}, y ${Math.round(f.ey ?? 0)}${f.eh !== null && f.eh !== undefined ? `, h ${Math.round(f.eh)}°` : ''}` : t.none}
      </text>
      {f.lost && (
        <text x={W - 10} y={H - 10} fontSize={12} textAnchor="end" fill="#d00000">
          {t.lost}
        </text>
      )}
      {f.screen ? (
        <text x={W - 10} y={20} fontSize={13} textAnchor="end" fill="currentColor">
          {t.screen}: {f.screen}
        </text>
      ) : null}
    </svg>
  )
}
