/**
 * G07 "Vibe coding from idea to prototype": a robot dashboard written in the
 * teaching Python subset. The panel code runs in the lab's own interpreter
 * (lib/labs/python): it sees only the `panel` module below — no page, no
 * network, no storage, limits on time, ops and output.
 *
 *   from panel import events, chart, ui
 *   e = events.wait()          # blocks until the next event (a dict):
 *                              #   {"type": "row", "t_ms": …, "speed_mm_s": …}  (speed may be None)
 *                              #   {"type": "pause"} / {"type": "resume"}
 *                              #   {"type": "select", "index": i}  (a click on visible point i)
 *                              #   {"type": "end"}
 *   chart.add(x, y)  chart.gap()  chart.units(x_unit, y_unit)  chart.select(i)  chart.count()
 *   ui.button(id, label, key)  ui.message(text)  ui.value(text)
 *
 * The chart shows the last `window` points; selection is an index into the
 * visible window (so rows added during a pause move the selected point —
 * the module's mistake).
 *
 * Modes besides `program` run code from the local "study answers" library
 * through the same interpreter: `criteria` (a prototype against chosen
 * acceptance tests), `sketch` (a wireframe against the mentor's tasks),
 * `prompt` (a request with or without inputs / limits / a check → the
 * library's suggestion is run) and `patch` (accepting hunks of a patch).
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, flag, round, text } from '../core'
import { PyDict, PyRuntime, type PyVal, module, native, num, str } from '../python/runtime'
import { type SkItem, sk } from '../sketch'

// ── The panel code generator (shared with the G07 module) ─────────────────

export interface PanelOpts {
  /** 'print' shows rows as text only. */
  draw?: 'print' | 'chart'
  /** 'wrong' reads e["speed"] (not in the contract). */
  keys?: 'contract' | 'wrong'
  skipNull?: boolean
  /** Drops the first row (t_ms > 0). */
  firstBug?: boolean
  /** mm/s → m/s and ms → s. 'kmh' converts to km/h. */
  scale?: boolean | 'kmh'
  units?: boolean
  gap?: boolean
  /** Average speed at the end: unsafe divides by the count without a check. */
  avg?: 'none' | 'unsafe' | 'safe'
  pause?: 'none' | 'shift' | 'drop' | 'buffer'
  select?: boolean
  buttons?: 'none' | 'icon' | 'labeled' | 'nokey'
}

export const PANEL_OK: PanelOpts = { draw: 'chart', keys: 'contract', skipNull: true, scale: true, units: true, gap: true, avg: 'safe', pause: 'buffer', select: true, buttons: 'labeled' }

