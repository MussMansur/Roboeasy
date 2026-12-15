'use client'

/**
 * Telemetry graph of a lab run: one panel per unit (quantities with
 * different units never share an unlabeled axis), gaps where a sample is
 * missing, two cursors with the difference B − A, time marks the learner
 * places, the previous run as a dashed overlay, and a table with the same
 * numbers (screen readers, phones without hover). Drawing is thinned to a few
 * hundred points per line, keeping peaks; checks always use the full record.
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { type Channel, decimate, valueAt } from '@/lib/labs/core'
import { type Lang, type LabsText, fmt, unitText } from '@/lib/i18n/labs'
import { cn } from '@/lib/utils'

export interface ChartMark {
  id: string
  label: string
  t: number | null
}

interface Props {
  channels: Channel[]
  names: Record<string, string>
  overlay?: Channel[]
  tNow: number
  duration: number
  lang: Lang
  tx: LabsText
  marks?: ChartMark[]
  activeMark?: string | null
  onMark?: (id: string, t: number) => void
  kid?: boolean
  /** Hide the cursors (WeDo kid mode uses the ribbon instead). */
  cursors?: boolean
}

const COLORS = ['var(--blk-motor)', 'var(--blk-move)', 'var(--blk-sensors)', 'var(--blk-light)', 'var(--blk-control)', 'var(--blk-sound)']
const PAD = { l: 52, r: 12, t: 10, b: 24 }

function niceTicks(lo: number, hi: number, n = 4): number[] {
  if (!(hi > lo)) return [lo]
  const step0 = (hi - lo) / n
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= step0) ?? step0
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step)
  return out
}

