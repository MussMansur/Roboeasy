import { useEffect, useRef, useState } from 'react'
import { Focus, Undo2, Redo2, Check, Play } from 'lucide-react'
import {WorkshopLinks} from './workshop-entry'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { movable, chassis, mechanics, mounts, wiring, type XYZ } from '@/lib/electronics/rover'
import { capacity, createModule, type ModuleKind } from '@/lib/electronics/robot-workspace'
import type { BoardId, CircuitDoc } from '@/lib/electronics/board'
import type { Locale } from '@/lib/i18n/config'
import type { ElectronicsText } from '@/lib/i18n/electronics'
import { roverText } from '@/lib/i18n/rover'
import type { createBuilder } from './three/rover-scene'

interface Props {
  doc: CircuitDoc
  t: ElectronicsText
  lang: Locale
  change: (doc: CircuitDoc) => void
  close: () => void
  save: (name: string) => void
  launch: () => void
  sample: () => void
  chooseBoard: (board: BoardId) => void
  steps: { undo: boolean; redo: boolean }
  travel: (direction: 'undo' | 'redo') => void
}
const fixed = ['frame', 'board', 'caster', 'wheels', 'gps', 'gyro'] as const
export function RobotBuilder({ doc, t, lang, change, close, launch, save, steps, travel, sample, chooseBoard }: Props) {
  const text = roverText(lang)
  const [preview, setPreview] = useState<Record<string, number>>({})
  const [selected, select] = useState('@frame')
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const view = useRef<ReturnType<typeof createBuilder> | null>(null)
  const [status, setStatus] = useState<'loading' | 'failed' | 'ready'>('loading')
  const callback = useRef<(id: string) => void>(() => {})
  const m = mechanics(doc)
  const board = doc.board ?? 'uno'
  const { motors } = mounts(doc)
  const { issue, modules } = wiring(doc)
  const devices = doc.parts.filter((p) => Object.hasOwn(capacity, p.type))
  const kindOf = (p: CircuitDoc['parts'][number]) => p.props.auxiliary ? 'aux' : p.type as ModuleKind
  const list = [
    ...fixed.map((key) => ({ id: '@' + key, label: key === 'board' ? t.lab.boards[board] : text[key], installed: !!m[key] })),
    ...devices.map((p) => ({ id: p.id, label: (p.props.auxiliary ? text.aux : t.parts[p.type]) + ' · ' + p.id, installed: !p.props.unmounted })),
  ]
  const current = list.find((p) => p.id === selected) ?? list[0]
  const id = current.id
  const part = devices.find((p) => p.id === id)
  const count = (kind: ModuleKind) => devices.filter((p) => kindOf(p) === kind && !p.props.unmounted).length
  const occupied = !!part && !current.installed && count(kindOf(part)) >= capacity[kindOf(part)]
  const blocked = occupied || (!m.frame && id !== '@frame') || (id === '@wheels' && motors.length !== 2)
  function toggle(next: CircuitDoc, value: boolean) {
    if (id.startsWith('@')) {
      const key = fixed.find((k) => '@' + k === id)!
      next.robot = { ...mechanics(next), [key]: value }
    } else {
      const p = next.parts.find((q) => q.id === id)!
      p.props.unmounted = !value
      if (kindOf(p) === 'motor' && value && motors.length === 1) p.props.wheelMm = motors[0].props.wheelMm ?? 60
    }
    return next
  }
  const ghost = !current.installed && !blocked
  const model = chassis(ghost ? toggle(structuredClone(doc), true) : doc)
  const targets: { id: string; position: XYZ }[] = []
  const motor = id === '@wheels' || (part?.type === 'motor' && !part.props.auxiliary)
  const piece = model.items.find(p => p.id === id && movable(p))
  function place(x: number, z: number) {
    change({ ...doc, robot: { ...m, layout: { ...m.layout, [id]: [x, z] } } })
  }
  const mechanism = m.mechanisms?.[id] ?? { links: [] }
  const links = mechanism.links
  const servo = piece?.kind === 'servo'
  if (piece) piece.preview = preview[id]
  function assemble(next: typeof mechanism) {
    change({ ...doc, robot: { ...m, mechanisms: { ...m.mechanisms, [id]: next } } })
  }
  const places = id === '@board' ? [-4, -2, 0] : motor ? [2, 3, 4] : part?.type === 'ultrasonic' ? [-3, 0, 3] : []
  const value = motor ? m.axle : piece?.position[id === '@board' ? 0 : 2]
  for (const n of places) {
    const position: XYZ = id === '@board' ? [n, 4.5, 0] : motor ? [n, 0, 7.3] : [6, 5, n]
    if (n !== value && !blocked) targets.push({ id: '#' + n, position })
  }
  if (ghost) for (const p of model.items) if (p.id === id) targets.push({ id: 'install', position: p.position })
  function position(n: number) {
    if (!places.includes(n) || blocked) return
    const next = toggle(structuredClone(doc), true)
    next.robot = {
      ...mechanics(next),
      ...(id === '@board' ? { boardX: n as -4 | -2 | 0 } : motor ? { axle: n as 2 | 3 | 4 } : { sonarZ: n as -3 | 0 | 3 }),
    }
    if (piece && !motor) {
      next.robot.layout = { ...m.layout, [id]: id === '@board' ? [n, piece.position[2]] : [piece.position[0], n] }
    }
    change(next)
  }
  function update(fn: (copy: CircuitDoc) => void) {
    const copy = structuredClone(doc)
    copy.robot = { ...m }
    fn(copy)
    change(copy)
  }
  useEffect(() => {
    if (!canvas) return
    let dead = false
    const fail = () => {
      if (!dead) setStatus('failed')
    }
    canvas.addEventListener('webglcontextlost', fail)
    import('./three/rover-scene')
      .then(({ createBuilder }) => {
        if (dead) return
        view.current = createBuilder(canvas, (id) => callback.current(id))
        setStatus('ready')
      })
      .catch(fail)
    return () => {
      dead = true
      canvas.removeEventListener('webglcontextlost', fail)
      view.current?.dispose()
      view.current = null
    }
  }, [canvas])
  useEffect(() => {
    callback.current = (target) => {
      if (target.startsWith('#')) position(Number(target.slice(1)))
      else if (target === 'install' && ghost) change(toggle(structuredClone(doc), true))
      else select(target)
    }
    if (status === 'ready') view.current?.show(model, id, ghost, targets)
  })
  function reset() {
    if (!window.confirm(t.lab.confirmReplace)) return
    update((copy) => {
      copy.robot = { ...m, gps: false, gyro: false, frame: false, board: false, caster: false, wheels: false }
      for (const p of copy.parts) if (Object.hasOwn(capacity, p.type)) p.props.unmounted = true
    })
    select('@frame')
  }
  const wiringRow = modules.find((p) => p.id === id)
  const issueLabel = issue ? (fixed.some((k) => k === issue) ? text.missing + ' · ' : '') + text[issue] : ''
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-w-[1440px] gap-3 p-3 sm:p-5" data-testid="robot-builder">
        <DialogTitle>{text.build}</DialogTitle>
        <DialogDescription>{text.guide}</DialogDescription>
        <WorkshopLinks lang={lang} board={board}/>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={close}>
            {text.back}
          </Button>
          <select
            className="rounded-lg border-2 border-outline bg-card px-2 py-2 text-sm font-bold"
            aria-label={t.lab.board}
            value={board}
            onChange={(e) => {
              chooseBoard(e.target.value as BoardId)
              select('@frame')
            }}
          >
            <option value="uno">{t.lab.boards.uno}</option>
            <option value="esp32">{t.lab.boards.esp32}</option>
          </select>
          {(['undo', 'redo'] as const).map((k) => (
            <Button
              size="sm"
              variant="secondary"
              key={k}
              disabled={!steps[k]}
              onClick={() => travel(k)}
              aria-label={t.lab[k]}
            >
              {k === 'undo' ? <Undo2 /> : <Redo2 />}
            </Button>
          ))}
          <Button variant="ghost" size="sm" onClick={reset}>
            {text.resetModel}
          </Button>
          <Button size="sm" variant="secondary" disabled={!!issue} onClick={() => {
            const name = window.prompt(text.robotName)?.trim()
            if (name) save(name.slice(0, 60))
          }}>{text.saveRobot}</Button>
          <Button
            size="sm"
            className="ml-auto"
            disabled={!!issue || status !== 'ready'}
            data-testid="to-arena"
            onClick={launch}
          >
            <Play />
            {text.arena}
          </Button>
        </div>
        {issue && (
          <strong role="status" className="text-sm text-destructive">
            {issueLabel}
          </strong>
        )}
        <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[230px_minmax(0,1fr)_250px]">
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
            <strong>{text.kit}</strong>
            <div className="flex gap-1.5 overflow-auto pb-2 lg:grid lg:max-h-[44vh]">
              {list.map((p) => (
                <button
                  key={p.id}
                  data-piece={p.id}
                  aria-pressed={id === p.id}
                  className={
                    'flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-outline px-2 text-left text-sm font-bold ' +
                    (id === p.id ? 'bg-primary text-primary-foreground' : 'bg-surface-2')
                  }
                  onClick={() => select(p.id)}
                >
                  {p.installed ? (
                    <Check className="size-4 shrink-0" />
                  ) : (
                    <span className="size-4 shrink-0 rounded-full border" />
                  )}
                  {p.label}
                </button>
              ))}
            </div>
            <details open className="min-w-0 text-xs">
              <summary className="cursor-pointer font-bold">{text.add}</summary>
              <div className="my-2 flex flex-wrap gap-2">
                {(['motor', 'servo', 'aux', 'ultrasonic', 'ir'] as const).map((k) => (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="whitespace-normal px-2 text-xs"
                    data-module={k}
                    key={k}
                    disabled={!m.frame || count(k) >= capacity[k]}
                    onClick={() => {
                      const spare = devices.find((p) => kindOf(p) === k && p.props.unmounted)
                      if (spare) {
                        select(spare.id)
                        return
                      }
                      const next = createModule(doc, k)
                      select(next.id)
                      change(next.doc)
                    }}
                  >
                    + {k === 'aux' ? text.aux : t.parts[k]}
                  </Button>
                ))}
              </div>
              <p className="my-2 font-bold">{text.mechanismHint}</p>
              <span className="text-muted-foreground">{text.snap}</span>
            </details>
          </div>
          <div className="relative min-w-0 overflow-hidden rounded-xl border-2 border-outline">
            <canvas
              ref={setCanvas}
              aria-label={text.build}
              className="block h-[36svh] min-h-64 w-full touch-none lg:h-[61vh]"
            />
            <Button
              size="sm"
              variant="secondary"
              className="absolute right-2 top-2"
              aria-label={text.home}
              onClick={() => view.current?.home()}
            >
              <Focus />
            </Button>
            {status !== 'ready' && (
              <div className="absolute inset-0 grid place-items-center bg-card p-4">{text[status]}</div>
            )}
          </div>
          <div className="grid min-w-0 gap-3 rounded-xl bg-surface-2 p-3 text-sm">
            <strong>{current.label}</strong>
            {blocked && !current.installed ? (
              <p>{occupied ? text.noSpace : !m.frame ? text.frame : text.motors}</p>
            ) : (
              <Button
                size="sm"
                variant={current.installed ? 'secondary' : 'primary'}
                data-testid="mount"
                onClick={() => change(toggle(structuredClone(doc), !current.installed))}
              >
                {current.installed ? text.detach : text.place}
              </Button>
            )}
            {current.installed && (
              <>
                {(servo || piece?.kind === 'aux') && (
                  <section className="grid min-w-0 gap-2 text-xs">
                    <strong>{text.mechanism}</strong>
                    <label className="grid gap-1">{text.testAngle} · {preview[id] ?? (servo ? 90 : 0)}°
                      <input type="range" min={0} max={servo ? 180 : 360} value={preview[id] ?? (servo ? 90 : 0)}
                        onChange={event => setPreview({ ...preview, [id]: +event.target.value })} />
                    </label>
                    <label><input type="checkbox" checked={mechanism.gear !== undefined}
                      onChange={event => assemble(event.target.checked ? { links, gear: 0 } : { links })} /> {text.gear} 1∶1</label>
                    {mechanism.gear !== undefined && <label className="grid">{text.angle} · {mechanism.gear}°
                      <input type="range" min="-180" max="180" value={mechanism.gear}
                        onChange={event => assemble({ links, gear: +event.target.value })} /></label>}
                    <div className="flex flex-wrap gap-1">
                      {(['beam', 'plate', 'finger'] as const).map(kind =>
                        <Button key={kind} data-link={kind} variant="secondary" size="sm" disabled={links.length >= 12}
                          onClick={() => assemble({ ...mechanism, links: [...links, {
                            kind, parent: links.length - 1, length: kind === 'finger' ? 6 : 5, angle: 0, offset: 1,
                          }] })}>+ {text[kind]}</Button>)}
                    </div>
                    {links.map((link, i) => {
                      function patch(values: Partial<typeof link>) {
                        assemble({ ...mechanism, links: links.map((item, j) => i === j ? { ...item, ...values } : item) })
                      }
                      return <details key={i} open={i === links.length - 1} className="rounded-lg bg-card p-2">
                        <summary className="cursor-pointer font-bold">{i + 1} · {text[link.kind]}</summary>
                        <label className="mt-2 grid">{text.pivot}
                          <select className="rounded border bg-card p-1" value={link.parent} onChange={event => patch({ parent: +event.target.value })}>
                            <option value={-1}>{text.shaft}</option>
                            {links.slice(0, i).map((parent, j) => <option key={j} value={j}>{j+1} · {text[parent.kind]}</option>)}
                          </select>
                        </label>
                        {link.parent >= 0 && links[link.parent].kind !== 'finger' && <label className="grid">{text.pivot} · {Math.round(link.offset*100)}%
                          <input type="range" min="0" max="100" value={link.offset*100} onChange={event => patch({offset: +event.target.value/100})} /></label>}
                        <label className="grid">{text.length} · {link.length} {t.lab.cm}
                          <input type="range" min="1" max="12" step="0.5" value={link.length} onChange={event => patch({length: +event.target.value})} /></label>
                        <label className="grid">{text.angle} · {link.angle}°
                          <input type="range" min="-180" max="180" value={link.angle} onChange={event => patch({angle: +event.target.value})} /></label>
                      </details>
                    })}
                    {!!links.length && <Button size="sm" variant="ghost" onClick={() => assemble({...mechanism, links: links.slice(0,-1)})}>{text.removeLast}</Button>}
                  </section>
                )}
                {piece && (
                  <div className="grid gap-2 text-xs">
                    <strong>{text.movePart}</strong>
                    <div className="relative aspect-[8/5] touch-none overflow-hidden rounded-lg border-2 border-outline bg-teal-900"
                      onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
                      onPointerMove={event => {
                        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
                        const rect = event.currentTarget.getBoundingClientRect()
                        const x = (event.clientX - rect.left) / rect.width * 16 - 8
                        const z = (event.clientY - rect.top) / rect.height * 10 - 5
                        place(Math.round(x * 10) / 10, Math.round(z * 10) / 10)
                      }}>
                      {model.items.filter(movable).map(item => (
                        <span key={item.id} className={'absolute rounded border border-white ' +
                          (item.id === id ? 'z-10 cursor-move bg-yellow-400' : 'bg-sky-600')}
                          style={{ left: (8 + item.position[0] - item.size[0]/2) * 6.25 + '%',
                            top: (5 + item.position[2] - item.size[2]/2) * 10 + '%',
                            width: item.size[0] * 6.25 + '%', height: item.size[2] * 10 + '%' }} />
                      ))}
                    </div>
                    {([0, 2] as const).map(axis => {
                      const limit = (axis === 0 ? 8 : 5) - piece.size[axis] / 2
                      return <label key={axis} className="grid gap-1">
                        {axis === 0 ? 'X' : 'Z'} · {piece.position[axis].toFixed(1)} {t.lab.cm}
                        <input type="range" min={-limit} max={limit} step={0.05} value={piece.position[axis]}
                          onChange={event => axis === 0 ? place(+event.target.value, piece.position[2]) : place(piece.position[0], +event.target.value)} />
                      </label>
                    })}
                  </div>
                )}
                {!!places.length && (
                  <div className="grid gap-1">
                    <strong>{motor ? text.axle : text.slot}</strong>
                    <div className="flex flex-wrap gap-2">
                      {places.map((n) => (
                        <Button
                          size="sm"
                          key={n}
                          aria-pressed={value === n}
                          variant={value === n ? 'primary' : 'secondary'}
                          onClick={() => position(n)}
                        >
                          {n} {t.lab.cm}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {motor && motors.length === 2 && (
                  <>
                    <strong>{text.wheels}</strong>
                    <div className="flex gap-2">
                      {([60, 80] as const).map((n) => (
                        <Button
                          key={n}
                          size="sm"
                          aria-pressed={model.radius === n / 20}
                          variant={model.radius === n / 20 ? 'primary' : 'secondary'}
                          onClick={() =>
                            update((copy) => {
                              for (const p of mounts(copy).motors) p.props.wheelMm = n
                            })
                          }
                        >
                          {n} {text.mm}
                        </Button>
                      ))}
                    </div>
                    <Button
                      size="sm"
                      className="whitespace-normal"
                      variant="secondary"
                      onClick={() =>
                        update((copy) => {
                          const [a, b] = mounts(copy).motors
                          a.props.leftDrive = false
                          b.props.leftDrive = true
                        })
                      }
                    >
                      {text.swap}
                    </Button>
                  </>
                )}
                {part?.type === 'motor' && !part.props.auxiliary && (
                  <label className="flex gap-2">
                    <input
                      type="checkbox"
                      checked={!!part.props.reversed}
                      onChange={() =>
                        update((copy) => {
                          copy.parts.find((p) => p.id === id)!.props.reversed = !part.props.reversed
                        })
                      }
                    />
                    {text.reverse}
                  </label>
                )}
                {part?.type === 'ultrasonic' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      update((copy) => {
                        copy.parts.find((p) => p.id === id)!.props.facing = (((part.props.facing ?? 0) + 90) % 360) as
                          | 0
                          | 90
                          | 180
                          | 270
                      })
                    }
                  >
                    {t.lab.rotate.replace(/\s*\(R\)$/, '')} · {part.props.facing ?? 0}°
                  </Button>
                )}
                {wiringRow && (
                  <div className="grid gap-1 font-mono">
                    {wiringRow.pins.map((p) => (
                      <span key={p.leg} className={p.conflict ? 'text-destructive' : ''}>
                        {p.leg.toUpperCase()} → {p.pin}
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
            {motors.map((p, i) => (
              <span key={p.id}>
                {i ? text.right : text.left} · {p.id}
              </span>
            ))}
            <Button variant="secondary" size="sm" className="whitespace-normal" onClick={sample}>
              {text.sketch}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
