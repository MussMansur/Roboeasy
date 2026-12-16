/**
 * Course content schema. Lessons are data (content/learn/**.json): a new
 * lesson needs no code. Hierarchy: track → unit → lesson → steps.
 * Every text exists in kk, ru and en.
 */

import { z } from 'zod'

import { STEP_OPS, parseProgram } from '../dsl/schema'
import type { ProgramFunction, Step } from '../dsl/types'
import { fieldSchema } from '../sim/field'
import { scenarioSchema, wedoCheckIssues, wedoCheckSchema, wedoProgramSchema, wedoSceneSchema } from '../wedo/schema'
import { WEDO_OPS } from '../wedo/types'
import { labStepFields } from '../labs/schema'
import { ELECTRONICS_ILLUSTRATIONS, ROBO_ILLUSTRATIONS } from './illustration-names'
import { SKILLS } from './skills'

export const LANGS = ['ru', 'kk', 'en'] as const
export const localized = z.object({ ru: z.string().min(1), kk: z.string().min(1), en: z.string().min(1) })
export type Localized = z.infer<typeof localized>

export { SKILLS, type Skill } from './skills'

/** Built-in illustrations (components/learn/illustrations.tsx) — our own drawings, no LEGO artwork. */
export const ILLUSTRATIONS = [
  'robot-parts',
  'hub',
  'motor',
  'sensors',
  'app-steps',
  'units',
  'turn',
  'sequence',
  'speed',
  'debug',
  'square',
  // "AI from zero" (components/learn/ai-illustrations.tsx)
  'ai-rules',
  'ai-data',
  'ai-guess',
  'ai-text',
  'ai-media',
  'ai-choose',
  'ai-prompt',
  'ai-check',
  'ai-honest',
  'ai-vibe',
  'ai-game',
  'ai-steps',
  'ai-study',
  'ai-idea',
  'ai-deepfake',
  'ai-gesture',
  'ai-color',
  'ai-few',
  // Robotics tracks (components/learn/robo-illustrations.tsx)
  ...ROBO_ILLUSTRATIONS,
  // Electronics tracks (components/learn/electronics-illustrations.tsx)
  ...ELECTRONICS_ILLUSTRATIONS,
] as const

/** Names used by "call" anywhere in raw (not yet validated) steps. */
function rawCalls(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.flatMap(rawCalls)
  if (typeof raw !== 'object' || raw === null) return []
  const o = raw as Record<string, unknown>
  const own = o.op === 'call' && typeof o.name === 'string' ? [o.name] : []
  return [...own, ...rawCalls(o.steps), ...rawCalls(o.then), ...rawCalls(o.else)]
}

/**
 * DSL steps validated exactly like programs from the AI. Calls of "My Blocks"
 * are checked against the step's own functions in the lesson refinement below.
 */
export const dslSteps = z.array(z.unknown()).transform((raw, ctx): Step[] => {
  // An empty editor is a valid start; programs from the AI need at least one step, lessons do not.
  if (raw.length === 0) return []
  const stubs = [...new Set(rawCalls(raw))].map((name) => ({ name, steps: [{ op: 'wait', seconds: 0 }] }))
  // An own block may use variables the main program sets: give them a value here, drop it after.
  const unset = rawVariables(raw).filter((name) => !rawAssigned(raw).includes(name))
  const pre = unset.map((name) => ({ op: 'set_var', name, expr: { num: 0 } }))
  const r = parseProgram({ title: 'lesson', description: '', steps: [...pre, ...raw], ...(stubs.length ? { functions: stubs } : {}) })
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: `invalid DSL steps: ${r.error}` })
    return z.NEVER
  }
  return r.value.steps.slice(pre.length)
})

