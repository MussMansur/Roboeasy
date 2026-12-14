import { linkagePose } from '@/lib/electronics/linkage'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Piece, XYZ, Model } from '@/lib/electronics/rover'
import { BUILDERS } from './boards'
import { createKit } from './kit'
import { solids, type World } from '@/lib/arena/world'
import type { Trial } from '@/lib/electronics/rover-physics'
import { drawFloor } from '@/components/arena/arena-scene'

function clear(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line) {
      o.geometry.dispose()
      for (const m of [o.material].flat()) {
        m.map?.dispose()
        m.dispose()
      }
    }
  })
  root.clear()
}
function mesh(parent: T.Object3D, g: T.BufferGeometry, c: number, pos: XYZ) {
  const o = new T.Mesh(g, new T.MeshStandardMaterial({ color: c, roughness: 0.62 }))
  o.position.set(...pos)
  parent.add(o)
  return o
}
function box(parent: T.Object3D, size: XYZ, color: number, pos: XYZ, r = 0.15) {
  return mesh(parent, r ? new RoundedBoxGeometry(...size, 2, r) : new T.BoxGeometry(...size), color, pos)
}
function disc(parent: T.Object3D, r: number, h: number, color: number, pos: XYZ) {
  const o = mesh(parent, new T.CylinderGeometry(r, r, h, 36), color, pos)
  o.rotation.x = Math.PI / 2
  return o
}
function gear(parent: T.Group, color: number) {
  mesh(parent, new T.CylinderGeometry(1.35, 1.35, 0.35, 40), color, [0, 0, 0])
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8
    box(parent, [0.42, 0.35, 0.27], color, [1.48*Math.cos(a), 0, 1.48*Math.sin(a)], 0.04).rotation.y = -a
  }
  box(parent, [0.7, 0.06, 0.16], 0x162537, [0.75, 0.19, 0])
}
function renderPart(p: Piece) {
  const group = new T.Group()
  const { position, size } = p
  group.position.set(...position)
  group.rotation.y = (-p.angle * Math.PI) / 180
  const color = p.kind === 'wheel' ? 0x242938 : p.kind === 'frame' ? 0x096476 : p.kind === 'motor' ? 0xffca24 : 0x3264bb
  const dark = 0x183048,
    white = 0xf9fafb,
    gold = 0xffc300
  if (p.kind === 'matrix') {
    box(group, size, 0x182635, [0,0,0])
    box(group, [3.2,0.1,1.8], 0x032b42, [0,1,0])
    for (const z of [-0.4,0,0.4]) box(group,[2.2-z,0.08,0.11],0x55efda,[0,1.08,z])
    for (const side of [-1,1]) {
      for (let i=0;i<4;i++) {
        box(group,[1.25,0.5,0.85],side===1 ? 0xf5c834 : 0x3dafa3,[(i-1.5)*1.55,1,side*2.15])
      }
      box(group,[0.6,0.4,0.6],0xf16045,[side*2.5,1,0])
    }
  } else if (p.kind === 'uno' || p.kind === 'esp32') {
    const board = BUILDERS[p.kind](T, createKit(T, RoundedBoxGeometry))
    board.root.scale.setScalar(0.1)
    board.root.position.y = -1 - board.floor * 0.1
    group.add(board.root)
  } else if (p.kind === 'servo' || p.kind === 'aux') {
    box(group, size, p.kind === 'servo' ? 0x125ec9 : 0xf6af14, [0, 0, 0], 0.15)
    const shaft = new T.Group()
    shaft.name = 'shaft'
    shaft.position.y = 1.5
    group.add(shaft)
    mesh(shaft, new T.CylinderGeometry(0.36, 0.36, 0.6, 16), dark, [0, 0, 0])
    const mechanism = p.mechanism
    const driven = new T.Group()
    if (mechanism?.gear !== undefined) {
      const a = T.MathUtils.degToRad(mechanism.gear)
      gear(shaft, gold)
      gear(driven, 0x40bfa9)
      driven.position.set(3*Math.cos(a), 1.5, 3*Math.sin(a))
      group.add(driven)
      mesh(group, new T.CylinderGeometry(0.27, 0.27, 2.2), dark, [driven.position.x, 0.55, driven.position.z])
    } else if (!mechanism?.links.length) {
      box(shaft, [2.5, 0.22, 0.45], white, [0.75, 0.33, 0])
      box(shaft, [0.35, 0.25, 0.45], 0xf04424, [1.8, 0.34, 0])
    }
    if (mechanism?.links.length) {
      mesh(mechanism.gear === undefined ? shaft : driven,
        new T.CylinderGeometry(0.24, 0.24, 0.95, 16), dark, [0, 0.48, 0])
    }
    const bars = mechanism ? linkagePose(mechanism, 0).map((pose, i) => {
      const link = mechanism.links[i]
      const bar = new T.Group()
      group.add(bar)
      box(bar, [pose.width, pose.height, pose.depth], link.kind === 'finger' ? 0xe95330 : i%2 ? 0x43bcb2 : gold, [0,0,0], 0.07)
      if (link.kind !== 'finger') {
        for (let x = -pose.width/2 + 0.4; x < pose.width/2; x += 0.8)
          mesh(bar, new T.CylinderGeometry(0.13,0.13,0.04,12), dark, [x,0.17,0])
      }
      return bar
    }) : []
    group.userData.turn = (angle: number) => {
      shaft.rotation.y = -T.MathUtils.degToRad(angle)
      driven.rotation.y = T.MathUtils.degToRad(angle - 2*(mechanism?.gear ?? 0)) + Math.PI/16
      if (mechanism) linkagePose(mechanism, angle).forEach((pose, i) => {
        bars[i].position.set(pose.x, pose.y + 1.5, pose.z)
        bars[i].rotation.y = -pose.angle
      })
    }
    group.userData.turn(p.preview ?? (p.kind === 'servo' ? 90 : 0))
  } else if (p.kind === 'wheel') {
    const r = size[0] / 2
    disc(group, r, 2, color, [0, 0, 0])
    disc(group, r * 0.64, 2.07, white, [0, 0, 0])
    disc(group, 0.75, 2.17, gold, [0, 0, 0])
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12
      box(group, [0.29, 0.12, 1.96], 0x394153, [r * Math.sin(a), r * Math.cos(a), 0], 0.04).rotation.z = -a
      if (i % 4 === 0) disc(group, 0.28, 2.12, dark, [1.29 * Math.sin(a), 1.29 * Math.cos(a), 0])
    }
    box(group, [0.85, 0.25, 2.22], dark, [0.2, 0, 0])
  } else if (p.kind === 'caster') {
    mesh(group, new T.SphereGeometry(1.1), color, [0, 0, 0])
    box(group, [1.6, -position[1] + 1, 1.6], white, [0, (position[1] * -1 + 1) / 2, 0])
  } else if (p.kind === 'sensor') {
    box(group, [0.22, 2.6, 3], 0x1154a4, [0, 0, 0], 0.05)
    box(group, [0.4, 1.3, 1.4], dark, [-0.25, 0.12, 0])
    for (const z of [-0.73, 0.73]) {
      disc(group, 0.68, 1.35, 0xe2e8ee, [0.8, 0, z]).rotation.set(0, 0, Math.PI / 2)
      disc(group, 0.53, 0.1, dark, [1.46, 0, z]).rotation.set(0, 0, Math.PI / 2)
    }
    for (const z of [-0.9, -0.3, 0.3, 0.9]) box(group, [0.1, 0.65, 0.1], gold, [0, -1.28, z])
  } else {
    box(group, size, color, [0, 0, 0], 0.27)
    if (p.kind === 'frame') {
      for (const z of [-4.4, 4.4])
        for (const x of [-7, -4, 0, 4, 7]) mesh(group, new T.CylinderGeometry(0.22, 0.22, 0.1, 12), 0xa7b6c6, [x, 0.52, z])
    }
    if (p.kind === 'gps') box(group, [1.6, 0.45, 1.6], 0xf4e4bc, [0, 0.4, 0])
    if (p.kind === 'gyro') box(group, [0.8, 0.2, 0.8], dark, [0, 0.3, 0])
    if (p.kind === 'ir') box(group, [0.6, 0.2, 0.6], dark, [0.3, -0.5, 0])
    if (p.kind === 'motor') {
      disc(group, 0.94, 4.1, gold, [0, 0, 0])
      box(group, [0.9, 2.05, 4.04], 0x199dba, [2, 0, 0])
    }
  }
  return group
}

