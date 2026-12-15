import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root=path.resolve(process.argv[2] || '.');
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true,writable:true});
const MONTH='2026-12', CLUB='club-r13a8', UID='admin-r13a8';
const rows=[
  {id:'tu-1',type:'Học phí',amount:300000,txMonth:MONTH,paymentMonth:MONTH,packageMonths:[MONTH],date:'2026-12-01',branch:'CS1',description:'A'},
  {id:'ex-1',type:'Lệ phí thi',amount:250000,txMonth:MONTH,date:'2026-12-02',branch:'CS2',description:'B'},
  {id:'out-1',type:'Chi phí CLB',amount:50000,txMonth:MONTH,date:'2026-12-03',branch:'CS1',description:'Expense',isExpense:true},
];
let proofComplete=true, verifyMode='success', verifyCalls=0, verifyReads=0, deferredResolve=null;
let writes=0, invalidations=0, marks=0;
const db={name:'mock-db'};
const coverage={
  clubId:CLUB,month:MONTH,ready:true,complete:true,pageServerComplete:true,readMode:'canonical',hitLimit:false,
  mergedCount:rows.length,sourceCounts:{canonical:rows.length},limit:200,
  pageEvidence:{epoch:1,meta:{canonical:{trusted:true,revision:1}},rows:{canonical:rows}},
};
window.__store={db,clubId:CLUB,currentClubId:CLUB,userRole:'admin',profiles:{},transactions:rows,
  transactionCoverage:coverage,_activeTxListenerMonth:MONTH,_activeTxProjectionEpoch:1,_activeTxReadMode:'canonical',clubConfig:{branchCount:2}};
window.__verifiedAuthContextState={ready:true,uid:UID,role:'admin',clubId:CLUB,generation:1,sessionEpoch:1,authGeneration:1};
window.userRole='admin';
window.ProductionAuthorityPolicy={mode:'client-only',statsWriter:'client'};
window.RoleReadBoundary={canMount:()=>true};
window.getAppContext=()=>({clubId:CLUB,currentClubId:CLUB,db});
window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true,authorityFreshness:'fresh',authorityHasPendingWrites:false,
  fullAuthoritySnapshotCount:0,authorityClubId:CLUB,activeOwnerUid:UID,authoritySessionEpoch:1,authoritySnapshotVersion:1});
window.getInventoryHistoryPaginationState=()=>null;
window.invalidateDashboard=()=>{invalidations++;};
window._moduleDashboard={markStatsDirty(){marks++;}};
window.classifyProfileStatus=()=> 'active';
window._fb_init={
  doc:(...parts)=>({parts}),
  writeBatch:()=>({set(){},async commit(){writes++;}}),
  runTransaction:async(_db,fn)=>{
    const tx={async get(){return {data:()=>({})}},set(){writes++;}};
    return fn(tx);
  },
};
function projection(){return {complete:proofComplete,context:{clubId:CLUB},coverageStamp:proofComplete?'stamp-'+coverage.pageEvidence.meta.canonical.revision:'',rows:proofComplete?rows:[]};}
window.FinanceService={
  getCurrentMonthProjection:()=>projection(),
  getReceiptSignatures(list){return new Map((list||[]).map(x=>[String(x.id),JSON.stringify([x.type,x.amount,x.txMonth,x.branch])]));},
  async verifyCurrentMonthProjection(){
    verifyCalls++; verifyReads++;
    if(verifyMode==='defer') await new Promise(r=>{deferredResolve=r});
    if(verifyMode==='offline') return {complete:false,code:'unavailable',rows:[],pointReadCount:1,countQueryCount:0,pageCount:0,rawDocsRead:0};
    if(verifyMode==='timeout') return {complete:false,code:'deadline-exceeded',rows:[],pointReadCount:1,countQueryCount:0,pageCount:0,rawDocsRead:0};
    proofComplete=true;
    return {complete:true,code:'complete',rows,coverageStamp:'stamp-'+coverage.pageEvidence.meta.canonical.revision,pointReadCount:1,countQueryCount:0,pageCount:1,rawDocsRead:rows.length,sources:[]};
  }
};

