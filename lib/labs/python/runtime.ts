/**
 * Runs the teaching Python subset inside a lab scene, one simulation tick
 * at a time. The learner's code never touches the page: it only sees the
 * modules the scene passes in (hub, motor, runloop …) and a few builtins.
 *
 * Time: every tick (10 ms of lab time) each task may execute up to
 * OPS_PER_TICK statements; then it waits for the next tick. A loop without
 * `await` therefore still lets physical time pass, but (as in MicroPython
 * asyncio) it starves the other tasks: that is exactly what the S9 lessons
 * show. `await runloop.sleep_ms(n)` frees the CPU for n ms.
 *
 * Limits: statements per run, call depth, list and text length, log lines.
 * Errors carry a code and a line; texts live in lib/i18n/labs.ts.
 */

import { type Expr, type Stmt, parse } from './parser'
import { PySyntaxError } from './lexer'

export const OPS_PER_TICK = 400
export const MAX_OPS = 3_000_000
export const MAX_DEPTH = 40
export const MAX_LIST = 5000
export const MAX_STR = 2000
export const MAX_LOG = 300

export class PyTuple {
  constructor(readonly items: PyVal[]) {}
}
export class PyDict {
  readonly map = new Map<string | number | boolean | null, PyVal>()
}
export interface PyFunc {
  kind: 'func'
  name: string
  params: { name: string; def?: PyVal }[]
  body: Stmt[]
  async: boolean
}
export interface Native {
  kind: 'native'
  name: string
  fn: (args: PyVal[], kw: Record<string, PyVal>, rt: PyRuntime) => PyVal | Blocking
}
export interface PyModule {
  kind: 'module'
  name: string
  attrs: Record<string, PyVal>
}
export interface Coro {
  kind: 'coro'
  fn: PyFunc
  args: PyVal[]
  kw: Record<string, PyVal>
  used: boolean
}
/** Something to wait for: `await` runs its generator. Created by async natives (motor.run_for_degrees, sleep_ms). */
export interface Awaitable {
  kind: 'awaitable'
  name: string
  gen: () => Generator<Wait, PyVal, void>
}
/** A native that blocks the calling task right away (runloop.run). */
export interface Blocking {
  kind: 'blocking'
  gen: () => Generator<Wait, PyVal, void>
}
export interface Bound {
  kind: 'bound'
  fn: Native
  self: PyVal
}

export type PyVal = number | string | boolean | null | PyVal[] | PyTuple | PyDict | PyFunc | Native | PyModule | Coro | Awaitable | Bound

export type Wait = { w: 'tick' } | { w: 'sleep'; until: number } | { w: 'until'; ready: () => boolean }

export class PyError extends Error {
  constructor(
    readonly code: string,
    public line: number,
    readonly params: Record<string, string | number> = {},
  ) {
    super(`${code} (line ${line}) ${JSON.stringify(params)}`)
  }
}

export interface LogLine {
  t: number
  text: string
  line: number
}

export const native = (name: string, fn: Native['fn']): Native => ({ kind: 'native', name, fn })
export const module = (name: string, attrs: Record<string, PyVal>): PyModule => ({ kind: 'module', name, attrs })
export const awaitable = (name: string, gen: Awaitable['gen']): Awaitable => ({ kind: 'awaitable', name, gen })

export function* sleepMs(rt: PyRuntime, ms: number): Generator<Wait, PyVal, void> {
  const until = rt.now + Math.max(0, ms)
  if (ms <= 0) yield { w: 'tick' }
  else yield { w: 'sleep', until }
  return null
}

type Scope = Map<string, PyVal>
interface Frame {
  locals: Scope | null
  globalsDeclared: Set<string>
  async: boolean
}

class Signal {
  constructor(
    readonly kind: 'break' | 'continue' | 'return',
    readonly value: PyVal = null,
  ) {}
}

interface Task {
  id: number
  gen: Generator<Wait, PyVal, void>
  wait: Wait | null
  done: boolean
  line: number
  name: string
}

export interface RunOptions {
  /** Modules this lab offers to `import`. */
  modules: Record<string, PyModule>
}