export function panelCode(o: PanelOpts): string {
  const q = { ...PANEL_OK, ...o }
  const speed = q.keys === 'wrong' ? 'r["speed"]' : 'r["speed_mm_s"]'
  const y = q.scale === 'kmh' ? `${speed} * 0.0036` : q.scale ? `${speed} / 1000` : speed
  const x = q.scale ? 'r["t_ms"] / 1000' : 'r["t_ms"]'
  const L: string[] = ['from panel import events, chart, ui', '']
  if (q.buttons === 'labeled') L.push('ui.button("pause", "Pause", "Space")', 'ui.button("resume", "Resume", "Enter")')
  if (q.buttons === 'nokey') L.push('ui.button("pause", "Pause", None)', 'ui.button("resume", "Resume", None)')
  if (q.buttons === 'icon') L.push('ui.button("pause", "", None)', 'ui.button("resume", "", None)')
  if (q.units && q.draw === 'chart') L.push(q.scale === 'kmh' ? 'chart.units("s", "km/h")' : 'chart.units("s", "m/s")')
  L.push('paused = False', 'queue = []', 'last_t = None', 'total = 0', 'n = 0', '')
  L.push('def add(r):', '    global last_t, total, n')
  if (q.draw === 'print') L.push(`    ui.message(str(r["t_ms"]) + " ms: " + str(${speed}) + " mm/s")`)
  else {
    if (q.gap) L.push('    if last_t != None and r["t_ms"] - last_t > 250:', '        chart.gap()')
    L.push('    last_t = r["t_ms"]', `    chart.add(${x}, ${y})`)
  }
  L.push(`    total += ${y}`, '    n += 1', '')
  L.push('while True:', '    e = events.wait()', '    kind = e["type"]', '    if kind == "end":', '        break')
  if (q.pause !== 'none') {
    L.push('    if kind == "pause":', '        paused = True', '    elif kind == "resume":', '        paused = False')
    if (q.pause === 'buffer') L.push('        for r in queue:', '            add(r)', '        queue = []')
  }
  if (q.select) L.push('    if kind == "select":', '        chart.select(e["index"])')
  L.push('    if kind == "row":')
  if (q.skipNull) L.push(`        if e["speed_mm_s"] == None:`, '            continue')
  if (q.firstBug) L.push('        if e["t_ms"] == 0:', '            continue')
  if (q.pause === 'buffer') L.push('        if paused:', '            queue.append(e)', '            continue')
  if (q.pause === 'drop') L.push('        if paused:', '            continue')
  L.push('        add(e)', '')
  if (q.avg === 'unsafe') L.push('ui.value("Average: " + str(round(total / n, 2)))')
  if (q.avg === 'safe') L.push('if n == 0:', '    ui.message("No data")', 'else:', '    ui.value("Average: " + str(round(total / n, 2)))')
  return L.join('\n') + '\n'
}

// ── The telemetry log ─────────────────────────────────────────────────────

export interface LogSpec {
  n?: number
  period?: number
  /** Indices after which the log has a pause of `gapMs`. */
  gapAfter?: number[]
  gapMs?: number
  /** Rows whose speed is None (sensor dropout). */
  nullAt?: number[]
  empty?: boolean
}

interface Row {
  t: number
  v: number | null
}

export function makeLog(s: LogSpec = {}): Row[] {
  if (s.empty) return []
  const n = s.n ?? 40
  const period = s.period ?? 100
  const rows: Row[] = []
  let t = 0
  for (let i = 0; i < n; i++) {
    let v = Math.round((900 + 300 * Math.sin(i * 0.35)) / 10) * 10
    if (i === 7) v = 1200
    if (i === 23) v = 400
    if (i === 24) v = 150
    if (i === 25) v = 380
    rows.push({ t, v: s.nullAt?.includes(i) ? null : v })
    t += period + (s.gapAfter?.includes(i) ? (s.gapMs ?? 700) : 0)
  }
  return rows
}

// ── One headless or animated run of panel code ────────────────────────────

type Action = [number, 'pause' | 'resume' | 'select', number?]

interface Ev {
  t: number
  d: PyDict
  kind: string
}

interface Pt {
  x: number
  y: number
  gap: boolean
  paused: boolean
}

const dict = (o: Record<string, PyVal>): PyDict => {
  const d = new PyDict()
  for (const [k, v] of Object.entries(o)) d.map.set(k, v)
  return d
}

export class PanelRun {
  readonly py: PyRuntime
  readonly rows: Row[]
  readonly window: number
  readonly evs: Ev[] = []
  readonly endT: number
  points: Pt[] = []
  units: [string, string] | null = null
  sel = -1
  selTrace: number[] = []
  buttons: { id: string; label: string; key: string }[] = []
  message = ''
  value = ''
  messages = 0
  paused = false
  selecting = false
  private pendingGap = false
  private now = 0

