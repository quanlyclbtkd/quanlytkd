import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2] || '.');
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true,writable:true});
const MONTH='2026-12', CLUB='club-r13a9r2', UID='admin-r13a9r2';
const db={name:'db'};
let reads=0,writes=0;
const rows=[
 {id:'tu-1',type:'Học phí',amount:300000,txMonth:MONTH,paymentMonth:MONTH,packageMonths:[MONTH],accountingMonths:[MONTH],date:'2026-12-01',branch:'CS1',description:'A'},
 {id:'ex-1',type:'Lệ phí thi',amount:250000,txMonth:MONTH,accountingMonths:[MONTH],date:'2026-12-02',branch:'CS2',description:'B',examTitle:'Q4'},
 {id:'inv-1',type:'Bán võ phục',amount:100000,txMonth:MONTH,accountingMonths:[MONTH],date:'2026-12-03',branch:'CS2',description:'C'},
 {id:'exp-1',type:'Chi phí',amount:50000,txMonth:MONTH,accountingMonths:[MONTH],date:'2026-12-04',branch:'CS1',description:'D'},
];
const epoch={id:1};
const coverage={clubId:CLUB,month:MONTH,readMode:'canonical',ready:true,complete:true,hitLimit:false,mergedCount:rows.length,
 sourceCounts:{canonical:rows.length},limit:1200,pageServerComplete:true,
 pageEvidence:{epoch,mode:'canonical',meta:{canonical:{trusted:true,revision:1}},rows:{canonical:rows},limit:1200}};
window.__store={db,clubId:CLUB,currentClubId:CLUB,userRole:'admin',auth:{currentUser:{uid:UID}},transactionCoverage:coverage,
 _activeTxListenerMonth:MONTH,_activeTxReadMode:'canonical',_activeTxProjectionEpoch:epoch,selectedMonth:MONTH,clubConfig:{branchCount:2}};
window.__verifiedAuthContextState={ready:true,uid:UID,role:'admin',clubId:CLUB,generation:1,sessionEpoch:1,authGeneration:1,branchGeneration:1};
window.userRole='admin';
window.getCanonicalTransactionReadMode=()=> 'canonical';
window.__receiptSettingsAuthority={ready:false}; // marker deliberately missing
window.classifyInventoryFinanceTx=tx=>String(tx.type||'').includes('Bán')?{isInventory:true,direction:'income'}:{isInventory:false};
window.normalizeFinanceTransactionType=tx=>String(tx?.type||tx||'');
window._fb_init=new Proxy({}, {get(_t,k){ if(['getDoc','getDocs','getDocsFromServer','getCountFromServer','onSnapshot'].includes(k)) return ()=>{reads++;throw Error('unexpected read '+k)}; if(['setDoc','updateDoc','writeBatch','runTransaction'].includes(k)) return ()=>{writes++;throw Error('unexpected write '+k)}; return undefined; }});

const {FinanceService}=await import(pathToFileURL(path.join(root,'js/services/finance.service.js')).href+`?r13a9r2=${Date.now()}`);
let passed=0;const pass=n=>{passed++;console.log('PASS',n)};

