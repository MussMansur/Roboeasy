/**
 * Automatic checks of lab steps. Everything is recomputed from the
 * learner's configuration, program and answers with the same deterministic
 * runner the page shows: a "Run" without solving the task cannot pass, and a
 * stored "done" flag is never trusted.
 *
 * Check types:
 * - metric:  a measured result of the run (peak force ≤ 6 N, stop seen …);
 * - match:   a result of the run equals the run's own hidden truth (the counter
 *            shows as many as really passed), within a tolerance;
 * - answer:  a number or choice the learner read or computed, against the
 *            run's hidden truth, within a tolerance;
 * - marks:   moments the learner marked on the time axis, in order;
 * - compare: two runs that differ in exactly one control, with the metric
 *            moving the expected way ("change one factor");
 * - runs:    at least n runs with different values of a control;
 * - explain: a written explanation was saved (its quality is a human's call);
 * - noError: the program ran without an error.
 * With variants, metric / answer / marks checks must pass in every variant.
 */

import { type Config, type LabInput, type LabRun, type Params, type Value, runScene } from './core'
import { SCENES } from './scenes'

export type LabCheck =
  | { type: 'metric'; metric: string; min?: number; max?: number; eq?: Value; variant?: number }
  | { type: 'match'; metric: string; truth: string; tol?: number; variant?: number }
  | { type: 'answer'; key: string; truth: string; tol?: number; rel?: number; variant?: number }
  | { type: 'marks'; key: string; truth: string; tol: number; variant?: number }
  | { type: 'compare'; key: string; metric: string; expect: 'up' | 'down' | 'same' | 'differ' }
  | { type: 'runs'; key: string; min: number }
  | { type: 'explain'; minWords: number }
  | { type: 'noError' }

export type AnswerValue = number | string | number[]

export interface LabCore {
  id: string
  scene: { kind: string } & Params
  variants?: Params[]
  controls: { key: string }[]
  checks: LabCheck[]
  seed?: number
}

export interface Attempt {
  config: Config
  /** Keys `${variant}:${answerKey}`. */
  answers: Record<string, AnswerValue>
  /** Configurations of the runs made so far, newest last (for compare / runs checks). */
  history: Config[]
  explain?: string
  inputs?: LabInput[]
}

export interface CheckResult {
  index: number
  check: LabCheck
  ok: boolean
  variant?: number
  observed?: AnswerValue | Value | null
  expected?: AnswerValue | Value | null
}

export interface Evaluation {
  ok: boolean
  results: CheckResult[]
  runs: LabRun[]
}

/** A stable seed per step (and per variant). */
export function seedOf(core: Pick<LabCore, 'id' | 'seed'>, variant = 0): number {
  let h = core.seed ?? 0
  if (!core.seed) for (const c of core.id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0
  return (h + variant * 7919) >>> 0
}

export function variantCount(core: Pick<LabCore, 'variants'>): number {
  return Math.max(1, core.variants?.length ?? 0)
}

export function variantParams(core: Pick<LabCore, 'scene' | 'variants'>, variant: number): Params {
  return { ...core.scene, ...(core.variants?.[variant] ?? {}) }
}

export function runVariant(core: Pick<LabCore, 'id' | 'seed' | 'scene' | 'variants'>, config: Config, variant = 0, inputs: LabInput[] = []): LabRun {
  const def = SCENES[core.scene.kind]
  if (!def) throw new Error(`unknown lab scene ${core.scene.kind}`)
  return runScene(def, { params: variantParams(core, variant), config, seed: seedOf(core, variant), variant, inputs })
}

export const answerKey = (variant: number, key: string) => `${variant}:${key}`

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length

function within(obs: number, exp: number, tol = 0, rel = 0): boolean {
  return Math.abs(obs - exp) <= Math.max(tol, rel * Math.abs(exp)) + 1e-9
}

/** The controls that matter for "only one factor changed" (the program counts as one). */
function differing(a: Config, b: Config, keys: string[]): string[] {
  return keys.filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null))
}

