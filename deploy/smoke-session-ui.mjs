import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {parseEnv} from 'node:util';
import {JSDOM} from 'jsdom';

const [environmentFile='.env',reportFile='data/migration-verification/session-ui-smoke.json']=process.argv.slice(2);
const env=parseEnv(await readFile(environmentFile,'utf8'));
const base='http://127.0.0.1:4173';
const auth={Authorization:'Bearer '+env.MARKET_ACCESS_TOKEN};
const nativeFetch=globalThis.fetch;
const root=await nativeFetch(base,{headers:auth});assert.equal(root.status,200);
const script=await nativeFetch(base+'/app.js',{headers:auth});
assert.equal(await script.text(),await readFile('frontend/app.js','utf8'),'The test must use exactly the deployed frontend source');
const dom=new JSDOM(await root.text(),{url:'https://dev.tailf90382.ts.net:4173/#overview',pretendToBeVisual:true});
const {window}=dom; const {document}=window;
window.scrollTo=()=>{};
window.sessionStorage.setItem('market-intelligence.analysis-revision',JSON.stringify({latestDate:'2026-11-20',dataVersion:18914}));
const reads=[];const report={checkedAt:new Date().toISOString(),servedSourceMatched:true,steps:[]};
const fetch=async(path,options={})=>{
  const target=new URL(path,base);
  // The selection test is read-only; calculation plans are verified separately against the scheduler.
  if(target.pathname==='/api/v1/data/preparation'&&options.method==='POST')return new Response(JSON.stringify({queued:0,jobs:[]}),{status:202});
  const response=await nativeFetch(base+target.pathname+target.search,{...options,headers:{...options.headers,...auth}});
  if(response.ok&&['/api/v1/market/overview','/api/v1/stocks/AAPL'].includes(target.pathname)){
    const body=await response.clone().json();
    if(!options.signal?.aborted)reads.push({path:target.pathname,params:Object.fromEntries(target.searchParams),date:body.date,
      dataVersion:body.dataVersion,chartThrough:body.chartBars?.at(-1)?.date||body.bars?.at(-1)?.date});
  }
  return response;
};
const bindings={window,document,location:window.location,history:window.history,FormData:window.FormData,HashChangeEvent:window.HashChangeEvent,fetch};
for(const [key,value] of Object.entries(bindings))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
const intervals=[];const interval=globalThis.setInterval;
globalThis.setInterval=(...args)=>{const timer=interval(...args);intervals.push(timer);return timer;};
const lastOverview=()=>reads.filter(r=>r.path==='/api/v1/market/overview').at(-1);
const until=async(check,label)=>{const end=Date.now()+90000;while(Date.now()<end){if(check())return;await delay(25);}throw Error(label+': '+document.querySelector('#main')?.textContent.slice(0,400));};
async function overviewStep(label,operation,expected){
 const before=reads.length;await operation();
 await until(()=>reads.length>before&&document.querySelector('#overview-chart')&&!document.querySelector('#main').hasAttribute('aria-busy'),label);
 assert.equal(lastOverview().date,expected,label);
 assert.equal(document.querySelector('[data-change="context"][data-value="date"]').value,expected,label+' date selector');
 report.steps.push({label,...lastOverview(),displayedDate:expected});
}
try{
 await overviewStep('reopen stale tab',()=>import('../frontend/app.js'),'2026-11-27');
 const old='#overview?date=2026-11-20&dataVersion=18914';
 await overviewStep('explicit historical revision',()=>{window.location.hash=old;},'2026-11-20');
 await overviewStep('switch overview date to Nov 27',()=>{const input=document.querySelector('[data-change="context"][data-value="date"]');input.value='2026-11-27';input.dispatchEvent(new window.Event('change',{bubbles:true}));},'2026-11-27');
 await overviewStep('restore historical selection',()=>{window.location.hash=old;},'2026-11-20');
 await overviewStep('return to latest session',()=>document.querySelector('[data-action="current"]').click(),'2026-11-27');
 assert.equal(new URLSearchParams(window.location.hash.split('?')[1]).has('date'),false);
 await until(()=>document.querySelector('#overview-chart [data-plot]'),'latest overview breadth chart');
 document.querySelector('#overview-chart [data-plot]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'End',bubbles:true}));
 const breadthTip=document.querySelector('#overview-chart .chart-tooltip:not([hidden])');
 assert.match(breadthTip?.textContent||'',/Nov 27|2026-11-27/,'last plotted breadth reading must be Nov 27');
 report.steps.push({label:'last plotted Market Overview reading',date:'2026-11-27',tooltipReachedLatest:true});

 window.location.hash='#stock?symbol=AAPL';
 await until(()=>document.querySelector('#stock-price-panel [data-plot]')&&!document.querySelector('#main').hasAttribute('aria-busy'),'current ticker chart');
 const stock=reads.filter(r=>r.path==='/api/v1/stocks/AAPL').at(-1);
 assert.equal(stock.date,'2026-11-27');
 document.querySelector('#stock-price-panel [data-plot]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'End',bubbles:true}));
 const tooltip=document.querySelector('#stock-price-panel .chart-tooltip:not([hidden])');
 assert.match(tooltip?.textContent||'',/Nov 27|2026-11-27/,'last visible candle must be Nov 27');
 report.steps.push({label:'last visible AAPL candle',date:stock.date,dataVersion:stock.dataVersion,tooltipReachedLatest:true});
 await writeFile(reportFile,JSON.stringify(report,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify(report,null,2));
 intervals.forEach(clearInterval);window.close();process.exit(0);
}catch(error){intervals.forEach(clearInterval);window.close();throw error;}
