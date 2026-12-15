/**
 * W4 "Living nature and robots": one WeDo motor drives one part of a garden
 * model, the motion sensor watches.
 *
 * Parts (params.drive says which one the motor turns):
 * - wings: a crank turns a rocking wing (amplitude 2·asin(r / rod)); a second
 *   wing hangs on a gear (mirrored, flaps with the first), a belt (same turn,
 *   so it goes up while the first goes down) or nothing (it stays still);
 * - flower: a worm gear opens the petals 0…90° (60 °/s at power 10, slower
 *   at lower power); a slipping clutch stops them at the ends;
 * - insect: moves along a scripted distance from the flower (cm); the motion
 *   sensor at the flower says "near" under 6 cm; it touches the flower at 0;
 * - arm: a carousel arm (1/8 of the motor turn) carries the insect past
 *   flowers; it lands on a flower only when it stands within ±10° of it for
 *   0.5 s; pollen picked at a flower with pollen is delivered at the next
 *   other flower it lands on;
 * - beak: a jaw closes from 60° at 30 °/s (power 10) while the motor turns
 *   "this way"; a seed is held if the jaw closed to the seed's angle; a scoop
 *   lifts small seeds (≤ 5 mm) without closing.
 * The motor spins up and coasts like in the mech scene.
 */

import { DT, type Config, type LabInput, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, round, text } from '../core'
import { WedoProgram } from '../wedo-exec'
import { MAX_TPS, TAU_DOWN, TAU_UP } from './mech'

const NEAR_CM = 6
const LAND_DEG = 10
const LAND_S = 0.5

export interface GardenParams {
  drive: 'wings' | 'flower' | 'arm' | 'beak'
  wing?: { r: number; rod?: number; ratio?: number }
  /** Second wing: 'gear' | 'belt' | 'none' (config link). */
  link?: string
  flower?: { open?: number }
  /** Insect distance from the flower over time: [time s, cm] points (linear between). */
  insect?: [number, number][]
  arm?: { start?: number; ratio?: number; flowers: { a: number; pollen?: boolean; label?: string }[]; sensorAt?: number }
  beak?: { seed: number; tool?: 'tweezers' | 'scoop' }
  /** A fixed run without a program: power and seconds. */
  run?: { power: number; s: number }
  program?: boolean
  duration?: number
}

class GardenRunner implements SceneRunner {
  t = 0
  done = false
  private readonly p: GardenParams
  private readonly rec = new Recorder()
  private readonly prog: WedoProgram | null
  private readonly duration: number
  private speed = 0
  private target = 0
  private power = 8
  private turns = 0
  // wings
  private readonly r: number
  private readonly rod: number
  private readonly ratio: number
  private readonly link: string
  private flaps = 0
  private up = false
  private ampMin = Infinity
  private ampMax = -Infinity
  private symErr = 0
  private onTime = 0
  // flower
  private petals = 0
  private maxPetals = 0
  // insect
  private insectCm = 99
  private touchedOpen = false
  private touches = 0
  private touching = false
  private openAtTouch = -1
  private pollenCount = 0
  private openEarly = 0
  private readonly insectPath: [number, number][] | undefined
  // arm
  private arm = 0
  private still = 0
  private landedAt: number | null = null
  private carrying = false
  private transfers = 0
  private landings: string[] = []
  private readonly flowers: { a: number; pollen?: boolean; label?: string }[]
  // beak
  private jaw = 60
  private readonly seed: number
  private readonly tool: string
  private screen = ''
  private light = 'off'
  private beeps = 0
  private shown = 0
  private pickAt = -1

