/**
 * W2 "Motion sensor and counting events": toys pass a WeDo 2.0 motion
 * sensor on a strip of table; a block program counts them on the hub
 * screen. The sensor sees a narrow cone; a toy is seen while any part of it
 * is inside the cone and close enough. A small toy fills only part of the
 * beam spot and returns less light, so it reads farther than it is
 * (apparent distance = y / √cover): small things must come closer. The
 * reading is noisy (±2 mm), so the
 * near / far state uses two thresholds (near ≤ 100 mm, far > 150 mm, as in
 * the WeDo lessons): a toy hovering at one threshold does not flicker.
 *
 * Coordinates: x along the strip, mm (sensor at 0, toys come from the left
 * unless `from` says otherwise); y away from the sensor, mm.
 */

import type { TiltState, WedoColor } from '@/lib/wedo/types'

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, num, rng, round, text } from '../core'
import { WedoProgram } from '../wedo-exec'

export const NEAR_MM = 100
export const FAR_MM = 150
/** Farthest echo, mm. */
export const RANGE_MM = 250
/** Half-angle of the sensor's cone and the size of its window. */
export const CONE_DEG = 12
export const WINDOW_MM = 8

export interface Toy {
  /** Width along the strip, mm. */
  w: number
  /** Speed, mm/s. */
  v: number
  /** Start time, s. */
  at: number
  /** "left" / "right": passes along the strip; "front": comes straight at the sensor and goes back. */
  from?: 'left' | 'right' | 'front'
  /** Distance from the sensor while passing, mm (default: the "lane" control or params.lane). */
  lane?: number
  /** Stops with its centre at x for d seconds (a toy that lingers). */
  stop?: { x: number; d: number }
  /** Front toys: how long they stay closest, s. */
  stay?: number
}

export interface CounterParams {
  toys: Toy[]
  lane?: number
  duration?: number
  /** Half-length of the visible strip, mm. */
  half?: number
  /** Devices plugged into the hub (two ports). */
  devices?: ('motion' | 'tilt' | 'motor')[]
}

interface ToyState {
  x: number
  y: number
  phase: 'wait' | 'move' | 'stop' | 'gone'
  stopLeft: number
  seen: boolean
  passed: boolean
}

const TAN = Math.tan((CONE_DEG * Math.PI) / 180)

/**
 * What the sensor makes of a toy: its apparent distance, or null when it is
 * outside the cone or too far. `cover` is the part of the beam spot the toy
 * fills (a narrow toy or one at the edge returns less light).
 */
export function seenDistance(x: number, y: number, w: number): number | null {
  if (y > RANGE_MM || y < 0) return null
  const reach = y * TAN + WINDOW_MM
  const lo = Math.max(-reach, x - w / 2)
  const hi = Math.min(reach, x + w / 2)
  if (hi <= lo) return null
  const cover = (hi - lo) / (2 * reach)
  const d = y / Math.sqrt(Math.max(cover, 0.05))
  return d > RANGE_MM ? null : d
}

/** Width of the zone where a toy of width w at distance y is seen, mm. */
export function zoneWidth(y: number, w: number): number {
  return 2 * (y * TAN + WINDOW_MM) + w
}

