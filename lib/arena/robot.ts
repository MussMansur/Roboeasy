/**
 * The Arduino robot of the Robo-arena: a sketch runs on a virtual Uno whose
 * pins are wired to two motors, an ultrasonic sensor, two line sensors, a
 * buzzer and an LED. Code time and the physics advance together in 5 ms
 * slices, so a sensor read sees where the robot really is.
 *
 * Wiring (fixed, as on the robot kit):
 *   D5 / D6   left motor  IA / IB (PWM)
 *   D9 / D10  right motor IA / IB (PWM)
 *   D7 / D8   ultrasonic TRIG / ECHO
 *   D2 / D4   left / right line sensor, HIGH on black (also A0 / A1, 0…1023)
 *   D12       buzzer, D13 the LED on top
 */

import { BOARDS } from '@/lib/electronics/board'
import { type Hardware, Interpreter, type PinMode } from '@/lib/electronics/interpreter'
import { CodeError } from '@/lib/electronics/lang'

import { ROBOT, type Vec, type World, blackness, circleOutOfRect, rayToCircle, rayToRect, solids } from './world'

export const PINS = { leftA: 5, leftB: 6, rightA: 9, rightB: 10, trig: 7, echo: 8, lineL: 2, lineR: 4, lineLA: 14, lineRA: 15, buzzer: 12, led: 13 } as const

const SLICE_MS = 5
const BLACK = 930
const WHITE = 70

export interface Pose {
  x: number
  y: number
  a: number
}

export interface RobotState {
  /** Virtual time, ms. */
  t: number
  pose: Pose
  /** Wheel speeds −1 … 1 after inertia. */
  left: number
  right: number
  /** How far each wheel has turned, radians (for drawing). */
  wheelL: number
  wheelR: number
  led: boolean
  tone: number
  /** Last ultrasonic reading, cm (null before the first). */
  sonar: number | null
  lineL: boolean
  lineR: boolean
  cubes: Vec[]
  /** Times the robot drove into something. */
  bumps: number
  /** Touching a wall right now. */
  touching: boolean
  /** Robot speed, cm/s. */
  speed: number
}

/** The Uno that drives the robot (the Hardware the interpreter talks to). */
class RobotBoard implements Hardware {
  now = 0
  deadline = 0
  readonly boardId = 'uno'
  readonly intBits = 16 as const
  readonly constants = BOARDS.uno.constants
  readonly mode: PinMode[] = Array(20).fill(0)
  readonly level: number[] = Array(20).fill(0)
  /** PWM share per pin, or -1 for plain HIGH/LOW. */
  readonly pwm: number[] = Array(20).fill(-1)
  private trigAt = -Infinity
  toneFreq = 0
  private toneEnd = Infinity
  serialBegun = false
  serialOut = ''
  private serialIn = ''
  lastSonar: number | null = null

  constructor(
    private readonly sense: {
      sonar: () => number
      line: (side: 'l' | 'r') => number
    },
    private readonly rand: () => number,
  ) {}

