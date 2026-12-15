/**
 * S9 "Python for several devices": a robot on a straight track with a
 * distance sensor (port D), a motor pair (B+C) and the hub screen. Several
 * coroutines of the learner's program share them; the scene keeps a time
 * diagram of what each task did (read the sensor, write the screen, command
 * the motors) and measures the things that matter for a dispatcher:
 *
 * - stopDelay: from the moment the obstacle is within `detectMm` of the
 *   sensor (true reading) to the stop command (ms);
 * - readGap / screenGap: the longest pause between sensor reads / screen
 *   updates while the robot moves (ms) — a blocking wait shows up here;
 * - fights: a stop from one task undone by a "go" from a different task
 *   within 200 ms (two owners of one motor);
 * - falseStops: stops while the obstacle is still far (a glitch taken as
 *   "near");
 * - lostStop: after the sensor goes silent (−1 for good), how soon the
 *   program stops (ms).
 *
 * Bench mode (`record`): the robot stands on a bench and the sensor replays
 * recorded readings; only the program's decisions are judged.
 *
 * Lengths in mm, times in s (metrics in ms).
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, rng, round, text } from '../core'
import { PyRuntime } from '../python/runtime'
import { type DistanceDevice, type DriveBase, type SpikeBus, spikeModules } from '../python/spike-api'
import { varsOf } from './trace'

const MM_PER_DEG = (Math.PI * 56) / 360
/** The sensor sits this far ahead of the axle; it is the robot's front. */
const NOSE = 80

export interface TasksParams {
  /** An obstacle across the track at x (mm), appearing at time `t` (s). */
  obstacle?: { x: number; t?: number }
  /** Stop distance (true sensor reading) the program must keep, mm. */
  detectMm?: number
  /** Time windows (s) when the sensor returns −1 (glitches). */
  drops?: [number, number][]
  /** The sensor goes silent for good at this time, s. */
  lostAt?: number
  /** Bench mode: [time s, reading mm] steps replayed by the sensor. */
  record?: [number, number][]
  duration?: number
}

class TasksRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: TasksParams
  private readonly rec = new Recorder()
  private readonly noise: () => number
  private readonly py: PyRuntime
  private readonly detectMm: number
  private readonly duration: number
  private x = 0
  private vl = 0
  private vr = 0
  private wl = 0
  private wr = 0
  private path = 0
  private shown = ''
  private ended = false
  private endAt = Infinity
  private crashed = false
  private detectT = -1
  private stopT = -1
  private lostStopT = -1
  private falseStops = 0
  private fights = 0
  private restarts = 0
  private lastCmd: { task: string; t: number; moving: boolean } | null = null
  private lastRead = -1
  private readGap = 0
  private lastShow = -1
  private screenGap = 0
  private reads = 0
  private writes = 0
  private writesMoving = 0
  private readonly tasksSeen = new Set<string>()

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as TasksParams
    this.noise = gauss(rng(seed))
    this.detectMm = this.p.detectMm ?? 200
    this.duration = this.p.duration ?? 6
    this.rec.add('dist', 'mm', 0.02)
    if (!this.p.record) this.rec.add('speed', 'mm/s', 0.02)
    const task = () => this.py?.taskName ?? 'main'
    const sensor: DistanceDevice = {
      kind: 'distance',
      mm: () => {
        const now = this.t
        if (this.moving() || this.p.record) {
          if (this.lastRead >= 0) this.readGap = Math.max(this.readGap, now - this.lastRead)
        }
        this.lastRead = now
        this.reads++
        this.tasksSeen.add(task())
        if (this.reads <= 600) this.rec.event({ t: now, kind: 'read', src: 'program', text: task() })
        return this.reading()
      },
    }
    const command = (l: number, r: number) => {
      const name = task()
      const moving = l !== 0 || r !== 0
      // Undone by another task within 200 ms: two owners of one motor.
      if (moving && this.lastCmd && this.lastCmd.task !== name && !this.lastCmd.moving && this.t - this.lastCmd.t <= 0.2) this.fights++
      if (!this.lastCmd || this.lastCmd.moving !== moving || this.lastCmd.task !== name) this.rec.event({ t: this.t, kind: moving ? 'go' : 'stop', src: 'program', text: name })
      if (moving && this.stopT >= 0 && (!this.lastCmd || !this.lastCmd.moving)) this.restarts++
      this.lastCmd = { task: name, t: this.t, moving }
      this.tasksSeen.add(name)
      this.wl = l
      this.wr = r
      if (!moving) this.onStop()
    }
    let wheelPath = 0
    const drive: DriveBase = {
      tank: (l, r) => command(l, r),
      move: (_steer, v) => command(v, v),
      stop: () => command(0, 0),
      degrees: () => wheelPath,
    }
    this.addPath = (d) => {
      wheelPath += d
    }
    const bus: SpikeBus = {
      now: () => this.t * 1000,
      device: (port) => (port === 'D' ? sensor : null),
      pair: (a, b) => (a === 'B' && b === 'C' ? drive : null),
      display: (s) => {
        const name = task()
        this.writes++
        if (this.moving()) {
          this.writesMoving++
          if (this.lastShow >= 0) this.screenGap = Math.max(this.screenGap, this.t - this.lastShow)
        }
        this.lastShow = this.t
        this.tasksSeen.add(name)
        if (s !== this.shown && this.writes <= 400) this.rec.event({ t: this.t, kind: 'show', src: 'program', text: name })
        this.shown = s
      },
      beep: () => this.rec.event({ t: this.t, kind: 'sound', src: 'program' }),
      light: () => {},
    }
    this.py = new PyRuntime(text(cfg.program), { modules: spikeModules(bus) })
  }
  private addPath: (d: number) => void = () => {}

  private moving() {
    return Math.abs(this.vl) + Math.abs(this.vr) > 20
  }

  /** The true distance from the sensor to the obstacle, mm (or null when there is none in range). */
  private trueGap(): number | null {
    if (this.p.record) {
      let v = -1
      for (const [t, mm] of this.p.record) if (this.t >= t) v = mm
      return v < 0 ? null : v
    }
    const o = this.p.obstacle
    if (!o || this.t < (o.t ?? 0)) return null
    const gap = o.x - this.x - NOSE
    return gap > 2000 ? null : Math.max(0, gap)
  }

  private silent() {
    if (this.p.lostAt !== undefined && this.t >= this.p.lostAt) return true
    for (const [a, b] of this.p.drops ?? []) if (this.t >= a && this.t < b) return true
    return false
  }

  private reading(): number {
    if (this.silent()) return -1
    if (this.p.record) {
      let v = -1
      for (const [t, mm] of this.p.record) if (this.t >= t) v = mm
      return v
    }
    const g = this.trueGap()
    return g === null ? -1 : Math.round(g + this.noise() * 2)
  }

  private onStop() {
    if (this.stopT >= 0) return
    // After the sensor went silent any stop is the right reaction.
    if (this.p.lostAt !== undefined && this.t >= this.p.lostAt) {
      this.stopT = this.t
      this.lostStopT = this.t
      return
    }
    const g = this.trueGap()
    if (this.detectT < 0 && (g === null || g > this.detectMm + 100) && (this.moving() || this.p.record)) {
      this.falseStops++
      return
    }
    this.stopT = this.t
  }

  step(_inputs: LabInput[]) {
    this.py.tick(this.t * 1000)
    const k = DT / 0.05
    this.vl += (this.wl - this.vl) * k
    this.vr += (this.wr - this.vr) * k
    if (!this.p.record && !this.crashed) {
      const v = ((this.vl + this.vr) / 2) * MM_PER_DEG
      this.x += v * DT
      this.path += Math.abs(v) * DT
      this.addPath(((Math.abs(this.vl) + Math.abs(this.vr)) / 2) * DT)
      const g = this.trueGap()
      if (g !== null && g <= 0 && !this.crashed) {
        this.crashed = true
        this.vl = this.vr = this.wl = this.wr = 0
        this.rec.event({ t: this.t, kind: 'crash', src: 'model' })
      }
    } else if (this.p.record) this.addPath(((Math.abs(this.wl) + Math.abs(this.wr)) / 2) * DT)
    const g = this.trueGap()
    if (this.detectT < 0 && g !== null && g <= this.detectMm) {
      this.detectT = this.t
      this.rec.event({ t: this.t, kind: 'detect', src: 'model' })
    }
    this.t = round(this.t + DT, 6)
    this.rec.sample('dist', this.t, this.silent() ? null : g)
    if (!this.p.record) this.rec.sample('speed', this.t, ((this.vl + this.vr) / 2) * MM_PER_DEG)
    if (this.py.finished && !this.ended) {
      this.ended = true
      this.endAt = Math.min(this.duration, this.t + 0.5)
    }
    if (this.t >= Math.min(this.duration, this.endAt) - 1e-9 || (this.py.error && this.t > 0.2)) this.done = true
  }

  frame() {
    return {
      t: this.t,
      x: round(this.x, 1),
      speed: round(((this.vl + this.vr) / 2) * MM_PER_DEG, 0),
      obstacle: this.p.obstacle && this.t >= (this.p.obstacle.t ?? 0) ? this.p.obstacle.x : null,
      gap: this.trueGap(),
      reading: this.silent() ? -1 : this.trueGap(),
      bench: !!this.p.record,
      detect: this.detectMm,
      crashed: this.crashed,
      stopped: this.stopT >= 0,
      screen: this.shown,
      line: this.py.line,
    }
  }

  finish(): ReturnType<SceneRunner['finish']> {
    const shownNum = this.shown !== '' && Number.isFinite(Number(this.shown)) ? Number(this.shown) : -9999
    const ms = (s: number) => (s < 0 ? -1 : round(s * 1000, 0))
    // Sensor noise may trigger a few ms before the true crossing: that counts as no delay.
    const stopDelay = this.detectT >= 0 && this.stopT >= 0 ? Math.max(0, this.stopT - this.detectT) : this.detectT >= 0 ? 99 : -1
    const lostStop = this.p.lostAt === undefined ? -1 : this.lostStopT >= 0 ? this.lostStopT - this.p.lostAt : this.stopT >= 0 && this.stopT < this.p.lostAt ? -1 : 99
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        shown: this.shown,
        shownNum,
        stopDelay: ms(stopDelay),
        stopped: this.stopT >= 0,
        crashed: this.crashed,
        falseStops: this.falseStops,
        fights: this.fights,
        restarts: this.restarts,
        readGap: ms(this.readGap),
        screenGap: ms(this.screenGap),
        reads: this.reads,
        writes: this.writes,
        writesMoving: this.writesMoving,
        lostStop: ms(lostStop),
        tasks: this.tasksSeen.size,
        asserts: this.py.assertsPassed,
        xEnd: round(this.x, 0),
      },
      truth: {
        stopDelay: ms(stopDelay),
        readHz: round(this.reads / Math.max(0.5, this.t), 1),
        detectT: round(this.detectT, 2),
        detectMm: this.detectMm,
      },
      log: this.py.log,
      vars: varsOf(this.py),
      error: this.py.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }
}

export const tasksScene: SceneDef = {
  kind: 'tasks',
  create: (ctx: SceneContext) => new TasksRunner(ctx.params, ctx.config, ctx.seed),
}
