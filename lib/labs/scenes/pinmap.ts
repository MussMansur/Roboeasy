/**
 * E01 "Board profiles and peripherals": a measuring device is moved from an
 * Arduino Uno to an ESP32 board profile. The learner assigns GPIOs, the
 * Arduino Core version, ADC attenuation, the conversion method and LEDC
 * settings; the scene checks the assignment against the profile the way a
 * datasheet would and then "runs" the device: boot, LED, button, sensor
 * reading over a voltage sweep, servo PWM.
 *
 * Profiles (teaching summaries of the datasheets):
 *  - devkit: ESP32-DevKitC (WROOM-32). GPIO 0–39 except 20, 24, 28–31;
 *    34–39 input only; 6–11 SPI flash; strapping 0, 2, 5, 12, 15 (12 HIGH at
 *    boot breaks the flash voltage, 0 LOW enters download mode); UART0 1/3;
 *    ADC1 32–39, ADC2 0, 2, 4, 12–15, 25–27 (ADC2 unusable while Wi-Fi runs).
 *  - s3: ESP32-S3-DevKitC-1 (N8R8). GPIO 0–21, 35–48; 26–37 flash/PSRAM;
 *    strapping 0, 3, 45, 46; USB 19/20; UART0 43/44; ADC1 1–10, ADC2 11–20.
 * Both: 3.3 V logic (a pin tolerates up to 3.6 V), 12-bit ADC; attenuation
 * 0 / 2.5 / 6 / 11 dB gives full scales of about 0.95 / 1.25 / 1.75 / 3.1 V;
 * the raw ADC is non-linear (the formula raw · 3.3 / 4095 errs by up to
 * ~0.15 V, analogReadMilliVolts() uses the factory calibration, ±0.02 V);
 * LEDC: frequency × 2^bits must not exceed 80 MHz.
 */

import { type Config, type Params, Recorder, type SceneContext, type SceneDef, type SceneRunner, num, round, text } from '../core'
import { type SkItem, sk } from '../sketch'

type Board = 'devkit' | 's3' | 'uno'

interface Profile {
  exists: (g: number) => boolean
  inputOnly: (g: number) => boolean
  flash: (g: number) => boolean
  strap: number[]
  uart: number[]
  usb: number[]
  adc1: (g: number) => boolean
  adc2: (g: number) => boolean
  led: number
}

const range = (a: number, b: number) => (g: number) => g >= a && g <= b
export const PROFILES: Record<Exclude<Board, 'uno'>, Profile> = {
  devkit: {
    exists: (g) => g >= 0 && g <= 39 && ![20, 24, 28, 29, 30, 31].includes(g),
    inputOnly: range(34, 39),
    flash: range(6, 11),
    strap: [0, 2, 5, 12, 15],
    uart: [1, 3],
    usb: [],
    adc1: range(32, 39),
    adc2: (g) => [0, 2, 4, 12, 13, 14, 15, 25, 26, 27].includes(g),
    led: 2,
  },
  s3: {
    exists: (g) => (g >= 0 && g <= 21) || (g >= 26 && g <= 48),
    inputOnly: () => false,
    flash: range(26, 37),
    strap: [0, 3, 45, 46],
    uart: [43, 44],
    usb: [19, 20],
    adc1: range(1, 10),
    adc2: range(11, 20),
    led: 48,
  },
}

export const ATTEN: Record<string, number> = { '0': 0.95, '2.5': 1.25, '6': 1.75, '11': 3.1 }

export interface PinmapParams {
  /** Board profile when the config does not choose one (variants). */
  board?: Board
  /** Wi-Fi is used by the device (ADC2 is then blocked). */
  wifi?: boolean
  /** API of the sketch: 'v2' (ledcSetup/ledcAttachPin) or 'v3' (ledcAttach). */
  api?: 'v2' | 'v3'
  /** Sensor output range, V. */
  sensorMax?: number
  /** The sensor is powered from 5 V (its output may reach 5 V). */
  sensor5v?: boolean
  /** What the device needs: led, btn, sensor, servo. */
  need?: string[]
  /** Servo PWM 50 Hz is needed; LED dimming at 5 kHz. */
  servoHz?: number
  /** Fixed defaults for the config. */
  defaults?: Record<string, string | number | boolean>
  duration?: number
}