/** Variable names read anywhere in raw steps ({var}, var conditions, change/write). */
function rawVariables(raw: unknown): string[] {
  if (Array.isArray(raw)) return [...new Set(raw.flatMap(rawVariables))]
  if (typeof raw !== 'object' || raw === null) return []
  const o = raw as Record<string, unknown>
  const own: string[] = []
  if (typeof o.var === 'string') own.push(o.var)
  if (o.sensor === 'var' && typeof o.name === 'string') own.push(o.name)
  if ((o.op === 'change_var' || o.op === 'write_var') && typeof o.name === 'string') own.push(o.name)
  return [...new Set([...own, ...Object.values(o).flatMap(rawVariables)])]
}

function rawAssigned(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.flatMap(rawAssigned)
  if (typeof raw !== 'object' || raw === null) return []
  const o = raw as Record<string, unknown>
  return [...(o.op === 'set_var' && typeof o.name === 'string' ? [o.name] : []), ...rawAssigned(o.steps), ...rawAssigned(o.then), ...rawAssigned(o.else)]
}

/** "My Blocks" of a program: a name and its steps. */
export const dslFunctions = z
  .array(z.object({ name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,19}$/), steps: dslSteps }))
  .min(1)
  .max(6)

/** Steps and own blocks must be valid together: every call has its block, no recursion. */
function programIssue(steps: Step[], functions: ProgramFunction[] | undefined): string | null {
  if (!steps.length && !functions?.length) return null
  const r = parseProgram({ title: 'lesson', description: '', steps: steps.length ? steps : [{ op: 'wait', seconds: 0 }], functions })
  return r.ok ? null : r.error
}

const op = z.enum(STEP_OPS)
const sensor = z.enum(['distance', 'color', 'reflection', 'force', 'button', 'gyro'])

// ── Automatic checks (lib/learn/checks.ts) ──────────────────────────────

export const checkSchema = z.discriminatedUnion('type', [
  /** The robot finished inside a target zone. */
  z.object({ type: z.literal('finishInZone'), zone: z.string() }),
  /** The robot's centre passed through these points (in order by default). */
  z.object({ type: z.literal('passPoints'), points: z.array(z.string()).min(1), ordered: z.boolean().default(true) }),
  z.object({ type: z.literal('noCollision') }),
  z.object({ type: z.literal('timeLimit'), seconds: z.number().positive() }),
  /** The program uses a block at least `min` times (e.g. a loop). */
  z.object({ type: z.literal('usesOp'), op, min: z.number().int().positive().default(1) }),
  z.object({ type: z.literal('maxBlocks'), max: z.number().int().positive() }),
  z.object({ type: z.literal('usesSensor'), sensor }),
  /** Something on the hub screen: a named image, or this exact text (e.g. a counter). */
  z.object({ type: z.literal('displayed'), image: z.string().optional(), text: z.string().optional() }),
  z.object({ type: z.literal('beeped'), min: z.number().int().positive().default(1) }),
  z.object({ type: z.literal('motorTurned'), port: z.enum(['A', 'B', 'C', 'D', 'E', 'F']), degrees: z.number(), tolerance: z.number().positive().default(5) }),
  z.object({ type: z.literal('heading'), degrees: z.number(), tolerance: z.number().positive().default(5) }),
  /** A pause of at least `seconds` while the robot stands in the zone. */
  z.object({ type: z.literal('waitInZone'), zone: z.string(), seconds: z.number().positive() }),
  /** Stopped in front of a wall, closer than `maxMm`, without touching it. */
  z.object({ type: z.literal('stopBeforeWall'), maxMm: z.number().positive() }),
  z.object({ type: z.literal('moved'), minMm: z.number().positive() }),
])
export type Check = z.infer<typeof checkSchema>

// ── Steps ───────────────────────────────────────────────────────────────

const base = { id: z.string().regex(/^[a-z0-9-]+$/) }

const theory = z.object({
  ...base,
  type: z.literal('theory'),
  title: localized,
  /** Short text (≈ 120 words). Paragraphs are separated by a blank line; **bold** is allowed. */
  body: localized,
  illustration: z.enum(ILLUSTRATIONS).optional(),
  /** An example program shown as blocks. */
  example: dslSteps.optional(),
  /** An example in Python (the Python track), shown highlighted next to the text. */
  code: z.string().min(1).max(1200).optional(),
  /** Language of `code`: Python (default) or an Arduino sketch. */
  codeLang: z.enum(['python', 'arduino']).optional(),
})

