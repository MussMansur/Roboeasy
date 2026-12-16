/**
 * A06 "Motor and gearbox": a DC motor with a gear train winds a rope on a
 * drum and lifts a load.
 *
 * Motor (teaching values): torque line T = Ts·u − Ts·ω/ω0, Ts = 0.12 N·m,
 * dry friction Tf = 0.018 N·m (a dead zone below PWM ≈ 38), no-load speed at
 * PWM 255 = 120 rpm. The armature responds with a time constant of 80 ms.
 * Gear stages multiply the ratio G = z2 / z1 each and the efficiency η each;
 * the drum (radius r) turns at motor / G. The load m·g pulls the rope down:
 * reflected to the motor it is m·g·r / (G·η) when lifting. A load the motor
 * cannot hold slides down. The rope stops at the floor (0) and at the top
 * stop (`top`); a limit switch on pin 4 reads HIGH at or above the mark.
 *
 * Two ways to command it: a sketch (L298-style driver: PWM on pin 5, IN1 on
 * pin 7, IN2 on pin 8; IN1 HIGH + IN2 LOW lifts, the reverse lowers, equal
 * levels stop the drive; with ENA on they also brake the motor: +0.05 N·m of
 * holding friction in this teaching model) or, without a program, the lesson controls pwm and
 * dir. A `brake` control loads the bare motor shaft (motor bench).
 */

import { ArduinoHost } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export const TS = 0.12
export const TF = 0.018
export const N0 = 120
const W0 = ((N0 / 60) * 2 * Math.PI) / (1 - TF / TS)
const G_ACC = 9.81

export interface WinchParams {
  set?: Record<string, number>
  duration?: number
  mark?: number
  top?: number
  bench?: boolean
}

const ENA = 5
const IN1 = 7
const IN2 = 8
const LIMIT = 4

class WinchRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost | null = null
  private readonly p: WinchParams
  private readonly v: Record<string, number>
  private readonly duration: number
  private readonly mark: number
  private readonly top: number
  private pwm = 0
  private in1 = 0
  private in2 = 0
  private w = 0
  private y = 0
  private maxY = 0
  private tReach = -1
  private overtravel = false
  private hist: { t: number; w: number; y: number }[] = []

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as WinchParams
    const c = cfg as Record<string, unknown>
    const pick = (k: string, d: number) => num(c[k] ?? this.p.set?.[k], d)
    this.v = { z1: pick('z1', 12), z2: pick('z2', 36), stages: pick('stages', 1), eta: pick('eta', 0.9), r: pick('r', 10), mass: pick('mass', 0), brake: pick('brake', 0) }
    this.duration = this.p.duration ?? 6
    this.mark = this.p.mark ?? 200
    this.top = this.p.top ?? 260
    const prog = text(cfg.program)
    if (prog) {
      this.host = new ArduinoHost(
        prog,
        'uno',
        {
          constants: { ENA, IN1, IN2, LIMIT },
          analogWrite: (pin, val) => {
            if (pin === ENA) this.pwm = val
          },
          digitalWrite: (pin, val) => {
            if (pin === ENA) this.pwm = val ? 255 : 0
            if (pin === IN1) this.in1 = val ? 1 : 0
            if (pin === IN2) this.in2 = val ? 1 : 0
          },
          digitalRead: (pin) => (pin === LIMIT ? (this.y >= this.mark - 1e-6 ? 1 : 0) : 0),
        },
        seed,
      )
    } else {
      this.pwm = Math.max(0, Math.min(255, pick('pwm', 255)))
      const dir = pick('dir', 1)
      this.in1 = dir > 0 ? 1 : 0
      this.in2 = dir < 0 ? 1 : 0
    }
    this.rec.add('height', 'mm', 0.01)
    this.rec.add('rpm', 'rpm', 0.01)
  }

  get G(): number {
    return Math.pow(this.v.z2 / this.v.z1, this.v.stages)
  }
  get eta(): number {
    return Math.pow(this.v.eta, this.v.stages)
  }
  private u(): number {
    const d = this.in1 && !this.in2 ? 1 : this.in2 && !this.in1 ? -1 : 0
    return (d * this.pwm) / 255
  }
  /** Load torque at the motor shaft, positive pulls the rope down (ω < 0). */
  private load(lifting: boolean): number {
    if (this.p.bench) return 0
    const tl = (this.v.mass * G_ACC * this.v.r) / 1000 / this.G
    return lifting ? tl / this.eta : tl * this.eta
  }

  private wss(): number {
    const drive = TS * this.u()
    const brake = this.v.brake
    const onFloor = this.y <= 1e-9
    let tl = this.load(drive >= 0)
    if (onFloor && drive <= tl) tl = Math.max(0, drive) // the load rests on the floor
    const net = drive - tl
    // IN1 = IN2 with ENA on: the driver shorts the motor (teaching model: +0.05 N·m of holding friction).
    const braking = this.in1 === this.in2 && this.pwm > 0 && !this.p.bench
    const hold = TF + brake + (braking ? 0.05 : 0)
    if (Math.abs(net) <= hold) return 0
    return (W0 * (net - Math.sign(net) * hold)) / TS
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    if (this.host) this.host.advance(next)
    for (let k = 0; k < 10; k++) {
      const dt = 0.001
      const target = this.wss()
      this.w += (target - this.w) * (dt / 0.08)
      const dy = ((this.w / this.G) * this.v.r) * dt
      this.y += dy
      if (this.y < 0) {
        this.y = 0
        if (this.w < 0) this.w = 0
      }
      if (this.y > this.top) {
        this.y = this.top
        this.overtravel = true
        if (this.w > 0) this.w = 0
      }
      this.maxY = Math.max(this.maxY, this.y)
      if (this.tReach < 0 && this.y >= this.mark) this.tReach = this.t + (k + 1) * dt
    }
    this.t = next
    this.hist.push({ t: this.t, w: this.w, y: this.y })
    this.rec.sample('height', this.t, round(this.y, 1))
    this.rec.sample('rpm', this.t, round((this.w * 60) / (2 * Math.PI), 1))
    if (this.host?.error || this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const X = 90
    const Y0 = 220
    const S = 0.7
    // motor, gears, drum
    items.push(sk.rect(20, 20, 50, 34, { fill: 'panel', c: 'ink', r: 4 }), sk.text(45, 42, 'M', { anchor: 'middle', bold: true }))
    const r1 = Math.min(26, this.v.z1)
    const r2 = Math.min(44, this.v.z2 * 0.8)
    items.push(sk.circle(95, 37, r1 * 0.6, { c: 'a', sw: 2 }), sk.circle(95 + r1 * 0.6 + r2 * 0.6, 37, r2 * 0.6, { c: 'b', sw: 2 }))
    items.push(sk.text(95, 37 + r1 * 0.6 + 14, `${this.v.z1}`, { anchor: 'middle', size: 10, mono: true }), sk.text(95 + r1 * 0.6 + r2 * 0.6, 37 + r2 * 0.6 + 14, `${this.v.z2}${this.v.stages > 1 ? ` ×${this.v.stages}` : ''}`, { anchor: 'middle', size: 10, mono: true }))
    const dx = 95 + r1 * 0.6 + r2 * 0.6
    items.push(sk.circle(dx + 60, 37, Math.max(4, this.v.r * 0.8), { c: 'ink', sw: 3 }))
    // shaft (rope) and load
    const ropeX = dx + 60 + Math.max(4, this.v.r * 0.8)
    const yy = Y0 - this.y * S
    items.push(sk.line(ropeX, 37, ropeX, yy - 14, { c: 'muted', w: 1.5 }))
    if (!this.p.bench) items.push(sk.rect(ropeX - 16, yy - 14, 32, 28, { fill: 'warn', c: 'ink' }), sk.num(ropeX, yy + 4, this.v.mass * 1000, 0, 'g', { anchor: 'middle', size: 9 }))
    items.push(sk.line(ropeX - 50, Y0 + 14, ropeX + 50, Y0 + 14, { c: 'ink', w: 2 }))
    items.push(sk.line(ropeX - 40, Y0 - this.mark * S, ropeX + 40, Y0 - this.mark * S, { c: 'ok', dash: true }), sk.text(ropeX + 44, Y0 - this.mark * S + 4, '@mark', { size: 10, c: 'ok' }))
    items.push(sk.line(ropeX - 40, Y0 - this.top * S - 14, ropeX + 40, Y0 - this.top * S - 14, { c: 'bad', w: 3 }))
    void X
    const rpm = (this.w * 60) / (2 * Math.PI)
    items.push(sk.text(400, 40, '@motor', { size: 11 }), sk.num(400, 62, rpm, 0, 'rpm', { size: 16, bold: true }))
    items.push(sk.text(400, 92, '@output', { size: 11 }), sk.num(400, 114, rpm / this.G, 1, 'rpm', { size: 16, bold: true }))
    items.push(sk.text(400, 144, '@height', { size: 11 }), sk.num(400, 166, this.y, 0, 'mm', { size: 16, bold: true, c: 'accent' }))
    items.push(sk.text(400, 196, { t: '@pwmLbl', post: ` ${Math.round(this.u() * 255)}` }, { size: 11, mono: true }))
    return { t: this.t, line: this.host?.line ?? 0, sk: { w: 560, h: 250, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    this.host?.flush()
    const tail = this.hist.filter((h) => h.t > this.duration - 0.5)
    const wAvg = tail.length ? tail.reduce((s, h) => s + h.w, 0) / tail.length : 0
    const motorRpm = (wAvg * 60) / (2 * Math.PI)
    const vMm = tail.length > 1 ? ((tail[tail.length - 1].y - tail[0].y) / (tail[tail.length - 1].t - tail[0].t)) : 0
    const forceAvail = ((TS - TF) * this.G * this.eta) / (this.v.r / 1000)
    const moved = this.maxY
    const metrics = {
      motorRpm: round(motorRpm, 1),
      outRpm: round(motorRpm / this.G, 1),
      v: round(vMm, 1),
      height: round(this.y, 1),
      maxHeight: round(this.maxY, 1),
      reached: this.tReach >= 0,
      tReach: this.tReach >= 0 ? round(this.tReach, 2) : 99,
      stalled: moved < 1,
      overtravel: this.overtravel,
      stopErr: round(Math.abs(this.y - this.mark), 1),
      ratio: round(this.G, 3),
      forceAvail: round(forceAvail, 2),
      loadForce: round(this.v.mass * G_ACC, 2),
      torqueOut: round((TS - TF) * this.G * this.eta, 4),
    }
    const g = this.G
    const truth = {
      ratio: round(g, 3),
      outIdeal: round(N0 / g, 2),
      vIdeal: round(((N0 / g) * 2 * Math.PI * this.v.r) / 60, 2),
      forceMax: round(forceAvail, 2),
      massMax: round(forceAvail / G_ACC, 3),
      deadPwm: Math.ceil((255 * TF) / TS),
      stallBench: round(TS - TF, 3),
      mark: this.mark,
    }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host?.log ?? [], error: this.host?.error ?? null }
  }
}

export const winchScene: SceneDef = { kind: 'winch', sketch: true, create: (ctx: SceneContext) => new WinchRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
