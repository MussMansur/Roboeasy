/**
 * A08 "Manipulators and kinematics": a two-link arm in a vertical plane.
 *
 * The shoulder axis is at (0, 0) on top of a base pillar (x −15…15 mm,
 * y from the table up to −8 mm); the table top is at y = `table` (−50).
 * Links L1 = 80 mm, L2 = 60 mm. Joint angles: q1 — the upper arm from the +x
 * axis, q2 — the elbow relative to the upper arm:
 *   x = L1·cos q1 + L2·cos(q1 + q2),  y = L1·sin q1 + L2·sin(q1 + q2).
 * Servos (whole degrees 0…180, move at 240 °/s): shoulder on pin 9,
 * q1 = s1 + `trim` (the horn's zero error); elbow on pin 10, q2 = s2 − 180;
 * gripper on pin 11 (≥ 60 closed). With `stops` (default on) the elbow
 * cannot fold beyond q2 = −150° — a command past it presses the servo into
 * the stop (strain). Without stops the model is ideal: radius 20…140 mm.
 *
 * Cubes (20 mm) stand on the table (the platform); the gripper tip takes one
 * when it closes within 8 mm of the cube's top centre, carries it and lets it fall to the
 * table when it opens. A grip ≥ 110 crushes the cube; a grip below 70 lets
 * it slip when the tip moves faster than 250 mm/s; any cube slips above
 * 500 mm/s (speeds per 10 ms). Nothing stops the arm: a gripper or a carried cube more
 * than 2.5 mm (slack for whole-degree servos) below the table top, or a link
 * through the pillar, is recorded as passing through the base; a tip pushed
 * into a free cube's top knocks the cube (it cannot be taken). A touch
 * switch on pin 4 reads HIGH within 2 mm above a surface. The lesson target
 * is given to a sketch as the constants TX and TY, the first cube and the goal
 * as CUBE and GOAL (x, mm).
 *
 * Without a program the lesson controls drive it: s1, s2 and cal (added to
 * the shoulder command), or in `torque` mode x — the arm holds a cube of
 * `mass` kg at (x, 0) and the shoulder servo can give `torque` N·m.
 */

import { ArduinoHost } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export const L1 = 80
export const L2 = 60
const DEG = Math.PI / 180
const SPEED = 240
const PILLAR = { x0: -15, x1: 15, y1: -8 }

export interface ArmParams {
  mode?: 'servo' | 'torque'
  table?: number
  trim?: number
  stops?: boolean
  cubes?: [number][]
  goal?: number
  target?: [number, number]
  mass?: number
  torque?: number
  duration?: number
  /** Fixed servo angles for the controls mode. */
  s2?: number
}

interface Cube {
  x: number
  y: number
  held: boolean
  crushed: boolean
  dropped: boolean
  knocked: boolean
}

export const fk = (q1: number, q2: number): [number, number] => [L1 * Math.cos(q1 * DEG) + L2 * Math.cos((q1 + q2) * DEG), L1 * Math.sin(q1 * DEG) + L2 * Math.sin((q1 + q2) * DEG)]

/** Does the segment p–q cross the rectangle? */
function segRect(px: number, py: number, qx: number, qy: number, x0: number, y0: number, x1: number, y1: number): boolean {
  for (let k = 0; k <= 20; k++) {
    const x = px + ((qx - px) * k) / 20
    const y = py + ((qy - py) * k) / 20
    if (x > x0 && x < x1 && y > y0 && y < y1) return true
  }
  return false
}

class ArmRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost | null = null
  private readonly p: ArmParams
  private readonly table: number
  private readonly trim: number
  private readonly stops: boolean
  private readonly duration: number
  private readonly cfg: Record<string, unknown>
  private cmd = [90, 90, 0]
  private pos = [90, 90]
  private grip = 0
  private cubes: Cube[]
  private trace: number[] = []
  private strain = 0
  private throughBase = false
  private tableHit = false
  private pressing = false
  private maxSpeed = 0
  private minY = 999
  private moved = 0
  private start: [number, number]
  private lastTip: [number, number]

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as ArmParams
    this.cfg = cfg as Record<string, unknown>
    this.table = this.p.table ?? -50
    this.trim = this.p.trim ?? 0
    this.stops = this.p.stops ?? true
    this.duration = this.p.duration ?? (this.p.mode ? 1.5 : 6)
    this.cubes = (this.p.cubes ?? []).map(([x]) => ({ x, y: this.table + 10, held: false, crushed: false, dropped: false, knocked: false }))
    const prog = text(cfg.program)
    if (prog) {
      this.host = new ArduinoHost(
        prog,
        'uno',
        {
          constants: { TOUCH: 4, TX: this.p.target?.[0] ?? 0, TY: this.p.target?.[1] ?? 0, CUBE: this.p.cubes?.[0]?.[0] ?? 0, GOAL: this.p.goal ?? 0 },
          servo: (pin, angle) => {
            const a = Number.isFinite(angle) ? angle : 0
            if (pin === 9) this.cmd[0] = a
            if (pin === 10) this.cmd[1] = a
            if (pin === 11) this.cmd[2] = a
          },
          digitalRead: (pin) => (pin === 4 && this.touching() ? 1 : 0),
        },
        seed,
      )
    } else if (this.p.mode === 'torque') {
      const x = num(this.cfg.x, 100)
      const [q1, q2] = this.ik(x, 0)
      this.cmd = [q1 - this.trim, q2 + 180, 90]
      this.pos = [this.cmd[0], this.cmd[1]]
    } else {
      this.cmd = [num(this.cfg.s1, 90) + num(this.cfg.cal, 0), num(this.cfg.s2, this.p.s2 ?? 180), 0]
    }
    this.start = this.tip()
    this.lastTip = this.start
    this.rec.add('x', 'mm', 0.01)
    this.rec.add('y', 'mm', 0.01)
  }

  /** Elbow-up inverse kinematics (q2 ≤ 0), degrees. */
  private ik(x: number, y: number): [number, number] {
    const c = Math.max(-1, Math.min(1, (x * x + y * y - L1 * L1 - L2 * L2) / (2 * L1 * L2)))
    const q2 = -Math.acos(c) / DEG
    const q1 = Math.atan2(y, x) / DEG - Math.atan2(L2 * Math.sin(q2 * DEG), L1 + L2 * Math.cos(q2 * DEG)) / DEG
    return [q1, q2]
  }

  private q(): [number, number] {
    return [this.pos[0] + this.trim, this.pos[1] - 180]
  }
  private tip(): [number, number] {
    const [q1, q2] = this.q()
    return fk(q1, q2)
  }
  private elbow(): [number, number] {
    const q1 = this.q()[0]
    return [L1 * Math.cos(q1 * DEG), L1 * Math.sin(q1 * DEG)]
  }
  /** The surface height under x: the table or a free cube top. */
  private surface(x: number): number {
    let s = this.table
    for (const c of this.cubes) if (!c.held && Math.abs(c.x - x) < 10) s = Math.max(s, c.y + 10)
    return s
  }
  private touching(): boolean {
    const [x, y] = this.tip()
    const held = this.cubes.some((c) => c.held)
    return y <= this.surface(x) + (held ? 20 : 0) + 2
  }

  private moveServos(dt: number): void {
    for (let j = 0; j < 2; j++) {
      let target = this.cmd[j]
      if (j === 1 && this.stops && target < 30) {
        this.strain = Math.max(this.strain, 30 - target)
        target = 30
      }
      const d = target - this.pos[j]
      const stepMax = SPEED * dt
      this.pos[j] += Math.abs(d) <= stepMax ? d : Math.sign(d) * stepMax
    }
    this.grip = this.cmd[2]
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    if (this.host) this.host.advance(next)
    for (let k = 0; k < 10; k++) this.moveServos(0.001)
    this.t = next
    const tp = this.tip()
    const el = this.elbow()
    const v = Math.hypot(tp[0] - this.lastTip[0], tp[1] - this.lastTip[1]) / 0.01
    this.maxSpeed = Math.max(this.maxSpeed, v)
    this.minY = Math.min(this.minY, tp[1] - (this.cubes.some((c) => c.held) ? 20 : 0))
    this.lastTip = tp
    this.moved = Math.max(this.moved, Math.hypot(tp[0] - this.start[0], tp[1] - this.start[1]))
    // collisions: the pillar, the platform (table top) and free cubes
    const y0 = this.table
    const held = this.cubes.some((c) => c.held)
    if (tp[1] - (held ? 20 : 0) < this.table - 2.5) {
      this.throughBase = true
      this.pressing = true
    }
    if (el[1] < this.table || tp[1] < this.table - 2.5) this.tableHit = true
    for (const c of this.cubes) {
      if (!c.held && !held && Math.abs(tp[0] - c.x) < 10 && tp[1] < c.y + 10 - 4 && tp[1] > c.y - 10) {
        c.knocked = true
        this.pressing = true
      }
    }
    if (segRect(0, 0, el[0], el[1], PILLAR.x0, y0, PILLAR.x1, PILLAR.y1) || segRect(el[0], el[1], tp[0], tp[1], PILLAR.x0, y0, PILLAR.x1, PILLAR.y1)) this.throughBase = true
    // the gripper and the cubes
    const closed = this.grip >= 60
    for (const c of this.cubes) {
      if (c.held) {
        if (!closed) {
          const floor = this.surface(tp[0])
          c.held = false
          c.x = tp[0]
          c.y = floor + 10
        } else if (v > 500 || (this.grip < 70 && v > 250)) {
          const floor = this.surface(tp[0])
          c.held = false
          c.dropped = true
          c.x = tp[0]
          c.y = floor + 10
        } else {
          c.x = tp[0]
          c.y = tp[1] - 10
          if (this.grip >= 110) c.crushed = true
          if (c.x - 10 < PILLAR.x1 && c.x + 10 > PILLAR.x0 && c.y - 10 < PILLAR.y1 && c.y + 10 > y0) this.throughBase = true
        }
      } else if (closed && !c.knocked && !this.cubes.some((o) => o.held) && Math.hypot(tp[0] - c.x, tp[1] - (c.y + 10)) <= 8) {
        c.held = true
        if (this.grip >= 110) c.crushed = true
      }
    }
    if (this.trace.length < 4000) this.trace.push(tp[0], tp[1])
    this.rec.sample('x', this.t, round(tp[0], 1))
    this.rec.sample('y', this.t, round(tp[1], 1))
    if (this.host?.error || this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const S = 1.5
    const OX = 260
    const OY = 110
    const X = (x: number) => OX + x * S
    const Y = (y: number) => OY - y * S
    // reach rings
    const rMin = this.stops ? Math.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * Math.cos(150 * DEG)) : 20
    items.push(sk.circle(X(0), Y(0), 140 * S, { c: 'muted', sw: 1, o: 0.5 }), sk.circle(X(0), Y(0), rMin * S, { c: 'muted', sw: 1, o: 0.5 }))
    items.push(sk.rect(X(-170), Y(this.table), 340 * S, 8, { fill: 'panel', c: 'ink' }))
    items.push(sk.rect(X(PILLAR.x0), Y(PILLAR.y1), (PILLAR.x1 - PILLAR.x0) * S, (PILLAR.y1 - this.table) * S, { fill: 'muted', c: 'ink' }))
    if (this.p.goal !== undefined) items.push(sk.rect(X(this.p.goal - 10), Y(this.table) - 2, 20 * S, 4, { fill: 'ok', c: 'none' }), sk.text(X(this.p.goal), Y(this.table) + 20, '@goal', { anchor: 'middle', size: 10, c: 'ok' }))
    if (this.p.target) items.push(sk.circle(X(this.p.target[0]), Y(this.p.target[1]), 5, { c: 'warn', sw: 2 }), sk.text(X(this.p.target[0]) + 8, Y(this.p.target[1]) - 6, '@target', { size: 10, c: 'warn' }))
    if (this.trace.length > 4) items.push(sk.poly(this.trace.map((v, i) => (i % 2 ? Y(v) : X(v))), { c: 'accent', w: 1, o: 0.6 }))
    for (const c of this.cubes) items.push(sk.rect(X(c.x - 10), Y(c.y + 10), 20 * S, 20 * S, { fill: c.crushed ? 'bad' : 'warn', c: 'ink' }))
    const el = this.elbow()
    const tp = this.tip()
    items.push(sk.line(X(0), Y(0), X(el[0]), Y(el[1]), { c: 'a', w: 6 }), sk.line(X(el[0]), Y(el[1]), X(tp[0]), Y(tp[1]), { c: 'b', w: 5 }))
    items.push(sk.circle(X(0), Y(0), 5, { fill: 'ink', c: 'ink' }), sk.circle(X(el[0]), Y(el[1]), 4, { fill: 'ink', c: 'ink' }))
    const g = this.grip >= 60 ? 3 : 7
    items.push(sk.line(X(tp[0]) - g, Y(tp[1]), X(tp[0]) - g, Y(tp[1]) + 8, { c: 'ink', w: 2 }), sk.line(X(tp[0]) + g, Y(tp[1]), X(tp[0]) + g, Y(tp[1]) + 8, { c: 'ink', w: 2 }))
    const [q1, q2] = this.q()
    items.push(sk.text(10, 18, { t: '@tip', post: ` x ${round(tp[0], 1)} y ${round(tp[1], 1)}` }, { size: 11, mono: true }))
    items.push(sk.text(10, 34, `q1 ${round(q1, 0)}°  q2 ${round(q2, 0)}°`, { size: 11, mono: true }))
    if (this.p.mode === 'torque') {
      const need = this.need()
      items.push(sk.text(10, 50, { t: '@torqueLbl', post: ` ${round(need, 3)} / ${this.p.torque ?? 0.25}` }, { size: 11, mono: true, c: need > (this.p.torque ?? 0.25) ? 'bad' : 'ok' }))
    }
    return { t: this.t, line: this.host?.line ?? 0, sk: { w: 520, h: 210, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  private need(): number {
    const m = this.p.mass ?? 0.2
    return (m * 9.81 * Math.abs(this.tip()[0])) / 1000
  }

  finish() {
    this.host?.flush()
    const tp = this.tip()
    const [q1, q2] = this.q()
    const target = this.p.target
    const tipErr = target ? Math.hypot(tp[0] - target[0], tp[1] - target[1]) : 0
    const r = target ? Math.hypot(target[0], target[1]) : 0
    const rMin = this.stops ? Math.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * Math.cos(150 * DEG)) : L1 - L2
    const reachable = r >= rMin - 1e-9 && r <= L1 + L2 + 1e-9
    const logText = (this.host?.log ?? []).map((l) => l.text).join('\n')
    const said = /unreach|недостиж|жетпейт/i.test(logText)
    // the last printed pair of numbers (forward kinematics lesson)
    let printErr = 999
    const lines = this.host?.log ?? []
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i].text.replace(/,/g, ' ').match(/-?\d+(\.\d+)?/g)
      if (m && m.length >= 2) {
        printErr = Math.hypot(Number(m[0]) - tp[0], Number(m[1]) - tp[1])
        break
      }
    }
    const goal = this.p.goal
    const cube = this.cubes[0]
    const placed = !!cube && goal !== undefined && !cube.held && !cube.crushed && !cube.knocked && Math.abs(cube.x - goal) <= 8 && Math.abs(cube.y - (this.table + 10)) < 1
    const tq = this.p.torque ?? 0.25
    const m = this.p.mass ?? 0.2
    const metrics = {
      tipX: round(tp[0], 1),
      tipY: round(tp[1], 1),
      tipR: round(Math.hypot(tp[0], tp[1]), 1),
      tipErr: round(tipErr, 1),
      q1: round(q1, 1),
      q2: round(q2, 1),
      strain: round(this.strain, 0),
      throughBase: this.throughBase,
      tableHit: this.tableHit,
      pressing: this.pressing,
      maxSpeed: round(this.maxSpeed, 0),
      minY: round(this.minY, 1),
      moved: round(this.moved, 1),
      said,
      rejectOk: target ? (reachable ? tipErr <= 3 : !said ? false : this.moved < 2) : true,
      printErr: round(printErr, 1),
      grabbed: this.cubes.some((c) => c.held || Math.abs(c.x - (this.p.cubes?.[0]?.[0] ?? c.x)) > 1),
      placed,
      cubeX: cube ? round(cube.x, 1) : 0,
      crushed: this.cubes.some((c) => c.crushed),
      dropped: this.cubes.some((c) => c.dropped),
      knocked: this.cubes.some((c) => c.knocked),
      need: round(this.need(), 3),
      holds: this.need() <= tq,
    }
    const truth = {
      reachable,
      r: round(r, 1),
      rMin: round(rMin, 1),
      rMax: L1 + L2,
      trim: this.trim,
      xMax: round((tq / (m * 9.81)) * 1000, 1),
      tipX: round(tp[0], 1),
      tipY: round(tp[1], 1),
    }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host?.log ?? [], error: this.host?.error ?? null }
  }
}

export const armScene: SceneDef = { kind: 'arm', sketch: true, create: (ctx: SceneContext) => new ArmRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
