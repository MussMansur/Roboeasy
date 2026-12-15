/**
 * S5 "Optics and colour codes": a SPIKE colour sensor on a carriage over a
 * strip of coloured patches. The reading is computed where the sensor is:
 * the light spot (its size grows with height) averages the patches under it.
 *
 * Signal per channel (0…1): LED light reflected (falls off with height,
 * shadowed when too close) + room light (less under a shield, can flicker)
 * + glare from glossy patches when the sensor looks straight down.
 * Raw RGBI 0…1024 with noise; reflection 0…100 %; a built-in colour guess
 * by hue and saturation that answers −1 (unknown) for washed-out light.
 *
 * Lengths in mm, speeds in mm/s, times in s.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, clamp, flag, gauss, num, rng, round, text } from '../core'
import { Motor } from '../physics/motor'
import { PyRuntime } from '../python/runtime'
import { COLOR_CODES, type ColorDevice, type MotorDevice, type SpikeBus, spikeModules } from '../python/spike-api'

type RGB = [number, number, number]
export const PIGMENTS: Record<string, { rgb: RGB; code: number; letter: string }> = {
  white: { rgb: [0.86, 0.86, 0.84], code: COLOR_CODES.WHITE, letter: 'W' },
  black: { rgb: [0.05, 0.05, 0.05], code: COLOR_CODES.BLACK, letter: 'K' },
  gray: { rgb: [0.4, 0.4, 0.4], code: COLOR_CODES.UNKNOWN, letter: '?' },
  red: { rgb: [0.78, 0.1, 0.09], code: COLOR_CODES.RED, letter: 'R' },
  orange: { rgb: [0.85, 0.38, 0.08], code: COLOR_CODES.ORANGE, letter: 'O' },
  yellow: { rgb: [0.86, 0.8, 0.12], code: COLOR_CODES.YELLOW, letter: 'Y' },
  green: { rgb: [0.1, 0.55, 0.18], code: COLOR_CODES.GREEN, letter: 'G' },
  azure: { rgb: [0.2, 0.6, 0.85], code: COLOR_CODES.AZURE, letter: 'A' },
  blue: { rgb: [0.08, 0.2, 0.72], code: COLOR_CODES.BLUE, letter: 'B' },
  magenta: { rgb: [0.6, 0.12, 0.55], code: COLOR_CODES.MAGENTA, letter: 'M' },
  brown: { rgb: [0.36, 0.22, 0.12], code: COLOR_CODES.UNKNOWN, letter: '?' },
  pink: { rgb: [0.9, 0.45, 0.5], code: COLOR_CODES.RED, letter: 'P' },
}

export interface Patch {
  x: number
  w: number
  c: string
  gloss?: boolean
}

export interface OpticsParams {
  patches?: Patch[]
  bg?: string
  length?: number
  /** Carriage: start position and constant speed (mm/s); or driven by motor A (program). */
  x0?: number
  speed?: number
  motor?: boolean
  h?: number
  ambient?: number
  /** Room light changes: segments of {d seconds, a level 0…100}. */
  flicker?: { d: number; a: number }[]
  shield?: boolean
  tilt?: number
  noise?: number
  period?: number
  program?: boolean
  /** Index of the patch the lesson is about (static reading, dwell, glare). */
  target?: number
  /** Samples a static lesson compares (names), for "brightest". */
  samples?: string[]
  /** Leading patches that are calibration references (not part of the code). */
  skip?: number
  duration?: number
}

/** Spot diameter on the strip, mm. */
export const spotOf = (h: number, tilt = 0) => 2 + 0.5 * h + (tilt > 5 ? 1 : 0)
/** LED light coming back, 0…1 of the best: shadowed when too close, weaker when far. */
export const ledGain = (h: number) => clamp((h - 2) / 5, 0, 1) * Math.exp(-Math.max(0, h - 7) / 12)