export function LabChart({ channels, names, overlay = [], tNow, duration, lang, tx, marks = [], activeMark = null, onMark, kid, cursors = true }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [cur, setCur] = useState<{ a: number | null; b: number | null; active: 'a' | 'b' }>({ a: null, b: null, active: 'a' })
  const [view, setView] = useState<'chart' | 'table'>('chart')

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(Math.max(260, Math.round(el.clientWidth))))
    ro.observe(el)
    setWidth(Math.max(260, Math.round(el.clientWidth)))
    return () => ro.disconnect()
  }, [])

  const visible = channels.filter((c) => !hidden.has(c.id))
  const panels = useMemo(() => {
    const byUnit = new Map<string, Channel[]>()
    for (const c of visible) byUnit.set(c.unit, [...(byUnit.get(c.unit) ?? []), c])
    return [...byUnit.entries()].slice(0, 3)
  }, [visible])

  const tMax = Math.max(duration, 0.1)
  const h = kid ? 120 : 140
  const plotW = width - PAD.l - PAD.r
  const xOf = (t: number) => PAD.l + (t / tMax) * plotW
  const tOf = (x: number) => Math.max(0, Math.min(tMax, ((x - PAD.l) / plotW) * tMax))
  const step = channels[0] && channels[0].t.length > 1 ? channels[0].t[1] - channels[0].t[0] : 0.1
  const snap = (t: number) => {
    const c = channels[0]
    if (!c || !c.t.length) return Math.round(t * 100) / 100
    let best = c.t[0]
    for (const x of c.t) if (Math.abs(x - t) < Math.abs(best - t)) best = x
    return best
  }

  const pick = (t: number) => {
    const s = snap(t)
    if (activeMark && onMark) {
      onMark(activeMark, s)
      return
    }
    if (!cursors) return
    setCur((c) => (c.active === 'a' ? { a: s, b: c.b, active: 'b' } : { a: c.a, b: s, active: 'a' }))
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Enter') return
    e.preventDefault()
    const which = cur.active === 'b' && cur.b !== null ? 'b' : cur.a !== null ? 'a' : 'a'
    const now = cur[which] ?? 0
    if (e.key === 'Enter') {
      if (activeMark && onMark) onMark(activeMark, snap(now))
      return
    }
    const next = snap(Math.max(0, Math.min(tMax, now + (e.key === 'ArrowRight' ? step : -step))))
    setCur((c) => ({ ...c, [which]: next }))
  }

  const readout = (t: number | null) =>
    t === null
      ? '—'
      : `t = ${fmt(t, lang, 2)} ${tx.seconds}; ` +
        visible
          .map((c) => {
            const v = valueAt(c, t)
            return `${names[c.id] ?? c.id} = ${v === null ? tx.noData : `${fmt(v, lang, 2)} ${unitText(c.unit, lang)}`}`
          })
          .join('; ')

  const delta =
    cur.a !== null && cur.b !== null
      ? `Δt = ${fmt(cur.b - cur.a, lang, 2)} ${tx.seconds}; ` +
        visible
          .map((c) => {
            const va = valueAt(c, cur.a!)
            const vb = valueAt(c, cur.b!)
            return `Δ${names[c.id] ?? c.id} = ${va === null || vb === null ? tx.noData : `${fmt(vb - va, lang, 2)} ${unitText(c.unit, lang)}`}`
          })
          .join('; ')
      : null

  return (
    <div className="grid gap-2" ref={box}>
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex gap-1" aria-label={tx.data}>
          {(['chart', 'table'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={cn('chip min-h-9', view === v && 'bg-primary text-primary-foreground')} onClick={() => setView(v)}>
              {v === 'chart' ? tx.chart : tx.table}
            </button>
          ))}
        </div>
        {channels.length > 1 && (
          <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0">
            <legend className="sr-only">{tx.legend}</legend>
            {channels.map((c, i) => (
              <label key={c.id} className="inline-flex min-h-9 items-center gap-1.5 text-sm font-bold">
                <input type="checkbox" checked={!hidden.has(c.id)} onChange={() => setHidden((s) => (s.has(c.id) ? new Set([...s].filter((x) => x !== c.id)) : new Set([...s, c.id])))} />
                <span className="inline-block h-1 w-5 rounded" style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" />
                {names[c.id] ?? c.id}, {unitText(c.unit, lang)}
              </label>
            ))}
          </fieldset>
        )}
      </div>

      {view === 'chart' ? (
        <>
          {panels.length === 0 && <p className="m-0 text-muted-foreground">{tx.noRun}</p>}
          {panels.map(([unit, list]) => {
            const all = [...list, ...overlay.filter((o) => o.unit === unit)]
            const vals = all.flatMap((c) => c.v.filter((v): v is number => v !== null))
            let lo = vals.length ? Math.min(...vals) : 0
            let hi = vals.length ? Math.max(...vals) : 1
            if (hi - lo < 1e-6) {
              hi += 1
              lo -= 1
            }
            const padY = (hi - lo) * 0.08
            lo -= padY
            hi += padY
            const yOf = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (h - PAD.t - PAD.b)
            const path = (c: Channel, until: number) => {
              let d = ''
              let pen = false
              for (const p of decimate(c, Math.max(120, Math.round(plotW / 1.5)))) {
                if (p.t > until + 1e-9) break
                if (p.v === null) {
                  pen = false
                  continue
                }
                d += `${pen ? 'L' : 'M'}${xOf(p.t).toFixed(1)},${yOf(p.v).toFixed(1)}`
                pen = true
              }
              return d
            }
            const ticksY = niceTicks(lo, hi)
            const ticksX = niceTicks(0, tMax, Math.max(3, Math.floor(plotW / 90)))
            const summary = list.map((c) => `${names[c.id] ?? c.id}, ${unitText(c.unit, lang)}`).join('; ')
            return (
              <svg
                key={unit}
                width={width}
                height={h}
                viewBox={`0 0 ${width} ${h}`}
                className={cn('block max-w-full touch-manipulation rounded-(--radius-sm) border-(length:--stroke-thin) border-outline bg-card focus-visible:ring-4 focus-visible:ring-(--focus) focus-visible:outline-none', (activeMark || cursors) && 'cursor-crosshair')}
                role="img"
                aria-label={`${tx.chart}: ${summary}`}
                tabIndex={0}
                onKeyDown={onKey}
                onPointerDown={(e) => {
                  const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
                  pick(tOf(((e.clientX - r.left) / r.width) * width))
                }}
              >
                {ticksY.map((v) => (
                  <g key={v}>
                    <line x1={PAD.l} x2={width - PAD.r} y1={yOf(v)} y2={yOf(v)} stroke="var(--outline)" strokeOpacity="0.15" />
                    <text x={PAD.l - 6} y={yOf(v) + 4} fontSize="11" textAnchor="end" fill="currentColor">
                      {fmt(v, lang, 2)}
                    </text>
                  </g>
                ))}
                {ticksX.map((v) => (
                  <text key={v} x={xOf(v)} y={h - 6} fontSize="11" textAnchor="middle" fill="currentColor">
                    {fmt(v, lang, 1)}
                  </text>
                ))}
                <text x={4} y={12} fontSize="11" fontWeight="700" fill="currentColor">
                  {unitText(unit, lang)}
                </text>
                <text x={width - PAD.r} y={h - 6} fontSize="11" textAnchor="end" fill="currentColor" fontWeight="700">
                  {tx.seconds}
                </text>
                {overlay
                  .filter((o) => o.unit === unit)
                  .map((o, i) => (
                    <path key={`o${o.id}${i}`} d={path(o, tMax)} fill="none" stroke="var(--muted-foreground)" strokeWidth="2" strokeDasharray="5 4" />
                  ))}
                {list.map((c) => (
                  <path key={c.id} d={path(c, tNow)} fill="none" stroke={COLORS[channels.indexOf(c) % COLORS.length]} strokeWidth={kid ? 4 : 2.5} strokeLinejoin="round" />
                ))}
                {tNow < tMax && <line x1={xOf(tNow)} x2={xOf(tNow)} y1={PAD.t} y2={h - PAD.b} stroke="var(--outline)" strokeOpacity="0.4" />}
                {(['a', 'b'] as const).map((k) =>
                  cur[k] !== null ? (
                    <g key={k}>
                      <line x1={xOf(cur[k]!)} x2={xOf(cur[k]!)} y1={PAD.t} y2={h - PAD.b} stroke="var(--blk-control)" strokeWidth="2" />
                      <text x={xOf(cur[k]!) + 3} y={PAD.t + 10} fontSize="11" fontWeight="800" fill="currentColor">
                        {k.toUpperCase()}
                      </text>
                    </g>
                  ) : null,
                )}
                {marks.map((m) =>
                  m.t !== null ? (
                    <g key={m.id}>
                      <line x1={xOf(m.t)} x2={xOf(m.t)} y1={PAD.t} y2={h - PAD.b} stroke="var(--blk-sound)" strokeWidth="2.5" strokeDasharray="3 2" />
                      <text x={xOf(m.t) + 3} y={h - PAD.b - 4} fontSize="11" fontWeight="800" fill="currentColor">
                        {m.label}
                      </text>
                    </g>
                  ) : null,
                )}
              </svg>
            )
          })}
          {cursors && (
            <div className="grid gap-1 text-sm" aria-live="polite">
              <p className="m-0 text-muted-foreground">{activeMark ? tx.markHelp : tx.cursorHelp}</p>
              <p className="m-0">
                <b>A:</b> {readout(cur.a)}
              </p>
              <p className="m-0">
                <b>B:</b> {readout(cur.b)}
              </p>
              {delta && (
                <p className="m-0 font-bold">
                  {tx.delta}: {delta}
                </p>
              )}
            </div>
          )}
        </>
      ) : (
        <ChartTable channels={visible} names={names} lang={lang} tx={tx} tNow={tNow} />
      )}
    </div>
  )
}

