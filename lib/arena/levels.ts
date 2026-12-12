/**
 * Levels of the Robo-arena: a world, goals checked while the robot drives,
 * starter code and a reference solution (tests make sure every solution
 * passes its level). Texts are in lib/i18n/arena.ts under the same ids.
 */

import type { RobotState } from './robot'
import { ROBOT, type Rect, type Vec, type World, inRect, solids } from './world'

export const LEVEL_IDS = ['drive', 'square', 'wall', 'avoid', 'line', 'sumo', 'garage', 'free'] as const
export type LevelId = (typeof LEVEL_IDS)[number]

export interface Level {
  id: LevelId
  /** The world; levels with a random part get a new one for each run. */
  world: (seed: number) => World
  /** Seconds for the second star. */
  par: number
  /** The run fails after this many seconds. */
  limit: number
  /** How many goals the level shows (texts in i18n). */
  goals: number
  starter: string
  solution: string
  /** Sensors the level is about, for the pins card. */
  uses: ('motors' | 'sonar' | 'line' | 'buzzer' | 'led')[]
}

export interface Verdict {
  goals: boolean[]
  done: boolean
  /** Why the run failed: time, out of the ring, crashed. */
  failed: 'time' | 'ring' | null
}

/** Watches a run of a level and says how it goes. */
export type Checker = (s: RobotState) => Verdict

// ── Code that every level shares ────────────────────────────────────────

const PINS = `// Robot wiring: left motor D5/D6, right motor D9/D10,
// ultrasonic TRIG D7 / ECHO D8, line sensors D2 (left) and D4 (right),
// buzzer D12, LED D13.
const int L_A = 5;
const int L_B = 6;
const int R_A = 9;
const int R_B = 10;
`

const DRIVE = `// Speed of each wheel: -255 (full back) ... 255 (full forward).
void drive(int left, int right) {
  if (left >= 0) {
    analogWrite(L_A, left);
    analogWrite(L_B, 0);
  } else {
    analogWrite(L_A, 0);
    analogWrite(L_B, -left);
  }
  if (right >= 0) {
    analogWrite(R_A, right);
    analogWrite(R_B, 0);
  } else {
    analogWrite(R_A, 0);
    analogWrite(R_B, -right);
  }
}
`

const SONAR = `const int TRIG = 7;
const int ECHO = 8;

// Distance to what is in front, cm (400 when nothing answers).
long distanceCm() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 25000);
  if (us == 0) return 400;
  return us / 58;
}
`

const SETUP_MOTORS = `  pinMode(L_A, OUTPUT);
  pinMode(L_B, OUTPUT);
  pinMode(R_A, OUTPUT);
  pinMode(R_B, OUTPUT);`

const SETUP_SONAR = `  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);`

// ── Worlds ──────────────────────────────────────────────────────────────

/** Points along an arc (for lines on the floor). */
function arc(cx: number, cy: number, r: number, from: number, to: number, n = 16): Vec[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }
  })
}

const zone = (kind: 'start' | 'finish' | 'checkpoint' | 'garage', cx: number, cy: number, w: number, h: number, label?: string) => ({
  kind,
  x: cx - w / 2,
  y: cy - h / 2,
  w,
  h,
  label,
})

const OVAL: Vec[] = [
  { x: 60, y: 40 },
  { x: 180, y: 40 },
  ...arc(180, 80, 40, -Math.PI / 2, Math.PI / 2).slice(1),
  { x: 60, y: 120 },
  ...arc(60, 80, 40, Math.PI / 2, (3 * Math.PI) / 2).slice(1),
]

/** The wall level puts the wall somewhere new each run. */
function wallAt(seed: number) {
  const r = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1
  return 120 + Math.round(r * 90)
}

