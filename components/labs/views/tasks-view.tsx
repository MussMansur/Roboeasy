'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { lanes: 'Диаграмма задач (последние 3 с)', read: 'чтение', show: 'экран', go: 'ехать', stop: 'стоп', detect: 'обнаружено', bench: 'стенд: запись показаний', crash: 'столкновение!', screen: 'Экран', silent: 'датчик молчит' },
  kk: { lanes: 'Тапсырмалар диаграммасы (соңғы 3 с)', read: 'оқу', show: 'экран', go: 'жүру', stop: 'тоқта', detect: 'табылды', bench: 'стенд: көрсеткіштер жазбасы', crash: 'соқтығыс!', screen: 'Экран', silent: 'датчик үнсіз' },
  en: { lanes: 'Task diagram (last 3 s)', read: 'read', show: 'screen', go: 'go', stop: 'stop', detect: 'detected', bench: 'bench: replayed readings', crash: 'crash!', screen: 'Screen', silent: 'sensor silent' },
}

type F = { t?: number; x?: number; speed?: number; obstacle?: number | null; gap?: number | null; reading?: number | null; bench?: boolean; detect?: number; crashed?: boolean; screen?: string }
type Ev = { t: number; kind: string; text?: string }

const COLORS: Record<string, string> = { read: '#219ebc', show: '#8338ec', go: '#2a9d8f', stop: '#d00000' }

/** The corridor (top) and a lane per program task with what it did (bottom). */
export default function TasksView({ frame, run, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const now = f.t ?? 0
  const W = 560
  const H = 300
  const S = 0.4
  const ox = 30
  const events = ((run?.events ?? []) as Ev[]).filter((e) => e.t <= now + 1e-6 && e.t >= now - 3)
  const lanes = [...new Set(events.filter((e) => e.text).map((e) => e.text as string))].slice(0, 4)
  const lx = (tt: number) => 110 + ((tt - (now - 3)) / 3) * (W - 130)
  const detectAt = (run?.events ?? []).find((e) => e.kind === 'detect' && e.t <= now)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label="tasks">
      {/* corridor */}
      <rect x={0} y={20} width={W} height={70} fill="currentColor" fillOpacity={0.04} />
      {f.bench ? (
        <text x={ox} y={60} fontSize={13} fill="currentColor">
          {t.bench}: {f.reading === null || f.reading === undefined || f.reading < 0 ? t.silent : `${Math.round(f.reading)} мм`}
        </text>
      ) : (
        <g>
          <rect x={ox + (f.x ?? 0) * S - 56 * S} y={35} width={136 * S} height={40} rx={6} fill="#ffd166" stroke="#333" />
          <circle cx={ox + ((f.x ?? 0) + 80) * S} cy={55} r={4} fill="#219ebc" />
          {f.obstacle !== null && f.obstacle !== undefined && <rect x={ox + f.obstacle * S} y={25} width={14} height={60} fill="#6c757d" />}
          {f.gap !== null && f.gap !== undefined && f.gap <= (f.detect ?? 200) && <rect x={ox + ((f.obstacle ?? 0) - (f.detect ?? 200)) * S} y={88} width={(f.detect ?? 200) * S} height={3} fill="#d00000" />}
          <text x={W - 10} y={16} fontSize={12} textAnchor="end" fill="currentColor">
            {Math.round(f.speed ?? 0)} мм/с{f.gap !== null && f.gap !== undefined ? ` · d = ${Math.round(f.gap)} мм` : ''}
          </text>
          {f.crashed && (
            <text x={W / 2} y={16} fontSize={13} textAnchor="middle" fill="#d00000">
              {t.crash}
            </text>
          )}
        </g>
      )}
      {f.screen ? (
        <text x={10} y={16} fontSize={12} fill="currentColor">
          {t.screen}: {f.screen}
        </text>
      ) : null}
      {/* task lanes */}
      <text x={10} y={112} fontSize={12} fill="currentColor">
        {t.lanes}
      </text>
      {lanes.map((name, i) => {
        const y = 130 + i * 34
        return (
          <g key={name}>
            <text x={10} y={y + 14} fontSize={12} fill="currentColor">
              {name}()
            </text>
            <line x1={110} y1={y + 10} x2={W - 20} y2={y + 10} stroke="currentColor" strokeOpacity={0.15} />
            {events
              .filter((e) => e.text === name && COLORS[e.kind])
              .map((e, j) => (
                <rect key={j} x={lx(e.t) - 1.5} y={e.kind === 'read' ? y + 2 : y} width={e.kind === 'read' ? 3 : 5} height={e.kind === 'read' ? 16 : 20} fill={COLORS[e.kind]} />
              ))}
          </g>
        )
      })}
      {detectAt && detectAt.t >= now - 3 && <line x1={lx(detectAt.t)} y1={120} x2={lx(detectAt.t)} y2={H - 24} stroke="#d00000" strokeDasharray="4 3" />}
      {Object.entries(COLORS).map(([k, c], i) => (
        <g key={k}>
          <rect x={110 + i * 95} y={H - 16} width={10} height={10} fill={c} />
          <text x={124 + i * 95} y={H - 7} fontSize={11} fill="currentColor">
            {t[k as 'read' | 'show' | 'go' | 'stop']}
          </text>
        </g>
      ))}
      <g>
        <line x1={110 + 4 * 95} y1={H - 11} x2={124 + 4 * 95} y2={H - 11} stroke="#d00000" strokeDasharray="4 3" />
        <text x={128 + 4 * 95} y={H - 7} fontSize={11} fill="currentColor">
          {t.detect}
        </text>
      </g>
    </svg>
  )
}
