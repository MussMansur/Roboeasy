'use client'

import { PIGMENTS, type Patch } from '@/lib/labs/scenes/optics'
import type { SceneViewProps } from './types'

const T = {
  ru: { sensor: 'Датчик цвета', refl: 'отражение', color: 'цвет', unknown: 'неизвестно', height: 'высота', spot: 'пятно', tilt: 'наклон', shield: 'кожух', room: 'свет в комнате', screen: 'Экран', gloss: 'глянец' },
  kk: { sensor: 'Түс датчигі', refl: 'шағылу', color: 'түс', unknown: 'белгісіз', height: 'биіктік', spot: 'дақ', tilt: 'еңіс', shield: 'қаптама', room: 'бөлмедегі жарық', screen: 'Экран', gloss: 'жылтыр' },
  en: { sensor: 'Colour sensor', refl: 'reflection', color: 'colour', unknown: 'unknown', height: 'height', spot: 'spot', tilt: 'tilt', shield: 'shield', room: 'room light', screen: 'Screen', gloss: 'gloss' },
}

const CODE_NAME: Record<number, string> = { 0: 'BLACK', 1: 'MAGENTA', 2: 'PURPLE', 3: 'BLUE', 4: 'AZURE', 5: 'TURQUOISE', 6: 'GREEN', 7: 'YELLOW', 8: 'ORANGE', 9: 'RED', 10: 'WHITE' }

type F = { x?: number; h?: number; spot?: number; tilt?: number; shield?: boolean; ambient?: number; refl?: number; code?: number; screen?: string }

const css = (name: string) => {
  const c = PIGMENTS[name]?.rgb ?? [0.5, 0.5, 0.5]
  return `rgb(${c.map((v) => Math.round(Math.min(1, v * 1.1) * 255)).join(',')})`
}

/** A strip of patches seen from the side and from above, with the sensor, its light spot and the readings. */
export default function OpticsView({ frame, params, config, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const sample = typeof config.sample === 'string' ? config.sample : ''
  const patches: Patch[] = sample && PIGMENTS[sample] ? [{ x: 0, w: 40, c: sample }] : ((params.patches as unknown as Patch[]) ?? [])
  const bg = typeof params.bg === 'string' ? params.bg : 'white'
  const matte = config.finish === 'matte'
  const last = patches[patches.length - 1]
  const length = Math.max(Number(params.length ?? 0), last ? last.x + last.w + 10 : 60, (f.x ?? 0) + 20)
  const W = 640
  const sx = (W - 40) / length
  const X = (mm: number) => 20 + mm * sx
  const x = f.x ?? 0
  const h = f.h ?? 8
  const spot = f.spot ?? 6
  const stripY = 150
  const sensorY = stripY - 22 - h * 3
  const amb = Math.max(0, Math.min(100, f.ambient ?? 0))
  const code = f.code ?? -1
  const codeName = code >= 0 ? (CODE_NAME[code] ?? String(code)) : t.unknown
  return (
    <svg
      viewBox={`0 0 ${W} 250`}
      className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2"
      role="img"
      aria-label={`${t.sensor}: ${t.refl} ${Math.round(f.refl ?? 0)}%, ${t.color} ${codeName}`}
    >
      {/* room light */}
      <circle cx={W - 40} cy={28} r={14} fill="#ffd166" opacity={0.15 + (amb / 100) * 0.85} stroke="#b08900" />
      <text x={W - 62} y={32} fontSize={11} textAnchor="end" fill="currentColor">
        {t.room}: {Math.round(amb)}%
      </text>
      {/* strip */}
      <rect x={X(0)} y={stripY} width={length * sx} height={26} fill={css(bg)} stroke="#999" />
      {patches.map((p, i) => (
        <g key={i}>
          <rect x={X(p.x)} y={stripY} width={p.w * sx} height={26} fill={css(p.c)} stroke="#555" strokeWidth={0.5} />
          {p.gloss && !matte && <rect x={X(p.x) + 2} y={stripY + 3} width={Math.max(2, p.w * sx - 4)} height={5} fill="#fff" opacity={0.7} />}
          <text x={X(p.x + p.w / 2)} y={stripY + 44} fontSize={10} textAnchor="middle" fill="currentColor">
            {p.w} мм
          </text>
        </g>
      ))}
      {/* light cone and spot */}
      <polygon points={`${X(x) - 4},${sensorY + 18} ${X(x) + 4},${sensorY + 18} ${X(x + spot / 2)},${stripY} ${X(x - spot / 2)},${stripY}`} fill="#fff59d" opacity={0.55} />
      <ellipse cx={X(x)} cy={stripY + 1} rx={(spot / 2) * sx} ry={3} fill="none" stroke="#e63946" strokeWidth={2} />
      {/* sensor body (tilted), shield */}
      <g transform={`rotate(${f.tilt ?? 0} ${X(x)} ${sensorY + 9})`}>
        <rect x={X(x) - 14} y={sensorY - 10} width={28} height={28} rx={4} fill="#f8f9fa" stroke="#333" strokeWidth={2} />
        <circle cx={X(x)} cy={sensorY + 12} r={4} fill="#333" />
      </g>
      {f.shield && <path d={`M ${X(x) - 24} ${sensorY - 14} V ${stripY - 3} M ${X(x) + 24} ${sensorY - 14} V ${stripY - 3} M ${X(x) - 24} ${sensorY - 14} H ${X(x) + 24}`} stroke="#264653" strokeWidth={4} fill="none" />}
      <text x={X(x)} y={sensorY - 18} fontSize={11} textAnchor="middle" fill="currentColor" fontWeight={700}>
        {t.sensor}
      </text>
      {/* readouts */}
      <text x={20} y={214} fontSize={12} fill="currentColor">
        {t.refl}: {Math.round(f.refl ?? 0)}% · {t.color}: {codeName} · {t.height}: {h} мм · {t.spot}: {spot} мм · {t.tilt}: {f.tilt ?? 0}°{f.shield ? ` · ${t.shield}` : ''}
        {patches.some((p) => p.gloss) ? ` · ${t.gloss}: ${matte ? '—' : '✓'}` : ''}
      </text>
      <rect x={20} y={222} width={14} height={14} fill={code >= 0 ? css(Object.keys(PIGMENTS).find((k) => PIGMENTS[k].code === code && k !== 'pink') ?? 'gray') : 'transparent'} stroke="#333" />
      {f.screen ? (
        <text x={44} y={234} fontSize={13} fill="currentColor" fontWeight={700}>
          {t.screen}: {f.screen}
        </text>
      ) : null}
    </svg>
  )
}