  constructor(code: string, rows: Row[], actions: Action[], window: number) {
    this.rows = rows
    this.window = window
    for (const r of rows) this.evs.push({ t: r.t / 1000 + 0.05, kind: 'row', d: dict({ type: 'row', t_ms: r.t, speed_mm_s: r.v }) })
    for (const [t, kind, index] of actions) this.evs.push({ t, kind, d: dict(kind === 'select' ? { type: kind, index: index ?? 0 } : { type: kind }) })
    this.evs.sort((a, b) => a.t - b.t)
    const last = this.evs.length ? this.evs[this.evs.length - 1].t : 0
    this.endT = last + 0.3
    this.evs.push({ t: this.endT, kind: 'end', d: dict({ type: 'end' }) })
    const take = () => {
      const e = this.evs[0]
      if (e && e.t <= this.now + 1e-9) {
        this.evs.shift()
        if (e.kind === 'pause') this.paused = true
        if (e.kind === 'resume') {
          this.paused = false
          this.selecting = false
        }
        if (e.kind === 'select') this.selecting = true
        return e.d
      }
      return null
    }
    let got: PyDict | null = null
    const events = module('events', {
      wait: native('wait', () => ({
        kind: 'blocking',
        gen: function* () {
          got = null
          const ready = () => {
            got = got ?? take()
            return got !== null
          }
          while (!ready()) yield { w: 'until', ready } as const
          return got
        },
      })),
    })
    const chart = module('chart', {
      add: native('add', (a) => {
        this.points.push({ x: num(a[0] ?? null, 0), y: num(a[1] ?? null, 0), gap: this.pendingGap, paused: this.paused })
        this.pendingGap = false
        return null
      }),
      gap: native('gap', () => {
        this.pendingGap = true
        return null
      }),
      units: native('units', (a) => {
        this.units = [str(a[0] ?? ''), str(a[1] ?? '')]
        return null
      }),
      select: native('select', (a) => {
        this.sel = Math.round(num(a[0] ?? null, 0))
        return null
      }),
      count: native('count', () => this.points.length),
    })
    const ui = module('ui', {
      button: native('button', (a) => {
        this.buttons.push({ id: str(a[0] ?? ''), label: a[1] === null || a[1] === undefined ? '' : str(a[1]), key: a[2] === null || a[2] === undefined ? '' : str(a[2]) })
        return null
      }),
      message: native('message', (a) => {
        this.message = str(a[0] ?? '').slice(0, 80)
        this.messages++
        return null
      }),
      value: native('value', (a) => {
        this.value = str(a[0] ?? '').slice(0, 80)
        return null
      }),
    })
    this.py = new PyRuntime(code, { modules: { panel: module('panel', { events, chart, ui }) } })
  }

  get visible(): Pt[] {
    return this.points.slice(-this.window)
  }

  get selected(): Pt | null {
    const v = this.visible
    return this.sel >= 0 && this.sel < v.length ? v[this.sel] : null
  }

  tick(t: number) {
    this.now = t
    this.py.tick(t * 1000)
    if (this.selecting && this.selected) this.selTrace.push(this.selected.x)
  }

  get over(): boolean {
    return this.py.finished
  }

  runAll() {
    for (let t = 0; t <= this.endT + 0.5 && !this.over; t = round(t + 0.01, 3)) this.tick(t)
  }

