/**
 * E05 "Bluetooth Low Energy": an ESP32 is a BLE peripheral that drives a
 * virtual motor; a phone app (the central) finds it, connects, writes the
 * joystick position and reads or receives the drive speed.
 *
 * The sketch uses a teaching BLE library (one service, one characteristic):
 *
 *   Ble.begin(name)              1 = advertising started; 0 if the chip has no BLE
 *   Ble.service(uuid)            the service UUID (16-bit, "FFE0")
 *   Ble.characteristic(uuid, p)  props: READ 1, WRITE 2, NOTIFY 4 (sum them)
 *   Ble.connected()              1 while the phone is connected
 *   Ble.newSession()             1 once after every new connection
 *   Ble.written()                1 when the phone wrote since the last call
 *   Ble.length(), Ble.byteAt(i)  the written bytes, 0…255 each
 *   Ble.setValue(v)              the value the phone gets when it reads
 *   Ble.subscribed()             1 while the phone listens for notifications
 *   Ble.notify(v)                1 = queued, 0 = dropped (not subscribed or queue full)
 *   Drive.set(v)                 the virtual drive command, −100…100
 *
 * maxJump is the largest growth of |drive| between two Drive.set calls (a stop
 * may be sudden, a start must be smooth); driveOk compares the drive with the
 * last command just before every scenario event and at the end.
 *
 * Model: the advertising packet holds 31 bytes — flags (3) + name (2 + n) +
 * the 16-bit service UUID (4); if it does not fit, the UUID is left out and
 * the phone, which filters by service, does not find the board. The phone
 * connects 0.1 s after finding it, discovers the service and characteristic
 * (it needs WRITE and NOTIFY on FFE1 in FFE0) and subscribes. A connection
 * event every 30 ms carries at most one notification; the queue holds 4 —
 * the rest are dropped. The phone writes the joystick as one signed byte.
 * Scenario events: [t, 'write', value], [t, 'drop'], [t, 'reconnect'],
 * [t, 'read'].
 */

import { ArduinoHost, extError } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import type { HardwareExt } from '../../electronics/interpreter'
import { type SkItem, sk } from '../sketch'

export type Chip = 'devkit' | 's3' | 'c3' | 's2'
export const CHIPS: Record<Chip, { name: string; ble: string; classic: boolean; cores: number }> = {
  devkit: { name: 'ESP32 (WROOM-32)', ble: '4.2', classic: true, cores: 2 },
  s3: { name: 'ESP32-S3', ble: '5.0', classic: false, cores: 2 },
  c3: { name: 'ESP32-C3', ble: '5.0', classic: false, cores: 1 },
  s2: { name: 'ESP32-S2', ble: '', classic: false, cores: 1 },
}

export type BleEvent = [number, 'write', number] | [number, 'drop' | 'reconnect' | 'read']

export interface BleParams {
  chip?: Chip
  events?: BleEvent[]
  deadline?: number
  duration?: number
}

const SIGS: HardwareExt['objects'] = {
  Ble: {
    begin: [1, 1, 'int'],
    service: [1, 1, 'void'],
    characteristic: [2, 2, 'void'],
    connected: [0, 0, 'int'],
    newSession: [0, 0, 'int'],
    written: [0, 0, 'int'],
    length: [0, 0, 'int'],
    byteAt: [1, 1, 'int'],
    setValue: [1, 1, 'void'],
    subscribed: [0, 0, 'int'],
    notify: [1, 1, 'int'],
  },
  Drive: { set: [1, 1, 'void'] },
}

class BleRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost | null = null
  private readonly p: BleParams
  private readonly chip: Chip
  private readonly events: BleEvent[]
  private readonly duration: number
  private readonly deadline: number
  private readonly cfg: Record<string, unknown>
  // the peripheral
  private begun = false
  private name = ''
  private svc = ''
  private chr = ''
  private props = 0
  private value = 0
  // the link
  private foundAt = -1
  private conn = false
  private sessionFlag = false
  private sessions = 0
  private subscribed = false
  private writeFlag = false
  private bytes: number[] = []
  private queue: number[] = []
  private nextEvent = 0
  private phoneSees: number | null = null
  private received: number[] = []
  private dropped = 0
  // the drive
  private drive = 0
  private lastSet: number | null = null
  private maxJump = 0
  private outOfRange = false
  private dropAt = -1
  private zeroDelay = -1
  private zeroDelays: number[] = []
  private reconnAt = -1
  private wroteSince = true
  private staleMs = 0
  private lastCmd = 0
  private readErr = 0
  private writes = 0
  private cmdErr = 0
  private noBle = false

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as BleParams
    this.cfg = cfg as Record<string, unknown>
    this.chip = (text(this.cfg.chip) || this.p.chip || 'devkit') as Chip
    this.events = [...(this.p.events ?? [])].sort((a, b) => a[0] - b[0])
    this.duration = this.p.duration ?? 4
    this.deadline = this.p.deadline ?? 300
    const prog = text(cfg.program)
    if (prog) {
      const ext: HardwareExt = { objects: SIGS, call: (o, n, a, l) => this.call(o, n, a, l) }
      this.host = new ArduinoHost(prog, 'esp32', { ext, constants: { READ: 1, WRITE: 2, NOTIFY: 4 } }, seed)
    } else {
      // the controls mode: a ready peripheral with the chosen chip and role
      const role = text(this.cfg.role) || 'peripheral'
      if (CHIPS[this.chip].ble && role === 'peripheral') {
        this.begun = true
        this.name = 'RoboEasy'
        this.svc = 'FFE0'
        this.chr = 'FFE1'
        this.props = 7
      }
      if (!CHIPS[this.chip].ble) this.noBle = true
    }
    this.rec.add('drive', '', 0.01)
    this.rec.add('phone', '', 0.01)
  }

  private advBytes(): number {
    return 3 + 2 + this.name.length + 4
  }
  private serviceOk(): boolean {
    return this.svc.toUpperCase() === 'FFE0'
  }
  private charOk(): boolean {
    return this.serviceOk() && this.chr.toUpperCase() === 'FFE1' && (this.props & 2) !== 0 && (this.props & 4) !== 0
  }

  private call(object: string | null, name: string, a: (string | number)[], line: number): number | string {
    if (object === 'Drive' && name === 'set') {
      const v = Math.round(Number(a[0]))
      if (Math.abs(v) > 100) this.outOfRange = true
      if (this.lastSet !== null && Math.abs(v) > Math.abs(this.lastSet)) this.maxJump = Math.max(this.maxJump, Math.abs(v - this.lastSet))
      this.lastSet = v
      this.drive = Math.max(-100, Math.min(100, v))
      return 0
    }
    if (object !== 'Ble') throw extError('ext_key', line, { name: `${object ?? ''}.${name}` })
    switch (name) {
      case 'begin':
        if (!CHIPS[this.chip].ble) {
          this.noBle = true
          return 0
        }
        this.begun = true
        this.name = String(a[0])
        return 1
      case 'service':
        this.svc = String(a[0])
        return 0
      case 'characteristic':
        this.chr = String(a[0])
        this.props = Number(a[1]) | 0
        return 0
      case 'connected':
        return this.conn ? 1 : 0
      case 'newSession': {
        const f = this.sessionFlag
        this.sessionFlag = false
        return f ? 1 : 0
      }
      case 'written': {
        const f = this.writeFlag
        this.writeFlag = false
        return f ? 1 : 0
      }
      case 'length':
        return this.bytes.length
      case 'byteAt':
        return this.bytes[Number(a[0]) | 0] ?? 0
      case 'setValue':
        this.value = Math.round(Number(a[0]))
        return 0
      case 'subscribed':
        return this.conn && this.subscribed ? 1 : 0
      case 'notify':
        if (!this.conn || !this.subscribed) return 0
        if (this.queue.length >= 4) {
          this.dropped++
          return 0
        }
        this.queue.push(Math.round(Number(a[0])))
        return 1
    }
    throw extError('ext_key', line, { name: `Ble.${name}` })
  }

  private connect(t: number): void {
    this.conn = true
    this.sessionFlag = true
    this.sessions++
    this.subscribed = false
    this.queue = []
    this.subAt = t + 0.1
  }
  private subAt = -1

  private update(t: number): void {
    // discovery
    if (this.foundAt < 0 && this.begun && t >= 0.2 && this.advBytes() <= 31 && this.serviceOk()) {
      this.foundAt = t
      this.connAt = t + 0.1
    }
    if (this.connAt > 0 && t >= this.connAt && !this.conn && this.sessions === 0) this.connect(t)
    if (this.conn && this.subAt > 0 && t >= this.subAt && this.charOk()) {
      this.subscribed = true
      this.subAt = -1
    }
    // scenario events
    while (this.nextEvent < this.events.length && this.events[this.nextEvent][0] <= t + 1e-9) {
      const e = this.events[this.nextEvent++]
      if (this.conn && this.writes > 0) this.cmdErr = Math.max(this.cmdErr, Math.abs(this.drive - this.lastCmd))
      if (e[1] === 'write' && this.conn && this.charOk()) {
        const v = e[2] as number
        this.bytes = [v & 255]
        this.writeFlag = true
        this.writes++
        this.lastCmd = Math.max(-100, Math.min(100, v))
        if (this.reconnAt >= 0) this.wroteSince = true
      } else if (e[1] === 'drop' && this.conn) {
        this.conn = false
        this.subscribed = false
        this.queue = []
        this.dropAt = t
        this.zeroDelay = this.drive === 0 ? 0 : -1
        if (this.drive === 0) this.zeroDelays.push(0)
      } else if (e[1] === 'reconnect' && !this.conn && this.sessions > 0) {
        this.connect(t)
        this.reconnAt = t
        this.wroteSince = false
        this.lastCmd = 0
      } else if (e[1] === 'read' && this.conn && this.serviceOk() && (this.props & 1)) {
        this.readErr = Math.max(this.readErr, Math.abs(this.value - this.drive))
      } else if (e[1] === 'read') {
        this.readErr = 999
      }
    }
    // notifications: one per 30 ms connection event
    if (this.conn && Math.floor(t / 0.03) !== Math.floor((t - 0.01) / 0.03) && this.queue.length) {
      const v = this.queue.shift() as number
      this.phoneSees = v
      this.received.push(t)
    }
  }
  private connAt = -1

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.update(next)
    if (this.host) this.host.advance(next)
    this.t = next
    // after a drop: how long until the drive is at rest
    if (this.dropAt >= 0 && this.zeroDelay < 0 && this.drive === 0) {
      this.zeroDelay = round((next - this.dropAt) * 1000, 0)
      this.zeroDelays.push(this.zeroDelay)
    }
    if (this.dropAt >= 0 && this.conn && this.zeroDelay < 0) {
      this.zeroDelays.push(99999)
      this.zeroDelay = 99999
    }
    // after a reconnect, before the first new write, the drive must rest
    if (this.reconnAt >= 0 && !this.wroteSince && this.conn && this.drive !== 0) this.staleMs += 10
    this.rec.sample('drive', next, this.drive)
    this.rec.sample('phone', next, this.phoneSees ?? 0)
    if (this.host?.error || next >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    // the phone
    items.push(sk.rect(20, 20, 110, 190, { fill: 'panel', c: 'ink', r: 12 }), sk.text(75, 42, '@phone', { anchor: 'middle', size: 11, bold: true }))
    const status = !this.begun ? '@noAdv' : this.foundAt < 0 ? '@scanning' : this.conn ? (this.subscribed ? '@subscribed' : '@connected') : '@lost'
    items.push(sk.text(75, 62, status, { anchor: 'middle', size: 10, c: this.conn ? 'ok' : 'warn' }))
    items.push(sk.circle(75, 120, 34, { c: 'muted', sw: 2 }), sk.circle(75 + (this.lastCmd / 100) * 30, 120, 10, { fill: 'accent', c: 'ink' }))
    items.push(sk.text(75, 176, { t: '@sees', post: ` ${this.phoneSees ?? '—'}` }, { anchor: 'middle', size: 10, mono: true }))
    // the link
    items.push(sk.line(132, 110, 300, 110, { c: this.conn ? 'ok' : 'bad', w: 2, dash: !this.conn }))
    items.push(sk.text(216, 100, `${this.name || '—'}  ${this.svc || '----'}/${this.chr || '----'}`, { anchor: 'middle', size: 10, mono: true }))
    items.push(sk.text(216, 128, { t: '@adv', post: ` ${this.advBytes()}/31 B` }, { anchor: 'middle', size: 10, c: this.advBytes() > 31 ? 'bad' : 'muted' }))
    // the board and the drive
    items.push(sk.rect(300, 60, 110, 100, { fill: 'panel', c: 'ink', r: 6 }), sk.text(355, 80, CHIPS[this.chip].name, { anchor: 'middle', size: 10, bold: true }))
    items.push(sk.text(355, 100, this.noBle ? '@noBle' : `BLE ${CHIPS[this.chip].ble}`, { anchor: 'middle', size: 10, c: this.noBle ? 'bad' : 'muted' }))
    items.push(sk.rect(430, 100 - Math.max(0, this.drive) * 0.8, 40, Math.abs(this.drive) * 0.8, { fill: this.drive >= 0 ? 'ok' : 'warn', c: 'none' }))
    items.push(sk.line(425, 100, 475, 100, { c: 'ink' }), sk.text(450, 200, { t: '@drive', post: ` ${this.drive}` }, { anchor: 'middle', size: 11, mono: true }))
    return { t: this.t, line: this.host?.line ?? 0, sk: { w: 500, h: 220, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    this.host?.flush()
    const conn = this.received.length
    let gap = 0
    for (let i = 1; i < this.received.length; i++) gap = Math.max(gap, this.received[i] - this.received[i - 1])
    const subTime = this.received.length > 1 ? this.received[this.received.length - 1] - this.received[0] : 0
    const zd = this.zeroDelays.length ? Math.max(...this.zeroDelays) : this.dropAt >= 0 ? 99999 : 0
    const metrics = {
      bleOk: CHIPS[this.chip].ble !== '' && !this.noBle,
      cores: CHIPS[this.chip].cores,
      classic: CHIPS[this.chip].classic,
      advBytes: this.advBytes(),
      found: this.foundAt >= 0,
      connected: this.sessions > 0,
      serviceOk: this.sessions > 0 && this.serviceOk(),
      charOk: this.sessions > 0 && this.charOk(),
      writes: this.writes,
      drive: this.drive,
      driveOk: Math.max(this.cmdErr, Math.abs(this.drive - this.lastCmd)) <= 2,
      outOfRange: this.outOfRange,
      maxJump: this.maxJump,
      zeroDelay: zd,
      zeroOk: zd <= this.deadline + 40,
      staleMs: this.staleMs,
      readErr: this.readErr,
      notified: conn,
      notifyRate: subTime > 0 ? round((conn - 1) / subTime, 1) : 0,
      notifyGap: round(gap * 1000, 0),
      dropped: this.dropped,
    }
    const truth = { deadline: this.deadline, advMax: 31, expect: this.lastCmd, sessions: this.sessions }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host?.log ?? [], error: this.host?.error ?? null }
  }
}

export const bleScene: SceneDef = { kind: 'ble', sketch: true, create: (ctx: SceneContext) => new BleRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
