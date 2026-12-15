/**
 * S10 "An automatic production cell": a table-top cell with six ports.
 *
 *   A — belt motor (0.2 mm of belt per motor degree)
 *   B — indexer motor: one part leaves the magazine each time the shaft
 *       passes 180° + k·360° (a 720° turn feeds two)
 *   C — color sensor over the measuring station (x = 200 mm): the part's
 *       face color while it covers the spot, the black belt otherwise
 *   D — distance sensor across the belt at the station: ~40 mm with a
 *       part in front, 200 mm (the far wall) without
 *   E — reject pusher at x = 300 mm, a crank: out while its shaft is
 *       between 45° and 315° of a turn
 *   F — force sensor used as the operator's reset button
 *
 * Parts are 30 mm long; they ride the belt and leave at x = 420 mm. A part
 * marked `jam` sticks at the station; when the belt has stood still for 1 s
 * the operator frees it (the part stays where it is) and presses the reset
 * button for 0.6 s. Parts never overlap: a part behind a stuck one waits.
 * `load` brakes the belt motor (a heavy batch), so the real belt speed can
 * fall below the set speed: timing by the clock then drifts, timing by belt
 * degrees does not.
 *
 * The program's own counters are read from its globals `count` and
 * `rejected` and compared with what really happened.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { Motor } from '../physics/motor'
import { PyRuntime } from '../python/runtime'
import { COLOR_CODES, type ColorDevice, type DistanceDevice, type ForceDevice, type MotorDevice, type SpikeBus, spikeModules } from '../python/spike-api'
import { varsOf } from './trace'

export const BELT_MM_PER_DEG = 0.2
export const STATION = 200
export const PUSHER = 300
export const END = 420
export const PART = 30

type Kind = 'ok' | 'defect' | 'flipped'
const FACE: Record<Kind, number> = { ok: COLOR_CODES.WHITE, defect: COLOR_CODES.RED, flipped: COLOR_CODES.YELLOW }

export interface CellParams {
  parts?: { kind?: Kind; jam?: boolean }[]
  /** Load on the belt motor, N·m (a heavy batch): the belt cannot reach high set speeds. */
  load?: number
  duration?: number
}

interface Part {
  id: number
  kind: Kind
  x: number
  jam: boolean
  stuck: boolean
  done: 'out' | 'rejected' | null
  seen: boolean
}

class CellRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: CellParams
  private readonly rec = new Recorder()
  private readonly belt = new Motor()
  private readonly feeder = new Motor()
  private readonly pusher = new Motor()
  private readonly py: PyRuntime
  private readonly duration: number
  private readonly queue: Part[]
  private readonly parts: Part[] = []
  private shown = ''
  private ended = false
  private endAt = Infinity
  private feedCrossed = 0
  private feedCmds = 0
  private feedsPerCmd: number[] = []
  private overlaps = 0
  private underNow = 0
  private jamT = -1
  private jamStopT = -1
  private stillT = 0
  private clearedT = -1
  private resumed = false
  private buttonUntil = -1
  private outTimes: number[] = []
  private falseJams = 0
  private beltWasMoving = false

  constructor(params: Params, cfg: Config, _seed: number) {
    this.p = params as unknown as CellParams
    this.duration = this.p.duration ?? 20
    this.queue = (this.p.parts ?? []).map((q, i) => ({ id: i + 1, kind: q.kind ?? 'ok', x: 0, jam: !!q.jam, stuck: false, done: null, seen: false }))
    this.rec.add('belt', 'mm/s', 0.05)
    this.rec.add('dist', 'mm', 0.02)
    const motor = (m: Motor, onCmd?: () => void): MotorDevice => ({
      kind: 'motor',
      run: (v) => m.run(v),
      stop: (mode) => m.stop(mode),
      moveTo: (target, v, stop) => {
        onCmd?.()
        return m.moveTo(target, v, stop)
      },
      runForTime: (ms, v, stop) => m.runFor(ms / 1000, v, stop),
      relative: () => m.relative(),
      absolute: () => m.absolute(),
      resetRelative: (v) => m.resetRelative(v),
      velocity: () => Math.round(m.speed),
    })
    const devA = motor(this.belt)
    const devB = motor(this.feeder, () => {
      this.feedsPerCmd.push(this.feedCrossed)
      this.feedCmds++
    })
    const devE = motor(this.pusher)
    const color: ColorDevice = {
      kind: 'color',
      color: () => this.colorNow(),
      reflection: () => (this.colorNow() === COLOR_CODES.BLACK ? 5 : 80),
      rgbi: () => [0, 0, 0, 0],
    }
    const dist: DistanceDevice = { kind: 'distance', mm: () => (this.present() ? 40 : 200) }
    const button: ForceDevice = { kind: 'force', newtons: () => (this.t < this.buttonUntil ? 6 : 0), pressed: () => this.t < this.buttonUntil }
    const bus: SpikeBus = {
      now: () => this.t * 1000,
      device: (port) => ({ A: devA, B: devB, C: color, D: dist, E: devE, F: button })[port] ?? null,
      display: (s) => {
        if (s === this.shown) return
        this.shown = s
        this.rec.event({ t: this.t, kind: 'display', src: 'program', text: s })
      },
      beep: () => this.rec.event({ t: this.t, kind: 'sound', src: 'program' }),
      light: () => {},
    }
    this.py = new PyRuntime(text(cfg.program), { modules: spikeModules(bus) })
  }

  private partAtStation(): Part | undefined {
    return this.parts.find((q) => !q.done && Math.abs(q.x - STATION) <= 12)
  }
  private present() {
    return this.parts.some((q) => !q.done && Math.abs(q.x - STATION) <= PART / 2 + 5)
  }
  private colorNow(): number {
    const q = this.partAtStation()
    return q ? FACE[q.kind] : COLOR_CODES.BLACK
  }

  /** A part leaves the magazine each time the indexer passes 180° + k·360°. */
  private feed(prev: number, now: number) {
    const k0 = Math.floor((prev - 180) / 360)
    const k1 = Math.floor((now - 180) / 360)
    for (let k = k0; k < k1; k++) {
      const next = this.queue.shift()
      if (!next) return
      this.feedCrossed++
      const last = this.parts.filter((q) => !q.done).sort((a, b) => a.x - b.x)[0]
      if (last && last.x < PART) this.overlaps++
      next.x = last && last.x < PART ? last.x - PART : 0
      this.parts.push(next)
      this.rec.event({ t: this.t, kind: 'feed', src: 'model', text: `#${next.id}` })
    }
  }

  step(_inputs: LabInput[]) {
    this.py.tick(this.t * 1000)
    const fPrev = this.feeder.angle
    const load = this.p.load ?? 0
    this.belt.step(DT, (m) => (Math.abs(m.speed) < 2 ? 0 : Math.sign(m.speed) * load))
    this.feeder.step(DT, 0)
    this.pusher.step(DT, 0)
    this.feed(fPrev, this.feeder.angle)
    // Parts ride the belt front to back; a stuck part blocks the ones behind it.
    const dx = this.belt.speed * BELT_MM_PER_DEG * DT
    const live = this.parts.filter((q) => !q.done).sort((a, b) => b.x - a.x)
    let limit = Infinity
    for (const q of live) {
      if (q.jam && !q.stuck && q.x + dx >= STATION && q.x < STATION + 1) {
        q.stuck = true
        q.x = STATION
        if (this.jamT < 0) {
          this.jamT = this.t
          this.rec.event({ t: this.t, kind: 'jam', src: 'model', text: `#${q.id}` })
        }
      }
      const want = q.stuck ? q.x : q.x + dx
      q.x = Math.min(want, limit - PART)
      limit = q.x
    }
    // Two parts in the sensor zone at once: the station cannot tell them apart.
    const under = live.filter((q) => Math.abs(q.x - STATION) <= PART / 2 + 5).length
    if (under >= 2 && this.underNow < 2) this.overlaps++
    this.underNow = under
    // The pusher: out between 45° and 315° of its turn.
    const a = ((this.pusher.angle % 360) + 360) % 360
    if (a > 45 && a < 315) {
      for (const q of live) {
        if (!q.stuck && Math.abs(q.x - PUSHER) <= 18 && !q.done) {
          q.done = 'rejected'
          this.rec.event({ t: this.t, kind: 'reject', src: 'model', text: `#${q.id}` })
        }
      }
    }
    for (const q of live) {
      if (!q.done && q.x >= END) {
        q.done = 'out'
        this.outTimes.push(this.t)
        this.rec.event({ t: this.t, kind: 'out', src: 'model', text: `#${q.id}` })
      }
      if (q.x > STATION + 12) q.seen = true
    }
    // A belt stop with a part at the station and nothing stuck is a false jam alarm.
    const moving = Math.abs(this.belt.speed) > 20
    if (this.beltWasMoving && Math.abs(this.belt.speed) < 5) {
      if (this.present() && !this.parts.some((q) => q.stuck && !q.done)) {
        this.falseJams++
        this.rec.event({ t: this.t, kind: 'falseJam', src: 'model' })
      }
      this.beltWasMoving = false
    } else if (moving) this.beltWasMoving = true
    // The operator: frees a stuck part when the belt has stood for 1 s.
    const stuck = this.parts.find((q) => q.stuck && !q.done)
    if (stuck) {
      if (Math.abs(this.belt.speed) < 5) {
        if (this.jamStopT < 0) this.jamStopT = this.t
        this.stillT += DT
      } else this.stillT = 0
      if (this.stillT >= 1) {
        stuck.stuck = false
        stuck.jam = false
        this.clearedT = this.t
        this.buttonUntil = this.t + 0.6
        this.rec.event({ t: this.t, kind: 'cleared', src: 'model' })
      }
    } else if (this.clearedT >= 0 && !this.resumed && Math.abs(this.belt.speed) > 20) this.resumed = true
    this.t = round(this.t + DT, 6)
    this.rec.sample('belt', this.t, this.belt.speed * BELT_MM_PER_DEG)
    this.rec.sample('dist', this.t, this.present() ? 40 : 200)
    if (this.py.finished && !this.ended) {
      this.ended = true
      this.endAt = Math.min(this.duration, this.t + 0.5)
    }
    const allDone = this.queue.length === 0 && this.parts.length > 0 && this.parts.every((q) => q.done)
    if (allDone && !this.ended) {
      this.ended = true
      this.endAt = Math.min(this.duration, this.t + 0.5)
    }
    if (this.t >= Math.min(this.duration, this.endAt) - 1e-9 || (this.py.error && this.t > 0.2)) this.done = true
  }

  frame() {
    return {
      t: this.t,
      parts: this.parts.filter((q) => !q.done).map((q) => ({ id: q.id, x: round(q.x, 1), kind: q.kind, stuck: q.stuck })),
      waiting: this.queue.length,
      out: this.parts.filter((q) => q.done === 'out').length,
      rejected: this.parts.filter((q) => q.done === 'rejected').length,
      pusher: round(((this.pusher.angle % 360) + 360) % 360, 0),
      feeder: round(((this.feeder.angle % 360) + 360) % 360, 0),
      belt: round(this.belt.speed * BELT_MM_PER_DEG, 0),
      button: this.t < this.buttonUntil,
      screen: this.shown,
      line: this.py.line,
    }
  }

  finish(): ReturnType<SceneRunner['finish']> {
    const g = (k: string) => {
      const v = this.py.globals.get(k)
      return typeof v === 'number' && Number.isFinite(v) ? v : -1
    }
    const out = this.parts.filter((q) => q.done === 'out')
    const rej = this.parts.filter((q) => q.done === 'rejected')
    const passed = this.parts.filter((q) => q.seen || q.done === 'rejected').length
    const gaps = this.outTimes.slice(1).map((t, i) => t - this.outTimes[i])
    const takt = gaps.length ? gaps.reduce((s, v) => s + v, 0) / gaps.length : 0
    const shownNum = this.shown !== '' && Number.isFinite(Number(this.shown)) ? Number(this.shown) : -9999
    const feeds = this.feedsPerCmd.map((v, i) => (i + 1 < this.feedsPerCmd.length ? this.feedsPerCmd[i + 1] - v : this.feedCrossed - v))
    const all = [...this.parts, ...this.queue]
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        shown: this.shown,
        shownNum,
        fed: this.parts.length,
        out: out.length,
        rejected: rej.length,
        wrongRejects: rej.filter((q) => q.kind !== 'defect').length,
        missedDefects: out.filter((q) => q.kind === 'defect').length,
        doubleFeeds: feeds.filter((n) => n > 1).length,
        overlaps: this.overlaps,
        jamStopDelay: this.jamT >= 0 ? (this.jamStopT >= 0 ? round(this.jamStopT - this.jamT, 2) : 99) : -1,
        resumed: this.resumed,
        falseJams: this.falseJams,
        takt: round(takt, 2),
        progCount: g('count'),
        progRejected: g('rejected'),
        countOk: g('count') === passed,
        progFlips: g('flips'),
        flipsOk: g('flips') === all.filter((q) => q.kind === 'flipped').length,
        rejOk: g('rejected') === rej.length,
      },
      truth: {
        passed,
        firstFace: all.length ? FACE[[...all].sort((a, b) => a.id - b.id)[0].kind] : -1,
        defects: all.filter((q) => q.kind === 'defect').length,
        flipped: all.filter((q) => q.kind === 'flipped').length,
        takt: round(takt, 2),
        travel: round((PUSHER - STATION) / BELT_MM_PER_DEG, 0),
      },
      log: this.py.log,
      vars: varsOf(this.py),
      error: this.py.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }
}

export const cellScene: SceneDef = {
  kind: 'cell',
  create: (ctx: SceneContext) => new CellRunner(ctx.params, ctx.config, ctx.seed),
}