export function evaluate(core: LabCore, attempt: Attempt): Evaluation {
  const n = variantCount(core)
  const runs = Array.from({ length: n }, (_, v) => runVariant(core, attempt.config, v, v === 0 ? (attempt.inputs ?? []) : []))
  const results: CheckResult[] = []
  const controlKeys = [...core.controls.map((c) => c.key), 'program']
  const cache = new Map<string, LabRun>()
  const runOf = (cfg: Config) => {
    const key = JSON.stringify(cfg)
    if (!cache.has(key)) cache.set(key, runVariant(core, cfg, 0))
    return cache.get(key)!
  }
  core.checks.forEach((check, index) => {
    const variants = 'variant' in check && check.variant !== undefined ? [check.variant] : Array.from({ length: n }, (_, v) => v)
    switch (check.type) {
      case 'metric':
        for (const v of variants) {
          const val = runs[v]?.metrics[check.metric]
          let ok = val !== undefined && !runs[v].error
          if (ok && check.eq !== undefined) ok = val === check.eq
          if (ok && typeof val === 'number') {
            if (check.min !== undefined) ok = val >= check.min - 1e-9
            if (ok && check.max !== undefined) ok = val <= check.max + 1e-9
          }
          results.push({ index, check, ok, variant: n > 1 ? v : undefined, observed: val ?? null, expected: check.eq ?? null })
        }
        return
      case 'match':
        for (const v of variants) {
          const obs = runs[v]?.metrics[check.metric]
          const exp = runs[v]?.truth[check.truth]
          const ok = !runs[v].error && (typeof obs === 'number' && typeof exp === 'number' ? within(obs, exp, check.tol) : obs !== undefined && obs === exp)
          results.push({ index, check, ok, variant: n > 1 ? v : undefined, observed: obs ?? null, expected: Array.isArray(exp) ? null : (exp ?? null) })
        }
        return
      case 'answer':
        for (const v of variants) {
          const obs = attempt.answers[answerKey(v, check.key)]
          const exp = runs[v]?.truth[check.truth]
          let ok = false
          if (typeof exp === 'number' && typeof obs === 'number') ok = within(obs, exp, check.tol, check.rel)
          else if (typeof exp === 'string' || typeof exp === 'boolean') ok = obs !== undefined && String(obs).toLowerCase() === String(exp).toLowerCase()
          results.push({ index, check, ok, variant: n > 1 ? v : undefined, observed: obs ?? null, expected: Array.isArray(exp) ? null : (exp ?? null) })
        }
        return
      case 'marks':
        for (const v of variants) {
          const obs = attempt.answers[answerKey(v, check.key)]
          const exp = runs[v]?.truth[check.truth]
          const ok = Array.isArray(obs) && Array.isArray(exp) && obs.length === exp.length && obs.every((m, i) => within(m, exp[i], check.tol))
          results.push({ index, check, ok, variant: n > 1 ? v : undefined, observed: obs ?? null })
        }
        return
      case 'compare': {
        const hist = attempt.history.slice(-8)
        let ok = false
        let observed: string | null = null
        for (let i = 0; i < hist.length && !ok; i++)
          for (let j = i + 1; j < hist.length && !ok; j++) {
            const a = hist[i]
            const b = hist[j]
            const diff = differing(a, b, controlKeys)
            if (diff.length !== 1 || diff[0] !== check.key) continue
            const ra = runOf(a)
            const rb = runOf(b)
            if (ra.error || rb.error) continue
            const ma = ra.metrics[check.metric]
            const mb = rb.metrics[check.metric]
            if (typeof ma !== 'number' || typeof mb !== 'number') {
              ok = check.expect === 'differ' ? ma !== mb : check.expect === 'same' ? ma === mb : false
              continue
            }
            const ka = a[check.key]
            const kb = b[check.key]
            const rising = typeof ka === 'number' && typeof kb === 'number' ? Math.sign(kb - ka) * Math.sign(mb - ma) : 0
            const same = Math.abs(mb - ma) <= 0.02 * Math.max(Math.abs(ma), Math.abs(mb), 1e-6)
            ok = check.expect === 'same' ? same : check.expect === 'differ' ? !same : check.expect === 'up' ? !same && rising > 0 : !same && rising < 0
            observed = `${ma} → ${mb}`
          }
        results.push({ index, check, ok, observed })
        return
      }
      case 'runs': {
        const values = new Set(attempt.history.map((c) => JSON.stringify(c[check.key] ?? null)))
        results.push({ index, check, ok: values.size >= check.min, observed: values.size, expected: check.min })
        return
      }
      case 'explain': {
        const w = words(attempt.explain ?? '')
        results.push({ index, check, ok: w >= check.minWords, observed: w, expected: check.minWords })
        return
      }
      case 'noError': {
        const bad = runs.find((r) => r.error)
        results.push({ index, check, ok: !bad, observed: bad?.error?.code ?? null })
        return
      }
    }
  })
  return { ok: results.every((r) => r.ok), results, runs }
}