/** One program run: compile once, then call `tick(nowMs)` every simulation step. */
export class PyRuntime {
  readonly globals: Scope = new Map()
  readonly log: LogLine[] = []
  error: PyError | null = null
  now = 0
  ops = 0
  private tickOps = 0
  private depth = 0
  private tasks: Task[] = []
  private nextId = 1
  private current: Task | null = null
  private readonly modules: Record<string, PyModule>
  readonly program: Stmt[]
  /** Line counter per line number (how often it ran): the editor's heat. */
  readonly lineHits = new Map<number, number>()
  logOverflow = false
  /** How many `assert` statements held (for labs on writing tests). */
  assertsPassed = 0

  /** Name of the task (coroutine) running right now, or null between ticks. */
  get taskName(): string | null {
    return this.current?.name ?? null
  }

  constructor(src: string, opts: RunOptions) {
    this.modules = { math: MATH, ...opts.modules }
    for (const [k, v] of Object.entries(BUILTINS)) this.globals.set(k, v)
    try {
      this.program = parse(src)
    } catch (e) {
      this.program = []
      if (e instanceof PySyntaxError) this.error = new PyError(`syntax_${e.code}`, e.line, { detail: e.detail })
      else throw e
      return
    }
    this.spawn('main', this.execBlock(this.program, { locals: null, globalsDeclared: new Set(), async: false }))
  }

  /** The line the first unfinished task is on (for highlighting). */
  get line(): number {
    return this.tasks.find((t) => !t.done)?.line ?? 0
  }
  get finished(): boolean {
    return !!this.error || this.tasks.every((t) => t.done)
  }
  /** Names of tasks still running (the S9 timeline). */
  get running(): string[] {
    return this.tasks.filter((t) => !t.done).map((t) => t.name)
  }

  spawn(name: string, gen: Generator<Wait, PyVal, void>): Task {
    const task: Task = { id: this.nextId++, gen, wait: null, done: false, line: 0, name }
    this.tasks.push(task)
    return task
  }

  /** Runs every task whose wait is over, until it waits again or uses its share of this tick. */
  tick(nowMs: number): void {
    this.now = nowMs
    if (this.error) return
    for (const task of [...this.tasks]) {
      if (task.done) continue
      const w = task.wait
      if (w && w.w === 'sleep' && w.until > nowMs + 1e-9) continue
      if (w && w.w === 'until' && !w.ready()) continue
      task.wait = null
      this.tickOps = 0
      this.current = task
      try {
        const r = task.gen.next()
        if (r.done) task.done = true
        else task.wait = r.value
      } catch (e) {
        task.done = true
        if (e instanceof PyError) this.error = e
        else if (e instanceof RangeError) this.error = new PyError('depth', task.line)
        else throw e
        if (this.error && !this.error.line) this.error.line = task.line
        return
      } finally {
        this.current = null
      }
    }
  }

  print(text: string) {
    if (this.log.length >= MAX_LOG) {
      this.logOverflow = true
      return
    }
    this.log.push({ t: this.now, text: text.slice(0, 200), line: this.current?.line ?? 0 })
  }

  // ── Statements ──────────────────────────────────────────────────────

  private *budget(line: number): Generator<Wait, void, void> {
    if (this.current) this.current.line = line
    this.lineHits.set(line, (this.lineHits.get(line) ?? 0) + 1)
    this.ops++
    if (this.ops > MAX_OPS) throw new PyError('ops', line)
    if (++this.tickOps > OPS_PER_TICK) {
      this.tickOps = 0
      yield { w: 'tick' }
    }
  }

  private *execBlock(body: Stmt[], f: Frame): Generator<Wait, PyVal, void> {
    for (const s of body) {
      const sig = yield* this.exec(s, f)
      if (sig) return sig as unknown as PyVal
    }
    return null
  }

