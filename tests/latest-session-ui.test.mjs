import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {JSDOM} from 'jsdom';

test('latest session and explicit date changes discard stale browser revisions on Market Overview', async (t) => {
  const oldDate='2026-11-20', latestDate='2026-11-27';
  const oldVersion=18914, latestVersion=18925;
  const dom=new JSDOM(await readFile(new URL('../frontend/index.html',import.meta.url),'utf8'),
    {url:'http://localhost/#overview',pretendToBeVisual:true});
  const {window}=dom; const {document}=window;
  window.sessionStorage.setItem('market-intelligence.analysis-revision',JSON.stringify({latestDate:oldDate,dataVersion:oldVersion}));
  const recipe={universe:'us-core',universeVersion:1,model:'composite',modelVersion:1,basis:'reconstructed',benchmark:'SPY'};
  const status={latestDate,dataVersion:latestVersion,calculationVersion:'fixture',state:'partial',
    latestAnalysis:{date:oldDate,dataVersion:oldVersion},
    preparation:{total:2,dataVersion:latestVersion,contexts:[
      {...recipe,date:latestDate,classification:'nasdaq',reference:'latest',stages:{current:'complete',recent:'queued'}},
      {...recipe,date:latestDate,classification:'sec-sic',reference:'as-of',stages:{current:'complete',recent:'queued'}},
    ]}};
  const config={status,automaticPreparation:true,defaultClassification:'nasdaq',classificationSystems:['nasdaq','sec-sic'],
    availableBenchmarks:['SPY'],universes:[{id:'us-core',name:'US Core',version:1}],models:[{id:'composite',name:'Composite RS',version:1}]};
  const reads=[];
  const json=(value,code=200)=>new Response(JSON.stringify(value),{status:code});
  const fetch=async(path,options={})=>{
    const {pathname,searchParams}=new URL(path,window.location.origin);
    if(pathname==='/api/v1/config')return json(config);
    if(pathname==='/api/v1/build')return json({version:'fixture'});
    if(pathname==='/api/v1/data/status')return json(status);
    if(['/api/v1/screens','/api/v1/jobs','/api/v1/watchlists'].includes(pathname))return json([]);
    if(pathname==='/api/v1/data/preparation')return json({queued:0,jobs:[]});
    if(pathname==='/api/v1/market/overview'){
      const version=Number(searchParams.get('dataVersion')||latestVersion);
      const available=version===oldVersion?oldDate:latestDate;
      const requested=searchParams.get('date')||available;
      const date=requested>available?available:requested;
      reads.push({params:Object.fromEntries(searchParams),date,version});
      return json({date,dataVersion:version,benchmark:'SPY',model:{name:'Composite RS'},leaders:[],breadth:{},aggregates:{},groups:[],
        movers:{gainers:[],losers:[],counts:{gainers:0,losers:0}},coverage:{state:'partial',listed:5,traded:4},
        health:{state:'insufficient_coverage',components:[],missingComponents:[]}});
    }
    return json({date:latestDate,rows:[],history:[],events:[],components:[],entries:[],factors:[]});
  };
  const bindings={window,document,location:window.location,history:window.history,FormData:window.FormData,HashChangeEvent:window.HashChangeEvent,fetch};
  const previous=new Map(Object.keys(bindings).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const [key,value]of Object.entries(bindings))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  const interval=globalThis.setInterval; const timers=[];
  globalThis.setInterval=(...args)=>{const timer=interval(...args);timers.push(timer);return timer;};
  t.after(()=>{timers.forEach(clearInterval);globalThis.setInterval=interval;for(const [key,descriptor]of previous){
    if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}window.close();});
  const until=async(check)=>{for(let i=0;i<300;i++){if(check())return;await delay(5);}assert.fail('UI did not settle: '+window.location.hash+' '+document.querySelector('#main')?.textContent);};
  const settle=async()=>{await until(()=>reads.length&&!document.querySelector('#main').hasAttribute('aria-busy'));assert.ok(document.querySelector('#overview-chart'),'Market Overview must render its chart panel');};
  await import('../frontend/app.js'); await settle();
  assert.equal(reads.at(-1).date,latestDate,'reopening a tab must not restore the obsolete saved session');
  assert.equal(reads.at(-1).version,latestVersion);
  const selectOld=async()=>{const before=reads.length;window.location.hash='#overview?date='+oldDate+'&dataVersion='+oldVersion;
    await until(()=>reads.length>before);await settle();assert.equal(reads.at(-1).date,oldDate);assert.equal(reads.at(-1).version,oldVersion);};
  await selectOld();
  let before=reads.length;
  const date=document.querySelector('[data-change="context"][data-value="date"]');date.value=latestDate;
  date.dispatchEvent(new window.Event('change',{bubbles:true}));
  await until(()=>reads.length>before);await settle();
  assert.equal(reads.at(-1).date,latestDate,'the selected date must not be clamped by an inherited old revision');
  assert.equal(reads.at(-1).version,latestVersion);
  assert.equal(document.querySelector('[data-change="context"][data-value="date"]').value,latestDate);
  assert.equal(new URLSearchParams(window.location.hash.split('?')[1]).get('dataVersion'),String(latestVersion));
  await selectOld();before=reads.length;
  document.querySelector('[data-action="current"]').click();
  await until(()=>reads.length>before);await settle();
  assert.equal(reads.at(-1).date,latestDate,'Latest must choose Nov 27 even while recent history is calculating');
  assert.equal(reads.at(-1).version,latestVersion);
  assert.ok(!new URLSearchParams(window.location.hash.split('?')[1]).has('date'));
  assert.equal(document.querySelector('[data-change="context"][data-value="date"]').value,latestDate);
});
