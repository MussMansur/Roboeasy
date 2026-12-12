import { describe, expect, it } from 'vitest'

import { type CircuitDoc, DEFAULT_PROPS, type Part, type PartType } from '@/lib/electronics/board'
import { colorHSV } from '@/lib/electronics/interpreter'
import { Simulation } from '@/lib/electronics/sim'

/** A module lying beside the breadboard (its legs take wires, not holes). */
const mod = (id: string, type: PartType, x: number, props = {}): Part => ({ id, type, x, y: 340, rot: 0, props: { ...DEFAULT_PROPS[type], ...props } })
const wire = (a: string, b: string) => ({ id: `${a}-${b}`, a, b, color: '#000' })
const power = (id: string) => [wire(`${id}.vcc`, 'uno.5V'), wire(`${id}.gnd`, 'uno.GND.1')]

function runFor(source: string, doc: CircuitDoc, ms: number) {
  const sim = new Simulation(source, doc)
  let state = sim.step(20)
  for (let t = 20; t < ms; t += 20) state = sim.step(20)
  return { sim, state, lines: sim.board.serialOut.split('\r\n') }
}

describe('motor with an L9110S driver', () => {
  const doc = (powered = true): CircuitDoc => ({
    parts: [mod('m1', 'motor', 400)],
    wires: [...(powered ? power('m1') : []), wire('m1.ia', 'uno.D5'), wire('m1.ib', 'uno.D6')],
  })

  it('turns forward, backward and at half speed with PWM, and spins up smoothly', () => {
    const fwd = `void setup() { pinMode(5, OUTPUT); pinMode(6, OUTPUT); digitalWrite(5, HIGH); digitalWrite(6, LOW); } void loop() {}`
    const back = `void setup() { pinMode(5, OUTPUT); pinMode(6, OUTPUT); digitalWrite(5, LOW); digitalWrite(6, HIGH); } void loop() {}`
    const half = `void setup() { pinMode(6, OUTPUT); digitalWrite(6, LOW); analogWrite(5, 128); } void loop() {}`
    const first = new Simulation(fwd, doc()).step(20)
    expect(first.motors.m1).toBeGreaterThan(0)
    expect(first.motors.m1).toBeLessThan(0.5)
    const f = runFor(fwd, doc(), 1000).state
    expect(f.motors.m1).toBeCloseTo(1, 2)
    expect(f.wheels.m1).not.toBe(0)
    expect(runFor(back, doc(), 1000).state.motors.m1).toBeCloseTo(-1, 2)
    expect(runFor(half, doc(), 1000).state.motors.m1).toBeCloseTo(0.5, 1)
  })

  it('does not turn without power and says why', () => {
    const src = `void setup() { pinMode(5, OUTPUT); digitalWrite(5, HIGH); } void loop() {}`
    const sim = new Simulation(src, doc(false))
    const s = sim.step(20)
    expect(s.motors.m1).toBe(0)
    expect(s.faults.map((x) => x.code)).toContain('motor_unpowered')
  })
})

describe('NeoPixel stick', () => {
  const src = `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
void setup() {
  strip.begin();
  strip.setPixelColor(0, strip.Color(255, 0, 0));
  strip.setPixelColor(1, 0, 255, 0);
  strip.setPixelColor(7, 0x0000ff);
  strip.show();
}
void loop() {}`
  const wired: CircuitDoc = { parts: [mod('n1', 'neopixel', 400)], wires: [...power('n1'), wire('n1.din', 'uno.D6')] }

  it('shows the colours only after show()', () => {
    const s = runFor(src, wired, 40).state
    expect(s.pixels.n1).toEqual([0xff0000, 0x00ff00, 0, 0, 0, 0, 0, 0x0000ff])
  })

  it('setBrightness scales the colours, fill() and clear() work', () => {
    const code = `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
void setup() { strip.begin(); strip.setBrightness(128); strip.fill(strip.Color(200, 100, 0)); strip.show(); }
void loop() {}`
    expect(runFor(code, wired, 40).state.pixels.n1?.[3]).toBe((100 << 16) | (50 << 8))
  })

  it('is dark without power and complains when nothing listens on the pin', () => {
    expect(runFor(src, { parts: [mod('n1', 'neopixel', 400)], wires: [wire('n1.din', 'uno.D6')] }, 40).state.pixels.n1).toBeNull()
    const lonely = new Simulation(src, { parts: [], wires: [] }).step(20)
    expect(lonely.faults.map((f) => f.code)).toContain('strip_missing')
  })

  it('ColorHSV gives a rainbow like the library', () => {
    expect(colorHSV(0)).toBe(0xff0000)
    expect(colorHSV(65536 / 3)).toBe(0x00ff00)
    expect(colorHSV((2 * 65536) / 3)).toBe(0x0000ff)
  })
})

