import { describe, expect, it } from 'vitest'

import type { CircuitDoc } from '@/lib/electronics/board'
import { precheck } from '@/lib/electronics/precheck'
import { PROJECTS, PROJECT_IDS, type ProjectId } from '@/lib/electronics/projects'
import { type FrameState, Simulation } from '@/lib/electronics/sim'

/** Runs a project for `ms` with some props changed, returns the last frame and the serial text. */
function run(id: ProjectId, ms: number, props: Record<string, object> = {}) {
  const p = PROJECTS[id]
  const doc: CircuitDoc = { ...p.doc, parts: p.doc.parts.map((x) => (props[x.id] ? { ...x, props: { ...x.props, ...props[x.id] } } : x)) }
  const sim = new Simulation(p.code, doc)
  let state: FrameState = sim.step(20)
  const faults = [...state.faults]
  for (let t = 20; t < ms; t += 20) {
    state = sim.step(20)
    faults.push(...state.faults)
  }
  return { state, faults, serial: sim.board.serialOut, status: sim.status.kind }
}

describe('ready projects', () => {
  it.each(PROJECT_IDS.map((id) => [id]))('%s compiles, runs without faults and passes the check before power-up', (id) => {
    const r = run(id, 600)
    expect(r.status).toBe('running')
    expect(r.faults).toEqual([])
    expect(precheck(PROJECTS[id].doc, PROJECTS[id].code)).toEqual([])
  })

  it('rainbow: eight different colours that move', () => {
    const a = run('rainbow', 200).state.pixels.n1!
    const b = run('rainbow', 1200).state.pixels.n1!
    expect(new Set(a).size).toBe(8)
    expect(a).not.toEqual(b)
  })

  it('parking sensor: shows the distance and beeps only when close', () => {
    const far = run('parking', 400, { u1: { distance: 120 } }).state
    expect(far.seg7.d1?.digits.join('')).toBe('120')
    expect(far.tones).toEqual([])
    const near = run('parking', 400, { u1: { distance: 6 } }).state
    // The echo has a little noise, as on the real sensor: 6 cm reads 5 or 6.
    expect([[5], [6]]).toContainEqual(near.seg7.d1?.digits.filter((d) => d !== null))
    expect(near.tones.length).toBe(1)
  })

  it('plant: waters dry soil and stops when it is wet', () => {
    const dry = run('plant', 800, { s1: { moisture: 0.1 } }).state
    expect(dry.relays.r1).toBe(true)
    expect(dry.lcd.d1?.lines[1].startsWith('Watering')).toBe(true)
    const wet = run('plant', 800, { s1: { moisture: 0.9 } }).state
    expect(wet.relays.r1).toBe(false)
  })

  it('fire alarm: green in clean air, red and loud with smoke', () => {
    const clean = run('fire', 600, { g1: { gas: 0.02 } }).state
    expect(clean.pixels.n1?.[0]).toBe(Math.round((60 * 120) / 255) << 8)
    expect(clean.tones).toEqual([])
    const smoke = run('fire', 600, { g1: { gas: 0.8 } }).state
    expect((smoke.pixels.n1![0] >> 16) & 255).toBeGreaterThan(0)
    expect(smoke.tones.length).toBe(1)
  })

  it('fan: turns faster when hotter and stops when cool', () => {
    const cool = run('fan', 1500, { t1: { temp: 22 } }).state
    expect(cool.motors.m1).toBe(0)
    expect(cool.seg7.d1?.digits.join('')).toBe('22')
    const warm = run('fan', 1500, { t1: { temp: 30 } }).state.motors.m1
    const hot = run('fan', 1500, { t1: { temp: 40 } }).state.motors.m1
    expect(warm).toBeGreaterThan(0.3)
    expect(hot).toBeGreaterThan(warm)
  })

  it('counter: counts each pass once', () => {
    const p = PROJECTS.counter
    const sim = new Simulation(p.code, p.doc)
    const setNear = (near: boolean) =>
      sim.board.setDoc({ ...p.doc, parts: p.doc.parts.map((x) => (x.id === 'i1' ? { ...x, props: { ...x.props, near } } : x)) })
    let s = sim.step(20)
    for (let pass = 0; pass < 3; pass++) {
      setNear(true)
      for (let i = 0; i < 10; i++) s = sim.step(20)
      setNear(false)
      for (let i = 0; i < 10; i++) s = sim.step(20)
    }
    expect(s.seg7.d1?.digits.join('')).toBe('3')
  })

  it('night light: brighter in the dark', () => {
    const dark = run('nightlight', 300, { l1: { light: 0.05 } }).state.pixels.n1![0]
    const day = run('nightlight', 300, { l1: { light: 0.95 } }).state.pixels.n1![0]
    expect((dark >> 16) & 255).toBeGreaterThan(((day >> 16) & 255) + 100)
  })

  it('joystick motor: forward, back and stop in the middle', () => {
    expect(run('joycar', 800, { j1: { jy: 0.1 } }).state.motors.m1).toBeGreaterThan(0.5)
    expect(run('joycar', 800, { j1: { jy: 0.9 } }).state.motors.m1).toBeLessThan(-0.5)
    expect(run('joycar', 800, { j1: { jy: 0.5 } }).state.motors.m1).toBe(0)
  })

  it('stopwatch: a press starts it, the display shows MM:SS', () => {
    const p = PROJECTS.stopwatch
    const sim = new Simulation(p.code, p.doc)
    const press = (pressed: boolean) => sim.board.setDoc({ ...p.doc, parts: p.doc.parts.map((x) => (x.id === 'k1' ? { ...x, props: { pressed } } : x)) })
    let s = sim.step(20)
    expect(s.seg7.d1?.digits).toEqual([0, 0, 0, 0])
    press(true)
    s = sim.step(20)
    press(false)
    for (let t = 0; t < 2100; t += 20) s = sim.step(20)
    expect(s.seg7.d1?.digits).toEqual([0, 0, 0, 2])
    expect(s.seg7.d1?.colon).toBe(true)
  })

  it('security: motion switches on the lamp and the siren', () => {
    const quiet = run('security', 400, { p1: { motion: false } })
    expect(quiet.state.relays.r1).toBe(false)
    const alarm = run('security', 400, { p1: { motion: true } })
    expect(alarm.state.relays.r1).toBe(true)
    expect(alarm.state.tones.length).toBe(1)
    expect(alarm.serial).toContain('Intruder!')
  })
})
