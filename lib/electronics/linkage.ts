export interface Linkage {
  kind: 'beam' | 'finger' | 'plate'
  parent: number
  offset: number
  angle: number
  length: number
}
export interface Mechanism {
  gear?: number
  links: Linkage[]
}
export function validMechanism(value: Mechanism) {
  const within = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
  return value && (value.gear === undefined || within(value.gear, -180, 180)) &&
    Array.isArray(value.links) && value.links.length <= 12 && value.links.every((link, i) =>
      link && ['beam', 'finger', 'plate'].includes(link.kind) &&
      Number.isInteger(link.parent) && within(link.parent, -1, i - 1) &&
      within(link.offset, 0, 1) && within(link.angle, -180, 180) && within(link.length, 1, 12))
}

// Coordinates relative to the motor axis, in centimetres. Positive angles turn toward +Z.
export function linkagePose(mechanism: Mechanism, degrees: number) {
  const rad = Math.PI / 180
  const gear = mechanism.gear
  const direction = (gear ?? 0) * rad
  const root = {
    x: gear === undefined ? 0 : 3 * Math.cos(direction),
    z: gear === undefined ? 0 : 3 * Math.sin(direction),
    y: 0.45, angle: (gear === undefined ? degrees : -degrees) * rad, length: 0,
  }
  const joints: (typeof root)[] = []
  return mechanism.links.map(link => {
    const base = joints[link.parent] ?? root
    const x = base.x + base.length * link.offset * Math.cos(base.angle)
    const z = base.z + base.length * link.offset * Math.sin(base.angle)
    const angle = base.angle + link.angle * rad
    const vertical = link.kind === 'finger'
    const length = vertical ? 0 : link.length
    const y = base.y + (vertical ? -link.length / 2 : 0.32)
    joints.push({ x, z, angle, length, y: vertical ? y - link.length / 2 : y })
    return { angle, x: x + length / 2 * Math.cos(angle), z: z + length / 2 * Math.sin(angle), y,
      width: vertical ? 0.75 : length, height: vertical ? link.length : 0.34,
      depth: link.kind === 'plate' ? 3 : 0.75 }
  })
}
