'use client'

import { EyeOff } from 'lucide-react'

import { valueAt } from '@/lib/labs/core'
import type { TraceParams } from '@/lib/labs/scenes/trace'
import { fmt } from '@/lib/i18n/labs'
import type { SceneViewProps } from './types'

const T = {
  ru: { table: 'Отсчёты из блокнота', row: 'Строка', t: 't, с', x: 'x, см', track: 'Дорожка, см', lanes: 'Заезд' },
  kk: { table: 'Дәптердегі өлшемдер', row: 'Жол', t: 't, с', x: 'x, см', track: 'Жол, см', lanes: 'Жүріс' },
  en: { table: 'Samples from the notebook', row: 'Row', t: 't, s', x: 'x, cm', track: 'Track, cm', lanes: 'Run' },
}

/** Side view of the track with a ruler (cm); the cart is drawn where the model says it is. */
export default function TraceView({ params, frame, run, lang, tx }: SceneViewProps) {
  const p = params as TraceParams
  const f = frame as { x?: number; xB?: number; trials?: number[]; shown?: string }
  const t = T[lang]
  const length = p.track ?? 100
  const W = 640
  const lanes = p.mode === 'trials' ? (p.trials?.n ?? 5) : p.mode === 'pair' ? 2 : 1
  const laneH = lanes > 2 ? 34 : 54
  const H = 40 + lanes * laneH
  const xOf = (cm: number) => 24 + (Math.max(-5, Math.min(length + 5, cm)) / length) * (W - 48)
  const ticks = Array.from({ length: Math.floor(length / 10) + 1 }, (_, i) => i * 10)
  const xs = p.mode === 'trials' ? (f.trials ?? []) : p.mode === 'pair' ? [f.x ?? 0, f.xB ?? 0] : [f.x ?? 0]

  return (
    <div className="grid gap-3">
      {p.hidden ? (
        <div className="grid min-h-32 place-items-center rounded-(--radius-md) border-(length:--stroke) border-dashed border-outline bg-surface-2 p-4 text-center font-bold">
          <span className="inline-flex items-center gap-2">
            <EyeOff className="size-5" aria-hidden="true" />
            {tx.hidden}
          </span>
        </div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-(--radius-md) border-(length:--stroke) border-outline bg-card" role="img" aria-label={`${t.track}: ${xs.map((x) => fmt(x, lang, 1)).join(', ')}`}>
          {ticks.map((c) => (
            <g key={c}>
              <line x1={xOf(c)} x2={xOf(c)} y1={H - 26} y2={H - (c % 50 === 0 ? 14 : 19)} stroke="currentColor" />
              {c % (length > 150 ? 50 : 20) === 0 && (
                <text x={xOf(c)} y={H - 3} fontSize="11" textAnchor="middle" fill="currentColor">
                  {c}
                </text>
              )}
            </g>
          ))}
          <line x1={xOf(0)} x2={xOf(length)} y1={H - 26} y2={H - 26} stroke="currentColor" strokeWidth="2" />
          {xs.map((x, i) => {
            const y = 10 + i * laneH
            const h = laneH - 12
            return (
              <g key={i}>
                {lanes > 1 && (
                  <text x={4} y={y + h / 2 + 4} fontSize="11" fontWeight="700" fill="currentColor">
                    {p.mode === 'pair' ? (i === 0 ? 'A' : 'B') : i + 1}
                  </text>
                )}
                <line x1={xOf(0)} x2={xOf(length)} y1={y + h} y2={y + h} stroke="var(--outline)" strokeOpacity="0.3" />
                <rect x={xOf(x) - 22} y={y} width={44} height={h - 6} rx="6" fill="var(--blk-events)" stroke="var(--outline)" strokeWidth="2" />
                <circle cx={xOf(x) - 12} cy={y + h - 4} r={5} fill="#14110a" />
                <circle cx={xOf(x) + 12} cy={y + h - 4} r={5} fill="#14110a" />
                <line x1={xOf(x)} x2={xOf(x)} y1={y + h} y2={H - 26} stroke="var(--blk-sound)" strokeDasharray="2 3" />
              </g>
            )
          })}
        </svg>
      )}
      {p.table && run && <SampleTable p={p} run={run} lang={lang} />}
      {f.shown ? <p className="m-0 font-mono text-sm">▸ {f.shown}</p> : null}
    </div>
  )

  function SampleTable({ p, run, lang }: { p: TraceParams; run: NonNullable<SceneViewProps['run']>; lang: 'ru' | 'kk' | 'en' }) {
    const x = run.channels.find((c) => c.id === 'x')
    if (!x || !p.table) return null
    return (
      <table className="w-full max-w-sm border-collapse text-sm">
        <caption className="text-left font-bold">{t.table}</caption>
        <thead>
          <tr>
            <th className="border-b border-outline px-2 text-left">{t.row}</th>
            <th className="border-b border-outline px-2 text-left">{t.t}</th>
            <th className="border-b border-outline px-2 text-left">{t.x}</th>
          </tr>
        </thead>
        <tbody>
          {p.table.times.map((tt, i) => {
            const v = valueAt(x, tt) ?? 0
            return (
              <tr key={tt}>
                <td className="px-2">{i + 1}</td>
                <td className="px-2 font-mono">{fmt(tt, lang, 1)}</td>
                <td className="px-2 font-mono">{fmt(v + (i === p.table!.typo ? p.table!.delta : 0), lang, 1)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }
}
