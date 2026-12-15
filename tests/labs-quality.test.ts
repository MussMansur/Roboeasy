/**
 * Method and text quality of the 192 SPIKE / WeDo lab lessons, checked on
 * the lesson files themselves:
 *  - every text exists in RU, KK and EN; KK and EN are not copies of RU;
 *    no unfilled tokens; no long explanation repeated across lessons;
 *    WeDo sentences stay short for a 6–9 year old;
 *  - the lesson follows the method: a story first, an observation or a
 *    prediction before the first experiment, a transfer to new conditions,
 *    mini-tests in lessons 4 and 8, a project in lesson 12;
 *  - pressing “Run” on the untouched starting state never passes a lab.
 */

import { describe, expect, it } from 'vitest'

import { type Attempt, evaluate } from '@/lib/labs/checks'
import { COURSE } from '@/lib/learn/course'
import { readLesson } from '@/lib/learn/content'

type L3 = { ru: string; kk: string; en: string }
const isL3 = (o: unknown): o is L3 => !!o && typeof o === 'object' && !Array.isArray(o) && ['ru', 'kk', 'en'].every((k) => typeof (o as Record<string, unknown>)[k] === 'string') && Object.keys(o).length === 3

function texts(o: unknown, path = ''): { path: string; t: L3 }[] {
  if (isL3(o)) return [{ path, t: o }]
  if (Array.isArray(o)) return o.flatMap((x, i) => texts(x, `${path}[${i}]`))
  if (o && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => (k === 'reference' || k === 'wrong' ? [] : texts(v, `${path}.${k}`)))
  return []
}

const cyrWords = (s: string) => (s.match(/[а-яёәғқңөұүһі]{3,}/gi) ?? []).length
const tracks = COURSE.tracks.filter((t) => /^(spike|wedo)-lab-s?\w*$/.test(t.id) && t.tier === 'advanced')
const lessons = tracks.flatMap((t) => t.units.flatMap((u) => u.lessons).map((l, i) => ({ id: l.id, n: i + 1, family: t.family, lesson: readLesson(l.id)! })))

describe('lab lesson texts', () => {
  it('covers all 192 lessons', () => {
    expect(lessons).toHaveLength(192)
    expect(lessons.every((l) => l.lesson)).toBe(true)
  })

  it.each(lessons.map((l) => [l.id, l] as const))('%s: three languages, no copies, no tokens, short WeDo sentences', (_, { lesson, family }) => {
    for (const { path, t } of texts(lesson)) {
      for (const lang of ['ru', 'kk', 'en'] as const) {
        expect(t[lang].trim(), `${path} ${lang} is empty`).not.toBe('')
        expect(t[lang], `${path} ${lang} has an unfilled token`).not.toMatch(/\{[a-zA-Z_]+\}|\bundefined\b|\bNaN\b|\bTODO\b|\bnull\b/)
      }
      // Short labels, numbers and loanwords (датчик, мотор, секунд) are the same in Kazakh; real sentences are not.
      if (cyrWords(t.ru) > 2) expect(t.kk, `${path}: the Kazakh text is a copy of the Russian`).not.toBe(t.ru)
      expect(cyrWords(t.en), `${path}: Cyrillic in the English text “${t.en}”`).toBe(0)
      if (family === 'wedo' && !path.endsWith('.start'))
        for (const sentence of t.ru.split(/(?<=[.!?])\s+/)) expect(sentence.split(/\s+/).length, `${path}: a long sentence for a child: “${sentence}”`).toBeLessThanOrEqual(16)
    }
  })

  it('no long explanation is repeated in more than two lessons', () => {
    const where = new Map<string, Set<string>>()
    for (const { id, lesson } of lessons) for (const { t } of texts(lesson)) if (t.ru.length >= 80) where.set(t.ru, (where.get(t.ru) ?? new Set()).add(id))
    const repeated = [...where].filter(([, ids]) => ids.size > 2).map(([t, ids]) => `${[...ids].join(', ')}: ${t.slice(0, 60)}`)
    expect(repeated).toEqual([])
  })
})

describe('lab lesson method', () => {
  it.each(lessons.map((l) => [l.id, l] as const))('%s: story, prediction, experiment, transfer', (_, { lesson, n }) => {
    const steps = lesson.steps
    const ids = steps.map((s) => s.id)
    expect(new Set(ids).size, 'step ids are unique').toBe(ids.length)
    expect(steps[0].type, 'the lesson opens with the story and the goal').toBe('theory')

    const first = steps.findIndex((s) => s.type === 'lab')
    expect(first).toBeGreaterThan(0)
    const lab0 = steps[first] as Extract<(typeof steps)[number], { type: 'lab' }>
    const asked = steps.slice(0, first).some((s) => s.type === 'quiz')
    expect(asked || !!lab0.predict || lab0.answers.length > 0, 'an observation or a prediction comes before the first experiment').toBe(true)

    const labs = steps.filter((s): s is typeof lab0 => s.type === 'lab')
    expect(labs.some((s) => s.mode === 'transfer' || s.mode === 'project' || (s.variants?.length ?? 0) >= 2), 'a transfer to new conditions').toBe(true)
    if (n === 4 || n === 8) expect(ids, 'lessons 4 and 8 end with a mini-test').toContain('mini-test')
    if (n === 12) expect(labs.some((s) => s.mode === 'project'), 'lesson 12 is a project').toBe(true)

    for (const s of steps) if (s.type === 'quiz' && s.kind === 'choice') expect(new Set(s.options.map((o) => o.ru)).size, `${s.id}: options differ`).toBe(s.options.length)
  })

  it.each(lessons.map((l) => [l.id, l] as const))('%s: “Run” on the untouched start does not pass', (_, { lesson }) => {
    for (const s of lesson.steps) {
      if (s.type !== 'lab') continue
      const config = { ...(s.start ?? {}), ...(s.program ? { program: s.program.start } : {}) } as Attempt['config']
      expect(evaluate(s, { config, answers: {}, history: [config] }).ok, s.id).toBe(false)
    }
  })
})
