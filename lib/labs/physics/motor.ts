/**
 * A SPIKE-style motor with an encoder: finite speed, spin-up time, limited
 * torque falling with speed, external load, three stop modes (coast, brake,
 * hold) and position moves. Teaching values (approximate, not measured):
 * no-load speed ≈ 1050 °/s, stall torque ≈ 0.18 N·m for the medium motor.
 *
 * Signs: positive angle and speed = clockwise seen from the motor face
 * (as SPIKE's "clockwise"). The encoder counts the shaft, never the
 * output after gears (see gears.ts for that).
 */

import { DEG, clamp, wrap180 } from '../core'

export type MotorMode = 'coast' | 'brake' | 'hold' | 'speed' | 'pos'

export interface MotorSpec {
  /** No-load speed, degrees per second. */
  maxSpeed: number
  /** Stall torque, N·m. */
  stallTorque: number
  /** Rotor plus load inertia at the shaft, kg·m². */
  inertia: number
  /** Viscous friction, N·m per rad/s. */
  viscous: number
  /** Dry friction, N·m. */
  dry: number
}

export const MEDIUM_MOTOR: MotorSpec = { maxSpeed: 1050, stallTorque: 0.18, inertia: 6e-5, viscous: 4e-5, dry: 0.004 }
export const LARGE_MOTOR: MotorSpec = { maxSpeed: 1050, stallTorque: 0.28, inertia: 9e-5, viscous: 5e-5, dry: 0.005 }

export class Motor {
  /** Shaft angle, degrees, continuous. */
  angle: number
  /** Shaft speed, degrees per second. */
  speed = 0
  mode: MotorMode = 'coast'
  target = 0
  limit = 0
  private stopAfter: 'coast' | 'brake' | 'hold' = 'brake'
  private holdAt = 0
  private timeLeft = Infinity
  arrived = true
  /** Offset of the relative counter (reset_relative_position). */
  private relOffset = 0
  /** The shaft's absolute mark: absolute = wrap(angle + absOffset). */
  absOffset: number
  /** Torque the motor gave in the last step, N·m (for the load graph). */
  torque = 0
  /** Speed set-point after the acceleration ramp, °/s. */
  private cmd = 0
  /** Acceleration ramp of the built-in speed control, °/s² (teaching value). */
  ramp = 5000

  constructor(
    readonly spec: MotorSpec = MEDIUM_MOTOR,
    startAngle = 0,
    absOffset = 0,
  ) {
    this.angle = startAngle
    this.absOffset = absOffset
  }

  relative(): number {
    return Math.round(this.angle - this.relOffset)
  }
  absolute(): number {
    return Math.round(wrap180(this.angle + this.absOffset)) === 180 ? -180 : Math.round(wrap180(this.angle + this.absOffset))
  }
  resetRelative(value: number) {
    this.relOffset = this.angle - value
  }
  /** Relative target → shaft angle. */
  toShaft(rel: number): number {
    return rel + this.relOffset
  }

  run(velocity: number) {
    this.mode = 'speed'
    this.target = clamp(velocity, -this.spec.maxSpeed, this.spec.maxSpeed)
    this.arrived = true
    this.timeLeft = Infinity
  }
  stop(mode: 'coast' | 'brake' | 'hold') {
    this.mode = mode
    this.holdAt = this.angle
    this.arrived = true
    this.timeLeft = Infinity
  }
  /** Move to a relative target at up to `velocity` °/s, then stop as asked. Returns "arrived". */
  moveTo(rel: number, velocity: number, stop: 'coast' | 'brake' | 'hold' = 'hold'): () => boolean {
    this.mode = 'pos'
    this.target = this.toShaft(rel)
    this.limit = clamp(Math.abs(velocity), 1, this.spec.maxSpeed)
    this.stopAfter = stop
    this.arrived = false
    return () => this.arrived
  }
  runFor(seconds: number, velocity: number, stop: 'coast' | 'brake' | 'hold' = 'brake'): () => boolean {
    this.run(velocity)
    this.timeLeft = seconds
    this.stopAfter = stop
    this.arrived = false
    return () => this.arrived
  }

