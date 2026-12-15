import type { Config, Frame, LabRun, Params, Value } from '@/lib/labs/core'
import type { Lang, LabsText } from '@/lib/i18n/labs'

/** What every scene view gets: the model state to draw, and a way to change the build directly. */
export interface SceneViewProps {
  params: Params
  config: Config
  frame: Frame
  run: LabRun | null
  lang: Lang
  tx: LabsText
  kid: boolean
  /** Direct manipulation (drag the hub, turn the shaft, move a part): same keys as the controls. */
  setConfig: (key: string, value: Value) => void
  /** Live input during a run (a hand in front of the sensor, a push). */
  input?: (kind: string, value?: number) => void
  running: boolean
}
