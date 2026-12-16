'use client'

/**
 * A lab step: one experiment with its scene, controls, program, graph,
 * answers and automatic check. The same deterministic run (lib/labs) is
 * drawn, measured and checked: the page only plays it back.
 *
 * Phones: four tabs (scene, settings, program, data) that keep their state;
 * the run bar stays on top of the scene. Large screens: scene and data on the
 * left, task and settings on the right.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, CircleAlert, Lightbulb, Pause, Play, RotateCcw, SkipForward, StepForward, Trash2, X } from 'lucide-react'

import { RichText } from '@/components/learn/rich-text'
import type { StepDone } from '@/components/learn/steps/simple-steps'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { type Attempt, type AnswerValue, type Evaluation, answerKey, evaluate, runVariant, variantCount } from '@/lib/labs/checks'
import { advancePlayback, type Config, DT, FRAME_EVERY, frameIndexAt, type LabInput, type LabRun, type Value } from '@/lib/labs/core'
import { deleteAttempt, loadAttempt, saveAttempt } from '@/lib/labs/attempts'
import { SCENES } from '@/lib/labs/scenes'
import { type Lang, LABS_TEXT, errorText, fmt, parseNum, unitText } from '@/lib/i18n/labs'
import { SCENE_TEXT } from '@/lib/i18n/labs-scenes'
import { cn } from '@/lib/utils'

import { type LabData, criterionText, metricValue, observedText } from './criteria'
import { LabChart } from './lab-chart'
import { ProgramEditor } from './program-editor'
import { viewOf } from './views'

interface Props {
  lessonId: string
  step: LabData
  lang: Lang
  kid?: boolean
  done: boolean
  onDone: (d: StepDone) => void
  onMistake: () => void
}

const SPEEDS = [0.25, 1, 2] as const

/** Answer options in a stable, step-specific order (the right answer is not always first). */
function order<T>(items: T[], seed: string): T[] {
  let h = 0
  for (const c of seed) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0
  return items
    .map((x, i) => ({ x, k: ((h ^ (i * 2654435761)) >>> 0) % 1000 }))
    .sort((a, b) => a.k - b.k)
    .map((o) => o.x)
}

function startConfig(step: LabData): Config {
  return { ...step.start, ...(step.program ? { program: step.program.start } : {}) }
}

