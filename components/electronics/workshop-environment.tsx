import { defaults, type Settings } from '@/lib/electronics/workshop-drive'
import type { Project } from '@/lib/electronics/workshop'
import type { Locale } from '@/lib/i18n/config'
const ranges: Record<keyof Settings, [string, string, string, number, number, number]> = {
  volts: ['Напряжение, В', 'Supply, V', 'Кернеу, В', 3, 9, 0.1],
  resistance: ['Сопротивление, Ом', 'Resistance, Ω', 'Кедергі, Ом', 0, 2, 0.01],
  maxAmps: ['Предел тока, А', 'Current limit, A', 'Ток шегі, А', 0.1, 12, 0.1],
  friction: ['Сцепление', 'Grip', 'Ілінісу', 0.05, 1.5, 0.05],
  slip: ['Разброс тяги', 'Traction variation', 'Тарту ауытқуы', 0, 0.5, 0.01],
  noise: ['Шум сонара, см', 'Sonar noise, cm', 'Сонар шуы, см', 0, 10, 0.1],
  seed: ['Зерно', 'Seed', 'Бастапқы сан', 0, 2147483647, 1],
}
export function Environment({
  p,
  lang,
  change,
}: {
  p: Project
  lang: Locale
  change: (fn: (p: Project) => void) => void
}) {
  const i = lang === 'ru' ? 0 : lang === 'en' ? 1 : 2
  const current = p.environment ?? defaults
  return (
    <details className="min-w-0 rounded-lg border p-2">
      <summary>{['Питание и среда', 'Supply and terrain', 'Қуат және орта'][i]}</summary>
      {Object.entries(ranges).map(([name, r]) => {
        const k = name as keyof Settings
        return (
          <label key={k + current[k]} className="grid grid-cols-[1fr_6rem] items-center gap-1 py-1">
            {r[i]}
            <input
              className="min-w-0 rounded border bg-card px-1"
              type="number"
              min={r[3]}
              max={r[4]}
              step={r[5]}
              defaultValue={current[k]}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              onBlur={(e) => {
                const el = e.target
                if (!el.checkValidity() || !el.value) {
                  el.value = String(current[k])
                  return
                }
                const value = el.valueAsNumber
                if (value !== current[k]) change((q) => (q.environment = { ...current, [k]: value }))
              }}
            />
          </label>
        )
      })}
      <button className="rounded border p-2" onClick={() => change((q) => delete q.environment)}>
        {['Сбросить параметры', 'Reset settings', 'Параметрлерді қалпына келтіру'][i]}
      </button>
    </details>
  )
}
