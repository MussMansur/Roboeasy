/**
 * G03 "Prediction and regression": the stopping distance of a robot cart.
 *
 * Physics of the bench (a teaching model, stated in the lessons): the cart
 * reacts 0.2 s after the stop command, then brakes with a constant
 * deceleration a = 2 m/s² for 1 kg on a dry floor (the braking force is
 * fixed, so a = 2 / m; on a low-grip floor a = 1.2 m/s²):
 *
 *   d = 0.2·v + v² / (2a)        dry, 1 kg: d = 0.2·v + v²/4
 *
 * so 2 m/s gives 1.4 m and 4 m/s gives 4.8 m (the control experiment).
 *
 * `mode: 'run'` plays one braking from the speed in the config; `mode: 'fit'`
 * fits the learner's model on the training points of a recording and checks
 * it on the test points. Training measurements carry a fixed, seeded error
 * of a few centimetres; the test points of the control set are exact.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, flag, gauss, num, rng, round, text } from '../core'
import { leastSquares, mae } from '../ml'
import { type SkItem, sk } from '../sketch'

export const REACT_S = 0.2
export const decel = (m = 1, grip: 'dry' | 'low' = 'dry') => (grip === 'low' ? 1.2 : 2) / m
export const stopDist = (v: number, m = 1, grip: 'dry' | 'low' = 'dry') => REACT_S * v + (v * v) / (2 * decel(m, grip))

export interface Point {
  /** Speed as written in the log (m/s, or cm/s in the "cm" recording). */
  raw: number
  v: number
  m: number
  d: number
  test: boolean
  outlier?: boolean
}

function points(set: string): Point[] {
  const g = gauss(rng(set.length * 131 + 7))
  const noisy = (v: number, m = 1, grip: 'dry' | 'low' = 'dry', s = 0.02) => round(stopDist(v, m, grip) + g() * s, 2)
  const P = (v: number, d: number, test = false, m = 1): Point => ({ raw: v, v, m, d, test })
  switch (set) {
    case 'base':
    case 'cm':
    case 'outlier': {
      const train = [0.5, 1, 1.5, 2.5, 3, 3.5].map((v) => P(v, noisy(v)))
      const test = [P(2, 1.4, true), P(4, 4.8, true)]
      const out = [...train, ...test]
      if (set === 'outlier') out.push({ ...P(2.75, 4.3), outlier: true })
      if (set === 'cm') return out.map((p) => ({ ...p, raw: round(p.v * 100, 0) }))
      return out
    }
    case 'low':
      return [...[0.5, 1, 1.5, 2.5, 3, 3.5].map((v) => P(v, noisy(v, 1, 'low'))), P(2, round(stopDist(2, 1, 'low'), 2), true), P(4, round(stopDist(4, 1, 'low'), 2), true)]
    case 'cm2':
      return points('new').map((p) => ({ ...p, raw: round(p.v * 100, 0) }))
    case 'new':
      return [...[0.5, 1, 1.5, 2.5, 3, 3.5].map((v) => P(v, noisy(v))), ...[1.25, 2.75, 3.75, 4.5].map((v) => P(v, round(stopDist(v), 2), true))]
    case 'mass': {
      const train: Point[] = []
      for (const m of [1, 2]) for (const v of [1, 2, 3]) train.push(P(v, noisy(v, m), false, m))
      train.push(P(0.5, noisy(0.5, 1.5), false, 1.5), P(2.5, noisy(2.5, 3), false, 3))
      const test = ([[2.5, 1.5], [3.5, 2], [1.5, 2.5], [3, 3]] as const).map(([v, m]) => P(v, round(stopDist(v, m), 2), true, m))
      return [...train, ...test]
    }
    case 'deg': {
      const train = [0.5, 1, 1.5, 2, 2.5, 3].map((v) => P(v, noisy(v, 1, 'dry', 0.15)))
      const test = [0.75, 1.75, 2.75, 3.25].map((v) => P(v, round(stopDist(v), 2), true))
      return [...train, ...test]
    }
    case 'wide':
      return [...[0.5, 1, 1.5, 2, 2.5, 3].map((v) => P(v, noisy(v))), ...[5, 6].map((v) => P(v, round(stopDist(v), 2), true))]
  }
  throw new Error(`brake: unknown recording ${set}`)
}

