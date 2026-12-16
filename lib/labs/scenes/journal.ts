/**
 * E09 "Log and recovery": what an ESP32 keeps across restarts.
 *
 * A scripted, deterministic teaching model (no real flash timing): each
 * scenario (`sc`) is a short story of operations — writes to NVS
 * (Preferences), records in a flash log, a power cut at a FIXED point of a
 * write (`cutAt`), a restart and the recovery — shown as a timeline. The
 * learner's choices are the config keys listed in each scenario.
 * Flash endurance in the model: 100 000 erase cycles per sector, NVS spreads
 * writes over 20 sectors.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

interface Slot { v: number | string; ok: boolean }
interface Line { k: string; post: string; slots?: Slot[]; bad?: boolean }

const STEP_S = 0.45

class JournalRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly c: Record<string, unknown>
  private readonly p: Record<string, unknown>
  private readonly lines: Line[] = []
  private readonly m: Record<string, number | boolean> = {}
  private readonly truth: Record<string, number> = {}

  constructor(params: Params, cfg: Config) {
    this.p = params as Record<string, unknown>
    this.c = { ...(params as Record<string, unknown>), ...(cfg as Record<string, unknown>) }
    const sc = this.s('sc', 'ram')
    const run: Record<string, () => void> = {
      ram: () => this.ram(),
      readonly: () => this.readonly(),
      keys: () => this.keys(),
      version: () => this.version(),
      range: () => this.range(),
      rate: () => this.rate(),
      ring: () => this.ring(),
      cut: () => this.cut(),
      pick: () => this.pick(),
      migrate: () => this.migrate(),
      ack: () => this.ack(),
      project: () => this.project(),
    }
    ;(run[sc] ?? run.ram)()
    this.rec.add('step', '', 0.01)
  }

  private s(k: string, d: string) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : text(v as string)
  }
  private n(k: string, d: number) {
    const v = this.c[k]
    return v === undefined || v === null || v === '' ? d : Number(v)
  }
  private L(k: string, post = '', extra: Partial<Line> = {}) {
    this.lines.push({ k, post, ...extra })
  }

  // L1 — settings in RAM vs NVS
  private ram() {
    const nvs = this.s('store', 'ram') === 'nvs'
    this.L('set', 'speed = 120')
    this.L(nvs ? 'nvsPut' : 'ramSet', 'speed = 120')
    this.L('reset')
    this.L('boot')
    const v = nvs ? 120 : 80
    this.L('load', `speed = ${v}`, { bad: !nvs })
    this.m.survived = nvs
    this.m.loaded = v
  }

  // L2 — Preferences opened read-only
  private readonly() {
    const ro = this.s('openMode', 'readonly') === 'readonly'
    this.L('begin', ro ? 'prefs.begin("cfg", true)' : 'prefs.begin("cfg", false)')
    this.L('nvsPut', ro ? 'putInt("speed", 120) → 0' : 'putInt("speed", 120) → 4', { bad: ro })
    this.L('end')
    this.L('reset')
    this.L('load', `speed = ${ro ? 80 : 120}`, { bad: ro })
    this.m.saved = !ro
    this.m.bytesWritten = ro ? 0 : 4
  }

  // L3 — two modules share a namespace and a key
  private keys() {
    const split = this.s('ns', 'shared') === 'split'
    this.L('nvsPut', split ? 'motor/speed = 120' : 'cfg/speed = 120')
    this.L('nvsPut', split ? 'radio/speed = 6' : 'cfg/speed = 6', { bad: !split })
    this.L('reset')
    this.L('load', split ? 'motor/speed = 120' : 'cfg/speed = 6', { bad: !split })
    this.m.conflicts = split ? 0 : 1
    this.m.motorSpeed = split ? 120 : 6
  }

  // L4 — a binary blob read by a newer firmware
  private version() {
    const tag = this.s('versioned', 'none') === 'tag'
    this.L('blob', tag ? 'v1: [ver=1, speed=120, gain=3]' : 'v1: [speed=120, gain=3]')
    this.L('flash', 'firmware 2: [speed, mode, gain]')
    this.L('reset')
    if (tag) {
      this.L('check', 'ver 1 ≠ 2 → defaults + warning')
      this.L('load', 'speed=120 gain=3 mode=0')
    } else {
      this.L('load', 'speed=120 mode=3 gain=0', { bad: true })
    }
    this.m.garbage = !tag
    this.m.detected = tag
    this.m.gain = tag ? 3 : 0
  }

  // L5 — a stored value out of range
  private range() {
    const on = this.s('validate', 'off') === 'on'
    const raw = Number(this.p.raw ?? 9000)
    this.L('load', `speed = ${raw}`, { bad: true })
    if (on) {
      this.L('check', `${raw} ∉ [0, 255] → default 120`)
      this.L('exec', 'motor(120)')
    } else this.L('exec', `motor(${raw})`, { bad: true })
    this.m.outOfRange = !on
    this.m.used = on ? 120 : raw
  }

  // L6 — how often to write
  private rate() {
    const pol = this.s('writePolicy', 'everyLoop')
    const perDay = pol === 'everyLoop' ? 8_640_000 : pol === 'periodic' ? 1440 : 50
    const lifeDays = (100_000 * 20) / perDay
    this.L('policy', pol)
    this.L('writes', `${perDay} / day`)
    this.L('wear', `${round(lifeDays / 365, 2)} years`, { bad: lifeDays / 365 < 10 })
    this.m.writesPerDay = perDay
    this.m.lifeYears = round(lifeDays / 365, 2)
    this.m.lostOnCut = pol === 'periodic' ? 1 : 0
  }

  // L7 — a ring log of 8 slots, 12 records
  private ring() {
    const pol = this.s('full', 'stop')
    const N = 8
    let slots: Slot[] = []
    let lostNew = 0
    let erased = 0
    for (let r = 1; r <= 12; r++) {
      if (slots.length < N) slots.push({ v: r, ok: true })
      else if (pol === 'stop') lostNew++
      else if (pol === 'eraseAll') {
        erased += slots.length
        slots = [{ v: r, ok: true }]
      } else {
        slots.shift()
        slots.push({ v: r, ok: true })
      }
      if (r >= 8) this.L('append', `#${r}`, { slots: [...slots], bad: pol === 'stop' && r > N })
    }
    this.m.lostNew = lostNew
    this.m.kept = slots.length
    this.m.erased = erased
    this.m.newest = Number(slots[slots.length - 1]?.v ?? 0)
  }

  /** Writing version `v` with a method, cut at a point. Returns the slots after a restart. */
  private write(slots: Slot[], v: number, method: string, cut: string | null): Slot[] {
    const next = slots.map((x) => ({ ...x }))
    if (method === 'inplace') {
      this.L('write', `slot A ← v${v}`)
      if (cut) {
        next[0] = { v: `${v}?`, ok: false }
        this.L('cut', cut, { slots: next, bad: true })
      } else {
        next[0] = { v, ok: true }
        this.L('commit', `v${v} CRC ok`, { slots: next })
      }
      return next
    }
    // A/B: write into the slot that does not hold the newest valid version
    const tgt = next[0].ok && (next[1]?.ok ? Number(next[0].v) >= Number(next[1].v) : true) ? 1 : 0
    while (next.length < 2) next.push({ v: '—', ok: false })
    this.L('write', `slot ${tgt ? 'B' : 'A'} ← v${v}`)
    if (cut === 'payload') {
      next[tgt] = { v: `${v}?`, ok: false }
      this.L('cut', 'payload', { slots: next, bad: true })
    } else if (cut === 'beforeCommit') {
      next[tgt] = { v, ok: false }
      this.L('cut', 'before CRC', { slots: next, bad: true })
    } else {
      next[tgt] = { v, ok: true }
      this.L('commit', `v${v} CRC ok`, { slots: next })
    }
    return next
  }

  private load(slots: Slot[], pick: string) {
    let best: Slot | null = null
    for (const x of slots) {
      const num = typeof x.v === 'number' ? x.v : parseInt(String(x.v), 10)
      if (Number.isNaN(num)) continue
      if (pick === 'newestValid' && !x.ok) continue
      if (!best || num > (typeof best.v === 'number' ? best.v : parseInt(String(best.v), 10))) best = x
    }
    const v = best ? (typeof best.v === 'number' ? best.v : parseInt(String(best.v), 10)) : 0
    const ok = !!best && best.ok
    this.L('reset')
    this.L('load', best ? `v${v}${ok ? '' : ' (broken)'}` : 'nothing → defaults', { slots, bad: !ok })
    return { v, ok }
  }

  // L8 — write method under a power cut
  private cut() {
    const method = this.s('writeMethod', 'inplace')
    const cutAt = (this.p.cutAt as string) ?? 'payload'
    let slots: Slot[] = method === 'inplace' ? [{ v: 7, ok: true }] : [{ v: 7, ok: true }, { v: '—', ok: false }]
    this.L('saved', 'v7', { slots })
    slots = this.write(slots, 8, method, cutAt)
    const r = this.load(slots, 'newestValid')
    this.m.validAfter = r.ok
    this.m.loadedVersion = r.v
  }

  // L9 — choosing the last whole version
  private pick() {
    const pick = this.s('pick', 'newestSeq')
    const cutAt = (this.p.cutAt as string | null) ?? 'beforeCommit'
    let slots: Slot[] = [{ v: 7, ok: true }, { v: '—', ok: false }]
    this.L('saved', 'v7', { slots })
    slots = this.write(slots, 8, 'ab', cutAt === 'none' ? null : cutAt)
    const r = this.load(slots, pick)
    const expect = cutAt === 'none' ? 8 : 7
    this.m.loadedVersion = r.v
    this.m.loadedOk = r.ok && r.v === expect
    this.truth.expected = expect
  }

  // L10 — migrating an old schema
  private migrate() {
    const how = this.s('migrate', 'reset')
    this.L('blob', 'v1: speed=150 name="R2"')
    this.L('flash', 'firmware 2: v2 adds mode')
    this.L('reset')
    if (how === 'reset') this.L('load', 'v1 ≠ v2 → speed=120 name="" mode=0', { bad: true })
    else if (how === 'raw') this.L('load', 'speed=150 name="R2\\x03" mode=82', { bad: true })
    else {
      this.L('migrate', 'v1 → v2: copy speed, name; mode = 0')
      this.L('nvsPut', 'v2 saved')
      this.L('load', 'speed=150 name="R2" mode=0')
    }
    this.m.settingsKept = how === 'migrate'
    this.m.garbage = how === 'raw'
    this.m.speed = how === 'reset' ? 120 : 150
  }

  /** Uploading a queue of records 1…n with acks; one late ack for an already deleted record. */
  private upload(n: number, lateAfter: number, mode: string) {
    const q = Array.from({ length: n }, (_, i) => i + 1)
    const delivered = new Set<number>()
    let lost = 0
    let dup = 0
    const sent: number[] = []
    for (let step = 0; q.length && step < 20; step++) {
      const head = q[0]
      sent.push(head)
      if (delivered.has(head)) dup++
      delivered.add(head)
      // the ack for `head` arrives twice when it is the "late" record: once now, once after the next send
      const del = (seq: number) => {
        if (mode === 'seq') {
          const i = q.indexOf(seq)
          if (i >= 0) q.splice(i, 1)
          this.L('ack', `#${seq} → delete #${i >= 0 ? seq : '—'}`)
        } else {
          const gone = q.shift()
          if (gone !== undefined && gone !== seq) {
            if (!delivered.has(gone)) lost++
            this.L('ack', `#${seq} → delete #${gone}`, { bad: true })
          } else this.L('ack', `#${seq} → delete #${gone ?? '—'}`)
        }
      }
      this.L('send', `#${head}`)
      del(head)
      if (head === lateAfter) {
        // a repeated (late) ack for the same record comes in after a new record was logged
        this.L('append', `#${n + 1} (new)`)
        q.push(n + 1)
        del(head)
      }
    }
    // anything left that was never delivered is lost
    const total = n + (lateAfter > 0 ? 1 : 0)
    for (let r = 1; r <= total; r++) if (!delivered.has(r) && !q.includes(r)) lost += 0
    const missing = Array.from({ length: total }, (_, i) => i + 1).filter((r) => !delivered.has(r)).length
    return { delivered: delivered.size, lost: Math.max(lost, missing), dup }
  }

  // L11 — the error: an ack for an old packet deletes a new record
  private ack() {
    const r = this.upload(Number(this.p.records ?? 5), Number(this.p.lateAfter ?? 3), this.s('ackMode', 'head'))
    this.m.delivered = r.delivered
    this.m.lostRecords = r.lost
    this.m.duplicates = r.dup
    this.truth.records = Number(this.p.records ?? 5) + 1
  }

  // L12 — the black box
  private project() {
    const method = this.s('writeMethod', 'inplace')
    const pick = this.s('pick', 'newestSeq')
    let slots: Slot[] = method === 'inplace' ? [{ v: 7, ok: true }] : [{ v: 7, ok: true }, { v: '—', ok: false }]
    this.L('saved', 'v7', { slots })
    slots = this.write(slots, 8, method, 'beforeCommit')
    const r1 = this.load(slots, pick)
    slots = this.write(method === 'inplace' ? slots : slots, 8, method, null)
    const r2 = this.load(slots, pick)
    const full = this.s('full', 'stop')
    const kept = full === 'ring' ? 8 : full === 'eraseAll' ? 4 : 8
    const lostNew = full === 'stop' ? 4 : 0
    this.L('log', `12 records → ${kept} kept, ${lostNew} lost`, { bad: lostNew > 0 || kept < 8 })
    const up = this.upload(Number(this.p.records ?? 5), Number(this.p.lateAfter ?? 3), this.s('ackMode', 'head'))
    this.m.afterCut = r1.v
    this.m.afterCutOk = r1.ok && r1.v === 7
    this.m.afterFinish = r2.v
    this.m.afterFinishOk = r2.ok && r2.v === 8
    this.m.kept = kept
    this.m.lostNew = lostNew
    this.m.delivered = up.delivered
    this.m.lostRecords = up.lost
    this.truth.expected = 7
    this.truth.records = Number(this.p.records ?? 5) + 1
  }

  step(): void {
    this.t = round(this.t + 0.01, 2)
    const shown = Math.min(this.lines.length, Math.floor(this.t / STEP_S) + 1)
    this.rec.sample('step', this.t, shown)
    const prev = Math.min(this.lines.length, Math.floor((this.t - 0.01) / STEP_S) + 1)
    if (shown > prev) {
      const l = this.lines[shown - 1]
      this.rec.event({ t: this.t, kind: l.k, src: l.post })
    }
    if (this.t >= this.lines.length * STEP_S + 0.5) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const shown = Math.min(this.lines.length, Math.floor(this.t / STEP_S) + 1)
    let slots: Slot[] | undefined
    this.lines.slice(0, shown).forEach((l, i) => {
      if (l.slots) slots = l.slots
      const y = 18 + i * 16
      if (y < 300) items.push(sk.text(10, y, { t: '@' + l.k, post: ' ' + l.post }, { size: 10, mono: true, c: l.bad ? 'bad' : undefined }))
    })
    if (slots) {
      items.push(sk.text(360, 18, '@slots', { size: 10, bold: true }))
      slots.forEach((x, i) => {
        const col = i % 4
        const row = Math.floor(i / 4)
        items.push(sk.rect(360 + col * 34, 28 + row * 34, 30, 28, { fill: x.ok ? 'ok' : 'bad', o: 0.5, c: 'ink' }))
        items.push(sk.text(375 + col * 34, 46 + row * 34, { t: '', post: String(x.v) }, { anchor: 'middle', size: 10, mono: true }))
      })
    }
    return { t: this.t, line: 0, sk: { w: 500, h: Math.max(120, 30 + this.lines.length * 16), items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    return { channels: this.rec.list(), events: this.rec.events, metrics: { ...this.m, steps: this.lines.length }, truth: { ...this.truth }, log: [], error: null }
  }
}

export const journalScene: SceneDef = { kind: 'journal', sketch: true, create: (ctx: SceneContext) => new JournalRunner(ctx.params, ctx.config) }

void ((): number => STEP_S)
