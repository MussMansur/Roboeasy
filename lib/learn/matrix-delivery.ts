import type { trial } from './matrix-sim'

// Training field with a proximity-triggered gripper. Releasing a load requires
// stopping again. Driving through a scoring zone never scores a delivery.
export function deliveries(trace: ReturnType<typeof trial>['trace'], level: number, arm: number) {
  const starts = [30 + (level % 5) * 3]
  const zones = [58 + (level % 4) * 4]
  if (level > 10) {
    starts.push(90 + (level % 3) * 3)
    zones.push(118 + (level % 4) * 4)
  }
  let held = false,
    delivered = 0,
    rest = 0
  const positions = [...starts]
  const frames = trace.map((p) => {
    if (delivered === zones.length) return [...positions]
    const tip = p.x + (arm + 5) * Math.cos(p.heading)
    const y = p.y + (arm + 5) * Math.sin(p.heading)
    if (held) positions[delivered] = tip
    const target = held ? zones[delivered] : starts[delivered]
    rest = Math.abs(p.speed) < 0.1 && Math.hypot(tip - target, y) <= (held ? 4 : 3) ? rest + 1 : 0
    if (rest >= 20) {
      if (held) delivered++
      held = !held
      rest = 0
    }
    return [...positions]
  })
  return { starts, zones, frames, delivered }
}