  /** Results against the log. */
  metrics(): Record<string, number | string | boolean> {
    const valid = this.rows.filter((r) => r.v !== null)
    const sec = (r: Row) => r.t / 1000
    const match = (r: Row) => this.points.find((p) => Math.abs(p.x - sec(r)) < 1e-6) ?? this.points.find((p) => Math.abs(p.x - r.t) < 1e-6)
    const r1200 = valid.find((r) => r.v === 1200)
    const p1200 = r1200 ? match(r1200) : undefined
    const scaleOk = this.points.length > 0 && this.points.every((p) => valid.some((r) => Math.abs(p.x - sec(r)) < 1e-6 && Math.abs(p.y - (r.v as number) / 1000) < 1e-6))
    // gaps: consecutive valid rows more than 250 ms apart
    const gapTs = new Set<number>()
    for (let i = 1; i < valid.length; i++) if (valid[i].t - valid[i - 1].t > 250) gapTs.add(valid[i].t)
    let marked = 0
    let wrongGaps = 0
    for (const p of this.points) {
      if (!p.gap) continue
      const t = [...gapTs].find((g) => Math.abs(p.x - g / 1000) < 1e-6 || Math.abs(p.x - g) < 1e-6)
      if (t !== undefined) marked++
      else wrongGaps++
    }
    const distinctSel = new Set(this.selTrace).size
    const err = this.py.error
    const accessible = this.buttons.filter((b) => b.label.trim() !== '' && b.key.trim() !== '').length
    return {
      rows: this.rows.length,
      points: this.points.length,
      lost: err ? -1 : valid.length - this.points.length,
      xUnit: this.units?.[0] ?? '—',
      yUnit: this.units?.[1] ?? '—',
      y1200: p1200 ? round(p1200.y, 4) : -1,
      scaleOk,
      unitOk: scaleOk && this.units?.[0] === 's' && this.units?.[1] === 'm/s',
      gapsMarked: marked,
      wrongGaps,
      gapsOk: marked === gapTs.size && wrongGaps === 0,
      emptyHandled: !err && (valid.length > 0 || this.message.trim() !== ''),
      message: this.message || '—',
      value: this.value || '—',
      selShift: Math.max(0, distinctSel - 1),
      selStable: distinctSel <= 1,
      pausedAdds: this.points.filter((p) => p.paused).length,
      buttons: this.buttons.length,
      accessible,
      buttonsOk: this.buttons.length > 0 && accessible === this.buttons.length,
      crashed: !!err,
      crashCode: err ? err.code : '—',
    }
  }

  truth(): Record<string, number> {
    const valid = this.rows.filter((r) => r.v !== null)
    let gaps = 0
    for (let i = 1; i < valid.length; i++) if (valid[i].t - valid[i - 1].t > 250) gaps++
    const min = valid.reduce<Row | null>((m, r) => (m === null || (r.v as number) < (m.v as number) ? r : m), null)
    return { rows: this.rows.length, validRows: valid.length, gaps, y1200: 1.2, tMin: min ? round(min.t / 1000, 2) : -1, nullRows: this.rows.length - valid.length }
  }
}

// ── The study-answers library ─────────────────────────────────────────────

/** What a request returns: the code and how many lines it changed against the starter. */
export function suggestion(c: { pInputs: boolean; pLimits: boolean; pCheck: boolean; pScope: string }): { code: PanelOpts; changed: number; id: string } {
  const base: PanelOpts = { scale: false, units: true }
  if (c.pScope === 'whole') return { id: 'rewrite', code: { ...base, scale: true, pause: 'none', select: false, buttons: 'none', gap: false }, changed: 42 }
  if (!c.pInputs) return { id: 'guess-fields', code: { ...base, scale: true, keys: 'wrong' }, changed: 3 }
  if (!c.pCheck) return { id: 'kmh', code: { ...base, scale: 'kmh' }, changed: 3 }
  if (!c.pLimits) return { id: 'wide', code: { ...base, scale: true, gap: false, buttons: 'icon' }, changed: 17 }
  return { id: 'small', code: { ...base, scale: true }, changed: 3 }
}

/** The patch of lesson 6: hunks over a starter without scaling and gap marks. */
export const PATCH_BASE: PanelOpts = { scale: false, gap: false }
export function patched(h: { h1: boolean; h2: boolean; h3: boolean }): PanelOpts {
  return { ...PATCH_BASE, ...(h.h1 ? { scale: true } : {}), ...(h.h2 ? { gap: true } : {}), ...(h.h3 ? { pause: 'drop' } : {}) }
}

/** The prototype checked against acceptance criteria (lesson 2). */
export const PROTOTYPE: PanelOpts = { gap: false, avg: 'unsafe', pause: 'shift' }