const quizBase = {
  ...base,
  type: z.literal('quiz'),
  question: localized,
  explanation: localized,
  skill: z.enum(SKILLS).optional(),
  /** A picture for the question (younger learners, WeDo lessons). */
  illustration: z.enum(ILLUSTRATIONS).optional(),
}
const quiz = z.discriminatedUnion('kind', [
  z.object({ ...quizBase, kind: z.literal('choice'), options: z.array(localized).min(2).max(6), correct: z.array(z.number().int().nonnegative()).min(1) }),
  /** Put in order: `items` are listed in the correct order and shuffled on screen. */
  z.object({ ...quizBase, kind: z.literal('order'), items: z.array(localized).min(3).max(6) }),
  z.object({
    ...quizBase,
    kind: z.literal('match'),
    pairs: z
      .array(z.object({ left: localized, right: localized }))
      .min(2)
      .max(5),
  }),
  z.object({ ...quizBase, kind: z.literal('number'), answer: z.number(), tolerance: z.number().nonnegative().default(0), unit: localized.optional() }),
  /** Fill the gaps in code: `code` marks gap i as [[i]]; each gap takes one of its options. */
  z.object({
    ...quizBase,
    kind: z.literal('fill'),
    code: z.string().min(1).max(800),
    blanks: z
      .array(z.object({ options: z.array(z.string().min(1)).min(2).max(5), correct: z.number().int().nonnegative() }))
      .min(1)
      .max(4),
  }),
])

const codeBase = {
  ...base,
  title: localized,
  task: localized,
  field: fieldSchema,
  /** Blocks available in the editor. */
  toolbox: z.array(op).min(1),
  /** Program the editor starts with (for "debug": the program with the mistake). */
  start: dslSteps.default([]),
  /** "My Blocks" the starting program already has. */
  startFunctions: dslFunctions.optional(),
  checks: z.array(checkSchema).min(1),
  /** Hints from gentle to concrete (the AI mentor adds its own on top). */
  hints: z.array(localized).min(1).max(3),
  /** A correct solution: used by tests and for "fewer blocks than us" achievements. Never sent to the browser. */
  reference: dslSteps.optional(),
  /** "My Blocks" of the reference solution (never sent to the browser either). */
  referenceFunctions: dslFunctions.optional(),
  skill: z.enum(SKILLS).optional(),
}

const code = z.object({ ...codeBase, type: z.literal('code') })
const debug = z.object({ ...codeBase, type: z.literal('debug') })
const project = z.object({ ...codeBase, type: z.literal('project') })

/** Weekly challenges (content/learn/challenges.json): code tasks outside lessons; a reference is required. */
export const challengeFileSchema = z.object({ challenges: z.array(code.extend({ reference: dslSteps })).min(1) })

const predict = z.object({
  ...base,
  type: z.literal('predict'),
  title: localized,
  question: localized,
  field: fieldSchema,
  /** The program the learner reads. */
  program: dslSteps,
  /** Candidate programs whose simulated paths are drawn as answers; one equals `program`. */
  options: z
    .array(z.object({ label: localized, steps: dslSteps }))
    .min(2)
    .max(4),
  correct: z.number().int().nonnegative(),
  explanation: localized,
  skill: z.enum(SKILLS).optional(),
})

const realRobot = z.object({
  ...base,
  type: z.literal('real_robot'),
  title: localized,
  task: localized,
  checklist: z.array(localized).min(1).max(6),
  /** A program to download as .llsp3 for the task. */
  program: dslSteps.optional(),
})

const build = z.object({
  ...base,
  type: z.literal('build'),
  title: localized,
  intro: localized,
  /** LDraw model id once the 3D instructions exist (TODO: LDraw viewer). */
  model: z.string().optional(),
  instructions: z.array(z.object({ text: localized, illustration: z.enum(ILLUSTRATIONS).optional() })).min(1),
})

