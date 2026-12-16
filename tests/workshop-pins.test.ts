import { expect, it } from 'vitest'
import { assemble, blank, circuit, issues, sketch, validate, all } from '@/lib/electronics/workshop'
import { pinPlan, configDiff, timerWarnings } from '@/lib/electronics/workshop-pins'

for (const board of ['uno','esp32'] as const) {
  it('keeps working assignments and repairs unassigned pins on '+board,()=>{
    const p=blank(board)
    for(let i=1;i<=9;i++)assemble(p,i)
    expect(timerWarnings(p)).toEqual([])
    expect(all(p,'short')).toHaveLength(4)
    expect(all(p,'mini')).toHaveLength(4)
    expect(all(p,'post')).toHaveLength(8)
    expect(all(p,'screw')).toHaveLength(32)
    const targets=new Set(all(p,'screw').map(n=>n.parent))
    expect(targets.size).toBe(16)
    expect(targets.has(undefined)).toBe(false)
    const manual=board==='uno'?'uno.D4':'esp.G17'
    p.pins['servo1.sig']=manual
    p.pins['sonar.echo']=''
    const changes=pinPlan(p)
    expect(changes['servo1.sig']).toBeUndefined()
    expect(changes['sonar.echo']).toBeTruthy()
    Object.assign(p.pins,changes)
    expect(circuit(p).wires.find(w=>w.a==='servo1.sig')?.b).toBe(manual)
    expect(issues(p)).toEqual([])
    p.code+='\n// пользовательский код'
    expect(configDiff(p)?.text).toContain('// пользовательский код')
    p.code=p.code.replace('// pins','// pins\n// мой комментарий')
    expect(configDiff(p)?.text).toBeUndefined()
    all(p,'screw')[0].loose=true
    expect(issues(validate(p)).join(' ')).toContain('M3')
  })
}
it('reports legacy Timer1 conflicts without silently changing the program',()=>{
  const p=blank('uno')
  delete p.timerSafe
  for(let i=1;i<=9;i++)assemble(p,i)
  const original=sketch(p,0)
  expect(timerWarnings(p)).toHaveLength(2)
  expect(p.code).toBe(original)
})