/**
 * Builds the SPIKE Prime and WeDo 2.0 lab modules into lesson files and
 * course tracks:
 *
 *   npx tsx scripts/labs/build.ts            write everything
 *   npx tsx scripts/labs/build.ts --check    only verify (exit 1 on a problem)
 *
 * For every lab step it runs the reference attempt and the typical mistake
 * through the same runner and checker as the browser: the reference must
 * pass every check, the mistake must fail at least one. Answers written as
 * truth('…') are filled in from the reference run.
 */

import fs from 'node:fs'
import path from 'node:path'

import { type Attempt, evaluate, runVariant, variantCount } from '../../lib/labs/checks'
import type { Config } from '../../lib/labs/core'
import { lessonSchema } from '../../lib/learn/schema'
import type { AnswerSrc, AttemptSrc, LabSrc, ModuleSrc } from './lib'
import { MODULES } from './modules'
import { PREDICTIONS } from './modules/predictions'

const ROOT = path.join(__dirname, '..', '..')
const LESSONS = path.join(ROOT, 'content', 'learn', 'lessons')
const COURSE = path.join(ROOT, 'content', 'learn', 'course.json')
const MATRIX = path.join(ROOT, 'docs', 'labs-matrix.md')
const LEDGER = path.join(ROOT, 'docs', 'labs-ledger.md')
const checkOnly = process.argv.includes('--check')
/** `--only=G01,A02`: check just these modules (writing always builds everything). */
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean)
const NEW_FAMILIES = new Set(['general', 'arduino', 'esp32'])

import { lessonId } from './ids'
const unitIds = (m: ModuleSrc) => ['explore', 'experiment', 'apply'].map((u) => `${m.track}-${u}`)

const problems: string[] = []

function configOf(step: LabSrc, a: AttemptSrc): Config {
  return { ...(step.start ?? {}), ...(step.program ? { program: step.program.start } : {}), ...(a.config ?? {}) }
}

function resolve(step: LabSrc, a: AttemptSrc, where: string): Attempt {
  const config = configOf(step, a)
  const n = variantCount(step as never)
  const truths = Array.from({ length: n }, (_, v) => runVariant(step as never, config, v).truth)
  const answers: Attempt['answers'] = {}
  const put = (v: number, key: string, src: AnswerSrc) => {
    if (typeof src === 'object' && !Array.isArray(src)) {
      const t = truths[src.variant ?? v]?.[src.$truth]
      if (t === undefined) {
        problems.push(`${where}: no truth ${src.$truth}`)
        return
      }
      if (typeof t === 'number') answers[`${v}:${key}`] = Math.round(((t * (src.times ?? 1)) + (src.plus ?? 0)) * 1e4) / 1e4
      else if (Array.isArray(t)) answers[`${v}:${key}`] = t.map((x) => Math.round((x * (src.times ?? 1) + (src.plus ?? 0)) * 1e4) / 1e4)
      else answers[`${v}:${key}`] = String(t)
    } else answers[`${v}:${key}`] = src
  }
  for (const [k, src] of Object.entries(a.answers ?? {})) {
    // Plain answers apply to every variant unless answersV says otherwise.
    for (let v = 0; v < n; v++) put(v, k, src)
  }
  for (const [v, rec] of Object.entries(a.answersV ?? {})) for (const [k, src] of Object.entries(rec)) put(Number(v), k, src)
  const history = (a.history ?? []).map((h) => ({ ...configOf(step, { config: {} }), ...h }))
  return { config, answers, history: history.length ? history : [config], explain: a.explain }
}

