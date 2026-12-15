'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { table: 'вибростол', fell: 'упал!', falls: 'падений', water: 'вода', flood: 'затопление', float: 'поплавок', flap: 'заслонка', rain: 'дождь', screen: 'Экран' },
  kk: { table: 'діріл үстелі', fell: 'құлады!', falls: 'құлау', water: 'су', flood: 'су басу', float: 'қалтқы', flap: 'қақпақ', rain: 'жаңбыр', screen: 'Экран' },
  en: { table: 'shake table', fell: 'fell!', falls: 'falls', water: 'water', flood: 'flood', float: 'float', flap: 'flap', rain: 'rain', screen: 'Screen' },
}

const LIGHT: Record<string, string> = { red: '#e63946', orange: '#f4a261', green: '#2a9d8f', blue: '#219ebc', yellow: '#ffd166', white: '#f8f9fa', off: '#adb5bd' }

type F = { drive?: string; table?: number; theta?: number; fallen?: boolean; h?: number; b?: number; braced?: boolean; level?: number; wave?: number; flap?: number; floatAt?: number; floodAt?: number; raining?: boolean; light?: string; screen?: string; falls?: number }

/** Shake table with a rocking building, or a dam with water, a float and a flap. */
export default function CityView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const W = 520
  const H = 260
  if (f.drive === 'flood') {
    const cm = 14
    const y = (v: number) => 220 - v * cm
    const flap = f.flap ?? 0
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label="dam">
        {f.raining && Array.from({ length: 24 }, (_, i) => <line key={i} x1={20 + i * 9} y1={10 + (i % 3) * 8} x2={16 + i * 9} y2={24 + (i % 3) * 8} stroke="#219ebc" strokeOpacity={0.6} />)}
        {/* reservoir */}
        <rect x={20} y={y(f.level ?? 0)} width={240} height={220 - y(f.level ?? 0)} fill="#219ebc" fillOpacity={0.45} />
        <line x1={20} y1={y(f.floodAt ?? 12)} x2={500} y2={y(f.floodAt ?? 12)} stroke="#d00000" strokeDasharray="5 4" />
        <text x={498} y={y(f.floodAt ?? 12) - 4} fontSize={11} textAnchor="end" fill="#d00000">
          {t.flood} {f.floodAt} см
        </text>
        <line x1={20} y1={y(f.floatAt ?? 6)} x2={262} y2={y(f.floatAt ?? 6)} stroke="currentColor" strokeOpacity={0.4} strokeDasharray="2 3" />
        {/* float on a lever with the tilt sensor */}
        <line x1={120} y1={y(f.wave ?? 0) - 4} x2={60} y2={y(f.floatAt ?? 6) - 30} stroke="#495057" strokeWidth={2} />
        <ellipse cx={120} cy={y(f.wave ?? 0) - 4} rx={14} ry={7} fill="#ffd166" stroke="#495057" />
        <rect x={50} y={y(f.floatAt ?? 6) - 40} width={22} height={14} rx={2} fill="#6c757d" />
        <text x={120} y={y(f.wave ?? 0) - 16} fontSize={10} textAnchor="middle" fill="currentColor">
          {t.float}
        </text>
        {/* dam and flap */}
        <rect x={262} y={y(13)} width={18} height={220 - y(13)} fill="#8d99ae" />
        <g transform={`translate(262 ${y(1.5)}) rotate(${-flap})`}>
          <rect x={0} y={-2} width={34} height={6} fill="#495057" />
        </g>
        <text x={290} y={y(1.5) + 26} fontSize={11} fill="currentColor">
          {t.flap} {Math.round(flap)}°
        </text>
        {/* the city */}
        {[330, 370, 410, 450].map((x, i) => (
          <rect key={x} x={x} y={220 - 30 - (i % 2) * 18} width={28} height={30 + (i % 2) * 18} fill="#ced4da" stroke="#495057" />
        ))}
        <rect x={0} y={220} width={W} height={6} fill="#6c757d" />
        <text x={24} y={H - 12} fontSize={12} fill="currentColor">
          {t.water}: {(f.level ?? 0).toFixed(1)} см
        </text>
        <circle cx={W - 20} cy={20} r={9} fill={LIGHT[f.light ?? 'off'] ?? '#adb5bd'} stroke="#495057" />
        {f.screen ? (
          <text x={W - 36} y={24} fontSize={12} textAnchor="end" fill="currentColor">
            {t.screen}: {f.screen}
          </text>
        ) : null}
      </svg>
    )
  }
  const S = 4
  const tx = 260 + (f.table ?? 0) * 12
  const h = (f.h ?? 20) * S
  const b = (f.b ?? 8) * S
  const th = f.fallen ? 80 : (f.theta ?? 0)
  const pivotX = th >= 0 ? tx + b / 2 : tx - b / 2
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label="shake table">
      <rect x={0} y={236} width={W} height={24} fill="#6c757d" />
      <rect x={tx - 110} y={222} width={220} height={14} rx={3} fill="#adb5bd" stroke="#495057" />
      <text x={tx} y={252} fontSize={11} textAnchor="middle" fill="#fff">
        {t.table}
      </text>
      <g transform={`rotate(${th} ${pivotX} 222)`}>
        <rect x={tx - b / 2} y={222 - h} width={b} height={h} fill="#e9ecef" stroke="#343a40" strokeWidth={1.5} />
        {Array.from({ length: Math.max(1, Math.round(h / 40)) }, (_, i) => (
          <line key={i} x1={tx - b / 2} y1={222 - (i + 1) * (h / Math.max(1, Math.round(h / 40)))} x2={tx + b / 2} y2={222 - (i + 1) * (h / Math.max(1, Math.round(h / 40)))} stroke="#343a40" strokeOpacity={0.4} />
        ))}
        {f.braced && (
          <g stroke="#e76f51" strokeWidth={1.5}>
            <line x1={tx - b / 2} y1={222} x2={tx + b / 2} y2={222 - h} />
            <line x1={tx + b / 2} y1={222} x2={tx - b / 2} y2={222 - h} />
          </g>
        )}
      </g>
      {f.fallen && (
        <text x={W / 2} y={30} fontSize={16} textAnchor="middle" fill="#d00000">
          {t.fell}
        </text>
      )}
      <text x={12} y={20} fontSize={12} fill="currentColor">
        {t.falls}: {f.falls ?? 0}
      </text>
    </svg>
  )
}
