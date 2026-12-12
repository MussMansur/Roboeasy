import { describe, expect, it } from 'vitest'

import { cleanWorkspace, decodeShare, encodeShare, sketchFileName } from '@/lib/electronics/my-projects'
import { PROJECTS, PROJECT_IDS } from '@/lib/electronics/projects'

describe('project links', () => {
  it.each(PROJECT_IDS.map((id) => [id]))('%s survives a round trip through a link', (id) => {
    const work = { code: PROJECTS[id].code, doc: PROJECTS[id].doc }
    const back = decodeShare(`#${encodeShare(work, 'Мой парктроник')}`)
    expect(back?.name).toBe('Мой парктроник')
    expect(back?.work).toEqual(work)
  })

  it('refuses links that are not projects', () => {
    expect(decodeShare('')).toBeNull()
    expect(decodeShare('#p=%%%%')).toBeNull()
    expect(decodeShare('#p=bm90IGpzb24gYXQgYWxs')).toBeNull()
    const bad = btoa(JSON.stringify({ v: 1, code: 'x', doc: { parts: [{ id: 'a', type: 'bomb', x: 0, y: 0 }], wires: [] } }))
    expect(decodeShare(`#p=${bad.replace(/=+$/, '')}`)).toBeNull()
  })

  it('keeps only what the lab understands', () => {
    const w = cleanWorkspace({
      code: 'void setup(){} void loop(){}',
      doc: {
        board: 'mega',
        parts: [{ id: 'l1', type: 'led', x: 12.4, y: 1e9, rot: 7, props: { color: 'pink', ohms: -5, onclick: 'alert(1)', pressed: 'yes' } }],
        wires: [{ id: 'w1', a: 'uno.D13', b: 'l1.a', color: 'red;background:url(x)' }],
      },
    })
    expect(w?.doc.board).toBe('uno')
    expect(w?.doc.parts[0]).toEqual({ id: 'l1', type: 'led', x: 12, y: 700, rot: 3, props: { ohms: 1 } })
    expect(w?.doc.wires[0].color).toBe('#1a73e8')
    expect(cleanWorkspace({ code: 'x', doc: { parts: [], wires: [{ id: 'w', a: '<script>', b: 'uno.D1' }] } })).toBeNull()
  })

  it('makes safe sketch file names', () => {
    expect(sketchFileName('Smart Greenhouse 2!')).toBe('smart-greenhouse-2.ino')
    expect(sketchFileName('Умная теплица')).toBe('sketch.ino')
    expect(sketchFileName('../../etc/passwd')).toBe('etcpasswd.ino')
  })
})
