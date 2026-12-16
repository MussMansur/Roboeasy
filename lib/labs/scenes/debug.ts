/**
 * G08 "Vibe coding and debugging": a robot's command counter in the teaching
 * Python subset. Contact bounce makes one press arrive as two events a few
 * milliseconds apart; the counter must count an event only when at least
 * `window` ms passed since the last *counted* one.
 *
 *   def count(times, window):   # times in ms, sorted; returns the number of commands
 *   def test_something():       # the learner's tests: assert count([...], 25) == …
 *
 * The scene runs, each in its own sandboxed interpreter (no page, no
 * network, limits on ops): the visible cases, the learner's tests on the
 * current code and on the code *before the fix* (params.before + the test
 * functions), and a hidden suite. Other modes build the code from the
 * study-answers library: `repro` / `expect` (an input against a version),
 * `hyp` (two AI hypotheses), `patch` (hunks), `versions` (roll back).
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, flag, round, text } from '../core'
import { PyRuntime, type PyVal, module, native, num } from '../python/runtime'
import { type SkItem, sk } from '../sketch'

// ── The counter versions (shared with the G08 module) ─────────────────────

export type Version = 'all' | 'dup' | 'init0' | 'ok' | 'raw' | 'index' | 'lib-s' | 'lib-ms' | 'minus' | 'big' | 'strict'

export interface CounterOpts {
  v?: Version
  /** Test functions: [name, [times, window, expected][]] */
  tests?: [string, [number[], number, number][]][]
  /** Extra harmless rename (patch noise). */
  rename?: boolean
  /** A changed default window (an unrelated behaviour change). */
  window?: number
}

const fmtList = (xs: number[]) => `[${xs.join(', ')}]`

export function counterCode(o: CounterOpts = {}): string {
  const v = o.v ?? 'ok'
  const n = o.rename ? 'total' : 'n'
  const L: string[] = []
  if (v === 'lib-s' || v === 'lib-ms') L.push('import signals', '')
  L.push(`def count(times, window=${o.window ?? 25}):`)
  if (v === 'lib-s') L.push('    return len(signals.debounce(times, window / 1000))')
  else if (v === 'lib-ms') L.push('    return len(signals.debounce(times, window))')
  else if (v === 'index') L.push(`    ${n} = 1`, '    for i in range(len(times)):', '        if times[i + 1] - times[i] >= window:', `            ${n} += 1`, `    return ${n}`)
  else if (v === 'all') L.push(`    ${n} = 0`, '    for t in times:', `        ${n} += 1`, `    return ${n}`)
  else if (v === 'dup') L.push(`    ${n} = 0`, '    last = None', '    for t in times:', '        if t != last:', `            ${n} += 1`, '        last = t', `    return ${n}`)
  else {
    const init = v === 'init0' ? '0' : v === 'minus' ? '-25' : 'None'
    const cond = v === 'init0' || v === 'minus' ? 't - last >= window' : v === 'big' ? 'last == None or t - last >= 200' : v === 'strict' ? 'last == None or t - last > window' : 'last == None or t - last >= window'
    L.push(`    ${n} = 0`, `    last = ${init}`, '    for t in times:', `        if ${cond}:`, `            ${n} += 1`)
    if (v === 'raw') L.push('        last = t')
    else L.push('            last = t')
    L.push(`    return ${n}`)
  }
  for (const [name, cases] of o.tests ?? []) {
    L.push('', `def ${name}():`)
    for (const [ts, w, e] of cases) L.push(`    assert count(${fmtList(ts)}, ${w}) == ${e}`)
  }
  return L.join('\n') + '\n'
}

/** The rule: count an event when no event was counted in the last `window` ms. */
export function reference(times: number[], window: number): number {
  let n = 0
  let last: number | null = null
  for (const t of times) {
    if (last === null || t - last >= window) {
      n++
      last = t
    }
  }
  return n
}

export const HIDDEN: [number[], number][] = [
  [[0, 5, 130], 25],
  [[200, 205, 330], 25],
  [[0, 20, 40, 300], 25],
  [[0, 27, 54], 25],
  [[], 25],
  [[0], 25],
  [[0, 30, 60], 50],
  [[0, 25, 50], 25],
]

// ── Running code ──────────────────────────────────────────────────────────

const signals = module('signals', {
  debounce: native('debounce', (a) => {
    const list = (Array.isArray(a[0]) ? a[0] : []) as PyVal[]
    const ws = num(a[1] ?? null, 0)
    const out: PyVal[] = []
    let last: number | null = null
    for (const v of list) {
      const t = num(v, 0)
      if (last === null || t - last >= ws * 1000) {
        out.push(t)
        last = t
      }
    }
    return out
  }),
})

interface Exec {
  value: PyVal
  error: { code: string; line: number; params?: Record<string, unknown> } | null
}