/**
 * An interactive task with its own automatic check (components/learn/steps/widget-step.tsx,
 * robotics ones in robo-widgets.tsx). Robotics widgets take their numbers from the lesson.
 */
const widgetBase = { ...base, type: z.literal('widget'), title: localized, task: localized }
const mission = z.object({ name: localized, points: z.number().int().positive(), seconds: z.number().int().positive() })
const widget = z.discriminatedUnion('widget', [
  z.object({ ...widgetBase, widget: z.enum(['vibe', 'gesture', 'color', 'few-examples']) }),
  /** Pick the driving and the driven gear so the output turns `ratio` times slower or faster. */
  z.object({ ...widgetBase, widget: z.literal('gears'), goal: z.enum(['slower', 'faster']), ratio: z.number().positive() }),
  /** Pick a wheel and a number of rotations so the robot drives `targetCm`. */
  z.object({ ...widgetBase, widget: z.literal('wheel'), targetCm: z.number().positive(), toleranceCm: z.number().positive().default(1) }),
  /** Tune a regulator until the robot settles on the line smoothly. */
  z.object({ ...widgetBase, widget: z.literal('pid'), mode: z.enum(['onoff', 'p', 'pd', 'pid']) }),
  /** Five runs with real-world error: choose speed and gyro so every run lands in the target. */
  z.object({ ...widgetBase, widget: z.literal('scatter'), distanceCm: z.number().positive() }),
  /** Choose missions for one match: at least `target` points within `seconds`. */
  z.object({
    ...widgetBase,
    widget: z.literal('strategy'),
    seconds: z.number().int().positive(),
    target: z.number().int().positive(),
    missions: z.array(mission).min(3).max(8),
  }),
  /** Move the fulcrum so the motor can lift the load. */
  z.object({ ...widgetBase, widget: z.literal('lever') }),
  /** Brace a frame with beams so it stops wobbling when pushed. */
  z.object({ ...widgetBase, widget: z.literal('brace') }),
  /** Pick the lane spacing of a zigzag search so the sensor sees everything without wasted lanes. */
  z.object({ ...widgetBase, widget: z.literal('sweep'), sensorCm: z.number().int().positive().multipleOf(5) }),
])
export type WidgetKind = z.infer<typeof widget>['widget']

// ── Electronics: a breadboard task in the lesson (components/learn/steps/circuit-step.tsx) ──

const ledColor = z.enum(['red', 'yellow', 'green', 'blue', 'white'])
const partType = z.enum(['led', 'resistor', 'button', 'pot', 'ldr', 'buzzer', 'servo', 'ultrasonic', 'rgb', 'pir', 'dht', 'lcd', 'joystick', 'motor', 'neopixel', 'seg7', 'relay', 'soil', 'gas', 'ir'])
const benchPart = z.object({
  id: z.string().regex(/^[a-z][a-z0-9]*$/),
  type: partType,
  x: z.number(),
  y: z.number(),
  rot: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
  props: z
    .object({
      color: ledColor.optional(),
      ohms: z.number().positive().optional(),
      pressed: z.boolean().optional(),
      pos: z.number().min(0).max(1).optional(),
      light: z.number().min(0).max(1).optional(),
      distance: z.number().positive().optional(),
      motion: z.boolean().optional(),
      temp: z.number().min(-40).max(80).optional(),
      humidity: z.number().min(0).max(100).optional(),
      jx: z.number().min(0).max(1).optional(),
      jy: z.number().min(0).max(1).optional(),
      moisture: z.number().min(0).max(1).optional(),
      gas: z.number().min(0).max(1).optional(),
      near: z.boolean().optional(),
    })
    .default({}),
})
const benchWire = z.object({ id: z.string(), a: z.string(), b: z.string(), color: z.string() })
export const benchDocSchema = z.object({ board: z.enum(['uno', 'esp32']).default('uno'), parts: z.array(benchPart).default([]), wires: z.array(benchWire).default([]) })

