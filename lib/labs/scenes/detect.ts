/**
 * G02 "Metrics and decisions": an obstacle detector on a robot's camera.
 *
 * Every frame of a recording has a detector score 0…1 ("how sure the model
 * is there is an obstacle") and the true answer, marked by a person. The
 * learner picks what counts as the positive class, the model (the score
 * with a threshold, or a constant answer), the threshold and, for the group
 * check, a separate night threshold. A frame raises an alarm when
 * score ≥ threshold; on an alarm the robot stops. A missed obstacle is a
 * collision (FN), an alarm on a free path a false stop (FP).
 *
 * The recordings are SYNTHETIC and fixed (documented in the lessons):
 *   clip     20 frames, 4 obstacles               (lessons 1–2)
 *   clip2    20 frames, 5 obstacles               (a second clip)
 *   control  100 frames, 10 obstacles: at the threshold 0.40 (A)
 *            TP 9, FP 6, FN 1, TN 84; at 0.70 (B) 7, 1, 3, 89
 *   rare     1000 frames, 5 obstacles
 *   groups   200 frames: 100 day + 100 night, 10 obstacles in each;
 *            at night the camera is darker and scores are lower
 *   tune     the project's tuning recording (100 frames, day + night)
 *   hidden1  hidden checks of the project
 *   hidden2
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, rng, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export interface Frame {
  obstacle: boolean
  score: number
  night: boolean
}

const fr = (obstacle: boolean, score: number, night = false): Frame => ({ obstacle, score, night })

/** Deterministic shuffle so obstacles are spread over the playback. */
function shuffle<T>(a: T[], seed: number): T[] {
  const r = rng(seed)
  const out = a.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
/** `n` low scores of free frames, evenly in [lo, hi]. */
const spread = (n: number, lo: number, hi: number, night = false) => Array.from({ length: n }, (_, i) => fr(false, round(lo + ((hi - lo) * i) / Math.max(1, n - 1), 3), night))

const CONTROL_OBST = [0.95, 0.9, 0.85, 0.8, 0.75, 0.72, 0.71, 0.45, 0.42, 0.3]
const CONTROL_FREE_HIGH = [0.78, 0.66, 0.58, 0.5, 0.47, 0.43, 0.38, 0.33, 0.31, 0.28]

function build(set: string): Frame[] {
  switch (set) {
    case 'clip':
      return shuffle([...[0.92, 0.74, 0.55, 0.35].map((s) => fr(true, s)), fr(false, 0.62), fr(false, 0.41), ...spread(14, 0.02, 0.33)], 5)
    case 'clip2':
      return shuffle([...[0.88, 0.81, 0.6, 0.52, 0.27].map((s) => fr(true, s)), fr(false, 0.71), fr(false, 0.56), fr(false, 0.44), ...spread(12, 0.03, 0.36)], 9)
    case 'control':
      return shuffle([...CONTROL_OBST.map((s, i) => fr(true, s, i % 2 === 1)), ...CONTROL_FREE_HIGH.map((s, i) => fr(false, s, i % 2 === 0)), ...spread(80, 0.01, 0.26).map((f, i) => ({ ...f, night: i % 2 === 1 }))], 17)
    case 'rare':
      return shuffle([...[0.9, 0.8, 0.66, 0.52, 0.31].map((s) => fr(true, s)), ...[0.7, 0.6, 0.55, 0.5, 0.46, 0.44, 0.41, 0.39, 0.37, 0.36].map((s) => fr(false, s)), ...spread(985, 0.01, 0.35)], 21)
    case 'groups': {
      const day = [...[0.95, 0.9, 0.86, 0.8, 0.77, 0.72, 0.69, 0.64, 0.6, 0.57].map((s) => fr(true, s)), ...[0.62, 0.48, 0.44, 0.4].map((s) => fr(false, s)), ...spread(86, 0.01, 0.36)]
      const night = [...[0.7, 0.62, 0.55, 0.48, 0.44, 0.4, 0.36, 0.33, 0.31, 0.29].map((s) => fr(true, s, true)), ...[0.27, 0.24, 0.22].map((s) => fr(false, s, true)), ...spread(87, 0.01, 0.2, true)]
      return shuffle([...day, ...night], 31)
    }
    case 'tune':
    case 'hidden1':
    case 'hidden2': {
      const seed = set === 'tune' ? 41 : set === 'hidden1' ? 43 : 47
      const r = rng(seed)
      const out: Frame[] = []
      const nObst = set === 'hidden2' ? 14 : 12
      for (let i = 0; i < nObst; i++) {
        const night = i % 2 === 1
        // obstacles: day 0.55…0.97, night 0.30…0.75
        out.push(fr(true, round(night ? 0.3 + r() * 0.45 : 0.55 + r() * 0.42, 3), night))
      }
      for (let i = 0; i < 100 - nObst; i++) {
        const night = i % 2 === 1
        const s = Math.pow(r(), 2.2) * (night ? 0.42 : 0.68)
        out.push(fr(false, round(s, 3), night))
      }
      return shuffle(out, seed + 1)
    }
  }
  throw new Error(`detect: unknown recording ${set}`)
}

export interface DetectParams {
  set?: string
  /** Price of a missed obstacle and of a false stop (cost lessons). */
  missCost?: number
  stopCost?: number
  /** Picture: the frame strip with the threshold, or the misses/false-stops curve. */
  view?: 'strip' | 'curve'
}

interface Counts {
  tp: number
  fp: number
  fn: number
  tn: number
}
const ZERO = (): Counts => ({ tp: 0, fp: 0, fn: 0, tn: 0 })
const pct = (a: number, b: number) => (b ? round((100 * a) / b, 1) : 0)

export interface Setup {
  positive: string
  model: string
  thr: number
  thrNight: number
}

export function setupOf(cfg: Config): Setup {
  const thr = Math.max(0, Math.min(1, num(cfg.thr, 0.5)))
  const night = cfg.thrNight === undefined || cfg.thrNight === '' ? thr : Math.max(0, Math.min(1, num(cfg.thrNight, thr)))
  return { positive: text(cfg.positive, 'obstacle'), model: text(cfg.model, 'score'), thr, thrNight: night }
}

/** Does the robot get an alarm (stop) on this frame? */
export function alarm(f: Frame, s: Setup): boolean {
  if (s.model === 'free') return false
  if (s.model === 'stop') return true
  const thr = f.night ? s.thrNight : s.thr
  const sure = f.score >= thr - 1e-9
  // with "free path" as the positive class the detector's yes means "go" — the robot stops on a no
  return s.positive === 'free' ? !sure : sure
}

export function countAll(frames: Frame[], s: Setup, only?: (f: Frame) => boolean): Counts {
  const c = ZERO()
  for (const f of frames) {
    if (only && !only(f)) continue
    const a = alarm(f, s)
    if (f.obstacle) a ? c.tp++ : c.fn++
    else a ? c.fp++ : c.tn++
  }
  return c
}

/** Misses and false stops for every threshold 0, 0.05 … 1 (the curve). */
export function sweep(frames: Frame[], s: Setup) {
  return Array.from({ length: 21 }, (_, i) => {
    const thr = round(i * 0.05, 2)
    const c = countAll(frames, { ...s, model: 'score', positive: 'obstacle', thr, thrNight: thr })
    return { thr, ...c }
  })
}

class DetectRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly frames: Frame[]
  private readonly s: Setup
  private readonly p: DetectParams
  private readonly per: number
  private readonly duration: number
  private shown = 0
  private live = ZERO()
  private firstMiss = -1
  private readonly metrics: Record<string, number | string | boolean> = {}
  private readonly truth: Record<string, number | string | boolean> = {}

  constructor(params: Params, cfg: Config) {
    this.p = params as DetectParams
    this.frames = build(this.p.set ?? 'control')
    this.s = setupOf(cfg)
    this.duration = Math.min(12, Math.max(4, this.frames.length * 0.1))
    this.per = this.duration / this.frames.length
    this.rec.add('score', '', 0.001)
    this.rec.add('thr', '', 0.001)
    this.rec.add('alarm', '', 0.001)
    this.rec.add('obstacle', '', 0.001)

    const c = countAll(this.frames, this.s)
    const n = this.frames.length
    const pos = this.frames.filter((f) => f.obstacle).length
    const missCost = this.p.missCost ?? 10
    const stopCost = this.p.stopCost ?? 1
    const day = countAll(this.frames, this.s, (f) => !f.night)
    const night = countAll(this.frames, this.s, (f) => f.night)
    // what the learner counts with "obstacle" as the positive class
    const curve = sweep(this.frames, this.s)
    const costs = curve.map((q) => q.fn * missCost + q.fp * stopCost)
    const minCost = Math.min(...costs)
    const ok1 = curve.filter((q) => q.fn <= 1)
    const bestFp = ok1.length ? Math.min(...ok1.map((q) => q.fp)) : n
    const zeroMiss = curve.filter((q) => q.fn === 0)
    Object.assign(this.metrics, {
      positiveIsObstacle: this.s.positive === 'obstacle',
      model: this.s.model,
      thr: round(this.s.thr, 2),
      thrNight: round(this.s.thrNight, 2),
      tp: c.tp,
      fp: c.fp,
      fn: c.fn,
      tn: c.tn,
      crashes: c.fn,
      falseStops: c.fp,
      alarms: c.tp + c.fp,
      accuracy: pct(c.tp + c.tn, n),
      precision: pct(c.tp, c.tp + c.fp),
      recall: pct(c.tp, c.tp + c.fn),
      cost: c.fn * missCost + c.fp * stopCost,
      dayRecall: pct(day.tp, day.tp + day.fn),
      nightRecall: pct(night.tp, night.tp + night.fn),
      dayFalse: day.fp,
      nightFalse: night.fp,
    })
    const free = countAll(this.frames, { ...this.s, model: 'free' })
    const a = countAll(this.frames, { positive: 'obstacle', model: 'score', thr: 0.4, thrNight: 0.4 })
    const b = countAll(this.frames, { positive: 'obstacle', model: 'score', thr: 0.7, thrNight: 0.7 })
    Object.assign(this.truth, {
      frames: n,
      positives: pos,
      precision: this.metrics.precision as number,
      recall: this.metrics.recall as number,
      accuracy: this.metrics.accuracy as number,
      negatives: n - pos,
      accFree: pct(free.tn, n),
      minCost,
      bestFp,
      maxThrNoMiss: zeroMiss.length ? Math.max(...zeroMiss.map((q) => q.thr)) : 0,
      precA: pct(a.tp, a.tp + a.fp),
      recA: pct(a.tp, a.tp + a.fn),
      precB: pct(b.tp, b.tp + b.fp),
      recB: pct(b.tp, b.tp + b.fn),
      accA: pct(a.tp + a.tn, n),
      accB: pct(b.tp + b.tn, n),
      ...Object.fromEntries((['tp', 'fp', 'fn', 'tn'] as const).flatMap((k) => [[`${k}A`, a[k]], [`${k}B`, b[k]], [k, c[k]]])),
    })
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    while (this.shown < this.frames.length && (this.shown + 1) * this.per <= next + 1e-9) {
      const f = this.frames[this.shown]
      const a = alarm(f, this.s)
      const t = round((this.shown + 1) * this.per, 3)
      if (f.obstacle) a ? this.live.tp++ : this.live.fn++
      else a ? this.live.fp++ : this.live.tn++
      this.rec.sample('score', t, f.score)
      this.rec.sample('thr', t, f.night ? this.s.thrNight : this.s.thr)
      this.rec.sample('alarm', t, a ? 1 : 0)
      this.rec.sample('obstacle', t, f.obstacle ? 1 : 0)
      if (f.obstacle && !a) {
        if (this.firstMiss < 0) this.firstMiss = this.shown
        this.rec.event({ t, kind: 'crash', src: 'model', value: this.shown + 1 })
      } else if (!f.obstacle && a) this.rec.event({ t, kind: 'false', src: 'model', value: this.shown + 1 })
      this.shown++
    }
    this.t = next
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  private stripItems(): SkItem[] {
    const items: SkItem[] = []
    const cur = this.frames[Math.max(0, this.shown - 1)]
    // the current frame: a road with or without a box, and what the robot did
    items.push(sk.rect(20, 20, 170, 120, { c: 'ink', fill: cur?.night ? 'ink' : 'panel', r: 8, sw: 2, o: cur?.night ? 0.85 : 1 }))
    items.push(sk.poly([60, 140, 90, 60, 120, 60, 150, 140], { closed: true, fill: 'muted', c: 'none', o: 0.35 }))
    if (cur?.obstacle) items.push(sk.rect(92, 72, 26, 22, { fill: 'b', c: 'ink', sw: 1.5 }))
    if (cur) {
      const a = alarm(cur, this.s)
      const tone = cur.obstacle === a ? 'ok' : 'bad'
      items.push(sk.text(105, 160, a ? '@stop' : '@go', { anchor: 'middle', bold: true, c: tone }))
      items.push(sk.text(105, 178, cur.obstacle ? (a ? '@tp' : '@fn') : a ? '@fp' : '@tn', { anchor: 'middle', size: 11, c: tone }))
    }
    // score axis: every shown frame as a dot, obstacles filled
    const X = (s: number) => 230 + s * 380
    items.push(sk.line(230, 120, 610, 120, { c: 'muted' }))
    for (let i = 0; i <= 10; i++) items.push(sk.line(X(i / 10), 116, X(i / 10), 124, { c: 'muted' }), sk.num(X(i / 10), 138, i / 10, 1, undefined, { anchor: 'middle', size: 10, c: 'muted' }))
    items.push(sk.text(420, 156, '@scoreAxis', { anchor: 'middle', size: 11, c: 'muted' }))
    const lim = Math.min(this.shown, 400)
    for (let i = this.shown - lim; i < this.shown; i++) {
      const f = this.frames[i]
      const a = alarm(f, this.s)
      const y = f.obstacle ? 80 - (i % 4) * 7 : 104 - (i % 3) * 5
      items.push(sk.circle(X(f.score), y, f.obstacle ? 5 : 3, { fill: f.obstacle ? (a ? 'ok' : 'bad') : a ? 'warn' : 'muted', c: f.obstacle ? 'ink' : 'none', sw: 1, o: f.obstacle ? 1 : 0.7 }))
    }
    const thrLine = (thr: number, label: string, c: 'accent' | 'd') => [sk.line(X(thr), 40, X(thr), 128, { c, w: 2.5 }), sk.text(X(thr) + 4, 48, label, { size: 11, c, bold: true })]
    if (this.s.model === 'score') {
      items.push(...thrLine(this.s.thr, '@threshold', 'accent'))
      if (Math.abs(this.s.thrNight - this.s.thr) > 1e-9) items.push(...thrLine(this.s.thrNight, '@nightThreshold', 'd'))
    }
    items.push(sk.text(230, 30, '@obstacles', { size: 11, c: 'ink' }), sk.text(230, 196, '@legend', { size: 10, c: 'muted' }))
    // the confusion matrix growing during playback
    const m = this.live
    const cell = (x: number, y: number, n: number, key: string, fill: 'ok' | 'bad' | 'warn' | 'panel') => [sk.rect(x, y, 90, 40, { fill, c: 'ink', sw: 1.5, o: 0.9 }), sk.text(x + 8, y + 16, key, { size: 10 }), sk.num(x + 82, y + 33, n, 0, undefined, { anchor: 'end', bold: true, mono: true })]
    items.push(sk.text(330, 222, '@alarmYes', { anchor: 'middle', size: 11 }), sk.text(420, 222, '@alarmNo', { anchor: 'middle', size: 11 }))
    items.push(sk.text(275, 250, '@isObstacle', { anchor: 'end', size: 11 }), sk.text(275, 290, '@isFree', { anchor: 'end', size: 11 }))
    items.push(...cell(285, 228, m.tp, 'TP', 'ok'), ...cell(375, 228, m.fn, 'FN', 'bad'), ...cell(285, 268, m.fp, 'FP', 'warn'), ...cell(375, 268, m.tn, 'TN', 'panel'))
    return items
  }

  private curveItems(): SkItem[] {
    const items: SkItem[] = []
    const curve = sweep(this.frames, this.s)
    const maxFp = Math.max(1, ...curve.map((q) => q.fp))
    const maxFn = Math.max(1, ...curve.map((q) => q.fn))
    const X = (fp: number) => 60 + (520 * fp) / maxFp
    const Y = (fn: number) => 250 - (200 * fn) / maxFn
    items.push(sk.line(60, 250, 590, 250, { c: 'muted' }), sk.line(60, 40, 60, 250, { c: 'muted' }))
    items.push(sk.text(325, 285, '@falseAxis', { anchor: 'middle', size: 11, c: 'muted' }), sk.text(66, 34, '@missAxis', { size: 11, c: 'muted' }))
    const pts: number[] = []
    for (const q of curve) pts.push(X(q.fp), Y(q.fn))
    items.push(sk.poly(pts, { c: 'a', w: 2 }))
    for (const q of curve) items.push(sk.circle(X(q.fp), Y(q.fn), 3, { fill: 'a', c: 'none' }))
    for (const q of curve.filter((_, i) => i % 4 === 0)) items.push(sk.num(X(q.fp) + 5, Y(q.fn) - 6, q.thr, 2, undefined, { size: 10, c: 'muted' }))
    const c = countAll(this.frames, this.s)
    const prog = Math.min(1, this.t / this.duration)
    items.push(sk.circle(X(c.fp), Y(c.fn), 8 * prog + 2, { fill: 'b', c: 'ink', sw: 2 }))
    return items
  }

  frame() {
    const items = this.p.view === 'curve' ? this.curveItems() : this.stripItems()
    const m = this.live
    return {
      t: this.t,
      line: 0,
      sk: { w: 640, h: 310, items },
      aria: '@scene',
      out: [
        { k: '@frame', v: { n: this.shown } },
        { k: '@crashes', v: { n: m.fn }, tone: m.fn ? ('bad' as const) : undefined },
        { k: '@falseStops', v: { n: m.fp } },
        { k: '@accuracyNow', v: { n: pct(m.tp + m.tn, Math.max(1, this.shown)), d: 1, u: 'pct' } },
      ],
    }
  }

  finish() {
    if (this.firstMiss >= 0) this.metrics.firstMiss = this.firstMiss + 1
    else this.metrics.firstMiss = 0
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.metrics, truth: this.truth, log: [], error: null }
  }
}

export const detectScene: SceneDef = { kind: 'detect', sketch: true, create: (ctx: SceneContext) => new DetectRunner(ctx.params, ctx.config) }
