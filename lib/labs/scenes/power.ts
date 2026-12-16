/**
 * E08 "Power and sleep": a battery beacon on an ESP32, a TEACHING current
 * profile (round numbers; check real values against the module's datasheet).
 *
 * One cycle every `period` s: [boot 0.25 s @ 40 mA, deep sleep only] →
 * measure 0.2 s @ 40 mA → every `batch`-th cycle: connect (wifi 1.5 s /
 * espnow 0.02 s @ 120 mA) + transmit 0.3 s @ 40 mA (+ `retries` extra
 * transmits) → sleep for the rest (`sleep`: none 40 mA / light 1 mA /
 * deep 0.01 mA). `periph` on adds 6 mA all the time. `wake` poll1s /
 * poll10s / ext0 for door `events`; `extraWake` adds one more 2 s @ 100 mA
 * wake per cycle. Charge = Σ I·Δt (mA·s → mAh = /3600); energy in Wh at the
 * battery's 3.7 V. The life estimate `capacity / average` is IDEALISED: no
 * self-discharge, temperature, ageing or cut-off voltage.
 * The learner's own estimate uses `calc` (sleepOnly / peak / all).
 * A Wi-Fi transmit peak of 350 mA through the battery's 1.2 Ω makes the
 * 3.3 V regulator drop out below 3.5 V unless `capUF` (µF) smooths it.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

const V_BAT = 3.7
const TICKS = 800
type Mode = 'boot' | 'measure' | 'connect' | 'tx' | 'sleep' | 'poll' | 'event' | 'extra'
const MODES: Mode[] = ['boot', 'measure', 'connect', 'tx', 'extra', 'event', 'poll', 'sleep']
/** Door events in an hour: start s, length s. */
const EVENTS: [number, number][] = [[403, 2], [905, 12], [1502, 3], [2214, 2], [2791, 15], [3306, 4]]

interface Phase { m: Mode; s: number; ma: number }

class PowerRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, unknown>
  private readonly p: Record<string, unknown>
  private tick = 0
  private readonly cycle: Phase[][] = []
  private readonly perHour: Record<Mode, number> = { boot: 0, measure: 0, connect: 0, tx: 0, sleep: 0, poll: 0, event: 0, extra: 0 }
  private readonly avg: number
  private readonly window: number
  private readonly period: number
  private brownouts = 0
  private missed = 0
  private readonly peak: number

  constructor(params: Params, cfg: Config) {
    this.p = params as Record<string, unknown>
    this.c = { ...(params as Record<string, unknown>), ...(cfg as Record<string, unknown>) }
    this.period = this.n('period', 60)
    const batch = Math.max(1, Math.round(this.n('batch', 1)))
    const sleep = this.s('sleep', 'light')
    const sleepMA = sleep === 'none' ? 40 : sleep === 'deep' ? 0.01 : 1
    const periph = this.s('periph', 'switched') === 'on' ? 6 : 0
    // the phases of each cycle in a batch
    for (let k = 0; k < batch; k++) {
      const ph: Phase[] = []
      if (sleep === 'deep') ph.push({ m: 'boot', s: 0.25, ma: 40 })
      ph.push({ m: 'measure', s: 0.2, ma: 40 })
      if (k === batch - 1) {
        ph.push({ m: 'connect', s: this.s('radio', 'wifi') === 'wifi' ? 1.5 : 0.02, ma: 120 })
        ph.push({ m: 'tx', s: 0.3 * (1 + this.n('retries', 0)), ma: 40 })
      }
      if (this.s('extraWake', 'off') === 'on') ph.push({ m: 'extra', s: 2, ma: 100 })
      const busy = ph.reduce((a, b) => a + b.s, 0)
      ph.push({ m: 'sleep', s: Math.max(0, this.period - busy), ma: sleepMA })
      this.cycle.push(ph)
    }
    // charge per hour, mA·s, by mode
    const cyclesPerHour = 3600 / this.period
    for (const ph of this.cycle) for (const x of ph) this.perHour[x.m] += (x.s * x.ma * cyclesPerHour) / batch
    // door events
    if (this.p.events) {
      const wake = this.s('wake', 'poll1s')
      if (wake === 'ext0') {
        this.perHour.event += EVENTS.length * (0.25 * 40 + 0.2 * 40 + 1.5 * 120 + 0.3 * 40)
      } else {
        const every = wake === 'poll10s' ? 10 : 1
        this.perHour.poll += (3600 / every) * 0.03 * 40
        // a short event between two polls is missed
        for (const [st, len] of EVENTS) {
          const nextPoll = Math.ceil(st / every) * every
          if (nextPoll >= st + len) this.missed++
          else this.perHour.event += 0.2 * 40 + 1.5 * 120 + 0.3 * 40
        }
      }
    }
    if (periph) this.perHour.sleep += periph * 3600
    const total = MODES.reduce((a, m) => a + this.perHour[m], 0)
    this.avg = total / 3600
    // the Wi-Fi transmit peak
    const capUF = this.n('capUF', 470)
    this.peak = this.s('radio', 'wifi') === 'wifi' ? 350 : 180
    const droop = (this.peak / 1000) * 1.2 / (1 + capUF / 100)
    if (V_BAT - droop < 3.5) this.brownouts = Math.round(cyclesPerHour / batch)
    this.window = Math.min(1200, Math.max(2, batch) * this.period)
    this.rec.add('mA', 'mA', 0.01)
    this.rec.add('mode', '', 0.01)
  }

  private n(k: string, d: number) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : Number(v)
  }
  private s(k: string, d: string) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : text(v as string)
  }

  /** The current at simulated time ts (the first cycles). */
  private at(ts: number): Phase {
    const k = Math.floor(ts / this.period) % this.cycle.length
    let r = ts % this.period
    for (const x of this.cycle[k]) {
      if (r < x.s) return x
      r -= x.s
    }
    return this.cycle[k][this.cycle[k].length - 1]
  }

  step(): void {
    this.tick++
    this.t = round(this.tick * 0.01, 2)
    const ts = (this.tick / TICKS) * this.window
    const ph = this.at(ts)
    const periph = this.s('periph', 'switched') === 'on' ? 6 : 0
    this.rec.sample('mA', this.t, round(ph.ma + periph, 2))
    this.rec.sample('mode', this.t, MODES.indexOf(ph.m))
    if (ph.m === 'connect' && this.brownouts && this.tick % 50 === 0) this.rec.event({ t: this.t, kind: 'brownout', src: 'tx' })
    if (this.tick >= TICKS) this.done = true
  }

  private get calcLife() {
    const cap = this.n('capacity', 430)
    const how = this.s('calc', 'all')
    if (how === 'sleepOnly') {
      const s = this.s('sleep', 'light')
      return cap / (s === 'none' ? 40 : s === 'deep' ? 0.01 : 1)
    }
    if (how === 'peak') return cap / 100
    return cap / this.avg
  }

  frame() {
    const items: SkItem[] = []
    const total = MODES.reduce((a, m) => a + this.perHour[m], 0)
    items.push(sk.text(10, 16, '@perHour', { size: 10, bold: true }))
    let y = 30
    for (const m of MODES) {
      const v = this.perHour[m]
      if (v <= 0) continue
      const w = (v / Math.max(1, total)) * 300
      items.push(sk.text(10, y + 11, '@' + m, { size: 9 }))
      items.push(sk.rect(110, y, Math.max(1, w), 14, { fill: m === 'sleep' ? 'muted' : m === 'connect' ? 'warn' : 'accent' }))
      items.push(sk.text(115 + w, y + 11, { t: '', post: `${round(v / 3600, 3)} mAh · ${Math.round((v / total) * 100)} %` }, { size: 9, mono: true }))
      y += 20
    }
    const cap = this.n('capacity', 430)
    items.push(sk.text(10, y + 18, { t: '@avg', post: ` ${round(this.avg, 2)} mA` }, { size: 11, bold: true }))
    items.push(sk.text(10, y + 34, { t: '@life', post: ` ${round(cap / this.avg, 1)} h` }, { size: 11 }))
    items.push(sk.text(10, y + 50, '@ideal', { size: 9, c: 'warn' }))
    // the live current
    const ts = (this.tick / TICKS) * this.window
    const ph = this.at(ts)
    items.push(sk.text(480, 16, { t: '@now', post: ` ${round(ts, 1)} s` }, { anchor: 'end', size: 10 }))
    items.push(sk.text(480, 32, '@' + ph.m, { anchor: 'end', size: 10, bold: true }))
    items.push(sk.text(480, 48, { t: '', post: `${ph.ma} mA` }, { anchor: 'end', size: 10, mono: true }))
    if (this.brownouts && ph.m === 'connect') items.push(sk.text(480, 64, '@brownout', { anchor: 'end', size: 10, c: 'bad' }))
    return { t: this.t, line: 0, sk: { w: 500, h: Math.max(200, y + 60), items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    const cap = this.n('capacity', 430)
    const life = cap / this.avg
    const est = this.calcLife
    const cycleMAs = this.perHour.measure / (3600 / this.period) + (this.perHour.boot + this.perHour.connect + this.perHour.tx + this.perHour.extra + this.perHour.sleep) / (3600 / this.period)
    const deep = this.s('sleep', 'light') === 'deep'
    const total = MODES.reduce((a, m) => a + this.perHour[m], 0)
    const metrics = {
      avgMA: round(this.avg, 3),
      lifeH: round(life, 1),
      lifeDays: round(life / 24, 1),
      estLifeH: round(est, 1),
      estErrPct: round((Math.abs(est - life) / life) * 100, 1),
      cycleMAs: round(cycleMAs, 1),
      cycleUAh: round((cycleMAs / 3600) * 1000, 1),
      mAhDay: round((this.avg * 24), 1),
      whDay: round((this.avg * 24 * V_BAT) / 1000, 3),
      sleepShare: round((this.perHour.sleep / total) * 100, 1),
      radioShare: round(((this.perHour.connect + this.perHour.tx) / total) * 100, 1),
      periodS: this.period,
      latencyS: this.period * Math.max(1, Math.round(this.n('batch', 1))),
      brownouts: this.brownouts,
      peakMA: this.peak,
      missedEvents: this.missed,
      counterOk: !(deep && this.s('store', 'rtc') === 'ram'),
      viewOk: this.s('view', '') === MODES.reduce((b, m) => (this.perHour[m] > this.perHour[b] ? m : b), MODES[0]),
    }
    const base = this.c.__base ? this.avg : new PowerRunner(this.p as Params, { sleep: 'light', radio: 'wifi', batch: 1, periph: 'switched', __base: 1 } as unknown as Config).avg
    const truth = { baseAvgMA: round(base, 3), avgMA: metrics.avgMA, lifeH: metrics.lifeH, cycleMAs: metrics.cycleMAs, whDay: metrics.whDay, mAhDay: metrics.mAhDay, capacity: cap }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: [], error: null }
  }
}

export const powerScene: SceneDef = { kind: 'power', sketch: true, create: (ctx: SceneContext) => new PowerRunner(ctx.params, ctx.config) }
