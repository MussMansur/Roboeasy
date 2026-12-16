import { boardOf, buildNets, type BoardId, type CircuitDoc, type Part, type Wire } from './board'
import type { World } from '@/lib/arena/world'

export const field: World = {
  w: 200,
  h: 150,
  start: { x: 40, y: 60, a: 0 },
  zones: [{ kind: 'start', x: 24, y: 44, w: 32, h: 32 }],
  walls: [
    { x: 110, y: 36, w: 6, h: 48 },
    { x: 145, y: 107, w: 32, h: 8 },
  ],
  lines: [
    [
      { x: 78, y: 15 },
      { x: 78, y: 120 },
      { x: 140, y: 120 },
    ],
  ],
  cubes: [{ x: 48, y: 110, s: 6 }],
}
export function roverExample(board: BoardId) {
  const esp = board === 'esp32'
  const pins = esp ? [25, 26, 27, 14, 18, 19, 23] : [5, 6, 9, 10, 7, 8, 2]
  const parts: Part[] = [
    { id: 'M1', type: 'motor', x: 90, y: 446, rot: 0, props: { wheelMm: 60, leftDrive: true } },
    { id: 'M2', type: 'motor', x: 240, y: 446, rot: 0, props: { wheelMm: 60, leftDrive: false } },
    { id: 'sonar', type: 'ultrasonic', x: 450, y: 446, rot: 0, props: { distance: 63, facing: 0 } },
    { id: 'line', type: 'ir', x: 620, y: 446, rot: 0, props: { near: false } },
  ]
  const wires: Wire[] = []
  const wire = (a: string, b: string, color: string) => wires.push({ id: 'w' + wires.length, a, b, color })
  wire(esp ? 'esp.VIN' : 'uno.5V', 'bb.bp1', '#d93025')
  wire(esp ? 'esp.GND.1' : 'uno.GND.1', 'bb.bn1', '#202124')
  parts.forEach((p, i) => {
    wire(p.id + '.vcc', esp && i >= 2 ? 'esp.3V3' : 'bb.bp' + (i * 5 + 4), '#d93025')
    wire(p.id + '.gnd', 'bb.bn' + (i * 5 + 4), '#202124')
  })
  ;['M1.ia', 'M1.ib', 'M2.ia', 'M2.ib', 'sonar.trig', 'sonar.echo', 'line.out'].forEach((leg, i) =>
    wire(
      leg,
      (esp ? 'esp.G' : 'uno.D') + pins[i],
      ['#188038', '#1a73e8', '#9334e6', '#e8710a', '#f9ab00', '#00878f', '#3949ab'][i],
    ),
  )
  const [a, b, c, d, trig, echo, ir] = pins
  const code = `// ${esp ? 'ESP32 + HC-SR04P (3.3 V)' : 'Arduino Uno + HC-SR04'} + L9110S
const int LA = ${a}, LB = ${b}, RA = ${c}, RB = ${d};
const int TRIG = ${trig}, ECHO = ${echo}, IR = ${ir};

void drive(int left, int right) {
  analogWrite(LA, left > 0 ? left : 0);
  analogWrite(LB, left < 0 ? -left : 0);
  analogWrite(RA, right > 0 ? right : 0);
  analogWrite(RB, right < 0 ? -right : 0);
}

void setup() {
  Serial.begin(9600);
  pinMode(LA, OUTPUT);
  pinMode(LB, OUTPUT);
  pinMode(RA, OUTPUT);
  pinMode(RB, OUTPUT);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(IR, INPUT);
}

void loop() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long cm = pulseIn(ECHO, HIGH, 30000) / 58;
  Serial.print(cm);
  Serial.print(" cm  IR=");
  Serial.println(digitalRead(IR));
  if (cm > 0 && cm < 20) {
    drive(-130, 130);
    delay(230);
  } else if (digitalRead(IR) == LOW) {
    drive(85, 85);
  } else {
    drive(155, 155);
  }
  delay(25);
}
`
  return { doc: { board, parts, wires }, code }
}

