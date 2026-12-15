/**
 * S6 "Ultrasonic scanning": a distance sensor on a turret (motor A, port F
 * sensor) on a robot that can drive (motor pair B + C) through a plan of
 * walls, posts and boxes.
 *
 * Sound model (honest, simplified):
 * - the beam is a cone of ±`cone` degrees; rays inside the cone are traced
 *   every 0.5°; a flat surface answers only if some ray meets it close to
 *   square-on (incidence below `spec` degrees) — a steep wall sends the echo
 *   away and the sensor reports −1; round posts always answer;
 * - the nearest answering surface wins (the sensor hears the first echo);
 * - range 40…2000 mm, noise 2 mm + 0.5 %; listed glitches replace the first
 *   pings at an angle with a wrong value;
 * - the sensor pings every `period` s; a ping's value becomes readable
 *   `lag` s after it starts, so a reading belongs to where the turret
 *   pointed a moment ago.
 *
 * Frames: robot at (0, 0) facing +y; angles in degrees, positive to the
 * right (clockwise from above). Millimetres inside; the time of flight uses
 * 343 m/s.
 */

import { Motor } from '../physics/motor'
import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, rng, round, text } from '../core'
import { PyRuntime } from '../python/runtime'
import { type DistanceDevice, type DriveBase, type MotorDevice, type SpikeBus, spikeModules } from '../python/spike-api'

export const SOUND = 343
const MIN_MM = 40
const MAX_MM = 2000
const WHEEL_MM_PER_DEG = (Math.PI * 56) / 360
const TRACK = 112
const D = Math.PI / 180

type Seg = { x1: number; y1: number; x2: number; y2: number }
type Post = { x: number; y: number; r: number }

export interface SonarParams {
  walls?: Seg[]
  posts?: Post[]
  boxes?: { x: number; y: number; w: number; h: number }[]
  /** A fence across the way at distance d with openings (bearing a°, width w mm), and a back wall at `back`. */
  fence?: { d: number; openings: { a: number; w: number; label?: string; back?: number }[]; back?: number; half?: number }
  /** A wall straight ahead at d mm tilted by `tilt`° (static lessons; config dist / tilt override). */
  wall?: { d: number; tilt?: number; w?: number }
  /** A target ahead for the narrow / wide lesson: a post (r 15 mm) or a wall. */
  target?: { d: number }
  cone?: number
  spec?: number
  period?: number
  lag?: number
  noise?: number
  glitches?: { a: number; v: number; n?: number }[]
  /** Turret: start angle, gear (turret degrees per motor degree). */
  start?: number
  ratio?: number
  /** Automatic scan without a program: from, to, step (0 = continuous), speed °/s. */
  auto?: { from: number; to: number; step?: number; speed?: number }
  /** Fixed turret angle for static lessons. */
  aim?: number
  /** Motor degrees for the turret-building lesson (config motorDeg). */
  turn?: boolean
  drive?: boolean
  body?: number
  /** The robot passed when it is this far from the start, mm. */
  goalR?: number
  /** Angles of the reading table (truth of the nearest object), default −90…90 by 30. */
  table?: { from: number; to: number; step: number }
  program?: boolean
  duration?: number
}

interface Pair {
  /** Angle tagged to the reading (where the turret pointed when it was read). */
  a: number
  /** Where the beam pointed when the ping left. */
  a0: number
  v: number
  still: boolean
}

const segDist = (px: number, py: number, s: Seg) => {
  const dx = s.x2 - s.x1
  const dy = s.y2 - s.y1
  const L2 = dx * dx + dy * dy
  const u = L2 ? Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / L2)) : 0
  return Math.hypot(px - (s.x1 + u * dx), py - (s.y1 + u * dy))
}

