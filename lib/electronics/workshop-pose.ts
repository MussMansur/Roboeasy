import type { Piece } from './rover'
import type { Kind, Project } from './workshop'

const teeth = (k: Kind) => (k === 'gear' ? 12 : k === 'large' ? 36 : 0)

// Compile a validated tree once per trial. Only moving branches need updates.
// Parts in the renderer and colliders retain the same references throughout.
export function createPoseUpdater(project: Project, items: Piece[]) {
  const parts = new Map(project.nodes.map((node, index) => [node.id, { node, part: items[index] }]))
  const frames = new Map<string, number>()
  const visited = new Set<string>()
  const moving = new Set<string>()
  const updates: ((angles: Record<string, number>) => void)[] = []
  function attach(id: string) {
    if (visited.has(id)) return
    visited.add(id)
    const { node, part } = parts.get(id)!
    const parent = node.parent ? parts.get(node.parent) : undefined
    if (!parent) return
    attach(parent.node.id)
    const driver = parent.part
    const shaft = driver.device
    const carrier = parent.node.parent ? parts.get(parent.node.parent)?.part : undefined
    const a = teeth(parent.node.k)
    const b = teeth(node.k)
    const mesh = a && b && Math.abs(Math.hypot(node.x, node.z) - (a + b) / 2) < 0.5
    const belt = node.k === 'belt' && parent.node.k === 'pulley'
    const driven = node.k === 'pulley' && parent.node.k === 'belt'
    const neutral = driver.kind === 'servo' ? 90 : 0
    function update(angles: Record<string, number>) {
      const delta = shaft ? (angles[shaft] ?? neutral) - neutral : 0
      const joint = parent?.node.joint ?? 'turn'
      const turn = driver.angle + (joint === 'turn' ? delta : 0)
      const dz =
        joint === 'jaws' && node.k === 'finger'
          ? Math.sign(node.z) * Math.max(2.5, Math.abs(node.z) - delta * 0.25)
          : node.z
      const dy = joint === 'lift' ? node.y + delta * 0.75 : node.y
      const fixed = frames.get(driver.id) ?? carrier?.angle ?? 0
      if (mesh || belt || driven) frames.set(id, fixed)
      const radians = ((mesh || belt ? fixed : turn) * Math.PI) / 180
      const c = Math.cos(radians)
      const s = Math.sin(radians)
      part.position[0] = driver.position[0] + (node.x * c - dz * s) / 10
      part.position[1] = driver.position[1] + dy / 10
      part.position[2] = driver.position[2] + (node.x * s + dz * c) / 10
      part.angle =
        node.a +
        (belt ? fixed : driven ? (carrier?.angle ?? fixed) : mesh ? fixed - ((turn - fixed) * a) / b : turn)
    }
    if (shaft || moving.has(driver.id)) {
      moving.add(id)
      updates.push(update)
    } else update({})
  }
  for (const part of items) attach(part.id)
  return {
    moving,
    update: (angles: Record<string, number>) => {
      for (const apply of updates) apply(angles)
    },
  }
}