  constructor(params: Params, cfg: Config, _seed: number) {
    this.p = params as unknown as GardenParams
    this.duration = this.p.duration ?? 5
    this.r = num(cfg.r, this.p.wing?.r ?? 20)
    this.rod = this.p.wing?.rod ?? 60
    this.ratio = num(cfg.ratio, this.p.wing?.ratio ?? 1)
    this.link = text(cfg.link, this.p.link ?? 'none')
    this.petals = this.p.flower?.open ?? 0
    this.flowers = this.p.arm?.flowers ?? []
    this.arm = this.p.arm?.start ?? 0
    // A static insect at the distance the learner sets (cm).
    this.insectPath = cfg.dist !== undefined ? [[0, num(cfg.dist, 20)]] : this.p.insect
    this.seed = num(cfg.seed, this.p.beak?.seed ?? 6)
    this.tool = text(cfg.tool, this.p.beak?.tool ?? 'tweezers')
    const run = this.p.run ? { power: num(cfg.power, this.p.run.power), s: num(cfg.seconds, this.p.run.s) } : null
    if (run) {
      this.power = run.power
      this.target = MAX_TPS * (Math.max(1, Math.min(10, run.power)) / 10)
    }
    this.runUntil = run ? run.s : -1
    this.prog = this.p.program
      ? new WedoProgram(text(cfg.program, '[]'), {
          motor: {
            set: (on, power, dir) => {
              this.power = power
              this.target = on ? (dir === 'that' ? -1 : 1) * MAX_TPS * (Math.max(1, Math.min(10, power)) / 10) : 0
            },
          },
          motion: () => {
            // On the carousel the sensor watches one flower: near while the arm is within ±12° of it.
            const at = this.p.arm?.sensorAt
            if (at !== undefined) return Math.abs(((this.arm - at + 540) % 360) - 180) <= 12 ? 'near' : 'far'
            return this.insectCm < NEAR_CM ? 'near' : 'far'
          },
          light: (c) => void (this.light = c),
          sound: () => void this.beeps++,
          display: (v) => {
            this.screen = v
            this.shown = Number(v)
          },
        })
      : null
    const d = this.p.drive
    if (d === 'wings') {
      this.rec.add('wing1', 'deg', 0.02)
      if (this.link !== 'none') this.rec.add('wing2', 'deg', 0.02)
    }
    if (d === 'flower' || this.p.flower) this.rec.add('petals', 'deg', 0.05)
    if (this.p.insect || cfg.dist !== undefined) this.rec.add('insect', 'cm', 0.05)
    if (d === 'arm') this.rec.add('arm', 'deg', 0.05)
    if (d === 'beak') this.rec.add('jaw', 'deg', 0.05)
  }

  private runUntil: number

  private wingAngle(turns: number): number {
    return (Math.asin(Math.max(-1, Math.min(1, (this.r / this.rod) * Math.sin(2 * Math.PI * turns)))) * 180) / Math.PI
  }