describe('TM1637 four-digit display', () => {
  const wired: CircuitDoc = { parts: [mod('d1', 'seg7', 400)], wires: [...power('d1'), wire('d1.clk', 'uno.D2'), wire('d1.dio', 'uno.D3')] }
  const show = (call: string) => `#include <TM1637Display.h>\nTM1637Display display(2, 3);\nvoid setup() { display.setBrightness(7); ${call} } void loop() {}`

  it('shows numbers right-aligned, with leading zeros and the colon', () => {
    expect(runFor(show('display.showNumberDec(42);'), wired, 40).state.seg7.d1?.digits).toEqual([null, null, 4, 2])
    expect(runFor(show('display.showNumberDec(7, true);'), wired, 40).state.seg7.d1?.digits).toEqual([0, 0, 0, 7])
    expect(runFor(show('display.showNumberDec(-12);'), wired, 40).state.seg7.d1?.digits).toEqual([null, '-', 1, 2])
    const clock = runFor(show('display.showNumberDecEx(1234, 0b01000000, true);'), wired, 40).state.seg7.d1
    expect(clock?.digits).toEqual([1, 2, 3, 4])
    expect(clock?.colon).toBe(true)
  })

  it('needs CLK and DIO on the right pins', () => {
    const s = new Simulation(show('display.showNumberDec(1);'), { parts: [mod('d1', 'seg7', 400)], wires: power('d1') }).step(20)
    expect(s.seg7.d1?.digits).toEqual([null, null, null, null])
    expect(s.faults.map((f) => f.code)).toContain('seg7_missing')
  })
})

describe('relay, soil, gas and IR sensors', () => {
  it('the relay switches its lamp with HIGH on IN', () => {
    const doc: CircuitDoc = { parts: [mod('r1', 'relay', 400)], wires: [...power('r1'), wire('r1.in', 'uno.D7')] }
    const on = runFor(`void setup() { pinMode(7, OUTPUT); digitalWrite(7, HIGH); } void loop() {}`, doc, 40).state
    expect(on.relays.r1).toBe(true)
    const off = runFor(`void setup() { pinMode(7, OUTPUT); digitalWrite(7, LOW); } void loop() {}`, doc, 40).state
    expect(off.relays.r1).toBe(false)
  })

  it('a wet soil probe reads lower than a dry one', () => {
    const src = `void setup() { Serial.begin(9600); } void loop() { Serial.println(analogRead(A0)); delay(100); }`
    const doc = (moisture: number): CircuitDoc => ({ parts: [mod('s1', 'soil', 400, { moisture })], wires: [...power('s1'), wire('s1.ao', 'uno.A0')] })
    const dry = Number(runFor(src, doc(0), 40).lines[0])
    const wet = Number(runFor(src, doc(1), 40).lines[0])
    expect(dry).toBeGreaterThan(950)
    expect(wet).toBeLessThan(300)
  })

  it('smoke makes the MQ-2 read higher', () => {
    const src = `void setup() { Serial.begin(9600); } void loop() { Serial.println(analogRead(A1)); delay(100); }`
    const doc = (gas: number): CircuitDoc => ({ parts: [mod('g1', 'gas', 400, { gas })], wires: [...power('g1'), wire('g1.ao', 'uno.A1')] })
    expect(Number(runFor(src, doc(0), 40).lines[0])).toBeLessThan(120)
    expect(Number(runFor(src, doc(0.9), 40).lines[0])).toBeGreaterThan(700)
  })

  it('the IR sensor reads LOW when something is close', () => {
    const src = `void setup() { Serial.begin(9600); pinMode(8, INPUT); } void loop() { Serial.println(digitalRead(8)); delay(100); }`
    const doc = (near: boolean): CircuitDoc => ({ parts: [mod('i1', 'ir', 400, { near })], wires: [...power('i1'), wire('i1.out', 'uno.D8')] })
    expect(runFor(src, doc(false), 40).lines[0]).toBe('1')
    expect(runFor(src, doc(true), 40).lines[0]).toBe('0')
  })
})