export default function LabStep({ lessonId, step, lang, kid = false, done, onDone, onMistake }: Props) {
  const tx = LABS_TEXT[lang]
  const nVariants = variantCount(step)
  const sceneText = SCENE_TEXT[step.scene.kind]
  const names = useMemo(() => Object.fromEntries(Object.entries(sceneText?.channels ?? {}).map(([k, v]) => [k, v[lang]])), [sceneText, lang])
  const View = viewOf(step.scene.kind)

  const [config, setConfigState] = useState<Config>(() => startConfig(step))
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({})
  const [history, setHistory] = useState<Config[]>([])
  const [explain, setExplain] = useState('')
  const [rubric, setRubric] = useState<boolean[]>([])
  const [predict, setPredict] = useState<number | undefined>(undefined)
  const [predictDraft, setPredictDraft] = useState('')
  const [inputs, setInputs] = useState<LabInput[]>([])
  const [variant, setVariant] = useState(0)
  const [runs, setRuns] = useState<Record<number, LabRun>>({})
  const [prevRun, setPrevRun] = useState<LabRun | null>(null)
  const [overlayPrev, setOverlayPrev] = useState(false)
  const [simT, setSimT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1)
  const [report, setReport] = useState<Evaluation | null>(null)
  const [hints, setHints] = useState(0)
  const [failures, setFailures] = useState(0)
  const [solved, setSolved] = useState(done)
  const [notice, setNotice] = useState<'restored' | 'old' | 'saveFailed' | null>(null)
  const [needPredict, setNeedPredict] = useState(false)
  const [activeMark, setActiveMark] = useState<string | null>(null)
  const [panel, setPanel] = useState<'scene' | 'settings' | 'program' | 'data'>('scene')
  const [confirm, setConfirm] = useState<'restore' | 'wipe' | null>(null)
  const loaded = useRef(false)
  const reported = useRef(done)

  // ── Saved attempt ───────────────────────────────────────────────────
  useEffect(() => {
    const r = loadAttempt(lessonId, step.id)
    if (r.kind === 'ok') {
      const a = r.attempt
      setConfigState({ ...startConfig(step), ...a.config })
      setAnswers(a.answers)
      setHistory(a.history)
      setExplain(a.explain ?? '')
      setRubric(a.rubric ?? [])
      setPredict(a.predict)
      setHints(a.hints ?? 0)
      setInputs(a.inputs ?? [])
      if (a.passed) setSolved(true)
      setNotice('restored')
    } else if (r.kind === 'old') setNotice('old')
    loaded.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, step.id])

  useEffect(() => {
    if (!loaded.current) return
    const id = setTimeout(() => {
      const ok = saveAttempt(lessonId, step.id, { config, answers, history, explain, rubric, predict, hints, inputs, passed: solved })
      if (!ok) setNotice('saveFailed')
    }, 400)
    return () => clearTimeout(id)
  }, [lessonId, step.id, config, answers, history, explain, rubric, predict, hints, inputs, solved])

  const setConfig = useCallback((key: string, value: Value) => setConfigState((c) => ({ ...c, [key]: value })), [])

  // ── Running and playback ────────────────────────────────────────────
  const run = runs[variant] ?? null
  const frames = run?.frames ?? null
  const frameIndex = frameIndexAt(simT, frames?.length ?? 0)
  const preview = useMemo(() => {
    try {
      return SCENES[step.scene.kind].create({ params: { ...step.scene, ...(step.variants?.[variant] ?? {}) }, config, seed: 1, variant, inputs: [] }).frame()
    } catch {
      return { t: 0 }
    }
  }, [step.scene, step.variants, variant, config])
  const frame = frames ? frames[frameIndex] : preview

  const doRun = useCallback(
    (live: LabInput[] = inputs, keepTime = false) => {
      if (step.predict && predict === undefined && !history.length) {
        setNeedPredict(true)
        setPanel('settings')
        return
      }
      const r = runVariant(step, config, variant, variant === 0 ? live : [])
      setPrevRun(runs[variant] ?? null)
      setRuns((all) => ({ ...all, [variant]: r }))
      setHistory((h) => (h.length && JSON.stringify(h[h.length - 1]) === JSON.stringify(config) ? h : [...h, config].slice(-8)))
      if (!keepTime) setSimT(0)
      setPlaying(true)
      setReport(null)
      setPanel('scene')
    },
    [step, config, variant, inputs, predict, history.length, runs],
  )

  // Fixed-step playback: wall time × speed → model time; the frame rate never changes the run.
  useEffect(() => {
    if (!playing || !run) return
    let last = performance.now()
    let raf = 0
    const loop = (now: number) => {
      const wall = (now - last) / 1000
      last = now
      setSimT((t) => {
        const next = advancePlayback(t, wall, speed, run.duration)
        if (next >= run.duration) {
          setPlaying(false)
          return run.duration
        }
        return next
      })
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, run, speed])

  // A live input (hand in front of the sensor …) recomputes the run with it and keeps playing from here.
  const liveInput = useCallback(
    (kind: string, value?: number) => {
      if (!run) return
      const next = [...inputs, { tick: Math.round(simT / DT), kind, value }].slice(-200)
      setInputs(next)
      const r = runVariant(step, config, variant, variant === 0 ? next : [])
      setRuns((all) => ({ ...all, [variant]: r }))
    },
    [run, inputs, simT, step, config, variant],
  )

  // ── Check ───────────────────────────────────────────────────────────
  const attempt = (): Attempt => ({ config, answers, history: history.length ? history : [config], explain, inputs })
  const doCheck = () => {
    const ev = evaluate(step, attempt())
    setReport(ev)
    setRuns(Object.fromEntries(ev.runs.map((r, i) => [i, r])))
    if (!run) {
      setSimT(ev.runs[variant]?.duration ?? 0)
      setPlaying(false)
    }
    if (ev.ok) {
      if (!reported.current) {
        reported.current = true
        onDone({ firstTry: failures === 0 && hints === 0, hints })
      }
      setSolved(true)
    } else {
      setFailures((f) => f + 1)
      onMistake()
    }
    setPanel('data')
  }

  const reset = (what: 'restore' | 'wipe') => {
    setConfigState(startConfig(step))
    setInputs([])
    setRuns({})
    setPrevRun(null)
    setReport(null)
    setSimT(0)
    setPlaying(false)
    if (what === 'wipe') {
      deleteAttempt(lessonId, step.id)
      setAnswers({})
      setHistory([])
      setExplain('')
      setRubric([])
      setPredict(undefined)
      setHints(0)
    }
    setConfirm(null)
  }

  const setAnswer = (key: string, v: AnswerValue | undefined) =>
    setAnswers((a) => {
      const next = { ...a }
      if (v === undefined) delete next[answerKey(variant, key)]
      else next[answerKey(variant, key)] = v
      return next
    })

  const markDef = step.answers.find((a) => a.kind === 'marks')
  const marksValue = markDef ? (answers[answerKey(variant, markDef.key)] as number[] | undefined) : undefined
  const chartMarks = markDef?.marks?.map((m, i) => ({ id: m.id, label: m.label[lang], t: marksValue && marksValue[i] >= 0 ? marksValue[i] : null })) ?? []
  const onMark = (id: string, t: number) => {
    if (!markDef?.marks) return
    const cur = [...(marksValue ?? markDef.marks.map(() => -1))]
    cur[markDef.marks.findIndex((m) => m.id === id)] = t
    setAnswer(markDef.key, cur)
    const nextEmpty = markDef.marks.find((m, i) => cur[i] < 0)
    setActiveMark(nextEmpty?.id ?? null)
  }

  const program = typeof config.program === 'string' ? config.program : ''
  const errorLine = run?.error?.line ?? null

  // ── Pieces ──────────────────────────────────────────────────────────
  const runBar = (
    <div className="flex flex-wrap items-center gap-2 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-background/95 p-2 backdrop-blur max-lg:sticky max-lg:top-[3.75rem] max-lg:z-20" role="toolbar" aria-label={tx.run}>
      <button type="button" className={buttonVariants({ variant: 'primary', size: kid ? 'lg' : 'md' })} onClick={() => doRun()} data-testid="lab-run">
        <Play aria-hidden="true" />
        {run ? tx.rerun : tx.run}
      </button>
      <button type="button" className={buttonVariants({ size: kid ? 'lg' : 'md' })} disabled={!run} onClick={() => (simT >= (run?.duration ?? 0) ? (setSimT(0), setPlaying(true)) : setPlaying((p) => !p))} aria-pressed={playing}>
        {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        {playing ? tx.pause : tx.resume}
      </button>
      {!kid && (
        <button type="button" className={buttonVariants({ size: 'icon' })} disabled={!run} onClick={() => (setPlaying(false), setSimT((t) => Math.min(run?.duration ?? 0, t + DT * FRAME_EVERY)))} aria-label={tx.stepOne} title={tx.stepOne}>
          <StepForward aria-hidden="true" />
        </button>
      )}
      <button type="button" className={buttonVariants({ size: 'icon' })} disabled={!run} onClick={() => (setPlaying(false), setSimT(0))} aria-label={tx.toStart} title={tx.toStart}>
        <SkipForward className="rotate-180" aria-hidden="true" />
      </button>
      {!kid && (
        <label className="ml-auto inline-flex items-center gap-1 text-sm font-bold">
          {tx.speed}
          <select className="select min-h-9 w-auto" value={speed} onChange={(e) => setSpeed(Number(e.target.value) as (typeof SPEEDS)[number])}>
            <option value={0.25}>{tx.slow}</option>
            <option value={1}>{tx.normal}</option>
            <option value={2}>{tx.fast}</option>
          </select>
        </label>
      )}
      <span className="font-mono text-sm font-bold tabular-nums" aria-live="off">
        {fmt(Math.min(simT, run?.duration ?? 0), lang, 2)} / {fmt(run?.duration ?? 0, lang, 1)} {tx.seconds}
      </span>
    </div>
  )

  const variantTabs = nVariants > 1 && (
    <div role="tablist" aria-label={tx.variant} className="flex flex-wrap gap-2">
      {Array.from({ length: nVariants }, (_, v) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={variant === v}
          className={cn('chip min-h-11', variant === v && 'bg-primary text-primary-foreground')}
          onClick={() => {
            setVariant(v)
            setSimT(runs[v]?.duration ?? 0)
            setPlaying(false)
          }}
        >
          {step.variantLabels?.[v]?.[lang] ?? `${tx.variant} ${v + 1}`}
          {report && report.results.some((r) => r.variant === v) && (report.results.filter((r) => r.variant === v).every((r) => r.ok) ? <Check className="size-4" aria-hidden="true" /> : <X className="size-4" aria-hidden="true" />)}
        </button>
      ))}
    </div>
  )

  const controls = step.controls.length > 0 && (
    <fieldset className="m-0 grid gap-3 border-0 p-0">
      <legend className="mb-1 font-display text-lg font-bold">{tx.settings}</legend>
      {step.controls.map((c) => {
        const v = config[c.key]
        const u = unitText(c.unit, lang)
        if (c.kind === 'range') {
          const n = typeof v === 'number' ? v : (c.min ?? 0)
          const st = c.step ?? 1
          const set = (x: number) => setConfig(c.key, Math.round(Math.min(c.max!, Math.max(c.min!, x)) / st) * st)
          return (
            <div key={c.key} className="grid gap-1">
              <label className="flex items-baseline justify-between gap-2 font-bold" htmlFor={`${step.id}-${c.key}`}>
                <span>{c.label[lang]}</span>
                <span className="font-mono">
                  {fmt(n, lang, 3)} {u}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <button type="button" className={buttonVariants({ size: 'icon-sm' })} onClick={() => set(n - st)} aria-label={`${c.label[lang]} −`}>
                  −
                </button>
                <input id={`${step.id}-${c.key}`} type="range" className="min-h-11 flex-1 accent-(--blk-motor)" min={c.min} max={c.max} step={st} value={n} onChange={(e) => set(Number(e.target.value))} />
                <button type="button" className={buttonVariants({ size: 'icon-sm' })} onClick={() => set(n + st)} aria-label={`${c.label[lang]} +`}>
                  +
                </button>
              </div>
            </div>
          )
        }
        if (c.kind === 'toggle')
          return (
            <label key={c.key} className="flex min-h-11 items-center gap-3 font-bold">
              <input type="checkbox" className="size-5" checked={v === true} onChange={(e) => setConfig(c.key, e.target.checked)} />
              {c.label[lang]}
            </label>
          )
        return (
          <div key={c.key} className="grid gap-1" role="radiogroup" aria-label={c.label[lang]}>
            <span className="font-bold">{c.label[lang]}</span>
            <div className="flex flex-wrap gap-2">
              {c.options!.map((o) => (
                <button key={String(o.value)} type="button" role="radio" aria-checked={v === o.value} className={cn('chip min-h-11', v === o.value && 'bg-primary text-primary-foreground')} onClick={() => setConfig(c.key, o.value)}>
                  {o.label[lang]}
                  {typeof o.value === 'number' && u ? ` ${u}` : ''}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </fieldset>
  )

  const answersBox = step.answers.length > 0 && (
    <fieldset className="m-0 grid gap-3 border-0 p-0" data-testid="lab-answers">
      <legend className="mb-1 font-display text-lg font-bold">
        {tx.answers}
        {nVariants > 1 ? ` · ${step.variantLabels?.[variant]?.[lang] ?? `${tx.variant} ${variant + 1}`}` : ''}
      </legend>
      {step.answers.map((a) => {
        const k = answerKey(variant, a.key)
        const v = answers[k]
        if (a.kind === 'number')
          return (
            <NumberAnswer key={k} id={`${step.id}-${k}`} label={a.label[lang]} unit={unitText(a.unit, lang)} value={typeof v === 'number' ? v : undefined} lang={lang} placeholder={tx.answerNum} onChange={(x) => setAnswer(a.key, x)} />
          )
        if (a.kind === 'choice')
          return (
            <div key={k} className="grid gap-1" role="radiogroup" aria-label={a.label[lang]}>
              <span className="font-bold">{a.label[lang]}</span>
              <div className="flex flex-wrap gap-2">
                {order(a.options!, `${step.id}${a.key}`).map((o) => (
                  <button key={o.value} type="button" role="radio" aria-checked={v === o.value} className={cn('chip min-h-11 text-left', v === o.value && 'bg-primary text-primary-foreground')} onClick={() => setAnswer(a.key, o.value)}>
                    {o.label[lang]}
                  </button>
                ))}
              </div>
            </div>
          )
        return (
          <div key={k} className="grid gap-2">
            <span className="font-bold">{a.label[lang]}</span>
            <p className="m-0 text-sm text-muted-foreground">{tx.markHelp}</p>
            <div className="flex flex-wrap gap-2">
              {a.marks!.map((m, i) => {
                const t = Array.isArray(v) && v[i] >= 0 ? v[i] : null
                return (
                  <button key={m.id} type="button" aria-pressed={activeMark === m.id} className={cn('chip min-h-11', activeMark === m.id && 'bg-primary text-primary-foreground')} onClick={() => (setActiveMark(activeMark === m.id ? null : m.id), setPanel('data'))}>
                    {t === null ? tx.markEmpty.replace('{label}', m.label[lang]) : tx.markAt.replace('{label}', m.label[lang]).replace('{t}', fmt(t, lang, 2))}
                  </button>
                )
              })}
              <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => (setAnswer(a.key, undefined), setActiveMark(null))}>
                {tx.clearMarks}
              </button>
            </div>
          </div>
        )
      })}
    </fieldset>
  )

  const predictBox = step.predict && (
    <div className={cn('grid gap-2 rounded-(--radius-md) border-(length:--stroke-thin) p-3', needPredict && predict === undefined ? 'border-(--blk-sound)' : 'border-outline')}>
      <p className="m-0 font-bold">
        {tx.predict}: {step.predict.label[lang]}
      </p>
      {predict === undefined ? (
        <>
          <p className="m-0 text-sm text-muted-foreground">{tx.predictHelp}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input className="input w-36" inputMode="decimal" value={predictDraft} onChange={(e) => setPredictDraft(e.target.value)} aria-label={step.predict.label[lang]} />
            <span>{unitText(step.predict.unit, lang)}</span>
            <button
              type="button"
              className={buttonVariants({ size: 'sm' })}
              disabled={!Number.isFinite(parseNum(predictDraft))}
              onClick={() => {
                setPredict(parseNum(predictDraft))
                setNeedPredict(false)
              }}
            >
              {tx.predictSave}
            </button>
          </div>
          {needPredict && <p className="m-0 text-sm font-bold text-(--danger-text)">{tx.needPredict}</p>}
        </>
      ) : (
        <p className="m-0">
          {tx.predictVs
            .replace('{p}', `${fmt(predict, lang, 2)} ${unitText(step.predict.unit, lang)}`)
            .replace('{m}', run ? metricValue(step.scene.kind, step.predict.compare, (run.metrics[step.predict.compare] ?? run.truth[step.predict.compare]) as Value, lang, tx) : '—')}
        </p>
      )}
    </div>
  )

  const criteria = (
    <details className="rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2 p-3" open={!kid}>
      <summary className="cursor-pointer font-bold">{tx.criteria}</summary>
      <ul className="m-0 mt-2 grid gap-1 pl-5">
        {step.checks.map((c, i) => (
          <li key={i}>
            {criterionText(c, step, lang, tx)}
            {nVariants > 1 && (c.type === 'metric' || c.type === 'answer' || c.type === 'marks') && c.variant === undefined ? ` (${tx.every})` : ''}
          </li>
        ))}
      </ul>
    </details>
  )

  const reportBox = report && (
    <div className={cn('grid gap-2 rounded-(--radius-md) border-(length:--stroke-thin) p-3', report.ok ? 'border-(--success) bg-(--ok-bg)' : 'border-outline bg-card')} role="status" aria-live="polite" data-testid="lab-report">
      <p className="m-0 flex items-center gap-2 font-extrabold">
        {report.ok ? <Check className="size-5" aria-hidden="true" /> : <CircleAlert className="size-5" aria-hidden="true" />}
        {report.ok ? tx.passed : tx.failed}
      </p>
      <ul className="m-0 grid list-none gap-1 p-0">
        {report.results.map((r, i) => {
          const obs = r.ok ? null : observedText(r, step, lang, tx)
          const fail = !r.ok && 'fail' in r.check ? (r.check as { fail?: { ru: string; kk: string; en: string } }).fail : undefined
          return (
            <li key={i} className="flex items-start gap-2">
              {r.ok ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="✓" /> : <X className="mt-0.5 size-4 shrink-0 text-(--danger-text)" aria-label="✗" />}
              <span>
                {criterionText(r.check, step, lang, tx)}
                {r.variant !== undefined ? ` · ${step.variantLabels?.[r.variant]?.[lang] ?? tx.variantN.replace('{n}', String(r.variant + 1))}` : ''}
                {obs ? <span className="text-muted-foreground"> — {obs}</span> : null}
                {fail ? <span className="block font-bold">{fail[lang]}</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
      {!report.ok && hints < 3 && (
        <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'justify-self-start' })} onClick={() => setHints((h) => Math.min(3, h + 1))}>
          <Lightbulb aria-hidden="true" />
          {hints ? tx.moreHint : tx.hint}
        </button>
      )}
    </div>
  )

  const hintsBox = hints > 0 && (
    <ol className="m-0 grid gap-2 pl-0" aria-label={tx.hint}>
      {step.hints.slice(0, hints).map((h, i) => (
        <li key={i} className="alert alert-warn list-none">
          <Lightbulb aria-hidden="true" />
          <div>
            <b>{tx.hintN.replace('{n}', String(i + 1))}.</b> <RichText text={h[lang]} className="inline [&>p]:my-0 [&>p]:inline" />
          </div>
        </li>
      ))}
    </ol>
  )

  const explainBox = step.explain && (
    <div className="grid gap-2">
      <label className="grid gap-1 font-bold" htmlFor={`${step.id}-explain`}>
        {tx.explain}: {step.explain.prompt[lang]}
      </label>
      <textarea id={`${step.id}-explain`} className="textarea min-h-24" maxLength={2000} value={explain} onChange={(e) => setExplain(e.target.value)} />
      <fieldset className="m-0 grid gap-1 border-0 p-0">
        <legend className="text-sm font-bold">{tx.rubric}</legend>
        {step.explain.rubric.map((r, i) => (
          <label key={i} className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={!!rubric[i]} onChange={(e) => setRubric((x) => Object.assign([...x], { [i]: e.target.checked }))} />
            {r[lang]}
          </label>
        ))}
      </fieldset>
    </div>
  )

  const errorBox = run?.error && (
    <p className="alert alert-warn m-0" role="alert">
      <CircleAlert aria-hidden="true" />
      {run.error.line ? tx.error.replace('{line}', String(run.error.line)).replace('{text}', errorText(run.error.code, run.error.params, lang)) : tx.errorNoLine.replace('{text}', errorText(run.error.code, run.error.params, lang))}
    </p>
  )

  const tabs = (['scene', 'settings', ...(step.program ? (['program'] as const) : []), 'data'] as const).map((p) => ({ id: p, label: tx[p] }))

  return (
    <Card className={cn('min-w-0 gap-4', kid && 'text-lg')} data-testid="lab-step" data-lab-kind={step.scene.kind}>
      <div className="grid gap-2">
        <CardTitle>{step.title[lang]}</CardTitle>
        <RichText text={step.task[lang]} />
      </div>
      {notice && (
        <p className={cn('alert m-0', notice === 'restored' ? 'bg-surface-2' : 'alert-warn')} role="status">
          {notice === 'restored' ? tx.restored : notice === 'old' ? tx.oldSave : tx.saveFailed}
          <button type="button" className="ml-auto" onClick={() => setNotice(null)} aria-label="×">
            <X className="size-4" aria-hidden="true" />
          </button>
        </p>
      )}
      {variantTabs}

      {/* Above the panel tabs: on a phone or tablet “Run” is reachable from settings and program too. */}
      {runBar}

      <div role="tablist" className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:hidden" aria-label={tx.data}>
        {tabs.map((tb) => (
          <button key={tb.id} type="button" role="tab" aria-selected={panel === tb.id} className={cn('chip min-h-11 flex-1 justify-center', panel === tb.id && 'bg-primary text-primary-foreground')} onClick={() => setPanel(tb.id)}>
            {tb.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          <section className={cn('grid gap-3', panel !== 'scene' && 'max-lg:hidden')} aria-label={tx.scene}>
            {View && <View params={{ ...step.scene, ...(step.variants?.[variant] ?? {}) }} config={config} frame={frame} run={run} lang={lang} tx={tx} kid={kid} setConfig={setConfig} input={run ? liveInput : undefined} running={playing} />}
            {errorBox}
          </section>
          <section className={cn('grid gap-3', panel !== 'data' && 'max-lg:hidden')} aria-label={tx.data}>
            {run && run.channels.length > 0 && (
              <>
                {prevRun && !kid && (
                  <label className="inline-flex items-center gap-2 text-sm font-bold">
                    <input type="checkbox" checked={overlayPrev} onChange={(e) => setOverlayPrev(e.target.checked)} />
                    {tx.compareWith}
                  </label>
                )}
                <LabChart channels={run.channels} names={names} overlay={overlayPrev && prevRun ? prevRun.channels : []} tNow={simT} duration={run.duration} lang={lang} tx={tx} marks={chartMarks} activeMark={activeMark} onMark={onMark} kid={kid} />
              </>
            )}
            {run && run.events.length > 0 && <EventList run={run} lang={lang} tNow={simT} kid={kid} />}
            {run && run.log.length > 0 && (
              <details open>
                <summary className="cursor-pointer font-bold">{tx.log}</summary>
                <pre className="m-0 max-h-48 overflow-auto rounded-(--radius-sm) bg-surface-2 p-2 text-sm">
                  {run.log
                    .filter((l) => l.t <= simT * 1000 + 1)
                    .map((l) => `${fmt(l.t / 1000, lang, 2)} ${tx.seconds} · ${tx.line.replace('{n}', String(l.line))} · ${l.text}`)
                    .join('\n')}
                </pre>
              </details>
            )}
            {run?.vars && Object.keys(run.vars).length > 0 && (
              <details>
                <summary className="cursor-pointer font-bold">{tx.vars}</summary>
                <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 font-mono text-sm">
                  {Object.entries(run.vars).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="font-bold">{k}</dt>
                      <dd className="m-0">{v}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
            {!run && <p className="m-0 text-muted-foreground">{tx.runFirst}</p>}
          </section>
        </div>

        <div className="grid content-start gap-4">
          <section className={cn('grid gap-4', panel !== 'settings' && 'max-lg:hidden')} aria-label={tx.settings}>
            {criteria}
            {predictBox}
            {controls}
            {answersBox}
          </section>
          {step.program && (
            <section className={cn('grid gap-2', panel !== 'program' && 'max-lg:hidden')} aria-label={tx.program}>
              <ProgramEditor
                lang={step.program.lang}
                value={program}
                onChange={(s: string) => setConfig('program', s)}
                onReset={() => setConfig('program', step.program!.start)}
                active={run && simT > 0 && simT < run.duration ? (step.program.lang === 'wedo' ? ((frame.block as string | undefined) ?? null) : (frame.line ?? null)) : null}
                errorLine={errorLine}
                tx={tx}
                palette={step.program.palette}
                start={step.program.start}
                uiLang={lang}
                note={step.program.note?.[lang]}
              />
            </section>
          )}
          <div className="grid gap-3">
            {explainBox}
            <button type="button" className={buttonVariants({ variant: 'primary', size: 'lg', className: 'justify-self-start' })} onClick={doCheck} data-testid="lab-check">
              <Check aria-hidden="true" />
              {tx.check}
            </button>
            {reportBox}
            {hints === 0 && !report?.ok && (
              <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'justify-self-start' })} onClick={() => setHints(1)}>
                <Lightbulb aria-hidden="true" />
                {tx.hint}
              </button>
            )}
            {hintsBox}
            {solved && (
              <p className="alert alert-ok m-0 flex items-center gap-2" role="status">
                <Check className="size-5" aria-hidden="true" />
                {tx.stepDone}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => setConfirm('restore')}>
                <RotateCcw aria-hidden="true" />
                {tx.restore}
              </button>
              <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => setConfirm('wipe')}>
                <Trash2 aria-hidden="true" />
                {tx.wipe}
              </button>
            </div>
            {confirm && (
              <div className="grid gap-2 rounded-(--radius-md) border-(length:--stroke) border-outline p-3" role="alertdialog" aria-label={confirm === 'restore' ? tx.restore : tx.wipe}>
                <p className="m-0 font-bold">{confirm === 'restore' ? tx.restoreAsk : tx.wipeAsk}</p>
                <div className="flex gap-2">
                  <button type="button" className={buttonVariants({ variant: 'primary', size: 'sm' })} onClick={() => reset(confirm)}>
                    {tx.yes}
                  </button>
                  <button type="button" className={buttonVariants({ size: 'sm' })} onClick={() => setConfirm(null)}>
                    {tx.no}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

    </Card>
  )
}

function NumberAnswer({ id, label, unit, value, lang, placeholder, onChange }: { id: string; label: string; unit: string; value: number | undefined; lang: Lang; placeholder: string; onChange: (v: number | undefined) => void }) {
  const [draft, setDraft] = useState(value === undefined ? '' : fmt(value, lang, 4))
  useEffect(() => {
    setDraft(value === undefined ? '' : fmt(value, lang, 4))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  return (
    <div className="grid gap-1">
      <label className="font-bold" htmlFor={id}>
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          className="input w-40"
          inputMode="decimal"
          placeholder={placeholder}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            const n = parseNum(e.target.value)
            onChange(Number.isFinite(n) ? n : undefined)
          }}
        />
        <span>{unit}</span>
      </div>
    </div>
  )
}

/** Events of the run (sensor, program, model) up to the playback time; numbers and icons for WeDo. */
function EventList({ run, lang, tNow, kid }: { run: LabRun; lang: Lang; tNow: number; kid: boolean }) {
  const tx = LABS_TEXT[lang]
  const names = SCENE_TEXT[run.kind]?.channels ?? {}
  const shown = run.events.filter((e) => e.t <= tNow + 1e-9).slice(-40)
  if (!shown.length) return null
  return (
    <div className="grid gap-1">
      <p className="m-0 font-bold">{kid ? tx.ribbon : tx.events}</p>
      <ol className={cn('m-0 flex list-none flex-wrap gap-2 p-0', !kid && 'text-sm')} aria-live="polite">
        {shown.map((e, i) => (
          <li key={i} className="rounded-(--radius-sm) border-(length:--stroke-thin) border-outline bg-surface-2 px-2 py-1">
            <span className="font-mono">{fmt(e.t, lang, 2)}</span> · {names[`ev:${e.kind}`]?.[lang] ?? e.kind}
            {e.value !== undefined ? ` ${fmt(e.value, lang, 2)}` : ''}
            {e.text ? ` ${e.text}` : ''}
          </li>
        ))}
      </ol>
    </div>
  )
}
