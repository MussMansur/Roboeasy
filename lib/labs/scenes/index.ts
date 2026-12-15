/** Every lab scene by kind. */

import type { SceneDef } from '../core'
import { balanceScene } from './balance'
import { cartScene } from './cart'
import { counterScene } from './counter'
import { gardenScene } from './garden'
import { gripScene } from './grip'
import { imuScene } from './imu'
import { odoScene } from './odo'
import { mechScene } from './mech'
import { opticsScene } from './optics'
import { sonarScene } from './sonar'
import { standScene } from './stand'
import { tasksScene } from './tasks'
import { cellScene } from './cell'
import { cityScene } from './city'
import { workshopScene } from './workshop'
import { traceScene } from './trace'

export const SCENES: Record<string, SceneDef> = {
  trace: traceScene,
  counter: counterScene,
  imu: imuScene,
  mech: mechScene,
  cart: cartScene,
  stand: standScene,
  optics: opticsScene,
  sonar: sonarScene,
  balance: balanceScene,
  garden: gardenScene,
  grip: gripScene,
  odo: odoScene,
  tasks: tasksScene, cell: cellScene, city: cityScene, workshop: workshopScene,
}

/** Scene kinds a lesson may name (checked by the lesson schema). */
export const SCENE_KINDS: string[] = Object.keys(SCENES)
