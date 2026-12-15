/**
 * SPIKE Prime 3 style modules for the lab interpreter: `hub`, `motor`,
 * `motor_pair`, `runloop`, `force_sensor`, `color_sensor`,
 * `distance_sensor`, `color`, `time`. Each scene gives the devices it has;
 * a call to an empty port or to the wrong device type is a clear error.
 *
 * Units follow the SPIKE App 3 Python reference as far as we could check
 * (velocity in degrees per second, limited to ±1000 for the medium motor
 * by LEGO's own lesson; distance in millimetres, -1 without an echo).
 * Teaching assumptions, to verify on a real hub: tilt angles and angular
 * velocity in decidegrees, acceleration in milli-g, force in decinewtons,
 * absolute position in −180…179.
 */

import { type Blocking, type PyRuntime, type PyVal, PyError, PyTuple, awaitable, module, native, num, sleepMs, str } from './runtime'

export const PORTS = ['A', 'B', 'C', 'D', 'E', 'F'] as const
export type PortName = (typeof PORTS)[number]

export type StopMode = 'coast' | 'brake' | 'hold'

/** One motor as the scene models it. Angles in degrees, speeds in degrees per second. */
export interface MotorDevice {
  kind: 'motor'
  run(velocity: number): void
  stop(mode: StopMode): void
  /** Starts a move to an accumulated (relative) target; returns a check for "arrived". */
  moveTo(target: number, velocity: number, stop: StopMode): () => boolean
  runForTime(ms: number, velocity: number, stop: StopMode): () => boolean
  relative(): number
  absolute(): number
  resetRelative(value: number): void
  velocity(): number
}
export interface ForceDevice {
  kind: 'force'
  newtons(): number
  pressed(): boolean
}
export interface ColorDevice {
  kind: 'color'
  color(): number
  reflection(): number
  rgbi(): [number, number, number, number]
}
export interface DistanceDevice {
  kind: 'distance'
  /** Millimetres, or -1 when there is no reliable echo. */
  mm(): number
}
export type Device = MotorDevice | ForceDevice | ColorDevice | DistanceDevice

export interface DriveBase {
  move(steering: number, velocity: number): void
  tank(left: number, right: number): void
  stop(mode: StopMode): void
  /** Average wheel angle since the pair was made, degrees. */
  degrees(): number
}

export interface SpikeBus {
  now(): number
  device(port: PortName): Device | null
  imu?: {
    /** Yaw, pitch, roll in degrees (yaw grows to the left in this lab's frame; see the scene's axis note). */
    tilt(): [number, number, number]
    /** Angular velocity about the hub's x, y, z in degrees per second (bias and noise included). */
    rate(): [number, number, number]
    /** Specific force along x, y, z in m/s² (gravity included at rest). */
    accel(): [number, number, number]
    resetYaw(deg: number): void
  }
  pair?(left: PortName, right: PortName): DriveBase | null
  display(text: string): void
  beep(freq: number, ms: number): void
  light(color: number): void
  /** Lab buttons pressed by the scenario (left/right). */
  button?(which: 'left' | 'right'): boolean
}

export const MAX_VELOCITY = 1000
const clampVel = (v: number) => Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, v))

/** A Blocking value that waits until `ready` turns true (or the run ends). */
const waitUntil = (ready: () => boolean): Blocking => ({ kind: 'blocking', gen: function* () { while (!ready()) yield { w: 'until', ready } as const; return null } })