const WORLDS: Record<LevelId, (seed: number) => World> = {
  drive: () => ({
    w: 220,
    h: 120,
    lines: [],
    zones: [zone('start', 30, 60, 30, 30), zone('finish', 175, 60, 50, 60)],
    walls: [],
    cubes: [],
    start: { x: 30, y: 60, a: 0 },
  }),
  square: () => ({
    w: 220,
    h: 220,
    lines: [],
    zones: [
      zone('start', 50, 170, 34, 34),
      zone('checkpoint', 50, 50, 44, 44, 'A'),
      zone('checkpoint', 170, 50, 44, 44, 'B'),
      zone('checkpoint', 170, 170, 44, 44, 'C'),
      zone('finish', 50, 170, 44, 44),
    ],
    walls: [],
    cubes: [],
    start: { x: 50, y: 170, a: -Math.PI / 2 },
  }),
  wall: (seed) => ({
    w: 260,
    h: 100,
    lines: [],
    zones: [zone('start', 25, 50, 30, 30)],
    walls: [{ x: wallAt(seed), y: 0, w: 12, h: 100 }],
    cubes: [],
    start: { x: 25, y: 50, a: 0 },
  }),
  avoid: () => ({
    w: 260,
    h: 140,
    lines: [],
    zones: [zone('start', 25, 70, 30, 30), { kind: 'finish', x: 222, y: 0, w: 38, h: 140 }],
    walls: [
      { x: 90, y: 40, w: 24, h: 60 },
      { x: 170, y: 85, w: 24, h: 55 },
    ],
    cubes: [],
    start: { x: 25, y: 70, a: 0 },
  }),
  line: () => ({
    w: 240,
    h: 160,
    lines: [OVAL],
    zones: [
      zone('start', 60, 40, 26, 26),
      zone('checkpoint', 220, 80, 36, 40, '1'),
      zone('checkpoint', 120, 120, 36, 36, '2'),
      zone('checkpoint', 20, 80, 36, 40, '3'),
      zone('finish', 75, 40, 30, 34),
    ],
    walls: [],
    cubes: [],
    start: { x: 60, y: 40, a: 0 },
  }),
  sumo: () => ({
    w: 200,
    h: 200,
    lines: [],
    ring: { x: 100, y: 100, r: 75 },
    zones: [],
    walls: [],
    cubes: [{ x: 140, y: 62, s: 7 }],
    start: { x: 100, y: 100, a: Math.PI },
  }),
  garage: () => ({
    w: 240,
    h: 160,
    lines: [[{ x: 20, y: 125 }, { x: 125, y: 125 }, ...arc(125, 100, 25, Math.PI / 2, 0, 10).slice(1), { x: 150, y: 24 }]],
    zones: [zone('start', 30, 125, 30, 30), { kind: 'garage', x: 130, y: 14, w: 40, h: 40 }],
    walls: [
      { x: 126, y: 10, w: 48, h: 4 },
      { x: 126, y: 14, w: 4, h: 40 },
      { x: 170, y: 14, w: 4, h: 40 },
    ],
    cubes: [],
    start: { x: 30, y: 125, a: 0 },
  }),
  free: () => ({
    w: 320,
    h: 220,
    lines: [[{ x: 40, y: 180 }, { x: 140, y: 180 }, ...arc(140, 140, 40, Math.PI / 2, -Math.PI / 2, 14).slice(1), { x: 40, y: 100 }]],
    zones: [zone('start', 40, 40, 30, 30)],
    walls: [
      { x: 200, y: 60, w: 30, h: 30 },
      { x: 250, y: 140, w: 40, h: 20 },
      { x: 110, y: 20, w: 12, h: 50 },
    ],
    cubes: [{ x: 230, y: 40, s: 7 }],
    start: { x: 40, y: 40, a: 0 },
  }),
}

// ── Codes ───────────────────────────────────────────────────────────────

