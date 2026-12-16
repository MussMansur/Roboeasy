import { PowerRail, perturb } from './workshop-drive'
import { createPoseUpdater } from './workshop-pose'
import { linkagePose } from './linkage'
import R from '@dimforge/rapier3d-simd-compat'
import { Quaternion, Vector3 } from 'three'
import { type Model, chassis, mounts, field } from './rover'
import { solids, blackness, type World } from '@/lib/arena/world'
import type { CircuitDoc } from './board'
import { Simulation, type FrameState } from './sim'

// cm, kg, seconds. Approximate classroom motors, the classic chassis retains the fixed supply.
const dt = 1 / 120,
  rpm = 200,
  grip = 0.65,
  drag = 0.32
let ready: Promise<void> | undefined
export const initPhysics = () => (ready ??= R.init())
export class Trial {
  world = new R.World({ x: 0, y: -981, z: 0 })
  outputs?: Pick<FrameState, 'servos' | 'wheels' | 'motors' | 'brakes'> & Partial<Pick<FrameState, 'leds'>>
  private readonly moveLinks: (() => void)[] = []
  body: R.RigidBody
  cubes: R.RigidBody[] = []
  private fingers: { collider: R.Collider; parent: string; side: number }[] = []
  held = -1
  private grasp?: { left: R.Collider; right: R.Collider; gap: number; offset: Vector3; rotation: Quaternion }
  angles: Record<string, number> = {}
  private updatePose?: ReturnType<typeof createPoseUpdater>['update']
  readonly rail?: PowerRail
  readonly pressed = new Set<string>()
  private readonly switches = new Map<number, string>()
  private readonly switchHits = new Map<string, string>()
  contacts = 0
  minimum = Infinity
  private events?: R.EventQueue
  private readonly activeContacts = new Set<string>()
  readonly lastPoints: {x:number;y:number;z:number}[]=[]
  readonly ranges=new Float32Array(7)
  private lastContact = -100
  path = 0
  spin = [0, 0]
  private readonly axles: { position: Vector3; channel: number; polarity: number }[]
  speed = [0, 0]
  ticks = 0
  remainder = 0
  constructor(
    readonly model: Model,
    readonly terrain: World,
  ) {
    if (model.project) {
      this.rail = new PowerRail(model.project)
      this.events = new R.EventQueue(true)
    }
    const field = this.terrain
    const w = this.world
    const motors = model.items.filter((p) => p.kind === 'motor')
    this.axles = model.items
      .filter((p) => p.kind === 'wheel')
      .map((wheel, i) => ({
        position: new Vector3(...wheel.position),
        channel: model.project ? Number(wheel.position[2] > 0) : i,
        polarity: model.project
          ? motors.find((m) => m.id === model.project!.nodes.find((n) => n.id === wheel.id)?.parent)?.reverse
            ? -1
            : 1
          : motors[i].angle === 180
            ? -1
            : 1,
      }))
    if (model.project) {
      this.spin = this.axles.map(() => 0)
      this.speed = this.axles.map(() => 0)
    }
    w.lengthUnit = 10
    w.timestep = dt
    w.numSolverIterations = 8
    const { start } = field
    this.body = w.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(start.x, model.radius, start.y)
        .setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -start.a))
        .setCcdEnabled(true)
        .setLinearDamping(drag)
        .setAngularDamping(1)
        .setCanSleep(false),
    )
    const kinematics = model.project && createPoseUpdater(model.project, model.items)
    this.updatePose = kinematics?.update
    for (const p of model.items) {
      const mechanism = p.mechanism
      if (mechanism?.links.length) {
        const colliders = linkagePose(mechanism, 0).map((link) =>
          w.createCollider(
            R.ColliderDesc.cuboid(link.width / 2, link.height / 2, link.depth / 2)
              .setMass(0.006)
              .setFriction(0.6),
            this.body,
          ),
        )
        const move = () => {
          const angle = this.outputs?.servos[p.id] ?? this.outputs?.wheels[p.id] ?? (p.kind === 'servo' ? 90 : 0)
          linkagePose(mechanism, angle).forEach((link, i) => {
            colliders[i].setTranslationWrtParent({
              x: p.position[0] + link.x,
              y: p.position[1] + 1.5 + link.y,
              z: p.position[2] + link.z,
            })
            colliders[i].setRotationWrtParent({
              x: 0,
              y: -Math.sin(link.angle / 2),
              z: 0,
              w: Math.cos(link.angle / 2),
            })
          })
        }
        move()
        this.moveLinks.push(move)
      }
      const [x, y, z] = p.size
      const shape =
        p.kind === 'wheel'
          ? R.ColliderDesc.cylinder(z / 2, x / 2).setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })
          : p.kind === 'caster'
            ? R.ColliderDesc.ball(x / 2)
            : R.ColliderDesc.cuboid(x / 2, y / 2, z / 2)
      if (p.kind !== 'wheel' && p.angle)
        shape.setRotation({
          x: 0,
          y: -Math.sin((p.angle * Math.PI) / 360),
          z: 0,
          w: Math.cos((p.angle * Math.PI) / 360),
        })
      const collider = w.createCollider(
        shape
          .setMass(p.mass / 1000)
          .setTranslation(...p.position)
          .setFriction(0)
          .setFrictionCombineRule(R.CoefficientCombineRule.Min),
        this.body,
      )
      if (p.part === 'touch') this.switches.set(collider.handle, p.id)
      if (p.part === 'finger' && model.project) {
        const finger = model.project.nodes.find((n) => n.id === p.id)!
        if (finger.parent && model.project.nodes.some((n) => n.id === finger.parent && n.joint === 'jaws')) {
          this.fingers.push({ collider, parent: finger.parent, side: Math.sign(finger.z) })
        }
      }
      if (kinematics?.moving.has(p.id))
        this.moveLinks.push(() => {
          collider.setTranslationWrtParent(new Vector3(...p.position))
          collider.setRotationWrtParent({
            x: 0,
            y: -Math.sin((p.angle * Math.PI) / 360),
            z: 0,
            w: Math.cos((p.angle * Math.PI) / 360),
          })
        })
    }
    w.createCollider(
      R.ColliderDesc.cuboid(field.w / 2, 1, field.h / 2).setTranslation(field.w / 2, -1, field.h / 2),
    )
    const halfHeight = model.project ? 10 : 7
    for (const b of solids(field))
      w.createCollider(
        R.ColliderDesc.cuboid(b.w / 2, halfHeight, b.h / 2)
          .setActiveEvents(this.events ? R.ActiveEvents.COLLISION_EVENTS : 0)
          .setTranslation(b.x + b.w / 2, halfHeight, b.y + b.h / 2),
      )
    for (const c of field.cubes) {
      const cube = w.createRigidBody(
        R.RigidBodyDesc.dynamic().setCanSleep(!model.project).setTranslation(c.x, c.s, c.y),
      )
      w.createCollider(
        R.ColliderDesc.cuboid(c.s, c.s, c.s)
          .setActiveEvents(this.events ? R.ActiveEvents.COLLISION_EVENTS : 0)
          .setMass(0.08),
        cube,
      )
      this.cubes.push(cube)
    }
    w.step(this.events)
  }
  // A temporary kinematic constraint approximates static friction while both sides
  // pinch a cube. Release leaves the dynamic body to gravity and collisions.
  private gripStep() {
    const vector = (v: R.Vector) => new Vector3(v.x, v.y, v.z)
    if (!this.grasp) {
      for (const l of this.fingers)
        for (const r of this.fingers) {
          if (l.side >= 0 || r.side <= 0 || l.parent !== r.parent) continue
          for (const [i, cube] of this.cubes.entries()) {
            const left = l.collider,
              right = r.collider
            const a = left.contactCollider(cube.collider(0), 0.025)
            const b = right.contactCollider(cube.collider(0), 0.025)
            if (!a || !b || vector(a.normal1).dot(b.normal1) > -0.9) continue
            const center = vector(left.translation()).lerp(right.translation(), 0.5)
            const inv = new Quaternion().copy(left.rotation()).invert()
            this.grasp = {
              left,
              right,
              gap: vector(left.translation()).distanceTo(right.translation()),
              offset: vector(cube.translation()).sub(center).applyQuaternion(inv),
              rotation: inv.multiply(new Quaternion().copy(cube.rotation())),
            }
            left.setSensor(true)
            right.setSensor(true)
            cube.setBodyType(R.RigidBodyType.KinematicPositionBased, true)
            this.held = i
            return
          }
        }
      return
    }
    const { left, right, gap, offset, rotation } = this.grasp
    const cube = this.cubes[this.held]
    const a = vector(left.translation()),
      b = vector(right.translation())
    const q = new Quaternion().copy(left.rotation())
    const error = a.clone().lerp(b, 0.5).add(offset.clone().applyQuaternion(q)).sub(cube.translation())
    if (a.distanceTo(b) > gap + 0.055 || error.length() > 0.85) {
      left.setSensor(false)
      right.setSensor(false)
      cube.setBodyType(R.RigidBodyType.Dynamic, true)
      this.held = -1
      this.grasp = undefined
      return
    }
    cube.setNextKinematicTranslation(vector(cube.translation()).add(error.clampLength(0, 65 * dt)))
    cube.setNextKinematicRotation(q.multiply(rotation))
  }
  line(i: number) {
    const sensor = this.model.items.filter((p) => p.kind === 'ir')[i]
    const pos = new Vector3(...sensor.position)
      .applyQuaternion(new Quaternion().copy(this.body.rotation()))
      .add(this.body.translation())
    return blackness(this.terrain, { x: pos.x, y: pos.z }) > 0.5
  }
  distance() {
    const sensor = this.model.items.find((p) => p.kind === 'sensor')
    if (!sensor) return null
    const q = new Quaternion().copy(this.body.rotation())
    const origin = new Vector3(...sensor.position).applyQuaternion(q).add(this.body.translation())
    const a = (sensor.angle * Math.PI) / 180
    const dir = new Vector3(Math.cos(a), 0, Math.sin(a)).applyQuaternion(q)
    origin.addScaledVector(dir, 1.5)
    if (this.model.project) {
      let nearest = Infinity
      for (let i = -3; i <= 3; i++) {
        const yaw = a + (i * Math.PI) / 72
        const d = new Vector3(Math.cos(yaw), 0, Math.sin(yaw)).applyQuaternion(q)
        const hit = this.world.castRay(new R.Ray(origin, d), 400, true, undefined, undefined, undefined, this.body)
        this.ranges[i+3]=hit?.timeOfImpact??400
        if (hit) nearest = Math.min(nearest, hit.timeOfImpact)
      }
      if (nearest === Infinity) return null
      const config = this.rail!.config
      return Math.max(0, Math.min(400, nearest + config.noise * perturb(config.seed, this.ticks >> 1, 0)))
    }
    return (
      this.world.castRay(new R.Ray(origin, dir), 400, true, undefined, undefined, undefined, this.body)
        ?.timeOfImpact ?? null
    )
  }
  advance(seconds: number, left: number, right: number) {
    this.remainder += Math.min(seconds, 0.1)
    while (this.remainder + 1e-10 >= dt) {
      this.step([left, right])
      this.remainder -= dt
      this.ticks++
    }
  }
  private step(commands: number[]) {
    const { body, model } = this
    const q = new Quaternion().copy(body.rotation())
    const forward = new Vector3(1, 0, 0).applyQuaternion(q).setY(0).normalize()
    const side = new Vector3(-forward.z, 0, forward.x)
    const config = this.rail?.config
    let supply = 1
    if (this.rail) {
      let demand = 0,
        stalled = 0,
        tools = 0,
        servos = 0
      for (const [i, axle] of this.axles.entries()) {
        const command = Math.abs(commands[axle.channel])
        demand += command
        const unloaded = (Math.abs(this.speed[i]) * 30) / (rpm * Math.PI)
        const slip = Math.abs(this.speed[i] * model.radius - new Vector3().copy(body.linvel()).dot(forward))
        stalled += Math.max(0, command - unloaded) + Math.min(command, slip / 95) * 0.55
      }
      if (this.outputs) {
        for (const [id, value] of Object.entries(this.outputs.motors))
          if (id.startsWith('aux')) tools += Math.abs(value)
        for (const [id, target] of Object.entries(this.outputs.servos))
          servos += Math.min(1, Math.abs(target - (this.angles[id] ?? 90)) / 2)
      }
      supply = this.rail.step(dt, demand, stalled, tools, servos)
    }
    const limit = (body.mass() * 981 * (config?.friction ?? grip) * dt) / this.axles.length
    // Evaluate both wheel contacts before applying impulses to avoid a steering bias.
    const impulses = this.axles.map(({ position, polarity, channel }, i) => {
      const brake = this.outputs?.brakes?.['M' + (channel + 1)]
      const goal = brake ? 0 : (commands[channel] * polarity * rpm * supply * Math.PI) / 30
      const damping = brake ? 0.32 : goal ? 0.12 : 0.055
      this.speed[i] += (goal - this.speed[i]) * (model.project ? damping : 1)
      this.spin[i] -= dt * this.speed[i]
      const point = position.clone().applyQuaternion(q).add(body.translation())
      if (point.y > model.radius + 0.06 || new Vector3(0, 1, 0).applyQuaternion(q).y < 0.85) return
      point.y = 0
      const v = new Vector3().copy(body.velocityAtPoint(point))
      const force = forward
        .clone()
        .multiplyScalar(
          this.speed[i] *
            model.radius *
            (config?.slip ? 1 - (config.slip * (1 + perturb(config.seed, this.ticks, i + 1))) / 2 : 1) -
            v.dot(forward),
        )
        .addScaledVector(side, -v.dot(side) * (this.axles.length > 2 ? 0.18 : 1))
        .multiplyScalar(body.mass() * 0.18)
        .clampLength(0, limit)
      return { force, point }
    })
    for (const pair of impulses) if (pair) body.applyImpulseAtPoint(pair.force, pair.point, true)
    if (model.project && this.outputs && supply > 0) {
      let changed = false
      for (const p of model.items)
        if (p.device) {
          const id = p.device,
            servo = p.kind === 'servo'
          const before = this.angles[id] ?? (servo ? 90 : 0)
          const target = servo ? this.outputs.servos[id] : this.outputs.wheels[id]
          if (!Number.isFinite(target)) continue
          const angle = servo ? before + Math.max(-3, Math.min(3, target - before)) : target
          this.angles[id] = angle
          if (angle !== before) changed = true
        }
      if (changed) this.updatePose?.(this.angles)
    }
    for (const move of this.moveLinks) move()
    const prev = body.translation()
    this.world.step(this.events)
    this.events?.drainCollisionEvents((a, b, start) => {
      const ca = this.world.getCollider(a),
        cb = this.world.getCollider(b)
      if (!ca || !cb || (ca.parent()?.handle !== body.handle && cb.parent()?.handle !== body.handle)) return
      const key = a + ':' + b
      const contact = this.switches.get(a) ?? this.switches.get(b)
      if (contact) {
        if (start) {
          this.switchHits.set(key, contact)
          this.pressed.add(contact)
        } else {
          this.switchHits.delete(key)
          if (![...this.switchHits.values()].includes(contact)) this.pressed.delete(contact)
        }
      }
      if (!start) {
        this.activeContacts.delete(key)
        return
      }
      if (!this.activeContacts.size && this.ticks - this.lastContact > 12) {
        this.contacts++
        this.lastContact = this.ticks
      }
      const point=ca.contactCollider(cb,.15)?.point1
      if(point){
        if(this.lastPoints.length>=24)this.lastPoints.shift()
        this.lastPoints.push({x:point.x,y:point.y,z:point.z})
      }
      this.activeContacts.add(key)
    })
    if (this.fingers.length >= 2) this.gripStep()
    const pos = body.translation()
    this.path += Math.hypot(prev.x - pos.x, prev.z - pos.z)
  }
  dispose() {
    this.events?.free()
    this.world.free()
  }
}

