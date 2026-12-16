/**
 * Runs an Arduino sketch (the C++ subset of lib/electronics) inside a lab
 * scene of the Arduino Uno and ESP32 modules. The scene is the board's
 * world: it answers digitalRead / analogRead, receives digitalWrite /
 * analogWrite / servo commands, feeds Serial input at its own moments and
 * offers teaching libraries (WiFi, a key-value store, a radio …) through
 * `ext`. The sketch never sees the scene's hidden facts.
 *
 * Time: the interpreter keeps a virtual clock in µs; `advance(t)` runs the
 * sketch until the clock reaches t seconds of lab time (every statement costs
 * a little, `delay` moves the clock). A scene calls it once per 10 ms tick,
 * before its own physics step.
 *
 * Errors carry the electronics error code with a `cpp_` prefix, so the lab
 * page shows the same texts as the electronics simulator.
 */

import { BOARDS, type BoardId } from '../electronics/board'
import { type HardwareExt, Interpreter, type PinMode } from '../electronics/interpreter'
import { CodeError } from '../electronics/lang'
import type { RunError } from './core'
import { rng } from './core'
import type { LogLine } from './python/runtime'

export interface ArduinoWorld {
  digitalRead?(pin: number, mode: PinMode): number
  analogRead?(pin: number): number
  digitalWrite?(pin: number, value: number): void
  analogWrite?(pin: number, value: number): void
  pinMode?(pin: number, mode: PinMode): void
  servo?(pin: number, angle: number): void
  tone?(pin: number, hz: number): void
  /** Serial.begin(baud) of the sketch. */
  serialBegin?(baud: number): void
  /** Extra names the sketch may use (WL_CONNECTED, ENC_A …). */
  constants?: Record<string, number>
  ext?: HardwareExt
  /** Board clock at the start, µs (a millis() near overflow). */
  startUs?: number
  /** Extra cost of one loop() pass, µs (default 1000: about a thousand passes a second). */
  loopUs?: number
}

const MAX_LOG = 300

export class ArduinoHost {
  readonly log: LogLine[] = []
  error: RunError | null = null
  readonly board: BoardId
  private readonly interp: Interpreter | null = null
  private readonly gen: Generator<void, void, void> | null = null
  private readonly hw: {
    now: number
    deadline: number
  }
  private serialIn: number[] = []
  private serialLine = ''
  private finished = false
  private readonly start: number
  private readonly modes = new Map<number, PinMode>()
  readonly writes: { t: number; pin: number; value: number }[] = []

  constructor(src: string, board: BoardId, private readonly world: ArduinoWorld, seed = 1) {
    this.board = board
    this.start = world.startUs ?? 0
    const profile = BOARDS[board]
    const random = rng(seed)
    const self = this
    const servoPins = new Map<number, number>()
    const hw = {
      now: world.startUs ?? 0,
      deadline: world.startUs ?? 0,
      loopUs: world.loopUs ?? 1000,
      boardId: board,
      intBits: profile.intBits,
      constants: { ...profile.constants, ...(world.constants ?? {}) },
      validPin: (p: number) => Number.isInteger(p) && p >= 0 && p < profile.pinNames.length && profile.pinNames[p] !== null,
      analogPin: (n: number) => profile.analogPin(n),
      pinMode: (p: number, m: PinMode) => {
        self.modes.set(p, m)
        world.pinMode?.(p, m)
      },
      digitalWrite: (p: number, v: number) => {
        if (self.writes.length < 4000) self.writes.push({ t: (hw.now - self.start) / 1e6, pin: p, value: v })
        world.digitalWrite?.(p, v)
      },
      digitalRead: (p: number) => (world.digitalRead ? world.digitalRead(p, self.modes.get(p) ?? 0) : self.modes.get(p) === 2 ? 1 : 0),
      analogRead: (p: number) => Math.max(0, Math.min(profile.adcMax, Math.round(world.analogRead?.(p) ?? 0))),
      analogWrite: (p: number, v: number) => world.analogWrite?.(p, v),
      tone: (p: number, hz: number) => world.tone?.(p, hz),
      noTone: (p: number) => world.tone?.(p, 0),
      pulseIn: () => ({ us: 0, waited: 1000 }),
      serialBegin: (baud: number) => world.serialBegin?.(baud),
      serialWrite: (text: string) => self.out(text),
      serialAvailable: () => self.serialIn.length,
      serialRead: () => (self.serialIn.length ? (self.serialIn.shift() as number) : -1),
      serialPeek: () => (self.serialIn.length ? self.serialIn[0] : -1),
      servoAttach: (id: number, pin: number) => {
        servoPins.set(id, pin)
      },
      servoWrite: (id: number, angle: number) => world.servo?.(servoPins.get(id) ?? -1, angle),
      servoDetach: (id: number) => {
        servoPins.delete(id)
      },
      lcd: () => {},
      dhtRead: () => Number.NaN,
      random: () => random(),
      ext: world.ext,
    }
    this.hw = hw
    try {
      this.interp = new Interpreter(src, hw)
      this.gen = this.interp.run()
    } catch (e) {
      this.fail(e)
    }
  }

  /** Line being run (for the editor), 0 before the start. */
  get line(): number {
    return this.interp?.line ?? 0
  }
  /** Virtual time of the board, s. */
  get now(): number {
    return (this.hw.now - this.start) / 1e6
  }
  get stopped(): boolean {
    return this.finished || !!this.error
  }

  /** Bytes arriving on Serial (a terminal, another device). */
  send(text: string) {
    for (const c of text) this.serialIn.push(c.charCodeAt(0) & 0xff)
  }

  /** Runs the sketch until its clock reaches `t` seconds. */
  advance(t: number) {
    if (!this.gen || this.stopped) return
    this.hw.deadline = this.start + Math.round(t * 1e6)
    let guard = 0
    try {
      while (this.hw.now < this.hw.deadline && guard++ < 100_000) {
        const r = this.gen.next()
        if (r.done) {
          this.finished = true
          break
        }
      }
    } catch (e) {
      this.fail(e)
    }
  }

  private out(text: string) {
    for (const c of text) {
      if (c === '\n') {
        this.push(this.serialLine.replace(/\r$/, ''))
        this.serialLine = ''
      } else if (this.serialLine.length < 200) this.serialLine += c
    }
  }
  private push(text: string) {
    // ms, like the Python runtime log
    if (this.log.length < MAX_LOG) this.log.push({ t: Math.round((this.hw.now - this.start) / 1000), text, line: this.interp?.line ?? 0 })
  }
  /** What is still waiting in the output buffer (no newline yet). */
  flush() {
    if (this.serialLine) this.push(this.serialLine)
    this.serialLine = ''
  }

  private fail(e: unknown) {
    if (e instanceof CodeError) this.error = { code: `cpp_${e.code}`, line: e.line, params: (e.params ?? {}) as Record<string, string | number> }
    else if (e instanceof RangeError) this.error = { code: 'cpp_too_deep', line: this.interp?.line ?? 0, params: {} }
    else throw e
  }
}

/** A runtime error raised by a scene library (bad argument …), shown like the interpreter's. */
export function extError(code: string, line: number, params: Record<string, string | number> = {}): CodeError {
  return new CodeError(code as never, line, params)
}
