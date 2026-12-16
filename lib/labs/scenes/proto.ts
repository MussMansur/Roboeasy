/**
 * A03 "Protocols and diagnostics": an Arduino Uno talks to a terminal over
 * UART and to virtual instruments over I²C and SPI.
 *
 * UART: the terminal sends `packets` (pieces of text) at given moments at
 * `baud`; a sketch that opened Serial at another speed receives garbage.
 * The workshop protocol (stated in the lessons), one command per line:
 *   PING → PONG;  SET n (integer 0…100) → OK n, the fan PWM on D9 = n;
 *   SET out of range → ERR 2;  SET with a non-number → ERR 3;
 *   GET → VAL n;  GET k (instrument 1 or 2) → T<k> <°C> or ERR 4;  else ERR 1.
 * The scene computes the expected replies itself and compares them with
 * what the sketch printed.
 *
 * I²C (library `Wire`): thermometers at `i2c` addresses; register 0 holds the
 * temperature ×10 as two bytes (high first), register 0x0F the ID. Without
 * pull-ups the bus does not work; the internal pull-ups of A4/A5
 * (INPUT_PULLUP) are enough only at 100 kHz. An instrument may be absent for
 * a while (`off`).
 *
 * SPI (library `SPI`): devices answer `transfer` with their ID while their CS
 * pin is LOW; two selected devices at once fight on MISO (0x00).
 */

import type { HardwareExt } from '../../electronics/interpreter'
import { ArduinoHost } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export interface I2cDev {
  addr: number
  temp: number
  id?: number
  /** Absent in [from, to) s. */
  off?: [number, number]
}

export interface ProtoParams {
  packets?: [number, string][]
  baud?: number
  i2c?: I2cDev[]
  /** External pull-up resistors on SDA/SCL. */
  pullups?: boolean
  spi?: { cs: number; id: number }[]
  duration?: number
  /** Range of SET (default 0…100). */
  max?: number
}

const FAN = 9
const SDA = 18
const SCL = 19

export function expectedReplies(p: ProtoParams): { replies: string[]; state: number; at: number[] } {
  const replies: string[] = []
  const at: number[] = []
  let state = 0
  let buf = ''
  const max = p.max ?? 100
  const dev = (k: number) => p.i2c?.[k - 1]
  for (const [t, data] of [...(p.packets ?? [])].sort((a, b) => a[0] - b[0])) {
    for (const ch of data) {
      if (ch !== '\n') {
        buf += ch
        continue
      }
      const cmd = buf.trim()
      buf = ''
      at.push(t)
      let m: RegExpMatchArray | null
      if (cmd === 'PING') replies.push('PONG')
      else if ((m = cmd.match(/^SET (.*)$/))) {
        if (!/^-?\d+$/.test(m[1])) replies.push('ERR 3')
        else if (Number(m[1]) < 0 || Number(m[1]) > max) replies.push('ERR 2')
        else {
          state = Number(m[1])
          replies.push(`OK ${state}`)
        }
      } else if (cmd === 'GET') replies.push(`VAL ${state}`)
      else if ((m = cmd.match(/^GET ([12])$/))) {
        const d = dev(Number(m[1]))
        const off = d?.off && t >= d.off[0] && t < d.off[1]
        replies.push(d && !off ? `T${m[1]} ${d.temp.toFixed(1)}` : 'ERR 4')
      } else replies.push('ERR 1')
    }
  }
  return { replies, state, at }
}

class ProtoRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly p: ProtoParams
  private readonly duration: number
  private readonly queue: [number, string][]
  private baudSketch = 0
  private fan = -1
  private fanWrites = 0
  private readonly pinModes = new Map<number, number>()
  private readonly pins = new Map<number, number>()
  private clock = 100000
  private txAddr = -1
  private txBytes: number[] = []
  private readonly pointer = new Map<number, number>()
  private rxBuf: number[] = []
  private nacks = 0
  private conflicts = 0
  private readonly rxLog: { t: number; text: string }[] = []

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as ProtoParams
    this.duration = this.p.duration ?? 5
    this.queue = [...(this.p.packets ?? [])].sort((a, b) => a[0] - b[0])
    const ext: HardwareExt = {
      objects: {
        Wire: { begin: [0, 1, 'void'], beginTransmission: [1, 1, 'void'], write: [1, 1, 'int'], endTransmission: [0, 1, 'int'], requestFrom: [2, 3, 'int'], available: [0, 0, 'int'], read: [0, 0, 'int'], setClock: [1, 1, 'void'] },
        SPI: { begin: [0, 0, 'void'], transfer: [1, 1, 'int'], end: [0, 0, 'void'] },
      },
      call: (object, name, args) => this.call(object, name, args),
    }
    this.host = new ArduinoHost(
      text(cfg.program),
      'uno',
      {
        ext,
        serialBegin: (b) => {
          this.baudSketch = b
        },
        pinMode: (pin, m) => {
          this.pinModes.set(pin, m)
        },
        digitalWrite: (pin, v) => {
          this.pins.set(pin, v ? 1 : 0)
        },
        analogWrite: (pin, v) => {
          if (pin !== FAN) return
          this.fanWrites++
          this.fan = v
        },
      },
      seed,
    )
    this.rec.add('fan', '', 0.01)
  }

  private alive(d: I2cDev): boolean {
    return !(d.off && this.host.now >= d.off[0] && this.host.now < d.off[1])
  }
  private busOk(): boolean {
    if (this.p.pullups ?? true) return true
    const internal = this.pinModes.get(SDA) === 2 && this.pinModes.get(SCL) === 2
    return internal && this.clock <= 100000
  }
  private dev(addr: number): I2cDev | undefined {
    const d = (this.p.i2c ?? []).find((x) => x.addr === addr)
    return d && this.alive(d) && this.busOk() ? d : undefined
  }
  private register(d: I2cDev, reg: number): number[] {
    if (reg === 0x0f) return [d.id ?? 0xa3]
    const raw = Math.round(d.temp * 10)
    return [(raw >> 8) & 0xff, raw & 0xff]
  }

  private call(object: string | null, name: string, args: (number | string)[]): number | string {
    const a = args.map(Number)
    if (object === 'Wire') {
      switch (name) {
        case 'begin':
          return 0
        case 'setClock':
          this.clock = a[0]
          return 0
        case 'beginTransmission':
          this.txAddr = a[0]
          this.txBytes = []
          return 0
        case 'write':
          this.txBytes.push(a[0] & 0xff)
          return 1
        case 'endTransmission': {
          const d = this.dev(this.txAddr)
          if (!d) {
            this.nacks++
            return this.busOk() ? 2 : 4
          }
          if (this.txBytes.length) this.pointer.set(d.addr, this.txBytes[0])
          return 0
        }
        case 'requestFrom': {
          const d = this.dev(a[0])
          if (!d) {
            this.nacks++
            this.rxBuf = []
            return 0
          }
          const bytes = this.register(d, this.pointer.get(d.addr) ?? 0)
          this.rxBuf = Array.from({ length: a[1] }, (_, i) => bytes[i] ?? 0xff)
          return this.rxBuf.length
        }
        case 'available':
          return this.rxBuf.length
        case 'read':
          return this.rxBuf.length ? (this.rxBuf.shift() as number) : -1
      }
    }
    if (object === 'SPI') {
      if (name !== 'transfer') return 0
      const sel = (this.p.spi ?? []).filter((d) => (this.pins.get(d.cs) ?? 0) === 0)
      if (sel.length > 1) {
        this.conflicts++
        return 0
      }
      return sel.length ? sel[0].id : 0xff
    }
    return 0
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    while (this.queue.length && this.queue[0][0] <= next) {
      const [t, data] = this.queue.shift() as [number, string]
      const baud = this.p.baud ?? 9600
      const ok = this.baudSketch === baud
      const got = ok ? data : Array.from(data, (c, i) => String.fromCharCode(0x80 + ((c.charCodeAt(0) * 7 + i * 13) % 120))).join('')
      this.host.advance(t)
      this.host.send(got)
      this.rxLog.push({ t, text: data })
    }
    this.host.advance(next)
    this.t = next
    this.rec.sample('fan', this.t, this.fan < 0 ? 0 : this.fan)
    if (this.host.error || this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    items.push(sk.rect(20, 40, 170, 190, { c: 'ink', fill: 'panel', r: 8, sw: 2 }), sk.text(105, 30, '@terminal', { anchor: 'middle', size: 11, c: 'muted' }))
    const sent = this.rxLog.slice(-6)
    sent.forEach((r, i) => items.push(sk.text(30, 62 + i * 18, `> ${r.text.replace(/\r/g, '\\r').replace(/\n/g, '\\n')}`, { mono: true, size: 11 })))
    const out = this.host.log.slice(-4)
    out.forEach((l, i) => items.push(sk.text(30, 175 + i * 16, `< ${l.text.slice(0, 18)}`, { mono: true, size: 11, c: 'accent' })))
    items.push(sk.rect(250, 80, 130, 110, { c: 'ink', fill: 'c', r: 8, sw: 2, o: 0.9 }), sk.text(315, 110, 'Uno R3', { anchor: 'middle', bold: true }))
    items.push(sk.arrow(190, 120, 250, 120, { c: 'ink', w: 2 }), sk.text(220, 110, 'RX', { anchor: 'middle', size: 10 }))
    items.push(sk.text(315, 160, { t: '@fan', post: ` ${this.fan < 0 ? '—' : this.fan}` }, { anchor: 'middle', size: 12 }))
    const devs = this.p.i2c ?? []
    devs.forEach((d, i) => {
      const y = 60 + i * 70
      const on = this.alive(d)
      items.push(sk.rect(450, y, 150, 50, { c: 'ink', fill: on ? 'bg' : 'panel', r: 6, sw: 2, dash: !on }), sk.text(525, y + 20, `I²C 0x${d.addr.toString(16).toUpperCase()}`, { anchor: 'middle', size: 12, bold: true }), sk.text(525, y + 38, on ? { n: d.temp, d: 1, u: 'degC' } : '@absent', { anchor: 'middle', size: 11, c: on ? 'ink' : 'bad' }))
      items.push(sk.line(380, 130, 450, y + 25, { c: this.busOk() ? 'b' : 'bad', w: 2, dash: !this.busOk() }))
    })
    ;(this.p.spi ?? []).forEach((d, i) => {
      const y = 200 + i * 30
      const sel = (this.pins.get(d.cs) ?? 0) === 0
      items.push(sk.rect(450, y, 150, 24, { c: 'ink', fill: sel ? 'warn' : 'bg', r: 4, sw: 1.5 }), sk.text(525, y + 16, `SPI CS D${d.cs}${sel ? ' ●' : ''}`, { anchor: 'middle', size: 11 }))
    })
    if (!devs.length && !(this.p.spi ?? []).length) items.push(sk.rect(450, 90, 150, 70, { c: 'ink', fill: 'bg', r: 6, sw: 2 }), sk.text(525, 130, '@fanName', { anchor: 'middle', size: 12 }))
    return {
      t: this.t,
      line: this.host.line,
      sk: { w: 640, h: 270, items },
      aria: '@scene',
      out: [
        { k: '@fan', v: { n: this.fan < 0 ? 0 : this.fan, d: 0 } },
        { k: '@nacks', v: { n: this.nacks, d: 0 } },
      ],
    }
  }

  finish() {
    this.host.flush()
    const lines = this.host.log.map((l) => l.text.trim()).filter((s) => s.length)
    const exp = expectedReplies(this.p)
    const lastEol = exp.at[0]
    const devs = this.p.i2c ?? []
    const tempLines = (d: I2cDev | undefined, after = 0) =>
      d ? this.host.log.filter((l) => l.t / 1000 >= after && l.text.includes(d.temp.toFixed(1))).length : 0
    const dropAt = devs.find((d) => d.off)?.off?.[0] ?? 0
    const firstSpace = lines.length ? lines.join('|') : ''
    const nums = lines.map((s) => s.match(/-?\d+(\.\d+)?/)).filter((m): m is RegExpMatchArray => !!m).map((m) => Number(m[0]))
    const ids = new Set((this.p.spi ?? []).map((d) => d.id))
    const spiNums = lines.map((s) => s.match(/^[AB] (\d+)$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => Number(m[1]))
    const metrics = {
      lines: lines.length,
      spiRight: spiNums.filter((v) => ids.has(v)).length,
      spiWrong: spiNums.filter((v) => !ids.has(v)).length,
      replyLog: firstSpace.slice(0, 200),
      replyMatch: lines.join('|') === exp.replies.join('|'),
      replyCount: lines.length,
      earlyReplies: lastEol === undefined ? 0 : this.host.log.filter((l) => l.t / 1000 < lastEol - 1e-9).length,
      pong: lines.filter((s) => s === 'PONG').length,
      fan: this.fan,
      fanWrites: this.fanWrites,
      nacks: this.nacks,
      conflicts: this.conflicts,
      dev1Lines: tempLines(devs[0]),
      dev1After: tempLines(devs[0], dropAt),
      dev2Lines: tempLines(devs[1]),
      errLines: lines.filter((s) => /\bERR\b/.test(s)).length,
      lastNum: nums.length ? nums[nums.length - 1] : -1,
      firstNum: nums.length ? nums[0] : -1,
      baud: this.baudSketch,
    }
    const truth = {
      replies: exp.replies.join('|'),
      fan: exp.state,
      replyCount: exp.replies.length,
      bytes: (this.p.packets ?? []).reduce((s, [, d]) => s + d.length, 0),
      lastByte: (() => {
        const all = (this.p.packets ?? []).map(([, d]) => d).join('')
        return all.length ? all.charCodeAt(all.length - 1) : 0
      })(),
      addr: devs[0]?.addr ?? 0,
      temp: devs[0]?.temp ?? 0,
      id: devs[0]?.id ?? 0xa3,
      baud: this.p.baud ?? 9600,
    }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const protoScene: SceneDef = { kind: 'proto', sketch: true, create: (ctx: SceneContext) => new ProtoRunner(ctx.params, ctx.config, ctx.seed) }