  /** Available torque in the direction of `sign` at the present speed (torque–speed line). */
  private available(sign: number): number {
    const along = sign * this.speed
    return this.spec.stallTorque * clamp(1 - Math.max(0, along) / this.spec.maxSpeed, 0, 1)
  }

  /**
   * One step. `load`: torque the mechanism puts on the shaft, N·m (positive
   * pushes against positive rotation). `extraInertia`: reflected inertia of
   * what the shaft drives, kg·m².
   */
  step(dt: number, load: number | ((m: Motor) => number) = 0, extraInertia = 0) {
    // The speed loop is stiff: integrate in 1 ms sub-steps so any lab step (10 ms) stays stable.
    const n = Math.max(1, Math.round(dt / 0.001))
    for (let i = 0; i < n; i++) this.sub(dt / n, typeof load === 'function' ? load(this) : load, extraInertia)
  }

  private sub(dt: number, load: number, extraInertia: number) {
    const J = this.spec.inertia + extraInertia
    if (this.timeLeft !== Infinity) {
      this.timeLeft -= dt
      if (this.timeLeft <= 0) {
        this.timeLeft = Infinity
        this.arrived = true
        this.stop(this.stopAfter)
      }
    }
    let wanted = 0
    let tau = 0
    const w = this.speed * DEG
    switch (this.mode) {
      case 'coast':
        tau = 0
        break
      case 'brake':
        // Shorted windings: a strong drag proportional to speed.
        tau = -0.02 * w
        break
      case 'hold':
        wanted = clamp(12 * (this.holdAt - this.angle), -400, 400)
        break
      case 'speed':
        wanted = this.target
        break
      case 'pos': {
        const err = this.target - this.angle
        const decel = 3000
        wanted = Math.sign(err) * Math.min(this.limit, Math.sqrt(2 * decel * Math.abs(err)), Math.abs(err) * 20 + 15)
        if (Math.abs(err) < 0.8 && Math.abs(this.speed) < 40) {
          this.arrived = true
          this.stop(this.stopAfter)
          if (this.stopAfter === 'hold') this.holdAt = this.target
        }
        break
      }
    }
    if (this.mode === 'speed' || this.mode === 'pos') {
      this.cmd += clamp(wanted - this.cmd, -this.ramp * dt, this.ramp * dt)
      wanted = this.cmd
    } else this.cmd = this.speed
    if (this.mode === 'speed' || this.mode === 'pos' || this.mode === 'hold') {
      // Speed loop with a 20 ms time constant: torque = J/τ · speed error (+ the load it must carry).
      // The hub's controller also learns the friction it has to beat (as the integral part of its PID would).
      const ff = this.mode === 'hold' ? 0 : Math.sign(wanted) * this.spec.dry + this.spec.viscous * wanted * DEG
      const want = (J / 0.02) * (wanted - this.speed) * DEG + load + ff
      const s = Math.sign(want) || 1
      tau = s * Math.min(Math.abs(want), this.available(s))
    }
    this.torque = tau
    const friction = this.spec.viscous * w
    let net = tau - load - friction
    // Dry friction (and a load that cannot beat it) keeps a still shaft still.
    if (Math.abs(this.speed) < 1 && Math.abs(net) <= this.spec.dry) {
      this.speed = 0
      return
    }
    net -= Math.sign(this.speed || net) * this.spec.dry
    const next = w + (net / J) * dt
    // Friction alone never reverses the shaft.
    if (this.mode === 'coast' || this.mode === 'brake') {
      if (Math.sign(next) !== Math.sign(w) && Math.abs(tau - load) <= this.spec.dry + Math.abs(friction)) {
        this.speed = 0
        return
      }
    }
    this.speed = clamp(next / DEG, -3 * this.spec.maxSpeed, 3 * this.spec.maxSpeed)
    this.angle += this.speed * dt
  }
}