/** Non-linearity of the raw ESP32 ADC (teaching curve): the raw formula reads low in the middle and saturates early. */
const rawCurve = (v: number, full: number) => {
  const x = Math.min(1, v / full)
  return Math.round(4095 * Math.min(1, x - 0.045 * Math.sin(Math.PI * x)))
}

class PinmapRunner implements SceneRunner {
  t = 0
  done = false
  private readonly rec = new Recorder()
  private readonly p: PinmapParams
  private readonly c: Record<string, string | number | boolean>
  private readonly duration: number
  private readonly issues: string[] = []
  private readonly m: Record<string, number | string | boolean> = {}
  private readonly sweep: { v: number; read: number }[] = []
  private readonly board: Board

  constructor(params: Params, cfg: Config) {
    this.p = params as PinmapParams
    this.c = { ...(this.p.defaults ?? {}), ...cfg } as Record<string, string | number | boolean>
    this.duration = this.p.duration ?? 3
    this.board = text(this.c.board, this.p.board ?? 'devkit') as Board
    this.rec.add('vin', 'V', 0.01)
    this.rec.add('read', 'V', 0.01)
    this.evaluate()
  }

  private pin(key: string): number | null {
    const v = this.c[`${key}_${this.board}`] ?? this.c[key]
    if (v === undefined || v === '' || v === 'none') return null
    return Math.round(Number(v))
  }

