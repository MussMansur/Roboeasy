/**
 * Authoring helpers for the SPIKE Prime and WeDo 2.0 lab modules
 * (scripts/labs/modules/*). A module is 12 lessons in three units; each
 * lesson is plain data validated by the same schema as hand-written lessons.
 *
 * Reference answers may name a hidden fact of the run instead of a number
 * (`truth('passes')`): the builder runs the reference attempt and writes
 * the value in, so a lesson never carries a hand-computed answer that could
 * drift from the model.
 */

import type { Skill } from '../../lib/learn/skills'

export type L3 = { ru: string; kk: string; en: string }
export const L = (ru: string, kk: string, en: string): L3 => ({ ru, kk, en })

/** A placeholder for a value read from the reference run's truth (optionally shifted, for wrong attempts). */
export interface TruthRef {
  $truth: string
  plus?: number
  times?: number
  variant?: number
}
export const truth = (key: string, opts: { plus?: number; times?: number; variant?: number } = {}): TruthRef => ({ $truth: key, ...opts })

export type AnswerSrc = number | string | number[] | TruthRef

export interface AttemptSrc {
  config?: Record<string, number | string | boolean>
  /** Answers by key; `answersV` for variants other than 0. */
  answers?: Record<string, AnswerSrc>
  answersV?: Record<number, Record<string, AnswerSrc>>
  history?: Record<string, number | string | boolean>[]
  explain?: string
}

export interface LabSrc {
  id: string
  title: L3
  task: L3
  mode?: 'explore' | 'experiment' | 'transfer' | 'project'
  scene: { kind: string } & Record<string, unknown>
  variants?: Record<string, unknown>[]
  variantLabels?: L3[]
  seed?: number
  controls?: unknown[]
  start?: Record<string, number | string | boolean>
  program?: { lang: 'python' | 'wedo' | 'arduino' | 'esp32'; start: string; palette?: string[]; note?: L3 }
  predict?: { label: L3; unit?: string; compare: string }
  answers?: unknown[]
  checks: unknown[]
  hints: [L3, L3, L3]
  explain?: { prompt: L3; rubric: L3[] }
  reference: AttemptSrc
  wrong: AttemptSrc & { why: L3 }
  /** More attempts that must pass (another valid solution, a border case); tests only. */
  alt?: AttemptSrc[]
  /** More typical mistakes that must fail (the second likely mistake); tests only. */
  wrongs?: (AttemptSrc & { why: L3 })[]
  skill?: Skill
}

export interface LessonSrc {
  title: L3
  goal: L3
  summary: L3
  minutes: number
  practice: number
  skills: Skill[]
  kit?: boolean
  steps: unknown[]
}

export interface ModuleSrc {
  code: string
  family: 'spike' | 'wedo' | 'general' | 'arduino' | 'esp32'
  track: string
  /** Tracks recommended before this one (a hint on the card, never a lock). */
  after?: string[]
  /** Recommended route this module belongs to (shown in the catalog). */
  route?: L3
  icon: string
  color: string
  title: L3
  description: L3
  prerequisites: string[]
  units: [L3, L3, L3]
  /** What the module needs from the simulator, for the matrix document. */
  sim: string
  /** The project's acceptance: what passes and the mistake the check must catch. */
  project: { pass: string; catch: string }
  lessons: LessonSrc[]
}

// ── Steps ────────────────────────────────────────────────────────────────

export const theory = (id: string, title: L3, body: L3, extra: Record<string, unknown> = {}) => ({ id, type: 'theory', title, body, ...extra })

export const choice = (id: string, question: L3, options: L3[], correct: number | number[], explanation: L3, skill?: Skill) => ({
  id,
  type: 'quiz',
  kind: 'choice',
  question,
  options,
  correct: Array.isArray(correct) ? correct : [correct],
  explanation,
  ...(skill ? { skill } : {}),
})

export const numberQuiz = (id: string, question: L3, answer: number, tolerance: number, unit: L3 | undefined, explanation: L3, skill?: Skill) => ({
  id,
  type: 'quiz',
  kind: 'number',
  question,
  answer,
  tolerance,
  ...(unit ? { unit } : {}),
  explanation,
  ...(skill ? { skill } : {}),
})

