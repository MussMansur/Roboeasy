'use client'

import { Hand, Volume2 } from 'lucide-react'

import { LIGHT_HEX } from '@/components/wedo/blocks'
import { buttonVariants } from '@/components/ui/button'
import { CONE_DEG, FAR_MM, NEAR_MM, RANGE_MM, WINDOW_MM, type CounterParams } from '@/lib/labs/scenes/counter'
import type { WedoColor } from '@/lib/wedo/types'
import { cn } from '@/lib/utils'
import type { SceneViewProps } from './types'

const T = {
  ru: { cm: 'см', hub: 'Смартхаб', near: 'близко', far: 'далеко', hand: 'Махнуть рукой у датчика', strip: 'Вид сверху: дорожка с игрушками и датчик движения', zone: 'Зона «близко»', toys: 'Игрушек на дорожке' },
  kk: { cm: 'см', hub: 'Смартхаб', near: 'жақын', far: 'алыс', hand: 'Датчиктің алдында қол бұлғау', strip: 'Жоғарыдан көрініс: ойыншықтар жолы және қозғалыс датчигі', zone: '«Жақын» аймағы', toys: 'Жолдағы ойыншықтар' },
  en: { cm: 'cm', hub: 'Smarthub', near: 'near', far: 'far', hand: 'Wave a hand at the sensor', strip: 'Top view: the toy strip and the motion sensor', zone: '“Near” zone', toys: 'Toys on the strip' },
}

const COLORS = ['#ff8c00', '#3a86ff', '#38b000', '#ef233c', '#9b5de5', '#ffd60a']

/** Top view: the sensor at the bottom, its cone, the "near" and "far" lines, toys moving along the strip. */
export default function CounterView({ params, config, frame, lang, kid, input, running }: SceneViewProps) {
  const p = params as unknown as CounterParams
  const f = frame as { toys?: ([number, number] | null)[]; near?: boolean; screen?: string; light?: WedoColor; beep?: boolean; hand?: boolean }
  const t = T[lang]
  const half = p.half ?? 400
  const W = 640
  const H = 300
  const sx = W / 2
  const sy = H - 30
  const k = (W - 40) / (2 * half)
  const ky = (H - 60) / RANGE_MM
  const X = (mm: number) => sx + mm * k
  const Y = (mm: number) => sy - mm * ky
  const tan = Math.tan((CONE_DEG * Math.PI) / 180)
  const lane = typeof config.lane === 'number' ? config.lane : (p.lane ?? 60)
  const cone = `M ${X(-WINDOW_MM)} ${sy} L ${X(-(RANGE_MM * tan + WINDOW_MM))} ${Y(RANGE_MM)} L ${X(RANGE_MM * tan + WINDOW_MM)} ${Y(RANGE_MM)} L ${X(WINDOW_MM)} ${sy} Z`
  const toys = f.toys ?? []
  const light = f.light ?? 'off'

  return (
    <div className="grid gap-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-(--radius-md) border-(length:--stroke) border-outline bg-card" role="img" aria-label={`${t.strip}. ${f.near ? t.near : t.far}. ${t.toys}: ${toys.filter(Boolean).length}`}>
        <path d={cone} fill={f.near ? 'var(--blk-sensors)' : 'var(--surface-2)'} opacity={f.near ? 0.45 : 0.7} />
        <line x1={20} x2={W - 20} y1={Y(NEAR_MM)} y2={Y(NEAR_MM)} stroke="currentColor" strokeDasharray="6 4" />
        <text x={24} y={Y(NEAR_MM) - 4} fontSize="12" fill="currentColor">
          {t.near} ≤ {NEAR_MM / 10} {t.cm}
        </text>
        <line x1={20} x2={W - 20} y1={Y(FAR_MM)} y2={Y(FAR_MM)} stroke="currentColor" strokeDasharray="2 4" opacity={0.6} />
        <text x={24} y={Y(FAR_MM) - 4} fontSize="12" fill="currentColor" opacity={0.8}>
          {t.far} &gt; {FAR_MM / 10} {t.cm}
        </text>
        {/* the strip where toys go */}
        <rect x={20} y={Y(lane) - 20} width={W - 40} height={40} fill="none" stroke="currentColor" strokeOpacity={0.25} strokeDasharray="10 6" />
        {toys.map((toy, i) =>
          toy ? (
            <g key={i} transform={`translate(${X(toy[0])} ${Y(toy[1])})`}>
              <rect x={(-(p.toys[i]?.w ?? 50) * k) / 2} y={-16} width={(p.toys[i]?.w ?? 50) * k} height={32} rx={8} fill={COLORS[i % COLORS.length]} stroke="var(--outline)" strokeWidth={2.5} />
              <circle cx={-5} cy={-4} r={2.5} fill="#14110a" />
              <circle cx={5} cy={-4} r={2.5} fill="#14110a" />
              <text y={12} fontSize="11" fontWeight="800" textAnchor="middle" fill="#14110a">
                {i + 1}
              </text>
            </g>
          ) : null,
        )}
        {f.hand && (
          <g transform={`translate(${X(0)} ${Y(40)})`}>
            <circle r={16} fill="#f2c094" stroke="var(--outline)" strokeWidth={2} />
          </g>
        )}
        {/* the sensor */}
        <rect x={sx - 22} y={sy - 2} width={44} height={22} rx={5} fill="#f4f1e8" stroke="var(--outline)" strokeWidth={2.5} />
        <circle cx={sx - 9} cy={sy + 9} r={5} fill="#14110a" />
        <circle cx={sx + 9} cy={sy + 9} r={5} fill="#14110a" />
      </svg>
      <div className="flex flex-wrap items-center gap-3">
        <div className={cn('flex items-center gap-3 rounded-(--radius-md) border-(length:--stroke) border-outline bg-card px-3 py-2', kid && 'px-4 py-3')} aria-label={t.hub}>
          <span className="size-8 rounded-full border-(length:--stroke-thin) border-outline" style={{ background: LIGHT_HEX[light] }} title={light} />
          <output className="min-w-16 rounded-(--radius-sm) bg-[#1d1b16] px-3 py-1 text-center font-mono text-3xl font-extrabold text-[#f5efe0]" aria-live="polite" data-testid="lab-screen">
            {f.screen || ' '}
          </output>
          <Volume2 className={cn('size-7 transition-opacity', f.beep ? 'opacity-100' : 'opacity-20')} aria-hidden="true" />
          <span className={cn('rounded-full border-(length:--stroke-thin) border-outline px-3 py-1 font-bold', f.near ? 'bg-(--blk-sensors)' : 'bg-surface-2')}>{f.near ? t.near : t.far}</span>
        </div>
        {input && running && (
          <button type="button" className={buttonVariants({ size: kid ? 'lg' : 'md' })} onClick={() => input('hand')}>
            <Hand aria-hidden="true" />
            {t.hand}
          </button>
        )}
      </div>
    </div>
  )
}
