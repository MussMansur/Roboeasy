/**
 * S8 "Odometry and sensor fusion": a two-wheel robot on a floor map. The
 * learner's program estimates where the robot is; the scene knows where it
 * really is and compares.
 *
 * - Wheels: motors B (left) and C (right), 56 mm wheels (175.93 mm per
 *   turn), track 112 mm, each a full SPIKE motor model; motor_pair B+C.
 * - Floor: slip zones (x from–to) where a wheel's grip k < 1 moves the robot
 *   only k of the wheel's arc (`side` left/right/both).
 * - Hub gyro: yaw = true heading + bias·t + noise (positive to the left).
 *   It can freeze from `gyroLost` seconds on (a lost sensor).
 * - Color sensor A looks down 60 mm ahead of the axle; dark lines across the
 *   floor at known x. Distance sensor D looks ahead from 80 mm in front of
 *   the axle at a wall x = const.
 * - The program's estimate is its globals `x`, `y` (mm) and `h` (degrees).
 * - Paired run: an identical twin robot whose sensors never see the lines or
 *   the wall, for "with vs without correction".
 *
 * Frame: x forward from the start, y to the left, heading 0 along x.
 */

import { DEG, DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, num, rng, round, text, wrap180 } from '../core'
import { Motor } from '../physics/motor'
import { PyRuntime } from '../python/runtime'
import { type ColorDevice, type DistanceDevice, type DriveBase, type MotorDevice, type SpikeBus, spikeModules } from '../python/spike-api'
import { varsOf } from './trace'

export const WHEEL_D = 56
export const MM_PER_DEG = (Math.PI * WHEEL_D) / 360
export const TRACK = 112
export const COLOR_AHEAD = 60
export const DIST_AHEAD = 80
const LINE_W = 20

export interface OdoParams {
  /** `dir` 1: only while moving forward along x (an uphill ramp of sand). */
  slip?: { x0: number; x1: number; k: number; side?: 'left' | 'right' | 'both'; dir?: 1 | -1 }[]
  /** Wheel diameter, mm. */
  wheel?: number
  /** The left motor gives this share of the commanded speed (a weaker motor). */
  trim?: number
  /** Dark lines across the floor at these x, mm. */
  lines?: number[]
  /** A wall across the floor at this x, mm. */
  wall?: number
  gyro?: { bias?: number; noise?: number }
  /** Time the gyro freezes, s. */
  gyroLost?: number
  /** Run an identical robot without line/wall corrections alongside. */
  paired?: boolean
  /** The robot's sensors cannot see lines or walls (the twin). */
  blind?: boolean
  duration?: number
}

class OdoRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: OdoParams
  private readonly rec = new Recorder()
  private readonly noise: () => number
  private readonly l = new Motor()
  private readonly r = new Motor()
  private py: PyRuntime
  private shown = ''
  private x = 0
  private y = 0
  private head = 0
  private path = 0
  private yawOffset = 0
  private frozenYaw: number | null = null
  private readonly bias: number
  private readonly sigma: number
  private ended = false
  private endAt = Infinity
  private readonly duration: number
  private readonly mmPerDeg: number
  private readonly twin: OdoRunner | null
  private twinBaseErr: number | null = null
  private slipFirst: number | null = null
  private lineSeen = 0
  private onLine = false

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as OdoParams
    this.duration = this.p.duration ?? 6
    this.mmPerDeg = (Math.PI * (this.p.wheel ?? WHEEL_D)) / 360
    const trim = this.p.trim ?? 1
    this.noise = gauss(rng(seed))
    this.bias = this.p.gyro?.bias ?? 0
    this.sigma = this.p.gyro?.noise ?? 0.1
    this.twin = this.p.paired ? new OdoRunner({ ...params, paired: false, blind: true }, cfg, seed) : null
    this.rec.add('wheel', 'mm', 0.05)
    this.rec.add('yaw', 'deg', 0.05)
    if (this.p.wall !== undefined) this.rec.add('dist', 'mm', 0.05)
    if (this.p.lines) this.rec.add('refl', 'pct', 0.02)
    const motor = (m: Motor): MotorDevice => ({
      kind: 'motor',
      run: (v) => m.run(m === this.l ? v * trim : v),
      stop: (mode) => m.stop(mode),
      moveTo: (target, v, stop) => m.moveTo(target, v, stop),
      runForTime: (ms, v, stop) => m.runFor(ms / 1000, v, stop),
      relative: () => m.relative(),
      absolute: () => m.absolute(),
      resetRelative: (v) => m.resetRelative(v),
      velocity: () => Math.round(m.speed),
    })
    const devL = motor(this.l)
    const devR = motor(this.r)
    const drive: DriveBase = {
      tank: (a, b) => {
        this.l.run(a * trim)
        this.r.run(b)
      },
      // SPIKE steering: 0 straight, +100 spins right, −100 spins left.
      move: (steer, v) => {
        const s = Math.max(-100, Math.min(100, steer))
        const inner = v * (1 - Math.abs(s) / 50)
        if (s >= 0) drive.tank(v, inner)
        else drive.tank(inner, v)
      },
      stop: (mode) => {
        this.l.stop(mode)
        this.r.stop(mode)
      },
      // Path of the wheels whatever their direction (a spin turn counts too).
      degrees: () => this.wheelPath,
    }
    const colorDev: ColorDevice = {
      kind: 'color',
      reflection: () => this.reflection(),
      color: () => (this.reflection() < 30 ? 0 : 10),
      rgbi: () => {
        const v = this.reflection() * 10
        return [v, v, v, v]
      },
    }
    const distDev: DistanceDevice = { kind: 'distance', mm: () => this.distance() }
    const bus: SpikeBus = {
      now: () => this.t * 1000,
      device: (port) => (port === 'B' ? devL : port === 'C' ? devR : port === 'A' && this.p.lines ? colorDev : port === 'D' && this.p.wall !== undefined ? distDev : null),
      pair: (a, b) => (a === 'B' && b === 'C' ? drive : null),
      imu: {
        tilt: () => [this.yaw(), 0, 0],
        rate: () => [0, 0, this.frozenYaw !== null ? 0 : this.turnRate],
        accel: () => [0, 0, 9.81],
        resetYaw: (deg) => {
          this.yawOffset = this.trueYaw() - deg
        },
      },
      display: (s) => {
        if (s === this.shown) return
        this.shown = s
        this.rec.event({ t: this.t, kind: 'display', src: 'program', text: s })
      },
      beep: () => this.rec.event({ t: this.t, kind: 'sound', src: 'program' }),
      light: () => {},
    }
    this.py = new PyRuntime(text(cfg.program), { modules: spikeModules(bus) })
  }
  private turnRate = 0
  /** Wheel path in degrees, whatever the direction (a spin turn counts too). */
  private wheelPath = 0

  private trueYaw() {
    return this.head + this.bias * this.t
  }
  /** What the hub reports: −180…180, frozen after a loss. */
  private yaw() {
    if (this.frozenYaw !== null) return this.frozenYaw
    return wrap180(this.trueYaw() - this.yawOffset + this.noise() * this.sigma)
  }
  private reflection() {
    if (this.p.blind) return 85
    const cx = this.x + COLOR_AHEAD * Math.cos(this.head * DEG)
    for (const lx of this.p.lines ?? []) if (Math.abs(cx - lx) <= LINE_W / 2) return 10
    return 85
  }
  private distance() {
    const w = this.p.wall
    if (w === undefined || this.p.blind) return -1
    const c = Math.cos(this.head * DEG)
    const sx = this.x + DIST_AHEAD * c
    if (c < Math.cos(30 * DEG) || sx >= w) return -1
    const d = (w - sx) / c
    return d > 2000 ? -1 : d + this.noise() * 2
  }
  private grip(side: 'left' | 'right', fwd: boolean) {
    for (const z of this.p.slip ?? []) if (this.x >= z.x0 && this.x <= z.x1 && (z.side ?? 'both') !== (side === 'left' ? 'right' : 'left') && (z.dir === undefined || (z.dir === 1) === fwd)) return z.k
    return 1
  }

  step(_inputs: LabInput[]) {
    this.py.tick(this.t * 1000)
    const al = this.l.angle
    const ar = this.r.angle
    this.l.step(DT, 0.003)
    this.r.step(DT, 0.003)
    this.wheelPath += (Math.abs(this.l.angle - al) + Math.abs(this.r.angle - ar)) / 2
    const fwd = Math.cos(this.head * DEG) * (this.l.speed + this.r.speed) >= 0
    const gl = this.grip('left', fwd)
    const gr = this.grip('right', fwd)
    if ((gl < 1 || gr < 1) && this.slipFirst === null && (Math.abs(this.l.speed) > 5 || Math.abs(this.r.speed) > 5)) this.slipFirst = this.x
    const sl = this.l.speed * this.mmPerDeg * gl
    const sr = this.r.speed * this.mmPerDeg * gr
    const v = (sl + sr) / 2
    const w = (sr - sl) / TRACK / DEG
    this.turnRate = w
    this.head += w * DT
    this.x += v * Math.cos(this.head * DEG) * DT
    this.y += v * Math.sin(this.head * DEG) * DT
    this.path += Math.abs(v) * DT
    if (this.p.gyroLost !== undefined && this.frozenYaw === null && this.t >= this.p.gyroLost) {
      this.frozenYaw = this.yaw()
      this.rec.event({ t: this.t, kind: 'lost', src: 'model' })
    }
    const dark = this.reflection() < 30
    if (dark && !this.onLine) {
      this.lineSeen++
      this.rec.event({ t: this.t, kind: 'line', src: 'model' })
    }
    this.onLine = dark
    if (this.twin && !this.twin.done) this.twin.step([])
    this.t = round(this.t + DT, 6)
    this.rec.sample('wheel', this.t, this.wheelMm())
    this.rec.sample('yaw', this.t, this.yaw())
    if (this.p.wall !== undefined) this.rec.sample('dist', this.t, this.distance() < 0 ? null : this.distance())
    if (this.p.lines) this.rec.sample('refl', this.t, this.reflection())
    if (this.py.finished && !this.ended) {
      this.ended = true
      this.endAt = Math.min(this.duration, this.t + 0.4)
    }
    if (this.t >= Math.min(this.duration, this.endAt) - 1e-9 || (this.py.error && this.t > 0.2)) {
      this.done = true
      if (this.twin) {
        while (!this.twin.done && this.twin.t < 90) this.twin.step([])
        this.twinBaseErr = Number(this.twin.finish().metrics.baseErr)
      }
    }
  }

  private wheelMm() {
    return ((this.l.relative() + this.r.relative()) / 2) * this.mmPerDeg
  }
  private estimate() {
    const g = (k: string) => {
      const v = this.py.globals.get(k)
      return typeof v === 'number' && Number.isFinite(v) ? v : null
    }
    return { x: g('x'), y: g('y'), h: g('h') }
  }

  frame() {
    const e = this.estimate()
    return {
      t: this.t,
      x: round(this.x, 1),
      y: round(this.y, 1),
      head: round(this.head, 1),
      ex: e.x === null ? null : round(e.x, 1),
      ey: e.y === null ? null : round(e.y, 1),
      eh: e.h === null ? null : round(e.h, 1),
      slip: this.p.slip ?? [],
      lines: this.p.lines ?? [],
      wall: this.p.wall ?? null,
      lost: this.frozenYaw !== null,
      screen: this.shown,
      line: this.py.line,
    }
  }

  finish(): ReturnType<SceneRunner['finish']> {
    const e = this.estimate()
    const estErr = e.x !== null ? Math.hypot(e.x - this.x, (e.y ?? 0) - this.y) : 9999
    const xErr = e.x !== null ? Math.abs(e.x - this.x) : 9999
    const headErr = e.h !== null ? Math.abs(wrap180(e.h - this.head)) : 999
    const shownNum = this.shown !== '' && Number.isFinite(Number(this.shown)) ? Number(this.shown) : -9999
    const lDeg = this.l.relative()
    const rDeg = this.r.relative()
    const baseErr = Math.hypot(this.x, this.y)
    const twinBase = this.twinBaseErr
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        shown: this.shown,
        shownNum,
        estErr: round(estErr, 1),
        xErr: round(xErr, 1),
        headErr: round(headErr, 1),
        headEnd: round(this.head, 1),
        baseErr: round(baseErr, 1),
        baseErrNoFix: twinBase === null ? -1 : round(twinBase, 1),
        fixed: twinBase !== null && baseErr < twinBase - 20,
        lines: this.lineSeen,
        xEnd: round(this.x, 0),
      },
      truth: {
        xEnd: round(this.x, 0),
        yEnd: round(this.y, 0),
        heading: round(this.head, 1),
        wheelMm: round(((lDeg + rDeg) / 2) * this.mmPerDeg, 1),
        headWheels: round(((rDeg - lDeg) * this.mmPerDeg) / TRACK / DEG, 1),
        path: round(this.path, 0),
        slipStart: this.slipFirst === null ? -1 : round(this.slipFirst, 0),
        estErr: round(estErr, 0),
        perTurn: round((this.p.wheel ?? WHEEL_D) * Math.PI, 2),
        slipLen: this.p.slip?.length ? this.p.slip[0].x1 - this.p.slip[0].x0 : 0,
      },
      log: this.py.log,
      vars: varsOf(this.py),
      error: this.py.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }
}

export const odoScene: SceneDef = {
  kind: 'odo',
  create: (ctx: SceneContext) => new OdoRunner(ctx.params, ctx.config, ctx.seed),
}
