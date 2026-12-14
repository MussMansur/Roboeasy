import { useEffect, useRef, useState } from 'react'
import { Focus, Play } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { CodeEditor } from './code-editor'
import { chassis, field, mounts, wiring } from '@/lib/electronics/rover'
import type { CircuitDoc } from '@/lib/electronics/board'
import { CodeError } from '@/lib/electronics/lang'
import type { Fault } from '@/lib/electronics/sim'
import type { ElectronicsText } from '@/lib/i18n/electronics'
import type { Locale } from '@/lib/i18n/config'
import { roverText } from '@/lib/i18n/rover'
import type { RoverRun, Trial } from '@/lib/electronics/rover-physics'

interface Props {
  arena?: boolean
  doc: CircuitDoc
  code: string
  edit: (code: string) => void
  change: (doc: CircuitDoc) => void
  close: () => void
  t: ElectronicsText
  lang: Locale
  message: (error: CodeError) => string
  fault: (error: Fault) => string
}
const arrows = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']
export function RobotTest({ doc, code, edit, change, close, t, lang, message, fault, arena }: Props) {
  const text = roverText(lang)
  const { motors, sonar, lines, tools } = mounts(doc)
  const { modules, issue } = wiring(doc)
  const [mode, setMode] = useState<'idle' | 'code' | 'manual'>('idle')
  const [paused, setPaused] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [line, setLine] = useState<number | null>(null)
  const [serial, setSerial] = useState('')
  const [hud, show] = useState('')
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const camera = useRef<Pick<ReturnType<typeof import('./three/rover-scene').createStage>, 'home' | 'follow'> | null>(null)
  const [following, setFollowing] = useState(false)
  const halt = useRef(false)
  const keys = useRef(new Set<string>())
  const active = mode !== 'idle'
  function pause(value: boolean) {
    keys.current.clear()
    halt.current = value
    setPaused(value)
  }
  function start(next: typeof mode) {
    pause(false)
    if (next === 'idle') setFollowing(false)
    setReady(false)
    setError('')
    setLine(null)
    setSerial('')
    setMode(next)
  }
  useEffect(() => {
    if (issue || !canvas) return
    const el = canvas
    let dead = false,
      frame = 0
    let run: RoverRun | undefined, physics: Trial | undefined
    let view: ReturnType<typeof import('./three/rover-scene').createStage> | undefined
    const held = keys.current
    const clear = () => held.clear()
    function key(e: KeyboardEvent) {
      if (mode !== 'manual' || !arrows.includes(e.key)) return
      e.preventDefault()
      if (e.type === 'keydown' && !halt.current) held.add(e.key)
      else held.delete(e.key)
    }
    function fail(e: unknown) {
      if (dead) return
      cancelAnimationFrame(frame)
      if (e instanceof CodeError) {
        setError(message(e))
        setLine(e.line)
      } else setError(text.failed)
    }
    function telemetry(p: Trial) {
      const values = [
        (p.ticks / 120).toFixed(1) + ' s',
        ...p.speed.map((v, i) => (i ? 'R ' : 'L ') + Math.round((v * 30) / Math.PI) + ' rpm'),
      ]
      if (sonar.length) values.push((p.distance()?.toFixed(1) ?? '—') + ' ' + t.lab.cm)
      lines.forEach((_, i) => values.push('IR' + (i + 1) + ' ' + (p.line(i) ? 'LOW' : 'HIGH')))
      if (doc.robot?.gps) {
        const pos = p.body.translation()
        values.push('GPS X ' + pos.x.toFixed(1) + ' Y ' + pos.z.toFixed(1) + ' ' + t.lab.cm)
      }
      if (doc.robot?.gyro) values.push(text.gyro + ' ' + (-p.body.angvel().y * 180 / Math.PI).toFixed(1) + '°/s')
      for (const tool of tools) {
        const reading = tool.type === 'servo' ? Math.round(p.outputs?.servos[tool.id] ?? 90) + '°'
          : Math.round((p.outputs?.motors[tool.id] ?? 0) * 200) + ' rpm'
        values.push(tool.id + ' ' + reading)
      }
      show(values.join(' · '))
    }
    async function setup() {
      const [{ createStage }, { initPhysics, RoverRun, Trial }] = await Promise.all([
        import('./three/rover-scene'),
        import('@/lib/electronics/rover-physics'),
      ])
      await initPhysics()
      if (dead) return
      if (mode === 'code') run = new RoverRun(doc, code)
      physics = run?.physics ?? new Trial(chassis(doc), field)
      view = createStage(el, field, physics.model)
      camera.current = view
      view.sync(physics)
      if (following) view.follow()
      telemetry(physics)
      setReady(true)
      if (mode === 'idle') return
      let last = performance.now(),
        stamp = 0
      function tick(now: number) {
        if (dead || !physics || !view) return
        try {
          if (!halt.current) {
            const elapsed = Math.max(0, now - last) / 1000
            if (run) {
              const state = run.advance(elapsed)
              const status = run.sim.status
              if (status.kind === 'error') throw status.error
              if (status.kind === 'shorted') {
                setError(t.lab.shorted)
                return
              }
              if (state?.faults.length) setError(state.faults.map(fault).join(' · '))
            } else {
              const [up, down, left, right] = arrows.map((k) => Number(held.has(k) || held.has('touch' + k)))
              const clamp = (n: number) => Math.max(-1, Math.min(1, n))
              physics.advance(elapsed, clamp(up - down + right - left), clamp(up - down - right + left))
            }
            view.sync(physics)
            if (now - stamp >= 90) {
              stamp = now
              telemetry(physics)
              if (run) {
                const board = run.sim.board
                const out = board.serialOut
                board.serialOut = ''
                if (out) setSerial((old) => (old + out).slice(-3000))
              }
            }
          }
          last = now
          frame = requestAnimationFrame(tick)
        } catch (e) {
          fail(e)
        }
      }
      frame = requestAnimationFrame(tick)
    }
    setReady(false)
    show('')
    el.addEventListener('webglcontextlost', fail)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('blur', clear)
    setup().catch(fail)
    return () => {
      dead = true
      clear()
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', clear)
      el.removeEventListener('webglcontextlost', fail)
      camera.current = null
      view?.dispose()
      physics?.dispose()
    }
    // Code edits stop the run. The idle preview depends only on the circuit.
  }, [doc, mode, canvas])
  const update = (fn: (p: CircuitDoc['parts'][number]) => void) => {
    const next = structuredClone(doc)
    next.parts.forEach(fn)
    change(next)
  }
  const select = 'rounded border border-border bg-card px-2 py-1.5'
  const board = doc.board ?? 'uno'
  const content = (
    <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
      <div className="grid min-w-0 content-start gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {active ? (
            <>
              <Button size="sm" onClick={() => start('idle')}>
                {text.reset}
              </Button>
              <Button variant="secondary" size="sm" disabled={!ready || !!line} onClick={() => pause(!paused)}>
                {paused ? text.resume : text.pause}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" disabled={!ready || !!issue} onClick={() => start('code')} data-testid="robot-run">
                <Play />
                {t.lab.run} C++
              </Button>
              <Button variant="secondary" size="sm" disabled={!ready || !!issue} onClick={() => start('manual')}>
                {text.manual}
              </Button>
            </>
          )}
          <Button size="sm" variant="secondary" onClick={close}>
            {arena ? text.builder : text.back}
          </Button>
          {!issue && <div className="ml-auto flex min-w-0 max-w-full flex-wrap gap-1 rounded-lg bg-surface-2 p-1">
            <Button size="sm" variant={following ? 'ghost' : 'secondary'} aria-pressed={!following}
              disabled={!ready} onClick={() => { setFollowing(false); camera.current?.home() }}>
              <Focus />{text.home}
            </Button>
            <Button size="sm" variant={following ? 'secondary' : 'ghost'} aria-pressed={following}
              disabled={!ready} onClick={() => { setFollowing(true); camera.current?.follow() }}>
              {text.follow}
            </Button>
          </div>}
        </div>
        {issue && (
          <p role="alert" className="font-bold text-destructive">
            {text[issue]} {text.hint}
          </p>
        )}
        {error && (
          <p role="alert" className="font-bold text-destructive">
            {error}
          </p>
        )}
        {!issue && (
          <div className="relative overflow-hidden rounded-(--radius-md) border-2 border-outline">
            <canvas
              className="block h-[40svh] min-h-60 w-full touch-none lg:h-[48vh]"
              ref={setCanvas}
              aria-label={text.title}
            />
            {!ready && !error && <span className="absolute inset-0 grid place-items-center">{text.loading}</span>}
          </div>
        )}
        <output data-testid="robot-data" className="font-mono text-sm font-bold tabular-nums">
          {hud}
        </output>
        {mode === 'manual' && (
          <div className="flex flex-wrap items-center gap-2">
            {['↑', '↓', '←', '→'].map((arrow, i) => {
              const k = 'touch' + arrows[i]
              return (
                <Button
                  className="touch-none"
                  key={arrow}
                  disabled={paused}
                  aria-label={text.directions[i]}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    keys.current.add(k)
                  }}
                  onLostPointerCapture={() => keys.current.delete(k)}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {arrow}
                </Button>
              )
            })}
            <Button variant="secondary" onClick={() => keys.current.clear()}>
              {t.lab.stop}
            </Button>
            <small>{text.drive}</small>
          </div>
        )}
        <fieldset
          disabled={active}
          className="flex min-w-0 flex-wrap items-center gap-3 text-sm font-bold disabled:opacity-70"
        >
          {motors.length === 2 && (
            <>
              <label>
                {text.wheels}{' '}
                <select
                  className={select}
                  value={motors[0].props.wheelMm ?? 60}
                  onChange={(e) =>
                    update((p) => {
                      if (p.type === 'motor') p.props.wheelMm = e.target.value === '80' ? 80 : 60
                    })
                  }
                >
                  <option value="60">60 {text.mm}</option>
                  <option value="80">80 {text.mm}</option>
                </select>
              </label>
              <label>
                {text.left}{' '}
                <select
                  className={select}
                  value={motors[0].id}
                  onChange={(e) =>
                    update((p) => {
                      if (p.type === 'motor') p.props.leftDrive = p.id === e.target.value
                    })
                  }
                >
                  {motors.map((p) => (
                    <option key={p.id}>{p.id}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          {sonar.length === 1 && (
            <label>
              {text.direction}{' '}
              <select
                className={select}
                value={sonar[0].props.facing ?? 0}
                onChange={(e) =>
                  update((p) => {
                    if (p.type === 'ultrasonic') p.props.facing = Number(e.target.value) as 0 | 90 | 180 | 270
                  })
                }
              >
                {[0, 90, 180, 270].map((a) => (
                  <option value={a} key={a}>
                    {a}°
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
        <div className="flex flex-wrap gap-2 text-xs">
          {modules.map((m, i) => (
            <span
              key={m.id}
              className={
                'rounded bg-surface-2 p-2 font-bold ' +
                (!m.power || m.pins.some((p) => p.conflict) ? 'text-destructive' : '')
              }
            >
              {i < motors.length
                ? i
                  ? text.right
                  : text.left
                : tools.some(tool => tool.id === m.id)
                  ? tools.find(tool => tool.id === m.id)?.type === 'servo' ? t.parts.servo : text.aux
                : doc.parts.find((p) => p.id === m.id)?.type === 'ir'
                  ? 'IR'
                  : board === 'esp32'
                    ? 'HC-SR04P'
                    : 'HC-SR04'}{' '}
              · {m.id} · {!m.power && 'VCC/GND! '}
              {m.pins.map((p) => p.leg.toUpperCase() + ' ' + p.pin + (p.conflict ? '!' : '')).join(' / ')}
            </span>
          ))}
        </div>
      </div>
      <div className="grid min-w-0 content-start gap-2">
        <strong>{t.lab.code} · C++</strong>
        <div className="h-[40vh] min-h-64 overflow-hidden rounded-lg border border-border">
          <CodeEditor
            value={code}
            onChange={(value) => {
              if (active) start('idle')
              edit(value)
            }}
            label={t.lab.code}
            errorLine={line}
            loading={t.lab.loadingEditor}
          />
        </div>
        <strong>{t.lab.serial}</strong>
        <pre
          data-testid="robot-serial"
          ref={(el) => {
            if (el) el.scrollTop = el.scrollHeight
          }}
          className="m-0 h-28 overflow-auto rounded-lg bg-surface-2 p-2 text-xs"
        >
          {serial || t.lab.serialEmpty}
        </pre>
      </div>
    </div>
  )
  if (arena)
    return (
      <section
        className="grid min-w-0 gap-3 rounded-(--radius-lg) border-2 border-outline bg-card p-3 shadow-(--shadow-hard) sm:p-5"
        data-testid="robot-test"
      >
        <h2>
          {text.mine} · {t.lab.boards[board]}
        </h2>
        <p className="m-0 text-sm">{text.live}</p>
        {content}
      </section>
    )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-w-[1380px] gap-3 p-3 sm:p-5" data-testid="robot-test">
        <DialogTitle>
          {text.title} · {t.lab.boards[board]}
        </DialogTitle>
        <DialogDescription>{text.live}</DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  )
}