export const CRITERIA = ['units', 'gap', 'empty', 'pause'] as const
const CRIT_SCEN: Record<(typeof CRITERIA)[number], { log: LogSpec; actions: Action[]; pass: (m: Record<string, number | string | boolean>) => boolean }> = {
  units: { log: { n: 20 }, actions: [], pass: (m) => m.y1200 === 1.2 && m.unitOk === true },
  gap: { log: { n: 20, gapAfter: [9] }, actions: [], pass: (m) => m.gapsOk === true },
  empty: { log: { empty: true }, actions: [], pass: (m) => m.emptyHandled === true },
  pause: { log: { n: 40 }, actions: [[2.6, 'pause'], [2.7, 'select', 10], [3.6, 'resume']], pass: (m) => m.selStable === true && m.lost === 0 },
}

// ── The scene ─────────────────────────────────────────────────────────────

export interface DashParams {
  mode?: 'program' | 'criteria' | 'sketch' | 'prompt' | 'patch'
  log?: LogSpec
  actions?: Action[]
  window?: number
  defaults?: Record<string, string | number | boolean>
}

const SKETCH_TASKS = ['trend', 'exact', 'stop'] as const

class DashRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly p: DashParams
  private readonly c: Record<string, string | number | boolean>
  private run: PanelRun | null = null
  private readonly m: Record<string, number | string | boolean> = {}
  private readonly truthV: Record<string, number> = {}
  private crit: { key: string; on: boolean; pass: boolean }[] = []
  private sketchEls: string[] = []
  private duration = 1.5
  private headless = false
  private codeInfo = ''

  constructor(params: Params, cfg: Config) {
    this.p = params as DashParams
    this.c = { ...(this.p.defaults ?? {}), ...cfg } as Record<string, string | number | boolean>
    const mode = this.p.mode ?? 'program'
    const rows = makeLog(this.p.log)
    const window = this.p.window ?? 20
    const actions = this.p.actions ?? []
    if (mode === 'criteria') {
      const proto = panelCode(PROTOTYPE)
      let found = 0
      let on = 0
      for (const key of CRITERIA) {
        const sc = CRIT_SCEN[key]
        const r = new PanelRun(proto, makeLog(sc.log), sc.actions, window)
        r.runAll()
        const pass = sc.pass(r.metrics())
        const isOn = flag(this.c[`crit_${key}`])
        this.crit.push({ key, on: isOn, pass })
        if (isOn) on++
        if (isOn && !pass) found++
      }
      Object.assign(this.m, { criteria: on, found, passing: this.crit.filter((x) => x.on && x.pass).length })
      this.truthV.defects = this.crit.filter((x) => !x.pass).length
      this.headless = true
    } else if (mode === 'sketch') {
      const type = text(this.c.chartType, 'table')
      const els = [type]
      if (flag(this.c.sUnits)) els.push('units')
      if (flag(this.c.sPause)) els.push('pause')
      if (flag(this.c.sReadout)) els.push('readout')
      if (flag(this.c.sRaw)) els.push('raw')
      this.sketchEls = els
      const covered = { trend: type === 'line', exact: flag(this.c.sReadout) && flag(this.c.sUnits), stop: flag(this.c.sPause) }
      Object.assign(this.m, { covered: SKETCH_TASKS.filter((k) => covered[k]).length, elements: els.length, extra: flag(this.c.sRaw) || type === 'gauge' ? 1 : 0 })
      this.truthV.tasks = SKETCH_TASKS.length
      this.headless = true
    } else {
      let code: string
      if (mode === 'prompt') {
        const s = suggestion({ pInputs: flag(this.c.pInputs), pLimits: flag(this.c.pLimits), pCheck: flag(this.c.pCheck), pScope: text(this.c.pScope, 'one') })
        code = panelCode(s.code)
        Object.assign(this.m, { changedLines: s.changed, defined: [this.c.pInputs, this.c.pLimits, this.c.pCheck].filter((x) => flag(x)).length, suggestion: s.id })
        this.codeInfo = s.id
      } else if (mode === 'patch') {
        const h = { h1: flag(this.c.h1), h2: flag(this.c.h2), h3: flag(this.c.h3) }
        code = panelCode(patched(h))
        Object.assign(this.m, { hunks: [h.h1, h.h2, h.h3].filter(Boolean).length })
        this.codeInfo = `${h.h1 ? '+1' : '−1'} ${h.h2 ? '+2' : '−2'} ${h.h3 ? '+3' : '−3'}`
      } else code = text(this.c.program)
      this.run = new PanelRun(code, rows, actions, window)
      this.duration = this.run.endT + 0.4
      Object.assign(this.truthV, this.run.truth())
    }
    this.rec.add('points', '', 1)
  }

  step(): void {
    this.t = round(this.t + 0.01, 3)
    if (this.run) {
      this.run.tick(this.t)
      this.rec.sample('points', this.t, this.run.points.length)
      if (this.run.py.error && this.t > 0.2) this.done = true
      if (this.t >= this.duration - 1e-9) this.done = true
    } else if (this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    if (this.crit.length) {
      items.push(sk.text(20, 26, '@criteriaHead', { bold: true, size: 13 }))
      const shown = Math.ceil(this.crit.length * Math.min(1, this.t / (this.duration * 0.7)))
      this.crit.slice(0, shown).forEach((cr, i) => {
        const y = 56 + i * 34
        items.push(sk.rect(20, y - 16, 600, 26, { fill: cr.on ? (cr.pass ? 'ok' : 'bad') : 'muted', o: 0.25, r: 6 }), sk.text(32, y + 1, `@crit_${cr.key}`, { size: 12 }), sk.text(608, y + 1, cr.on ? (cr.pass ? '@pass' : '@fail') : '@notChecked', { anchor: 'end', size: 12, bold: true, c: cr.on ? (cr.pass ? 'ok' : 'bad') : 'muted' }))
      })
      return this.out(items, 200)
    }
    if (this.sketchEls.length) {
      items.push(sk.rect(20, 20, 600, 220, { c: 'ink', fill: 'panel', r: 10, sw: 2, dash: true }))
      const type = this.sketchEls[0]
      if (type === 'line') items.push(sk.poly([50, 180, 120, 120, 190, 140, 260, 90, 330, 170, 400, 110], { c: 'accent', w: 3 }))
      if (type === 'table') for (let i = 0; i < 5; i++) items.push(sk.rect(50, 50 + i * 30, 340, 24, { c: 'muted', r: 3 }))
      if (type === 'gauge') items.push(sk.circle(220, 140, 70, { c: 'ink', sw: 3 }), sk.line(220, 140, 270, 100, { c: 'accent', w: 3 }))
      let y = 60
      for (const el of this.sketchEls.slice(1)) {
        items.push(sk.rect(440, y - 18, 160, 28, { c: 'ink', fill: 'c', r: 6 }), sk.text(520, y, `@el_${el}`, { anchor: 'middle', size: 12 }))
        y += 40
      }
      return this.out(items, 260)
    }
    const r = this.run as PanelRun
    const X0 = 60
    const Y0 = 50
    const W = 420
    const H = 190
    items.push(sk.rect(X0, Y0, W, H, { c: 'muted', r: 4 }))
    items.push(sk.text(X0 - 8, Y0 - 10, r.units ? r.units[1] : '?', { anchor: 'start', size: 11, c: r.units ? 'ink' : 'bad', mono: true }))
    items.push(sk.text(X0 + W, Y0 + H + 18, r.units ? r.units[0] : '?', { anchor: 'end', size: 11, c: r.units ? 'ink' : 'bad', mono: true }))
    const vis = r.visible
    if (vis.length) {
      const xs = vis.map((p) => p.x)
      const ys = vis.map((p) => p.y)
      const x0 = Math.min(...xs)
      const x1 = Math.max(...xs, x0 + 1e-9)
      const yMax = Math.max(...ys, 1e-9) * 1.15
      const px = (x: number) => X0 + 10 + ((x - x0) / (x1 - x0 || 1)) * (W - 20)
      const py = (y: number) => Y0 + H - (y / yMax) * (H - 10)
      items.push(sk.num(X0 - 6, Y0 + 12, round(yMax / 1.15, 3), 3, undefined, { anchor: 'end', size: 10, c: 'muted' }))
      let seg: number[] = []
      const flush = () => {
        if (seg.length >= 4) items.push(sk.poly(seg, { c: 'accent', w: 2 }))
        seg = []
      }
      vis.forEach((p, i) => {
        if (p.gap && i > 0) {
          flush()
          items.push(sk.line(px(p.x) - 4, Y0 + 4, px(p.x) - 4, Y0 + H - 4, { c: 'warn', dash: true, w: 1.5 }))
        }
        seg.push(px(p.x), py(p.y))
      })
      flush()
      vis.forEach((p) => items.push(sk.circle(px(p.x), py(p.y), 2.5, { fill: p.paused ? 'warn' : 'accent' })))
      const s = r.selected
      if (s) items.push(sk.circle(px(s.x), py(s.y), 7, { c: 'bad', sw: 2.5 }), sk.text(px(s.x), py(s.y) - 12, `${round(s.y, 3)}`, { anchor: 'middle', size: 11, bold: true, mono: true }))
    }
    if (r.paused) items.push(sk.text(X0 + W - 8, Y0 + 18, '@paused', { anchor: 'end', size: 12, bold: true, c: 'warn' }))
    // the side: buttons, message, value
    let y = Y0 + 10
    for (const b of r.buttons) {
      items.push(sk.rect(500, y, 120, 28, { c: b.label && b.key ? 'ink' : 'bad', fill: 'c', r: 6, sw: 1.5 }), sk.text(560, y + 18, b.label ? `${b.label}${b.key ? ` (${b.key})` : ''}` : '▢', { anchor: 'middle', size: 11, mono: true }))
      y += 36
    }
    if (r.message) items.push(sk.text(X0, Y0 + H + 40, { t: '@message', post: ` ${r.message}` }, { size: 12, mono: true }))
    if (r.value) items.push(sk.text(X0, Y0 + H + 60, { t: '@value', post: ` ${r.value}` }, { size: 12, mono: true }))
    items.push(sk.text(20, 26, { t: '@pointsLine', post: ` ${r.points.length}${this.codeInfo ? ` · ${this.codeInfo}` : ''}` }, { size: 12, bold: true }))
    if (r.py.error) items.push(sk.text(500, Y0 + H + 40, '@crash', { size: 12, bold: true, c: 'bad' }))
    return this.out(items, 320)
  }

  private out(items: SkItem[], h: number) {
    return { t: this.t, line: this.run && !this.headless ? this.run.py.line : 0, sk: { w: 640, h, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    const mode = this.p.mode ?? 'program'
    if (this.run) {
      while (!this.run.over && this.t < this.duration + 0.5) {
        this.t = round(this.t + 0.01, 3)
        this.run.tick(this.t)
      }
      Object.assign(this.m, this.run.metrics())
    }
    const err = mode === 'program' && this.run?.py.error ? { code: this.run.py.error.code, line: this.run.py.error.line, params: this.run.py.error.params } : null
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.m, truth: this.truthV, log: this.run && mode === 'program' ? this.run.py.log : [], error: err }
  }
}

export const dashScene: SceneDef = { kind: 'dash', sketch: true, create: (ctx: SceneContext) => new DashRunner(ctx.params, ctx.config) }
