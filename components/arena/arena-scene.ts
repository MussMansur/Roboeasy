import type * as THREE_NS from 'three'
import type { OrbitControls as OrbitControlsType } from 'three/examples/jsm/controls/OrbitControls.js'

import type { RobotState } from '@/lib/arena/robot'
import { ROBOT, type World, solids } from '@/lib/arena/world'
import type { createToon as CreateToon } from '@/components/electronics/three/toon'

/**
 * The 3D Robo-arena: the floor with lines and zones, walls, cubes, and the
 * robot car (wheels turn, the LED and line sensors light up, a sonar beam
 * shows what the ultrasonic sensor sees, a trail shows the way it drove).
 * World centimetres map to scene units: x → X, y (down the mat) → Z, up is Y.
 * Same cartoon look as the lab bench. Draws only when something changes.
 */

type Three = typeof THREE_NS

export interface ArenaModules {
  THREE: Three
  OrbitControls: typeof OrbitControlsType
  RoundedBoxGeometry: typeof import('three/examples/jsm/geometries/RoundedBoxGeometry.js').RoundedBoxGeometry
  createToon: typeof CreateToon
  mergeGeometries: typeof import('three/examples/jsm/utils/BufferGeometryUtils.js').mergeGeometries
}

export type ArenaView = 'iso' | 'top' | 'chase'

export interface ArenaScene {
  setWorld(world: World): void
  setRobot(s: RobotState | null): void
  setView(view: ArenaView): void
  setTrail(on: boolean): void
  resetTrail(): void
  /** How many checkpoints are passed (they turn green). */
  setPassed(n: number): void
  dispose(): void
}

const PX = 4 // floor texture pixels per centimetre
const TRAIL_MAX = 6000
const WALL_H = 9

const COLORS = {
  mat: '#f6f3ea',
  grid: '#e6e0d0',
  start: '#1a73e8',
  finish: '#1f9d55',
  checkpoint: '#f2a900',
  garage: '#ef6c2f',
  ring: '#e9e4d6',
}

export function drawFloor(world: World): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.round(world.w * PX)
  c.height = Math.round(world.h * PX)
  const g = c.getContext('2d')!
  g.scale(PX, PX)
  g.fillStyle = COLORS.mat
  g.fillRect(0, 0, world.w, world.h)
  g.strokeStyle = COLORS.grid
  g.lineWidth = 0.25
  for (let x = 10; x < world.w; x += 10) {
    g.beginPath()
    g.moveTo(x, 0)
    g.lineTo(x, world.h)
    g.stroke()
  }
  for (let y = 10; y < world.h; y += 10) {
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(world.w, y)
    g.stroke()
  }
  if (world.ring) {
    g.fillStyle = COLORS.ring
    g.beginPath()
    g.arc(world.ring.x, world.ring.y, world.ring.r, 0, Math.PI * 2)
    g.fill()
  }
  for (const z of world.zones) {
    const color = COLORS[z.kind]
    g.fillStyle = color + '24'
    g.fillRect(z.x, z.y, z.w, z.h)
    if (z.kind === 'finish') {
      // A chequered strip along the far edge.
      const s = 3
      for (let y = z.y, row = 0; y < z.y + z.h; y += s, row++)
        for (let x = z.x + z.w - 2 * s, col = 0; col < 2; x += s, col++) {
          g.fillStyle = (row + col) % 2 ? '#1b1f2a' : '#ffffff'
          g.fillRect(x, y, s, Math.min(s, z.y + z.h - y))
        }
    }
    g.strokeStyle = color
    g.lineWidth = 0.8
    g.setLineDash(z.kind === 'start' ? [2, 1.4] : [])
    g.strokeRect(z.x + 0.4, z.y + 0.4, z.w - 0.8, z.h - 0.8)
    g.setLineDash([])
    if (z.label) {
      g.fillStyle = color
      g.font = `bold ${Math.min(z.w, z.h) * 0.42}px system-ui, sans-serif`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(z.label, z.x + z.w / 2, z.y + z.h / 2)
    }
  }
  g.strokeStyle = '#15171d'
  g.lineWidth = ROBOT.lineWidth
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const line of world.lines) {
    g.beginPath()
    line.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)))
    g.stroke()
  }
  if (world.ring) {
    g.beginPath()
    g.arc(world.ring.x, world.ring.y, world.ring.r, 0, Math.PI * 2)
    g.stroke()
  }
  return c
}

