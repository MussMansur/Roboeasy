/**
 * A09 "Localization on wheels": a two-wheel Uno robot drives a route by
 * wheel angles; its own estimator turns encoder ticks into x, y, θ.
 *
 * The REAL robot (scene params): wheel diameters `dL`, `dR` (mm), track `b`
 * (mm), 360 ticks per wheel turn, optional `slip` [t0, t1, factor] (the
 * wheels turn, the body moves only `factor` of it).
 * The ESTIMATOR (config, what the learner sets): `estDL`, `estDR`, `estB`,
 * `cpr`, `formula` (diff / sum / half), `sign` (ccw / cw), `integ`
 * (start / mid heading), `estDt` (ms), `gyro` (off / on: heading from a gyro
 * with a 0.2 °/s bias), `marker` (off / on: reset x, y at a floor mark),
 * `hold` (off / on: keep the estimated heading on straights), `source`
 * (encoders / truth — the mistake: the simulator's true pose is fed into the
 * calculation; with `noTruth` no such pose exists, as on a real robot).
 * Positive angles are counter-clockwise. A shadow estimator with the nominal
 * values (56 / 56 / 120, 360) gives the "before calibration" error.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

type Seg = ['s', number] | ['t', number] | ['p', number] | ['a', number, number]
export const ROUTES: Record<string, Seg[]> = {
  line: [['s', 1000]],
  long: [['s', 2000]],
  pivot: [['p', 90]],
  mirror: [['p', -90]],
  arc: [['a', 300, 90]],
  circle: [['a', 300, 360]],
  square: [['s', 600], ['t', 90], ['s', 600], ['t', 90], ['s', 600], ['t', 90], ['s', 600], ['t', 90]],
  field: [['s', 800], ['t', 90], ['s', 500], ['a', 250, 90], ['s', 400], ['t', 90], ['s', 300], ['t', -45], ['s', 400]],
}
const NOM = { d: 56, b: 120 }
const CPR = 360
const V = 200

interface Est { x: number; y: number; th: number; tL: number; tR: number }

class OdomRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, unknown>
  private readonly p: Record<string, unknown>
  private readonly segs: Seg[]
  private seg = 0
  private segT = 0
  private segDur = 0
  private dPhi: [number, number] = [0, 0]
  // truth
  private x = 0
  private y = 0
  private th = 0
  private phiL = 0
  private phiR = 0
  private distTrue = 0
  private maxLat = 0
  private gyroTh = 0
  // estimates
  private e: Est = { x: 0, y: 0, th: 0, tL: 0, tR: 0 }
  private raw: Est = { x: 0, y: 0, th: 0, tL: 0, tR: 0 }
  private distEst = 0
  private lastEst = 0
  private markerHit = false
  private readonly marker: [number, number] | null
  private readonly trueP: number[] = [0, 0]
  private readonly estP: number[] = [0, 0]

  constructor(params: Params, cfg: Config) {
    this.p = params as Record<string, unknown>
    this.c = { ...(params as Record<string, unknown>), ...(cfg as Record<string, unknown>) }
    this.segs = ROUTES[text(this.c.route as string) || 'square'] ?? ROUTES.square
    this.marker = (this.p.marker as [number, number]) ?? null
    this.rec.add('estX', 'mm', 0.01)
    this.rec.add('trueX', 'mm', 0.01)
    this.rec.add('headErr', '', 0.01)
    this.startSeg()
  }

  private n(k: string, d: number) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : Number(v)
  }
  private s(k: string, d: string) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : String(v)
  }

  /** Wheel angles (rad) for a segment, from the NOMINAL geometry (what the program commands). */
  private startSeg() {
    const g = this.segs[this.seg]
    if (!g) return
    const r = NOM.d / 2
    const b = NOM.b
    let sL = 0
    let sR = 0
    if (g[0] === 's') sL = sR = g[1]
    else if (g[0] === 't') {
      const a = (g[1] * Math.PI) / 180
      sL = (-a * b) / 2
      sR = (a * b) / 2
    } else if (g[0] === 'p') {
      const a = (g[1] * Math.PI) / 180
      if (a >= 0) sR = a * b
      else sL = -a * b
    } else {
      const a = (g[2] * Math.PI) / 180
      sL = a * (g[1] - b / 2)
      sR = a * (g[1] + b / 2)
    }
    this.dPhi = [sL / r, sR / r]
    this.segDur = Math.max(Math.abs(sL), Math.abs(sR)) / V
    this.segT = 0
  }

  private estimate(E: Est, dL: number, dR: number, b: number, cpr: number, formula: string, sign: number, integ: string, gyro: boolean) {
    const tL = Math.floor((this.phiL / (2 * Math.PI)) * CPR)
    const tR = Math.floor((this.phiR / (2 * Math.PI)) * CPR)
    const sL = ((tL - E.tL) / cpr) * Math.PI * dL
    const sR = ((tR - E.tR) / cpr) * Math.PI * dR
    E.tL = tL
    E.tR = tR
    const dth = formula === 'sum' ? (sR + sL) / b : formula === 'half' ? (sR - sL) / (2 * b) : (sR - sL) / b
    const ds = (sL + sR) / 2
    const th0 = E.th
    E.th = gyro ? this.gyroTh : E.th + sign * dth
    const h = integ === 'mid' ? (th0 + E.th) / 2 : integ === 'none' ? 0 : th0
    E.x += ds * Math.cos(h)
    E.y += ds * Math.sin(h)
    return Math.abs(ds)
  }

  step(): void {
    const dt = 0.01
    const t = round(this.t + dt, 3)
    this.t = t
    const g = this.segs[this.seg]
    if (g) {
      let k = dt / Math.max(dt, this.segDur)
      if (this.segT + dt > this.segDur) k = Math.max(0, (this.segDur - this.segT) / Math.max(dt, this.segDur))
      let dL = this.dPhi[0] * k
      let dR = this.dPhi[1] * k
      if (g[0] === 's' && this.s('hold', 'off') === 'on') {
        // hold the estimated heading of the segment start (0, 90, … from the route)
        const want = this.targetHeading()
        const err = Math.atan2(Math.sin(this.e.th - want), Math.cos(this.e.th - want))
        dL += err * 2 * dt
        dR -= err * 2 * dt
      }
      // the real robot
      const slip = this.p.slip as [number, number, number] | undefined
      const f = slip && t >= slip[0] && t < slip[1] ? slip[2] : 1
      const sL = dL * (Number(this.p.dL ?? 56) / 2) * f
      const sR = dR * (Number(this.p.dR ?? 56) / 2) * f
      const dth = (sR - sL) / Number(this.p.b ?? 120)
      const ds = (sL + sR) / 2
      this.x += ds * Math.cos(this.th + dth / 2)
      this.y += ds * Math.sin(this.th + dth / 2)
      this.th += dth
      this.gyroTh += dth + ((0.2 * Math.PI) / 180) * dt
      this.distTrue += Math.abs(ds)
      this.phiL += dL
      this.phiR += dR
      if (g[0] === 's') this.maxLat = Math.max(this.maxLat, Math.abs(this.lateral()))
      this.segT += dt
      if (this.segT >= this.segDur - 1e-9) {
        this.seg++
        this.startSeg()
      }
    }
    // the estimator, every estDt
    const per = this.n('estDt', 10) / 1000
    if (t - this.lastEst >= per - 1e-9 || !g) {
      this.lastEst = t
      if (this.s('source', 'encoders') === 'truth') {
        if (!this.p.noTruth) this.e = { ...this.e, x: this.x, y: this.y, th: this.th }
      } else {
        this.distEst += this.estimate(this.e, this.n('estDL', this.n('estD', 56)), this.n('estDR', this.n('estD', 56)), this.n('estB', 120), this.n('cpr', 360), this.s('formula', 'diff'), this.s('sign', 'ccw') === 'cw' ? -1 : 1, this.s('integ', 'mid'), this.s('gyro', 'off') === 'on')
      }
      this.estimate(this.raw, NOM.d, NOM.d, NOM.b, CPR, 'diff', 1, 'mid', false)
    }
    if (this.marker && !this.markerHit && Math.hypot(this.x - this.marker[0], this.y - this.marker[1]) < 6 && this.s('marker', 'off') === 'on') {
      this.markerHit = true
      this.e.x = this.marker[0]
      this.e.y = this.marker[1]
      this.rec.event({ t, kind: 'marker', src: 'reset' })
    }
    if (Math.round(t * 100) % 5 === 0) {
      this.trueP.push(round(this.x, 1), round(this.y, 1))
      this.estP.push(round(this.e.x, 1), round(this.e.y, 1))
    }
    this.rec.sample('estX', t, round(this.e.x, 1))
    this.rec.sample('trueX', t, round(this.x, 1))
    this.rec.sample('headErr', t, round(this.headErr(), 2))
    if (!g && t > 0.05) this.done = true
    if (t > 60) this.done = true
  }

  private targetHeading() {
    let a = 0
    for (let i = 0; i < this.seg; i++) {
      const g = this.segs[i]
      if (g[0] === 't' || g[0] === 'p') a += g[1]
      else if (g[0] === 'a') a += g[2]
    }
    return (a * Math.PI) / 180
  }

  private lateral() {
    // offset from the nominal straight line of the current segment
    const h = this.targetHeading()
    return -Math.sin(h) * this.x + Math.cos(h) * this.y - this.lineOffset
  }
  private get lineOffset() {
    return 0
  }

  private headErr() {
    const d = this.e.th - this.th
    return (Math.atan2(Math.sin(d), Math.cos(d)) * 180) / Math.PI
  }

  frame() {
    const items: SkItem[] = []
    const all = [...this.trueP, ...this.estP]
    const xs = all.filter((_, i) => i % 2 === 0)
    const ys = all.filter((_, i) => i % 2 === 1)
    const x0 = Math.min(-100, ...xs) - 60
    const x1 = Math.max(100, ...xs) + 60
    const y0 = Math.min(-100, ...ys) - 60
    const y1 = Math.max(100, ...ys) + 60
    const sc = Math.min(460 / (x1 - x0), 230 / (y1 - y0))
    const X = (x: number) => 20 + (x - x0) * sc
    const Y = (y: number) => 250 - (y - y0) * sc
    // a 100 mm grid
    for (let gx = Math.ceil(x0 / 100) * 100; gx <= x1; gx += 100) items.push(sk.line(X(gx), Y(y0), X(gx), Y(y1), { c: 'muted', w: 0.5 }))
    for (let gy = Math.ceil(y0 / 100) * 100; gy <= y1; gy += 100) items.push(sk.line(X(x0), Y(gy), X(x1), Y(gy), { c: 'muted', w: 0.5 }))
    if (this.marker) items.push(sk.rect(X(this.marker[0]) - 6, Y(this.marker[1]) - 6, 12, 12, { c: 'warn', fill: this.markerHit ? 'warn' : 'none' }))
    const tp = this.trueP.map((v, i) => (i % 2 ? Y(v) : X(v)))
    const ep = this.estP.map((v, i) => (i % 2 ? Y(v) : X(v)))
    if (tp.length >= 4) items.push(sk.poly(tp, { c: 'ink', w: 2 }))
    if (ep.length >= 4) items.push(sk.poly(ep, { c: 'accent', w: 2, dash: true }))
    const arrow = (x: number, y: number, th: number, c: 'ink' | 'accent') => {
      items.push(sk.circle(X(x), Y(y), 6, { fill: c, c: 'ink' }))
      items.push(sk.line(X(x), Y(y), X(x) + 14 * Math.cos(th), Y(y) - 14 * Math.sin(th), { c, w: 2 }))
    }
    arrow(this.x, this.y, this.th, 'ink')
    arrow(this.e.x, this.e.y, this.e.th, 'accent')
    items.push(sk.text(20, 14, '@truth', { size: 10 }))
    items.push(sk.text(140, 14, '@estimate', { size: 10, c: 'accent' }))
    items.push(sk.text(490, 14, { t: '@err', post: ` ${Math.round(Math.hypot(this.e.x - this.x, this.e.y - this.y))} mm` }, { anchor: 'end', size: 10 }))
    return { t: this.t, line: 0, sk: { w: 500, h: 260, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    const deg = (r: number) => round((r * 180) / Math.PI, 2)
    const endErr = Math.hypot(this.e.x - this.x, this.e.y - this.y)
    const rawErr = Math.hypot(this.raw.x - this.x, this.raw.y - this.y)
    const metrics = {
      endErr: round(endErr, 1),
      headErr: round(Math.abs(this.headErr()), 2),
      estTurn: deg(this.e.th),
      trueTurn: deg(this.th),
      estX: round(this.e.x, 1),
      estY: round(this.e.y, 1),
      trueX: round(this.x, 1),
      trueY: round(this.y, 1),
      distEst: round(this.distEst, 1),
      distTrue: round(this.distTrue, 1),
      distErr: round(Math.abs(this.distEst - this.distTrue), 1),
      closureEst: round(Math.hypot(this.e.x, this.e.y), 1),
      closureTrue: round(Math.hypot(this.x, this.y), 1),
      lateral: round(this.maxLat, 1),
      rawErr: round(rawErr, 1),
      markerUsed: this.markerHit,
    }
    const truth = { trueTurn: metrics.trueTurn, trueX: metrics.trueX, trueY: metrics.trueY, distTrue: metrics.distTrue, rawErr: metrics.rawErr, closureTrue: metrics.closureTrue, endErr: metrics.endErr }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: [], error: null }
  }
}

export const odomScene: SceneDef = { kind: 'odom', sketch: true, create: (ctx: SceneContext) => new OdomRunner(ctx.params, ctx.config) }