  private insectAt(t: number): number {
    const pts = this.insectPath
    if (!pts || !pts.length) return 99
    if (t <= pts[0][0]) return pts[0][1]
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i][0]) {
        const [t0, v0] = pts[i - 1]
        const [t1, v1] = pts[i]
        return v0 + ((v1 - v0) * (t - t0)) / Math.max(1e-9, t1 - t0)
      }
    }
    return pts[pts.length - 1][1]
  }

  step(_inputs: LabInput[]) {
    this.prog?.tick()
    if (this.runUntil >= 0 && this.t >= this.runUntil - 1e-9) this.target = 0
    const tau = Math.abs(this.target) > Math.abs(this.speed) ? TAU_UP : TAU_DOWN
    this.speed += (this.target - this.speed) * (DT / tau)
    if (Math.abs(this.speed) < 0.002 && this.target === 0) this.speed = 0
    if (this.target !== 0) this.onTime += DT
    const dTurn = this.speed * DT
    this.turns += dTurn
    this.t = round(this.t + DT, 6)
    switch (this.p.drive) {
      case 'wings': {
        const a1 = this.wingAngle(this.turns * this.ratio)
        this.ampMin = Math.min(this.ampMin, a1)
        this.ampMax = Math.max(this.ampMax, a1)
        const half = (Math.asin(Math.min(1, this.r / this.rod)) * 180) / Math.PI
        if (a1 > 0.7 * half && !this.up) {
          this.up = true
          this.flaps++
          this.rec.event({ t: this.t, kind: 'flap', src: 'model' })
        } else if (a1 < 0.2 * half) this.up = false
        this.rec.sample('wing1', this.t, a1)
        if (this.link !== 'none') {
          // Mirror wing: a gear turns its crank the other way, so it rises with the first; a belt turns it the same way.
          const a2 = this.link === 'gear' ? a1 : -a1
          this.symErr = Math.max(this.symErr, Math.abs(a1 - a2))
          this.rec.sample('wing2', this.t, a2)
        }
        break
      }
      case 'flower': {
        // Worm gear: 60°/s at power 10 per 1.25 turns/s of the motor.
        this.petals = Math.max(0, Math.min(90, this.petals + (this.speed / MAX_TPS) * 60 * DT))
        break
      }
      case 'arm': {
        const da = dTurn * 360 * (this.p.arm?.ratio ?? 0.125)
        this.arm += da
        const at = this.flowers.find((f) => Math.abs(((this.arm - f.a + 540) % 360) - 180) <= LAND_DEG)
        if (at && Math.abs(da / DT) < 5) this.still += DT
        else this.still = 0
        if (!at) this.landedAt = null
        if (at && this.still >= LAND_S && this.landedAt !== at.a) {
          this.landedAt = at.a
          this.landings.push(at.label ?? String(at.a))
          this.rec.event({ t: this.t, kind: 'land', src: 'model', text: at.label ?? '' })
          if (at.pollen) {
            if (!this.carrying) this.rec.event({ t: this.t, kind: 'pollen', src: 'model', text: at.label ?? '' })
            this.carrying = true
          } else if (this.carrying) {
            this.carrying = false
            this.transfers++
            this.rec.event({ t: this.t, kind: 'transfer', src: 'model', text: at.label ?? '' })
          }
        }
        this.rec.sample('arm', this.t, this.arm)
        break
      }
      case 'beak': {
        if (this.tool === 'tweezers') {
          // The seed stops the jaw (the motor slips on the clutch).
          this.jaw = Math.max(this.holdAngle(), Math.min(60, this.jaw - (this.speed / MAX_TPS) * 30 * DT))
          if (this.pickAt < 0 && this.jaw <= this.holdAngle() + 0.5) this.pickAt = this.t
        } else if (this.pickAt < 0 && this.seed <= 5 && Math.abs(this.turns) >= 0.25) this.pickAt = this.t
        this.rec.sample('jaw', this.t, this.jaw)
        break
      }
    }
    this.maxPetals = Math.max(this.maxPetals, this.petals)
    if (this.p.flower || this.p.drive === 'flower') this.rec.sample('petals', this.t, this.petals)
    if (this.insectPath) {
      this.insectCm = this.insectAt(this.t)
      if (this.insectCm >= 10) this.openEarly = Math.max(this.openEarly, this.petals)
      this.rec.sample('insect', this.t, this.insectCm)
      const touch = this.insectCm <= 0.5
      if (touch && !this.touching) {
        this.touches++
        if (this.openAtTouch < 0) this.openAtTouch = this.petals
        if (this.petals >= 60) {
          this.touchedOpen = true
          this.pollenCount++
          this.rec.event({ t: this.t, kind: 'pollen', src: 'model' })
        }
      }
      this.touching = touch
    }
    if (this.t >= this.duration - 1e-9 || this.prog?.error) this.done = true
  }

  /** Jaw angle that holds a seed of this size, deg (a 30 mm jaw). */
  private holdAngle(): number {
    return (2 * Math.asin(Math.min(1, this.seed / 2 / 30)) * 180) / Math.PI
  }

  frame() {
    const half = (Math.asin(Math.min(1, this.r / this.rod)) * 180) / Math.PI
    const a1 = this.wingAngle(this.turns * this.ratio)
    return {
      t: this.t,
      drive: this.p.drive,
      wing1: round(a1, 1),
      wing2: this.link === 'none' ? 0 : round(this.link === 'gear' ? a1 : -a1, 1),
      link: this.link,
      half: round(half, 1),
      petals: round(this.petals, 1),
      insect: round(this.insectCm, 1),
      arm: round(this.arm, 1),
      flowers: this.flowers,
      carrying: this.carrying,
      jaw: round(this.jaw, 1),
      seed: this.seed,
      tool: this.tool,
      hold: round(this.holdAngle(), 1),
      speed: round(this.speed, 3),
      screen: this.screen,
      light: this.light,
      block: this.prog?.block ?? null,
    }
  }

  finish() {
    const swing = Number.isFinite(this.ampMax) ? this.ampMax - this.ampMin : 0
    const held = this.tool === 'scoop' ? this.seed <= 5 && Math.abs(this.turns) > 0.05 : this.jaw <= this.holdAngle() + 0.5
    return {
      channels: this.rec.list(),
      events: this.rec.events,
      metrics: {
        flaps: this.flaps,
        swing: round(swing, 0),
        flapHz: round(this.onTime > 0 ? Math.abs(this.turns * this.ratio) / this.onTime : 0, 2),
        sym: this.link === 'none' ? 'none' : this.symErr < 1 ? 'yes' : 'no',
        petalsEnd: round(this.petals, 0),
        opened: this.petals >= 80,
        touches: this.touches,
        touchedOpen: this.touchedOpen,
        pollenCount: this.pollenCount,
        openEarly: round(this.openEarly, 0),
        sensor: this.insectCm < NEAR_CM ? 'near' : 'far',
        openAtTouch: round(this.openAtTouch, 0),
        transfers: this.transfers,
        landings: this.landings.join(' '),
        held,
        jawEnd: round(this.jaw, 0),
        pickTime: round(this.pickAt, 2),
        beeps: this.beeps,
        screen: this.screen,
        shownNum: Number.isFinite(this.shown) ? this.shown : -9999,
      },
      truth: {
        flaps: this.flaps,
        swing: round((2 * Math.asin(Math.min(1, this.r / this.rod)) * 180) / Math.PI, 0),
        holdAngle: round(this.holdAngle(), 0),
        closeTime: round((60 - this.holdAngle()) / 30, 1),
        // The scoop is quicker but lifts only small seeds.
        bestTool: this.seed <= 5 ? 'scoop' : 'tweezers',
        touches: this.touches,
        nearCm: NEAR_CM,
      },
      log: [],
      error: this.prog?.error ?? null,
    }
  }
}

export const gardenScene: SceneDef = {
  kind: 'garden',
  create: (ctx: SceneContext) => new GardenRunner(ctx.params, ctx.config, ctx.seed),
}