export function createArenaScene(mods: ArenaModules, el: HTMLElement, label: string): ArenaScene | null {
  const { THREE: T, OrbitControls, RoundedBoxGeometry, createToon, mergeGeometries } = mods
  let renderer: THREE_NS.WebGLRenderer
  try {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  } catch {
    return null
  }
  renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio))
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.setClearColor(0x000000, 0)
  const canvas = renderer.domElement
  canvas.style.display = 'block'
  canvas.style.touchAction = 'none'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', label)
  canvas.dataset.testid = 'arena-canvas'
  el.appendChild(canvas)

  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(38, 1, 1, 5000)
  scene.add(new T.HemisphereLight(0xffffff, 0xd6dde8, 1.5))
  const sun = new T.DirectionalLight(0xffffff, 1.8)
  sun.position.set(-120, 300, 160)
  scene.add(sun)
  const toon = createToon(T, mergeGeometries)
  const cartoon = (root: THREE_NS.Object3D, keep = new Set<THREE_NS.Object3D>()) => {
    toon.toonify(root)
    toon.outline(root, keep)
  }
  const mat = (color: number, extra: Partial<THREE_NS.MeshStandardMaterialParameters> = {}) => new T.MeshStandardMaterial({ color, roughness: 0.7, ...extra })

  // ── Robot ──
  const robot = new T.Group()
  const body = new T.Group()
  robot.add(body)
  const axle = ROBOT.wheelR
  const chassis = new T.Mesh(new RoundedBoxGeometry(17, 1.6, 11, 2, 0.5), mat(0x2f6fde))
  chassis.position.set(0, axle + 0.6, 0)
  body.add(chassis)
  const uno = new T.Mesh(new T.BoxGeometry(6.9, 0.35, 5.3), mat(0x0f7f86))
  uno.position.set(-2.2, axle + 1.6, 0)
  body.add(uno)
  const chip = new T.Mesh(new T.BoxGeometry(3.4, 0.4, 0.9), mat(0x1b1f2a))
  chip.position.set(-1.6, axle + 1.9, 0.9)
  body.add(chip)
  const usb = new T.Mesh(new T.BoxGeometry(1.6, 1.1, 1.2), mat(0xc9ced8, { metalness: 0.8 }))
  usb.position.set(-5.4, axle + 2.1, -1.6)
  body.add(usb)
  const battery = new T.Mesh(new RoundedBoxGeometry(4.2, 2, 5.6, 2, 0.4), mat(0x2a2f3a))
  battery.position.set(-6.2, axle - 0.9, 0)
  body.add(battery)
  // Ultrasonic sensor on a bracket at the front.
  const sonarBoard = new T.Mesh(new T.BoxGeometry(0.4, 2.1, 4.5), mat(0x1d5fbf))
  sonarBoard.position.set(8.4, axle + 2.4, 0)
  body.add(sonarBoard)
  for (const z of [-1.3, 1.3]) {
    const eye = new T.Mesh(new T.CylinderGeometry(0.8, 0.8, 1.2, 18), mat(0xd7dbe3, { metalness: 0.8, roughness: 0.3 }))
    eye.rotation.z = Math.PI / 2
    eye.position.set(9.1, axle + 2.4, z)
    body.add(eye)
    const mesh = new T.Mesh(new T.CircleGeometry(0.55, 18), mat(0x2a2f3a))
    mesh.rotation.y = Math.PI / 2
    mesh.position.set(9.72, axle + 2.4, z)
    body.add(mesh)
  }
  // Caster ball at the back.
  const caster = new T.Mesh(new T.SphereGeometry(1.1, 14, 10), mat(0xc9ced8, { metalness: 0.8 }))
  caster.position.set(-7.2, 1.1, 0)
  body.add(caster)
  // Top LED (D13), buzzer (D12).
  const ledMat = new T.MeshStandardMaterial({ color: 0x7a1d1d, emissive: 0x000000, roughness: 0.4 })
  const led = new T.Mesh(new T.SphereGeometry(0.75, 14, 10), ledMat)
  led.position.set(3, axle + 1.9, -2.6)
  led.userData.keep = true
  body.add(led)
  const buzzer = new T.Mesh(new T.CylinderGeometry(1.1, 1.1, 0.9, 18), mat(0x1b1f2a))
  buzzer.position.set(3, axle + 1.9, 2.4)
  body.add(buzzer)
  // Line sensors under the nose, with an indicator LED each.
  const lineLeds: THREE_NS.Mesh[] = []
  for (const side of [-1, 1]) {
    const s = new T.Mesh(new T.BoxGeometry(1.6, 1.4, 1.2), mat(0x1b1f2a))
    s.position.set(ROBOT.lineX, 1.3, side * ROBOT.lineY)
    body.add(s)
    const m = new T.MeshStandardMaterial({ color: 0x2a4a2a, emissive: 0x000000 })
    const l = new T.Mesh(new T.BoxGeometry(0.6, 0.3, 0.6), m)
    l.position.set(ROBOT.lineX + 0.9, axle + 1.45, side * ROBOT.lineY)
    l.userData.keep = true
    body.add(l)
    lineLeds.push(l)
  }
  // Wheels: a tyre, a yellow hub and spokes, so the turning shows.
  const wheels: THREE_NS.Group[] = []
  for (const side of [-1, 1]) {
    const wheel = new T.Group()
    const tyre = new T.Mesh(new T.CylinderGeometry(axle, axle, 2.4, 28), mat(0x23262e))
    tyre.rotation.x = Math.PI / 2
    wheel.add(tyre)
    const hub = new T.Mesh(new T.CylinderGeometry(2, 2, 2.6, 20), mat(0xffc531))
    hub.rotation.x = Math.PI / 2
    wheel.add(hub)
    for (const r of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
      const spoke = new T.Mesh(new T.BoxGeometry(3.8, 0.7, 2.7), mat(0xe0a400))
      spoke.rotation.z = r
      wheel.add(spoke)
    }
    wheel.position.set(0, axle, side * (ROBOT.track / 2))
    body.add(wheel)
    wheels.push(wheel)
    // Yellow TT gear motor between the wheel and the chassis.
    const motor = new T.Mesh(new T.BoxGeometry(6.4, 2.2, 2.2), mat(0xffd34d))
    motor.position.set(0, axle, side * 3.8)
    body.add(motor)
  }
  cartoon(robot, new Set([...wheels, led]))
  // Toon conversion made new materials: find the live ones again.
  const ledLive = led.material as unknown as THREE_NS.MeshToonMaterial
  const lineLive = lineLeds.map((l) => l.material as unknown as THREE_NS.MeshToonMaterial)
  // Sonar beam: a flat fan from the sensor to the echo.
  const beamGeo = new T.BufferGeometry()
  beamGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(9), 3))
  const beam = new T.Mesh(beamGeo, new T.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28, side: T.DoubleSide, depthWrite: false }))
  beam.position.set(ROBOT.sonarX, axle + 2.4, 0)
  beam.frustumCulled = false
  beam.visible = false
  robot.add(beam)
  scene.add(robot)

  // ── Trail ──
  const trailPos = new Float32Array(TRAIL_MAX * 3)
  const trailGeo = new T.BufferGeometry()
  trailGeo.setAttribute('position', new T.BufferAttribute(trailPos, 3))
  trailGeo.setDrawRange(0, 0)
  const trail = new T.Line(trailGeo, new T.LineBasicMaterial({ color: 0xff3d8b }))
  trail.frustumCulled = false
  scene.add(trail)
  let trailN = 0

  // ── World ──
  const worldRoot = new T.Group()
  scene.add(worldRoot)
  let cubes: THREE_NS.Object3D[] = []
  let checkpointMats: THREE_NS.MeshBasicMaterial[] = []
  let world: World | null = null
  let floorTex: THREE_NS.CanvasTexture | null = null

  function clearWorld() {
    worldRoot.traverse((o) => {
      const m = o as THREE_NS.Mesh
      if (m.geometry) m.geometry.dispose()
    })
    worldRoot.clear()
    floorTex?.dispose()
  }

  function setWorld(w: World) {
    clearWorld()
    world = w
    // A table under the arena.
    const table = new T.Mesh(new T.PlaneGeometry(w.w + 400, w.h + 400), new T.MeshBasicMaterial({ color: 0xdfe6f0 }))
    table.rotation.x = -Math.PI / 2
    table.position.set(w.w / 2, -0.6, w.h / 2)
    worldRoot.add(table)
    floorTex = new T.CanvasTexture(drawFloor(w))
    floorTex.colorSpace = T.SRGBColorSpace
    floorTex.anisotropy = renderer.capabilities.getMaxAnisotropy()
    const floor = new T.Mesh(new T.PlaneGeometry(w.w, w.h), new T.MeshBasicMaterial({ map: floorTex }))
    floor.rotation.x = -Math.PI / 2
    floor.position.set(w.w / 2, 0, w.h / 2)
    worldRoot.add(floor)
    // Checkpoints: an overlay that turns green when passed.
    checkpointMats = []
    for (const z of w.zones.filter((z) => z.kind === 'checkpoint')) {
      const m = new T.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0, depthWrite: false })
      const o = new T.Mesh(new T.PlaneGeometry(z.w, z.h), m)
      o.rotation.x = -Math.PI / 2
      o.position.set(z.x + z.w / 2, 0.05, z.y + z.h / 2)
      worldRoot.add(o)
      checkpointMats.push(m)
    }
    const solid = new T.Group()
    const border = solids(w).slice(0, 4)
    for (const r of solids(w)) {
      const isBorder = border.includes(r)
      const thin = Math.min(r.w, r.h) <= 5
      const h = isBorder ? 6 : thin ? 7 : WALL_H
      const box = new T.Mesh(
        new RoundedBoxGeometry(r.w, h, r.h, 2, Math.min(0.8, Math.min(r.w, r.h) / 2 - 0.01)),
        mat(isBorder ? 0x40507a : thin ? 0x8a96b0 : 0xff8a3d),
      )
      box.position.set(r.x + r.w / 2, h / 2, r.y + r.h / 2)
      solid.add(box)
    }
    cubes = w.cubes.map((c) => {
      const side = c.s * 1.6
      const cube = new T.Mesh(new RoundedBoxGeometry(side, side, side, 2, 0.8), mat(0xe5484d))
      cube.position.set(c.x, side / 2, c.y)
      solid.add(cube)
      return cube
    })
    cartoon(solid, new Set(cubes))
    worldRoot.add(solid)
    resetTrail()
    fit()
    setRobot(null)
  }

  // ── Robot state ──
  let last: RobotState | null = null
  let trailOn = true
  function setRobot(s: RobotState | null) {
    if (!world) return
    last = s
    const pose = s?.pose ?? world.start
    robot.position.set(pose.x, 0, pose.y)
    robot.rotation.y = -pose.a
    wheels[0].rotation.z = -(s?.wheelL ?? 0)
    wheels[1].rotation.z = -(s?.wheelR ?? 0)
    ledLive.emissive.setHex(s?.led ? 0xff2a2a : 0x000000)
    ledLive.color.setHex(s?.led ? 0xff6b6b : 0x7a1d1d)
    lineLive.forEach((m, i) => m.emissive.setHex((i ? s?.lineR : s?.lineL) ? 0x22e06a : 0x000000))
    // The beam shows the last echo.
    const d = s?.sonar
    if (d != null && d > 0) {
      const len = Math.min(d, 400)
      const a = beamGeo.attributes.position as THREE_NS.BufferAttribute
      const sp = 0.12
      a.setXYZ(0, 0, 0, 0)
      a.setXYZ(1, len * Math.cos(sp), 0, len * Math.sin(sp))
      a.setXYZ(2, len * Math.cos(sp), 0, -len * Math.sin(sp))
      a.needsUpdate = true
      beam.visible = true
    } else beam.visible = false
    if (s) s.cubes.forEach((c, i) => cubes[i]?.position.set(c.x, cubes[i].position.y, c.y))
    else world.cubes.forEach((c, i) => cubes[i]?.position.set(c.x, cubes[i].position.y, c.y))
    if (s && trailN < TRAIL_MAX) {
      const px = trailN ? trailPos[(trailN - 1) * 3] : NaN
      const pz = trailN ? trailPos[(trailN - 1) * 3 + 2] : NaN
      if (!trailN || Math.hypot(pose.x - px, pose.y - pz) > 0.8) {
        trailPos.set([pose.x, 0.15, pose.y], trailN * 3)
        trailN++
        trailGeo.setDrawRange(0, trailN)
        trailGeo.attributes.position.needsUpdate = true
      }
    }
    dirty = true
  }

  function resetTrail() {
    trailN = 0
    trailGeo.setDrawRange(0, 0)
    dirty = true
  }

  function setPassed(n: number) {
    checkpointMats.forEach((m, i) => (m.opacity = i < n ? 0.32 : 0))
    dirty = true
  }

  // ── Camera ──
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.12
  controls.maxPolarAngle = Math.PI * 0.47
  controls.minDistance = 40
  controls.maxDistance = 900
  controls.addEventListener('change', () => (dirty = true))
  let view: ArenaView = 'iso'

  function fit() {
    if (!world) return
    const cx = world.w / 2
    const cz = world.h / 2
    const aspect = camera.aspect || 1.6
    const half = (camera.fov * Math.PI) / 360
    // Distance that fits the arena (plus a margin) both ways.
    const need = Math.max((world.h * 0.5) / Math.tan(half), (world.w * 0.53) / (Math.tan(half) * aspect))
    controls.target.set(cx, 0, cz)
    if (view === 'top') camera.position.set(cx, need * 1.05, cz + 0.01)
    else camera.position.set(cx - need * 0.12, need * 0.74, cz + need * 0.64)
    camera.lookAt(controls.target)
    controls.update()
    dirty = true
  }

  function setView(v: ArenaView) {
    view = v
    controls.enabled = v !== 'chase'
    controls.enableRotate = v === 'iso'
    if (v !== 'chase') fit()
    dirty = true
  }

  function chase() {
    const pose = last?.pose ?? world?.start
    if (!pose) return
    const dx = Math.cos(pose.a)
    const dz = Math.sin(pose.a)
    const want = new T.Vector3(pose.x - dx * 48, 30, pose.y - dz * 48)
    camera.position.lerp(want, 0.12)
    camera.lookAt(pose.x + dx * 25, 2, pose.y + dz * 25)
  }

  // ── Loop ──
  let dirty = true
  let raf = 0
  const resize = () => {
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (view !== 'chase') fit()
    dirty = true
  }
  const ro = new ResizeObserver(resize)
  ro.observe(el)
  resize()
  const tick = () => {
    raf = requestAnimationFrame(tick)
    if (view === 'chase') {
      chase()
      dirty = true
    } else if (controls.update()) dirty = true
    if (!dirty) return
    dirty = false
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(tick)
  const onWheel = (e: WheelEvent) => {
    // Plain scrolling scrolls the page; Ctrl + wheel zooms the arena.
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation()
  }
  el.addEventListener('wheel', onWheel, { capture: true })

  return {
    setWorld,
    setRobot,
    setView,
    setTrail(on) {
      trailOn = on
      trail.visible = trailOn
      dirty = true
    },
    resetTrail,
    setPassed,
    dispose() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      el.removeEventListener('wheel', onWheel, { capture: true })
      controls.dispose()
      clearWorld()
      scene.traverse((o) => {
        const m = o as THREE_NS.Mesh
        if (m.geometry) m.geometry.dispose()
      })
      renderer.dispose()
      canvas.remove()
    },
  }
}
