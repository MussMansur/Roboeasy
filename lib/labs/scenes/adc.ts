/**
 * A01 "Uno measurement lab": an Arduino Uno measures voltages on A0.
 *
 * The ADC model (stated in the lessons): 10 bits, code = floor(V_A0 · 1024 / Vref),
 * clipped to 0…1023; optional gain and offset errors (in codes) and a fixed,
 * deterministic noise of ±`noise` codes. The source voltage reaches A0 through
 * a divider of ratio `div` (V_A0 = Vin / div). Extra precision references can sit
 * on A1…A5. With `floating` A0 is not connected: readings wander by hundreds of
 * codes from one read to the next.
 *
 * The sketch prints one measurement per line. Every printed line is matched to
 * the true source voltage at the moment of the last A0 read before it, so the
 * error of each line is known: the lab checks the error, the saturation flag
 * "OVER" and the not-connected flag "NC".
 */

import { ArduinoHost } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export interface AdcParams {
  /** Source voltages, each held `hold` s. */
  vin?: number[]
  hold?: number
  /** A slow linear ramp [from, to] V over the run instead of `vin`. */
  ramp?: [number, number]
  div?: number
  vref?: number
  gain?: number
  offset?: number
  noise?: number
  floating?: boolean | number[]
  /** Precision references: pin number (15 = A1 …) → volts at the pin. */
  refs?: Record<string, number>
  duration?: number
  /** Hide the source value in the picture (unknown voltages). */
  hide?: boolean
}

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

class AdcRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: AdcParams
  private readonly duration: number
  private readonly reads: { t: number; vin: number; code: number; floating: boolean }[] = []
  private nRead = 0
  private lastCode = 0

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as AdcParams
    const p = this.p
    this.duration = p.duration ?? (p.vin ? p.vin.length * (p.hold ?? 1) : 5)
    this.host = new ArduinoHost(
      text(cfg.program),
      'uno',
      {
        analogRead: (pin) => {
          const k = this.nRead++
          if (pin === A0) {
            const t = this.host.now
            const fl = this.isFloating(t)
            const vin = this.vin(t)
            const code = fl ? Math.round(250 + hash(k + 7) * 520) : this.code(vin / (p.div ?? 1), k)
            if (this.reads.length < 60000) this.reads.push({ t, vin, code, floating: fl })
            this.lastCode = code
            return code
          }
          const ref = p.refs?.[String(pin)]
          return ref === undefined ? Math.round(hash(k + 3) * 40) : this.code(ref, k, false)
        },
      },
      seed,
    )
    this.rec.add('vin', 'V', 0.01)
    this.rec.add('code', '', 0.01)
  }

  private isFloating(t: number): boolean {
    const f = this.p.floating
    if (Array.isArray(f)) return f.includes(Math.floor(t / (this.p.hold ?? 1)))
    return !!f
  }

  private vin(t: number): number {
    const p = this.p
    if (p.ramp) return p.ramp[0] + ((p.ramp[1] - p.ramp[0]) * Math.min(t, this.duration)) / this.duration
    const v = p.vin ?? [2.5]
    return v[Math.min(v.length - 1, Math.max(0, Math.floor(t / (p.hold ?? 1))))]
  }

  private code(va: number, k: number, noisy = true): number {
    const p = this.p
    const vref = p.vref ?? 5
    const n = p.noise && noisy ? Math.round((hash(k + 11) * 2 - 1) * p.noise) : 0
    const raw = Math.floor((va * 1024) / vref)
    return Math.max(0, Math.min(1023, Math.floor(raw * (p.gain ?? 1) + (p.offset ?? 0)) + n))
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.host.advance(next)
    this.t = next
    this.rec.sample('vin', this.t, round(this.vin(this.t), 3))
    this.rec.sample('code', this.t, this.lastCode)
    if (this.host.error || this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const p = this.p
    const vin = this.vin(this.t)
    const div = p.div ?? 1
    const items: SkItem[] = []
    // source
    items.push(sk.rect(30, 70, 90, 120, { c: 'ink', fill: 'panel', r: 8, sw: 2 }), sk.text(75, 62, '@source', { anchor: 'middle', size: 11, c: 'muted' }))
    items.push(p.hide ? sk.text(75, 138, '? V', { anchor: 'middle', bold: true, size: 18 }) : sk.text(75, 138, { n: vin, d: 2, u: 'V' }, { anchor: 'middle', bold: true, size: 16 }))
    // divider
    if (div !== 1) {
      items.push(sk.rect(170, 70, 22, 50, { c: 'ink', fill: 'bg', sw: 2 }), sk.rect(170, 140, 22, 50, { c: 'ink', fill: 'bg', sw: 2 }))
      items.push(sk.text(200, 100, 'R1', { size: 11 }), sk.text(200, 170, 'R2', { size: 11 }), sk.text(181, 215, { t: '@ratio', post: ` 1:${round(div, 2)}` }, { anchor: 'middle', size: 11, c: 'muted' }))
      items.push(sk.line(120, 95, 170, 95, { c: 'ink', w: 2 }), sk.line(181, 120, 181, 140, { c: 'ink', w: 2 }), sk.line(181, 130, 300, 130, { c: 'a', w: 2 }))
    } else items.push(sk.line(120, 130, 300, 130, { c: 'a', w: 2 }))
    if (this.isFloating(this.t)) items.push(sk.line(240, 122, 256, 138, { c: 'bad', w: 3 }), sk.line(256, 122, 240, 138, { c: 'bad', w: 3 }))
    // the board
    items.push(sk.rect(300, 60, 150, 140, { c: 'ink', fill: 'c', r: 8, sw: 2, o: 0.9 }), sk.text(375, 90, 'Uno R3', { anchor: 'middle', bold: true }), sk.text(312, 134, 'A0', { size: 12, bold: true }))
    items.push(sk.text(375, 180, { t: '@vref', post: ` ${round(p.vref ?? 5, 2)} V` }, { anchor: 'middle', size: 11 }))
    // code bar
    const x0 = 480
    const w = 130
    items.push(sk.rect(x0, 90, w, 18, { c: 'ink', fill: 'bg', sw: 1.5 }), sk.rect(x0, 90, (w * this.lastCode) / 1023, 18, { fill: this.lastCode >= 1023 ? 'bad' : 'accent', o: 0.8 }))
    items.push(sk.text(x0, 80, '@code', { size: 11, c: 'muted' }), sk.text(x0 + w, 128, { n: this.lastCode, d: 0 }, { anchor: 'end', bold: true, mono: true }), sk.text(x0, 128, '0…1023', { size: 10, c: 'muted' }))
    const last = this.host.log[this.host.log.length - 1]
    items.push(sk.text(30, 250, '@monitor', { size: 11, c: 'muted' }), sk.text(130, 250, last ? last.text.slice(0, 48) : '—', { mono: true, size: 13 }))
    return {
      t: this.t,
      line: this.host.line,
      sk: { w: 640, h: 270, items },
      aria: '@scene',
      out: [
        { k: '@code', v: { n: this.lastCode, d: 0 } },
        ...(p.hide ? [] : [{ k: '@vinNow', v: { n: vin, d: 3, u: 'V' } }]),
      ],
    }
  }

  finish() {
    this.host.flush()
    const p = this.p
    const vref = p.vref ?? 5
    const div = p.div ?? 1
    const satV = (vref * 1023) / 1024
    type Row = { t: number; text: string; num: number | null; over: boolean; nc: boolean; vin: number; sat: boolean; floating: boolean; err: number }
    const rows: Row[] = []
    for (const l of this.host.log) {
      const t = l.t / 1000
      const read = [...this.reads].reverse().find((r) => r.t <= t + 0.0015)
      if (!read) continue
      // skip lines whose readings straddle a switch of the source
      const hold = p.hold ?? 1
      if (!p.ramp && p.vin && Math.floor(t / hold) !== Math.floor(Math.max(0, t - 0.03) / hold)) continue
      const m = l.text.replace(',', '.').match(/-?\d+(\.\d+)?/)
      const num = m ? Number(m[0]) : null
      const over = /OVER/i.test(l.text)
      const nc = /\bNC\b/i.test(l.text)
      const sat = !read.floating && read.vin / div >= satV
      rows.push({ t, text: l.text, num, over, nc, vin: read.vin, sat, floating: read.floating, err: num === null ? NaN : Math.abs(num - read.vin) })
    }
    const valued = rows.filter((r) => !r.sat && !r.floating && !r.over && !r.nc && r.num !== null)
    const errs = valued.map((r) => r.err)
    const maxErr = errs.length ? Math.max(...errs) : 99
    const worst = valued.reduce<Row | null>((w, r) => (!w || r.err > w.err ? r : w), null)
    const nums = rows.filter((r) => r.num !== null).map((r) => r.num as number)
    const codes = this.reads.filter((r) => !r.floating).map((r) => r.code)
    const metrics = {
      lines: rows.length,
      valued: valued.length,
      maxErr: round(maxErr, 4),
      meanErr: round(errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 99, 4),
      firstNum: nums.length ? nums[0] : -1,
      lastNum: nums.length ? nums[nums.length - 1] : -1,
      distinct: new Set(nums).size,
      spread: round(nums.length ? Math.max(...nums) - Math.min(...nums) : 0, 4),
      overLines: rows.filter((r) => r.over).length,
      overMissed: rows.filter((r) => r.sat && !r.over).length,
      falseOver: rows.filter((r) => !r.sat && r.over).length,
      ncMissed: rows.filter((r) => r.floating && !r.nc).length,
      falseNc: rows.filter((r) => !r.floating && r.nc).length,
      worstV: worst ? round(worst.vin, 3) : -1,
      maxCode: codes.length ? Math.max(...codes) : 0,
      reads: this.reads.length,
    }
    const vins = p.vin ?? [2.5]
    const truth = {
      code: Math.min(1023, Math.floor((vins[0] / div) * 1024 / vref)),
      codeMax: 1023,
      stepMv: round((vref / 1024) * 1000, 2),
      vin: vins[0],
      top: Math.max(...vins),
      vmax: round(satV * div, 3),
      vref,
      div,
      maxErr: metrics.maxErr,
      worstV: metrics.worstV,
      halfStepMv: round((vref / 2048) * 1000, 2),
    }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const adcScene: SceneDef = { kind: 'adc', sketch: true, create: (ctx: SceneContext) => new AdcRunner(ctx.params, ctx.config, ctx.seed) }
