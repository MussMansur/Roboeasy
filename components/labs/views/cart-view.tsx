'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { track: 'Тележка на дорожке', lift: 'Лебёдка поднимает груз', h: 'высота', v: 'скорость', x: 'путь', kg: 'кг', direct: 'напрямую', pulley: 'через блок 2:1', screen: 'Экран' },
  kk: { track: 'Жолдағы арбаша', lift: 'Шығыр жүкті көтереді', h: 'биіктік', v: 'жылдамдық', x: 'жол', kg: 'кг', direct: 'тікелей', pulley: '2:1 блок арқылы', screen: 'Экран' },
  en: { track: 'A cart on a track', lift: 'A winch lifts a load', h: 'height', v: 'speed', x: 'path', kg: 'kg', direct: 'directly', pulley: 'through a 2:1 pulley', screen: 'Screen' },
}

/** Side view: the track (with the ramp) and the cart, or the winch with its load and a height ruler. */
export default function CartView({ frame, lang, params }: SceneViewProps) {
  const t = T[lang]
  const f = frame as { mode?: string; x?: number; v?: number; slope?: number; rampL?: number; hRamp?: number; h?: number; drum?: number; method?: string; m?: number; screen?: string }
  const mode = f.mode ?? (params as { mode?: string }).mode ?? 'roll'
  const fmt = (n: number | undefined, d = 2) => (n ?? 0).toLocaleString(lang === 'en' ? 'en' : 'ru', { minimumFractionDigits: d, maximumFractionDigits: d })
  const W = 640
  const H = 260
  if (mode === 'lift') {
    const h = f.h ?? 0
    const k = 320
    const groundY = H - 20
    const loadY = groundY - 30 - h * k
    const drumX = 470
    const ang = (f.drum ?? 0) * 360
    const pulley = f.method === 'pulley'
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label={`${t.lift} ${pulley ? t.pulley : t.direct}: ${t.h} ${fmt(h)} m`}>
        <line x1={20} y1={groundY} x2={W - 20} y2={groundY} stroke="#555" strokeWidth={2} />
        {[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((y) => (
          <g key={y}>
            <line x1={60} y1={groundY - 30 - y * k + 15} x2={72} y2={groundY - 30 - y * k + 15} stroke="#555" />
            <text x={56} y={groundY - 26 - y * k + 15} fontSize={10} textAnchor="end" fill="currentColor">
              {fmt(y, 1)} m
            </text>
          </g>
        ))}
        <line x1={66} y1={groundY - 15} x2={66} y2={groundY - 15 - 0.6 * k} stroke="#555" />
        <rect x={drumX - 30} y={20} width={60} height={14} fill="#888" />
        <g transform={`rotate(${ang} ${drumX} 50)`}>
          <circle cx={drumX} cy={50} r={16} fill="#ffd166" stroke="#7a5c00" strokeWidth={2} />
          <line x1={drumX} y1={50} x2={drumX + 16} y2={50} stroke="#7a5c00" strokeWidth={3} />
        </g>
        {pulley ? (
          <g>
            <line x1={drumX - 16} y1={50} x2={200} y2={loadY - 18} stroke="#333" strokeWidth={2} />
            <line x1={160} y1={20} x2={160} y2={loadY - 18} stroke="#333" strokeWidth={2} />
            <circle cx={180} cy={loadY - 18} r={20} fill="none" stroke="#333" strokeWidth={3} />
            <line x1={180} y1={loadY - 2} x2={180} y2={loadY} stroke="#333" strokeWidth={2} />
          </g>
        ) : (
          <line x1={drumX - 16} y1={50} x2={180} y2={loadY} stroke="#333" strokeWidth={2} />
        )}
        <rect x={150} y={loadY} width={60} height={30} rx={4} fill="#118ab2" stroke="#073b4c" strokeWidth={2} />
        <text x={180} y={loadY + 20} textAnchor="middle" fontSize={12} fill="#fff" fontWeight={700}>
          {fmt(f.m ?? 0, 2)} {t.kg}
        </text>
        <text x={W - 20} y={H - 30} textAnchor="end" fontSize={13} fill="currentColor">
          {t.h}: {fmt(h, 3)} m · {pulley ? t.pulley : t.direct}
        </text>
      </svg>
    )
  }
  const x = f.x ?? 0
  const span = Math.max(2.5, (f.rampL ?? 0) + 2)
  const k = (W - 60) / span
  const ramp = mode === 'ramp'
  const slopeDeg = ramp ? Math.max(3, f.slope || 20) : (f.slope ?? 0)
  const rampH = ramp ? (f.hRamp ?? 0.2) * k : 0
  const groundY = H - 40
  const x0 = 30
  // Track height at path s (ramp first, then flat).
  const yAt = (s: number) => (ramp ? groundY - (s < (f.rampL ?? 0) ? ((f.rampL ?? 0) - s) * Math.sin((slopeDeg * Math.PI) / 180) * k : 0) : groundY - s * Math.sin((slopeDeg * Math.PI) / 180) * k)
  const xAt = (s: number) => x0 + (ramp ? (s < (f.rampL ?? 0) ? s * Math.cos((slopeDeg * Math.PI) / 180) : (f.rampL ?? 0) * Math.cos((slopeDeg * Math.PI) / 180) + (s - (f.rampL ?? 0))) : s * Math.cos((slopeDeg * Math.PI) / 180)) * k
  const pts = Array.from({ length: 41 }, (_, i) => (i / 40) * span).map((s) => `${xAt(s)},${yAt(s)}`)
  const cx = xAt(x)
  const cy = yAt(x)
  const tilt = ramp ? (x < (f.rampL ?? 0) ? slopeDeg : 0) : -slopeDeg
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label={`${t.track}: ${t.x} ${fmt(x)} m, ${t.v} ${fmt(f.v)} m/s`}>
      <polyline points={pts.join(' ')} fill="none" stroke="#6b5a3a" strokeWidth={4} />
      {Array.from({ length: Math.floor(span / 0.5) + 1 }, (_, i) => i * 0.5).map((s) => (
        <g key={s}>
          <line x1={xAt(s)} y1={yAt(s) + 4} x2={xAt(s)} y2={yAt(s) + 12} stroke="#555" />
          <text x={xAt(s)} y={yAt(s) + 24} fontSize={10} textAnchor="middle" fill="currentColor">
            {fmt(s, 1)}
          </text>
        </g>
      ))}
      {rampH > 0 && <line x1={x0 - 6} y1={groundY} x2={x0 - 6} y2={groundY - rampH} stroke="#e63946" strokeWidth={2} />}
      <g transform={`translate(${cx} ${cy}) rotate(${tilt})`}>
        <rect x={-26} y={-30} width={52} height={22} rx={4} fill="#ffb703" stroke="#7a5c00" strokeWidth={2} />
        <circle cx={-15} cy={-6} r={6} fill="#333" />
        <circle cx={15} cy={-6} r={6} fill="#333" />
        <text x={0} y={-15} textAnchor="middle" fontSize={10} fontWeight={700} fill="#333">
          {fmt(f.m ?? 0, 1)} {t.kg}
        </text>
      </g>
      <text x={W - 20} y={20} textAnchor="end" fontSize={13} fill="currentColor">
        {t.x} {fmt(x)} m · {t.v} {fmt(f.v)} m/s
      </text>
      {f.screen ? (
        <text x={20} y={20} fontSize={13} fontWeight={700} fill="currentColor" data-testid="lab-screen">
          {t.screen}: {f.screen}
        </text>
      ) : null}
    </svg>
  )
}
