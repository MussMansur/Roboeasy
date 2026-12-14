import { linkagePose } from './linkage'
import R from '@dimforge/rapier3d-simd-compat'
import { Quaternion, Vector3 } from 'three'
import { type Model, chassis, mounts, field } from './rover'
import { solids, blackness, type World } from '@/lib/arena/world'
import type { CircuitDoc } from './board'
import { Simulation, type FrameState } from './sim'

// cm, kg, seconds. Approximate classroom motors, no gearing or battery model.
const dt = 1 / 120,
  rpm = 200,
  grip = 0.65,
  drag = 0.32
let ready: Promise<void> | undefined
export const initPhysics = () => (ready ??= R.init())
export class Trial {
  world = new R.World({ x: 0, y: -981, z: 0 })
  outputs?: Pick<FrameState, 'servos' | 'wheels' | 'motors'>
  private readonly moveLinks: (() => void)[] = []
  body: R.RigidBody
  cubes: R.RigidBody[] = []
  spin = [0, 0]
  private readonly axles: { position: Vector3; polarity: number }[]
  speed = [0, 0]
  ticks = 0
  remainder = 0
  constructor(
    readonly model: Model,
    field: World,
  ) {
    const w = this.world
    const motors = model.items.filter((p) => p.kind === 'motor')
    this.axles = model.items
      .filter((p) => p.kind === 'wheel')
      .map((wheel, i) => ({
        position: new Vector3(...wheel.position),
        polarity: motors[i].angle === 180 ? -1 : 1,
      }))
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
    for (const p of model.items) {
      const mechanism = p.mechanism
      if (mechanism?.links.length) {
        const colliders = linkagePose(mechanism, 0).map(link =>
          w.createCollider(R.ColliderDesc.cuboid(link.width/2, link.height/2, link.depth/2)
            .setMass(0.006).setFriction(0.6), this.body))
        const move = () => {
          const angle = this.outputs?.servos[p.id] ?? this.outputs?.wheels[p.id] ?? (p.kind === 'servo' ? 90 : 0)
          linkagePose(mechanism, angle).forEach((link, i) => {
            colliders[i].setTranslationWrtParent({
              x: p.position[0] + link.x, y: p.position[1] + 1.5 + link.y, z: p.position[2] + link.z,
            })
            colliders[i].setRotationWrtParent({ x: 0, y: -Math.sin(link.angle/2), z: 0, w: Math.cos(link.angle/2) })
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
      w.createCollider(
        shape
          .setMass(p.mass / 1000)
          .setTranslation(...p.position)
          .setFriction(0)
          .setFrictionCombineRule(R.CoefficientCombineRule.Min),
        this.body,
      )
    }
    w.createCollider(R.ColliderDesc.cuboid(field.w / 2, 1, field.h / 2).setTranslation(field.w / 2, -1, field.h / 2))
    for (const b of solids(field))
      w.createCollider(R.ColliderDesc.cuboid(b.w / 2, 7, b.h / 2).setTranslation(b.x + b.w / 2, 7, b.y + b.h / 2))
    for (const c of field.cubes) {
      const cube = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(c.x, c.s, c.y))
      w.createCollider(R.ColliderDesc.cuboid(c.s, c.s, c.s).setMass(0.08), cube)
      this.cubes.push(cube)
    }
    w.step()
  }
  line(i: number) {
    const sensor = this.model.items.filter((p) => p.kind === 'ir')[i]
    const pos = new Vector3(...sensor.position)
      .applyQuaternion(new Quaternion().copy(this.body.rotation()))
      .add(this.body.translation())
    return blackness(field, { x: pos.x, y: pos.z }) > 0.5
  }
  distance() {
    const sensor = this.model.items.find((p) => p.kind === 'sensor')
    if (!sensor) return null
    const q = new Quaternion().copy(this.body.rotation())
    const origin = new Vector3(...sensor.position).applyQuaternion(q).add(this.body.translation())
    const a = (sensor.angle * Math.PI) / 180
    const dir = new Vector3(Math.cos(a), 0, Math.sin(a)).applyQuaternion(q)
    origin.addScaledVector(dir, 1.5)
    return (
      this.world.castRay(new R.Ray(origin, dir), 400, true, undefined, undefined, undefined, this.body)?.timeOfImpact ?? null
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
    const limit = (body.mass() * 981 * grip * dt) / 2
    // Evaluate both wheel contacts before applying impulses to avoid a steering bias.
    const impulses = this.axles.map(({ position, polarity }, i) => {
      this.speed[i] = (commands[i] * polarity * rpm * Math.PI) / 30
      this.spin[i] -= dt * this.speed[i]
      const point = position.clone().applyQuaternion(q).add(body.translation())
      if (point.y > model.radius + 0.06 || new Vector3(0, 1, 0).applyQuaternion(q).y < 0.85) return
      point.y = 0
      const v = new Vector3().copy(body.velocityAtPoint(point))
      const force = forward
        .clone()
        .multiplyScalar(this.speed[i] * model.radius - v.dot(forward))
        .addScaledVector(side, -v.dot(side))
        .multiplyScalar(body.mass() * 0.18)
        .clampLength(0, limit)
      return { force, point }
    })
    for (const pair of impulses) if (pair) body.applyImpulseAtPoint(pair.force, pair.point, true)
    for (const move of this.moveLinks) move()
    this.world.step()
  }
  dispose() {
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
  constructor(doc: CircuitDoc, code: string) {
    const snapshot = structuredClone(doc)
    this.parts = mounts(snapshot)
    this.sim = new Simulation(code, snapshot)
    this.physics = new Trial(chassis(snapshot), field)
  }
  advance(seconds: number) {
    this.elapsed += Math.min(0.1, seconds)
    let frame: FrameState | undefined
    const { sonar, lines, motors } = this.parts
    while (this.elapsed + 1e-10 >= 1 / 60 && this.sim.status.kind === 'running') {
      this.elapsed -= 1 / 60
      if (sonar.length) sonar[0].props.distance = this.physics.distance() ?? 450
      lines.forEach((p, i) => (p.props.near = this.physics.line(i)))
      this.sim.board.refreshInputs()
      frame = this.sim.step(1000 / 60, 4)
      if (this.sim.status.kind !== 'running') break
      this.physics.outputs = frame
      this.physics.advance(1 / 60, frame.motors[motors[0].id], frame.motors[motors[1].id])
    }
    return frame
  }
  dispose() {
    this.physics.dispose()
  }
}
