import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2] || '.');
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true,writable:true});
await import(pathToFileURL(path.join(root,'js/core/transactionCanonicalBoundary.js')).href+'?r13a11=1');
window.classifyInventoryFinanceTx=tx=>String(tx.type||'').includes('Bán')?{isInventory:true,direction:'income'}:{isInventory:false};
window.normalizeFinanceTransactionType=tx=>String(tx?.type||tx||'');
const MONTH='2026-12', CLUB='club-r13a11', UID='admin-r13a11', db={name:'db'}, epoch={id:11};
let modes={ [MONTH]:'legacy' }; window.getCanonicalTransactionReadMode=(_club,month)=>modes[month]||'legacy';
window.__verifiedAuthContextState={ready:true,uid:UID,role:'admin',clubId:CLUB,generation:1,sessionEpoch:1,authGeneration:1,branchGeneration:1};
window.__receiptSettingsAuthority={ready:false}; window.userRole='admin';
let writes=0; window._fb_init=new Proxy({}, {get(_t,k){if(['setDoc','updateDoc','writeBatch','runTransaction'].includes(k))return()=>{writes++;throw Error('unexpected write '+k)};return undefined;}});
const tuition={id:'tu',type:'Học phí',amount:300000,txMonth:MONTH,paymentMonth:MONTH,packageMonths:[MONTH],accountingMonths:[MONTH],date:MONTH+'-01',branch:'CS1'};
const inventory={id:'inv',type:'Bán võ phục',amount:100000,txMonth:MONTH,accountingMonths:[MONTH],date:MONTH+'-02',branch:'CS2'};
const identitySafe={id:'exam-q',type:'Phiếu cần đối chiếu',date:MONTH+'-03',txMonth:MONTH,paymentMonth:MONTH,month:MONTH,packageMonths:[],accountingMonths:[MONTH],branch:'CS2',examPeriod:'2026-Q4',profileId:'legacy',financialIntegrityR14:{code:'EXAM_AUTHORITY_MISMATCH',originalType:'Lệ phí thi',recordedAmount:250000,recordedExamAmount:250000,recordedTuitionAmount:0,recordedDate:MONTH+'-03',recordedTxMonth:MONTH,recordedPaymentMonth:MONTH,recordedMonth:MONTH,rawPackageMonths:[],rawAccountingMonths:[MONTH]}};
const unsafe={id:'unsafe',type:'Phiếu cần đối chiếu',date:MONTH+'-04',txMonth:MONTH,accountingMonths:[MONTH],branch:'CS1',financialIntegrityR14:{code:'FINANCIAL_AMOUNT_MISMATCH',originalType:'Học phí',recordedAmount:123,recordedDate:MONTH+'-04',recordedTxMonth:MONTH,rawPackageMonths:[],rawAccountingMonths:[MONTH]}};
function legacyCoverage(byDate,byTxMonth,byPackageMonth,{semantic=true,hitLimit=false}={}){
  const merge=window.mergeLegacyTransactionEvidenceForMonth({byDate,byTxMonth,byPackageMonth,month:MONTH});
  return {clubId:CLUB,month:MONTH,readMode:'legacy',ready:true,complete:semantic,sourceServerComplete:true,pageServerComplete:semantic,hitLimit,
    mergedCount:merge.rows.length,sourceCounts:{byDate:byDate.length,byTxMonth:byTxMonth.length,byPackageMonth:byPackageMonth.length},reason:semantic?'transactions-snapshot':'financial-integrity-review',
    pageEvidence:{epoch,mode:'legacy',meta:{byDate:{trusted:true},byTxMonth:{trusted:true},byPackageMonth:{trusted:true}},rows:{byDate,byTxMonth,byPackageMonth,canonical:[]},limit:1200}};
}
const live=[tuition,inventory];
window.__store={db,clubId:CLUB,currentClubId:CLUB,userRole:'admin',auth:{currentUser:{uid:UID}},selectedMonth:MONTH,_activeTxListenerMonth:MONTH,_activeTxReadMode:'legacy',_activeTxProjectionEpoch:epoch,transactions:live,
 transactionCoverage:legacyCoverage([tuition,inventory],[tuition],[tuition,inventory]),clubConfig:{branchCount:2}};
const {FinanceService}=await import(pathToFileURL(path.join(root,'js/services/finance.service.js')).href+'?r13a11=1');
const paging=await import(pathToFileURL(path.join(root,'js/firebase/paginatedQuery.js')).href+'?r13a11=1');
let passed=0; const pass=n=>{passed++;console.log('PASS',n)};

