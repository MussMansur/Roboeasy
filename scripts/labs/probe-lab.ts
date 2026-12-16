/**
 * Runs the reference, the mistakes and the alternatives of one lab step and prints chosen metrics:
 * npx tsx scripts/labs/probe-lab.ts <module code> <lab id> [metric,metric…]
 */
import { MODULES } from './modules'
import { runVariant } from '../../lib/labs/checks'

const [code, id, keys] = process.argv.slice(2)
const m = MODULES.find((x) => x.code === code)!
for (const l of m.lessons)
  for (const s of l.steps as { type: string; id: string }[]) {
    if (s.type !== 'lab' || s.id !== id) continue
    const st = s as unknown as { scene: Record<string, unknown>; variants?: Record<string, unknown>[]; program?: { start: string }; reference: { config?: Record<string, unknown> }; wrong: { config?: Record<string, unknown> }; alt?: { config?: Record<string, unknown> }[]; wrongs?: { config?: Record<string, unknown> }[] }
    const tries: [string, Record<string, unknown>][] = [['start', { program: st.program?.start }], ['ref', st.reference.config ?? {}], ['wrong', st.wrong.config ?? {}], ...(st.alt ?? []).map((a, i) => [`alt${i}`, a.config ?? {}] as [string, Record<string, unknown>]), ...(st.wrongs ?? []).map((a, i) => [`wrongs${i}`, a.config ?? {}] as [string, Record<string, unknown>])]
    const variants = st.variants ?? [{}]
    for (const [name, c] of tries)
      variants.forEach((v, vi) => {
        const r = runVariant({ id, scene: { ...st.scene, ...v } as never }, { ...(st.program ? { program: st.program.start } : {}), ...c } as never, vi)
        const pick = keys ? Object.fromEntries(keys.split(',').map((k) => [k, r.metrics[k]])) : r.metrics
        console.log(name, `v${vi}`, r.error ? `ERROR ${JSON.stringify(r.error)}` : '', JSON.stringify(pick))
      })
  }
