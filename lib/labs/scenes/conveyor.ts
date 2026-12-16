/**
 * A02 "Time and state machines": an Arduino Uno runs a small conveyor.
 *
 * Wiring (fixed, shown in the lesson): button START on D2 and EMERGENCY on
 * D3, both to GND with INPUT_PULLUP (pressed reads LOW); the belt driver
 * input on D9 (HIGH = belt runs), the direction input on D8 (HIGH =
 * reverse), the indicator LED on D13.
 *
 * Presses are scripted with their own contact bounce: for `bounce` ms after
 * a press and after a release the contact level jumps irregularly (a fixed
 * pattern, stable runs of 1–4 ms), then settles. The board makes about a
 * thousand loop() passes a second (a teaching speed). The clock may start
 * near the end of unsigned 32-bit millis() (`startMs`), so the overflow is
 * reached during the run.
 *
 * Everything measured comes from the moments the sketch really changed its
 * pins and read the START button (µs resolution of the board clock).
 */

import { ArduinoHost } from '../arduino'
import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import type { SkItem } from '../sketch'
import { sk } from '../sketch'

export const PIN = { BTN: 2, ESTOP: 3, REV: 8, BELT: 9, LED: 13 } as const

export interface Press {
  pin: number
  /** Press moment and duration, s. */
  t: number
  dur: number
  /** Contact bounce after the press and after the release, ms. */
  bounce?: number
}

export interface ConveyorParams {
  presses?: Press[]
  /** millis() at the start of the run. */
  startMs?: number
  duration?: number
}

/** Bounce pattern: level at millisecond `ms` of a bounce window (irregular, runs of 1–4 ms). */
function bounceLevel(seed: number, ms: number): number {
  let acc = 0
  let level = 0
  for (let k = 0; k < 1000; k++) {
    const h = Math.imul((seed * 2654435761 + k * 40503) | 0, 2246822519) >>> 0
    acc += 1 + ((h >>> 7) % 4)
    if (acc > ms) return level
    level ^= 1
  }
  return level
}

/** The level a pull-up button input reads at time t (s): 1 released, 0 pressed, jumping near the edges. */
export function buttonLevel(presses: Press[], pin: number, t: number): number {
  for (let i = 0; i < presses.length; i++) {
    const p = presses[i]
    if (p.pin !== pin) continue
    const b = (p.bounce ?? 0) / 1000
    const end = p.t + p.dur
    if (t >= p.t && t < p.t + b) return bounceLevel(i * 2 + 1, Math.floor((t - p.t) * 1000))
    if (t >= end && t < end + b) return 1 - bounceLevel(i * 2 + 2, Math.floor((t - end) * 1000))
    if (t >= p.t && t < end) return 0
  }
  return 1
}

const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** States of the lesson state machine: 0 STOP, 1 RUN, 2 PAUSE. Short press STOP→RUN, RUN→PAUSE, PAUSE→RUN; a hold ≥ 1 s → STOP. */
export function machineSeq(presses: Press[], duration: number): number[] {
  const seq: number[] = []
  let s = 0
  for (const p of presses.filter((x) => x.pin === PIN.BTN).sort((a, b) => a.t - b.t)) {
    if (p.dur >= 1 && p.t + 1 <= duration) {
      if (s !== 0) seq.push((s = 0))
    } else if (p.dur < 0.6 && p.t + p.dur <= duration) seq.push((s = s === 1 ? 2 : 1))
  }
  return seq
}

class ConveyorRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly host: ArduinoHost
  private readonly presses: Press[]
  private readonly duration: number
  private readonly startMs: number
  private readonly pins = new Map<number, number>()
  private readonly changes: { t: number; pin: number; v: number }[] = []
  private readonly reads: number[] = []
  private beltX = 0

  constructor(params: Params, cfg: Config, seed: number) {
    const p = params as ConveyorParams
    this.presses = p.presses ?? []
    this.duration = p.duration ?? 6
    this.startMs = p.startMs ?? 0
    const set = (pin: number, v: number) => {
      if ((this.pins.get(pin) ?? 0) === v) return
      this.pins.set(pin, v)
      if (this.changes.length < 20000) this.changes.push({ t: this.host.now, pin, v })
    }
    this.host = new ArduinoHost(
      text(cfg.program),
      'uno',
      {
        startUs: this.startMs * 1000,
        digitalRead: (pin) => {
          const tt = this.host.now
          if (pin === PIN.BTN && this.reads.length < 40000) this.reads.push(tt)
          if (pin === PIN.BTN || pin === PIN.ESTOP) return buttonLevel(this.presses, pin, tt)
          return this.pins.get(pin) ?? 0
        },
        digitalWrite: (pin, v) => set(pin, v ? 1 : 0),
        analogWrite: (pin, v) => set(pin, v > 127 ? 1 : 0),
      },
      seed,
    )
    for (const id of ['btn', 'estop', 'belt', 'rev', 'led']) this.rec.add(id, '', 0.01)
    for (const pr of this.presses) {
      this.rec.event({ t: pr.t, kind: pr.pin === PIN.ESTOP ? 'estop' : 'press', src: 'input', value: Math.round(pr.dur * 1000) })
      this.rec.event({ t: round(pr.t + pr.dur, 3), kind: 'release', src: 'input' })
    }
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.host.advance(next)
    const belt = this.pins.get(PIN.BELT) ?? 0
    const rev = this.pins.get(PIN.REV) ?? 0
    if (belt) this.beltX += rev ? -1.2 : 1.2
    this.t = next
    this.rec.sample('btn', this.t, 1 - buttonLevel(this.presses, PIN.BTN, this.t))
    this.rec.sample('estop', this.t, 1 - buttonLevel(this.presses, PIN.ESTOP, this.t))
    this.rec.sample('belt', this.t, belt)
    this.rec.sample('rev', this.t, rev)
    this.rec.sample('led', this.t, this.pins.get(PIN.LED) ?? 0)
    if (this.host.error || this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const belt = this.pins.get(PIN.BELT) ?? 0
    const rev = this.pins.get(PIN.REV) ?? 0
    const led = this.pins.get(PIN.LED) ?? 0
    const btn = buttonLevel(this.presses, PIN.BTN, this.t) === 0
    const estop = buttonLevel(this.presses, PIN.ESTOP, this.t) === 0
    const items: SkItem[] = [sk.rect(40, 150, 560, 40, { c: 'ink', fill: 'panel', r: 20, sw: 2 }), sk.circle(60, 170, 18, { c: 'ink', sw: 2 }), sk.circle(580, 170, 18, { c: 'ink', sw: 2 })]
    for (let i = 0; i < 6; i++) {
      const x = 80 + ((((i * 90 + this.beltX) % 540) + 540) % 540)
      if (x < 590) items.push(sk.rect(x - 18, 118, 36, 32, { c: 'ink', fill: 'b', r: 3 }))
    }
    if (belt) items.push(sk.arrow(rev ? 400 : 240, 215, rev ? 240 : 400, 215, { c: 'accent', w: 3 }))
    items.push(sk.text(320, 248, belt ? (rev ? '@backward' : '@forward') : '@stopped', { anchor: 'middle', bold: true }))
    items.push(sk.circle(80, 50, 14, { c: 'ink', fill: led ? 'warn' : 'bg', sw: 2 }), sk.text(102, 55, '@led'))
    items.push(sk.circle(260, 50, 16, { c: 'ink', fill: btn ? 'a' : 'bg', sw: 2 }), sk.text(284, 55, '@start'))
    items.push(sk.circle(460, 50, 16, { c: 'ink', fill: estop ? 'bad' : 'bg', sw: 2 }), sk.text(484, 55, '@estop'))
    const millis = Math.floor(this.startMs + this.host.now * 1000) % 4294967296
    return {
      t: this.t,
      line: this.host.line,
      sk: { w: 640, h: 270, items },
      aria: '@scene',
      out: [
        { k: '@millis', v: { n: millis, d: 0, u: 'ms' } },
        { k: '@belt', v: { t: belt ? (rev ? '@backward' : '@forward') : '@stopped' } },
        { k: '@led', v: { t: led ? '@on' : '@off' } },
      ],
    }
  }

  finish() {
    this.host.flush()
    const of = (pin: number) => this.changes.filter((c) => c.pin === pin)
    const belt = of(PIN.BELT)
    const rev = of(PIN.REV)
    const led = of(PIN.LED)
    const ms = (a: number, b: number) => (b - a) * 1000
    const gaps = led.slice(1).map((x, i) => ms(led[i].t, x.t))
    const onSpans: number[] = []
    const offSpans: number[] = []
    for (let i = 1; i < belt.length; i++) (belt[i - 1].v ? onSpans : offSpans).push(ms(belt[i - 1].t, belt[i].t))
    const estop = this.presses.find((p) => p.pin === PIN.ESTOP)
    let stopDelayMs = 0
    let beltAfterStop = false
    if (estop) {
      const before = belt.filter((x) => x.t < estop.t).pop()
      const running = before?.v === 1
      const off = belt.find((x) => x.t >= estop.t && x.v === 0)
      stopDelayMs = running ? round(off ? ms(estop.t, off.t) : ms(estop.t, this.duration), 1) : 0
      const firstOff = running ? (off?.t ?? this.duration) : estop.t
      beltAfterStop = belt.some((x) => x.t > firstOff && x.v === 1)
    }
    let readGap = 0
    for (let i = 1; i < this.reads.length; i++) readGap = Math.max(readGap, this.reads[i] - this.reads[i - 1])
    readGap = this.reads.length ? Math.max(readGap, this.reads[0], this.duration - this.reads[this.reads.length - 1]) : this.duration
    const nums = this.host.log.map((l) => l.text.match(/-?\d+/)).filter((m): m is RegExpMatchArray => !!m).map((m) => Number(m[0]))
    const seq = machineSeq(this.presses, this.duration)
    const presses = this.presses.filter((p) => p.pin === PIN.BTN && p.t + p.dur <= this.duration)
    const metrics = {
      beltToggles: belt.length,
      beltOn: (belt[belt.length - 1]?.v ?? 0) === 1,
      revToggles: rev.length,
      ledToggles: led.length,
      ledHalfMs: round(median(gaps), 1),
      ledMeanMs: round(mean(gaps), 1),
      ledMinMs: round(gaps.length ? Math.min(...gaps) : 0, 1),
      ledMaxMs: round(gaps.length ? Math.max(...gaps) : 0, 1),
      beltOnMs: round(mean(onSpans), 1),
      beltOffMs: round(mean(offSpans), 1),
      stopDelayMs,
      beltAfterStop,
      readGapMs: round(readGap * 1000, 1),
      lastPrinted: nums.length ? nums[nums.length - 1] : -1,
      printed: nums.length,
      seq: nums.slice(0, 40).join(','),
    }
    const truth = {
      presses: presses.length,
      shortPresses: presses.filter((p) => p.dur < 0.6).length,
      holds: this.presses.filter((p) => p.pin === PIN.BTN && p.dur >= 1 && p.t + 1 <= this.duration).length,
      seq: seq.join(','),
      endMillis: Math.floor(this.startMs + this.duration * 1000) % 4294967296,
    }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: this.host.log, error: this.host.error }
  }
}

export const conveyorScene: SceneDef = { kind: 'conveyor', sketch: true, create: (ctx: SceneContext) => new ConveyorRunner(ctx.params, ctx.config, ctx.seed) }
