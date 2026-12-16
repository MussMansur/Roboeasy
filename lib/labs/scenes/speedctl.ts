/**
 * A07 "Speed control": a DC motor with a flywheel and a changing load, an
 * encoder speed reading and a sketch (or a built-in PI controller) that
 * sets the PWM.
 *
 * Teaching model: the steady speed for PWM u and load torque TL is
 * n = N0 · (u/255 − (TF + TL)/TS) / (1 − TF/TS), never below 0 (dry friction
 * holds a slow shaft); the speed approaches it with a time constant `tau`
 * (flywheel). N0 = 200 rpm at PWM 255 with no load; TS = 0.12 N·m, TF = 0.018.
 * The load follows the schedule `load` [t, N·m]; during `jam` [t0, t1] the
 * shaft is held at 0. `readRpm()` returns the encoder speed: the mean true speed
 * over the last 50 ms plus noise (σ 0.7 rpm), as a whole number. The driver takes PWM
 * on pin 5 (ENA); analogWrite already keeps 0…255, but a `byte` variable
 * wraps at 256 before it gets there.
 *
 * Without a program the scene runs its own controller every  ms (20):
 * u = u0 + kp·e + ki·∫e, limited to 0…255, with the integral held where the command
 * stays inside 0…255 when `clampI` is on.
 */

import type { HardwareExt } from '../../electronics/interpreter'
import { ArduinoHost } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, num, rng, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

const TS = 0.12
const TF = 0.018
const N0 = 200
const NMAX = N0 / (1 - TF / TS)
const ENA = 5

export interface SpeedParams {
  load?: [number, number][]
  jam?: [number, number]
  tau?: number
  set?: number
  band?: number
  duration?: number
  /** The setpoint of the built-in controller and the metrics. */
  ctl?: { kp?: number; ki?: number; u0?: number; clampI?: boolean; period?: number }
}

export const steadyRpm = (u: number, tl: number) => Math.max(0, NMAX * (u / 255 - (TF + tl) / TS))
export const pwmFor = (rpm: number, tl: number) => 255 * (rpm / NMAX + (TF + tl) / TS)

class SpeedRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost | null = null
  private readonly p: SpeedParams
  private readonly loads: [number, number][]
  private readonly tau: number
  private readonly set: number
  private readonly band: number
  private readonly duration: number
  private readonly noise: () => number
  private readonly ctl: { kp: number; ki: number; u0: number; clampI: boolean; every: number } | null = null
  private integ = 0
  private u = 0
  private n = 0
  private meas = 0
  private past: number[] = []
  private hist: { t: number; n: number; u: number }[] = []
  private sat = 0
  private steps = 0

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as SpeedParams
    this.loads = this.p.load ?? [[0, 0.01]]
    this.tau = this.p.tau ?? 0.25
    this.set = this.p.set ?? 100
    this.band = this.p.band ?? 5
    this.duration = this.p.duration ?? 5
    this.noise = gauss(rng(seed * 7 + 3))
    const prog = text(cfg.program)
    const c = cfg as Record<string, unknown>
    if (prog) {
      const ext: HardwareExt = { objects: {}, functions: { readRpm: [0, 0, 'int'] }, call: () => this.meas }
      this.host = new ArduinoHost(prog, 'uno', { ext, constants: { ENA }, analogWrite: (pin, v) => { if (pin === ENA) this.u = v } }, seed)
    } else {
      const d = this.p.ctl ?? {}
      this.ctl = { kp: num(c.kp, d.kp ?? 0), ki: num(c.ki, d.ki ?? 0), u0: num(c.pwm ?? c.u0, d.u0 ?? 0), clampI: c.clampI === undefined ? (d.clampI ?? true) : !!c.clampI, every: Math.max(1, Math.round(num(c.period, d.period ?? 20) / 10)) }
    }
    this.rec.add('rpm', 'rpm', 0.01)
    this.rec.add('pwm', '', 0.01)
  }

  private loadAt(t: number): number {
    let v = 0
    for (const [ts, l] of this.loads) if (t >= ts - 1e-9) v = l
    return v
  }
  private jammed(t: number): boolean {
    const j = this.p.jam
    return !!j && t >= j[0] && t < j[1]
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    // the encoder reading: the mean speed over the last 50 ms plus noise
    this.meas = Math.round((this.past.length ? this.past.reduce((a, b) => a + b, 0) / this.past.length : 0) + 0.7 * this.noise())
    if (this.host) this.host.advance(next)
    else if (this.ctl && this.steps % this.ctl.every === 0) {
      const e = this.set - this.meas
      const c = this.ctl
      this.integ += e * c.every * 0.01
      if (c.clampI && c.ki > 0) {
        // keep the integral where the command stays inside 0…255
        const hi = (255 - c.u0 - c.kp * e) / c.ki
        const lo = (0 - c.u0 - c.kp * e) / c.ki
        this.integ = Math.max(Math.min(this.integ, Math.max(hi, 0)), Math.min(lo, 0))
      }
      this.u = Math.max(0, Math.min(255, this.ctl.u0 + this.ctl.kp * e + this.ctl.ki * this.integ))
    }
    this.steps++
    for (let k = 0; k < 10; k++) {
      const tt = this.t + k * 0.001
      if (this.jammed(tt)) {
        this.n = 0
        continue
      }
      const target = steadyRpm(this.u, this.loadAt(tt))
      this.n += (target - this.n) * (0.001 / this.tau)
    }
    this.t = next
    this.past.push(this.n)
    if (this.past.length > 5) this.past.shift()
    if (this.u >= 254.5 || this.u <= 0.5) this.sat++
    this.hist.push({ t: this.t, n: this.n, u: this.u })
    this.rec.sample('rpm', this.t, round(this.n, 1))
    this.rec.sample('pwm', this.t, round(this.u, 0))
    if (this.host?.error || this.t >= this.duration - 1e-9) this.done = true
  }

  /** The last disturbance: a load change or the end of a jam (or the start). */
  private tDist(): number {
    let td = 0
    for (const [ts] of this.loads) if (ts > 0 && ts < this.duration) td = Math.max(td, ts)
    if (this.p.jam) td = Math.max(td, this.p.jam[1])
    return td
  }

  frame() {
    const items: SkItem[] = []
    const X0 = 50
    const X1 = 470
    const Y0 = 210
    const Y1 = 20
    const top = Math.max(this.set * 2, 200)
    const xs = (t: number) => X0 + ((X1 - X0) * t) / this.duration
    const ys = (n: number) => Y0 - ((Y0 - Y1) * Math.max(0, Math.min(top, n))) / top
    items.push(sk.rect(X0, ys(this.set + this.band), X1 - X0, ys(this.set - this.band) - ys(this.set + this.band), { fill: 'ok', c: 'none', o: 0.18 }))
    items.push(sk.line(X0, ys(this.set), X1, ys(this.set), { c: 'ok', dash: true }), sk.text(X1 + 4, ys(this.set) + 4, { t: '@setLbl', post: ` ${this.set}` }, { size: 10, c: 'ok' }))
    items.push(sk.line(X0, Y0, X1, Y0, { c: 'muted' }), sk.line(X0, Y0, X0, Y1, { c: 'muted' }))
    for (const [ts] of this.loads) if (ts > 0) items.push(sk.line(xs(ts), Y0, xs(ts), Y1, { c: 'warn', dash: true }), sk.text(xs(ts) + 3, Y1 + 10, '@loadLbl', { size: 9, c: 'warn' }))
    if (this.p.jam) items.push(sk.rect(xs(this.p.jam[0]), Y1, xs(this.p.jam[1]) - xs(this.p.jam[0]), Y0 - Y1, { fill: 'bad', c: 'none', o: 0.12 }), sk.text(xs(this.p.jam[0]) + 3, Y0 - 6, '@jamLbl', { size: 9, c: 'bad' }))
    const step = Math.max(1, Math.floor(this.hist.length / 300))
    const pts: number[] = []
    const ups: number[] = []
    for (let i = 0; i < this.hist.length; i += step) {
      const h = this.hist[i]
      pts.push(xs(h.t), ys(h.n))
      ups.push(xs(h.t), Y0 + 30 - (h.u / 255) * 24)
    }
    if (pts.length > 2) items.push(sk.poly(pts, { c: 'accent', w: 2 }), sk.poly(ups, { c: 'b', w: 1.2 }))
    items.push(sk.text(X0 - 6, Y0 + 24, '@pwmLbl', { size: 9, anchor: 'end', c: 'b' }))
    items.push(sk.text(X0, Y1 - 6, { t: '@rpmLbl', post: ` 0…${top}` }, { size: 10, c: 'muted' }))
    items.push(sk.num(X1 - 4, Y1 + 4, this.n, 0, 'rpm', { size: 14, bold: true, anchor: 'end', c: 'accent' }))
    return { t: this.t, line: this.host?.line ?? 0, sk: { w: 520, h: 250, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    this.host?.flush()
    const end = this.t
    const tail = this.hist.filter((h) => h.t > end - 0.5 + 1e-9)
    const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
    const last = mean(tail.map((h) => h.n))
    const lo = this.set - this.band
    const hi = this.set + this.band
    const inBand = tail.length > 0 && tail.every((h) => h.n >= lo && h.n <= hi)
    const td = this.tDist()
    const before = td > 0 ? mean(this.hist.filter((h) => h.t > td - 0.5 && h.t <= td).map((h) => h.n)) : 0
    // settling: from the last disturbance until the speed stays in the band
    let settle = 99
    let lastOut = -1
    for (let i = 0; i < this.hist.length; i++) {
      const h = this.hist[i]
      if (h.t <= td) continue
      if (h.n < lo || h.n > hi) lastOut = i
    }
    if (lastOut < this.hist.length - 1) settle = round((lastOut >= 0 ? this.hist[lastOut + 1].t : td) - td, 2)
    // overshoot after the speed first reaches the setpoint following a disturbance
    let over = 0
    const segs = [0, ...this.loads.map(([ts]) => ts).filter((ts) => ts > 0), ...(this.p.jam ? [this.p.jam[1]] : [])].sort((a, b) => a - b)
    for (let s = 0; s < segs.length; s++) {
      const a = segs[s]
      const b = s + 1 < segs.length ? segs[s + 1] : end + 1
      const seg = this.hist.filter((h) => h.t > a && h.t <= b)
      const firstBelow = seg.length ? seg[0].n < this.set : true
      let reached = false
      for (const h of seg) {
        if (!reached && (firstBelow ? h.n >= this.set : h.n <= this.set)) reached = true
        if (reached && firstBelow) over = Math.max(over, h.n - this.set)
      }
    }
    let crossings = 0
    const last2 = this.hist.filter((h) => h.t > end - 2)
    let side = 0
    for (const h of last2) {
      const s = h.n > this.set + 2 ? 1 : h.n < this.set - 2 ? -1 : 0
      if (s && side && s !== side) crossings++
      if (s) side = s
    }
    const sd = Math.sqrt(mean(tail.map((h) => (h.n - last) ** 2)))
    const metrics = {
      last: round(last, 1),
      errLast: round(Math.abs(this.set - last), 1),
      inBand,
      before: round(before, 1),
      settle,
      overshoot: round(over, 1),
      overshootPct: round((100 * over) / this.set, 1),
      crossings,
      ripple: round(sd, 2),
      satPct: round((100 * this.sat) / Math.max(1, this.hist.length), 1),
      pwmLast: round(mean(tail.map((h) => h.u)), 0),
    }
    const tlEnd = this.loadAt(end)
    const truth = {
      set: this.set,
      band: this.band,
      tLoad: td,
      pwmSet: round(pwmFor(this.set, this.loads[0][1]), 0),
      pwmSetEnd: round(pwmFor(this.set, tlEnd), 0),
      last: round(last, 1),
      before: round(before, 1),
      settle,
    }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host?.log ?? [], error: this.host?.error ?? null }
  }
}

export const speedctlScene: SceneDef = { kind: 'speedctl', sketch: true, create: (ctx: SceneContext) => new SpeedRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