function buildLab(raw: LabSrc, where: string) {
  const reference = resolve(raw, raw.reference, `${where} reference`)
  const { why, ...wrongSrc } = raw.wrong
  const wrong = resolve(raw, wrongSrc, `${where} wrong`)
  const core = { ...raw, controls: raw.controls ?? [], checks: raw.checks } as never
  const alts = (raw.alt ?? []).map((a, i) => resolve(raw, a, `${where} alt ${i + 1}`))
  const wrongs = (raw.wrongs ?? []).map((w, i) => {
    const { why: whyI, ...src } = w
    return { ...resolve(raw, src, `${where} wrong ${i + 2}`), why: whyI }
  })
  const ok = evaluate(core, reference)
  if (!ok.ok) problems.push(`${where}: reference fails ${JSON.stringify(ok.results.filter((r) => !r.ok).map((r) => ({ check: r.check, variant: r.variant, observed: r.observed, expected: r.expected, error: ok.runs[r.variant ?? 0]?.error })))}`)
  const bad = evaluate(core, wrong)
  if (bad.ok) problems.push(`${where}: the typical mistake passes`)
  alts.forEach((a, i) => {
    const r = evaluate(core, a)
    if (!r.ok) problems.push(`${where}: alternative ${i + 1} fails ${JSON.stringify(r.results.filter((x) => !x.ok).map((x) => ({ check: x.check, variant: x.variant, observed: x.observed, error: r.runs[x.variant ?? 0]?.error })))}`)
  })
  wrongs.forEach((w, i) => {
    if (evaluate(core, w).ok) problems.push(`${where}: mistake ${i + 2} passes`)
  })
  // Pressing “Run” on the starting state, with nothing answered, must not pass.
  const startConfig = configOf(raw, { config: {} })
  if (evaluate(core, { config: startConfig, answers: {}, history: [startConfig] }).ok) problems.push(`${where}: the untouched starting state passes`)
  const pack = (a: Attempt) => ({ config: a.config, answers: a.answers, history: a.history, ...(a.explain ? { explain: a.explain } : {}) })
  const { alt: _alt, wrongs: _wrongs, ...rest } = raw
  return {
    ...rest,
    reference: pack(reference),
    wrong: { ...pack(wrong), why },
    ...(alts.length ? { alt: alts.map(pack) } : {}),
    ...(wrongs.length ? { wrongs: wrongs.map((w) => ({ ...pack(w), why: w.why })) } : {}),
  }
}

function buildModule(m: ModuleSrc) {
  if (m.lessons.length !== 12) problems.push(`${m.code}: ${m.lessons.length} lessons, 12 expected`)
  const units = unitIds(m)
  const files: { id: string; json: unknown }[] = []
  m.lessons.forEach((l, i) => {
    const id = lessonId(m, i + 1)
    const firstLab = l.steps.findIndex((s) => (s as { type: string }).type === 'lab')
    const prediction = PREDICTIONS[`${m.code}-${i + 1}`]
    const steps = l.steps.map((s, k) => {
      const st = s as { type: string; id: string }
      if (st.type !== 'lab') return s
      const src = (k === firstLab && prediction ? { ...(s as LabSrc), predict: prediction } : s) as LabSrc & { type: 'lab' }
      return buildLab(src, `${id}/${st.id}`)
    })
    // Step 2 of the method: an observation or a prediction comes before the first experiment.
    const lab0 = steps[firstLab] as LabSrc | undefined
    const asked = l.steps.slice(0, Math.max(0, firstLab)).some((s) => ['quiz', 'predict', 'wedo_predict'].includes((s as { type: string }).type))
    if (lab0 && !asked && !lab0.predict && !(lab0.answers ?? []).length) problems.push(`${id}: no prediction or observation question before the first experiment`)
    if (lab0?.predict) {
      const run = runVariant(lab0 as never, configOf(lab0, { config: {} }), 0)
      const v = run.metrics[lab0.predict.compare] ?? run.truth[lab0.predict.compare]
      if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(`${id}: the prediction compares with ${lab0.predict.compare}, which the first run does not measure as a number`)
    }
    const lesson = { id, track: m.track, unit: units[Math.floor(i / 4)], minutes: l.minutes, practiceMinutes: l.practice, skills: l.skills, kit: l.kit ?? false, title: l.title, goal: l.goal, summary: l.summary, steps }
    const parsed = lessonSchema.safeParse(lesson)
    if (!parsed.success) problems.push(`${id}: ${parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`)
    const total = l.minutes + l.practice
    if (m.family === 'spike' && (total < 25 || total > 40)) problems.push(`${id}: ${total} min, SPIKE lessons take 25–40`)
    if (m.family === 'wedo' && (total < 15 || total > 25)) problems.push(`${id}: ${total} min, WeDo lessons take 15–25`)
    if (NEW_FAMILIES.has(m.family) && i < 11 && (total < 25 || total > 40)) problems.push(`${id}: ${total} min, lessons take 25–40`)
    if (NEW_FAMILIES.has(m.family) && i === 11 && (total < 35 || total > 55)) problems.push(`${id}: ${total} min, the project takes 35–55 (up to two sessions)`)
    if (NEW_FAMILIES.has(m.family) && i === 11 && !steps.some((s) => (s as LabSrc).mode === 'project' && (s as LabSrc).explain)) problems.push(`${id}: the project needs a project lab with a saved defence (explain)`)
    if (!steps.some((s) => (s as { type: string }).type === 'lab')) problems.push(`${id}: no lab step`)
    files.push({ id, json: lesson })
  })
  const track = {
    id: m.track,
    title: m.title,
    description: m.description,
    icon: m.icon,
    color: m.color,
    family: m.family,
    prerequisites: m.prerequisites,
    ...(m.after?.length ? { after: m.after } : {}),
    ...(m.route ? { route: m.route } : {}),
    tier: 'advanced',
    units: units.map((uid, u) => ({
      id: uid,
      title: m.units[u],
      lessons: m.lessons.slice(u * 4, u * 4 + 4).map((l, k) => ({
        id: lessonId(m, u * 4 + k + 1),
        title: l.title,
        skills: l.skills,
        status: 'ready',
        project: u * 4 + k + 1 === 12,
        kit: l.kit ?? false,
      })),
    })),
  }
  return { files, track }
}

