/**
 * S7 "Force, elasticity and a gentle grip": a SPIKE force sensor (port B)
 * and a motor (port A) that drives a plunger or a pair of jaws through a
 * self-locking worm.
 *
 * - scale: a pan on the force sensor; masses are placed by a timeline. Each
 *   placement lands a little differently (placement error), so repeated
 *   readings spread.
 * - drive: the motor moves the contact point x = angle · LEAD (mm). The
 *   object starts at `gap` mm; compression c = x − gap − settle. The force
 *   is the series stiffness of the object and the pad times c. A soft
 *   object settles (creep), so the force falls while it is held. A lever
 *   (part at 60 mm from the pivot, motor at `arm` mm) scales the force the
 *   motor and the sensor feel. A jam is a rigid stop before the object.
 *   A hold window with shaking: the object drops if the grip force falls
 *   below `minN`.
 *
 * Sensor model: reading = gain · F + offset + noise, clipped to 0…10 N,
 * reported in decinewtons; `pressed` is a contact switch (true force > 0.5 N).
 * Forces in newtons, lengths in millimetres, stiffness in N/mm.
 */

import { DEG, DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, clamp, gauss, num, rng, round, text } from '../core'
import { Motor } from '../physics/motor'
import { PyRuntime } from '../python/runtime'
import { type ForceDevice, type MotorDevice, type SpikeBus, spikeModules } from '../python/spike-api'

/** Travel of the contact point per motor degree, mm. */
export const LEAD = 0.06
/** The same lead in metres per radian (for the motor's load torque). */
const LEAD_M_RAD = (LEAD / 1000) / DEG
/** Distance from the lever pivot to the part, mm. */
export const PART_ARM = 60
/** Pad stiffness, N/mm. */
export const PADS: Record<string, number> = { hard: 200, soft: 1.5 }
/** Contact switch threshold of the sensor, N. */
export const PRESS_N = 0.5
const G = 9.81

export interface GripParams {
  mode?: 'scale' | 'drive'
  sensor?: { gain?: number; offset?: number; noise?: number }
  /** scale: [time s, grams] — the mass on the pan from that time on. */
  loads?: [number, number][]
  /** scale: σ of the placement error, N. */
  place?: number
  /** drive: where the object starts, mm of travel. */
  gap?: number
  /** drive: object stiffness, N/mm. */
  k?: number
  /** drive: settling of the object, mm per (N·s). */
  creep?: number
  pad?: 'hard' | 'soft'
  /** drive: motor-side lever arm, mm (none = the sensor is in line with the part). */
  arm?: number
  /** drive: a rigid stop at this travel, mm. */
  jam?: number
  /** drive: the carry window, with shaking (N) and the force needed not to drop the object. */
  hold?: { from: number; to: number; shake?: number; minN?: number }
  /** Allowed force on the object, N (for the "crushed" flag). */
  maxN?: number
  duration?: number
}

class GripRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: GripParams
  private readonly rec = new Recorder()
  private readonly noise: () => number
  private readonly gain: number
  private readonly offset: number
  private readonly sigma: number
  private readonly mode: 'scale' | 'drive'
  private readonly duration: number
  private readonly motor = new Motor()
  private py: PyRuntime | null = null
  private shown = ''
  // scale
  private mass = 0
  private placeErr = 0
  private placements: number[] = []
  private placeT = -1
  // drive
  private readonly gap: number
  private readonly k: number
  private readonly kPad: number
  private readonly arm: number
  private settle = 0
  private fObj = 0
  private fSensor = 0
  private reading = 0
  private peak = 0
  private sensedPeak = 0
  private contactX = -1
  private holdMin = Infinity
  private holdMax = 0
  private holdSum = 0
  private holdN = 0
  private dropped = false
  private stallT = 0
  private commands = 0
  private lastCmd = ''
  private stoppedAt = -1
  private ended = false
  private jamT = -1
  private endAt = Infinity
  private readonly maxN: number

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as GripParams
    this.mode = this.p.mode ?? 'drive'
    this.duration = this.p.duration ?? 6
    const r = rng(seed)
    this.noise = gauss(r)
    this.gain = this.p.sensor?.gain ?? 1
    this.offset = this.p.sensor?.offset ?? 0
    this.sigma = this.p.sensor?.noise ?? 0.02
    this.gap = num(cfg.gap, this.p.gap ?? 5)
    this.k = num(cfg.k, this.p.k ?? 2)
    this.kPad = PADS[text(cfg.pad, this.p.pad ?? 'hard')] ?? PADS.hard
    this.arm = num(cfg.arm, this.p.arm ?? PART_ARM)
    this.maxN = this.p.maxN ?? 5
    if (cfg.mass !== undefined) this.p = { ...this.p, loads: [[0.5, num(cfg.mass, 0)]] }
    // Placement errors are drawn up front so that they do not depend on the program.
    this.placeErrs = Array.from({ length: 20 }, () => this.noise() * (this.p.place ?? 0))
    this.rec.add('force', 'N', 0.02)
    if (this.mode === 'drive') this.rec.add('x', 'mm', 0.02)
    else this.rec.add('mass', 'g', 0.02)

    const dev: MotorDevice = {
      kind: 'motor',
      run: (v) => {
        this.cmd(v === 0 ? 'stop' : v > 0 ? 'close' : 'open')
        this.motor.run(v)
      },
      stop: (mode) => {
        this.cmd('stop')
        this.motor.stop(mode)
      },
      moveTo: (target, v, stop) => {
        this.cmd('move')
        return this.motor.moveTo(target, v, stop)
      },
      runForTime: (ms, v, stop) => {
        this.cmd('move')
        return this.motor.runFor(ms / 1000, v, stop)
      },
      relative: () => this.motor.relative(),
      absolute: () => this.motor.absolute(),
      resetRelative: (v) => this.motor.resetRelative(v),
      velocity: () => Math.round(this.motor.speed),
    }
    const force: ForceDevice = { kind: 'force', newtons: () => this.reading, pressed: () => this.fSensor > PRESS_N }
    const bus: SpikeBus = {
      now: () => this.t * 1000,
      device: (port) => (port === 'A' && this.mode === 'drive' ? dev : port === 'B' ? force : null),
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
  private readonly placeErrs: number[]

  /** Counts changes of the motor command (start, stop, reverse). */
  private cmd(what: string) {
    if (what !== this.lastCmd || what === 'move') this.commands++
    this.lastCmd = what
    if (what === 'stop' && this.stoppedAt < 0) this.stoppedAt = this.t
  }

  private sense(f: number) {
    this.reading = clamp(this.gain * f + this.offset + this.noise() * this.sigma, 0, 10)
  }

  private stepScale() {
    let m = 0
    for (const [t, g] of this.p.loads ?? []) if (this.t >= t) m = g
    if (m !== this.mass) {
      if (m > 0) {
        this.placeErr = this.placeErrs[this.placements.length % this.placeErrs.length]
        this.placeT = this.t
      }
      this.mass = m
    }
    this.fSensor = m > 0 ? Math.max(0, (m / 1000) * G + this.placeErr) : 0
    this.sense(this.fSensor)
    // The settled reading of a placement (0.4 s after it) goes to the spread.
    if (this.placeT >= 0 && Math.abs(this.t - this.placeT - 0.4) < DT / 2) this.placements.push(this.gain * this.fSensor + this.offset)
  }

  private stepDrive() {
    const prev = this.motor.angle
    const load = (_m: Motor) => this.fSensor * LEAD_M_RAD
    this.motor.step(DT, load)
    // The worm is self-locking: the load cannot drive the jaws back.
    if (this.motor.mode !== 'speed' && this.motor.mode !== 'pos' && this.motor.angle < prev) {
      this.motor.angle = prev
      this.motor.speed = 0
    }
    const x = this.motor.angle * LEAD
    // Rigid stop: the jaws cannot pass it.
    if (this.p.jam !== undefined && x > this.p.jam) {
      this.motor.angle = this.p.jam / LEAD
      this.motor.speed = Math.min(0, this.motor.speed)
    }
    const xs = this.motor.angle * LEAD
    const jammed = this.p.jam !== undefined && xs >= this.p.jam - 1e-6
    const hold = this.p.hold
    const inHold = !!hold && this.t >= hold.from && this.t <= hold.to
    const c = this.dropped ? 0 : xs - this.gap - this.settle
    const kEff = 1 / (1 / this.k + 1 / this.kPad)
    let f = c > 0 ? kEff * c : 0
    if (f > 0 && inHold && hold?.shake) f = Math.max(0, f + hold.shake * Math.sin(2 * Math.PI * 3 * this.t))
    if (f > 0) {
      if (this.contactX < 0) this.contactX = round(xs, 2)
      this.settle += (this.p.creep ?? 0) * f * DT
    }
    this.fObj = f
    // The motor and the sensor sit on the lever arm: F·60 = F_motor·arm.
    // At a jam the stop takes the load: the pad (and the sensor in it) feels nothing.
    this.fSensor = f * (PART_ARM / this.arm)
    if (jammed && this.jamT < 0) {
      this.jamT = this.t
      this.rec.event({ t: this.t, kind: 'jam', src: 'model' })
    }
    this.sense(this.fSensor)
    this.peak = Math.max(this.peak, f)
    this.sensedPeak = Math.max(this.sensedPeak, this.reading)
    if (inHold) {
      this.holdMin = Math.min(this.holdMin, f)
      this.holdMax = Math.max(this.holdMax, f)
      this.holdSum += f
      this.holdN++
      if (!this.dropped && f < (hold?.minN ?? 0)) {
        this.dropped = true
        this.rec.event({ t: this.t, kind: 'drop', src: 'model' })
      }
    }
    const pushing = this.motor.mode === 'speed' || this.motor.mode === 'pos'
    if (pushing && Math.abs(this.motor.speed) < 10 && Math.abs(this.motor.torque) > 0.8 * this.motor.spec.stallTorque) this.stallT += DT
  }

  step(_inputs: LabInput[]) {
    this.py?.tick(this.t * 1000)
    if (this.mode === 'scale') this.stepScale()
    else this.stepDrive()
    this.t = round(this.t + DT, 6)
    this.rec.sample('force', this.t, this.reading)
    if (this.mode === 'drive') this.rec.sample('x', this.t, this.motor.angle * LEAD)
    else this.rec.sample('mass', this.t, this.mass)
    if (this.py?.finished && !this.ended) {
      this.ended = true
      this.endAt = Math.min(this.duration, this.t + 0.5)
    }
    if (this.t >= Math.min(this.duration, this.endAt) - 1e-9 || (this.py?.error && this.t > 0.2)) this.done = true
  }

  frame() {
    return {
      t: this.t,
      mode: this.mode,
      x: round(this.motor.angle * LEAD, 2),
      gap: this.gap,
      settle: round(this.settle, 2),
      force: round(this.reading, 2),
      fObj: round(this.fObj, 2),
      pressed: this.fSensor > PRESS_N,
      mass: this.mass,
      pad: this.kPad < 10 ? 'soft' : 'hard',
      arm: this.arm,
      lever: this.p.arm !== undefined || this.arm !== PART_ARM,
      jam: this.p.jam ?? null,
      dropped: this.dropped,
      hold: !!this.p.hold && this.t >= this.p.hold.from && this.t <= this.p.hold.to,
      screen: this.shown,
      line: this.py?.line,
    }
  }

  finish() {
    const shownNum = this.shown !== '' && Number.isFinite(Number(this.shown)) ? Number(this.shown) : -9999
    const kEff = 1 / (1 / this.k + 1 / this.kPad)
    const pl = this.placements
    const xEnd = this.motor.angle * LEAD
    const trueN = this.mode === 'scale' ? this.fSensor : this.fObj
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        shown: this.shown,
        shownNum,
        readN: round(this.reading, 2),
        forceEnd: round(this.fObj, 2),
        peakN: round(this.peak, 2),
        sensedPeak: round(this.sensedPeak, 2),
        partPeak: round(this.peak, 2),
        holdMin: round(this.holdN ? this.holdMin : 0, 2),
        holdMax: round(this.holdMax, 2),
        holdMean: round(this.holdN ? this.holdSum / this.holdN : 0, 2),
        dropped: this.dropped,
        crushed: this.peak > this.maxN,
        contact: this.contactX >= 0,
        stallT: round(this.stallT, 2),
        commands: this.commands,
        xEnd: round(xEnd, 2),
      },
      truth: {
        trueN: round(trueN, 2),
        trueDN: round(trueN * 10, 0),
        readN: round(this.reading, 2),
        perN: round(this.gain * 10, 1),
        offsetN: round(this.offset, 2),
        spread: round(pl.length ? Math.max(...pl) - Math.min(...pl) : 0, 2),
        k: round(kEff, 2),
        compMm: round(Math.max(0, xEnd - this.gap - this.settle), 2),
        gap: this.gap,
        ratio: round(PART_ARM / this.arm, 2),
      },
      log: this.py?.log ?? [],
      error: this.py?.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }
}

export const gripScene: SceneDef = {
  kind: 'grip',
  create: (ctx: SceneContext) => new GripRunner(ctx.params, ctx.config, ctx.seed),
}
