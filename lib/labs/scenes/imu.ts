/**
 * S2 "Gyro and accelerometer in three axes": a SPIKE hub fixed on a moving
 * platform (a cart that drives onto a ramp, tilts sideways, turns, gets
 * pushed). The platform's orientation is a rotation matrix; the hub sits on it
 * with a mounting rotation, so the same motion shows on different hub axes
 * when the hub is mounted another way.
 *
 * Frames (this model): x forward, y right, z down. Angles: pitch + nose up,
 * roll + right side down, yaw + turn right. Angular velocity is right-handed
 * about the hub's axes, so rate x = roll rate, y = pitch rate, z = yaw rate
 * when the hub is flat. The accelerometer measures specific force (gravity
 * included): at rest it reads ≈ g in size, along −z when flat.
 *
 * What the hub reports: pitch and roll from a complementary filter of the gyro
 * and the accelerometer (a little sensitive to the cart's own acceleration),
 * yaw by integrating the z rate — with its bias, so it drifts. The true angles
 * stay in `truth` for the checker; a program only gets the sensor.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, num, rng, round, text, wrap180 } from '../core'
import { PyRuntime } from '../python/runtime'
import { type SpikeBus, spikeModules } from '../python/spike-api'

export const G = 9.81
type V3 = [number, number, number]
type M3 = [V3, V3, V3]

export interface ImuSeg {
  /** Duration, s. */
  d: number
  /** Platform angles at the end of the segment, deg (smooth change inside); 'slope' / 'side' take the control's value. */
  pitch?: number | 'slope' | '-slope'
  roll?: number | 'side' | '-side'
  yaw?: number
  /** Forward acceleration of the cart during the segment, m/s². */
  a?: number
  /** Change at a constant rate instead of a smooth start and stop. */
  lin?: boolean
}

export interface ImuParams {
  script: ImuSeg[]
  /** Short pushes: time, length, size (deg) and axis. */
  bumps?: { t: number; d: number; amp: number; axis?: 'pitch' | 'roll' | 'yaw' }[]
  /** Gyro bias in hub axes, deg/s. */
  bias?: V3
  /** Noise: rate deg/s, acceleration m/s² (standard deviation). */
  noise?: { rate?: number; acc?: number }
  mount?: Mount
  /** Level tolerance for the checker's "horizontal / tilted" truth, deg. */
  tol?: number
  slope?: number
  side?: number
  /** Channels to record. */
  show?: string[]
  /** Interval of the recorder, s. */
  interval?: number
  mode?: 'record' | 'program'
  duration?: number
}

export type Mount = 'flat' | 'turned' | 'reversed' | 'side'

const D = Math.PI / 180

const rx = (a: number): M3 => [
  [1, 0, 0],
  [0, Math.cos(a), -Math.sin(a)],
  [0, Math.sin(a), Math.cos(a)],
]
const ry = (a: number): M3 => [
  [Math.cos(a), 0, Math.sin(a)],
  [0, 1, 0],
  [-Math.sin(a), 0, Math.cos(a)],
]
const rz = (a: number): M3 => [
  [Math.cos(a), -Math.sin(a), 0],
  [Math.sin(a), Math.cos(a), 0],
  [0, 0, 1],
]
export function mul(a: M3, b: M3): M3 {
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j])) as M3
}
const tr = (a: M3): M3 => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[j][i])) as M3
const apply = (m: M3, v: V3): V3 => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]) as V3

/** Rotation of yaw ψ, pitch θ, roll φ (deg), applied in the order Z, Y, X. */
export function fromEuler(yaw: number, pitch: number, roll: number): M3 {
  return mul(mul(rz(yaw * D), ry(pitch * D)), rx(roll * D))
}
/** Yaw, pitch, roll (deg) of a rotation; yaw and roll in ±180, pitch in ±90. */
export function toEuler(m: M3): V3 {
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m[2][0]))) / D
  return [Math.atan2(m[1][0], m[0][0]) / D, pitch, Math.atan2(m[2][1], m[2][2]) / D]
}

