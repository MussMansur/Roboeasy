/**
 * S4 "The motor as a measuring instrument": a test stand with one or two
 * SPIKE motors and visible shafts. Uses the physics/motor model (finite
 * speed, spin-up, torque falling with speed, coast/brake/hold, position moves).
 *
 * Extras of the stand:
 * - a hand that turns shaft A before or while the program runs (motor in coast);
 * - a friction-like load per motor (N·m) and a constant "gravity arm" torque;
 * - a flywheel (extra inertia);
 * - a gear with backlash between shaft A and the pointer/table (output);
 * - a hard stop (wall) at a shaft angle;
 * - an automatic sequence (run, then stop as the config says) for stop tests.
 *
 * Angles in degrees, speeds in degrees per second, torque in N·m.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, round, text, wrap180 } from '../core'
import { Motor } from '../physics/motor'
import { PyRuntime } from '../python/runtime'
import { type MotorDevice, type SpikeBus, type StopMode, spikeModules } from '../python/spike-api'

export interface StandParams {
  /** Absolute reading of shaft A at the start, degrees. */
  start?: number
  startB?: number
  hand?: { d: number; by: number }[]
  two?: boolean
  load?: number
  loadB?: number
  gravity?: number
  flywheel?: number
  backlash?: number
  /** Output gear ratio (output turns per shaft turn). */
  ratio?: number
  wall?: number
  /** Automatic sequence: run at vel for runMs, then stop by config `stop`. */
  auto?: { vel: number; runMs: number }
  /** Short-path task: the target absolute position. */
  target?: number
  /** Dial mark position in absolute degrees (S4 lesson 4). */
  mark?: number
  /** Table positions (degrees of the output) for repeatability. */
  positions?: number[]
  duration?: number
}

const STOPS: StopMode[] = ['coast', 'brake', 'hold']

class StandRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: StandParams
  private readonly rec = new Recorder()
  private readonly a: Motor
  private readonly b: Motor | null
  private py: PyRuntime | null = null
  private shown = ''
  private readonly duration: number
  private readonly backlash: number
  private readonly load: number
  private readonly flywheel: number
  private out = 0
  private handT = 0
  private handTurn = 0
  private travelPos = 0
  private travelNeg = 0
  private syncErr = 0
  private stopCmdT = -1
  private stopCmdAngle = 0
  private settledAngle: number | null = null
  private drift = 0
  private speedSamples: number[] = []
  private wallT = -1
  private reactT = -1
  private earlyStop = false
  private dwellT = 0
  private dwells: { out: number; target: number }[] = []
  private readonly autoStop: StopMode
  private ended = false

  constructor(params: Params, cfg: Config, _seed: number) {
    this.p = params as unknown as StandParams
    this.a = new Motor(undefined, 0, this.p.start ?? 0)
    this.b = this.p.two ? new Motor(undefined, 0, this.p.startB ?? 0) : null
    this.duration = this.p.duration ?? 5
    this.backlash = num(cfg.backlash, this.p.backlash ?? 0)
    this.load = num(cfg.load, this.p.load ?? 0)
    this.flywheel = num(cfg.flywheel, this.p.flywheel ?? 0)
    // The gear's slack starts taken up in the positive direction.
    this.out = -this.backlash / 2
    const s = text(cfg.stop, 'coast') as StopMode
    this.autoStop = STOPS.includes(s) ? s : 'coast'
    this.rec.add('angle', 'deg', 0.02)
    this.rec.add('speed', 'deg/s', 0.02)
    this.rec.add('torque', 'Nm', 0.02)
    if (this.backlash > 0 || this.p.ratio) this.rec.add('out', 'deg', 0.02)
    if (this.b) this.rec.add('angleB', 'deg', 0.02)
    if (this.p.auto) {
      this.a.run(this.p.auto.vel)
      return
    }
    const dev = (m: Motor, port: 'A' | 'B'): MotorDevice => ({
      kind: 'motor',
      run: (v) => {
        this.handOff()
        m.run(v)
      },
      stop: (mode) => {
        m.stop(mode)
        if (port === 'A') this.onStop()
      },
      moveTo: (target, v, stop) => {
        this.handOff()
        return m.moveTo(target, v, stop)
      },
      runForTime: (ms, v, stop) => {
        this.handOff()
        return m.runFor(ms / 1000, v, stop)
      },
      relative: () => m.relative(),
      absolute: () => m.absolute(),
      resetRelative: (v) => m.resetRelative(v),
      velocity: () => Math.round(m.speed),
    })
    const devA = dev(this.a, 'A')
    const devB = this.b ? dev(this.b, 'B') : null
    const bus: SpikeBus = {
      now: () => this.t * 1000,
      device: (port) => (port === 'A' ? devA : port === 'B' ? devB : null),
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

  /** The hand lets go as soon as the program drives the motor. */
  private handOff() {
    this.handT = Infinity
  }

  private onStop() {
    if (this.stopCmdT >= 0) return
    this.stopCmdT = this.t
    this.stopCmdAngle = this.a.angle
    if (this.wallT >= 0) this.reactT = this.t - this.wallT
    else if (this.p.wall !== undefined) this.earlyStop = true
  }

  /** Shaft angle the hand sets at time t, or null when the hand is away. */
  private handAngle(): number | null {
    const hand = this.p.hand
    if (!hand || this.handT === Infinity) return null
    let t0 = 0
    let acc = 0
    for (const seg of hand) {
      if (this.t < t0 + seg.d) {
        const k = (this.t - t0) / seg.d
        const s = k * k * (3 - 2 * k)
        return acc + seg.by * s
      }
      t0 += seg.d
      acc += seg.by
    }
    return null
  }

  private loadOf(m: Motor, friction: number, gravity: number): number {
    // Friction-like load opposes the motion (or the push at rest); gravity always pulls negative.
    const dir = Math.abs(m.speed) > 1 ? Math.sign(m.speed) : Math.sign(m.torque)
    return friction * dir + gravity
  }

  step(_inputs: LabInput[]) {
    if (this.py) this.py.tick(this.t * 1000)
    if (this.p.auto && this.stopCmdT < 0 && this.t * 1000 >= this.p.auto.runMs - 1e-6) {
      this.a.stop(this.autoStop)
      this.onStop()
    }
    const prev = this.a.angle
    const hand = this.handAngle()
    if (hand !== null) {
      // The hand drives the shaft directly; the motor is free (coast).
      this.a.speed = (hand - this.a.angle) / DT
      this.a.angle = hand
      this.handTurn = hand
    } else {
      this.a.step(DT, (m) => this.loadOf(m, this.load, this.p.gravity ?? 0), this.flywheel)
    }
    if (this.b) this.b.step(DT, (m) => this.loadOf(m, this.p.loadB ?? 0, 0))
    if (this.p.wall !== undefined && this.a.angle >= this.p.wall) {
      this.a.angle = this.p.wall
      this.a.speed = 0
      if (this.wallT < 0) {
        this.wallT = this.t
        this.rec.event({ t: this.t, kind: 'wall', src: 'model' })
      }
    }
    const d = this.a.angle - prev
    if (d > 0) this.travelPos += d
    else this.travelNeg -= d
    // Output through the gear with backlash: the pointer follows inside a dead band.
    const ratio = this.p.ratio ?? 1
    const drive = this.a.angle * ratio
    const half = this.backlash / 2
    if (drive - this.out > half) this.out = drive - half
    else if (drive - this.out < -half) this.out = drive + half
    if (this.b) this.syncErr = Math.max(this.syncErr, Math.abs(this.a.angle - this.b.angle))
    if (this.stopCmdT >= 0) {
      if (this.settledAngle === null && this.t - this.stopCmdT > 0.3 && Math.abs(this.a.speed) < 1) this.settledAngle = this.a.angle
      this.drift = Math.max(this.drift, Math.abs(this.a.angle - this.stopCmdAngle))
    } else if (this.a.mode === 'speed' && Math.abs(this.a.speed) > 1) this.speedSamples.push(this.a.speed)
    this.trackDwell()
    this.t = round(this.t + DT, 6)
    this.rec.sample('angle', this.t, this.a.relative())
    this.rec.sample('speed', this.t, this.a.speed)
    this.rec.sample('torque', this.t, this.a.torque)
    this.rec.sample('out', this.t, this.out)
    if (this.b) this.rec.sample('angleB', this.t, this.b.relative())
    const pyDone = this.py ? this.py.finished : this.stopCmdT >= 0 && this.t > this.stopCmdT + 2
    if (pyDone && !this.ended) {
      this.ended = true
      this.duration2 = Math.min(this.duration, this.t + 0.6)
    }
    if (this.t >= (this.duration2 ?? this.duration) - 1e-9 || (this.py?.error && this.t > 0.2)) this.done = true
  }
  private duration2: number | undefined

  /** A table stop: the shaft stays still for 0.3 s; the output is compared with the nearest position. */
  private trackDwell() {
    const pos = this.p.positions
    if (!pos) return
    if (Math.abs(this.a.speed) < 0.5) this.dwellT += DT
    else this.dwellT = 0
    if (Math.abs(this.dwellT - 0.3) < DT / 2) {
      const o = wrap180(this.out)
      let best = pos[0]
      for (const q of pos) if (Math.abs(wrap180(o - q)) < Math.abs(wrap180(o - best))) best = q
      if (this.dwells.length < 200) this.dwells.push({ out: round(o, 2), target: best })
    }
  }

  frame() {
    return {
      t: this.t,
      angle: round(this.a.angle, 2),
      abs: this.a.absolute(),
      rel: this.a.relative(),
      speed: round(this.a.speed, 1),
      mode: this.a.mode,
      out: round(this.out, 2),
      angleB: this.b ? round(this.b.angle, 2) : null,
      hand: this.handAngle() !== null,
      wall: this.p.wall ?? null,
      mark: this.p.mark ?? null,
      start: this.p.start ?? 0,
      screen: this.shown,
      line: this.py?.line,
    }
  }

  finish() {
    const offs = this.dwells.map((d) => wrap180(d.out - d.target))
    const spread = offs.length ? Math.max(...offs) - Math.min(...offs) : 0
    const hit = new Set(this.dwells.filter((d) => Math.abs(wrap180(d.out - d.target)) < 20).map((d) => d.target))
    const tail = this.speedSamples.slice(-50)
    const speedAct = tail.length ? tail.reduce((s, v) => s + v, 0) / tail.length : 0
    const shownNum = Number.isFinite(Number(this.shown)) && this.shown !== '' ? Number(this.shown) : -9999
    const start = this.p.start ?? 0
    const target = this.p.target ?? 0
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        shown: this.shown,
        shownNum,
        relEnd: this.a.relative(),
        absEnd: this.a.absolute(),
        outEnd: round(this.out, 1),
        travel: round(this.travelPos + this.travelNeg, 0),
        speedAct: round(speedAct, 0),
        coastDeg: round(this.stopCmdT >= 0 ? (this.settledAngle ?? this.a.angle) - this.stopCmdAngle : 0, 0),
        drift: round(this.drift, 1),
        syncErr: round(this.syncErr, 0),
        turnedMin: round(this.b ? Math.min(this.a.angle, this.b.angle) : this.a.angle, 0),
        reactT: round(this.reactT, 2),
        earlyStop: this.earlyStop,
        stopped: this.stopCmdT >= 0,
        spread: round(spread, 1),
        targetsHit: hit.size,
        twoWay: this.travelPos > 150 && this.travelNeg > 150,
        dwells: this.dwells.length,
        dialEnd: round(wrap180(this.a.absolute() - (this.p.mark ?? 0)), 0),
      },
      truth: {
        handTurn: round(this.handTurn, 0),
        relEnd: round(this.a.angle, 0),
        absEnd: this.a.absolute(),
        startAbs: start,
        speedAct: round(speedAct, 0),
        rpm: round(speedAct / 6, 1),
        outRpm: round((speedAct / 6) * (this.p.ratio ?? 1), 1),
        coastDeg: round(this.stopCmdT >= 0 ? (this.settledAngle ?? this.a.angle) - this.stopCmdAngle : 0, 0),
        backlash: this.backlash,
        outStart: round(-this.backlash / 2, 1),
        shortDelta: round(wrap180(target - start), 0),
        mark: this.p.mark ?? 0,
      },
      log: this.py?.log ?? [],
      error: this.py?.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }
}

export const standScene: SceneDef = {
  kind: 'stand',
  create: (ctx: SceneContext) => new StandRunner(ctx.params, ctx.config, ctx.seed),
}
