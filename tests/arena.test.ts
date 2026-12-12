import { describe, expect, it } from 'vitest'

import { LEVEL_IDS, LEVELS, type LevelId, createChecker, starsFor } from '@/lib/arena/levels'
import { RobotSim } from '@/lib/arena/robot'
import { ROBOT } from '@/lib/arena/world'
import { CodeError } from '@/lib/electronics/lang'

/** Runs code on a level headlessly until it is done, fails, or the limit passes. */
function play(id: LevelId, code: string, seed = 1, maxMs = Infinity) {
  const level = LEVELS[id]
  const world = level.world(seed)
  const sim = new RobotSim(code, world, seed)
  const check = createChecker(id, world)
  let s = sim.state()
  let v = check(s)
  while (!v.done && !v.failed && sim.status.kind === 'running' && s.t < maxMs) {
    s = sim.step(20, 0)
    v = check(s)
  }
  return { s, v, sim, stars: v.done ? starsFor(id, s) : 0 }
}

describe('arena levels', () => {
  for (const id of LEVEL_IDS.filter((i) => i !== 'free')) {
    it(`the solution passes "${id}"`, () => {
      const seeds = id === 'wall' ? [1, 2, 3, 4, 5] : [1, 2]
      for (const seed of seeds) {
        const { v, sim, s, stars } = play(id, LEVELS[id].solution, seed)
        expect(sim.status.kind, `${id} seed ${seed}`).toBe('running')
        expect(v.failed, `${id} seed ${seed} at ${Math.round(s.t)}ms pose ${JSON.stringify(s.pose)}`).toBe(null)
        expect(v.done).toBe(true)
        expect(v.goals.every(Boolean)).toBe(true)
        expect(stars, `${id} seed ${seed}: ${(s.t / 1000).toFixed(1)}s, bumps ${s.bumps}`).toBe(3)
      }
    })

    it(`the starter of "${id}" compiles and does not pass by itself`, () => {
      const { v, sim } = play(id, LEVELS[id].starter, 1, 6000)
      expect(sim.status.kind).toBe('running')
      expect(v.done).toBe(false)
    }, 30_000)
  }

  it('the free level runs its starter without errors', () => {
    const sim = new RobotSim(LEVELS.free.starter, LEVELS.free.world(1), 1)
    for (let i = 0; i < 500; i++) sim.step(20, 0)
    expect(sim.status.kind).toBe('running')
    expect(sim.board.serialOut.length).toBeGreaterThan(0)
  })

  it('the wall moves with the seed', () => {
    const xs = new Set([1, 2, 3, 4, 5, 6].map((s) => LEVELS.wall.world(s).walls[0].x))
    expect(xs.size).toBeGreaterThan(2)
  })
})