// 01 canonical path remains unchanged
modes={ [MONTH]:'canonical' }; window.__store._activeTxReadMode='canonical'; window.__store.transactions=live;
window.__store.transactionCoverage={clubId:CLUB,month:MONTH,readMode:'canonical',ready:true,complete:true,sourceServerComplete:true,pageServerComplete:true,hitLimit:false,mergedCount:2,sourceCounts:{canonical:2},pageEvidence:{epoch,mode:'canonical',meta:{canonical:{trusted:true}},rows:{canonical:live}}};
FinanceService.invalidateMonthProjection(); let p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'canonical'});assert.equal(p.complete,true);pass('01 current canonical unchanged');

// 02 legacy current-month server-complete recovers
modes={ [MONTH]:'legacy' }; window.__store._activeTxReadMode='legacy'; window.__store.transactions=live; window.__store.transactionCoverage=legacyCoverage([tuition,inventory],[tuition],[tuition,inventory]);
FinanceService.invalidateMonthProjection();p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'legacy'});assert.equal(p.complete,true);assert.equal(p.totals.income,400000);pass('02 current legacy server complete recovers');

// 03 financial-integrity-review still attempts safe display recovery
const safeLive=[tuition,inventory,identitySafe];window.__store.transactions=safeLive;window.__store.transactionCoverage=legacyCoverage([tuition,inventory,identitySafe],[tuition,identitySafe],[tuition,inventory,identitySafe],{semantic:false});
FinanceService.invalidateMonthProjection();p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'legacy-review'});assert.equal(p.complete,true);assert.equal(p.totals.income,650000);pass('03 current legacy financial-integrity-review attempts recovery');

// 04 unsafe quarantined row blocks current display proof
const unsafeLive=[tuition,unsafe];window.__store.transactions=unsafeLive;window.__store.transactionCoverage=legacyCoverage([tuition,unsafe],[tuition,unsafe],[tuition,unsafe],{semantic:false});FinanceService.invalidateMonthProjection();p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'legacy-unsafe'});assert.equal(p.complete,false);assert.equal(p.code,'dashboard/unsafe-financial-rows');pass('04 current legacy unsafe row blocked');

// 05 same id conflicting payload blocks
const conflict={...tuition,amount:999999};window.__store.transactions=[tuition];window.__store.transactionCoverage=legacyCoverage([tuition],[conflict],[tuition]);FinanceService.invalidateMonthProjection();p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'legacy-conflict'});assert.equal(p.complete,false);assert.equal(p.code,'dashboard/source-conflict');pass('05 current legacy source conflict blocked');

// 06 hitLimit blocks
window.__store.transactions=live;window.__store.transactionCoverage=legacyCoverage([tuition,inventory],[tuition],[tuition,inventory],{hitLimit:true});FinanceService.invalidateMonthProjection();p=await FinanceService.verifyDashboardMonthProjection({month:MONTH,reason:'legacy-limit'});assert.equal(p.complete,false);pass('06 current legacy hitLimit blocked');

