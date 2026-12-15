/**
 * W1 "Secrets of motion": one WeDo 2.0 motor turns a main shaft; mechanisms
 * hang on it — a wheel with a handle (crank), a rocking lever (crank and
 * rocker), a slider in a guide, a cam that lifts a flag. A gear pair can link
 * a second mechanism to the shaft (or be taken off). The motor spins up and
 * coasts down (it does not stop at once); a slider whose stroke is longer
 * than its guide jams and stalls the motor.
 *
 * Everything moves only because the shaft turns: no animation runs on its own
 * (a mechanism without its gear stays still, and stops when the shaft stops).
 *
 * Units: mm, s, degrees for the screen; shaft angle in turns inside.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, flag, num, round, text } from '../core'
import { WedoProgram } from '../wedo-exec'

/** Main shaft speed at power 10, turns per second (after the motor's own gearing). */
export const MAX_TPS = 1.25
/** Time constants: spinning up, coasting down, s. */
export const TAU_UP = 0.15
export const TAU_DOWN = 0.35

export type MechType = 'crank' | 'rocker' | 'slider' | 'cam'

export interface Mech {
  type: MechType
  /** Turns of this mechanism per main shaft turn (gear pair: driver / driven teeth; 1 = on the shaft). */
  ratio?: number
  /** Crank offset (handle / pin from the centre), mm. */
  r?: number
  /** Rod length for rocker and slider, mm. */
  rod?: number
  /** Slider guide length (free travel), mm. */
  guide?: number
  /** Cam lobes. */
  lobes?: number
  /** Cam lift, mm. */
  lift?: number
  /** Starting angle, deg. */
  phase?: number
}

export interface MechParams {
  mechs: Mech[]
  /** Run length, s. */
  duration?: number
  /** A fixed program run instead of the learner's (power and time only). */
  power?: number
}

interface MechState {
  turns: number
  cycles: number
  lastCycle: number
  /** Flag raises (cam) or swings (rocker) counted at the top. */
  raises: number
  up: boolean
  moved: number
  minOut: number
  maxOut: number
  firstUpAt: number
  upTimes: number[]
}

class MechRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: MechParams
  private readonly rec = new Recorder()
  private readonly mechs: Mech[]
  private readonly linked: boolean[]
  private readonly st: MechState[]
  private readonly prog: WedoProgram
  private readonly duration: number
  private speed = 0
  private target = 0
  private angle = 0
  private jammed = false
  private jamAt = -1
  private on = false
  private onSeconds = 0
  private screen = ''
  private light = 'off'
  private beeps = 0
  private moveStarts: number[] = []
  private moving = false

  constructor(params: Params, cfg: Config, _seed: number) {
    this.p = params as unknown as MechParams
    // Controls: r / r2 offsets, lobes, ratio2, link2 (the second gear on or off), phase2, guide.
    this.mechs = (this.p.mechs ?? []).map((m, i) => {
      const k = i === 0 ? '' : String(i + 1)
      return {
        ...m,
        r: num(cfg[`r${k}`], m.r ?? 20),
        lobes: Math.max(1, Math.round(num(cfg[`lobes${k}`], m.lobes ?? 1))),
        ratio: num(cfg[`ratio${k}`], m.ratio ?? 1),
        phase: num(cfg[`phase${k}`], m.phase ?? 0),
        guide: num(cfg[`guide${k}`], m.guide ?? 200),
      }
    })
    this.linked = this.mechs.map((_, i) => (i === 0 ? true : flag(cfg[`link${i + 1}`], true)))
    this.st = this.mechs.map(() => ({ turns: 0, cycles: 0, lastCycle: 0, raises: 0, up: false, moved: 0, minOut: Infinity, maxOut: -Infinity, firstUpAt: -1, upTimes: [] }))
    this.duration = this.p.duration ?? 6
    this.prog = new WedoProgram(text(cfg.program, '[]'), {
      motor: {
        set: (on, power, dir) => {
          this.on = on
          this.target = on ? (dir === 'that' ? -1 : 1) * MAX_TPS * (Math.max(1, Math.min(10, power)) / 10) : 0
        },
      },
      light: (c) => void (this.light = c),
      sound: () => void this.beeps++,
      display: (v) => void (this.screen = v),
    })
    this.rec.add('speed', 'rpm', 0.05)
    this.mechs.forEach((m, i) => this.rec.add(`out${i + 1}`, m.type === 'rocker' ? 'deg' : 'mm', 0.05))
  }

  /** Output of a mechanism at its shaft angle θ (rad): handle height, lever angle, slider travel, flag lift. */
  private out(m: Mech, th: number): number {
    const r = m.r ?? 20
    const rod = m.rod ?? 80
    switch (m.type) {
      case 'crank':
        return r * Math.sin(th)
      case 'rocker':
        return (Math.asin(Math.max(-1, Math.min(1, (r / rod) * Math.sin(th)))) * 180) / Math.PI
      case 'slider':
        return r * (1 - Math.cos(th)) - (rod - Math.sqrt(Math.max(0, rod * rod - (r * Math.sin(th)) ** 2)))
      case 'cam': {
        const lobes = m.lobes ?? 1
        // Flag down at the start; each lobe lifts it once per turn.
        const c = -Math.cos(lobes * th)
        return (m.lift ?? 20) * Math.max(0, c) ** 2
      }
    }
  }

  step(_inputs: LabInput[]) {
    this.prog.tick()
    if (this.on) this.onSeconds += DT
    // Motor: first-order spin-up and coast-down; a jam holds the shaft.
    const tau = Math.abs(this.target) > Math.abs(this.speed) ? TAU_UP : TAU_DOWN
    this.speed += (this.target - this.speed) * (DT / tau)
    if (Math.abs(this.speed) < 0.002 && this.target === 0) this.speed = 0
    if (this.jammed) this.speed = 0
    const dA = this.speed * DT
    const next = this.angle + dA
    // Would a slider leave its guide?
    this.mechs.forEach((m, i) => {
      if (this.jammed || !this.linked[i] || m.type !== 'slider') return
      const th = 2 * Math.PI * (next * (m.ratio ?? 1)) + ((m.phase ?? 0) * Math.PI) / 180
      if (this.out(m, th) > (m.guide ?? 200) + 1e-6) {
        this.jammed = true
        this.jamAt = this.t
        this.speed = 0
        this.rec.event({ t: this.t, kind: 'jam', src: 'model', value: i + 1 })
      }
    })
    if (!this.jammed) this.angle = next
    const isMoving = Math.abs(this.speed) > 0.05
    if (isMoving && !this.moving) this.moveStarts.push(this.t)
    this.moving = isMoving
    this.t = round(this.t + DT, 6)
    this.mechs.forEach((m, i) => {
      const s = this.st[i]
      if (!this.linked[i]) return
      s.turns = this.angle * (m.ratio ?? 1)
      const th = 2 * Math.PI * s.turns + ((m.phase ?? 0) * Math.PI) / 180
      const o = this.out(m, th)
      if (!this.jammed && Math.abs(dA) > 0) s.moved += Math.abs(dA)
      s.minOut = Math.min(s.minOut, o)
      s.maxOut = Math.max(s.maxOut, o)
      s.cycles = Math.floor(Math.abs(s.turns) + 1e-9)
      // "Up" = the top of the movement (flag raised, lever at one end), with a small hysteresis.
      const top = m.type === 'cam' ? o > (m.lift ?? 20) * 0.6 : m.type === 'rocker' ? o > 0.6 * this.swingHalf(m) : o > 0.6 * (m.r ?? 20) * (m.type === 'slider' ? 2 : 1)
      const low = m.type === 'cam' ? o < (m.lift ?? 20) * 0.3 : m.type === 'rocker' ? o < 0.2 * this.swingHalf(m) : o < 0.3 * (m.r ?? 20)
      if (top && !s.up) {
        s.up = true
        s.raises++
        s.upTimes.push(this.t)
        if (s.firstUpAt < 0) s.firstUpAt = this.t
        this.rec.event({ t: this.t, kind: m.type === 'cam' ? 'flag' : 'top', src: 'model', value: i + 1 })
      } else if (low && s.up) s.up = false
    })
    this.rec.sample('speed', this.t, this.speed * 60)
    this.mechs.forEach((m, i) => this.rec.sample(`out${i + 1}`, this.t, this.linked[i] ? this.out(m, 2 * Math.PI * this.st[i].turns + ((m.phase ?? 0) * Math.PI) / 180) : 0))
    if (this.t >= this.duration - 1e-9 || this.prog.error) this.done = true
  }

  private swingHalf(m: Mech): number {
    return (Math.asin(Math.min(1, (m.r ?? 20) / (m.rod ?? 80))) * 180) / Math.PI
  }

  frame() {
    return {
      t: this.t,
      angle: round(this.angle, 4),
      speed: round(this.speed, 3),
      mechs: this.mechs.map((m, i) => ({ type: m.type, r: m.r, rod: m.rod ?? 80, guide: m.guide, lobes: m.lobes, lift: m.lift ?? 20, ratio: m.ratio, phase: m.phase, linked: this.linked[i], turns: round(this.st[i].turns, 4) })),
      jammed: this.jammed,
      on: this.on,
      screen: this.screen,
      light: this.light,
      block: this.prog.block,
    }
  }

  finish() {
    const st = this.st
    const swing = (i: number) => (st[i] && Number.isFinite(st[i].maxOut) ? st[i].maxOut - st[i].minOut : 0)
    const gaps: number[] = []
    for (let i = 1; i < this.moveStarts.length; i++) gaps.push(this.moveStarts[i] - this.moveStarts[i - 1])
    const ups = st[0]?.upTimes ?? []
    const upGaps = ups.slice(1).map((u, i) => u - ups[i])
    const together = this.correlation()
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        turns1: round(Math.abs(st[0]?.turns ?? 0), 2),
        turns2: round(Math.abs(st[1]?.turns ?? 0), 2),
        cycles1: st[0]?.cycles ?? 0,
        cycles2: st[1]?.cycles ?? 0,
        raises1: st[0]?.raises ?? 0,
        raises2: st[1]?.raises ?? 0,
        /** Full travel of mechanism 1: slider stroke / handle height range (mm) or lever swing (deg). */
        stroke: round(swing(0), 1),
        swing: round(swing(0), 1),
        jams: this.jammed ? 1 : 0,
        jamAt: round(this.jamAt, 2),
        motorSeconds: round(this.onSeconds, 2),
        /** Average time between two starts of the movement, s (pause + run). */
        period: round(gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0, 2),
        /** Average time between two flag raises, s. */
        upGap: round(upGaps.length ? upGaps.reduce((a, b) => a + b, 0) / upGaps.length : 0, 2),
        /** Do two levers move together (+1), opposite (−1) or out of step (≈ 0)? */
        together: round(together, 2),
        screen: this.screen,
      },
      truth: {
        cycles1: st[0]?.cycles ?? 0,
        cycles2: st[1]?.cycles ?? 0,
        raises1: st[0]?.raises ?? 0,
        raises2: st[1]?.raises ?? 0,
        stroke: round(swing(0), 0),
        strokeCm: round(swing(0) / 10, 1),
        swing: round(swing(0), 0),
        /** Largest offset that does not jam the slider (guide = stroke = 2r), mm. */
        maxR: round(((this.mechs[0]?.guide ?? 200) / 2), 0),
        turns1: round(Math.abs(st[0]?.turns ?? 0), 1),
        /** How many times faster mechanism 1 cycles than mechanism 2. */
        ratio12: st[1] && st[1].turns ? round(Math.abs(st[0].turns / st[1].turns), 1) : 0,
        jammed: this.jammed ? 'yes' : 'no',
      },
      log: [],
      error: this.prog.error,
    }
  }

  /** Correlation of the two first outputs over the run (needs two channels). */
  private correlation(): number {
    const a = this.rec.channels.get('out1')?.v ?? []
    const b = this.rec.channels.get('out2')?.v ?? []
    const n = Math.min(a.length, b.length)
    if (n < 3) return 0
    const xs = a.slice(0, n).map((v) => v ?? 0)
    const ys = b.slice(0, n).map((v) => v ?? 0)
    const mx = xs.reduce((s, v) => s + v, 0) / n
    const my = ys.reduce((s, v) => s + v, 0) / n
    let sxy = 0
    let sxx = 0
    let syy = 0
    for (let i = 0; i < n; i++) {
      sxy += (xs[i] - mx) * (ys[i] - my)
      sxx += (xs[i] - mx) ** 2
      syy += (ys[i] - my) ** 2
    }
    return sxx > 1e-9 && syy > 1e-9 ? sxy / Math.sqrt(sxx * syy) : 0
  }
}

export const mechScene: SceneDef = {
  kind: 'mech',
  create: (ctx: SceneContext) => new MechRunner(ctx.params, ctx.config, ctx.seed),
}