  /** Returns a Signal for break / continue / return, otherwise undefined. */
  private *exec(s: Stmt, f: Frame): Generator<Wait, Signal | undefined, void> {
    yield* this.budget(s.line)
    switch (s.k) {
      case 'expr': {
        const v = yield* this.eval(s.e, f)
        if (v && typeof v === 'object' && 'kind' in v && v.kind === 'coro' && !v.used) throw new PyError('coro_not_awaited', s.line, { name: v.fn.name })
        return
      }
      case 'assign': {
        const v = yield* this.eval(s.value, f)
        for (const t of s.targets) yield* this.assign(t, v, f)
        return
      }
      case 'aug': {
        const cur = yield* this.eval(s.target, f)
        const v = yield* this.eval(s.value, f)
        yield* this.assign(s.target, binop(s.op, cur, v, s.line), f)
        return
      }
      case 'if': {
        const test = truthy(yield* this.eval(s.test, f))
        const body = test ? s.body : s.orelse
        for (const st of body) {
          const sig = yield* this.exec(st, f)
          if (sig) return sig
        }
        return
      }
      case 'while':
        while (truthy(yield* this.eval(s.test, f))) {
          let brk = false
          for (const st of s.body) {
            const sig = yield* this.exec(st, f)
            if (!sig) continue
            if (sig.kind === 'return') return sig
            if (sig.kind === 'break') brk = true
            break
          }
          if (brk) break
          yield* this.budget(s.line)
        }
        return
      case 'for': {
        const items = iterate(yield* this.eval(s.iter, f), s.line)
        for (const item of items) {
          yield* this.assign(s.target, item, f)
          let brk = false
          for (const st of s.body) {
            const sig = yield* this.exec(st, f)
            if (!sig) continue
            if (sig.kind === 'return') return sig
            if (sig.kind === 'break') brk = true
            break
          }
          if (brk) break
          yield* this.budget(s.line)
        }
        return
      }
      case 'def': {
        const params: PyFunc['params'] = []
        for (const p of s.params) params.push({ name: p.name, def: p.def ? yield* this.eval(p.def, f) : undefined })
        this.store(s.name, { kind: 'func', name: s.name, params, body: s.body, async: s.async }, f)
        return
      }
      case 'return':
        return new Signal('return', s.value ? yield* this.eval(s.value, f) : null)
      case 'pass':
        return
      case 'break':
      case 'continue':
        return new Signal(s.k)
      case 'global':
        s.names.forEach((n) => f.globalsDeclared.add(n))
        return
      case 'assert': {
        if (!truthy(yield* this.eval(s.test, f))) {
          const msg = s.msg ? str(yield* this.eval(s.msg, f)) : ''
          throw new PyError('assert', s.line, { msg })
        }
        this.assertsPassed++
        return
      }
      case 'import':
        for (const n of s.names) {
          const m = this.modules[n.name]
          if (!m) throw new PyError('import', s.line, { name: n.name })
          this.store(n.as, m, f)
        }
        return
      case 'from': {
        const m = this.modules[s.module]
        if (!m) throw new PyError('import', s.line, { name: s.module })
        for (const n of s.names) {
          if (n.name === '*') {
            for (const [k, v] of Object.entries(m.attrs)) this.store(k, v, f)
            continue
          }
          if (!(n.name in m.attrs)) throw new PyError('import_name', s.line, { name: n.name, module: s.module })
          this.store(n.as, m.attrs[n.name], f)
        }
        return
      }
    }
  }

  private store(name: string, v: PyVal, f: Frame) {
    if (f.locals && !f.globalsDeclared.has(name)) f.locals.set(name, v)
    else this.globals.set(name, v)
  }

  private *assign(t: Expr, v: PyVal, f: Frame): Generator<Wait, void, void> {
    if (t.k === 'name') return this.store(t.id, v, f)
    if (t.k === 'tuple' || t.k === 'list') {
      const items = iterate(v, t.line)
      if (items.length !== t.items.length) throw new PyError('unpack', t.line, { want: t.items.length, got: items.length })
      for (let i = 0; i < items.length; i++) yield* this.assign(t.items[i], items[i], f)
      return
    }
    if (t.k === 'index') {
      const obj = yield* this.eval(t.obj, f)
      const idx = yield* this.eval(t.index, f)
      if (Array.isArray(obj)) {
        obj[listIndex(obj, idx, t.line)] = v
        return
      }
      if (obj instanceof PyDict) {
        obj.map.set(dictKey(idx, t.line), v)
        return
      }
      throw new PyError('type_index', t.line, { type: typeName(obj) })
    }
    throw new PyError('bad_target', t.line)
  }

  // ── Expressions ─────────────────────────────────────────────────────

  private lookup(name: string, f: Frame, line: number): PyVal {
    if (f.locals && !f.globalsDeclared.has(name) && f.locals.has(name)) return f.locals.get(name)!
    if (this.globals.has(name)) return this.globals.get(name)!
    throw new PyError('name', line, { name })
  }

