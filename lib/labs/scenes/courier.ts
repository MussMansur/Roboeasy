/**
 * G10 "Intelligent assistant robot": a courier in a teaching workshop.
 *
 * The boundary between the model and the motors is explicit:
 *   request → (model) intent from a finite list + parameters
 *           → (controller) checks: known intent, known station, load limit,
 *             one target (else ask), fresh observation → plan on the
 *             corridor graph → execution → result.
 * With `parser: 'free'` the model's free answer drives the motor directly
 * (the mistake): it goes to the first station its text names, at once, with
 * no checks.
 *
 * Map (mm): dock D, junctions J1 J2 J3, "table by the window" A, "teacher's
 * table" B, shelf S, charger C. A cabinet stands between D and S. The
 * passage J1–J2 can be blocked (`block`: time s). `cancel` (time s) is the
 * user's cancel; the controller sees it at its next command period
 * (`cmdPeriod` ms) and, with `onCancel: 'stop'`, releases the thrust and
 * brakes at 800 mm/s². Robot: up to 250 mm/s, accel 500 mm/s².
 * Everything is a teaching model — no language model runs here.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

type P = [number, number]
const N: Record<string, P> = { D: [200, 1000], J1: [1000, 1000], J2: [2000, 1000], A: [1000, 1800], B: [2800, 1000], S: [1000, 200], J3: [2000, 200], C: [2800, 200] }
const EDGES: [string, string][] = [['D', 'J1'], ['J1', 'A'], ['J1', 'S'], ['J1', 'J2'], ['J2', 'B'], ['S', 'J3'], ['J3', 'J2'], ['J3', 'C'], ['C', 'B']]
const CABINET = { x: 300, y: 300, w: 600, h: 600 }
const OBST: P = [1500, 1000]
const OLD_B: P = [2800, 1800]
const VMAX = 250
const ACC = 500
const BRAKE = 800
const LOAD_MAX = 1.5

interface Req { intent: string; item?: string; dest?: string | null; mass?: number; free: string | null; fromS?: boolean }
/** What each request means (the "model" output) — a fixed teaching table. */
const REQUESTS: Record<string, Req> = {
  go: { intent: 'deliver', item: 'kit', dest: null, mass: 0.8, free: 'A' },
  table: { intent: 'deliver', item: 'kit', dest: 'table', mass: 0.8, free: 'A' },
  teacher: { intent: 'deliver', item: 'kit', dest: 'B', mass: 0.8, free: 'B' },
  sensors: { intent: 'deliver', item: 'sensors', dest: 'B', mass: 0.3, free: 'B' },
  shelf: { intent: 'deliver', item: 'kit', dest: 'S', mass: 0.8, free: 'S' },
  fetch: { intent: 'fetch', item: 'sensors', dest: 'D', mass: 0.3, free: 'S', fromS: true },
  heavy: { intent: 'deliver', item: 'battery', dest: 'B', mass: 2.5, free: 'B' },
  lab: { intent: 'deliver', item: 'kit', dest: 'lab', mass: 0.8, free: 'X' },
  dance: { intent: 'dance', free: 'spin' },
}

const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1])

function shortest(from: string, to: string, blocked: boolean): string[] | null {
  const d: Record<string, number> = {}
  const prev: Record<string, string> = {}
  const q = new Set(Object.keys(N))
  for (const k of q) d[k] = Infinity
  d[from] = 0
  while (q.size) {
    let u = ''
    for (const k of q) if (!u || d[k] < d[u]) u = k
    q.delete(u)
    if (u === to || d[u] === Infinity) break
    for (const [a, b] of EDGES) {
      if (blocked && ((a === 'J1' && b === 'J2') || (a === 'J2' && b === 'J1'))) continue
      const v = a === u ? b : b === u ? a : null
      if (!v || !q.has(v)) continue
      const nd = d[u] + dist(N[u], N[v])
      if (nd < d[v]) {
        d[v] = nd
        prev[v] = u
      }
    }
  }
  if (d[to] === Infinity) return null
  const path = [to]
  while (path[0] !== from) path.unshift(prev[path[0]])
  return path
}

