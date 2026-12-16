/**
 * Lab engine (SPIKE Prime and WeDo 2.0 experiments): one model instance
 * per run drives the picture, the instruments, the log and the check.
 *
 * Time: a fixed step of 10 ms (as both older simulators). A run is computed
 * ahead by `runScene` and played back by the page at any frame rate; live
 * inputs (a hand in front of a sensor, a push) are stored with their tick and
 * the run is recomputed, so every run can be replayed exactly.
 *
 * Order inside one tick (every scene follows it):
 *   1. external events and inputs due at this tick,
 *   2. the program reads the sensor values measured in the previous tick,
 *   3. the program runs (Python or WeDo blocks),
 *   4. motor outputs are applied,
 *   5. the physics step,
 *   6. new measurements,
 *   7. telemetry and events are written.
 * The check reads the finished run (never the program).
 *
 * Units inside models: metres, seconds, kilograms, radians, newtons unless a
 * name says otherwise; conversions happen at the edges (API, screen).
 */

import type { LogLine } from './python/runtime'

export const DT = 0.01
/** A frame for playback every FRAME_EVERY ticks (20 ms). */
export const FRAME_EVERY = 2
/** Hard limit of a run, s. */
export const MAX_SECONDS = 90

export type Value = number | string | boolean
export type Config = Record<string, Value>
export type Params = Record<string, unknown>

export interface Localized {
  ru: string
  kk: string
  en: string
}

/** One measured quantity. `v[i]` is null where a sample is missing (drawn as a gap, never as 0). */
export interface Channel {
  id: string
  unit: string
  t: number[]
  v: (number | null)[]
}

export interface LabEvent {
  t: number
  kind: string
  value?: number
  /** Where the event came from: 'program', 'sensor', 'scenario', 'input', 'model'. */
  src?: string
  text?: string
}

/** A live input during a run (stored with the run so it replays the same). */
export interface LabInput {
  tick: number
  kind: string
  value?: number
}

export interface Frame {
  t: number
  line?: number
  [key: string]: unknown
}

export interface RunError {
  code: string
  line: number
  params: Record<string, string | number>
}

export interface LabRun {
  kind: string
  duration: number
  frames: Frame[]
  channels: Channel[]
  events: LabEvent[]
  /** What the run did, as seen by an instrument (peak force, final error …). */
  metrics: Record<string, Value>
  /** Facts known to the checker only (true phase times, the true angle …); never given to the program. */
  truth: Record<string, Value | number[]>
  log: LogLine[]
  error: RunError | null
  /** Global variables of the program at the end (for the variables panel). */
  vars?: Record<string, string>
}

export interface SceneContext {
  params: Params
  config: Config
  seed: number
  variant: number
  inputs: LabInput[]
}

export interface SceneRunner {
  t: number
  done: boolean
  step(inputs: LabInput[]): void
  frame(): Frame
  finish(): Omit<LabRun, 'kind' | 'frames' | 'duration'>
}

export interface SceneDef {
  kind: string
  /** Drawn by the generic sketch view (frames carry `base` / `sk` / `out`). */
  sketch?: boolean
  create(ctx: SceneContext): SceneRunner
}

/** Runs a scene to its end (or MAX_SECONDS) and keeps a frame every FRAME_EVERY ticks. */
export function runScene(def: SceneDef, ctx: SceneContext): LabRun {
  const runner = def.create(ctx)
  const frames: Frame[] = [runner.frame()]
  const byTick = new Map<number, LabInput[]>()
  for (const i of ctx.inputs) byTick.set(i.tick, [...(byTick.get(i.tick) ?? []), i])
  let tick = 0
  const maxTicks = Math.round(MAX_SECONDS / DT)
  while (!runner.done && tick < maxTicks) {
    runner.step(byTick.get(tick) ?? [])
    tick++
    if (tick % FRAME_EVERY === 0 || runner.done) frames.push(runner.frame())
  }
  const out = runner.finish()
  return { kind: def.kind, duration: round(runner.t, 3), frames, ...out, metrics: sanitize(out.metrics), truth: sanitizeTruth(out.truth) }
}

/** Never let NaN or Infinity reach the screen or the saved attempt. */
function sanitize(m: Record<string, Value>): Record<string, Value> {
  const out: Record<string, Value> = {}
  for (const [k, v] of Object.entries(m)) out[k] = typeof v === 'number' && !Number.isFinite(v) ? 0 : v
  return out
}
function sanitizeTruth(m: Record<string, Value | number[]>): Record<string, Value | number[]> {
  const out: Record<string, Value | number[]> = {}
  for (const [k, v] of Object.entries(m)) out[k] = Array.isArray(v) ? v.map((x) => (Number.isFinite(x) ? x : 0)) : typeof v === 'number' && !Number.isFinite(v) ? 0 : v
  return out
}

// ── Small helpers ───────────────────────────────────────────────────────

export const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const DEG = Math.PI / 180

