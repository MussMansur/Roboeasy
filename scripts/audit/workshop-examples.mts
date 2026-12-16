// Run with npx tsx scripts/audit/workshop-examples.mts from the repository root.
// --upgrade adds the final 8 spacers to older sample files only after every run passes.
import {readFileSync, readdirSync, writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {validate, assemble, all, add, issues, workspace} from '../../lib/electronics/workshop'
import {initPhysics, RoverRun} from '../../lib/electronics/rover-physics'
import {timerWarnings} from '../../lib/electronics/workshop-pins'

await initPhysics()
const folder='docs/workshop/'
const checked=new Map<string,string>()
for(const name of readdirSync(folder).filter(n=>n.endsWith('.json'))){
  const p=validate(JSON.parse(readFileSync(folder+name,'utf8')))
  if(process.argv.includes('--upgrade') && !all(p,'mini').length && !all(p,'short').length){
    const screws=all(p,'screw').slice(16)
    p.nodes=p.nodes.filter(n=>!screws.includes(n))
    for(const kind of ['short','mini'] as const) for(let i=0;i<4;i++)add(p,kind)
    for(const old of screws) add(p,'screw')!.id=old.id
    assemble(p,3)
  }
  const copy=validate(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(issues(copy),[],name)
  assert.deepEqual(timerWarnings(copy),[],name)
  const run=new RoverRun(workspace(copy),copy.code)
  try{
    let maxHeight=0,gripped=false,toolSpeed=0,scan=0
    for(let j=0;j<240;j++){
      run.advance(1/60)
      const t=run.physics
      maxHeight=Math.max(maxHeight,t.cubes[0]?.translation().y??0)
      gripped ||= t.held>=0
      scan=Math.max(scan,Math.abs((t.angles.servo2??90)-90))
      toolSpeed=Math.max(toolSpeed,Math.abs(t.outputs?.motors.aux1??0))
    }
    assert.equal(run.sim.status.kind,'running')
    assert.equal(run.physics.rail?.tripped,false)
    switch(p.name){
      case 'Привод':
      case 'Щётка':
        assert(toolSpeed>.95)
        assert(run.physics.path<1)
        break
      case 'Погрузчик':
        assert(gripped && maxHeight>6 && run.physics.held<0)
        break
      case 'Башня':assert(scan>25);break
      default:assert(run.physics.path>10)
    }
    console.log(name,copy.nodes.length,'path =',run.physics.path.toFixed(1),'cm, energy =',run.physics.rail?.energy.toFixed(2),'J')
    checked.set(name,JSON.stringify(copy))
  } finally {run.dispose()}
}
if(process.argv.includes('--upgrade'))for(const [name,data] of checked)writeFileSync(folder+name,data)
