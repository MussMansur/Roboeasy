import type { ModuleSrc } from './lib'

/**
 * Lesson ids: s1-01 … s10-12 for SPIKE, wedo-w1-01 … for WeDo (the "wedo-" prefix keeps WeDo rules on them);
 * the AI, Arduino and ESP32 modules use their track id: ai-lab-g01-01, ard-lab-a01-01, esp-lab-e01-01.
 */
export const lessonId = (m: Pick<ModuleSrc, 'family' | 'code' | 'track'>, n: number) => {
  const nn = String(n).padStart(2, '0')
  if (m.family === 'general' || m.family === 'arduino' || m.family === 'esp32') return `${m.track}-${nn}`
  return `${m.family === 'wedo' ? 'wedo-' : ''}${m.code.toLowerCase()}-${nn}`
}