const LEVELS_CODE: Record<LevelId, { starter: string; solution: string }> = {
  drive: {
    starter: `${PINS}
${DRIVE}
void setup() {
${SETUP_MOTORS}
  // Drive forward, wait, then stop inside the green finish.
  // drive(255, 255);  — both wheels forward
  // delay(1000);      — wait one second
  // drive(0, 0);      — stop
}

void loop() {
}
`,
    solution: `${PINS}
${DRIVE}
void setup() {
${SETUP_MOTORS}
  drive(255, 255);
  delay(4000);
  drive(0, 0);
}

void loop() {
  delay(100);
}
`,
  },
  square: {
    starter: `${PINS}
${DRIVE}
void setup() {
${SETUP_MOTORS}
}

void loop() {
  // Visit A, B and C and come back: forward, turn right, four times.
  // A right turn on the spot: drive(200, -200) for about 0.4 s.
}
`,
    solution: `${PINS}
${DRIVE}
int side = 0;

void setup() {
${SETUP_MOTORS}
}

void loop() {
  if (side < 4) {
    drive(255, 255);
    delay(3330);
    drive(0, 0);
    delay(200);
    drive(200, -200);
    delay(375);
    drive(0, 0);
    delay(200);
    side++;
  } else {
    drive(0, 0);
    delay(100);
  }
}
`,
  },
  wall: {
    starter: `${PINS}${SONAR}
${DRIVE}
void setup() {
  Serial.begin(9600);
${SETUP_MOTORS}
${SETUP_SONAR}
}

void loop() {
  long cm = distanceCm();
  Serial.println(cm);
  // The wall is somewhere ahead, every run in a new place.
  // Drive while it is far, stop when it is close (but do not touch it!).
}
`,
    solution: `${PINS}${SONAR}
${DRIVE}
void setup() {
  Serial.begin(9600);
${SETUP_MOTORS}
${SETUP_SONAR}
}

void loop() {
  long cm = distanceCm();
  Serial.println(cm);
  if (cm > 25) drive(220, 220);
  else if (cm > 9) drive(110, 110);
  else drive(0, 0);
  delay(30);
}
`,
  },
  avoid: {
    starter: `${PINS}${SONAR}
${DRIVE}
void setup() {
${SETUP_MOTORS}
${SETUP_SONAR}
}

void loop() {
  // Drive to the finish on the right. When something is close in front,
  // turn, look where it is free, and go around.
  drive(200, 200);
  delay(30);
}
`,
    solution: `${PINS}${SONAR}
${DRIVE}
void turnRight() {
  drive(200, -200);
  delay(375);
  drive(0, 0);
  delay(150);
}

void turnLeft() {
  drive(-200, 200);
  delay(375);
  drive(0, 0);
  delay(150);
}

void setup() {
${SETUP_MOTORS}
${SETUP_SONAR}
}

void loop() {
  if (distanceCm() > 25) {
    drive(200, 200);
    delay(30);
    return;
  }
  // Blocked: look to the right.
  drive(0, 0);
  delay(150);
  turnRight();
  if (distanceCm() > 40) {
    drive(200, 200);
    delay(1900);
    turnLeft();
  } else {
    // Not enough room on the right: turn around to the left side.
    turnRight();
    turnRight();
    drive(200, 200);
    delay(1900);
    turnRight();
  }
}
`,
  },
  line: {
    starter: `${PINS}
${DRIVE}
const int LINE_L = 2;   // HIGH on black
const int LINE_R = 4;

void setup() {
${SETUP_MOTORS}
  pinMode(LINE_L, INPUT);
  pinMode(LINE_R, INPUT);
}

void loop() {
  int l = digitalRead(LINE_L);
  int r = digitalRead(LINE_R);
  // Both sensors on white: the line is between them, go straight.
  // The left sensor on black: the line went left, turn left. And the same on the right.
}
`,
    solution: `${PINS}
${DRIVE}
const int LINE_L = 2;
const int LINE_R = 4;

void setup() {
${SETUP_MOTORS}
  pinMode(LINE_L, INPUT);
  pinMode(LINE_R, INPUT);
}

void loop() {
  int l = digitalRead(LINE_L);
  int r = digitalRead(LINE_R);
  if (l == HIGH && r == LOW) drive(-60, 200);
  else if (r == HIGH && l == LOW) drive(200, -60);
  else drive(170, 170);
  delay(5);
}
`,
  },
  sumo: {
    starter: `${PINS}${SONAR}
${DRIVE}
const int LINE_L = 2;
const int LINE_R = 4;

void setup() {
${SETUP_MOTORS}
${SETUP_SONAR}
}

void loop() {
  // 1. Turn on the spot until the sensor sees the cube (closer than 70 cm).
  // 2. Charge! Push it over the black line.
  // 3. A line sensor sees black: back up and turn, or you fall out of the ring.
}
`,
    solution: `${PINS}${SONAR}
${DRIVE}
const int LINE_L = 2;
const int LINE_R = 4;

void setup() {
${SETUP_MOTORS}
${SETUP_SONAR}
  pinMode(LINE_L, INPUT);
  pinMode(LINE_R, INPUT);
}

void loop() {
  if (digitalRead(LINE_L) == HIGH || digitalRead(LINE_R) == HIGH) {
    drive(-220, -220);
    delay(500);
    drive(200, -200);
    delay(500);
    return;
  }
  if (distanceCm() < 70) drive(255, 255);
  else drive(110, -110);
  delay(20);
}
`,
  },
  garage: {
    starter: `${PINS}${SONAR}
${DRIVE}
const int LINE_L = 2;
const int LINE_R = 4;

void setup() {
${SETUP_MOTORS}
${SETUP_SONAR}
}

void loop() {
  // Follow the line into the garage and stop close to its back wall,
  // without touching it. You need both: line sensors and the ultrasonic one.
}
`,
    solution: `${PINS}${SONAR}
${DRIVE}
const int LINE_L = 2;
const int LINE_R = 4;
bool parked = false;

void setup() {
${SETUP_MOTORS}
${SETUP_SONAR}
  pinMode(LINE_L, INPUT);
  pinMode(LINE_R, INPUT);
}

void loop() {
  if (parked || distanceCm() < 9) {
    parked = true;
    drive(0, 0);
    delay(100);
    return;
  }
  int l = digitalRead(LINE_L);
  int r = digitalRead(LINE_R);
  if (l == HIGH && r == LOW) drive(-60, 180);
  else if (r == HIGH && l == LOW) drive(180, -60);
  else drive(140, 140);
  delay(5);
}
`,
  },
  free: {
    starter: `${PINS}${SONAR}
${DRIVE}
const int LINE_L = 2;
const int LINE_R = 4;
const int BUZZER = 12;

void setup() {
  Serial.begin(9600);
${SETUP_MOTORS}
${SETUP_SONAR}
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  // Your own robot: drive, beep, blink, read the sensors.
  long cm = distanceCm();
  Serial.println(cm);
  if (cm < 20) {
    tone(BUZZER, 1000, 100);
    drive(-150, 150);
  } else {
    drive(180, 180);
  }
  digitalWrite(LED_BUILTIN, cm < 20 ? HIGH : LOW);
  delay(50);
}
`,
    solution: '',
  },
}