describe('arena robot', () => {
  const world = LEVELS.free.world(1)
  const open = { ...world, walls: [], cubes: [], lines: [], start: { x: 150, y: 110, a: 0 } }
  const code = (body: string) =>
    `void setup() { pinMode(5, OUTPUT); pinMode(6, OUTPUT); pinMode(9, OUTPUT); pinMode(10, OUTPUT); ${body} } void loop() { delay(100); }`

  it('drives straight at full speed', () => {
    const sim = new RobotSim(code('analogWrite(5, 255); analogWrite(9, 255); delay(1000); analogWrite(5, 0); analogWrite(9, 0);'), open, 1)
    for (let i = 0; i < 100; i++) sim.step(20, 0)
    const s = sim.state()
    expect(s.pose.x - 150).toBeGreaterThan(ROBOT.vmax * 0.8)
    expect(s.pose.x - 150).toBeLessThan(ROBOT.vmax * 1.1)
    expect(Math.abs(s.pose.y - 110)).toBeLessThan(0.5)
  })

  it('backs up when IB is high', () => {
    const sim = new RobotSim(code('digitalWrite(6, HIGH); digitalWrite(10, HIGH);'), open, 1)
    for (let i = 0; i < 50; i++) sim.step(20, 0)
    expect(sim.state().pose.x).toBeLessThan(140)
  })

  it('turns right (clockwise on the mat) with the left wheel forward', () => {
    const sim = new RobotSim(code('analogWrite(5, 200); analogWrite(10, 200);'), open, 1)
    for (let i = 0; i < 10; i++) sim.step(20, 0)
    const s = sim.state()
    expect(s.pose.a).toBeGreaterThan(0.2)
    expect(Math.hypot(s.pose.x - 150, s.pose.y - 110)).toBeLessThan(2)
  })

  it('weak PWM does not move the robot (deadband)', () => {
    const sim = new RobotSim(code('analogWrite(5, 20); analogWrite(9, 20);'), open, 1)
    for (let i = 0; i < 50; i++) sim.step(20, 0)
    expect(sim.state().pose.x).toBeCloseTo(150, 3)
  })

  it('the ultrasonic sensor measures the distance to a wall', () => {
    const w = { ...open, walls: [{ x: 210, y: 0, w: 10, h: 220 }] }
    const src = `long d = 0;
void setup() { Serial.begin(9600); pinMode(7, OUTPUT); pinMode(8, INPUT); }
void loop() {
  digitalWrite(7, LOW); delayMicroseconds(2); digitalWrite(7, HIGH); delayMicroseconds(10); digitalWrite(7, LOW);
  d = pulseIn(8, HIGH, 25000) / 58;
  Serial.println(d);
  delay(100);
}`
    const sim = new RobotSim(src, w, 1)
    for (let i = 0; i < 30; i++) sim.step(20, 0)
    const lines = sim.board.serialOut.trim().split(/\s+/).map(Number)
    const expected = 210 - (150 + ROBOT.sonarX)
    for (const d of lines) expect(Math.abs(d - expected)).toBeLessThanOrEqual(2)
  })

  it('line sensors read HIGH over black and LOW over white', () => {
    const w = {
      ...open,
      lines: [
        [
          { x: 150 + ROBOT.lineX, y: 100 },
          { x: 150 + ROBOT.lineX, y: 106 },
        ],
      ],
    }
    const src = `void setup() { Serial.begin(9600); pinMode(2, INPUT); pinMode(4, INPUT); Serial.print(digitalRead(2)); Serial.print(digitalRead(4)); Serial.print(' '); Serial.println(analogRead(A0) > 500); }
void loop() { delay(100); }`
    const sim = new RobotSim(src, w, 1)
    sim.step(100, 0)
    // The line passes under the left sensor (y = 110 − 2.6) and ends before the right one.
    expect(sim.board.serialOut.trim()).toBe('10 1')
  })

  it('stops at a wall and counts the bump once', () => {
    const w = { ...open, walls: [{ x: 200, y: 0, w: 10, h: 220 }] }
    const sim = new RobotSim(code('analogWrite(5, 255); analogWrite(9, 255);'), w, 1)
    for (let i = 0; i < 200; i++) sim.step(20, 0)
    const s = sim.state()
    expect(s.pose.x).toBeLessThanOrEqual(200 - ROBOT.radius + 0.01)
    expect(s.touching).toBe(true)
    expect(s.bumps).toBe(1)
  })

  it('pushes a cube', () => {
    const w = { ...open, cubes: [{ x: 190, y: 110, s: 7 }] }
    const sim = new RobotSim(code('analogWrite(5, 255); analogWrite(9, 255);'), w, 1)
    for (let i = 0; i < 100; i++) sim.step(20, 0)
    expect(sim.state().cubes[0].x).toBeGreaterThan(200)
  })

  it('a syntax error is a CodeError with a line, a runtime error stops the code', () => {
    expect(() => new RobotSim('void setup() {\n  int x = ;\n}\nvoid loop() {}', open, 1)).toThrow(CodeError)
    try {
      new RobotSim('void setup() {\n  int x = ;\n}\nvoid loop() {}', open, 1)
    } catch (e) {
      expect((e as CodeError).line).toBe(2)
    }
    const sim = new RobotSim('int a[2];\nvoid setup() { a[5] = 1; }\nvoid loop() {}', open, 1)
    sim.step(20, 0)
    expect(sim.status.kind).toBe('error')
  })
})
