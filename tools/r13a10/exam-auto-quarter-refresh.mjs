import { runtimeDependencyUrl } from '../r13a-current-test/runtime-dependency-url.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2] || '.');
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true,writable:true});
const events=new Map(), docEvents=new Map();
window.addEventListener=(name,fn)=>events.set(name,fn);
globalThis.document={visibilityState:'visible',addEventListener:(name,fn)=>docEvents.set(name,fn),getElementById:()=>null};
globalThis.requestAnimationFrame=fn=>{fn();return 1;};
window.getCurrentActiveTabId=()=> 'exam';
window.__store={clubId:'club-r13a10'};
window.renderExamList=()=>{};window.updateNextBeltPreview=()=>{};
let metrics={authorityClubId:'club-r13a10',activeOwnerUid:'admin-r13a10',authoritySnapshotVersion:1,authoritySessionEpoch:1,authorityFreshness:'fresh',authorityHasPendingWrites:false};
window.getProfilesListenerMetrics=()=>metrics;

const financeUrl=runtimeDependencyUrl(root,'js/listeners/exam.listeners.js','js/services/finance.service.js');
const {FinanceService}=await import(financeUrl);
const originals=new Map();
for(const key of ['getExamQuarterView','getExamProfilePaymentPresentation','getExamAutoSelectDiagnostics','loadExamQuarterEvidence','refreshExamQuarterProfileProjection']) originals.set(key,FinanceService[key]);
let view={period:'2026-Q4',state:'WAITING',freshnessState:'INCOMPLETE',contextKey:'ctx'};
let presentation=null, plan=[], reads=0, active=0, peak=0, rebuilds=0, observation=1;
FinanceService.getExamQuarterView=()=>view;
FinanceService.getExamProfilePaymentPresentation=()=>presentation;
FinanceService.getExamAutoSelectDiagnostics=()=>({period:'2026-Q4',paymentObservation:observation});
FinanceService.refreshExamQuarterProfileProjection=()=>{rebuilds++;return true;};
FinanceService.loadExamQuarterEvidence=()=>{
  reads++; active++; peak=Math.max(peak,active);
  const next=plan.shift() || {state:'CURRENT',freshnessState:'CURRENT',contextKey:'ctx',presentation:true};
  return Promise.resolve().then(()=>{
    active--;
    view={period:'2026-Q4',contextKey:'ctx',...next};
    presentation=next.presentation ? {contextKey:'ctx',period:'2026-Q4',paymentObservation:observation,paymentSourcesComplete:true,positiveByProfile:{}} : null;
    return view;
  });
};
const listener=await import(pathToFileURL(path.join(root,'js/listeners/exam.listeners.js')).href+'?r13a10=1');
const flush=async()=>{for(let i=0;i<8;i++) await new Promise(r=>setTimeout(r,0));};
const setState=(next,p=null)=>{view={period:'2026-Q4',contextKey:'ctx',...next};presentation=p;};
let passed=0;const pass=n=>{passed++;console.log('PASS',n)};

// 01 first entry auto loads quarter
plan=[{state:'CURRENT',freshnessState:'CURRENT',contextKey:'ctx',presentation:true}];
listener.mountExamListeners({clubId:'club-r13a10'});await flush();assert.equal(reads,1);assert.ok(presentation);pass('01 first entry auto loads quarter');
// 02 PARTIAL profile-ready triggers server refresh
setState({state:'PARTIAL',freshnessState:'INCOMPLETE',readFailure:'coverage-changed'});presentation=null;plan=[{state:'CURRENT',freshnessState:'CURRENT',presentation:true}];metrics={...metrics,authoritySnapshotVersion:2};const r2=reads;listener.requestExamPresentationRefresh('profiles-server-fresh',metrics);await flush();assert.equal(reads,r2+1);pass('02 PARTIAL profile-ready triggers server refresh');

