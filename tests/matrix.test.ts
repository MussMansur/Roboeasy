import { describe, expect, it } from 'vitest'
import { parseSketch, sketch, standard, trial, lineY, type Drive } from '@/lib/learn/matrix-sim'
import { deliveries } from '@/lib/learn/matrix-delivery'
import { readLesson } from '@/lib/learn/content'

function drive(cm: number): Drive {
  return { left: 60, right: 60, ms: Math.round((cm / (6 * Math.PI * 1.2 * 0.992)) * 1000) }
}
const wait = { left: 0, right: 0, ms: 700 }
describe('MATRIX lessons', () => {
  it('has one numbered lab per lesson', () => {
    for (let n = 1; n <= 200; n++) {
      const lesson = readLesson('mx-' + String(n).padStart(3, '0'))
      expect(lesson?.steps.at(-1)).toMatchObject({ type: 'matrix', experiment: n })
      expect(lesson?.track).toBe('matrix-' + Math.ceil(n / 20))
    }
  })
  it('executes blocks and the equivalent sketch with the same stops', () => {
    const commands = [drive(20), wait, drive(14)]
    expect(parseSketch(sketch(commands))).toEqual(commands)
    expect(parseSketch(sketch([{ ...wait, ms: 5001 }]))).toBeNull()
    expect(parseSketch(sketch(commands).replace('delay', 'while'))).toBeNull()
    expect(parseSketch(sketch(commands).replace('M2.setPower(0);\n}', 'M2.setPower(10);\n}'))).toBeNull()
    expect(trial(commands, standard).end.x).toBeCloseTo(34, 0)
  })
  it('changes the braking distance with mass and grip', () => {
    const coast = (payload: number, grip: number) => {
      const { end, cutoff } = trial([drive(60)], { ...standard, payload, grip })
      return end.x - cutoff.x
    }
    expect(coast(300, 1)).toBeGreaterThan(coast(0, 1))
    expect(coast(0, 0.3)).toBeGreaterThan(coast(0, 1))
  })
  it('permits the five surface test', () => {
    for (const grip of [0.65, 0.72, 0.8, 0.9, 1]) {
      expect(Math.abs(trial([drive(50)], { ...standard, grip }).end.x - 50)).toBeLessThan(2)
    }
  })
  it('can follow all five lines and detects losing the signal', () => {
    for (const bend of [3, 4, 5, 6, 7]) {
      const control = { bend, kp: 12, ki: 0, kd: 0, speed: 50 }
      const { end, lost } = trial([{ ...wait, ms: 5000 }], standard, control)
      expect(lost).toBe(false)
      expect(end.x).toBeGreaterThan(65)
      expect(Math.abs(end.y - lineY(end.x, bend))).toBeLessThan(4)
    }
    expect(trial([{ ...wait, ms: 5000 }], standard, { bend: 7, kp: 0, ki: 0, kd: 0, speed: 50 }).lost).toBe(true)
  })
  it('requires stops, then scores all 20 fields including both final loads under changing traction', () => {
    for (let level = 1; level <= 20; level++) {
      const { starts, zones } = deliveries([], level, 5)
      let from = 0
      const route = starts.flatMap((x, i) => {
        const blocks = [drive(x - 10 - from), wait, drive(zones[i] - x), wait]
        from = zones[i] - 10
        return blocks
      })
      expect(deliveries(trial([drive(90)], standard).trace, level, 5).delivered).toBe(0)
      for (const grip of [0.78, 0.9, 1]) {
        const result = trial(route, { ...standard, grip })
        expect(deliveries(result.trace, level, 5).delivered).toBe(zones.length)
      }
    }
  })
})