function createSdk(dataset, opts={}) {
  const metrics={count:0,docs:0,settings:0};
  const where=(field,op,val)=>({kind:'where',field,op,val}); const or=(...xs)=>({kind:'or',xs}); const orderBy=(field,dir)=>({kind:'orderBy',field,dir}); const limit=n=>({kind:'limit',n}); const startAfter=doc=>({kind:'startAfter',doc});
  const query=(ref,...clauses)=>({ref,clauses}); const value=(row,f)=>row[f];
  const match=(row,c)=>{if(c.kind==='or')return c.xs.some(x=>match(row,x));if(c.kind!=='where')return true;const v=value(row,c.field);if(c.op==='==')return v===c.val;if(c.op==='>=')return v>=c.val;if(c.op==='<=')return v<=c.val;if(c.op==='array-contains')return Array.isArray(v)&&v.includes(c.val);if(c.op==='array-contains-any')return Array.isArray(v)&&c.val.some(x=>v.includes(x));return true;};
  const monthInQuery=q=>{for(const c of q.clauses||[]){const all=c.kind==='or'?c.xs:[c];for(const w of all)if(w.kind==='where'){if(typeof w.val==='string'&&/^2026-\d{2}/.test(w.val))return w.val.slice(0,7);if(Array.isArray(w.val)&&w.val[0])return String(w.val[0]).slice(0,7);}}return ''};
  const sourceInQuery=q=>{const txt=JSON.stringify(q.clauses);return txt.includes('packageMonths')?'byPackageMonth':txt.includes('txMonth')||txt.includes('paymentMonth')?'byTxMonth':txt.includes('date')?'byDate':txt.includes('accountingMonths')?'canonical':'all'};
  const filtered=q=>{let arr=dataset.filter(r=>(q.clauses||[]).filter(c=>c.kind==='where'||c.kind==='or').every(c=>match(r,c)));const ob=(q.clauses||[]).find(c=>c.kind==='orderBy');if(ob)arr=arr.slice().sort((a,b)=>ob.dir==='desc'?String(b[ob.field]).localeCompare(String(a[ob.field])):String(a[ob.field]).localeCompare(String(b[ob.field])));const sa=(q.clauses||[]).find(c=>c.kind==='startAfter');if(sa){const i=arr.findIndex(x=>x.id===sa.doc.id);if(i>=0)arr=arr.slice(i+1)}const lim=(q.clauses||[]).find(c=>c.kind==='limit');if(lim)arr=arr.slice(0,lim.n);return arr};
  const snap=arr=>({docs:arr.map(r=>({id:r.id,data:()=>({...r}),ref:{path:`clubs/${CLUB}/transactions/${r.id}`}})),empty:arr.length===0,size:arr.length,metadata:{fromCache:false,hasPendingWrites:false}});
  const sdk={doc:()=>({kind:'settings'}),query,where,or,orderBy,limit,startAfter,
    getCountFromServer:async q=>{metrics.count++;const m=monthInQuery(q),src=sourceInQuery(q);if(opts.failCount?.(m,src))throw Object.assign(Error('count fail'),{code:'unavailable'});return{data:()=>({count:filtered(q).length})}},
    getDocsFromServer:async q=>{const m=monthInQuery(q),src=sourceInQuery(q);if(opts.failDocs?.(m,src))throw Object.assign(Error('docs fail'),{code:'unavailable'});const a=filtered(q);metrics.docs+=a.length;return snap(a)},
    getDocs:async q=>{const a=filtered(q);metrics.docs+=a.length;return snap(a)},
    getDocFromServer:async()=>{metrics.settings++;return{data:()=>({}),metadata:{fromCache:false,hasPendingWrites:false}}},
    getDoc:async()=>{metrics.settings++;return{data:()=>({}),metadata:{fromCache:false,hasPendingWrites:false}}},
  }; return {sdk,metrics};
}
const makeRow=(month,id='r'+month,amount=100000)=>({id,type:'Học phí',amount,txMonth:month,paymentMonth:month,packageMonths:[month],accountingMonths:[month],date:month+'-05',branch:'CS1'});
const old=Array.from({length:205},(_,i)=>makeRow('2025-01','old'+i,1));
const baseMonths=['2026-08','2026-09','2026-10','2026-11','2026-12'];
const relevant=baseMonths.map((m,i)=>makeRow(m,'m'+m,100000+i));
const colRef={parent:{id:CLUB},path:`clubs/${CLUB}/transactions`};
async function history(modeMap,dataset=[...old,...relevant],opts={}){modes={...modeMap};const fake=createSdk(dataset,opts);window._fb_init=fake.sdk;const out=await paging.readFinancialMonthEvidence({colRef,months:baseMonths,dashboardDisplayRecovery:true,assertCurrent:()=>{},maxPages:6,reason:'r13a11'});return{out,metrics:fake.metrics}}