  *eval(e: Expr, f: Frame): Generator<Wait, PyVal, void> {
    switch (e.k) {
      case 'num':
      case 'str':
        return e.v
      case 'const':
        return e.v
      case 'fstr': {
        let s = ''
        for (const p of e.parts) s += typeof p === 'string' ? p : str(yield* this.eval(p, f))
        return checkStr(s, e.line)
      }
      case 'name':
        return this.lookup(e.id, f, e.line)
      case 'list': {
        const out: PyVal[] = []
        for (const it of e.items) out.push(yield* this.eval(it, f))
        return out
      }
      case 'tuple': {
        const out: PyVal[] = []
        for (const it of e.items) out.push(yield* this.eval(it, f))
        return new PyTuple(out)
      }
      case 'dict': {
        const d = new PyDict()
        for (let i = 0; i < e.keys.length; i++) d.map.set(dictKey(yield* this.eval(e.keys[i], f), e.line), yield* this.eval(e.values[i], f))
        return d
      }
      case 'index': {
        const obj = yield* this.eval(e.obj, f)
        const idx = yield* this.eval(e.index, f)
        if (Array.isArray(obj)) return obj[listIndex(obj, idx, e.line)]
        if (obj instanceof PyTuple) return obj.items[listIndex(obj.items, idx, e.line)]
        if (typeof obj === 'string') return obj[listIndex(obj.split(''), idx, e.line)]
        if (obj instanceof PyDict) {
          const k = dictKey(idx, e.line)
          if (!obj.map.has(k)) throw new PyError('key', e.line, { key: str(idx) })
          return obj.map.get(k)!
        }
        throw new PyError('type_index', e.line, { type: typeName(obj) })
      }
      case 'attr':
        return getAttr(yield* this.eval(e.obj, f), e.name, e.line)
      case 'call': {
        const fn = yield* this.eval(e.fn, f)
        const args: PyVal[] = []
        for (const a of e.args) args.push(yield* this.eval(a, f))
        const kw: Record<string, PyVal> = {}
        for (const a of e.kwargs) kw[a.name] = yield* this.eval(a.value, f)
        return yield* this.call(fn, args, kw, e.line)
      }
      case 'bin':
        return binop(e.op, yield* this.eval(e.a, f), yield* this.eval(e.b, f), e.line)
      case 'unary': {
        const a = yield* this.eval(e.a, f)
        if (e.op === 'not') return !truthy(a)
        const n = num(a, e.line)
        return e.op === '-' ? -n : n
      }
      case 'bool': {
        const a = yield* this.eval(e.a, f)
        if (e.op === 'and') return truthy(a) ? yield* this.eval(e.b, f) : a
        return truthy(a) ? a : yield* this.eval(e.b, f)
      }
      case 'cmp': {
        let left = yield* this.eval(e.items[0], f)
        for (let i = 0; i < e.ops.length; i++) {
          const right = yield* this.eval(e.items[i + 1], f)
          if (!compare(e.ops[i], left, right, e.line)) return false
          left = right
        }
        return true
      }
      case 'ifexp':
        return truthy(yield* this.eval(e.test, f)) ? yield* this.eval(e.a, f) : yield* this.eval(e.b, f)
      case 'await': {
        if (!f.async) throw new PyError('await_outside', e.line)
        const v = yield* this.eval(e.a, f)
        return yield* this.awaitValue(v, e.line)
      }
    }
  }

  *awaitValue(v: PyVal, line: number): Generator<Wait, PyVal, void> {
    if (v && typeof v === 'object' && 'kind' in v) {
      if (v.kind === 'awaitable') return yield* v.gen()
      if (v.kind === 'coro') {
        v.used = true
        return yield* this.runFunc(v.fn, v.args, v.kw, line)
      }
    }
    throw new PyError('not_awaitable', line, { type: typeName(v) })
  }

  /** Starts a coroutine as its own task (runloop.run). */
  startTask(v: PyVal, line: number): Task {
    if (!v || typeof v !== 'object' || !('kind' in v) || v.kind !== 'coro') throw new PyError('not_coro', line, { type: typeName(v) })
    v.used = true
    const c = v
    return this.spawn(c.fn.name, this.runFunc(c.fn, c.args, c.kw, line))
  }

