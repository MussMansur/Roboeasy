'use client'

import type { SceneViewProps } from './types'

const T = {
  ru: { near: 'близко', far: 'далеко', sensor: 'датчик', pollen: 'пыльца', seed: 'семечко', held: 'держит', drop: 'не держит', screen: 'Экран', tweezers: 'пинцет', scoop: 'совок' },
  kk: { near: 'жақын', far: 'алыс', sensor: 'датчик', pollen: 'тозаң', seed: 'дән', held: 'ұстайды', drop: 'ұстамайды', screen: 'Экран', tweezers: 'қысқыш', scoop: 'қалақ' },
  en: { near: 'near', far: 'far', sensor: 'sensor', pollen: 'pollen', seed: 'seed', held: 'holds', drop: 'not held', screen: 'Screen', tweezers: 'tweezers', scoop: 'scoop' },
}

type F = {
  drive?: string
  wing1?: number
  wing2?: number
  link?: string
  petals?: number
  insect?: number
  arm?: number
  flowers?: { a: number; pollen?: boolean; label?: string }[]
  carrying?: boolean
  jaw?: number
  seed?: number
  tool?: string
  hold?: number
  screen?: string
  light?: string
}

const rad = (d: number) => (d * Math.PI) / 180

function Flower({ x, y, petals, label, pollen }: { x: number; y: number; petals: number; label?: string; pollen?: boolean }) {
  return (
    <g>
      <line x1={x} y1={y} x2={x} y2={y + 60} stroke="#2d6a4f" strokeWidth={4} />
      {[-1, 1].map((s) => (
        <ellipse key={s} cx={x + s * 14 * Math.sin(rad(petals))} cy={y - 14 * Math.cos(rad(petals))} rx={8} ry={18} transform={`rotate(${s * petals} ${x + s * 14 * Math.sin(rad(petals))} ${y - 14 * Math.cos(rad(petals))})`} fill="#ff8fab" stroke="#c9184a" />
      ))}
      <circle cx={x} cy={y} r={7} fill={pollen ? '#ffd60a' : '#f4a261'} />
      {label && (
        <text x={x} y={y + 78} fontSize={14} fontWeight={700} textAnchor="middle" fill="currentColor">
          {label}
        </text>
      )}
    </g>
  )
}