// Short harnesses show which modules are attached. The bench keeps the pin-level wiring.
function cables(root: T.Group, model: Model) {
  const board = model.items.find((p) => p.id === '@board')
  if (!board) return
  const x = board.position[0],
    edge = board.kind === 'esp32' ? 1.2 : 2.45
  for (const p of model.items) {
    if (p.kind !== 'motor' && p.kind !== 'sensor' && p.kind !== 'ir') continue
    const [mx, my, mz] = p.position
    const side = mz < 0 ? -1 : 1
    const color = p.kind === 'motor' ? (side < 0 ? 0x1861c8 : 0xef4534) : p.kind === 'sensor' ? 0xf2a900 : 0x202531
    const offset = p.kind === 'motor' ? 0 : p.kind === 'sensor' ? 1 : -1
    const path = new T.CatmullRomCurve3([
      new T.Vector3(x + offset, 3.35, side * edge),
      new T.Vector3(x + 1 + offset, 4.65 + offset * 0.25, side * (edge + 0.3)),
      new T.Vector3(mx - 1, 3.35, mz + side * 0.45),
      new T.Vector3(mx, my, mz),
    ])
    mesh(root, new T.TubeGeometry(path, 22, 0.075, 8, false), color, [0, 0, 0]).userData.id = p.id
  }
}

