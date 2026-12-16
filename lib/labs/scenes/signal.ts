/**
 * A04 "Signals and filters": an Arduino Uno reads a level sensor on A0 and
 * drives an indicator on D13.
 *
 * The clean signal (in ADC codes) is piecewise constant with optional steps;
 * on top of it the scene adds a fixed, deterministic noise of ±`noise` codes,
 * single spikes (one read returns a wild value) and a wire break (reads return
 * 1023 for a while). Everything measured comes from what the sketch really did:
 * the moments it read A0, the lines it printed and the moments D13 changed.
 *
 * Expected indicator behaviour: D13 is HIGH while the clean level is above
 * `thr` (the alarm threshold). A false switch is any D13 change beyond the
 * clean crossings; the step delay is the time from a step of the clean signal
 * to the first D13 change after it.
 */

import { ArduinoHost } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export interface SignalParams {
  /** Clean level at the start, codes. */
  level?: number
  /** Steps of the clean level: [time s, new level]. */
  steps?: [number, number][]
  noise?: number
  /** Spikes: [time s, value] — the first read after `time` returns `value`. */
  spikes?: [number, number][]
  /** Wire break: reads return 1023 in [from, to) s. */
  gap?: [number, number]
  thr?: number
  duration?: number
}

const LED = 13
const A0 = 14
const hash = (k: number) => {
  let h = Math.imul(k + 1, 0x9e3779b1)
  h ^= h >>> 15
  h = Math.imul(h, 0x85ebca77)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae3d)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

class SignalRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: SignalParams
  private readonly duration: number
  private readonly reads: { t: number; v: number }[] = []
  private readonly led: { t: number; v: number }[] = []
  private ledNow = 0
  private lastRead = 0
  private nRead = 0
  private readonly spikesLeft: [number, number][]

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as SignalParams
    this.duration = this.p.duration ?? 6
    this.spikesLeft = [...(this.p.spikes ?? [])].sort((a, b) => a[0] - b[0])
    this.host = new ArduinoHost(
      text(cfg.program),
      'uno',
      {
        analogRead: (pin) => {
          if (pin !== A0) return 0
          const t = this.host.now
          const k = this.nRead++
          let v: number
          const gap = this.p.gap
          if (gap && t >= gap[0] && t < gap[1]) v = 1023
          else if (this.spikesLeft.length && t >= this.spikesLeft[0][0]) v = (this.spikesLeft.shift() as [number, number])[1]
          else v = Math.max(0, Math.min(1023, Math.round(this.clean(t) + (this.p.noise ? (hash(k + 5) * 2 - 1) * this.p.noise : 0))))
          if (this.reads.length < 60000) this.reads.push({ t, v })
          this.lastRead = v
          return v
        },
        digitalWrite: (pin, v) => {
          if (pin !== LED) return
          const b = v ? 1 : 0
          if (b === this.ledNow) return
          this.ledNow = b
          if (this.led.length < 20000) this.led.push({ t: this.host.now, v: b })
        },
      },
      seed,
    )
    this.rec.add('clean', '', 0.01)
    this.rec.add('raw', '', 0.01)
    this.rec.add('out', '', 0.01)
    this.rec.add('led', '', 0.01)
  }

  clean(t: number): number {
    let v = this.p.level ?? 500
    for (const [ts, lv] of this.p.steps ?? []) if (t >= ts) v = lv
    return v
  }

  private lastPrinted(): number | null {
    for (let i = this.host.log.length - 1; i >= 0; i--) {
      const m = this.host.log[i].text.replace(',', '.').match(/-?\d+(\.\d+)?/)
      if (m) return Number(m[0])
    }
    return null
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.host.advance(next)
    this.t = next
    this.rec.sample('clean', this.t, this.clean(this.t))
    this.rec.sample('raw', this.t, this.lastRead)
    this.rec.sample('out', this.t, this.lastPrinted() ?? 0)
    this.rec.sample('led', this.t, this.ledNow)
    if (this.host.error || this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const x0 = 50
    const W = 470
    const y0 = 230
    const H = 190
    const X = (t: number) => x0 + (t / this.duration) * W
    const Y = (v: number) => y0 - (Math.max(0, Math.min(1023, v)) / 1023) * H
    items.push(sk.line(x0, y0, x0 + W, y0, { c: 'muted' }), sk.line(x0, y0, x0, y0 - H, { c: 'muted' }))
    for (const v of [0, 256, 512, 768, 1023]) items.push(sk.num(x0 - 6, Y(v) + 4, v, 0, undefined, { anchor: 'end', size: 9, c: 'muted' }))
    const thr = this.p.thr ?? 512
    items.push(sk.line(x0, Y(thr), x0 + W, Y(thr), { c: 'warn', dash: true }), sk.text(x0 + W + 4, Y(thr) + 4, '@threshold', { size: 10, c: 'warn' }))
    const pts: number[] = []
    const raw: number[] = []
    const out: number[] = []
    const ch = this.rec.list()
    const fill = (id: string, into: number[]) => {
      const c = ch.find((x) => x.id === id)
      if (!c) return
      const step = Math.max(1, Math.floor(c.t.length / 200))
      c.t.forEach((t, i) => {
        const v = c.v[i]
        if (i % step === 0 && v !== null) into.push(X(t), Y(v))
      })
    }
    fill('clean', pts)
    fill('raw', raw)
    fill('out', out)
    if (raw.length > 2) items.push(sk.poly(raw, { c: 'muted', w: 1 }))
    if (pts.length > 2) items.push(sk.poly(pts, { c: 'ink', w: 1.5, dash: true }))
    if (out.length > 2) items.push(sk.poly(out, { c: 'accent', w: 2.5 }))
    items.push(sk.circle(580, 70, 22, { c: 'ink', fill: this.ledNow ? 'bad' : 'bg', sw: 2 }), sk.text(580, 110, 'D13', { anchor: 'middle', size: 11 }))
    items.push(sk.text(x0, 16, '@legend', { size: 10, c: 'muted' }))
    return {
      t: this.t,
      line: this.host.line,
      sk: { w: 640, h: 250, items },
      aria: '@scene',
      out: [
        { k: '@raw', v: { n: this.lastRead, d: 0 } },
        { k: '@filtered', v: { n: this.lastPrinted() ?? 0, d: 1 } },
        { k: '@led', v: { t: this.ledNow ? '@on' : '@off' } },
      ],
    }
  }

  finish() {
    this.host.flush()
    const p = this.p
    const thr = p.thr ?? 512
    // clean crossings of the threshold
    const steps = (p.steps ?? []).filter(([ts]) => ts < this.duration)
    let above = this.clean(0) > thr
    let crossings = above ? 1 : 0
    const stepTimes: number[] = []
    for (const [ts] of steps) {
      const now = this.clean(ts) > thr
      if (now !== above) {
        crossings++
        stepTimes.push(ts)
      }
      above = now
    }
    const finalOn = this.clean(this.duration) > thr
    const delays = stepTimes.map((ts) => {
      const ch = this.led.find((c) => c.t >= ts)
      return ch ? (ch.t - ts) * 1000 : (this.duration - ts) * 1000
    })
    // printed values: error against the clean level away from steps, spikes and the gap
    const rows = this.host.log
      .map((l) => ({ t: l.t / 1000, m: l.text.replace(',', '.').match(/-?\d+(\.\d+)?/), err: /ERR/i.test(l.text) }))
      .filter((r) => r.m || r.err)
    const settled = rows.filter((r) => r.m && !steps.some(([ts]) => r.t >= ts && r.t < ts + 0.6) && !(p.gap && r.t >= p.gap[0] && r.t < p.gap[1] + 0.6))
    const errs = settled.map((r) => Math.abs(Number((r.m as RegExpMatchArray)[0]) - this.clean(r.t)))
    const spikeRows = rows.filter((r) => r.m && (p.spikes ?? []).some(([ts]) => r.t >= ts && r.t < ts + 0.3))
    const spikeDev = spikeRows.length ? Math.max(...spikeRows.map((r) => Math.abs(Number((r.m as RegExpMatchArray)[0]) - this.clean(r.t)))) : 0
    const gapRows = p.gap ? rows.filter((r) => r.t >= (p.gap as [number, number])[0] + 0.05 && r.t < (p.gap as [number, number])[1]) : []
    const readGaps = this.reads.slice(1).map((r, i) => r.t - this.reads[i].t)
    const sorted = [...readGaps].sort((a, b) => a - b)
    const firstStep = stepTimes[0]
    // printed value reaches 90 % of the first step
    let reachMs = 0
    if (steps.length) {
      const [ts, lv] = steps[0]
      const from = this.clean(ts - 0.001)
      const target = from + 0.9 * (lv - from)
      const hit = rows.find((r) => r.m && r.t >= ts && (lv > from ? Number(r.m[0]) >= target : Number(r.m[0]) <= target))
      reachMs = hit ? round((hit.t - ts) * 1000, 0) : round((this.duration - ts) * 1000, 0)
    }
    const metrics = {
      toggles: this.led.length,
      falseToggles: Math.max(0, this.led.length - crossings),
      ledFinal: this.ledNow === 1,
      ledRight: this.ledNow === (finalOn ? 1 : 0),
      stepDelayMs: round(delays.length ? Math.max(...delays) : 0, 0),
      firstDelayMs: round(firstStep !== undefined ? delays[0] : 0, 0),
      reachMs,
      maxErr: round(errs.length ? Math.max(...errs) : 999, 1),
      meanErr: round(errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 999, 2),
      spikeDev: round(spikeDev, 1),
      lines: rows.length,
      gapErr: gapRows.filter((r) => r.err).length,
      gapMissed: gapRows.filter((r) => !r.err).length,
      falseErr: rows.filter((r) => r.err && !(p.gap && r.t >= p.gap[0] && r.t < p.gap[1] + 0.05)).length,
      periodMs: round(sorted.length ? sorted[Math.floor(sorted.length / 2)] * 1000 : 0, 1),
      reads: this.reads.length,
    }
    const truth = { crossings, thr, level: p.level ?? 500, finalOn, noise: p.noise ?? 0, delayMs: metrics.firstDelayMs }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const signalScene: SceneDef = { kind: 'signal', sketch: true, create: (ctx: SceneContext) => new SignalRunner(ctx.params, ctx.config, ctx.seed) }
