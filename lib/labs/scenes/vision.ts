/**
 * G04 "Robot vision": a camera above a conveyor. Frames are 160 × 120 grey
 * images (0…255) rendered from known objects on a dark belt, with uneven
 * light (a shadow gradient along x), a light level and seeded noise. The
 * pipeline runs on the pixels for real:
 *
 *   threshold (global value or local: column median × ratio) → mask (or the
 *   inverse) → connected components (4- or 8-neighbourhood) → minimum area →
 *   optional split of merged blobs by area → centre (first pixel, box centre
 *   or centroid) → tracking by nearest centre (max jump, memory frames) →
 *   counting at the line x = 80 (every frame / crossing / crossing with
 *   direction).
 *
 * The truth comes from the object list: masks, centres and the net count of
 * crossings ((last x ≥ line) − (first x ≥ line) per object). Mode `pixel`
 * reads one pixel; mode `pusher` models camera latency in front of a pusher.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, flag, num, rng, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

export const W = 160
export const H = 120

/** One object in a frame: centre x, y (px), size (px, odd), shape. */
export type Obj = [id: string, x: number, y: number, size?: number, shape?: 'sq' | 'L']

export interface VisionParams {
  mode?: 'count' | 'pixel' | 'pusher'
  frames?: Obj[][]
  line?: number
  /** Light level (1 = normal) and shadow depth (0…1 across x). */
  light?: number
  shadow?: number
  noise?: number
  /** Dark parts on a light belt. */
  darkParts?: boolean
  /** pusher: belt speed px/frame, true latency frames, pusher x. */
  speed?: number
  latency?: number
  pusherX?: number
  defaults?: Record<string, string | number | boolean>
}

const inside = (o: Obj, x: number, y: number) => {
  const s = o[3] ?? 11
  const h = (s - 1) / 2
  const [, cx, cy] = o
  if (x < cx - h || x > cx + h || y < cy - h || y > cy + h) return false
  if (o[4] === 'L') return x <= cx - h + Math.floor(s / 3) || y >= cy + h - Math.floor(s / 3)
  return true
}

function trueCentre(o: Obj): [number, number] {
  if (o[4] !== 'L') return [o[1], o[2]]
  let sx = 0
  let sy = 0
  let n = 0
  const s = o[3] ?? 11
  for (let y = o[2] - s; y <= o[2] + s; y++) for (let x = o[1] - s; x <= o[1] + s; x++) if (inside(o, x, y)) ((sx += x), (sy += y), n++)
  return [sx / n, sy / n]
}

interface Blob {
  n: number
  first: [number, number]
  sx: number
  sy: number
  x0: number
  x1: number
  y0: number
  y1: number
}

class VisionRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly p: VisionParams
  private readonly c: Record<string, string | number | boolean>
  private readonly m: Record<string, number | string | boolean> = {}
  private readonly truthV: Record<string, number> = {}
  private readonly frames: Obj[][]
  private readonly imgs: Uint8Array[] = []
  private readonly masks: Uint8Array[] = []
  private readonly dets: [number, number][][] = []
  private readonly counts: number[] = []
  private readonly duration: number
  private readonly line: number

  constructor(params: Params, cfg: Config, seed: number) {
    this.p = params as VisionParams
    this.c = { thrMode: 'global', thr: 128, ratio: 1.6, invert: false, conn: 8, minArea: 1, split: false, centre: 'centroid', countMode: 'crossing', maxJump: 30, memory: 0, compensate: false, latEst: 0, ...(this.p.defaults ?? {}), ...cfg } as Record<string, string | number | boolean>
    this.frames = this.p.frames ?? [[['A', 65, 60]]]
    this.line = this.p.line ?? 80
    const r = rng(seed + 11)
    for (const f of this.frames) this.imgs.push(this.render(f, r))
    const mode = this.p.mode ?? 'count'
    if (mode === 'pixel') this.pixel()
    else if (mode === 'pusher') this.pusher()
    else this.pipeline()
    this.duration = Math.max(1, this.frames.length * 0.5)
    this.rec.add('count', '', 1)
  }

  private render(f: Obj[], r: () => number): Uint8Array {
    const img = new Uint8Array(W * H)
    const light = this.p.light ?? 1
    const shadow = this.p.shadow ?? 0
    const noise = this.p.noise ?? 0.02
    const belt = this.p.darkParts ? 0.75 : 0.28
    const part = this.p.darkParts ? 0.15 : 0.82
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const g = light * (1 - shadow * (x / (W - 1)))
        const base = f.some((o) => inside(o, x, y)) ? part : belt
        img[y * W + x] = Math.max(0, Math.min(255, Math.round((base * g + (r() - 0.5) * 2 * noise) * 255)))
      }
    return img
  }

  private truthMask(f: Obj[]): Uint8Array {
    const m = new Uint8Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f.some((o) => inside(o, x, y))) m[y * W + x] = 1
    return m
  }

  private mask(img: Uint8Array): Uint8Array {
    const m = new Uint8Array(W * H)
    const inv = flag(this.c.invert)
    if (text(this.c.thrMode) === 'local') {
      const ratio = num(this.c.ratio, 1.6)
      for (let x = 0; x < W; x++) {
        const col: number[] = []
        for (let y = 0; y < H; y++) col.push(img[y * W + x])
        col.sort((a, b) => a - b)
        const med = col[col.length >> 1]
        for (let y = 0; y < H; y++) {
          const v = img[y * W + x]
          m[y * W + x] = (inv ? v < med / ratio : v > med * ratio) ? 1 : 0
        }
      }
    } else {
      const thr = num(this.c.thr, 128)
      for (let i = 0; i < W * H; i++) m[i] = (inv ? img[i] < thr : img[i] > thr) ? 1 : 0
    }
    return m
  }

  private blobs(m: Uint8Array): Blob[] {
    const seen = new Uint8Array(W * H)
    const out: Blob[] = []
    const eight = String(this.c.conn ?? 8) !== '4'
    const nb = eight ? [-1, 0, 1, 0, 0, -1, 0, 1, -1, -1, 1, 1, -1, 1, 1, -1] : [-1, 0, 1, 0, 0, -1, 0, 1]
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        if (!m[i] || seen[i]) continue
        const b: Blob = { n: 0, first: [x, y], sx: 0, sy: 0, x0: x, x1: x, y0: y, y1: y }
        const st = [i]
        seen[i] = 1
        while (st.length) {
          const j = st.pop() as number
          const px = j % W
          const py = (j - px) / W
          b.n++
          b.sx += px
          b.sy += py
          b.x0 = Math.min(b.x0, px)
          b.x1 = Math.max(b.x1, px)
          b.y0 = Math.min(b.y0, py)
          b.y1 = Math.max(b.y1, py)
          for (let k = 0; k < nb.length; k += 2) {
            const qx = px + nb[k]
            const qy = py + nb[k + 1]
            if (qx < 0 || qy < 0 || qx >= W || qy >= H) continue
            const q = qy * W + qx
            if (m[q] && !seen[q]) ((seen[q] = 1), st.push(q))
          }
        }
        out.push(b)
      }
    return out
  }

  private centres(bs: Blob[]): [number, number][] {
    const min = num(this.c.minArea, 1)
    const kept = bs.filter((b) => b.n >= min)
    const how = text(this.c.centre, 'centroid')
    const typical = 121
    const out: [number, number][] = []
    for (const b of kept) {
      const k = flag(this.c.split) ? Math.max(1, Math.round(b.n / typical)) : 1
      if (k > 1) {
        const w = (b.x1 - b.x0 + 1) / k
        for (let j = 0; j < k; j++) out.push([round(b.x0 + w * (j + 0.5) - 0.5, 2), round((b.y0 + b.y1) / 2, 2)])
        continue
      }
      if (how === 'first') out.push(b.first)
      else if (how === 'box') out.push([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2])
      else out.push([round(b.sx / b.n, 2), round(b.sy / b.n, 2)])
    }
    return out.sort((a, b) => a[0] - b[0])
  }

  private pipeline() {
    let errSum = 0
    let centreErr = 0
    let blobsOk = true
    for (let i = 0; i < this.frames.length; i++) {
      const mk = this.mask(this.imgs[i])
      this.masks.push(mk)
      const tm = this.truthMask(this.frames[i])
      let e = 0
      for (let j = 0; j < W * H; j++) if (mk[j] !== tm[j]) e++
      errSum += e / (W * H)
      const d = this.centres(this.blobs(mk))
      this.dets.push(d)
      if (d.length !== this.frames[i].length) blobsOk = false
      for (const o of this.frames[i]) {
        const [tx, ty] = trueCentre(o)
        const best = d.reduce((m, q) => Math.min(m, Math.hypot(q[0] - tx, q[1] - ty)), Infinity)
        if (Number.isFinite(best)) centreErr = Math.max(centreErr, best)
      }
    }
    // tracking and counting
    const mode = text(this.c.countMode, 'crossing')
    const maxJump = num(this.c.maxJump, 30)
    const memory = Math.round(num(this.c.memory, 0))
    interface Tr {
      x: number
      y: number
      miss: number
    }
    let tracks: Tr[] = []
    let count = 0
    let newTracks = 0
    let had = false
    for (const d of this.dets) {
      if (mode === 'perFrame') count += d.filter((q) => q[0] >= this.line).length
      if (mode === 'class') {
        if (d.length > 0 && !had) count++
        had = d.length > 0
      }
      const used = new Set<number>()
      const next: Tr[] = []
      for (const tr of tracks) {
        let bi = -1
        let bd = Infinity
        d.forEach((q, k) => {
          if (used.has(k)) return
          const dist = Math.hypot(q[0] - tr.x, q[1] - tr.y)
          if (dist < bd) ((bd = dist), (bi = k))
        })
        if (bi >= 0 && bd <= maxJump) {
          used.add(bi)
          const [nx, ny] = d[bi]
          if (mode === 'crossing' || mode === 'dir') {
            if (tr.x < this.line && nx >= this.line) count++
            else if (mode === 'dir' && tr.x >= this.line && nx < this.line) count--
          }
          next.push({ x: nx, y: ny, miss: 0 })
        } else if (tr.miss < memory) next.push({ ...tr, miss: tr.miss + 1 })
      }
      d.forEach((q, k) => {
        if (!used.has(k)) {
          next.push({ x: q[0], y: q[1], miss: 0 })
          if (this.dets.indexOf(d) > 0) newTracks++
        }
      })
      tracks = next
      this.counts.push(count)
    }
    // truth: net crossings per object
    const first = new Map<string, number>()
    const last = new Map<string, number>()
    this.frames.forEach((f) => f.forEach((o) => (first.has(o[0]) || first.set(o[0], o[1]), last.set(o[0], o[1]))))
    let truth = 0
    for (const [id, x0] of first) truth += (Number((last.get(id) as number) >= this.line) - Number(x0 >= this.line))
    const f0 = this.dets[0] ?? []
    Object.assign(this.m, {
      maskErr: round((errSum / this.frames.length) * 100, 2),
      blobs: f0.length,
      blobsOk,
      centreErr: round(centreErr, 2),
      x0: f0.length ? round(f0[0][0], 1) : -1,
      count,
      countOk: count === truth,
      newTracks,
      frames: this.frames.length,
    })
    this.truthV.count = truth
    this.truthV.objects = this.frames[0]?.length ?? 0
    this.truthV.ids = first.size
  }

  private pixel() {
    const x = Math.round(num(this.c.px, 0))
    const y = Math.round(num(this.c.py, 0))
    const img = this.imgs[0]
    const v = img[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))]
    const f = this.frames[0]
    const on = f.some((o) => inside(o, x, y))
    Object.assign(this.m, { value: v, onPart: on, px: x, py: y, xMm: round(x * 2, 1) })
    const bgPx: number[] = []
    for (let i = 0; i < W * H; i++) if (!f.some((o) => inside(o, i % W, Math.floor(i / W)))) bgPx.push(img[i])
    bgPx.sort((a, b) => a - b)
    this.truthV.bg = bgPx[bgPx.length >> 1]
    const [cx, cy] = f[0] ? trueCentre(f[0]) : [0, 0]
    Object.assign(this.truthV, { cx, cy, cxMm: cx * 2 })
  }

  private pusher() {
    // parts pass under the pusher; the camera sees each frame `latency` frames late
    const v = this.p.speed ?? 6
    const lat = this.p.latency ?? 2
    const px = this.p.pusherX ?? 120
    const est = flag(this.c.compensate) ? num(this.c.latEst, 0) : 0
    let hits = 0
    const ids = new Set<string>()
    for (const f of this.frames) for (const o of f) ids.add(o[0])
    const misses: number[] = []
    for (const id of ids) {
      // first frame where the (delayed) image shows the part at or past the trigger
      for (let k = 0; k < this.frames.length; k++) {
        const o = this.frames[k].find((q) => q[0] === id)
        if (!o) continue
        const seenX = o[1] // what the camera reports at frame k + lat
        const predicted = seenX + v * est
        if (predicted >= px - v / 2) {
          const actual = seenX + v * lat
          const err = Math.abs(actual - px)
          misses.push(round(err, 1))
          if (err <= 5) hits++
          break
        }
      }
    }
    Object.assign(this.m, { hits, maxMiss: misses.length ? Math.max(...misses) : 0, latencyMs: lat * 50 })
    this.truthV.parts = ids.size
    this.truthV.latency = lat
  }

  step(): void {
    this.t = round(this.t + 0.01, 3)
    const k = Math.min(this.frames.length - 1, Math.floor(this.t / 0.5))
    this.rec.sample('count', this.t, this.counts[k] ?? 0)
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const k = Math.min(this.frames.length - 1, Math.floor(this.t / 0.5))
    const showMask = text(this.c.view, 'image') === 'mask' && this.masks[k]
    const img = this.imgs[k]
    const cols = 80
    const rows = 60
    const v: number[] = []
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = r * 2 * W + c * 2
        v.push(showMask ? (this.masks[k][i] ? 1 : 0) : img[i] / 255)
      }
    const S = 3.2 // screen px per image px / 2
    const X0 = 20
    const Y0 = 30
    items.push(sk.cells(X0, Y0, cols * S, rows * S, cols, rows, v))
    const sx = (x: number) => X0 + (x / W) * cols * S
    const sy = (y: number) => Y0 + (y / H) * rows * S
    if ((this.p.mode ?? 'count') === 'count') {
      items.push(sk.line(sx(this.line), Y0 - 6, sx(this.line), Y0 + rows * S + 6, { c: 'warn', w: 2, dash: true }))
      for (const [x, y] of this.dets[k] ?? []) items.push(sk.circle(sx(x), sy(y), 5, { c: 'bad', sw: 2 }), sk.text(sx(x), sy(y) - 9, `${round(x, 1)}`, { anchor: 'middle', size: 10, mono: true, c: 'bad' }))
      items.push(sk.text(X0, 20, { t: '@frameN', post: ` ${k + 1} / ${this.frames.length}` }, { size: 12, bold: true }))
      items.push(sk.text(X0 + cols * S + 20, Y0 + 20, '@countLbl', { size: 12, bold: true }), sk.num(X0 + cols * S + 20, Y0 + 50, this.counts[k] ?? 0, 0, undefined, { size: 26, bold: true }))
    }
    if (this.p.mode === 'pixel') {
      const x = num(this.m.px, 0)
      const y = num(this.m.py, 0)
      items.push(sk.line(sx(x), Y0, sx(x), Y0 + rows * S, { c: 'accent', w: 1 }), sk.line(X0, sy(y), X0 + cols * S, sy(y), { c: 'accent', w: 1 }), sk.circle(sx(x), sy(y), 4, { c: 'accent', sw: 2 }))
      items.push(sk.text(X0 + cols * S + 20, Y0 + 20, { t: '@pixelLbl', post: ` (${x}, ${y})` }, { size: 12, bold: true }), sk.num(X0 + cols * S + 20, Y0 + 50, num(this.m.value, 0), 0, undefined, { size: 24, bold: true }))
      items.push(sk.text(X0, Y0 + rows * S + 16, '0', { size: 10, mono: true }), sk.text(X0 + cols * S, Y0 + rows * S + 16, `${W} x`, { size: 10, mono: true, anchor: 'end' }), sk.text(X0 - 4, Y0 + rows * S, `${H} y`, { size: 10, mono: true, anchor: 'end' }))
    }
    if (this.p.mode === 'pusher') {
      items.push(sk.line(sx(this.p.pusherX ?? 120), Y0, sx(this.p.pusherX ?? 120), Y0 + rows * S, { c: 'bad', w: 3 }))
      items.push(sk.text(X0 + cols * S + 20, Y0 + 20, { t: '@hitsLbl', post: ` ${this.m.hits} / ${this.truthV.parts}` }, { size: 12, bold: true }))
    }
    return { t: this.t, line: 0, sk: { w: 640, h: rows * S + 60, items }, aria: '@scene', out: [] as { k: string; v: { n: number; d: number } }[] }
  }

  finish() {
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.m, truth: this.truthV, log: [], error: null }
  }
}

export const visionScene: SceneDef = { kind: 'vision', sketch: true, create: (ctx: SceneContext) => new VisionRunner(ctx.params, ctx.config, ctx.seed ?? 1) }
