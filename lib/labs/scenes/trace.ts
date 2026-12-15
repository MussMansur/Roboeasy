/**
 * S1 "Measurements and graphs": a cart on a straight track and the record
 * its wheel encoder makes. The motion comes from a recorded profile (speed
 * ramps between segment ends) or from the learner's Python program driving a
 * motor pair. The instrument samples at its own interval; it can miss a
 * sample, catch a spike, add noise. Facts for the checker (phase times,
 * segment speeds) come from the true motion, never from the samples.
 *
 * Position x: cm along the track, positive to the right. Speed v: cm/s.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, num, rng, round, stats, text } from '../core'
import { PyRuntime } from '../python/runtime'
import { type DriveBase, type SpikeBus, spikeModules } from '../python/spike-api'

export interface Segment {
  /** Duration, s. */
  d: number
  /** Speed at the end of the segment, cm/s (the speed changes linearly inside it). */
  v: number
}

export interface TraceParams {
  mode?: 'profile' | 'program' | 'trials' | 'pair'
  profile?: Segment[]
  /** Instrument interval, ms (the learner may change it with the "interval" control). */
  sampleMs?: number
  /** Position noise, cm (standard deviation). */
  noise?: number
  /** Times (s) where a sample is lost. */
  drops?: number[]
  /** A single-sample spike on the speed record: time and size, cm/s. */
  outliers?: { t: number; dv: number }[]
  /** Hide the cart: only the record is visible (the "black box"). */
  hidden?: boolean
  /** A table of samples next to the graph; one row has a copying mistake of `delta` cm. */
  table?: { times: number[]; typo: number; delta: number }
  /** Repeated runs: n trials to `target` cm with spread `sd`; trial `slip` loses `loss` cm (a wheel slipped). */
  trials?: { n: number; target: number; sd: number; slip?: { i: number; loss: number } }
  /** Pair mode: run B is the same motion started `delay` s later. */
  delay?: number
  /** Program mode: the speed profile the program must reproduce. */
  target?: Segment[]
  /** Memory of the logger, samples (more than this is refused). */
  memory?: number
  duration?: number
  /** Drawn track length, cm. */
  track?: number
}

const WHEEL_CM = 5.6
/** cm per degree of wheel rotation (56 mm wheel: one turn ≈ 17.59 cm). */
export const CM_PER_DEG = (Math.PI * WHEEL_CM) / 360

/** Speed of a profile at time t, cm/s. */
export function profileSpeed(profile: Segment[], t: number): number {
  let t0 = 0
  let v0 = 0
  for (const s of profile) {
    if (t < t0 + s.d) return v0 + ((s.v - v0) * (t - t0)) / s.d
    t0 += s.d
    v0 = s.v
  }
  return v0
}
export const profileDuration = (p: Segment[]) => p.reduce((a, s) => a + s.d, 0)

/** Start times of each kind of phase in a profile (stand = speed 0 kept, accel = rising, brake = falling, cruise = constant > 0). */
export function phases(profile: Segment[]): { kind: 'accel' | 'brake' | 'cruise' | 'stand'; t: number; d: number; v0: number; v: number }[] {
  const out: { kind: 'accel' | 'brake' | 'cruise' | 'stand'; t: number; d: number; v0: number; v: number }[] = []
  let t = 0
  let v0 = 0
  for (const s of profile) {
    const kind = s.v > v0 + 1e-9 ? 'accel' : s.v < v0 - 1e-9 ? 'brake' : s.v === 0 ? 'stand' : 'cruise'
    const prev = out[out.length - 1]
    if (prev && prev.kind === kind && kind !== 'accel' && kind !== 'brake') prev.d += s.d
    else out.push({ kind, t: round(t, 3), d: s.d, v0, v: s.v })
    t += s.d
    v0 = s.v
  }
  return out
}

interface Cart {
  x: number
  v: number
}

class TraceRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: TraceParams
  private readonly rec = new Recorder()
  private readonly noise: () => number
  private readonly cart: Cart = { x: 0, v: 0 }
  private readonly cartB: Cart = { x: 0, v: 0 }
  private readonly duration: number
  private readonly interval: number
  private readonly drops: Set<number>
  private readonly py: PyRuntime | null = null
  private pairCmd = 0
  private shown = ''
  private trialX: number[] = []
  private readonly trialFinal: number[] = []
  private samples = 0
  private stopSamples = 0
  private sqErr = 0
  private errN = 0
  private readonly mode: NonNullable<TraceParams['mode']>
  private readonly quantity: string
  private readonly unit: string
  private readonly offset: number

  constructor(
    params: Params,
    private readonly cfg: Config,
    seed: number,
  ) {
    this.p = params as TraceParams
    this.mode = this.p.mode ?? 'profile'
    this.noise = gauss(rng(seed))
    this.interval = num(cfg.interval, this.p.sampleMs ?? 100) / 1000
    this.drops = new Set((this.p.drops ?? []).map((t) => Math.round(t * 1000)))
    this.quantity = text(cfg.quantity, '')
    this.unit = text(cfg.unit, '')
    this.offset = num(cfg.offset, 0)
    const prof = this.p.profile ?? []
    const base = this.mode === 'program' ? profileDuration(this.p.target ?? []) + 0.5 : profileDuration(prof) + (this.p.delay ?? 0)
    this.duration = this.p.duration ?? Math.max(1, base)
    if (this.mode === 'trials') {
      const n = this.p.trials?.n ?? 5
      this.trialX = Array.from({ length: n }, () => 0)
      const trials = this.p.trials!
      for (let i = 0; i < n; i++) {
        let final = trials.target + this.noise() * trials.sd
        if (trials.slip && trials.slip.i === i) final -= trials.slip.loss
        this.trialFinal.push(round(final, 1))
        this.rec.add(`x${i + 1}`, 'cm', this.interval)
      }
    } else if (this.mode === 'pair') {
      this.rec.add('xA', 'cm', this.interval)
      this.rec.add('xB', 'cm', this.interval)
    } else if (this.quantity) {
      this.rec.add('rec', this.quantity === 'v' ? (this.unit === 'm' ? 'm/s' : 'cm/s') : this.unit || 'cm', this.interval)
    } else {
      this.rec.add('x', 'cm', this.interval)
      this.rec.add('v', 'cm/s', this.interval)
      if (this.mode === 'program') this.rec.add('target', 'cm/s', this.interval)
    }
    if (this.mode === 'program') {
      const bus: SpikeBus = {
        now: () => this.t * 1000,
        device: (port) => (port === 'A' || port === 'B' ? { kind: 'motor', run: () => {}, stop: () => {}, moveTo: () => () => true, runForTime: () => () => true, relative: () => Math.round(this.cart.x / CM_PER_DEG), absolute: () => 0, resetRelative: () => {}, velocity: () => Math.round(this.cart.v / CM_PER_DEG) } : null),
        pair: (l, r) => (l === 'A' && r === 'B' ? this.drive() : null),
        display: (s) => void (this.shown = s),
        beep: () => {},
        light: () => {},
      }
      this.py = new PyRuntime(text(cfg.program), { modules: spikeModules(bus) })
    }
  }

  private drive(): DriveBase {
    return {
      move: (_steer, vel) => void (this.pairCmd = vel * CM_PER_DEG),
      tank: (l, r) => void (this.pairCmd = ((l + r) / 2) * CM_PER_DEG),
      stop: () => void (this.pairCmd = 0),
      degrees: () => this.cart.x / CM_PER_DEG,
    }
  }

  step(_inputs: LabInput[]) {
    const t = this.t
    // Program reads last measurements, then runs.
    if (this.py) this.py.tick(t * 1000)
    // Motion.
    if (this.mode === 'program') {
      // Wheels follow the command with a short spin-up (time constant ≈ 0.12 s, acceleration ≤ 80 cm/s²).
      const dv = (this.pairCmd - this.cart.v) * (DT / 0.12)
      this.cart.v += Math.max(-80 * DT, Math.min(80 * DT, dv))
      if (Math.abs(this.cart.v) < 1e-4 && this.pairCmd === 0) this.cart.v = 0
    } else if (this.mode === 'pair') {
      this.cart.v = profileSpeed(this.p.profile ?? [], t)
      this.cartB.v = t < (this.p.delay ?? 0) ? 0 : profileSpeed(this.p.profile ?? [], t - (this.p.delay ?? 0))
    } else if (this.mode === 'trials') {
      const tr = this.p.trials!
      const dur = profileDuration(this.p.profile ?? [])
      const shape = Math.min(1, t / dur)
      const smooth = shape * shape * (3 - 2 * shape)
      this.trialX = this.trialFinal.map((f) => f * smooth)
      void tr
    } else this.cart.v = profileSpeed(this.p.profile ?? [], t)
    this.cart.x += this.cart.v * DT
    this.cartB.x += this.cartB.v * DT
    this.t = round(t + DT, 6)
    this.measure()
    if (this.t >= this.duration - 1e-9 || (this.py?.error && this.t > 0.5)) this.done = true
  }

  private measure() {
    const t = this.t
    const ms = Math.round(t * 1000)
    const dropped = [...this.drops].some((d) => Math.abs(d - ms) < (this.interval * 1000) / 2 - 1e-6)
    const spike = (this.p.outliers ?? []).find((o) => Math.abs(o.t - t) < this.interval / 2 - 1e-9)
    const n = () => (this.p.noise ? this.noise() * this.p.noise : 0)
    const before = this.rec.channels.get('x')?.t.length ?? this.rec.channels.get('rec')?.t.length ?? 0
    if (this.mode === 'trials') this.trialX.forEach((x, i) => this.rec.sample(`x${i + 1}`, t, x))
    else if (this.mode === 'pair') {
      this.rec.sample('xA', t, this.cart.x)
      const shifted = t + this.offset
      this.rec.sample('xB', t, shifted < 0 ? 0 : this.positionAt(shifted - (this.p.delay ?? 0)))
    } else if (this.quantity) {
      const raw = this.quantity === 'v' ? this.cart.v + (spike?.dv ?? 0) : this.cart.x + n()
      const k = this.quantity === 'v' ? (this.unit === 'm' ? 0.01 : 1) : this.unit === 'mm' ? 10 : this.unit === 'm' ? 0.01 : 1
      this.rec.sample('rec', t, dropped ? null : raw * k)
    } else {
      this.rec.sample('x', t, dropped ? null : this.cart.x + n())
      this.rec.sample('v', t, dropped ? null : this.cart.v + (spike?.dv ?? 0))
      if (this.mode === 'program') {
        const target = profileSpeed(this.p.target ?? [], t)
        this.rec.sample('target', t, t <= profileDuration(this.p.target ?? []) ? target : null)
        if (t <= profileDuration(this.p.target ?? [])) {
          this.sqErr += (this.cart.v - target) ** 2
          this.errN++
        }
      }
    }
    const after = this.rec.channels.get('x')?.t.length ?? this.rec.channels.get('rec')?.t.length ?? 0
    if (after > before) {
      this.samples++
      if (this.cart.v === 0 && this.inMiddleStop()) this.stopSamples++
    }
  }

  /** A stand phase between two moving phases (the short stop the interval must not miss). */
  private inMiddleStop(): boolean {
    const ph = phases(this.p.profile ?? [])
    return ph.some((p, i) => p.kind === 'stand' && i > 0 && i < ph.length - 1 && this.t >= p.t && this.t < p.t + p.d)
  }

  private positionAt(t: number): number {
    if (t <= 0) return 0
    let x = 0
    for (let s = 0; s < t - 1e-9; s += DT) x += profileSpeed(this.p.profile ?? [], s) * DT
    return x
  }

  frame() {
    return {
      t: this.t,
      x: round(this.cart.x, 2),
      v: round(this.cart.v, 2),
      xB: round(this.cartB.x, 2),
      trials: this.trialX.map((x) => round(x, 2)),
      line: this.py?.line,
      shown: this.shown,
    }
  }

  finish() {
    const prof = this.p.profile ?? []
    const ph = phases(prof)
    const truth: Record<string, number | number[] | string | boolean> = {}
    const metrics: Record<string, number | string | boolean> = {}
    const cruise = ph.filter((p) => p.kind === 'cruise')
    cruise.forEach((p, i) => (truth[`v${i + 1}`] = p.v))
    truth.distCm = round(this.cart.x, 2)
    truth.distMm = round(this.cart.x * 10, 1)
    truth.distM = round(this.cart.x / 100, 4)
    truth.maxV = Math.max(0, ...prof.map((s) => s.v))
    const firstOf = (k: string, after = -1) => ph.find((p) => p.kind === k && p.t > after)?.t ?? -1
    const accel = firstOf('accel')
    const brake = firstOf('brake', accel)
    const stand = firstOf('stand', brake)
    truth.phases3 = [accel, brake, stand]
    truth.faster = cruise.length >= 2 ? (cruise[0].v > cruise[1].v ? '1' : '2') : ''
    if (this.p.drops?.length) truth.gap = this.p.drops[0]
    if (this.p.outliers?.length) {
      truth.outlier = this.p.outliers[0].t
      truth.change = ph.find((p, i) => i > 0 && p.kind !== 'stand' && p.v0 > 0 && p.kind !== 'cruise')?.t ?? -1
      truth.marks2 = [truth.outlier, truth.change as number]
    }
    if (this.p.table) truth.typo = String(this.p.table.typo + 1)
    if (this.mode === 'trials') {
      const s = stats(this.trialFinal)
      truth.mean = round(s.mean, 2)
      truth.median = round(s.median, 2)
      truth.range = round(s.range, 2)
      truth.finals = this.trialFinal
      const tol = 1
      truth.within = this.trialFinal.every((f) => Math.abs(f - this.p.trials!.target) <= tol) ? 'yes' : 'no'
      // With a slipped run the median describes the typical result; without one both do (the mean uses all data).
      truth.trust = this.p.trials?.slip ? 'median' : 'mean'
    }
    if (this.mode === 'pair') {
      metrics.alignError = round(Math.abs(this.offset - (this.p.delay ?? 0)), 3)
      truth.delay = this.p.delay ?? 0
    }
    if (this.mode === 'program') metrics.rmsError = round(this.errN ? Math.sqrt(this.sqErr / this.errN) : 99, 2)
    metrics.samples = this.samples
    metrics.memoryOk = this.samples <= (this.p.memory ?? Infinity)
    metrics.stopSeen = this.stopSamples >= 2
    metrics.quantity = this.quantity
    metrics.unit = this.unit
    metrics.interval = round(this.interval * 1000, 0)
    const rt = this.py
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics,
      truth,
      log: rt?.log ?? [],
      error: rt?.error ? { code: rt.error.code, line: rt.error.line, params: rt.error.params } : null,
      vars: rt ? varsOf(rt) : undefined,
    }
  }
}

/** Plain global variables of a program, as text (numbers, booleans, short strings, lists). */
export function varsOf(rt: PyRuntime): Record<string, string> {
  const out: Record<string, string> = {}
  let n = 0
  for (const [k, v] of rt.globals) {
    if (n >= 12 || k.startsWith('__')) continue
    if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length < 40) || (Array.isArray(v) && v.length <= 12 && v.every((x) => typeof x === 'number'))) {
      out[k] = Array.isArray(v) ? `[${v.map((x) => round(x as number, 2)).join(', ')}]` : typeof v === 'number' ? String(round(v, 3)) : String(v)
      n++
    }
  }
  return out
}

export const traceScene: SceneDef = {
  kind: 'trace',
  create: (ctx: SceneContext) => new TraceRunner(ctx.params, ctx.config, ctx.seed),
}