function main() {
  const mods = only && checkOnly ? MODULES.filter((m) => only.includes(m.code)) : MODULES
  const built = mods.map(buildModule)
  // Route links: every `after` names a real track, and the links have no cycle.
  const known = new Set([...(JSON.parse(fs.readFileSync(COURSE, 'utf8')) as { tracks: { id: string }[] }).tracks.map((t) => t.id), ...MODULES.map((x) => x.track)])
  for (const m of MODULES) for (const a of m.after ?? []) if (!known.has(a)) problems.push(`${m.code}: after names an unknown track ${a}`)
  const next = new Map(MODULES.map((x) => [x.track, x.after ?? []]))
  const state = new Map<string, number>()
  const visit = (id: string, trail: string[]): void => {
    if (state.get(id) === 2) return
    if (state.get(id) === 1) return void problems.push(`route cycle: ${[...trail, id].join(' → ')}`)
    state.set(id, 1)
    for (const a of next.get(id) ?? []) visit(a, [...trail, id])
    state.set(id, 2)
  }
  for (const m of MODULES) visit(m.track, [])
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exit(1)
  }
  const lessons = built.flatMap((b) => b.files)
  console.log(`${mods.length} modules, ${lessons.length} lessons, ${lessons.reduce((n, l) => n + ((l.json as { steps: { type: string }[] }).steps.filter((s) => s.type === 'lab').length), 0)} lab steps: references pass, mistakes fail.`)
  if (checkOnly) return

  for (const l of lessons) fs.writeFileSync(path.join(LESSONS, `${l.id}.json`), `${JSON.stringify(l.json, null, 2)}\n`)

  // Course: every family's advanced modules right after the family's base route
  // (advanced WeDo before "start", advanced SPIKE after the base SPIKE route, AI after "AI from zero" …).
  const course = JSON.parse(fs.readFileSync(COURSE, 'utf8')) as { tracks: { id: string; family: string; tier?: string }[] }
  const base = course.tracks.filter((t) => t.tier !== 'advanced')
  const out: unknown[] = []
  const families = [...new Set(built.map((b) => b.track.family))]
  const last = new Map(families.map((f) => [f, Math.max(...base.map((t, i) => (t.family === f ? i : -1)))]))
  base.forEach((t, i) => {
    out.push(t)
    for (const f of families) if (last.get(f) === i) out.push(...built.filter((b) => b.track.family === f).map((b) => b.track))
  })
  fs.writeFileSync(COURSE, `${JSON.stringify({ ...course, tracks: out }, null, 2)}\n`)
  const all = built.map((b, i) => ({ m: MODULES[i], files: b.files }))
  fs.writeFileSync(MATRIX, matrix(all.filter((x) => !NEW_FAMILIES.has(x.m.family))))
  fs.writeFileSync(LEDGER, ledger(all.filter((x) => NEW_FAMILIES.has(x.m.family))))
  console.log(`Wrote ${lessons.length} lessons, ${built.length} tracks, ${path.relative(ROOT, MATRIX)}.`)
}

/** The execution table: one row per lesson (spec: 192 rows). */
function matrix(mods: { m: ModuleSrc; files: { id: string; json: unknown }[] }[]): string {
  const rows: string[] = []
  for (const { m, files } of mods)
    for (const f of files) {
      const l = f.json as { title: { ru: string }; goal: { ru: string }; minutes: number; practiceMinutes: number; steps: { type: string; id: string; scene?: { kind: string }; checks?: { type: string }[]; variants?: unknown[] }[] }
      const labs = l.steps.filter((s) => s.type === 'lab')
      const kinds = [...new Set(labs.map((s) => s.scene!.kind))].join(', ')
      const checks = [...new Set(labs.flatMap((s) => s.checks!.map((c) => c.type)))].join(', ')
      const variants = Math.max(1, ...labs.map((s) => s.variants?.length ?? 1))
      rows.push(`| ${f.id} | ${m.code} | ${l.title.ru} | ${l.goal.ru.replace(/\|/g, '/')} | ${kinds} | ${checks} | ${variants} | ${l.minutes}+${l.practiceMinutes} | ru kk en | tests/labs-lessons.test.ts |`)
    }
  return [
    '# Лабораторные модули SPIKE Prime и WeDo 2.0 — таблица выполнения',
    '',
    'Создаётся скриптом `npx tsx scripts/labs/build.ts` из `scripts/labs/modules/*`. Каждая строка — готовый урок с файлом в `content/learn/lessons/`.',
    'Эталонная и ошибочная попытки каждого опыта прогоняются тем же исполнителем и проверкой, что и в браузере (тест `tests/labs-lessons.test.ts`).',
    'Время: «экран + практикум» в минутах.',
    '',
    '## Модули',
    '',
    '| Код | Трек | Название | Симулятор | Проект: должно пройти | Проект: проверка должна заметить |',
    '|---|---|---|---|---|---|',
    ...mods.map(({ m }) => `| ${m.code} | ${m.track} | ${m.title.ru} | ${m.sim} | ${m.project.pass} | ${m.project.catch} |`),
    '',
    '## Уроки',
    '',
    '| ID | Модуль | Урок | Измеримая цель | Сцена | Проверки | Условий | Минут | Языки | Тест |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n')
}


