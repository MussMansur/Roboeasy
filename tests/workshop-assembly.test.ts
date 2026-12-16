import { expect, it } from 'vitest'
import { add, all, assemble, blank, circuit, poses, pickerExample } from '@/lib/electronics/workshop'
import { bundle, disassemble, insertBundle, sockets } from '@/lib/electronics/workshop-assembly'
it('detaches descendants in the current world pose and preserves the other servo nets', () => {
  const p = pickerExample('esp32')
  const [base, lift, clamp] = all(p, 'servo')
  p.pins['servo3.sig'] = 'ESP.19'
  const angles = { servo1: 125, servo2: 160, servo3: 140 }
  const before = poses(p, angles)
  disassemble(p, lift.id, true, angles)
  expect(clamp.parent).toBeUndefined()
  expect(p.pins['servo2.sig']).toBe('ESP.19')
  const after = poses(p, { servo1: 125, servo2: 140 })
  for (const n of [base, clamp, ...all(p, 'finger')]) {
    const a = after.find((m) => m.id === n.id)!,
      b = before.find((m) => m.id === n.id)!
    expect(a.angle).toBeCloseTo(b.angle)
    a.position.forEach((v, i) => expect(v).toBeCloseTo(b.position[i], 5))
  }
})
it('copies servo, horn, bracket and sonar with new links and open external pins', () => {
  const p = blank('uno')
  for (let i = 1; i <= 9; i++) assemble(p, i)
  const src = bundle(p, all(p, 'servo')[0].id)
  const q = blank('esp32')
  const root = insertBundle(q, JSON.parse(JSON.stringify(src)))
  expect(q.nodes).toHaveLength(4)
  expect(all(q, 'horn')[0].parent).toBe(root)
  expect(all(q, 'sensor')[0].parent).toBe(all(q, 'bracket')[0].id)
  expect(q.nodes.some((n) => p.nodes.some((m) => m.id === n.id))).toBe(false)
  expect(q.pins['servo1.sig']).toBe('')
  expect(q.pins['sonar.echo']).toBe('')
  q.wired = true
  expect(circuit(q).wires.some((w) => w.a === 'servo1.sig')).toBe(false)
})
it('offers only unoccupied motor shafts and matches gear pitch', () => {
  const p = blank('uno')
  const motor = add(p, 'motor')!
  add(p, 'motor')
  add(p, 'wheel')
  const wheel = add(p, 'wheel')!
  expect(sockets(p, wheel)).toHaveLength(1)
  expect(sockets(p, wheel)[0].parent).not.toBe(motor.id)
  const gear = add(p, 'gear')!
  const large = add(p, 'large')!
  expect(sockets(p, large)).toContainEqual({ parent: gear.id, x: 24, y: 0, z: 0, a: 0 })
})
it('drives a parallel shaft through a belt without orbiting the second pulley', () => {
  const p = blank('uno')
  const motor = add(p, 'aux')!
  const wheel = add(p, 'pulley', motor.id)!
  const belt = add(p, 'belt', wheel.id)!
  const driven = add(p, 'pulley', belt.id)!
  const before = poses(p)
  const after = poses(p, { aux1: 123 })
  expect(after[3].position).toEqual(before[3].position)
  expect(after[3].angle).toBe(123)
  expect(after[2].angle).toBe(0)
  expect(after[3].id).toBe(driven.id)
})

import {cablePath,lengthMm} from '@/lib/electronics/workshop-wire'
import {workspace,issues,validate} from '@/lib/electronics/workshop'
it('retains cable clips on the chassis while endpoints move and when copied',()=>{
 const p=blank('uno')
 for(let i=1;i<=9;i++)assemble(p,i)
 const sonar=all(p,'sensor')[0]
 sonar.cables={echo:{clips:[[10,120,20],[42,137,13]],color:'#009999',type:'MF'}}
 const doc=workspace(validate(JSON.parse(JSON.stringify(p))))
 const model=doc.assembly3d!
 const lead=model.leads.find(l=>l.leg==='sonar.echo')!
 expect(lead.color).toBe('#009999')
 const board=model.items.find(n=>n.kind==='uno')!
 const path=(a:number)=>cablePath(board,poses(p,{servo1:a}).find(n=>n.kind==='sensor')!,true,lead,2)
 expect(path(90).slice(1,3)).toEqual([[1,12,2],[4.2,13.7,1.3]])
 expect(path(35).slice(1,3)).toEqual(path(90).slice(1,3))
 expect(path(35).at(-1)).not.toEqual(path(90).at(-1))
 expect(lengthMm([[0,0,0],[3,4,0],[3,4,1]])).toBe(60)
 const other=blank('esp32')
 insertBundle(other,bundle(p,all(p,'servo')[0].id))
 expect(all(other,'sensor')[0].cables).toEqual(sonar.cables)
 expect(other.pins['sonar.echo']).toBe('')
})
it('reports a non PWM drive and missing ESP32 echo divider',()=>{
 const p=blank('uno')
 for(let i=1;i<=9;i++)assemble(p,i)
 p.pins['M1.ia']='uno.D4'
 expect(issues(p).join(' ')).toContain('PWM')
 const q=pickerExample('esp32')
 q.nodes=q.nodes.filter(n=>n.k!=='low')
 expect(issues(q).join(' ')).toContain('ECHO')
})