class CounterRunner implements SceneRunner {
  t = 0
  done = false
  private p: CounterParams
  private readonly rec = new Recorder()
  private readonly noise: () => number
  private readonly toys: ToyState[]
  private readonly lane: number
  private readonly duration: number
  private readonly half: number
  private readonly prog: WedoProgram
  private near = false
  private hand = 0
  private light: WedoColor = 'off'
  private screen = ''
  private beeps = 0
  private beepAt = -1
  private nearEvents = 0
  private motorOn = false
  private motorSeconds = 0
  private shownNumbers: number[] = []
  private enterX: number | null = null
  private exitX: number | null = null
  private tilt: TiltState = 'flat'
  private lampTicks = 0
  private lampOk = 0

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as unknown as CounterParams
    this.noise = gauss(rng(seed))
    this.lane = num(cfg.lane, this.p.lane ?? 60)
    // The learner may move the toys' path (lane), the side they come from and their width.
    const from = text(cfg.from, '') as Toy['from'] | ''
    const width = num(cfg.w, 0)
    let toys = this.p.toys.map((t) => ({ ...t, ...(from ? { from } : {}), ...(width > 0 ? { w: width } : {}) }))
    // "spacing": the gap between neighbours in a line of toys, mm (start times follow from it).
    const spacing = num(cfg.spacing, -1)
    if (spacing >= 0 && toys.length > 1)
      toys = toys.reduce<Toy[]>((out, t, i) => {
        if (i === 0) return [t]
        const prev = out[i - 1]
        return [...out, { ...t, at: round(prev.at + (prev.w / 2 + t.w / 2 + spacing) / t.v, 3) }]
      }, [])
    this.p = { ...this.p, toys }
    this.half = this.p.half ?? 400
    const last = Math.max(0, ...this.p.toys.map((t) => this.toyEnd(t)))
    this.duration = this.p.duration ?? Math.min(60, last + 1.5)
    this.toys = this.p.toys.map((toy) => {
      const from = toy.from ?? 'left'
      return { x: from === 'front' ? 0 : from === 'left' ? -this.half - toy.w : this.half + toy.w, y: from === 'front' ? 320 : (toy.lane ?? this.lane), phase: 'wait', stopLeft: toy.stop?.d ?? 0, seen: false, passed: false }
    })
    const devices = this.p.devices ?? ['motion']
    this.prog = new WedoProgram(text(cfg.program, '[]'), {
      motion: devices.includes('motion') ? () => (this.near ? 'near' : 'far') : undefined,
      tilt: devices.includes('tilt') ? () => this.tilt : undefined,
      motor: devices.includes('motor') ? { set: (on) => void (this.motorOn = on) } : undefined,
      light: (c) => {
        this.light = c
        this.rec.event({ t: this.t, kind: 'light', src: 'program', text: c })
      },
      sound: () => {
        this.beeps++
        this.beepAt = this.t
        this.rec.event({ t: this.t, kind: 'sound', src: 'program' })
      },
      display: (v) => {
        this.screen = v
        const n = Number(v)
        if (Number.isFinite(n)) this.shownNumbers.push(n)
        this.rec.event({ t: this.t, kind: 'display', src: 'program', text: v })
      },
    })
    this.rec.add('dist', 'mm', 0.05)
    this.rec.add('state', '', DT)
    this.rec.add('x1', 'cm', 0.05)
  }

  /** When a toy has surely left (for the run's length). */
  private toyEnd(t: Toy): number {
    const half = this.p.half ?? 400
    if ((t.from ?? 'left') === 'front') return t.at + (2 * (320 - (t.lane ?? this.p.lane ?? 60))) / t.v + (t.stay ?? 1)
    return t.at + (2 * half + 2 * t.w) / t.v + (t.stop?.d ?? 0)
  }

  step(inputs: LabInput[]) {
    for (const i of inputs) if (i.kind === 'hand') this.hand = 0.6
    // 1. The world moves.
    this.p.toys.forEach((toy, i) => this.moveToy(toy, this.toys[i]))
    // 2. The sensor reads (nearest visible thing), with noise; two thresholds.
    let d: number | null = null
    this.p.toys.forEach((toy, i) => {
      const s = this.toys[i]
      if (s.phase === 'wait' || s.phase === 'gone') return
      const seen = seenDistance(s.x, s.y, toy.w)
      if (seen !== null && (d === null || seen < d)) d = seen
      // The true event (for the checker): the toy was really close enough.
      if (seen !== null && seen <= NEAR_MM - 4) s.seen = true
    })
    if (this.hand > 0) {
      d = d === null ? 40 : Math.min(d, 40)
      this.hand -= DT
    }
    const reading = d === null ? null : Math.max(0, (d as number) + this.noise() * 2)
    const before = this.near
    if (reading !== null && reading <= NEAR_MM) this.near = true
    else if (reading === null || reading > FAR_MM) this.near = false
    if (this.near !== before) {
      this.rec.event({ t: this.t, kind: this.near ? 'near' : 'far', src: 'sensor', value: reading === null ? undefined : round(reading, 0) })
      if (this.near) this.nearEvents++
      const x0 = this.toys[0]
      if (this.near && this.enterX === null && x0 && x0.phase !== 'wait') this.enterX = x0.x
      if (!this.near && this.enterX !== null && this.exitX === null && x0) this.exitX = x0.x
    }
    // 3. The program reacts.
    this.prog.tick()
    if (this.motorOn) this.motorSeconds += DT
    // Does the lamp tell the truth? (red while something is near, not red otherwise)
    this.lampTicks++
    if ((this.light === 'red') === this.near) this.lampOk++
    this.t = round(this.t + DT, 6)
    this.rec.sample('dist', this.t, reading)
    this.rec.sample('state', this.t, this.near ? 1 : 0)
    const t0 = this.toys[0]
    this.rec.sample('x1', this.t, t0 && t0.phase !== 'wait' && t0.phase !== 'gone' ? t0.x / 10 : null)
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  private moveToy(toy: Toy, s: ToyState) {
    if (s.phase === 'gone') return
    if (s.phase === 'wait') {
      if (this.t + 1e-9 >= toy.at) s.phase = 'move'
      else return
    }
    const from = toy.from ?? 'left'
    if (from === 'front') {
      const lane = toy.lane ?? this.lane
      const tIn = (320 - lane) / toy.v
      const local = this.t - toy.at
      const stay = toy.stay ?? 1
      if (local < tIn) s.y = 320 - toy.v * local
      else if (local < tIn + stay) s.y = lane
      else s.y = lane + toy.v * (local - tIn - stay)
      if (s.y > 330) s.phase = 'gone'
      if (s.y <= lane + 1) s.passed = true
      return
    }
    const dir = from === 'left' ? 1 : -1
    if (s.phase === 'stop') {
      s.stopLeft -= DT
      if (s.stopLeft <= 0) s.phase = 'move'
      return
    }
    const next = s.x + dir * toy.v * DT
    if (toy.stop && s.stopLeft > 0 && (s.x - toy.stop.x) * dir < 0 && (next - toy.stop.x) * dir >= 0) {
      s.x = toy.stop.x
      s.phase = 'stop'
      return
    }
    s.x = next
    if (Math.abs(s.x) < 1) s.passed = true
    if (s.x * dir > this.half + toy.w) s.phase = 'gone'
  }

  frame() {
    return {
      t: this.t,
      toys: this.toys.map((s) => (s.phase === 'wait' || s.phase === 'gone' ? null : [round(s.x, 1), round(s.y, 1)])),
      near: this.near,
      screen: this.screen,
      light: this.light,
      beep: this.beepAt >= 0 && this.t - this.beepAt < 0.3,
      hand: this.hand > 0,
      motor: this.motorOn,
      block: this.prog.block,
    }
  }

  finish() {
    const count = Number(this.screen)
    const passes = this.toys.filter((s) => s.seen).length
    const toyWidth = this.p.toys[0]?.w ?? 0
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        count: this.screen === '' || !Number.isFinite(count) ? -1 : count,
        nearEvents: this.nearEvents,
        beeps: this.beeps,
        light: this.light,
        motorSeconds: round(this.motorSeconds, 2),
        /** Share of the time the lamp was red exactly while the sensor said "near". */
        lampMatch: round(this.lampTicks ? this.lampOk / this.lampTicks : 0, 3),
        /** The counter never went backwards or jumped by more than one. */
        steady: this.shownNumbers.every((n, i) => i === 0 || n - this.shownNumbers[i - 1] === 1 || n - this.shownNumbers[i - 1] === 0),
      },
      truth: {
        passes,
        seen: passes > 0 ? 'yes' : 'no',
        /** Sounds a "beep every third pass" program should make. */
        thirds: Math.floor(passes / 3),
        /** Toys that went by without being seen (too far, too narrow …). */
        missed: this.toys.filter((s) => s.passed && !s.seen).length,
        zoneCm: this.enterX !== null && this.exitX !== null ? round(Math.abs(this.exitX - this.enterX) / 10, 1) : round(zoneWidth(this.lane, toyWidth) / 10, 1),
        enterCm: this.enterX !== null ? round(this.enterX / 10, 1) : 0,
        laneMm: this.lane,
      },
      log: [],
      error: this.prog.error,
    }
  }
}

export const counterScene: SceneDef = {
  kind: 'counter',
  create: (ctx: SceneContext) => new CounterRunner(ctx.params, ctx.config, ctx.seed),
}
