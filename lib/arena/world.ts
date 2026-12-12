/**
 * The Robo-arena: a floor with black lines and coloured zones, walls,
 * obstacles and cubes, and the robot's geometry. Units are centimetres,
 * x to the right, y down the mat (as on a drawing), angles in radians,
 * 0 = facing +x, turning towards +y is positive.
 */

export interface Vec {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Zone extends Rect {
  /** finish: stop inside; checkpoint: drive through, in order; garage: park here. */
  kind: 'start' | 'finish' | 'checkpoint' | 'garage'
  label?: string
}

export interface World {
  w: number
  h: number
  /** Black lines on the floor: polylines, 3 cm wide. */
  lines: Vec[][]
  /** A black ring (the sumo boundary): centre and radius of the line's middle. */
  ring?: { x: number; y: number; r: number }
  zones: Zone[]
  /** Walls and obstacles: solid boxes (the arena border is added automatically). */
  walls: Rect[]
  /** Cubes the robot can push: centre and half size. */
  cubes: { x: number; y: number; s: number }[]
  start: { x: number; y: number; a: number }
}

/** The robot: a two-wheel car with an Arduino Uno on top. */
export const ROBOT = {
  /** Distance between the wheels, cm. */
  track: 13,
  wheelR: 3.3,
  /** Collision circle around the centre, cm. */
  radius: 9.5,
  /** Body length and width, cm (for drawing). */
  length: 19,
  width: 14,
  /** Full speed of a wheel at 100% PWM, cm/s. */
  vmax: 36,
  /** Motors start to turn above this PWM share (stiction), as real TT motors do. */
  deadband: 0.12,
  /** How fast a motor follows its PWM, ms. */
  tauMs: 110,
  /** Ultrasonic sensor: forward offset from the centre, cm. */
  sonarX: 9.5,
  /** Line sensors: forward offset and sideways offset (±), cm. */
  lineX: 7.5,
  lineY: 2.6,
  /** A black line is this wide, cm. */
  lineWidth: 3,
} as const

export const LINE_HALF = ROBOT.lineWidth / 2

// ── Geometry helpers ────────────────────────────────────────────────────

export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** How black the floor is at `p`, 0 (white) … 1 (black), with a soft edge as a real sensor sees it. */
export function blackness(world: World, p: Vec): number {
  let d = Infinity
  for (const line of world.lines) for (let i = 1; i < line.length; i++) d = Math.min(d, distToSegment(p, line[i - 1], line[i]))
  if (world.ring) d = Math.min(d, Math.abs(Math.hypot(p.x - world.ring.x, p.y - world.ring.y) - world.ring.r))
  // The sensor sees a spot about 1 cm wide: the value fades over the edge of the line.
  const edge = 0.6
  if (d <= LINE_HALF - edge) return 1
  if (d >= LINE_HALF + edge) return 0
  return (LINE_HALF + edge - d) / (2 * edge)
}

/** Every solid box, the arena border included. */
export function solids(world: World): Rect[] {
  const t = 4
  return [
    { x: -t, y: -t, w: world.w + 2 * t, h: t },
    { x: -t, y: world.h, w: world.w + 2 * t, h: t },
    { x: -t, y: 0, w: t, h: world.h },
    { x: world.w, y: 0, w: t, h: world.h },
    ...world.walls,
  ]
}

/** Distance along a ray to the first box, or Infinity. */
export function rayToRect(o: Vec, dir: Vec, r: Rect): number {
  let tmin = -Infinity
  let tmax = Infinity
  for (const [p, d, lo, hi] of [
    [o.x, dir.x, r.x, r.x + r.w],
    [o.y, dir.y, r.y, r.y + r.h],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return Infinity
      continue
    }
    let t1 = (lo - p) / d
    let t2 = (hi - p) / d
    if (t1 > t2) [t1, t2] = [t2, t1]
    tmin = Math.max(tmin, t1)
    tmax = Math.min(tmax, t2)
    if (tmin > tmax) return Infinity
  }
  if (tmax < 0) return Infinity
  return Math.max(0, tmin)
}

export function rayToCircle(o: Vec, dir: Vec, c: Vec, r: number): number {
  const fx = o.x - c.x
  const fy = o.y - c.y
  const b = fx * dir.x + fy * dir.y
  const cc = fx * fx + fy * fy - r * r
  const disc = b * b - cc
  if (disc < 0) return Infinity
  const t = -b - Math.sqrt(disc)
  return t >= 0 ? t : cc < 0 ? 0 : Infinity
}

/** Pushes a circle out of a box; returns the push (zero when they do not touch). */
export function circleOutOfRect(c: Vec, r: number, box: Rect): Vec {
  const nx = Math.max(box.x, Math.min(c.x, box.x + box.w))
  const ny = Math.max(box.y, Math.min(c.y, box.y + box.h))
  const dx = c.x - nx
  const dy = c.y - ny
  const d = Math.hypot(dx, dy)
  if (d >= r) return { x: 0, y: 0 }
  if (d > 1e-6) return { x: (dx / d) * (r - d), y: (dy / d) * (r - d) }
  // The centre is inside the box: push out the shortest way.
  const left = c.x - box.x
  const right = box.x + box.w - c.x
  const top = c.y - box.y
  const bottom = box.y + box.h - c.y
  const m = Math.min(left, right, top, bottom)
  if (m === left) return { x: -(left + r), y: 0 }
  if (m === right) return { x: right + r, y: 0 }
  if (m === top) return { x: 0, y: -(top + r) }
  return { x: 0, y: bottom + r }
}

export const inRect = (p: Vec, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
