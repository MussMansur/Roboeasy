import {meter} from './workshop-meter'
import { createPoseUpdater } from './workshop-pose'
import { z } from 'zod'
import { type CircuitDoc, type BoardId, boardOf } from './board'
import { field, roverExample, mechanics, wiring, type Piece, type XYZ } from './rover'
import { createModule } from './robot-workspace'
import { loadProgress, saveProgress } from './progress'

// Kit dimensions in mm, mass in g. Names are also search keywords.
export const kit = {
  base: ['Основание', 1, 1, 160, 3, 100, 48],
  motor: ['TT · мотор', 2, 4, 60, 20, 40, 65],
  clip: ['Крепление TT', 2, 8, 9, 22, 3, 2],
  wheel: ['Колесо 65', 2, 4, 65, 65, 20, 30],
  post: ['M3 × 25', 3, 8, 6, 25, 6, 3],
  mid: ['Средняя пластина', 3, 1, 160, 3, 100, 40],
  top: ['Верхняя пластина', 3, 1, 160, 3, 100, 40],
  short: ['M3 × 15', 3, 4, 6, 15, 6, 2],
  mini: ['M3 × 10', 3, 4, 6, 10, 6, 1],
  screw: ['M3 × 6', 3, 32, 4, 6, 4, 1],
  pad: ['Подушка', 4, 1, 42, 2, 35, 1],
  driver: ['L9110S', 4, 1, 42, 10, 35, 14],
  board: ['Uno R3 · уно', 5, 1, 69, 20, 54, 28],
  shield: ['Sensor Shield V5', 5, 1, 65, 9, 52, 18],
  servo: ['Серво SG90', 6, 1, 24, 24, 16, 9],
  horn: ['Качалка', 6, 1, 25, 3, 5, 1],
  bracket: ['Кронштейн', 6, 1, 22, 4, 34, 4],
  sensor: ['HC-SR04 · сонар · ультразвук', 6, 1, 30, 30, 30, 20],
  ir: ['ИК · линия', 6, 1, 20, 10, 10, 6],
  holder: ['2 × 18650', 7, 1, 75, 4, 40, 12],
  cell: ['18650', 7, 2, 65, 18, 18, 45],
  switch: ['Выключатель', 7, 1, 15, 9, 9, 4],
  dc: ['DC 5.5', 7, 1, 14, 9, 9, 3],
  buck: ['DC/DC', 7, 1, 32, 9, 20, 8],
  led: ['LED', 8, 1, 10, 10, 10, 2],
  resistor: ['220 Ω', 8, 1, 10, 3, 3, 1],
  buzzer: ['Зуммер', 8, 1, 12, 10, 12, 4],
  divider: ['1 kΩ', 8, 2, 10, 3, 3, 1],
  low: ['2 kΩ', 8, 1, 10, 3, 3, 1],
  npn: ['NPN', 8, 1, 6, 6, 4, 1],
  beam: ['Балка', 0, 12, 60, 4, 8, 5],
  finger: ['Палец', 0, 4, 40, 8, 5, 4],
  plate: ['Рампа', 0, 3, 60, 3, 48, 12],
  gear: ['12T', 0, 4, 12, 4, 12, 2],
  large: ['36T', 0, 4, 36, 4, 36, 5],
  axle: ['Ось Ø3 × 24', 0, 8, 3, 24, 3, 2],
  bearing: ['Подшипник 3 × 10', 0, 8, 10, 4, 10, 2],
  nut: ['Гайка M3', 0, 32, 6, 2, 6, 1],
  washer: ['Шайба M3', 0, 32, 7, 1, 7, 0.3],
  pulley: ['Шкив Ø20', 0, 6, 20, 6, 20, 4],
  belt: ['Ремень · 50 мм между осями', 0, 3, 70, 4, 21, 2],
  brush: ['Щётка', 0, 2, 36, 10, 36, 6],
  aux: ['Мотор · вал', 0, 2, 24, 24, 16, 24],
  gps: ['GPS', 0, 1, 20, 4, 20, 9],
  gyro: ['IMU', 0, 1, 20, 4, 16, 4],
  caster: ['Ролик', 0, 1, 22, 22, 22, 15],
  longBeam: ['Балка 100', 0, 8, 100, 5, 10, 10],
  smallBeam: ['Балка 30', 0, 8, 30, 5, 10, 3],
  elbow: ['Уголок', 0, 8, 20, 20, 12, 4],
  bushing: ['Втулка Ø3', 0, 8, 7, 8, 7, 1],
  disc: ['Диск Ø40', 0, 4, 40, 3, 40, 6],
  hinge: ['Шарнир', 0, 6, 12, 8, 12, 3],
  rod: ['Тяга 45', 0, 8, 45, 3, 5, 2],
  encoder: ['Энкодер 20 PPR', 0, 4, 20, 3, 20, 3],
  touch: ['Концевик', 0, 4, 12, 6, 8, 2],
  extraDriver: ['L9110S · второй модуль', 0, 1, 42, 10, 35, 14],
} as const
export type Kind = keyof typeof kit
export const kinds = Object.keys(kit) as Kind[]
const id = z.string().regex(/^[a-zA-Z0-9-]{1,64}$/)
const mm = z.number().min(-500).max(500)
const node = z.object({
  id,
  k: z.enum(kinds as [Kind, ...Kind[]]),
  parent: id.optional(),
  x: mm,
  y: mm,
  z: mm,
  a: z.number().min(-3600).max(3600),
  joint: z.enum(['turn', 'lift', 'jaws']).optional(),
  reverse: z.boolean().optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  loose: z.boolean().optional(),
  cables: z
    .record(
      z.string().regex(/^[a-z0-9]{1,12}$/),
      z.object({
        color: z.string().regex(/^#[0-9a-f]{6}$/i),
        clips: z.array(z.tuple([mm, mm, mm])).max(12),
        type: z.enum(['FF', 'MF', 'MM']),
      }),
    )
    .optional(),
})
export type Node = z.infer<typeof node>
const point = z.object({ x: mm, y: mm })
const rect = point.extend({ w: z.number().positive().max(300), h: z.number().positive().max(300) })
const project = z.object({
  environment: z
    .object({
      volts: z.number().min(3).max(9),
      resistance: z.number().min(0).max(2),
      maxAmps: z.number().min(0.1).max(12),
      friction: z.number().min(0.05).max(1.5),
      seed: z.number().int().min(0).max(2147483647),
      noise: z.number().min(0).max(10),
      slip: z.number().min(0).max(0.5),
    })
    .optional(),
  course: z
    .object({
      start: point.extend({
        a: z
          .number()
          .min(-Math.PI * 2)
          .max(Math.PI * 2),
      }),
      finish: rect.optional(),
      walls: z.array(rect).max(80),
      cubes: z.array(point.extend({ s: z.number().min(1).max(15) })).max(30),
      lines: z.array(z.array(point).min(2).max(64)).max(40),
    })
    .optional(),
  joints:z.record(z.string().regex(/^[a-zA-Z0-9]+\.[a-z0-9]+$/),z.enum(['plug','cut','strip','join','insulate'])).optional(),
  timerSafe: z.boolean().optional(),
  schema: z.literal(1),
  id,
  name: z.string().max(80),
  rev: z.number().int().nonnegative(),
  time: z.number(),
  board: z.enum(['uno', 'esp32']),
  nodes: z.array(node).max(160),
  code: z.string().max(64000),
  pins: z.record(z.string().regex(/^[a-zA-Z0-9]+\.[a-z0-9]+$/), z.string().max(30)),
  wired: z.boolean(),
  power: z.boolean(),
  diameter: z.union([z.literal(60), z.literal(65), z.literal(80)]),
  track: z.number().min(126).max(200),
  map: z.number().int().min(0).max(5),
  walls: z
    .array(z.object({ x: mm, y: mm, w: z.number().positive().max(300), h: z.number().positive().max(300) }))
    .max(40),
  image: z.string().startsWith('data:image/png;base64,').max(150000).optional(),
})
export type Project = z.infer<typeof project>
export function validate(raw: unknown) {
  const p = project.parse(raw),
    ids = new Map(p.nodes.map((n) => [n.id, n]))
  if (ids.size !== p.nodes.length) throw Error('ID')
  for (const n of p.nodes) {
    let u = n
    for (let i = 0; u.parent; i++) {
      const next = ids.get(u.parent)
      if (!next || i >= ids.size) throw Error('↻ ' + n.id)
      u = next
    }
  }
  for (const k of kinds) if (all(p, k).length > limit(k)) throw Error(k)
  return p
}
export const all = (p: Project, k: Kind) => p.nodes.filter((n) => n.k === k)
export const limit = (k: Kind) => (k === 'servo' ? 3 : kit[k][2])
export const required = (p: Project, k: Kind) =>
  p.board === 'uno' && ['divider', 'low', 'npn'].includes(k) ? 0 : kit[k][2]
export const title = (p: Project, k: Kind) =>
  p.board === 'esp32' && k === 'board'
    ? 'ESP32 DevKit V1'
    : p.board === 'esp32' && k === 'shield'
      ? 'ESP32 I/O'
      : kit[k][0]
export function blank(board: BoardId): Project {
  return {
    schema: 1,
    timerSafe: true,
    id: crypto.randomUUID(),
    rev: 0,
    time: 0,
    name: board === 'uno' ? 'Разведчик' : 'Орбита',
    board,
    nodes: [],
    code: '',
    pins: {},
    wired: false,
    power: true,
    diameter: 65,
    track: 130,
    map: 0,
    walls: [],
  }
}
export function add(p: Project, k: Kind, parent?: string) {
  const i = all(p, k).length
  if (i >= limit(k)) return
  const side = i % 2 ? 1 : -1,
    end = i % 4 < 2 ? 1 : -1
  const place = (type: Kind, x: number, y: number, z: number, index = 0) => ({
    parent: all(p, type)[index]?.id,
    x,
    y,
    z,
  })
  const base = (x: number, y: number, z: number) => place('base', x, y, z)
  const deck = (x: number, y: number, z: number) => place('top', x, y, z)
  const free = all(p, 'motor').find((m) => !p.nodes.some((n) => n.k === 'wheel' && n.parent === m.id))
  const target = p.nodes.find((n) => n.id === parent)
  const pose = (
    {
      base: { x: 0, y: 13, z: 0 },
      motor: base(end * 43, -13, side * 28),
      clip: place('motor', side * 21, 0, 0, i >> 1),
      wheel: place(
        'motor',
        0,
        0,
        (free && free.z < 0 ? -1 : 1) * (p.track / 2 - 28),
        all(p, 'motor').indexOf(free!),
      ),
      post: place(i < 4 ? 'base' : 'mid', end * 70, 14, side * 44),
      mid: base(0, 28, 0),
      top: place('mid', 0, 28, 0),
      short: deck(end * 50, 9, side * 44),
      mini: deck(end * 30, 6.5, side * 44),
      screw:
        i < 16
          ? place('post', 0, i < 8 ? 14 : -14, 0, i % 8)
          : place(i % 8 < 4 ? 'short' : 'mini', 0, (i < 24 ? 1 : -1) * (i % 8 < 4 ? 9 : 6.5), 0, i % 4),
      encoder: place('motor', 0, 0, all(p, 'motor')[i]?.z < 0 ? -24 : 24, i),
      touch: base(84, 5, side * (i < 2 ? 27 : 10)),
      extraDriver: place('mid', 48, 7, 0),
      hinge: { parent, x: 0, y: 16, z: 0 },
      disc: { parent, x: 0, y: 6, z: 0 },
      bushing: { parent, x: 0, y: 4, z: 0 },
      rod: { parent, x: 20, y: 6, z: 0 },
      pad: base(49, 3, 0),
      driver: place('pad', 0, 6, 0),
      board: deck(-27, 12, 0),
      shield: place('board', 0, 14, 0),
      servo: deck(52, 14, i === 2 ? -32 : i * 32),
      horn: place('servo', 0, 18, 0),
      bracket: place('horn', 0, 4, 0),
      sensor: place('bracket', 4, 17, 0),
      ir: base(69, -33, 0),
      holder: base(-30, 4, 0),
      cell: place('holder', 0, 11, side * 10),
      switch: deck(15, 7, -31),
      dc: deck(-65, 7, 36),
      buck: deck(-25, 7, 36),
      led: deck(60, 7, -30),
      resistor: deck(45, 5, -30),
      buzzer: deck(24, 7, 32),
      divider: deck(12, 5, side * 12),
      low: deck(12, 5, 0),
      npn: deck(12, 5, 22),
      gear: { parent, x: 0, y: 18, z: 0 },
      large: { parent, x: target?.k === 'gear' ? 24 : 0, y: target?.k === 'gear' ? 0 : 18, z: 0 },
      axle: { parent, x: 0, y: 22, z: 0 },
      bearing: { parent, x: 0, y: 0, z: 0 },
      nut: { parent, x: 0, y: -3, z: 0 },
      washer: { parent, x: 0, y: -1.5, z: 0 },
      pulley: {
        parent,
        x: target?.k === 'belt' ? 25 : 0,
        y: target?.k === 'belt' || target?.k === 'axle' ? 0 : 18,
        z: 0,
      },
      belt: { parent, x: 25, y: 0, z: 0 },
      brush: { parent, x: 0, y: 7, z: 0 },
      caster: base(-60, 11 - p.diameter / 2 - 13, 0),
    } as Partial<Record<Kind, Partial<Node>>>
  )[k] ?? { parent: parent ?? all(p, 'top')[0]?.id, x: 0, y: 20, z: 0 }
  const n: Node = { k, id: crypto.randomUUID(), x: 0, y: 0, z: 0, a: 0, ...pose }
  // The upper four posts may be installed before the middle deck in the tray.
  if (k === 'mid') {
    for (const support of all(p, 'post').slice(4)) support.parent ??= n.id
  }
  if (k === 'top') for (const s of p.nodes) if (s.k === 'mini' || s.k === 'short') s.parent ??= n.id
  if (['post', 'mini', 'short'].includes(k)) {
    const j = all(p, k).length + (k === 'post' ? 0 : k === 'short' ? 8 : 12)
    all(p, 'screw').forEach((s, index) => {
      if (index % 8 === j % 8 && index < 16 === j < 8) s.parent ??= n.id
    })
  }
  p.nodes.push(n)
  return n
}
export function assemble(p: Project, step: number) {
  for (const k of kinds) if (kit[k][1] === step) while (all(p, k).length < required(p, k)) add(p, k)
  if (step === 8) p.wired = true
  if (step === 9 && !p.code) p.code = sketch(p, 0)
}

// Map physical devices to the two differential driver channels and lab pins.
export function circuit(p: Project, preview = false) {
  let doc: CircuitDoc = roverExample(p.board).doc
  for (const n of p.nodes) if (n.k === 'servo' || n.k === 'aux') doc = createModule(doc, n.k).doc
  doc.parts = doc.parts.filter((m) =>
    m.id === 'line' ? all(p, 'ir').length : m.id === 'sonar' ? all(p, 'sensor').length : true,
  )
  const has = (k: Kind) => !!all(p, k).length
  doc.robot = { ...mechanics(doc), gps: has('gps'), gyro: has('gyro') }
  doc.wires = doc.wires.filter(
    (w) => !['line', 'sonar'].includes(w.a.split('.')[0]) || doc.parts.some((m) => w.a.startsWith(m.id + '.')),
  )
  const profile = boardOf(doc)
  const pin = (i: number) => profile.prefix + '.' + profile.pinNames[i]
  const wire = (a: string, b: string, color = '#1a73e8') => doc.wires.push({ a, b, color, id: 'signal-' + a })
  const ground = profile.prefix + '.' + profile.ground
  if (has('led') && has('resistor')) {
    doc.parts.push(
      { type: 'led', id: 'lamp', x: 100, y: 120, rot: 0, props: { color: 'red' } },
      { type: 'resistor', id: 'R', x: 190, y: 120, rot: 0, props: { ohms: 220 } },
    )
    wire('lamp.a', 'R.2')
    wire('R.1', pin(p.board === 'uno' ? 13 : 4))
    wire('lamp.k', ground, '#202124')
  }
  if (has('buzzer')) {
    doc.parts.push({ type: 'buzzer', id: 'buzz', x: 330, y: 120, rot: 0, props: {} })
    wire('buzz.p', pin(p.board === 'uno' ? 3 : 5))
    wire('buzz.n', ground, '#202124')
  }
  if (p.timerSafe && p.board === 'uno') {
    // Keep Timer1 free of motor PWM when the Servo library owns it.
    const mapping: Record<string, number> = {
      'M2.ia': 3,
      'M2.ib': 11,
      'buzz.p': 12,
      'servo1.sig': 9,
      'servo2.sig': 10,
      'servo3.sig': 4,
      'aux1.ia': 14,
      'aux1.ib': 15,
      'aux2.ia': 16,
      'aux2.ib': 17,
    }
    for (const w of doc.wires) if (w.a in mapping) w.b = pin(mapping[w.a])
  }
  if (!preview && (!p.power || !p.wired)) doc.wires = []
  else if (!preview) doc.wires = doc.wires.map((w) => ({ ...w, b: p.pins[w.a] ?? w.b })).filter((w) => w.b && !['cut','strip'].includes(p.joints?.[w.a]??''))
  return doc
}
export function issues(p: Project) {
  const errors: string[] = []
  for (const k of ['base', 'board', 'holder', 'cell', 'switch', 'driver', 'buck'] as const)
    if (all(p, k).length < kit[k][2]) errors.push(title(p, k))
  for (const deck of ['mid', 'top'] as const) {
    const layer = all(p, deck)[0]
    if (!layer) continue
    const supports = all(p, 'post').filter(
      (n) => n.parent === layer.parent && n.y === 14 && Math.abs(n.x) === 70 && Math.abs(n.z) === 44,
    )
    if (!layer.parent || layer.y !== 28 || new Set(supports.map((s) => s.x + ',' + s.z)).size !== 4)
      errors.push(title(p, deck) + ' · 4 × M3 × 25')
  }
  if (all(p, 'screw').some((n) => n.loose)) errors.push('M3 · затяните винт')
  const m = all(p, 'motor'),
    w = all(p, 'wheel')
  if (
    ![2, 4].includes(m.length) ||
    m.length !== w.length ||
    m.some(
      (n) =>
        !w.some((v) => v.parent === n.id && v.x === 0 && v.y === 0 && v.z * n.z > 0) || n.y !== -13 || !n.parent,
    ) ||
    m.filter((n) => n.z < 0).length !== m.length / 2
  )
    errors.push('TT ↔ ○')
  if (m.length === 2 && !all(p, 'caster').length) errors.push('Ролик')
  if (!p.power || !p.wired) errors.push('VCC / GND')
  const doc = circuit(p)
  const profile = boardOf(doc)
  for (const leg of ['R.1', 'buzz.p']) {
    if (!doc.parts.some((m) => m.id === leg.split('.')[0])) continue
    const b = doc.wires.find((w) => w.a === leg)?.b
    if (
      !b ||
      doc.wires.filter((w) => w.b === b).length > 1 ||
      profile.inputOnly.has(profile.pinNames.indexOf(b.split('.')[1]))
    )
      errors.push(leg)
  }
  for (const n of all(p, 'belt')) {
    const source = p.nodes.find((m) => m.id === n.parent)
    const driven = p.nodes.filter((m) => m.parent === n.id)
    if (
      source?.k !== 'pulley' ||
      n.x !== 25 ||
      n.z ||
      n.y ||
      n.a ||
      driven.length !== 1 ||
      driven[0].k !== 'pulley' ||
      driven[0].x !== 25 ||
      driven[0].y ||
      driven[0].z
    )
      errors.push('Ремень · Ø20 → 50 мм → Ø20')
  }
  if (p.board === 'esp32' && all(p, 'sensor').length && (!all(p, 'divider').length || !all(p, 'low').length))
    errors.push('HC-SR04 · ECHO → 1 kΩ / 2 kΩ → GPIO')
  for (const lead of doc.wires) {
    if (!/^M[12]\.i[ab]$/.test(lead.a)) continue
    const index = profile.pinNames.indexOf(lead.b.split('.')[1])
    if (index >= 0 && !profile.pwm(index)) errors.push(lead.a + ' → PWM (D3, D5, D6, D9, D10, D11)')
  }
  if(meter(doc,'','',p.power).fault)errors.push('VCC ↔ GND · SHORT')
  for(const [leg,joint] of Object.entries(p.joints??{})){
    if(joint!=='plug'&&joint!=='insulate'&&doc.parts.some(m=>leg.startsWith(m.id+'.')))errors.push(leg+' · '+joint+' → изоляция')
  }
  const check = wiring(doc)
  for (const row of check.modules) {
    if (!row.power) errors.push(row.id + ' · VCC / GND')
    for (const pin of row.pins)
      if (pin.conflict) errors.push(row.id + '.' + pin.leg + ' → ' + pin.pin + ' · выберите свободный GPIO')
  }
  const issue = check.issue
  if (issue) errors.push(issue)
  const terrain = world(p)
  const outside = ({ x, y }: { x: number; y: number }) => x < 0 || y < 0 || x > terrain.w || y > terrain.h
  if (
    terrain.zones.some((r) => r.kind === 'finish' && (outside(r) || outside({ x: r.x + r.w, y: r.y + r.h }))) ||
    terrain.walls.some((r) => outside(r) || outside({ x: r.x + r.w, y: r.y + r.h })) ||
    terrain.cubes.some(
      (c) => outside({ x: c.x - c.s, y: c.y - c.s }) || outside({ x: c.x + c.s, y: c.y + c.s }),
    ) ||
    terrain.lines.some((line) => line.some(outside)) ||
    outside(terrain.start)
  )
    errors.push('За границей поля')
  if (p.nodes.length && startCollision(p, terrain)) errors.push('Старт · пересечение')
  if (!p.code.trim()) errors.push('C++')
  return errors
}
export function pickerExample(board: BoardId) {
  const p = blank(board)
  for (let step = 1; step <= 8; step++) assemble(p, step)
  p.name = 'Погрузчик'
  p.map = 5
  const base = all(p, 'servo')[0]
  base.x = 66
  // Keep the sonar on the fixed deck for this experiment.
  Object.assign(all(p, 'horn')[0], { parent: base.parent, x: 20, y: 5, z: -22 })
  const arm = add(p, 'beam', base.id)!
  Object.assign(arm, { x: 30, y: 17 })
  const lift = add(p, 'servo')!
  Object.assign(lift, { parent: arm.id, x: 22, y: -14, z: 0, joint: 'lift' })
  const clamp = add(p, 'servo')!
  Object.assign(clamp, { parent: lift.id, x: 27, y: -28, z: 0, joint: 'jaws' })
  const height = 15 - (p.diameter / 2 + 69 + 14 + 17 - 14 - 28)
  for (const side of [-1, 1]) {
    const finger = add(p, 'finger', clamp.id)!
    Object.assign(finger, { x: 0, y: height, z: side * 30 })
  }
  p.code = sketch(p, 4)
  return p
}

export function sketch(p: Project, index: number) {
  if (index === 1) return 'void setup() {}\nvoid loop() { delay(10); }'
  const doc = circuit({ ...p, wired: true, power: true })
  const pin = (leg: string) =>
    boardOf(doc).pinNames.indexOf(doc.wires.find((w) => w.a === leg)?.b.split('.')[1] ?? '')
  const servos = doc.parts.filter((m) => m.type === 'servo')
  const aux = doc.parts.filter((m) => m.props.auxiliary)
  const pins = ['M1.ia', 'M1.ib', 'M2.ia', 'M2.ib', 'sonar.trig', 'sonar.echo', 'line.out'].map(pin)
  const names = ['LA', 'LB', 'RA', 'RB', 'TRIG', 'ECHO', 'IR']
  const config = names.map((name, i) => 'const int ' + name + ' = ' + pins[i] + ';')
  const init: string[] = [],
    loop: string[] = []
  if (pin('R.1') >= 0) {
    config.push('const int LIGHT = ' + pin('R.1') + ';')
    init.push('pinMode(LIGHT, OUTPUT);')
    loop.push('digitalWrite(LIGHT, (millis() / 500) % 2);')
  }
  if (pin('buzz.p') >= 0) {
    config.push('const int BUZZ = ' + pin('buzz.p') + ';')
    init.push('pinMode(BUZZ, OUTPUT);')
  }
  servos.forEach((s, i) => {
    config.push('Servo arm' + i + ';', 'const int S' + i + ' = ' + pin(s.id + '.sig') + ';')
    init.push('arm' + i + '.attach(S' + i + ');')
    loop.push(
      'arm' +
        i +
        '.write(' +
        (index === 3 ? '30 + (millis() / 12) % 120' : index === 4 ? '(millis() / 1000) % 2 ? 35 : 135' : '90') +
        ');',
    )
  })
  aux.forEach((s) => {
    for (const leg of ['ia', 'ib']) {
      const n = pin(s.id + '.' + leg)
      init.push('pinMode(' + n + ', OUTPUT);', 'digitalWrite(' + n + ', ' + (leg === 'ia' ? 'HIGH' : 'LOW') + ');')
    }
  })
  if (index === 4 && servos.length === 3) {
    const controls = all(p, 'servo')
    const lift = controls.findIndex((n) => n.joint === 'lift')
    const jaws = controls.findIndex((n) => n.joint === 'jaws')
    const yaw = controls.findIndex((n) => !n.joint || n.joint === 'turn')
    if (lift >= 0 && jaws >= 0 && yaw >= 0) {
      loop.length = 0
      loop.push(
        'drive(0,0);',
        'arm' + yaw + '.write(90); delay(400);',
        'arm' + lift + '.write(90); delay(400);',
        'arm' + jaws + '.write(140); delay(500);',
        'arm' + lift + '.write(160); delay(700);',
        'arm' + yaw + '.write(125); delay(700);',
        'arm' + jaws + '.write(90); delay(900);',
      )
    }
  }
  const base = roverExample(p.board).code
  const measure = base.slice(base.indexOf('  digitalWrite(TRIG'), base.indexOf('  Serial.print(cm)'))
  const scan = servos.length > 0 && index === 0 && pins[4] >= 0
  const beep =
    pin('buzz.p') < 0
      ? ''
      : p.board === 'uno' && p.timerSafe
        ? '    digitalWrite(BUZZ,HIGH); delay(100); digitalWrite(BUZZ,LOW);'
        : '    tone(BUZZ,850,100);'
  const avoid = scan
    ? [
        '  if (cm == 0) { drive(0,0); delay(100); }',
        '  else if (cm < 30) {',
        '    drive(0,0);',
        beep,
        '    arm0.write(35); delay(360);',
        '    long left = readRange();',
        '    arm0.write(145); delay(620);',
        '    long right = readRange();',
        '    arm0.write(90); delay(360);',
        '    if (left < 20 && right < 20) { drive(-115,-115); delay(310); }',
        '    if (left > right) drive(-135,135); else drive(135,-135);',
        '    delay(320);',
        '    drive(0,0);',
        '  } else drive(155,155);',
      ].join('\n')
    : ''
  return [
    '// RoboEasy ' + p.board,
    servos.length ? '#include <Servo.h>' : '',
    '// pins',
    ...config,
    '// end pins',
    base.slice(base.indexOf('void drive'), base.indexOf('void setup')),
    scan ? 'long readRange() {\n' + measure + '  return cm;\n}' : '',
    'void setup() {',
    '  Serial.begin(9600);',
    ...names.flatMap((n, i) =>
      pins[i] < 0 ? [] : ['  pinMode(' + n + ', ' + (i < 5 ? 'OUTPUT' : 'INPUT') + ');'],
    ),
    ...init.map((l) => '  ' + l),
    '}',
    'void loop() {',
    ...loop.map((l) => '  ' + l),
    pins[4] >= 0 ? measure + '  Serial.println(cm);' : '',
    scan
      ? avoid
      : index === 5
        ? '  if (digitalRead(IR)) drive(90,155); else drive(155,90);'
        : index === 3 || index === 4
          ? '  drive(0,0);'
          : index === 2 || pins[4] < 0
            ? '  drive(155,155);'
            : '  if (cm > 0 && cm < 30) {\n' +
              (beep + '\n') +
              '    drive(-135,135);\n    delay(280);\n  } else {\n    drive(155,155);\n  }',
    '  delay(25);',
    '}',
  ].join('\n')
}
export function poses(p: Project, angles: Record<string, number> = {}) {
  const items = p.nodes.map((n) => {
    const position: XYZ = [n.x / 10, n.y / 10, n.z / 10]
    const [, , , w, h, d, mass] = kit[n.k]
    const kind: Piece['kind'] =
      n.k === 'board'
        ? p.board
        : ['motor', 'wheel', 'sensor', 'servo', 'aux', 'ir', 'gps', 'gyro', 'caster'].includes(n.k)
          ? (n.k as Piece['kind'])
          : 'hardware'
    const size: XYZ =
      n.k === 'encoder'
        ? [2, 2, 0.3]
        : n.k === 'wheel'
          ? [p.diameter / 10, p.diameter / 10, 2]
          : kind === 'esp32'
            ? [5.2, 1.6, 2.9]
            : [w / 10, h / 10, d / 10]
    const piece: Piece = {
      id: n.id,
      kind,
      part: n.k,
      position,
      size,
      mass,
      angle: n.a,
      reverse: n.reverse,
    }
    if (kind === 'servo' || kind === 'aux') piece.device = kind + (all(p, kind).indexOf(n) + 1)
    return piece
  })
  createPoseUpdater(p, items).update(angles)
  return items
}
export function world(p: Project) {
  const w = structuredClone(field)
  if (p.map) {
    w.w = w.h = 300
    w.walls = []
    w.lines = []
    w.cubes = []
  }
  if (p.map === 2)
    w.walls = [
      { x: 100, y: 0, w: 6, h: 100 },
      { x: 10, y: 110, w: 60, h: 6 },
    ]
  if (p.map === 3)
    w.walls = Array.from({ length: 4 }, (_, i) => ({ x: 75 + i * 60, y: i % 2 ? 65 : 0, w: 5, h: 235 }))
  if (p.map === 4)
    w.lines = [
      [
        { x: 15, y: 60 },
        { x: 160, y: 60 },
        { x: 160, y: 200 },
      ],
    ]
  if (p.map === 5)
    w.cubes = [
      { x: 80, y: 60, s: 4 },
      { x: 115, y: 90, s: 4 },
    ]
  if (p.map === 5 && p.nodes.some((n) => n.joint === 'jaws')) w.cubes.unshift({ x: 54.5, y: 60, s: 1.5 })
  if (p.course) {
    const layout = structuredClone(p.course)
    w.start = layout.start
    w.walls = layout.walls
    w.cubes = layout.cubes
    w.lines = layout.lines
    w.zones = [{ kind: 'start', x: w.start.x - 12, y: w.start.y - 12, w: 24, h: 24 }]
    if (layout.finish) w.zones.push({ ...layout.finish, kind: 'finish' })
  }
  w.walls.push(...p.walls)
  return w
}
// Separating axes of each yawed part and each axis-aligned field obstacle.
function startCollision(p: Project, terrain: ReturnType<typeof world>) {
  const { start } = terrain
  const ca = Math.cos(start.a),
    sa = Math.sin(start.a)
  const boxes = [
    ...terrain.walls.map((w) => ({ ...w, height: 20 })),
    ...terrain.cubes.map((c) => ({ x: c.x - c.s, y: c.y - c.s, w: c.s * 2, h: c.s * 2, height: c.s * 2 })),
  ]
  return poses(p).some((part) => {
    const [x, y, z] = part.position
    const cx = start.x + ca * x - sa * z,
      cy = start.y + sa * x + ca * z
    const a = start.a + (part.angle * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a)
    const w = part.size[0] / 2,
      h = part.size[2] / 2
    const ex = Math.abs(c) * w + Math.abs(s) * h,
      ey = Math.abs(s) * w + Math.abs(c) * h
    if (cx < ex || cy < ey || cx + ex > terrain.w || cy + ey > terrain.h) return true
    return boxes.some((r) => {
      if (y + p.diameter / 20 - part.size[1] / 2 >= r.height) return false
      const dx = cx - r.x - r.w / 2,
        dy = cy - r.y - r.h / 2
      return (
        Math.abs(dx) < ex + r.w / 2 &&
        Math.abs(dy) < ey + r.h / 2 &&
        Math.abs(dx * c + dy * s) < w + (r.w * Math.abs(c) + r.h * Math.abs(s)) / 2 &&
        Math.abs(dy * c - dx * s) < h + (r.h * Math.abs(c) + r.w * Math.abs(s)) / 2
      )
    })
  })
}
export function workspace(p: Project) {
  const doc = circuit(p)
  const items = poses(p)
  const profile = boardOf(doc)
  const leads = doc.wires.flatMap((w) => {
    const [name, leg] = w.a.split('.')
    const pin = profile.pinNames.indexOf(w.b.split('.')[1])
    const targets = items.filter((m) => {
      if (name === 'M1' || name === 'M2') return m.kind === 'motor' && m.position[2] < 0 === (name === 'M1')
      if (name === 'sonar') return m.kind === 'sensor'
      if (name === 'line') return m.kind === 'ir'
      if (name === 'R') return m.part === 'resistor'
      if (name === 'lamp') return m.part === 'led'
      if (name === 'buzz') return m.part === 'buzzer'
      return m.device === name
    })
    return targets.map((m) => ({
      leg: w.a,
      device: m.id,
      pin: pin >= 0 ? pin : ['gnd', 'k', 'n'].includes(leg) ? -2 : -1,
      color: p.nodes.find((n) => n.id === m.id)?.cables?.[leg]?.color ?? w.color,
      clips: p.nodes.find((n) => n.id === m.id)?.cables?.[leg]?.clips,
    }))
  })
  doc.assembly3d = { items, leads, radius: p.diameter / 20, field: world(p), project: p }
  return doc
}
const prefix = 'workshop:'
export function saved() {
  return Object.entries(loadProgress().work)
    .flatMap(([k, v]) => {
      if (!k.startsWith(prefix)) return []
      const result = project.safeParse(v?.doc?.assembly3d?.project)
      if (result.success)
        try {
          return [validate(result.data)]
        } catch {}
      return []
    })
    .sort((a, b) => b.time - a.time)
}
export function save(p: Project) {
  const next = validate({ ...p, time: Date.now(), rev: p.rev + 1 })
  const key = prefix + p.id + ':' + next.rev
  if (
    !saveProgress((state) => {
      if (Object.hasOwn(state.work, key)) throw Error('revision')
      return { ...state, work: { ...state.work, [key]: { doc: workspace(next), code: p.code } } }
    })
  )
    throw Error('Хранилище заполнено или версия изменена. Сохраните копию или JSON.')
  return next
}
