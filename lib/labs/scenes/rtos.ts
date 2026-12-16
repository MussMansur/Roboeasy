/**
 * E07 "Tasks and queues": a teaching scheduler for one ESP32 core with a
 * sampling task, a consumer that writes to an SD card and a slow screen.
 *
 * Assumptions of the teaching scheduler (shown to the learner):
 * - one core, time in whole milliseconds (a 1 ms tick);
 * - the highest-priority ready task runs; equal priorities take turns in the
 *   order they became ready; a running task is preempted at the next tick;
 * - switching costs nothing; reading the sensor takes `sampleWork` ms, one
 *   queue item takes 1 ms to write, the screen takes `screenWork` ms;
 * - the SD card and the screen share one SPI bus.
 *
 * Config (controls): arch 'loop' (everything in loop()) or 'tasks';
 * wait 'until' (fixed grid, vTaskDelayUntil), 'delay' (delay after the work,
 * the period drifts) or 'spin' (busy wait); prioS / prioC / prioD; queueLen;
 * batch (items per consumer wake, 0 = all); onFull 'drop' or 'wait';
 * recv 'block' or 'poll'; bus 'mutex' or 'none'; consumer period and screen
 * work/period may be overridden by params or config.
 *
 * Measured on the half-open interval [0, duration): samples, the longest gap
 * between neighbouring samples, the consumer's work, losses and what is left
 * in the queue — samples = processed + dropped + left.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export interface RtosParams {
  period?: number
  sampleWork?: number
  consumerPeriod?: number
  screenWork?: number
  screenPeriod?: number
  /** An SD write that hangs: [start ms, extra ms]. */
  stall?: [number, number]
  duration?: number
}

type Id = 'S' | 'C' | 'D' | 'L'
interface Task { id: Id; prio: number; ready: boolean; readySince: number; wake: number; job: number; jobStart: number; items: number; holdsBus: boolean; waitBus: boolean; waitQueue: boolean }

const num = (v: unknown, d: number) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? d : Number(v))

class RtosRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, string | number>
  private readonly period: number
  private readonly sampleWork: number
  private readonly cPeriod: number
  private readonly dWork: number
  private readonly dPeriod: number
  private readonly duration: number
  private readonly tasks: Task[] = []
  private ms = 0
  private queue: number[] = []
  private samples: number[] = []
  private processed = 0
  private dropped = 0
  private maxDepth = 0
  private maxLatency = 0
  private corrupt = 0
  private busUser: Id | null = null
  private screenUpdates = 0
  private busy = 0
  private pendingSample = -1
  private lastScreen = -1e9
  private loopStage = 0
  private lane: Record<Id, number[]> = { S: [], C: [], D: [], L: [] }

  constructor(params: Params, cfg: Config) {
    const p = params as RtosParams
    // a setting comes from the learner's controls, else from the lesson's scene
    this.c = { ...(params as Record<string, string | number>), ...(cfg as Record<string, string | number>) }
    this.period = num(this.c.period, p.period ?? 10)
    this.sampleWork = num(this.c.sampleWork, p.sampleWork ?? 1)
    this.cPeriod = num(this.c.consumerPeriod, p.consumerPeriod ?? 40)
    this.dWork = num(this.c.screenWork, p.screenWork ?? 35)
    this.dPeriod = num(this.c.screenPeriod, p.screenPeriod ?? 100)
    this.duration = (p.duration ?? 1) * 1000
    this.stall = p.stall ?? null
    const mk = (id: Id, prio: number, wake: number): Task => ({ id, prio, ready: false, readySince: 0, wake, job: 0, jobStart: 0, items: 0, holdsBus: false, waitBus: false, waitQueue: false })
    if (this.arch === 'loop') this.tasks.push(mk('L', 1, 0))
    else {
      this.tasks.push(mk('S', num(this.c.prioS, 3), 0), mk('C', num(this.c.prioC, 2), this.cPeriod), mk('D', num(this.c.prioD, 1), 0))
    }
    for (const id of ['S', 'C', 'D', 'L'] as Id[]) this.rec.add(`run${id}`, '', 0.001)
    this.rec.add('depth', '', 0.001)
  }
  private readonly stall: [number, number] | null
  private stallUsed = false

  private get arch() {
    return text(this.c.arch) || 'tasks'
  }
  private opt(k: string, d: string) {
    return text(this.c[k]) || d
  }

  private task(id: Id) {
    return this.tasks.find((x) => x.id === id) as Task
  }

  private makeReady(x: Task, now: number) {
    if (!x.ready) {
      x.ready = true
      x.readySince = now
    }
  }

  /** Wake-ups and new jobs at the start of millisecond `now`. */
  private wakeUps(now: number) {
    for (const x of this.tasks) {
      if (x.waitQueue || x.waitBus || x.ready || x.job > 0) continue
      const spin = (x.id === 'S' && this.opt('wait', 'until') === 'spin') || (x.id === 'C' && this.opt('recv', 'block') === 'poll')
      if (spin) {
        this.makeReady(x, now)
        continue
      }
      if (now >= x.wake) this.makeReady(x, now)
    }
  }

  private startJob(x: Task, now: number) {
    if (x.job > 0) return
    if (x.id === 'S') {
      if (this.opt('wait', 'until') === 'spin' && now < x.wake) return
      x.job = this.sampleWork
    } else if (x.id === 'C') {
      if (this.opt('recv', 'block') === 'poll' && !this.queue.length) return
      const batch = num(this.c.batch, 0)
      x.items = batch > 0 ? Math.min(batch, this.queue.length) : this.queue.length
      x.job = x.items
      if (this.stall && !this.stallUsed && now >= this.stall[0] && x.items) {
        x.job += this.stall[1]
        this.stallUsed = true
      }
    } else if (x.id === 'D') x.job = this.dWork
    else if (x.id === 'L') {
      // loop(): read the sensor, write what is due, draw when due, then delay(period)
      if (this.loopStage === 0) x.job = this.sampleWork
      else if (this.loopStage === 1) {
        x.items = now - this.lastWrite >= this.cPeriod ? this.queue.length : 0
        x.job = x.items
        if (x.items) this.lastWrite = now
      } else {
        x.items = now - this.lastScreen >= this.dPeriod ? 1 : 0
        x.job = x.items ? this.dWork : 0
      }
    }
    x.jobStart = now
  }
  private lastWrite = 0

  private needsBus(x: Task) {
    return x.id === 'D' || (x.id === 'C' && x.items > 0)
  }

  private finishJob(x: Task, now: number) {
    const end = now + 1
    if (x.holdsBus) {
      x.holdsBus = false
      if (this.busUser === x.id) this.busUser = null
      for (const y of this.tasks) if (y.waitBus) {
        y.waitBus = false
        this.makeReady(y, end)
      }
    }
    if (x.id === 'S' || (x.id === 'L' && this.loopStage === 0)) {
      this.pendingSample = x.jobStart
      this.pushSample(x)
    } else if (x.id === 'C' || (x.id === 'L' && this.loopStage === 1)) {
      for (let i = 0; i < x.items; i++) {
        const ts = this.queue.shift() as number
        if (ts < this.duration) {
          this.processed++
          this.maxLatency = Math.max(this.maxLatency, end - ts)
        }
      }
      this.wakeOthers(end)
    } else if (x.id === 'D' || (x.id === 'L' && this.loopStage === 2 && x.items > 0)) {
      if (x.jobStart < this.duration) this.screenUpdates++
      this.lastScreen = x.jobStart
    }
    // next wake
    x.ready = false
    if (x.id === 'S') {
      const w = this.opt('wait', 'until')
      x.wake = w === 'delay' ? end + this.period : x.wake + this.period
      if (w !== 'spin' && x.wake < end) x.wake = end
    } else if (x.id === 'C') x.wake = x.wake + this.cPeriod
    else if (x.id === 'D') x.wake = x.wake + this.dPeriod
    else if (x.id === 'L') {
      this.loopStage = (this.loopStage + 1) % 3
      x.wake = this.loopStage === 0 ? end + this.period : end
    }
  }

  private pushSample(x: Task) {
    const ts = this.pendingSample
    if (ts < 0) return
    const len = num(this.c.queueLen, 8)
    if (this.queue.length < len) {
      this.queue.push(ts)
      if (ts < this.duration) this.samples.push(ts)
      this.pendingSample = -1
    } else if (this.opt('onFull', 'drop') === 'drop' || x.id === 'L') {
      if (ts < this.duration) {
        this.samples.push(ts)
        this.dropped++
      }
      this.pendingSample = -1
    } else {
      x.waitQueue = true // blocked until the consumer frees a place
      return
    }
    this.maxDepth = Math.max(this.maxDepth, this.queue.length)
  }

  private wakeOthers(end: number) {
    const s = this.tasks.find((y) => y.waitQueue)
    if (s && this.pendingSample >= 0) {
      s.waitQueue = false
      this.pushSample(s)
      s.wake = Math.max(s.wake, end)
    }
  }

  /** One lab tick is 10 ms: ten scheduler ticks of 1 ms. */
  step(): void {
    for (let i = 0; i < 10 && !this.done; i++) this.tick()
  }

  private tick(): void {
    const now = this.ms
    this.wakeUps(now)
    // pick the highest priority ready task (FIFO among equals)
    const ready = this.tasks.filter((x) => x.ready && !x.waitBus && !x.waitQueue)
    ready.sort((a, b) => b.prio - a.prio || a.readySince - b.readySince)
    let ran: Task | null = null
    for (const x of ready) {
      this.startJob(x, now)
      if (x.job <= 0) {
        if ((x.id === 'S' && this.opt('wait', 'until') === 'spin') || (x.id === 'C' && this.opt('recv', 'block') === 'poll')) {
          ran = x // a busy wait: it burns this millisecond
          break
        }
        if (x.id === 'L') {
          this.finishJob(x, now - 1)
          continue
        }
        x.ready = false
        if (x.id === 'C') x.wake += this.cPeriod
        continue
      }
      if (this.needsBus(x) && !x.holdsBus) {
        if (this.opt('bus', 'mutex') === 'mutex') {
          if (this.busUser && this.busUser !== x.id) {
            x.waitBus = true
            continue
          }
        } else if (this.busUser && this.busUser !== x.id) this.corrupt++
        this.busUser = x.id
        x.holdsBus = true
      }
      ran = x
      x.job--
      if (x.job === 0) this.finishJob(x, now)
      else {
        // preempted tasks keep their place in the queue of equals
        x.readySince = now + 1
      }
      break
    }
    if (ran) this.busy++
    for (const id of ['S', 'C', 'D', 'L'] as Id[]) {
      const v = ran?.id === id ? 1 : 0
      this.lane[id].push(v)
      if (this.lane[id].length > 200) this.lane[id].shift()
      this.rec.sample(`run${id}`, round((now + 1) / 1000, 3), v)
    }
    this.rec.sample('depth', round((now + 1) / 1000, 3), this.queue.length)
    this.ms++
    this.t = round(this.ms / 1000, 3)
    if (this.ms >= this.duration) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const rows: [Id, string][] = this.arch === 'loop' ? [['L', '@loop']] : [['S', '@sampler'], ['C', '@consumer'], ['D', '@screen']]
    rows.forEach(([id, label], i) => {
      const y = 30 + i * 34
      items.push(sk.text(10, y + 14, label, { size: 10 }))
      items.push(sk.rect(90, y, 400, 20, { fill: 'panel', c: 'muted' }))
      const lane = this.lane[id]
      for (let k = 0; k < lane.length; k++) if (lane[k]) items.push(sk.rect(90 + k * 2, y, 2, 20, { fill: id === 'S' ? 'ok' : id === 'D' ? 'warn' : 'accent', c: 'none' }))
    })
    const len = num(this.c.queueLen, 8)
    const y = 150
    items.push(sk.text(10, y + 12, '@queue', { size: 10 }))
    for (let k = 0; k < Math.min(len, 40); k++) items.push(sk.rect(90 + k * 10, y, 8, 16, { fill: k < this.queue.length ? 'accent' : 'panel', c: 'muted' }))
    items.push(sk.text(10, 200, { t: '@stats', post: ` ${this.samples.length} · ✓ ${this.processed} · ✗ ${this.dropped} · ${this.queue.length}` }, { size: 10, mono: true }))
    return { t: this.t, line: 0, sk: { w: 500, h: 215, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    let gap = 0
    for (let i = 1; i < this.samples.length; i++) gap = Math.max(gap, this.samples[i] - this.samples[i - 1])
    const expected = Math.ceil(this.duration / this.period)
    const remain = this.queue.filter((ts) => ts < this.duration).length
    const metrics = {
      samples: this.samples.length,
      expected,
      lost: expected - this.samples.length,
      maxGap: gap,
      avgRate: round(this.samples.length / (this.duration / 1000), 1),
      processed: this.processed,
      dropped: this.dropped,
      remain,
      accountOk: this.samples.length === this.processed + this.dropped + remain,
      maxDepth: this.maxDepth,
      maxLatency: this.maxLatency,
      corrupt: this.corrupt,
      screenUpdates: this.screenUpdates,
      cpu: round((this.busy / this.duration) * 100, 0),
    }
    const truth = { expected, period: this.period, samples: metrics.samples, maxGap: gap, dropped: this.dropped, processed: this.processed, remain }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: [], error: null }
  }
}

export const rtosScene: SceneDef = { kind: 'rtos', sketch: true, create: (ctx: SceneContext) => new RtosRunner(ctx.params, ctx.config) }
