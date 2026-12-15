/**
 * Mechanics shared by the lab scenes: wheels, gear trains, energy.
 * SI inside (m, s, kg, J, N); millimetres and degrees only in names that say so.
 */

export const G = 9.81

/** Distance travelled by a wheel of diameter `diameterMm` turning `turns` times, mm (no slip). */
export function wheelTravelMm(diameterMm: number, turns: number): number {
  return Math.PI * diameterMm * turns
}

/**
 * A simple gear train: teeth from the input gear to the output gear, each meshing with the next.
 * Returns output turns for `inputTurns` input turns; each mesh reverses the direction.
 * Example: 12 → 36, 3 turns in → −1 turn out.
 */
export function gearTrainTurns(teeth: number[], inputTurns: number): number {
  if (teeth.length < 2 || teeth.some((t) => !(t > 0))) return Number.NaN
  const meshes = teeth.length - 1
  const ratio = teeth[0] / teeth[teeth.length - 1]
  return (meshes % 2 ? -1 : 1) * inputTurns * ratio
}

/** Gear ratio as "output turns per input turn" (sign = direction). */
export function gearRatio(teeth: number[]): number {
  return gearTrainTurns(teeth, 1)
}

/** Output torque of a gear train for an input torque, ideal (no losses), N·m. */
export function gearTorque(teeth: number[], inputTorque: number, efficiency = 1): number {
  const r = gearRatio(teeth)
  return r === 0 || !Number.isFinite(r) ? Number.NaN : (inputTorque / Math.abs(r)) * efficiency
}

/** Potential energy gained lifting `massKg` by `heightM`, J. 0.2 kg × 0.5 m → 0.981 J. */
export function liftEnergy(massKg: number, heightM: number, g = G): number {
  return massKg * g * heightM
}

/** Kinetic energy, J. */
export function kineticEnergy(massKg: number, speedMs: number): number {
  return 0.5 * massKg * speedMs * speedMs
}

/** Average power for work done in a time, W. */
export function power(workJ: number, seconds: number): number {
  return seconds > 0 ? workJ / seconds : Number.NaN
}