/** A private circuit snapshot feeds the normal lab interpreter. Only external
 * sensor stimuli change, so breadboard wiring, PWM and electrical faults apply. */
export class RoverRun {
  readonly physics: Trial
  readonly sim: Simulation
  readonly parts: ReturnType<typeof mounts>
  private elapsed = 0
  branch = ''
  decisions: string[] = []
  lastFrame?: FrameState
  constructor(doc: CircuitDoc, code: string) {
    const snapshot = structuredClone(doc)
    this.parts = mounts(snapshot)
    this.sim = new Simulation(code, snapshot)
    if (doc.assembly3d)
      this.sim.interpreter.onBranch = (line, value) => {
        const next = 'L' + line + ' → ' + value
        if (next !== this.branch) {
          this.branch = next
          this.decisions.push(
            (this.physics.ticks / 120).toFixed(2) + ' s · ' + next + ' · ' + this.sim.interpreter.inspect(),
          )
          if (this.decisions.length > 24) this.decisions.shift()
        }
      }
    this.physics = new Trial(chassis(snapshot), snapshot.assembly3d?.field ?? field)
  }
  advance(seconds: number) {
    this.elapsed += Math.min(0.1, seconds)
    let frame: FrameState | undefined
    const { sonar, lines, motors } = this.parts
    while (this.elapsed + 1e-10 >= 1 / 60 && this.sim.status.kind === 'running') {
      this.elapsed -= 1 / 60
      if (sonar.length) {
        const d = this.physics.distance()
        if (d !== null) this.physics.minimum = Math.min(this.physics.minimum, d)
        sonar[0].props.distance = d ?? 450
      }
      lines.forEach((p, i) => (p.props.near = this.physics.line(i)))
      this.sim.board.refreshInputs()
      frame = this.sim.step(1000 / 60, 4)
      if (this.sim.status.kind !== 'running') break
      this.lastFrame = frame
      this.physics.outputs = frame
      this.physics.advance(1 / 60, frame.motors[motors[0].id], frame.motors[motors[1].id])
    }
    return frame
  }
  dispose() {
    this.physics.dispose()
  }
}