/** Built-in colour guess from raw RGBI, SPIKE-like codes (−1 unknown). */
export function classify(rgb: RGB): number {
  const [r, g, b] = rgb
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  if (mx < 150) return COLOR_CODES.BLACK
  const sat = (mx - mn) / mx
  if (sat < 0.18) return mx > 600 ? COLOR_CODES.WHITE : COLOR_CODES.UNKNOWN
  if (sat < 0.45) return COLOR_CODES.UNKNOWN
  let hue = 0
  if (mx === r) hue = 60 * (((g - b) / (mx - mn) + 6) % 6)
  else if (mx === g) hue = 60 * ((b - r) / (mx - mn) + 2)
  else hue = 60 * ((r - g) / (mx - mn) + 4)
  const table: [number, number][] = [
    [0, COLOR_CODES.RED],
    [360, COLOR_CODES.RED],
    [25, COLOR_CODES.ORANGE],
    [55, COLOR_CODES.YELLOW],
    [130, COLOR_CODES.GREEN],
    [200, COLOR_CODES.AZURE],
    [228, COLOR_CODES.BLUE],
    [305, COLOR_CODES.MAGENTA],
  ]
  let best = table[0]
  for (const e of table) if (Math.abs(hue - e[0]) < Math.abs(hue - best[0])) best = e
  return Math.abs(hue - best[0]) > 22 ? COLOR_CODES.UNKNOWN : best[1]
}

const LETTER_OF_CODE: Record<number, string> = Object.fromEntries(Object.values(PIGMENTS).filter((p) => p.code >= 0).map((p) => [p.code, p.letter]))

class OpticsRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: OpticsParams
  private readonly rec = new Recorder()
  private readonly noise: () => number
  private readonly h: number
  private readonly ambient: number
  private readonly shield: boolean
  private readonly tilt: number
  private readonly speed: number
  private readonly spot: number
  private readonly duration: number
  private readonly motor: Motor | null
  private x: number
  private py: PyRuntime | null = null
  private shown = ''
  private reflMin = Infinity
  private reflMax = -Infinity
  private swingMin = Infinity
  private swingMax = -Infinity
  private lastRefl = 0
  private lastCode = -1
  private fullSamples = 0
  private seqAuto: string[] = []
  private prevAutoCode = -99
  private stableCount = 0
  private readonly period: number
  private nextSample = 0
  private matte = false
  private xMax = 0
  private backs = 0
  private backFrom = -Infinity

  constructor(params: Params, cfg: Config, seed: number) {
    const base = params as unknown as OpticsParams
    // A static lesson can swap the sample under the sensor.
    const sample = text(cfg.sample, '')
    this.p = sample && PIGMENTS[sample] ? { ...base, patches: [{ x: 0, w: 40, c: sample }] } : base
    this.noise = gauss(rng(seed))
    this.h = num(cfg.h, this.p.h ?? 8)
    this.ambient = num(cfg.ambient, this.p.ambient ?? 20)
    this.shield = flag(cfg.shield, this.p.shield ?? false)
    this.tilt = num(cfg.tilt, this.p.tilt ?? 0)
    this.speed = num(cfg.speed, this.p.speed ?? 0)
    this.spot = spotOf(this.h, this.tilt)
    this.duration = this.p.duration ?? 4
    this.period = num(cfg.period, (this.p.period ?? 0.02) * 1000) / 1000
    this.x = this.p.x0 ?? 0
    this.motor = this.p.motor ? new Motor() : null
    this.matte = text(cfg.finish, '') === 'matte'
    this.rec.add('refl', 'pct', 0.02)
    this.rec.add('r', '', 0.02)
    this.rec.add('g', '', 0.02)
    this.rec.add('b', '', 0.02)
    this.rec.add('x', 'mm', 0.05)
    if (this.p.program) {
      const sensor: ColorDevice = {
        kind: 'color',
        color: () => classify(this.read(true)),
        reflection: () => this.reflOf(this.read(true)),
        rgbi: () => {
          const v = this.read(true)
          return [v[0], v[1], v[2], (v[0] + v[1] + v[2]) / 3]
        },
      }
      const m = this.motor
      const motorDev: MotorDevice | null = m
        ? {
            kind: 'motor',
            run: (v) => m.run(v),
            stop: (mode) => m.stop(mode),
            moveTo: (target, v, stop) => m.moveTo(target, v, stop),
            runForTime: (ms, v, stop) => m.runFor(ms / 1000, v, stop),
            relative: () => m.relative(),
            absolute: () => m.absolute(),
            resetRelative: (v) => m.resetRelative(v),
            velocity: () => Math.round(m.speed),
          }
        : null
      const bus: SpikeBus = {
        now: () => this.t * 1000,
        device: (port) => (port === 'C' ? sensor : port === 'A' ? motorDev : null),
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
  }

  /** Room light level now, 0…100. */
  private ambientNow(): number {
    const f = this.p.flicker
    if (!f) return this.ambient
    let t0 = 0
    for (const s of f) {
      if (this.t < t0 + s.d) return s.a
      t0 += s.d
    }
    return f[f.length - 1].a
  }

  /** Average pigment under the spot centred at x, and the glossy share. */
  private under(x: number): { rgb: RGB; gloss: number } {
    const bg = PIGMENTS[this.p.bg ?? 'white'].rgb
    const half = this.spot / 2
    const acc: RGB = [0, 0, 0]
    let gloss = 0
    const n = 12
    for (let i = 0; i < n; i++) {
      const xi = x - half + ((i + 0.5) / n) * this.spot
      const patch = (this.p.patches ?? []).find((q) => xi >= q.x && xi < q.x + q.w)
      const rgb = patch ? PIGMENTS[patch.c].rgb : bg
      for (let k = 0; k < 3; k++) acc[k] += rgb[k] / n
      if (patch?.gloss && !this.matte) gloss += 1 / n
    }
    return { rgb: acc, gloss }
  }

  /** Raw R, G, B 0…1024 at the carriage now. */
  read(noisy: boolean, xAt = this.x, ambient = this.ambientNow(), h = this.h, tilt = this.tilt, shield = this.shield): RGB {
    const { rgb, gloss } = this.under(xAt)
    const led = 0.95 * ledGain(h)
    const room = (ambient / 100) * 0.35 * (shield ? 0.08 : 1)
    const glare = gloss * 0.55 * ledGain(h) * (tilt > 5 ? 0.08 : 1)
    const sd = noisy ? (this.p.noise ?? 5) : 0
    return rgb.map((c) => clamp(1024 * (led * c + room * (0.4 + 0.6 * c) + glare) + this.noise() * sd, 0, 1024)) as RGB
  }

  private reflOf(v: RGB): number {
    return Math.round(clamp(((v[0] + v[1] + v[2]) / 3 / 1024) * 100, 0, 100))
  }

  /** Is the spot fully on the target patch? */
  private fullyOn(x: number): boolean {
    const q = (this.p.patches ?? [])[this.p.target ?? 0]
    if (!q) return false
    return x - this.spot / 2 >= q.x && x + this.spot / 2 <= q.x + q.w
  }

  step(_inputs: LabInput[]) {
    if (this.py) this.py.tick(this.t * 1000)
    if (this.motor) {
      this.motor.step(DT, 0.002)
      this.x = (this.p.x0 ?? 0) + this.motor.angle * ((Math.PI * 20) / 360)
    } else this.x += this.speed * DT
    // A pass backwards of 5 mm or more counts as a re-read.
    if (this.x > this.xMax) {
      this.xMax = this.x
      this.backFrom = -Infinity
    } else if (this.xMax - this.x >= 5 && this.backFrom === -Infinity) {
      this.backFrom = this.x
      this.backs++
    }
    this.t = round(this.t + DT, 6)
    const v = this.read(true)
    const refl = this.reflOf(v)
    this.lastRefl = refl
    this.reflMin = Math.min(this.reflMin, refl)
    this.reflMax = Math.max(this.reflMax, refl)
    if (this.t > 0.2) {
      this.swingMin = Math.min(this.swingMin, refl)
      this.swingMax = Math.max(this.swingMax, refl)
    }
    this.rec.sample('refl', this.t, refl)
    this.rec.sample('r', this.t, v[0])
    this.rec.sample('g', this.t, v[1])
    this.rec.sample('b', this.t, v[2])
    this.rec.sample('x', this.t, this.x)
    // The lesson's own polling: samples at `period`, the built-in colour guess.
    if (this.t + 1e-9 >= this.nextSample) {
      this.nextSample = round(this.nextSample + this.period, 6)
      if (this.fullyOn(this.x)) this.fullSamples++
      const code = classify(v)
      this.lastCode = code
      if (code === this.prevAutoCode) this.stableCount++
      else {
        this.prevAutoCode = code
        this.stableCount = 1
      }
      if (this.stableCount === 2 && code !== PIGMENTS[this.p.bg ?? 'white'].code) this.seqAuto.push(code >= 0 ? (LETTER_OF_CODE[code] ?? '?') : '?')
    }
    const end = this.p.length !== undefined && this.x > this.p.length
    if (this.t >= this.duration - 1e-9 || end || (this.py?.error && this.t > 0.2) || (this.py?.finished && this.t > 0.3)) this.done = true
  }

  frame() {
    return {
      t: this.t,
      x: round(this.x, 2),
      h: this.h,
      spot: round(this.spot, 1),
      tilt: this.tilt,
      shield: this.shield,
      ambient: this.ambientNow(),
      refl: this.lastRefl,
      code: this.lastCode,
      screen: this.shown,
      line: this.py?.line,
    }
  }

  finish() {
    const patches = this.p.patches ?? []
    const target = patches[this.p.target ?? 0]
    const xMid = target ? target.x + target.w / 2 : (this.p.x0 ?? 0)
    const clean = (amb: number, shield = this.shield, tilt = this.tilt) => this.reflOf(this.read(false, xMid, amb, this.h, tilt, shield))
    const samples = this.p.samples ?? []
    const reflOfSample = (name: string) => {
      const c = PIGMENTS[name].rgb
      const led = 0.95 * ledGain(this.h)
      const room = (this.ambient / 100) * 0.35 * (this.shield ? 0.08 : 1)
      return Math.round(clamp((c.reduce((s, ci) => s + led * ci + room * (0.4 + 0.6 * ci), 0) / 3) * 100, 0, 100))
    }
    const brightest = samples.length ? samples.reduce((a, b) => (reflOfSample(b) > reflOfSample(a) ? b : a)) : ''
    const seq = patches.slice(this.p.skip ?? 0).map((q) => PIGMENTS[q.c].letter).join('')
    const startIdx = patches.findIndex((q) => q.c === 'green')
    const afterStart = startIdx >= 0 ? patches.slice(startIdx + 1).map((q) => PIGMENTS[q.c].letter).join('') : seq
    const shownNum = Number.isFinite(Number(this.shown)) && this.shown !== '' ? Number(this.shown) : -9999
    const glossyMid = target?.gloss
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        shown: this.shown,
        shownNum,
        refl: this.lastRefl,
        contrast: round(this.reflMax - this.reflMin, 0),
        swing: round(this.swingMax - this.swingMin, 0),
        colorEnd: this.lastCode,
        fullSamples: this.fullSamples,
        seqAuto: this.seqAuto.join(''),
        spot: round(this.spot, 1),
        speedSet: this.speed,
        backs: this.backs,
      },
      truth: {
        brightest,
        reflMid: clean(this.ambient),
        ambAdd: clean(this.ambient) - clean(0),
        glossGain: glossyMid ? clean(this.ambient, this.shield, 0) - this.reflOf(this.readMatte(xMid)) : 0,
        colorTrue: target ? PIGMENTS[target.c].code : -1,
        seq,
        afterStart,
        count: patches.length,
        spot: round(this.spot, 1),
        dwellMs: target && this.speed > 0 ? round(((target.w - this.spot) / this.speed) * 1000, 0) : 0,
        maxSpeed: target ? round((target.w - this.spot) / (2 * this.period), 0) : 0,
        swingT: this.swingTruth(xMid),
      },
      log: this.py?.log ?? [],
      error: this.py?.error ? { code: this.py.error.code, line: this.py.error.line, params: this.py.error.params } : null,
    }
  }

  /** Noise-free swing of the reading over the room-light levels. */
  private swingTruth(x: number): number {
    const levels = (this.p.flicker ?? []).map((f) => f.a)
    if (!levels.length) return 0
    const vals = levels.map((a) => this.reflOf(this.read(false, x, a)))
    return Math.max(...vals) - Math.min(...vals)
  }

  /** The same patch without gloss (for the matte/gloss comparison). */
  private readMatte(x: number): RGB {
    const was = this.matte
    this.matte = true
    const v = this.read(false, x)
    this.matte = was
    return v
  }
}

export const opticsScene: SceneDef = {
  kind: 'optics',
  create: (ctx: SceneContext) => new OpticsRunner(ctx.params, ctx.config, ctx.seed),
}
