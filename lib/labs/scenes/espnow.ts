/**
 * E06 "ESP-NOW and coordination": two robots meet at a crossroads. Robot A
 * runs the learner's sketch on an ESP32; robot B runs the workshop firmware
 * (modelled here). The crossing zone fits one robot: before entering, a robot
 * asks the other (REQ) and waits for its application reply (OK); after
 * leaving it reports DONE. A has priority when both ask at once.
 *
 * The sketch uses a teaching ESP-NOW library:
 *
 *   Now.begin(channel)            radio on a Wi-Fi channel (1…13)
 *   Now.addPeer(mac)              the partner's MAC address
 *   Now.frame(bytes)              the size of one frame (at most 250)
 *   Now.session()                 this boot's random session number
 *   Now.send(type, seq, session)  1 = the radio got a link-level ack (send
 *                                 status), 0 = not delivered; the status says
 *                                 nothing about what the partner decided
 *   Now.available(), Now.take()   incoming frames; then
 *   Now.type(), Now.seq(), Now.sess()
 *   Robot.atLine()                1 while waiting at the stop line
 *   Robot.cross()                 drive through the zone (1.2 s)
 *   Robot.passed()                1 once after leaving the zone
 *
 * Robot B: on channel `bChannel` (it is also on the workshop Wi-Fi), MAC
 * 24:6F:28:B2:11:07. It grants A's REQ unless it is crossing (then it answers
 * after DONE); a REQ equal to the last one it granted is a retry and gets the
 * same OK again. Its own requests are repeated every 300 ms (up to 10 times);
 * with `silentGo` it crosses after 600 ms without any frame from A (the
 * mistake "silence means yes"). B sends PING every 200 ms; `bOff` windows
 * power it off, and after one it boots with a new session.
 *
 * Network scenario: `outage` windows lose everything; `lose` lists frames
 * lost by [from, type, n-th]; `late` delays the n-th frame [from, type, n, s]
 * (reordering); `dup` delivers a copy of the n-th frame again after s;
 * `stale` injects an OK at [t, seq, session] (a leftover of an earlier boot).
 */

import { ArduinoHost, extError } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import type { HardwareExt } from '../../electronics/interpreter'
import { type SkItem, sk } from '../sketch'

export const MAC_B = '24:6F:28:B2:11:07'
const ZONE_S = 1.2
const MAX_FRAME = 250

type Who = 'A' | 'B'
type Kind = 'REQ' | 'OK' | 'DONE' | 'PING'
interface Frame { at: number; from: Who; type: Kind; seq: number; sess: number; stale?: boolean }

export interface EspNowParams {
  bChannel?: number
  /** Times robot A / B reach their stop line for the first time, and the lap time. */
  aFirst?: number
  bFirst?: number
  lapA?: number
  lapB?: number
  lapsA?: number
  lapsB?: number
  outage?: [number, number][]
  bOff?: [number, number][]
  lose?: [Who, Kind, number][]
  late?: [Who, Kind, number, number][]
  dup?: [Who, Kind, number, number][]
  stale?: [number, number, number][]
  silentGo?: boolean
  duration?: number
}

const SIGS: HardwareExt['objects'] = {
  Now: {
    begin: [1, 1, 'int'],
    addPeer: [1, 1, 'int'],
    frame: [1, 1, 'void'],
    session: [0, 0, 'int'],
    send: [3, 3, 'int'],
    available: [0, 0, 'int'],
    take: [0, 0, 'int'],
    type: [0, 0, 's'],
    seq: [0, 0, 'int'],
    sess: [0, 0, 'int'],
  },
  Robot: { atLine: [0, 0, 'int'], cross: [0, 0, 'void'], passed: [0, 0, 'int'], inZone: [0, 0, 'int'] },
}

interface Car { state: 'drive' | 'line' | 'zone' | 'parked'; next: number; zoneEnd: number; passes: number; lineSince: number; maxWait: number }

class EspNowRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: Required<Omit<EspNowParams, 'late' | 'dup' | 'stale' | 'lose' | 'outage' | 'bOff'>> & EspNowParams
  // radio of A
  private ch = 0
  private peer = ''
  private frameBytes = 32
  private readonly sessA = 5173
  private inbox: Frame[] = []
  private cur: Frame | null = null
  private wire: Frame[] = []
  private counts = new Map<string, number>()
  private sent = 0
  private sendFail = 0
  // the robots
  private readonly A: Car
  private readonly B: Car
  private passedFlag = false
  // robot B's firmware
  private bState: 'idle' | 'ask' = 'idle'
  private bSeq = 0
  private bSess = 3301
  private bTries = 0
  private bSentAt = 0
  private bAskAt = 0
  private bHeardAt = -1
  private grantedA: number | null = null
  private lastGrant: [number, number] | null = null
  private owe: [number, number] | null = null
  private bPing = 0
  private bWasOff = false
  // the judge
  private aReq: [number, number] | null = null
  private okSent = new Set<string>()
  private crossNoGrant = 0
  private collisions = 0
  private overlap = 0
  private wasBoth = false

  constructor(params: Params, cfg: Config, seed: number) {
    const p = params as EspNowParams
    this.p = { bChannel: 6, aFirst: 0.5, bFirst: 0.8, lapA: 2.5, lapB: 2.5, lapsA: 2, lapsB: 2, silentGo: false, duration: 8, ...p }
    this.A = { state: 'drive', next: this.p.aFirst, zoneEnd: 0, passes: 0, lineSince: 0, maxWait: 0 }
    this.B = { state: 'drive', next: this.p.bFirst, zoneEnd: 0, passes: 0, lineSince: 0, maxWait: 0 }
    const ext: HardwareExt = { objects: SIGS, call: (o, n, a, l) => this.call(o, n, a, l) }
    this.host = new ArduinoHost(text(cfg.program), 'esp32', { ext }, seed)
    this.rec.add('zoneA', '', 0.01)
    this.rec.add('zoneB', '', 0.01)
    for (const [a, b] of this.p.outage ?? []) {
      this.rec.event({ t: a, kind: 'link-off', src: 'scenario' })
      this.rec.event({ t: b, kind: 'link-on', src: 'scenario' })
    }
  }

  private linkUp(t: number) {
    return !(this.p.outage ?? []).some(([a, b]) => t >= a && t < b)
  }
  private bOn(t: number) {
    return !(this.p.bOff ?? []).some(([a, b]) => t >= a && t < b)
  }

  /** Puts a frame on the air, applying the scenario's losses, delays and copies. */
  private transmit(t: number, f: Omit<Frame, 'at'>): boolean {
    const key = `${f.from}${f.type}`
    const n = (this.counts.get(key) ?? 0) + 1
    this.counts.set(key, n)
    if (!this.linkUp(t)) return false
    const toB = f.from === 'A'
    if (toB && (!this.bOn(t) || this.ch !== this.p.bChannel || this.peer.toUpperCase() !== MAC_B || this.frameBytes > MAX_FRAME)) return false
    if (!toB && this.ch !== this.p.bChannel) return false
    if ((this.p.lose ?? []).some(([w, k, i]) => w === f.from && k === f.type && i === n)) return toB // a lost reply: the radio ack of the earlier frame still came
    const late = (this.p.late ?? []).find(([w, k, i]) => w === f.from && k === f.type && i === n)
    this.wire.push({ ...f, at: t + 0.005 + (late ? late[3] : 0) })
    const dup = (this.p.dup ?? []).find(([w, k, i]) => w === f.from && k === f.type && i === n)
    if (dup) this.wire.push({ ...f, at: t + dup[3] })
    return true
  }

  private call(object: string | null, name: string, a: (string | number)[], line: number): number | string {
    const t = this.t
    if (object === 'Robot') {
      switch (name) {
        case 'atLine':
          return this.A.state === 'line' ? 1 : 0
        case 'inZone':
          return this.A.state === 'zone' ? 1 : 0
        case 'passed': {
          const f = this.passedFlag
          this.passedFlag = false
          return f ? 1 : 0
        }
        case 'cross':
          if (this.A.state === 'line') {
            const k = this.aReq ? `${this.aReq[0]}/${this.aReq[1]}` : ''
            if (!this.okSent.has(k)) this.crossNoGrant++
            this.A.maxWait = Math.max(this.A.maxWait, t - this.A.lineSince)
            this.A.state = 'zone'
            this.A.zoneEnd = t + ZONE_S
          }
          return 0
      }
    }
    if (object !== 'Now') throw extError('ext_key', line, { name: `${object ?? ''}.${name}` })
    switch (name) {
      case 'begin':
        this.ch = Number(a[0]) | 0
        return 1
      case 'addPeer':
        this.peer = String(a[0])
        return 1
      case 'frame':
        this.frameBytes = Number(a[0]) | 0
        return 0
      case 'session':
        return this.sessA
      case 'send': {
        const type = String(a[0]) as Kind
        const seq = Number(a[1]) | 0
        const sess = Number(a[2]) | 0
        this.sent++
        if (type === 'REQ') this.aReq = [seq, sess]
        const ok = this.ch >= 1 && this.peer !== '' ? this.transmit(t, { from: 'A', type, seq, sess }) : false
        if (!ok) this.sendFail++
        return ok ? 1 : 0
      }
      case 'available':
        return this.inbox.length ? 1 : 0
      case 'take':
        this.cur = this.inbox.shift() ?? null
        return this.cur ? 1 : 0
      case 'type':
        return this.cur?.type ?? ''
      case 'seq':
        return this.cur?.seq ?? 0
      case 'sess':
        return this.cur?.sess ?? 0
    }
    throw extError('ext_key', line, { name: `Now.${name}` })
  }

  private bSend(t: number, type: Kind, seq: number, sess: number) {
    if (type === 'OK') this.okSent.add(`${seq}/${sess}`)
    this.transmit(t, { from: 'B', type, seq, sess })
  }

  /** Robot B's firmware handles a frame from A. */
  private bReceive(t: number, f: Frame) {
    this.bHeardAt = t
    if (f.type === 'REQ') {
      if (this.lastGrant && this.lastGrant[0] === f.seq && this.lastGrant[1] === f.sess) return this.bSend(t, 'OK', f.seq, f.sess)
      if (this.B.state === 'zone') {
        this.owe = [f.seq, f.sess]
        return
      }
      this.grantedA = f.seq
      this.lastGrant = [f.seq, f.sess]
      this.bSend(t, 'OK', f.seq, f.sess)
    } else if (f.type === 'OK') {
      if (this.bState === 'ask' && f.seq === this.bSeq && f.sess === this.bSess && this.grantedA === null) this.bEnter(t)
    } else if (f.type === 'DONE') {
      if (this.grantedA !== null && f.seq === this.grantedA && this.lastGrant && f.sess === this.lastGrant[1]) this.grantedA = null
    }
  }

  private bEnter(t: number) {
    this.bState = 'idle'
    this.B.maxWait = Math.max(this.B.maxWait, t - this.B.lineSince)
    this.B.state = 'zone'
    this.B.zoneEnd = t + ZONE_S
  }

  private update(t: number) {
    // deliver frames
    const due = this.wire.filter((f) => f.at <= t + 1e-9)
    this.wire = this.wire.filter((f) => f.at > t + 1e-9)
    for (const [ts, seq, sess] of this.p.stale ?? []) if (Math.abs(ts - t) < 0.005) due.push({ at: t, from: 'B', type: 'OK', seq, sess, stale: true })
    for (const f of due) {
      if (f.from === 'A') {
        if (this.bOn(t)) this.bReceive(t, f)
      } else if (this.ch === this.p.bChannel) this.inbox.push(f)
    }
    // robot A's body
    const A = this.A
    if (A.state === 'drive' && t >= A.next) {
      A.state = 'line'
      A.lineSince = t
    }
    if (A.state === 'zone' && t >= A.zoneEnd) {
      A.passes++
      this.passedFlag = true
      A.state = A.passes >= this.p.lapsA ? 'parked' : 'drive'
      A.next = t + this.p.lapA
    }
    // robot B: body and firmware
    const B = this.B
    if (!this.bOn(t)) {
      this.bWasOff = true
      return
    }
    if (this.bWasOff) {
      // a fresh boot: new session, nothing remembered
      this.bWasOff = false
      this.bSess += 17
      this.bState = 'idle'
      this.grantedA = null
      this.lastGrant = null
      this.owe = null
      if (B.state === 'line') B.lineSince = t
    }
    if (t - this.bPing >= 0.2 - 1e-9) {
      this.bPing = t
      this.bSend(t, 'PING', 0, this.bSess)
    }
    if (B.state === 'drive' && t >= B.next) {
      B.state = 'line'
      B.lineSince = t
    }
    if (B.state === 'line' && this.bState === 'idle' && this.grantedA === null) {
      this.bState = 'ask'
      this.bSeq++
      this.bTries = 1
      this.bSentAt = t
      this.bAskAt = t
      this.bSend(t, 'REQ', this.bSeq, this.bSess)
    }
    if (this.bState === 'ask') {
      if (this.p.silentGo && t - this.bAskAt >= 0.6 && this.bHeardAt < this.bAskAt) this.bEnter(t)
      else if (t - this.bSentAt >= 0.3 - 1e-9 && this.bTries < 10) {
        this.bTries++
        this.bSentAt = t
        this.bSend(t, 'REQ', this.bSeq, this.bSess)
      }
    }
    if (B.state === 'zone' && t >= B.zoneEnd) {
      B.passes++
      B.state = B.passes >= this.p.lapsB ? 'parked' : 'drive'
      B.next = t + this.p.lapB
      this.bSend(t, 'DONE', this.bSeq, this.bSess)
      if (this.owe) {
        this.grantedA = this.owe[0]
        this.lastGrant = this.owe
        this.bSend(t, 'OK', this.owe[0], this.owe[1])
        this.owe = null
      }
    }
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.t = next
    this.update(next)
    this.host.advance(next)
    const both = this.A.state === 'zone' && this.B.state === 'zone'
    if (both) {
      this.overlap += 10
      if (!this.wasBoth) {
        this.collisions++
        this.rec.event({ t: next, kind: 'collision', src: 'model' })
      }
    }
    this.wasBoth = both
    this.rec.sample('zoneA', next, this.A.state === 'zone' ? 1 : 0)
    this.rec.sample('zoneB', next, this.B.state === 'zone' ? 1 : 0)
    if (this.host.error || next >= this.p.duration - 1e-9) this.done = true
  }

  private carXY(c: Car, horiz: boolean): [number, number] {
    const pos = c.state === 'zone' ? 0 + (1 - (c.zoneEnd - this.t) / ZONE_S) * 70 : c.state === 'line' ? -45 : c.state === 'parked' ? 110 : -45 - Math.min(80, Math.max(0, c.next - this.t) * 40)
    return horiz ? [250 + pos - 35, 120] : [250, 120 + pos - 35]
  }

  frame() {
    const items: SkItem[] = []
    items.push(sk.rect(30, 100, 440, 40, { fill: 'muted', c: 'none', o: 0.25 }), sk.rect(230, 10, 40, 200, { fill: 'muted', c: 'none', o: 0.25 }))
    items.push(sk.rect(230, 100, 40, 40, { fill: this.collisions ? 'bad' : 'accent', c: 'ink', o: 0.35 }), sk.text(250, 160, '@zone', { anchor: 'middle', size: 9 }))
    const [ax, ay] = this.carXY(this.A, true)
    const [bx, by] = this.carXY(this.B, false)
    items.push(sk.rect(ax - 12, ay - 8, 24, 16, { fill: 'ok', c: 'ink', r: 3 }), sk.text(ax, ay + 4, 'A', { anchor: 'middle', size: 10, bold: true }))
    items.push(sk.rect(bx - 8, by - 12, 16, 24, { fill: 'warn', c: 'ink', r: 3 }), sk.text(bx, by + 4, 'B', { anchor: 'middle', size: 10, bold: true }))
    items.push(sk.text(30, 30, { t: '@passes', post: ` A ${this.A.passes}/${this.p.lapsA} · B ${this.B.passes}/${this.p.lapsB}` }, { size: 10 }))
    items.push(sk.text(30, 46, { t: '@link', post: ` ${this.linkUp(this.t) ? 'on' : 'off'} · ch A ${this.ch || '—'} / B ${this.p.bChannel}` }, { size: 10, c: this.linkUp(this.t) ? 'muted' : 'bad' }))
    items.push(sk.text(30, 200, { t: '@sent', post: ` ${this.sent} · ✗ ${this.sendFail}` }, { size: 10, mono: true }))
    if (this.collisions) items.push(sk.text(470, 30, '@crash', { anchor: 'end', size: 12, bold: true, c: 'bad' }))
    return { t: this.t, line: this.host.line, sk: { w: 500, h: 220, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    this.host.flush()
    const said = this.host.log.some((l) => /peer lost/i.test(l.text))
    // the dispatcher's count of B's crossings: the last 'B passed: N' line
    const counts = this.host.log.map((l) => /B passed:\s*(-?\d+)/.exec(l.text)).filter((m) => m)
    const shown = counts.length ? Number(counts[counts.length - 1]?.[1]) : 0
    const metrics = {
      collisions: this.collisions,
      overlapMs: this.overlap,
      safe: this.collisions === 0,
      aPasses: this.A.passes,
      bPasses: this.B.passes,
      bothDone: this.A.passes >= this.p.lapsA && this.B.passes >= this.p.lapsB,
      crossNoGrant: this.crossNoGrant,
      sent: this.sent,
      sendFail: this.sendFail,
      frameBytes: this.frameBytes,
      chOk: this.ch === this.p.bChannel,
      peerOk: this.peer.toUpperCase() === MAC_B,
      waitA: round(this.A.maxWait, 2),
      saidLost: said,
      bShown: shown,
      countOk: shown === this.B.passes,
    }
    const truth = { lapsA: this.p.lapsA, lapsB: this.p.lapsB, bChannel: this.p.bChannel, maxFrame: MAX_FRAME, zone: ZONE_S }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const espnowScene: SceneDef = { kind: 'espnow', sketch: true, create: (ctx: SceneContext) => new EspNowRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