  *call(fn: PyVal, args: PyVal[], kw: Record<string, PyVal>, line: number): Generator<Wait, PyVal, void> {
    if (!fn || typeof fn !== 'object' || !('kind' in fn)) throw new PyError('not_callable', line, { type: typeName(fn) })
    if (fn.kind === 'bound') return yield* this.call(fn.fn, [fn.self, ...args], kw, line)
    if (fn.kind === 'native') {
      let r: PyVal | Blocking
      try {
        r = fn.fn(args, kw, this)
      } catch (err) {
        if (err instanceof PyError && !err.line) err.line = line
        throw err
      }
      if (r && typeof r === 'object' && 'kind' in r && r.kind === 'blocking') return yield* r.gen()
      return r as PyVal
    }
    if (fn.kind === 'func') {
      if (fn.async) return { kind: 'coro', fn, args, kw, used: false }
      return yield* this.runFunc(fn, args, kw, line)
    }
    throw new PyError('not_callable', line, { type: typeName(fn) })
  }

  private *runFunc(fn: PyFunc, args: PyVal[], kw: Record<string, PyVal>, line: number): Generator<Wait, PyVal, void> {
    if (++this.depth > MAX_DEPTH) throw new PyError('depth', line)
    try {
      const locals: Scope = new Map()
      if (args.length > fn.params.length) throw new PyError('args', line, { name: fn.name, want: fn.params.length, got: args.length })
      fn.params.forEach((p, i) => {
        if (i < args.length) locals.set(p.name, args[i])
        else if (p.name in kw) locals.set(p.name, kw[p.name])
        else if (p.def !== undefined) locals.set(p.name, p.def)
        else throw new PyError('args', line, { name: fn.name, want: fn.params.length, got: args.length })
      })
      for (const k of Object.keys(kw)) if (!fn.params.some((p) => p.name === k)) throw new PyError('kwarg', line, { name: k })
      const frame: Frame = { locals, globalsDeclared: new Set(), async: fn.async }
      for (const s of fn.body) {
        const sig = yield* this.exec(s, frame)
        if (sig?.kind === 'return') return sig.value
      }
      return null
    } finally {
      this.depth--
    }
  }
}

// ── Values ──────────────────────────────────────────────────────────────

export function typeName(v: PyVal): string {
  if (v === null) return 'None'
  if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float'
  if (typeof v === 'string') return 'str'
  if (typeof v === 'boolean') return 'bool'
  if (Array.isArray(v)) return 'list'
  if (v instanceof PyTuple) return 'tuple'
  if (v instanceof PyDict) return 'dict'
  return v.kind === 'func' || v.kind === 'native' || v.kind === 'bound' ? 'function' : v.kind
}

export function truthy(v: PyVal): boolean {
  if (v === null || v === false || v === 0 || v === '') return false
  if (Array.isArray(v)) return v.length > 0
  if (v instanceof PyTuple) return v.items.length > 0
  if (v instanceof PyDict) return v.map.size > 0
  return true
}

export function num(v: PyVal, line: number): number {
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  throw new PyError('type_num', line, { type: typeName(v) })
}

function checkStr(s: string, line: number): string {
  if (s.length > MAX_STR) throw new PyError('too_long', line)
  return s
}

export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return Number.isNaN(n) ? 'nan' : n > 0 ? 'inf' : '-inf'
  if (Number.isInteger(n)) return String(n)
  return String(Math.round(n * 1e10) / 1e10)
}

export function str(v: PyVal): string {
  if (v === null) return 'None'
  if (v === true) return 'True'
  if (v === false) return 'False'
  if (typeof v === 'number') return fmtNum(v)
  if (typeof v === 'string') return v
  return repr(v)
}

export function repr(v: PyVal): string {
  if (typeof v === 'string') return `'${v}'`
  if (Array.isArray(v)) return `[${v.map(repr).join(', ')}]`
  if (v instanceof PyTuple) return v.items.length === 1 ? `(${repr(v.items[0])},)` : `(${v.items.map(repr).join(', ')})`
  if (v instanceof PyDict) return `{${[...v.map.entries()].map(([k, x]) => `${repr(k)}: ${repr(x)}`).join(', ')}}`
  if (v && typeof v === 'object' && 'kind' in v) return `<${v.kind} ${'name' in v ? v.name : ''}>`
  return str(v)
}

