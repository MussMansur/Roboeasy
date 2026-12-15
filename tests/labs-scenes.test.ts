import { describe, expect, it } from 'vitest'

import { runScene } from '@/lib/labs/core'
import { counterScene } from '@/lib/labs/scenes/counter'

const count = JSON.stringify([{ op: 'repeat', times: 'forever', steps: [{ op: 'wait_motion', event: 'near' }, { op: 'display_add', value: 1 }, { op: 'wait_motion', event: 'far' }] }])
const naive = JSON.stringify([{ op: 'repeat', times: 'forever', steps: [{ op: 'wait_motion', event: 'near' }, { op: 'display_add', value: 1 }] }])
const toys = [
  { w: 60, v: 200, at: 0.5 },
  { w: 40, v: 150, at: 5, stop: { x: 0, d: 2 } },
  { w: 80, v: 250, at: 11 },
]

describe('counter scene (W2)', () => {
  it('counts each pass once with "wait near, add, wait far"', () => {
    const r = runScene(counterScene, { params: { toys }, config: { program: count, lane: 60 }, seed: 3, variant: 0, inputs: [] })
    expect(r.error).toBeNull()
    expect(r.truth.passes).toBe(3)
    expect(r.metrics.count).toBe(3)
  })
  it('a lingering toy is counted many times without "wait far"', () => {
    const r = runScene(counterScene, { params: { toys }, config: { program: naive, lane: 60 }, seed: 3, variant: 0, inputs: [] })
    expect(r.metrics.count as number).toBeGreaterThan(3)
  })
  it('a toy too far away is not seen', () => {
    const r = runScene(counterScene, { params: { toys: [{ w: 60, v: 200, at: 0.5, lane: 180 }] }, config: { program: count }, seed: 3, variant: 0, inputs: [] })
    expect(r.truth.passes).toBe(0)
    expect(r.metrics.count).toBe(-1)
  })
  it('a tilt block without a tilt sensor stops with a clear error', () => {
    const r = runScene(counterScene, { params: { toys }, config: { program: JSON.stringify([{ op: 'wait_tilt', state: 'up' }]) }, seed: 3, variant: 0, inputs: [] })
    expect(r.error?.code).toBe('wedo_port')
  })
})
