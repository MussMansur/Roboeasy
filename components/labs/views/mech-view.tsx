'use client'

import { LIGHT_HEX } from '@/components/wedo/blocks'
import type { WedoColor } from '@/lib/wedo/types'
import type { SceneViewProps } from './types'

const T = {
  ru: { title: 'Мотор WeDo вращает вал; на валу механизмы', motor: 'Мотор', jam: 'Заело!', off: 'шестерня снята', names: { crank: 'Колесо с ручкой', rocker: 'Качалка', slider: 'Ползунок', cam: 'Кулачок и флажок' }, turns: 'оборотов', screen: 'Экран', rpm: 'об/мин' },
  kk: { title: 'WeDo моторы білікті айналдырады; білікте механизмдер', motor: 'Мотор', jam: 'Кептелді!', off: 'тісті доңғалақ алынған', names: { crank: 'Тұтқалы доңғалақ', rocker: 'Тербелмелі иінтірек', slider: 'Жүгіртпе', cam: 'Жұдырықша және жалауша' }, turns: 'айналым', screen: 'Экран', rpm: 'айн/мин' },
  en: { title: 'A WeDo motor turns a shaft; mechanisms sit on it', motor: 'Motor', jam: 'Jammed!', off: 'gear removed', names: { crank: 'Wheel with a handle', rocker: 'Rocking lever', slider: 'Slider', cam: 'Cam and flag' }, turns: 'turns', screen: 'Screen', rpm: 'rpm' },
}

interface MechF {
  type: 'crank' | 'rocker' | 'slider' | 'cam'
  r?: number
  rod: number
  guide?: number
  lobes?: number
  lift: number
  ratio?: number
  phase?: number
  linked: boolean
  turns: number
}

