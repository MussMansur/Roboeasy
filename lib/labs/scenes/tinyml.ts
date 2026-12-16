/**
 * E10 "TinyML on the device": a REAL local linear classifier.
 *
 * Synthetic accelerometer recordings of a drive (seeded, deterministic):
 *   idle — noise only; normal — 5 Hz rotation, 0.3 g; imbalance — 5 Hz, 0.9 g;
 *   bearing — 5 Hz 0.3 g + 23 Hz 0.5 g; unknown (`params.unknown`) — a jam:
 *   a 1.6 g offset with rare spikes, never seen in training.
 * A window of samples (3 axes stored, the magnitude axis used) gives 32
 * features: 8 segments × [mean, sum |x − mean|, peak-to-peak, zero crossings].
 * Training happens "on the computer" (here: in the browser, before the run):
 * softmax regression by full-batch gradient descent, 32 × 4 = 128 weights +
 * 4 biases. Normalisation stats (mean, std per feature) come from training.
 * The device side runs the same normalisation (or not: `normRun`), the
 * float32 or int8 weights (scale = max|w| / 127, or a deliberately wrong one)
 * and an optional unknown-mode rule (normalised features outside the
 * training range). All counts are exact; times on the ESP32 are an ESTIMATE
 * from teaching cycle counts; the browser time is measured and labelled as
 * browser time.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, rng, round, text } from '../core'
import { type SkColor, type SkItem, sk } from '../sketch'

const F = 32
const C = 4
const SEG = 8
const CLASSES = ['idle', 'normal', 'imbalance', 'bearing']
const SHOW_EVERY = 0.2

interface Sample { x: number[]; raw: number[]; y: number; len: number }

class TinyRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, unknown>
  private readonly p: Record<string, unknown>
  private readonly m: Record<string, number | boolean> = {}
  private readonly truth: Record<string, number> = {}
  private readonly test: Sample[] = []
  private readonly W: number[][] = []
  private readonly Wq: number[][] = []
  private readonly b: number[] = []
  private readonly mu: number[] = []
  private readonly sd: number[] = []
  private readonly lo: number[] = []
  private readonly hi: number[] = []
  private scale = 1
  private readonly preds: { y: number; pf: number; pq: number; p: number; margin: number }[] = []
  private readonly hard: number[] = []
  private browserUs = 0
  private readonly rate: number

  constructor(params: Params, cfg: Config) {
    this.p = params as Record<string, unknown>
    this.c = { ...(params as Record<string, unknown>), ...(cfg as Record<string, unknown>) }
    this.rate = this.n('rate', 100)
    const seed = Number(this.p.seed ?? 7)
    const noise = Number(this.p.noise ?? 0.12)
    const r = rng(seed)
    const g = gauss(r)
    const variable = this.s('window', 'fixed') === 'variable'
    const make = (y: number, n: number, out: Sample[]) => {
      for (let i = 0; i < n; i++) {
        const len = variable ? 40 + Math.floor(r() * 57) : 64
        const ph = r() * 2 * Math.PI
        const ph2 = r() * 2 * Math.PI
        const f1 = 5 * (0.9 + 0.2 * r())
        const load = 0.8 + 0.4 * r()
        const raw: number[] = []
        for (let k = 0; k < len; k++) {
          const tt = k / this.rate
          let v = noise * g()
          if (y === 1 || y === 3) v += 0.3 * load * Math.sin(2 * Math.PI * f1 * tt + ph)
          if (y === 2) v += 0.65 * load * Math.sin(2 * Math.PI * f1 * tt + ph)
          if (y === 3) v += 0.35 * load * Math.sin(2 * Math.PI * 23 * tt + ph2)
          if (y === 4) v += 0.3 * load * Math.sin(2 * Math.PI * f1 * tt + ph) + 1.2 + (r() < 0.05 ? 1.5 : 0)
          raw.push(v)
        }
        out.push({ raw, x: this.features(raw), y, len })
      }
    }
    const train: Sample[] = []
    for (let y = 0; y < C; y++) make(y, 40, train)
    for (let y = 0; y < C; y++) make(y, 30, this.test)
    if (this.p.unknown) make(4, 30, this.test)

    // normalisation from TRAINING data
    const normTrain = this.s('normTrain', 'z') === 'z'
    for (let j = 0; j < F; j++) {
      const col = train.map((s) => s.x[j])
      const mean = col.reduce((a, v) => a + v, 0) / col.length
      const std = Math.sqrt(col.reduce((a, v) => a + (v - mean) ** 2, 0) / col.length) || 1
      this.mu.push(normTrain ? mean : 0)
      this.sd.push(normTrain ? std : 1)
    }
    const Xtr = train.map((s) => this.norm(s.x, 'train'))
    for (let j = 0; j < F; j++) {
      this.lo.push(Math.min(...Xtr.map((x) => x[j])))
      this.hi.push(Math.max(...Xtr.map((x) => x[j])))
    }

    // softmax regression, full batch gradient descent
    for (let k = 0; k < C; k++) {
      this.W.push(new Array(F).fill(0))
      this.b.push(0)
    }
    const epochs = this.n('epochs', 300)
    const lr = 0.5
    for (let e = 0; e < epochs; e++) {
      const gW = this.W.map(() => new Array(F).fill(0))
      const gb = new Array(C).fill(0)
      for (let i = 0; i < Xtr.length; i++) {
        const pr = softmax(this.scores(Xtr[i], this.W, 1))
        for (let k = 0; k < C; k++) {
          const d = pr[k] - (train[i].y === k ? 1 : 0)
          gb[k] += d
          for (let j = 0; j < F; j++) gW[k][j] += d * Xtr[i][j]
        }
      }
      for (let k = 0; k < C; k++) {
        this.b[k] -= (lr * gb[k]) / Xtr.length
        for (let j = 0; j < F; j++) {
          const w = this.W[k][j] - (lr * gW[k][j]) / Xtr.length
          this.W[k][j] = Number.isFinite(w) ? Math.max(-50, Math.min(50, w)) : 0
        }
      }
    }

    // int8 quantisation
    const maxW = Math.max(1e-9, ...this.W.flat().map(Math.abs))
    const sc = this.s('scale', 'auto')
    this.scale = sc === 'small' ? maxW / 127 / 4 : sc === 'large' ? (maxW * 8) / 127 : maxW / 127
    let saturated = 0
    let zeroed = 0
    for (let k = 0; k < C; k++) {
      this.Wq.push(
        this.W[k].map((w) => {
          const q = Math.round(w / this.scale)
          if (Math.abs(q) > 127) saturated++
          const qc = Math.max(-127, Math.min(127, q))
          if (qc === 0 && Math.abs(w) > 1e-6) zeroed++
          return qc
        }),
      )
    }

    // evaluation
    const int8 = this.s('format', 'float32') === 'int8'
    const normRun = this.s('normRun', 'train')
    const rule = this.s('unknownRule', 'none')
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0
    for (const s of this.test) {
      const x = this.norm(s.x, normRun)
      const sf = this.scores(x, this.W, 1)
      const sq = this.scores(x, this.Wq, this.scale)
      const pf = argmax(sf)
      const pq = argmax(sq)
      const use = int8 ? sq : sf
      let p = int8 ? pq : pf
      const sorted = [...softmax(use)].sort((a, b) => b - a)
      const out = x.some((v, j) => v < this.lo[j] - 1 || v > this.hi[j] + 1)
      if (rule === 'range' && out) p = 4
      if (rule === 'confidence' && sorted[0] < 0.6) p = 4
      this.preds.push({ y: s.y, pf, pq, p, margin: sorted[0] - sorted[1] })
    }
    const t1 = typeof performance !== 'undefined' ? performance.now() : 0
    this.browserUs = this.test.length ? ((t1 - t0) * 1000) / this.test.length : 0
    const order = this.preds.map((q, i) => [q.margin, i] as [number, number]).filter(([, i]) => this.preds[i].y < 4).sort((a, b) => a[0] - b[0])
    for (const [, i] of order.slice(0, 3)) this.hard.push(i)

    const known = this.preds.filter((q) => q.y < 4)
    const unk = this.preds.filter((q) => q.y === 4)
    const pct = (a: number, b: number) => (b ? round((a / b) * 100, 1) : 0)
    const trainPred = Xtr.map((x) => argmax(this.scores(x, this.W, 1)))
    const trainAcc = pct(trainPred.filter((v, i) => v === train[i].y).length, train.length)
    const testAcc = pct(known.filter((q) => q.p === q.y).length, known.length)
    const floatAcc = pct(known.filter((q) => q.pf === q.y).length, known.length)
    const int8Acc = pct(known.filter((q) => q.pq === q.y).length, known.length)
    const flips = known.filter((q) => q.pf !== q.pq)
    const near = known.filter((q) => q.margin < 0.2)
    this.m.trainAcc = trainAcc
    this.m.testAcc = testAcc
    this.m.reportedAcc = this.s('evalOn', 'test') === 'train' ? trainAcc : testAcc
    this.m.evalTest = this.s('evalOn', 'test') === 'test'
    this.truth.testAcc = testAcc
    this.m.reportGap = round(Math.abs(Number(this.m.reportedAcc) - testAcc), 1)
    this.m.floatAcc = floatAcc
    this.m.int8Acc = int8Acc
    this.m.agreePct = pct(known.length - flips.length, known.length)
    this.m.flips = flips.length
    this.m.nearBoundary = near.length
    this.m.nearFlips = near.filter((q) => q.pf !== q.pq).length
    this.m.saturated = saturated
    this.m.zeroedPct = pct(zeroed, F * C)
    this.m.falseUnknown = pct(known.filter((q) => q.p === 4).length, known.length)
    this.m.unknownCaught = unk.length ? pct(unk.filter((q) => q.p === 4).length, unk.length) : 0
    this.m.unknownAsKnown = unk.filter((q) => q.p !== 4).length
    this.m.normOk = normRun === 'train'
    this.m.isInt8 = int8
    this.m.weights = F * C

    // memory, bytes
    const winMax = variable ? 96 : 64
    const wb = int8 ? F * C : F * C * 4
    const scaleB = int8 ? 4 : 0
    const biasB = C * 4
    const normB = F * 2 * 4
    const bufB = winMax * 3 * 4 + F * 4 + C * 4
    const codeB = int8 ? 7168 : 6144
    const ram = bufB + 1300
    const full = wb + scaleB + biasB + normB + bufB + codeB
    const mc = this.s('memCalc', 'all')
    const est = mc === 'weights' ? wb : mc === 'model' ? wb + scaleB + biasB : full
    this.m.weightBytes = wb
    this.m.floatBytes = F * C * 4
    this.m.int8Bytes = F * C
    this.m.scaleBytes = scaleB
    this.m.biasBytes = biasB
    this.m.normBytes = normB
    this.m.bufferBytes = bufB
    this.m.codeBytes = codeB
    this.m.totalBytes = full
    this.m.memEst = est
    this.m.memErrPct = round((Math.abs(full - est) / full) * 100, 1)
    const board = this.s('board', 'esp32')
    const ramLimit = board === 'uno' ? 2048 : 327680
    this.m.ramBytes = ram
    this.m.memFits = ram <= ramLimit
    this.truth.floatBytes = F * C * 4
    this.truth.int8Bytes = F * C

    // time on the ESP32 (estimate) and the decision delay
    const cpm = int8 ? 2 : 4
    const cycles = winMax * 8 + F * 4 + F * C * cpm + C * 20
    const computeUs = round(cycles / 240, 1)
    const hop = this.n('hop', 64)
    this.m.computeUs = computeUs
    this.m.decisionMs = round((hop / this.rate) * 1000 + computeUs / 1000, 1)
    this.m.cpuPct = round((computeUs / 1000 / ((hop / this.rate) * 1000)) * 100, 3)

    // where the inference runs (lesson 1)
    const where = this.s('where', 'local')
    const outage = Number(this.p.outage ?? 0)
    this.m.bytesPerHour = where === 'cloud' ? this.rate * 3 * 2 * 3600 : Math.round((3600 * this.rate) / hop)
    this.m.kbPerHour = round(Number(this.m.bytesPerHour) / 1024, 1)
    this.m.lostPct = where === 'cloud' ? round((outage / 3600) * 100, 1) : 0

    this.rec.add('cls', '', 0.01)
    this.rec.add('truth', '', 0.01)
  }

  private s(k: string, d: string) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : text(v as string)
  }
  private n(k: string, d: number) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : Number(v)
  }

  /** 8 segments × [mean, sum |x − mean|, peak-to-peak, zero crossings]. */
  private features(raw: number[]): number[] {
    const f: number[] = []
    const seg = raw.length / SEG
    for (let s = 0; s < SEG; s++) {
      const part = raw.slice(Math.round(s * seg), Math.round((s + 1) * seg))
      const mean = part.reduce((a, v) => a + v, 0) / Math.max(1, part.length)
      let dev = 0
      let zc = 0
      for (let i = 0; i < part.length; i++) {
        dev += Math.abs(part[i] - mean)
        if (i && (part[i] - mean) * (part[i - 1] - mean) < 0) zc++
      }
      f.push(mean, dev, Math.max(...part) - Math.min(...part), zc)
    }
    return f
  }

  private norm(x: number[], how: string): number[] {
    if (how === 'none') return [...x]
    if (how === 'window') {
      const m = x.reduce((a, v) => a + v, 0) / x.length
      const sd = Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / x.length) || 1
      return x.map((v) => (v - m) / sd)
    }
    return x.map((v, j) => (v - this.mu[j]) / this.sd[j])
  }

  private scores(x: number[], W: number[][], scale: number): number[] {
    return W.map((row, k) => row.reduce((a, w, j) => a + w * scale * x[j], 0) + this.b[k])
  }

  step(): void {
    this.t = round(this.t + 0.01, 2)
    const i = Math.min(this.preds.length - 1, Math.floor(this.t / SHOW_EVERY))
    const q = this.preds[i]
    if (q) {
      this.rec.sample('cls', this.t, q.p)
      this.rec.sample('truth', this.t, q.y)
      const prev = Math.floor((this.t - 0.01) / SHOW_EVERY)
      if (i !== prev && q.p !== q.y) this.rec.event({ t: this.t, kind: 'error', src: `${q.y}->${q.p}` })
    }
    if (this.t >= Math.min(this.preds.length * SHOW_EVERY, 14)) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const i = Math.min(this.preds.length - 1, Math.floor(this.t / SHOW_EVERY))
    const s = this.test[i]
    const q = this.preds[i]
    // the signal window
    items.push(sk.text(10, 14, '@signal', { size: 10, bold: true }))
    if (s) {
      const pts: number[] = []
      s.raw.forEach((v, k) => pts.push(10 + (k / Math.max(1, s.raw.length - 1)) * 260, 60 - Math.max(-1.8, Math.min(2.6, v)) * 16))
      items.push(sk.line(10, 60, 270, 60, { c: 'muted', w: 0.5 }))
      items.push(sk.poly(pts, { c: 'accent', w: 1 }))
      // normalised features
      items.push(sk.text(10, 116, '@features', { size: 10, bold: true }))
      const x = this.norm(s.x, this.s('normRun', 'train'))
      x.forEach((v, j) => {
        const h = Math.max(-3, Math.min(3, v)) * 8
        const out = v < this.lo[j] - 1 || v > this.hi[j] + 1
        items.push(sk.rect(10 + j * 8, h > 0 ? 150 - h : 150, 5, Math.abs(h) || 0.5, { fill: out ? 'bad' : 'accent' }))
      })
    }
    // weights as a heat map (float or int8)
    const int8 = this.s('format', 'float32') === 'int8'
    items.push(sk.text(300, 14, int8 ? '@weightsInt8' : '@weightsFloat', { size: 10, bold: true }))
    const maxW = Math.max(1e-9, ...this.W.flat().map(Math.abs))
    const vals = (int8 ? this.Wq.map((r) => r.map((v) => (v * this.scale) / maxW)) : this.W.map((r) => r.map((v) => v / maxW))).flat()
    items.push(sk.cells(300, 20, 300, 40, F, C, vals.map((v) => (v + 1) / 2)))
    if (int8) items.push(sk.text(300, 76, { t: '@scale', post: ` ${round(this.scale, 4)} · ±127 → ±${round(127 * this.scale, 2)}` }, { size: 9, mono: true }))
    // decision
    if (q) {
      const col: SkColor = q.p === q.y ? 'ok' : 'bad'
      items.push(sk.text(300, 98, { t: '@decision', post: ' ' }, { size: 10, bold: true }))
      items.push(sk.text(400, 98, '@' + (q.p === 4 ? 'unknown' : CLASSES[q.p]), { size: 10, bold: true, c: col }))
      items.push(sk.text(300, 114, '@truth', { size: 9 }))
      items.push(sk.text(400, 114, '@' + (q.y === 4 ? 'unknown' : CLASSES[q.y]), { size: 9 }))
      items.push(sk.text(300, 130, { t: '@margin', post: ` ${round(q.margin, 3)}` }, { size: 9, mono: true }))
    }
    // hard examples
    items.push(sk.text(300, 152, '@hard', { size: 9, bold: true }))
    this.hard.forEach((h, k) => {
      const e = this.preds[h]
      items.push(sk.text(300, 167 + k * 14, { t: '', post: `#${h}: ${e.y} → f32 ${e.pf} · i8 ${e.pq} · ${round(e.margin, 3)}` }, { size: 9, mono: true, c: e.pf !== e.pq ? 'warn' : undefined }))
    })
    // accuracy, memory, time
    items.push(sk.text(10, 182, { t: '@acc', post: ` ${this.m.testAcc} %` }, { size: 10 }))
    items.push(sk.text(10, 198, '@mem', { size: 9 }))
    items.push(sk.text(10, 212, { t: '', post: `${this.m.weightBytes} + ${Number(this.m.scaleBytes) + Number(this.m.biasBytes)} + ${this.m.normBytes} + ${this.m.bufferBytes} + ${this.m.codeBytes} = ${this.m.totalBytes} B` }, { size: 9, mono: true }))
    items.push(sk.text(10, 230, { t: '@espTime', post: ` ≈ ${this.m.computeUs} µs` }, { size: 9, mono: true }))
    items.push(sk.text(10, 246, { t: '@browserTime', post: ` ${round(this.browserUs, 1)} µs` }, { size: 9, mono: true, c: 'muted' }))
    return { t: this.t, line: 0, sk: { w: 620, h: 256, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    return { channels: this.rec.list(), events: this.rec.events, metrics: { ...this.m }, truth: { ...this.truth }, log: [], error: null }
  }
}

function softmax(z: number[]): number[] {
  const m = Math.max(...z)
  const e = z.map((v) => Math.exp(v - m))
  const s = e.reduce((a, v) => a + v, 0)
  return e.map((v) => v / s)
}
function argmax(z: number[]): number {
  let b = 0
  for (let i = 1; i < z.length; i++) if (z[i] > z[b]) b = i
  return b
}

export const tinymlScene: SceneDef = { kind: 'tinyml', sketch: true, create: (ctx: SceneContext) => new TinyRunner(ctx.params, ctx.config) }