export const order = (id: string, question: L3, items: L3[], explanation: L3, skill?: Skill) => ({ id, type: 'quiz', kind: 'order', question, items, explanation, ...(skill ? { skill } : {}) })

export const match = (id: string, question: L3, pairs: { left: L3; right: L3 }[], explanation: L3, skill?: Skill) => ({ id, type: 'quiz', kind: 'match', question, pairs, explanation, ...(skill ? { skill } : {}) })

export const lab = (s: LabSrc) => ({ type: 'lab', ...s })

// ── Controls and answers ─────────────────────────────────────────────────

export const range = (key: string, label: L3, min: number, max: number, step: number, unit = '') => ({ key, kind: 'range', label, min, max, step, unit })
export const select = (key: string, label: L3, options: { value: string | number; label: L3 }[], unit = '') => ({ key, kind: 'select', label, options, unit })
export const toggle = (key: string, label: L3) => ({ key, kind: 'toggle', label })

export const numAnswer = (key: string, label: L3, unit = '') => ({ key, kind: 'number', label, unit })
export const choiceAnswer = (key: string, label: L3, options: { value: string; label: L3 }[]) => ({ key, kind: 'choice', label, options })
export const marksAnswer = (key: string, label: L3, marks: { id: string; label: L3 }[]) => ({ key, kind: 'marks', label, marks })

/** Yes / no as a choice. */
export const YES_NO = [
  { value: 'yes', label: L('да', 'иә', 'yes') },
  { value: 'no', label: L('нет', 'жоқ', 'no') },
]

// ── Checks ───────────────────────────────────────────────────────────────

type Fail = { fail?: L3 }
export const metric = (m: string, o: { min?: number; max?: number; eq?: number | string | boolean; variant?: number } & Fail) => ({ type: 'metric', metric: m, ...o })
export const matchTruth = (m: string, t: string, o: { tol?: number; variant?: number } & Fail = {}) => ({ type: 'match', metric: m, truth: t, ...o })
export const answerIs = (key: string, t: string, o: { tol?: number; rel?: number; variant?: number } & Fail = {}) => ({ type: 'answer', key, truth: t, ...o })
export const marksAt = (key: string, t: string, tol: number, o: { variant?: number } & Fail = {}) => ({ type: 'marks', key, truth: t, tol, ...o })
export const compare = (key: string, m: string, expect: 'up' | 'down' | 'same' | 'differ', o: Fail = {}) => ({ type: 'compare', key, metric: m, expect, ...o })
export const runs = (key: string, min: number, o: Fail = {}) => ({ type: 'runs', key, min, ...o })
export const explainCheck = (minWords: number) => ({ type: 'explain', minWords })
export const noError = (o: Fail = {}) => ({ type: 'noError', ...o })

// ── WeDo programs ────────────────────────────────────────────────────────

export const wedo = (steps: unknown[]) => JSON.stringify(steps)
export const W = {
  near: { op: 'wait_motion', event: 'near' },
  far: { op: 'wait_motion', event: 'far' },
  change: { op: 'wait_motion', event: 'change' },
  add: (value = 1) => ({ op: 'display_add', value }),
  show: (value: string | number) => ({ op: 'display', kind: typeof value === 'number' ? 'number' : 'text', value: String(value) }),
  sound: (sound = 1) => ({ op: 'sound', sound }),
  light: (color: string) => ({ op: 'light', color }),
  wait: (seconds: number) => ({ op: 'wait', seconds }),
  on: { op: 'motor_on' },
  off: { op: 'motor_off' },
  onFor: (seconds: number) => ({ op: 'motor_on_for', seconds }),
  power: (power: number) => ({ op: 'motor_power', power }),
  dir: (dir: 'this' | 'that') => ({ op: 'motor_direction', dir }),
  tilt: (state: string) => ({ op: 'wait_tilt', state }),
  repeat: (times: number | 'forever', steps: unknown[]) => ({ op: 'repeat', times, steps }),
}