export function createBuilder(canvas: HTMLCanvasElement, onPick: (id: string) => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  const scene = new T.Scene(),
    root = new T.Group()
  scene.background = new T.Color(0xe6eef6)
  const grid = new T.GridHelper(80, 40, 0x849db9, 0xbacde0)
  grid.position.y = -4.2
  const light = new T.DirectionalLight(0xfff6e4, 2)
  light.position.set(9, 15, 12)
  scene.add(
    root,
    grid,
    light,
    new T.HemisphereLight(0xffffff, 0xb9c4d6, 1.9),
    new T.ArrowHelper(new T.Vector3(1, 0, 0), new T.Vector3(9, 0, 0), 4, 0x008678, 1.6, 1.6),
  )
  const camera = new T.PerspectiveCamera(40, 1, 0.1, 300)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minDistance = 10
  controls.maxDistance = 90
  const draw = () => renderer.render(scene, camera)
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    draw()
  }
  function home() {
    camera.position.set(17, 20, 27).multiplyScalar(Math.max(1, 1 / camera.aspect))
    controls.update()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', draw)
  resize()
  home()
  let x = 0,
    y = 0
  function down(e: PointerEvent) {
    x = e.clientX
    y = e.clientY
  }
  function up(e: PointerEvent) {
    if (Math.hypot(e.clientX - x, e.clientY - y) > 5) return
    const rect = canvas.getBoundingClientRect()
    const ray = new T.Raycaster()
    ray.setFromCamera(
      new T.Vector2((2 * (e.clientX - rect.left)) / rect.width - 1, 1 - (2 * (e.clientY - rect.top)) / rect.height),
      camera,
    )
    const hits = ray.intersectObject(root)
    const hit = hits.find((h) => h.object.userData.marker) ?? hits[0]
    if (hit) onPick(hit.object.userData.id)
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointerup', up)
  return {
    home,
    show(model: Model, selected: string, ghost: boolean, targets: { position: XYZ; id: string }[]) {
      clear(root)
      for (const part of model.items) {
        const g = renderPart(part)
        g.traverse((o) => {
          o.userData.id = part.id
          if (part.id === selected && ghost && o instanceof T.Mesh) {
            for (const m of [o.material].flat()) {
              m.transparent = true
              m.opacity = 0.48
            }
          }
        })
        root.add(g)
        if (part.id === selected) {
          const outline = new T.BoxHelper(g, 0x00846e)
          outline.userData.id = part.id
          outline.material.depthTest = false
          outline.renderOrder = 2
          root.add(outline)
        }
      }
      if (!ghost) cables(root, model)
      for (const { id, position } of targets) {
        const dot = new T.Mesh(new T.SphereGeometry(0.49), new T.MeshBasicMaterial({ color: 0x00bf78, depthTest: false }))
        dot.userData = { id, marker: true }
        dot.renderOrder = 4
        dot.position.set(...position)
        root.add(dot)
      }
      draw()
    },
    dispose() {
      observer.disconnect()
      controls.dispose()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointerup', up)
      clear(scene)
      renderer.dispose()
    },
  }
}

export function createStage(canvas: HTMLCanvasElement, field: World, model: Model) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  const scene = new T.Scene()
  scene.background = new T.Color(0xe6eef6)
  const robot = new T.Group(),
    camera = new T.PerspectiveCamera(40, 1, 0.1, 4000)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minDistance = 19
  controls.maxDistance = 1400
  controls.maxPolarAngle = Math.PI * 0.495
  const light = new T.DirectionalLight(0xfff8ea, 2.1)
  light.position.set(8, 18, 10)
  scene.add(robot, light, new T.HemisphereLight(0xffffff, 0xb7c7df, 1.85))
  const cubes: T.Mesh[] = []
  // A soft footprint keeps the chassis visually grounded without shadow maps.
  const shade = document.createElement('canvas')
  shade.width = shade.height = 128
  const ctx = shade.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(12,33,59,.48)')
  gradient.addColorStop(1, 'rgba(12,33,59,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  const shadow = new T.Mesh(
    new T.PlaneGeometry(25, 22),
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(shade), transparent: true, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.025
  scene.add(shadow)
  {
    const floor = box(scene, [field.w, 0.2, field.h], 0xffffff, [field.w / 2, -0.1, field.h / 2], 0)
    const map = new T.CanvasTexture(drawFloor(field))
    map.colorSpace = T.SRGBColorSpace
    floor.material.map = map
    for (const b of solids(field)) box(scene, [b.w, 14, b.h], 0x446483, [b.x + b.w / 2, 7, b.y + b.h / 2])
    for (const c of field.cubes) cubes.push(box(scene, [2 * c.s, 2 * c.s, 2 * c.s], 0xff9743, [c.x, c.s, c.y]))
    robot.position.set(field.start.x, 3, field.start.y)
  }
  const shafts = new Map<string, (angle: number) => void>()
  const wheels: T.Group[] = []
  const sensors: T.Group[] = []
  let beam: ReturnType<typeof box> | undefined
  for (const p of model.items) {
    const g = renderPart(p)
    robot.add(g)
    if (g.userData.turn) shafts.set(p.id, g.userData.turn)
    if (p.kind === 'wheel') wheels.push(g)
    if (p.kind === 'ir') sensors.push(g)
    if (p.kind === 'sensor') {
      beam = box(g, [1, 0.09, 0.09], 0xff5735, [0, 0, 0], 0)
      beam.material.emissive.setHex(0xe5421e)
    }
  }
  cables(robot, model)
  robot.position.y = model.radius
  let following = false
  let overview = true
  const bounds = new T.Box3()
  for (const b of solids(field)) {
    bounds.expandByPoint(new T.Vector3(b.x, 0, b.y))
    bounds.expandByPoint(new T.Vector3(b.x + b.w, 14, b.y + b.h))
  }
  function draw() {
    renderer.render(scene, camera)
  }
  function home() {
    following = false
    overview = true
    const direction = new T.Vector3(0, 1, 0.6).normalize()
    const up = new T.Vector3(0, direction.z, -direction.y)
    const tan = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
    bounds.getCenter(controls.target)
    // Fit every outer wall corner, including the raised rim nearest the camera.
    let distance = 0
    for (const x of [bounds.min.x, bounds.max.x])
      for (const y of [bounds.min.y, bounds.max.y])
        for (const z of [bounds.min.z, bounds.max.z]) {
          const p = new T.Vector3(x, y, z).sub(controls.target)
          const extent = Math.max(Math.abs(p.x) / camera.aspect, Math.abs(p.dot(up)))
          distance = Math.max(distance, p.dot(direction) + (extent * 1.1) / tan)
        }
    controls.maxDistance = Math.max(1400, distance * 1.5)
    camera.far = controls.maxDistance * 2
    camera.updateProjectionMatrix()
    camera.position.copy(controls.target).addScaledVector(direction, distance)
    controls.update()
    draw()
  }
  function follow() {
    following = true
    overview = false
    controls.target.copy(robot.position)
    camera.position.copy(robot.position).add(new T.Vector3(-36, 48, 54)
      .multiplyScalar(model.items.some(p => p.kind === 'matrix') ? 0.48 : 1))
    controls.update()
    draw()
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!h || !w) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    if (overview) return home()
    camera.updateProjectionMatrix()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  controls.addEventListener('start', () => { overview = false })
  controls.addEventListener('change', draw)
  return {
    home,
    follow,
    sync(t: Trial) {
      if (beam) {
        const distance = t.distance() ?? 0
        beam.visible = distance > 0
        beam.scale.x = distance
        beam.position.x = 1.5 + distance / 2
      }
      sensors.forEach((g, i) => {
        const sensor = g.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
        sensor.material.emissive.setHex(t.line(i) ? 0xff3500 : 0)
      })
      const pos = t.body.translation()
      if (following) {
        camera.position.add(new T.Vector3().copy(pos).sub(controls.target))
        controls.target.copy(pos)
      }
      robot.position.copy(pos)
      shadow.position.set(pos.x, 0.025, pos.z)
      robot.quaternion.copy(t.body.rotation())
      for (const [id, turn] of shafts) {
        if (!t.outputs) continue
        const angle = t.outputs.servos[id] ?? t.outputs.wheels[id] ?? 0
        turn(angle)
      }
      wheels.forEach((wheel, i) => (wheel.rotation.z = t.spin[i] * Math.cos(wheel.rotation.y)))
      cubes.forEach((o, i) => {
        o.position.copy(t.cubes[i].translation())
        o.quaternion.copy(t.cubes[i].rotation())
      })
      draw()
    },
    dispose() {
      observer.disconnect()
      controls.dispose()
      clear(scene)
      renderer.dispose()
    },
  }
}
