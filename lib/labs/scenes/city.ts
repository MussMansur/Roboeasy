/**
 * W5 "City engineers": one WeDo motor drives either a shake table or a dam
 * flap.
 *
 * shake — the motor turns an eccentric (radius `ecc` cm) through a gear
 * (`ratio` table cycles per motor turn): the table moves x = e·sin φ. On it
 * stands a building, modelled as a rigid block that may rock on its corners
 * (Housner's rocking block): it starts to rock when the table acceleration
 * exceeds g·b/h, rocks with θ'' = −p²·(sin(α·s − θ) + (a/g)·cos(α·s − θ))·s
 * (s = side it rocks on, α = atan(b/h), p² = 3g / 4R, R = half diagonal),
 * loses energy at each landing (restitution 1 − 1.5·sin²α) and falls once θ
 * passes α + 0.15 rad. A frame without braces sways and passes 1.5× the
 * table acceleration to its mass. Each test gets a small seeded base
 * imperfection (±5 % of α). A fallen building is rebuilt after the table
 * stood still for 1 s. Mass does not matter: it cancels out.
 *
 * flood — water level L (cm) behind a dam: dL/dt = rain(t) − k·(flap/90°)·√L
 * − 0.01·L. A float on a lever tips the WeDo tilt sensor "up" while the
 * water at the float (L plus waves) is above `floatAt`, "flat" otherwise.
 * The motor opens the flap through a worm (45 °/s at power 10, "this way"
 * opens, a clutch slips at 0° and 90°). The city floods when L reaches
 * `floodAt`. A twin level with the flap shut gives the "no dam" peak.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, num, rng, round, text } from '../core'
import { WedoProgram } from '../wedo-exec'
import type { TiltState, WedoColor } from '@/lib/wedo/types'
import { MAX_TPS, TAU_DOWN, TAU_UP } from './mech'

const G = 9.81
const UNBRACED_GAIN = 1.5
const REBUILD_S = 1
const FLAP_RATE = 45

export interface CityParams {
  drive: 'shake' | 'flood'
  /** Building: height and base width, cm; braces. */
  building?: { h: number; b: number; braced?: boolean }
  ecc?: number
  ratio?: number
  /** A fixed run without a program: power and seconds. */
  run?: { power: number; s: number }
  program?: boolean
  /** Rain: [from s, cm/s] steps. */
  rain?: [number, number][]
  level0?: number
  floatAt?: number
  floodAt?: number
  waves?: number
  outflow?: number
  duration?: number
}

class CityRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: CityParams
  private readonly rec = new Recorder()
  private readonly prog: WedoProgram | null
  private readonly duration: number
  private readonly noise: () => number
  private speed = 0
  private target = 0
  private dir = 1
  private power = 8
  private turns = 0
  private runUntil = -1
  // shake
  private readonly h: number
  private readonly b: number
  private readonly braced: boolean
  private readonly ecc: number
  private readonly ratio: number
  private vTable = 0
  private aTable = 0
  private peakA = 0
  private theta = 0
  private omega = 0
  private alpha = 0
  private fallen = false
  private still = 0
  private falls = 0
  private tests = 0
  private testOn = false
  private onTime = 0
  private lastTestS = 0
  private testStart = 0
  private maxTilt = 0
  private fellAt = -1
  // flood
  private level: number
  private ghost: number
  private flap = 0
  private peak = 0
  private ghostPeak = 0
  private flooded = false
  private alarmT = -1
  private falseAlarm = false
  private everHigh = false
  private riseT = -1
  private flapMoves = 0
  private flapWas = 0
  private closedHigh = false
  private closeLevels: number[] = []
  private openedT = -1
  private wasOpen = false
  private light: WedoColor = 'off'
  private beeps = 0
  private screen = ''

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as CityParams
    this.duration = this.p.duration ?? 6
    this.noise = gauss(rng(seed))
    const bld = this.p.building ?? { h: 20, b: 8 }
    this.h = num(cfg.h, bld.h)
    this.b = num(cfg.b, bld.b)
    this.braced = cfg.braces !== undefined ? text(cfg.braces) === 'cross' : !!bld.braced
    this.ecc = this.p.ecc ?? 1
    this.ratio = this.p.ratio ?? 3
    this.newTest()
    this.level = this.p.level0 ?? 2
    this.ghost = this.level
    const run = this.p.run ? { power: num(cfg.power, this.p.run.power), s: num(cfg.seconds, this.p.run.s) } : null
    if (run) {
      this.power = run.power
      this.target = MAX_TPS * (Math.max(1, Math.min(10, run.power)) / 10)
      this.runUntil = run.s
    }
    this.prog = this.p.program
      ? new WedoProgram(text(cfg.program, '[]'), {
          motor: {
            set: (on, power, dir) => {
              this.power = power
              this.dir = dir === 'that' ? -1 : 1
              this.target = on ? this.dir * MAX_TPS * (Math.max(1, Math.min(10, power)) / 10) : 0
            },
          },
          tilt: () => this.tiltState(),
          light: (c) => {
            this.light = c
            if (c === 'red' || c === 'orange') this.alarm()
          },
          sound: () => {
            this.beeps++
            this.alarm()
          },
          display: (v) => void (this.screen = v),
        })
      : null
    if (this.p.drive === 'shake') {
      this.rec.add('table', 'cm', 0.02)
      this.rec.add('tilt', 'deg', 0.02)
    } else {
      this.rec.add('level', 'cm', 0.05)
      this.rec.add('flap', 'deg', 0.05)
    }
  }

  private newTest() {
    const a = Math.atan(this.b / this.h)
    this.alpha = a * (1 + 0.05 * Math.max(-1, Math.min(1, this.noise())))
    this.theta = 0
    this.omega = 0
    this.fallen = false
  }

  private waterAtFloat() {
    return this.level + (this.p.waves ?? 0) * Math.sin(2 * Math.PI * 0.4 * this.t)
  }

  private tiltState(): TiltState {
    if (this.p.drive === 'flood') return this.waterAtFloat() >= (this.p.floatAt ?? 6) ? 'up' : 'flat'
    if (this.fallen) return 'right'
    return Math.abs(this.theta) > 0.05 ? 'shake' : 'flat'
  }

  private alarm() {
    if (this.alarmT >= 0) return
    this.alarmT = this.t
    this.falseAlarm = !this.everHigh
    this.rec.event({ t: this.t, kind: 'alarm', src: 'program' })
  }

  private rain(t: number) {
    let r = 0
    for (const [from, v] of this.p.rain ?? []) if (t >= from) r = v
    return r
  }

  private shakeStep(dt: number) {
    const w = 2 * Math.PI * this.speed * this.ratio
    const phi = 2 * Math.PI * this.turns * this.ratio
    const v = (this.ecc / 100) * w * Math.cos(phi)
    this.aTable = (v - this.vTable) / dt
    this.vTable = v
    const a = this.aTable * (this.braced ? 1 : UNBRACED_GAIN)
    this.peakA = Math.max(this.peakA, Math.abs(this.aTable))
    if (this.fallen) return
    const R = 0.5 * Math.hypot(this.b / 100, this.h / 100)
    const p2 = (3 * G) / (4 * R)
    const n = 10
    const h = dt / n
    for (let i = 0; i < n; i++) {
      if (this.theta === 0 && this.omega === 0) {
        // At rest: it starts to rock when the push beats gravity's lever.
        if (Math.abs(a) <= G * Math.tan(this.alpha)) continue
        this.omega = a > 0 ? -1e-4 : 1e-4
      }
      const s = this.theta > 0 || (this.theta === 0 && this.omega > 0) ? 1 : -1
      const acc = -p2 * (Math.sin(this.alpha * s - this.theta) + (a / G) * Math.cos(this.alpha * s - this.theta)) * s
      const before = this.theta
      this.omega += acc * h
      this.theta += this.omega * h
      if (before !== 0 && Math.sign(this.theta) !== Math.sign(before)) {
        // Landing on the other corner: an energy loss.
        const e = 1 - 1.5 * Math.sin(this.alpha) ** 2
        this.theta = 0
        this.omega *= e
        if (Math.abs(this.omega) < 0.02) this.omega = 0
      }
      if (Math.abs(this.theta) > this.alpha + 0.15) {
        this.fallen = true
        this.falls++
        if (this.fellAt < 0) this.fellAt = this.t
        this.rec.event({ t: this.t, kind: 'fall', src: 'model' })
        return
      }
    }
    this.maxTilt = Math.max(this.maxTilt, (Math.abs(this.theta) * 180) / Math.PI)
  }

  private floodStep(dt: number) {
    const k = this.p.outflow ?? 0.7
    const r = this.rain(this.t)
    this.level = Math.max(0, this.level + (r - k * (this.flap / 90) * Math.sqrt(this.level) - 0.01 * this.level) * dt)
    this.ghost = Math.max(0, this.ghost + (r - 0.01 * this.ghost) * dt)
    this.peak = Math.max(this.peak, this.level)
    this.ghostPeak = Math.max(this.ghostPeak, this.ghost)
    const floatAt = this.p.floatAt ?? 6
    if (this.waterAtFloat() >= floatAt) {
      this.everHigh = true
      if (this.riseT < 0) this.riseT = this.t
    }
    if (!this.flooded && this.level >= (this.p.floodAt ?? 12)) {
      this.flooded = true
      this.rec.event({ t: this.t, kind: 'flood', src: 'model' })
    }
    // The flap: the worm turns it while the motor runs.
    const before = this.flap
    this.flap = Math.max(0, Math.min(90, this.flap + FLAP_RATE * (this.speed / MAX_TPS) * dt))
    const moving = Math.abs(this.flap - before) > 1e-6 ? Math.sign(this.flap - before) : 0
    if (moving !== 0 && moving !== this.flapWas) {
      this.flapMoves++
      // Closing an open flap while the water is still well above the float mark.
      if (moving < 0 && this.flap > 45) {
        this.closeLevels.push(round(this.level, 2))
        if (this.level >= floatAt + 0.4) this.closedHigh = true
      }
    }
    this.flapWas = moving
    if (this.flap >= 45 && !this.wasOpen) {
      this.wasOpen = true
      if (this.openedT < 0) this.openedT = this.t
      this.rec.event({ t: this.t, kind: 'open', src: 'model' })
    }
    if (this.wasOpen && this.flap < 10) {
      this.wasOpen = false
      this.rec.event({ t: this.t, kind: 'close', src: 'model' })
    }
  }

  step(_inputs: LabInput[]) {
    this.prog?.tick()
    if (this.runUntil >= 0 && this.t >= this.runUntil - 1e-9) this.target = 0
    const tau = Math.abs(this.target) > Math.abs(this.speed) ? TAU_UP : TAU_DOWN
    this.speed += ((this.target - this.speed) * DT) / tau
    if (Math.abs(this.speed) < 1e-4 && this.target === 0) this.speed = 0
    this.turns += this.speed * DT
    const on = this.target !== 0
    if (on) this.onTime += DT
    if (this.p.drive === 'shake') {
      if (on && !this.testOn) {
        this.testOn = true
        this.testStart = this.t
        this.tests++
        if (this.fallen) this.newTest()
      }
      if (!on && this.testOn) {
        this.testOn = false
        this.lastTestS = this.t - this.testStart
      }
      this.shakeStep(DT)
      // The helper rebuilds once the motor has been off for a second.
      if (this.target === 0) {
        this.still += DT
        if (this.fallen && this.still >= REBUILD_S) {
          this.newTest()
          this.rec.event({ t: this.t, kind: 'rebuilt', src: 'model' })
        }
      } else this.still = 0
    } else this.floodStep(DT)
    this.t = round(this.t + DT, 6)
    if (this.p.drive === 'shake') {
      this.rec.sample('table', this.t, this.ecc * Math.sin(2 * Math.PI * this.turns * this.ratio))
      this.rec.sample('tilt', this.t, this.fallen ? 90 : (this.theta * 180) / Math.PI)
    } else {
      this.rec.sample('level', this.t, this.level)
      this.rec.sample('flap', this.t, this.flap)
    }
    const progDone = !this.prog || this.prog.finished || !!this.prog.error
    if (this.t >= this.duration - 1e-9 || (this.prog?.error && this.t > 0.2) || (this.p.drive === 'shake' && progDone && this.speed === 0 && this.t > 1 && this.still > 1.2)) this.done = true
  }

  frame() {
    return {
      t: this.t,
      drive: this.p.drive,
      table: round(this.ecc * Math.sin(2 * Math.PI * this.turns * this.ratio), 2),
      theta: round((this.theta * 180) / Math.PI, 1),
      fallen: this.fallen,
      h: this.h,
      b: this.b,
      braced: this.braced,
      level: round(this.level, 2),
      wave: round(this.waterAtFloat(), 2),
      flap: round(this.flap, 1),
      floatAt: this.p.floatAt ?? 6,
      floodAt: this.p.floodAt ?? 12,
      raining: this.rain(this.t) > 0,
      tilt: this.tiltState(),
      light: this.light,
      screen: this.screen,
      falls: this.falls,
      block: this.prog?.block ?? null,
    }
  }

  finish(): ReturnType<SceneRunner['finish']> {
    if (this.testOn) this.lastTestS = this.t - this.testStart
    const cycles = Math.abs(this.turns * this.ratio)
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        falls: this.falls,
        fell: this.falls > 0,
        tests: this.tests,
        shakeS: round(this.lastTestS, 2),
        onS: round(this.onTime, 2),
        shakes: Math.floor(cycles + 1e-6),
        tableHz: round(this.onTime > 0 ? cycles / this.onTime : 0, 2),
        peakA: round(this.peakA, 2),
        maxTilt: round(this.maxTilt, 1),
        hCm: this.h,
        bCm: this.b,
        peak: round(this.peak, 2),
        flooded: this.flooded,
        alarmT: round(this.alarmT, 2),
        alarmed: this.alarmT >= 0,
        falseAlarm: this.falseAlarm,
        flapMoves: this.flapMoves,
        flapEnd: round(this.flap, 0),
        opened: this.openedT >= 0,
        closedHigh: this.closedHigh,
        closeLevels: this.closeLevels.join(' '),
        beeps: this.beeps,
        screen: this.screen,
      },
      truth: {
        falls: this.falls,
        fell: this.falls > 0 ? 'yes' : 'no',
        shakes: Math.floor(cycles + 1e-6),
        tipA: round(G * (this.b / this.h), 2),
        ghostPeak: round(this.ghostPeak, 1),
        peak: round(this.peak, 1),
        riseT: round(this.riseT, 1),
        floatAt: this.p.floatAt ?? 6,
      },
      log: [],
      error: this.prog?.error ?? null,
    }
  }
}

export const cityScene: SceneDef = {
  kind: 'city',
  create: (ctx: SceneContext) => new CityRunner(ctx.params, ctx.config, ctx.seed),
}
