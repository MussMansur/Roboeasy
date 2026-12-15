/**
 * W6 "Inventors' workshop": a token dispenser on one WeDo motor and the
 * motion sensor, used by scripted people.
 *
 * Mechanism (config `mech` or params.mech):
 * - wheel: a slotted wheel under a token tube, geared 1:`gear` (5) from the
 *   motor; a token drops each time a slot passes the outlet, i.e. the wheel
 *   crosses 45° + k·360°/slots going forward; a slot narrower than the token
 *   jams (nothing drops), one at least twice the token width lets two drop;
 * - pusher: a crank pushes one token per wheel turn (crossing 180°).
 * The wheel starts at `phase` degrees. The motor spins up and coasts like the
 * mech scene, so a timed run turns the wheel a little further than the time
 * alone says.
 *
 * People: each request is a hand that comes to `cm` from the motion sensor at
 * `t` and stays `hold` seconds; the sensor says "near" under 6 cm. A token
 * belongs to the latest request that started before it: a second token for
 * that request is a double, a token with no request is a stray, a request
 * without a token by the end is missed. The wait is from the hand arriving
 * to its token. The readiness light should be green when a hand arrives and
 * not green while the motor runs.
 *
 * With `sensor: 'tilt'` the build has a tilt sensor instead, so a program
 * that waits for motion stops with a clear error.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, round, text } from '../core'
import { WedoProgram } from '../wedo-exec'
import type { WedoColor } from '@/lib/wedo/types'
import { MAX_TPS, TAU_DOWN, TAU_UP } from './mech'

const NEAR_CM = 6

export interface Request {
  t: number
  hold: number
  cm?: number
}

export interface WorkshopParams {
  mech?: 'wheel' | 'pusher'
  slots?: number
  gear?: number
  phase?: number
  token?: number
  slot?: number
  requests?: Request[]
  sensor?: 'motion' | 'tilt'
  run?: { power: number; s: number }
  program?: boolean
  duration?: number
}

class WorkshopRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: WorkshopParams
  private readonly rec = new Recorder()
  private readonly prog: WedoProgram | null
  private readonly duration: number
  private readonly mech: 'wheel' | 'pusher'
  private readonly slots: number
  private readonly gear: number
  private readonly token: number
  private readonly slot: number
  private readonly requests: Request[]
  private speed = 0
  private target = 0
  private runUntil = -1
  private wheel: number
  private tokens = 0
  private jams = 0
  private doubles = 0
  private strays = 0
  private served: number[] = []
  private waits: number[] = []
  private light: WedoColor = 'off'
  private lightErrors = 0
  private wasRunning = false
  private seen = new Set<number>()
  private screen = ''
  private shown = Number.NaN
  private beeps = 0

  constructor(params: Params, cfg: Config) {
    this.p = params as unknown as WorkshopParams
    this.duration = this.p.duration ?? 8
    this.mech = text(cfg.mech, this.p.mech ?? 'wheel') === 'pusher' ? 'pusher' : 'wheel'
    this.slots = this.p.slots ?? 4
    this.gear = this.p.gear ?? 5
    this.token = this.p.token ?? 20
    this.slot = num(cfg.slot, this.p.slot ?? 26)
    this.wheel = this.p.phase ?? 0
    this.requests = [...(this.p.requests ?? [])].sort((a, b) => a.t - b.t)
    this.served = this.requests.map(() => 0)
    const sensor = text(cfg.sensor, this.p.sensor ?? 'motion')
    const run = this.p.run ? { power: num(cfg.power, this.p.run.power), s: num(cfg.seconds, this.p.run.s) } : null
    if (run) {
      this.target = MAX_TPS * (Math.max(1, Math.min(10, run.power)) / 10)
      this.runUntil = run.s
    }
    this.prog = this.p.program
      ? new WedoProgram(text(cfg.program, '[]'), {
          motor: {
            set: (on, power, dir) => {
              this.target = on ? (dir === 'that' ? -1 : 1) * MAX_TPS * (Math.max(1, Math.min(10, power)) / 10) : 0
            },
          },
          motion: sensor === 'motion' ? () => (this.handCm() < NEAR_CM ? 'near' : 'far') : undefined,
          tilt: sensor === 'tilt' ? () => 'flat' : undefined,
          light: (c) => void (this.light = c),
          sound: () => void this.beeps++,
          display: (v) => {
            this.screen = v
            this.shown = Number(v)
          },
        })
      : null
    this.rec.add('hand', 'cm', 0.05)
    this.rec.add('wheel', 'deg', 0.05)
  }

  private handCm(): number {
    let cm = 30
    for (const r of this.requests) if (this.t >= r.t && this.t < r.t + r.hold) cm = Math.min(cm, r.cm ?? 3)
    return cm
  }

  private drop(n: number) {
    // The token belongs to the latest request that has started.
    let k = -1
    for (let i = 0; i < this.requests.length; i++) if (this.requests[i].t <= this.t + 1e-9) k = i
    for (let j = 0; j < n; j++) {
      this.tokens++
      this.rec.event({ t: this.t, kind: 'token', src: 'model' })
      if (k < 0) this.strays++
      else if (this.served[k] > 0) this.doubles++
      else this.waits.push(this.t - this.requests[k].t)
      if (k >= 0) this.served[k]++
    }
  }

  step(_inputs: LabInput[]) {
    // A hand arrives: the device should show "ready".
    this.requests.forEach((r, i) => {
      if (!this.seen.has(i) && this.t >= r.t) {
        this.seen.add(i)
        this.rec.event({ t: this.t, kind: 'request', src: 'model', text: String(i + 1) })
        if (this.prog && this.light !== 'green' && this.target === 0) this.lightErrors++
      }
    })
    this.prog?.tick()
    if (this.runUntil >= 0 && this.t >= this.runUntil - 1e-9) this.target = 0
    const running = this.target !== 0
    if (running && !this.wasRunning && this.light === 'green' && this.prog) this.lightErrors++
    this.wasRunning = running
    const tau = Math.abs(this.target) > Math.abs(this.speed) ? TAU_UP : TAU_DOWN
    this.speed += ((this.target - this.speed) * DT) / tau
    if (Math.abs(this.speed) < 1e-3 && this.target === 0) this.speed = 0
    const before = this.wheel
    this.wheel += (this.speed * 360 * DT) / this.gear
    if (this.wheel > before) {
      if (this.mech === 'pusher') {
        const k0 = Math.floor((before - 180) / 360)
        const k1 = Math.floor((this.wheel - 180) / 360)
        if (k1 > k0) this.drop(k1 - k0)
      } else {
        const pitch = 360 / this.slots
        const k0 = Math.floor((before - 45) / pitch)
        const k1 = Math.floor((this.wheel - 45) / pitch)
        for (let k = k0; k < k1; k++) {
          if (this.slot < this.token) {
            this.jams++
            this.rec.event({ t: this.t, kind: 'jam', src: 'model' })
          } else this.drop(this.slot >= 2 * this.token ? 2 : 1)
        }
      }
    }
    this.t = round(this.t + DT, 6)
    this.rec.sample('hand', this.t, this.handCm())
    this.rec.sample('wheel', this.t, this.wheel)
    if (this.t >= this.duration - 1e-9 || (this.prog?.error && this.t > 0.2)) this.done = true
  }

  frame() {
    return {
      t: this.t,
      wheel: round(this.wheel, 1),
      mech: this.mech,
      slots: this.slots,
      hand: round(this.handCm(), 1),
      tokens: this.tokens,
      light: this.light,
      screen: this.screen,
      running: this.target !== 0,
      block: this.prog?.block ?? null,
    }
  }

  finish(): ReturnType<SceneRunner['finish']> {
    const missed = this.served.filter((n) => n === 0).length
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        tokens: this.tokens,
        jams: this.jams,
        doubles: this.doubles,
        strays: this.strays,
        missed,
        servedAll: this.requests.length > 0 && missed === 0,
        waitMax: missed > 0 ? 99 : round(Math.max(0, ...this.waits), 2),
        lightErrors: this.lightErrors,
        wheelTurn: round((this.wheel - (this.p.phase ?? 0)) / 360, 2),
        screen: this.screen,
        shownNum: Number.isFinite(this.shown) ? this.shown : -9999,
        beeps: this.beeps,
      },
      truth: {
        tokens: this.tokens,
        requests: this.requests.length,
        perTurn: this.mech === 'pusher' ? 1 : this.slots,
        slotTime: round((this.gear / this.slots) / MAX_TPS / 0.8, 2),
      },
      log: [],
      error: this.prog?.error ?? null,
    }
  }
}

export const workshopScene: SceneDef = {
  kind: 'workshop',
  create: (ctx: SceneContext) => new WorkshopRunner(ctx.params, ctx.config),
}
