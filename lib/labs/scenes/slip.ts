/**
 * G01 "Machine learning on telemetry": the log of a small robot cart.
 * Every ride is 60 samples at 10 Hz (6 s) of two speeds in mm/s: the wheel
 * rim speed (from the encoder) and the body speed (an independent optical
 * sensor looking at the floor). Each sample carries its true state: stop,
 * drive, slip (the wheel spins faster than the body moves) or push (the
 * body is pushed while the wheels stand).
 *
 * The data are SYNTHETIC: segments with linear speed ramps and seeded noise,
 * the same numbers every time (the seed belongs to the ride, not to the run).
 * Rides: A carpet, B tile, C polished floor, D a second polished floor ride
 * (the hidden check of the module).
 *
 * The learner's pipeline (config) is applied for real: missing samples,
 * the stop rule, windows over the raw signal, features, the split (by whole
 * rides or by shuffled windows), a threshold rule or k nearest neighbours
 * with scaling fitted on the training part. The run plays back the test
 * ride sample by sample; checks read the finished counts.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, flag, gauss, num, rng, round, text } from '../core'
import { type Scaler, confusion, fitScaler, knn, ratios } from '../ml'
import { type SkItem, type Sketch, ax, axes, sk } from '../sketch'

export const RIDE_HZ = 10
export type State = 'stop' | 'drive' | 'slip' | 'push'
type Seg = [State, number, number, number, number, number] // state, n, wheel from, wheel to, body from, body to

/** The rides of the module (synthetic, documented in the lesson texts). */
export const RIDES: Record<string, { floor: string; seed: number; segs: Seg[] }> = {
  A: { floor: 'carpet', seed: 11, segs: [['stop', 6, 0, 0, 0, 0], ['drive', 10, 0, 300, 0, 295], ['drive', 10, 300, 300, 295, 295], ['slip', 6, 520, 520, 120, 120], ['drive', 10, 300, 300, 295, 295], ['drive', 8, 300, 0, 295, 0], ['stop', 10, 0, 0, 0, 0]] },
  B: { floor: 'tile', seed: 23, segs: [['stop', 3, 0, 0, 0, 0], ['slip', 3, 180, 180, 0, 0], ['drive', 7, 0, 250, 0, 246], ['slip', 5, 450, 450, 100, 100], ['drive', 8, 250, 250, 246, 246], ['drive', 6, 250, 0, 246, 0], ['push', 6, 0, 0, 140, 140], ['stop', 6, 0, 0, 0, 0], ['drive', 6, 0, 200, 0, 197], ['slip', 4, 400, 400, 90, 90], ['drive', 6, 200, 0, 197, 0]] },
  C: { floor: 'polished', seed: 37, segs: [['stop', 5, 0, 0, 0, 0], ['drive', 8, 0, 300, 0, 294], ['slip', 6, 380, 380, 230, 230], ['drive', 8, 300, 300, 294, 294], ['slip', 6, 340, 340, 200, 200], ['drive', 8, 300, 0, 294, 0], ['stop', 6, 0, 0, 0, 0], ['drive', 5, 0, 200, 0, 196], ['slip', 4, 300, 300, 170, 170], ['drive', 4, 200, 0, 196, 0]] },
  D: { floor: 'polished', seed: 41, segs: [['stop', 4, 0, 0, 0, 0], ['drive', 7, 0, 260, 0, 255], ['slip', 5, 360, 360, 215, 215], ['drive', 9, 260, 260, 255, 255], ['slip', 5, 320, 320, 190, 190], ['drive', 7, 260, 0, 255, 0], ['stop', 6, 0, 0, 0, 0], ['drive', 6, 0, 240, 0, 235], ['slip', 5, 330, 330, 185, 185], ['drive', 6, 240, 0, 235, 0]] },
}

export interface Sample {
  i: number
  t: number
  wheel: number | null
  body: number | null
  state: State
}

