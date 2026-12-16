'use client'

/**
 * The picture of the AI, Arduino and ESP32 lab scenes: the scene describes
 * shapes (lib/labs/sketch), this view draws them with theme colours, puts
 * the scene's words in the reader's language and numbers with the reader's
 * decimal separator. Under the picture: the readouts of the current moment
 * (state, counters) as text for screen readers and small screens.
 */

import { Fragment } from 'react'

import type { Frame } from '@/lib/labs/core'
import type { SkColor, SkItem, SkText, Sketch } from '@/lib/labs/sketch'
import { type Lang, fmt, unitText } from '@/lib/i18n/labs'
import { SCENE_TEXT } from '@/lib/i18n/labs-scenes'
import { cn } from '@/lib/utils'
import type { SceneViewProps } from './types'

const COLOR: Record<SkColor, string> = {
  ink: 'var(--text)',
  muted: 'var(--text-2)',
  ok: 'var(--success, #2f9e44)',
  bad: 'var(--danger-text, #d6336c)',
  warn: 'var(--warn-text, #f59f00)',
  a: '#3a86ff',
  b: '#ff8c00',
  c: '#2f9e44',
  d: '#9b5de5',
  e: '#e64980',
  accent: 'var(--link)',
  panel: 'var(--surface-2)',
  bg: 'var(--surface)',
  none: 'none',
}
const col = (c: SkColor | undefined, def: SkColor) => COLOR[c ?? def]

export interface Readout {
  /** Label key ('@key') or literal. */
  k: string
  v: SkText
  tone?: 'ok' | 'bad' | 'warn'
}

export function skText(kind: string, t: SkText, lang: Lang): string {
  const labels = SCENE_TEXT[kind]?.labels ?? {}
  const word = (s: string) => (s.startsWith('@') ? (labels[s.slice(1)]?.[lang] ?? s.slice(1)) : s)
  const parts: string[] = []
  if (t.t) parts.push(word(t.t))
  if (t.n !== undefined) parts.push(`${fmt(t.n, lang, t.d ?? 0)}${t.u ? ` ${unitText(t.u, lang)}` : ''}`)
  return parts.join(t.t && t.n !== undefined ? ' ' : '') + (t.post ? word(t.post) : '')
}

function Item({ it, kind, lang, id }: { it: SkItem; kind: string; lang: Lang; id: string }) {
  switch (it.k) {
    case 'line':
      return <line x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={col(it.c, 'ink')} strokeWidth={it.w ?? 1.5} strokeDasharray={it.dash ? '5 4' : undefined} opacity={it.o} strokeLinecap="round" />
    case 'arrow':
      return <line x1={it.x1} y1={it.y1} x2={it.x2} y2={it.y2} stroke={col(it.c, 'ink')} strokeWidth={it.w ?? 2} strokeDasharray={it.dash ? '5 4' : undefined} markerEnd={`url(#${id}-arrow-${it.c ?? 'ink'})`} />
    case 'rect':
      return <rect x={it.x} y={it.y} width={Math.max(0, it.w)} height={Math.max(0, it.h)} rx={it.r ?? 0} fill={col(it.fill, 'none')} stroke={col(it.c, 'none')} strokeWidth={it.sw ?? 1.5} opacity={it.o} strokeDasharray={it.dash ? '5 4' : undefined} />
    case 'circle':
      return <circle cx={it.x} cy={it.y} r={Math.max(0, it.r)} fill={col(it.fill, 'none')} stroke={col(it.c, 'none')} strokeWidth={it.sw ?? 1.5} opacity={it.o} />
    case 'poly': {
      const pts: string[] = []
      for (let i = 0; i + 1 < it.pts.length; i += 2) pts.push(`${it.pts[i]},${it.pts[i + 1]}`)
      const P = it.closed ? 'polygon' : 'polyline'
      return <P points={pts.join(' ')} fill={col(it.fill, 'none')} stroke={col(it.c, 'ink')} strokeWidth={it.w ?? 1.5} strokeDasharray={it.dash ? '5 4' : undefined} opacity={it.o} strokeLinejoin="round" />
    }
    case 'text':
      return (
        <text x={it.x} y={it.y} fontSize={it.size ?? 12} fill={col(it.c, 'ink')} textAnchor={it.anchor ?? 'start'} fontWeight={it.bold ? 800 : 500} fontFamily={it.mono ? 'var(--font-mono, monospace)' : undefined}>
          {skText(kind, it, lang)}
        </text>
      )
    case 'cells': {
      const cw = it.w / it.cols
      const ch = it.h / it.rows
      return (
        <g>
          {it.v.map((v, i) => {
            const x = it.x + (i % it.cols) * cw
            const y = it.y + Math.floor(i / it.cols) * ch
            const fill = v < 0 ? col(it.hi, 'accent') : `rgb(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)})`
            return <rect key={i} x={x} y={y} width={cw + 0.2} height={ch + 0.2} fill={fill} />
          })}
        </g>
      )
    }
  }
}

const MARKS: SkColor[] = ['ink', 'muted', 'ok', 'bad', 'warn', 'a', 'b', 'c', 'd', 'e', 'accent']

export function SketchPicture({ kind, base, sketch, lang, label, id = 'sk' }: { kind: string; base?: Sketch; sketch?: Sketch; lang: Lang; label: string; id?: string }) {
  const w = sketch?.w ?? base?.w ?? 640
  const h = sketch?.h ?? base?.h ?? 300
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full rounded-(--radius-md) border-(length:--stroke) border-outline bg-card" role="img" aria-label={label}>
      <defs>
        {MARKS.map((c) => (
          <marker key={c} id={`${id}-arrow-${c}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={COLOR[c]} />
          </marker>
        ))}
      </defs>
      {(base?.items ?? []).map((it, i) => (
        <Item key={`b${i}`} it={it} kind={kind} lang={lang} id={id} />
      ))}
      {(sketch?.items ?? []).map((it, i) => (
        <Item key={`s${i}`} it={it} kind={kind} lang={lang} id={id} />
      ))}
    </svg>
  )
}

export default function SketchView({ params, frame, run, lang, kid }: SceneViewProps) {
  const kind = String(params.kind)
  const f = frame as Frame & { base?: Sketch; sk?: Sketch; aria?: string; out?: Readout[] }
  const base = (run?.frames[0] as typeof f | undefined)?.base ?? f.base
  const out = f.out ?? []
  const label = [skText(kind, { t: f.aria ?? '@scene' }, lang), ...out.map((o) => `${skText(kind, { t: o.k }, lang)}: ${skText(kind, o.v, lang)}`)].join('. ')
  return (
    <div className="grid gap-3">
      <SketchPicture kind={kind} base={base} sketch={f.sk} lang={lang} label={label} id={`sk-${kind}`} />
      {out.length > 0 && (
        <dl className={cn('m-0 flex flex-wrap gap-2', kid && 'text-lg')} aria-live="polite" data-testid="lab-readouts">
          {out.map((o, i) => (
            <Fragment key={i}>
              <div className={cn('flex items-baseline gap-2 rounded-(--radius-md) border-(length:--stroke-thin) border-outline px-3 py-1', o.tone === 'ok' && 'bg-(--ok-bg)', o.tone === 'bad' && 'bg-(--danger-bg)', o.tone === 'warn' && 'bg-(--warn-bg)')}>
                <dt className="text-sm text-muted-foreground">{skText(kind, { t: o.k }, lang)}</dt>
                <dd className="m-0 font-mono font-bold">{skText(kind, o.v, lang)}</dd>
              </div>
            </Fragment>
          ))}
        </dl>
      )}
    </div>
  )
}
