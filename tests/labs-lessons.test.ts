/**
 * Every lab step of every lesson: the reference attempt passes all checks
 * and the typical mistake fails at least one — through the same runner and
 * checker the browser uses. Two scenarios per lab step (≥ 384 in all for
 * the 192 lessons). Also: the hidden parts never reach the browser, every
 * lesson has a lab, texts exist in three languages.
 */

import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { type Attempt, evaluate } from '@/lib/labs/checks'
import { readLesson, toClientLesson } from '@/lib/learn/content'
import { COURSE } from '@/lib/learn/course'

/** Families of the AI, Arduino and ESP32 lab modules (lesson 12 is a project of 35–55 minutes). */
const NEW_FAMILIES = new Set(['general', 'arduino', 'esp32'])

const DIR = path.join(__dirname, '..', 'content', 'learn', 'lessons')
const advanced = new Set(COURSE.tracks.filter((t) => t.tier === 'advanced').map((t) => t.id))
const files = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace('.json', ''))
  .filter((id) => {
    const l = readLesson(id)
    return l && (advanced.has(l.track) || l.steps.some((s) => s.type === 'lab'))
  })

type LabStepT = Extract<NonNullable<ReturnType<typeof readLesson>>['steps'][number], { type: 'lab' }>

const attemptOf = (a: LabStepT['reference']): Attempt => ({ config: a.config, answers: a.answers as Attempt['answers'], history: a.history.length ? a.history : [a.config], explain: a.explain })

describe('lab lessons exist', () => {
  it('192 SPIKE/WeDo lessons plus 12 per AI, Arduino and ESP32 module, each with a lab step', () => {
    const ids = COURSE.tracks.filter((t) => t.tier === 'advanced').flatMap((t) => t.units.flatMap((u) => u.lessons.map((l) => l.id)))
    for (const t of COURSE.tracks.filter((x) => x.tier === 'advanced')) expect(t.units.flatMap((u) => u.lessons), t.id).toHaveLength(12)
    const fresh = COURSE.tracks.filter((t) => t.tier === 'advanced' && NEW_FAMILIES.has(t.family)).length
    expect(ids.length).toBe(192 + 12 * fresh)
    for (const id of ids) expect(readLesson(id)?.steps.some((s) => s.type === 'lab'), id).toBe(true)
  })
})

describe.each(files)('lab lesson %s', (id) => {
  const lesson = readLesson(id)!
  const labs = lesson.steps.filter((s): s is LabStepT => s.type === 'lab')

  it.each(labs.map((s) => [s.id, s] as const))('%s: the reference passes, the typical mistake fails', (_, step) => {
    const ok = evaluate(step, attemptOf(step.reference))
    expect(ok.results.filter((r) => !r.ok).map((r) => ({ check: r.check, variant: r.variant, observed: r.observed })), 'reference').toEqual([])
    expect(ok.runs.every((r) => !r.error), 'reference runs without errors').toBe(true)
    const bad = evaluate(step, attemptOf(step.wrong))
    expect(bad.ok, `mistake “${step.wrong.why.en}” must fail`).toBe(false)
  })

  it('keeps references, mistakes and hidden facts out of the browser', () => {
    const client = JSON.stringify(toClientLesson(lesson))
    expect(client).not.toContain('"reference"')
    expect(client).not.toContain('"wrong"')
  })

  it('times are honest: screen and hands-on minutes within the module limits', () => {
    const total = lesson.minutes + (lesson.practiceMinutes ?? 0)
    const family = COURSE.tracks.find((t) => t.id === lesson.track)?.family ?? ''
    const wedo = family === 'wedo'
    const project = NEW_FAMILIES.has(family) && /-12$/.test(lesson.id)
    if (advanced.has(lesson.track)) {
      expect(lesson.practiceMinutes, 'practice minutes are given').toBeGreaterThan(0)
      if (wedo) expect(total).toBeGreaterThanOrEqual(15), expect(total).toBeLessThanOrEqual(25)
      else if (project) expect(total).toBeGreaterThanOrEqual(35), expect(total).toBeLessThanOrEqual(55)
      else expect(total).toBeGreaterThanOrEqual(25), expect(total).toBeLessThanOrEqual(40)
    }
  })

  it('every lab step has three hints and a hint for the mistake in three languages', () => {
    for (const s of labs) {
      expect(s.hints).toHaveLength(3)
      for (const h of [...s.hints, s.wrong.why, s.title, s.task]) for (const lang of ['ru', 'kk', 'en'] as const) expect(h[lang].trim().length, `${s.id} ${lang}`).toBeGreaterThan(0)
    }
  })
})
