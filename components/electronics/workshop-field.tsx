import { useState, useRef, type PointerEvent } from 'react'
import { world, poses, type Project } from '@/lib/electronics/workshop'
import type { Locale } from '@/lib/i18n/config'
import { Button } from '@/components/ui/button'

type Course = NonNullable<Project['course']>
type Kind = 'start' | 'finish' | 'walls' | 'lines' | 'cubes'
type Target = { kind: Kind; i: number; j: number }
type Point = { x: number; y: number }
function target(q: Course, t: Target): Point | undefined {
  switch (t.kind) {
    case 'start':
      return q.start
    case 'finish':
      return q.finish
    case 'lines':
      return q.lines[t.i]?.[t.j]
    default:
      return q[t.kind][t.i]
  }
}
function layout(p: Project): Course {
  const { start, walls, cubes, lines } = world(p)
  return { start, walls, cubes, lines, finish: p.course?.finish }
}
export function CourseEditor({
  p,
  lang,
  change,
}: {
  p: Project
  lang: Locale
  change: (fn: (q: Project) => void) => void
}) {
  const tr = (ru: string, en: string, kk: string) => (lang === 'ru' ? ru : lang === 'kk' ? kk : en)
  const [focus, select] = useState<Target>({ kind: 'start', i: 0, j: 0 })
  const [draft, preview] = useState<Course>()
  const drag = useRef<{ id: number; focus: Target; offset: Point } | null>(null)
  const [large, expand] = useState(false)
  const { w, h } = world(p)
  const q = draft ?? layout(p)
  const point = target(q, focus)
  function apply(fn: (v: Course) => void) {
    change((next) => {
      const v = layout(next)
      fn(v)
      next.course = v
      next.walls = []
    })
  }
  function locate(e: PointerEvent) {
    const svg =
      e.currentTarget instanceof SVGSVGElement ? e.currentTarget : (e.currentTarget as SVGElement).ownerSVGElement!
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  }
  function bind(kind: Kind, i = 0, j = 0) {
    return {
      cursor: 'grab',
      onPointerDown: (e: PointerEvent<SVGElement>) => {
        const key = { kind, i, j },
          pos = target(q, key)!
        const hit = locate(e)
        e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
        drag.current = { id: e.pointerId, focus: key, offset: { x: hit.x - pos.x, y: hit.y - pos.y } }
        select(key)
      },
    }
  }
  function move(e: PointerEvent<SVGSVGElement>, save = false) {
    const active = drag.current
    if (!active || active.id !== e.pointerId) return
    const copy = structuredClone(q)
    const dest = target(copy, active.focus)
    if (!dest) return
    const pos = locate(e)
    dest.x = Math.round(Math.min(w, Math.max(0, pos.x - active.offset.x)))
    dest.y = Math.round(Math.min(h, Math.max(0, pos.y - active.offset.y)))
    if (save) {
      drag.current = null
      preview(undefined)
      apply((v) => Object.assign(v, copy))
    } else preview(copy)
  }
  function cancel() {
    drag.current = null
    preview(undefined)
  }
  function add(kind: Kind) {
    const x = Math.round(w / 2),
      y = Math.round(h / 2)
    const i = kind === 'start' || kind === 'finish' ? 0 : q[kind].length
    apply((v) => {
      if (kind === 'walls') v.walls.push({ x, y, w: 5, h: 35 })
      if (kind === 'cubes') v.cubes.push({ x, y, s: 4 })
      if (kind === 'lines')
        v.lines.push([
          { x, y },
          { x: x + 40, y },
        ])
      if (kind === 'finish') v.finish = { x, y, w: 25, h: 25 }
    })
    select({ kind, i, j: 0 })
  }
  const { start, finish } = q
  const names = {
    start: tr('Старт', 'Start', 'Бастау'),
    finish: tr('Финиш', 'Finish', 'Мәре'),
    walls: tr('Стена', 'Wall', 'Қабырға'),
    lines: tr('Линия', 'Line', 'Сызық'),
    cubes: tr('Кубик', 'Cube', 'Текше'),
  }
  const fields = point ? Object.keys(point).filter((k) => ['x', 'y', 'a', 's', 'w', 'h'].includes(k)) : []
  return (
    <section
      className={
        large
          ? 'fixed inset-0 z-[150] flex flex-col items-center gap-3 overflow-auto bg-card p-4'
          : 'grid min-w-0 gap-2'
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          cancel()
          expand(false)
        }
      }}
    >
      <Button size="sm" variant="secondary" onClick={() => expand(!large)}>
        {large ? tr('Готово', 'Done', 'Дайын') : tr('Изменить поле', 'Edit field', 'Алаңды өзгерту')}
      </Button>
      <svg
        className={
          'touch-none rounded-lg border-2 border-outline bg-white ' +
          (large ? 'h-[60svh] w-full max-w-4xl shrink-0' : 'w-full')
        }
        viewBox={'0 0 ' + w + ' ' + h}
        onPointerMove={(e) => move(e)}
        onPointerUp={(e) => move(e, true)}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        aria-label={tr('Карта поля', 'Field map', 'Алаң картасы')}
      >
        {finish && (
          <rect
            width={finish.w}
            height={finish.h}
            x={finish.x}
            y={finish.y}
            fill="#b7edd4"
            stroke="#078452"
            {...bind('finish')}
          />
        )}
        {q.lines.map((line, i) => (
          <g key={i}>
            <polyline
              points={line.map((a) => a.x + ',' + a.y).join(' ')}
              fill="none"
              stroke="#142238"
              strokeWidth={3}
            />
            {line.map((v, j) => (
              <circle key={j} cx={v.x} cy={v.y} r={4} fill="#3e5269" {...bind('lines', i, j)} />
            ))}
          </g>
        ))}
        {q.walls.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill="#557491" {...bind('walls', i)} />
        ))}
        {q.cubes.map((v, i) => (
          <rect
            key={i}
            x={v.x - v.s}
            y={v.y - v.s}
            width={2 * v.s}
            height={2 * v.s}
            fill="#ef8b26"
            stroke="#a1440c"
            {...bind('cubes', i)}
          />
        ))}
        <g
          transform={'translate(' + start.x + ' ' + start.y + ') rotate(' + (start.a * 180) / Math.PI + ')'}
          {...bind('start')}
        >
          <circle r="13" fill="#bcdbfa" />
          {poses(p).map((m) => (
            <rect
              key={m.id}
              x={-m.size[0] / 2}
              y={-m.size[2] / 2}
              width={m.size[0]}
              height={m.size[2]}
              transform={'translate(' + m.position[0] + ' ' + m.position[2] + ') rotate(' + m.angle + ')'}
              fill={m.kind === 'wheel' ? '#12273b' : '#128675'}
            />
          ))}
          <path d="M0 -4 L11 0 L0 4Z" fill="#fff" />
        </g>
        {point && (
          <circle
            cx={point.x}
            cy={point.y}
            r={7}
            stroke="#e44c28"
            fill="none"
            pointerEvents="none"
            strokeWidth={1.2}
          />
        )}
      </svg>
      <div className="flex flex-wrap gap-1">
        {(['walls', 'lines', 'cubes', 'finish'] as const).map((k) => (
          <Button key={k} size="sm" variant="secondary" onClick={() => add(k)}>
            ＋ {names[k]}
          </Button>
        ))}
      </div>
      <select
        className="max-w-full rounded-md border bg-card p-2"
        aria-label={tr('Объект поля', 'Field object', 'Нысан')}
        value={[focus.kind, focus.i, focus.j].join(':')}
        onChange={(e) => {
          const [kind, i, j] = e.target.value.split(':')
          select({ kind: kind as Kind, i: +i, j: +j })
        }}
      >
        {(['start', 'finish', 'walls', 'cubes', 'lines'] as const).flatMap((k) =>
          (k === 'finish' ? (finish ? [finish] : []) : k === 'start' ? [start] : q[k]).flatMap((o, i) =>
            (Array.isArray(o) ? o : [o]).map((_, j) => (
              <option key={k + i + '-' + j} value={k + ':' + i + ':' + j}>
                {names[k]} {i + 1}
                {k === 'lines' ? ' · ' + (j + 1) : ''}
              </option>
            )),
          ),
        )}
      </select>
      <div className="grid grid-cols-2 gap-1">
        {fields.map((k) => (
          <label key={k}>
            {k === 'a' ? '∠ °' : k + ' cm'}
            <input
              type="number"
              className="w-full rounded-md border bg-card p-2"
              value={k === 'a' ? Math.round((start.a * 180) / Math.PI) : Reflect.get(point!, k)}
              onChange={(e) =>
                apply((v) => {
                  const n = +e.target.value
                  Reflect.set(target(v, focus)!, k, k === 'a' ? (n * Math.PI) / 180 : n)
                })
              }
            />
          </label>
        ))}
      </div>
      {point && focus.kind !== 'start' && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            apply((v) => {
              if (focus.kind === 'finish') delete v.finish
              else if (focus.kind !== 'start') v[focus.kind].splice(focus.i, 1)
            })
            select({ kind: 'start', i: 0, j: 0 })
          }}
        >
          {tr('Удалить объект', 'Remove object', 'Нысанды өшіру')}
        </Button>
      )}
    </section>
  )
}