function iterate(v: PyVal, line: number): PyVal[] {
  if (Array.isArray(v)) return [...v]
  if (v instanceof PyTuple) return [...v.items]
  if (typeof v === 'string') return v.split('')
  if (v instanceof PyDict) return [...v.map.keys()]
  throw new PyError('type_iter', line, { type: typeName(v) })
}

function listIndex(list: unknown[], idx: PyVal, line: number): number {
  if (typeof idx !== 'number' || !Number.isInteger(idx)) throw new PyError('type_index', line, { type: typeName(idx) })
  const i = idx < 0 ? list.length + idx : idx
  if (i < 0 || i >= list.length) throw new PyError('index', line, { i: idx, n: list.length })
  return i
}

function dictKey(v: PyVal, line: number): string | number | boolean | null {
  if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v
  throw new PyError('type_key', line, { type: typeName(v) })
}

function equal(a: PyVal, b: PyVal): boolean {
  if (typeof a === 'number' && typeof b === 'boolean') return a === (b ? 1 : 0)
  if (typeof b === 'number' && typeof a === 'boolean') return b === (a ? 1 : 0)
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]))
  if (a instanceof PyTuple && b instanceof PyTuple) return a.items.length === b.items.length && a.items.every((x, i) => equal(x, b.items[i]))
  return a === b
}

function compare(op: string, a: PyVal, b: PyVal, line: number): boolean {
  switch (op) {
    case '==':
      return equal(a, b)
    case '!=':
      return !equal(a, b)
    case 'is':
      return a === b
    case 'is not':
      return a !== b
    case 'in':
    case 'not in': {
      let found: boolean
      if (typeof b === 'string') found = typeof a === 'string' && b.includes(a)
      else if (b instanceof PyDict) found = b.map.has(dictKey(a, line))
      else found = iterate(b, line).some((x) => equal(x, a))
      return op === 'in' ? found : !found
    }
  }
  if (typeof a === 'string' && typeof b === 'string') return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b
  const x = num(a, line)
  const y = num(b, line)
  return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y
}

export function binop(op: string, a: PyVal, b: PyVal, line: number): PyVal {
  if (op === '+' && typeof a === 'string' && typeof b === 'string') return checkStr(a + b, line)
  if (op === '+' && Array.isArray(a) && Array.isArray(b)) {
    if (a.length + b.length > MAX_LIST) throw new PyError('too_long', line)
    return [...a, ...b]
  }
  if (op === '*' && typeof a === 'string' && typeof b === 'number') return checkStr(a.repeat(Math.max(0, Math.min(b, MAX_STR))), line)
  if (op === '*' && Array.isArray(a) && typeof b === 'number') {
    if (a.length * b > MAX_LIST) throw new PyError('too_long', line)
    return Array.from({ length: Math.max(0, b) }, () => a).flat()
  }
  if (op === '%' && typeof a === 'string') return checkStr(a.replace('%d', str(b)).replace('%s', str(b)), line)
  const x = num(a, line)
  const y = num(b, line)
  switch (op) {
    case '+':
      return x + y
    case '-':
      return x - y
    case '*':
      return x * y
    case '/':
      if (y === 0) throw new PyError('zero', line)
      return x / y
    case '//':
      if (y === 0) throw new PyError('zero', line)
      return Math.floor(x / y)
    case '%':
      if (y === 0) throw new PyError('zero', line)
      return ((x % y) + y) % y
    case '**': {
      const r = x ** y
      if (!Number.isFinite(r)) throw new PyError('overflow', line)
      return r
    }
  }
  throw new PyError('op', line, { op })
}

function getAttr(obj: PyVal, name: string, line: number): PyVal {
  if (obj && typeof obj === 'object' && 'kind' in obj && obj.kind === 'module') {
    if (!(name in obj.attrs)) throw new PyError('attr_module', line, { module: obj.name, name })
    return obj.attrs[name]
  }
  const methods = Array.isArray(obj) ? LIST_METHODS : typeof obj === 'string' ? STR_METHODS : obj instanceof PyDict ? DICT_METHODS : null
  const m = methods?.[name]
  if (!m) throw new PyError('attr', line, { type: typeName(obj), name })
  return { kind: 'bound', fn: m, self: obj }
}

