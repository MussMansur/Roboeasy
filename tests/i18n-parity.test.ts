import { describe, expect, it } from 'vitest'

import { getElectronicsText } from '@/lib/i18n/electronics'
import { getProjectsText } from '@/lib/i18n/electronics-projects'
import { getArenaText } from '@/lib/i18n/arena'
import { LEVEL_IDS, LEVELS } from '@/lib/arena/levels'

/** Every key path of a dictionary (arrays count by their length, not their contents). */
function shape(x: unknown, path = ''): string[] {
  if (Array.isArray(x))
    return [`${path}[${x.length}]`, ...x.flatMap((v, i) => (v && typeof v === 'object' && !Array.isArray(v) ? shape(v, `${path}[${i}]`) : []))]
  if (x && typeof x === 'object') return Object.entries(x).flatMap(([k, v]) => shape(v, path ? `${path}.${k}` : k))
  return [path]
}

describe('dictionaries: kk and en have the same keys as ru', () => {
  it('electronics (with the board page, assembly, comparison, check, shortcuts and lessons)', () => {
    const ru = shape(getElectronicsText('ru'))
    for (const lang of ['kk', 'en'] as const) expect([lang, shape(getElectronicsText(lang))]).toEqual([lang, ru])
    // The new sections are really there.
    for (const key of [
      'page.skip',
      'assembly.start',
      'compare.warnText',
      'precheck.issues.led_no_resistor',
      'keys.sceneHint',
      'lessons.tabs.example',
      'uno.views.bottom',
      'lab.undo',
    ])
      expect(ru).toContain(key)
  })

  it('lab projects', () => {
    const ru = shape(getProjectsText('ru'))
    for (const lang of ['kk', 'en'] as const) expect([lang, shape(getProjectsText(lang))]).toEqual([lang, ru])
  })

  it('robo-arena (every level has a name, a task and one text per goal)', () => {
    const ru = shape(getArenaText('ru'))
    for (const lang of ['kk', 'en'] as const) expect([lang, shape(getArenaText(lang))]).toEqual([lang, ru])
    for (const lang of ['ru', 'kk', 'en'] as const)
      for (const id of LEVEL_IDS) {
        const level = getArenaText(lang).levelNames[id]
        expect([lang, id, level.goals.length]).toEqual([lang, id, LEVELS[id].goals])
        expect(level.name && level.task).toBeTruthy()
      }
  })
})
