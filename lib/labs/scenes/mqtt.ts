/**
 * E04 "MQTT and a sensor network": an ESP32 node talks to a workshop broker.
 *
 * The sketch uses a teaching MQTT client:
 *
 *   Mqtt.will(topic, text)        last will (retained) for the next connect
 *   Mqtt.connect(clientId)        1 when connected (0 while the broker is down)
 *   Mqtt.connected()              1 while the link is up
 *   Mqtt.subscribe(filter [,qos]) filters with + and #; retained messages that
 *                                 match arrive at once
 *   Mqtt.publish(topic, text [, retain])  1 when sent
 *   Mqtt.available()              1 when a message waits
 *   Mqtt.take()                   takes the oldest message; then
 *   Mqtt.topic(), Mqtt.payload(), Mqtt.id(), Mqtt.retained()
 *   Json.has / isNumber / num / str(text, key)
 *   Panel.show(name, text)        what the dispatcher shows for `name`
 *
 * The broker: `outages` take it down (the link drops, the will is
 * published); a client id already used by another device (`others`) makes
 * the broker drop the older connection every `kickEvery` s; with a clean
 * session subscriptions vanish on a drop, with `clean: false` they stay and
 * QoS 1 messages wait in a queue until the node returns. QoS 0 deliveries
 * are lost on a `lossy` link (every second one); QoS 1 ones arrive, and a
 * message with `dup` arrives a second time with the same id.
 *
 * Reference behaviour (the truth) is computed from what the broker really
 * delivered: commands {"do":"open"|"close","exp":ms} are applied when not
 * expired at delivery, {"do":"dose"} gives one pump pulse, a repeated id is
 * applied once; the dispatcher must show the newest state of every other
 * station.
 */

import { ArduinoHost, extError } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import type { HardwareExt } from '../../electronics/interpreter'
import { type SkItem, sk } from '../sketch'

export interface Msg {
  t: number
  topic: string
  payload: string
  qos?: 0 | 1
  retain?: boolean
  dup?: boolean
}

export interface MqttParams {
  /** The node's own id in topics (ws/<me>/…). */
  me?: string
  msgs?: Msg[]
  retained?: Record<string, string>
  outages?: [number, number][]
  others?: string[]
  kickEvery?: number
  clean?: boolean
  lossy?: boolean
  /** Other subscribers (filters) that count deliveries of the node's publications. */
  watchers?: string[]
  /** A late subscriber: [time, filter]. */
  late?: [number, string]
  /** Stations whose state the dispatcher must show. */
  stations?: string[]
  duration?: number
}

export const VALVE_PIN = 4
export const PUMP_PIN = 5

const SIGS: HardwareExt['objects'] = {
  Mqtt: {
    will: [2, 2, 'void'],
    connect: [1, 1, 'int'],
    connected: [0, 0, 'int'],
    subscribe: [1, 2, 'int'],
    publish: [2, 3, 'int'],
    available: [0, 0, 'int'],
    take: [0, 0, 'int'],
    topic: [0, 0, 's'],
    payload: [0, 0, 's'],
    id: [0, 0, 'int'],
    retained: [0, 0, 'int'],
  },
  Json: { has: [2, 2, 'int'], isNumber: [2, 2, 'int'], num: [2, 2, 'f'], str: [2, 2, 's'] },
  Panel: { show: [2, 2, 'void'] },
}

/** Does an MQTT topic match a filter with + and #? */
export function matches(filter: string, topic: string): boolean {
  const f = filter.split('/')
  const t = topic.split('/')
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return true
    if (i >= t.length) return false
    if (f[i] !== '+' && f[i] !== t[i]) return false
  }
  return f.length === t.length
}

