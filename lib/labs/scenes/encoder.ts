/**
 * A05 "Encoders and speed": an Arduino Uno reads a wheel encoder.
 *
 * The wheel follows a speed profile (rpm, piecewise constant, sign is the
 * direction). Two sensor kinds:
 *  - a single mark: A (pin 2) is HIGH while the mark (a share `duty` of the
 *    turn) is under the sensor;
 *  - a slotted disk with `slots` slots and two channels in quadrature: A on
 *    pin 2, B on pin 3, B lagging A by a quarter of a slot when turning
 *    forward. Forward states: 00 → 10 → 11 → 01.
 *
 * The sketch may poll the pins with digitalRead (about a thousand loop
 * passes a second, so fast edges get lost) or use the teaching library
 * `Enc` — a model of an interrupt on A: Enc.begin(CHANGE | RISING),
 * Enc.read(), Enc.write(v), Enc.lastPeriod() (µs between the last two
 * counted edges), Enc.sinceEdge() (µs since the last counted edge). Its count
 * is signed by B. noInterrupts() / interrupts() hold the interrupt: while it
 * is held, edges set a single pending flag, so at most one is counted.
 *
 * All A edges are computed exactly from the profile. Printed numbers are
 * compared with the true speed at their moment, skipping `settle` seconds
 * after each change of the profile.
 */

import { ArduinoHost } from '../arduino'
import type { HardwareExt } from '../../electronics/interpreter'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export interface EncoderParams {
  /** [time s, rpm] — the speed from that moment on. */
  profile?: [number, number][]
  /** Single mark (1) or slotted disk (slots per turn). */
  mark?: boolean
  duty?: number
  slots?: number
  duration?: number
  settle?: number
  tol?: number
}

const PIN_A = 2
const PIN_B = 3

interface Edge {
  t: number
  dir: 1 | -1
  /** A level after the edge. */
  up: boolean
}

class EncoderRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: EncoderParams
  private readonly duration: number
  private readonly prof: [number, number][]
  private readonly slots: number
  private readonly edges: Edge[] = []
  private readonly prefix: number[] = [0]
  // Enc model
  private encMode: 'change' | 'rising' | null = null
  private encCount = 0
  private encFrom = 0
  private held: number | null = null
  private lastPrint: number | null = null

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as EncoderParams
    this.duration = this.p.duration ?? 5
    this.prof = [...(this.p.profile ?? [[0, 120]])].sort((a, b) => a[0] - b[0])
    if (this.prof[0][0] > 0) this.prof.unshift([0, 0])
    this.slots = this.p.mark ? 1 : (this.p.slots ?? 10)
    this.buildEdges()
    const ext: HardwareExt = {
      objects: { Enc: { begin: [0, 1, 'void'], read: [0, 0, 'int'], write: [1, 1, 'void'], lastPeriod: [0, 0, 'int'], sinceEdge: [0, 0, 'int'] } },
      functions: { noInterrupts: [0, 0, 'void'], interrupts: [0, 0, 'void'] },
      call: (o, n, a) => this.call(o, n, a.map(Number)),
    }
    this.host = new ArduinoHost(
      text(cfg.program),
      'uno',
      {
        ext,
        constants: { ENC_A: PIN_A, ENC_B: PIN_B, CHANGE: 1, RISING: 3 },
        digitalRead: (pin) => this.level(pin, this.host.now),
      },
      seed,
    )
    this.rec.add('rpm', 'rpm', 0.01)
    this.rec.add('out', 'rpm', 0.01)
  }

  rpmAt(t: number): number {
    let v = 0
    for (const [ts, r] of this.prof) if (t >= ts) v = r
    return v
  }

  /** Turns since the start. */
  theta(t: number): number {
    let th = 0
    for (let i = 0; i < this.prof.length; i++) {
      const [ts, r] = this.prof[i]
      const te = i + 1 < this.prof.length ? this.prof[i + 1][0] : Infinity
      if (t <= ts) break
      th += (r / 60) * (Math.min(t, te) - ts)
    }
    return th
  }

  private level(pin: number, t: number): number {
    const th = this.theta(t) + 0.013
    if (this.p.mark) {
      if (pin !== PIN_A) return 0
      const f = th - Math.floor(th)
      return f < (this.p.duty ?? 0.1) ? 1 : 0
    }
    const q = ((Math.floor(th * this.slots * 4) % 4) + 4) % 4
    if (pin === PIN_A) return q === 1 || q === 2 ? 1 : 0
    if (pin === PIN_B) return q === 2 || q === 3 ? 1 : 0
    return 0
  }

  /** Every A edge, exactly. */
  private buildEdges() {
    const step = 1 / (this.p.mark ? 1 : this.slots * 4)
    for (let i = 0; i < this.prof.length; i++) {
      const [ts, r] = this.prof[i]
      const te = Math.min(this.duration, i + 1 < this.prof.length ? this.prof[i + 1][0] : this.duration)
      if (r === 0 || te <= ts) continue
      const w = r / 60
      const th0 = this.theta(ts) + 0.013
      const th1 = th0 + w * (te - ts)
      const lo = Math.min(th0, th1)
      const hi = Math.max(th0, th1)
      const cand: number[] = []
      if (this.p.mark) {
        const d = this.p.duty ?? 0.1
        for (let k = Math.floor(lo) - 1; k <= Math.ceil(hi) + 1; k++) for (const b of [k, k + d]) if (b > lo && b <= hi) cand.push(b)
      } else for (let k = Math.ceil(lo / step); k * step <= hi; k++) if (k * step > lo) cand.push(k * step)
      cand.sort((a, b) => (w > 0 ? a - b : b - a))
      for (const b of cand) {
        const t = ts + (b - th0) / w
        const before = this.level(PIN_A, t - 1e-7)
        const after = this.level(PIN_A, t + 1e-7)
        if (before === after) continue
        this.edges.push({ t, dir: w > 0 ? 1 : -1, up: after === 1 })
      }
    }
    this.edges.sort((a, b) => a.t - b.t)
    for (const e of this.edges) this.prefix.push(this.prefix[this.prefix.length - 1] + (this.counted(e) ? e.dir : 0))
  }

  private counted(e: Edge): boolean {
    return this.encMode !== 'rising' || (e.dir > 0 ? e.up : !e.up)
  }

  private idx(t: number): number {
    let lo = 0
    let hi = this.edges.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (this.edges[m].t <= t) lo = m + 1
      else hi = m
    }
    return lo
  }
  private net(t1: number, t2: number): number {
    return this.prefix[this.idx(t2)] - this.prefix[this.idx(t1)]
  }

  private sync() {
    if (this.encMode === null || this.held !== null) return
    const now = this.host.now
    this.encCount += this.net(this.encFrom, now)
    this.encFrom = now
  }

  private rebuildPrefix() {
    this.prefix.length = 1
    for (const e of this.edges) this.prefix.push(this.prefix[this.prefix.length - 1] + (this.counted(e) ? e.dir : 0))
  }

  private call(object: string | null, name: string, a: number[]): number {
    const now = this.host.now
    if (object === null) {
      if (name === 'noInterrupts') {
        this.sync()
        if (this.held === null) this.held = now
      } else if (name === 'interrupts' && this.held !== null) {
        const n = this.net(this.held, now)
        if (this.encMode !== null) this.encCount += Math.sign(n) * Math.min(1, Math.abs(n))
        this.held = null
        this.encFrom = now
      }
      return 0
    }
    switch (name) {
      case 'begin':
        this.encMode = a[0] === 3 ? 'rising' : 'change'
        this.rebuildPrefix()
        this.encFrom = now
        return 0
      case 'read':
        this.sync()
        return this.encCount
      case 'write':
        this.sync()
        this.encCount = Math.trunc(a[0] ?? 0)
        return 0
      case 'lastPeriod':
      case 'sinceEdge': {
        this.sync()
        if (this.encMode === null) return 0
        let i = this.idx(now) - 1
        while (i >= 0 && !this.counted(this.edges[i])) i--
        const last = i >= 0 ? this.edges[i].t : null
        if (name === 'sinceEdge') return Math.round((now - (last ?? 0)) * 1e6)
        let j = i - 1
        while (j >= 0 && !this.counted(this.edges[j])) j--
        return last !== null && j >= 0 ? Math.round((last - this.edges[j].t) * 1e6) : 0
      }
    }
    return 0
  }

  private rows() {
    return this.host.log
      .map((l) => ({ t: l.t / 1000, m: l.text.replace(',', '.').match(/-?\d+(\.\d+)?/) }))
      .filter((r) => r.m)
      .map((r) => ({ t: r.t, v: Number((r.m as RegExpMatchArray)[0]) }))
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.host.advance(next)
    this.t = next
    const rows = this.rows()
    if (rows.length) this.lastPrint = rows[rows.length - 1].v
    this.rec.sample('rpm', this.t, this.rpmAt(this.t))
    this.rec.sample('out', this.t, this.lastPrint ?? 0)
    if (this.host.error || this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    // wheel
    const cx = 90
    const cy = 100
    const R = 60
    const th = this.theta(this.t)
    items.push(sk.circle(cx, cy, R, { c: 'ink', sw: 2 }), sk.circle(cx, cy, 6, { fill: 'ink', c: 'ink' }))
    const n = this.p.mark ? 1 : Math.min(this.slots, 24)
    for (let k = 0; k < n; k++) {
      const a = 2 * Math.PI * (k / n + th)
      items.push(sk.rect(cx + Math.cos(a) * (R - 12) - 3, cy + Math.sin(a) * (R - 12) - 3, 6, 6, { fill: this.p.mark ? 'warn' : 'bg', c: 'ink' }))
    }
    items.push(sk.arrow(cx, cy, cx + Math.cos(2 * Math.PI * th) * (R - 20), cy + Math.sin(2 * Math.PI * th) * (R - 20), { c: 'accent', w: 2 }))
    items.push(sk.rect(cx + R - 4, cy - 10, 18, 20, { fill: 'panel', c: 'ink' }), sk.text(cx + R + 5, cy - 14, 'A/B', { size: 9, anchor: 'middle', mono: true }))
    // channels over the last 40 ms
    const x0 = 190
    const w = 260
    for (const [pin, y, lbl] of [[PIN_A, 40, 'A'], [PIN_B, 90, 'B']] as [number, number, string][]) {
      if (this.p.mark && pin === PIN_B) continue
      const pts: number[] = []
      for (let i = 0; i <= 120; i++) {
        const tt = Math.max(0, this.t - 0.04 + (i / 120) * 0.04)
        pts.push(x0 + (i / 120) * w, y + 20 - this.level(pin, tt) * 20)
      }
      items.push(sk.poly(pts, { c: pin === PIN_A ? 'a' : 'b', w: 2 }), sk.text(x0 - 8, y + 14, lbl, { size: 11, anchor: 'end', mono: true, bold: true }))
    }
    items.push(sk.text(x0, 140, '@last40', { size: 10, c: 'muted' }))
    // speeds
    items.push(sk.text(480, 40, '@trueRpm', { size: 11 }), sk.num(480, 66, this.rpmAt(this.t), 0, 'rpm', { size: 20, bold: true }))
    items.push(sk.text(480, 110, '@shown', { size: 11 }), sk.num(480, 136, this.lastPrint ?? 0, 0, 'rpm', { size: 20, bold: true, c: 'accent' }))
    return { t: this.t, line: this.host.line, sk: { w: 620, h: 190, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    this.host.flush()
    const settle = this.p.settle ?? 0.6
    const tol = this.p.tol ?? 7
    const changes = this.prof.map((q) => q[0]).filter((t) => t > 0)
    const rows = this.rows()
    const settled = rows.filter((r) => r.t >= settle && !changes.some((c) => r.t >= c && r.t < c + settle))
    const errs = settled.map((r) => ({ t: r.t, e: Math.abs(r.v - this.rpmAt(r.t)), v: r.v, truth: this.rpmAt(r.t) }))
    const maxErr = errs.length ? Math.max(...errs.map((q) => q.e)) : 999
    const peak = Math.max(1, ...this.prof.map((q) => Math.abs(q[1])))
    const first = errs.find((q) => q.e > tol)
    const moving = errs.filter((q) => Math.abs(q.truth) > 1)
    const still = errs.filter((q) => q.truth === 0)
    const metrics = {
      lines: rows.length,
      valued: settled.length,
      maxErr: round(maxErr, 1),
      relErr: round(maxErr / peak, 3),
      signOk: moving.length > 0 && moving.every((q) => Math.sign(q.v) === Math.sign(q.truth)),
      zeroOk: still.every((q) => Math.abs(q.v) < 0.5),
      falseZero: moving.filter((q) => Math.abs(q.v) < 0.5).length,
      firstWrong: first ? round(first.t, 2) : 0,
      lastRpm: rows.length ? rows[rows.length - 1].v : 0,
      edges: this.edges.length,
      counted: this.encCount,
    }
    const truth = {
      rpm: this.prof[this.prof.length - 1][1],
      edgesPerTurn: this.p.mark ? 2 : this.slots * 2,
      tol,
    }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const encoderScene: SceneDef = { kind: 'encoder', sketch: true, create: (ctx: SceneContext) => new EncoderRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