/** Angle in (-180, 180]. */
export function wrap180(deg: number): number {
  const a = ((((deg + 180) % 360) + 360) % 360) - 180
  return a === -180 ? 180 : a
}

/** Continuous angle from wrapped samples (179 → -179 counts as +2°, not −358°). */
export function unwrap(samples: number[]): number[] {
  const out: number[] = []
  let offset = 0
  for (let i = 0; i < samples.length; i++) {
    if (i > 0) {
      const d = samples[i] - samples[i - 1]
      if (d > 180) offset -= 360
      else if (d < -180) offset += 360
    }
    out.push(samples[i] + offset)
  }
  return out
}

/** Deterministic noise: a local generator with a seed (never Math.random). */
export function rng(seed: number): () => number {
  let a = (seed >>> 0) || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Normal noise with a seeded generator (Box–Muller). */
export function gauss(r: () => number): () => number {
  return () => {
    const u = Math.max(1e-12, r())
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r())
  }
}

/** Records channels at their own sample period (an instrument's interval). */
export class Recorder {
  readonly channels = new Map<string, Channel & { period: number; next: number }>()
  readonly events: LabEvent[] = []
  private readonly maxEvents = 2000

  add(id: string, unit: string, periodS = DT) {
    this.channels.set(id, { id, unit, t: [], v: [], period: periodS, next: 0 })
  }
  /** Stores a sample if the channel's interval has come; `v` null marks a missing sample. */
  sample(id: string, t: number, v: number | null) {
    const c = this.channels.get(id)
    if (!c || t + 1e-9 < c.next) return
    c.t.push(round(t, 3))
    c.v.push(v === null || !Number.isFinite(v) ? null : round(v, 4))
    c.next = round(c.next + c.period, 6)
    if (c.next <= t) c.next = round(t + c.period, 6)
  }
  event(e: LabEvent) {
    if (this.events.length < this.maxEvents) this.events.push({ ...e, t: round(e.t, 3) })
  }
  list(): Channel[] {
    return [...this.channels.values()].map(({ id, unit, t, v }) => ({ id, unit, t, v }))
  }
}

/** Values of a channel near time t (nearest sample). */
export function valueAt(c: Channel, t: number): number | null {
  if (!c.t.length) return null
  let lo = 0
  let hi = c.t.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (c.t[mid] < t) lo = mid
    else hi = mid
  }
  return Math.abs(c.t[lo] - t) <= Math.abs(c.t[hi] - t) ? c.v[lo] : c.v[hi]
}

/** Points to draw: at most `max` per channel, keeping every bucket's lowest and highest value (peaks stay). */
export function decimate(c: Channel, max = 600): { t: number; v: number | null }[] {
  const n = c.t.length
  if (n <= max) return c.t.map((t, i) => ({ t, v: c.v[i] }))
  const buckets = Math.floor(max / 2)
  const out: { t: number; v: number | null }[] = []
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor((b * n) / buckets)
    const to = Math.floor(((b + 1) * n) / buckets)
    let lo = -1
    let hi = -1
    let gap = false
    for (let i = from; i < to; i++) {
      const v = c.v[i]
      if (v === null) {
        gap = true
        continue
      }
      if (lo < 0 || v < (c.v[lo] as number)) lo = i
      if (hi < 0 || v > (c.v[hi] as number)) hi = i
    }
    if (gap) out.push({ t: c.t[from], v: null })
    for (const i of [lo, hi].filter((x) => x >= 0).sort((a, b) => a - b)) if (!out.length || out[out.length - 1].t !== c.t[i]) out.push({ t: c.t[i], v: c.v[i] })
  }
  return out
}

export function stats(xs: number[]): { mean: number; median: number; min: number; max: number; range: number; sd: number } {
  if (!xs.length) return { mean: 0, median: 0, min: 0, max: 0, range: 0, sd: 0 }
  const s = [...xs].sort((a, b) => a - b)
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
  return { mean, median, min: s[0], max: s[s.length - 1], range: s[s.length - 1] - s[0], sd }
}

export const num = (v: unknown, def = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? (v ? 1 : 0) : def)
export const text = (v: unknown, def = ''): string => (typeof v === 'string' ? v : def)
export const flag = (v: unknown, def = false): boolean => (typeof v === 'boolean' ? v : def)

// ── Playback (screen side) ──────────────────────────────────────────────

/** Model time after one screen frame: wall time × speed, a long pause (tab hidden) counts as at most 0.1 s. */
export function advancePlayback(simT: number, wallDt: number, speed: number, duration: number): number {
  const dt = Math.min(0.1, Math.max(0, wallDt))
  return Math.min(duration, simT + dt * speed)
}

/** The stored frame shown at model time `simT` — depends on time only, never on the screen's frame rate. */
export function frameIndexAt(simT: number, count: number): number {
  return count ? Math.max(0, Math.min(count - 1, Math.round(simT / (DT * FRAME_EVERY)))) : 0
}
