'use client'

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Hand, RotateCcw } from 'lucide-react'
import { useRef, useState } from 'react'

import { buttonVariants } from '@/components/ui/button'
import { fromEuler, MOUNTS, mul, type Mount } from '@/lib/labs/scenes/imu'
import { cn } from '@/lib/utils'
import type { SceneViewProps } from './types'

const T = {
  ru: { title: 'Платформа с хабом SPIKE: оси X (вперёд), Y (вправо), Z (вниз)', cam: 'Камера', left: 'Повернуть камеру влево', right: 'Повернуть камеру вправо', up: 'Камеру выше', down: 'Камеру ниже', reset: 'Камера по умолчанию', push: 'Толкнуть платформу', tilt: 'Углы хаба', rate: 'Скорость поворота', acc: 'Ускорение', camNote: 'Камера крутится отдельно — хаб от этого не поворачивается.', mount: { flat: 'хаб лежит ровно', turned: 'хаб повёрнут на 90° вправо', reversed: 'хаб развёрнут назад', side: 'хаб стоит на боку' }, yaw: 'курс', pitch: 'тангаж', roll: 'крен', screen: 'Экран' },
  kk: { title: 'SPIKE хабы бар платформа: X (алға), Y (оңға), Z (төмен) осьтері', cam: 'Камера', left: 'Камераны солға бұру', right: 'Камераны оңға бұру', up: 'Камера жоғары', down: 'Камера төмен', reset: 'Әдепкі камера', push: 'Платформаны түрту', tilt: 'Хаб бұрыштары', rate: 'Бұрылу жылдамдығы', acc: 'Үдеу', camNote: 'Камера бөлек айналады — хаб бұрылмайды.', mount: { flat: 'хаб тегіс жатыр', turned: 'хаб оңға 90° бұрылған', reversed: 'хаб артқа бұрылған', side: 'хаб бүйірімен тұр' }, yaw: 'бағыт', pitch: 'тангаж', roll: 'крен', screen: 'Экран' },
  en: { title: 'A platform with a SPIKE hub: axes X (forward), Y (right), Z (down)', cam: 'Camera', left: 'Turn the camera left', right: 'Turn the camera right', up: 'Camera higher', down: 'Camera lower', reset: 'Default camera', push: 'Push the platform', tilt: 'Hub angles', rate: 'Turn rate', acc: 'Acceleration', camNote: 'The camera turns on its own — the hub does not.', mount: { flat: 'hub lying flat', turned: 'hub turned 90° right', reversed: 'hub facing back', side: 'hub on its side' }, yaw: 'heading', pitch: 'pitch', roll: 'roll', screen: 'Screen' },
}

type V3 = [number, number, number]
type M3 = [V3, V3, V3]
const ap = (m: M3, v: V3): V3 => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]) as V3
const LAMP: Record<number, string> = { 6: '#38b000', 9: '#ef233c', 7: '#ffd60a', 3: '#3a86ff', 10: '#ffffff', 0: '#222' }

function box(hx: number, hy: number, hz: number): { c: V3[]; f: number[][] } {
  const c: V3[] = []
  for (const x of [-hx, hx]) for (const y of [-hy, hy]) for (const z of [-hz, hz]) c.push([x, y, z])
  // Corner index = 4·(x>0) + 2·(y>0) + (z>0).
  return { c, f: [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] }
}
const HUB = box(0.044, 0.028, 0.016)
const PLAT = box(0.13, 0.085, 0.006)