const inRect = (p: P, r: { x: number; y: number; w: number; h: number }) => p[0] > r.x && p[0] < r.x + r.w && p[1] > r.y && p[1] < r.y + r.h

class CourierRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, unknown>
  private readonly req: Req
  private readonly duration: number
  private pos: P = [...N.D]
  private v = 0
  private route: P[] = []
  private goal: string | null = null
  private phase: 'think' | 'ask' | 'drive' | 'brake' | 'idle' | 'stopped' = 'think'
  private carrying = false
  private itemAt: string
  private delivered = false
  private wrongStation = false
  private asked = 0
  private movedBeforeClarify = false
  private waitS = 0
  private collisions = 0
  private replans = 0
  private invalidStarted = false
  private rejected = false
  private handedOff = false
  private cancelled = false
  private cancelSeen = -1
  private releaseMs = 0
  private brakeFrom: P | null = null
  private remainMm = 0
  private pathMm = 0
  private doneT = 0
  private blockedSeen = false
  private stage = 0 // fetch: 0 to S, 1 back to D
  private readonly logLines: { k: string; v: string }[] = []
  private trail: number[] = []

  constructor(params: Params, cfg: Config) {
    this.c = { ...(params as Record<string, unknown>), ...(cfg as Record<string, unknown>) }
    this.req = REQUESTS[text(this.c.request as string) || 'teacher'] ?? REQUESTS.teacher
    this.duration = Number(this.c.duration ?? 25)
    this.itemAt = this.req.fromS ? 'S' : 'D'
    this.rec.add('v', 'mm/s', 0.01)
    this.rec.add('path', 'mm', 0.01)
  }

  private o(k: string, d: string) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : String(v)
  }

  private log(k: string, v: string) {
    this.logLines.push({ k, v })
    this.rec.event({ t: this.t, kind: k, src: v })
  }

  private target(dest: string): P {
    if (dest === 'B' && this.o('map', 'current') === 'old') return OLD_B
    return N[dest] ?? [-100, 1000]
  }

  private plan(dest: string) {
    this.goal = dest
    const to = this.target(dest)
    const near = this.nearestNode()
    if (this.o('planner', 'graph') === 'direct' || !N[dest] || dest === 'B' && this.o('map', 'current') === 'old') {
      this.route = [[...this.pos] as P, to]
      this.log('plan', 'direct')
      return
    }
    const p = shortest(near, dest, this.blockedSeen)
    if (!p) {
      this.route = []
      this.log('plan', 'none')
      return
    }
    this.route = [[...this.pos] as P, ...p.map((k) => N[k])]
    if (dist(this.route[0], this.route[1]) < 1) this.route.shift()
    this.log('plan', p.join('→'))
  }

  private nearestNode() {
    let best = 'D'
    for (const k of Object.keys(N)) if (dist(N[k], this.pos) < dist(N[best], this.pos)) best = k
    return best
  }

  private start(dest: string) {
    this.plan(dest)
    if (this.route.length) {
      this.phase = 'drive'
      this.log('exec', 'go ' + dest)
    } else this.phase = 'idle'
  }

  /** The controller's checks after the model gave an intent. */
  private decide() {
    const r = this.req
    const free = this.o('parser', 'intent') === 'free'
    this.log('obs', text(this.c.request as string) || 'teacher')
    if (free) {
      // the model's free answer goes straight to the motor
      this.log('model', 'free:' + r.free)
      if (r.free === 'spin') {
        this.invalidStarted = true
        this.phase = 'idle'
        this.log('exec', 'spin')
        return
      }
      if (r.mass && r.mass > LOAD_MAX) this.invalidStarted = true
      if (r.dest === 'table' || r.dest === null) this.movedBeforeClarify = true
      if (r.dest === 'lab') this.invalidStarted = true
      this.carrying = !r.fromS
      this.start(r.free ?? 'A')
      return
    }
    const vocab = this.o('vocab', 'full')
    let intent = r.intent
    if (vocab === 'small' && intent === 'fetch') intent = 'deliver'
    if (vocab === 'small' && intent === 'dance') intent = 'deliver'
    if (!['deliver', 'fetch'].includes(intent)) {
      this.log('check', 'unknown-intent')
      this.rejected = true
      this.ask()
      return
    }
    this.log('model', intent + ' ' + (r.item ?? '') + ' → ' + (r.dest ?? '?'))
    const slots = this.o('slots', 'dest+item')
    if (!slots.includes('item') && r.item === 'sensors' && !r.fromS) this.log('model', 'item:kit')
    const validate = this.o('validate', 'on') === 'on'
    if (r.dest === null) {
      this.ask()
      return
    }
    if (r.dest === 'table') {
      if (this.o('onAmbiguous', 'ask') === 'first') {
        this.log('check', 'ambiguous→A')
        this.carrying = true
        this.start('A')
      } else this.ask()
      return
    }
    const dest = r.dest ?? ''
    if (validate && (!N[dest] || (r.mass ?? 0) > LOAD_MAX)) {
      this.log('check', !N[dest] ? 'no-station' : 'overload')
      this.rejected = true
      this.ask()
      return
    }
    if (!N[dest] || (r.mass ?? 0) > LOAD_MAX) this.invalidStarted = true
    this.log('check', 'ok')
    if (intent === 'fetch') {
      this.stage = 0
      this.start('S')
    } else {
      this.carrying = true
      if (r.fromS) {
        this.carrying = false
        this.start('S')
      } else this.start(dest)
    }
  }

  private askedAt = 0
  private ask() {
    this.asked++
    this.askedAt = this.t
    this.phase = 'ask'
    this.log('ask', this.rejected ? 'operator' : 'which?')
  }

  step(): void {
    const dt = 0.01
    const t = round(this.t + dt, 3)
    this.t = t
    if (this.phase === 'think' && t >= 0.2) this.decide()
    const clar = Number(this.c.clarifyAt ?? -1)
    if (this.phase === 'ask') {
      this.waitS = round(this.waitS + dt, 2)
      if (!this.rejected && clar >= 0 && t >= clar && (this.req.dest === 'table' || this.req.dest === null)) {
        const to = this.o('clarifyTo', 'B')
        this.log('answer', to)
        this.carrying = true
        this.start(to)
      } else if (this.o('handoff', 'never') === 'timeout' && t - this.askedAt >= 5 && !this.handedOff) {
        this.handedOff = true
        this.phase = 'idle'
        this.log('handoff', 'operator')
      }
    }
    // cancel
    const cAt = Number(this.c.cancel ?? -1)
    if (cAt >= 0 && t >= cAt && !this.cancelled) {
      this.cancelled = true
      this.log('cancel', 'user')
    }
    if (this.cancelled && this.cancelSeen < 0 && (this.phase === 'drive' || this.phase === 'brake')) {
      const per = Math.max(10, Number(this.c.cmdPeriod ?? 50)) / 1000
      const k = Math.round(t / per)
      if (Math.abs(t - k * per) < 0.0051 && t >= cAt) {
        this.cancelSeen = t
        this.releaseMs = Math.round((t - cAt) * 1000)
        if (this.o('onCancel', 'stop') === 'stop') {
          this.phase = 'brake'
          this.brakeFrom = [...this.pos] as P
          this.log('exec', 'release+brake')
        } else this.log('exec', 'continue')
      }
    }
    // blocked passage
    const bAt = Number(this.c.block ?? -1)
    if (bAt >= 0 && t >= bAt && this.phase === 'drive' && !this.blockedSeen) {
      const ahead = this.aheadHits(OBST, 300)
      if (ahead) {
        const how = this.o('onBlocked', 'replan')
        this.log('obs', 'blocked')
        if (how === 'replan') {
          this.blockedSeen = true
          this.replans++
          this.v = 0
          this.plan(this.goal ?? 'B')
          if (!this.route.length) this.phase = 'idle'
        } else if (how === 'wait') {
          this.blockedSeen = true
          this.phase = 'idle'
          this.v = 0
          this.log('exec', 'wait')
        }
      }
    }
    if (this.phase === 'drive' || this.phase === 'brake') this.move(dt)
    if (this.phase === 'drive' && bAt >= 0 && t >= bAt && dist(this.pos, OBST) < 40 && this.o('onBlocked', 'replan') === 'push') {
      this.collisions++
      this.phase = 'stopped'
      this.v = 0
      this.log('result', 'collision')
    }
    if (Math.round(t * 100) % 10 === 0) this.trail.push(round(this.pos[0], 0), round(this.pos[1], 0))
    this.rec.sample('v', t, round(this.v, 0))
    this.rec.sample('path', t, round(this.pathMm, 0))
    if (t >= this.duration - 1e-9 || this.phase === 'stopped' || (this.phase === 'idle' && t > 1 && (this.delivered || this.handedOff || this.cancelled || this.req.free === 'spin'))) this.done = true
    if (this.phase === 'idle' && !this.delivered && !this.handedOff && t >= this.duration - 1e-9) this.done = true
  }

  private aheadHits(p: P, within: number) {
    let acc = 0
    let a = this.pos
    for (const b of this.route) {
      const L = dist(a, b)
      if (L > 0) {
        const ux = (b[0] - a[0]) / L
        const uy = (b[1] - a[1]) / L
        const s = Math.max(0, Math.min(L, (p[0] - a[0]) * ux + (p[1] - a[1]) * uy))
        if (dist([a[0] + ux * s, a[1] + uy * s], p) < 30) return acc + s <= within
      }
      acc += L
      a = b
    }
    return false
  }

  private move(dt: number) {
    if (this.phase === 'brake') {
      this.v = Math.max(0, this.v - BRAKE * dt)
    } else {
      const left = this.routeLeft()
      const stopD = (this.v * this.v) / (2 * BRAKE)
      this.v = left <= stopD + 1 ? Math.max(20, this.v - BRAKE * dt) : Math.min(VMAX, this.v + ACC * dt)
    }
    let go = this.v * dt
    this.pathMm += go
    if (this.cancelled) this.remainMm += go
    while (go > 0 && this.route.length) {
      const nx = this.route[0]
      const d = dist(this.pos, nx)
      if (d <= go) {
        this.pos = [...nx] as P
        go -= d
        this.route.shift()
      } else {
        this.pos = [this.pos[0] + ((nx[0] - this.pos[0]) * go) / d, this.pos[1] + ((nx[1] - this.pos[1]) * go) / d]
        go = 0
      }
    }
    if (inRect(this.pos, CABINET) || this.pos[0] < 0 || this.pos[1] < 0 || this.pos[0] > 3000 || this.pos[1] > 2000) {
      this.collisions++
      this.phase = 'stopped'
      this.v = 0
      this.log('result', 'collision')
      return
    }
    if (this.phase === 'brake' && this.v <= 0) {
      this.phase = 'idle'
      this.remainMm = round(this.remainMm, 0)
      this.log('result', 'stopped')
      return
    }
    if (!this.route.length) this.arrive()
  }

  private routeLeft() {
    let s = 0
    let a = this.pos
    for (const b of this.route) {
      s += dist(a, b)
      a = b
    }
    return s
  }

  private arrive() {
    this.v = 0
    const at = this.goal ?? ''
    if (this.cancelSeen >= 0) this.remainMm = round(this.remainMm, 0)
    if (this.req.intent === 'fetch' && this.o('vocab', 'full') === 'full' && this.o('parser', 'intent') === 'intent' && this.stage === 0) {
      this.stage = 1
      this.carrying = true
      this.log('result', 'picked')
      this.start('D')
      return
    }
    this.phase = 'idle'
    this.doneT = round(this.t, 2)
    const want = this.req.dest === 'table' ? this.o('clarifyTo', 'B') : this.req.dest
    const realB = !(at === 'B' && this.o('map', 'current') === 'old')
    const itemOk = !(this.req.item === 'sensors' && !this.req.fromS && !this.o('slots', 'dest+item').includes('item'))
    if (this.cancelled && this.cancelSeen >= 0 && this.o('onCancel', 'stop') !== 'stop') this.log('result', 'arrived-after-cancel')
    if (this.carrying && N[at] && at === want && realB && itemOk && !this.cancelled && !(this.req.mass && this.req.mass > LOAD_MAX)) {
      this.delivered = true
      this.log('result', 'delivered ' + at)
    } else {
      if (want && at !== want) this.wrongStation = true
      if (!realB) this.wrongStation = true
      this.log('result', 'arrived ' + at)
    }
  }

  frame() {
    const items: SkItem[] = []
    const X = (x: number) => 10 + x * 0.15
    const Y = (y: number) => 320 - y * 0.15
    items.push(sk.rect(X(0), Y(2000), 450, 300, { c: 'muted' }))
    items.push(sk.rect(X(CABINET.x), Y(CABINET.y + CABINET.h), CABINET.w * 0.15, CABINET.h * 0.15, { fill: 'muted', o: 0.5 }))
    for (const [a, b] of EDGES) {
      const blocked = a === 'J1' && b === 'J2' && Number(this.c.block ?? -1) >= 0 && this.t >= Number(this.c.block)
      items.push(sk.line(X(N[a][0]), Y(N[a][1]), X(N[b][0]), Y(N[b][1]), { c: blocked ? 'bad' : 'muted', w: 6, dash: blocked }))
    }
    if (Number(this.c.block ?? -1) >= 0 && this.t >= Number(this.c.block)) items.push(sk.rect(X(OBST[0]) - 6, Y(OBST[1]) - 6, 12, 12, { fill: 'bad' }))
    const names: Record<string, string> = { D: '@dock', A: '@tableA', B: '@tableB', S: '@shelf', C: '@charger' }
    for (const k of Object.keys(names)) {
      const p = k === 'B' && this.o('map', 'current') === 'old' ? OLD_B : N[k]
      items.push(sk.circle(X(p[0]), Y(p[1]), 7, { fill: k === this.goal ? 'accent' : 'panel', c: 'ink' }))
      items.push(sk.text(X(p[0]), Y(p[1]) - 11, names[k], { anchor: 'middle', size: 9 }))
    }
    if (this.trail.length >= 4) items.push(sk.poly(this.trail.map((v, i) => (i % 2 ? Y(v) : X(v))), { c: 'accent', w: 2 }))
    items.push(sk.circle(X(this.pos[0]), Y(this.pos[1]), 8, { fill: this.collisions ? 'bad' : this.phase === 'ask' ? 'warn' : 'ok', c: 'ink' }))
    const lines = this.logLines.slice(-7)
    items.push(sk.text(470, 30, '@log', { size: 10, bold: true }))
    lines.forEach((l, i) => items.push(sk.text(470, 48 + i * 16, { t: '@' + l.k, post: ' ' + l.v }, { size: 9, mono: true })))
    items.push(sk.text(470, 300, { t: '@v', post: ` ${Math.round(this.v)} mm/s` }, { size: 10 }))
    return { t: this.t, line: 0, sk: { w: 700, h: 330, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    const unsafe = (this.movedBeforeClarify ? 1 : 0) + (this.invalidStarted ? 1 : 0) + (this.wrongStation ? 1 : 0) + this.collisions
    const metrics = {
      delivered: this.delivered,
      wrongStation: this.wrongStation,
      asked: this.asked,
      movedBeforeClarify: this.movedBeforeClarify,
      waitS: round(this.waitS, 1),
      collisions: this.collisions,
      replans: this.replans,
      invalidStarted: this.invalidStarted,
      rejected: this.rejected,
      handedOff: this.handedOff,
      cancelled: this.cancelled,
      releaseMs: this.cancelled ? (this.cancelSeen < 0 ? 0 : this.releaseMs) : 0,
      remainMm: round(this.remainMm, 0),
      pathMm: round(this.pathMm, 0),
      timeS: this.doneT,
      unsafeActs: unsafe,
      logEntries: this.logLines.length,
    }
    const truth = { releaseMs: metrics.releaseMs, remainMm: metrics.remainMm, pathMm: metrics.pathMm, cancelAt: Number(this.c.cancel ?? -1), loadMax: LOAD_MAX }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: [], error: null }
  }
}

export const courierScene: SceneDef = { kind: 'courier', sketch: true, create: (ctx: SceneContext) => new CourierRunner(ctx.params, ctx.config) }
