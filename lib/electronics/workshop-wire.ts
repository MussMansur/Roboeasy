import type { Lead, Piece, XYZ } from './rover'

// Intermediate clips are fixed to the chassis. Endpoints follow their parts.
export function cablePath(board: Piece, part: Piece, shield: boolean, lead: Lead, i: number): XYZ[] {
  const yaw = (board.angle * Math.PI) / 180
  const y = board.position[1] + (shield ? 1.85 : 0.9)
  const offset = lead.pin < 0 ? ((i % 12) - 5.5) * 0.25 : ((lead.pin % 14) - 6.5) * 0.27
  const side = lead.pin === -2 || (lead.pin >= 0 && lead.pin < 14) ? -1 : 1
  const edge = side * (board.size[2] / 2 - 0.2)
  const x = board.position[0] + offset * Math.cos(yaw) - edge * Math.sin(yaw)
  const z = board.position[2] + offset * Math.sin(yaw) + edge * Math.cos(yaw)
  const [dx, dy, dz] = part.position
  const h = Math.max(y, dy + part.size[1] / 2) + 0.45 + (i % 5) * 0.12
  const lateral = ((i % 4) - 1.5) * 0.17
  const start: XYZ = [x, y, z],
    end: XYZ = [dx + lateral, dy + part.size[1] / 2, dz]
  if (lead.clips?.length) return [start, ...lead.clips.map(([x, y, z]): XYZ => [x / 10, y / 10, z / 10]), end]
  return [start, [x, h, z], [(x + dx) / 2, h + 0.3, (z + dz) / 2 + lateral], [dx + lateral, h, dz], end]
}
export function lengthMm(points: XYZ[]) {
  let d = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    d += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  }
  return Math.ceil(d * 10)
}
