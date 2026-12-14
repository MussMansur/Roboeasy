import { useEffect, useRef, useState } from 'react'
import type { Model, Piece } from '@/lib/electronics/rover'
import type { World } from '@/lib/arena/world'
import type { Drive, Rig } from '@/lib/learn/matrix-sim'
import type { Trial } from '@/lib/electronics/rover-physics'
import type { createStage } from '@/components/electronics/three/rover-scene'

export interface Assembly {
  frame: boolean
  board: boolean
  motors: boolean
  wheels: boolean
  boardZ: number
  boardX: number
  arm: number
  angle: number
  gear: boolean
  finger: number
}
export const built: Assembly = {
  frame: true,
  board: true,
  motors: true,
  wheels: true,
  boardZ: 0,
  boardX: -2,
  arm: 5,
  angle: 90,
  gear: false,
  finger: 6,
}
const arena: World = {
  w: 145,
  h: 100,
  start: { x: 27, y: 50, a: 0 },
  walls: [],
  lines: [],
  cubes: [{ x: 60, y: 50, s: 4 }],
  zones: [{ kind: 'finish', x: 84, y: 33, w: 28, h: 34 }],
}
function modelFor(rig: Rig, a: Assembly): Model {
  const radius = rig.diameter / 2
  const items: Piece[] = []
  if (a.frame) {
    items.push({
      kind: 'frame',
      id: '@frame',
      position: [0, 1.5, 0],
      size: [16, 1, 10],
      mass: 150 + rig.payload,
      angle: 0,
    })
    items.push({
      kind: 'caster',
      id: '@caster',
      position: [-6, 1.1 - radius, 0],
      size: [2.2, 2.2, 2.2],
      mass: 15,
      angle: 0,
    })
  }
  if (a.board)
    items.push({
      kind: 'matrix',
      id: '@board',
      position: [a.boardX, 3, a.boardZ],
      size: [7, 2, 5.6],
      mass: 60,
      angle: 0,
    })
  for (const sign of [-1, 1]) {
    if (a.motors)
      items.push({
        kind: 'motor',
        id: sign < 0 ? 'M1' : 'M2',
        position: [3, 0, sign * 3],
        size: [6, 2, 4],
        mass: 65,
        angle: 0,
      })
    if (a.motors && a.wheels)
      items.push({
        kind: 'wheel',
        id: '@wheels',
        position: [3, 0, (sign * rig.track) / 2],
        size: [2 * radius, 2 * radius, 2],
        mass: 25,
        angle: 0,
      })
  }
  if (a.arm)
    items.push({
      kind: 'servo',
      id: 'RC1',
      position: [5, 3.2, 0],
      size: [2.4, 2.4, 1.6],
      mass: 16,
      angle: 0,
      mechanism: {
        gear: a.gear ? 0 : undefined,
        links: [
          { kind: 'beam', parent: -1, length: a.arm, angle: -90, offset: 1 },
          { kind: 'finger', parent: 0, length: a.finger, angle: 0, offset: 1 },
        ],
      },
    })
  return { items, radius }
}

export default function MatrixStage({
  rig,
  assembly,
  commands,
  run,
  fail,
}: {
  rig: Rig
  assembly: Assembly
  commands: Drive[]
  run: number
  fail: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState(false)
  const [follow, setFollow] = useState(true)
  const camera = useRef<ReturnType<typeof createStage> | null>(null)
  useEffect(() => {
    setError(false)
    let disposed = false,
      frame = 0
    let physics: Trial | undefined
    let stage: ReturnType<typeof createStage> | undefined
    async function start() {
      const [scene, engine] = await Promise.all([
        import('@/components/electronics/three/rover-scene'),
        import('@/lib/electronics/rover-physics'),
      ])
      await engine.initPhysics()
      if (disposed || !canvas.current) return
      const model = modelFor(rig, assembly)
      physics = new engine.Trial(model, arena)
      stage = scene.createStage(canvas.current, arena, model)
      camera.current = stage
      const sim = physics,
        view = stage
      sim.outputs = { servos: { RC1: assembly.angle }, wheels: {}, motors: {} }
      view.sync(sim)
      if (follow) view.follow()
      if (!run || !assembly.frame || !assembly.board || !assembly.motors || !assembly.wheels) return
      let last = performance.now(),
        elapsed = 0,
        i = 0
      function tick(now: number) {
        if (disposed) return
        let delta = Math.max(0, Math.min(50, now - last))
        last = now
        while (delta > 0) {
          const block = commands[i]
          const step = block ? Math.min(delta, block.ms - elapsed) : delta
          sim.advance(step / 1000, (block?.left ?? 0) / 100, (block?.right ?? 0) / 100)
          elapsed += step
          delta -= step
          if (block && elapsed >= block.ms) {
            elapsed = 0
            i++
          }
        }
        view.sync(sim)
        if (i < commands.length || elapsed < 500) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    start().catch(() => {
      if (!disposed) setError(true)
    })
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      stage?.dispose()
      physics?.dispose()
      camera.current = null
    }
  }, [assembly, rig, commands, run])
  return (
    <div className="relative">
      {error && <p role="alert">{fail}</p>}
      <canvas ref={canvas} className="h-72 w-full touch-none rounded-xl" aria-label="MATRIX Mini R4 3D" />
      <button
        type="button"
        className="absolute right-2 top-2 rounded-lg border bg-card px-3 py-1"
        onClick={() => {
          if (follow) camera.current?.home()
          else camera.current?.follow()
          setFollow(!follow)
        }}
      >
        {follow ? '−' : '+'}
      </button>
    </div>
  )
}
