import { boardOf, buildNets, type CircuitDoc, type BoardId, type Part } from './board'
import { cleanWorkspace, type Workspace } from './my-projects'
import { loadProgress, saveProgress } from './progress'
import { mechanics, mounts, roverExample, wiring } from './rover'

export function freeKey(board: BoardId) {
  return board === 'uno' ? 'free' : 'free:esp32'
}
export function loadRobot(board: BoardId) {
  const work = cleanWorkspace(loadProgress().work[freeKey(board)])
  return work && work.doc.board === board && !wiring(work.doc).issue ? work : null
}
export function storeRobot(work: Workspace) {
  const key = freeKey(work.doc.board ?? 'uno')
  if (!cleanWorkspace(work)) return false
  return saveProgress((p) => ({ ...p, work: { ...p.work, [key]: work } }))
}
export function exampleSketch(doc: CircuitDoc) {
  const base = roverExample(doc.board ?? 'uno').code
  const { tools } = mounts(doc)
  if (!tools.length) return base
  const { modules } = wiring(doc)
  const declarations: string[] = []
  const setup: string[] = []
  const loop: string[] = []
  for (const [index, tool] of tools.entries()) {
    const row = modules.find(m => m.id === tool.id)
    if (!row || row.pins.some(p => p.conflict)) continue
    const [a, b] = row.pins.map(p => p.pin.replace(/^[DG]/, ''))
    if (tool.type === 'servo') {
      const arm = 'arm' + index
      declarations.push('Servo ' + arm + ';')
      setup.push(arm + '.attach(' + a + ');')
      loop.push(arm + '.write(30 + (millis() / 15) % 120);')
    } else {
      setup.push('pinMode(' + a + ', OUTPUT);', 'pinMode(' + b + ', OUTPUT);',
        'digitalWrite(' + b + ', LOW);', 'digitalWrite(' + a + ', HIGH);')
    }
  }
  if (declarations.length) declarations.unshift('#include <Servo.h>')
  return declarations.join('\n') + '\n' + base
    .replace('void setup() {', 'void setup() {\n  ' + setup.join('\n  '))
    .replace('void loop() {', 'void loop() {\n  ' + loop.join('\n  '))
}
export type ModuleKind = 'motor' | 'servo' | 'aux' | 'ultrasonic' | 'ir'
export const capacity = { motor: 2, servo: 2, aux: 2, ultrasonic: 1, ir: 2 }
export function createModule(doc: CircuitDoc, type: ModuleKind) {
  const board = doc.board ?? 'uno'
  const { motors, lines } = mounts(doc)
  const example = roverExample(board).doc
  const ref = example.parts[type === 'motor' ? motors.length : type === 'ultrasonic' ? 2 : 3]
  let n = 1
  while (doc.parts.some((p) => p.id === type + n)) n++
  const id = type + n
  const tool = type === 'servo' || type === 'aux'
  const p: Part = { ...ref, id, type: type === 'aux' ? 'motor' : type,
    props: tool ? (type === 'aux' ? { auxiliary: true } : {}) : { ...ref.props } }
  if (type === 'ir' && lines.length) p.x += 75
  if (type === 'motor') p.props.wheelMm = motors[0]?.props.wheelMm ?? 60
  // Don't place new modules on top of an existing module on the bench.
  if (doc.parts.some((q) => Math.abs(q.x - p.x) < 125 && Math.abs(q.y - p.y) < 70)) {
    const spot = [80, 235, 390, 545, 695]
      .flatMap((x) => [440, 345].map((y) => ({ x, y })))
      .find((s) => !doc.parts.some((q) => Math.abs(q.x - s.x) < 130 && Math.abs(q.y - s.y) < 85))
    if (spot) Object.assign(p, spot)
  }
  const profile = boardOf(doc),
    nets = buildNets(doc)
  const term = (s: string) => profile.prefix + '.' + s
  const wires = [...doc.wires]
  function wire(leg: string, b: string, color: string) {
    const a = id + '.' + leg
    wires.push({ id: 'mount-' + id + '-' + leg, a, b, color })
  }
  wire('vcc', term(board === 'esp32' && type !== 'motor' && !tool ? '3V3' : profile.supplies[0].name), '#d93025')
  wire('gnd', term(profile.ground), '#202124')
  if (tool) {
    const free = (board === 'uno' ? [11, 4, 12, 13, 14, 15] : [32, 33, 16, 17, 21, 13])
      .map(i => profile.pinNames[i])
      .filter((name): name is string => !!name && !doc.wires.some(w =>
        [w.a, w.b].some(s => (nets.get(s) ?? s) === (nets.get(term(name)) ?? term(name)))))
    const legs = type === 'servo' ? ['sig'] : ['ia', 'ib']
    legs.forEach((leg, i) => {
      if (free[i]) wire(leg, term(free[i]), i ? '#188038' : '#9334e6')
    })
  }
  for (const w of tool ? [] : example.wires) {
    if (!w.a.startsWith(ref.id + '.') || w.b.startsWith('bb.') || w.a.endsWith('.vcc')) continue
    const pin = type === 'ir' && lines.length ? term(board === 'uno' ? 'D3' : 'G22') : w.b
    const occupied = doc.wires.some((v) => [v.a, v.b].some((s) => (nets.get(s) ?? s) === (nets.get(pin) ?? pin)))
    if (!occupied) wire(w.a.split('.')[1], pin, w.color)
  }
  return { doc: { ...doc, robot: mechanics(doc), parts: [...doc.parts, p], wires }, id }
}
