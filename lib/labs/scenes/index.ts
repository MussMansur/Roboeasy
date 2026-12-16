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
import { slipScene } from './slip'
import { detectScene } from './detect'
import { brakeScene } from './brake'
import { adcScene } from './adc'
import { signalScene } from './signal'
import { protoScene } from './proto'
import { pinmapScene } from './pinmap'
import { httpScene } from './http'
import { mqttScene } from './mqtt'
import { docqaScene } from './docqa'
import { dashScene } from './dash'
import { debugScene } from './debug'
import { visionScene } from './vision'
import { vibroScene } from './vibro'
import { encoderScene } from './encoder'
import { winchScene } from './winch'
import { speedctlScene } from './speedctl'
import { armScene } from './arm'
import { bleScene } from './ble'
import { espnowScene } from './espnow'
import { rtosScene } from './rtos'
import { cloneScene } from './clone'
import { courierScene } from './courier'
import { odomScene } from './odom'
import { sorterScene } from './sorter'
import { powerScene } from './power'
import { journalScene } from './journal'
import { tinymlScene } from './tinyml'
import { conveyorScene } from './conveyor'
import { wifiScene } from './wifi'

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
  // AI, Arduino and ESP32 modules (drawn by the sketch view)
  slip: slipScene,
  detect: detectScene,
  brake: brakeScene,
  adc: adcScene,
  signal: signalScene,
  proto: protoScene,
  pinmap: pinmapScene,
  http: httpScene,
  mqtt: mqttScene,
  docqa: docqaScene,
  dash: dashScene,
  debug: debugScene,
  vision: visionScene,
  vibro: vibroScene,
  encoder: encoderScene,
  winch: winchScene,
  speedctl: speedctlScene,
  arm: armScene,
  ble: bleScene,
  espnow: espnowScene,
  rtos: rtosScene,
  clone: cloneScene,
  courier: courierScene,
  odom: odomScene,
  sorter: sorterScene,
  power: powerScene,
  journal: journalScene,
  tinyml: tinymlScene,
  conveyor: conveyorScene,
  wifi: wifiScene,
}

/** Scene kinds a lesson may name (checked by the lesson schema). */
export const SCENE_KINDS: string[] = Object.keys(SCENES)
