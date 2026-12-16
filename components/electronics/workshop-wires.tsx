import { cablePath, lengthMm } from '@/lib/electronics/workshop-wire'
import type { Project, Node } from '@/lib/electronics/workshop'
import type { CircuitDoc } from '@/lib/electronics/board'
import type { Locale } from '@/lib/i18n/config'

type Cable = NonNullable<Node['cables']>[string]
export function CableEditor({
  model,
  leg,
  change,
  lang,
}: {
  model: CircuitDoc['assembly3d']
  leg: string
  change: (fn: (p: Project) => void) => void
  lang: Locale
}) {
  if (!model) return null
  const board = model.items.find((m) => m.part === 'board')
  if (!board) return null
  const contact = leg.split('.')[1]
  const shield = model.items.some((m) => m.part === 'shield')
  return (
    <>
      {model.leads.map((lead, i) => {
        if (lead.leg !== leg) return null
        const part = model.items.find((m) => m.id === lead.device)
        if (!part) return null
        const node = model.project.nodes.find((n) => n.id === part.id)!
        const points = cablePath(board, part, shield, lead, i)
        const cable: Cable = node.cables?.[contact] ?? { color: lead.color, type: 'FF', clips: [] }
        function edit(fn: (v: Cable) => void) {
          change((p) => {
            const target = p.nodes.find((n) => n.id === lead.device)!
            const wires = (target.cables ??= {})
            fn((wires[contact] ??= structuredClone(cable)))
          })
        }
        return (
          <fieldset key={lead.device} className="grid min-w-0 gap-2 rounded-lg border p-2">
            <legend>
              {leg} · {lengthMm(points)} mm
            </legend>
            <div className="flex flex-wrap gap-2">
              <input
                type="color"
                aria-label={leg + ' RGB'}
                value={cable.color}
                onChange={(e) => edit((c) => (c.color = e.target.value))}
              />
              <select
                aria-label={leg + ' Dupont'}
                value={cable.type}
                onChange={(e) => edit((c) => (c.type = e.target.value as Cable['type']))}
              >
                {['FF', 'MF', 'MM'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <button
                className="rounded border px-2"
                disabled={cable.clips.length >= 12}
                onClick={() =>
                  edit((c) => {
                    const a = points[points.length - 2],
                      b = points[points.length - 1]
                    c.clips.push(
                      c.clips.length
                        ? [
                            Math.round((a[0] + b[0]) * 5),
                            Math.round((a[1] + b[1]) * 5),
                            Math.round((a[2] + b[2]) * 5),
                          ]
                        : [
                            Math.round(points[2][0] * 10),
                            Math.round(points[2][1] * 10),
                            Math.round(points[2][2] * 10),
                          ],
                    )
                  })
                }
              >
                {lang === 'ru' ? '＋ Точка' : lang === 'kk' ? '＋ Нүкте' : '＋ Point'}
              </button>
            </div>
            {cable.clips.map((pt, j) => (
              <div key={j} className="flex gap-1">
                {pt.map((v, k) => (
                  <label className="min-w-0" key={k}>
                    {'XYZ'[k]} mm
                    <input
                      type="number"
                      min={-500}
                      max={500}
                      className="w-full rounded border"
                      value={v}
                      onChange={(e) => edit((c) => (c.clips[j][k] = +e.target.value))}
                    />
                  </label>
                ))}
                <button aria-label={'− ' + (j + 1)} onClick={() => edit((c) => c.clips.splice(j, 1))}>
                  ×
                </button>
              </div>
            ))}
          </fieldset>
        )
      })}
    </>
  )
}