const META: Record<LevelId, { par: number; limit: number; goals: number; uses: Level['uses'] }> = {
  drive: { par: 7, limit: 15, goals: 2, uses: ['motors'] },
  square: { par: 22, limit: 40, goals: 4, uses: ['motors'] },
  wall: { par: 10, limit: 20, goals: 2, uses: ['motors', 'sonar'] },
  avoid: { par: 22, limit: 45, goals: 2, uses: ['motors', 'sonar'] },
  line: { par: 32, limit: 70, goals: 4, uses: ['motors', 'line'] },
  sumo: { par: 15, limit: 60, goals: 2, uses: ['motors', 'sonar', 'line'] },
  garage: { par: 18, limit: 40, goals: 3, uses: ['motors', 'line', 'sonar'] },
  free: { par: 0, limit: 0, goals: 0, uses: ['motors', 'sonar', 'line', 'buzzer', 'led'] },
}

export const LEVELS: Record<LevelId, Level> = Object.fromEntries(
  LEVEL_IDS.map((id) => [id, { id, world: WORLDS[id], ...META[id], ...LEVELS_CODE[id] }]),
) as Record<LevelId, Level>

// ── Checking ────────────────────────────────────────────────────────────

/** Gap between the robot's front and the nearest solid straight ahead, cm. */
export function frontGap(world: World, s: RobotState): number {
  const { x, y, a } = s.pose
  const dir = { x: Math.cos(a), y: Math.sin(a) }
  let best = Infinity
  for (const r of solids(world)) {
    for (const side of [-ROBOT.width / 2, 0, ROBOT.width / 2]) {
      const o = { x: x - Math.sin(a) * side, y: y + Math.cos(a) * side }
      best = Math.min(best, rayDist(o, dir, r))
    }
  }
  return best - ROBOT.length / 2
}

