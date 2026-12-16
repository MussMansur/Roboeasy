/**
 * Prints metrics and truths of a lab scene for a few configurations:
 * npx tsx scripts/labs/probe-scene.ts <kind> '<params json>' '<config json>' ...
 * A config of the form @path/to/sketch.cpp runs that file as the program.
 */
import { readFileSync } from 'node:fs'
import { runVariant } from '../../lib/labs/checks'

const [kind, params, ...configs] = process.argv.slice(2)
for (const c of configs.length ? configs : ['{}']) {
  const cfg = c.startsWith('@') ? { program: readFileSync(c.slice(1), 'utf8') } : JSON.parse(c)
  const r = runVariant({ id: 'probe', scene: { kind, ...JSON.parse(params || '{}') } }, cfg, 0)
  console.log(c.slice(0, 60), r.error ? `ERROR ${JSON.stringify(r.error)}` : '', JSON.stringify(r.metrics), JSON.stringify(Object.fromEntries(Object.entries(r.truth).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 12) : v]))), r.log.slice(0, 6).map((l) => l.text).join(' | '))
}
