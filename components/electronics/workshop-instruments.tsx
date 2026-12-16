import {useState} from 'react'
import {boardOf} from '@/lib/electronics/board'
import {meter} from '@/lib/electronics/workshop-meter'
import {circuit,type Project} from '@/lib/electronics/workshop'
import type {Locale} from '@/lib/i18n/config'

export function Instruments({p,lang,change}:{p:Project;lang:Locale;change:(fn:(q:Project)=>void)=>void}){
 const i=lang==='ru'?0:lang==='kk'?2:1
 const d=circuit(p,true)
 const board=boardOf(d)
 const legs=d.wires.filter(w=>!w.a.startsWith('bb.')).map(w=>w.a)
 const [red,pick]=useState('M1.vcc')
 const [black,reference]=useState('M1.gnd')
 const [continuity,mode]=useState(false)
 const terminals=[...new Set([...legs,...d.wires.map(w=>w.b),...board.pinNames.filter(Boolean).map(n=>board.prefix+'.'+n)])]
 const reading=meter(circuit({...p,power:true}),red,black,p.power)
 const state=p.joints?.[red]??'plug'
 const steps=['plug','cut','strip','join','insulate'] as const
 const n=steps.indexOf(state)
 const labels=[
 ['Снять перемычку','Подготовить концы','Виртуальная пайка','Изолировать','Вернуть перемычку'],
 ['Remove jumper','Strip ends','Virtual solder','Insulate','Restore jumper'],
 ['Сымды алу','Ұшын дайындау','Виртуалды дәнекерлеу','Оқшаулау','Сымды қайтару']
 ][i]
 const actions=(items:string[],current:string,set:(v:string)=>void,name:string)=><select aria-label={name} className="w-full rounded border bg-card p-2" value={current} onChange={e=>set(e.target.value)}>{items.map(t=><option key={t}>{t}</option>)}</select>
 return <details className="rounded-xl border p-2 text-sm">
 <summary>{['Мультиметр и пайка','Meter and soldering','Мультиметр және дәнекерлеу'][i]}</summary>
 <div className="grid gap-2">
 {actions(legs,red,pick,'Probe +')}
 {actions(terminals,black,reference,'Probe −')}
 <button className="rounded border p-1" onClick={()=>mode(!continuity)}>{continuity?'Ω → V':'V → Ω'}</button>
 <output data-testid="meter" className="rounded bg-slate-900 p-2 font-mono text-green-300">
 {reading.fault?'SHORT':continuity?p.power?'DC OFF ↓':reading.same?'0 Ω':'OL':reading.volts===null?'— V':reading.volts.toFixed(2)+' V'}
 </output>
 <small>{red} · {reading.attached.join(', ')||'—'}</small>
 <small>{['Учебная модель. Для пайки отключите питание.','Simulation. Switch off power to solder.','Оқу моделі. Қуатты өшіріңіз.'][i]}</small>
 <progress value={n} max={4} className="w-full"/>
 <button className="rounded border p-2 disabled:opacity-50" disabled={p.power||!legs.includes(red)} onClick={()=>change(q=>{
   const joints=q.joints??={}
   if(n===4)delete joints[red];else joints[red]=steps[n+1]
 })}>{labels[n]}</button>
 </div>
 </details>
}