function ChartTable({ channels, names, lang, tx, tNow }: { channels: Channel[]; names: Record<string, string>; lang: Lang; tx: LabsText; tNow: number }) {
  const base = channels[0]
  if (!base) return <p className="m-0 text-muted-foreground">{tx.noRun}</p>
  const rows = base.t.map((t, i) => ({ t, i })).filter((r) => r.t <= tNow + 1e-9)
  const every = Math.max(1, Math.ceil(rows.length / 200))
  return (
    <div className="max-h-80 overflow-auto rounded-(--radius-sm) border-(length:--stroke-thin) border-outline">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 bg-surface-2">
          <tr>
            <th className="px-2 py-1 text-left">
              {tx.time}, {tx.seconds}
            </th>
            {channels.map((c) => (
              <th key={c.id} className="px-2 py-1 text-left">
                {names[c.id] ?? c.id}, {unitText(c.unit, lang)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows
            .filter((_, k) => k % every === 0)
            .map(({ t, i }) => (
              <tr key={t} className="odd:bg-surface-2/50">
                <td className="px-2 py-0.5 font-mono">{fmt(t, lang, 2)}</td>
                {channels.map((c) => (
                  <td key={c.id} className="px-2 py-0.5 font-mono">
                    {c.v[i] === null || c.v[i] === undefined ? tx.gap : fmt(c.v[i]!, lang, 2)}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  )
}