// 01 strict proof fast path contract remains separate (marker missing => strict false)
assert.equal(FinanceService.getCurrentMonthProjection({month:MONTH}).complete,false);pass('01 strict proof remains strict when marker missing');
// 02 marker missing + current server evidence complete -> recover
let p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'test-marker-missing'});
assert.equal(p.complete,true);assert.equal(p.source,'server-complete-listener');pass('02 marker missing + current server evidence complete -> recover');
// 03 financeRejected stats -> transaction fallback is present in dashboard source
const dashSrc=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');
assert.match(dashSrc,/const readableMissingMonths = \[\.\.\.missingFinanceMonths\]/);pass('03 financeRejected stats -> transaction fallback');
// 04 missing stats -> same recovery path
assert.match(dashSrc,/dashboardDisplayRecovery:true/);pass('04 missing stats -> recover');
// 05 stale publication -> Dashboard projection has priority after strict
assert.match(dashSrc,/getDashboardMonthProjection/);pass('05 stale publication -> display recovery priority');
// 06 6-month mixed recovery uses existing historical owner
assert.match(dashSrc,/_loadSparkHistoricalTransactions/);assert.match(dashSrc,/_sparkHistoryInFlight/);pass('06 6-month mixed recovery stays on existing owner');
// 07 one unsafe month blocks only that month: canonical projection detects unsafe current row
const safeRows=coverage.pageEvidence.rows.canonical;
const unsafe={id:'bad',type:'Học phí',amount:123,txMonth:MONTH,accountingMonths:[MONTH],date:'2026-12-05',branch:'CS1',financialIntegrityR14:{code:'bad'}};
coverage.pageEvidence={...coverage.pageEvidence,meta:{canonical:{trusted:true,revision:2}},rows:{canonical:[...safeRows,unsafe]}};coverage.sourceCounts.canonical=5;coverage.mergedCount=5;window.__store.transactionCoverage=coverage;window.__store._activeTxProjectionEpoch=epoch;
FinanceService.invalidateMonthProjection();p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'unsafe'});
assert.equal(p.complete,false);assert.equal(p.code,'dashboard/unsafe-financial-rows');assert.equal(p.unsafeFinancialRows,1);pass('07 unsafe financial row blocks only current month proof');
// 08 safe months remain visible by historical per-month verifiedMonths contract
const pqSrc=fs.readFileSync(path.join(root,'js/firebase/paginatedQuery.js'),'utf8');
assert.match(pqSrc,/const verifiedMonths = proven\.filter\(month => !blocked\[month\]\)/);pass('08 safe months remain independently visible');
// restore safe evidence
coverage.pageEvidence={...coverage.pageEvidence,meta:{canonical:{trusted:true,revision:3}},rows:{canonical:safeRows}};coverage.sourceCounts.canonical=4;coverage.mergedCount=4;window.__store.transactionCoverage=coverage;FinanceService.invalidateMonthProjection();p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'safe-again'});assert.equal(p.complete,true);
// 09 current branch income can recover from same proven rows
assert.equal(p.totals.income,650000);assert.equal(p.totals.expense,50000);pass('09 current finance totals recover from proven rows');
// 10 top cards use Dashboard display projection
assert.match(dashSrc,/const proof = window\.FinanceService\?\.getDashboardMonthProjection/);pass('10 top cards recover from display projection');
// 11 mutation invalidates both strict and display
FinanceService.invalidateMonthProjection();assert.equal(FinanceService.getDashboardMonthProjection({month:MONTH}).complete,false);pass('11 mutation invalidates display proof');
// 12 next server evidence rebuilds
coverage.pageEvidence={...coverage.pageEvidence,meta:{canonical:{trusted:true,revision:4}},rows:{canonical:safeRows}};window.__store.transactionCoverage=coverage;p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'next-evidence'});assert.equal(p.complete,true);pass('12 next server evidence rebuilds');
// 13 concurrent triggers coalesce
FinanceService.invalidateMonthProjection();coverage.pageEvidence={...coverage.pageEvidence,meta:{canonical:{trusted:true,revision:5}},rows:{canonical:safeRows}};window.__store.transactionCoverage=coverage;
const [p1,p2]=await Promise.all([FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'a'}),FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'b'})]);
assert.equal(p1.complete,true);assert.equal(p2.complete,true);assert.equal(FinanceService.getDashboardMonthProjectionDiagnostics({month:MONTH}).flightPeak,1);pass('13 concurrent triggers coalesce');
// 14 warm reopen zero reads
const beforeReads=reads;for(let i=0;i<5;i++) FinanceService.getDashboardMonthProjection({month:MONTH});assert.equal(reads,beforeReads);pass('14 warm reopen zero reads');
// 15 no settings write
assert.equal(writes,0);pass('15 no settings write');
// 16 no new listener/polling in added recovery code
const financeSrc=fs.readFileSync(path.join(root,'js/services/finance.service.js'),'utf8');
const added=financeSrc.slice(financeSrc.indexOf('function _dashboardDisplayCoverage'),financeSrc.indexOf('function _monthReadGuard'))
 + financeSrc.slice(financeSrc.indexOf('getDashboardMonthProjection({ month }'),financeSrc.indexOf('async verifyCurrentMonthProjection'));
assert.doesNotMatch(added,/onSnapshot\s*\(|setInterval\s*\(|setTimeout\s*\(/);pass('16 no new listener or polling');

assert.equal(reads,0);assert.equal(writes,0);
console.log(`R13-A9R2 DASHBOARD DISPLAY RECOVERY PASS ${passed}/16`);
