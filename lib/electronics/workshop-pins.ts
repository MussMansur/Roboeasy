import { boardOf } from './board'
import { circuit, sketch, type Project } from './workshop'

const io = /^(?:R\.1|[a-zA-Z0-9]+\.(?:ia|ib|sig|trig|echo|out|p))$/
export function pinPlan(p: Project) {
  const doc = circuit(p, true)
  const board = boardOf(doc)
  const reserved = new Set<number>()
  const changes: Record<string, string> = {}
  const pins = doc.wires.filter((w) => io.test(w.a)).sort((a, b) => Number(!!p.pins[b.a]) - Number(!!p.pins[a.a]))
  const number = (s: string) => board.pinNames.findIndex((name) => !!name && board.prefix + '.' + name === s)
  const valid = (leg: string, n: number) => {
    if (n < 0 || !board.pinNames[n] || reserved.has(n)) return false
    if (!/\.(out|echo)$/.test(leg) && board.inputOnly.has(n)) return false
    if (
      /^M[12]\./.test(leg) &&
      (!board.pwm(n) || (p.board === 'uno' && [9, 10].includes(n) && doc.parts.some((m) => m.type === 'servo')))
    )
      return false
    return true
  }
  const pending = []
  for (const w of pins) {
    const n = number(p.pins[w.a] ?? w.b)
    if (valid(w.a, n)) reserved.add(n)
    else pending.push(w)
  }
  for (const w of pending) {
    const suggestion = [number(w.b), ...board.pinNames.map((_, i) => i).filter((i) => i > 1)].find((i) =>
      valid(w.a, i),
    )
    if (suggestion !== undefined) {
      reserved.add(suggestion)
      changes[w.a] = board.prefix + '.' + board.pinNames[suggestion]
    }
  }
  for (const w of doc.wires) if (!io.test(w.a) && p.pins[w.a] === '') changes[w.a] = w.b
  return changes
}
export function configDiff(p: Project) {
  const pattern = /^\/\/ pins\r?\n[\s\S]*?^\/\/ end pins\r?$/gm
  const blocks = p.code.match(pattern)
  if (blocks?.length !== 1) return null
  const old = blocks[0]
  const fresh = sketch(p, 0).match(pattern)?.[0]
  if (!fresh) return null
  const declarations = (s: string) =>
    new Map([...s.matchAll(/^const int (\w+) = (-?\d+);/gm)].map((m) => [m[1], m[2]]))
  const before = declarations(old),
    after = declarations(fresh)
  const keys = new Set([...before.keys(), ...after.keys()])
  const changes = [...keys]
    .filter((k) => before.get(k) !== after.get(k))
    .map((k) => k + ' ' + (before.get(k) ?? '—') + ' → ' + (after.get(k) ?? '—'))
  const safe = old.split(/\r?\n/).every((s) => /^(\/\/ (end )?pins|const int \w+ = -?\d+;|Servo \w+;|)$/.test(s))
  return { changes, text: safe ? p.code.replace(old, fresh) : undefined }
}
export function timerWarnings(p: Project) {
  if (p.board !== 'uno') return []
  const doc = circuit(p)
  return doc.wires
    .filter(
      (w) =>
        /^M[12]\./.test(w.a) &&
        ((doc.parts.some((m) => m.type === 'servo') && /^uno\.D(9|10)$/.test(w.b)) ||
          (/\btone\s*\(/.test(p.code) && /^uno\.D(3|11)$/.test(w.b))),
    )
    .map((w) => w.a + ' · ' + w.b + ' · PWM ↔ ' + (/D(9|10)$/.test(w.b) ? 'Servo / Timer1' : 'tone / Timer2'))
}