/** What the circuit checker watches for (lib/electronics/lesson-checks.ts). */
export const circuitCheckSchema = z.discriminatedUnion('type', [
  /** An LED (of this colour) lights up. */
  z.object({ type: z.literal('ledLit'), color: ledColor.optional() }),
  /** While lit, no LED takes more than `ma`. */
  z.object({ type: z.literal('ledMaxMa'), ma: z.number().positive() }),
  z.object({ type: z.literal('noBurned') }),
  /** An external LED (or the board's own, with `builtin`) turns on and off `min` times. */
  z.object({ type: z.literal('blinks'), min: z.number().int().positive(), builtin: z.boolean().default(false) }),
  /** The on and off times are about `ms` each. */
  z.object({ type: z.literal('blinkPeriod'), ms: z.number().positive(), builtin: z.boolean().default(false) }),
  /** The LED is on while a button is held and off when it is released. */
  z.object({ type: z.literal('buttonLed') }),
  /** The LED shows at least `min` brightness levels. */
  z.object({ type: z.literal('ledLevels'), min: z.number().int().positive() }),
  /** The serial monitor shows at least `min` lines (matching `pattern`, a regular expression, when given). */
  z.object({ type: z.literal('serialLines'), min: z.number().int().positive(), pattern: z.string().optional() }),
  /** The serial monitor shows at least `min` different numbers, at least one of them `atLeast` or more. */
  z.object({ type: z.literal('serialNumbers'), min: z.number().int().positive(), atLeast: z.number().optional() }),
  /** A warning of this kind appeared (to show what goes wrong on purpose). */
  z.object({ type: z.literal('fault'), code: z.enum(['led_burned', 'led_reversed', 'pin_overcurrent', 'pin_overvoltage', 'input_only', 'short']) }),
  /** A DC motor turns (both ways with `both`). */
  z.object({ type: z.literal('motorSpins'), both: z.boolean().default(false) }),
  /** At least `min` LEDs of a NeoPixel strip are lit at the same time, in at least `colors` different colours over the run. */
  z.object({ type: z.literal('pixelsLit'), min: z.number().int().positive(), colors: z.number().int().positive().default(1) }),
  /** The 7-segment display shows text matching `pattern` (a regular expression over its four characters). */
  z.object({ type: z.literal('seg7Shows'), pattern: z.string() }),
  /** The LCD shows text matching `pattern` (its two lines joined by a space). */
  z.object({ type: z.literal('lcdShows'), pattern: z.string() }),
  /** A relay switches on and off `min` times. */
  z.object({ type: z.literal('relayToggles'), min: z.number().int().positive() }),
  /** An RGB LED shows at least `min` different colours. */
  z.object({ type: z.literal('rgbColors'), min: z.number().int().positive() }),
  /** A lab mission's own checker passes completely. */
  z.object({ type: z.literal('mission'), id: z.enum(['blink', 'led', 'button', 'dimmer', 'traffic', 'melody', 'servo', 'radar', 'night', 'rgb', 'alarm', 'thermo']) }),
])
export type CircuitCheck = z.infer<typeof circuitCheckSchema>

const circuit = z.object({
  ...base,
  type: z.literal('circuit'),
  title: localized,
  task: localized,
  /** What is on the bench and in the editor at the start. */
  start: z.object({ doc: benchDocSchema, code: z.string().max(4000).default('void setup() {\n}\n\nvoid loop() {\n}\n') }),
  /** Parts the learner may add (none: only what is on the bench). */
  tray: z.array(partType).default([]),
  /** "edit": the learner writes code; "hidden": the lesson is about the circuit only. */
  code: z.enum(['edit', 'hidden']).default('edit'),
  checks: z.array(circuitCheckSchema).min(1),
  hints: z.array(localized).min(1).max(3),
  /** A working circuit and sketch: tests run it through the checks. Never sent to the browser. */
  reference: z.object({ doc: benchDocSchema.optional(), code: z.string().max(4000).optional(), actions: z.array(z.object({ t: z.number(), part: z.string(), props: benchPart.shape.props })).default([]) }),
  skill: z.enum(SKILLS).optional(),
})