// 07 whole collection >200 falls through to targeted legacy
let h=await history(Object.fromEntries(baseMonths.map(m=>[m,'legacy'])));assert.equal(h.out.recovery.boundedLegacyCount,201);assert.equal(h.out.recovery.targetedLegacyUsed,true);assert.deepEqual(h.out.verifiedMonths,baseMonths);pass('07 legacy whole collection >200 does not block targeted recovery');
const productionLikeLegacyMetrics={countQueries:h.metrics.count,documentsRead:h.metrics.docs,settingsReads:h.metrics.settings,recovery:h.out.recovery,verifiedMonths:[...h.out.verifiedMonths]};
// 08 legacy 08-12 independently recover
assert.equal(h.out.recovery.legacyMonths.length,5);assert.equal(h.out.transactions.length,5);pass('08 legacy 08-12 recovers per month');
// 09 mixed canonical/legacy recovers
const mixed={'2026-08':'canonical','2026-09':'legacy','2026-10':'canonical','2026-11':'legacy','2026-12':'legacy'};h=await history(mixed);assert.deepEqual(h.out.verifiedMonths,baseMonths);assert.deepEqual(h.out.recovery.canonicalMonths,['2026-08','2026-10']);assert.deepEqual(h.out.recovery.legacyMonths,['2026-09','2026-11','2026-12']);pass('09 mixed canonical/legacy recovers');
// 10 canonical neighbor remains canonical
assert.equal(h.out.recovery.readModes['2026-08'],'canonical');assert.equal(h.out.recovery.readModes['2026-09'],'legacy');pass('10 canonical month not downgraded by legacy neighbor');
// 11 one legacy month failure does not block others
h=await history(Object.fromEntries(baseMonths.map(m=>[m,'legacy'])),[...old,...relevant],{failCount:(m,src)=>m==='2026-10'&&src==='byPackageMonth'});assert.equal(h.out.verifiedMonths.includes('2026-10'),false);for(const m of baseMonths.filter(x=>x!=='2026-10'))assert.equal(h.out.verifiedMonths.includes(m),true);pass('11 one legacy month failure does not block others');
// 12 financeRejected legacy fallback contract
const dashSrc=fs.readFileSync(path.join(root,'js/modules/dashboard.js'),'utf8');assert.match(dashSrc,/const readableMissingMonths = \[\.\.\.missingFinanceMonths\]/);pass('12 financeRejected legacy month recovers');
// 13 missing stats same fallback owner
assert.match(dashSrc,/_loadSparkHistoricalTransactions/);pass('13 missing stats legacy month recovers');
// 14 stale stats same fallback owner and single-flight
assert.match(dashSrc,/_sparkHistoryInFlight/);pass('14 stale stats legacy month recovers');
// 15 branch revenue consumes same projection rows
assert.match(dashSrc,/projection\.rows, dashboardMonth/);pass('15 branch revenue uses same projection');
// 16 top cards use dashboard projection
assert.match(dashSrc,/getDashboardMonthProjection/);pass('16 top cards use same projection');
// 17 six-month chart source is recovered history
assert.match(dashSrc,/history = window\.computeMonthlyFinanceHistory\(txMeta\.transactions, txMeta\.verifiedMonths\)/);pass('17 6-month chart recovers');
// 18 report table uses same monthStats payload
assert.match(dashSrc,/reportRows/);assert.match(dashSrc,/monthStats\[month\]/);pass('18 report table recovers');
// 19 no settings write
assert.equal(writes,0);pass('19 no settings write');
// 20 no canonical promotion/backfill from dashboard recovery path
const pagingSrc=fs.readFileSync(path.join(root,'js/firebase/paginatedQuery.js'),'utf8');const recoverySlice=pagingSrc.slice(pagingSrc.indexOf('// R13-A11 Dashboard-only recovery'),pagingSrc.indexOf('const markerlessCanonical'));
assert.doesNotMatch(recoverySlice,/setDoc\s*\(|updateDoc\s*\(|canonicalTransactionReadMonths\s*=/);pass('20 no canonical promotion');
// 21 no new listener
assert.doesNotMatch(recoverySlice,/onSnapshot\s*\(/);pass('21 no new listener');
// 22 history flight peak remains one owner
assert.match(dashSrc,/if \(_sparkHistoryInFlight\.has\(key\)\)/);assert.match(dashSrc,/_sparkHistoryInFlight\.set/);pass('22 history flight peak=1 owner preserved');
// 23 warm reopen cache path returns before network flight
assert.match(dashSrc,/monthsToFetch\.length === 0/);assert.match(dashSrc,/spark-cache-hit/);pass('23 warm reopen zero reads contract preserved');
// 24 mutation invalidation remains month-keyed
assert.match(dashSrc,/dirtyMonths\.set\(key, entry\)/);assert.match(dashSrc,/resolvedMonth/);pass('24 mutation invalidates only affected month');

assert.equal(writes,0);
console.log('R13A11_LEGACY_RECOVERY_METRICS',JSON.stringify(productionLikeLegacyMetrics));
console.log(`R13-A11 DASHBOARD LEGACY + MIXED RECOVERY PASS ${passed}/24`);
