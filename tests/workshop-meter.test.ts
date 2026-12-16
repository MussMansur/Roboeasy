import {expect,it} from 'vitest'
import {assemble,blank,circuit,validate,issues} from '@/lib/electronics/workshop'
import {meter} from '@/lib/electronics/workshop-meter'

for (const board of ['uno','esp32'] as const) {
  it(board+' probes the actual nets and keeps open joints disconnected', () => {
    const p=blank(board)
    for(let s=1;s<=9;s++)assemble(p,s)
    const test=()=>meter(circuit(p),'M1.vcc','M1.gnd',p.power)
    expect(test().volts).toBe(5)
    expect(test().fault).toBe(false)
    p.joints={'M1.vcc':'cut'}
    expect(test().volts).toBeNull()
    expect(issues(p).join(' ')).toContain('M1')
    p.joints['M1.vcc']='strip'
    expect(test().volts).toBeNull()
    p.joints['M1.vcc']='join'
    expect(test().volts).toBe(5)
    expect(issues(p).join(' ')).toContain('изоляция')
    p.joints['M1.vcc']='insulate'
    expect(issues(validate(p))).toEqual([])
    p.pins['R.1']=board==='uno'?'uno.D4':'esp.G17'
    expect(validate(p).pins['R.1']).toEqual(p.pins['R.1'])
    const d=circuit(p)
    d.wires.push({id:'bridge',a:'M1.vcc',b:'M1.gnd',color:'#000000'})
    expect(meter(d,'M1.vcc','M1.gnd',true).fault).toBe(true)
  })
}