// ── WeDo 2.0 steps (lib/wedo, components/wedo) ──────────────────────────

/** A task in the WeDo icon-block editor with its own simulator scene and automatic checks. */
const wedoCode = z.object({
  ...base,
  type: z.literal('wedo_code'),
  /** "debug": the start program has a mistake to find; "project": a bigger task at the end of a unit. */
  mode: z.enum(['code', 'debug', 'project']).default('code'),
  title: localized,
  task: localized,
  scene: wedoSceneSchema,
  /** Sensor events for the automatic check (the live run lets the child press the sensor buttons). */
  scenario: scenarioSchema.optional(),
  /** Blocks available under the editor. */
  palette: z.array(z.enum(WEDO_OPS)).min(1),
  start: wedoProgramSchema.default([]),
  checks: z.array(wedoCheckSchema).min(1),
  /** Ready hints from gentle to concrete; WeDo steps have no AI mentor (learners under 10). */
  hints: z.array(localized).min(1).max(3),
  /** A correct solution for tests and the "fewer blocks than us" achievement. Never sent to the browser. */
  reference: wedoProgramSchema,
  skill: z.enum(SKILLS).optional(),
})

/** "What will the robot do?": a read-only program, 2–3 answers; each answer says what it claims as checks. */
const wedoPredict = z.object({
  ...base,
  type: z.literal('wedo_predict'),
  title: localized,
  question: localized,
  scene: wedoSceneSchema,
  scenario: scenarioSchema.optional(),
  program: wedoProgramSchema,
  options: z
    .array(
      z.object({
        label: localized,
        illustration: z.enum(ILLUSTRATIONS).optional(),
        /** What this answer says happens, as WeDo checks: the simulation confirms the correct one (tests). */
        expect: z.array(wedoCheckSchema).min(1),
      }),
    )
    .min(2)
    .max(3),
  correct: z.number().int().nonnegative(),
  explanation: localized,
  skill: z.enum(SKILLS).optional(),
})

const matrixLab = z.object({ ...base, type: z.literal('matrix'), experiment: z.number().int().min(1).max(200) })
/** A physics experiment of the SPIKE Prime / WeDo 2.0 labs (lib/labs, components/labs). */
const lab = z.object({ ...base, type: z.literal('lab'), ...labStepFields, skill: z.enum(SKILLS).optional() })
export const stepSchema = z.union([matrixLab, theory, quiz, code, debug, project, predict, realRobot, build, widget, circuit, wedoCode, wedoPredict, lab])
export type LessonStep = z.infer<typeof stepSchema>
export type StepType = LessonStep['type']
export type CodeStep = Extract<LessonStep, { type: 'code' | 'debug' | 'project' }>
export type QuizStep = Extract<LessonStep, { type: 'quiz' }>
export type PredictStep = Extract<LessonStep, { type: 'predict' }>
export type WedoCodeStep = Extract<LessonStep, { type: 'wedo_code' }>
export type WedoPredictStep = Extract<LessonStep, { type: 'wedo_predict' }>
export type LabStep = Extract<LessonStep, { type: 'lab' }>
/** Step types of WeDo lessons (tests keep them apart from SPIKE lessons). */
export const WEDO_STEP_TYPES = ['theory', 'quiz', 'build', 'real_robot', 'widget', 'wedo_code', 'wedo_predict', 'lab'] as const

