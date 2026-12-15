/**
 * S3 "Physics of motion and energy": a cart on a track (rolling, driven, on a
 * ramp) and a winch that lifts a load. SI units inside: m, s, kg, N, J, W.
 *
 * - roll: the cart starts with speed v0 and rolls on a surface with rolling
 *   resistance crr and slope α (uphill +): a = −g(sin α + crr cos α).
 * - drive: a motor pulls with force F ≤ min(Fmax, μ·m·g·cos α) towards a
 *   speed command (profile or the learner's Python via motor_pair). Heavier
 *   carts accelerate slower when the motor force limits, but not when grip
 *   limits (the mass cancels).
 * - ramp: released at rest at height h on a slope, then a flat run; speed
 *   at the bottom from the forces, energy Ep = m·g·h vs Ek = m·v²/2.
 * - lift: a drum (r = 2 cm) winds a rope and lifts a load, directly or with a
 *   2:1 pulley; the motor stops after a set number of drum turns. Electrical
 *   energy in = idle power + mechanical power / efficiency + friction losses.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, num, rng, round, text } from '../core'
import { PyRuntime } from '../python/runtime'
import { type DriveBase, type SpikeBus, spikeModules } from '../python/spike-api'

export const G = 9.81
const WHEEL_M = 0.056
/** m per degree of wheel rotation. */
const M_PER_DEG = (Math.PI * WHEEL_M) / 360
const DRUM_R = 0.02

export interface CartParams {
  mode: 'roll' | 'drive' | 'ramp' | 'lift'
  m?: number
  crr?: number
  slope?: number
  v0?: number
  fmax?: number
  mu?: number
  /** Drive: speed command profile (segments of constant command), m/s. */
  profile?: { d: number; v: number }[]
  /** Ramp: release height, m, and the flat run after it. */
  h?: number
  flat?: number
  /** Lift: method and drum turns. */
  method?: 'direct' | 'pulley'
  turns?: number
  /** Lift: drum speed at no load, turns/s (the "speed" control in %). */
  speed?: number
  /** Frame of reference for the record: origin and positive direction. */
  origin?: 'start' | 'wall'
  wall?: number
  positive?: 'right' | 'left'
  /** Program mode for drive. */
  program?: boolean
  duration?: number
  noise?: number
}

class CartRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: CartParams
  private readonly rec = new Recorder()
  private readonly noise: () => number
  private readonly m: number
  private readonly crr: number
  private readonly slope: number
  private readonly duration: number
  private x = 0
  private v = 0
  private readonly v0: number
  private aNow = 0
  private aMax = 0
  private moving = true
  private stopT = -1
  private vmax = 0
  private bottomV = -1
  private bottomT = -1
  private py: PyRuntime | null = null
  private cmd = 0
  // Lift.
  private drum = 0
  private h = 0
  private eIn = 0
  private liftDone = -1
  private readonly turnsSet: number
  private readonly ratio: number
  private readonly vSet: number
  private readonly rampL: number
  private readonly hRamp: number
  private accelSamples: { t: number; v: number }[] = []
  private shown = ''

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as CartParams
    this.noise = gauss(rng(seed))
    this.m = Math.max(0.05, num(cfg.m, this.p.m ?? 1))
    const surface = text(cfg.surface, '')
    this.crr = surface === 'tile' ? 0.01 : surface === 'carpet' ? 0.06 : surface === 'felt' ? 0.03 : num(cfg.crr, this.p.crr ?? 0.02)
    this.slope = num(cfg.slope, this.p.slope ?? 0)
    this.v = this.p.mode === 'roll' ? num(cfg.v0, this.p.v0 ?? 1) : 0
    this.v0 = this.v
    this.hRamp = num(cfg.h, this.p.h ?? 0.2)
    this.rampL = this.p.mode === 'ramp' ? this.hRamp / Math.max(0.05, Math.sin((Math.max(3, this.slope || 20) * Math.PI) / 180)) : 0
    const method = (text(cfg.method, this.p.method ?? 'direct') as 'direct' | 'pulley') === 'pulley' ? 'pulley' : 'direct'
    this.ratio = method === 'pulley' ? 0.5 : 1
    this.turnsSet = num(cfg[method === 'pulley' ? 'turnsPulley' : 'turnsDirect'], num(cfg.turns, this.p.turns ?? 4))
    this.vSet = (num(cfg.speed, 50) / 100) * (this.p.speed ?? 2)
    this.duration = this.p.duration ?? 6
    if (this.p.mode === 'lift') {
      this.rec.add('h', 'm', 0.05)
      this.rec.add('P', 'W', 0.05)
    } else {
      this.rec.add('x', 'm', 0.02)
      this.rec.add('v', 'm/s', 0.02)
      if (this.p.mode === 'ramp') {
        this.rec.add('Ep', 'J', 0.05)
        this.rec.add('Ek', 'J', 0.05)
      }
    }
    if (this.p.mode === 'drive' && this.p.program) {
      const drive: DriveBase = {
        move: (_s, vel) => void (this.cmd = vel * M_PER_DEG),
        tank: (l, r) => void (this.cmd = ((l + r) / 2) * M_PER_DEG),
        stop: () => void (this.cmd = 0),
        degrees: () => this.x / M_PER_DEG,
      }
      const bus: SpikeBus = {
        now: () => this.t * 1000,
        device: () => null,
        pair: (l, r) => (l === 'A' && r === 'B' ? drive : null),
        display: (s) => void (this.shown = s),
        beep: () => {},
        light: () => {},
      }
      this.py = new PyRuntime(text(cfg.program), { modules: spikeModules(bus) })
    }
  }

  private profileCmd(t: number): number {
    let t0 = 0
    for (const s of this.p.profile ?? []) {
      if (t < t0 + s.d) return s.v
      t0 += s.d
    }
    return 0
  }

  step(_inputs: LabInput[]) {
    if (this.py) this.py.tick(this.t * 1000)
    const mode = this.p.mode
    if (mode === 'lift') this.stepLift()
    else this.stepCart()
    this.t = round(this.t + DT, 6)
    if (mode === 'lift') {
      this.rec.sample('h', this.t, this.h)
    } else {
      const n = this.p.noise ?? 0
      // The graph uses the track's own ruler: zero at the start, plus to the right.
      this.rec.sample('x', this.t, this.x + this.noise() * n)
      this.rec.sample('v', this.t, this.v + this.noise() * n)
      if (mode === 'ramp') {
        this.rec.sample('Ep', this.t, this.m * G * this.heightAt(this.x))
        this.rec.sample('Ek', this.t, 0.5 * this.m * this.v * this.v)
      }
    }
    const end = mode === 'lift' ? this.liftDone >= 0 && this.t > this.liftDone + 0.5 : mode === 'roll' ? !this.moving && this.t > this.stopT + 0.3 : false
    if (this.t >= this.duration - 1e-9 || end || (this.py?.error && this.t > 0.3)) this.done = true
  }

  private heightAt(x: number): number {
    const a = (Math.max(3, this.slope || 20) * Math.PI) / 180
    return x < this.rampL ? (this.rampL - x) * Math.sin(a) : 0
  }

  private stepCart() {
    const mode = this.p.mode
    let slopeDeg = this.slope
    if (mode === 'ramp') slopeDeg = this.x < this.rampL ? -Math.max(3, this.slope || 20) : 0
    const a = (slopeDeg * Math.PI) / 180
    const gPar = -G * Math.sin(a)
    const rollRes = G * this.crr * Math.cos(a)
    let drive = 0
    if (mode === 'drive') {
      const cmd = this.py ? this.cmd : this.profileCmd(this.t)
      const lim = Math.min(this.p.fmax ?? 2, (this.p.mu ?? 1) * this.m * G * Math.cos(a))
      drive = Math.max(-lim, Math.min(lim, 60 * this.m * (cmd - this.v))) / this.m
      // Rolling resistance and a still cart: no creep when nothing pushes.
    }
    const resist = Math.abs(this.v) > 1e-4 ? -Math.sign(this.v) * rollRes : 0
    let acc = gPar + drive + resist
    if (Math.abs(this.v) <= 1e-4 && Math.abs(gPar + drive) <= rollRes) acc = 0
    const vNew = this.v + acc * DT
    // Rolling resistance stops the cart, it never pushes it back.
    const stopping = mode !== 'drive' && this.v !== 0 && Math.sign(vNew) !== Math.sign(this.v) && Math.abs(gPar + drive) <= rollRes
    this.v = stopping ? 0 : vNew
    this.aNow = stopping ? 0 : acc
    this.aMax = Math.max(this.aMax, Math.abs(this.aNow))
    this.x += this.v * DT
    this.vmax = Math.max(this.vmax, Math.abs(this.v))
    this.accelSamples.push({ t: this.t + DT, v: this.v })
    if (this.moving && Math.abs(this.v) < 1e-4 && (mode === 'roll' || (mode === 'ramp' && this.x > this.rampL))) {
      this.moving = false
      this.stopT = this.t
    }
    if (mode === 'ramp' && this.bottomV < 0 && this.x >= this.rampL) {
      this.bottomV = this.v
      this.bottomT = this.t
    }
  }

  private stepLift() {
    const turnsNow = this.drum
    const running = turnsNow < this.turnsSet && this.liftDone < 0
    const force = this.m * G * this.ratio
    const torque = force * DRUM_R
    const stall = 0.25
    let w = 0
    if (running) w = this.vSet * Math.max(0, 1 - torque / stall)
    const dTurn = Math.min(w * DT, Math.max(0, this.turnsSet - turnsNow))
    this.drum += dTurn
    this.h = this.drum * 2 * Math.PI * DRUM_R * this.ratio
    const omega = (dTurn / DT) * 2 * Math.PI
    const pMech = torque * omega
    const P = running ? 0.4 + pMech / 0.75 + 0.004 * omega * omega : 0.05
    this.eIn += P * DT
    this.rec.sample('P', this.t + DT, P)
    if (!running && this.liftDone < 0) this.liftDone = this.t
    if (running && w === 0) this.liftDone = this.t
  }

  frame() {
    return {
      t: this.t,
      mode: this.p.mode,
      x: round(this.x, 4),
      v: round(this.v, 4),
      slope: this.slope,
      rampL: round(this.rampL, 3),
      hRamp: this.hRamp,
      h: round(this.h, 4),
      drum: round(this.drum, 4),
      method: this.ratio === 0.5 ? 'pulley' : 'direct',
      m: this.m,
      screen: this.shown,
      line: this.py?.line,
    }
  }

  finish() {
    const mode = this.p.mode
    const a = (this.slope * Math.PI) / 180
    const lim = Math.min(this.p.fmax ?? 2, (this.p.mu ?? 1) * this.m * G * Math.cos(a))
    const aDrive = (lim - this.m * G * (this.crr * Math.cos(a) + Math.sin(a))) / this.m
    const accel = this.measuredAccel()
    const ep = this.m * G * this.hRamp
    const ek = this.bottomV >= 0 ? 0.5 * this.m * this.bottomV ** 2 : 0
    const work = this.m * G * this.h
    const sign = (this.p.positive ?? 'right') === 'left' ? -1 : 1
    const origin = (this.p.origin ?? 'start') === 'wall' ? (this.p.wall ?? 1.5) : 0
    const decel = G * (Math.sin(a) + this.crr * Math.cos(a))
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        accel: round(accel, 3),
        aMax: round(this.aMax, 2),
        vmax: round(this.vmax, 3),
        xEnd: round(this.x, 3),
        stopDist: round(this.x, 3),
        tStop: round(this.stopT, 2),
        vBottom: round(Math.max(0, this.bottomV), 3),
        liftH: round(this.h, 3),
        liftT: round(this.liftDone >= 0 ? this.liftDone : this.t, 2),
        energyIn: round(this.eIn, 2),
        shown: this.shown,
      },
      truth: {
        aTheory: round(mode === 'drive' ? aDrive : -decel, 3),
        decel: round(decel, 3),
        accel: round(accel, 2),
        stopDist: round(this.x, 3),
        stopCm: round(this.x * 100, 1),
        /** Position at the end in the chosen frame, m (and cm). */
        xRec: round(sign * (this.x - origin), 3),
        xRecCm: round(sign * (this.x - origin) * 100, 0),
        vRec: round(sign * (this.p.v0 ?? 0), 2),
        vBottom: round(Math.max(0, this.bottomV), 2),
        ep: round(ep, 3),
        ek: round(ek, 3),
        lossJ: round(ep - ek, 3),
        lossPct: round(ep > 0 ? (100 * (ep - ek)) / ep : 0, 1),
        hCm: round(this.h * 100, 1),
        liftH: round(this.h, 3),
        work: round(work, 3),
        liftT: round(this.liftDone >= 0 ? this.liftDone : this.t, 1),
        energyIn: round(this.eIn, 2),
        losses: round(this.eIn - work, 2),
        eff: round(this.eIn > 0 ? (100 * work) / this.eIn : 0, 0),
        /** The slope where rolling resistance just balances gravity, deg. */
        evenSlope: round((Math.atan(this.crr) * 180) / Math.PI, 1),
        crr: this.crr,
        uniStart: this.uniformSpan()[0],
        uniEnd: this.uniformSpan()[1],
      },
      log: this.py?.log ?? [],
      error: this.py?.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }

  /**
   * Acceleration measured from the speed record, m/s²: while speeding up
   * (10 % → 90 % of the top speed) for a driven cart, or the average change
   * of speed until the cart stops (at most 2 s) for a rolling one.
   */
  private measuredAccel(): number {
    const s = this.accelSamples
    if (s.length < 3) return 0
    if (this.p.mode === 'drive') {
      const top = Math.max(...s.map((x) => x.v))
      const a = s.find((x) => x.v >= 0.1 * top)
      const b = s.find((x) => x.v >= 0.9 * top)
      return a && b && b.t > a.t ? (b.v - a.v) / (b.t - a.t) : 0
    }
    const t1 = this.stopT > 0 ? Math.min(this.stopT, 2) : 2
    const end = s.find((x) => x.t >= t1 - 1e-9) ?? s[s.length - 1]
    const start = this.p.mode === 'roll' ? { t: 0, v: this.v0 } : s[0]
    return end.t > start.t ? (end.v - start.v) / (end.t - start.t) : 0
  }

  /** Start and end of steady motion, s: the speed stays within 2 % of the top speed. */
  private uniformSpan(): [number, number] {
    const s = this.accelSamples
    if (this.p.mode !== 'drive' || !s.length) return [0, 0]
    const top = Math.max(...s.map((x) => x.v))
    if (top <= 0) return [0, 0]
    const inBand = s.filter((x) => x.v >= 0.98 * top)
    return [round(inBand[0].t, 2), round(inBand[inBand.length - 1].t, 2)]
  }
}

export const cartScene: SceneDef = {
  kind: 'cart',
  create: (ctx: SceneContext) => new CartRunner(ctx.params, ctx.config, ctx.seed),
}
