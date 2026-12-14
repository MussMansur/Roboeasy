import { beforeAll, expect, it } from 'vitest'
import { roverExample, wiring, chassis, field } from '@/lib/electronics/rover'
import { initPhysics, RoverRun, Trial } from '@/lib/electronics/rover-physics'
import { cleanWorkspace } from '@/lib/electronics/my-projects'
import { createModule, exampleSketch } from '@/lib/electronics/robot-workspace'
import type { CircuitDoc } from '@/lib/electronics/board'
import { sameLayout } from '@/lib/electronics/history'

beforeAll(initPhysics)
for (const board of ['uno', 'esp32'] as const) {
  it(board + ' keeps custom mounts and drives tools independently', () => {
    const servo = createModule(roverExample(board).doc, 'servo')
    const aux = createModule(servo.doc, 'aux')
    aux.doc.robot.layout = { '@board': [-1.7, 1.2] }
    aux.doc.robot.mechanisms = { [servo.id]: { gear: 0, links: [
      { kind: 'beam', parent: -1, length: 5, angle: 0, offset: 1 },
      { kind: 'finger', parent: 0, length: 6, angle: 0, offset: 1 },
    ] } }
    const code = exampleSketch(aux.doc)
    const doc = cleanWorkspace({ doc: aux.doc, code })!.doc
    expect(doc.robot?.mechanisms).toEqual(aux.doc.robot.mechanisms)
    expect(chassis(doc).items.find(p => p.id === '@board')?.position).toEqual([-1.7, 3.1, 1.2])
    expect(wiring(doc).issue).toBeNull()
    const run = new RoverRun(doc, code)
    try {
      for (let i = 0; i < 30; i++) run.advance(1 / 60)
      expect(run.physics.outputs?.motors[aux.id]).toBeGreaterThan(0.5)
      expect(run.physics.outputs?.servos[servo.id]).toBeLessThan(90)
    } finally {
      run.dispose()
    }
  })
}
it('keeps the assembly on its circuit and rejects damaged mounts', () => {
  for (const board of ['uno', 'esp32'] as const) {
    let doc: CircuitDoc = {
      board,
      parts: [],
      wires: [],
      robot: { frame: true, board: true, caster: true, wheels: true, boardX: -4, axle: 4, sonarZ: 3 },
    }
    for (const k of ['motor', 'motor', 'ultrasonic', 'ir', 'ir'] as const) doc = createModule(doc, k).doc
    expect(wiring(doc).issue).toBeNull()
    const model = chassis(doc)
    expect(model.items.find((p) => p.kind === board)?.position[0]).toBe(-4)
    expect(model.items.find((p) => p.kind === 'sensor')?.position[2]).toBe(3)
    expect(model.items.filter((p) => p.kind === 'wheel').map((p) => p.position[0])).toEqual([4, 4])
    const copy = cleanWorkspace({ doc, code: 'void loop(){}' })!.doc
    expect(chassis(copy)).toEqual(model)
    copy.parts[0].props.unmounted = true
    expect(sameLayout(copy, doc)).toBe(false)
    expect(wiring(copy).issue).toBe('motors')
    expect(copy.wires).toEqual(doc.wires)
    expect(cleanWorkspace({ doc: { ...doc, robot: { ...doc.robot, axle: 200 } }, code: '' })).toBeNull()
  }
})
for (const board of ['uno', 'esp32'] as const) {
  it(board + ' runs the actual circuit, crosses the line and turns before the wall', () => {
    const { doc, code } = roverExample(board)
    expect(wiring(doc).issue).toBeNull()
    const run = new RoverRun(doc, code)
    try {
      let crossed = false,
        turned = false
      for (let i = 0; i < 180; i++) {
        const f = run.advance(1 / 60)!
        if (run.parts.lines[0].props.near) crossed = true
        if (f.motors.M1 < 0 && f.motors.M2 > 0) turned = true
        expect(run.sim.status.kind).toBe('running')
        expect(f.faults).toEqual([])
      }
      expect(run.sim.board.serialOut).toContain('IR=0')
      expect(run.sim.board.serialOut).toContain('IR=1')
      expect(crossed).toBe(true)
      expect(turned).toBe(true)
      expect(doc.parts[2].props.distance).toBe(63)
    } finally {
      run.dispose()
    }
  })
}
it('checks disconnected and shared pins and stores mechanical settings', () => {
  const work = roverExample('esp32')
  work.doc.parts[0].props.wheelMm = 80
  work.doc.parts[2].props.facing = 180
  const copy = cleanWorkspace(JSON.parse(JSON.stringify(work)))!
  expect(chassis(copy.doc).radius).toBe(4)
  const t = new Trial(chassis(copy.doc), field)
  try {
    expect(t.distance()).toBeCloseTo(44.5, 1)
  } finally {
    t.dispose()
  }
  const motor = copy.doc.wires.find((w) => w.a === 'M1.ia')!
  motor.b = 'esp.G26'
  expect(wiring(copy.doc).issue).toBe('pin')
  copy.doc.parts = copy.doc.parts.filter((p) => p.id !== 'M1')
  expect(wiring(copy.doc).issue).toBe('motors')
})
it('replays at 30 and 120 FPS, brakes, turns, and blocks both wheel sizes at the wall', () => {
  function drive(fps: number, size: 60 | 80) {
    const { doc } = roverExample('uno')
    for (const p of doc.parts) if (p.type === 'motor') p.props.wheelMm = size
    const t = new Trial(chassis(doc), field)
    try {
      const segment = (s: number, l: number, r: number) => {
        for (let i = 0; i < fps * s; i++) {
          t.advance(1 / fps, l, r)
          expect(t.body.translation().x).toBeLessThan(102.5)
        }
        const { x, z } = t.body.translation(),
          q = t.body.rotation()
        return { x, z, a: (-2 * Math.atan2(q.y, q.w) * 180) / Math.PI }
      }
      const idle = segment(1, 0, 0),
        forward = segment(0.5, 1, 1),
        wall = segment(2, 1, 1),
        back = segment(0.5, -1, -1),
        turn = segment(0.3, 1, -1)
      expect(idle.x).toBeCloseTo(40, 0)
      expect(forward.z).toBeCloseTo(60, 0)
      expect(wall.x).toBeCloseTo(102, 1)
      expect(back.x).toBeLessThan(90)
      expect(turn.a).toBeGreaterThan(50)
      return { idle, forward, wall, back, turn }
    } finally {
      t.dispose()
    }
  }
  const small = drive(30, 60),
    big = drive(30, 80)

  expect(small).toEqual(drive(120, 60))
  expect(big).toEqual(drive(120, 80))
  expect(big.forward.x).toBeGreaterThan(small.forward.x + 6)
})
