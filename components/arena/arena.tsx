'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Circle, Eye, Footprints, Gauge, Play, RotateCcw, Square, Star, Terminal, Volume2, VolumeX, Wand2 } from 'lucide-react'

import type { ArenaScene, ArenaView } from '@/components/arena/arena-scene'
import { Workshop,WorkshopLinks } from '@/components/electronics/workshop-entry'
import { CodeEditor } from '@/components/electronics/code-editor'
import { errorText, faultText } from '@/components/electronics/lab'
import { RobotTest } from '@/components/electronics/robot-test'
import { loadProjects, type SavedProject } from '@/lib/electronics/my-projects'
import { roverExample, wiring } from '@/lib/electronics/rover'
import { loadRobot, storeRobot } from '@/lib/electronics/robot-workspace'
import type { BoardId } from '@/lib/electronics/board'
import type { Workspace } from '@/lib/electronics/my-projects'
import { roverText } from '@/lib/i18n/rover'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { LEVEL_IDS, LEVELS, type LevelId, type Verdict, createChecker, starsFor } from '@/lib/arena/levels'
import { type RobotState, RobotSim } from '@/lib/arena/robot'
import type { World } from '@/lib/arena/world'
import { CodeError } from '@/lib/electronics/lang'
import type { ArenaText } from '@/lib/i18n/arena'
import type { Locale } from '@/lib/i18n/config'
import { getElectronicsText } from '@/lib/i18n/electronics'
import { cn } from '@/lib/utils'

const CODE_KEY = 'roboeasy:arena:code:v1:'
const BEST_KEY = 'roboeasy:arena:best:v1'
const LEVEL_KEY = 'roboeasy:arena:level:v1'
const SPEEDS = [1, 2, 4] as const

type Best = Partial<Record<LevelId, { stars: number; time: number }>>
type Phase =
  | { kind: 'ready' }
  | { kind: 'running' }
  | { kind: 'done'; stars: number; time: number; bumps: number }
  | { kind: 'failed'; why: 'time' | 'ring' }
  | { kind: 'error'; line: number; text: string }

const fill = (text: string, params: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''))

function loadBest(): Best {
  try {
    const raw = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, unknown>
    const out: Best = {}
    for (const id of LEVEL_IDS) {
      const v = raw[id] as { stars?: unknown; time?: unknown } | undefined
      if (v && typeof v.stars === 'number' && typeof v.time === 'number') out[id] = { stars: Math.max(0, Math.min(3, Math.round(v.stars))), time: v.time }
    }
    return out
  } catch {
    return {}
  }
}

const seedFor = (id: LevelId) => (id === 'wall' ? 1 + Math.floor(Math.random() * 997) : 1)

