'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { pan: 'чаша датчика', force: 'датчик', pressed: 'нажат', obj: 'на предмете', jam: 'упор', drop: 'выпал!', carry: 'перенос', screen: 'Экран', arm: 'плечо', g: 'г' },
  kk: { pan: 'датчик табағы', force: 'датчик', pressed: 'басылған', obj: 'затта', jam: 'тірек', drop: 'түсті!', carry: 'тасымал', screen: 'Экран', arm: 'иін', g: 'г' },
  en: { pan: 'sensor pan', force: 'sensor', pressed: 'pressed', obj: 'on the object', jam: 'stop', drop: 'dropped!', carry: 'carry', screen: 'Screen', arm: 'arm', g: 'g' },
}

type F = { mode?: string; x?: number; gap?: number; settle?: number; force?: number; fObj?: number; pressed?: boolean; mass?: number; pad?: string; arm?: number; lever?: boolean; jam?: number | null; dropped?: boolean; hold?: boolean; screen?: string }

/** The force sensor: a scale pan, or a worm-driven jaw closing on an elastic object (1 mm = 12 px). */
export default function GripView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const W = 560
  const H = 260
  const S = 12
  const readout = (
    <g>
      <text x={16} y={24} fontSize={13} fill="currentColor">
        {t.force}: {(f.force ?? 0).toFixed(2)} Н · {f.pressed ? `✓ ${t.pressed}` : '—'}
      </text>
      {f.screen ? (
        <text x={W - 16} y={24} fontSize={13} textAnchor="end" fill="currentColor">
          {t.screen}: {f.screen}
        </text>
      ) : null}
    </g>
  )
  if (f.mode === 'scale') {
    const m = f.mass ?? 0
    const sink = Math.min(6, (f.force ?? 0) * 1.2)
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label={t.pan}>
        {readout}
        <rect x={W / 2 - 40} y={190} width={80} height={40} rx={6} fill="#ffd166" stroke="#333" />
        <rect x={W / 2 - 6} y={160 + sink} width={12} height={30} fill="#888" />
        <rect x={W / 2 - 70} y={150 + sink} width={140} height={10} rx={4} fill="#adb5bd" stroke="#333" />
        {m > 0 && (
          <g>
            <rect x={W / 2 - 20 - m / 30} y={150 + sink - 20 - m / 20} width={40 + m / 15} height={20 + m / 20} rx={4} fill="#6c757d" stroke="#222" />
            <text x={W / 2} y={150 + sink - 6} fontSize={12} textAnchor="middle" fill="#fff">
              {m} {t.g}
            </text>
          </g>
        )}
      </svg>
    )
  }
  const x = f.x ?? 0
  const gap = f.gap ?? 5
  const left = 60
  const jawX = left + 40 + x * S
  const objL = left + 40 + (gap + (f.settle ?? 0)) * S
  const squeeze = Math.max(0, jawX - objL)
  const objW = 120
  const soft = f.pad === 'soft'
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label="grip">
      {readout}
      <text x={16} y={44} fontSize={13} fill="currentColor">
        {t.obj}: {(f.fObj ?? 0).toFixed(2)} Н{f.hold ? ` · ${t.carry}` : ''}
      </text>
      {/* worm and motor */}
      <rect x={left - 40} y={120} width={40} height={40} rx={6} fill="#fff" stroke="#333" />
      <text x={left - 20} y={145} fontSize={12} textAnchor="middle" fill="#333">A</text>
      <line x1={left} y1={140} x2={jawX} y2={140} stroke="#999" strokeWidth={6} strokeDasharray="3 3" />
      {/* moving jaw with the pad and the sensor */}
      <rect x={jawX - 14} y={95} width={14} height={90} fill="#ffd166" stroke="#333" />
      <rect x={jawX} y={105} width={soft ? 8 : 4} height={70} fill={soft ? '#90be6d' : '#555'} />
      {/* object, squeezed */}
      {!f.dropped && <rect x={objL + squeeze} y={110 + (f.hold ? Math.sin((f.fObj ?? 0) * 3) : 0)} width={Math.max(10, objW - squeeze)} height={60} rx={6} fill={(f.fObj ?? 0) > 4.5 ? '#ef476f' : '#8ecae6'} stroke="#023047" />}
      {f.dropped && (
        <text x={objL + 60} y={220} fontSize={14} textAnchor="middle" fill="#d00000">
          {t.drop}
        </text>
      )}
      <rect x={objL + objW} y={95} width={14} height={90} fill="#ced4da" stroke="#333" />
      {f.jam !== null && f.jam !== undefined && <rect x={left + 40 + f.jam * S} y={185} width={8} height={30} fill="#d00000" />}
      {f.jam !== null && f.jam !== undefined && (
        <text x={left + 44 + f.jam * S} y={230} fontSize={11} textAnchor="middle" fill="#d00000">
          {t.jam}
        </text>
      )}
      {f.lever && (
        <text x={16} y={H - 14} fontSize={12} fill="currentColor">
          {t.arm}: {f.arm} мм / 60 мм
        </text>
      )}
      <text x={W - 16} y={H - 14} fontSize={12} textAnchor="end" fill="currentColor">
        x = {x.toFixed(2)} мм
      </text>
    </svg>
  )
}
