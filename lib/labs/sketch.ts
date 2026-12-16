/**
 * A small drawing language for the lab scenes of the AI, Arduino and ESP32
 * modules: a scene describes what to draw in plain shapes (in a viewBox of
 * its own size) and the page draws it with theme colours. Texts are keys of
 * the scene's labels (`@key`, translated on the page) or numbers with a unit
 * (formatted with the reader's decimal separator), so scenes stay free of
 * language.
 *
 * The static part of a picture (axes, a map, the data table) is in the first
 * frame only (`base`); every frame carries the moving part (`sk`).
 */

export type SkColor = 'ink' | 'muted' | 'ok' | 'bad' | 'warn' | 'a' | 'b' | 'c' | 'd' | 'e' | 'accent' | 'panel' | 'bg' | 'none'

export interface SkText {
  /** A label key with '@' (from the scene's labels) or literal text (code, ids). */
  t?: string
  /** A number, formatted on the page; `d` digits, `u` unit. */
  n?: number
  d?: number
  u?: string
  /** Literal text after the label or number. */
  post?: string
}

export type SkItem =
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; c?: SkColor; w?: number; dash?: boolean; o?: number }
  | { k: 'arrow'; x1: number; y1: number; x2: number; y2: number; c?: SkColor; w?: number; dash?: boolean }
  | { k: 'rect'; x: number; y: number; w: number; h: number; c?: SkColor; fill?: SkColor; r?: number; o?: number; sw?: number; dash?: boolean }
  | { k: 'circle'; x: number; y: number; r: number; c?: SkColor; fill?: SkColor; o?: number; sw?: number }
  | { k: 'poly'; pts: number[]; c?: SkColor; fill?: SkColor; w?: number; closed?: boolean; dash?: boolean; o?: number }
  | ({ k: 'text'; x: number; y: number; size?: number; c?: SkColor; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; mono?: boolean } & SkText)
  /** A grey or two-colour image: `v` row by row, values 0…1 (or −1 for the "mark" colour). */
  | { k: 'cells'; x: number; y: number; w: number; h: number; cols: number; rows: number; v: number[]; hi?: SkColor }

export interface Sketch {
  w: number
  h: number
  items: SkItem[]
}

/** Builders that keep scene code short. */
export const sk = {
  line: (x1: number, y1: number, x2: number, y2: number, o: Partial<Extract<SkItem, { k: 'line' }>> = {}): SkItem => ({ k: 'line', x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), ...o }),
  arrow: (x1: number, y1: number, x2: number, y2: number, o: Partial<Extract<SkItem, { k: 'arrow' }>> = {}): SkItem => ({ k: 'arrow', x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), ...o }),
  rect: (x: number, y: number, w: number, h: number, o: Partial<Extract<SkItem, { k: 'rect' }>> = {}): SkItem => ({ k: 'rect', x: r1(x), y: r1(y), w: r1(w), h: r1(h), ...o }),
  circle: (x: number, y: number, r: number, o: Partial<Extract<SkItem, { k: 'circle' }>> = {}): SkItem => ({ k: 'circle', x: r1(x), y: r1(y), r: r1(r), ...o }),
  poly: (pts: number[], o: Partial<Extract<SkItem, { k: 'poly' }>> = {}): SkItem => ({ k: 'poly', pts: pts.map(r1), ...o }),
  text: (x: number, y: number, t: SkText | string, o: Partial<Extract<SkItem, { k: 'text' }>> = {}): SkItem => ({ k: 'text', x: r1(x), y: r1(y), ...(typeof t === 'string' ? { t } : t), ...o }),
  num: (x: number, y: number, n: number, d = 0, u?: string, o: Partial<Extract<SkItem, { k: 'text' }>> = {}): SkItem => ({ k: 'text', x: r1(x), y: r1(y), n, d, ...(u ? { u } : {}), ...o }),
  cells: (x: number, y: number, w: number, h: number, cols: number, rows: number, v: number[], hi?: SkColor): SkItem => ({ k: 'cells', x, y, w, h, cols, rows, v: v.map((q) => Math.round(q * 100) / 100), ...(hi ? { hi } : {}) }),
}

function r1(v: number): number {
  return Math.round(v * 10) / 10
}

/** A plot area: maps model values to the picture. */
export interface Axes {
  x: number
  y: number
  w: number
  h: number
  x0: number
  x1: number
  y0: number
  y1: number
}
export const ax = (a: Axes) => ({
  X: (v: number) => a.x + ((v - a.x0) / (a.x1 - a.x0 || 1)) * a.w,
  Y: (v: number) => a.y + a.h - ((v - a.y0) / (a.y1 - a.y0 || 1)) * a.h,
})

/** Axes with ticks and unit labels (base layer). */
export function axes(a: Axes, xLabel: string, yLabel: string, xTicks: number[], yTicks: number[], d = 0, dy = d): SkItem[] {
  const { X, Y } = ax(a)
  const out: SkItem[] = [sk.line(a.x, a.y + a.h, a.x + a.w, a.y + a.h, { c: 'muted' }), sk.line(a.x, a.y, a.x, a.y + a.h, { c: 'muted' })]
  for (const t of xTicks) out.push(sk.line(X(t), a.y + a.h, X(t), a.y + a.h + 4, { c: 'muted' }), sk.num(X(t), a.y + a.h + 16, t, d, undefined, { size: 10, anchor: 'middle', c: 'muted' }))
  for (const t of yTicks) out.push(sk.line(a.x - 4, Y(t), a.x, Y(t), { c: 'muted' }), sk.num(a.x - 6, Y(t) + 3, t, dy, undefined, { size: 10, anchor: 'end', c: 'muted' }))
  out.push(sk.text(a.x + a.w, a.y + a.h + 30, xLabel, { size: 11, anchor: 'end', c: 'muted' }), sk.text(a.x, a.y - 8, yLabel, { size: 11, c: 'muted' }))
  return out
}
