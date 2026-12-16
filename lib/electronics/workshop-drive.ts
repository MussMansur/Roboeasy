import type { Project } from './workshop'

// Classroom model, not a component rating. Supply values refer to the
// simulated motor rail, dimensions are V, A, ohm, seconds, cm.
export const defaults = { volts: 6, resistance: 0.16, maxAmps: 4, friction: 0.65, seed: 1, noise: 0, slip: 0 }
export type Settings = typeof defaults

// Counter-based noise is independent of render frequency and HUD reads.
export function perturb(seed: number, tick: number, stream: number) {
  let x =
    Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(tick + 1, 0xc2b2ae35) ^ Math.imul(stream + 1, 0x27d4eb2d)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 2147483648 - 1
}
export class PowerRail {
  volts = 6
  current = 0
  energy = 0
  overload = 0
  tripped = false
  readonly config: Settings
  readonly idle: number
  constructor(p: Project) {
    this.config = { ...defaults, ...p.environment }
    this.idle = p.board === 'esp32' ? 0.12 : 0.06
    this.volts = this.config.volts
  }
  step(dt: number, motorDemand: number, stalled: number, tools: number, servos: number) {
    const { volts, resistance, maxAmps } = this.config
    const load = this.idle + 0.15 * motorDemand + 1.05 * stalled + 0.34 * tools + 0.45 * servos
    this.overload = Math.max(0, this.overload + dt * ((load / maxAmps) ** 2 - 1))
    if (this.overload > 0.45 || volts - load * resistance < 3.2) this.tripped = true
    this.current = this.tripped ? 0 : load
    this.volts = this.tripped ? 0 : Math.max(0, volts - resistance * load)
    this.energy += this.volts * this.current * dt
    return Math.min(1.35, this.volts / 6)
  }
}