  validPin(pin: number) {
    return pin >= 0 && pin < 20
  }
  analogPin(n: number) {
    return BOARDS.uno.analogPin(n)
  }
  pinMode(pin: number, mode: PinMode) {
    this.mode[pin] = mode
  }
  digitalWrite(pin: number, value: number) {
    if (this.mode[pin] !== 1) {
      this.mode[pin] = value ? 2 : 0
      return
    }
    this.pwm[pin] = -1
    if (value && !this.level[pin] && pin === PINS.trig) this.trigAt = this.now
    this.level[pin] = value ? 1 : 0
  }
  digitalRead(pin: number): number {
    if (this.mode[pin] === 1) return this.level[pin]
    if (pin === PINS.lineL || pin === PINS.lineLA) return this.sense.line('l') > 0.5 ? 1 : 0
    if (pin === PINS.lineR || pin === PINS.lineRA) return this.sense.line('r') > 0.5 ? 1 : 0
    // Nothing is wired here: a pull-up reads HIGH, a floating pin reads noise.
    return this.mode[pin] === 2 ? 1 : this.rand() > 0.5 ? 1 : 0
  }
  analogRead(pin: number): number {
    const noise = Math.round((this.rand() - 0.5) * 16)
    if (pin === PINS.lineLA || pin === PINS.lineL) return Math.max(0, Math.min(1023, Math.round(WHITE + (BLACK - WHITE) * this.sense.line('l')) + noise))
    if (pin === PINS.lineRA || pin === PINS.lineR) return Math.max(0, Math.min(1023, Math.round(WHITE + (BLACK - WHITE) * this.sense.line('r')) + noise))
    return Math.round(400 + this.rand() * 200)
  }
  analogWrite(pin: number, value: number) {
    this.mode[pin] = 1
    const v = Math.max(0, Math.min(255, Math.trunc(value)))
    if (v === 0 || v === 255) {
      this.pwm[pin] = -1
      this.level[pin] = v ? 1 : 0
    } else this.pwm[pin] = v / 255
  }
  tone(pin: number, frequency: number, durationMs?: number) {
    if (pin !== PINS.buzzer) return
    this.toneFreq = Math.max(31, Math.min(20000, frequency))
    this.toneEnd = durationMs ? this.now + durationMs * 1000 : Infinity
  }
  noTone(pin: number) {
    if (pin === PINS.buzzer) this.toneFreq = 0
  }
  updateTone() {
    if (this.toneFreq && this.now >= this.toneEnd) this.toneFreq = 0
  }
  pulseIn(pin: number, level: number, timeoutUs: number) {
    if (pin !== PINS.echo || level !== 1 || this.now - this.trigAt > 100_000) return { us: 0, waited: timeoutUs }
    this.trigAt = -Infinity
    const cm = this.sense.sonar()
    this.lastSonar = cm > 400 ? null : Math.round(cm)
    const us = cm > 400 ? 38_000 : Math.round(cm * 58.3 + (this.rand() - 0.5) * 20)
    if (us > timeoutUs) return { us: 0, waited: timeoutUs }
    return { us, waited: 470 + us }
  }
  serialBegin() {
    this.serialBegun = true
  }
  serialWrite(text: string) {
    if (this.serialBegun) this.serialOut += text
  }
  serialAvailable() {
    return this.serialIn.length
  }
  serialRead() {
    if (!this.serialIn) return -1
    const c = this.serialIn.charCodeAt(0)
    this.serialIn = this.serialIn.slice(1)
    return c
  }
  serialPeek() {
    return this.serialIn ? this.serialIn.charCodeAt(0) : -1
  }
  send(text: string) {
    this.serialIn += text
  }
  servoAttach() {}
  servoWrite() {}
  servoDetach() {}
  lcd() {}
  dhtRead() {
    return Number.NaN
  }
  random() {
    return this.rand()
  }
  /** The share of time a pin is HIGH. */
  duty(pin: number) {
    if (this.mode[pin] !== 1) return 0
    return this.pwm[pin] >= 0 ? this.pwm[pin] : this.level[pin]
  }
}

/** A small seeded random generator, so a run can be repeated exactly. */
export function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

export type RobotStatus = { kind: 'running' } | { kind: 'error'; error: CodeError }

export class RobotSim {
  readonly board: RobotBoard
  readonly interpreter: Interpreter
  private readonly gen: Generator<void, void, void>
  status: RobotStatus = { kind: 'running' }
  private pose: Pose
  private left = 0
  private right = 0
  private wheelL = 0
  private wheelR = 0
  private cubes: Vec[]
  private bumps = 0
  private touching = false
  private speed = 0
  private readonly boxes

  constructor(
    source: string,
    readonly world: World,
    seed = 1,
  ) {
    const rand = seeded(seed)
    this.pose = { ...world.start }
    this.cubes = world.cubes.map((c) => ({ x: c.x, y: c.y }))
    this.boxes = solids(world)
    this.board = new RobotBoard({ sonar: () => this.sonar(), line: (side) => (this.lineSamples[side] ??= this.line(side)) }, rand)
    this.interpreter = new Interpreter(source, this.board)
    this.gen = this.interpreter.run()
  }

  // ── Sensors ──
  private toWorld(dx: number, dy: number): Vec {
    const { x, y, a } = this.pose
    return { x: x + dx * Math.cos(a) - dy * Math.sin(a), y: y + dx * Math.sin(a) + dy * Math.cos(a) }
  }
  // Pose and track are constant while the interpreter runs one physics slice.
  private readonly lineSamples: Record<'l' | 'r', number | undefined> = { l: undefined, r: undefined }
  private line(side: 'l' | 'r') {
    // Left is towards −y in robot coordinates (the robot faces +x, y grows to its right).
    return blackness(this.world, this.toWorld(ROBOT.lineX, side === 'l' ? -ROBOT.lineY : ROBOT.lineY))
  }
  /** The ultrasonic sensor: the nearest echo in a narrow cone in front. */
  private sonar(): number {
    const o = this.toWorld(ROBOT.sonarX, 0)
    let best = Infinity
    for (const spread of [-0.12, 0, 0.12]) {
      const a = this.pose.a + spread
      const dir = { x: Math.cos(a), y: Math.sin(a) }
      for (const r of this.boxes) best = Math.min(best, rayToRect(o, dir, r))
      for (const c of this.cubes) best = Math.min(best, rayToCircle(o, dir, c, this.cubeR()))
    }
    return best
  }
  private cubeR() {
    return this.world.cubes[0]?.s ?? 6
  }

