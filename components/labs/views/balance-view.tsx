'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { sensor: 'Датчик наклона', state: { flat: 'ровно', left: 'влево', right: 'вправо', up: 'вверх', down: 'вниз', shake: 'тряска' }, load: 'груз', cw: 'противовес', base: 'опора', hand: 'рука наклоняет', screen: 'Экран', mount: 'крепление' },
  kk: { sensor: 'Еңіс датчигі', state: { flat: 'тегіс', left: 'солға', right: 'оңға', up: 'жоғары', down: 'төмен', shake: 'шайқалу' }, load: 'жүк', cw: 'қарсы салмақ', base: 'тірек', hand: 'қол еңкейтеді', screen: 'Экран', mount: 'бекітпе' },
  en: { sensor: 'Tilt sensor', state: { flat: 'flat', left: 'left', right: 'right', up: 'up', down: 'down', shake: 'shake' }, load: 'load', cw: 'counterweight', base: 'base', hand: 'hand tilts', screen: 'Screen', mount: 'mount' },
}

const LIGHT: Record<string, string> = { off: '#adb5bd', pink: '#ff8fab', violet: '#9d4edd', blue: '#3a86ff', azure: '#4cc9f0', teal: '#2a9d8f', green: '#38b000', yellow: '#ffd60a', orange: '#fb8500', red: '#e63946', white: '#ffffff' }
const ARROW: Record<string, string> = { flat: '●', left: '◀', right: '►', up: '▲', down: '▼', shake: '≋' }

type F = { tray?: number; hand?: { roll: number; pitch: number }; b?: number; load?: { m: number; x: number } | null; cw?: { m: number; x: number } | null; mount?: number; state?: keyof (typeof T)['ru']['state']; light?: string; screen?: string }

/** The stand from the front: the hand tilts the whole stand, the tray rocks on its base. */
export default function BalanceView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const W = 560
  const H = 300
  const s = 1.6
  const cx = W / 2
  const groundY = 230
  const b = f.b ?? 20
  const state = f.state ?? 'flat'
  const handRoll = f.hand?.roll ?? 0
  const handPitch = f.hand?.pitch ?? 0
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label={`${t.sensor}: ${t.state[state]}`}>
      <g transform={`rotate(${handRoll} ${cx} ${groundY})`}>
        {/* table and base */}
        <rect x={cx - 170} y={groundY} width={340} height={12} fill="#8d6e63" />
        <rect x={cx - b * s} y={groundY - 40} width={2 * b * s} height={40} fill="#adb5bd" stroke="#495057" />
        <text x={cx} y={groundY - 14} fontSize={10} textAnchor="middle" fill="#212529">
          {t.base} {Math.round(2 * b)} мм
        </text>
        {/* tray, turning about the base edge it rests on */}
        <g transform={`rotate(${f.tray ?? 0} ${cx + Math.sign(f.tray ?? 0) * b * s} ${groundY - 40})`}>
          <rect x={cx - 130 * s * 0.75} y={groundY - 52} width={260 * s * 0.75} height={12} rx={3} fill="#ffd166" stroke="#7f5539" />
          {f.load && (
            <g>
              <rect x={cx + f.load.x * s * 0.75 - 14} y={groundY - 80} width={28} height={28} fill="#457b9d" stroke="#1d3557" />
              <text x={cx + f.load.x * s * 0.75} y={groundY - 62} fontSize={10} textAnchor="middle" fill="#fff">
                {f.load.m} г
              </text>
            </g>
          )}
          {f.cw && (
            <g>
              <circle cx={cx + f.cw.x * s * 0.75} cy={groundY - 64} r={12} fill="#e76f51" stroke="#9d0208" />
              <text x={cx + f.cw.x * s * 0.75} y={groundY - 82} fontSize={10} textAnchor="middle" fill="currentColor">
                {t.cw}
              </text>
            </g>
          )}
          {/* the tilt sensor, turned by its mount */}
          <g transform={`rotate(${f.mount ?? 0} ${cx - 100} ${groundY - 62})`}>
            <rect x={cx - 112} y={groundY - 72} width={24} height={20} rx={3} fill="#fff" stroke="#333" />
            <path d={`M ${cx - 100} ${groundY - 70} l 6 8 h -12 z`} fill="#333" />
          </g>
        </g>
      </g>
      {/* readouts */}
      <rect x={16} y={14} width={170} height={58} rx={8} fill="#fff" stroke="#333" />
      <text x={28} y={34} fontSize={12} fill="#212529" fontWeight={700}>
        {t.sensor}
      </text>
      <text x={28} y={60} fontSize={20} fill="#212529">
        {ARROW[state]} {t.state[state]}
      </text>
      <circle cx={W - 40} cy={40} r={18} fill={LIGHT[f.light ?? 'off'] ?? '#adb5bd'} stroke="#333" />
      {(Math.abs(handRoll) > 0.5 || Math.abs(handPitch) > 0.5) && (
        <text x={W - 70} y={88} fontSize={12} textAnchor="end" fill="#9a3412" fontWeight={700}>
          {t.hand}: {Math.abs(handRoll) >= Math.abs(handPitch) ? `${Math.round(handRoll)}° ↔` : `${Math.round(handPitch)}° ↕`}
        </text>
      )}
      <text x={16} y={H - 12} fontSize={12} fill="currentColor">
        {Math.round(f.tray ?? 0)}° · {t.mount} {f.mount ?? 0}°{f.screen ? ` · ${t.screen}: ${f.screen}` : ''}
      </text>
    </svg>
  )
}