export const lessonSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    track: z.string(),
    unit: z.string(),
    title: localized,
    /** "Today you will teach the robot…" */
    goal: localized,
    /** "Now you can…" */
    summary: localized,
    /** Time on the screen, minutes. */
    minutes: z.number().int().min(3).max(15),
    /** Extra time with a real kit (building, testing on the table), minutes; the card shows both parts. */
    practiceMinutes: z.number().int().min(0).max(40).optional(),
    skills: z.array(z.enum(SKILLS)).min(1),
    /** Needs a real SPIKE Prime kit (otherwise everything runs in the simulator). */
    kit: z.boolean().default(false),
    steps: z.array(stepSchema).min(3).max(8),
  })
  .superRefine((lesson, ctx) => {
    const ids = lesson.steps.map((s) => s.id)
    const dupe = ids.find((id, i) => ids.indexOf(id) !== i)
    if (dupe) ctx.addIssue({ code: 'custom', message: `duplicate step id ${dupe}` })
    lesson.steps.forEach((s, i) => {
      if ((s.type === 'predict' || s.type === 'wedo_predict') && s.correct >= s.options.length)
        ctx.addIssue({ code: 'custom', path: ['steps', i, 'correct'], message: 'correct option out of range' })
      if (s.type === 'wedo_code')
        for (const message of wedoCheckIssues(s.scene, s.checks, s.scenario)) ctx.addIssue({ code: 'custom', path: ['steps', i, 'checks'], message })
      if (s.type === 'wedo_predict')
        s.options.forEach((o, j) => {
          for (const message of wedoCheckIssues(s.scene, o.expect, s.scenario)) ctx.addIssue({ code: 'custom', path: ['steps', i, 'options', j], message })
        })
      if (s.type === 'lab') for (const message of labIssues(s)) ctx.addIssue({ code: 'custom', path: ['steps', i], message })
      if (s.type === 'quiz' && s.kind === 'choice' && s.correct.some((c) => c >= s.options.length))
        ctx.addIssue({ code: 'custom', path: ['steps', i, 'correct'], message: 'correct option out of range' })
      if (s.type === 'quiz' && s.kind === 'fill')
        s.blanks.forEach((b, j) => {
          if (b.correct >= b.options.length) ctx.addIssue({ code: 'custom', path: ['steps', i, 'blanks', j], message: 'correct option out of range' })
          if (!s.code.includes(`[[${j}]]`)) ctx.addIssue({ code: 'custom', path: ['steps', i, 'code'], message: `gap [[${j}]] missing from the code` })
        })
      if (s.type === 'widget' && s.widget === 'strategy') {
        // Best points within the time limit (0/1 knapsack over seconds).
        const best = new Array<number>(s.seconds + 1).fill(0)
        for (const m of s.missions) for (let t = s.seconds; t >= m.seconds; t--) best[t] = Math.max(best[t], best[t - m.seconds] + m.points)
        if (best[s.seconds] < s.target) ctx.addIssue({ code: 'custom', path: ['steps', i], message: 'strategy target is unreachable in time' })
      }
      if (s.type === 'code' || s.type === 'debug' || s.type === 'project') {
        for (const [what, steps, fns] of [
          ['start', s.start, s.startFunctions],
          ['reference', s.reference ?? [], s.referenceFunctions],
        ] as const) {
          const problem = programIssue(steps, fns)
          if (problem) ctx.addIssue({ code: 'custom', path: ['steps', i, what], message: problem })
        }
        const zoneIds = new Set(s.field.zones.map((z) => z.id))
        const pointIds = new Set(s.field.points.map((p) => p.id))
        for (const c of s.checks) {
          if ((c.type === 'finishInZone' || c.type === 'waitInZone') && !zoneIds.has(c.zone))
            ctx.addIssue({ code: 'custom', path: ['steps', i], message: `unknown zone ${c.zone}` })
          if (c.type === 'passPoints')
            for (const p of c.points) if (!pointIds.has(p)) ctx.addIssue({ code: 'custom', path: ['steps', i], message: `unknown point ${p}` })
        }
      }
    })
  })
export type Lesson = z.infer<typeof lessonSchema>

