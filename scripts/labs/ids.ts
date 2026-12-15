import type { ModuleSrc } from './lib'

/** Lesson ids: s1-01 … s10-12 for SPIKE, wedo-w1-01 … for WeDo (the "wedo-" prefix keeps WeDo rules on them). */
export const lessonId = (m: Pick<ModuleSrc, 'family' | 'code'>, n: number) => `${m.family === 'wedo' ? 'wedo-' : ''}${m.code.toLowerCase()}-${String(n).padStart(2, '0')}`
