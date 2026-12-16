/**
 * A10 "Autonomous sorting station": an Uno sorts parts on a belt.
 *
 * Belt (mm, x grows downstream): entry beam sensor at 0, servo flap at 150,
 * exits at 175 (bins: small / check / large, each with an exit sensor).
 * Parts (`widths`, unique numbers 1…n) start `spacing` mm apart, front to front.
 * The program (config): measures the width as blocked time × `codeSpeed`
 * (default = the belt `speed`), classifies against 15 mm with a dead band
 * `band` (|w − 15| ≤ band → "check"), keeps the parts between the sensor and
 * the flap in a `queue` (fifo / single variable), commands the flap
 * (`flap`: early = when the previous part has left the flap, late = when the
 * part reaches it; the servo needs 300 ms), `debounce` ms on the sensor,
 * `confirm` the exit, `jamTimeout` s (0 = off) from the flap to the exit,
 * `resume` after a jam (restart / keepAll / dropStuck) and counts at `countAt`
 * entry or exit. Scenario (params): `jamAfter` (index of the part that sticks
 * at the flap), `glitch` (index of a part with a hole the beam sees through),
 * `bounce` (index of a part that bounces into the next bin), `pinConflict`
 * with `exitLargePin` 9 (the servo's pin).
 * The true class uses the specification's 15 ± 1 mm. Measurement noise ±0.3 mm.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

const FLAP = 150
const EXIT = 175
const SERVO_S = 0.3
type Cls = 'small' | 'check' | 'large'
interface Part { id: number; w: number; x: number; bin: Cls | null; stuck: boolean; refed: boolean; done: boolean; decided: Cls | null; flapAt: number }
interface Entry { id: number; cls: Cls; wm: number }

const classOf = (w: number, band: number): Cls => (Math.abs(w - 15) <= band + 1e-9 ? 'check' : w < 15 ? 'small' : 'large')

class SorterRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, unknown>
  private readonly p: Record<string, unknown>
  private readonly parts: Part[]
  private readonly v: number
  private belt = true
  private queue: Entry[] = []
  private single: Entry | null = null
  private servo: Cls = 'small'
  private servoTarget: Cls = 'small'
  private servoUntil = 0
  private beamOn = false
  private beamSince = 0
  private beamOffAt = -1
  private enterAt = 0
  private phantom = 0
  private measErr = 0
  private readonly counts: Record<Cls, number> = { small: 0, check: 0, large: 0 }
  private readonly bins: Record<Cls, number> = { small: 0, check: 0, large: 0 }
  private counted = 0
  private misSorted = 0
  private lateFlap = 0
  private undetected = 0
  private alarms = 0
  private phantomExits = 0
  private jamDetected = false
  private jamT = 0
  private falseJam = 0
  private readonly piled = new Set<number>()
  private clearAt = -1
  private lastBin = 0
  private readonly log: string[] = []
  private nextPartToCommand = 0
  private cur: Part | null = null
  private readonly measured = new Set<number>()

  constructor(params: Params, cfg: Config) {
    this.p = params as Record<string, unknown>
    this.c = { ...(params as Record<string, unknown>), ...(cfg as Record<string, unknown>) }
    const widths = (this.p.widths as number[]) ?? [10, 22, 15, 11, 20, 10]
    const spacing = Number(this.p.spacing ?? 80)
    this.parts = widths.map((w, i) => ({ id: i + 1, w, x: -30 - i * spacing, bin: null, stuck: false, refed: false, done: false, decided: null, flapAt: -1 }))
    this.v = Number(this.c.speed ?? 100)
    this.rec.add('beam', '', 0.01)
    this.rec.add('queue', '', 0.01)
  }

  private o(k: string, d: string) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : String(v)
  }
  private n(k: string, d: number) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : Number(v)
  }

  /** Is the beam at x = 0 blocked? A "glitch" part has a 3 mm hole in its middle. */
  private blocked() {
    for (const q of this.parts) {
      if (q.done) continue
      const tail = q.x - q.w
      if (q.x >= 0 && tail <= 0) {
        if (this.p.glitch === q.id - 1 && !q.refed) {
          const mid = q.x - q.w / 2
          if (Math.abs(mid) < 1) return false
        }
        return true
      }
    }
    return false
  }

  private onPartMeasured(t: number) {
    const dur = t - this.enterAt
    const codeV = this.n('codeSpeed', this.v)
    // which part was it? the one whose tail just passed 0
    const q = this.cur
    const noise = q ? 0.3 * Math.sin(q.id * 1.7) : 0
    if (q && this.measured.has(q.id) && !q.refed) this.phantom++
    if (q) this.measured.add(q.id)
    const wm = dur * codeV + noise
    const id = q?.id ?? 0
    if (q) this.measErr = Math.max(this.measErr, Math.abs(wm - q.w))
    const cls = classOf(wm, this.n('band', 1))
    const e = { id, cls, wm: round(wm, 1) }
    if (this.o('queue', 'fifo') === 'fifo') this.queue.push(e)
    else this.single = e
    if (this.o('countAt', 'exit') === 'entry') {
      this.counts[cls]++
      this.counted++
    }
    this.log.push(`#${id} ${e.wm} mm → ${cls}`)
    this.rec.event({ t, kind: 'measure', src: `${id}:${e.wm}` })
  }

  private headEntry(): Entry | null {
    return this.o('queue', 'fifo') === 'fifo' ? (this.queue[0] ?? null) : this.single
  }

  private command(cls: Cls, t: number) {
    if (cls === this.servoTarget) return
    this.servoTarget = cls
    this.servoUntil = t + SERVO_S
    if (this.p.pinConflict && this.n('exitLargePin', 5) === 9) this.phantomExits++
  }

  step(): void {
    const dt = 0.01
    const t = round(this.t + dt, 3)
    this.t = t
    // operator clears a jam
    if (this.clearAt >= 0 && t >= this.clearAt) {
      this.clearAt = -1
      const st = this.parts.find((q) => q.stuck)
      if (st && this.o('resume', 'dropStuck') === 'discard') {
        st.stuck = false
        st.done = true
      } else if (st) {
        st.stuck = false
        st.refed = true
        const minX = Math.min(0, ...this.parts.filter((q) => !q.done && q !== st).map((q) => q.x - q.w))
        st.x = minX - 60
        st.flapAt = -1
        st.decided = null
      }
      const how = this.o('resume', 'dropStuck')
      if (how === 'restart') {
        this.queue = []
        this.single = null
        this.counts.small = this.counts.check = this.counts.large = 0
        this.counted = 0
        for (const k of Object.keys(this.bins) as Cls[]) this.bins[k] = 0
      } else if (how === 'dropStuck' && st) this.queue = this.queue.filter((e) => e.id !== st.id)
      this.belt = true
      this.log.push('resume: ' + how)
      this.rec.event({ t, kind: 'resume', src: how })
    }
    if (t >= this.servoUntil) this.servo = this.servoTarget
    // move parts
    if (this.belt) {
      const order = this.parts.filter((q) => !q.done).sort((a, b) => b.x - a.x)
      let limit = Infinity
      for (const q of order) {
        if (q.stuck) {
          limit = q.x - q.w - 1
          continue
        }
        let nx = q.x + this.v * dt
        if (nx > limit) {
          if (q.x <= limit + 0.01 && nx > limit) {
            nx = limit
            if (!q.stuck && q.x > 0) this.piled.add(q.id)
          }
        }
        q.x = nx
        limit = q.x - q.w - 1
      }
      // a part sticks at the flap
      const ja = this.p.jamAfter
      if (typeof ja === 'number') {
        const q = this.parts[ja]
        if (q && !q.refed && !q.done && !q.stuck && q.decided !== null && q.x >= FLAP + 12) {
          q.stuck = true
          q.x = FLAP + 12
          this.log.push(`#${q.id} stuck`)
          this.rec.event({ t, kind: 'stuck', src: String(q.id) })
        }
      }
    }
    // the beam (sub-tick edges are close enough at 10 ms: the width uses exact crossing times)
    const b = this.blocked()
    const deb = this.n('debounce', 0) / 1000
    if (b && !this.beamOn) {
      if (this.beamOffAt >= 0 && t - this.beamOffAt <= Math.max(deb, 0.0001) && deb > 0) {
        // a short gap inside one part: ignore
        this.beamOn = true
        this.beamOffAt = -1
      } else {
        this.beamOn = true
        this.beamOffAt = -1
        this.cur = this.parts.filter((z) => !z.done && z.x >= 0 && z.x - z.w <= 0).sort((a, b) => a.x - b.x)[0] ?? null
        this.enterAt = this.exactEnter(t)
      }
    } else if (!b && this.beamOn) {
      this.beamOn = false
      this.beamOffAt = t
    }
    if (!this.beamOn && this.beamOffAt >= 0 && t - this.beamOffAt >= deb) {
      const off = this.exactExit(this.beamOffAt)
      this.beamOffAt = -1
      const before = this.queue.length + (this.single ? 1 : 0)
      this.onPartMeasured(off)
      void before
    }
    // the glitch part splits into two pieces when there is no debounce
    // flap commands
    const flap = this.o('flap', 'early')
    const head = this.headEntry()
    if (head) {
      const q = this.parts.find((z) => !z.done && z.decided === null && z.x > 0 && z.x - z.w >= -1 && !z.stuck)
      const prevPast = !this.parts.some((z) => !z.done && z.x >= FLAP - 1 && z.x - z.w < FLAP + 10 && z.decided !== null && !z.stuck)
      if (flap === 'early' && prevPast) this.command(head.cls, t)
      if (flap === 'late' && q && q.x >= FLAP) this.command(head.cls, t)
    }
    // decide at the flap
    for (const q of this.parts) {
      if (q.done || q.decided !== null || q.x < FLAP + 10 || q.stuck) continue
      const e = this.headEntry()
      const moving = t < this.servoUntil
      if (moving) this.lateFlap++
      q.decided = moving ? this.servo : this.servoTarget
      q.flapAt = t
      if (this.o('queue', 'fifo') === 'fifo') this.queue.shift()
      void e
    }
    // exits
    for (const q of this.parts) {
      if (q.done || q.decided === null || q.stuck) continue
      if (q.x >= EXIT + q.w) {
        let bin = q.decided
        if (this.p.bounce === q.id - 1) bin = bin === 'small' ? 'check' : bin === 'check' ? 'large' : 'check'
        q.bin = bin
        q.done = true
        this.bins[bin]++
        this.lastBin = t
        const truth = classOf(q.w, 1)
        if (bin !== truth) this.misSorted++
        const seen = !(this.p.pinConflict && this.n('exitLargePin', 5) === 9 && bin === 'large')
        const confirm = this.o('confirm', 'on') === 'on'
        if (bin !== q.decided) {
          if (confirm && seen) this.alarms++
          else this.undetected++
        }
        if (seen && this.o('countAt', 'exit') === 'exit') {
          this.counts[bin]++
          this.counted++
        }
        this.log.push(`#${q.id} → ${bin}`)
        this.rec.event({ t, kind: 'exit', src: `${q.id}:${bin}` })
      }
    }
    // jam watchdog
    const jt = this.n('jamTimeout', 0)
    if (jt > 0 && this.belt) {
      for (const q of this.parts) {
        if (q.done || q.flapAt < 0) continue
        if (t - q.flapAt > jt) {
          if (q.stuck) {
            this.belt = false
            this.jamDetected = true
            this.jamT = round(t, 2)
            this.clearAt = t + 2
            this.log.push('jam! belt stop')
            this.rec.event({ t, kind: 'jam', src: String(q.id) })
          } else if (!q.done) {
            this.falseJam++
            q.flapAt = t + 99
          }
          break
        }
      }
    }
    this.rec.sample('beam', t, this.beamOn ? 1 : 0)
    this.rec.sample('queue', t, this.o('queue', 'fifo') === 'fifo' ? this.queue.length : this.single ? 1 : 0)
    void this.nextPartToCommand
    const allDone = this.parts.every((q) => q.done)
    if (allDone && t - this.lastBin > 0.3) this.done = true
    if (t > Number(this.p.duration ?? 30)) this.done = true
  }

  private exactEnter(t: number) {
    // the front crossed 0 within the last tick
    const q = this.cur
    if (!q || !this.belt) return t
    if (this.p.glitch === q.id - 1 && !q.refed && q.x > q.w / 2) return t - (q.x - q.w / 2 - 1) / this.v
    return t - q.x / this.v
  }

  private exactExit(t: number) {
    const q = this.cur
    if (!q) return t
    if (this.p.glitch === q.id - 1 && !q.refed && q.x - q.w < 0) return Math.max(this.enterAt, this.t - (q.x - q.w / 2 + 1) / this.v)
    const past = q.x - q.w
    return Math.max(this.enterAt, this.t - past / this.v)
  }

  frame() {
    const items: SkItem[] = []
    const X = (x: number) => 260 + x * 1.1
    items.push(sk.rect(X(-260), 120, 260 * 1.1 + 175 * 1.1, 26, { fill: 'muted', o: 0.35 }))
    items.push(sk.line(X(0), 100, X(0), 160, { c: this.beamOn ? 'bad' : 'warn', w: 2, dash: true }))
    items.push(sk.text(X(0), 94, '@sensor', { anchor: 'middle', size: 9 }))
    const ang = { small: -30, check: 0, large: 30 }[this.servoTarget]
    items.push(sk.line(X(FLAP), 133, X(FLAP) + 26 * Math.cos((ang * Math.PI) / 180), 133 + 26 * Math.sin((ang * Math.PI) / 180), { c: t2(this.t < this.servoUntil), w: 3 }))
    items.push(sk.text(X(FLAP), 94, '@flap', { anchor: 'middle', size: 9 }))
    ;(['small', 'check', 'large'] as Cls[]).forEach((k, i) => {
      items.push(sk.rect(X(EXIT) + 30, 60 + i * 60, 70, 40, { c: 'ink', fill: 'panel' }))
      items.push(sk.text(X(EXIT) + 65, 76 + i * 60, '@' + k, { anchor: 'middle', size: 9 }))
      items.push(sk.text(X(EXIT) + 65, 92 + i * 60, { t: '', post: `${this.bins[k]} / ${this.counts[k]}` }, { anchor: 'middle', size: 10, mono: true }))
    })
    for (const q of this.parts) {
      if (q.done || q.x < -270) continue
      items.push(sk.rect(X(q.x - q.w), 122, q.w * 1.1, 22, { fill: q.stuck ? 'bad' : 'accent', c: 'ink' }))
      items.push(sk.text(X(q.x - q.w / 2), 137, { t: '', post: String(q.id) }, { anchor: 'middle', size: 9 }))
    }
    if (!this.belt) items.push(sk.text(10, 20, '@stopped', { size: 11, bold: true, c: 'bad' }))
    this.log.slice(-6).forEach((l, i) => items.push(sk.text(10, 190 + i * 14, { t: '', post: l }, { size: 9, mono: true })))
    return { t: this.t, line: 0, sk: { w: 560, h: 280, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    const processed = this.parts.filter((q) => q.bin !== null).length
    const metrics = {
      processed,
      small: this.bins.small,
      large: this.bins.large,
      check: this.bins.check,
      counted: this.counted,
      countSmall: this.counts.small,
      countLarge: this.counts.large,
      countCheck: this.counts.check,
      balanceOk: this.counted === processed && this.counts.small === this.bins.small && this.counts.large === this.bins.large && this.counts.check === this.bins.check,
      misSorted: this.misSorted,
      measErr: round(this.measErr, 2),
      lateFlap: this.lateFlap,
      undetected: this.undetected,
      alarms: this.alarms,
      phantomExits: this.phantomExits,
      phantom: this.phantom,
      jamDetected: this.jamDetected,
      jamT: this.jamT,
      falseJam: this.falseJam,
      pile: this.piled.size,
      timeS: round(this.lastBin, 2),
    }
    const truth = { small: this.parts.filter((q) => classOf(q.w, 1) === 'small').length, large: this.parts.filter((q) => classOf(q.w, 1) === 'large').length, check: this.parts.filter((q) => classOf(q.w, 1) === 'check').length, parts: this.parts.length }
    return { channels: this.rec.list(), events: this.rec.events, metrics, truth, log: [], error: null }
  }
}

const t2 = (moving: boolean) => (moving ? 'warn' : 'ink') as 'warn' | 'ink'

export const sorterScene: SceneDef = { kind: 'sorter', sketch: true, create: (ctx: SceneContext) => new SorterRunner(ctx.params, ctx.config) }

void text