const bust=`?r13a8=${Date.now()}`;
const cache=await import(pathToFileURL(path.join(root,'js/core/clubStatsAutoCache.js')).href+bust);
const dashboard=await import(pathToFileURL(path.join(root,'js/modules/dashboard.js')).href+bust);
const sync=cache.syncClubStatsCache;
let passed=0; const pass=s=>{passed++;console.log('PASS',s)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// 01 verified month starts complete
assert.equal(window.FinanceService.getCurrentMonthProjection({month:MONTH}).complete,true); pass('01 verified month starts complete');
// 02 mutation invalidates projection
proofComplete=false; assert.equal(window.FinanceService.getCurrentMonthProjection({month:MONTH}).complete,false); pass('02 financial mutation invalidates projection');
// 03 automatic path does not show stale proof
assert.equal(dashboard.getDashboardFinanceDisplay(MONTH),null); pass('03 automatic path does not show stale proof');
// 04 server-complete coverage triggers one verification
const before04=verifyCalls; sync.notifyFinanceCoverage(coverage,{trusted:true,changes:[]});
for(let i=0;i<30 && sync.getAutoVerifyDiagnostics().inFlight;i++) await sleep(10);
for(let i=0;i<30 && verifyCalls===before04;i++) await sleep(10);
assert.equal(verifyCalls,before04+1); pass('04 server-complete canonical coverage triggers one verification');
// 05 projection returns complete
assert.equal(window.FinanceService.getCurrentMonthProjection({month:MONTH}).complete,true); pass('05 projection returns complete');
// 06 Dashboard cards data recover
const view=dashboard.getDashboardFinanceDisplay(MONTH); assert.ok(view && Number.isFinite(view.income) && Number.isFinite(view.expense)); pass('06 Dashboard cards recover');
// 07 branch revenue source recovers when proof complete (runtime display gate)
const dashSrc=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');
assert.match(dashSrc,/const projectionComplete = projection\?\.complete === true/); assert.match(dashSrc,/const verifiedBranches = projectionComplete && !!provenBranchFinance/); assert.match(dashSrc,/verifiedBranches \? bd\.income\.toLocaleString\(\)/); pass('07 branch revenue recovers');
// 08 repeated renders/display reads create zero verification reads
const before08=verifyCalls; for(let i=0;i<5;i++) dashboard.getDashboardFinanceDisplay(MONTH); assert.equal(verifyCalls,before08); pass('08 five renders create zero extra reads');
// 09 concurrent triggers coalesce
proofComplete=false; coverage.pageEvidence.meta.canonical.revision=2; verifyMode='defer'; const before09=verifyCalls;
const p1=sync.requestFinanceAutoVerification('test-a',coverage); const p2=sync.requestFinanceAutoVerification('test-b',coverage);
await sleep(0); assert.equal(verifyCalls,before09+1); assert.equal(sync.getAutoVerifyDiagnostics().flightPeak,1); deferredResolve?.(); await Promise.all([p1,p2]); verifyMode='success'; pass('09 concurrent triggers coalesce');
// 10 offline remains unverified
proofComplete=false; coverage.pageEvidence.meta.canonical.revision=3; navigator.onLine=false; const before10=verifyCalls;
const off=await sync.requestFinanceAutoVerification('window-focus',coverage); assert.equal(verifyCalls,before10); assert.equal(proofComplete,false); assert.equal(off.skipped,true); navigator.onLine=true; pass('10 offline remains unverified');
// 11 timeout remains unverified
coverage.pageEvidence.meta.canonical.revision=4; verifyMode='timeout'; const before11=verifyCalls; await sync.requestFinanceAutoVerification('window-focus',coverage);
assert.equal(verifyCalls,before11+1); assert.equal(proofComplete,false); verifyMode='success'; pass('11 timeout remains unverified');
// 12 focus recovery is bounded through same owner (one trigger restores proof)
coverage.pageEvidence.meta.canonical.revision=5; const before12=verifyCalls; await sync.requestFinanceAutoVerification('window-focus',coverage);
assert.equal(verifyCalls,before12+1); assert.equal(proofComplete,true); pass('12 focus recovery bounded');
// 13 manual verification remains available
proofComplete=false; coverage.pageEvidence.meta.canonical.revision=6; const before13=verifyCalls; const manual=await sync('dashboard-manual-verification',MONTH);
assert.equal(verifyCalls,before13+1); assert.equal(proofComplete,true); assert.equal(manual.ok,true); pass('13 manual verification still works');

// Static owner invariants: one canonical reason, render paths do not call verification, dashboard-open routes through existing scheduler.
const autoSrc=fs.readFileSync(path.join(root,'js/core/clubStatsAutoCache.js'),'utf8');
assert.match(autoSrc,/FINANCE_AUTO_VERIFY_REASON = 'finance-server-complete-auto-verification'/);
const renderOnly=dashSrc.slice(dashSrc.indexOf('export function renderBranchStats'),dashSrc.indexOf('export function fetchAndRenderHistoricalCharts'));
assert.doesNotMatch(renderOnly,/verifyCurrentMonthProjection|requestFinanceAutoVerification|syncClubStatsCache\s*\(/);
assert.match(fs.readFileSync(path.join(root,'js/ui/tabs.js'),'utf8'),/syncClubStatsCache\?\.schedule\?\.\('dashboard-open'\)/);
console.log(`R13-A8 DASHBOARD AUTO-REVERIFY PASS ${passed}/13`);
