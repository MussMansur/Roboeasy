import { cablePath } from '@/lib/electronics/workshop-wire'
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

// Group identical static fasteners. Keep selection by persistent part ID.
function fasteners(root: T.Group, model: Model, selected = '') {
  const grouped = new Set<string>()
  if (!model.project) return grouped
  for (const k of ['post', 'screw', 'clip', 'short', 'mini'] as const) {
    const parts = model.items.filter((p) => p.part === k && p.id !== selected)
    if (parts.length < 2) continue
    const sample = renderPart(parts[0]).children[0] as T.Mesh
    const batch = new T.InstancedMesh(sample.geometry, sample.material, parts.length)
    batch.userData.ids = parts.map((p) => p.id)
    const transform = new T.Object3D()
    parts.forEach((p, i) => {
      grouped.add(p.id)
      transform.position.set(...p.position)
      transform.rotation.y = (-p.angle * Math.PI) / 180
      transform.updateMatrix()
      batch.setMatrixAt(i, transform.matrix)
    })
    root.add(batch)
  }
  return grouped
}
function clear(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line) {
      if (o instanceof T.InstancedMesh) o.dispose()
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
    const a = (i * Math.PI) / 8
    box(parent, [0.42, 0.35, 0.27], color, [1.48 * Math.cos(a), 0, 1.48 * Math.sin(a)], 0.04).rotation.y = -a
  }
  box(parent, [0.7, 0.06, 0.16], 0x162537, [0.75, 0.19, 0])
}
function renderPart(p: Piece, model?: Model) {
  const group = new T.Group()
  const { position, size } = p
  group.position.set(...position)
  group.rotation.y = (-p.angle * Math.PI) / 180
  const mount = model?.project?.nodes.find((n) => n.id === p.id)
  if (p.part === 'finger' && mount && mount.y < -10) {
    const height = -mount.y / 10
    box(group, [0.55, height, 0.42], 0xe69e28, [0, height / 2, 0], 0.06)
    box(group, [2.8, 0.62, 0.15], 0x263848, [0, 0, -Math.sign(mount.z) * 0.27], 0.03)
  }
  const color =
    p.kind === 'wheel' ? 0x242938 : p.kind === 'frame' ? 0x096476 : p.kind === 'motor' ? 0xffca24 : 0x3264bb
  const dark = 0x183048,
    white = 0xf9fafb,
    gold = 0xffc300
  if (p.kind === 'hardware') {
    const key = p.part!
    if (['base', 'mid', 'top'].includes(key)) {
      const plate = new T.Shape()
      plate.moveTo(-8, -5)
      plate.lineTo(8, -5)
      plate.lineTo(8, 5)
      plate.lineTo(-8, 5)
      plate.closePath()
      for (const x of [-7, -5, -3, -1, 1, 3, 5, 7])
        for (const z of [-4.4, 4.4]) {
          const hole = new T.Path()
          hole.absarc(x, z, 0.18, 0, 2 * Math.PI, true)
          plate.holes.push(hole)
        }
      const geom = new T.ExtrudeGeometry(plate, { depth: 0.3, bevelEnabled: false, curveSegments: 6 })
      geom.center()
      geom.rotateX(-Math.PI / 2)
      mesh(group, geom, key === 'top' ? 0x119887 : 0x125269, [0, 0, 0])
    } else if (['beam', 'longBeam', 'smallBeam', 'rod'].includes(key)) {
      const profile = new T.Shape(),
        w = size[0] / 2,
        d = size[2] / 2
      profile.moveTo(-w, -d)
      profile.lineTo(w, -d)
      profile.lineTo(w, d)
      profile.lineTo(-w, d)
      profile.closePath()
      for (let x = -w + 0.5; x <= w - 0.45; x += 1) {
        const hole = new T.Path()
        hole.absarc(x, 0, 0.16, 0, Math.PI * 2, true)
        profile.holes.push(hole)
      }
      const solid = new T.ExtrudeGeometry(profile, { depth: size[1], bevelEnabled: false, curveSegments: 6 })
      solid.center()
      solid.rotateX(-Math.PI / 2)
      mesh(group, solid, 0x109888, [0, 0, 0])
    } else if (key === 'elbow') {
      box(group, [2, 0.22, 1.2], gold, [0, -0.89, 0], 0.04)
      box(group, [0.22, 2, 1.2], gold, [-0.89, 0, 0], 0.04)
    } else if (key === 'encoder') {
      mesh(group, new T.CylinderGeometry(1, 1, 0.15, 40), dark, [0, 0, 0]).rotation.x = Math.PI / 2
      for (let i = 0; i < 20; i++) {
        const a = (i * Math.PI) / 10
        box(group, [0.34, 0.08, 0.22], white, [0.77 * Math.cos(a), 0.77 * Math.sin(a), 0], 0).rotation.z = a
      }
    } else if (key === 'touch') {
      box(group, size, dark, [0, 0, 0], 0.05)
      box(group, [1, 0.1, 0.34], 0xed5133, [0, 0.3, 0], 0.02).rotation.z = 0.22
    } else if (key === 'extraDriver') {
      box(group, [4.2, 0.2, 3.5], 0x1046a1, [0, 0, 0], 0.03)
      for (const z of [-0.82, 0.82]) {
        box(group, [1.15, 0.58, 0.68], dark, [0, 0.3, z], 0.03)
        for (const x of [-1.72, 1.72]) box(group, [0.62, 0.8, 1.3], 0x16986f, [x, 0.25, z], 0.05)
      }
    } else if (key === 'belt') {
      for (const sign of [-1, 1]) {
        box(group, [5, 0.35, 0.09], dark, [0, 0, sign * 1.01], 0)
        const curve = new T.CylinderGeometry(1.01, 1.01, 0.35, 24, 1, true, sign > 0 ? 0 : Math.PI, Math.PI)
        mesh(group, curve, dark, [sign * 2.5, 0, 0]).material.side = T.DoubleSide
      }
    } else if (
      key === 'pulley' ||
      ['bearing', 'bushing', 'disc', 'hinge'].includes(key) ||
      key === 'nut' ||
      key === 'washer' ||
      key === 'axle'
    ) {
      const radius = size[0] / 2
      const disc = new T.Shape()
      if (key === 'nut') {
        for (let i = 0; i <= 6; i++) {
          const a = (i * Math.PI) / 3
          disc[i ? 'lineTo' : 'moveTo'](radius * Math.cos(a), radius * Math.sin(a))
        }
      } else disc.absarc(0, 0, radius, 0, 2 * Math.PI, false)
      if (key !== 'axle') {
        const bore = new T.Path()
        bore.absarc(0, 0, 0.16, 0, 2 * Math.PI, true)
        disc.holes.push(bore)
      }
      const solid = new T.ExtrudeGeometry(disc, { depth: size[1], bevelEnabled: false, curveSegments: 12 })
      solid.center()
      solid.rotateX(-Math.PI / 2)
      mesh(group, solid, key === 'pulley' ? 0x0d9488 : 0xb2c6d7, [0, 0, 0])
      if (key === 'pulley') box(group, [0.58, 0.035, 0.09], white, [0.58, 0.31, 0], 0)
    } else if (key === 'cell') {
      mesh(group, new T.CylinderGeometry(0.9, 0.9, 6.5, 20), 0x1fb595, [0, 0, 0]).rotation.z = Math.PI / 2
      mesh(group, new T.CylinderGeometry(0.36, 0.36, 0.15, 12), 0xd3dfef, [3.25, 0, 0]).rotation.z = Math.PI / 2
    } else if (['post', 'screw', 'short', 'mini', 'led', 'buzzer', 'gear', 'large', 'brush'].includes(key)) {
      mesh(
        group,
        new T.CylinderGeometry(size[0] / 2, size[0] / 2, size[1], key === 'post' ? 6 : 16),
        key === 'led' ? 0xff3627 : key === 'buzzer' ? dark : key === 'screw' ? 0xaec4cd : gold,
        [0, 0, 0],
      )
      if (key === 'gear' || key === 'large') {
        const teeth = key === 'gear' ? 12 : 36
        for (let i = 0; i < teeth; i++) {
          const a = (i * 2 * Math.PI) / teeth
          box(
            group,
            [0.2, 0.4, 0.14],
            gold,
            [(size[0] / 2) * Math.cos(a), 0, (size[0] / 2) * Math.sin(a)],
            0,
          ).rotation.y = -a
        }
      }
    } else {
      box(
        group,
        size,
        key === 'horn'
          ? white
          : key === 'beam' || key === 'finger'
            ? gold
            : key === 'driver' || key === 'shield'
              ? 0x194e84
              : dark,
        [0, 0, 0],
        0.04,
      )
      if (['shield', 'driver', 'buck'].includes(key))
        for (const side of [-1, 1]) {
          box(group, [size[0] - 0.4, 0.26, 0.28], 0x16222f, [0, size[1] / 2, side * (size[2] / 2 - 0.3)], 0)
          for (let x = 0.4; x < size[0] - 0.2; x += 0.32)
            box(group, [0.09, 0.48, 0.09], gold, [x - size[0] / 2, size[1] / 2, side * (size[2] / 2 - 0.3)], 0)
        }
    }
  } else if (p.kind === 'matrix') {
    box(group, size, 0x182635, [0, 0, 0])
    box(group, [3.2, 0.1, 1.8], 0x032b42, [0, 1, 0])
    for (const z of [-0.4, 0, 0.4]) box(group, [2.2 - z, 0.08, 0.11], 0x55efda, [0, 1.08, z])
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        box(group, [1.25, 0.5, 0.85], side === 1 ? 0xf5c834 : 0x3dafa3, [(i - 1.5) * 1.55, 1, side * 2.15])
      }
      box(group, [0.6, 0.4, 0.6], 0xf16045, [side * 2.5, 1, 0])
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
      driven.position.set(3 * Math.cos(a), 1.5, 3 * Math.sin(a))
      group.add(driven)
      mesh(group, new T.CylinderGeometry(0.27, 0.27, 2.2), dark, [driven.position.x, 0.55, driven.position.z])
    } else if (!p.part && !mechanism?.links.length) {
      box(shaft, [2.5, 0.22, 0.45], white, [0.75, 0.33, 0])
      box(shaft, [0.35, 0.25, 0.45], 0xf04424, [1.8, 0.34, 0])
    }
    if (mechanism?.links.length) {
      mesh(
        mechanism.gear === undefined ? shaft : driven,
        new T.CylinderGeometry(0.24, 0.24, 0.95, 16),
        dark,
        [0, 0.48, 0],
      )
    }
    const bars = mechanism
      ? linkagePose(mechanism, 0).map((pose, i) => {
          const link = mechanism.links[i]
          const bar = new T.Group()
          group.add(bar)
          box(
            bar,
            [pose.width, pose.height, pose.depth],
            link.kind === 'finger' ? 0xe95330 : i % 2 ? 0x43bcb2 : gold,
            [0, 0, 0],
            0.07,
          )
          if (link.kind !== 'finger') {
            for (let x = -pose.width / 2 + 0.4; x < pose.width / 2; x += 0.8)
              mesh(bar, new T.CylinderGeometry(0.13, 0.13, 0.04, 12), dark, [x, 0.17, 0])
          }
          return bar
        })
      : []
    group.userData.turn = (angle: number) => {
      shaft.rotation.y = -T.MathUtils.degToRad(angle)
      driven.rotation.y = T.MathUtils.degToRad(angle - 2 * (mechanism?.gear ?? 0)) + Math.PI / 16
      if (mechanism)
        linkagePose(mechanism, angle).forEach((pose, i) => {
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
        for (const x of [-7, -4, 0, 4, 7])
          mesh(group, new T.CylinderGeometry(0.22, 0.22, 0.1, 12), 0xa7b6c6, [x, 0.52, z])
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
  const board = model.items.find((p) => p.id === '@board' || p.part === 'board')
  if (!board || (model.project && !model.project.wired)) return
  if (model.leads) {
    // One polyline per connected leg. Shared rails use the supply rows.
    const animated: (() => void)[] = []
    const parts = new Map(model.items.map((p) => [p.id, p]))
    const shield = model.items.some((m) => m.part === 'shield')
    for (const [i, lead] of model.leads.entries()) {
      const part = parts.get(lead.device)
      if (!part) continue
      const selected = lead.leg === model.activeLeg
      const color = selected ? 0xff3e00 : lead.color
      const geometry = new T.BufferGeometry()
      const positions = new T.BufferAttribute(
        new Float32Array((lead.clips?.length ? lead.clips.length + 2 : 5) * 3),
        3,
      )
      geometry.setAttribute('position', positions)
      const line = new T.Line(
        geometry,
        new T.LineBasicMaterial({
          color,
          depthTest: !selected,
          transparent: true,
          opacity: model.activeLeg && !selected ? 0.24 : 1,
        }),
      )
      line.frustumCulled = false
      line.renderOrder = selected ? 6 : 1
      line.userData.id = part.id
      root.add(line)
      let px = NaN,
        py = NaN,
        pz = NaN,
        bx = NaN,
        by = NaN,
        bz = NaN,
        angle = NaN
      const update = () => {
        if (
          px === part.position[0] &&
          py === part.position[1] &&
          pz === part.position[2] &&
          bx === board.position[0] &&
          by === board.position[1] &&
          bz === board.position[2] &&
          angle === board.angle
        )
          return
        ;[px, py, pz] = part.position
        ;[bx, by, bz] = board.position
        angle = board.angle
        cablePath(board, part, shield, lead, i).forEach(([x, y, z], j) => positions.setXYZ(j, x, y, z))
        positions.needsUpdate = true
        geometry.boundingSphere = null
      }
      update()
      animated.push(update)
    }
    return () => {
      for (const update of animated) update()
    }
  }
  const x = board.position[0],
    edge = board.kind === 'esp32' ? 1.2 : 2.45
  for (const p of model.items) {
    if (p.kind !== 'motor' && p.kind !== 'sensor' && p.kind !== 'ir' && p.kind !== 'servo' && p.kind !== 'aux')
      continue
    const [mx, my, mz] = p.position
    const side = mz < 0 ? -1 : 1
    const color = p.kind === 'motor' ? (side < 0 ? 0x1861c8 : 0xef4534) : p.kind === 'sensor' ? 0xf2a900 : 0x202531
    const offset = p.kind === 'motor' ? 0 : p.kind === 'sensor' ? 1 : -1
    const path = new T.CatmullRomCurve3([
      new T.Vector3(x + offset, board.position[1] + 0.25, board.position[2] + side * edge),
      new T.Vector3(
        x + 1 + offset,
        board.position[1] + 1.55 + offset * 0.25,
        board.position[2] + side * (edge + 0.3),
      ),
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
  const perspective = new T.PerspectiveCamera(40, 1, 0.1, 300)
  const ortho = new T.OrthographicCamera(-18, 18, 18, -18, 0.1, 300)
  let axisView = ''
  let camera: T.PerspectiveCamera | T.OrthographicCamera = perspective
  const controls = new OrbitControls<T.PerspectiveCamera | T.OrthographicCamera>(camera, canvas)
  controls.enablePan = true
  controls.zoomToCursor = true
  controls.minDistance = 10
  controls.maxDistance = 90
  const draw = () => renderer.render(scene, camera)
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    renderer.setSize(w, h, false)
    perspective.aspect = w / h
    const extent = 16 * Math.max(1, h / w)
    ortho.top = extent
    ortho.bottom = -extent
    ortho.right = (extent * w) / h
    ortho.left = -ortho.right
    perspective.updateProjectionMatrix()
    ortho.updateProjectionMatrix()
    draw()
  }
  function home() {
    axisView = ''
    camera = perspective
    if (tool) tool.camera = camera
    controls.object = perspective
    controls.enableRotate = true
    controls.target.set(0, 4, 0)
    camera.position.set(17, 20, 27).multiplyScalar(Math.max(1, 1 / perspective.aspect))
    controls.update()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', draw)
  resize()
  let x = 0,
    y = 0
  type Move = (id: string, dx: number, dz: number, dy: number) => void
  let move: Move | undefined
  const mounted = new Map<string, T.Group>()
  type Manipulator = import('three/examples/jsm/controls/TransformControls.js').TransformControls
  let tool: Manipulator | undefined,
    disposed = false,
    sequence = 0
  home()
  let finish: ((dx: number, dy: number, dz: number, angle: number) => void) | undefined
  const origin = new T.Vector3()
  let yaw = 0,
    skipPick = false
  function cancelTool() {
    if (!tool?.dragging) return
    tool.reset()
    tool.dragging = false
    controls.enabled = true
    draw()
  }
  async function manipulate(
    id: string,
    action: 'translate' | 'rotate' | 'off',
    local: boolean,
    grid: number,
    done: typeof finish,
  ) {
    const token = ++sequence
    const obj = mounted.get(id)
    finish = done
    if (action === 'off' || !obj) {
      if (tool) {
        cancelTool()
        tool.detach()
        tool.enabled = false
        draw()
      }
      return
    }
    if (!tool) {
      const { TransformControls } = await import('three/examples/jsm/controls/TransformControls.js')
      if (disposed || token !== sequence) return
      tool = new TransformControls(camera, canvas)
      scene.add(tool.getHelper())
      tool.size = 0.78
      tool.addEventListener('change', draw)
      tool.addEventListener('mouseDown', () => {
        const object = tool?.object
        if (!object) return
        controls.enabled = false
        skipPick = true
        origin.copy(object.position)
        yaw = object.rotation.y
      })
      tool.addEventListener('mouseUp', () => {
        controls.enabled = true
        const object = tool?.object
        if (!object) return
        const delta = object.position.clone().sub(origin)
        const r = new T.Vector3(1, 0, 0).applyQuaternion(object.quaternion)
        const angle = T.MathUtils.radToDeg(Math.atan2(r.z, r.x) + yaw)
        if (delta.lengthSq() > 1e-10 || Math.abs(angle) > 0.001)
          finish?.(delta.x * 10, delta.y * 10, delta.z * 10, angle)
      })
    }
    tool.camera = camera
    tool.enabled = true
    tool.showX = tool.showZ = action === 'translate'
    tool.showY = true
    tool.setMode(action)
    tool.setSpace(local ? 'local' : 'world')
    tool.setTranslationSnap(grid ? grid / 10 : null)
    tool.setRotationSnap(grid ? Math.PI / 36 : null)
    tool.attach(obj)
    draw()
  }
  const harness = new T.Group()
  let outline: T.BoxHelper | undefined
  let previous = ''
  let centered = false
  let drag:
    | { id: string; start: T.Vector3; plane: T.Plane; g: T.Object3D; original: T.Vector3; pointer: number }
    | undefined
  function pointer(e: PointerEvent) {
    const r = canvas.getBoundingClientRect(),
      ray = new T.Raycaster()
    ray.setFromCamera(
      new T.Vector2(((e.clientX - r.left) * 2) / r.width - 1, 1 - ((e.clientY - r.top) * 2) / r.height),
      camera,
    )
    return ray
  }
  function grab(e: PointerEvent) {
    if (!move || e.button !== 0 || drag) return
    const ray = pointer(e)
    const hit = ray.intersectObject(root).find((h) => h.object.userData.id)
    if (!hit) return
    let g = hit.object
    while (g.parent && g.parent !== root) g = g.parent
    if (!(g instanceof T.Group)) return
    const normal =
      axisView === 'X'
        ? new T.Vector3(1, 0, 0)
        : axisView === 'Z'
          ? new T.Vector3(0, 0, 1)
          : new T.Vector3(0, 1, 0)
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, hit.point)
    drag = {
      id: hit.object.userData.id,
      start: hit.point,
      plane,
      g,
      original: g.position.clone(),
      pointer: e.pointerId,
    }
    controls.enabled = false
    canvas.setPointerCapture(e.pointerId)
  }
  function slide(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return
    const point = pointer(e).ray.intersectPlane(drag.plane, new T.Vector3())
    if (!point) return
    const d = point.sub(drag.start)
    const step = e.altKey ? 0.1 : 0.5
    drag.g.position
      .copy(drag.original)
      .add(
        new T.Vector3(Math.round(d.x / step) * step, Math.round(d.y / step) * step, Math.round(d.z / step) * step),
      )
    draw()
  }
  function cancel() {
    if (!drag) return
    drag.g.position.copy(drag.original)
    drag = undefined
    controls.enabled = true
    draw()
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      cancelTool()
      cancel()
    }
  }
  function drop(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return
    const { id, g, original } = drag
    const delta = g.position.clone().sub(original)
    cancel()
    if (delta.lengthSq()) move?.(id, delta.x * 10, delta.z * 10, delta.y * 10)
  }
  canvas.addEventListener('pointerdown', grab, true)
  canvas.addEventListener('pointermove', slide)
  canvas.addEventListener('pointerup', drop, true)
  canvas.addEventListener('pointercancel', cancel)
  canvas.addEventListener('lostpointercapture', cancel)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', escape)
  function down(e: PointerEvent) {
    skipPick = false
    x = e.clientX
    y = e.clientY
  }
  function up(e: PointerEvent) {
    if (skipPick) return
    if (Math.hypot(e.clientX - x, e.clientY - y) > 5) return
    const rect = canvas.getBoundingClientRect()
    const ray = new T.Raycaster()
    ray.setFromCamera(
      new T.Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      ),
      camera,
    )
    const hits = ray.intersectObject(root)
    const hit = hits.find((h) => h.object.userData.marker) ?? hits[0]
    if (hit)
      onPick(hit.instanceId === undefined ? hit.object.userData.id : hit.object.userData.ids?.[hit.instanceId])
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointerup', up)
  return {
    home,
    manipulate,
    dropPoint(x: number, y: number, height: number) {
      const rect = canvas.getBoundingClientRect()
      const ray = new T.Raycaster()
      ray.setFromCamera(
        new T.Vector2((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height),
        camera,
      )
      return ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -height), new T.Vector3())
    },
    move(callback?: Move) {
      move = callback
    },
    view(axis: string) {
      axisView = axis
      camera = ortho
      if (tool) tool.camera = camera
      controls.object = ortho
      controls.enableRotate = false
      controls.minZoom = 0.2
      controls.maxZoom = 16
      controls.target.set(0, 4, 0)
      camera.position.set(...((axis === 'Y' ? [0, 42, 0.01] : axis === 'X' ? [38, 4, 0] : [0, 4, 38]) as XYZ))
      controls.update()
      draw()
    },
    quality(dpr: number) {
      renderer.setPixelRatio(dpr === 1.4 ? Math.min(devicePixelRatio, dpr) : dpr)
      resize()
    },
    thumbnail() {
      draw()
      const thumb = document.createElement('canvas')
      thumb.width = 192
      thumb.height = 120
      const scale = Math.min(192 / canvas.width, 120 / canvas.height)
      thumb
        .getContext('2d')!
        .drawImage(
          canvas,
          (192 - canvas.width * scale) / 2,
          (120 - canvas.height * scale) / 2,
          canvas.width * scale,
          canvas.height * scale,
        )
      return thumb.toDataURL()
    },
    show(model: Model, selected: string, ghost: boolean, targets: { position: XYZ; id: string }[]) {
      // Reuse loaded boards, wheels and fasteners when only poses change.
      const key = model.project
        ? JSON.stringify([
            selected,
            ghost,
            targets,
            model.items.map((o) => [
              o.id,
              o.kind,
              o.size,
              ['clip', 'post', 'screw', 'short', 'mini'].includes(o.part ?? '') ? [o.position, o.angle] : null,
            ]),
          ])
        : ''
      if (key && key === previous) {
        for (const p of model.items) {
          const g = mounted.get(p.id)
          if (!g) continue
          g.position.set(...p.position)
          g.rotation.y = (-p.angle * Math.PI) / 180
        }
        clear(harness)
        cables(harness, model)
        outline?.update()
        draw()
        return
      }
      previous = key
      mounted.clear()
      outline = undefined
      clear(root)
      harness.clear()
      if (model.project && !centered) {
        controls.target.set(0, 4, 0)
        centered = true
      }
      controls.update()
      const batched = fasteners(root, model, selected)
      for (const part of model.items) {
        if (batched.has(part.id)) continue
        const g = renderPart(part, model)
        g.traverse((o) => {
          o.userData.id = part.id
          if (part.id === selected && ghost && o instanceof T.Mesh) {
            for (const m of [o.material].flat()) {
              m.transparent = true
              m.opacity = 0.48
            }
          }
        })
        mounted.set(part.id, g)
        root.add(g)
        if (part.kind === 'sensor' && model.project) {
          for (const a of [-0.13, 0, 0.13]) box(g, [9, 0.04, 0.04], 0xff5022, [6, 0, a * 4.5], 0).rotation.y = -a
        }
        if (part.id === selected) {
          outline = new T.BoxHelper(g, 0x00846e)
          outline.userData.id = part.id
          outline.material.depthTest = false
          outline.renderOrder = 2
          root.add(outline)
        }
      }
      if (!ghost) {
        root.add(harness)
        cables(harness, model)
      }
      for (const { id, position } of targets) {
        const dot = new T.Mesh(
          new T.SphereGeometry(0.49),
          new T.MeshBasicMaterial({ color: 0x00bf78, depthTest: false }),
        )
        dot.userData = { id, marker: true }
        dot.renderOrder = 4
        dot.position.set(...position)
        root.add(dot)
      }
      draw()
    },
    dispose() {
      disposed = true
      if (tool) {
        tool.detach()
        scene.remove(tool.getHelper())
        tool.dispose()
      }
      observer.disconnect()
      controls.dispose()
      canvas.removeEventListener('pointerdown', grab, true)
      canvas.removeEventListener('pointermove', slide)
      canvas.removeEventListener('pointerup', drop, true)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('lostpointercapture', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape)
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
  const wallHeight = model.project ? 20 : 14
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
    for (const b of solids(field))
      box(scene, [b.w, wallHeight, b.h], 0x446483, [b.x + b.w / 2, wallHeight / 2, b.y + b.h / 2])
    for (const c of field.cubes) cubes.push(box(scene, [2 * c.s, 2 * c.s, 2 * c.s], 0xff9743, [c.x, c.s, c.y]))
    robot.position.set(field.start.x, 3, field.start.y)
  }
  const batched = fasteners(robot, model)
  const pieces = new Map<Piece, T.Group>()
  const shafts = new Map<string, (angle: number) => void>()
  const wheels: T.Group[] = []
  const sensors: T.Group[] = []
  let beam: ReturnType<typeof box> | undefined
  for (const p of model.items) {
    if (batched.has(p.id)) continue
    const g = renderPart(p, model)
    robot.add(g)
    if (p.part) pieces.set(p, g)
    if (g.userData.turn) shafts.set(p.device ?? p.id, g.userData.turn)
    if (p.kind === 'wheel') wheels.push(g)
    if (p.kind === 'ir') sensors.push(g)
    if (p.kind === 'sensor') {
      beam = box(g, [1, 0.09, 0.09], 0xff5735, [0, 0, 0], 0)
      beam.material.emissive.setHex(0xe5421e)
    }
  }
  const rays:T.Mesh[]=[]
  const trail=new T.Group()
  const hits=new T.Group()
  const axes=new T.Group()
  let seen=0
  const track=new T.BufferAttribute(new Float32Array(model.project?2048*3:0),3)
  const path=new T.BufferGeometry()
  if(model.project){
    axes.add(new T.AxesHelper(18))
    robot.add(axes)
    scene.add(trail,hits)
    path.setAttribute('position',track)
    path.setDrawRange(0,0)
    const line=new T.Line(path,new T.LineBasicMaterial({color:0x087a71}))
    line.frustumCulled=false
    trail.add(line)
    for(let i=0;i<24;i++){
      const marker=mesh(hits,new T.SphereGeometry(.7,8,6),0xf4332b,[0,0,0])
      marker.material.depthTest=false
      marker.visible=false
      marker.renderOrder=6
    }
    if(beam?.parent)for(let j=-3;j<=3;j++){
      const ray=box(beam.parent,[1,.045,.045],0xff7e29,[0,0,0],0)
      ray.rotation.y=-j*Math.PI/72
      rays.push(ray)
    }
  }
  const updateCables = cables(robot, model)
  robot.position.y = model.radius
  let following = false
  let onboard = false
  let topView = false
  const eye = new T.Vector3()
  function cockpit() {
    following = false
    overview = false
    onboard = true
    updateEye()
    draw()
  }
  function updateEye() {
    eye.set(7, 18, 0).applyQuaternion(robot.quaternion).add(robot.position)
    camera.position.copy(eye)
    controls.target.set(36, -11, 0).applyQuaternion(robot.quaternion).add(eye)
    controls.update()
  }
  let overview = true
  const bounds = new T.Box3()
  for (const b of solids(field)) {
    bounds.expandByPoint(new T.Vector3(b.x, 0, b.y))
    bounds.expandByPoint(new T.Vector3(b.x + b.w, wallHeight, b.y + b.h))
  }
  function draw() {
    renderer.render(scene, camera)
  }
  function home(top = false) {
    topView = top
    onboard = false
    following = false
    overview = true
    const direction = new T.Vector3(0, 1, top ? 0.0001 : 0.6).normalize()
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
    onboard = false
    following = true
    overview = false
    controls.target.copy(robot.position)
    camera.position
      .copy(robot.position)
      .add(new T.Vector3(-36, 48, 54).multiplyScalar(model.items.some((p) => p.kind === 'matrix') ? 0.48 : 1))
    controls.update()
    draw()
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!h || !w) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    if (overview) return home(topView)
    camera.updateProjectionMatrix()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  controls.addEventListener('start', () => {
    onboard = false
    overview = false
  })
  controls.addEventListener('change', draw)
  return {
    home,
    cockpit,
    follow,
    layers(flags:boolean[]){
      trail.visible=flags[0];hits.visible=flags[1];axes.visible=flags[2]
      for(const ray of rays)ray.visible=flags[3]
      draw()
    },
    quality(fast: boolean) {
      const max = Math.min(devicePixelRatio, 1.6)
      const current = renderer.getPixelRatio()
      const ratio = fast ? Math.min(max, current + 0.2) : Math.max(Math.min(0.7, max), current - 0.2)
      if (Math.abs(current - ratio) > 0.01) renderer.setPixelRatio(ratio)
    },
    sync(t: Trial) {
      updateCables?.()
      for (const [piece, g] of pieces) {
        g.position.set(...piece.position)
        g.rotation.y = (-piece.angle * Math.PI) / 180
        if (piece.part === 'led') {
          const light = g.children[0] as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
          light.material.emissive.setHex((t.outputs?.leds?.lamp ?? 0) > 0 ? 0xff4321 : 0)
        }
      }
      if (beam) {
        const distance = t.distance() ?? 0
        beam.visible = distance > 0
        beam.scale.x = distance
        beam.position.x = 1.5 + distance / 2
        rays.forEach((ray,i)=>{
          const d=t.ranges[i]
          ray.scale.x=d
          ray.position.set(1.5+Math.cos(ray.rotation.y)*d/2,0,-Math.sin(ray.rotation.y)*d/2)
        })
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
      if(model.project){
        if(!seen||Math.hypot(pos.x-track.getX(seen-1),pos.z-track.getZ(seen-1))>.75){
          if(seen===track.count){track.array.copyWithin(0,3*1024);seen-=1024}
          track.setXYZ(seen++,pos.x,.09,pos.z)
          track.needsUpdate=true
          path.setDrawRange(0,seen)
        }
        if(hits.visible)hits.children.forEach((dot,i)=>{
          const p=t.lastPoints[i];dot.visible=!!p
          if(p)dot.position.set(p.x,p.y,p.z)
        })
      }
      robot.position.copy(pos)
      shadow.position.set(pos.x, 0.025, pos.z)
      robot.quaternion.copy(t.body.rotation())
      if (onboard) updateEye()
      for (const [id, turn] of shafts) {
        if (!t.outputs) continue
        const angle = t.angles[id] ?? t.outputs.servos[id] ?? t.outputs.wheels[id] ?? 0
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
