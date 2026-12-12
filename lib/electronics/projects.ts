/**
 * Ready projects for the lab's free build: a whole device (circuit and code)
 * that works when you press Run, to take apart, change and keep as your own.
 * Texts are in lib/i18n/electronics.ts under `projects`.
 *
 * Modules lie along the bottom of the bench and take power from the
 * breadboard's lower rails; small parts sit in the breadboard.
 */

import { BB_ROW_Y, type CircuitDoc, DEFAULT_PROPS, type Part, type PartType, type Wire, bbColX } from './board'

export const PROJECT_IDS = ['rainbow', 'parking', 'plant', 'fire', 'fan', 'counter', 'nightlight', 'joycar', 'stopwatch', 'security'] as const
export type ProjectId = (typeof PROJECT_IDS)[number]

export interface Project {
  id: ProjectId
  /** Lucide icon name for the card. */
  icon: string
  /** Parts on the bench, by type, for the card. */
  parts: PartType[]
  doc: CircuitDoc
  code: string
}

const at = (id: string, type: PartType, row: string, col: number, props = {}): Part => ({
  id,
  type,
  x: bbColX(col),
  y: BB_ROW_Y[row],
  rot: 0,
  props: { ...DEFAULT_PROPS[type], ...props },
})
const free = (id: string, type: PartType, x: number, y: number, props = {}): Part => ({ id, type, x, y, rot: 0, props: { ...DEFAULT_PROPS[type], ...props } })
const C = { red: '#d93025', black: '#202124', blue: '#1a73e8', yellow: '#f9ab00', green: '#188038', orange: '#e8710a', purple: '#9334e6', white: '#ffffff' }
const w = (a: string, b: string, color: string = C.blue): Wire => ({ id: `w-${a}-${b}`, a, b, color })

/** 5 V and GND on the breadboard's lower rails. */
const RAILS = [w('uno.5V', 'bb.bp1', C.red), w('uno.GND.2', 'bb.bn1', C.black)]
/** 5 V and GND on the upper rails too. */
const TOP_RAILS = [w('uno.IOREF', 'bb.tp1', C.red), w('uno.GND.3', 'bb.tn1', C.black)]
/** A module's VCC and GND on the lower rails, at breadboard column `col`. */
const powered = (id: string, col: number) => [w(`${id}.vcc`, `bb.bp${col}`, C.red), w(`${id}.gnd`, `bb.bn${col}`, C.black)]
/** A piezo in row j from `col`: its + on `pin`, its − on the ground rail. */
const buzzer = (id: string, col: number, pin: string) => ({
  part: at(id, 'buzzer', 'j', col),
  wires: [w(pin, `bb.f${col}`, C.orange), w(`bb.g${col + 3}`, `bb.bn${col + 3}`, C.black)],
})

/** The bottom row of the bench where modules lie. */
const ROW = 446

function make(id: ProjectId, icon: string, parts: Part[], wires: Wire[], code: string): Project {
  return { id, icon, parts: [...new Set(parts.map((p) => p.type))], doc: { board: 'uno', parts, wires }, code }
}

