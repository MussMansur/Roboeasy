/**
 * E03 "HTTP and a dashboard": an ESP32 serves the workshop dashboard.
 *
 * The dashboard sends scripted requests; the sketch handles them one at a
 * time through a teaching server object:
 *
 *   Server.available()      1 when a request is waiting (the oldest first)
 *   Server.method()         "GET", "PUT", "POST"
 *   Server.path()           "/api/state", "/api/set", "/api/toggle", …
 *   Server.body()           the request body (JSON text, may be "")
 *   Server.id()             the request number; a repeat has the same id
 *   Server.reply(code, b)   answers the waiting request with a status and a
 *                           JSON body and takes it off the queue
 *   Json.has(b, key)        1 when the object has the field
 *   Json.isNumber(b, key)   1 when the field is a JSON number
 *   Json.num(b, key)        the field as a number (0 when it is not one)
 *   Sensor.ready()          1 when a new measurement has arrived
 *   Sensor.value()          the newest temperature, °C (takes it)
 *   Sensor.time()           when the newest measurement was taken, ms
 *
 * The sensor writes a measurement every `period` s except during `gaps`.
 * The scene's own reference API (the workshop contract) gives the expected
 * reply to every request at the moment it is answered:
 *
 *   GET  /api/state  → 200 {"set","temp","t","age","stale","lamp"}
 *                      age = seconds since the newest measurement,
 *                      stale = age > `fresh` s
 *   PUT  /api/set    → {"value": n}: 200 {"set": n}; no field 400
 *                      {"error":"field"}; not a number 400 {"error":"type"};
 *                      outside 0…`max` 422 {"error":"range"}
 *   POST /api/toggle → 200 {"lamp"}; a repeated id does not toggle again
 *   another path 404 {"error":"path"}; known path, wrong method 405
 *                      {"error":"method"}
 *
 * A request not answered within `timeout` s is a timeout. A request marked
 * `lost` has its reply lost on the way: the dashboard then sends it again
 * with the same id (scripted as the next request).
 */

import { ArduinoHost, extError } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import type { HardwareExt } from '../../electronics/interpreter'
import { type SkItem, sk } from '../sketch'

export interface Req {
  t: number
  m: string
  p: string
  b?: string
  id?: number
  lost?: boolean
}

export interface HttpParams {
  requests?: Req[]
  /** Sensor period, s. */
  period?: number
  /** Sensor gaps [from, to], s. */
  gaps?: [number, number][]
  /** Readings are fresh for this long, s. */
  fresh?: number
  /** Allowed setpoint 0…max. */
  max?: number
  /** Initial setpoint. */
  set0?: number
  /** Fields of the expected replies that are compared (status is always compared). */
  fields?: string[]
  timeout?: number
  duration?: number
}

export const LAMP_PIN = 2
const tempAt = (t: number) => round(22 + 1.5 * Math.sin(t / 2.5) + 0.2 * t, 1)

const SIGS: HardwareExt['objects'] = {
  Server: { available: [0, 0, 'int'], method: [0, 0, 's'], path: [0, 0, 's'], body: [0, 0, 's'], id: [0, 0, 'int'], reply: [2, 2, 'void'] },
  Json: { has: [2, 2, 'int'], isNumber: [2, 2, 'int'], num: [2, 2, 'f'] },
  Sensor: { ready: [0, 0, 'int'], value: [0, 0, 'f'], time: [0, 0, 'int'] },
}

