/**
 * W3 "Tilt, balance and stability": a tray on a base (WeDo tilt sensor on
 * the tray), a load that can sit anywhere on it, an optional counterweight
 * that the WeDo motor slides along the tray, hand tilts of the whole stand
 * and pushes.
 *
 * Tray physics (one axis, roll; θ > 0 = right side down):
 * - centre of mass x_cm = Σ m·x / Σ m (tray 200 g at 0, load, counterweight);
 * - resting level, the tray stays put while |x_cm| ≤ b (half the base width);
 * - tilted, it turns about the base edge it rests on: the horizontal arm of
 *   the CM from that edge is d = (x_cm − s·b)·cos θ + h·sin θ, and
 *   θ'' = g·d / R² (R² = b² + h² + 60² mm²) with light damping;
 * - crossing level it lands on the other edge and loses 60 % of its speed;
 * - at the stop (±12°) it lies on the frame: a fall.
 * A push adds angular speed. All in mm, s, degrees for the screen.
 *
 * The tilt sensor reads the tray plus the hand tilt, turned by how it is
 * mounted, as the WeDo states: flat within ±10°, otherwise the stronger axis
 * (left / right / up / down); very fast motion reads "shake".
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, round, text } from '../core'
import { WedoProgram } from '../wedo-exec'
import type { TiltState } from '@/lib/wedo/types'

const G = 9810
const D = Math.PI / 180
export const TRAY_G = 200
export const STOP_DEG = 12
export const FLAT_DEG = 10
const SHAKE_DPS = 400

export interface HandSeg {
  d: number
  /** Hand tilt of the whole stand at the end of the segment, deg. */
  roll?: number
  pitch?: number
}

export interface BalanceParams {
  /** Half the base width, mm (config base = full width). */
  base?: number
  /** Height of the centre of mass above the base edge, mm. */
  h?: number
  load?: { m: number; x: number }
  cw?: { m: number; x: number; speed?: number; range?: number }
  script?: HandSeg[]
  /** Pushes: time, angular speed added, deg/s (sign = side). */
  pushes?: { t: number; w: number }[]
  mount?: number
  program?: boolean
  duration?: number
}

export interface TrayState {
  th: number
  w: number
  falls: number
  fallen: boolean
}

/** One 10 ms step of the tray (θ, ω in rad). Returns true when it just reached the stop. */
export function stepTray(s: TrayState, xcm: number, b: number, h: number): boolean {
  const stop = STOP_DEG * D
  if (s.th === 0 && Math.abs(s.w) < 1e-9) {
    if (Math.abs(xcm) <= b) return false
    s.w = 1e-6 * Math.sign(xcm)
  }
  const side = s.th !== 0 ? Math.sign(s.th) : Math.sign(s.w)
  const d = (xcm - side * b) * Math.cos(s.th) + h * Math.sin(s.th)
  const R2 = b * b + h * h + 3600
  const acc = (G * d) / R2 - 1.5 * s.w
  s.w += acc * DT
  const next = s.th + s.w * DT
  let hit = false
  if (Math.abs(next) >= stop) {
    s.th = Math.sign(next) * stop
    if (!s.fallen) {
      s.falls++
      s.fallen = true
      hit = true
    }
    s.w = 0
    // It leaves the stop only if gravity pulls it back.
    const back = (xcm - Math.sign(next) * b) * Math.cos(stop) + h * Math.sin(stop)
    if (Math.sign(back) !== Math.sign(next)) s.w = -Math.sign(next) * 1e-6
    return hit
  }
  if (Math.abs(next) < stop * 0.5) s.fallen = false
  if (s.th !== 0 && Math.sign(next) !== Math.sign(s.th)) {
    // Landing on the other edge.
    s.th = 0
    s.w *= 0.4
    if (Math.abs(s.w) < 0.05 && Math.abs(xcm) <= b) s.w = 0
    return false
  }
  s.th = next
  if (Math.abs(s.th) < 0.2 * D && Math.abs(s.w) < 0.05 && Math.abs(xcm) <= b) {
    s.th = 0
    s.w = 0
  }
  return false
}

/** WeDo tilt state from the reported pitch / roll (deg) and the tray's speed. */
export function tiltState(pitch: number, roll: number, mount: number, wDps: number): TiltState {
  if (Math.abs(wDps) > SHAKE_DPS) return 'shake'
  const m = mount * D
  const r = roll * Math.cos(m) + pitch * Math.sin(m)
  const p = pitch * Math.cos(m) - roll * Math.sin(m)
  if (Math.max(Math.abs(r), Math.abs(p)) < FLAT_DEG) return 'flat'
  if (Math.abs(r) >= Math.abs(p)) return r > 0 ? 'right' : 'left'
  return p > 0 ? 'up' : 'down'
}

