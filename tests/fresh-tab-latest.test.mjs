import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {JSDOM} from 'jsdom';

const oldDate='2026-11-23', latestDate='2026-12-16', oldVersion=18930, latestVersion=18953;
let instance=0;

async function openTab(t,{hash,reopened=false}){
  const dom=new JSDOM(await readFile(new URL('../frontend/index.html',import.meta.url),'utf8'),{url:'http://localhost/'+hash,pretendToBeVisual:true});
  const {window}=dom; const {document}=window;
  if(reopened)window.sessionStorage.setItem('market-intelligence.tab-open','1');
  const recipe={universe:'us-core',universeVersion:1,model:'composite',modelVersion:1,basis:'reconstructed',benchmark:'SPY'};
  const status={latestDate,dataVersion:latestVersion,calculationVersion:'fixture',state:'partial',latestAnalysis:null,
    preparation:{total:1,dataVersion:latestVersion,contexts:[{...recipe,date:latestDate,classification:'nasdaq',reference:'latest',stages:{current:'complete'}}]}};
  const config={status,automaticPreparation:true,defaultClassification:'nasdaq',classificationSystems:['nasdaq','sec-sic'],
    availableBenchmarks:['SPY'],universes:[{id:'us-core',name:'US Core',version:1}],models:[{id:'composite',name:'Composite RS',version:1}]};
  const reads=[];
  const json=(value)=>new Response(JSON.stringify(value),{status:200});
  const fetch=async(path)=>{
    const {pathname,searchParams}=new URL(path,window.location.origin);
    if(pathname==='/api/v1/config')return json(config);
    if(pathname==='/api/v1/build')return json({version:'fixture'});
    if(pathname==='/api/v1/data/status')return json(status);
    if(['/api/v1/screens','/api/v1/jobs','/api/v1/watchlists'].includes(pathname))return json([]);
    if(pathname==='/api/v1/data/preparation')return json({queued:0,jobs:[]});
    if(pathname==='/api/v1/market/overview'){
      const date=searchParams.get('date')||latestDate;
      reads.push(date);
      return json({date,dataVersion:Number(searchParams.get('dataVersion')||latestVersion),benchmark:'SPY',model:{name:'Composite RS'},leaders:[],breadth:{},aggregates:{},groups:[],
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
  await import(`../frontend/app.js?tab=${++instance}`);
  for(let i=0;i<300&&!(reads.length&&!document.querySelector('#main').hasAttribute('aria-busy'));i++)await delay(5);
  assert.ok(reads.length,'Market Overview must load');
  return {reads,window,document};
}

test('a new tab opened from a saved link with an old date shows the latest session', async (t) => {
  const {reads,window,document}=await openTab(t,{hash:`#overview?date=${oldDate}&dataVersion=${oldVersion}`});
  assert.equal(reads.at(-1),latestDate);
  assert.ok(!new URLSearchParams(window.location.hash.split('?')[1]).has('date'));
  assert.equal(document.querySelector('[data-change="context"][data-value="date"]').value,latestDate);
});

test('reloading the same tab keeps the date that was last loaded', async (t) => {
  const {reads}=await openTab(t,{hash:`#overview?date=${oldDate}&dataVersion=${oldVersion}`,reopened:true});
  assert.equal(reads.at(-1),oldDate);
});

test('a legacy Growth bookmark opens Saved Screens with its research context', async (t) => {
  const {window,document}=await openTab(t,{hash:'#overview',reopened:true});
  window.location.hash=`#growth?date=${oldDate}&dataVersion=${oldVersion}&view=review&offset=40`;
  for(let i=0;i<300&&document.querySelector('#breadcrumb-page').textContent!=='Saved Screens';i++)await delay(5);
  assert.equal(document.querySelector('#breadcrumb-page').textContent,'Saved Screens');
  const [page,query]=window.location.hash.split('?');
  assert.equal(page,'#screens');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(query)),{date:oldDate,dataVersion:String(oldVersion)});
});
