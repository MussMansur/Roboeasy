import { all, blank, circuit, kit, limit, poses, validate, type Node, type Project } from './workshop'

export function branch(p: Project, id: string) {
  const ids = new Set([id])
  for (const a of ids) for (const n of p.nodes) if (n.parent === a) ids.add(n.id)
  return ids
}
type Angles = Record<string, number>
export function detach(p: Project, id: string, angles: Angles = {}) {
  const n = p.nodes.find((n) => n.id === id)!
  const part = poses(p, angles).find((m) => m.id === id)!
  const [x, y, z] = part.position.map((v) => Math.round(v * 1e7) / 1e6)
  Object.assign(n, { x, y, z, a: part.angle, parent: undefined })
}
export function bundle(p: Project, id: string, angles: Angles = {}) {
  const ids = branch(p, id)
  const q = structuredClone(p)
  detach(q, id, angles)
  return { ...blank(p.board), name: p.name, nodes: q.nodes.filter((n) => ids.has(n.id)) }
}
function device(p: Project, n: Node) {
  if (n.k === 'servo' || n.k === 'aux') return n.k + (all(p, n.k).indexOf(n) + 1)
  return ({ sensor: 'sonar', ir: 'line', led: 'lamp', resistor: 'R', buzzer: 'buzz' } as Record<string, string>)[
    n.k
  ]
}
export function affected(p: Project, ids: Set<string>) {
  const devices = new Set(p.nodes.filter((n) => ids.has(n.id)).map((n) => device(p, n)))
  if (p.nodes.some((n) => ids.has(n.id) && ['motor', 'driver'].includes(n.k))) {
    devices.add('M1')
    devices.add('M2')
  }
  const board = p.nodes.some((n) => ids.has(n.id) && n.k === 'board')
  return circuit(p, true)
    .wires.filter((w) => board || devices.has(w.a.split('.')[0]))
    .map((w) => w.a)
}
export function disassemble(p: Project, id: string, keep: boolean, angles: Angles = {}) {
  const ids = keep ? new Set([id]) : branch(p, id)
  if (keep) for (const n of p.nodes) if (n.parent === id) detach(p, n.id, angles)
  // Device names are ordinal. Preserve each surviving device's actual nets.
  const before = circuit(p, true).wires
  const old = new Map(p.nodes.map((n) => [n.id, device(p, n)]))
  const pins = { ...p.pins }
  const joints = { ...p.joints }
  for(const key of Object.keys(joints))if(/^(servo|aux)\d+\./.test(key))delete p.joints?.[key]
  p.nodes = p.nodes.filter((n) => !ids.has(n.id))
  for (const key of Object.keys(p.pins)) if (/^(servo|aux)\d+\./.test(key)) delete p.pins[key]
  for (const n of p.nodes) {
    if (n.k !== 'servo' && n.k !== 'aux') continue
    const prefix = old.get(n.id) + '.'
    for (const w of before)
      if (w.a.startsWith(prefix)) {
        const key = device(p, n) + w.a.slice(prefix.length - 1)
        if(joints[w.a]&&p.joints)p.joints[key]=joints[w.a]
        if (key !== w.a || w.a in pins) p.pins[key] = pins[w.a] ?? w.b
      }
  }
}
export function insertBundle(p: Project, raw: unknown, mirror = false) {
  const src = validate(raw)
  const roots = src.nodes.filter((n) => !n.parent)
  if (roots.length !== 1 || src.nodes.length + p.nodes.length > 160)
    throw Error('Подсборка · 1 корень, ≤ 160 деталей')
  const ids = new Map(src.nodes.map((n) => [n.id, crypto.randomUUID()]))
  for (const n of src.nodes) {
    if (all(p, n.k).length >= limit(n.k)) throw Error(kit[n.k][0] + ' · ' + limit(n.k))
    p.nodes.push({
      ...n,
      id: ids.get(n.id)!,
      parent: n.parent ? ids.get(n.parent) : undefined,
      z: mirror ? -n.z : n.z,
      a: mirror ? -n.a : n.a,
    })
  }
  const root = ids.get(roots[0].id)!
  const group = new Set<string>(ids.values())
  const devices = new Set(p.nodes.filter((n) => group.has(n.id)).map((n) => device(p, n)))
  for (const w of circuit(p, true).wires)
    if (devices.has(w.a.split('.')[0]) && !devices.has(w.b.split('.')[0])) p.pins[w.a] = ''
  return root
}

// Local socket coordinates in millimetres. A socket may only carry one part.
export function sockets(p: Project, n: Node) {
  const out: { parent: string; x: number; y: number; z: number; a: number }[] = []
  const excluded = branch(p, n.id)
  for (const m of p.nodes) {
    if (excluded.has(m.id)) continue
    const put = (x: number, y: number, z: number) => {
      if (!p.nodes.some((t) => t.id !== n.id && t.parent === m.id && t.x === x && t.y === y && t.z === z))
        out.push({ parent: m.id, x, y, z, a: 0 })
    }
    if (n.k === 'wheel' && m.k === 'motor') put(0, 0, Math.sign(m.z || 1) * (p.track / 2 - Math.abs(m.z)))
    if (n.k === 'encoder' && m.k === 'motor') put(0, 0, m.z < 0 ? -24 : 24)
    if (n.k === 'touch' && m.k === 'base') for (const z of [-27, -10, 10, 27]) put(84, 5, z)
    if (n.k === 'extraDriver' && m.k === 'mid') put(48, 7, 0)
    if (
      ['rod', 'hinge', 'elbow', 'bushing', 'axle'].includes(n.k) &&
      ['beam', 'longBeam', 'smallBeam'].includes(m.k)
    )
      for (let x = -kit[m.k][3] / 2 + 5; x <= kit[m.k][3] / 2 - 5; x += 10)
        put(x, (kit[n.k][4] + kit[m.k][4]) / 2, 0)
    if (['pulley', 'disc', 'bushing', 'bearing'].includes(n.k) && m.k === 'axle') put(0, 0, 0)
    if (n.k === 'horn' && m.k === 'servo') put(0, 18, 0)
    if (n.k === 'bracket' && m.k === 'horn') put(0, 4, 0)
    if (n.k === 'sensor' && m.k === 'bracket') put(4, 17, 0)
    if (n.k === 'shield' && m.k === 'board') put(0, 14, 0)
    if (n.k === 'clip' && m.k === 'motor') for (const x of [-21, 21]) put(x, 0, 0)
    if (n.k === 'motor' && m.k === 'base') for (const x of [-43, 43]) for (const z of [-28, 28]) put(x, -13, z)
    if (['post', 'short', 'mini'].includes(n.k) && ['base', 'mid', 'top'].includes(m.k))
      for (const x of [-70, -50, -30, -10, 10, 30, 50, 70])
        for (const z of [-44, 44]) put(x, (kit[n.k][4] + 3) / 2, z)
    if (n.k === 'screw' && ['post', 'short', 'mini'].includes(m.k))
      for (const sign of [-1, 1]) put(0, (sign * (kit[m.k][4] + 3)) / 2, 0)
    if (['gear', 'large'].includes(n.k)) {
      if (m.k === 'aux' || m.k === 'servo') put(0, 18, 0)
      if (['gear', 'large'].includes(m.k)) {
        const d = (kit[n.k][3] + kit[m.k][3]) / 2
        for (const sign of [-1, 1]) {
          put(sign * d, 0, 0)
          put(0, 0, sign * d)
        }
      }
    }
  }
  return out
}