export function Arena({ lang, t }: { lang: Locale; t: ArenaText }) {
  const [workshop,openWorkshop]=useState(false)
  useEffect(()=>openWorkshop(new URLSearchParams(location.search).has('workshop')),[])
  const [board, setBoard] = useState<BoardId | null>()
  const [work, setWork] = useState<Workspace | null>(null)
  const [projects, setProjects] = useState<SavedProject[]>([])
  const [available, setAvailable] = useState<BoardId[]>([])
  const [unsaved, setUnsaved] = useState(false)
  const [starter, setStarter] = useState(false)
  const text = roverText(lang)
  const et = getElectronicsText(lang)
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('robot')
    const selected = id === 'uno' || id === 'esp32' ? id : null
    setProjects(loadProjects().filter(p => !wiring(p.work.doc).issue))
    setAvailable((['uno','esp32'] as const).filter(b => loadRobot(b)))
    setBoard(selected)
    if (!selected) return
    // Nothing built in the lab yet: start from the example robot with ready code.
    const saved = loadRobot(selected)
    if (saved) setWork(saved)
    else {
      const example = roverExample(selected)
      setWork(example)
      setStarter(true)
      setUnsaved(!storeRobot(example))
    }
  }, [])
  function update(next: Workspace) {
    setWork(next)
    setUnsaved(!storeRobot(next))
  }
  function leave(path: string) {
    if (!unsaved || window.confirm(et.lab.confirmReplace)) window.location.assign(path)
  }
  const lab = '/' + lang + '/electronics/lab?build=3d&board=' + (board ?? 'uno')
  if(workshop)return <Workshop arena lang={lang}/>
  if (board === undefined) return <p className="p-4" role="status">{text.loading}</p>
  const picker = <div className="flex flex-wrap items-center gap-2">
    <WorkshopLinks lang={lang} list/>
    <Button size="sm" disabled={!board} variant="secondary" onClick={() => leave('/'+lang+'/arena')}>{text.base}</Button>
    <select aria-label={text.load} value="" className="max-w-full rounded-lg border-2 border-outline bg-card p-2 text-sm font-bold"
      onChange={event => {
        const project = projects.find(p => p.id === event.target.value)
        if (!project || !window.confirm(text.replace)) return
        if (!storeRobot(project.work)) {
          setUnsaved(true)
          return
        }
        window.location.assign('/' + lang + '/arena?robot=' + (project.work.doc.board ?? 'uno'))
      }}>
      <option value="" disabled>{text.load} ({projects.length})</option>
      {projects.map(p => <option key={p.id} value={p.id}>{p.name} · {et.lab.boards[p.work.doc.board ?? 'uno']}</option>)}
    </select>
    <Button size="sm" variant="secondary" onClick={()=>leave(lab)}>{text.build}</Button>
    {(['uno','esp32'] as const).map(b=><Button key={b} size="sm" onClick={()=>leave('/'+lang+'/arena?robot='+b)}>
      {available.includes(b) ? text.mine : text.example} · {et.lab.boards[b]}</Button>)}
  </div>
  if (!board) return <Levels lang={lang} t={t} tools={<>{picker}{unsaved && <p role="alert">{text.storage}</p>}</>} />
  return <div className="mx-auto grid w-full max-w-[1560px] grid-cols-[minmax(0,1fr)] gap-4 px-3 py-5 sm:px-5">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="m-0 text-3xl md:text-4xl">{t.title}</h1>
      <div className="flex flex-wrap gap-2">
        {work && <Button size="sm" variant="secondary" onClick={()=>{
          const sample = roverExample(board).code
          if (work.code !== sample && (!work.code.trim() || window.confirm(text.sampleConfirm))) update({...work,code:sample})
        }}>{text.sketch}</Button>}
        <Button size="sm" variant="secondary" onClick={()=>leave('/'+lang+'/arena')}>{t.levels}</Button>
      </div>
    </header>
    {picker}
    {unsaved && <p role="alert">{text.storage}</p>}
    {starter && <p role="status" className="m-0 text-sm text-muted-foreground">{text.starter}</p>}
    {work ? <RobotTest arena doc={work.doc} code={work.code} edit={code=>update({...work,code})}
      change={doc=>update({...work,doc})} close={()=>leave(lab)} t={et} lang={lang}
      message={e=>fill(et.lab.errorLine,{line:e.line,text:errorText(e,et)})} fault={f=>faultText(f,et)} />
      : <Card><p>{text.unavailable}</p><Button onClick={()=>leave(lab)}>{text.builder}</Button></Card>}
  </div>
}

