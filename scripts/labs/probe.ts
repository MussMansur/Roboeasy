/** Dev helper: print the truth and metrics of one lab step's reference run. npx tsx scripts/labs/probe.ts s1-10 range */
import { runVariant, variantCount } from '../../lib/labs/checks'
import { MODULES } from './modules'
import { lessonId } from './ids'

const [id, stepId] = process.argv.slice(2)
for (const m of MODULES)
  m.lessons.forEach((l, i) => {
    if (lessonId(m, i + 1) !== id) return
    const s = l.steps.find((x) => (x as { id: string }).id === stepId) as never as { start?: object; program?: { start: string }; reference: { config?: object } }
    const cfg = { ...(s.start ?? {}), ...(s.program ? { program: s.program.start } : {}), ...(s.reference.config ?? {}) }
    for (let v = 0; v < variantCount(s as never); v++) {
      const r = runVariant(s as never, cfg as never, v)
      console.log(v, JSON.stringify({ truth: r.truth, metrics: r.metrics, error: r.error }))
    }
  })
