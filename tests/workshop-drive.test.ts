import { expect, it, beforeAll } from 'vitest'
import { defaults } from '@/lib/electronics/workshop-drive'
import { blank, assemble, workspace, validate, sketch } from '@/lib/electronics/workshop'
import { initPhysics, RoverRun } from '@/lib/electronics/rover-physics'
beforeAll(async () => {
  await initPhysics()
})
function machine() {
  const p = blank('uno')
  for (let i = 1; i <= 9; i++) assemble(p, i)
  p.environment = { ...defaults }
  p.code = sketch(p, 2)
  return p
}
it('uses repeatable sensor noise and traction, independent of telemetry rate', () => {
  function trial(seed: number, poll: boolean) {
    const p = machine()
    p.environment = { ...defaults, noise: 1, slip: 0.2, seed }
    const copy = validate(JSON.parse(JSON.stringify(p)))
    const run = new RoverRun(workspace(copy), copy.code)
    try {
      const trace = []
      for (let i = 0; i < 90; i++) {
        run.advance(1 / 60)
        if (poll) run.physics.distance()
        trace.push([run.physics.path, run.physics.distance()])
      }
      return trace
    } finally {
      run.dispose()
    }
  }
  expect(trial(10, true)).toEqual(trial(10, false))
  expect(trial(10, true)).not.toEqual(trial(11, true))
})
it('limits speed on a weak supply, latches overload and counts impact', () => {
  function trial(volts: number, maxAmps: number) {
    const p = machine()
    p.environment = { ...defaults, volts, maxAmps }
    const run = new RoverRun(workspace(p), p.code)
    try {
      const t = run.physics
      for (let i = 0; i < 60; i++) run.advance(1 / 60)
      const path = t.path
      for (let i = 0; i < 180; i++) run.advance(1 / 60)
      return { path, hits: t.contacts, trip: t.rail!.tripped, energy: t.rail!.energy }
    } finally {
      run.dispose()
    }
  }
  const normal = trial(6, 4)
  expect(normal.energy).toBeGreaterThan(0)
  expect(normal.hits).toBeGreaterThan(0)
  expect(normal.path).toBeGreaterThan(trial(4, 4).path)
  expect(trial(6, 0.2).trip).toBe(true)
})
it('stops a wheel faster with both bridge inputs high than unpowered', () => {
  const p = machine()
  const speed = (brake: boolean) => {
    const run = new RoverRun(workspace(p), p.code)
    try {
      const t = run.physics
      t.advance(0.1, 1, 1)
      t.outputs = { brakes: { M1: brake, M2: brake }, motors: {}, wheels: {}, servos: {} }
      t.advance(0.1, 0, 0)
      return t.speed[0]
    } finally {
      run.dispose()
    }
  }
  expect(speed(true)).toBeLessThan(speed(false) * 0.2)
})