function Levels({ lang, t, tools }: { lang: Locale; t: ArenaText; tools: React.ReactNode }) {
  const et = getElectronicsText(lang)
  const [level, setLevel] = useState<LevelId>('drive')
  const [code, setCode] = useState(LEVELS.drive.starter)
  const [phase, setPhase] = useState<Phase>({ kind: 'ready' })
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const [hud, setHud] = useState<RobotState | null>(null)
  const [serial, setSerial] = useState('')
  const [best, setBest] = useState<Best>({})
  const [view, setView] = useState<ArenaView>('iso')
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1)
  const [trail, setTrail] = useState(true)
  const [sound, setSound] = useState(true)
  const [gl, setGl] = useState<'loading' | 'ok' | 'none'>('loading')

  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<ArenaScene | null>(null)
  const world = useRef<World>(LEVELS.drive.world(1))
  const seed = useRef(1)
  const run = useRef<{ sim: RobotSim; check: (s: RobotState) => Verdict; raf: number; last: number; hudAt: number } | null>(null)
  const speedRef = useRef(speed)
  speedRef.current = speed
  const soundRef = useRef(sound)
  soundRef.current = sound
  const audio = useRef<{ ctx: AudioContext; osc: OscillatorNode | null; gain: GainNode; freq: number } | null>(null)
  const levelRef = useRef(level)
  levelRef.current = level

  // ── Saved state ──
  useEffect(() => {
    setBest(loadBest())
    const saved = localStorage.getItem(LEVEL_KEY) as LevelId | null
    if (saved && (LEVEL_IDS as readonly string[]).includes(saved)) setLevel(saved)
  }, [])

  // ── The 3D scene ──
  useEffect(() => {
    let disposed = false
    void (async () => {
      const [THREE, { OrbitControls }, { RoundedBoxGeometry }, { mergeGeometries }, { createToon }, { createArenaScene }] = await Promise.all([
        import('three'),
        import('three/examples/jsm/controls/OrbitControls.js'),
        import('three/examples/jsm/geometries/RoundedBoxGeometry.js'),
        import('three/examples/jsm/utils/BufferGeometryUtils.js'),
        import('@/components/electronics/three/toon'),
        import('@/components/arena/arena-scene'),
      ])
      if (disposed || !host.current) return
      const s = createArenaScene({ THREE, OrbitControls, RoundedBoxGeometry, mergeGeometries, createToon }, host.current, t.title)
      if (!s) {
        setGl('none')
        return
      }
      scene.current = s
      s.setWorld(world.current)
      setGl('ok')
    })()
    return () => {
      disposed = true
      scene.current?.dispose()
      scene.current = null
    }
  }, [t.title])

  useEffect(() => scene.current?.setView(view), [view, gl])
  useEffect(() => scene.current?.setTrail(trail), [trail, gl])

  // ── Sound of the buzzer ──
  const setTone = useCallback((freq: number) => {
    const a = audio.current
    if (!a) return
    const want = soundRef.current ? freq : 0
    if (want === a.freq) return
    a.freq = want
    if (a.osc) {
      a.osc.stop()
      a.osc.disconnect()
      a.osc = null
    }
    if (want > 0) {
      const osc = a.ctx.createOscillator()
      osc.type = 'square'
      osc.frequency.value = Math.min(8000, Math.max(30, want))
      osc.connect(a.gain)
      osc.start()
      a.osc = osc
    }
  }, [])

  // ── Running ──
  const stop = useCallback(() => {
    const r = run.current
    if (r) cancelAnimationFrame(r.raf)
    run.current = null
    setTone(0)
  }, [setTone])

  const reset = useCallback(
    (id: LevelId = levelRef.current) => {
      stop()
      seed.current = seedFor(id)
      world.current = LEVELS[id].world(seed.current)
      scene.current?.setWorld(world.current)
      scene.current?.setPassed(0)
      setPhase({ kind: 'ready' })
      setVerdict(null)
      setHud(null)
      setSerial('')
    },
    [stop],
  )

  const start = useCallback(() => {
    reset()
    const id = levelRef.current
    let sim: RobotSim
    try {
      sim = new RobotSim(code, world.current, seed.current)
    } catch (e) {
      if (e instanceof CodeError) {
        setPhase({ kind: 'error', line: e.line, text: errorText(e, et) })
        return
      }
      throw e
    }
    if (!audio.current && typeof AudioContext !== 'undefined') {
      const ctx = new AudioContext()
      const gain = ctx.createGain()
      gain.gain.value = 0.04
      gain.connect(ctx.destination)
      audio.current = { ctx, osc: null, gain, freq: 0 }
    }
    void audio.current?.ctx.resume()
    const check = createChecker(id, world.current)
    let serialText = ''
    const frame = (now: number) => {
      const r = run.current
      if (!r) return
      const dt = Math.min(50, now - r.last) * speedRef.current
      r.last = now
      const s = sim.step(dt, 14)
      const v = check(s)
      scene.current?.setRobot(s)
      const passed = v.goals.filter(Boolean).length
      if (id === 'square' || id === 'line') scene.current?.setPassed(Math.min(passed, world.current.zones.filter((z) => z.kind === 'checkpoint').length))
      setTone(s.tone)
      if (sim.board.serialOut) {
        serialText = (serialText + sim.board.serialOut).slice(-6000)
        sim.board.serialOut = ''
      }
      const ended = v.done || v.failed || sim.status.kind === 'error'
      if (now - r.hudAt > 90 || ended) {
        r.hudAt = now
        setHud(s)
        setVerdict(v)
        setSerial(serialText)
      }
      if (sim.status.kind === 'error') {
        const e = sim.status.error
        stop()
        setPhase({ kind: 'error', line: e.line, text: errorText(e, et) })
        return
      }
      if (v.done) {
        stop()
        const stars = starsFor(id, s)
        const time = Math.round(s.t / 100) / 10
        setPhase({ kind: 'done', stars, time, bumps: s.bumps })
        setBest((b) => {
          const old = b[id]
          if (old && (old.stars > stars || (old.stars === stars && old.time <= time))) return b
          const next = { ...b, [id]: { stars, time } }
          localStorage.setItem(BEST_KEY, JSON.stringify(next))
          return next
        })
        return
      }
      if (v.failed) {
        stop()
        setPhase({ kind: 'failed', why: v.failed })
        return
      }
      r.raf = requestAnimationFrame(frame)
    }
    run.current = { sim, check, raf: requestAnimationFrame(frame), last: performance.now(), hudAt: 0 }
    setPhase({ kind: 'running' })
  }, [code, et, reset, setTone, stop])

  useEffect(
    () => () => {
      stop()
      void audio.current?.ctx.close()
    },
    [stop],
  )

  // ── Levels and code ──
  useEffect(() => {
    const saved = localStorage.getItem(CODE_KEY + level)
    setCode(saved ?? LEVELS[level].starter)
    localStorage.setItem(LEVEL_KEY, level)
    reset(level)
  }, [level, reset])

  const onCode = useCallback((value: string) => {
    setCode(value)
    localStorage.setItem(CODE_KEY + levelRef.current, value)
  }, [])
  const replaceCode = (value: string, question: string) => {
    if (value === code || window.confirm(question)) onCode(value)
  }

  const info = LEVELS[level]
  const text = t.levelNames[level]
  const running = phase.kind === 'running'
  const levelIndex = LEVEL_IDS.indexOf(level)
  const nextLevel = LEVEL_IDS[levelIndex + 1]
  const shown = hud
  const status =
    phase.kind === 'done'
      ? t.status.done
      : phase.kind === 'failed'
        ? phase.why === 'ring'
          ? t.status.ring
          : fill(t.status.time, { limit: info.limit })
        : phase.kind === 'error'
          ? t.status.error
          : phase.kind === 'running'
            ? t.status.running
            : t.status.ready
  const pill =
    'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-(--radius-pill) border-(length:--stroke-thin) border-outline px-3 text-sm font-bold transition-colors'

  return (
    <div className="mx-auto grid w-full max-w-[1680px] grid-cols-[minmax(0,1fr)] gap-4 px-3 py-5 sm:px-5 md:py-6">
      <header className="grid gap-3">
        <div className="grid max-w-3xl gap-1.5">
          <h1 className="m-0 text-3xl md:text-4xl">{t.title}</h1>
          <p className="m-0 text-muted-foreground">{t.intro}</p>
        </div>
          {tools}
        <nav aria-label={t.levels} className="-mx-1 overflow-x-auto px-1 pb-1">
          <ol className="m-0 flex list-none gap-2 p-0">
            {LEVEL_IDS.map((id, i) => {
              const b = best[id]
              const active = id === level
              return (
                <li key={id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setLevel(id)}
                    aria-current={active ? 'step' : undefined}
                    data-level={id}
                    className={cn(
                      'grid min-w-28 cursor-pointer gap-0.5 rounded-(--radius-md) border-(length:--stroke-thin) border-outline px-3 py-2 text-left transition-colors',
                      active ? 'bg-primary text-primary-foreground shadow-(--shadow-press)' : 'bg-card hover:bg-surface-2',
                    )}
                  >
                    <span className="text-xs font-bold opacity-75">{id === 'free' ? '∞' : i + 1}</span>
                    <span className="text-sm font-bold">{t.levelNames[id].name}</span>
                    {id !== 'free' && (
                      <span className="flex gap-0.5" aria-label={`${b?.stars ?? 0}/3`}>
                        {[0, 1, 2].map((k) => (
                          <Star key={k} className={cn('size-3.5', k < (b?.stars ?? 0) ? 'fill-[#ffc531] text-[#b98900]' : 'opacity-35')} aria-hidden="true" />
                        ))}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(380px,1fr)]">
        {/* ── Left: the arena and the task ── */}
        <div className="grid min-w-0 content-start gap-4">
          <Card flat className="relative gap-0 overflow-hidden p-0 sm:p-0">
            <div ref={host} className="relative aspect-[16/10] w-full bg-[#dfe6f0]" data-testid="arena-stage">
              {gl === 'none' && <p className="absolute inset-0 m-0 grid place-items-center p-6 text-center text-muted-foreground">{t.noGl}</p>}
            </div>
            {/* Telemetry over the arena */}
            <dl className="pointer-events-none absolute top-2 left-2 m-0 flex flex-wrap gap-1.5 text-xs font-bold" data-testid="arena-hud">
              <Hud label={t.hud.time} value={`${((shown?.t ?? 0) / 1000).toFixed(1)} s`} />
              <Hud label={t.hud.speed} value={(shown?.speed ?? 0).toFixed(0)} />
              <Hud label={t.hud.sonar} value={shown?.sonar != null ? `${shown.sonar < 400 ? shown.sonar.toFixed(0) : '—'} cm` : '—'} />
              <Hud label={t.hud.line} value={`${shown?.lineL ? '●' : '○'} ${shown?.lineR ? '●' : '○'}`} />
              <Hud label={t.hud.led} value={shown?.led ? 'ON' : 'off'} on={shown?.led} />
              <Hud label={t.hud.bumps} value={String(shown?.bumps ?? 0)} />
            </dl>
            <div
              className="absolute top-2 right-2 flex gap-1 rounded-(--radius-pill) border-(length:--stroke-thin) border-outline bg-card/90 p-1"
              role="group"
              aria-label={t.view}
            >
              {(['iso', 'top', 'chase'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  aria-pressed={view === v}
                  className={cn(
                    'min-h-8 cursor-pointer rounded-(--radius-pill) px-2.5 text-xs font-bold',
                    view === v ? 'bg-primary text-primary-foreground' : 'hover:bg-surface-2',
                  )}
                >
                  {t.views[v]}
                </button>
              ))}
            </div>
            {(phase.kind === 'done' || phase.kind === 'failed') && (
              <div
                className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-3 border-t-(length:--stroke-thin) border-outline bg-card/95 px-4 py-3"
                role="status"
                data-testid="arena-result"
              >
                <div className="grid gap-0.5">
                  <strong className="text-lg">{status}</strong>
                  {phase.kind === 'done' && (
                    <span className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="flex gap-0.5" aria-label={`${phase.stars}/3`} data-testid="arena-stars">
                        {[0, 1, 2].map((k) => (
                          <Star key={k} className={cn('size-5', k < phase.stars ? 'fill-[#ffc531] text-[#b98900]' : 'opacity-30')} aria-hidden="true" />
                        ))}
                      </span>
                      {fill(t.result, { time: phase.time, bumps: phase.bumps })}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={start}>
                    <RotateCcw aria-hidden="true" />
                    {t.again}
                  </Button>
                  {phase.kind === 'done' && nextLevel && (
                    <Button size="sm" variant="primary" onClick={() => setLevel(nextLevel)}>
                      {t.next}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </Card>

          <Card flat className="gap-3 p-4" data-testid="arena-task">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="m-0 text-xl">{text.name}</h2>
              {best[level] && <span className="text-sm font-bold text-muted-foreground">{fill(t.best, { time: best[level]!.time })}</span>}
            </div>
            <p className="m-0">{level === 'free' ? t.freeHint : text.task}</p>
            {level === 'wall' && <p className="m-0 text-sm text-muted-foreground">{t.randomWall}</p>}
            {text.goals.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <h3 className="m-0 text-sm font-bold text-muted-foreground uppercase">{t.goals}</h3>
                  <ul className="m-0 grid list-none gap-1 p-0" data-testid="arena-goals">
                    {text.goals.map((g, i) => {
                      const ok = verdict?.goals[i] ?? false
                      return (
                        <li key={g} className="flex items-center gap-2" data-done={ok ? 'true' : 'false'}>
                          {ok ? <Check className="size-4 text-[#1f9d55]" aria-hidden="true" /> : <Circle className="size-4 opacity-40" aria-hidden="true" />}
                          {g}
                        </li>
                      )
                    })}
                  </ul>
                </div>
                <div className="grid content-start gap-1.5">
                  <h3 className="m-0 text-sm font-bold text-muted-foreground uppercase">★</h3>
                  <ul className="m-0 grid list-none gap-1 p-0 text-sm">
                    {t.stars.map((s, i) => (
                      <li key={s} className="flex items-center gap-2">
                        <Star className={cn('size-4', i < (best[level]?.stars ?? 0) ? 'fill-[#ffc531] text-[#b98900]' : 'opacity-40')} aria-hidden="true" />
                        {fill(s, { par: info.par })}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </Card>

          <Card flat className="gap-2 p-4">
            <h2 className="m-0 text-base">{t.pins}</h2>
            <dl className="m-0 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
              {t.pinRows.map(([pin, what]) => (
                <div key={pin} className="contents">
                  <dt className="font-mono font-bold">{pin}</dt>
                  <dd className="m-0 text-muted-foreground">{what}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        {/* ── Right: the code ── */}
        <div className="grid min-w-0 content-start gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {running ? (
              <Button variant="danger" onClick={() => reset()} data-testid="arena-stop">
                <Square aria-hidden="true" />
                {t.stop}
              </Button>
            ) : (
              <Button variant="primary" onClick={start} data-testid="arena-run">
                <Play aria-hidden="true" />
                {t.run}
              </Button>
            )}
            <Button onClick={() => reset()} disabled={phase.kind === 'ready'} data-testid="arena-reset">
              <RotateCcw aria-hidden="true" />
              {t.reset}
            </Button>
            <div className="flex items-center gap-1" role="group" aria-label={t.speed}>
              <Gauge className="size-4 text-muted-foreground" aria-hidden="true" />
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  aria-pressed={speed === s}
                  className={cn(pill, speed === s ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-surface-2')}
                >
                  {s}×
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setTrail((v) => !v)} aria-pressed={trail} className={cn(pill, trail ? 'bg-surface-2' : 'bg-card')}>
              <Footprints className="size-4" aria-hidden="true" />
              {t.trail}
            </button>
            <button type="button" onClick={() => setSound((v) => !v)} aria-pressed={sound} className={cn(pill, 'bg-card')} aria-label={t.sound}>
              {sound ? <Volume2 className="size-4" aria-hidden="true" /> : <VolumeX className="size-4" aria-hidden="true" />}
            </button>
          </div>
          <p
            className={cn('m-0 text-sm font-bold', phase.kind === 'error' ? 'text-destructive' : 'text-muted-foreground')}
            role="status"
            data-testid="arena-status"
            data-phase={phase.kind}
          >
            {phase.kind === 'error' ? fill(t.errorLine, { line: phase.line, text: phase.text }) : status}
          </p>
          <div
            className="h-[min(62vh,560px)] min-h-80 overflow-hidden rounded-(--radius-md) border-(length:--stroke-thin) border-(--code-border)"
            data-testid="arena-editor"
          >
            <CodeEditor value={code} onChange={onCode} errorLine={phase.kind === 'error' ? phase.line : null} label={t.code} loading={t.loading} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => replaceCode(info.starter, t.starterConfirm)}>
              <Eye aria-hidden="true" />
              {t.starter}
            </Button>
            {info.solution && (
              <Button size="sm" variant="ghost" onClick={() => replaceCode(info.solution, t.solutionConfirm)} data-testid="arena-solution">
                <Wand2 aria-hidden="true" />
                {t.solution}
              </Button>
            )}
          </div>
          <section className="grid gap-1.5" aria-label={t.serial}>
            <h2 className="m-0 flex items-center gap-1.5 text-base">
              <Terminal className="size-4" aria-hidden="true" />
              {t.serial}
            </h2>
            <pre
              className="m-0 h-40 overflow-auto rounded-(--radius-md) border-(length:--stroke-thin) border-(--code-border) bg-(--code-bg) p-3 font-mono text-sm leading-relaxed whitespace-pre-wrap text-[#e6e9ef]"
              data-testid="arena-serial"
              ref={(el) => {
                if (el) el.scrollTop = el.scrollHeight
              }}
            >
              {serial || <span className="text-[#7f8a9a]">{t.serialEmpty}</span>}
            </pre>
          </section>
        </div>
      </div>
    </div>
  )
}

function Hud({ label, value, on }: { label: string; value: string; on?: boolean }) {
  return (
    <div
      className={cn(
        'flex items-baseline gap-1 rounded-(--radius-pill) border-(length:--stroke-thin) border-outline px-2 py-0.5',
        on ? 'bg-[#ffe1e1]' : 'bg-card/90',
      )}
    >
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 tabular-nums">{value}</dd>
    </div>
  )
}
