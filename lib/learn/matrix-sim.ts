// Centimetres, seconds and radians. Positive heading turns left. These
// calibration values describe the classroom model, not measured MA321 limits.
export type Drive = { left: number; right: number; ms: number }
export type Rig = { diameter: number; track: number; payload: number; grip: number }
export const standard: Rig = { diameter: 6, track: 14, payload: 0, grip: 0.9 }
export const clampPower = (p: number) => Math.max(-100, Math.min(100, p))
export function sketch(commands: Drive[]) {
  const body = commands
    .map(
      ({ left, right, ms }) =>
        '  MiniR4.M1.setPower(' + left + ');\n  MiniR4.M2.setPower(' + right + ');\n  delay(' + ms + ');',
    )
    .join('\n')
  return (
    '#include <MatrixMiniR4.h>\nvoid setup() {\n  MiniR4.begin();\n' +
    body +
    '\n  MiniR4.M1.setPower(0);\n  MiniR4.M2.setPower(0);\n}\nvoid loop() {}'
  )
}

// Only the documented straight-line teaching subset is executable here.
export function parseSketch(source: string): Drive[] | null {
  const clean = source.replace(/\/\/[^\n]*/g, '')
  if (/\d\s+\d/.test(clean)) return null
  const program = clean.replace(/\s/g, '')
  const main = /^#include<MatrixMiniR4\.h>voidsetup\(\)\{MiniR4\.begin\(\);(.+)\}voidloop\(\)\{\}$/.exec(program)
  if (!main) return null
  const blocks: Drive[] = []
  let rest = main[1],
    left = 0,
    right = 0
  while (rest) {
    const m = /^(MiniR4\.M[12]\.setPower|delay)\((-?\d+)\);/.exec(rest)
    if (!m) return null
    rest = rest.slice(m[0].length)
    const n = Number(m[2])
    if (m[1] === 'delay') {
      if (n < 10 || n > 5000 || blocks.length >= 12) return null
      blocks.push({ left, right, ms: n })
    } else if (Math.abs(n) > 100) return null
    else if (m[1].includes('M1.')) left = n
    else right = n
  }
  return blocks.length && !left && !right ? blocks : null
}

export type Control = { kp: number; ki: number; kd: number; speed: number; bend: number }
export function lineY(x: number, bend: number) {
  return bend * Math.sin(x / 17)
}
export function trial(commands: Drive[], rig: Rig, control?: Control) {
  const dt = 0.01
  let x = 0,
    y = 0,
    heading = 0,
    l = 0,
    r = 0,
    time = 0
  let encL = 0,
    encR = 0,
    last = 0,
    sum = 0,
    lost = 0,
    error = 0
  const trace = [{ x, y, heading, time, encL, encR, error, speed: 0, mask: 0 }]
  function tick(left: number, right: number, braking: boolean) {
    let mask = 0
    if (control && !braking) {
      let count = 0,
        total = 0
      for (let i = 0; i < 10; i++) {
        const z = (i - 4.5) * 1.2
        const sx = x + 6 * Math.cos(heading) + z * Math.sin(heading)
        const sy = y + 6 * Math.sin(heading) - z * Math.cos(heading)
        if (Math.abs(sy - lineY(sx, control.bend)) <= 1.5) {
          mask |= 1 << i
          count++
          total += i - 4.5
        }
      }
      lost = count ? 0 : lost + 1
      error = count ? total / count : last
      sum = Math.max(-5, Math.min(5, sum + error * dt))
      const u = control.kp * error + control.ki * sum + (control.kd * (error - last)) / dt
      last = error
      left = lost > 25 ? 0 : clampPower(control.speed + u)
      right = lost > 25 ? 0 : clampPower(control.speed - u)
    }
    const rate = (rig.diameter * Math.PI * 2) / 100
    const limit = dt * Math.min(rig.grip * 250, 160 / (1 + rig.payload / 400))
    const approach = (v: number, target: number) => v + Math.max(-limit, Math.min(limit, target - v))
    l = approach(l, left * rate)
    r = approach(r, right * rate)
    const slip = 1 - (1 - rig.grip) * 0.08
    const speed = ((l + r) * slip) / 2
    const turn = (((r - l) * slip) / rig.track) * dt
    x += speed * Math.cos(heading + turn / 2) * dt
    y += speed * Math.sin(heading + turn / 2) * dt
    heading += turn
    encL += ((l * dt) / (Math.PI * rig.diameter)) * 720
    encR += ((r * dt) / (Math.PI * rig.diameter)) * 720
    time += dt
    trace.push({ x, y, heading, time, encL, encR, error, speed, mask })
  }
  for (const c of commands) for (let i = 0; i < Math.round(c.ms / 10); i++) tick(c.left, c.right, false)
  const cutoff = trace[trace.length - 1]
  for (let i = 0; i < 300 && (l !== 0 || r !== 0); i++) tick(0, 0, true)
  return { trace, cutoff, end: trace[trace.length - 1], lost: lost > 25 }
}