function exec(src: string, call: string): Exec {
  let value: PyVal = null
  const bench = module('bench', { result: native('result', (a) => ((value = a[0] ?? null), null)) })
  const rt = new PyRuntime(`${src}\nimport bench\n${call}\n`, { modules: { signals, bench } })
  for (let k = 0; k < 20000 && !rt.finished; k++) rt.tick(k * 10)
  const e = rt.error
  return { value, error: e ? { code: e.code, line: e.line, params: e.params as Record<string, unknown> | undefined } : null }
}

/** `def test_…` functions of a source, with their bodies. */
export function testFunctions(src: string): { name: string; text: string }[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const out: { name: string; text: string }[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = /^def (test_\w+)\s*\(\s*\)\s*:/.exec(lines[i])
    if (!m) continue
    const body = [lines[i]]
    let j = i + 1
    while (j < lines.length && (lines[j].trim() === '' || /^\s/.test(lines[j]))) body.push(lines[j++])
    out.push({ name: m[1], text: body.join('\n') })
  }
  return out
}

/** Lines that differ (a plain LCS line diff: removed + added). */
export function changedLines(a: string, b: string): number {
  const x = a.replace(/\r\n?/g, '\n').trimEnd().split('\n')
  const y = b.replace(/\r\n?/g, '\n').trimEnd().split('\n')
  const dp: number[][] = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const common = dp[0][0]
  return Math.max(x.length, y.length) - common
}

// ── The scene ─────────────────────────────────────────────────────────────

export interface DebugParams {
  mode?: 'program' | 'repro' | 'expect' | 'hyp' | 'patch' | 'versions'
  /** Visible cases. */
  cases?: [number[], number][]
  /** The code before the fix (for "the test fails before"). */
  before?: string
  /** The starting code (for counting changed lines). */
  base?: string
  /** repro: named inputs. */
  inputs?: Record<string, number[]>
  /** repro: the version under test. */
  version?: Version
  /** repro (minimal example): the long log to pick events from. */
  pool?: number[]
  window?: number
  /** Whether to run the hidden suite. */
  hidden?: boolean
}

interface CaseRes {
  times: number[]
  window: number
  got: number | null
  want: number
}

class DebugRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly p: DebugParams
  private readonly m: Record<string, number | string | boolean> = {}
  private readonly truthV: Record<string, number> = {}
  private readonly cases: CaseRes[] = []
  private tests: { name: string; ok: boolean; before: boolean | null }[] = []
  private err: Exec['error'] = null
  private readonly duration = 1.6

  constructor(params: Params, cfg: Config) {
    this.p = params as DebugParams
    const mode = this.p.mode ?? 'program'
    const w = this.p.window ?? 25
    let code: string
    let visible: [number[], number][] = this.p.cases ?? [[[0, 5, 130], 25]]
    if (mode === 'repro' || mode === 'expect') {
      if (this.p.pool) {
        const chosen = this.p.pool.filter((_, i) => flag(cfg[`e${i}`]))
        visible = [[chosen, w]]
        this.m.events = chosen.length
      } else {
        const key = text(cfg.input, Object.keys(this.p.inputs ?? {})[0] ?? '')
        visible = [[this.p.inputs?.[key] ?? [], w]]
        this.m.events = visible[0][0].length
      }
      code = counterCode({ v: this.p.version ?? 'all' })
    } else if (mode === 'hyp') {
      code = counterCode({ v: text(cfg.hypothesis) === 'window' ? 'big' : text(cfg.hypothesis) === 'init' ? 'ok' : 'init0' })
    } else if (mode === 'versions') {
      code = counterCode({ v: (text(cfg.version, 'raw') as Version) })
    } else if (mode === 'patch') {
      code = counterCode({ v: flag(cfg.h1) ? (flag(cfg.h3) ? 'strict' : 'ok') : 'init0', rename: flag(cfg.h2) })
      this.m.changedLines = changedLines(counterCode({ v: 'init0' }), code)
      this.m.hunks = [cfg.h1, cfg.h2, cfg.h3].filter((x) => flag(x)).length
    } else code = text(cfg.program)

    // visible cases
    for (const [times, win] of visible) {
      const r = exec(code, `bench.result(count(${fmtList(times)}, ${win}))`)
      if (r.error && !this.err) this.err = r.error
      this.cases.push({ times, window: win, got: r.error || typeof r.value !== 'number' ? null : r.value, want: reference(times, win) })
    }
    const c0 = this.cases[0]
    Object.assign(this.m, {
      count: c0?.got ?? -1,
      expected: c0?.want ?? 0,
      diverges: !!c0 && c0.got !== c0.want,
      visibleOk: this.cases.every((c) => c.got === c.want),
      crashed: !!this.err,
    })
    this.truthV.expected = c0?.want ?? 0
    if (this.p.inputs) for (const [k, ts] of Object.entries(this.p.inputs)) this.truthV[`e_${k}`] = reference(ts, w)

    // hidden suite
    if (this.p.hidden !== false) {
      let pass = 0
      let firstFail = -1
      HIDDEN.forEach(([times, win], i) => {
        const r = exec(code, `bench.result(count(${fmtList(times)}, ${win}))`)
        if (!r.error && r.value === reference(times, win)) pass++
        else if (firstFail < 0) firstFail = i + 1
      })
      Object.assign(this.m, { hiddenPass: pass, hiddenOk: pass === HIDDEN.length, firstFail: firstFail < 0 ? 0 : firstFail })
      this.truthV.hiddenTotal = HIDDEN.length
    }

    // the learner's tests, now and before the fix
    if (mode === 'program') {
      const fns = testFunctions(code)
      const beforeSrc = this.p.before ?? this.p.base ?? ''
      this.tests = fns.map((f) => {
        const now = exec(code, `${f.name}()`)
        const before = beforeSrc ? exec(`${beforeSrc}\n${f.text}\n`, `${f.name}()`) : null
        return { name: f.name, ok: !now.error, before: before ? !before.error : null }
      })
      Object.assign(this.m, {
        tests: this.tests.length,
        testsPass: this.tests.filter((x) => x.ok).length,
        testsOk: this.tests.length > 0 && this.tests.every((x) => x.ok),
        failBefore: this.tests.filter((x) => x.before === false).length,
        testFailsBefore: this.tests.some((x) => x.before === false),
      })
      if (this.p.base !== undefined) this.m.changedLines = changedLines(this.p.base, code)
    }
    this.rec.add('progress', '', 1)
  }

  step(): void {
    this.t = round(this.t + 0.01, 3)
    this.rec.sample('progress', this.t, Math.min(1, this.t / this.duration))
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const f = Math.min(1, this.t / (this.duration * 0.6))
    let y = 30
    const shown = this.cases.slice(0, 3)
    for (const c of shown) {
      const span = Math.max(150, ...c.times.map((x) => x + 20))
      const px = (t: number) => 60 + (t / span) * 540
      items.push(sk.line(60, y + 20, 600, y + 20, { c: 'muted' }))
      // reference windows after counted events
      let last: number | null = null
      for (const t of c.times) {
        if (last === null || t - last >= c.window) {
          last = t
          items.push(sk.rect(px(t), y + 6, Math.max(2, (c.window / span) * 540), 28, { fill: 'c', o: 0.35, r: 2 }))
        }
      }
      c.times.forEach((t, i) => {
        if (i / Math.max(1, c.times.length) <= f) items.push(sk.line(px(t), y + 4, px(t), y + 36, { c: 'ink', w: 2 }), sk.text(px(t), y + 50, `${t}`, { anchor: 'middle', size: 10, mono: true }))
      })
      items.push(sk.text(20, y + 24, `${c.window}`, { size: 10, mono: true, c: 'muted' }))
      if (f >= 1) items.push(sk.text(620, y + 24, { t: '@got', post: ` ${c.got ?? '—'} / ${c.want}` }, { anchor: 'end', size: 12, bold: true, c: c.got === c.want ? 'ok' : 'bad' }))
      y += 66
    }
    if (f >= 1 && this.tests.length) {
      items.push(sk.text(20, y + 6, '@testsHead', { size: 12, bold: true }))
      this.tests.slice(0, 5).forEach((tt, i) => {
        const yy = y + 26 + i * 20
        items.push(
          sk.text(30, yy, tt.name, { size: 11, mono: true }),
          sk.text(330, yy, { t: '@before', post: tt.before === null ? ' —' : tt.before ? ' ✓' : ' ✗' }, { size: 11, c: tt.before === false ? 'ok' : 'muted' }),
          sk.text(470, yy, { t: '@now', post: tt.ok ? ' ✓' : ' ✗' }, { size: 11, bold: true, c: tt.ok ? 'ok' : 'bad' }),
        )
      })
      y += 30 + Math.min(5, this.tests.length) * 20
    }
    if (f >= 1 && this.m.hiddenPass !== undefined) items.push(sk.text(20, y + 14, { t: '@hidden', post: ` ${this.m.hiddenPass} / ${HIDDEN.length}` }, { size: 12, bold: true, c: this.m.hiddenOk ? 'ok' : 'bad' }))
    if (this.err) items.push(sk.text(20, y + 36, { t: '@crash', post: ` ${this.err.code} · ${this.err.line}` }, { size: 12, bold: true, c: 'bad' }))
    return { t: this.t, line: 0, sk: { w: 640, h: Math.max(200, y + 50), items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    const err = (this.p.mode ?? 'program') === 'program' && this.err ? { code: this.err.code, line: this.err.line, params: this.err.params ?? {} } : null
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.m, truth: this.truthV, log: [], error: err as never }
  }
}


export const debugScene: SceneDef = { kind: 'debug', sketch: true, create: (ctx: SceneContext) => new DebugRunner(ctx.params, ctx.config) }