/** A lab step is consistent: controls exist for every start value, checks name real answers, choices are valid. */
function labIssues(s: z.infer<typeof lab>): string[] {
  const out: string[] = []
  const controls = new Set(s.controls.map((c) => c.key))
  for (const k of Object.keys(s.start)) if (!controls.has(k)) out.push(`start value ${k} has no control`)
  const answers = new Map(s.answers.map((a) => [a.key, a]))
  for (const c of s.checks) {
    if ((c.type === 'answer' || c.type === 'marks') && !answers.has(c.key)) out.push(`check names unknown answer ${c.key}`)
    if (c.type === 'answer' && answers.get(c.key)?.kind === 'marks') out.push(`answer check on marks ${c.key}`)
    if (c.type === 'marks' && answers.get(c.key)?.kind !== 'marks') out.push(`marks check on ${c.key}`)
    if ((c.type === 'compare' || c.type === 'runs') && !controls.has(c.key)) out.push(`compare names unknown control ${c.key}`)
    if (c.type === 'explain' && !s.explain) out.push('explain check without a prompt')
    if ('variant' in c && c.variant !== undefined && c.variant >= (s.variants?.length ?? 1)) out.push('check variant out of range')
  }
  for (const a of s.answers) {
    if (a.kind === 'choice' && !a.options) out.push(`choice ${a.key} without options`)
    if (a.kind === 'marks' && !a.marks) out.push(`marks ${a.key} without marks`)
  }
  for (const c of s.controls) {
    if (c.kind === 'range' && (c.min === undefined || c.max === undefined || c.min >= c.max)) out.push(`range ${c.key} needs min < max`)
    if (c.kind === 'select' && !c.options) out.push(`select ${c.key} without options`)
  }
  if (s.variantLabels && s.variantLabels.length !== (s.variants?.length ?? 0)) out.push('variant labels do not match variants')
  if (s.program && s.program.lang === 'wedo') {
    try {
      JSON.parse(s.program.start)
    } catch {
      out.push('WeDo start program is not JSON')
    }
  }
  return out
}

// ── Course map (content/learn/course.json) ──────────────────────────────

export const TRACK_FAMILIES = ['spike', 'wedo', 'general', 'arduino', 'esp32', 'matrix'] as const
export type TrackFamily = (typeof TRACK_FAMILIES)[number]

const lessonRef = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: localized,
  /** Same as the lesson file's skills (checked in tests); planned lessons get their unit's skills. */
  skills: z.array(z.enum(SKILLS)).min(1),
  /** "ready" lessons have a content file; "todo" are planned. */
  status: z.enum(['ready', 'todo']),
  project: z.boolean().default(false),
  kit: z.boolean().default(false),
})

export const courseSchema = z.object({
  tracks: z.array(
    z.object({
      id: z.string().regex(/^[a-z0-9-]+$/),
      title: localized,
      description: localized,
      icon: z.string(),
      color: z.string(),
      /** Which kit the track teaches (the tab of the lessons page): LEGO SPIKE Prime, LEGO WeDo 2.0, Arduino, ESP32, or none ("AI from zero"). */
      family: z.enum(TRACK_FAMILIES).default('spike'),
      /** Recommended earlier tracks (can be skipped with a check test). */
      prerequisites: z.array(z.string()).default([]),
      /** Tracks recommended before this one (a hint on the card: the route, never a lock). */
      after: z.array(z.string()).optional(),
      /** The recommended route the track belongs to (a label in the catalog). */
      route: localized.optional(),
      /**
       * "base": the original route of the family. "advanced": a deeper module added later
       * (SPIKE Prime and WeDo 2.0 labs). Advanced WeDo tracks never count towards "WeDo finished",
       * so they cannot close SPIKE again for a learner who already finished the base route.
       */
      tier: z.enum(['base', 'advanced']).default('base'),
      units: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]+$/), title: localized, lessons: z.array(lessonRef).min(1) })).min(1),
    }),
  ),
})
export type Course = z.infer<typeof courseSchema>
export type CourseTrack = Course['tracks'][number]
export type CourseUnit = CourseTrack['units'][number]
export type LessonRef = CourseUnit['lessons'][number]
