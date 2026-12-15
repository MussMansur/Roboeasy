/**
 * WeDo 2.0 block programs inside lab scenes. The same blocks as the WeDo
 * lessons (lib/wedo/types), run one 10 ms tick at a time against the
 * devices a scene has. A block that needs a device the build does not have
 * (a tilt wait in a build with only a motion sensor) stops the program with
 * a child-friendly error instead of waiting forever.
 *
 * Timing follows lib/wedo/sim: a sound block takes 0.5 s, a loop round of
 * instant blocks takes one tick, waits are checked every tick.
 */

import { parseWedoProgram } from '@/lib/wedo/schema'
import type { MotionEvent, MotorDir, TiltState, WedoColor, WedoStep } from '@/lib/wedo/types'

import { DT, type RunError } from './core'

export const SOUND_SECONDS = 0.5

export interface WedoDevices {
  motor?: { set(on: boolean, power: number, dir: MotorDir): void }
  /** Motion sensor: its current state (the scene applies the near / far thresholds). */
  motion?: () => 'near' | 'far'
  tilt?: () => TiltState
  light(color: WedoColor): void
  sound(n: number): void
  display(value: string): void
}

export class WedoProgram {
  error: RunError | null = null
  finished = false
  /** Path of the block running now ("2", "1.0" …), for the highlight. */
  block: string | null = null
  readonly steps: WedoStep[]
  private gen: Generator<void, void, void>
  private motorOn = false
  private power = 8
  private dir: MotorDir = 'this'
  private screen: string | null = null
  t = 0

  constructor(
    source: string,
    private readonly dev: WedoDevices,
  ) {
    let raw: unknown = null
    try {
      raw = JSON.parse(source)
    } catch {
      raw = null
    }
    const parsed = parseWedoProgram(raw)
    this.steps = parsed.ok ? parsed.value : []
    if (!parsed.ok) {
      this.error = { code: 'wedo_json', line: 0, params: {} }
      this.finished = true
    }
    this.gen = this.exec(this.steps, '')
  }

  /** One tick of the program (call after the scene updated its sensors). */
  tick() {
    if (this.finished || this.error) return
    const r = this.gen.next()
    if (r.done) {
      this.finished = true
      this.block = null
    }
    this.t += DT
  }

  get motorRunning() {
    return this.motorOn
  }

  private fail(what: 'motor' | 'motion' | 'tilt') {
    this.error = { code: 'wedo_port', line: 0, params: { what } }
    this.finished = true
  }

  private setMotor(on: boolean) {
    this.motorOn = on
    this.dev.motor?.set(on, this.power, this.dir)
  }

  private *sleep(seconds: number): Generator<void, void, void> {
    const ticks = Math.max(1, Math.round(seconds / DT))
    for (let i = 0; i < ticks; i++) yield
  }

  private *exec(steps: WedoStep[], path: string): Generator<void, void, void> {
    for (let i = 0; i < steps.length; i++) {
      if (this.error) return
      const s = steps[i]
      const here = path ? `${path}.${i}` : `${i}`
      this.block = here
      switch (s.op) {
        case 'motor_on_for':
        case 'motor_on':
        case 'motor_off':
        case 'motor_power':
        case 'motor_direction':
          if (!this.dev.motor) return this.fail('motor')
          if (s.op === 'motor_power') {
            this.power = s.power
            if (this.motorOn) this.setMotor(true)
          } else if (s.op === 'motor_direction') {
            this.dir = s.dir
            if (this.motorOn) this.setMotor(true)
          } else if (s.op === 'motor_on') this.setMotor(true)
          else if (s.op === 'motor_off') this.setMotor(false)
          else {
            this.setMotor(true)
            yield* this.sleep(s.seconds)
            this.setMotor(false)
          }
          break
        case 'light':
          this.dev.light(s.color)
          break
        case 'sound':
          this.dev.sound(s.sound)
          yield* this.sleep(SOUND_SECONDS)
          break
        case 'display':
          this.screen = s.value
          this.dev.display(s.value)
          break
        case 'display_add': {
          const now = Number(this.screen)
          this.screen = String((this.screen !== null && Number.isFinite(now) ? now : 0) + s.value)
          this.dev.display(this.screen)
          break
        }
        case 'wait':
          yield* this.sleep(s.seconds)
          break
        case 'wait_motion': {
          const sensor = this.dev.motion
          if (!sensor) return this.fail('motion')
          const before = sensor()
          const event: MotionEvent = s.event
          // "near" / "far" may already be true; "change" waits for a new state.
          while (event === 'change' ? sensor() === before : sensor() !== event) yield
          break
        }
        case 'wait_tilt': {
          const sensor = this.dev.tilt
          if (!sensor) return this.fail('tilt')
          while (sensor() !== s.state) yield
          break
        }
        case 'repeat':
          for (let k = 0; s.times === 'forever' || k < s.times; k++) {
            const t0 = this.t
            yield* this.exec(s.steps, here)
            if (this.error) return
            if (this.t === t0) yield
          }
          break
      }
    }
  }
}