  private evaluate() {
    const p = this.p
    const board = this.board
    const need = p.need ?? ['led', 'btn', 'sensor', 'servo']
    const issue = (code: string) => {
      if (!this.issues.includes(code)) this.issues.push(code)
    }
    const prof = board === 'uno' ? null : PROFILES[board]
    if (!prof) issue('not-esp32')
    const pins: Record<string, number | null> = { led: this.pin('led'), btn: this.pin('btn'), sensor: this.pin('sensor'), servo: this.pin('servo') }
    let booted = !!prof
    let ledWorks = false
    let btnWorks = false
    let sensorOk = false
    let servoOk = false
    if (prof) {
      for (const k of need) {
        const g = pins[k]
        if (g === null) {
          issue(`${k}-missing`)
          continue
        }
        if (!prof.exists(g)) issue(`${k}-no-pin`)
        else if (prof.flash(g)) {
          issue(`${k}-flash`)
          booted = false
        } else if (prof.uart.includes(g)) issue(`${k}-uart`)
        else if (prof.usb.includes(g)) issue(`${k}-usb`)
      }
      const used = need.map((k) => pins[k]).filter((g): g is number => g !== null)
      if (new Set(used).size !== used.length) issue('pin-twice')
      const ok = (g: number | null) => g !== null && prof.exists(g) && !prof.flash(g) && !prof.uart.includes(g) && !prof.usb.includes(g) && used.filter((x) => x === g).length === 1
      // outputs
      for (const k of ['led', 'servo']) {
        const g = pins[k]
        if (need.includes(k) && g !== null && prof.inputOnly(g)) issue(`${k}-input-only`)
      }
      ledWorks = need.includes('led') && ok(pins.led) && !prof.inputOnly(pins.led as number)
      // button with pull-up holds the pin HIGH at boot; LOW when pressed
      const b = pins.btn
      if (need.includes('btn') && b !== null) {
        if (board === 'devkit' && b === 12) {
          issue('btn-strap-boot')
          booted = false
        } else if (prof.strap.includes(b)) issue('btn-strap')
        if (board === 'devkit' && b >= 34 && b <= 39 && text(this.c.btnPull, 'internal') === 'internal') issue('btn-no-pullup')
      }
      btnWorks = need.includes('btn') && ok(b) && !this.issues.some((x) => x.startsWith('btn-'))
      // sensor
      const s = pins.sensor
      if (need.includes('sensor') && s !== null) {
        if (!prof.adc1(s) && !prof.adc2(s)) issue('sensor-no-adc')
        else if (prof.adc2(s) && p.wifi) issue('sensor-adc2-wifi')
      }
      const vmax = (p.sensorMax ?? 2.5) / (this.c.divider ? 2 : 1)
      if (need.includes('sensor') && vmax > 3.6) issue('sensor-5v')
      const atten = text(this.c.atten, '11')
      const full = ATTEN[atten] ?? 3.1
      const sensorPinOk = s !== null && ok(s) && (prof.adc1(s) || (prof.adc2(s) && !p.wifi))
      // sweep the sensor 0…max and read it back
      const k = this.c.divider ? 2 : 1
      const method = text(this.c.method, 'raw')
      const max = num(this.c.adcMax, 4095)
      const vref = num(this.c.vref, 3.3)
      let maxErr = 0
      let sat = false
      for (let i = 0; i <= 20; i++) {
        const vIn = (p.sensorMax ?? 2.5) * (i / 20)
        const vPin = vIn / k
        const raw = rawCurve(vPin, full)
        if (vPin > full) sat = true
        let read: number
        if (!sensorPinOk) read = 0
        else if (method === 'mv') read = Math.min(vPin, full) + 0.01 * Math.sin(i)
        else read = (raw * vref) / max
        read *= k
        this.sweep.push({ v: vIn, read })
        maxErr = Math.max(maxErr, Math.abs(read - vIn))
      }
      if (need.includes('sensor') && sat) issue('sensor-saturates')
      else if (need.includes('sensor') && sensorPinOk && maxErr > 0.05) issue('sensor-inaccurate')
      sensorOk = need.includes('sensor') && sensorPinOk && !this.issues.includes('sensor-5v') && maxErr <= 0.05
      this.m.maxErr = round(maxErr, 3)
      this.m.readMax = round(Math.max(...this.sweep.map((q) => q.read)), 2)
      this.m.vPinMax = round(vmax, 2)
      this.m.saturates = sat
      // servo / LEDC
      const freq = num(this.c.freq, p.servoHz ?? 50)
      const bits = num(this.c.bits, 16)
      const ledcOk = freq * Math.pow(2, bits) <= 80e6
      if (need.includes('servo') && !ledcOk) issue('ledc-too-fast')
      if (need.includes('servo') && p.servoHz && Math.abs(freq - p.servoHz) > 0.5) issue('servo-freq')
      servoOk = need.includes('servo') && ok(pins.servo) && !prof.inputOnly(pins.servo as number) && ledcOk && !this.issues.includes('servo-freq')
      this.m.ledcOk = ledcOk
      this.m.stepUs = round(1e6 / freq / Math.pow(2, bits), 3)
      this.m.ledcHz = round(freq * Math.pow(2, bits) / 1e6, 2)
    } else {
      this.m.maxErr = 99
      this.m.readMax = 0
      this.m.vPinMax = 0
      this.m.saturates = false
      this.m.ledcOk = false
      this.m.stepUs = 0
      this.m.ledcHz = 0
    }
    const core = text(this.c.core, '3')
    const api = p.api ?? 'v3'
    const compiles = (api === 'v3') === (core === '3')
    if (!compiles) issue('core-mismatch')
    const allOk = booted && compiles && need.every((k) => ({ led: ledWorks, btn: btnWorks, sensor: sensorOk, servo: servoOk })[k as 'led'])
    Object.assign(this.m, {
      board,
      compiles,
      booted: booted && compiles,
      ledWorks: ledWorks && booted && compiles,
      btnWorks: btnWorks && booted && compiles,
      sensorOk: sensorOk && booted && compiles,
      servoOk: servoOk && booted && compiles,
      allOk,
      issues: this.issues.length,
      issueList: this.issues.join(', ') || '—',
      flashUsed: this.issues.some((x) => x.endsWith('-flash')),
      inputOnlyOut: this.issues.some((x) => x.endsWith('-input-only')),
      adc2Wifi: this.issues.includes('sensor-adc2-wifi'),
      over36: this.issues.includes('sensor-5v'),
      strap: this.issues.some((x) => x.startsWith('btn-strap')),
    })
  }

  step(): void {
    const next = round(this.t + 0.01, 3)
    this.t = next
    const i = Math.min(this.sweep.length - 1, Math.floor((this.t / this.duration) * this.sweep.length))
    if (i >= 0 && this.sweep[i]) {
      this.rec.sample('vin', this.t, round(this.sweep[i].v, 3))
      this.rec.sample('read', this.t, round(this.sweep[i].read, 3))
    }
    if (this.t >= this.duration - 1e-9) this.done = true
  }