const FAMILY_RU: Record<string, string> = { general: 'Общие · ИИ и вайбкодинг', arduino: 'Arduino Uno', esp32: 'ESP32' }

/**
 * The checkable ledger of the AI, Arduino and ESP32 modules (docs/labs-ledger.md): one row per
 * lesson, generated from the lesson data and the scenarios the build just ran.
 */
function ledger(mods: { m: ModuleSrc; files: { id: string; json: unknown }[] }[]): string {
  type Lab = { type: string; id: string; mode?: string; scene: { kind: string }; program?: { lang: string }; controls?: { key: string }[]; variants?: unknown[]; checks: { type: string; metric?: string; key?: string }[]; wrong: { why: { ru: string } }; alt?: unknown[]; wrongs?: unknown[] }
  const rows: string[] = []
  let scenarios = 0
  for (const { m, files } of mods)
    for (const f of files) {
      const l = f.json as { title: { ru: string }; goal: { ru: string }; minutes: number; practiceMinutes: number; steps: Lab[] }
      const labs = l.steps.filter((s) => s.type === 'lab')
      const practice = [...new Set(labs.map((s) => `${s.scene.kind}${s.program ? `+${s.program.lang}` : ''}`))].join(', ')
      const params = [...new Set(labs.flatMap((s) => (s.controls ?? []).map((c) => c.key)))].join(', ') || '—'
      const variants = Math.max(1, ...labs.map((s) => s.variants?.length ?? 1))
      const success = [...new Set(labs.flatMap((s) => s.checks.map((c) => `${c.type}${c.metric ? `:${c.metric}` : c.key ? `:${c.key}` : ''}`)))].join(', ')
      const n = labs.reduce((k, s) => k + 2 + (s.alt?.length ?? 0) + (s.wrongs?.length ?? 0), 0)
      scenarios += n
      const quizzes = l.steps.filter((s) => s.type === 'quiz').length
      rows.push(`| ${f.id} | ${m.family} | ${m.code} | ${l.title.ru} | ${l.goal.ru.replace(/\|/g, '/')} | ${practice}; квизов ${quizzes} | content/learn/lessons/${f.id}.json | ${params}; условий ${variants} | ${success} | ${labs[0]?.wrong.why.ru.replace(/\|/g, '/') ?? '—'} | ru kk en | ${n} сценариев: эталон ✓, ошибки ✗ |`)
    }
  return [
    '# Ведомость модулей «ИИ и вайбкодинг», Arduino и ESP32',
    '',
    'Создаётся скриптом `npx tsx scripts/labs/build.ts` из `scripts/labs/modules/*`; руками не правится.',
    'Каждая строка — готовый урок с файлом в `content/learn/lessons/`. Для каждого опыта эталонная попытка проходит, типичные ошибки и нетронутое начальное состояние не проходят;',
    'проверку выполняют тот же исполнитель и та же оценка, что и в браузере (`tests/labs-lessons.test.ts`, `tests/labs-ai-electronics.test.ts`).',
    `Всего модулей ${mods.length}, уроков ${rows.length}, объективных сценариев ${scenarios}. Время: «экран + практикум» в минутах.`,
    '',
    '## Модули',
    '',
    '| Код | Вкладка | Трек | Название | Рекомендуется после | Симулятор | Проект: должно пройти | Проект: проверка должна заметить |',
    '|---|---|---|---|---|---|---|---|',
    ...mods.map(({ m }) => `| ${m.code} | ${FAMILY_RU[m.family] ?? m.family} | ${m.track} | ${m.title.ru} | ${(m.after ?? []).join(', ') || '—'} | ${m.sim} | ${m.project.pass} | ${m.project.catch} |`),
    '',
    '## Уроки',
    '',
    '| ID | Семья | Модуль | Урок | Учебная цель | Вид практики | Файл | Параметры опыта | Условия успеха | Ошибочный пример | Локали | Проверка |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n')
}

main()
