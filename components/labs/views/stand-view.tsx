'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { a: 'Мотор A', b: 'Мотор B', out: 'Стрелка за шестернёй', rel: 'относит.', abs: 'абсолют.', speed: 'скорость', hand: 'вал крутит рука', mark: 'метка', wall: 'упор', screen: 'Экран', mode: { coast: 'накат', brake: 'тормоз', hold: 'удержание', speed: 'вращение', pos: 'к позиции' } },
  kk: { a: 'A моторы', b: 'B моторы', out: 'Тісті доңғалақтан кейінгі тілше', rel: 'салыст.', abs: 'абсолют.', speed: 'жылдамдық', hand: 'білікті қол бұрайды', mark: 'белгі', wall: 'тірек', screen: 'Экран', mode: { coast: 'еркін', brake: 'тежеу', hold: 'ұстау', speed: 'айналу', pos: 'позицияға' } },
  en: { a: 'Motor A', b: 'Motor B', out: 'Pointer after the gear', rel: 'relative', abs: 'absolute', speed: 'speed', hand: 'a hand turns the shaft', mark: 'mark', wall: 'stop', screen: 'Screen', mode: { coast: 'coast', brake: 'brake', hold: 'hold', speed: 'running', pos: 'to position' } },
}

type F = { angle?: number; abs?: number; rel?: number; speed?: number; mode?: keyof (typeof T)['ru']['mode']; out?: number; angleB?: number | null; hand?: boolean; wall?: number | null; mark?: number | null; start?: number; screen?: string }

/** One dial: 0° up, clockwise positive (as SPIKE's motor face). */
function Dial({ cx, cy, r, angle, label, color, ticks = true, marks = [] }: { cx: number; cy: number; r: number; angle: number; label: string; color: string; ticks?: boolean; marks?: { at: number; color: string; text: string }[] }) {
  const pt = (deg: number, rr: number) => [cx + rr * Math.sin((deg * Math.PI) / 180), cy - rr * Math.cos((deg * Math.PI) / 180)]
  const [px, py] = pt(angle, r - 8)
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#fff" stroke="#333" strokeWidth={2} />
      {ticks &&
        Array.from({ length: 12 }, (_, i) => i * 30).map((d) => {
          const [x1, y1] = pt(d, r - 2)
          const [x2, y2] = pt(d, r - (d % 90 === 0 ? 12 : 7))
          return <line key={d} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#555" strokeWidth={d % 90 === 0 ? 2 : 1} />
        })}
      {[0, 90, 180, -90].map((d) => {
        const [x, y] = pt(d, r + 12)
        return (
          <text key={d} x={x} y={y + 4} fontSize={10} textAnchor="middle" fill="currentColor">
            {d === 180 ? '±180' : d}
          </text>
        )
      })}
      {marks.map((m) => {
        const [x1, y1] = pt(m.at, r)
        const [x2, y2] = pt(m.at, r - 16)
        const [tx, ty] = pt(m.at, r + 26)
        return (
          <g key={m.text}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={m.color} strokeWidth={4} />
            <text x={tx} y={ty + 4} fontSize={10} textAnchor="middle" fill={m.color} fontWeight={700}>
              {m.text}
            </text>
          </g>
        )
      })}
      <line x1={cx} y1={cy} x2={px} y2={py} stroke={color} strokeWidth={5} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={6} fill="#333" />
      <text x={cx} y={cy + r + 34} fontSize={12} textAnchor="middle" fill="currentColor" fontWeight={700}>
        {label}
      </text>
    </g>
  )
}

/** The motor stand: shaft A (absolute dial), its gear output, motor B, readouts and the hub screen. */
export default function StandView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const abs = f.abs ?? 0
  const hasOut = typeof f.out === 'number' && Math.abs((f.out ?? 0) - (f.angle ?? 0)) > 0.01
  const hasB = typeof f.angleB === 'number'
  const marks: { at: number; color: string; text: string }[] = []
  if (typeof f.mark === 'number') marks.push({ at: f.mark, color: '#e63946', text: t.mark })
  if (typeof f.wall === 'number') marks.push({ at: (((f.wall + (f.start ?? 0) + 180) % 360) + 360) % 360 - 180, color: '#6a040f', text: t.wall })
  const panels = 1 + (hasOut ? 1 : 0) + (hasB ? 1 : 0)
  const W = 220 * panels + 40
  const H = 300
  const fmt = (n: number | undefined) => Math.round(n ?? 0).toString()
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label={`${t.a}: ${t.rel} ${fmt(f.rel)}°, ${t.abs} ${abs}°, ${t.speed} ${fmt(f.speed)}°/s`}>
      <Dial cx={130} cy={120} r={80} angle={abs} label={t.a} color="#ffb703" marks={marks} />
      {hasOut && <Dial cx={350} cy={120} r={80} angle={f.out ?? 0} label={t.out} color="#118ab2" />}
      {hasB && <Dial cx={hasOut ? 570 : 350} cy={120} r={80} angle={(f.angleB ?? 0) % 360} label={t.b} color="#06d6a0" />}
      <text x={20} y={H - 36} fontSize={12} fill="currentColor">
        {t.rel}: {fmt(f.rel)}° · {t.abs}: {abs}° · {t.speed}: {fmt(f.speed)}°/s · {f.mode ? t.mode[f.mode] : ''}
      </text>
      {f.hand ? (
        <text x={20} y={H - 16} fontSize={12} fill="#9a3412" fontWeight={700}>
          {t.hand}
        </text>
      ) : null}
      {f.screen ? (
        <text x={W - 20} y={22} fontSize={14} textAnchor="end" fontWeight={700} fill="currentColor" data-testid="lab-screen">
          {t.screen}: {f.screen}
        </text>
      ) : null}
    </svg>
  )
}
