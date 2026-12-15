/**
 * Physics and engine invariants the spec asks for: wheel travel, gear trains,
 * lifting energy, frame-rate independence, determinism, angle wrap, bad numbers.
 */

import { describe, expect, it } from 'vitest'

import { advancePlayback, DT, frameIndexAt, rng, runScene, unwrap, wrap180 } from '@/lib/labs/core'
import { gearTorque, gearTrainTurns, kineticEnergy, liftEnergy, wheelTravelMm } from '@/lib/labs/physics/mech'
import { SCENES } from '@/lib/labs/scenes'
import { readLesson } from '@/lib/learn/content'
import { COURSE } from '@/lib/learn/course'

/** The scene settings of the first lab step of every scene kind used in the course. */
const SAMPLE: Record<string, Record<string, unknown>> = {}
for (const t of COURSE.tracks.filter((x) => x.tier === 'advanced'))
  for (const u of t.units)
    for (const l of u.lessons)
      for (const s of readLesson(l.id)?.steps ?? []) if (s.type === 'lab' && !SAMPLE[s.scene.kind]) SAMPLE[s.scene.kind] = { ...s.scene, ...(s.variants?.[0] ?? {}) }
const trace = () => SAMPLE.trace

describe('mechanics', () => {
  it('a 56 mm wheel travels ≈ 175.93 mm per turn', () => {
    expect(wheelTravelMm(56, 1)).toBeCloseTo(175.93, 2)
    expect(wheelTravelMm(56, 2.5)).toBeCloseTo(439.82, 2)
  })

  it('gears 12 → 36: three input turns give one output turn the other way', () => {
    expect(gearTrainTurns([12, 36], 3)).toBeCloseTo(-1, 10)
    // An idler keeps the ratio and restores the direction.
    expect(gearTrainTurns([12, 20, 36], 3)).toBeCloseTo(1, 10)
    expect(gearTorque([12, 36], 0.1)).toBeCloseTo(0.3, 10)
    expect(Number.isNaN(gearTrainTurns([12, 0], 1))).toBe(true)
  })

  it('lifting 0.2 kg by 0.5 m takes 0.981 J', () => {
    expect(liftEnergy(0.2, 0.5)).toBeCloseTo(0.981, 6)
    expect(kineticEnergy(0.2, 1)).toBeCloseTo(0.1, 10)
  })
})

describe('engine', () => {
  it('playback gives the same frames at 30, 60 and 120 fps', () => {
    const run = runScene(SCENES.trace, { params: trace(), config: {}, seed: 1, variant: 0, inputs: [] })
    const atFps = (fps: number) => {
      const seen = new Map<number, number>()
      let t = 0
      while (t < run.duration) {
        t = advancePlayback(t, 1 / fps, 1, run.duration)
        seen.set(Math.round(t * 1000), frameIndexAt(t, run.frames.length))
      }
      return { end: t, last: frameIndexAt(t, run.frames.length), seen }
    }
    const [a, b, c] = [30, 60, 120].map(atFps)
    expect(a.end).toBe(run.duration)
    expect(b.end).toBe(run.duration)
    expect(c.end).toBe(run.duration)
    expect(a.last).toBe(run.frames.length - 1)
    expect(b.last).toBe(a.last)
    expect(c.last).toBe(a.last)
    // Wherever two frame rates show the same model time, they show the same frame.
    for (const [ms, idx] of a.seen) {
      if (c.seen.has(ms)) expect(c.seen.get(ms)).toBe(idx)
    }
    // A hidden tab (huge wall step) advances at most 0.1 s of model time.
    expect(advancePlayback(0, 5, 1, 10)).toBeCloseTo(0.1, 10)
  })

  it('a run does not depend on the screen at all: same seed → identical result', () => {
    const ctx = { params: trace(), config: {}, seed: 7, variant: 0, inputs: [] }
    expect(JSON.stringify(runScene(SCENES.trace, ctx))).toBe(JSON.stringify(runScene(SCENES.trace, ctx)))
    expect(DT).toBe(0.01)
  })

  it('the seeded generator repeats and spreads', () => {
    const a = rng(42)
    const b = rng(42)
    const xs = Array.from({ length: 1000 }, () => a())
    expect(xs.slice(0, 5)).toEqual(Array.from({ length: 5 }, () => b()))
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...xs)).toBeLessThan(1)
  })

  it('angles wrap to ±180 and unwrap back without jumps', () => {
    expect(wrap180(190)).toBe(-170)
    expect(wrap180(-190)).toBe(170)
    expect(Math.abs(wrap180(180))).toBe(180)
    expect(wrap180(720 + 30)).toBe(30)
    const turning = [170, 179, -175, -160]
    expect(unwrap(turning)).toEqual([170, 179, 185, 200])
  })

  it('NaN and Infinity never reach metrics or truth', () => {
    expect(Object.keys(SAMPLE).sort()).toEqual(Object.keys(SCENES).sort())
    for (const kind of Object.keys(SCENES)) {
      const run = runScene(SCENES[kind], { params: SAMPLE[kind], config: { interval: Number.NaN, lane: Number.NaN, speed: Number.POSITIVE_INFINITY }, seed: 1, variant: 0, inputs: [] })
      for (const v of Object.values(run.metrics)) if (typeof v === 'number') expect(Number.isFinite(v), kind).toBe(true)
    }
  })
})
