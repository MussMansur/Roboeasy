/**
 * The learner's last attempt of a lab step, kept in this browser: settings,
 * program, answers, the last runs' settings (not their telemetry), the
 * explanation and self-assessment. A few kilobytes per step; saved after a
 * run, a check or an edit, never every frame. Step completion itself goes
 * through the normal progress events (lib/learn/store), not through here.
 *
 * Reading is defensive: an unknown version or a broken value is dropped
 * (the step starts from its starting build) and reported as "old".
 */

import * as z from 'zod/mini'

export const ATTEMPT_VERSION = 1
const PREFIX = 'roboeasy.lab.'
const MAX_HISTORY = 8
const MAX_BYTES = 24_000

const value = z.union([z.number(), z.string(), z.boolean()])
const attemptSchema = z.object({
  v: z.literal(ATTEMPT_VERSION),
  config: z.record(z.string(), value),
  answers: z.record(z.string(), z.union([z.number(), z.string(), z.array(z.number())])),
  history: z.array(z.record(z.string(), value)),
  explain: z.optional(z.string()),
  rubric: z.optional(z.array(z.boolean())),
  predict: z.optional(z.number()),
  hints: z.optional(z.number()),
  inputs: z.optional(z.array(z.object({ tick: z.number(), kind: z.string(), value: z.optional(z.number()) }))),
  passed: z.optional(z.boolean()),
  at: z.number(),
})
export type SavedAttempt = z.infer<typeof attemptSchema>

export const attemptKey = (lesson: string, step: string) => `${PREFIX}${lesson}.${step}`

export type LoadResult = { kind: 'none' } | { kind: 'ok'; attempt: SavedAttempt } | { kind: 'old' }

export function loadAttempt(lesson: string, step: string, storage: Pick<Storage, 'getItem'> | null = safeStorage()): LoadResult {
  if (!storage) return { kind: 'none' }
  let raw: string | null = null
  try {
    raw = storage.getItem(attemptKey(lesson, step))
  } catch {
    return { kind: 'none' }
  }
  if (!raw) return { kind: 'none' }
  try {
    const parsed = attemptSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) return { kind: 'old' }
    const finite = (x: unknown) => typeof x !== 'number' || Number.isFinite(x)
    const a = parsed.data
    if (!Object.values(a.config).every(finite) || !Object.values(a.answers).every((v) => (Array.isArray(v) ? v.every(finite) : finite(v)))) return { kind: 'old' }
    return { kind: 'ok', attempt: a }
  } catch {
    return { kind: 'old' }
  }
}

/** Saves; false when the browser refuses (quota, private mode) — the step keeps working. */
export function saveAttempt(lesson: string, step: string, a: Omit<SavedAttempt, 'v' | 'at'>, storage: Pick<Storage, 'setItem'> | null = safeStorage(), now = Date.now()): boolean {
  if (!storage) return false
  const clean: SavedAttempt = {
    ...a,
    v: ATTEMPT_VERSION,
    history: a.history.slice(-MAX_HISTORY),
    explain: a.explain?.slice(0, 2000),
    inputs: a.inputs?.slice(0, 200),
    config: Object.fromEntries(Object.entries(a.config).filter(([, x]) => typeof x !== 'number' || Number.isFinite(x))),
    at: now,
  }
  let json = JSON.stringify(clean)
  if (json.length > MAX_BYTES) json = JSON.stringify({ ...clean, history: clean.history.slice(-2) })
  try {
    storage.setItem(attemptKey(lesson, step), json)
    return true
  } catch {
    return false
  }
}

export function deleteAttempt(lesson: string, step: string, storage: Pick<Storage, 'removeItem'> | null = safeStorage()) {
  try {
    storage?.removeItem(attemptKey(lesson, step))
  } catch {
    /* nothing to do */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}
