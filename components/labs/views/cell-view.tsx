'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { magazine: 'магазин', station: 'станция C+D', pusher: 'толкатель E', out: 'выход', reject: 'брак', screen: 'Экран', button: 'СБРОС', stuck: 'затор' },
  kk: { magazine: 'магазин', station: 'станция C+D', pusher: 'итергіш E', out: 'шығыс', reject: 'жарамсыз', screen: 'Экран', button: 'ТАСТАУ', stuck: 'кептеліс' },
  en: { magazine: 'magazine', station: 'station C+D', pusher: 'pusher E', out: 'exit', reject: 'rejects', screen: 'Screen', button: 'RESET', stuck: 'jam' },
}

type Part = { id: number; x: number; kind: 'ok' | 'defect' | 'flipped'; stuck: boolean }
type F = { parts?: Part[]; waiting?: number; out?: number; rejected?: number; pusher?: number; feeder?: number; belt?: number; button?: boolean; screen?: string }

const FILL = { ok: '#f8f9fa', defect: '#e63946', flipped: '#ffd166' }

/** Side view of the cell: magazine, belt, measuring station, pusher and the two bins. */
export default function CellView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const W = 560
  const H = 240
  const S = 1.1
  const ox = 40
  const beltY = 150
  const X = (mm: number) => ox + mm * S
  const pa = ((f.pusher ?? 0) * Math.PI) / 180
  const out = (f.pusher ?? 0) > 45 && (f.pusher ?? 0) < 315
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label="cell">
      {/* belt */}
      <rect x={X(-20)} y={beltY} width={X(440) - X(-20)} height={12} rx={6} fill="#343a40" />
      <circle cx={X(-20) + 6} cy={beltY + 6} r={8} fill="#6c757d" />
      <circle cx={X(440) - 6} cy={beltY + 6} r={8} fill="#6c757d" />
      <text x={X(220)} y={beltY + 32} fontSize={11} textAnchor="middle" fill="currentColor">
        {Math.round(f.belt ?? 0)} мм/с
      </text>
      {/* magazine with the indexer cam */}
      <rect x={X(-15)} y={60} width={34} height={beltY - 75} fill="none" stroke="currentColor" strokeOpacity={0.5} />
      {Array.from({ length: Math.min(f.waiting ?? 0, 6) }, (_, i) => (
        <rect key={i} x={X(-12)} y={beltY - 30 - i * 12} width={28} height={10} fill="#ced4da" stroke="#495057" />
      ))}
      <g transform={`translate(${X(2)} ${beltY - 8}) rotate(${f.feeder ?? 0})`}>
        <circle r={6} fill="#adb5bd" />
        <rect x={0} y={-1.5} width={9} height={3} fill="#495057" />
      </g>
      <text x={X(2)} y={50} fontSize={11} textAnchor="middle" fill="currentColor">
        {t.magazine}
      </text>
      {/* station */}
      <line x1={X(200)} y1={70} x2={X(200)} y2={beltY} stroke="#219ebc" strokeDasharray="4 3" />
      <rect x={X(200) - 10} y={62} width={20} height={12} fill="#219ebc" />
      <text x={X(200)} y={52} fontSize={11} textAnchor="middle" fill="currentColor">
        {t.station}
      </text>
      {/* pusher crank */}
      <g transform={`translate(${X(300)} ${beltY - 60})`}>
        <circle r={8} fill="#adb5bd" />
        <line x1={0} y1={0} x2={14 * Math.cos(pa)} y2={14 * Math.sin(pa)} stroke="#495057" strokeWidth={3} />
        <rect x={-8} y={out ? 22 : 12} width={16} height={22} fill={out ? '#e63946' : '#6c757d'} />
      </g>
      <text x={X(300)} y={52} fontSize={11} textAnchor="middle" fill="currentColor">
        {t.pusher}
      </text>
      {/* parts */}
      {(f.parts ?? []).map((p) => (
        <g key={p.id}>
          <rect x={X(p.x - 15)} y={beltY - 20} width={30 * S} height={20} rx={2} fill={FILL[p.kind]} stroke={p.stuck ? '#d00000' : '#495057'} strokeWidth={p.stuck ? 2.5 : 1} />
          <text x={X(p.x)} y={beltY - 6} fontSize={10} textAnchor="middle" fill="#212529">
            {p.id}
          </text>
          {p.stuck && (
            <text x={X(p.x)} y={beltY - 26} fontSize={10} textAnchor="middle" fill="#d00000">
              {t.stuck}
            </text>
          )}
        </g>
      ))}
      {/* bins */}
      <text x={X(300)} y={H - 12} fontSize={12} textAnchor="middle" fill="currentColor">
        {t.reject}: {f.rejected ?? 0}
      </text>
      <text x={X(440)} y={H - 12} fontSize={12} textAnchor="end" fill="currentColor">
        {t.out}: {f.out ?? 0}
      </text>
      {/* screen and button */}
      <text x={10} y={18} fontSize={12} fill="currentColor">
        {t.screen}: {f.screen || '—'}
      </text>
      <g transform={`translate(${W - 70} 8)`}>
        <rect width={60} height={20} rx={10} fill={f.button ? '#2a9d8f' : '#adb5bd'} />
        <text x={30} y={14} fontSize={10} textAnchor="middle" fill="#fff">
          F {t.button}
        </text>
      </g>
    </svg>
  )
}
