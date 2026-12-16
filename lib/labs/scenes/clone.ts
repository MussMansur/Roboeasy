/**
 * G09 "AI in the control loop": a two-wheel robot follows a line. Its
 * steering comes from a policy:
 *
 * - expert: the operator's rule ω = v·κ − 6ψ − 0.06·e (uses only what is
 *   listed in `obs`: none / e / e+psi / e+psi+k);
 * - p: a plain proportional controller ω = −0.06·e;
 * - timer: the operator's recorded ω(t) from a clean demonstration, played
 *   back by the clock (no observation);
 * - clone: behaviour cloning — k nearest neighbours (k = 3) over operator
 *   demonstrations, features scaled e/20 mm, ψ/0.3 rad, κ·300 mm.
 *
 * Observation: e (mm, line offset, + left of the line), ψ (rad, heading to
 * the line), κ (1/mm, curvature the sensor bar sees ahead). The bar sees the
 * line within ±45 mm; `dropout` [t, s] blanks it (the line is "lost").
 * The robot leaves the track when |e| > 60 mm and stops there.
 *
 * Demonstration sets (`data`), all SYNTHETIC and deterministic: 'straight'
 * (the operator on a straight), 'soft' (+ arcs R ≥ 400 mm), adding '+rec'
 * (runs started 10…`recRange` mm off the line) and '+sharp' (arcs R 150 mm).
 * `operator` 'nervous' adds a large jitter to the recorded actions.
 * The actions were recorded at 150 mm/s; the clone outputs ω (rad/s), so at
 * another speed the same ω bends the path differently.
 *
 * Confidence = 1 / (1 + d / 0.5), d the distance to the nearest example; below
 * `confMin` the robot uses the backup rule (the operator's rule without κ, at
 * half speed). On a lost line it can `hold` the last ω.
 * The scene also drives a shadow robot with the plain P controller on the
 * same track and disturbances, for comparison.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, gauss, rng, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

type Seg = ['line', number] | ['arc', number, number] // length mm | radius mm (+ left), angle deg

export const TRACKS: Record<string, Seg[]> = {
  soft: [['line', 400], ['arc', 400, 60], ['line', 250], ['arc', -450, 70], ['line', 300], ['arc', 400, 40], ['line', 200]],
  sharp: [['line', 350], ['arc', 400, 45], ['line', 200], ['arc', -150, 80], ['line', 250], ['arc', 150, 60], ['line', 250]],
  straight: [['line', 1600]],
}

interface Pt { x: number; y: number; th: number; s: number; k: number }

function buildTrack(segs: Seg[]): Pt[] {
  const pts: Pt[] = []
  let x = 0
  let y = 0
  let th = 0
  let s = 0
  const push = (k: number) => pts.push({ x, y, th, s, k })
  push(0)
  for (const g of segs) {
    if (g[0] === 'line') {
      for (let d = 2; d <= g[1]; d += 2) {
        x += 2 * Math.cos(th)
        y += 2 * Math.sin(th)
        s += 2
        push(0)
      }
    } else {
      const R = g[1]
      const len = Math.abs(R) * (g[2] * Math.PI) / 180
      const k = 1 / R
      for (let d = 2; d <= len; d += 2) {
        th += 2 * k
        x += 2 * Math.cos(th)
        y += 2 * Math.sin(th)
        s += 2
        push(k)
      }
    }
  }
  return pts
}

const V_DEMO = 150
const SEE = 45
const OFF = 60

interface Feat { e: number; psi: number; k: number; w: number }

/** Nearest point on the track: offset e (+ left), heading error, curvature ahead, progress. */
function locate(pts: Pt[], x: number, y: number, th: number, hint: number) {
  let best = hint
  let bd = Infinity
  const lo = Math.max(0, hint - 60)
  const hi = Math.min(pts.length - 1, hint + 120)
  for (let i = lo; i <= hi; i++) {
    const d = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2
    if (d < bd) {
      bd = d
      best = i
    }
  }
  const p = pts[best]
  const e = -Math.sin(p.th) * (x - p.x) + Math.cos(p.th) * (y - p.y)
  let psi = th - p.th
  psi = Math.atan2(Math.sin(psi), Math.cos(psi))
  const ahead = pts[Math.min(pts.length - 1, best + 25)]
  return { i: best, e, psi, k: ahead.k, s: p.s, end: best >= pts.length - 2 }
}

