/**
 * E02 "Wi-Fi and reconnection": an ESP32 weather station in a test chamber.
 *
 * The sketch (Arduino-ESP32 C++ subset, int 32 bits, 12-bit ADC) reads a
 * TMP36-like temperature sensor on GPIO 34 (V = 0.5 V + 10 mV/°C, the
 * chamber heats from 20 °C by 0.25 °C/s, so the ADC grows ≈ 3.1 counts a
 * second) and sends values to a server through a teaching Wi-Fi model:
 *
 *   WiFi.begin(ssid, pass)   starts joining (non-blocking): after `joinMs`
 *                            the station is connected if the access point is
 *                            up and the name and password are right
 *   WiFi.status()            WL_CONNECTED 3, WL_NO_SSID_AVAIL 1,
 *                            WL_CONNECT_FAILED 4, WL_CONNECTION_LOST 5,
 *                            WL_DISCONNECTED 6 (also while joining),
 *                            WL_IDLE_STATUS 0 before begin
 *   WiFi.disconnect()        leaves the network and switches the radio off
 *   WiFi.RSSI()              signal level, dBm (0 when not connected)
 *   WiFi.localIP()           the address from DHCP as text, "0.0.0.0" until
 *                            connected (also gatewayIP(), subnetMask())
 *   Cloud.begin(host)        the dashboard address; only the dashboard of
 *                            this network (`server`) answers
 *   Cloud.send(v [, stamp])  1 when delivered (connected), 0 otherwise
 *
 * The access point is off during `outages` ([from, to] s); a connected
 * station notices the loss `lossMs` later. Radio current (teaching values):
 * 130 mA while joining, 100 mA with the radio on, 30 mA with it off.
 * This is a model with a described scope: the sketch never reaches a real
 * network.
 */

import { ArduinoHost, extError } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import type { HardwareExt } from '../../electronics/interpreter'
import { type SkItem, sk } from '../sketch'

export const WL = { IDLE: 0, NO_SSID: 1, CONNECTED: 3, FAILED: 4, LOST: 5, DISCONNECTED: 6 } as const
export const SENSOR_PIN = 34
export const LINK_LED = 2
export const WEAK_LED = 4

export interface WifiParams {
  ssid?: string
  pass?: string
  outages?: [number, number][]
  duration?: number
  joinMs?: number
  lossMs?: number
  /** RSSI mean goes linearly from `from` to `to` dBm over the run; readings jump ±`noise`. */
  rssi?: { from: number; to: number; noise?: number }
  /** Battery for the life estimate, mAh. */
  batteryMah?: number
  /** Address the station gets, the subnet mask and the gateway. */
  ip?: string
  mask?: string
  gateway?: string
  /** Dashboard address in the local network (default: the station's /24 network + .40). */
  server?: string
}

const IP_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/

/** Temperature of the chamber at time t, °C. */
export const tempAt = (t: number) => 20 + 0.25 * t
/** ADC reading of the sensor at time t (12 bit, 3.3 V). */
export const adcAt = (t: number) => Math.round(((500 + 10 * tempAt(t)) / 3300) * 4095)
const ADC_PER_S = (10 * 0.25 * 4095) / 3300

/** Deterministic jump in −1…1 for a time in ms. */
function jitter(ms: number): number {
  const h = Math.imul((ms * 2654435761) | 0, 2246822519) >>> 0
  return ((h >>> 8) % 2001) / 1000 - 1
}

const EXT_SIGS: HardwareExt['objects'] = {
  WiFi: { begin: [2, 2, 'void'], status: [0, 0, 'int'], disconnect: [0, 1, 'void'], RSSI: [0, 0, 'int'], localIP: [0, 0, 's'], gatewayIP: [0, 0, 's'], subnetMask: [0, 0, 's'] },
  Cloud: { send: [1, 2, 'int'], begin: [1, 1, 'void'] },
}

class WifiRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: Required<Pick<WifiParams, 'ssid' | 'pass' | 'duration' | 'joinMs' | 'lossMs'>> & WifiParams
  // link state
  private st: 'idle' | 'joining' | 'connected' | 'lost' | 'failed' | 'off' = 'idle'
  private code: number = WL.IDLE
  private joinAt = 0
  private joinSsid = ''
  private joinPass = ''
  private connectedAt = -1
  private radioOn = false
  // records
  private readonly attempts: number[] = []
  private readonly connects: number[] = []
  private readonly losses: number[] = []
  private readonly reads: number[] = []
  private readonly sent: { t: number; v: number; stamp: number | null }[] = []
  private sendFails = 0
  private readonly pins = new Map<number, number>()
  private readonly weakChanges: number[] = []
  private charge = 0 // mA·s
  private ledLag = 0
  private ledMismatch = 0
  private lastRssi = 0
  private cloudHost: string | null = null
  private hostFails = 0
  private readonly net: { ip: string; mask: string; gateway: string; server: string }

  constructor(params: Params, cfg: Config, seed: number) {
    const p = params as WifiParams
    this.p = { ssid: 'RoboLab', pass: 'robot2024', duration: 20, joinMs: 1500, lossMs: 300, ...p }
    const ip = p.ip ?? '192.168.4.23'
    const prefix = ip.slice(0, ip.lastIndexOf('.'))
    this.net = { ip, mask: p.mask ?? '255.255.255.0', gateway: p.gateway ?? `${prefix}.1`, server: p.server ?? `${prefix}.40` }
    const ext: HardwareExt = {
      objects: EXT_SIGS,
      call: (object, name, args, line) => this.call(object, name, args, line),
    }
    this.host = new ArduinoHost(
      text(cfg.program),
      'esp32',
      {
        constants: { WL_CONNECTED: WL.CONNECTED, WL_NO_SSID_AVAIL: WL.NO_SSID, WL_CONNECT_FAILED: WL.FAILED, WL_CONNECTION_LOST: WL.LOST, WL_DISCONNECTED: WL.DISCONNECTED, WL_IDLE_STATUS: WL.IDLE },
        ext,
        analogRead: (pin) => {
          if (pin !== SENSOR_PIN) return 0
          const tt = this.host.now
          if (this.reads.length < 20000) this.reads.push(tt)
          return adcAt(tt)
        },
        digitalWrite: (pin, v) => {
          const val = v ? 1 : 0
          if ((this.pins.get(pin) ?? 0) === val) return
          this.pins.set(pin, val)
          if (pin === WEAK_LED && this.weakChanges.length < 5000) this.weakChanges.push(this.host.now)
        },
      },
      seed,
    )
    this.rec.add('link', '', 0.01)
    this.rec.add('ap', '', 0.01)
    this.rec.add('led', '', 0.01)
    this.rec.add('current', 'mA', 0.01)
    if (p.rssi) this.rec.add('rssi', 'dBm', 0.1)
    for (const [a, b] of p.outages ?? []) {
      this.rec.event({ t: a, kind: 'ap-off', src: 'scenario' })
      this.rec.event({ t: b, kind: 'ap-on', src: 'scenario' })
    }
  }

  private apUp(t: number): boolean {
    return !(this.p.outages ?? []).some(([a, b]) => t >= a && t < b)
  }
  private outageStart(t: number): number | null {
    for (const [a, b] of this.p.outages ?? []) if (t >= a && t < b) return a
    return null
  }

  /** Brings the link state to time `t` (s). */
  private update(t: number) {
    if (this.st === 'joining' && t >= this.joinAt + this.p.joinMs / 1000) {
      const end = this.joinAt + this.p.joinMs / 1000
      if (this.joinSsid !== this.p.ssid || !this.apUp(end)) {
        this.st = 'failed'
        this.code = WL.NO_SSID
      } else if (this.joinPass !== this.p.pass) {
        this.st = 'failed'
        this.code = WL.FAILED
      } else {
        this.st = 'connected'
        this.code = WL.CONNECTED
        this.connectedAt = end
        this.connects.push(end)
        this.rec.event({ t: round(end, 3), kind: 'connected', src: 'model' })
      }
    }
    if (this.st === 'connected') {
      // find a loss between connectedAt and t
      for (const [a] of this.p.outages ?? []) {
        const lost = a + this.p.lossMs / 1000
        if (a >= this.connectedAt - 1e-9 && lost <= t) {
          this.st = 'lost'
          this.code = WL.LOST
          this.losses.push(lost)
          this.rec.event({ t: round(lost, 3), kind: 'lost', src: 'model' })
          break
        }
      }
    }
  }

  private isConnected(t: number) {
    this.update(t)
    return this.st === 'connected'
  }

  private call(object: string | null, name: string, args: (number | string)[], line: number): number | string {
    const t = this.host.now
    this.update(t)
    if (object === 'WiFi') {
      switch (name) {
        case 'begin': {
          if (typeof args[0] !== 'string' || typeof args[1] !== 'string') throw extError('ext_key', line, { name: 'WiFi.begin' })
          if (this.attempts.length < 2000) this.attempts.push(t)
          this.st = 'joining'
          this.code = WL.DISCONNECTED
          this.joinAt = t
          this.joinSsid = args[0]
          this.joinPass = args[1]
          this.radioOn = true
          return 0
        }
        case 'status':
          return this.code
        case 'disconnect':
          this.st = 'off'
          this.code = WL.DISCONNECTED
          this.radioOn = false
          return 0
        case 'localIP':
          return this.st === 'connected' ? this.net.ip : '0.0.0.0'
        case 'gatewayIP':
          return this.st === 'connected' ? this.net.gateway : '0.0.0.0'
        case 'subnetMask':
          return this.st === 'connected' ? this.net.mask : '0.0.0.0'
        case 'RSSI': {
          if (this.st !== 'connected') return 0
          const r = this.p.rssi ?? { from: -60, to: -60, noise: 3 }
          const mean = r.from + ((r.to - r.from) * t) / this.p.duration
          this.lastRssi = Math.round(mean + (r.noise ?? 3) * jitter(Math.round(t * 1000)))
          return this.lastRssi
        }
      }
    }
    if (object === 'Cloud' && name === 'begin') {
      this.cloudHost = String(args[0]).trim()
      return 0
    }
    if (object === 'Cloud' && name === 'send') {
      if (this.cloudHost !== null && this.cloudHost !== this.net.server) {
        // no dashboard at that address: outside the subnet the packet goes to the gateway and gets lost
        this.hostFails++
        this.sendFails++
        return 0
      }
      if (this.st !== 'connected') {
        this.sendFails++
        return 0
      }
      if (this.sent.length < 5000) this.sent.push({ t, v: Number(args[0]), stamp: args.length > 1 ? Number(args[1]) : null })
      return 1
    }
    throw extError('ext_key', line, { name: `${object ?? ''}.${name}` })
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.host.advance(next)
    this.t = next
    const linked = this.isConnected(this.t)
    const led = this.pins.get(LINK_LED) ?? 0
    if ((led === 1) !== linked) {
      this.ledMismatch += 0.01
      this.ledLag = Math.max(this.ledLag, this.ledMismatch)
    } else this.ledMismatch = 0
    const mA = !this.radioOn ? 30 : this.st === 'joining' ? 130 : 100
    this.charge += mA * 0.01
    this.rec.sample('link', this.t, linked ? 1 : 0)
    this.rec.sample('ap', this.t, this.apUp(this.t) ? 1 : 0)
    this.rec.sample('led', this.t, led)
    this.rec.sample('current', this.t, mA)
    if (this.p.rssi && Math.round(this.t * 100) % 10 === 0) {
      const r = this.p.rssi
      this.rec.sample('rssi', this.t, round(r.from + ((r.to - r.from) * this.t) / this.p.duration, 1))
    }
    if (this.host.error || this.t >= this.p.duration - 1e-9) this.done = true
  }

  frame() {
    const linked = this.st === 'connected'
    const ap = this.apUp(this.t)
    const items: SkItem[] = [
      // access point
      sk.rect(470, 60, 120, 70, { c: 'ink', fill: ap ? 'panel' : 'bg', r: 8, sw: 2 }),
      sk.text(530, 100, ap ? '@apOn' : '@apOff', { anchor: 'middle', bold: true, c: ap ? 'ink' : 'bad' }),
      // station
      sk.rect(50, 60, 150, 110, { c: 'ink', fill: 'panel', r: 8, sw: 2 }),
      sk.text(125, 85, '@station', { anchor: 'middle', bold: true }),
      sk.text(125, 110, { n: tempAt(this.t), d: 1, u: 'degC' }, { anchor: 'middle', mono: true }),
      sk.circle(80, 145, 9, { c: 'ink', fill: (this.pins.get(LINK_LED) ?? 0) ? 'ok' : 'bg', sw: 2 }),
      sk.text(96, 150, '@linkLed', { size: 11 }),
    ]
    if (linked) items.push(sk.line(200, 110, 470, 95, { c: 'ok', w: 3 }))
    else if (this.st === 'joining') items.push(sk.line(200, 110, 470, 95, { c: 'warn', w: 2, dash: true }))
    // attempt marks on a time strip
    const X = (s: number) => 50 + (540 * s) / this.p.duration
    items.push(sk.line(50, 230, 590, 230, { c: 'muted' }))
    for (const [a, b] of this.p.outages ?? []) items.push(sk.rect(X(a), 222, X(Math.min(b, this.p.duration)) - X(a), 16, { fill: 'bad', o: 0.25 }))
    for (const a of this.attempts.slice(0, 60)) if (a <= this.t) items.push(sk.line(X(a), 214, X(a), 246, { c: 'b', w: 2 }))
    items.push(sk.line(X(this.t), 205, X(this.t), 252, { c: 'ink' }), sk.text(50, 270, '@timeline', { size: 11, c: 'muted' }))
    return {
      t: this.t,
      line: this.host.line,
      sk: { w: 640, h: 280, items },
      aria: '@scene',
      out: [
        { k: '@status', v: { t: `@wl${this.code}` }, tone: linked ? ('ok' as const) : undefined },
        { k: '@attempts', v: { n: this.attempts.length } },
        { k: '@delivered', v: { n: this.sent.length } },
        { k: '@current', v: { n: !this.radioOn ? 30 : this.st === 'joining' ? 130 : 100, u: 'mA' } },
      ],
    }
  }

  finish() {
    this.host.flush()
    const d = this.p.duration
    this.update(d)
    const outages = (this.p.outages ?? []).filter(([a]) => a < d)
    const s1 = (x: number) => round(x, 1)
    // reconnect delay after each AP return inside the run
    let reconnect = 0
    for (const [, b] of outages) {
      if (b >= d) continue
      const c = this.connects.find((x) => x >= b - 1e-9)
      reconnect = Math.max(reconnect, c === undefined ? d - b : c - b)
    }
    // first retry after each loss
    let firstRetry = 0
    for (const l of this.losses) {
      const a = this.attempts.find((x) => x >= l - 1e-9)
      firstRetry = Math.max(firstRetry, a === undefined ? d - l : a - l)
    }
    // gaps between attempts of one disconnected stretch (no connection in between)
    const gaps = this.attempts.slice(1).map((x, i) => (this.connects.some((c) => c > this.attempts[i] && c <= x) ? 0 : x - this.attempts[i]))
    let readGap = this.reads.length ? Math.max(this.reads[0], d - this.reads[this.reads.length - 1]) : d
    for (let i = 1; i < this.reads.length; i++) readGap = Math.max(readGap, this.reads[i] - this.reads[i - 1])
    // timestamps: the reading the value came from, by the monotonic ramp
    let stampErr = 0
    let stampsOk = this.sent.length > 0
    for (const s of this.sent) {
      if (s.stamp === null) {
        stampsOk = false
        continue
      }
      const tv = (s.v - adcAt(0)) / ADC_PER_S
      stampErr = Math.max(stampErr, Math.abs(s.stamp / 1000 - tv))
    }
    // freshness: how old the newest delivered reading was at each reconnection
    let stale = 0
    for (const c of this.connects) {
      // values measured before the reconnection and sent in its first moments
      const first = this.sent.filter((s) => s.t >= c - 1e-9 && s.t <= c + 0.5).map((s) => (s.v - adcAt(0)) / ADC_PER_S).filter((tv) => tv < c)
      if (!first.length) continue
      const newest = Math.max(...first)
      if (outages.some(([a, b]) => c >= b && c - b < 20 && a < c)) stale = Math.max(stale, c - newest)
    }
    const duringOutage = this.attempts.filter((x) => !this.apUp(x)).length
    const r = this.p.rssi
    const weakTrue = r && r.to < -75 && r.from >= -75 ? ((-75 - r.from) / (r.to - r.from)) * d : -1
    // what the sketch printed: addresses and the password
    const printed = this.host.log.map((l) => l.text.trim())
    const ips = printed.filter((x) => IP_RE.test(x))
    const realIps = ips.filter((x) => x !== '0.0.0.0')
    const metrics = {
      ipShown: realIps[0] ?? '',
      zeroShown: ips.includes('0.0.0.0'),
      ipPrints: realIps.length,
      passLeak: printed.some((x) => x.includes(this.p.pass)),
      host: this.cloudHost ?? '',
      hostFails: this.hostFails,
      connected: this.st === 'connected',
      status: this.code,
      joinS: this.connects.length ? s1(this.connects[0]) : -1,
      attempts: this.attempts.length,
      attemptTimes: this.attempts.slice(0, 12).map((x) => s1(x)).join(','),
      outageAttempts: duringOutage,
      maxAttemptGapS: gaps.length ? s1(Math.max(...gaps)) : 0,
      reconnectS: s1(reconnect),
      firstRetryS: s1(firstRetry),
      reads: this.reads.length,
      firstReadS: this.reads.length ? round(this.reads[0], 2) : -1,
      readGapS: round(readGap, 2),
      delivered: this.sent.length,
      lost: Math.max(0, this.reads.length - this.sent.length),
      sendFails: this.sendFails,
      stamped: stampsOk,
      stampErrS: round(stampErr, 2),
      staleS: s1(stale),
      ledLagS: round(this.ledLag, 2),
      weakToggles: this.weakChanges.length,
      weakAtS: this.weakChanges.length ? s1(this.weakChanges[0]) : -1,
      avgMa: round(this.charge / d, 1),
      lifeH: round((this.p.batteryMah ?? 2000) / (this.charge / d), 1),
    }
    const truth = {
      outageS: outages.reduce((s, [a, b]) => s + Math.min(b, d) - a, 0),
      weakTrueS: s1(weakTrue),
      apBackS: outages.length ? outages[outages.length - 1][1] : 0,
      connects: this.connects.length,
      ip: this.net.ip,
      server: this.net.server,
    }
    void this.outageStart
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const wifiScene: SceneDef = { kind: 'wifi', sketch: true, create: (ctx: SceneContext) => new WifiRunner(ctx.params, ctx.config, ctx.seed) }