function round(x: number, nd = 0): number {
  const f = 10 ** nd
  const v = x * f
  const r = Math.round(v)
  // Python rounds halves to even.
  const half = Math.abs(v - Math.trunc(v)) === 0.5 ? (Math.trunc(v) % 2 === 0 ? Math.trunc(v) : r) : r
  return half / f
}

const argNum = (args: PyVal[], i: number, name: string) => {
  if (args.length <= i) throw new PyError('args', 0, { name, want: i + 1, got: args.length })
  return num(args[i], 0)
}

const LIST_METHODS: Record<string, Native> = {
  append: native('append', ([self, v]) => {
    const l = self as PyVal[]
    if (l.length >= MAX_LIST) throw new PyError('too_long', 0)
    l.push(v)
    return null
  }),
  pop: native('pop', ([self, i]) => {
    const l = self as PyVal[]
    if (!l.length) throw new PyError('index', 0, { i: 0, n: 0 })
    if (i === undefined) return l.pop()!
    return l.splice(listIndex(l, i, 0), 1)[0]
  }),
  insert: native('insert', ([self, i, v]) => {
    const l = self as PyVal[]
    if (l.length >= MAX_LIST) throw new PyError('too_long', 0)
    l.splice(num(i, 0), 0, v)
    return null
  }),
  clear: native('clear', ([self]) => {
    ;(self as PyVal[]).length = 0
    return null
  }),
  index: native('index', ([self, v]) => {
    const i = (self as PyVal[]).findIndex((x) => equal(x, v))
    if (i < 0) throw new PyError('value', 0, { v: repr(v) })
    return i
  }),
  count: native('count', ([self, v]) => (self as PyVal[]).filter((x) => equal(x, v)).length),
  sort: native('sort', ([self]) => {
    ;(self as PyVal[]).sort((a, b) => num(a, 0) - num(b, 0))
    return null
  }),
}
const STR_METHODS: Record<string, Native> = {
  upper: native('upper', ([s]) => (s as string).toUpperCase()),
  lower: native('lower', ([s]) => (s as string).toLowerCase()),
  strip: native('strip', ([s]) => (s as string).trim()),
  split: native('split', ([s, sep]) => (s as string).split(typeof sep === 'string' ? sep : /\s+/).filter((x) => sep !== undefined || x !== '')),
  join: native('join', ([s, items]) => checkStr(iterate(items, 0).map(str).join(s as string), 0)),
  startswith: native('startswith', ([s, p]) => (s as string).startsWith(str(p))),
}
const DICT_METHODS: Record<string, Native> = {
  get: native('get', ([d, k, def]) => (d as PyDict).map.get(dictKey(k, 0)) ?? def ?? null),
  keys: native('keys', ([d]) => [...(d as PyDict).map.keys()]),
  values: native('values', ([d]) => [...(d as PyDict).map.values()]),
  items: native('items', ([d]) => [...(d as PyDict).map.entries()].map(([k, v]) => new PyTuple([k, v]))),
}