export function mounts(doc: CircuitDoc) {
  const installed = doc.parts.filter((p) => !p.props.unmounted)
  const motors = installed.filter((p) => p.type === 'motor' && !p.props.auxiliary)
  if (motors[1]?.props.leftDrive) motors.reverse()
  const sonar = installed.filter((p) => p.type === 'ultrasonic')
  const lines = installed.filter((p) => p.type === 'ir')
  const tools = installed.filter(p => p.type === 'servo' || (p.type === 'motor' && p.props.auxiliary))
  return { motors, sonar, lines, tools }
}
export function mechanics(doc: CircuitDoc): NonNullable<CircuitDoc['robot']> {
  // Legacy bench projects with motors already included a complete chassis.
  const existing = doc.parts.some((p) => p.type === 'motor')
  return (
    doc.robot ?? { frame: existing, board: existing, caster: existing, wheels: existing, axle: 3, boardX: -2, sonarZ: 0 }
  )
}
export function wiring(doc: CircuitDoc) {
  const nets = buildNets(doc),
    profile = boardOf(doc)
  const net = (s: string) => nets.get(s) ?? s
  const terminal = (name: string) => net(profile.prefix + '.' + name)
  const used = new Set<number>()
  const { motors, sonar, lines } = mounts(doc)
  const modules = [...motors, ...sonar, ...lines, ...mounts(doc).tools].map((p) => {
    const legs = p.type === 'servo' ? ['sig'] : p.type === 'motor' ? ['ia', 'ib'] : p.type === 'ir' ? ['out'] : ['trig', 'echo']
    const supply = net(p.id + '.vcc')
    const power =
      supply !== terminal(profile.ground) &&
      net(p.id + '.gnd') === terminal(profile.ground) &&
      profile.supplies.some(
        (s) => terminal(s.name) === supply && !(p.type === 'ultrasonic' && profile.id === 'uno' && s.volts !== 5),
      )
    const pins = legs.map((leg) => {
      const n = net(p.id + '.' + leg)
      const candidates = profile.pinNames.flatMap((name, i) => (name && terminal(name) === n ? [i] : []))
      const pin = candidates[0]
      const conflict =
        n === terminal(profile.ground) ||
        profile.supplies.some((s) => terminal(s.name) === n) ||
        candidates.length !== 1 ||
        used.has(pin) ||
        (['ia', 'ib', 'trig', 'sig'].includes(leg) && profile.inputOnly.has(pin))
      used.add(pin)
      return { leg, pin: profile.pinNames[pin] ?? '—', conflict }
    })
    return { id: p.id, power, pins }
  })
  const m = mechanics(doc)
  function problem() {
    if (!m.frame) return 'frame'
    if (!m.board) return 'board'
    if (motors.length !== 2) return 'motors'
    if (!m.wheels) return 'wheels'
    if (!m.caster) return 'caster'
    if (sonar.length > 1 || lines.length > 2) return 'sensors'
    if (modules.some((row) => !row.power)) return 'power'
    if (modules.some((row) => row.pins.some((pin) => pin.conflict))) return 'pin'
    return null
  }
  return { modules, issue: problem() } as const
}
export type XYZ = [number, number, number]
export interface Piece {
  part?: import('./workshop').Kind
  device?: string
  reverse?: boolean
  mechanism?: import('./linkage').Mechanism
  preview?: number
  id: string
  kind: 'hardware' | 'frame' | 'matrix' | 'uno' | 'esp32' | 'motor' | 'wheel' | 'caster' | 'gps' | 'gyro' | 'servo' | 'aux' | 'sensor' | 'ir'
  size: XYZ
  mass: number
  position: XYZ
  angle: number
}
export function movable(item: Piece) {
  return ['uno', 'esp32', 'gps', 'gyro', 'sensor', 'ir', 'servo', 'aux'].includes(item.kind)
}
function clampMount(value: number, limit: number) {
  return Math.max(-limit, Math.min(limit, value))
}
export interface Lead {leg:string;device:string;pin:number;color:string;clips?:XYZ[]}
export function chassis(doc: CircuitDoc): {items:Piece[];radius:number;leads?:Lead[];activeLeg?:string;project?:import('./workshop').Project} {
  if(doc.assembly3d) return doc.assembly3d
  const { motors, sonar, lines } = mounts(doc)
  const m = mechanics(doc)
  const radius = (motors[0]?.props.wheelMm ?? 60) / 20
  const board = doc.board ?? 'uno'
  // Local centimetres. The axle plane is Y=0. +X forward, +Z right.
  const items: Piece[] = []
  if (m.frame) items.push({ id: '@frame', kind: 'frame', size: [16, 1, 10], mass: 150, position: [0, 1.5, 0], angle: 0 })
  if (m.board)
    items.push({
      id: '@board',
      kind: board,
      size: board === 'uno' ? [7, 2, 5.4] : [5.2, 1.6, 2.9],
      mass: board === 'uno' ? 28 : 12,
      position: [m.boardX, 3.1, 0],
      angle: 0,
    })
  if (m.gps)
    items.push({ id: '@gps', kind: 'gps', size: [2, 0.4, 2], mass: 9, position: [-5, 2.25, 3.85], angle: 0 })
  if (m.gyro)
    items.push({ id: '@gyro', kind: 'gyro', size: [2, 0.4, 1.6], mass: 4, position: [-5, 2.25, -3.85], angle: 0 })
  if (m.caster)
    items.push({ id: '@caster', kind: 'caster', size: [2.2, 2.2, 2.2], mass: 15, position: [-6, 1.1 - radius, 0], angle: 0 })
  for (const [i, motor] of motors.slice(0, 2).entries()) {
    const side = i === 0 ? -1 : 1
    items.push({
      id: motor.id,
      kind: 'motor',
      size: [6, 2, 4],
      mass: 65,
      position: [m.axle, 0, side * 3],
      angle: motor.props.reversed ? 180 : 0,
    })
    if (m.wheels)
      items.push({
        id: '@wheels',
        kind: 'wheel',
        size: [2 * radius, 2 * radius, 2],
        mass: radius === 3 ? 25 : 40,
        position: [m.axle, 0, side * 6],
        angle: 0,
      })
  }
  if (sonar.length)
    items.push({
      id: sonar[0].id,
      kind: 'sensor',
      size: [3, 3, 3],
      mass: 20,
      position: [6, 3.5, m.sonarZ],
      angle: sonar[0].props.facing ?? 0,
    })
  lines.slice(0, 2).forEach((p, i) =>
    items.push({
      id: p.id,
      kind: 'ir',
      size: [2, 1, 1],
      mass: 6,
      position: [7, 1.2 - radius, lines.length === 1 ? 0 : i ? 2 : -2],
      angle: 0,
    }),
  )
  mounts(doc).tools.forEach((p, i) => {
    const servo = p.type === 'servo'
    items.push({ id: p.id, kind: servo ? 'servo' : 'aux', mechanism: m.mechanisms?.[p.id], size: [2.4, 2.4, 1.6],
      mass: servo ? 9 : 24, position: [3, 3.2, [-3.6, 3.6, -1.2, 1.2][i] ?? 0], angle: 0 })
  })
  for (const item of items) {
    const xy = m.layout?.[item.id]
    if (!Array.isArray(xy) || !movable(item)) continue
    item.position[0] = clampMount(xy[0], 8 - item.size[0] / 2)
    item.position[2] = clampMount(xy[1], 5 - item.size[2] / 2)
  }
  return { items, radius }
}
export type Model = ReturnType<typeof chassis>