const HAND: Record<string, { roll: number; pitch: number }> = {
  none: { roll: 0, pitch: 0 },
  left: { roll: -20, pitch: 0 },
  right: { roll: 20, pitch: 0 },
  up: { roll: 0, pitch: 20 },
  down: { roll: 0, pitch: -20 },
}

/** Counts the falls of a tray with these settings under the pushes, without a program (for comparisons). */
export function fallsFor(b: number, h: number, masses: { m: number; x: number }[], pushes: { t: number; w: number }[], duration: number): number {
  const s: TrayState = { th: 0, w: 0, falls: 0, fallen: false }
  const total = masses.reduce((a, q) => a + q.m, 0)
  const xcm = masses.reduce((a, q) => a + q.m * q.x, 0) / total
  let t = 0
  const left = [...pushes]
  while (t < duration - 1e-9) {
    while (left.length && left[0].t <= t + 1e-9) s.w += left.shift()!.w * D
    stepTray(s, xcm, b, h)
    t = round(t + DT, 6)
  }
  return s.falls
}

class BalanceRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: BalanceParams
  private readonly rec = new Recorder()
  private readonly b: number
  private readonly h: number
  private readonly load: { m: number; x: number } | null
  private readonly cw: { m: number; x: number; speed: number; range: number } | null
  private readonly mount: number
  private readonly duration: number
  private readonly script: HandSeg[]
  private readonly pushes: { t: number; w: number }[]
  private readonly prog: WedoProgram | null
  private readonly tray: TrayState = { th: 0, w: 0, falls: 0, fallen: false }
  private hand = { roll: 0, pitch: 0 }
  private segStart = 0
  private segFrom = { roll: 0, pitch: 0 }
  private seg = 0
  private motorDir = 0
  private state: TiltState = 'flat'
  private readonly seq: TiltState[] = ['flat']
  private entries: Record<string, number> = {}
  private lights = new Set<string>()
  private light = 'off'
  private beeps = 0
  private screen = ''
  private flatTime = 0
  private readonly handCfg: string

  constructor(params: Params, cfg: Config, _seed: number) {
    this.p = params as unknown as BalanceParams
    this.b = cfg.base !== undefined ? num(cfg.base, 40) / 2 : (this.p.base ?? 20)
    this.h = this.p.h ?? 30
    this.load = this.p.load ? { m: num(cfg.m, this.p.load.m), x: num(cfg.pos, this.p.load.x) } : null
    this.cw = this.p.cw ? { m: this.p.cw.m, x: this.p.cw.x, speed: this.p.cw.speed ?? 40, range: this.p.cw.range ?? 120 } : null
    this.mount = num(cfg.mount, this.p.mount ?? 0)
    this.duration = this.p.duration ?? 5
    this.handCfg = text(cfg.hand, '')
    this.script = this.handCfg ? [{ d: 0.5 }, { d: 0.6, ...HAND[this.handCfg] }, { d: 2, ...HAND[this.handCfg] }] : (this.p.script ?? [])
    const k = num(cfg.push, 1)
    this.pushes = (this.p.pushes ?? []).map((q) => ({ t: q.t, w: q.w * k })).sort((a, b) => a.t - b.t)
    this.prog = this.p.program
      ? new WedoProgram(text(cfg.program, '[]'), {
          motor: this.cw
            ? {
                set: (on, _power, dir) => {
                  this.motorDir = on ? (dir === 'that' ? -1 : 1) : 0
                },
              }
            : undefined,
          tilt: () => this.state,
          light: (c) => {
            this.light = c
            if (c !== 'off') this.lights.add(c)
          },
          sound: () => void this.beeps++,
          display: (v) => void (this.screen = v),
        })
      : null
    this.rec.add('tray', 'deg', 0.02)
    this.rec.add('hand', 'deg', 0.05)
    if (this.cw) this.rec.add('cw', 'mm', 0.05)
  }

  private masses(): { m: number; x: number }[] {
    const list = [{ m: TRAY_G, x: 0 }]
    if (this.load) list.push(this.load)
    if (this.cw) list.push({ m: this.cw.m, x: this.cw.x })
    return list
  }

  private xcm(): number {
    const ms = this.masses()
    return ms.reduce((a, q) => a + q.m * q.x, 0) / ms.reduce((a, q) => a + q.m, 0)
  }

  /** Smooth hand tilt along the script. */
  private handAt(): void {
    while (this.seg < this.script.length && this.t >= this.segStart + this.script[this.seg].d - 1e-9) {
      const s = this.script[this.seg]
      this.segFrom = { roll: s.roll ?? this.segFrom.roll, pitch: s.pitch ?? this.segFrom.pitch }
      this.segStart += s.d
      this.seg++
    }
    const s = this.script[this.seg]
    if (!s) {
      this.hand = { ...this.segFrom }
      return
    }
    const u = Math.min(1, (this.t - this.segStart) / s.d)
    const e = u * u * (3 - 2 * u)
    const to = { roll: s.roll ?? this.segFrom.roll, pitch: s.pitch ?? this.segFrom.pitch }
    this.hand = { roll: this.segFrom.roll + (to.roll - this.segFrom.roll) * e, pitch: this.segFrom.pitch + (to.pitch - this.segFrom.pitch) * e }
  }

  step(_inputs: LabInput[]) {
    this.prog?.tick()
    this.handAt()
    while (this.pushes.length && this.pushes[0].t <= this.t + 1e-9) {
      const q = this.pushes.shift()!
      this.tray.w += q.w * D
      this.rec.event({ t: this.t, kind: 'push', src: 'scenario', value: Math.round(q.w) })
    }
    if (this.cw && this.motorDir) this.cw.x = Math.max(-this.cw.range, Math.min(this.cw.range, this.cw.x + this.motorDir * this.cw.speed * DT))
    if (stepTray(this.tray, this.xcm(), this.b, this.h)) this.rec.event({ t: this.t, kind: 'fall', src: 'model' })
    this.t = round(this.t + DT, 6)
    const st = tiltState(this.hand.pitch, this.hand.roll + this.tray.th / D, this.mount, this.tray.w / D)
    if (st !== this.state) {
      this.state = st
      this.seq.push(st)
      this.entries[st] = (this.entries[st] ?? 0) + 1
      this.rec.event({ t: this.t, kind: 'tilt', src: 'sensor', text: st })
    }
    if (st === 'flat') this.flatTime += DT
    this.rec.sample('tray', this.t, this.tray.th / D)
    this.rec.sample('hand', this.t, this.hand.roll)
    if (this.cw) this.rec.sample('cw', this.t, this.cw.x)
    if (this.t >= this.duration - 1e-9 || this.prog?.error) this.done = true
  }

  frame() {
    return {
      t: this.t,
      tray: round(this.tray.th / D, 2),
      hand: { roll: round(this.hand.roll, 1), pitch: round(this.hand.pitch, 1) },
      b: this.b,
      load: this.load,
      cw: this.cw ? { m: this.cw.m, x: round(this.cw.x, 1) } : null,
      mount: this.mount,
      state: this.state,
      light: this.light,
      screen: this.screen,
      block: this.prog?.block ?? null,
    }
  }

  finish() {
    // Steady hand tilts in the script: held at least 1 s beyond the flat zone.
    let steady = 0
    let left = 0
    for (const s of this.script) {
      const big = Math.max(Math.abs(s.roll ?? 0), Math.abs(s.pitch ?? 0)) >= FLAT_DEG + 2
      if (big && s.d >= 1) steady++
    }
    const lastHand = this.script.length ? this.script[this.script.length - 1] : { roll: 0, pitch: 0 }
    const handState = tiltState(lastHand.pitch ?? 0, lastHand.roll ?? 0, 0, 0)
    for (let i = 1; i < this.seq.length; i++) if (this.seq[i] === 'left') left++
    const loadM = this.load?.m ?? 0
    const others = this.masses().filter((q) => q !== this.load)
    const mOthers = others.reduce((a, q) => a + q.m, 0)
    const xOthers = others.reduce((a, q) => a + q.m * q.x, 0)
    // Load position at which x_cm reaches the base edge (right side).
    const tipPos = loadM ? round((this.b * (mOthers + loadM) - xOthers) / loadM, 0) : 0
    const narrow = fallsFor(20, this.h, this.masses(), this.p.pushes ?? [], this.duration)
    const wide = fallsFor(40, this.h, this.masses(), this.p.pushes ?? [], this.duration)
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        stateEnd: this.state,
        seq: this.seq.join(' '),
        countLeft: left,
        lights: this.lights.size,
        lightEnd: this.light,
        beeps: this.beeps,
        falls: this.tray.falls,
        levelPct: round((100 * this.flatTime) / Math.max(this.t, DT), 0),
        angleEnd: round(this.tray.th / D, 1),
        xcm: round(this.xcm(), 1),
        cwEnd: this.cw ? round(this.cw.x, 0) : 0,
        screen: this.screen,
      },
      truth: {
        neutral: 'flat',
        handState,
        stateEnd: this.state,
        countLeft: left,
        steady,
        tipPos,
        better: narrow > wide ? 'wide' : narrow < wide ? 'narrow' : 'same',
        falls: this.tray.falls,
      },
      log: [],
      error: this.prog?.error ?? null,
    }
  }
}

export const balanceScene: SceneDef = {
  kind: 'balance',
  create: (ctx: SceneContext) => new BalanceRunner(ctx.params, ctx.config, ctx.seed),
}
