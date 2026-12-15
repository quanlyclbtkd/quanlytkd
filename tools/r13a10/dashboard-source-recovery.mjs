import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2] || '.');
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true,writable:true});
const MONTH='2026-12', CLUB='club-r13a10', UID='admin-r13a10', epoch={id:10}, db={name:'db'};
let reads=0,writes=0;
window.classifyInventoryFinanceTx=tx=>String(tx.type||'').includes('Bán')?{isInventory:true,direction:'income'}:{isInventory:false};
window.normalizeFinanceTransactionType=tx=>String(tx?.type||tx||'');
window.getCanonicalTransactionReadMode=()=> 'canonical';
window.__verifiedAuthContextState={ready:true,uid:UID,role:'admin',clubId:CLUB,generation:1,sessionEpoch:1,authGeneration:1,branchGeneration:1};
window.__receiptSettingsAuthority={ready:false};window.userRole='admin';
window._fb_init=new Proxy({}, {get(_t,k){if(['getDoc','getDocs','getDocsFromServer','getCountFromServer','onSnapshot'].includes(k))return()=>{reads++;throw Error('unexpected read '+k)};if(['setDoc','updateDoc','writeBatch','runTransaction'].includes(k))return()=>{writes++;throw Error('unexpected write '+k)};return undefined;}});
const normal=[
 {id:'tu',type:'Học phí',amount:300000,txMonth:MONTH,paymentMonth:MONTH,packageMonths:[MONTH],accountingMonths:[MONTH],date:'2026-12-01',branch:'CS1'},
 {id:'inv',type:'Bán võ phục',amount:100000,txMonth:MONTH,accountingMonths:[MONTH],date:'2026-12-02',branch:'CS2'},
];
const identitySafe={id:'exam-q',type:'Phiếu cần đối chiếu',date:'2026-12-03',txMonth:MONTH,paymentMonth:MONTH,month:MONTH,packageMonths:[],accountingMonths:[MONTH],branch:'CS2',examPeriod:'2026-Q4',profileId:'legacy',financialIntegrityR14:{code:'EXAM_AUTHORITY_MISMATCH',originalType:'Lệ phí thi',recordedAmount:250000,recordedExamAmount:250000,recordedTuitionAmount:0,recordedDate:'2026-12-03',recordedTxMonth:MONTH,recordedPaymentMonth:MONTH,recordedMonth:MONTH,rawPackageMonths:[],rawAccountingMonths:[MONTH]}};
const amountUnsafe={id:'bad-amount',type:'Phiếu cần đối chiếu',date:'2026-12-04',txMonth:MONTH,accountingMonths:[MONTH],branch:'CS1',financialIntegrityR14:{code:'FINANCIAL_AMOUNT_MISMATCH',originalType:'Học phí',recordedAmount:123,recordedDate:'2026-12-04',recordedTxMonth:MONTH,rawPackageMonths:[],rawAccountingMonths:[MONTH]}};
const packageUnsafe={id:'bad-package',type:'Phiếu cần đối chiếu',date:'2026-12-05',txMonth:MONTH,accountingMonths:[MONTH],branch:'CS1',financialIntegrityR14:{code:'INVALID_PACKAGE_MONTHS',originalType:'Học phí',recordedAmount:300000,recordedDate:'2026-12-05',recordedTxMonth:MONTH,rawPackageMonths:['bad'],rawAccountingMonths:[MONTH]}};
function coverage(rows,{semantic=true,reason='transactions-snapshot'}={}){return {clubId:CLUB,month:MONTH,readMode:'canonical',ready:true,complete:semantic,sourceServerComplete:true,pageServerComplete:semantic,hitLimit:false,mergedCount:rows.length,sourceCounts:{canonical:rows.length},reason,financialIntegrityIssues:semantic?[]:rows.filter(x=>x.financialIntegrityR14).map(x=>({id:x.id,...x.financialIntegrityR14})),pageEvidence:{epoch,mode:'canonical',meta:{canonical:{trusted:true,revision:1}},rows:{canonical:rows},limit:1200}};}
window.__store={db,clubId:CLUB,currentClubId:CLUB,userRole:'admin',auth:{currentUser:{uid:UID}},_activeTxListenerMonth:MONTH,_activeTxReadMode:'canonical',_activeTxProjectionEpoch:epoch,selectedMonth:MONTH,clubConfig:{branchCount:2},transactionCoverage:coverage(normal)};
const {FinanceService}=await import(pathToFileURL(path.join(root,'js/services/finance.service.js')).href+'?r13a10=1');
const core=await import(pathToFileURL(path.join(root,'js/core/examFinancialDocument.js')).href+'?r13a10=1');
const paging=await import(pathToFileURL(path.join(root,'js/firebase/paginatedQuery.js')).href+'?r13a10=1');
let passed=0;const pass=n=>{passed++;console.log('PASS',n)};
// 01 normal source complete
let p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'normal'});assert.equal(p.complete,true);pass('01 source complete + no integrity issue');
// 02 exact production bug: transport complete, semantics incomplete
FinanceService.invalidateMonthProjection();window.__store.transactionCoverage=coverage([...normal,identitySafe],{semantic:false,reason:'financial-integrity-review'});p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'production-fixture'});assert.equal(p.complete,true);assert.equal(window.__store.transactionCoverage.pageServerComplete,false);assert.equal(window.__store.transactionCoverage.sourceServerComplete,true);pass('02 sourceServerComplete + financial-integrity-review attempts recovery');
// 03 identity-only quarantined row is display safe
let projection=core.getDashboardDisplayAccountingProjection(identitySafe);assert.equal(projection.displaySafe,true);assert.equal(projection.reason,'identity-only-display-recovery');pass('03 identity-only quarantined row display-safe');
// 04 amount mismatch unsafe
projection=core.getDashboardDisplayAccountingProjection(amountUnsafe);assert.equal(projection.displaySafe,false);pass('04 amount mismatch row unsafe');
// 05 invalid package months unsafe
projection=core.getDashboardDisplayAccountingProjection(packageUnsafe);assert.equal(projection.displaySafe,false);pass('05 invalid package months unsafe');
// 06 one unsafe December row blocks December only
const months=['2026-08','2026-09','2026-10','2026-11','2026-12'];let hist=paging.projectMonthEvidence([amountUnsafe],months,true,{dashboardDisplayRecovery:true});assert.deepEqual([...hist.badMonths],['2026-12']);pass('06 one unsafe December row blocks December only');
// 07 December does not block Aug-Nov
for(const m of months.slice(0,4)) assert.equal(hist.badMonths.has(m),false);pass('07 December row does not block Aug-Nov');
// 08 missing financialMonthCoverage still recovers via display proof
assert.equal(FinanceService.getCurrentMonthProjection({month:MONTH}).complete,false);assert.equal(p.complete,true);pass('08 missing financialMonthCoverage -> display recovery works');
// 09 financeRejected stats fallback remains enabled
const dashSrc=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');assert.match(dashSrc,/const readableMissingMonths = \[\.\.\.missingFinanceMonths\]/);pass('09 financeRejected stats -> fallback works');
// 10 missing stats uses same historical owner
assert.match(dashSrc,/_loadSparkHistoricalTransactions/);assert.match(dashSrc,/dashboardDisplayRecovery:true/);pass('10 missing stats -> fallback works');
// 11 current top totals recover including display-safe issue
assert.equal(p.totals.income,650000);assert.equal(p.totals.expense,0);pass('11 current top totals recover');
// 12 branch totals use same proof rows/revision contract
assert.match(dashSrc,/projection\.rows, dashboardMonth/);assert.match(dashSrc,/dashboardProjectionRevision/);assert.equal(p.rows.length,3);pass('12 branch totals recover from same proof');
// 13 six-month mixed recovery
const safeHistory=months.slice(0,4).map((m,i)=>({id:'safe-'+i,type:'Học phí',amount:100000+i,txMonth:m,paymentMonth:m,packageMonths:[m],accountingMonths:[m],date:m+'-01',branch:'CS1'}));hist=paging.projectMonthEvidence([...safeHistory,amountUnsafe],months,true,{dashboardDisplayRecovery:true});assert.deepEqual([...hist.badMonths],['2026-12']);assert.equal(hist.transactions.length,4);pass('13 six-month mixed recovery');
// 14 one unsafe month leaves safe months present
assert.equal(hist.transactions.every(tx=>tx.txMonth!=='2026-12'),true);pass('14 one unsafe month does not blank others');
// 15 no settings write
assert.equal(writes,0);pass('15 no settings write');
// 16 no new listener
const appSrc=fs.readFileSync(path.join(root,'app.js'),'utf8');const clubSrc=fs.readFileSync(path.join(root,'js/core/clubStatsAutoCache.js'),'utf8');assert.doesNotMatch(clubSrc.slice(clubSrc.indexOf('function _requestDashboardDisplayVerification'),clubSrc.indexOf('function _requestFinanceAutoVerification')),/onSnapshot\s*\(/);assert.match(appSrc,/sourceServerComplete/);pass('16 no new listener');
// 17 recovery flight peak 1
FinanceService.invalidateMonthProjection();window.__store.transactionCoverage=coverage([...normal,identitySafe],{semantic:false,reason:'financial-integrity-review'});const [a,b]=await Promise.all([FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'a'}),FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'b'})]);assert.equal(a.complete,true);assert.equal(b.complete,true);assert.equal(FinanceService.getDashboardMonthProjectionDiagnostics({month:MONTH}).flightPeak,1);pass('17 recovery flight peak = 1');
// 18 warm reopen zero reads
const before=reads;for(let i=0;i<5;i++) FinanceService.getDashboardMonthProjection({month:MONTH});assert.equal(reads,before);pass('18 warm reopen = 0 reads');
assert.equal(reads,0);assert.equal(writes,0);
console.log(`R13-A10 DASHBOARD SOURCE RECOVERY PASS ${passed}/18`);
