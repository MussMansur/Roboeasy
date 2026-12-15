'use client'

import { buildPlan, type SonarParams } from '@/lib/labs/scenes/sonar'
import type { SceneViewProps } from './types'

const T = {
  ru: { dist: 'расстояние', turret: 'стойка', none: 'нет эха (−1)', crash: 'касание!', screen: 'Экран', points: 'точки обзора', gap: 'проход' },
  kk: { dist: 'қашықтық', turret: 'тірек', none: 'жаңғырық жоқ (−1)', crash: 'тию!', screen: 'Экран', points: 'шолу нүктелері', gap: 'өткел' },
  en: { dist: 'distance', turret: 'turret', none: 'no echo (−1)', crash: 'touch!', screen: 'Screen', points: 'scan points', gap: 'gap' },
}

type F = { x?: number; y?: number; head?: number; turret?: number; cone?: number; value?: number; body?: number; crashed?: boolean; pairs?: [number, number][]; screen?: string }

/** The plan from above: obstacles, the robot with its turret and beam cone, and the scan as a polar chart. */
export default function SonarView({ frame, params, config, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const p = params as unknown as SonarParams
  const { segs, posts } = buildPlan(p, config)
  // Fit: the robot near the bottom, 1 px = s mm.
  const W = 640
  const H = 360
  const reach = Math.max(700, ...segs.flatMap((s) => [Math.abs(s.y1), Math.abs(s.y2)]).filter((v) => v < 2100), ...posts.map((c) => c.y + c.r))
  const s = (H - 50) / Math.min(2100, reach + 100)
  const ox = W / 2
  const oy = H - 30
  const X = (x: number) => ox + x * s
  const Y = (y: number) => oy - y * s
  const rx = f.x ?? 0
  const ry = f.y ?? 0
  const dir = (f.head ?? 0) + (f.turret ?? 0)
  const cone = f.cone ?? 8
  const value = f.value ?? -1
  const len = value > 0 ? value : 2000
  const ray = (a: number, r: number) => [X(rx + r * Math.sin((a * Math.PI) / 180)), Y(ry + r * Math.cos((a * Math.PI) / 180))]
  const [c1x, c1y] = ray(dir - cone, len)
  const [c2x, c2y] = ray(dir + cone, len)
  const [hx, hy] = ray(f.head ?? 0, ((f.body ?? 160) / 2) * 1.1)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-96 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label={`${t.turret} ${Math.round(f.turret ?? 0)}°, ${t.dist} ${value > 0 ? `${value} mm` : t.none}`}>
      {/* range rings every 50 cm */}
      {[500, 1000, 1500, 2000].map((r) => (
        <g key={r}>
          <circle cx={X(0)} cy={Y(0)} r={r * s} fill="none" stroke="currentColor" strokeOpacity={0.12} />
          <text x={X(0) + 4} y={Y(r) + 12} fontSize={9} fill="currentColor" opacity={0.5}>
            {r / 10} cm
          </text>
        </g>
      ))}
      {/* the beam */}
      <polygon points={`${X(rx)},${Y(ry)} ${c1x},${c1y} ${c2x},${c2y}`} fill="#8ecae6" opacity={0.35} />
      {/* obstacles */}
      {segs.map((g, i) => (
        <line key={i} x1={X(g.x1)} y1={Y(g.y1)} x2={X(g.x2)} y2={Y(g.y2)} stroke="#6c757d" strokeWidth={4} strokeLinecap="round" />
      ))}
      {posts.map((c, i) => (
        <circle key={i} cx={X(c.x)} cy={Y(c.y)} r={Math.max(2, c.r * s)} fill="#6c757d" />
      ))}
      {p.fence?.openings.map((o) =>
        o.label ? (
          <text key={o.label} x={X(p.fence!.d * Math.sin((o.a * Math.PI) / 180))} y={Y(p.fence!.d * Math.cos((o.a * Math.PI) / 180)) + 4} fontSize={13} fontWeight={700} textAnchor="middle" fill="#d62828">
            {o.label}
          </text>
        ) : null,
      )}
      {/* scan points (polar chart) */}
      {(f.pairs ?? []).map(([a, d], i) =>
        d > 0 ? <circle key={i} cx={X(d * Math.sin((a * Math.PI) / 180))} cy={Y(d * Math.cos((a * Math.PI) / 180))} r={3} fill="#e76f51" /> : <line key={i} x1={X(0)} y1={Y(0)} x2={X(2000 * Math.sin((a * Math.PI) / 180))} y2={Y(2000 * Math.cos((a * Math.PI) / 180))} stroke="#2a9d8f" strokeOpacity={0.25} />,
      )}
      {/* robot */}
      <circle cx={X(rx)} cy={Y(ry)} r={((f.body ?? 160) / 2) * s} fill={f.crashed ? '#ffb4a2' : '#ffd166'} stroke="#333" strokeWidth={2} />
      <line x1={X(rx)} y1={Y(ry)} x2={hx} y2={hy} stroke="#333" strokeWidth={3} />
      <circle cx={X(rx)} cy={Y(ry)} r={5} fill="#023047" />
      <text x={12} y={H - 10} fontSize={12} fill="currentColor">
        {t.turret}: {Math.round(f.turret ?? 0)}° · {t.dist}: {value > 0 ? `${value} мм` : t.none} · {t.points}: {(f.pairs ?? []).length}
        {f.screen ? ` · ${t.screen}: ${f.screen}` : ''}
      </text>
      {f.crashed && (
        <text x={W - 12} y={24} fontSize={16} fontWeight={700} textAnchor="end" fill="#d62828">
          {t.crash}
        </text>
      )}
    </svg>
  )
}
