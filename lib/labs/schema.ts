/**
 * The "lab" lesson step (SPIKE Prime and WeDo 2.0 experiments): a scene,
 * the controls a learner may change, optional program, answers, checks,
 * three hints from gentle to concrete, and for tests a reference attempt that
 * passes and a typical mistake that must fail. Server and tests only (zod).
 */

import { z } from 'zod'

import { SCENE_KINDS } from './scenes'

const localized = z.object({ ru: z.string().min(1), kk: z.string().min(1), en: z.string().min(1) })
const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/)
const value = z.union([z.number(), z.string(), z.boolean()])
const answerValue = z.union([z.number(), z.string(), z.array(z.number())])

export const UNITS = ['', 'ms', 's', 'mm', 'cm', 'm', 'cm/s', 'm/s', 'm/s2', 'deg', 'deg/s', 'rpm', 'N', 'N/mm', 'Nm', 'kg', 'g', 'J', 'W', 'pct', 'mG', 'teeth', 'Hz', 'holes', 'x', 'V', 'mV', 'mA', 'mA·s', 'uAh', 'mAh', 'mWh', 'Wh', 'h', 'us', 'B', 'kB', 'dBm', 'mm/s', 'ohm', 'px', 'rad', 'bps', 'code', 'm/s_', 'degC', 'bit', 'MHz'] as const

export const controlSchema = z.object({
  key,
  kind: z.enum(['range', 'select', 'toggle']),
  label: localized,
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  unit: z.enum(UNITS).default(''),
  options: z.array(z.object({ value: z.union([z.string(), z.number()]), label: localized })).min(2).max(12).optional(),
})

export const answerSchema = z.object({
  key,
  kind: z.enum(['number', 'choice', 'marks']),
  label: localized,
  unit: z.enum(UNITS).default(''),
  options: z.array(z.object({ value: z.string(), label: localized })).min(2).max(6).optional(),
  /** Marks on the time axis, in the order the check expects them. */
  marks: z.array(z.object({ id: key, label: localized })).min(1).max(4).optional(),
})

export const labCheckSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('metric'), metric: key, min: z.number().optional(), max: z.number().optional(), eq: value.optional(), variant: z.number().int().nonnegative().optional() }),
    z.object({ type: z.literal('match'), metric: key, truth: key, tol: z.number().nonnegative().optional(), variant: z.number().int().nonnegative().optional() }),
    z.object({ type: z.literal('answer'), key, truth: key, tol: z.number().nonnegative().optional(), rel: z.number().nonnegative().optional(), variant: z.number().int().nonnegative().optional() }),
    z.object({ type: z.literal('marks'), key, truth: key, tol: z.number().positive(), variant: z.number().int().nonnegative().optional() }),
    z.object({ type: z.literal('compare'), key, metric: key, expect: z.enum(['up', 'down', 'same', 'differ']) }),
    z.object({ type: z.literal('runs'), key, min: z.number().int().min(2) }),
    z.object({ type: z.literal('explain'), minWords: z.number().int().positive() }),
    z.object({ type: z.literal('noError') }),
  ])
  .and(z.object({ fail: localized.optional() }))

const attempt = z.object({
  config: z.record(z.string(), value).default({}),
  answers: z.record(z.string(), answerValue).default({}),
  history: z.array(z.record(z.string(), value)).default([]),
  explain: z.string().optional(),
})

export const labStepFields = {
  title: localized,
  task: localized,
  /** "explore" (first look), "experiment", "transfer" (new conditions), "project" (the module's engineering project). */
  mode: z.enum(['explore', 'experiment', 'transfer', 'project']).default('experiment'),
  scene: z.object({ kind: z.string().refine((k) => SCENE_KINDS.includes(k), 'unknown lab scene') }).passthrough(),
  variants: z.array(z.record(z.string(), z.unknown())).min(2).max(4).optional(),
  variantLabels: z.array(localized).optional(),
  seed: z.number().int().nonnegative().optional(),
  controls: z.array(controlSchema).max(12).default([]),
  /** Where the learner starts: a state in which the task is not solved yet. */
  start: z.record(z.string(), value).default({}),
  /** A program to write (SPIKE: teaching Python with the SPIKE 3 API; WeDo: icon blocks as JSON text). */
  program: z.object({ lang: z.enum(['python', 'wedo', 'arduino', 'esp32']), start: z.string().max(4000), palette: z.array(z.string()).optional(), note: localized.optional() }).optional(),
  /** A prediction asked before the first run (not graded, compared after the run with this metric or truth). */
  predict: z.object({ label: localized, unit: z.enum(UNITS).default(''), compare: key }).optional(),
  answers: z.array(answerSchema).max(4).default([]),
  checks: z.array(labCheckSchema).min(1),
  hints: z.array(localized).length(3),
  /** A written explanation the learner saves; graded by the learner or a teacher with this rubric. */
  explain: z.object({ prompt: localized, rubric: z.array(localized).min(2).max(4) }).optional(),
  /** A passing attempt (tests; never sent to the browser). */
  reference: attempt,
  /** The typical mistake of this task: must fail (tests; never sent to the browser). */
  wrong: attempt.extend({ why: localized }),
  /** Other passing attempts: another valid solution, a border case (tests; never sent to the browser). */
  alt: z.array(attempt).optional(),
  /** More typical mistakes that must fail (tests; never sent to the browser). */
  wrongs: z.array(attempt.extend({ why: localized })).optional(),
}