export function spikeModules(bus: SpikeBus): Record<string, ReturnType<typeof module>> {
  const portOf = (v: PyVal): PortName => {
    const n = typeof v === 'number' ? v : -1
    if (!Number.isInteger(n) || n < 0 || n > 5) throw new PyError('port', 0, { v: str(v) })
    return PORTS[n]
  }
  function dev<K extends Device['kind']>(v: PyVal, kind: K): Extract<Device, { kind: K }> {
    const p = portOf(v)
    const d = bus.device(p)
    if (!d) throw new PyError('no_device', 0, { port: p })
    if (d.kind !== kind) throw new PyError('wrong_device', 0, { port: p, want: kind, got: d.kind })
    return d as Extract<Device, { kind: K }>
  }
  const stopOf = (v: PyVal | undefined): StopMode => (v === 0 ? 'coast' : v === 2 ? 'hold' : v === undefined || v === null ? 'brake' : v === 1 ? 'brake' : 'brake')
  const STOP = { COAST: 0, BRAKE: 1, HOLD: 2 }

  const port = module('port', Object.fromEntries(PORTS.map((p, i) => [p, i])))
  const motion = module('motion_sensor', {
    tilt_angles: native('tilt_angles', () => {
      if (!bus.imu) throw new PyError('no_imu', 0)
      return new PyTuple(bus.imu.tilt().map((d) => Math.round(d * 10)))
    }),
    angular_velocity: native('angular_velocity', () => {
      if (!bus.imu) throw new PyError('no_imu', 0)
      return new PyTuple(bus.imu.rate().map((d) => Math.round(d * 10)))
    }),
    acceleration: native('acceleration', () => {
      if (!bus.imu) throw new PyError('no_imu', 0)
      return new PyTuple(bus.imu.accel().map((a) => Math.round((a / 9.80665) * 1000)))
    }),
    reset_yaw: native('reset_yaw', (a) => {
      if (!bus.imu) throw new PyError('no_imu', 0)
      bus.imu.resetYaw(num(a[0] ?? 0, 0) / 10)
      return null
    }),
  })
  const lightMatrix = module('light_matrix', {
    write: native('write', (a) => (bus.display(str(a[0] ?? '')), null)),
    clear: native('clear', () => (bus.display(''), null)),
  })
  const sound = module('sound', {
    beep: native('beep', (a, kw, rt) => {
      const freq = a[0] === undefined ? 440 : num(a[0], 0)
      const ms = a[1] === undefined ? 500 : num(a[1], 0)
      bus.beep(freq, ms)
      return awaitable('beep', () => sleepMs(rt, ms))
    }),
  })
  const light = module('light', {
    color: native('color', (a) => (bus.light(num(a[1] ?? a[0] ?? 0, 0)), null)),
    POWER: 0,
  })
  const button = module('button', {
    LEFT: 1,
    RIGHT: 2,
    pressed: native('pressed', (a) => (bus.button?.(a[0] === 2 ? 'right' : 'left') ? 1 : 0)),
  })
  const hub = module('hub', { port, motion_sensor: motion, light_matrix: lightMatrix, sound, light, button })

  const motor = module('motor', {
    ...STOP,
    SHORTEST_PATH: 0,
    CLOCKWISE: 1,
    COUNTERCLOCKWISE: 2,
    run: native('run', (a, kw) => (dev(a[0], 'motor').run(clampVel(num(a[1] ?? kw.velocity ?? 0, 0))), null)),
    stop: native('stop', (a, kw) => (dev(a[0], 'motor').stop(stopOf(kw.stop ?? a[1])), null)),
    relative_position: native('relative_position', (a) => Math.round(dev(a[0], 'motor').relative())),
    absolute_position: native('absolute_position', (a) => Math.round(dev(a[0], 'motor').absolute())),
    reset_relative_position: native('reset_relative_position', (a) => (dev(a[0], 'motor').resetRelative(num(a[1] ?? 0, 0)), null)),
    velocity: native('velocity', (a) => Math.round(dev(a[0], 'motor').velocity())),
    run_for_degrees: native('run_for_degrees', (a, kw) => {
      const m = dev(a[0], 'motor')
      const deg = num(a[1] ?? kw.degrees ?? 0, 0)
      const vel = Math.abs(clampVel(num(a[2] ?? kw.velocity ?? 360, 0)))
      const sign = Math.sign(deg) * Math.sign(num(a[2] ?? kw.velocity ?? 360, 0) || 1)
      const done = m.moveTo(m.relative() + sign * Math.abs(deg), vel, stopOf(kw.stop))
      return awaitable('run_for_degrees', function* () {
        while (!done()) yield { w: 'until', ready: done }
        return null
      })
    }),
    run_to_relative_position: native('run_to_relative_position', (a, kw) => {
      const m = dev(a[0], 'motor')
      const done = m.moveTo(num(a[1] ?? kw.position ?? 0, 0), Math.abs(clampVel(num(a[2] ?? kw.velocity ?? 360, 0))), stopOf(kw.stop))
      return awaitable('run_to_relative_position', function* () {
        while (!done()) yield { w: 'until', ready: done }
        return null
      })
    }),
    run_to_absolute_position: native('run_to_absolute_position', (a, kw) => {
      const m = dev(a[0], 'motor')
      const target = ((((num(a[1] ?? kw.position ?? 0, 0) + 180) % 360) + 360) % 360) - 180
      const cur = m.absolute()
      let delta = target - cur
      const dir = num(kw.direction ?? 0, 0)
      if (dir === 1) delta = ((delta % 360) + 360) % 360
      else if (dir === 2) delta = -(((-delta % 360) + 360) % 360)
      else delta = ((((delta + 180) % 360) + 360) % 360) - 180
      const done = m.moveTo(m.relative() + delta, Math.abs(clampVel(num(a[2] ?? kw.velocity ?? 360, 0))), stopOf(kw.stop))
      return awaitable('run_to_absolute_position', function* () {
        while (!done()) yield { w: 'until', ready: done }
        return null
      })
    }),
    run_for_time: native('run_for_time', (a, kw) => {
      const m = dev(a[0], 'motor')
      const done = m.runForTime(num(a[1] ?? 0, 0), clampVel(num(a[2] ?? kw.velocity ?? 360, 0)), stopOf(kw.stop))
      return awaitable('run_for_time', function* () {
        while (!done()) yield { w: 'until', ready: done }
        return null
      })
    }),
  })

  const pairs = new Map<number, DriveBase>()
  const pairOf = (v: PyVal) => {
    const p = pairs.get(num(v, 0))
    if (!p) throw new PyError('no_pair', 0)
    return p
  }
  const motorPair = module('motor_pair', {
    PAIR_1: 0,
    PAIR_2: 1,
    PAIR_3: 2,
    pair: native('pair', (a) => {
      const base = bus.pair?.(portOf(a[1]), portOf(a[2]))
      if (!base) throw new PyError('no_drive', 0)
      pairs.set(num(a[0], 0), base)
      return null
    }),
    move: native('move', (a, kw) => (pairOf(a[0]).move(num(a[1] ?? 0, 0), clampVel(num(kw.velocity ?? a[2] ?? 360, 0))), null)),
    move_tank: native('move_tank', (a) => (pairOf(a[0]).tank(clampVel(num(a[1], 0)), clampVel(num(a[2], 0))), null)),
    stop: native('stop', (a, kw) => (pairOf(a[0]).stop(stopOf(kw.stop)), null)),
    move_for_time: native('move_for_time', (a, kw, rt) => {
      const b = pairOf(a[0])
      const ms = num(a[1], 0)
      b.move(num(a[2] ?? 0, 0), clampVel(num(kw.velocity ?? a[3] ?? 360, 0)))
      const until = rt.now + ms
      return awaitable('move_for_time', function* () {
        yield { w: 'sleep', until }
        b.stop(stopOf(kw.stop))
        return null
      })
    }),
    move_for_degrees: native('move_for_degrees', (a, kw) => {
      const b = pairOf(a[0])
      const deg = Math.abs(num(a[1], 0))
      const start = b.degrees()
      const vel = clampVel(num(kw.velocity ?? a[3] ?? 360, 0))
      b.move(num(a[2] ?? 0, 0), vel)
      const ready = () => Math.abs(b.degrees() - start) >= deg - 0.5
      return awaitable('move_for_degrees', function* () {
        while (!ready()) yield { w: 'until', ready }
        b.stop(stopOf(kw.stop))
        return null
      })
    }),
  })

  const runloop = module('runloop', {
    sleep_ms: native('sleep_ms', (a, kw, rt) => awaitable('sleep_ms', () => sleepMs(rt, num(a[0] ?? 0, 0)))),
    run: native('run', (a, kw, rt: PyRuntime) => {
      const tasks = a.map((c) => rt.startTask(c, 0))
      return waitUntil(() => tasks.every((t) => t.done))
    }),
    until: native('until', (a, kw, rt) => {
      const fn = a[0]
      return awaitable('until', function* () {
        for (;;) {
          const v = yield* rt.call(fn, [], {}, 0)
          if (v) return null
          yield { w: 'tick' }
        }
      })
    }),
  })

  const forceSensor = module('force_sensor', {
    force: native('force', (a) => Math.round(dev(a[0], 'force').newtons() * 10)),
    pressed: native('pressed', (a) => dev(a[0], 'force').pressed()),
  })
  const colorSensor = module('color_sensor', {
    color: native('color', (a) => dev(a[0], 'color').color()),
    reflection: native('reflection', (a) => Math.round(dev(a[0], 'color').reflection())),
    rgbi: native('rgbi', (a) => new PyTuple(dev(a[0], 'color').rgbi().map((x) => Math.round(x)))),
  })
  const distanceSensor = module('distance_sensor', {
    distance: native('distance', (a) => Math.round(dev(a[0], 'distance').mm())),
  })
  const color = module('color', { ...COLOR_CODES })
  const time = module('time', {
    ticks_ms: native('ticks_ms', () => Math.round(bus.now())),
    ticks_diff: native('ticks_diff', (a) => num(a[0], 0) - num(a[1], 0)),
  })
  return {
    hub,
    motor,
    motor_pair: motorPair,
    runloop,
    force_sensor: forceSensor,
    color_sensor: colorSensor,
    distance_sensor: distanceSensor,
    color,
    time,
    port,
    motion_sensor: motion,
  }
}

/** SPIKE colour numbers (same as the block editor). -1: unknown / nothing. */
export const COLOR_CODES = { BLACK: 0, MAGENTA: 1, PURPLE: 2, BLUE: 3, AZURE: 4, TURQUOISE: 5, GREEN: 6, YELLOW: 7, ORANGE: 8, RED: 9, WHITE: 10, UNKNOWN: -1 } as const