/** The garden model: wings from the front, the flower and insect from the side, the carousel from above, the beak close up. */
export default function GardenView({ frame, lang }: SceneViewProps) {
  const t = T[lang]
  const f = frame as F
  const W = 560
  const H = 280
  const drive = f.drive ?? 'wings'
  const near = (f.insect ?? 99) < 6
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-h-80 rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" role="img" aria-label={drive}>
      {drive === 'wings' && (
        <g>
          <ellipse cx={W / 2} cy={150} rx={22} ry={40} fill="#6c757d" />
          <circle cx={W / 2} cy={100} r={16} fill="#6c757d" />
          {/* left wing (driven), right wing (linked) */}
          <g transform={`rotate(${-(f.wing1 ?? 0)} ${W / 2 - 18} 140)`}>
            <path d={`M ${W / 2 - 18} 140 L ${W / 2 - 200} 110 L ${W / 2 - 190} 160 Z`} fill="#90e0ef" stroke="#0077b6" />
          </g>
          {f.link !== 'none' && (
            <g transform={`rotate(${f.wing2 ?? 0} ${W / 2 + 18} 140)`}>
              <path d={`M ${W / 2 + 18} 140 L ${W / 2 + 200} 110 L ${W / 2 + 190} 160 Z`} fill="#90e0ef" stroke="#0077b6" />
            </g>
          )}
          <text x={16} y={H - 14} fontSize={12} fill="currentColor">
            {Math.round(f.wing1 ?? 0)}°{f.link !== 'none' ? ` · ${Math.round(f.wing2 ?? 0)}°` : ''}
          </text>
        </g>
      )}
      {drive === 'flower' && (
        <g>
          <Flower x={180} y={130} petals={f.petals ?? 0} />
          {/* the motion sensor and the insect */}
          <rect x={200} y={170} width={26} height={18} rx={3} fill="#fff" stroke="#333" />
          <text x={213} y={204} fontSize={11} textAnchor="middle" fill={near ? '#d00000' : 'currentColor'}>
            {t.sensor}: {near ? t.near : t.far}
          </text>
          {(f.insect ?? 99) < 30 && (
            <g transform={`translate(${190 + (f.insect ?? 0) * 15} 120)`}>
              <ellipse cx={0} cy={0} rx={14} ry={8} fill="#ffb703" stroke="#000" />
              <line x1={-6} y1={-6} x2={-12} y2={-18} stroke="#000" />
              <line x1={6} y1={-6} x2={12} y2={-18} stroke="#000" />
            </g>
          )}
          <text x={16} y={H - 14} fontSize={12} fill="currentColor">
            {Math.round(f.petals ?? 0)}° · {(f.insect ?? 99) < 30 ? `${(f.insect ?? 0).toFixed(1)} см` : ''}
          </text>
        </g>
      )}
      {drive === 'arm' && (
        <g>
          <circle cx={W / 2} cy={H / 2} r={100} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeDasharray="4 4" />
          {(f.flowers ?? []).map((fl) => (
            <g key={fl.a} transform={`translate(${W / 2 + 118 * Math.sin(rad(fl.a))} ${H / 2 - 118 * Math.cos(rad(fl.a))}) scale(0.5)`}>
              <Flower x={0} y={0} petals={60} label={fl.label} pollen={fl.pollen} />
            </g>
          ))}
          <line x1={W / 2} y1={H / 2} x2={W / 2 + 100 * Math.sin(rad(f.arm ?? 0))} y2={H / 2 - 100 * Math.cos(rad(f.arm ?? 0))} stroke="#495057" strokeWidth={5} />
          <ellipse cx={W / 2 + 100 * Math.sin(rad(f.arm ?? 0))} cy={H / 2 - 100 * Math.cos(rad(f.arm ?? 0))} rx={12} ry={8} fill="#ffb703" stroke="#000" />
          {f.carrying && <circle cx={W / 2 + 100 * Math.sin(rad(f.arm ?? 0)) + 10} cy={H / 2 - 100 * Math.cos(rad(f.arm ?? 0)) + 6} r={4} fill="#ffd60a" stroke="#b08900" />}
          <text x={16} y={H - 14} fontSize={12} fill="currentColor">
            {Math.round(((f.arm ?? 0) % 360 + 360) % 360)}°{f.carrying ? ` · ${t.pollen} ✓` : ''}
          </text>
        </g>
      )}
      {drive === 'beak' && (
        <g>
          {f.tool === 'scoop' ? (
            <path d={`M 200 120 Q 280 200 360 120`} fill="none" stroke="#e76f51" strokeWidth={8} />
          ) : (
            [-1, 1].map((s) => <line key={s} x1={180} y1={140} x2={180 + 140 * Math.cos(rad((s * (f.jaw ?? 60)) / 2))} y2={140 + 140 * Math.sin(rad((s * (f.jaw ?? 60)) / 2))} stroke="#e76f51" strokeWidth={8} strokeLinecap="round" />)
          )}
          <circle cx={f.tool === 'scoop' ? 280 : 300} cy={f.tool === 'scoop' ? 150 : 140} r={(f.seed ?? 6) * 1.6} fill="#bc6c25" />
          <text x={16} y={H - 14} fontSize={12} fill="currentColor">
            {f.tool === 'scoop' ? t.scoop : t.tweezers} · {t.seed} {f.seed} мм · {Math.round(f.jaw ?? 60)}°
          </text>
        </g>
      )}
      {f.screen ? (
        <text x={W - 16} y={24} fontSize={13} textAnchor="end" fill="currentColor">
          {t.screen}: {f.screen}
        </text>
      ) : null}
    </svg>
  )
}
