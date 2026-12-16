import type { Locale } from '@/lib/i18n/config'
export type Sample = {
  t: number
  x: number
  z: number
  path: number
  speed: number
  amps: number
  volts: number
  hits: number
  nearest: number | null
}
export function Trace({ points, cursor, lang }: { points: Sample[]; cursor: number; lang: Locale }) {
  const last = points.at(-1)
  if (!last) return null
  const i = lang === 'ru' ? 0 : lang === 'en' ? 1 : 2
  const active = points[Math.min(points.length - 1, cursor)]
  const plot = (key: 'speed' | 'amps', limit: number) =>
    points
      .map((v, j) => (j * 200) / Math.max(1, points.length - 1) + ',' + (69 - Math.min(1, v[key] / limit) * 65))
      .join(' ')
  return (
    <div className="grid min-w-0 gap-1 text-xs">
      <span>
        {last.t.toFixed(2)} s · Σ {last.path.toFixed(1)} cm · {['Контакты', 'Contacts', 'Жанасу'][i]} {last.hits} ·
        min HC-SR04 {last.nearest?.toFixed(1) ?? '—'} cm
      </span>
      <div className="flex items-center gap-2">
        <svg
          viewBox="0 0 300 300"
          className="w-1/4 rounded border bg-white"
          aria-label={['Траектория', 'Path', 'Жол'][i]}
        >
          <polyline
            points={points.map((p) => p.x + ',' + p.z).join(' ')}
            stroke="#0e7490"
            strokeWidth="4"
            fill="none"
          />
          <circle cx={active.x} cy={active.z} r="7" fill="#bf3906" />
        </svg>
        <svg viewBox="0 0 200 70" className="w-2/3 rounded border bg-white">
          <polyline points={plot('speed', 100)} stroke="#0e7490" strokeWidth="1.5" fill="none" />
          <polyline points={plot('amps', 6)} stroke="#c2410c" strokeWidth="1.5" fill="none" />
          <path
            d={'M' + (Math.min(cursor, points.length - 1) * 200) / Math.max(1, points.length - 1) + ' 0v70'}
            stroke="#374151"
          />
        </svg>
      </div>
      <span>
        <b className="text-cyan-700">{active.speed.toFixed(1)} cm/s</b> ·{' '}
        <b className="text-orange-700">{active.amps.toFixed(2)} A</b> · {active.volts.toFixed(2)} V ·{' '}
        {active.t.toFixed(2)} s
      </span>
    </div>
  )
}