/** One ride as logged: 60 samples; `gaps` are indices where the body sensor sent nothing. */
export function ride(id: string, gaps: number[] = []): Sample[] {
  const r = RIDES[id]
  const g = gauss(rng(r.seed))
  const out: Sample[] = []
  for (const [state, n, w0, w1, b0, b1] of r.segs)
    for (let j = 0; j < n; j++) {
      const f = n > 1 ? j / (n - 1) : 0
      const i = out.length
      let wheel = w0 + (w1 - w0) * f
      let body = b0 + (b1 - b0) * f
      if (state === 'stop') {
        wheel = 0
        body = g() * 2
      } else if (state === 'push') {
        wheel = 0
        body += g() * 8
      } else if (state === 'slip') {
        wheel += g() * 30
        body += g() * 15
      } else {
        wheel += wheel > 0 ? g() * 8 : 0
        body += body > 0 ? g() * 8 : 0
      }
      out.push({ i, t: round(i / RIDE_HZ, 1), wheel: Math.round(wheel), body: gaps.includes(i) ? null : Math.round(body), state })
    }
  return out
}

export interface SlipParams {
  /** Rides used for training and the one checked (by id). */
  rides?: string[]
  test?: string
  /** Missing body samples per ride. */
  gaps?: Record<string, number[]>
  /** What the picture shows: 'table' (rows), 'scatter' (feature space), 'rule' (threshold), 'split' (which windows go where). */
  view?: string
  /** The query row of the kNN lesson (index in the test ride). */
  query?: number
  /** A training ride the learner keeps for checking (split by rides). */
  hold?: string
}

const EPS = 20 // mm/s: "practically zero" for the stop rule

/** The label a stop rule gives a sample (the learner's rule, not the truth). */
export function stopRuleLabel(s: Sample, rule: string): State {
  const w0 = s.wheel !== null && Math.abs(s.wheel) < EPS
  const b0 = s.body !== null && Math.abs(s.body) < EPS
  const isStop = rule === 'wheel0' ? w0 : rule === 'body0' ? b0 : w0 && b0
  return isStop ? 'stop' : s.state === 'stop' ? 'drive' : s.state
}

interface Win {
  ride: string
  from: number
  to: number
  x: number[]
  slip: boolean
  state: State
}

/** Cleans a ride as the learner chose: fill gaps with 0, hold the previous value, or drop the row. */
export function clean(samples: Sample[], missing: string): Sample[] {
  if (missing === 'drop') return samples.filter((s) => s.body !== null && s.wheel !== null)
  let prev = 0
  return samples.map((s) => {
    if (s.body === null) return { ...s, body: missing === 'zero' ? 0 : prev }
    prev = s.body
    return s
  })
}

/** Features of one window, recomputed from the raw samples. */
export function features(win: Sample[], feat: string): number[] {
  const mw = win.reduce((a, s) => a + (s.wheel ?? 0), 0) / win.length
  const mb = win.reduce((a, s) => a + (s.body ?? 0), 0) / win.length
  if (feat === 'diff') return [mw - mb]
  if (feat === 'ratio') return [mw > EPS ? (mw - mb) / mw : 0]
  if (feat === 'wheel') return [mw]
  return [mw, mb]
}

export function windows(id: string, samples: Sample[], w: number, stride: number, feat: string): Win[] {
  const out: Win[] = []
  for (let from = 0; from + w <= samples.length; from += stride) {
    const win = samples.slice(from, from + w)
    const slips = win.filter((s) => s.state === 'slip').length
    const states = win.map((s) => s.state)
    const state = slips * 2 >= w ? 'slip' : (['stop', 'push', 'drive'] as State[]).reduce((best, c) => (states.filter((x) => x === c).length > states.filter((x) => x === best).length ? c : best), 'drive' as State)
    out.push({ ride: id, from: win[0].i, to: win[win.length - 1].i, x: features(win, feat), slip: slips * 2 >= w, state })
  }
  return out
}

