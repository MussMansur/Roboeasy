import { describe, expect, it } from 'vitest'

import { PyRuntime, MAX_LOG } from '../lib/labs/python/runtime'
import { type MotorDevice, type SpikeBus, spikeModules } from '../lib/labs/python/spike-api'

/** A motor that reaches its speed at once: enough to test the language and the API plumbing. */
function idealMotor(): MotorDevice & { pos: number; vel: number; tick(dt: number): void } {
  let target: number | null = null
  let speed = 0
  let until = Infinity
  const m = {
    kind: 'motor' as const,
    pos: 0,
    vel: 0,
    tick(dt: number) {
      if (target !== null) {
        const step = Math.sign(target - m.pos) * Math.min(Math.abs(target - m.pos), speed * dt)
        m.pos += step
        if (Math.abs(target - m.pos) < 1e-6) target = null
      } else m.pos += m.vel * dt
    },
    run(v: number) {
      target = null
      m.vel = v
    },
    stop() {
      target = null
      m.vel = 0
    },
    moveTo(t: number, v: number) {
      target = t
      speed = v
      return () => target === null
    },
    runForTime(ms: number, v: number) {
      m.vel = v
      until = now + ms
      return () => now >= until
    },
    relative: () => m.pos,
    absolute: () => ((((m.pos + 180) % 360) + 360) % 360) - 180,
    resetRelative: (v: number) => void (m.pos = v),
    velocity: () => m.vel,
  }
  return m
}

let now = 0
function run(src: string, seconds = 5) {
  now = 0
  const a = idealMotor()
  const shown: string[] = []
  const bus: SpikeBus = {
    now: () => now,
    device: (p) => (p === 'A' ? a : null),
    display: (t) => void shown.push(t),
    beep: () => {},
    light: () => {},
  }
  const rt = new PyRuntime(src, { modules: spikeModules(bus) })
  for (let t = 0; t <= seconds * 1000 && !rt.finished; t += 10) {
    now = t
    rt.tick(t)
    a.tick(0.01)
  }
  return { rt, a, shown, log: rt.log.map((l) => l.text) }
}

describe('teaching Python', () => {
  it('runs arithmetic, loops, functions, lists, dicts and f-strings', () => {
    const { log, rt } = run(`
def area(w, h=2):
    return w * h
xs = []
for i in range(4):
    xs.append(area(i))
d = {'a': 1}
d['b'] = 7 // 2
total = 0
while total < 10:
    total += 3
print(xs, d['b'], total, 7 / 2, -7 % 3, round(2.5), f"v={3.14159:.2f}")
a, b = 1, 2
a, b = b, a
print(a, b, max(xs), len(xs), 'yes' if a > b else 'no')
`)
    expect(rt.error).toBeNull()
    expect(log).toEqual(['[0, 2, 4, 6] 3 12 3.5 2 2 v=3.14', '2 1 6 4 yes'])
  })

  it('reports errors with a code and a line', () => {
    expect(run('x = 1\nprint(y)').rt.error).toMatchObject({ code: 'name', line: 2 })
    expect(run('x = 1 / 0').rt.error).toMatchObject({ code: 'zero', line: 1 })
    expect(run('if True\n  pass').rt.error?.code).toBe('syntax_expected')
    expect(run('class A:\n  pass').rt.error?.code).toBe('syntax_unsupported')
    expect(run('import os').rt.error).toMatchObject({ code: 'import', line: 1 })
    expect(run('import motor\nfrom hub import port\nmotor.run(port.B, 100)').rt.error).toMatchObject({ code: 'no_device', line: 3 })
    expect(run('def f(n):\n  return f(n+1)\nf(0)').rt.error?.code).toBe('depth')
    expect(run('xs=[1]\nprint(xs[3])').rt.error?.code).toBe('index')
  })

  it('an endless loop does not hang: time passes and the run stops at its limit', () => {
    const { rt } = run('n = 0\nwhile True:\n    n += 1', 2)
    expect(rt.error).toBeNull()
    expect(rt.finished).toBe(false)
    expect(rt.globals.get('n')).toBeGreaterThan(1000)
  })

  it('limits the log', () => {
    const { rt } = run('for i in range(1000):\n    print(i)')
    expect(rt.log.length).toBe(MAX_LOG)
    expect(rt.logOverflow).toBe(true)
  })

  it('awaits motor moves and runs two tasks with runloop', () => {
    const { a, log, rt, shown } = run(`
from hub import port, light_matrix
import motor, runloop
async def turn():
    await motor.run_for_degrees(port.A, 360, 720)
    print('turned', motor.relative_position(port.A))
async def screen():
    for i in range(3):
        light_matrix.write(str(i))
        await runloop.sleep_ms(100)
runloop.run(turn(), screen())
print('end')
`)
    expect(rt.error).toBeNull()
    expect(a.pos).toBeCloseTo(360, 3)
    expect(log).toEqual(['turned 360', 'end'])
    expect(shown).toEqual(['0', '1', '2'])
  })

  it('a blocking busy loop starves the other task (as on the hub)', () => {
    const { rt, shown } = run(`
from hub import light_matrix
import runloop
async def busy():
    n = 0
    while n < 200000:
        n += 1
async def screen():
    light_matrix.write('A')
    await runloop.sleep_ms(10)
    light_matrix.write('B')
runloop.run(busy(), screen())
`)
    expect(rt.error).toBeNull()
    // "B" waits until the busy task finishes its loop (hundreds of ticks later).
    expect(shown).toEqual(['A', 'B'])
    expect(rt.log.length).toBe(0)
  })

  it('refuses await outside async def and coroutines that are never awaited', () => {
    expect(run('import runloop\nawait runloop.sleep_ms(5)').rt.error?.code).toBe('await_outside')
    expect(run('async def f():\n  pass\nf()').rt.error?.code).toBe('coro_not_awaited')
  })

  it('absolute position wraps, relative keeps counting; shortest path to an absolute target', () => {
    const { a, log } = run(`
from hub import port
import motor, runloop
async def main():
    await motor.run_for_degrees(port.A, 500, 1000)
    print(motor.relative_position(port.A), motor.absolute_position(port.A))
    await motor.run_to_absolute_position(port.A, 170, 500)
    print(motor.relative_position(port.A))
runloop.run(main())
`)
    expect(log[0]).toBe('500 140')
    expect(log[1]).toBe('530')
    expect(a.pos).toBeCloseTo(530, 3)
  })
})