export interface BrakeParams {
  mode?: 'run' | 'fit'
  set?: string
  /** Model used when the lab has no model control. */
  model?: string
  /** run mode: mass and floor. */
  m?: number
  grip?: 'dry' | 'low'
  /** Show residual segments of the training points. */
  residuals?: boolean
  /** Shade ± test MAE around the curve and mark the training range. */
  band?: boolean
}

type Model = { pred: (p: { v: number; m: number }) => number; coef: number[]; feats: string[] } | null

function features(cfg: Config, model: string): string[] {
  if (model === 'quad') return ['v', 'v2']
  if (model === 'fitline') return ['v']
  if (model === 'poly') return Array.from({ length: Math.max(1, Math.min(7, Math.round(num(cfg.deg, 2)))) }, (_, i) => `x${i + 1}`)
  if (model === 'feat') return ['fV', 'fV2', 'fM', 'fV2M'].filter((k) => flag(cfg[k], k === 'fV' || k === 'fV2')).map((k) => ({ fV: 'v', fV2: 'v2', fM: 'm', fV2M: 'v2m' })[k as 'fV'])
  return []
}
function featValue(f: string, p: { v: number; m: number }): number {
  if (f === 'v') return p.v
  if (f === 'v2') return p.v * p.v
  if (f === 'm') return p.m
  if (f === 'v2m') return p.v * p.v * p.m
  return Math.pow(p.v / 4, Number(f.slice(1)))
}

export function fitModel(cfg: Config, train: { v: number; m: number; d: number }[]): Model {
  const model = text(cfg.model, 'mean')
  if (model === 'mean') {
    const mean = train.reduce((s, p) => s + p.d, 0) / Math.max(1, train.length)
    return { pred: () => mean, coef: [mean], feats: [] }
  }
  if (model === 'line0') {
    const k = num(cfg.k, 1)
    return { pred: (p) => k * p.v, coef: [0, k], feats: ['v'] }
  }
  if (model === 'line') {
    const k = num(cfg.k, 1)
    const b = num(cfg.b, 0)
    return { pred: (p) => k * p.v + b, coef: [b, k], feats: ['v'] }
  }
  const feats = features(cfg, model)
  const X = train.map((p) => [1, ...feats.map((f) => featValue(f, p))])
  const w = leastSquares(X, train.map((p) => p.d), model === 'poly' ? 1e-9 : 0)
  if (!w) return null
  return { pred: (p) => w[0] + feats.reduce((s, f, i) => s + w[i + 1] * featValue(f, p), 0), coef: w, feats }
}

class BrakeRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly p: BrakeParams
  private readonly duration: number
  private readonly metrics: Record<string, number | string | boolean> = {}
  private readonly truth: Record<string, number | string | boolean> = {}
  // run mode
  private readonly v0: number
  private readonly a: number
  // fit mode
  private readonly pts: Point[] = []
  private readonly used: Point[] = []
  private readonly model: Model = null
  private readonly vMax: number = 4

  constructor(params: Params, cfg: Config) {
    this.p = params as BrakeParams
    const p = this.p
    if ((p.mode ?? 'fit') === 'run') {
      this.v0 = Math.max(0.1, Math.min(5, num(cfg.v, 2)))
      this.a = decel(p.m ?? 1, p.grip ?? 'dry')
      const d = REACT_S * this.v0 + (this.v0 * this.v0) / (2 * this.a)
      this.duration = REACT_S + this.v0 / this.a + 0.5
      this.rec.add('x', 'm', 0.01)
      this.rec.add('speed', 'm/s', 0.01)
      Object.assign(this.metrics, { v: round(this.v0, 2), dist: round(d, 2), react: round(REACT_S * this.v0, 2), brakeDist: round(d - REACT_S * this.v0, 2) })
      Object.assign(this.truth, { d2: round(stopDist(2, p.m, p.grip), 2), d4: round(stopDist(4, p.m, p.grip), 2), dist: round(d, 2) })
      return
    }
    this.v0 = 0
    this.a = 0
    const set = p.set ?? 'base'
    const unit = text(cfg.speedUnit, 'ms')
    this.pts = points(set).map((q) => ({ ...q, v: unit === 'cms' ? q.raw / 100 : q.raw }))
    const drop = flag(cfg.dropOutlier, false)
    this.used = this.pts.filter((q) => !q.test && !(drop && q.outlier))
    const test = this.pts.filter((q) => q.test)
    this.model = fitModel({ model: p.model ?? 'mean', ...cfg }, this.used)
    const pred = (q: { v: number; m: number }) => (this.model ? this.model.pred(q) : NaN)
    const res = this.used.map((q) => q.d - pred(q))
    const trainMae = mae(this.used.map((q) => q.d), this.used.map(pred))
    const testMae = mae(test.map((q) => q.d), test.map(pred))
    const vTrainMax = Math.max(...this.used.map((q) => q.v))
    this.vMax = Math.max(4, ...this.pts.map((q) => q.v)) * 1.05
    this.duration = 3
    // sign pattern of residuals by speed: ends above the line, middle below → a curve is missing
    const sorted = this.used.filter((q) => !q.outlier).map((q) => ({ v: q.v, r: q.d - pred(q) })).sort((x, y) => x.v - y.v)
    const ends = sorted.length >= 3 ? (sorted[0].r + sorted[sorted.length - 1].r) / 2 : 0
    const middle = sorted.length >= 3 ? sorted.slice(1, -1).reduce((s, q) => s + q.r, 0) / (sorted.length - 2) : 0
    const maxErr = Math.max(0, ...test.map((q) => Math.abs(q.d - pred(q))))
    const at = (v: number, m = 1) => round(pred({ v, m }), 2)
    const worst = test.reduce((w, q) => (Math.abs(q.d - pred(q)) > Math.abs(w.d - pred(w)) ? q : w), test[0])
    const ols = (() => {
      const xs = this.used.map((q) => q.v)
      const ys = this.used.map((q) => q.d)
      const k0 = xs.reduce((s, x, i) => s + x * ys[i], 0) / xs.reduce((s, x) => s + x * x, 0)
      return { k0, mae0: mae(ys, xs.map((x) => k0 * x)) }
    })()
    const askMae = (Math.abs(at(2) - 1.4) + Math.abs(at(4) - 4.8)) / 2
    const other = (model: string) => {
      const fm = fitModel({ model }, this.used)
      return fm ? round(mae(test.map((q) => q.d), test.map((q) => fm.pred(q))), 3) : -1
    }
    Object.assign(this.metrics, {
      model: text(cfg.model, p.model ?? 'mean'),
      askMae: round(askMae, 3),
      fitted: this.model !== null,
      trainMae: round(trainMae, 3),
      testMae: round(testMae, 3),
      maxTestErr: round(maxErr, 3),
      pred2: at(2),
      pred4: at(4),
      predWorst: worst ? at(worst.v, worst.m) : 0,
      k: round(this.model?.coef[1] ?? 0, 3),
      b: round(this.model?.coef[0] ?? 0, 3),
      curve: round(ends - middle, 3),
      curved: ends - middle > 0.05,
      outlierUsed: this.used.some((q) => q.outlier),
      maxResidual: round(Math.max(0, ...res.map(Math.abs)), 2),
      deg: Math.round(num(cfg.deg, 2)),
      nFeatures: this.model?.feats.length ?? 0,
      vTrainMax: round(vTrainMax, 2),
      speedUnit: unit,
    })
    const mean = this.used.reduce((s, q) => s + q.d, 0) / Math.max(1, this.used.length)
    Object.assign(this.truth, {
      d2: 1.4,
      d4: 4.8,
      testMae: round(testMae, 3),
      trainMae: round(trainMae, 3),
      mean: round(mean, 2),
      meanErr4: round(Math.abs(4.8 - mean), 2),
      k0: round(ols.k0, 2),
      mae0: round(ols.mae0, 3),
      vTrainMax: round(vTrainMax, 2),
      outlierV: this.pts.find((q) => q.outlier)?.v ?? 0,
      pattern: ends - middle > 0.05 ? 'curve' : 'random',
      askMae: round(askMae, 3),
      maeLine: other('fitline'),
      maeQuad: other('quad'),
      unitK: 's',
      b: round(this.model?.coef[0] ?? 0, 3),
      train5: (() => {
        const fm = fitModel({ model: 'poly', deg: 5 }, this.used)
        return fm ? round(mae(this.used.map((q) => q.d), this.used.map((q) => fm.pred(q))), 3) : -1
      })(),
      worstV: worst ? worst.v : 0,
      worstD: worst ? worst.d : 0,
    })
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    if ((this.p.mode ?? 'fit') === 'run') {
      const { x, s } = this.kin(next)
      this.rec.sample('x', next, round(x, 3))
      this.rec.sample('speed', next, round(s, 3))
    }
    this.t = next
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  private kin(t: number) {
    if (t <= REACT_S) return { x: this.v0 * t, s: this.v0 }
    const tb = Math.min(t - REACT_S, this.v0 / this.a)
    return { x: this.v0 * REACT_S + this.v0 * tb - (this.a * tb * tb) / 2, s: Math.max(0, this.v0 - this.a * tb) }
  }

  private runItems(): SkItem[] {
    const { x, s } = this.kin(this.t)
    const total = Number(this.metrics.dist)
    const scale = 520 / Math.max(6, Math.ceil(total))
    const X = (m: number) => 60 + m * scale
    const items: SkItem[] = [sk.line(40, 150, 610, 150, { c: 'ink', w: 2 })]
    for (let m = 0; m <= Math.max(6, Math.ceil(total)); m++) items.push(sk.line(X(m), 150, X(m), 158, { c: 'muted' }), sk.num(X(m), 174, m, 0, 'm', { anchor: 'middle', size: 10, c: 'muted' }))
    const react = REACT_S * this.v0
    items.push(sk.rect(X(0), 160, react * scale, 10, { fill: 'warn', o: 0.6 }), sk.rect(X(react), 160, (total - react) * scale, 10, { fill: 'bad', o: 0.35 }))
    items.push(sk.text(X(0), 196, '@reaction', { size: 11, c: 'warn' }), sk.text(X(react) + 4, 212, '@braking', { size: 11, c: 'bad' }))
    // the cart
    items.push(sk.rect(X(x) - 34, 112, 34, 26, { fill: 'a', c: 'ink', r: 5, sw: 2 }), sk.circle(X(x) - 26, 142, 7, { fill: 'ink' }), sk.circle(X(x) - 8, 142, 7, { fill: 'ink' }))
    if (this.t >= REACT_S) items.push(sk.line(X(react), 100, X(react), 150, { c: 'warn', dash: true }))
    if (s === 0) items.push(sk.line(X(total), 90, X(total), 150, { c: 'bad', w: 2 }), sk.text(X(total), 84, { n: total, d: 2, u: 'm' }, { anchor: 'middle', bold: true }))
    items.push(sk.text(40, 40, '@speedNow', { size: 13 }), sk.text(150, 40, { n: s, d: 2, u: 'm/s' }, { size: 13, bold: true, mono: true }))
    return items
  }

  private fitItems(): SkItem[] {
    const items: SkItem[] = []
    const W = 520
    const H = 230
    const x0 = 60
    const y0 = 260
    const yMax = Math.max(6, ...this.pts.map((q) => q.d)) * 1.05
    const X = (v: number) => x0 + (v / this.vMax) * W
    const Y = (d: number) => y0 - (Math.max(-0.5, Math.min(yMax * 1.2, d)) / yMax) * H
    items.push(sk.line(x0, y0, x0 + W, y0, { c: 'muted' }), sk.line(x0, y0, x0, y0 - H, { c: 'muted' }))
    for (let v = 0; v <= this.vMax; v += 1) items.push(sk.num(X(v), y0 + 16, v, 0, undefined, { anchor: 'middle', size: 10, c: 'muted' }))
    for (let d = 0; d <= yMax; d += yMax > 12 ? 4 : 2) items.push(sk.num(x0 - 8, Y(d) + 4, d, 0, undefined, { anchor: 'end', size: 10, c: 'muted' }))
    items.push(sk.text(x0 + W, y0 + 32, '@speedAxis', { anchor: 'end', size: 11, c: 'muted' }), sk.text(x0 + 4, y0 - H - 8, '@distAxis', { size: 11, c: 'muted' }))
    const vTrainMax = Number(this.metrics.vTrainMax)
    const testMae = Number(this.metrics.testMae)
    if (this.p.band) items.push(sk.rect(X(vTrainMax), y0 - H, X(this.vMax) - X(vTrainMax), H, { fill: 'warn', o: 0.12 }), sk.text(X(vTrainMax) + 4, y0 - H + 14, '@outside', { size: 10, c: 'warn' }))
    const prog = Math.min(1, this.t / 1.5)
    if (this.model) {
      const pts: number[] = []
      const up: number[] = []
      const dn: number[] = []
      const n = 80
      for (let i = 0; i <= n * prog; i++) {
        const v = (i / n) * this.vMax
        const d = this.model.pred({ v, m: 1 })
        pts.push(X(v), Y(d))
        up.push(X(v), Y(d + testMae))
        dn.push(X(v), Y(d - testMae))
      }
      if (this.p.band && testMae > 0) items.push(sk.poly(up, { c: 'd', dash: true, w: 1 }), sk.poly(dn, { c: 'd', dash: true, w: 1 }))
      items.push(sk.poly(pts, { c: 'accent', w: 2.5 }))
    }
    for (const q of this.pts) {
      const isTest = q.test
      if (this.p.residuals && !isTest && this.model) items.push(sk.line(X(q.v), Y(q.d), X(q.v), Y(this.model.pred(q)), { c: 'bad', w: 1.5 }))
      const dropped = !isTest && !this.used.includes(q)
      items.push(sk.circle(X(q.v), Y(q.d), isTest ? 6 : 4.5, { fill: isTest ? 'bg' : dropped ? 'muted' : q.outlier ? 'warn' : 'a', c: isTest ? 'b' : 'ink', sw: isTest ? 2.5 : 1 }))
    }
    items.push(sk.text(x0 + 10, 22, '@legendFit', { size: 10, c: 'muted' }))
    return items
  }

  frame() {
    const run = (this.p.mode ?? 'fit') === 'run'
    const items = run ? this.runItems() : this.fitItems()
    const out = run
      ? [
          { k: '@speedNow', v: { n: this.kin(this.t).s, d: 2, u: 'm/s' } },
          { k: '@path', v: { n: this.kin(this.t).x, d: 2, u: 'm' } },
        ]
      : [
          { k: '@trainMae', v: { n: Number(this.metrics.trainMae), d: 3, u: 'm' } },
          { k: '@testMae', v: { n: Number(this.metrics.testMae), d: 3, u: 'm' } },
          { k: '@pred4', v: { n: Number(this.metrics.pred4), d: 2, u: 'm' } },
        ]
    return { t: this.t, line: 0, sk: { w: 640, h: 300, items }, aria: '@scene', out }
  }

  finish() {
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.metrics, truth: this.truth, log: [], error: null }
  }
}

export const brakeScene: SceneDef = { kind: 'brake', sketch: true, create: (ctx: SceneContext) => new BrakeRunner(ctx.params, ctx.config) }
