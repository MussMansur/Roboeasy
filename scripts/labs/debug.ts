/**
 * Runs one lab step of a module with its reference or typical-mistake attempt
 * and prints chosen metrics/truths per variant (a tuning aid for module authors).
 *   npx tsx scripts/labs/debug.ts S5 8 brown wrong shown seq
 */
import { runScene } from '../../lib/labs/core'
import { SCENES } from '../../lib/labs/scenes'
import { MODULES } from './modules'

const [code, lesson, id, which, ...keys] = process.argv.slice(2)
const m = MODULES.find((x) => x.code === code)
if (!m) throw new Error(`no module ${code}`)
const step = (m.lessons[Number(lesson) - 1].steps as Record<string, any>[]).find((s) => s.id === id)
if (!step) throw new Error(`no step ${id}`)
const att = which === 'ref' ? step.reference : step.wrong
const cfg = { ...(step.start ?? {}), ...(step.program ? { program: step.program.start } : {}), ...(att.config ?? {}) }
for (const v of step.variants ?? [{}]) {
  const { kind, ...params } = { ...step.scene, ...v }
  const r = runScene(SCENES[kind], { params, config: cfg, seed: step.seed ?? 1, variant: 0, inputs: [] })
  const get = (k: string) => (k in r.metrics ? r.metrics[k] : r.truth[k])
  console.log(keys.map((k) => `${k}=${JSON.stringify(get(k))}`).join(' '), r.error ? JSON.stringify(r.error) : '')
  if (process.env.LOG) console.log(r.log)
}