  // ── Physics ──
  private physics(ms: number) {
    const b = this.board
    const s = ms / 1000
    const k = Math.min(1, ms / ROBOT.tauMs)
    const drive = (a: number, bb: number) => {
      const v = b.duty(a) - b.duty(bb)
      const m = Math.abs(v)
      return m <= ROBOT.deadband ? 0 : Math.sign(v) * ((m - ROBOT.deadband) / (1 - ROBOT.deadband))
    }
    this.left += (drive(PINS.leftA, PINS.leftB) - this.left) * k
    this.right += (drive(PINS.rightA, PINS.rightB) - this.right) * k
    if (Math.abs(this.left) < 1e-4) this.left = 0
    if (Math.abs(this.right) < 1e-4) this.right = 0
    const vl = this.left * ROBOT.vmax
    const vr = this.right * ROBOT.vmax
    const v = (vl + vr) / 2
    const w = (vl - vr) / ROBOT.track
    // Positive w turns towards +y (clockwise on the mat): the left wheel faster turns right.
    const before = { x: this.pose.x, y: this.pose.y }
    this.pose.a += w * s
    this.pose.x += v * Math.cos(this.pose.a) * s
    this.pose.y += v * Math.sin(this.pose.a) * s
    this.wheelL += (vl * s) / ROBOT.wheelR
    this.wheelR += (vr * s) / ROBOT.wheelR
    // Cubes are pushed; walls stop the robot.
    const cr = this.cubeR()
    for (const c of this.cubes) {
      const dx = c.x - this.pose.x
      const dy = c.y - this.pose.y
      const d = Math.hypot(dx, dy)
      const min = ROBOT.radius + cr
      if (d < min && d > 1e-6) {
        c.x += (dx / d) * (min - d)
        c.y += (dy / d) * (min - d)
      }
      for (const r of this.boxes) {
        const push = circleOutOfRect(c, cr, r)
        c.x += push.x
        c.y += push.y
      }
    }
    let hit = false
    for (const r of this.boxes) {
      const push = circleOutOfRect(this.pose, ROBOT.radius, r)
      if (push.x || push.y) {
        hit = true
        this.pose.x += push.x
        this.pose.y += push.y
      }
    }
    for (const c of this.cubes) {
      // A cube against a wall does not move: the robot stops at it.
      const dx = this.pose.x - c.x
      const dy = this.pose.y - c.y
      const d = Math.hypot(dx, dy)
      const min = ROBOT.radius + cr
      if (d < min && d > 1e-6) {
        this.pose.x += (dx / d) * (min - d)
        this.pose.y += (dy / d) * (min - d)
      }
    }
    if (hit && !this.touching) this.bumps++
    this.touching = hit
    this.speed = Math.hypot(this.pose.x - before.x, this.pose.y - before.y) / s
  }

  /** Runs `ms` of virtual time (code and physics together), at most `budgetMs` of real time. */
  step(ms: number, budgetMs = 14): RobotState {
    const b = this.board
    const start = typeof performance !== 'undefined' ? performance.now() : 0
    let done = 0
    while (done < ms) {
      const slice = Math.min(SLICE_MS, ms - done)
      if (this.status.kind === 'running') {
        this.lineSamples.l = this.lineSamples.r = undefined
        b.deadline = b.now + slice * 1000
        try {
          while (b.now < b.deadline) {
            const r = this.gen.next()
            if (r.done) break
            if (budgetMs && typeof performance !== 'undefined' && performance.now() - start > budgetMs) {
              // Out of real time: the robot waits for the code, as a busy board would.
              b.now = b.deadline
              break
            }
          }
        } catch (e) {
          if (e instanceof CodeError) this.status = { kind: 'error', error: e }
          else throw e
        }
        if (b.now < b.deadline) b.now = b.deadline
      } else b.now += slice * 1000
      b.updateTone()
      this.physics(slice)
      done += slice
    }
    return this.state()
  }

  state(): RobotState {
    const b = this.board
    return {
      t: b.now / 1000,
      pose: { ...this.pose },
      left: this.left,
      right: this.right,
      wheelL: this.wheelL,
      wheelR: this.wheelR,
      led: b.duty(PINS.led) > 0.3,
      tone: b.toneFreq,
      sonar: b.lastSonar,
      lineL: this.line('l') > 0.5,
      lineR: this.line('r') > 0.5,
      cubes: this.cubes.map((c) => ({ ...c })),
      bumps: this.bumps,
      touching: this.touching,
      speed: this.speed,
    }
  }
}