/** Builds the plan's segments and posts from the params and config. */
export function buildPlan(p: SonarParams, cfg: Config): { segs: Seg[]; posts: Post[] } {
  const segs: Seg[] = [...(p.walls ?? [])]
  const posts: Post[] = [...(p.posts ?? [])]
  for (const b of p.boxes ?? []) {
    const x0 = b.x - b.w / 2
    const x1 = b.x + b.w / 2
    const y0 = b.y
    const y1 = b.y + b.h
    segs.push({ x1: x0, y1: y0, x2: x1, y2: y0 }, { x1: x1, y1: y0, x2: x1, y2: y1 }, { x1: x1, y1: y1, x2: x0, y2: y1 }, { x1: x0, y1: y1, x2: x0, y2: y0 })
    // Corners answer from any side.
    posts.push({ x: x0, y: y0, r: 6 }, { x: x1, y: y0, r: 6 })
  }
  if (p.fence) {
    // An arc of radius d around the robot (every part faces it), with openings;
    // behind each opening a piece of back wall at its own depth. Opening edges
    // answer from any side (sound bends round a sharp edge).
    const { d, openings } = p.fence
    const from = -(p.fence.half ?? 90)
    const to = p.fence.half ?? 90
    const holes = openings.map((o) => {
      const h = Math.asin(Math.min(1, o.w / 2 / d)) / D
      return { a0: o.a - h, a1: o.a + h, back: o.back ?? p.fence!.back ?? 0 }
    })
    const at = (r: number, a: number) => ({ x: r * Math.sin(a * D), y: r * Math.cos(a * D) })
    const arc = (r: number, a0: number, a1: number) => {
      const n = Math.max(1, Math.ceil((a1 - a0) / 2))
      for (let k = 0; k < n; k++) {
        const u = at(r, a0 + ((a1 - a0) * k) / n)
        const v = at(r, a0 + ((a1 - a0) * (k + 1)) / n)
        segs.push({ x1: u.x, y1: u.y, x2: v.x, y2: v.y })
      }
    }
    let a = from
    for (const h of [...holes].sort((x, y) => x.a0 - y.a0)) {
      if (h.a0 > a) arc(d, a, h.a0)
      a = Math.max(a, h.a1)
      for (const e of [h.a0, h.a1]) posts.push({ ...at(d, e), r: 6 })
      if (h.back) arc(h.back, h.a0 - 3, h.a1 + 3)
    }
    if (a < to) arc(d, a, to)
  }
  const wall = p.wall
  if (wall) {
    const d = num(cfg.dist, wall.d / 10) * 10
    const tilt = num(cfg.tilt, wall.tilt ?? 0) * D
    const w = (wall.w ?? 1200) / 2
    segs.push({ x1: -w * Math.cos(tilt), y1: d - w * Math.sin(tilt), x2: w * Math.cos(tilt), y2: d + w * Math.sin(tilt) })
  }
  if (p.target) {
    const kind = text(cfg.target, 'post')
    if (kind === 'post') posts.push({ x: 0, y: p.target.d, r: 15 })
    else segs.push({ x1: -400, y1: p.target.d, x2: 400, y2: p.target.d })
  }
  return { segs, posts }
}

/** First answering surface along the cone from (x, y) pointing at `dir`° (noise-free), or −1. */
export function echo(segs: Seg[], posts: Post[], x: number, y: number, dir: number, cone: number, spec: number): number {
  let best = Infinity
  for (let k = -cone; k <= cone + 1e-9; k += 0.5) {
    const a = (dir + k) * D
    const ux = Math.sin(a)
    const uy = Math.cos(a)
    for (const s of segs) {
      const ex = s.x2 - s.x1
      const ey = s.y2 - s.y1
      const den = ux * ey - uy * ex
      if (Math.abs(den) < 1e-12) continue
      const t = ((s.x1 - x) * ey - (s.y1 - y) * ex) / den
      const u = ((s.x1 - x) * uy - (s.y1 - y) * ux) / den
      if (t <= 0 || u < 0 || u > 1) continue
      const len = Math.hypot(ex, ey)
      // Incidence: angle between the ray and the surface normal.
      const inc = Math.acos(Math.min(1, Math.abs(ux * ey - uy * ex) / len)) / D
      if (inc <= spec && t < best) best = t
    }
    for (const c of posts) {
      const fx = x - c.x
      const fy = y - c.y
      const b = fx * ux + fy * uy
      const q = fx * fx + fy * fy - c.r * c.r
      const disc = b * b - q
      if (disc < 0) continue
      const t = -b - Math.sqrt(disc)
      if (t > 0 && t < best) best = t
    }
  }
  return best >= MIN_MM && best <= MAX_MM ? best : -1
}

class SonarRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: SonarParams
  private readonly rec = new Recorder()
  private readonly rng: () => number
  private readonly segs: Seg[]
  private readonly posts: Post[]
  private readonly cone: number
  private readonly spec: number
  private readonly period: number
  private readonly lag: number
  private readonly ratio: number
  private readonly start: number
  private readonly duration: number
  private readonly motor: Motor
  private py: PyRuntime | null = null
  private turret: number
  private turretPrev: number
  private autoState: { target: number; wait: number } | null = null
  private autoSpeed = 60
  private stepMode = false
  // Pings: the one in flight, the last finished value.
  /** The first ping leaves on the first tick (no ping is in flight before it). */
  private pingAt = -1
  private pingDir = 0
  private pingStill = true
  private value = -1
  private valueDir = 0
  private valueReady = true
  private valueStill = true
  private turretSpeed = 0
  private pings = 0
  private readonly glitchLeft: number[]
  readonly pairs: Pair[] = []
  // Robot.
  private x = 0
  private y = 0
  private head = 0
  private vl = 0
  private vr = 0
  private wl = 0
  private wr = 0
  private path = 0
  private crashed = false
  private passed = false
  private minClear = Infinity
  private readonly body: number
  private shown = ''
  private reads = 0

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as SonarParams
    const plan = buildPlan(this.p, cfg)
    this.segs = plan.segs
    this.posts = plan.posts
    this.rng = rng(seed)
    this.cone = this.p.cone ?? 8
    this.spec = this.p.spec ?? 12
    this.period = this.p.period ?? 0.04
    this.lag = this.p.lag ?? 0.03
    this.ratio = num(cfg.ratio, this.p.ratio ?? 1)
    this.start = this.p.start ?? (this.p.auto ? this.p.auto.from : 0)
    this.turret = this.p.aim !== undefined ? num(cfg.aim, this.p.aim) : this.start
    this.turretPrev = this.turret
    this.duration = this.p.duration ?? 4
    this.body = this.p.body ?? 160
    this.glitchLeft = (this.p.glitches ?? []).map((g) => g.n ?? 2)
    this.motor = new Motor()
    if (this.p.auto) {
      this.stepMode = text(cfg.mode, this.p.auto.step ? 'step' : 'sweep') === 'step'
      this.autoSpeed = num(cfg.speed, this.p.auto.speed ?? 60)
      this.autoState = { target: this.p.auto.from, wait: 0 }
    }
    if (this.p.turn) this.motor.moveTo(num(cfg.motorDeg, 180), 300, 'hold')
    this.rec.add('dist', 'mm', 0.04)
    this.rec.add('turret', 'deg', 0.04)
    if (this.p.drive) this.rec.add('y', 'mm', 0.05)
    if (this.p.program) {
      const m = this.motor
      const motorDev: MotorDevice = {
        kind: 'motor',
        run: (v) => m.run(v),
        stop: (mode) => m.stop(mode),
        moveTo: (target, v, stop) => m.moveTo(target, v, stop),
        runForTime: (ms, v, stop) => m.runFor(ms / 1000, v, stop),
        relative: () => m.relative(),
        absolute: () => m.absolute(),
        resetRelative: (v) => m.resetRelative(v),
        velocity: () => Math.round(m.speed),
      }
      const sensor: DistanceDevice = {
        kind: 'distance',
        mm: () => {
          this.reads++
          this.pairs.push({ a: round(this.turret, 2), a0: round(this.valueDir, 2), v: this.value, still: this.valueStill && this.turretSpeed < 5 })
          return this.value
        },
      }
      const drive: DriveBase = {
        move: (steer, v) => {
          const s = Math.max(-100, Math.min(100, steer))
          this.wl = s >= 0 ? v : v * (1 + (2 * s) / 100)
          this.wr = s <= 0 ? v : v * (1 - (2 * s) / 100)
        },
        tank: (l, r) => {
          this.wl = l
          this.wr = r
        },
        stop: () => {
          this.wl = 0
          this.wr = 0
        },
        degrees: () => this.path,
      }
      const bus: SpikeBus = {
        now: () => this.t * 1000,
        device: (port) => (port === 'A' ? motorDev : port === 'F' ? sensor : null),
        pair: (l, r) => (this.p.drive && ((l === 'B' && r === 'C') || (l === 'C' && r === 'B')) ? drive : null),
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
  }

  /** Beam direction in the world, degrees. */
  private beam(): number {
    return this.head + this.turret
  }

  private measure(dir: number): number {
    const v = echo(this.segs, this.posts, this.x, this.y, dir, this.cone, this.spec)
    if (v < 0) return -1
    const n = (this.rng() + this.rng() + this.rng() - 1.5) * 2 * ((this.p.noise ?? 2) + 0.005 * v)
    return Math.round(Math.max(MIN_MM, Math.min(MAX_MM, v + n)))
  }

  step(_inputs: LabInput[]) {
    if (this.py) this.py.tick(this.t * 1000)
    // Turret.
    if (this.autoState && this.p.auto) {
      const a = this.p.auto
      const st = this.autoState
      if (this.stepMode) {
        const stepDeg = a.step || 5
        if (Math.abs(this.turret - st.target) > 1e-6) {
          const d = Math.sign(st.target - this.turret) * Math.min(Math.abs(st.target - this.turret), this.autoSpeed * DT)
          this.turret += d
          st.wait = 0
        } else {
          st.wait += DT
          // Wait for one whole ping while standing still, then go on.
          if (st.wait >= this.period + this.lag + DT && st.target < a.to) st.target = Math.min(a.to, st.target + stepDeg)
        }
      } else if (this.turret < a.to) this.turret = Math.min(a.to, this.turret + this.autoSpeed * DT)
    } else if (this.p.program || this.p.turn) {
      this.motor.step(DT, 0.004)
      this.turret = this.start + this.motor.relative() * this.ratio
    }
    const turretSpeed = Math.abs(this.turret - this.turretPrev) / DT
    this.turretSpeed = turretSpeed
    this.turretPrev = this.turret
    // Robot.
    if (this.p.drive && !this.crashed) {
      const k = DT / 0.05
      this.vl += (this.wl - this.vl) * k
      this.vr += (this.wr - this.vr) * k
      const v = ((this.vl + this.vr) / 2) * WHEEL_MM_PER_DEG
      const w = ((this.vl - this.vr) * WHEEL_MM_PER_DEG) / TRACK / D
      this.head += w * DT
      this.x += v * Math.sin(this.head * D) * DT
      this.y += v * Math.cos(this.head * D) * DT
      this.path += Math.max(Math.abs(this.vl), Math.abs(this.vr)) * DT
      const clear = this.clearance()
      this.minClear = Math.min(this.minClear, clear)
      if (clear < 0) {
        this.crashed = true
        this.wl = this.wr = this.vl = this.vr = 0
        this.rec.event({ t: this.t, kind: 'crash', src: 'model' })
      }
      if (!this.passed && this.p.goalR !== undefined && Math.hypot(this.x, this.y) >= this.p.goalR) {
        this.passed = true
        this.rec.event({ t: this.t, kind: 'goal', src: 'model' })
      }
    }
    // Pings.
    this.t = round(this.t + DT, 6)
    if (this.t >= this.pingAt + this.lag - 1e-9 && !this.valueReady) {
      // The echo of the ping in flight is ready.
      let v = this.measure(this.pingDir)
      const gi = (this.p.glitches ?? []).findIndex((g, i) => this.pingStill && Math.abs(this.pingDir - this.head - g.a) <= 2 && this.glitchLeft[i] > 0)
      if (gi >= 0) {
        this.glitchLeft[gi]--
        v = this.p.glitches![gi].v
      }
      this.value = v
      this.valueDir = this.pingDir - this.head
      this.valueReady = true
      this.valueStill = this.pingStill
      this.pings++
      if (this.autoState) {
        const still = turretSpeed < 5 && this.pingStill
        // A step scan keeps only the readings taken standing still.
        if (!this.stepMode || still) this.pairs.push({ a: round(this.turret, 2), a0: round(this.valueDir, 2), v, still })
      }
    }
    if (this.t >= this.pingAt + this.period - 1e-9) {
      this.pingAt = this.t
      this.pingDir = this.beam()
      this.pingStill = turretSpeed < 5
      this.valueReady = false
    }
    this.rec.sample('dist', this.t, this.value)
    this.rec.sample('turret', this.t, this.turret)
    if (this.p.drive) this.rec.sample('y', this.t, this.y)
    const autoDone = this.autoState && this.p.auto && this.turret >= this.p.auto.to - 1e-6 && (!this.stepMode || this.autoState.wait >= this.period + this.lag + DT)
    if (this.t >= this.duration - 1e-9 || this.py?.error || (this.py?.finished && !this.p.drive && !this.p.turn) || autoDone || this.crashed) this.done = true
  }

  /** Free distance between the round robot body and the nearest obstacle, mm. */
  private clearance(): number {
    let d = Infinity
    for (const s of this.segs) d = Math.min(d, segDist(this.x, this.y, s))
    for (const c of this.posts) d = Math.min(d, Math.hypot(this.x - c.x, this.y - c.y) - c.r)
    return d - this.body / 2
  }

  frame() {
    return {
      t: this.t,
      x: round(this.x, 1),
      y: round(this.y, 1),
      head: round(this.head, 2),
      turret: round(this.turret, 2),
      cone: this.cone,
      value: this.value,
      body: this.body,
      crashed: this.crashed,
      pairs: this.pairs.map((q) => [q.a, q.v]),
      screen: this.shown,
      line: this.py?.line,
    }
  }

  finish() {
    const ideal = (dir: number) => echo(this.segs, this.posts, 0, 0, dir, this.cone, this.spec)
    const truth: Record<string, number | string> = {}
    const metrics: Record<string, number | string | boolean> = {}
    // Static lessons: what the beam straight ahead (aim) sees.
    const aim = this.p.aim ?? 0
    const d0 = ideal(aim)
    truth.distCm = d0 > 0 ? round(d0 / 10, 1) : -1
    truth.echoMs = d0 > 0 ? round(((2 * d0) / 1000 / SOUND) * 1000, 2) : 0
    truth.echo = d0 > 0 ? 'yes' : 'no'
    truth.near = d0 > 0 && d0 < 300 ? 'Y' : 'N'
    if (this.p.wall) {
      let maxTilt = 0
      for (let tilt = 0; tilt <= 85; tilt++) {
        const plan = buildPlan({ wall: { ...this.p.wall, tilt } }, { dist: this.p.wall.d / 10 })
        if (echo(plan.segs, plan.posts, 0, 0, 0, this.cone, this.spec) > 0) maxTilt = tilt
        else break
      }
      truth.maxTilt = maxTilt
    }
    // Detection span of a lone target ahead, from the plan (noise-free, 0.5° steps).
    const scan: { a: number; v: number }[] = []
    for (let a = -90; a <= 90; a += 0.5) scan.push({ a, v: ideal(a) })
    if (this.p.target) {
      const near = scan.filter((s) => s.v > 0 && Math.abs(s.v - this.p.target!.d) < 0.15 * this.p.target!.d)
      const span = near.length ? near[near.length - 1].a - near[0].a : 0
      truth.span = round(span, 0)
      truth.spanCm = round((2 * this.p.target.d * Math.tan((span / 2) * D)) / 10, 0)
    }
    // Boxes: true and apparent edges of the first box, its width.
    const box = this.p.boxes?.[0]
    if (box) {
      truth.edgeL = round(Math.atan2(box.x - box.w / 2, box.y) / D, 0)
      truth.edgeR = round(Math.atan2(box.x + box.w / 2, box.y) / D, 0)
      truth.boxCm = round(box.w / 10, 0)
      const hit = scan.filter((s) => s.v > 0 && s.v < box.y + box.h + 50)
      truth.apparentL = hit.length ? hit[0].a : 0
      truth.apparentR = hit.length ? hit[hit.length - 1].a : 0
    }
    // Openings: true width, apparent free angle, which one the body passes.
    const fence = this.p.fence
    if (fence) {
      const margin = 20
      const fits = fence.openings.filter((o) => o.w >= this.body + 2 * margin)
      const widest = [...fence.openings].sort((a, b) => b.w - a.w)[0]
      truth.passable = fits.length ? (fits.sort((a, b) => b.w - a.w)[0].label ?? String(fits[0].a)) : 'none'
      truth.widest = widest?.label ?? ''
      // Single farthest ray.
      const far = scan.reduce((b, s) => (s.v < 0 || s.v > (b.v < 0 ? Infinity : b.v) ? s : b), scan[0])
      truth.farthestA = far.a
      fence.openings.forEach((o, i) => {
        truth[`w${i + 1}`] = round(o.w / 10, 0)
      })
    }
    // From the measured pairs.
    const pairs = this.pairs
    const stillAngles = new Set(pairs.filter((q) => q.still).map((q) => Math.round(q.a)))
    metrics.pairs = stillAngles.size
    metrics.angleLag = pairs.length ? round(pairs.reduce((s, q) => s + Math.abs(q.a - q.a0), 0) / pairs.length, 1) : 0
    // The angle error is the same with or without noise: the turret's travel during the ping.
    truth.lagErr = metrics.angleLag as number
    const valid = pairs.filter((q) => q.v > 0)
    const nearest = valid.reduce<Pair | null>((b, q) => (!b || q.v < b.v ? q : b), null)
    metrics.nearestA = nearest ? Math.round(nearest.a) : 0
    // Noise-free nearest direction from the plan in 30° steps (what a 7-pair table shows).
    let nb = { a: 0, v: Infinity }
    const tb = this.p.table ?? { from: -90, to: 90, step: 30 }
    for (let a = tb.from; a <= tb.to + 1e-9; a += tb.step) {
      const v = ideal(a)
      if (v > 0 && v < nb.v) nb = { a, v }
    }
    truth.nearestA = nb.v < Infinity ? nb.a : 0
    truth.nearestCm = nb.v < Infinity ? round(nb.v / 10, 0) : -1
    // Free sector (left / middle / right) with the widest run of "no echo or far".
    const limit = fence ? fence.d * 1.3 : 900
    const free = (s: { v: number }) => s.v < 0 || s.v > limit
    const sectors: [string, number, number][] = [
      ['left', -90, -30],
      ['middle', -30, 30],
      ['right', 30, 90],
    ]
    let bestSector = ''
    let bestRun = -1
    for (const [name, a0, a1] of sectors) {
      let run = 0
      let top = 0
      for (const s of scan) {
        if (s.a < a0 || s.a > a1) continue
        run = free(s) ? run + 1 : 0
        top = Math.max(top, run)
      }
      if (top > bestRun) {
        bestRun = top
        bestSector = name
      }
    }
    truth.freeSector = bestSector
    truth.motorFor180 = round(180 / this.ratio, 0)
    const turretVals = this.rec.channels.get('turret')?.v.filter((v): v is number => typeof v === 'number') ?? []
    metrics.turretSweep = turretVals.length ? round(Math.max(...turretVals) - Math.min(...turretVals), 1) : 0
    metrics.dist = this.value
    metrics.distCm = this.value > 0 ? round(this.value / 10, 1) : -1
    metrics.echo = this.value > 0 ? 'yes' : 'no'
    metrics.shown = this.shown
    metrics.shownNum = this.shown.trim() !== '' && Number.isFinite(Number(this.shown)) ? Number(this.shown) : -9999
    metrics.passed = this.passed
    metrics.crashed = this.crashed
    metrics.minClear = Number.isFinite(this.minClear) ? round(this.minClear, 0) : 0
    metrics.pings = this.pings
    metrics.reads = this.reads
    metrics.stopY = round(this.y, 0)
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics,
      truth,
      log: this.py?.log ?? [],
      error: this.py?.error ?? null,
    }
  }
}

export const sonarScene: SceneDef = {
  kind: 'sonar',
  create: (ctx: SceneContext) => new SonarRunner(ctx.params, ctx.config, ctx.seed),
}