/** Side view of each mechanism, drawn from the shaft angle only (nothing moves unless the shaft turns). */
export default function MechView({ frame, lang, run }: SceneViewProps) {
  const t = T[lang]
  const f = frame as { mechs?: MechF[]; jammed?: boolean; on?: boolean; speed?: number; screen?: string; light?: WedoColor; angle?: number }
  const mechs = f.mechs ?? []
  const W = 300
  const H = 230
  const fmt = (v: number) => v.toLocaleString(lang === 'en' ? 'en' : 'ru', { maximumFractionDigits: 1 })
  void run
  return (
    <div className="grid gap-2" role="img" aria-label={`${t.title}. ${mechs.map((m, i) => `${i + 1}: ${t.names[m.type]}, ${fmt(Math.abs(m.turns))} ${t.turns}`).join('; ')}${f.jammed ? `. ${t.jam}` : ''}`}>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="inline-flex items-center gap-1 font-bold">
          <span className="inline-block size-3 rounded-full" style={{ background: f.on ? '#38b000' : '#999' }} aria-hidden /> {t.motor}: {fmt(Math.abs(f.speed ?? 0) * 60)} {t.rpm}
        </span>
        {f.light && f.light !== 'off' && <span className="inline-block size-4 rounded-full border border-outline" style={{ background: LIGHT_HEX[f.light] }} aria-hidden />}
        {f.screen ? (
          <span className="font-bold" data-testid="lab-screen">
            {t.screen}: {f.screen}
          </span>
        ) : null}
        {f.jammed && <span className="font-bold text-(--danger)">{t.jam}</span>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {mechs.map((m, i) => {
          const th = 2 * Math.PI * m.turns + ((m.phase ?? 0) * Math.PI) / 180
          const r = (m.r ?? 20) * 1.4
          const cx = 80
          const cy = 140
          const pin = { x: cx + r * Math.cos(th), y: cy - r * Math.sin(th) }
          const dim = m.linked ? 1 : 0.35
          return (
            <svg key={i} viewBox={`0 0 ${W} ${H}`} className="w-full rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2" aria-hidden>
              <text x={8} y={18} fontSize={13} fontWeight={700} fill="currentColor">
                {i + 1}. {t.names[m.type]}
              </text>
              {i > 0 && (
                <g opacity={dim}>
                  <circle cx={cx - 52} cy={cy + 52} r={14} fill="#bbb" stroke="#555" />
                  <circle cx={m.linked ? cx - 30 : cx - 22} cy={cy + 30} r={18 / Math.max(0.3, m.ratio ?? 1) / 2} fill="#ddd" stroke="#555" />
                  {!m.linked && (
                    <text x={8} y={H - 8} fontSize={11} fill="currentColor">
                      {t.off}
                    </text>
                  )}
                </g>
              )}
              <g opacity={dim}>
                {m.type === 'cam' ? (
                  <>
                    <path d={camPath(cx, cy, 30, m.lift * 1.2, m.lobes ?? 1, th)} fill="#f4a261" stroke="#7a4a1f" strokeWidth={2} />
                    {(() => {
                      const c = -Math.cos((m.lobes ?? 1) * th)
                      const lift = m.lift * 1.2 * Math.max(0, c) ** 2
                      const top = cy - 30 - lift
                      return (
                        <g>
                          <rect x={cx - 4} y={top - 70} width={8} height={70} fill="#8d99ae" />
                          <path d={`M ${cx + 4} ${top - 70} l 40 10 l -40 10 z`} fill="#ef233c" />
                          <line x1={cx - 20} y1={cy - 30 - m.lift * 1.2 - 2} x2={cx + 20} y2={cy - 30 - m.lift * 1.2 - 2} stroke="#999" strokeDasharray="3 3" />
                        </g>
                      )
                    })()}
                  </>
                ) : (
                  <>
                    <circle cx={cx} cy={cy} r={Math.max(r + 8, 30)} fill="#ffd166" stroke="#7a5c00" strokeWidth={2} />
                    <line x1={cx} y1={cy} x2={pin.x} y2={pin.y} stroke="#7a5c00" strokeWidth={3} />
                    <circle cx={pin.x} cy={pin.y} r={6} fill="#ef476f" stroke="#333" />
                  </>
                )}
                {m.type === 'rocker' &&
                  (() => {
                    const px = cx + 150
                    const py = cy - 10
                    const ang = Math.asin(Math.max(-1, Math.min(1, ((m.r ?? 20) / m.rod) * Math.sin(th))))
                    const len = 100
                    const end = { x: px - len * Math.cos(ang), y: py - len * Math.sin(ang) }
                    return (
                      <g>
                        <line x1={pin.x} y1={pin.y} x2={end.x + 20 * Math.cos(ang)} y2={end.y + 20 * Math.sin(ang)} stroke="#118ab2" strokeWidth={4} />
                        <line x1={px} y1={py} x2={end.x} y2={end.y} stroke="#073b4c" strokeWidth={6} strokeLinecap="round" />
                        <circle cx={px} cy={py} r={6} fill="#073b4c" />
                      </g>
                    )
                  })()}
                {m.type === 'slider' &&
                  (() => {
                    const rr = m.r ?? 20
                    const travel = rr * (1 - Math.cos(th)) - (m.rod - Math.sqrt(Math.max(0, m.rod * m.rod - (rr * Math.sin(th)) ** 2)))
                    const k = 1.4
                    const x0 = cx + 40
                    const bx = x0 + travel * k
                    const guide = (m.guide ?? 200) * k
                    return (
                      <g>
                        <rect x={x0 - 4} y={cy - 22} width={guide + 40} height={44} fill="none" stroke="#555" strokeWidth={2} />
                        <line x1={x0 + guide + 36} y1={cy - 26} x2={x0 + guide + 36} y2={cy + 26} stroke="#d62828" strokeWidth={4} />
                        <line x1={pin.x} y1={pin.y} x2={bx} y2={cy} stroke="#118ab2" strokeWidth={4} />
                        <rect x={bx} y={cy - 16} width={32} height={32} rx={4} fill={f.jammed ? '#d62828' : '#06d6a0'} stroke="#333" />
                      </g>
                    )
                  })()}
                {m.type === 'crank' && <line x1={pin.x} y1={pin.y} x2={pin.x} y2={pin.y - 26} stroke="#333" strokeWidth={5} strokeLinecap="round" />}
              </g>
              <text x={W - 8} y={H - 8} textAnchor="end" fontSize={12} fill="currentColor">
                {fmt(Math.abs(m.turns))} {t.turns}
              </text>
            </svg>
          )
        })}
      </div>
    </div>
  )
}

/** A cam disc with `lobes` bumps, turned by θ. */
function camPath(cx: number, cy: number, base: number, lift: number, lobes: number, th: number): string {
  const pts: string[] = []
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * 2 * Math.PI
    const rr = base + lift * Math.max(0, -Math.cos(lobes * (a - Math.PI / 2 + th))) ** 2
    pts.push(`${cx + rr * Math.cos(a)},${cy - rr * Math.sin(a)}`)
  }
  return `M ${pts.join(' L ')} Z`
}
