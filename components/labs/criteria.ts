/** Human texts of lab checks: shown before the start ("how to check yourself") and in the result. */

import type { AnswerValue, CheckResult, LabCheck } from '@/lib/labs/checks'
import type { Value } from '@/lib/labs/core'
import { type Lang, type LabsText, fmt, unitText } from '@/lib/i18n/labs'
import { SCENE_TEXT } from '@/lib/i18n/labs-scenes'
import type { ClientStep } from '@/lib/learn/content'

export type LabData = Extract<ClientStep, { type: 'lab' }>

const fill = (s: string, p: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? ''))

export function metricValue(kind: string, metric: string, v: Value | AnswerValue | null | undefined, lang: Lang, tx: LabsText): string {
  if (v === null || v === undefined) return '—'
  const m = SCENE_TEXT[kind]?.metrics[metric]
  if (typeof v === 'boolean') return m?.values?.[String(v)]?.[lang] ?? (v ? tx.trueText : tx.falseText)
  if (typeof v === 'string') return m?.values?.[v]?.[lang] ?? v
  if (Array.isArray(v)) return v.map((x) => fmt(x, lang, 2)).join('; ')
  return `${fmt(v, lang, m?.digits ?? 2)}${m?.unit ? ` ${unitText(m.unit, lang)}` : ''}`
}

export function criterionText(check: LabCheck, step: LabData, lang: Lang, tx: LabsText): string {
  const kind = step.scene.kind
  const label = (metric: string) => SCENE_TEXT[kind]?.metrics[metric]?.label[lang] ?? metric
  const control = (key: string) => step.controls.find((c) => c.key === key)?.label[lang] ?? key
  const answer = (key: string) => step.answers.find((a) => a.key === key)
  switch (check.type) {
    case 'metric': {
      const m = SCENE_TEXT[kind]?.metrics[check.metric]
      const u = m?.unit ? ` ${unitText(m.unit, lang)}` : ''
      if (check.eq !== undefined) return `${label(check.metric)}: ${metricValue(kind, check.metric, check.eq, lang, tx)}`
      if (check.min !== undefined && check.max !== undefined) return `${label(check.metric)}: ${fmt(check.min, lang, 2)} … ${fmt(check.max, lang, 2)}${u}`
      if (check.max !== undefined) return `${label(check.metric)}: ≤ ${fmt(check.max, lang, 2)}${u}`
      if (check.min !== undefined) return `${label(check.metric)}: ≥ ${fmt(check.min, lang, 2)}${u}`
      return label(check.metric)
    }
    case 'match': {
      const m = SCENE_TEXT[kind]?.metrics[check.metric]
      const tol = check.tol ? `${fmt(check.tol, lang, 2)}${m?.unit ? ` ${unitText(m.unit, lang)}` : ''}` : ''
      return fill(tol ? tx.criteriaMatchTol : tx.criteriaMatch, { label: label(check.metric), truth: SCENE_TEXT[kind]?.truths?.[check.truth]?.[lang] ?? check.truth, tol })
    }
    case 'answer': {
      const a = answer(check.key)
      const name = a?.label[lang] ?? check.key
      if (a?.kind === 'choice') return fill(tx.criteriaAnswerExact, { label: name })
      const tol = check.rel ? `${fmt(check.rel * 100, lang, 0)} %` : `${fmt(check.tol ?? 0, lang, 2)} ${unitText(a?.unit ?? '', lang)}`
      return fill(tx.criteriaAnswer, { label: name, tol: tol.trim() })
    }
    case 'marks':
      return fill(tx.criteriaMarks, { label: answer(check.key)?.label[lang] ?? check.key, tol: fmt(check.tol, lang, 2) })
    case 'compare':
      return fill(tx.criteriaCompare, { control: control(check.key) })
    case 'runs':
      return fill(tx.criteriaRuns, { n: check.min, control: control(check.key) })
    case 'explain':
      return fill(tx.criteriaExplain, { n: check.minWords })
    case 'noError':
      return tx.criteriaNoError
  }
}

/** "now: …" for a failed result (never reveals the expected hidden truth of an answer). */
export function observedText(r: CheckResult, step: LabData, lang: Lang, tx: LabsText): string | null {
  const c = r.check
  if (c.type === 'metric' || c.type === 'match') return fill(tx.observed, { v: metricValue(step.scene.kind, c.metric, r.observed, lang, tx) })
  if (c.type === 'answer') {
    const a = step.answers.find((x) => x.key === c.key)
    if (r.observed === null || r.observed === undefined) return fill(tx.observed, { v: '—' })
    if (a?.kind === 'choice') return fill(tx.observed, { v: a.options?.find((o) => o.value === String(r.observed))?.label[lang] ?? String(r.observed) })
    return fill(tx.observed, { v: `${typeof r.observed === 'number' ? fmt(r.observed, lang, 2) : String(r.observed)} ${unitText(a?.unit ?? '', lang)}`.trim() })
  }
  if (c.type === 'marks') return Array.isArray(r.observed) ? fill(tx.observed, { v: r.observed.map((x) => fmt(x, lang, 2)).join('; ') }) : fill(tx.observed, { v: '—' })
  if (c.type === 'runs' || c.type === 'explain') return fill(tx.observed, { v: String(r.observed ?? 0) })
  if (c.type === 'compare') return r.observed ? fill(tx.observed, { v: String(r.observed) }) : null
  return null
}
