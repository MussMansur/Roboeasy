import {boardOf,buildNets,type CircuitDoc} from './board'

// Passive meter. Supply terminals have a defined nominal potential. Other nets
// deliberately have no assigned voltage until the sketch is running.
export function meter(doc:CircuitDoc,a:string,b:string,powered:boolean){
  const board=boardOf(doc)
  const nets=buildNets(doc)
  const net=(terminal:string)=>nets.get(terminal)??terminal
  const sources=[{name:board.ground,volts:0},...board.supplies]
  const power=new Map<string,number>()
  const shorts=new Set<string>()
  for(const s of sources){
    const id=net(board.prefix+'.'+s.name)
    if(power.has(id)&&power.get(id)!==s.volts)shorts.add(id)
    power.set(id,s.volts)
  }
  const same=!!a&&!!b&&net(a)===net(b)
  const va=power.get(net(a)),vb=power.get(net(b))
  const fault=shorts.size>0
  return {same,fault,volts:!powered||fault?null:va!==undefined&&vb!==undefined?va-vb:same?0:null,
    attached:doc.wires.filter(w=>net(w.a)===net(a)).map(w=>w.a)}
}