export const PROJECTS: Record<ProjectId, Project> = {
  rainbow: make(
    'rainbow',
    'Rainbow',
    [free('n1', 'neopixel', 380, ROW)],
    [...RAILS, ...powered('n1', 6), w('n1.din', 'uno.D6', C.green)],
    `#include <Adafruit_NeoPixel.h>

#define PIN 6
#define COUNT 8

Adafruit_NeoPixel strip(COUNT, PIN, NEO_GRB + NEO_KHZ800);
long hue = 0;

void setup() {
  strip.begin();
  strip.setBrightness(90);
}

void loop() {
  // Every LED gets its own colour of the rainbow, and the rainbow runs.
  for (int i = 0; i < COUNT; i++) {
    strip.setPixelColor(i, strip.ColorHSV(hue + i * 65536L / COUNT));
  }
  strip.show();
  hue += 768;
  delay(20);
}
`,
  ),

  parking: (() => {
    const bz = buzzer('b1', 24, 'uno.D8')
    return make(
      'parking',
      'Car',
      [free('u1', 'ultrasonic', 100, ROW, { distance: 25 }), free('d1', 'seg7', 300, ROW), bz.part],
      [
        ...RAILS,
        w('u1.vcc', 'bb.bp4', C.red),
        w('u1.gnd', 'bb.bn4', C.black),
        w('u1.trig', 'uno.D9', C.yellow),
        w('u1.echo', 'uno.D10', C.green),
        ...powered('d1', 10),
        w('d1.clk', 'uno.D2', C.purple),
        w('d1.dio', 'uno.D3', C.blue),
        ...bz.wires,
      ],
      `#include <TM1637Display.h>

const int TRIG = 9;
const int ECHO = 10;
const int BUZZER = 8;
TM1637Display display(2, 3);

long distanceCm() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  return pulseIn(ECHO, HIGH, 30000) / 58;
}

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  display.setBrightness(7);
}

void loop() {
  long cm = distanceCm();
  display.showNumberDec(cm);
  if (cm < 10) {
    tone(BUZZER, 1500);          // too close: a long beep
  } else if (cm < 50) {
    tone(BUZZER, 1200, 60);      // the closer, the faster it beeps
    delay(cm * 8);
  } else {
    noTone(BUZZER);
  }
  delay(60);
}
`,
    )
  })(),

  plant: make(
    'plant',
    'Sprout',
    [free('s1', 'soil', 380, ROW, { moisture: 0.2 }), free('r1', 'relay', 470, ROW), free('d1', 'lcd', 60, ROW)],
    [
      ...RAILS,
      ...powered('s1', 8),
      w('s1.ao', 'uno.A0', C.yellow),
      ...powered('r1', 16),
      w('r1.in', 'uno.D7', C.orange),
      w('d1.gnd', 'uno.GND.1', C.black),
      w('d1.vcc', 'bb.bp20', C.red),
      w('d1.sda', 'uno.A4', C.blue),
      w('d1.scl', 'uno.A5', C.green),
    ],
    `#include <Wire.h>
#include <LiquidCrystal_I2C.h>

const int SOIL = A0;
const int PUMP = 7;   // the relay switches the pump (its lamp shows it)
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  pinMode(PUMP, OUTPUT);
  lcd.init();
  lcd.backlight();
}

void loop() {
  // Dry soil reads about 1000, soil in water about 300.
  int percent = map(analogRead(SOIL), 1000, 300, 0, 100);
  percent = constrain(percent, 0, 100);

  lcd.setCursor(0, 0);
  lcd.print("Soil: ");
  lcd.print(percent);
  lcd.print("%   ");
  lcd.setCursor(0, 1);
  if (percent < 35) {
    digitalWrite(PUMP, HIGH);
    lcd.print("Watering...     ");
  } else {
    digitalWrite(PUMP, LOW);
    lcd.print("All good :)     ");
  }
  delay(300);
}
`,
  ),

  fire: (() => {
    const bz = buzzer('b1', 22, 'uno.D8')
    return make(
      'fire',
      'Flame',
      [free('g1', 'gas', 90, ROW, { gas: 0.05 }), free('n1', 'neopixel', 380, ROW), bz.part],
      [...RAILS, ...powered('g1', 4), w('g1.ao', 'uno.A1', C.yellow), ...powered('n1', 8), w('n1.din', 'uno.D6', C.green), ...bz.wires],
      `#include <Adafruit_NeoPixel.h>

const int GAS = A1;
const int BUZZER = 8;
const int LIMIT = 400;   // above this the air is not clean
Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
bool blink = false;

void setup() {
  Serial.begin(9600);
  strip.begin();
  strip.setBrightness(120);
}

void loop() {
  int level = analogRead(GAS);
  Serial.println(level);
  if (level > LIMIT) {
    blink = !blink;
    strip.fill(blink ? strip.Color(255, 0, 0) : strip.Color(40, 0, 0));
    tone(BUZZER, blink ? 1800 : 1400);
  } else {
    strip.fill(strip.Color(0, 60, 0));
    noTone(BUZZER);
  }
  strip.show();
  delay(150);
}
`,
    )
  })(),

  fan: make(
    'fan',
    'Fan',
    [free('t1', 'dht', 100, ROW, { temp: 31, humidity: 40 }), free('m1', 'motor', 220, ROW), free('d1', 'seg7', 470, ROW)],
    [
      ...RAILS,
      ...powered('t1', 3),
      w('t1.data', 'uno.D4', C.yellow),
      ...powered('m1', 8),
      w('m1.ia', 'uno.D5', C.orange),
      w('m1.ib', 'uno.D11', C.purple),
      ...powered('d1', 20),
      w('d1.clk', 'uno.D2', C.purple),
      w('d1.dio', 'uno.D3', C.blue),
    ],
    `#include <DHT.h>
#include <TM1637Display.h>

DHT dht(4, DHT11);
TM1637Display display(2, 3);
const int FAN_A = 5;    // PWM: the speed
const int FAN_B = 11;

void setup() {
  dht.begin();
  display.setBrightness(5);
  pinMode(FAN_A, OUTPUT);
  pinMode(FAN_B, OUTPUT);
  digitalWrite(FAN_B, LOW);
}

void loop() {
  int t = dht.readTemperature();
  display.showNumberDec(t);
  if (t >= 28) {
    // Hotter means faster: 28 °C is slow, 40 °C is full speed.
    int speed = map(constrain(t, 28, 40), 28, 40, 110, 255);
    analogWrite(FAN_A, speed);
  } else {
    analogWrite(FAN_A, 0);
  }
  delay(500);
}
`,
  ),

  counter: (() => {
    const bz = buzzer('b1', 22, 'uno.D8')
    return make(
      'counter',
      'Users',
      [free('i1', 'ir', 120, ROW), free('d1', 'seg7', 300, ROW), bz.part],
      [
        ...RAILS,
        ...powered('i1', 4),
        w('i1.out', 'uno.D7', C.yellow),
        ...powered('d1', 12),
        w('d1.clk', 'uno.D2', C.purple),
        w('d1.dio', 'uno.D3', C.blue),
        ...bz.wires,
      ],
      `#include <TM1637Display.h>

const int SENSOR = 7;   // LOW while someone passes
const int BUZZER = 8;
TM1637Display display(2, 3);
int count = 0;
int last = HIGH;

void setup() {
  pinMode(SENSOR, INPUT);
  display.setBrightness(7);
  display.showNumberDec(0);
}

void loop() {
  int now = digitalRead(SENSOR);
  // Count the moment the beam is blocked, not the whole time it stays blocked.
  if (last == HIGH && now == LOW) {
    count++;
    display.showNumberDec(count);
    tone(BUZZER, 2000, 80);
  }
  last = now;
  delay(10);
}
`,
    )
  })(),

  nightlight: make(
    'nightlight',
    'Moon',
    [at('l1', 'ldr', 'a', 3, { light: 0.2 }), at('r1', 'resistor', 'c', 5, { ohms: 10000 }), free('n1', 'neopixel', 380, ROW)],
    [
      ...TOP_RAILS,
      ...RAILS,
      w('bb.b3', 'bb.tp3', C.red),
      w('bb.d9', 'bb.tn9', C.black),
      w('uno.A0', 'bb.e5', C.yellow),
      ...powered('n1', 12),
      w('n1.din', 'uno.D6', C.green),
    ],
    `#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  strip.begin();
}

void loop() {
  // The photoresistor and the 10 kΩ resistor make a divider: more light, higher number.
  int light = analogRead(A0);
  int glow = map(light, 0, 1023, 255, 0);   // dark room → bright lamp
  glow = constrain(glow, 0, 255);
  strip.fill(strip.Color(glow, glow * 6 / 10, glow / 5));   // a warm colour
  strip.show();
  delay(50);
}
`,
  ),

  joycar: make(
    'joycar',
    'Gamepad2',
    [free('j1', 'joystick', 100, ROW, { jy: 0.15 }), free('m1', 'motor', 300, ROW)],
    [
      ...RAILS,
      ...powered('j1', 3),
      w('j1.vrx', 'uno.A0', C.green),
      w('j1.vry', 'uno.A1', C.yellow),
      w('j1.sw', 'uno.D7', C.white),
      ...powered('m1', 10),
      w('m1.ia', 'uno.D5', C.orange),
      w('m1.ib', 'uno.D6', C.purple),
    ],
    `const int A_PIN = 5;   // both on PWM pins: speed in both directions
const int B_PIN = 6;

void setup() {
  pinMode(A_PIN, OUTPUT);
  pinMode(B_PIN, OUTPUT);
}

void loop() {
  // The stick in the middle reads about 512: forward is less, back is more.
  int y = analogRead(A1);
  int speed = map(y, 0, 1023, 255, -255);
  if (abs(speed) < 30) speed = 0;   // a dead zone in the middle

  if (speed > 0) {
    analogWrite(A_PIN, speed);
    analogWrite(B_PIN, 0);
  } else {
    analogWrite(A_PIN, 0);
    analogWrite(B_PIN, -speed);
  }
  delay(20);
}
`,
  ),

  stopwatch: make(
    'stopwatch',
    'Timer',
    [at('k1', 'button', 'e', 12), free('d1', 'seg7', 380, ROW)],
    [
      w('uno.GND.3', 'bb.tn1', C.black),
      ...RAILS,
      w('uno.D4', 'bb.a12', C.yellow),
      w('bb.a14', 'bb.tn14', C.black),
      ...powered('d1', 10),
      w('d1.clk', 'uno.D2', C.purple),
      w('d1.dio', 'uno.D3', C.blue),
    ],
    `#include <TM1637Display.h>

const int BUTTON = 4;
TM1637Display display(2, 3);
bool running = false;
unsigned long started = 0;
unsigned long shown = 0;   // seconds on the display
int lastButton = HIGH;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  display.setBrightness(7);
  display.showNumberDecEx(0, 0b01000000, true);
}

void loop() {
  int b = digitalRead(BUTTON);
  if (lastButton == HIGH && b == LOW) {   // a press starts and stops
    running = !running;
    if (running) started = millis() - shown * 1000;
  }
  lastButton = b;
  if (running) shown = (millis() - started) / 1000;
  // MM:SS with the colon on.
  int value = (shown / 60) * 100 + shown % 60;
  display.showNumberDecEx(value, 0b01000000, true);
  delay(20);
}
`,
  ),

  security: (() => {
    const bz = buzzer('b1', 24, 'uno.D8')
    return make(
      'security',
      'ShieldAlert',
      [free('p1', 'pir', 110, ROW, { motion: false }), free('r1', 'relay', 300, ROW), bz.part],
      [...RAILS, ...powered('p1', 4), w('p1.out', 'uno.D2', C.yellow), ...powered('r1', 12), w('r1.in', 'uno.D7', C.orange), ...bz.wires],
      `const int PIR = 2;
const int LAMP = 7;     // the relay switches a big lamp
const int BUZZER = 8;
unsigned long seen = 0;

void setup() {
  Serial.begin(9600);
  pinMode(PIR, INPUT);
  pinMode(LAMP, OUTPUT);
}

void loop() {
  if (digitalRead(PIR) == HIGH) {
    if (seen == 0 || millis() - seen > 3000) Serial.println("Intruder!");
    seen = millis();
  }
  // The lamp and the siren stay on 3 seconds after the last motion.
  bool alarm = seen > 0 && millis() - seen < 3000;
  digitalWrite(LAMP, alarm ? HIGH : LOW);
  if (alarm) tone(BUZZER, (millis() / 250) % 2 ? 900 : 1300);
  else noTone(BUZZER);
  delay(50);
}
`,
    )
  })(),
}

export const getProject = (id: string): Project | null => ((PROJECT_IDS as readonly string[]).includes(id) ? PROJECTS[id as ProjectId] : null)
