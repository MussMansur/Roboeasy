'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { tokens: 'жетонов', hand: 'рука', sensor: 'датчик движения', screen: 'Экран' },
  kk: { tokens: 'жетон', hand: 'қол', sensor: 'қозғалыс датчигі', screen: 'Экран' },
  en: { tokens: 'tokens', hand: 'hand', sensor: 'motion sensor', screen: 'Screen' },
}

const LIGHT: Record<string, string> = { red: '#e63946', orange: '#f4a261', green: '#2a9d8f', blue: '#219ebc', yellow: '#ffd166', white: '#f8f9fa', off: '#adb5bd' }

type F = { wheel?: number; mech?: string; slots?: number; hand?: number; tokens?: number; light?: string; screen?: string; running?: boolean }

/** The dispenser: a token tube over a slotted wheel (or a pusher), the hub light and the visitor’s hand. */
export default function WorkshopView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const W = 480
  const H = 240
  const cx = 150
  const cy = 130
  const slots = f.slots ?? 4
  const hand = Math.min(30, f.hand ?? 30)
  const hx = 300 + hand * 5
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label="dispenser">
      {/* tube with tokens */}
      <rect x={cx - 16} y={20} width={32} height={70} fill="none" stroke="currentColor" strokeOpacity={0.5} />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={cx - 12} y={74 - i * 14} width={24} height={10} rx={3} fill="#ffd166" stroke="#495057" />
      ))}
      {f.mech === 'pusher' ? (
        <g transform={`translate(${cx} ${cy}) rotate(${f.wheel ?? 0})`}>
          <circle r={30} fill="#ced4da" stroke="#495057" />
          <rect x={0} y={-4} width={30} height={8} fill="#495057" />
        </g>
      ) : (
        <g transform={`translate(${cx} ${cy}) rotate(${f.wheel ?? 0})`}>
          <circle r={34} fill="#ced4da" stroke="#495057" />
          {Array.from({ length: slots }, (_, i) => (
            <rect key={i} x={20} y={-6} width={16} height={12} fill="#f8f9fa" stroke="#495057" transform={`rotate(${(360 / slots) * i + 45})`} />
          ))}
        </g>
      )}
      {/* tray */}
      <path d={`M ${cx - 50} 200 L ${cx + 50} 200 L ${cx + 40} 220 L ${cx - 40} 220 Z`} fill="#adb5bd" />
      <text x={cx} y={214} fontSize={12} textAnchor="middle" fill="#212529">
        {f.tokens ?? 0} {t.tokens}
      </text>
      {/* hub light and screen */}
      <rect x={230} y={40} width={50} height={36} rx={6} fill="#f8f9fa" stroke="#495057" />
      <circle cx={255} cy={58} r={9} fill={LIGHT[f.light ?? 'off'] ?? '#adb5bd'} />
      {f.screen ? (
        <text x={255} y={96} fontSize={12} textAnchor="middle" fill="currentColor">
          {t.screen}: {f.screen}
        </text>
      ) : null}
      {/* motion sensor and hand */}
      <rect x={282} y={120} width={16} height={22} fill="#6c757d" />
      <text x={290} y={160} fontSize={10} textAnchor="middle" fill="currentColor">
        {t.sensor}
      </text>
      <g opacity={hand >= 30 ? 0.25 : 1}>
        <rect x={hx} y={116} width={40} height={28} rx={12} fill="#f4a261" stroke="#495057" />
        <text x={hx + 20} y={110} fontSize={10} textAnchor="middle" fill="currentColor">
          {t.hand} {hand < 30 ? `${hand} см` : ''}
        </text>
      </g>
    </svg>
  )
}