function parseObj(b: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(b)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

interface Delivery {
  at: number
  topic: string
  payload: string
  id: number
  retained: boolean
  qos: number
}

class MqttRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: Required<Omit<MqttParams, 'late'>> & { late: [number, string] | null }
  // broker
  private up = false
  private clientId = ''
  private will: [string, string] | null = null
  private subs: { f: string; qos: number }[] = []
  private readonly retained = new Map<string, string>()
  private readonly inbox: Delivery[] = []
  private readonly queued: Delivery[] = []
  private current: Delivery | null = null
  private nextId = 1
  private msgIdx = 0
  private qos0Count = 0
  private kickAt = Infinity
  private dupPending: Delivery[] = []
  // records
  private readonly delivered: Delivery[] = []
  private readonly pubs: { t: number; topic: string; payload: string; retain: boolean }[] = []
  private connects = 0
  private connectTries = 0
  private kicks = 0
  private drops = 0
  private readonly shown = new Map<string, string>()
  private readonly statusLog: { t: number; v: string }[] = []
  private lateGot = 0
  private lateDone = false
  private valve = 0
  private valveChanges = 0
  private pump = 0
  private pulses = 0

  constructor(params: Params, cfg: Config, seed: number) {
    const p = params as MqttParams
    this.p = { me: 'disp', msgs: [], retained: {}, outages: [], others: [], kickEvery: 1.5, clean: true, lossy: false, watchers: [], stations: [], duration: 8, ...p, late: p.late ?? null } as typeof this.p
    for (const [k, v] of Object.entries(this.p.retained)) this.retained.set(k, v)
    const ext: HardwareExt = { objects: SIGS, call: (o, n, a, l) => this.call(o, n, a, l) }
    this.host = new ArduinoHost(
      text(cfg.program),
      'esp32',
      {
        ext,
        digitalWrite: (pin, v) => {
          const val = v ? 1 : 0
          if (pin === VALVE_PIN && val !== this.valve) {
            this.valve = val
            this.valveChanges++
          }
          if (pin === PUMP_PIN) {
            if (val && !this.pump) this.pulses++
            this.pump = val
          }
        },
      },
      seed,
    )
    this.rec.add('link', '', 0.01)
    this.rec.add('valve', '', 0.01)
    this.rec.add('pump', '', 0.01)
    for (const [a, b] of this.p.outages) {
      this.rec.event({ t: a, kind: 'broker-off', src: 'scenario' })
      this.rec.event({ t: b, kind: 'broker-on', src: 'scenario' })
    }
  }

  private brokerUp(t: number) {
    return !this.p.outages.some(([a, b]) => t >= a && t < b)
  }

  private drop(t: number, why: string) {
    if (!this.up) return
    this.up = false
    this.drops++
    if (this.will) this.publishRaw(t, this.will[0], this.will[1], true)
    if (this.p.clean) this.subs = []
    this.inbox.length = 0
    this.dupPending = []
    this.rec.event({ t: round(t, 3), kind: why, src: 'model' })
  }

  private publishRaw(t: number, topic: string, payload: string, retain: boolean) {
    if (retain) this.retained.set(topic, payload)
    if (topic === `ws/${this.p.me}/status`) this.statusLog.push({ t, v: payload })
  }

  private deliver(t: number, topic: string, payload: string, qos: number, retained: boolean, dup: boolean) {
    const sub = this.subs.find((s) => matches(s.f, topic))
    const d: Delivery = { at: t, topic, payload, id: this.nextId++, retained, qos: Math.min(qos, sub ? sub.qos : 0) }
    if (!this.up || !sub) {
      if (!this.p.clean && qos === 1 && this.subs.some((s) => matches(s.f, topic) && s.qos === 1) && !retained) this.queued.push({ ...d, qos: 1 })
      return
    }
    if (d.qos === 0) {
      this.qos0Count++
      if (this.p.lossy && this.qos0Count % 2 === 0) return
    }
    this.inbox.push(d)
    if (dup && d.qos === 1) this.dupPending.push({ ...d, at: t + 0.2 })
  }

  /** Brings the broker to time t. */
  private update(t: number) {
    if (this.up && !this.brokerUp(t)) this.drop(t, 'lost')
    if (this.up && t >= this.kickAt) {
      this.kicks++
      this.kickAt = Infinity
      this.drop(t, 'kicked')
    }
    while (this.msgIdx < this.p.msgs.length && this.p.msgs[this.msgIdx].t <= t + 1e-9) {
      const m = this.p.msgs[this.msgIdx++]
      if (m.retain) this.retained.set(m.topic, m.payload)
      this.deliver(t, m.topic, m.payload, m.qos ?? 0, false, !!m.dup)
    }
    while (this.dupPending.length && this.dupPending[0].at <= t + 1e-9) {
      const d = this.dupPending.shift() as Delivery
      if (this.up) this.inbox.push({ ...d, at: t })
    }
    if (this.p.late && !this.lateDone && t >= this.p.late[0]) {
      this.lateDone = true
      for (const k of this.retained.keys()) if (matches(this.p.late[1], k)) this.lateGot++
    }
  }

  private call(object: string | null, name: string, args: (number | string)[], line: number): number | string {
    const t = this.host.now
    this.update(t)
    if (object === 'Mqtt') {
      switch (name) {
        case 'will':
          this.will = [String(args[0]), String(args[1])]
          return 0
        case 'connect': {
          this.connectTries++
          if (this.up) return 1
          if (!this.brokerUp(t)) return 0
          this.clientId = String(args[0])
          this.up = true
          this.connects++
          this.kickAt = this.p.others.includes(this.clientId) ? t + this.p.kickEvery : Infinity
          this.rec.event({ t: round(t, 3), kind: 'connected', src: 'model' })
          // a persistent session gets what waited
          if (!this.p.clean && this.queued.length) {
            for (const d of this.queued.splice(0)) this.inbox.push({ ...d, at: t })
          }
          return 1
        }
        case 'connected':
          return this.up ? 1 : 0
        case 'subscribe': {
          if (!this.up) return 0
          const f = String(args[0])
          const qos = args.length > 1 ? (Number(args[1]) ? 1 : 0) : 0
          const old = this.subs.find((s) => s.f === f)
          if (old) old.qos = qos
          else this.subs.push({ f, qos })
          for (const [k, v] of this.retained) if (matches(f, k)) this.inbox.push({ at: t, topic: k, payload: v, id: this.nextId++, retained: true, qos })
          return 1
        }
        case 'publish': {
          if (!this.up) return 0
          const topic = String(args[0])
          const payload = String(args[1])
          const retain = args.length > 2 && !!Number(args[2])
          this.publishRaw(t, topic, payload, retain)
          if (this.pubs.length < 5000) this.pubs.push({ t, topic, payload, retain })
          return 1
        }
        case 'available':
          return this.inbox.length ? 1 : 0
        case 'take': {
          const d = this.inbox.shift()
          if (!d) {
            this.current = null
            return 0
          }
          this.current = { ...d, at: t }
          if (this.delivered.length < 5000) this.delivered.push(this.current)
          return 1
        }
        case 'topic':
          return this.current ? this.current.topic : ''
        case 'payload':
          return this.current ? this.current.payload : ''
        case 'id':
          return this.current ? this.current.id : 0
        case 'retained':
          return this.current && this.current.retained ? 1 : 0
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
          return typeof v === 'number' ? v : 0
        case 'str':
          return typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v)
      }
    }
    if (object === 'Panel' && name === 'show') {
      this.shown.set(String(args[0]), String(args[1]))
      return 0
    }
    throw extError('ext_key', line, { name: `${object ?? ''}.${name}` })
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.host.advance(next)
    this.update(next)
    this.t = next
    this.rec.sample('link', next, this.up ? 1 : 0)
    this.rec.sample('valve', next, this.valve)
    this.rec.sample('pump', next, this.pump)
    if (next >= this.p.duration - 1e-9 || this.host.error) this.done = true
  }

  /** Reference result of what was delivered. */
  private reference() {
    let valve = 0
    let pulses = 0
    let expired = 0
    let applied = 0
    const seen = new Set<number>()
    for (const d of this.delivered) {
      if (!d.topic.endsWith(`/${this.p.me}/cmd`) && d.topic !== `ws/${this.p.me}/cmd`) continue
      if (seen.has(d.id)) continue
      seen.add(d.id)
      const o = parseObj(d.payload)
      if (!o) continue
      if (typeof o.exp === 'number' && o.exp <= d.at * 1000) {
        expired++
        continue
      }
      applied++
      if (o.do === 'open') valve = 1
      else if (o.do === 'close') valve = 0
      else if (o.do === 'dose') pulses++
    }
    return { valve, pulses, expired, applied }
  }

  frame() {
    const items: SkItem[] = []
    // broker in the middle
    items.push(sk.rect(250, 40, 140, 80, { c: 'ink', fill: this.brokerUp(this.t) ? 'c' : 'muted', r: 12, sw: 2 }), sk.text(320, 75, '@broker', { anchor: 'middle', bold: true }))
    items.push(sk.text(320, 98, this.brokerUp(this.t) ? '@up' : '@down', { anchor: 'middle', size: 11, c: this.brokerUp(this.t) ? 'ok' : 'bad' }))
    // the node
    items.push(sk.rect(20, 40, 170, 120, { c: 'ink', fill: 'b', r: 10, sw: 2, o: 0.85 }), sk.text(105, 64, `ESP32 · ${this.clientId || this.p.me}`, { anchor: 'middle', bold: true, size: 12 }))
    items.push(sk.line(190, 80, 250, 80, { c: this.up ? 'ok' : 'bad', w: 3, dash: !this.up }))
    items.push(sk.circle(55, 110, 12, { fill: this.valve ? 'ok' : 'muted' }), sk.text(55, 140, '@valve', { anchor: 'middle', size: 11 }))
    items.push(sk.circle(115, 110, 12, { fill: this.pump ? 'warn' : 'muted' }), sk.text(115, 140, { t: '@pump', post: ` ${this.pulses}` }, { anchor: 'middle', size: 11 }))
    // dispatcher panel
    if (this.p.stations.length) {
      items.push(sk.rect(450, 40, 170, 30 + 20 * this.p.stations.length, { c: 'ink', fill: 'c', r: 10, sw: 2, o: 0.85 }), sk.text(535, 60, '@panel', { anchor: 'middle', bold: true, size: 12 }))
      this.p.stations.forEach((s, i) => items.push(sk.text(465, 82 + i * 20, `${s}: ${this.shown.get(s) ?? '—'}`, { size: 12, mono: true })))
    }
    // the last messages the node took
    this.delivered.slice(-5).forEach((d, i) => items.push(sk.text(20, 200 + i * 18, `${d.at.toFixed(1)} s  ${d.topic}  ${d.payload}${d.retained ? '  [R]' : ''}`.slice(0, 70), { size: 11, mono: true })))
    const st = this.retained.get(`ws/${this.p.me}/status`)
    if (st) items.push(sk.text(320, 140, { t: '@status', post: ` ${st}` }, { anchor: 'middle', size: 11, c: st === 'online' ? 'ok' : 'bad' }))
    return { t: this.t, line: this.host.line, sk: { w: 640, h: 300, items }, aria: '@scene', out: [{ k: '@connects', v: { n: this.connects, d: 0 } }, { k: '@taken', v: { n: this.delivered.length, d: 0 } }] }
  }

  finish() {
    this.host.flush()
    const ref = this.reference()
    const watched = this.pubs.filter((p) => this.p.watchers.some((w) => matches(w, p.topic)))
    const stations = this.p.stations
    const truthShown = new Map(stations.map((s) => [s, this.retained.get(`ws/${s}/state`) ?? '—']))
    // the latest state each station published (retained or live) is the truth
    for (const m of this.p.msgs) if (stations.some((s) => m.topic === `ws/${s}/state`)) truthShown.set(m.topic.split('/')[1], m.payload)
    const shownRight = stations.filter((s) => this.shown.get(s) === truthShown.get(s)).length
    const shownWrong = [...this.shown.keys()].filter((k) => !stations.includes(k)).length + stations.filter((s) => this.shown.has(s) && this.shown.get(s) !== truthShown.get(s)).length
    const mid = this.p.outages.length ? (this.p.outages[0][0] + this.p.outages[0][1]) / 2 : -1
    const statusAt = (t: number) => {
      let v = '—'
      for (const e of this.statusLog) if (e.t <= t + 1e-9) v = e.v
      return v
    }
    const cmdSub = this.subs.some((s) => matches(s.f, `ws/${this.p.me}/cmd`))
    const metrics = {
      connects: this.connects,
      connectTries: this.connectTries,
      connected: this.up,
      drops: this.drops,
      kicks: this.kicks,
      publishes: this.pubs.length,
      watchedPubs: watched.length,
      delivered: this.pubs.reduce((n, p) => n + this.p.watchers.filter((w) => matches(w, p.topic)).length, 0),
      meRetained: this.retained.has(`ws/${this.p.me}/state`),
      retainedPubs: this.pubs.filter((p) => p.retain).length,
      lateGot: this.lateGot,
      taken: this.delivered.length,
      cmdTaken: this.delivered.filter((d) => d.topic === `ws/${this.p.me}/cmd`).length,
      valve: this.valve,
      valveChanges: this.valveChanges,
      pulses: this.pulses,
      shownRight,
      shownWrong,
      statusOutage: mid >= 0 ? statusAt(mid) : '—',
      statusEnd: statusAt(this.p.duration),
      cmdSubscribed: cmdSub,
    }
    let sentValve = 0
    let sentDoses = 0
    for (const m of this.p.msgs) {
      if (m.topic !== `ws/${this.p.me}/cmd`) continue
      const o = parseObj(m.payload)
      if (!o || (typeof o.exp === 'number' && o.exp <= m.t * 1000)) continue
      if (o.do === 'open') sentValve = 1
      else if (o.do === 'close') sentValve = 0
      else if (o.do === 'dose') sentDoses++
    }
    const truth = { sentValve, sentDoses, valve: ref.valve, pulses: ref.pulses, expired: ref.expired, applied: ref.applied, stations: stations.length, watchers: this.p.watchers.length }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const mqttScene: SceneDef = { kind: 'mqtt', sketch: true, create: (ctx: SceneContext) => new MqttRunner(ctx.params, ctx.config, ctx.seed) }
