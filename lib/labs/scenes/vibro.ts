/**
 * G05 "Sounds and vibrations": a vibration sensor on a motor bench. The
 * signal is a sum of teaching tones (idle: 30 Hz; load: 60 Hz with a weaker
 * 30 Hz; an unfamiliar sound: 110 Hz) times a gain (sensor distance), plus
 * seeded white background noise. It is sampled at fs exactly at t = n / fs,
 * so aliasing happens for real. Spectra are a plain DFT of one window
 * (amplitude 2|X|/N, resolution 1 / window).
 *
 * Modes:
 *  - wave: samples of the tones over a short span;
 *  - spectrum: one window; peaks over a fixed level or k × the spectrum median;
 *  - energy: RMS of idle and load at their own gains;
 *  - label: an operator log shifted in time against the sensor clock;
 *  - session: a run of segments cut into windows and classified one by one
 *    (energy over a threshold, or the 60 Hz peak against the 30 Hz peak; an
 *    optional "unknown" when no known peak stands out), then smoothed by a
 *    majority over the last k windows.
 *
 * The teaching frequencies are not tied to any real fault.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, flag, gauss, num, rng, round, stats, text } from '../core'
import { type SkItem, sk } from '../sketch'

export type Tone = [f: number, amp: number]
export type Mode = 'idle' | 'load' | 'unknown'
/** A session segment: mode, seconds, extra background noise σ, gain. */
export type Seg = [mode: Mode, sec: number, bg?: number, gain?: number]

export const TONES: Record<Mode, Tone[]> = {
  idle: [[30, 1]],
  load: [[60, 1.2], [30, 0.4]],
  unknown: [[110, 0.8]],
}

export interface VibroParams {
  mode?: 'wave' | 'spectrum' | 'energy' | 'label' | 'session'
  tones?: Tone[]
  noise?: number
  gain?: number
  session?: Seg[]
  /** label: the operator pressed the buttons this many seconds late. */
  logShift?: number
  /** Tone sets for this lesson (e.g. a weaker load). */
  modes?: Partial<Record<Mode, Tone[]>>
  /** A room background over the whole session: a fan hum at 60 Hz and broadband noise. */
  room?: { hum?: number; sigma?: number }
  defaults?: Record<string, string | number | boolean>
}

const MODES: Mode[] = ['idle', 'load', 'unknown']

function sample(tones: Tone[], gain: number, sigma: number, fs: number, t0: number, n: number, g: () => number): number[] {
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fs
    let v = 0
    for (const [f, a] of tones) v += gain * a * Math.sin(2 * Math.PI * f * t + 0.3)
    out.push(v + sigma * g())
  }
  return out
}

/** Amplitude spectrum: A[k] for k = 0 … N/2, frequency k / window. */
export function spectrum(x: number[]): number[] {
  const n = x.length
  const out: number[] = []
  for (let k = 0; k <= n >> 1; k++) {
    let re = 0
    let im = 0
    for (let i = 0; i < n; i++) {
      const a = (-2 * Math.PI * k * i) / n
      re += x[i] * Math.cos(a)
      im += x[i] * Math.sin(a)
    }
    out.push((k === 0 ? 1 : 2) * Math.hypot(re, im) / n)
  }
  return out
}

const rms = (x: number[]) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length))

interface Win {
  truth: Mode
  label?: Mode
  raw: Mode
  dec: Mode
  rms: number
  a30: number
  a60: number
  floor: number
  top: number
  spec: number[]
}

class VibroRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly p: VibroParams
  private readonly c: Record<string, string | number | boolean>
  private readonly m: Record<string, number | string | boolean> = {}
  private readonly truthV: Record<string, number> = {}
  private readonly fs: number
  private readonly win: number
  private readonly g: () => number
  private wave: { t: number; v: number }[] = []
  private curve: number[] = []
  private spec: number[] = []
  private wins: Win[] = []
  private readonly duration: number
  private readonly tones: Record<Mode, Tone[]>

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as VibroParams
    this.c = { fs: 400, win: 1, span: 0.1, thrMode: 'fixed', peakMin: 0.2, k: 4, feature: 'energy', thr: 0.8, ratio: 1, unknown: false, bgSub: false, prom: 4, smooth: 1, offset: 0, gainIdle: 1, gainLoad: 1, ...(this.p.defaults ?? {}), ...cfg } as Record<string, string | number | boolean>
    this.fs = num(this.c.fs, 400)
    this.win = num(this.c.win, 1)
    this.g = gauss(rng(seed + 5))
    this.tones = { ...TONES, ...(this.p.modes ?? {}) }
    const mode = this.p.mode ?? 'spectrum'
    if (mode === 'wave') this.doWave()
    else if (mode === 'energy') this.doEnergy()
    else if (mode === 'session' || mode === 'label') this.doSession(mode === 'label')
    else this.doSpectrum()
    this.duration = mode === 'session' || mode === 'label' ? Math.max(1, this.wins.length * 0.25) : 1
    this.rec.add('x', '', 1)
  }

  private doWave() {
    const tones = this.p.tones ?? [[30, 1]]
    const span = num(this.c.span, 0.1)
    const n = Math.max(1, Math.round(this.fs * span))
    const x = sample(tones, this.p.gain ?? 1, this.p.noise ?? 0, this.fs, 0, n, this.g)
    this.wave = x.map((v, i) => ({ t: i / this.fs, v }))
    const fine = 400
    this.curve = sample(tones, this.p.gain ?? 1, 0, fine / span, 0, fine, () => 0)
    const f1 = [...tones].sort((a, b) => b[1] - a[1])[0][0]
    Object.assign(this.m, { fs: this.fs, perPeriod: round(this.fs / f1, 2), n01: Math.round(this.fs * 0.1), samples: n })
    Object.assign(this.truthV, { f: f1, periodMs: round(1000 / f1, 2), n01: Math.round(this.fs * 0.1) })
  }

  private bins(spec: number[]) {
    const df = 1 / this.win
    const near = (f: number) => {
      let best = 0
      for (let k = 1; k < spec.length; k++) if (Math.abs(k * df - f) <= Math.max(df, 1) + 1e-9) best = Math.max(best, spec[k])
      return best
    }
    const body = spec.slice(1)
    const floor = stats(body).median
    let top = 1
    for (let k = 1; k < spec.length; k++) if (spec[k] > spec[top]) top = k
    return { a30: near(30), a60: near(60), floor, top: top * df, topA: spec[top] ?? 0 }
  }

  private doSpectrum() {
    const tones = this.p.tones ?? [[30, 1], [60, 0.5]]
    const n = Math.max(2, Math.round(this.fs * this.win))
    const x = sample(tones, this.p.gain ?? 1, this.p.noise ?? 0, this.fs, 0, n, this.g)
    const s = spectrum(x)
    this.spec = s
    const df = 1 / this.win
    const floor = stats(s.slice(1)).median
    const level = text(this.c.thrMode) === 'floor' ? num(this.c.k, 4) * floor : num(this.c.peakMin, 0.2)
    const peaks: number[] = []
    for (let k = 1; k < s.length; k++) if (s[k] >= level && s[k] > s[k - 1] && (k + 1 >= s.length || s[k] >= s[k + 1])) peaks.push(round(k * df, 2))
    const real = tones.filter((q) => q[1] * (this.p.gain ?? 1) >= 0.1)
    const tol = 1.5
    const found = real.filter((q) => peaks.some((f) => Math.abs(f - q[0]) <= tol)).length
    const falsePeaks = peaks.filter((f) => !real.some((q) => Math.abs(f - q[0]) <= tol)).length
    let top = 1
    for (let k = 1; k < s.length; k++) if (s[k] > s[top]) top = k
    Object.assign(this.m, { peaks: peaks.length, found, missed: real.length - found, falsePeaks, peaksOk: found === real.length && falsePeaks === 0, peakF: round(top * df, 2), df: round(df, 3), nyquist: this.fs / 2, floor: round(floor, 3), level: round(level, 3), delayMs: Math.round(this.win * 1000) })
    const f1 = [...real].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
    Object.assign(this.truthV, { tones: real.length, f: f1 })
  }

  private doEnergy() {
    const n = Math.round(this.fs * this.win)
    const xi = sample(this.tones.idle, num(this.c.gainIdle, 1), this.p.noise ?? 0, this.fs, 0, n, this.g)
    const xl = sample(this.tones.load, num(this.c.gainLoad, 1), this.p.noise ?? 0, this.fs, 0, n, this.g)
    const ri = round(rms(xi), 3)
    const rl = round(rms(xl), 3)
    Object.assign(this.m, { rmsIdle: ri, rmsLoad: rl, idleLouder: ri > rl })
    Object.assign(this.truthV, { rmsIdle: ri, rmsLoad: rl })
    this.wave = xi.slice(0, Math.round(this.fs * 0.1)).map((v, i) => ({ t: i / this.fs, v }))
    this.curve = xl.slice(0, Math.round(this.fs * 0.1))
  }

  private doSession(label: boolean) {
    const segs = this.p.session ?? [['idle', 4], ['load', 4]]
    const total = segs.reduce((s, q) => s + q[1], 0)
    const nW = Math.max(1, Math.floor(total / this.win + 1e-9))
    const n = Math.max(2, Math.round(this.fs * this.win))
    const modeAt = (t: number): Seg => {
      let acc = 0
      for (const q of segs) {
        if (t < acc + q[1] - 1e-9) return q
        acc += q[1]
      }
      return segs[segs.length - 1]
    }
    const feature = text(this.c.feature, 'energy')
    const thr = num(this.c.thr, 0.8)
    const ratio = num(this.c.ratio, 1)
    const unk = flag(this.c.unknown)
    const prom = num(this.c.prom, 4)
    const shift = this.p.logShift ?? 0
    const offset = num(this.c.offset, 0)
    const hum = this.p.room?.hum ?? 0
    const roomSigma = this.p.room?.sigma ?? 0
    const gc = gauss(rng(977))
    const roomAt = (t: number, gg: () => number) => hum * Math.sin(2 * Math.PI * 60 * t + 1.1) + Math.hypot(this.p.noise ?? 0.05, roomSigma) * gg()
    const cal = spectrum(Array.from({ length: n }, (_, i) => roomAt(i / this.fs + 0.37, gc)))
    const sub = flag(this.c.bgSub)
    for (let w = 0; w < nW; w++) {
      const t0 = w * this.win
      const mid = t0 + this.win / 2
      const seg = modeAt(mid)
      // samples: the segment under each sample (windows may straddle boundaries)
      const x: number[] = []
      for (let i = 0; i < n; i++) {
        const t = t0 + i / this.fs
        const q = modeAt(t)
        let v = 0
        for (const [f, a] of this.tones[q[0]]) v += (q[3] ?? this.p.gain ?? 1) * a * Math.sin(2 * Math.PI * f * t + 0.3)
        x.push(v + roomAt(t, this.g) + (q[2] ?? 0) * this.g())
      }
      const s0 = spectrum(x)
      const s = sub ? s0.map((a, i) => Math.max(0, a - cal[i])) : s0
      const b = this.bins(s)
      const r = rms(x)
      let raw: Mode
      const known = Math.max(b.a30, b.a60)
      if (unk && (known < prom * b.floor || b.topA > 2 * known)) raw = 'unknown'
      else if (feature === 'peak') raw = b.a60 > ratio * b.a30 ? 'load' : 'idle'
      else raw = r > thr ? 'load' : 'idle'
      const win: Win = { truth: seg[0], raw, dec: raw, rms: round(r, 3), a30: round(b.a30, 3), a60: round(b.a60, 3), floor: round(b.floor, 3), top: b.top, spec: s }
      if (label) win.label = modeAt(Math.max(0, mid - shift + offset))[0]
      this.wins.push(win)
    }
    // smoothing: majority over the last k raw decisions; a tie keeps the previous
    const k = Math.max(1, Math.round(num(this.c.smooth, 1)))
    let prev: Mode | null = null
    for (let i = 0; i < this.wins.length; i++) {
      const cnt: Record<string, number> = {}
      for (let j = Math.max(0, i - k + 1); j <= i; j++) cnt[this.wins[j].raw] = (cnt[this.wins[j].raw] ?? 0) + 1
      const best = Math.max(...Object.values(cnt))
      const tops = MODES.filter((q) => cnt[q] === best)
      const dec: Mode = tops.length === 1 || prev === null ? tops[0] : tops.includes(prev) ? prev : tops[0]
      this.wins[i].dec = dec
      prev = dec
    }
    const W = this.wins
    const ok = W.filter((q) => q.dec === q.truth).length
    const switches = W.reduce((s, q, i) => s + (i > 0 && q.dec !== W[i - 1].dec ? 1 : 0), 0)
    const tSwitches = W.reduce((s, q, i) => s + (i > 0 && q.truth !== W[i - 1].truth ? 1 : 0), 0)
    let maxDelay = 0
    for (let i = 1; i < W.length; i++)
      if (W[i].truth !== W[i - 1].truth) {
        let d = 0
        while (i + d < W.length && W[i + d].dec !== W[i].truth && W[i + d].truth === W[i].truth) d++
        maxDelay = Math.max(maxDelay, i + d < W.length && W[i + d].truth === W[i].truth ? d : 99)
      }
    const firstWrong = W.findIndex((q) => q.dec !== q.truth)
    Object.assign(this.m, {
      windows: W.length,
      accuracy: round(ok / W.length, 3),
      correct: ok,
      falseLoad: W.filter((q) => q.dec === 'load' && q.truth !== 'load').length,
      missedLoad: W.filter((q) => q.truth === 'load' && q.dec !== 'load').length,
      unknownOk: W.every((q) => q.truth !== 'unknown' || q.dec === 'unknown'),
      falseUnknown: W.filter((q) => q.dec === 'unknown' && q.truth !== 'unknown').length,
      switches,
      maxDelay,
      firstWrong: firstWrong < 0 ? 0 : round(firstWrong * this.win, 2),
      delayMs: Math.round(this.win * 1000),
    })
    if (label) Object.assign(this.m, { mislabeled: W.filter((q) => q.label !== q.truth).length })
    Object.assign(this.truthV, { windows: W.length, switches: tSwitches, loads: W.filter((q) => q.truth === 'load').length, shift })
  }

  step(): void {
    this.t = round(this.t + 0.01, 3)
    const k = Math.min(this.wins.length - 1, Math.floor(this.t / 0.25))
    this.rec.sample('x', this.t, this.wins[k] ? MODES.indexOf(this.wins[k].dec) : 0)
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  private drawSpec(items: SkItem[], s: number[], x0: number, y0: number, w: number, h: number, level?: number) {
    const df = 1 / this.win
    const fmax = Math.min(this.fs / 2, 140)
    const kmax = Math.min(s.length - 1, Math.floor(fmax / df))
    const amax = Math.max(1, ...s.slice(1, kmax + 1))
    items.push(sk.line(x0, y0 + h, x0 + w, y0 + h, { c: 'muted' }), sk.line(x0, y0, x0, y0 + h, { c: 'muted' }))
    const pts: number[] = []
    for (let k = 0; k <= kmax; k++) pts.push(x0 + (k * df / fmax) * w, y0 + h - (s[k] / amax) * h)
    items.push(sk.poly(pts, { c: 'a', w: 2 }))
    for (const f of [30, 60, 110]) if (f <= fmax) items.push(sk.line(x0 + (f / fmax) * w, y0 + h, x0 + (f / fmax) * w, y0 + h + 5, { c: 'muted' }), sk.text(x0 + (f / fmax) * w, y0 + h + 16, `${f}`, { size: 10, mono: true, anchor: 'middle' }))
    items.push(sk.text(x0 + w, y0 + h + 16, '@hz', { size: 10, anchor: 'end' }))
    if (level !== undefined && level <= amax) items.push(sk.line(x0, y0 + h - (level / amax) * h, x0 + w, y0 + h - (level / amax) * h, { c: 'warn', dash: true }))
  }

  frame() {
    const items: SkItem[] = []
    const mode = this.p.mode ?? 'spectrum'
    if (mode === 'wave' || mode === 'energy') {
      const x0 = 40
      const y0 = 30
      const w = 540
      const h = 160
      const span = mode === 'wave' ? num(this.c.span, 0.1) : 0.1
      const amax = Math.max(1, ...this.wave.map((q) => Math.abs(q.v)), ...this.curve.map(Math.abs))
      items.push(sk.line(x0, y0 + h / 2, x0 + w, y0 + h / 2, { c: 'muted' }))
      for (let i = 0; i <= 10; i++) items.push(sk.line(x0 + (i / 10) * w, y0, x0 + (i / 10) * w, y0 + h, { c: 'muted', o: 0.25 }), sk.text(x0 + (i / 10) * w, y0 + h + 14, `${round((span * i * 1000) / 10, 0)}`, { size: 9, mono: true, anchor: 'middle' }))
      items.push(sk.text(x0 + w, y0 + h + 28, '@ms', { size: 10, anchor: 'end' }))
      const cpts = this.curve.map((v, i) => [x0 + (i / this.curve.length) * w, y0 + h / 2 - (v / amax) * (h / 2)]).flat()
      items.push(sk.poly(cpts, { c: mode === 'energy' ? 'b' : 'muted', w: mode === 'energy' ? 2 : 1, o: mode === 'energy' ? 1 : 0.5 }))
      if (mode === 'wave') for (const q of this.wave) items.push(sk.circle(x0 + (q.t / span) * w, y0 + h / 2 - (q.v / amax) * (h / 2), 2.5, { c: 'a', fill: 'a' }))
      else items.push(sk.poly(this.wave.map((q) => [x0 + (q.t / 0.1) * w, y0 + h / 2 - (q.v / amax) * (h / 2)]).flat(), { c: 'a', w: 2 }), sk.text(x0, 18, '@idleLoad', { size: 11 }))
      return { t: this.t, line: 0, sk: { w: 620, h: 240, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
    }
    if (mode === 'spectrum') {
      const level = text(this.c.thrMode) === 'floor' ? num(this.m.level, 0) : num(this.c.peakMin, 0.2)
      this.drawSpec(items, this.spec, 40, 20, 540, 180, level)
      items.push(sk.text(40, 14, { t: '@df', post: ` ${round(1 / this.win, 2)}` }, { size: 11, mono: true }))
      return { t: this.t, line: 0, sk: { w: 620, h: 240, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
    }
    // session / label: rows of windows and the spectrum of the current one
    const k = Math.max(0, Math.min(this.wins.length - 1, Math.floor(this.t / 0.25)))
    const n = this.wins.length
    const x0 = 90
    const w = 520
    const cw = w / n
    const col = (q: Mode) => (q === 'load' ? 'bad' : q === 'idle' ? 'ok' : 'warn') as 'bad' | 'ok' | 'warn'
    const rows: [string, (q: Win) => Mode | undefined][] = [['@truthRow', (q) => q.truth], ...(this.p.mode === 'label' ? ([['@logRow', (q: Win) => q.label]] as [string, (q: Win) => Mode | undefined][]) : []), ['@decRow', (q) => q.dec]]
    rows.forEach(([lbl, get], r) => {
      const y = 14 + r * 26
      items.push(sk.text(x0 - 6, y + 14, lbl, { size: 10, anchor: 'end' }))
      this.wins.forEach((q, i) => {
        const v = get(q)
        if (v) items.push(sk.rect(x0 + i * cw + 1, y, cw - 2, 20, { fill: col(v), c: 'none', o: i <= k ? 0.9 : 0.25 }))
      })
    })
    const yS = 14 + rows.length * 26 + 10
    items.push(sk.rect(x0 + k * cw, 10, cw, rows.length * 26 + 2, { c: 'accent', fill: 'none', sw: 2 }))
    this.drawSpec(items, this.wins[k]?.spec ?? [0], x0, yS, w, 120)
    items.push(sk.text(x0 - 6, yS + 10, { t: '@win', post: ` ${k + 1}` }, { size: 10, anchor: 'end' }))
    return { t: this.t, line: 0, sk: { w: 640, h: yS + 150, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.m, truth: this.truthV, log: [], error: null }
  }
}

export const vibroScene: SceneDef = { kind: 'vibro', sketch: true, create: (ctx: SceneContext) => new VibroRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