/** How the hub sits on the platform. */
export const MOUNTS: Record<Mount, M3> = {
  flat: fromEuler(0, 0, 0),
  turned: fromEuler(90, 0, 0),
  reversed: fromEuler(180, 0, 0),
  side: fromEuler(0, 0, 90),
}

/** Specific force a resting accelerometer feels in a frame of rotation m: −g expressed in that frame. */
export function restAccel(m: M3): V3 {
  return apply(tr(m), [0, 0, -G])
}

const smooth = (s: number) => s * s * (3 - 2 * s)

class ImuRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: ImuParams
  private readonly rec = new Recorder()
  private readonly rn: () => number
  private readonly segs: { t0: number; d: number; from: V3; to: V3; a: number; lin: boolean }[] = []
  private readonly mount: M3
  private readonly mountName: Mount
  private readonly duration: number
  private readonly tol: number
  private readonly py: PyRuntime | null = null
  private pushes: { t: number; d: number; amp: number; axis: 'pitch' | 'roll' | 'yaw' }[]
  private plat: V3 = [0, 0, 0]
  private hubPrev: M3
  private hub: M3
  private rate: V3 = [0, 0, 0]
  private acc: V3 = [0, 0, 0]
  private trueRate: V3 = [0, 0, 0]
  private fused: [number, number] = [0, 0]
  private yawRep = 0
  private x = 0
  private v = 0
  // Program outputs.
  private lamp = -1
  private shown = ''
  private redSince = -1
  private flashes = 0
  private lampTicks = 0
  private lampOk = 0
  private codes: { t: number; c: string }[] = []
  // Truth.
  private truthEvents: { t: number; c: string }[] = []
  private trueState = 'H'
  private rateInt: V3 = [0, 0, 0]
  private peak: V3 = [0, 0, 0]
  private rampStart = -1
  private peakRate = 0
  private maxPlatPitch = 0
  private maxAcc = 0
  private slopeHub: V3 = [0, 0, 0]
  private readonly hub0: V3
  private readonly bias: V3

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as ImuParams
    this.rn = gauss(rng(seed))
    this.mountName = (text(cfg.mount, this.p.mount ?? 'flat') as Mount) in MOUNTS ? (text(cfg.mount, this.p.mount ?? 'flat') as Mount) : 'flat'
    this.mount = MOUNTS[this.mountName]
    this.tol = this.p.tol ?? 3
    this.bias = this.p.bias ?? [0, 0, 0]
    const slope = num(cfg.slope, this.p.slope ?? 10)
    const side = num(cfg.side, this.p.side ?? 8)
    const val = (x: number | string | undefined, prev: number) =>
      x === undefined ? prev : x === 'slope' ? slope : x === '-slope' ? -slope : x === 'side' ? side : x === '-side' ? -side : Number(x)
    let t0 = 0
    let from: V3 = [0, 0, 0]
    for (const s of this.p.script ?? []) {
      const to: V3 = [s.yaw ?? from[0], val(s.pitch, from[1]), val(s.roll, from[2])]
      this.segs.push({ t0, d: Math.max(0.01, s.d), from, to, a: s.a ?? 0, lin: !!s.lin })
      t0 += Math.max(0.01, s.d)
      from = to
    }
    this.duration = this.p.duration ?? Math.min(60, t0 + 0.5)
    this.pushes = (this.p.bumps ?? []).map((b) => ({ ...b, axis: b.axis ?? 'pitch' }))
    this.hub = mul(fromEuler(0, 0, 0), this.mount)
    this.hubPrev = this.hub
    this.hub0 = toEuler(this.hub)
    const [, p0, r0] = toEuler(this.hub)
    this.fused = [p0, r0]
    this.acc = restAccel(this.hub)
    const show = this.p.show ?? ['pitch', 'roll']
    const iv = num(cfg.interval, (this.p.interval ?? 0.02) * 1000) / 1000
    const units: Record<string, string> = { pitch: '°', roll: '°', yaw: '°', gx: '°/s', gy: '°/s', gz: '°/s', ax: 'm/s²', ay: 'm/s²', az: 'm/s²', an: 'm/s²', lamp: '', ptrue: '°' }
    for (const c of show) this.rec.add(c, units[c] ?? '', iv)
    if (this.p.mode === 'program') {
      const bus: SpikeBus = {
        now: () => this.t * 1000,
        device: () => null,
        imu: {
          tilt: () => [this.yawRep, this.fused[0], this.fused[1]],
          rate: () => this.rate,
          accel: () => this.acc,
          resetYaw: (deg) => void (this.yawRep = deg),
        },
        display: (s) => {
          if (s === this.shown) return
          this.shown = s
          if (s.length) this.codes.push({ t: this.t, c: s.slice(0, 3) })
          this.rec.event({ t: this.t, kind: 'display', src: 'program', text: s })
        },
        beep: () => this.rec.event({ t: this.t, kind: 'sound', src: 'program' }),
        light: (c) => {
          if (c === this.lamp) return
          this.lamp = c
          this.rec.event({ t: this.t, kind: 'light', src: 'program', value: c })
        },
      }
      this.py = new PyRuntime(text(cfg.program), { modules: spikeModules(bus) })
    }
  }

  /** Platform yaw, pitch, roll at time t (deg) and forward acceleration. */
  private platformAt(t: number): { e: V3; a: number } {
    let e: V3 = this.segs.length ? this.segs[this.segs.length - 1].to : [0, 0, 0]
    let a = 0
    for (const s of this.segs)
      if (t < s.t0 + s.d) {
        const u = Math.max(0, (t - s.t0) / s.d)
        const k = s.lin ? u : smooth(u)
        e = [0, 1, 2].map((i) => s.from[i] + (s.to[i] - s.from[i]) * k) as V3
        a = s.a
        break
      }
    for (const b of this.pushes)
      if (t >= b.t && t < b.t + b.d) {
        const k = Math.sin((Math.PI * (t - b.t)) / b.d) * b.amp
        const i = b.axis === 'yaw' ? 0 : b.axis === 'pitch' ? 1 : 2
        e = [...e] as V3
        e[i] += k
      }
    return { e, a }
  }

  step(inputs: LabInput[]) {
    for (const i of inputs) if (i.kind === 'push') this.pushes.push({ t: this.t, d: 0.2, amp: i.value ?? 6, axis: 'pitch' })
    if (this.py) this.py.tick(this.t * 1000)
    const t = round(this.t + DT, 6)
    const { e, a } = this.platformAt(t)
    this.plat = e
    this.v = Math.max(-2, Math.min(2, this.v + a * DT))
    this.x += this.v * DT
    const platM = fromEuler(e[0], e[1], e[2])
    this.hubPrev = this.hub
    this.hub = mul(platM, this.mount)
    // True body rate from the change of orientation (right-handed, deg/s).
    const A = mul(tr(this.hubPrev), this.hub)
    this.trueRate = [(A[2][1] - A[1][2]) / 2, (A[0][2] - A[2][0]) / 2, (A[1][0] - A[0][1]) / 2].map((w) => w / DT / D) as V3
    const nr = this.p.noise?.rate ?? 0.2
    const na = this.p.noise?.acc ?? 0.03
    this.rate = this.trueRate.map((w, i) => w + this.bias[i] + this.rn() * nr) as V3
    // Specific force: the cart's acceleration minus gravity, in hub axes.
    const aw = apply(platM, [a, 0, 0])
    const f: V3 = [aw[0], aw[1], aw[2] - G]
    this.acc = apply(tr(this.hub), f).map((x) => x + this.rn() * na) as V3
    // The hub's own estimate: gyro short-term, accelerometer long-term (complementary filter).
    const accPitch = Math.atan2(this.acc[0], Math.hypot(this.acc[1], this.acc[2])) / D
    const accRoll = Math.atan2(-this.acc[1], -this.acc[2]) / D
    const k = 0.99
    this.fused = [
      k * (this.fused[0] + this.rate[1] * DT) + (1 - k) * accPitch,
      wrap180(k * (this.fused[1] + this.rate[0] * DT) + (1 - k) * (accRoll + this.unwrapNear(accRoll, this.fused[1]))),
    ]
    this.yawRep = wrap180(this.yawRep + this.rate[2] * DT)
    this.peakRate = Math.max(this.peakRate, ...this.trueRate.map(Math.abs))
    this.maxAcc = Math.max(this.maxAcc, Math.abs(a))
    if (e[1] > this.maxPlatPitch) {
      this.maxPlatPitch = e[1]
      this.slopeHub = toEuler(this.hub)
    }
    for (let i = 0; i < 3; i++) {
      this.rateInt[i] += Math.abs(this.trueRate[i]) * DT
      const h = toEuler(this.hub)
      this.peak[i] = Math.max(this.peak[i], Math.abs(h[i]))
    }
    this.t = t
    this.judge()
    this.measure()
    if (this.t >= this.duration - 1e-9 || (this.py?.error && this.t > 0.3)) this.done = true
  }

  /** Keeps an accelerometer roll near the filtered value across ±180 (returns the correction to add). */
  private unwrapNear(a: number, ref: number): number {
    return a - ref > 180 ? -360 : a - ref < -180 ? 360 : 0
  }

  /** Truth (true platform, not the sensor) and the program's lamp against it. */
  private judge() {
    const [, pitch, roll] = this.plat
    // A short push is not a new state: the truth follows the script only.
    const scripted = this.scriptedAt(this.t)
    if (this.rampStart < 0 && scripted[1] > 0.5) this.rampStart = this.t
    const state = scripted[1] > this.tol ? 'U' : scripted[1] < -this.tol ? 'D' : Math.abs(scripted[2]) > this.tol ? 'S' : 'H'
    if (state !== this.trueState) {
      this.trueState = state
      this.truthEvents.push({ t: this.t, c: state })
    }
    void roll
    if (this.p.mode !== 'program') return
    const tilted = state !== 'H'
    const red = this.lamp >= 0 && this.lamp !== 6
    if (this.t > 0.3) {
      this.lampTicks++
      if (red === tilted) this.lampOk++
    }
    if (red && this.redSince < 0) this.redSince = this.t
    if (!red && this.redSince >= 0) {
      if (this.t - this.redSince < 0.3) this.flashes++
      this.redSince = -1
    }
  }

  private slopeValueOf(): number {
    const d = [0, 1, 2].map((j) => wrap180(this.slopeHub[j] - this.hub0[j]))
    return d.reduce((b, x) => (Math.abs(x) > Math.abs(b) ? x : b), 0)
  }

  private scriptedAt(t: number): V3 {
    for (const s of this.segs) if (t < s.t0 + s.d) return [0, 1, 2].map((i) => s.from[i] + (s.to[i] - s.from[i]) * (s.lin ? Math.max(0, (t - s.t0) / s.d) : smooth(Math.max(0, (t - s.t0) / s.d)))) as V3
    return this.segs.length ? this.segs[this.segs.length - 1].to : [0, 0, 0]
  }

  private measure() {
    const t = this.t
    const s = (id: string, v: number | null) => this.rec.sample(id, t, v)
    s('pitch', this.fused[0])
    s('roll', this.fused[1])
    s('yaw', this.yawRep)
    s('gx', this.rate[0])
    s('gy', this.rate[1])
    s('gz', this.rate[2])
    s('ax', this.acc[0])
    s('ay', this.acc[1])
    s('az', this.acc[2])
    s('an', Math.hypot(...this.acc))
    s('ptrue', this.plat[1])
    s('lamp', this.lamp === 6 ? 0 : this.lamp < 0 ? null : 1)
  }

  frame() {
    const h = toEuler(this.hub)
    return {
      t: this.t,
      plat: this.plat.map((x) => round(x, 2)),
      hub: this.hub.map((r) => r.map((x) => round(x, 4))),
      mount: this.mountName,
      x: round(this.x, 3),
      rep: [round(this.yawRep, 1), round(this.fused[0], 1), round(this.fused[1], 1)],
      rate: this.rate.map((x) => round(x, 1)),
      acc: this.acc.map((x) => round(x, 2)),
      hubTrue: h.map((x) => round(x, 1)),
      lamp: this.lamp,
      screen: this.shown,
      line: this.py?.line,
    }
  }

  finish() {
    if (this.redSince >= 0 && this.t - this.redSince < 0.3) this.flashes++
    const truthCodes = this.truthEvents.map((e) => e.c).join('')
    const shownCodes = this.codes.map((e) => e.c).join('')
    // Lag: each true event against the program's matching display, in order.
    let lag = 0
    if (shownCodes === truthCodes) this.codes.forEach((c, i) => (lag = Math.max(lag, Math.abs(c.t - this.truthEvents[i].t))))
    else lag = 99
    const axes = ['x', 'y', 'z']
    const main = axes[this.rateInt.indexOf(Math.max(...this.rateInt))]
    const turn = this.segs.length ? this.segs[this.segs.length - 1].to[0] : 0
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        codes: shownCodes,
        codeLag: round(lag, 2),
        lampMatch: round(this.lampTicks ? this.lampOk / this.lampTicks : 0, 3),
        flashes: this.flashes,
        shown: this.shown,
        shownNum: Number.isFinite(Number(this.shown)) && this.shown !== '' ? Number(this.shown) : -9999,
        yawEnd: round(this.yawRep, 1),
      },
      truth: {
        codes: truthCodes,
        /** Times of the true changes of state (slope, side, level …), s. */
        changes: this.truthEvents.map((e) => round(e.t, 2)),
        rampStart: round(this.rampStart < 0 ? 0 : this.rampStart, 2),
        mainAxis: main,
        /** Largest reported tilt about each hub axis (true, no noise), deg. */
        peakRoll: round(this.peak[2], 1),
        peakPitch: round(this.peak[1], 1),
        slope: round(Math.max(0, ...this.segs.map((s) => s.to[1])), 1),
        turn: round(turn, 1),
        bias: this.bias[2],
        driftMin: round(this.bias[2] * 60, 1),
        driftEnd: round(this.yawRep - turn, 1),
        restNorm: G,
        restZ: round(restAccel(MOUNTS[this.mountName])[2], 2),
        /** Which hub axis gravity points along at rest ('-z' when flat). */
        gravityAxis: gravityAxis(MOUNTS[this.mountName]),
        mount: this.mountName,
        /** The hub angle that shows the climb (depends on the mounting). */
        slopeAxis: (['yaw', 'pitch', 'roll'] as const)[[0, 1, 2].reduce((b, j) => (Math.abs(wrap180(this.slopeHub[j] - this.hub0[j])) > Math.abs(wrap180(this.slopeHub[b] - this.hub0[b])) ? j : b), 0)],
        peakRate: round(this.peakRate, 1),
        /** The signed value of that angle on the slope, deg. */
        slopeValue: round(this.slopeValueOf(), 1),
        /** The heading a hub shows after the turn (wrapped to ±180). */
        turnWrapped: round(wrap180(turn), 1),
        /** What moved the reading: a real tilt, the cart's acceleration, or nothing. */
        cause: this.maxPlatPitch > 2 ? 'tilt' : this.maxAcc > 0.3 ? 'accel' : 'rest',
        rampStartArr: [round(this.rampStart < 0 ? 0 : this.rampStart, 2)],
      },
      log: this.py?.log ?? [],
      error: this.py?.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }
}

/** (helper of finish) */
export function gravityAxis(m: M3): string {
  const a = restAccel(m)
  const i = [0, 1, 2].reduce((b, j) => (Math.abs(a[j]) > Math.abs(a[b]) ? j : b), 0)
  return `${a[i] < 0 ? '-' : '+'}${'xyz'[i]}`
}

export const imuScene: SceneDef = {
  kind: 'imu',
  create: (ctx: SceneContext) => new ImuRunner(ctx.params, ctx.config, ctx.seed),
}
