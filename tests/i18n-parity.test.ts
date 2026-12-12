import { describe, expect, it } from 'vitest'

import { getElectronicsText } from '@/lib/i18n/electronics'
import { getProjectsText } from '@/lib/i18n/electronics-projects'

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
})