/** A deterministic shuffle (the "random split" of windows). */
function shuffled<T>(xs: T[], seed: number): T[] {
  const r = rng(seed)
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export interface Pipeline {
  win: number
  stride: number
  feat: string
  split: string
  method: string
  k: number
  thr: number
  norm: boolean
  missing: string
  train: string[]
}

/** Settings a lesson fixes in the scene (not learner controls); the learner's controls override them. */
const SETTINGS = ['win', 'stride', 'feat', 'split', 'method', 'k', 'thr', 'share', 'norm', 'missing', 'addC', 'row', 'stopRule'] as const

export function settingsOf(params: Params, cfg: Config): Config {
  const out: Config = {}
  for (const k of SETTINGS) if (params[k] !== undefined) out[k] = params[k] as Config[string]
  return { ...out, ...cfg }
}

export function pipelineOf(cfg: Config, p: SlipParams): Pipeline {
  const feat = text(cfg.feat, 'raw')
  return {
    win: Math.max(1, Math.round(num(cfg.win, 3))),
    stride: Math.max(1, Math.round(num(cfg.stride, 3))),
    feat,
    split: text(cfg.split, 'ride'),
    method: text(cfg.method, 'knn'),
    k: Math.max(1, Math.round(num(cfg.k, 3))),
    // The share has no unit: its own threshold (0…1); speeds use mm/s.
    thr: feat === 'ratio' ? num(cfg.share, 0.2) : num(cfg.thr, 200),
    norm: flag(cfg.norm, true),
    missing: text(cfg.missing, 'hold'),
    train: [...(p.rides ?? ['A', 'B']), ...(flag(cfg.addC, false) ? ['C'] : [])].filter((x, i, a) => a.indexOf(x) === i && x !== (p.test ?? 'D')),
  }
}

interface Model {
  predict(x: number[]): { slip: boolean; res?: ReturnType<typeof knn> }
}

function fit(train: Win[], pl: Pipeline): { model: Model; scaler: Scaler | undefined } {
  if (pl.method === 'rule') {
    // The threshold rule looks at wheel − body only, whatever features were chosen.
    return { model: { predict: (x) => ({ slip: (x.length >= 2 ? x[0] - x[1] : x[0]) > pl.thr }) }, scaler: undefined }
  }
  const scaler = pl.norm && train.length ? fitScaler(train.map((w) => w.x)) : undefined
  const rows = train.map((w) => ({ x: w.x, y: w.slip ? 'slip' : 'other' }))
  return {
    model: {
      predict: (x) => {
        if (!rows.length) return { slip: false }
        const res = knn(rows, x, pl.k, scaler)
        return { slip: res.label === 'slip', res }
      },
    },
    scaler,
  }
}

/** Accuracy of slip detection on windows, the learner's way of testing. */
function score(model: Model, test: Win[]) {
  const pred = test.map((w) => model.predict(w.x).slip)
  const c = confusion(
    test.map((w) => w.slip),
    pred,
  )
  return { c, ...ratios(c), pred }
}

/** Validation accuracy of k by leaving one training ride out (never touches the test ride). */
export function validate(pl: Pipeline, data: Record<string, Sample[]>, k: number): number {
  let ok = 0
  let n = 0
  for (const out of pl.train) {
    const tr = pl.train.filter((r) => r !== out).flatMap((r) => windows(r, data[r], pl.win, pl.stride, pl.feat))
    const te = windows(out, data[out], pl.win, pl.stride, pl.feat)
    if (!tr.length) continue
    const { model } = fit(tr, { ...pl, k })
    for (const w of te) {
      n++
      if (model.predict(w.x).slip === w.slip) ok++
    }
  }
  return n ? ok / n : 0
}

class SlipRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly p: SlipParams
  private readonly pl: Pipeline
  private readonly testRide: Sample[]
  private readonly testWins: Win[]
  private readonly pred: boolean[]
  private readonly train: Win[]
  private readonly metrics: Record<string, number | string | boolean> = {}
  private readonly truth: Record<string, number | string | boolean | number[]> = {}
  private readonly duration: number
  private readonly base: Sketch
  private readonly model: Model
  private readonly scaler: Scaler | undefined
  private readonly query: number
  private shownMiss = 0

  constructor(params: Params, config: Config) {
    const cfg = settingsOf(params, config)
    this.p = params as SlipParams
    const p = this.p
    const pl = (this.pl = pipelineOf(cfg, p))
    const test = p.test ?? 'D'
    const raw: Record<string, Sample[]> = {}
    for (const id of Object.keys(RIDES)) raw[id] = ride(id, p.gaps?.[id] ?? [])
    const stopRule = text(cfg.stopRule, 'both0')
    const data: Record<string, Sample[]> = {}
    for (const id of Object.keys(raw)) data[id] = clean(raw[id], pl.missing).map((s) => ({ ...s, state: stopRuleLabel(s, stopRule) }))

    // ── The learner's split ────────────────────────────────────────────
    // Training rides minus the learner's check ride (`hold`); the hidden ride `test` is never in the pool.
    const hold = p.hold && pl.train.includes(p.hold) ? p.hold : null
    let trainW: Win[]
    let testW: Win[]
    if (pl.split === 'random') {
      // Windows of every ride are cut first and shuffled: overlapping copies land on both sides.
      const all = shuffled(pl.train.flatMap((r) => windows(r, data[r], pl.win, pl.stride, pl.feat)), 7)
      const cut = Math.round(all.length * 0.7)
      trainW = all.slice(0, cut)
      testW = all.slice(cut)
    } else {
      trainW = pl.train.filter((r) => r !== hold).flatMap((r) => windows(r, data[r], pl.win, pl.stride, pl.feat))
      testW = windows(hold ?? test, data[hold ?? test], pl.win, pl.win, pl.feat)
    }
    this.train = trainW
    const { model, scaler } = fit(trainW, pl)
    this.model = model
    this.scaler = scaler
    const reported = score(model, testW)
    // Leak: test windows sharing samples with a training window of the same ride.
    const leak = testW.filter((w) => trainW.some((u) => u.ride === w.ride && u.from <= w.to && w.from <= u.to)).length

    // ── The truth: the whole hidden ride, cut after the split ─────────
    this.testRide = data[test]
    this.testWins = windows(test, data[test], pl.win, 1, pl.feat)
    const hiddenW = windows(test, data[test], pl.win, pl.win, pl.feat)
    const hidden = score(model, hiddenW)
    // Alarms that exist only because of the gaps: the same pipeline on the same ride without gaps does not raise them.
    const whole = clean(ride(test), pl.missing).map((x) => ({ ...x, state: stopRuleLabel(x, stopRule) }))
    const wholeW = windows(test, whole, pl.win, pl.win, pl.feat)
    const gapAlarms = hiddenW.filter((w, j) => hidden.pred[j] && !w.slip && !wholeW.some((u) => u.from === w.from && model.predict(u.x).slip)).length
    // Per-sample prediction for the playback: the window ending at each sample.
    this.pred = this.testRide.map((s, idx) => {
      const w = this.testWins.find((x) => x.to === s.i) ?? (idx < pl.win ? this.testWins[0] : undefined)
      return w ? model.predict(w.x).slip : false
    })

    // ── Facts of the raw log (for reading and labelling lessons) ──────
    const q = Math.max(0, Math.min(59, Math.round(num(cfg.row, p.query ?? 25))))
    this.query = q
    const qs = raw[test][q]
    // At rest: both true speeds practically zero (a stop, or the very ends of a speed ramp).
    const atRest = (x: Sample) => x.state === 'stop' || (x.state === 'drive' && Math.abs(x.wheel ?? 0) < EPS && x.body !== null && Math.abs(x.body) < EPS)
    const trueStops = raw[test].filter(atRest).length
    const labelled = data[test].filter((s) => s.state === 'stop').length
    // Stops that exist only because a missing sample became 0.
    const fakeStops = data[test].filter((s) => s.state === 'stop' && raw[test].find((r) => r.i === s.i)?.body === null).length
    const wrongStops = data[test].filter((s) => (s.state === 'stop') !== atRest(raw[test].find((r) => r.i === s.i)!)).length
    const ks = [1, 3, 5, 7, 9]
    const val = ks.map((k) => validate(pl, data, k))
    const bestK = ks[val.indexOf(Math.max(...val))]
    const qWin = this.testWins.find((w) => w.to === q) ?? this.testWins[0]
    const qRes = qWin ? model.predict(qWin.x).res : undefined
    const nearestWith = (norm: boolean) => {
      const res = qWin ? fit(trainW, { ...pl, method: 'knn', norm }).model.predict(qWin.x).res : undefined
      return res ? round(res.neighbors[0].dist, 2) : 0
    }
    const nearestRaw = nearestWith(false)
    const nearestScaled = nearestWith(true)

    // Both methods on the same hidden windows with the learner's other settings (for the comparison lesson).
    const ruleRes = score(fit(trainW, { ...pl, method: 'rule' }).model, hiddenW)
    const knnRes = score(fit(trainW, { ...pl, method: 'knn' }).model, hiddenW)
    const better = ruleRes.c.fn === knnRes.c.fn ? 'tie' : ruleRes.c.fn < knnRes.c.fn ? 'rule' : 'knn'
    // The longest window (1…8) with no missed slip on the hidden ride, other settings unchanged.
    let maxCleanWin = 0
    for (let w = 1; w <= 8; w++) {
      const tw = pl.train.filter((r) => r !== hold).flatMap((r) => windows(r, data[r], w, Math.min(pl.stride, w), pl.feat))
      const hw = windows(test, data[test], w, w, pl.feat)
      if (score(fit(tw, { ...pl, win: w }).model, hw).c.fn === 0) maxCleanWin = w
    }
    // How much the shuffled split inflates the learner's check (percentage points).
    const accOf = (split: string) => {
      const plx = { ...pl, split }
      let tr: Win[]
      let te: Win[]
      if (split === 'random') {
        const all = shuffled(pl.train.flatMap((r) => windows(r, data[r], pl.win, pl.stride, pl.feat)), 7)
        const cut = Math.round(all.length * 0.7)
        tr = all.slice(0, cut)
        te = all.slice(cut)
      } else {
        tr = pl.train.filter((r) => r !== hold).flatMap((r) => windows(r, data[r], pl.win, pl.stride, pl.feat))
        te = windows(hold ?? test, data[hold ?? test], pl.win, pl.win, pl.feat)
      }
      return (score(fit(tr, plx).model, te).accuracy ?? 0) * 100
    }
    const shuffleGap = round(accOf('random') - accOf('ride'), 1)
    Object.assign(this.metrics, {
      reportedAcc: round((reported.accuracy ?? 0) * 100, 1),
      reportedMissed: reported.c.fn,
      testWindows: testW.length,
      trainWindows: trainW.length,
      leak,
      splitByRide: pl.split === 'ride',
      missed: hidden.c.fn,
      falseAlarms: hidden.c.fp,
      found: hidden.c.tp,
      recall: round((hidden.recall ?? 0) * 100, 1),
      stops: labelled,
      fakeStops,
      wrongStops,
      gapAlarms,
      rows: data[test].length,
      valAcc: round((val[ks.indexOf(Math.min(pl.k, 9))] ?? validate(pl, data, pl.k)) * 100, 1),
      kUsed: qRes?.k ?? 0,
      queryClass: qRes ? qRes.label : pl.method === 'rule' ? (qWin && model.predict(qWin.x).slip ? 'slip' : 'other') : 'other',
      method: pl.method,
      rowState: qs.state,
      constantFeature: !!scaler?.constant.some(Boolean),
    })
    Object.assign(this.truth, {
      trueAcc: round((hidden.accuracy ?? 0) * 100, 1),
      slipWindows: hidden.c.tp + hidden.c.fn,
      trueStops,
      rowWheel: qs.wheel ?? 0,
      rowBody: qs.body ?? -1,
      rowState: qs.state,
      rowSlip: qs.state === 'slip' ? 'slip' : 'other',
      bestK,
      nearest: qRes ? round(qRes.neighbors[0].dist, 2) : 0,
      kth: qRes ? round(qRes.neighbors[qRes.neighbors.length - 1].dist, 2) : 0,
      queryTruth: qWin?.slip ? 'slip' : 'other',
      queryPred: qRes ? qRes.label : qWin && model.predict(qWin.x).slip ? 'slip' : 'other',
      ruleMissed: ruleRes.c.fn,
      knnMissed: knnRes.c.fn,
      better,
      rowReason: qs.state === 'push' ? 'rim0' : qs.state === 'slip' ? 'fast' : 'none',
      maxCleanWin,
      shuffleGap,
      nearestRaw,
      nearestScaled,
      trainCount: trainW.length,
      gapRows: raw[test].filter((s) => s.body === null).length,
      gapCount: Object.values(raw).reduce((n, r) => n + r.filter((s) => s.body === null).length, 0),
      accGap: round((reported.accuracy ?? 0) * 100 - (hidden.accuracy ?? 0) * 100, 1),
    })

    this.duration = this.testRide.length / RIDE_HZ
    this.rec.add('wheel', 'mm/s', 0.1)
    this.rec.add('body', 'mm/s', 0.1)
    this.rec.add('pred', '', 0.1)
    this.rec.add('truth', '', 0.1)
    this.base = this.drawBase(data)
  }

  private drawBase(data: Record<string, Sample[]>): Sketch {
    const items: SkItem[] = []
    const view = this.p.view ?? 'scatter'
    if (view === 'table') {
      items.push(sk.text(16, 22, '@log', { bold: true, size: 13 }), sk.text(400, 22, '@synthetic', { size: 11, c: 'muted' }))
      const heads = ['@t', '@wheel', '@body', '@state']
      heads.forEach((h, j) => items.push(sk.text(24 + j * 150, 48, h, { bold: true, size: 12 })))
      return { w: 640, h: 300, items }
    }
    const a = { x: 50, y: 30, w: 330, h: 220, x0: 0, x1: 700, y0: -20, y1: 400 }
    const { X, Y } = ax(a)
    items.push(...axes(a, '@wheelAxis', '@bodyAxis', [0, 200, 400, 600], [0, 100, 200, 300, 400]))
    items.push(sk.line(X(0), Y(0), X(400), Y(400), { c: 'muted', dash: true, o: 0.6 }), sk.text(X(330), Y(360), '@equal', { size: 10, c: 'muted' }))
    if (this.pl.method === 'rule') {
      // wheel − body = thr
      items.push(sk.line(X(this.pl.thr), Y(0), X(700), Y(700 - this.pl.thr), { c: 'warn', w: 2.5 }), sk.text(X(Math.min(600, this.pl.thr + 40)), Y(10), { t: '@thr', post: ` ${this.pl.thr}` }, { size: 11, c: 'warn' }))
    }
    for (const w of this.train) {
      if (w.x.length < 2) continue
      items.push(sk.circle(X(w.x[0]), Y(w.x[1]), 3, { fill: w.slip ? 'b' : w.state === 'stop' ? 'muted' : 'a', o: 0.55 }))
    }
    items.push(sk.circle(400, 40, 5, { fill: 'a' }), sk.text(410, 44, '@drive', { size: 11 }), sk.circle(400, 60, 5, { fill: 'b' }), sk.text(410, 64, '@slip', { size: 11 }), sk.circle(400, 80, 5, { fill: 'muted' }), sk.text(410, 84, '@stop', { size: 11 }))
    void data
    return { w: 640, h: 300, items }
  }

  step(): void {
    const i = Math.min(this.testRide.length - 1, Math.floor(this.t * RIDE_HZ + 1e-9))
    const s = this.testRide[i]
    if (Math.abs(this.t - i / RIDE_HZ) < 1e-6) {
      this.rec.sample('wheel', this.t, s.wheel)
      this.rec.sample('body', this.t, s.body)
      this.rec.sample('pred', this.t, this.pred[i] ? 1 : 0)
      this.rec.sample('truth', this.t, s.state === 'slip' ? 1 : 0)
      if (s.state === 'slip' && !this.pred[i]) {
        this.shownMiss++
        this.rec.event({ t: this.t, kind: 'miss', src: 'model', value: i })
      } else if (s.state !== 'slip' && this.pred[i]) this.rec.event({ t: this.t, kind: 'false', src: 'model', value: i })
      if (s.body === null) this.rec.event({ t: this.t, kind: 'gap', src: 'sensor', value: i })
    }
    this.t = round(this.t + 0.01, 3)
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const i = Math.min(this.testRide.length - 1, Math.floor(this.t * RIDE_HZ + 1e-9))
    const view = this.p.view ?? 'scatter'
    const s = this.testRide[i]
    const items: SkItem[] = []
    if (view === 'table') {
      const from = Math.max(0, Math.min(this.testRide.length - 8, i - 4))
      for (let r = 0; r < 8; r++) {
        const row = this.testRide[from + r]
        if (!row) continue
        const y = 72 + r * 27
        if (row.i === i) items.push(sk.rect(14, y - 17, 612, 24, { fill: 'panel', r: 4 }))
        items.push(sk.num(24, y, row.t, 1, 's', { mono: true }), row.wheel === null ? sk.text(174, y, '@empty', { c: 'bad' }) : sk.num(174, y, row.wheel, 0, undefined, { mono: true }), row.body === null ? sk.text(324, y, '@empty', { c: 'bad', bold: true }) : sk.num(324, y, row.body, 0, undefined, { mono: true }), sk.text(474, y, `@${row.state}`, { c: row.state === 'slip' ? 'b' : row.state === 'stop' ? 'muted' : 'ink' }))
      }
    } else {
      const a = { x: 50, y: 30, w: 330, h: 220, x0: 0, x1: 700, y0: -20, y1: 400 }
      const { X, Y } = ax(a)
      const w = this.testWins.find((x) => x.to === i)
      if (w && w.x.length >= 2) {
        const res = this.model.predict(w.x).res
        if (res) for (const n of res.neighbors) {
          const tw = this.train[n.index]
          if (tw.x.length >= 2) items.push(sk.line(X(w.x[0]), Y(w.x[1]), X(tw.x[0]), Y(tw.x[1]), { c: 'd', o: 0.7 }))
        }
        items.push(sk.circle(X(w.x[0]), Y(w.x[1]), 7, { c: 'ink', sw: 2.5, fill: this.pred[i] ? 'b' : 'bg' }))
        if (res) items.push(sk.text(400, 120, '@neighbors', { size: 12, bold: true }), ...res.neighbors.slice(0, 5).map((n, j) => sk.text(400, 140 + j * 17, { t: `#${n.index + 1} `, n: n.dist, d: 2, post: ` · @${n.label === 'slip' ? 'slip' : 'other'}` }, { size: 11, mono: true })))
      }
    }
    return {
      t: this.t,
      ...(this.t === 0 ? { base: this.base } : {}),
      sk: { w: 640, h: 300, items },
      aria: '@scene',
      out: [
        { k: '@row', v: { n: i + 1 } },
        { k: '@wheel', v: s.wheel === null ? { t: '@empty' } : { n: s.wheel, u: 'mm/s' } },
        { k: '@body', v: s.body === null ? { t: '@empty' } : { n: s.body, u: 'mm/s' } },
        { k: '@pred', v: { t: this.pred[i] ? '@slip' : '@other' }, tone: this.pred[i] === (s.state === 'slip') ? ('ok' as const) : ('bad' as const) },
        { k: '@missed', v: { n: this.shownMiss } },
      ],
    }
  }

  finish() {
    void this.query
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.metrics, truth: this.truth, log: [], error: null }
  }
}

export const slipScene: SceneDef = { kind: 'slip', sketch: true, create: (ctx: SceneContext) => new SlipRunner(ctx.params, ctx.config) }