/** 3D view of the platform and the hub from a camera the learner turns (drag, buttons, arrow keys). */
export default function ImuView({ config, params, frame, lang, input, running }: SceneViewProps) {
  const t = T[lang]
  const f = frame as { plat?: V3; hub?: M3; mount?: Mount; rep?: V3; rate?: V3; acc?: V3; lamp?: number; screen?: string }
  const [cam, setCam] = useState({ yaw: -35, el: 28 })
  const drag = useRef<{ x: number; y: number } | null>(null)
  const plat = f.plat ?? [0, 0, 0]
  const mount = (f.mount ?? (config.mount as Mount) ?? (params as { mount?: Mount }).mount ?? 'flat') as Mount
  const P = fromEuler(plat[0], plat[1], plat[2]) as M3
  const H = (f.hub as M3 | undefined) ?? (mul(P, MOUNTS[mount] ?? MOUNTS.flat) as M3)
  const W = 520
  const Hh = 300
  const s = 1150
  const cy = (cam.yaw * Math.PI) / 180
  const el = (cam.el * Math.PI) / 180
  // World (x forward, y right, z down) → screen; returns [sx, sy, depth].
  const proj = (p: V3): V3 => {
    const up = -p[2]
    const x = p[0] * Math.cos(cy) - p[1] * Math.sin(cy)
    const y = p[0] * Math.sin(cy) + p[1] * Math.cos(cy)
    return [W / 2 + y * s, Hh * 0.62 - (up * Math.cos(el) + x * Math.sin(el)) * s, x * Math.cos(el) - up * Math.sin(el)]
  }
  const faces: { pts: V3[]; fill: string; depth: number; stroke: string }[] = []
  const addBox = (b: typeof HUB, R: M3, offset: V3, fill: string[], stroke: string) =>
    b.f.forEach((idx, k) => {
      const pts = idx.map((i) => proj(ap(R, b.c[i]).map((v, j) => v + offset[j]) as V3))
      faces.push({ pts, fill: fill[k % fill.length], depth: pts.reduce((a, p) => a + p[2], 0) / pts.length, stroke })
    })
  addBox(PLAT, P, [0, 0, 0], ['#c9b48a', '#b59e72', '#d8c59c'], '#6b5a3a')
  const hubOffset = ap(P, [0, 0, -0.024])
  addBox(HUB, H, hubOffset, ['#f2f2f2', '#d9d9d9', '#e9e9e9', '#cfcfcf', '#ececec', '#dadada'], '#555')
  faces.sort((a, b) => b.depth - a.depth)
  const o = proj(hubOffset)
  const axes = (['x', 'y', 'z'] as const).map((n, i) => {
    const d: V3 = [0, 0, 0]
    d[i] = 0.085
    const e = proj(ap(H, d).map((v, j) => v + hubOffset[j]) as V3)
    return { n: n.toUpperCase(), e, color: ['#e63946', '#2a9d8f', '#3a86ff'][i] }
  })
  const turn = (dy: number, de: number) => setCam((c) => ({ yaw: ((c.yaw + dy + 540) % 360) - 180, el: Math.max(-10, Math.min(80, c.el + de)) }))
  const rep = f.rep ?? [0, 0, 0]
  const fmt = (v: number | undefined, d = 1) => (v === undefined ? '—' : v.toLocaleString(lang === 'en' ? 'en' : 'ru', { minimumFractionDigits: d, maximumFractionDigits: d }))

  return (
    <div className="grid gap-3">
      <svg
        viewBox={`0 0 ${W} ${Hh}`}
        className="w-full touch-none rounded-(--radius-md) border-(length:--stroke-thin) border-outline bg-surface-2 select-none"
        role="img"
        aria-label={`${t.title}. ${t.mount[mount]}. ${t.pitch} ${fmt(rep[1])}°, ${t.roll} ${fmt(rep[2])}°, ${t.yaw} ${fmt(rep[0])}°`}
        tabIndex={0}
        onKeyDown={(e) => {
          const k = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]
          if (k) {
            e.preventDefault()
            turn(k[0], k[1])
          }
        }}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY }
          ;(e.target as Element).setPointerCapture?.(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          turn((e.clientX - drag.current.x) * 0.5, -(e.clientY - drag.current.y) * 0.4)
          drag.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {faces.map((fc, i) => (
          <polygon key={i} points={fc.pts.map((p) => `${p[0]},${p[1]}`).join(' ')} fill={fc.fill} stroke={fc.stroke} strokeWidth={1} strokeLinejoin="round" />
        ))}
        {f.lamp !== undefined && f.lamp >= 0 && <circle cx={o[0]} cy={o[1] - 4} r={6} fill={LAMP[f.lamp] ?? '#999'} stroke="#333" />}
        {axes.map((a) => (
          <g key={a.n}>
            <line x1={o[0]} y1={o[1]} x2={a.e[0]} y2={a.e[1]} stroke={a.color} strokeWidth={3} markerEnd="" />
            <circle cx={a.e[0]} cy={a.e[1]} r={9} fill={a.color} />
            <text x={a.e[0]} y={a.e[1] + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#fff">
              {a.n}
            </text>
          </g>
        ))}
        <text x={10} y={18} fontSize={12} fill="currentColor">
          {t.mount[mount]}
        </text>
        {f.screen ? (
          <text x={W - 10} y={18} textAnchor="end" fontSize={13} fontWeight={700} fill="currentColor" data-testid="lab-screen">
            {t.screen}: {f.screen}
          </text>
        ) : null}
      </svg>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">{t.cam}</span>
        {(
          [
            [ArrowLeft, t.left, -15, 0],
            [ArrowRight, t.right, 15, 0],
            [ArrowUp, t.up, 0, 10],
            [ArrowDown, t.down, 0, -10],
          ] as const
        ).map(([Icon, label, dy, de]) => (
          <button key={label} type="button" className={buttonVariants({ size: 'icon-sm', variant: 'secondary' })} aria-label={label} title={label} onClick={() => turn(dy, de)}>
            <Icon aria-hidden />
          </button>
        ))}
        <button type="button" className={buttonVariants({ size: 'icon-sm', variant: 'secondary' })} aria-label={t.reset} title={t.reset} onClick={() => setCam({ yaw: -35, el: 28 })}>
          <RotateCcw aria-hidden />
        </button>
        {input && (
          <button type="button" className={cn(buttonVariants({ size: 'sm', variant: 'secondary' }), 'ml-auto')} disabled={!running} onClick={() => input('push', 6)}>
            <Hand aria-hidden /> {t.push}
          </button>
        )}
      </div>
      <p className="m-0 text-xs text-muted-foreground">{t.camNote}</p>
      <dl className="grid grid-cols-3 gap-2 text-sm tabular-nums">
        <div>
          <dt className="font-bold">{t.tilt}</dt>
          <dd className="m-0">
            {t.pitch} {fmt(rep[1])}°<br />
            {t.roll} {fmt(rep[2])}°<br />
            {t.yaw} {fmt(rep[0])}°
          </dd>
        </div>
        <div>
          <dt className="font-bold">{t.rate}</dt>
          <dd className="m-0">
            X {fmt(f.rate?.[0])}°/s<br />Y {fmt(f.rate?.[1])}°/s<br />Z {fmt(f.rate?.[2])}°/s
          </dd>
        </div>
        <div>
          <dt className="font-bold">{t.acc}</dt>
          <dd className="m-0">
            X {fmt(f.acc?.[0], 2)}<br />Y {fmt(f.acc?.[1], 2)}<br />Z {fmt(f.acc?.[2], 2)} m/s²
          </dd>
        </div>
      </dl>
    </div>
  )
}