  frame() {
    const items: SkItem[] = []
    const board = this.board
    items.push(sk.rect(30, 40, 200, 200, { c: 'ink', fill: board === 'uno' ? 'c' : 'b', r: 10, sw: 2, o: 0.85 }), sk.text(130, 70, board === 's3' ? 'ESP32-S3-DevKitC-1' : board === 'uno' ? 'Arduino Uno R3' : 'ESP32-DevKitC', { anchor: 'middle', bold: true, size: 12 }))
    items.push(sk.text(130, 92, { t: '@core', post: ` ${text(this.c.core, '3')}.x` }, { anchor: 'middle', size: 11 }))
    const rows: [string, string][] = [['@led', 'led'], ['@btn', 'btn'], ['@sensor', 'sensor'], ['@servo', 'servo']]
    const need = this.p.need ?? ['led', 'btn', 'sensor', 'servo']
    rows.filter(([, k]) => need.includes(k)).forEach(([label, k], i) => {
      const y = 120 + i * 28
      const g = this.pin(k)
      const okKey = ({ led: 'ledWorks', btn: 'btnWorks', sensor: 'sensorOk', servo: 'servoOk' } as Record<string, string>)[k]
      const ok = !!this.m[okKey]
      items.push(sk.text(45, y, label, { size: 12 }), sk.text(150, y, g === null ? '—' : `GPIO ${g}`, { size: 12, mono: true }), sk.circle(215, y - 4, 6, { fill: this.t > 0.2 ? (ok ? 'ok' : 'bad') : 'muted' }))
    })
    // sweep graph (only when the device has a sensor), otherwise the problem list
    const listX = need.includes('sensor') ? 30 : 290
    const listY = need.includes('sensor') ? 268 : 70
    if (this.t > 0.2) {
      items.push(sk.text(listX, listY, this.issues.length ? '@issues' : '@noIssues', { size: 12, bold: true, c: this.issues.length ? 'bad' : 'ok' }))
      this.issues.slice(0, need.includes('sensor') ? 3 : 8).forEach((code, i) => {
        const part = code.split('-')[0]
        const kind = ['led', 'btn', 'sensor', 'servo'].includes(part) ? code.slice(part.length + 1) : code
        const g = this.pin(part)
        items.push(sk.text(listX + 8, listY + 18 + i * 17, { t: `@iss_${kind}`, post: ['led', 'btn', 'sensor', 'servo'].includes(part) && g !== null ? ` — GPIO ${g}` : '' }, { size: 11, c: 'bad' }))
      })
    }
    if (need.includes('sensor')) {
      const x0 = 290
      const y0 = 230
      const W = 320
      const H = 170
      const vmax = Math.max(1, (this.p.sensorMax ?? 2.5) * 1.1)
      const X = (v: number) => x0 + (v / vmax) * W
      const Y = (v: number) => y0 - (Math.max(0, Math.min(vmax, v)) / vmax) * H
      items.push(sk.line(x0, y0, x0 + W, y0, { c: 'muted' }), sk.line(x0, y0, x0, y0 - H, { c: 'muted' }), sk.line(X(0), Y(0), X(vmax), Y(vmax), { c: 'muted', dash: true }))
      const n = Math.max(0, Math.min(this.sweep.length, Math.floor((this.t / this.duration) * this.sweep.length)))
      const pts: number[] = []
      for (let i = 0; i < n; i++) pts.push(X(this.sweep[i].v), Y(this.sweep[i].read))
      if (pts.length > 2) items.push(sk.poly(pts, { c: 'accent', w: 2.5 }))
      items.push(sk.text(x0, y0 - H - 10, '@sweep', { size: 11, c: 'muted' }), sk.text(x0 + W, y0 + 16, '@vinAxis', { anchor: 'end', size: 10, c: 'muted' }))
    }
    return { t: this.t, line: 0, sk: { w: 640, h: need.includes('sensor') ? 330 : 275, items }, aria: '@scene', out: [{ k: '@issuesCount', v: { n: this.issues.length, d: 0 } }] }
  }

  finish() {
    const prof = this.board === 'uno' ? null : PROFILES[this.board]
    const k = this.c.divider ? 2 : 1
    const vmax = this.p.sensorMax ?? 2.5
    const truth = { led: prof ? prof.led : 13, full11: 3.1, maxLedcBits: 0, vPinMax: round(vmax / k, 2), sensorMax: this.p.sensorMax ?? 2.5 }
    const freq = num(this.c.freq, this.p.servoHz ?? 50)
    truth.maxLedcBits = Math.floor(Math.log2(80e6 / freq))
    return { channels: this.rec.list(), events: this.rec.events, metrics: this.m, truth, log: [], error: null }
  }
}

export const pinmapScene: SceneDef = { kind: 'pinmap', sketch: true, create: (ctx: SceneContext) => new PinmapRunner(ctx.params, ctx.config) }