function parseObj(b: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(b)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

interface Reply {
  req: Req
  at: number
  code: number
  body: string
  exp: { code: number; body: Record<string, unknown> }
  ok: boolean
  json: boolean
  why: string
}

class HttpRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: Required<Omit<HttpParams, 'gaps'>> & { gaps: [number, number][] }
  private readonly queue: Req[]
  private readonly exp = new Map<Req, { code: number; body: Record<string, unknown>; state: boolean }>()
  private readonly replies: Reply[] = []
  private readonly timeouts: Req[] = []
  // reference state after all requests
  private set = 0
  private lamp = 0
  // sensor
  private taken = -1 // index of the last measurement the sketch took
  private lampPin = 0
  private lampChanges = 0

  constructor(params: Params, cfg: Config, seed: number) {
    const p = params as HttpParams
    this.p = { requests: [], period: 0.5, gaps: [], fresh: 2, max: 60, set0: 20, fields: ['set'], timeout: 1, duration: 8, ...p } as typeof this.p
    this.queue = [...this.p.requests].sort((a, b) => a.t - b.t)
    this.plan()
    const ext: HardwareExt = { objects: SIGS, call: (o, n, a, l) => this.call(o, n, a, l) }
    this.host = new ArduinoHost(
      text(cfg.program),
      'esp32',
      {
        ext,
        digitalWrite: (pin, v) => {
          if (pin !== LAMP_PIN) return
          const val = v ? 1 : 0
          if (val !== this.lampPin) this.lampChanges++
          this.lampPin = val
        },
      },
      seed,
    )
    this.rec.add('temp', 'degC', 0.05)
    this.rec.add('set', '', 0.05)
    this.rec.add('lamp', '', 0.05)
    for (const r of this.queue) this.rec.event({ t: r.t, kind: 'request', src: 'scenario', text: `${r.m} ${r.p}` })
    for (const [a, b] of this.p.gaps) {
      this.rec.event({ t: a, kind: 'sensor-off', src: 'scenario' })
      this.rec.event({ t: b, kind: 'sensor-on', src: 'scenario' })
    }
  }

  /** Index of the newest measurement at time t (−1 before the first). */
  private lastIdx(t: number): number {
    let k = Math.floor(t / this.p.period + 1e-9)
    while (k >= 0 && this.p.gaps.some(([a, b]) => k * this.p.period >= a && k * this.p.period < b)) k--
    return k
  }

  private head(): Req | null {
    const r = this.queue[0]
    return r && r.t <= this.host.now + 1e-9 ? r : null
  }

  /** The workshop contract applied to the requests in order. */
  private plan() {
    let set = this.p.set0
    let lamp = 0
    let lastId = -1
    const known: Record<string, string> = { '/api/state': 'GET', '/api/set': 'PUT', '/api/toggle': 'POST' }
    for (const r of this.queue) {
      let e: { code: number; body: Record<string, unknown>; state: boolean }
      if (!(r.p in known)) e = { code: 404, body: { error: 'path' }, state: false }
      else if (known[r.p] !== r.m) e = { code: 405, body: { error: 'method' }, state: false }
      else if (r.p === '/api/state') e = { code: 200, body: { set, lamp }, state: true }
      else if (r.p === '/api/set') {
        const o = parseObj(r.b ?? '')
        if (!o || !('value' in o)) e = { code: 400, body: { error: 'field' }, state: false }
        else if (typeof o.value !== 'number') e = { code: 400, body: { error: 'type' }, state: false }
        else if (o.value < 0 || o.value > this.p.max) e = { code: 422, body: { error: 'range' }, state: false }
        else {
          set = o.value
          e = { code: 200, body: { set }, state: false }
        }
      } else {
        if (r.id === undefined || r.id !== lastId) {
          lamp = 1 - lamp
          if (r.id !== undefined) lastId = r.id
        }
        e = { code: 200, body: { lamp }, state: false }
      }
      this.exp.set(r, e)
    }
    this.set = set
    this.lamp = lamp
  }

  private expected(r: Req, t: number): { code: number; body: Record<string, unknown> } {
    const e = this.exp.get(r) ?? { code: 404, body: { error: 'path' }, state: false }
    if (!e.state) return e
    const k = this.lastIdx(t)
    const tm = k * this.p.period
    const age = k < 0 ? t : t - tm
    return { code: e.code, body: { ...e.body, temp: k < 0 ? 0 : tempAt(tm), t: Math.round(tm * 1000), age: round(age, 1), stale: age > this.p.fresh } }
  }

  private compare(exp: { code: number; body: Record<string, unknown> }, code: number, got: Record<string, unknown> | null): string {
    if (code !== exp.code) return `status ${code} ≠ ${exp.code}`
    if (!got) return 'json'
    const fields = this.p.fields
    for (const [k, v] of Object.entries(exp.body)) {
      if (k !== 'error' && !fields.includes(k)) continue
      if (k === 'error' && !fields.includes('error')) continue
      const g = got[k]
      if (typeof v === 'number') {
        const tol = k === 't' ? 60 : k === 'age' ? 0.6 : k === 'temp' ? 0.06 : 1e-6
        if (typeof g !== 'number' || Math.abs(g - v) > tol) return `${k}`
      } else if (g !== v) return `${k}`
    }
    return ''
  }

  private call(object: string | null, name: string, args: (number | string)[], line: number): number | string {
    const now = this.host.now
    if (object === 'Server') {
      const r = this.head()
      switch (name) {
        case 'available':
          return r ? 1 : 0
        case 'method':
          return r ? r.m : ''
        case 'path':
          return r ? r.p : ''
        case 'body':
          return r ? (r.b ?? '') : ''
        case 'id':
          return r ? (r.id ?? 0) : 0
        case 'reply': {
          if (!r) return 0
          this.queue.shift()
          const code = Math.round(Number(args[0]))
          const body = String(args[1] ?? '')
          const exp = this.expected(r, now)
          const got = parseObj(body)
          const why = this.compare(exp, code, got)
          if (now - r.t > this.p.timeout) {
            this.timeouts.push(r)
            this.replies.push({ req: r, at: now, code, body, exp, ok: false, json: !!got, why: 'timeout' })
          } else this.replies.push({ req: r, at: now, code, body, exp, ok: !why, json: !!got, why })
          this.rec.event({ t: round(now, 3), kind: 'reply', src: 'program', text: `${code}` })
          return 0
        }
      }
    }
    if (object === 'Json') {
      const o = parseObj(String(args[0] ?? ''))
      const k = String(args[1] ?? '')
      const v = o ? o[k] : undefined
      switch (name) {
        case 'has':
          return o && k in o ? 1 : 0
        case 'isNumber':
          return typeof v === 'number' ? 1 : 0
        case 'num':
          return typeof v === 'number' ? v : typeof v === 'string' && /^\s*-?\d/.test(v) ? parseFloat(v) : 0
      }
    }
    if (object === 'Sensor') {
      const k = this.lastIdx(now)
      switch (name) {
        case 'ready':
          return k >= 0 && k !== this.taken ? 1 : 0
        case 'value':
          if (k < 0) return 0
          this.taken = k
          return tempAt(k * this.p.period)
        case 'time':
          return k < 0 ? 0 : Math.round(k * this.p.period * 1000)
      }
    }
    throw extError('ext_key', line, { name: `${object ?? ''}.${name}` })
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.host.advance(next)
    this.t = next
    const k = this.lastIdx(next)
    this.rec.sample('temp', next, k < 0 ? 0 : tempAt(k * this.p.period))
    this.rec.sample('set', next, this.shownSet())
    this.rec.sample('lamp', next, this.lampPin)
    if (next >= this.p.duration - 1e-9 || this.host.error) this.done = true
  }

  /** The setpoint the dashboard shows: from the last good state or set reply. */
  private shownSet(): number {
    for (let i = this.replies.length - 1; i >= 0; i--) {
      const o = parseObj(this.replies[i].body)
      if (this.replies[i].code === 200 && o && typeof o.set === 'number') return o.set
    }
    return this.p.set0
  }

  frame() {
    const items: SkItem[] = []
    items.push(sk.rect(20, 30, 170, 150, { c: 'ink', fill: 'b', r: 10, sw: 2, o: 0.85 }), sk.text(105, 58, 'ESP32', { anchor: 'middle', bold: true }), sk.text(105, 78, '@server', { anchor: 'middle', size: 11 }))
    items.push(sk.circle(60, 120, 14, { fill: this.lampPin ? 'warn' : 'muted' }), sk.text(60, 152, '@lamp', { anchor: 'middle', size: 11 }))
    const k = this.lastIdx(this.t)
    items.push(sk.num(140, 125, k < 0 ? 0 : tempAt(k * this.p.period), 1, '°C', { anchor: 'middle', bold: true }))
    items.push(sk.rect(440, 30, 190, 150, { c: 'ink', fill: 'c', r: 10, sw: 2, o: 0.85 }), sk.text(535, 58, '@dashboard', { anchor: 'middle', bold: true }))
    // the last few exchanges
    const shown = this.replies.slice(-5)
    shown.forEach((r, i) => {
      const y = 205 + i * 18
      items.push(sk.text(20, y, `${r.req.m} ${r.req.p}${r.req.b ? ' ' + r.req.b : ''}`.slice(0, 44), { size: 11, mono: true }), sk.text(360, y, `${r.code} ${r.body}`.slice(0, 40), { size: 11, mono: true, c: r.ok ? 'ok' : 'bad' }))
    })
    const pending = this.head()
    if (pending) items.push(sk.arrow(430, 90, 200, 90, { c: 'accent', w: 2 }), sk.text(315, 82, `${pending.m} ${pending.p}`, { anchor: 'middle', size: 11, mono: true }))
    const last = this.replies[this.replies.length - 1]
    if (last && this.t - last.at < 0.3) items.push(sk.arrow(200, 120, 430, 120, { c: last.ok ? 'ok' : 'bad', w: 2 }), sk.text(315, 138, `${last.code}`, { anchor: 'middle', size: 11, mono: true }))
    const lastState = [...this.replies].reverse().find((r) => r.req.p === '/api/state' && r.code === 200)
    const st = lastState ? parseObj(lastState.body) : null
    if (st) {
      items.push(sk.text(455, 85, { t: '@setShown', post: ` ${st.set ?? '—'}` }, { size: 12 }), sk.text(455, 105, { t: '@tempShown', post: ` ${st.temp ?? '—'}` }, { size: 12 }))
      if (st.stale === true) items.push(sk.text(455, 130, { t: '@staleShown', post: ` ${st.age ?? '?'} s` }, { size: 12, bold: true, c: 'bad' }))
    }
    return { t: this.t, line: this.host.line, sk: { w: 640, h: 300, items }, aria: '@scene', out: [{ k: '@answered', v: { n: this.replies.length, d: 0 } }, { k: '@timeouts', v: { n: this.timeouts.length, d: 0 } }] }
  }

  finish() {
    this.host.flush()
    for (const r of this.queue) if (!this.timeouts.includes(r)) this.timeouts.push(r)
    const reqs = this.p.requests
    const good = this.replies.filter((r) => r.ok)
    const firstBad = this.replies.find((r) => !r.ok)
    const firstTimeout = this.timeouts[0]
    const badT = Math.min(firstBad ? firstBad.req.t : Infinity, firstTimeout ? firstTimeout.t : Infinity)
    const stateReplies = this.replies.filter((r) => r.req.p === '/api/state' && r.code === 200)
    const lastSt = stateReplies.length ? parseObj(stateReplies[stateReplies.length - 1].body) : null
    const toggles = reqs.filter((r) => r.p === '/api/toggle' && r.m === 'POST')
    const uniqueToggles = new Set(toggles.map((r) => r.id ?? Math.random())).size
    const metrics = {
      requests: reqs.length,
      answered: this.replies.length,
      timeouts: this.timeouts.length,
      matched: good.length,
      replyMatch: good.length === reqs.length && this.timeouts.length === 0,
      jsonValid: this.replies.every((r) => r.json),
      badJson: this.replies.filter((r) => !r.json).length,
      firstBadT: Number.isFinite(badT) ? round(badT, 2) : -1,
      firstBadWhy: firstBad ? firstBad.why : firstTimeout ? 'timeout' : '—',
      shownSet: this.shownSet(),
      shownTemp: lastSt && typeof lastSt.temp === 'number' ? lastSt.temp : -1,
      staleShown: stateReplies.some((r) => parseObj(r.body)?.stale === true),
      lamp: this.lampPin,
      lampChanges: this.lampChanges,
      codes: this.replies.map((r) => r.code).join(' '),
    }
    const lastGet = [...reqs].reverse().find((r) => r.p === '/api/state' && r.m === 'GET')
    const lastAge = lastGet ? round(lastGet.t - Math.max(0, this.lastIdx(lastGet.t)) * this.p.period, 1) : 0
    const truth = { lastAge, set: this.set, lamp: this.lamp, lampChanges: uniqueToggles, requests: reqs.length, fresh: this.p.fresh, max: this.p.max }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const httpScene: SceneDef = { kind: 'http', sketch: true, create: (ctx: SceneContext) => new HttpRunner(ctx.params, ctx.config, ctx.seed) }