async function retryCase(code,label,success=true){
  observation++;
  setState({state:'WAITING',freshnessState:'INCOMPLETE'});presentation=null;
  plan=success
    ? [{state:'PARTIAL',freshnessState:'INCOMPLETE',readFailure:code,presentation:false},{state:'CURRENT',freshnessState:'CURRENT',presentation:true}]
    : [{state:'PARTIAL',freshnessState:'INCOMPLETE',readFailure:code,presentation:false},{state:'PARTIAL',freshnessState:'INCOMPLETE',readFailure:code,presentation:false},{state:'CURRENT',freshnessState:'CURRENT',presentation:true}];
  const before=reads;listener.ensureExamQuarterEvidence('test-'+code,{resetRetry:true});await flush();
  assert.equal(reads,before+2); if(success) assert.ok(presentation); else assert.equal(presentation,null); pass(label);
}
await retryCase('coverage-changed','03 coverage-changed auto retry');
await retryCase('observed-receipt-change','04 observed-receipt-change auto retry');
await retryCase('source-count-changed','05 source-count-changed auto retry');
await retryCase('source-count-mismatch','06 one source-count-mismatch retry succeeds');
await retryCase('source-count-mismatch','07 persistent mismatch stops after bound',false);
// 08 SDK drain path remains settle-before-retry
const financeSrc=fs.readFileSync(path.join(root,'js/services/finance.service.js'),'utf8');
assert.match(financeSrc,/reader\.settled\.then/);assert.match(financeSrc,/sdkDraining:true/);assert.match(fs.readFileSync(path.join(root,'js/listeners/exam.listeners.js'),'utf8'),/if \(view\?\.sdkDraining\) return/);pass('08 read-timeout waits SDK drain');
// 09 online recovery
observation++;setState({state:'PARTIAL',freshnessState:'INCOMPLETE',readFailure:'coverage-changed'});presentation=null;plan=[{state:'CURRENT',freshnessState:'CURRENT',presentation:true}];const b9=reads;events.get('online')();await flush();assert.equal(reads,b9+1);pass('09 online recovery');
// 10 visible-tab recovery
observation++;setState({state:'PARTIAL',freshnessState:'INCOMPLETE',readFailure:'source-count-changed'});presentation=null;plan=[{state:'CURRENT',freshnessState:'CURRENT',presentation:true}];const b10=reads;document.visibilityState='visible';docEvents.get('visibilitychange')();await flush();assert.equal(reads,b10+1);pass('10 visible-tab recovery');
// 11 presentation appears automatically
assert.ok(presentation?.paymentSourcesComplete);pass('11 payment presentation auto appears');
// 12 no manual click needed
assert.equal(listener.getExamAutoRecoveryDiagnostics().manualRefreshCount,0);pass('12 status updates without manual click');
// 13 explicit acceptance count
assert.equal(listener.getExamAutoRecoveryDiagnostics().manualRefreshCount,0);pass('13 manual refresh click count = 0');
// 14 single-flight owner peak remains one in harness and service source keeps flight guard
assert.equal(peak,1);assert.match(financeSrc,/if \(previous\?\.flight\)/);pass('14 reader peak = 1');
// 15 no polling
const listenerSrc=fs.readFileSync(path.join(root,'js/listeners/exam.listeners.js'),'utf8');assert.doesNotMatch(listenerSrc,/setInterval\s*\(/);pass('15 no polling');
// 16 R13-A9R2 direct Auto-select contract unchanged
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');const action=app.split('function getExamAutoSelectActionState()')[1].split('function renderExamAutoSelectAction')[0];assert.match(action,/hardDisabled:false/);assert.doesNotMatch(action,/getExamAutoSelectReadiness\s*\(/);pass('16 R13-A9R2 direct Auto-select still PASS');

for(const [key,value] of originals) FinanceService[key]=value;
console.log(`R13-A10 EXAM AUTO QUARTER REFRESH PASS ${passed}/16`);