const expertW = (e: number, psi: number, k: number, v: number, obs = 'e+psi+k') => {
  let w = 0
  if (obs.includes('k')) w += v * k
  if (obs.includes('psi')) w -= 6 * psi
  if (obs.startsWith('e')) w -= 0.06 * e
  return w
}

/** Operator demonstrations for a data set (deterministic). */
function demos(set: string, nervous: boolean, recRange: number): Feat[] {
  const out: Feat[] = []
  const r = rng(11)
  const g = gauss(r)
  const jitter = nervous ? 2.5 : 0.05
  const runs: { track: Seg[]; e0: number; psi0: number }[] = []
  const base = set.startsWith('straight') ? TRACKS.straight : TRACKS.soft
  runs.push({ track: base, e0: 0, psi0: 0 })
  if (set.includes('sharp')) runs.push({ track: [['line', 200], ['arc', 150, 90], ['line', 150], ['arc', -150, 90], ['line', 150]], e0: 0, psi0: 0 })
  if (set.includes('rec')) {
    for (const e0 of [10, -10, recRange / 2, -recRange / 2, recRange, -recRange]) {
      runs.push({ track: TRACKS.straight.map((x) => [...x]) as Seg[], e0, psi0: 0 })
      runs.push({ track: base, e0, psi0: e0 > 0 ? -0.15 : 0.15 })
    }
  }
  for (const run of runs) {
    const pts = buildTrack(run.track)
    let x = -Math.sin(0) * run.e0
    let y = run.e0
    let th = run.psi0
    let hint = 0
    for (let t = 0; t < 12; t += 0.02) {
      const L = locate(pts, x, y, th, hint)
      hint = L.i
      if (L.end || Math.abs(L.e) > OFF) break
      const w = expertW(L.e, L.psi, L.k, V_DEMO)
      if (Math.round(t / 0.02) % 3 === 0) out.push({ e: L.e, psi: L.psi, k: L.k, w: w + jitter * g() })
      th += w * 0.02
      x += V_DEMO * Math.cos(th) * 0.02
      y += V_DEMO * Math.sin(th) * 0.02
    }
  }
  return out
}

class CloneRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, string | number>
  private readonly pts: Pt[]
  private readonly data: Feat[]
  private readonly timerW: number[] = []
  private readonly v: number
  private readonly bias: number
  private readonly dropout: [number, number] | null
  private readonly duration: number
  private x = 0
  private y = 0
  private th = 0
  private hint = 0
  private lastW = 0
  private lastE = 0
  private off = false
  private finished = false
  private progress = 0
  private maxErr = 0
  private sumErr = 0
  private n = 0
  private lowConf = 0
  private fallback = 0
  private recoverT = -1
  private disturbedAt = 0
  private minConf = 1
  private path: number[] = []
  private shadow: { x: number; y: number; th: number; hint: number; off: boolean; progress: number; maxErr: number; recoverT: number }

  constructor(params: Params, cfg: Config) {
    this.c = { ...(params as Record<string, string | number>), ...(cfg as Record<string, string | number>) }
    const p = params as Record<string, unknown>
    this.pts = buildTrack(TRACKS[text(this.c.track) || 'soft'] ?? TRACKS.soft)
    this.v = Number(this.c.speed ?? 150)
    this.bias = Number(p.bias ?? 0.03)
    this.dropout = (p.dropout as [number, number]) ?? null
    this.duration = Number(p.duration ?? (this.pts[this.pts.length - 1].s / this.v + 2))
    const e0 = Number(this.c.offset ?? 0)
    this.y = e0
    this.disturbedAt = e0 ? 0 : -1
    this.data = this.policy === 'clone' ? demos(text(this.c.data) || 'soft+rec', text(this.c.operator) === 'nervous', Number(this.c.recRange ?? 40)) : []
    if (this.policy === 'timer') {
      // the clean demonstration's actions, one per 10 ms
      const pts = this.pts
      let x = 0
      let y = 0
      let th = 0
      let hint = 0
      for (let t = 0; t < this.duration; t += 0.01) {
        const L = locate(pts, x, y, th, hint)
        hint = L.i
        const w = expertW(L.e, L.psi, L.k, V_DEMO)
        this.timerW.push(w)
        th += w * 0.01
        x += V_DEMO * Math.cos(th) * 0.01
        y += V_DEMO * Math.sin(th) * 0.01
      }
    }
    this.shadow = { x: 0, y: e0, th: 0, hint: 0, off: false, progress: 0, maxErr: 0, recoverT: -1 }
    this.rec.add('e', 'mm', 0.01)
    this.rec.add('w', '', 0.01)
  }

  private get policy() {
    return text(this.c.policy) || 'clone'
  }

  private lost(t: number) {
    return this.dropout !== null && t >= this.dropout[0] && t < this.dropout[0] + this.dropout[1]
  }

  private knn(e: number, psi: number, k: number): { w: number; conf: number } {
    const feats = text(this.c.features) || 'e,psi,k'
    const useP = feats.includes('psi')
    const useK = feats.includes('k')
    const d = this.data.map((f) => {
      let s = ((f.e - e) / 20) ** 2
      if (useP) s += ((f.psi - psi) / 0.3) ** 2
      if (useK) s += ((f.k - k) * 300) ** 2
      return [Math.sqrt(s), f.w] as [number, number]
    })
    d.sort((a, b) => a[0] - b[0])
    const top = d.slice(0, 3)
    const w = top.reduce((a, b) => a + b[1], 0) / Math.max(1, top.length)
    return { w, conf: 1 / (1 + (top[0]?.[0] ?? 9) / 0.5) }
  }

  step(): void {
    const dt = 0.01
    const t = round(this.t + dt, 3)
    this.t = t
    if (!this.off && !this.finished) {
      const L = locate(this.pts, this.x, this.y, this.th, this.hint)
      this.hint = L.i
      const see = !this.lost(t) && Math.abs(L.e) <= SEE
      let w = 0
      let v = this.v
      const pol = this.policy
      if (pol === 'timer') w = this.timerW[Math.min(this.timerW.length - 1, Math.round(t / dt))] ?? 0
      else if (!see) {
        w = text(this.c.onLost) === 'hold' ? this.lastW : 0
        if (pol === 'clone' && text(this.c.onLost) === 'hold') v = this.v * 0.6
      } else if (pol === 'p') w = -0.06 * L.e
      else if (pol === 'expert') w = expertW(L.e, L.psi, L.k, this.v, text(this.c.obs) || 'e+psi+k')
      else {
        const r = this.knn(L.e, L.psi, L.k)
        this.minConf = Math.min(this.minConf, r.conf)
        w = r.w
        if (r.conf < 0.5) this.lowConf++
        const cmin = Number(this.c.confMin ?? 0)
        if (r.conf < cmin) {
          this.fallback++
          w = expertW(L.e, L.psi, 0, this.v, 'e+psi')
          v = this.v * 0.5
        }
      }
      this.lastW = w
      // a slight wheel mismatch the open loop cannot see
      this.th += (w + this.bias) * dt
      this.x += v * Math.cos(this.th) * dt
      this.y += v * Math.sin(this.th) * dt
      const L2 = locate(this.pts, this.x, this.y, this.th, this.hint)
      this.progress = L2.s / this.pts[this.pts.length - 1].s
      const ae = Math.abs(L2.e)
      this.maxErr = Math.max(this.maxErr, ae)
      this.sumErr += ae
      this.n++
      if (this.dropout && t >= this.dropout[0] && this.disturbedAt < this.dropout[0]) this.disturbedAt = this.dropout[0]
      if (this.disturbedAt >= 0 && this.recoverT < 0 && t > this.disturbedAt + 0.05 && ae < 5 && !this.lost(t)) this.recoverT = round(t - this.disturbedAt, 2)
      if (ae > OFF) this.off = true
      if (L2.end) {
        this.finished = true
        this.progress = 1
      }
      this.lastE = L2.e
      if (Math.round(t * 100) % 5 === 0) this.path.push(round(this.x, 0), round(this.y, 0))
    }
    this.stepShadow(t)
    this.rec.sample('e', t, round(this.lastE, 1))
    this.rec.sample('w', t, round(this.lastW, 3))
    if (t >= this.duration - 1e-9 || ((this.off || this.finished) && (this.shadow.off || this.shadow.progress >= 1))) this.done = true
  }

  private stepShadow(t: number) {
    const s = this.shadow
    if (s.off || s.progress >= 1) return
    const L = locate(this.pts, s.x, s.y, s.th, s.hint)
    s.hint = L.i
    const see = !this.lost(t) && Math.abs(L.e) <= SEE
    const w = see ? -0.06 * L.e : 0
    s.th += (w + this.bias) * 0.01
    s.x += this.v * Math.cos(s.th) * 0.01
    s.y += this.v * Math.sin(s.th) * 0.01
    const L2 = locate(this.pts, s.x, s.y, s.th, s.hint)
    const ae = Math.abs(L2.e)
    s.maxErr = Math.max(s.maxErr, ae)
    s.progress = L2.end ? 1 : L2.s / this.pts[this.pts.length - 1].s
    const dist = this.disturbedAt
    if (dist >= 0 && s.recoverT < 0 && t > dist + 0.05 && ae < 5 && !this.lost(t)) s.recoverT = round(t - dist, 2)
    if (ae > OFF) s.off = true
  }

  frame() {
    const items: SkItem[] = []
    const xs = this.pts.map((p) => p.x)
    const ys = this.pts.map((p) => p.y)
    const x0 = Math.min(...xs) - 80
    const x1 = Math.max(...xs) + 80
    const y0 = Math.min(...ys) - 80
    const y1 = Math.max(...ys) + 80
    const sc = Math.min(480 / (x1 - x0), 200 / (y1 - y0))
    const X = (x: number) => 10 + (x - x0) * sc
    const Y = (y: number) => 210 - (y - y0) * sc
    const line: number[] = []
    for (let i = 0; i < this.pts.length; i += 5) line.push(X(this.pts[i].x), Y(this.pts[i].y))
    items.push(sk.poly(line, { c: 'muted', w: Math.max(2, 50 * sc) }))
    items.push(sk.poly(line, { c: 'ink', w: 1 }))
    const path: number[] = []
    for (let i = 0; i < this.path.length; i += 2) path.push(X(this.path[i]), Y(this.path[i + 1]))
    if (path.length >= 4) items.push(sk.poly(path, { c: this.off ? 'bad' : 'accent', w: 2 }))
    items.push(sk.circle(X(this.x), Y(this.y), 5, { fill: this.off ? 'bad' : 'ok', c: 'ink' }))
    items.push(sk.circle(X(this.shadow.x), Y(this.shadow.y), 4, { fill: 'none', c: 'warn', sw: 2 }))
    items.push(sk.text(10, 14, { t: '@progress', post: ` ${Math.round(this.progress * 100)} %` }, { size: 10 }))
    if (this.lost(this.t)) items.push(sk.text(490, 14, '@lost', { anchor: 'end', size: 10, c: 'warn' }))
    return { t: this.t, line: 0, sk: { w: 500, h: 220, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    const metrics = {
      progress: round(this.progress * 100, 1),
      offTrack: this.off,
      completed: this.finished,
      maxErr: round(this.maxErr, 1),
      meanErr: round(this.sumErr / Math.max(1, this.n), 1),
      recoverT: this.disturbedAt < 0 ? 0 : this.recoverT < 0 ? 99 : this.recoverT,
      lowConfPct: round((this.lowConf / Math.max(1, this.n)) * 100, 1),
      minConf: round(this.minConf, 2),
      fallbackPct: round((this.fallback / Math.max(1, this.n)) * 100, 1),
      examples: this.data.length,
      pProgress: round(this.shadow.progress * 100, 1),
      pMaxErr: round(this.shadow.maxErr, 1),
      pRecoverT: this.disturbedAt < 0 ? 0 : this.shadow.recoverT < 0 ? 99 : this.shadow.recoverT,
    }
    const truth = { speed: this.v, length: round(this.pts[this.pts.length - 1].s, 0), progress: metrics.progress, recoverT: metrics.recoverT, pProgress: metrics.pProgress, pRecoverT: metrics.pRecoverT }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: [], error: null }
  }
}

export const cloneScene: SceneDef = { kind: 'clone', sketch: true, create: (ctx: SceneContext) => new CloneRunner(ctx.params, ctx.config) }
