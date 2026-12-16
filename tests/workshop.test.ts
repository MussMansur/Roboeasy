import { it, expect, beforeAll } from 'vitest'
import {
  world,
  pickerExample,
  add,
  assemble,
  blank,
  workspace,
  issues,
  validate,
  poses,
  all,
  sketch,
} from '@/lib/electronics/workshop'
import { initPhysics, RoverRun } from '@/lib/electronics/rover-physics'
beforeAll(async () => {
  await initPhysics()
})
for (const b of ['uno', 'esp32'] as const)
  it('4WD ' + b, () => {
    const p = blank(b)
    for (let i = 1; i <= 9; i++) assemble(p, i)
    expect(issues(p)).toEqual([])
    expect(validate(JSON.parse(JSON.stringify(p)))).toEqual(p)
    expect(poses(p).filter((m) => m.kind === 'wheel')).toHaveLength(4)
    for (let i = 0; i <= 5; i++) {
      const run = new RoverRun(workspace(p), sketch(p, i))
      try {
        for (let j = 0; j < 60; j++) run.advance(1 / 60)
        expect(run.sim.status.kind).toBe('running')
        if (i === 3) expect(run.physics.angles.servo1).toBeGreaterThan(95)
        if (i === 0 || i === 2) expect(run.physics.path).toBeGreaterThan(10)
        if (i === 3) expect(run.physics.distance()).not.toBeNull()
      } finally {
        run.dispose()
      }
    }
    p.pins['servo1.sig'] = ''
    expect(issues(p)).toContain('pin')
    all(p, 'base')[0].parent = all(p, 'top')[0].id
    expect(() => validate(p)).toThrow()
  })
it('12:36 external gearing, independent mount after disconnection', () => {
  const p = blank('uno')
  const shaft = add(p, 'aux')!
  const small = add(p, 'gear', shaft.id)!
  const large = add(p, 'large', small.id)!
  expect(poses(p, { aux1: 90 })[2].angle).toBe(-30)
  large.parent = undefined
  expect(poses(p, { aux1: 90 })[2].angle).toBe(0)
})
it('a 50 mm change in sensor position changes range by 5 cm', () => {
  const p = blank('uno')
  for (let i = 1; i <= 9; i++) assemble(p, i)
  function range() {
    const r = new RoverRun(workspace(p), p.code)
    try {
      return r.physics.distance()!
    } finally {
      r.dispose()
    }
  }
  const d = range()
  expect(d).toBeGreaterThan(60)
  all(p, 'sensor')[0].x += 50
  expect(range()).toBeCloseTo(d - 5, 2)
})

it('disconnecting SG90 stops scanning until its pin and sketch agree again', () => {
  const p = blank('uno')
  for (let i = 1; i <= 9; i++) assemble(p, i)
  const original = sketch(p, 3)
  function angle(code: string) {
    const run = new RoverRun(workspace(p), code)
    try {
      for (let i = 0; i < 30; i++) run.advance(1 / 60)
      return run.physics.angles.servo1
    } finally {
      run.dispose()
    }
  }
  expect(angle(original)).toBeLessThan(85)
  p.pins['servo1.sig'] = ''
  expect(angle(original)).toBe(90)
  p.pins['servo1.sig'] = 'uno.D4'
  expect(angle(original)).toBe(90)
  expect(angle(sketch(p, 3))).toBeLessThan(85)
})

it('the same wall changes the executed branch when the distance threshold changes', () => {
  const p = blank('uno')
  for (let i = 1; i <= 9; i++) assemble(p, i)
  p.map = 1
  p.walls = [{ x: 77, y: 35, w: 3, h: 50 }]
  function path(threshold: number) {
    const run = new RoverRun(workspace(p), p.code.replace('cm < 30', 'cm < ' + threshold))
    try {
      for (let i = 0; i < 20; i++) run.advance(1 / 60)
      return run.physics.path
    } finally {
      run.dispose()
    }
  }
  expect(path(20)).toBeGreaterThan(3)
  expect(path(40)).toBeLessThan(1)
})

it('validates references, dimensions and support length', () => {
  const p = blank('esp32')
  for (let i = 1; i <= 9; i++) assemble(p, i)
  const long = all(p, 'post')[4], short = all(p, 'short')[0]
  long.k = 'short'
  short.k = 'post'
  expect(issues(p).join(' ')).toContain('M3')
  const n = all(p, 'board')[0]
  n.x += 15
  n.a = 90
  expect(all(validate(JSON.parse(JSON.stringify(p))), 'board')[0]).toEqual(n)
  n.parent = 'missing'
  expect(() => validate(p)).toThrow()
  delete n.parent
  n.z = Infinity
  expect(() => validate(p)).toThrow()
})

for (const open of [true, false])
  it('cube transport with open jaws = ' + open, () => {
    const p = pickerExample('esp32')
    if (open) for (const n of all(p, 'finger')) n.z *= 1.6
    expect(issues(p)).toEqual([])
    const run = new RoverRun(workspace(p), p.code)
    try {
      const t = run.physics,
        cube = t.cubes[0]
      for (let i = 0; i < 150; i++) run.advance(1 / 60)
      expect(t.held).toBe(open ? -1 : 0)
      if (open) expect(cube.translation().y).toBeLessThan(1.6)
      else expect(cube.translation().y).toBeGreaterThan(6)
      for (let i = 0; i < 55; i++) run.advance(1 / 60)
      expect(t.held).toBe(-1)
      expect(cube.translation().y).toBeCloseTo(1.5, 1)
      if (open) expect(cube.translation().z).toBeCloseTo(60, 1)
      else expect(cube.translation().z).toBeGreaterThan(63)
    } finally {
      run.dispose()
    }
  })

it('round trips field edits and checks rotated starts and finish bounds', () => {
  const p = pickerExample('esp32')
  const { start, walls, lines, cubes } = world(p)
  p.course = { start, walls, lines, cubes, finish: { x: 230, y: 220, w: 25, h: 30 } }
  expect(world(validate(JSON.parse(JSON.stringify(p)))).zones).toContainEqual({
    ...p.course.finish,
    kind: 'finish',
  })
  expect(issues(p)).toEqual([])
  p.course.finish!.x = 290
  expect(issues(p)).toContain('За границей поля')
  start.a = Math.PI / 4
  walls.push({ x: start.x - 1, y: start.y - 1, w: 2, h: 2 })
  expect(issues(p)).toContain('Старт · пересечение')
})
