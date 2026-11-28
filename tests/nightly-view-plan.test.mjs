import assert from 'node:assert/strict';
import test from 'node:test';
import {CALCULATION_VERSION,dataVersion,importDataset,openDatabase} from '../backend/database.mjs';
import {createService,performJob} from '../backend/service.mjs';
import {expectedSessions} from '../backend/calendar.mjs';
import {batchPreparationSpecs,preparationSpecs} from '../backend/preparation.mjs';
import {createEngine} from '../backend/engine.mjs';
import {readAnalysisReadiness} from '../backend/analysis-readiness.mjs';

test('nightly captured-data preparation queues current views, recent chart history, ranges, and stock details once', async (t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const db=openDatabase(':memory:');t.after(()=>db.close());
  const date='2024-03-11';
  importDataset(db,{provider:'fixture',securities:[{symbol:'CORE',name:'Core Company',type:'common',exchange:'NYSE'}],
    prices:[{symbol:'CORE',date,open:100,high:101,low:99,close:100,volume:100}]});
  const service=createService({db,workers:false,preparedOnly:true});
  const version=dataVersion(db);
  const plan=service.prepareCurrent({date,version});
  assert.ok(plan.queued>0);
  const contexts=plan.jobs.filter(job=>job.type==='prepare-context');
  assert.deepEqual([...new Set(contexts.map(job=>job.payload.phase))].sort(),['current','recent']);
  assert.ok(contexts.every(job=>job.payload.context.date===date&&job.payload.context.dataVersion===version));
  assert.ok(plan.jobs.some(job=>job.type==='prepare-stock-details'));
  const ranges=plan.jobs.filter(job=>job.type==='prepare-range').flatMap(job=>job.payload.windows);
  assert.ok(ranges.includes(20)&&ranges.includes(252));
  assert.equal(plan.jobs.some(job=>job.payload.phase==='history'),false,'daily runs must not restart the entire historical archive');
  assert.equal(service.prepareCurrent({date,version}).queued,0,'completed or pending stages are not duplicated on every scheduler tick');
  // A browser registration can replace the same recipe's standard job with a registered label.
  // Its completion must remain visible alongside the newly queued recent-history stage.
  const standard=contexts.find(job=>job.payload.phase==='current');
  const payload=structuredClone(standard.payload);
  const member=payload.members[0];member.label='Registered calculation';
  db.prepare("UPDATE jobs SET payload=?,status='complete',progress=100 WHERE id=?").run(JSON.stringify(payload),standard.id);
  const {body:summary}=await service.dispatch({url:'/api/v1/data/preparation'});
  const point=summary.contexts.find(item=>['universe','model','classification','reference','date'].every(key=>item[key]===member.context[key]));
  assert.equal(point?.stages.current,'complete','registered current calculations must be visible to latest-session readiness');
  assert.notEqual(readAnalysisReadiness(db,{date,dataVersion:version,calculationVersion:CALCULATION_VERSION}).state,'ready',
    'a calculation plan must not falsely grant full verified publication');
});


test('recent NYSE preparation builds summation from its full seed without requiring the full rank archive',async(t)=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 const dates=expectedSessions('2023-01-03','2024-06-28');const date=dates.at(-1);
 importDataset(db,{provider:'fixture',securities:[{symbol:'NYSE',name:'NYSE Fixture',type:'common',exchange:'NYSE'}],
  prices:dates.map((date,index)=>({symbol:'NYSE',date,open:100+index,high:101+index,low:99+index,close:100+index,volume:100}))});
 const engine=createEngine(db);const context={date,universe:'nyse',reference:'as-of',model:'composite'};
 const specs=preparationSpecs(db,engine,context,{requested:context}).filter(spec=>spec.phase==='recent');
 let [payload]=batchPreparationSpecs(engine,specs);let result;
 for(let pass=0;pass<30;pass++){
  result=await performJob(db,'prepare-context',payload,{progress:()=>{}});
  if(!result.continuation)break;
  payload={...payload,...result.continuation};
 }
 assert.ok(!result.continuation,'recent preparation must finish');
 assert.equal(result.summation?.through,date,'NYSE summation must reach the same latest session as recent charts');
 assert.notEqual(readAnalysisReadiness(db,{date,dataVersion:dataVersion(db),calculationVersion:CALCULATION_VERSION}).state,'ready');
});