function rayDist(o: Vec, dir: Vec, r: Rect) {
  let tmin = -Infinity
  let tmax = Infinity
  for (const [p, d, lo, hi] of [
    [o.x, dir.x, r.x, r.x + r.w],
    [o.y, dir.y, r.y, r.y + r.h],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return Infinity
      continue
    }
    let t1 = (lo - p) / d
    let t2 = (hi - p) / d
    if (t1 > t2) [t1, t2] = [t2, t1]
    tmin = Math.max(tmin, t1)
    tmax = Math.min(tmax, t2)
    if (tmin > tmax) return Infinity
  }
  return tmax < 0 ? Infinity : Math.max(0, tmin)
}

/** Watches a run: goals met so far, done, failed. Stateful (checkpoints are in order). */
export function createChecker(id: LevelId, world: World): Checker {
  const level = LEVELS[id]
  const checkpoints = world.zones.filter((z) => z.kind === 'checkpoint')
  const finish = world.zones.find((z) => z.kind === 'finish')
  const garage = world.zones.find((z) => z.kind === 'garage')
  let next = 0
  let stillFor = 0
  let lastT = 0
  let left = false
  const goals = Array<boolean>(level.goals).fill(false)
  const latch = (i: number, v: boolean) => {
    if (v) goals[i] = true
  }
  return (s) => {
    const dt = s.t - lastT
    lastT = s.t
    stillFor = s.speed < 1.5 && Math.abs(s.left) < 0.05 && Math.abs(s.right) < 0.05 ? stillFor + dt : 0
    const p = s.pose
    let done = false
    let failed: Verdict['failed'] = null
    switch (id) {
      case 'drive': {
        const inside = !!finish && inRect(p, finish)
        latch(0, inside)
        if (inside && stillFor >= 300) goals[1] = true
        done = goals[0] && goals[1] && inside
        break
      }
      case 'square':
      case 'line': {
        if (next < checkpoints.length && inRect(p, checkpoints[next])) {
          goals[next] = true
          next++
        }
        if (next === checkpoints.length && finish && inRect(p, finish)) goals[checkpoints.length] = true
        done = goals.every(Boolean)
        break
      }
      case 'wall': {
        const gap = frontGap(world, s)
        latch(0, gap < 20 && stillFor >= 400 && !s.touching)
        if (stillFor >= 400 && gap >= 0.5 && gap <= 12 && !s.touching) goals[1] = true
        done = goals[1]
        break
      }
      case 'avoid': {
        const inside = !!finish && inRect(p, finish)
        latch(0, p.x > 120)
        latch(1, inside)
        done = inside
        break
      }
      case 'sumo': {
        const ring = world.ring!
        const out = (v: Vec) => Math.hypot(v.x - ring.x, v.y - ring.y) > ring.r + 2
        if (out(p)) left = true
        latch(0, s.cubes.length > 0 && s.cubes.every(out))
        goals[1] = !left
        done = goals[0] && !left
        if (left) failed = 'ring'
        break
      }
      case 'garage': {
        const inside = !!garage && inRect(p, garage)
        latch(0, p.y < 90)
        latch(1, inside)
        const gap = frontGap(world, s)
        if (inside && stillFor >= 400 && gap <= 12 && gap >= 0.5 && !s.touching) goals[2] = true
        done = goals[2]
        break
      }
      case 'free':
        break
    }
    if (!done && !failed && level.limit && s.t / 1000 > level.limit) failed = 'time'
    return { goals: [...goals], done, failed }
  }
}

/** Stars for a finished run: done, within par time, no bumps. */
export function starsFor(id: LevelId, s: RobotState): number {
  const level = LEVELS[id]
  return 1 + (s.t / 1000 <= level.par ? 1 : 0) + (s.bumps === 0 ? 1 : 0)
}