const BUILTINS: Record<string, PyVal> = {
  print: native('print', (args, kw, rt) => {
    rt.print(args.map(str).join(kw.sep !== undefined ? str(kw.sep) : ' '))
    return null
  }),
  abs: native('abs', (a) => Math.abs(argNum(a, 0, 'abs'))),
  min: native('min', (a) => {
    const xs = a.length === 1 ? iterate(a[0], 0) : a
    if (!xs.length) throw new PyError('value', 0, { v: 'min()' })
    return xs.reduce((m, x) => (num(x, 0) < num(m, 0) ? x : m))
  }),
  max: native('max', (a) => {
    const xs = a.length === 1 ? iterate(a[0], 0) : a
    if (!xs.length) throw new PyError('value', 0, { v: 'max()' })
    return xs.reduce((m, x) => (num(x, 0) > num(m, 0) ? x : m))
  }),
  sum: native('sum', (a) => iterate(a[0], 0).reduce<number>((s, x) => s + num(x, 0), 0)),
  round: native('round', (a) => round(argNum(a, 0, 'round'), a[1] === undefined || a[1] === null ? 0 : num(a[1], 0))),
  int: native('int', (a) => {
    const v = a[0]
    if (typeof v === 'string') {
      const n = Number(v.trim())
      if (!Number.isFinite(n)) throw new PyError('value', 0, { v: repr(v) })
      return Math.trunc(n)
    }
    return Math.trunc(num(v ?? 0, 0))
  }),
  float: native('float', (a) => {
    const v = a[0]
    if (typeof v === 'string') {
      const n = Number(v.trim())
      if (Number.isNaN(n)) throw new PyError('value', 0, { v: repr(v) })
      return n
    }
    return num(v ?? 0, 0)
  }),
  str: native('str', (a) => (a.length ? str(a[0]) : '')),
  bool: native('bool', (a) => truthy(a[0] ?? false)),
  len: native('len', (a) => {
    const v = a[0]
    if (typeof v === 'string' || Array.isArray(v)) return v.length
    if (v instanceof PyTuple) return v.items.length
    if (v instanceof PyDict) return v.map.size
    throw new PyError('type_len', 0, { type: typeName(v) })
  }),
  range: native('range', (a) => {
    const [start, stop, step] = a.length === 1 ? [0, argNum(a, 0, 'range'), 1] : [argNum(a, 0, 'range'), argNum(a, 1, 'range'), a[2] === undefined ? 1 : num(a[2], 0)]
    if (step === 0) throw new PyError('value', 0, { v: 'range step 0' })
    const n = Math.max(0, Math.ceil((stop - start) / step))
    if (n > MAX_LIST) throw new PyError('too_long', 0)
    return Array.from({ length: n }, (_, i) => start + i * step)
  }),
  list: native('list', (a) => (a.length ? iterate(a[0], 0) : [])),
  sorted: native('sorted', (a) => [...iterate(a[0], 0)].sort((x, y) => num(x, 0) - num(y, 0))),
  enumerate: native('enumerate', (a) => iterate(a[0], 0).map((x, i) => new PyTuple([i, x]))),
  zip: native('zip', (a) => {
    const lists = a.map((x) => iterate(x, 0))
    const n = Math.min(...lists.map((l) => l.length))
    return Array.from({ length: n }, (_, i) => new PyTuple(lists.map((l) => l[i])))
  }),
  __fmt: native('__fmt', ([v, spec]) => {
    const s = str(spec)
    if (s === 'd') return String(Math.round(num(v, 0)))
    const m = /^\.(\d+)f$/.exec(s)
    return m ? num(v, 0).toFixed(Number(m[1])) : str(v)
  }),
}

const MATH = module('math', {
  pi: Math.PI,
  e: Math.E,
  sqrt: native('sqrt', (a) => {
    const x = argNum(a, 0, 'sqrt')
    if (x < 0) throw new PyError('math_domain', 0)
    return Math.sqrt(x)
  }),
  sin: native('sin', (a) => Math.sin(argNum(a, 0, 'sin'))),
  cos: native('cos', (a) => Math.cos(argNum(a, 0, 'cos'))),
  tan: native('tan', (a) => Math.tan(argNum(a, 0, 'tan'))),
  atan2: native('atan2', (a) => Math.atan2(argNum(a, 0, 'atan2'), argNum(a, 1, 'atan2'))),
  atan: native('atan', (a) => Math.atan(argNum(a, 0, 'atan'))),
  asin: native('asin', (a) => Math.asin(Math.max(-1, Math.min(1, argNum(a, 0, 'asin'))))),
  hypot: native('hypot', (a) => Math.hypot(...a.map((x) => num(x, 0)))),
  radians: native('radians', (a) => (argNum(a, 0, 'radians') * Math.PI) / 180),
  degrees: native('degrees', (a) => (argNum(a, 0, 'degrees') * 180) / Math.PI),
  floor: native('floor', (a) => Math.floor(argNum(a, 0, 'floor'))),
  ceil: native('ceil', (a) => Math.ceil(argNum(a, 0, 'ceil'))),
  fabs: native('fabs', (a) => Math.abs(argNum(a, 0, 'fabs'))),
  copysign: native('copysign', (a) => Math.abs(argNum(a, 0, 'copysign')) * (argNum(a, 1, 'copysign') < 0 ? -1 : 1)),
})
