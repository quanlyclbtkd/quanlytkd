#!/usr/bin/env node
import { usesQuarterReadOnlyContract } from './exam-quarter-r4/scope.mjs';
import fs from 'node:fs';
import { usesTypedQuarterContract, typedQuarterSnapshot, serverSnapshot } from './exam-financial-schema-r14/protected-contract.mjs';
let fail=0; const ok=(n,c,d='')=>{if(c)console.log('✅',n);else{fail++;console.error('❌',n,d)}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
globalThis.window=globalThis;
window.userRole='admin'; window.currentUserEmail='admin@example.com';
window.__verifiedAuthContextState={ready:true,uid:'u1',role:'admin',clubId:'club-A',generation:7,sessionEpoch:11,authGeneration:13};
window.getCanonicalTransactionReadMode=()=> 'legacy';
window.__store={clubId:'club-A',profiles:{},transactions:[],allTransactions:[],_activeTxReadMode:'legacy',_activeTxProjectionEpoch:{id:'ep'}};
window.__store.transactionCoverage={clubId:'club-A',month:'2026-09',readMode:'legacy',ready:false,complete:false,pageServerComplete:false,pageEvidence:{epoch:window.__store._activeTxProjectionEpoch}};
window.guardFinancialWriteIntent=()=>true;window.isFinancialWriteAllowed=()=>true;window.recordFinancialActionAudit=()=>{};window.invalidateLists=()=>{};window.refreshListsComputation=()=>{};window.invalidateDashboard=()=>{};window.invalidateList=()=>{};
let sourcePages={}; let getDocsCalls=0; let delayMs=0; let config={};
function where(field,op,value){return{t:'where',field,op,value}} function limit(n){return{t:'limit',n}} function startAfter(cursor){return{t:'cursor',cursor}}
function or(...filters){return{t:'or',filters}}
function query(ref,...constraints){return{ref,path:ref.path,constraints:[...ref.constraints||[],...constraints]}} function collection(...args){return{args,path:args.slice(1).join('/'),parent:{id:args[2]}}} function doc(...args){return{args}}
function sourceOf(query) {
    const filters = query.constraints
        .flatMap(filter => filter.t === 'or' ? filter.filters : [filter])
        .filter(filter => filter.t === 'where');
    if (filters.some(filter => filter.field === 'txMonth')) return 'byTxMonth';
    if (filters.some(filter => filter.field === 'packageMonths')) return 'byPackageMonth';
    if (filters.some(filter => filter.field === 'accountingMonths')) return 'canonical';
    return 'byDate';
}
function pageIndex(q){return q.constraints.some(x=>x.t==='cursor')?1:0}
function snap(spec={}){const docs=(spec.rows||[]).map((data,i)=>{const id=data.id||`d${i}`;return{id,ref:{path:`${spec.path}/${id}`},data:()=>({...data})}});return{docs,size:docs.length,empty:!docs.length,metadata:spec.metadata,forEach(cb){docs.forEach(cb)}}}
window._fb_init={query,where,or,limit,startAfter,collection,doc,documentId:()=> '__name__',orderBy:field=>({t:'order',field}),async getDocs(q){getDocsCalls++; if(delayMs)await sleep(delayMs);const src=sourceOf(q),idx=pageIndex(q),spec=(sourcePages[src]||[])[idx]||{rows:[],metadata:{fromCache:false,hasPendingWrites:false}};return snap(spec)},arrayUnion:(...x)=>({arrayUnion:x}),arrayRemove:(...x)=>({arrayRemove:x})};
window.__store.db={}; window.__store.colRef={};
window._fb_init.getDocFromServer=async()=>({metadata:{fromCache:false,hasPendingWrites:false},data:()=>config});
window._fb_init.getCountFromServer=async ref=>({data:()=>({
    count:Math.min(ref.constraints.find(item=>item.t==='limit').n,
        (sourcePages[sourceOf(ref)]||[]).reduce((sum,page)=>sum+(page.rows?.length||0),0)),
})});
await import(`../js/core/tuitionDebtCanonical.js?fw=${Date.now()}`);
const {FinanceService}=await import(`../js/services/finance.service.js?fw=${Date.now()}`);
window.FinanceService=FinanceService;
function resetCoverage(month='2026-09',complete=false){window.__store._activeTxProjectionEpoch={id:'ep'+Math.random()};window.__store._activeTxReadMode='legacy';window.__store.transactionCoverage={clubId:'club-A',month,readMode:'legacy',ready:complete,complete,pageServerComplete:complete,pageEvidence:{epoch:window.__store._activeTxProjectionEpoch}};window.__store.transactions=[];window.__store.allTransactions=[];window.allTransactions=[];}
const trusted={fromCache:false,hasPendingWrites:false};
// Coverage and SDK freshness are separate. Exercise both with the same owner.
const month='2026-09';
const cert={canonicalTransactionReadVersion:1,canonicalTransactionReadMonths:[month],
    financialMonthCoverage:{schema:'r14-financial-month-coverage-v1',clubId:'club-A',revision:'fixture',
        months:{[month]:{receipts:0,unresolved:0,idDigest:'a'.repeat(64),totalsDigest:'b'.repeat(64)}}}};
resetCoverage();
sourcePages={byDate:[{rows:[],metadata:trusted}]};
let e=await FinanceService.getCompleteMonthEvidence({month,reason:'all-server'});
ok('BOUNDED_ALL_ROWS_SERVER_CONFIRMED',e.serverComplete===true && e.rawDocsRead===0 && e.distinctDocs===0
    && e.sources.length===1 && e.sources[0].source==='bounded-legacy' && getDocsCalls===1);
for (const [label,metadata] of [
    ['CACHE_ONLY',{fromCache:true,hasPendingWrites:false}],
    ['PENDING_WRITE',{fromCache:false,hasPendingWrites:true}],
    ['MISSING_METADATA',undefined],
]) {
    sourcePages={byDate:[{rows:[],metadata}]};
    e=await FinanceService.getCompleteMonthEvidence({month});
    ok(label+'_EVIDENCE_BLOCKED',e.serverComplete===false && e.code==='finance/snapshot-unverified');
}
config=cert;
sourcePages={canonical:[{rows:Array.from({length:500},(_,i)=>({id:'cached-'+i})),metadata:{...trusted,fromCache:true}},
    {rows:[],metadata:trusted}]};
getDocsCalls=0;
e=await FinanceService.getCompleteMonthEvidence({month});
ok('CACHED_FIRST_PAGE_STOPS_BEFORE_LATER_SERVER_PAGE',e.serverComplete===false && getDocsCalls===1);
window.getCanonicalTransactionReadMode=()=> 'canonical';
resetCoverage(month,true);
window.__store._activeTxReadMode='canonical';
window.__store.transactionCoverage.readMode='canonical';
const actor=window.__verifiedAuthContextState;
window.__receiptSettingsAuthority={ready:true,clubId:'club-A',config:cert,
    principal:JSON.stringify([actor.uid,actor.clubId,actor.generation,actor.role,actor.coachBranch,actor.ready])};
const proof=window.__store.transactionCoverage.pageEvidence;
proof.rows={canonical:[]};
proof.meta={canonical:{trusted:true,financialMonthStamp:FinanceService.getVerifiedFinancialMonthStamp(month)}};
sourcePages={canonical:[{rows:[],metadata:trusted}]};
getDocsCalls=0;
e=await FinanceService.getCompleteMonthEvidence({month});
ok('LISTENER_PROJECTION_AND_PAYMENT_PROOF_DO_NOT_AUTHORIZE_STATS',FinanceService.getCurrentMonthProjection({month}).complete === false
    && e.serverComplete===true && getDocsCalls===1 && e.countQueryCount===1 && e.pointReadCount===2);
ok('INDEPENDENT_MONTH_PROOF_VERIFIES_MATCHING_LISTENER', (await FinanceService.verifyCurrentMonthProjection({month})).complete === true);
resetCoverage();
sourcePages={canonical:[{rows:[],metadata:trusted}]};
getDocsCalls=0;
e=await FinanceService.getCompleteMonthEvidence({month});
ok('CANONICAL_MODE_ACCOUNTINGMONTH_COMPLETE',e.serverComplete===true && e.sources.length===1
    && e.sources[0].source==='certified-accounting-months' && e.pointReadCount===2 && getDocsCalls===1);
window.getCanonicalTransactionReadMode=()=> 'legacy';
config={};
sourcePages={byDate:[{rows:[],metadata:trusted}]};
getDocsCalls=0;
delayMs=20;
const [s1,s2]=await Promise.all([FinanceService.getCompleteMonthEvidence({month}),FinanceService.getCompleteMonthEvidence({month})]);
ok('EVIDENCE_SINGLE_FLIGHT',s1.serverComplete && s2.serverComplete && getDocsCalls===1);
// Club/principal changes invalidate evidence. A generation-only bump for the same
// verified principal is diagnostic revalidation and must not cancel an in-flight write.
{
    const stale=FinanceService.getCompleteMonthEvidence({month});
    await sleep(2);
    window.__verifiedAuthContextState={...actor,clubId:'club-B'};
    e=await stale;
    ok('EVIDENCE_CLUB_STALE',e.serverComplete===false && e.code==='FINANCE_EVIDENCE_CONTEXT_STALE');
    window.__verifiedAuthContextState=actor;
}
{
    const samePrincipal=FinanceService.getCompleteMonthEvidence({month});
    await sleep(2);
    window.__verifiedAuthContextState={...actor,generation:8};
    e=await samePrincipal;
    ok('EVIDENCE_SAME_PRINCIPAL_REVALIDATION_REVALIDATES_MONTH_CERTIFICATE',e.serverComplete===false && e.code==='finance/coverage-changed',JSON.stringify({serverComplete:e.serverComplete,code:e.code}));
    window.__verifiedAuthContextState=actor;
}
{
    const stale=FinanceService.getCompleteMonthEvidence({month});
    await sleep(2);
    window.__verifiedAuthContextState={...actor,uid:'u2'};
    e=await stale;
    ok('EVIDENCE_PRINCIPAL_STALE',e.serverComplete===false && e.code==='FINANCE_EVIDENCE_CONTEXT_STALE');
    window.__verifiedAuthContextState=actor;
}
delayMs=0;
// Static no UI filter and ownership checks
const svc=fs.readFileSync('js/services/finance.service.js','utf8'),tb=fs.readFileSync('js/core/tuitionCommandBoundary.js','utf8'),fm=fs.readFileSync('js/modules/finance.js','utf8'),app=fs.readFileSync('app.js','utf8');
const evidencePrimitive=svc.slice(svc.indexOf('async function _readServerCompleteMonth'),svc.indexOf('export const FinanceService')); ok('EVIDENCE_IGNORES_UI_SEARCH',!/(searchText|filterSearch|transactionSearch|search\s*=)/.test(evidencePrimitive));
ok('EVIDENCE_IGNORES_UI_BRANCH_FILTER',!svc.match(/getCompleteMonthEvidence[\s\S]{0,9000}(filterBranch|branchFilter)/));
ok('LEGACY_GLOBAL_RECONCILE_NORMAL_CALLERS_ZERO',!tb.includes('reconcileStudentTuitionAfterDeletedTransaction')&&!fm.includes('reconcileStudentTuitionAfterDeletedTransaction'));
ok('MULTIITEM_USES_TUITION_EVIDENCE_OWNER',app.includes("resolveTuitionSettlementForWrite({profile:latestProfile"));
ok('MULTIITEM_USES_EXAM_EVIDENCE_OWNER',app.includes("resolveExamPaymentForWrite({profile,studentName:name")
  || app.includes('window.FinanceService.requireExamUnpaidForWrite({') && app.includes('stageExamReceipt(_batch, _bundleDocRef'));
ok('COMBO_USES_SHARED_TUITION_EVIDENCE',fm.includes('requireTuitionUnpaidForWrite') && fm.includes('finance.processCombo'));
ok('FORM_USES_SHARED_TUITION_EVIDENCE',fm.includes('requireTuitionUnpaidForWrite') && fm.includes('finance.transactionForm'));
const quickExam=fm.slice(fm.indexOf('window.quickCollectExam ='),fm.indexOf('/** Ghi hai khoản học phí'));
ok('QUICK_EXAM_USES_SHARED_EXAM_EVIDENCE',quickExam.includes('FinanceService.requireExamUnpaidForWrite') && quickExam.includes('FinanceService.addTransaction'));
// Tuition boundary dynamic
window.__store.profiles={'Nguyen A':{profileId:'p1',tuitionFee:100000,paidUntil:'2026-05',paidMonths:['2026-05']}};window.studentProfileStore={getAllProfilesCompat:()=>window.__store.profiles,mergeProfile:(n,d)=>{window.__store.profiles[n]={...window.__store.profiles[n],...d}}};
window.TransactionDeleteIntegrity={analyzeTransactionDeleteImpact(tx){return{valid:true,failClosed:false,hasTuition:true,hasInventory:false,requiresInventoryRollback:false,isMixedBundle:false,isPureTuition:true,requiresProfileReconcile:true,studentName:tx.description,requiresExamRefresh:false,safeToHardDelete:true,tuitionMonths:tx.packageMonths||[]}}};
let atomic=0,deleted=0,profileUpdates=0,completeReads=0,legacyReconcile=0; let evidenceRows=[], evidenceFail=false, currentComplete=false;
const fwOpCtx=()=>({clubId:window.__store.clubId,uid:'u1',generation:window.__verifiedAuthContextState?.generation??7,sessionEpoch:window.__verifiedAuthContextState?.sessionEpoch??11,authGeneration:window.__verifiedAuthContextState?.authGeneration??13});const fwOpCurrent=c=>!!c&&c.clubId===window.__store.clubId&&(c.generation??7)===(window.__verifiedAuthContextState?.generation??7);
window.FinanceService={
 captureFinancialWriteContext:fwOpCtx,isFinancialWriteContextCurrent:fwOpCurrent,financialWriteContextToken:c=>[c.clubId,c.uid,c.role||''].join('|'),captureWriteEvidenceContext:(month,c)=>({...c,month,readMode:'legacy'}),isWriteEvidenceContextCurrent:c=>fwOpCurrent(c)&&c.readMode==='legacy',
 getRuntimeTransactionRowsForEvidence(){return window.__store.transactions||[]},getCurrentMonthEvidenceForWrite({month}){return{verifiedMonths:[month],strictCurrentCoverageComplete:currentComplete,serverComplete:currentComplete,contextStillCurrent:true,rows:window.__store.transactions||[],context:{clubId:'club-A',month,readMode:'legacy'}}},
 async getCompleteMonthEvidence({month,months=[month]}){completeReads++;return evidenceFail?{serverComplete:false,contextStillCurrent:true,rows:[],code:'SERVER_EVIDENCE_UNVERIFIED'}:{serverComplete:true,verifiedMonths:months,contextStillCurrent:true,rows:evidenceRows,context:{clubId:'club-A',month,readMode:'legacy'}}},
 async getTuitionProfileForWrite({studentName}={}){completeReads++;return{profile:{...(window.__store.profiles[studentName]||{}),id:studentName},assertCurrent(){if(!fwOpCurrent(fwOpCtx()))throw Object.assign(new Error('stale'),{code:'finance/write-context-stale'})}}},
 async getTuitionProfileForDelete({studentName}={}){completeReads++;return{profile:{...(window.__store.profiles[studentName]||{}),id:studentName},assertCurrent(){if(!fwOpCurrent(fwOpCtx()))throw Object.assign(new Error('stale'),{code:'finance/write-context-stale'})}}},
 async getTuitionReceiptEvidenceForWrite(){completeReads++;return{serverComplete:!evidenceFail,readCount:2,rows:evidenceRows.map(x=>({...x})),assertCurrent(){if(!fwOpCurrent(fwOpCtx()))throw Object.assign(new Error('stale'),{code:'finance/write-context-stale'})}}},
 async commitAtomicWritePlan(plan){atomic++;return{txIds:['newtx'+atomic]}},_arrayUnion:(...x)=>({x}),async addFeeAuditSilent(){return{ok:true}},async deleteTransaction(){deleted++},async updateProfileAfterTxDelete(){profileUpdates++},
 async deleteTuitionReceiptAtomic(args){deleted++;profileUpdates++;const profile=window.__store.profiles[args.studentName];if(profile){profile.paidUntil=args.nextPaidUntil;profile.paidMonths=[...(args.nextPaidMonths||[])]}return{ok:true,transactionDeleted:true,primaryCommitted:true,txId:args.txId,paidUntil:args.nextPaidUntil,paidMonths:[...(args.nextPaidMonths||[])],removedMonths:[...(args.monthsToRemove||[])],mutationRevision:'fixture-delete'};}
};
window.reconcileStudentTuitionAfterDeletedTransaction=async()=>{legacyReconcile++};
const tmod=await import(`../js/core/tuitionCommandBoundary.js?fwgate=${Date.now()}`);tmod.initTuitionCommandBoundary();const B=window.TuitionCommandBoundary;
// profile-paid zero read
completeReads=0;let d=await B.resolveTuitionSettlementForWrite({profile:{profileId:'p1',paidMonths:['2026-09']},studentName:'Nguyen A',targetMonths:['2026-09']});ok('PROFILE_PROVEN_PAID_CAUSES_ZERO_READ',d.status==='PAID'&&completeReads===0);
// Multi-month profile-proven fast path must remain zero-read for supported collection sizes.
for (const count of [1,3,6,9,12]) { const months=Array.from({length:count},(_,i)=>`2026-${String(i+1).padStart(2,'0')}`); completeReads=0; d=await B.resolveTuitionSettlementForWrite({profile:{profileId:'p1',paidMonths:months},studentName:'Nguyen A',targetMonths:months}); ok(`MULTIMONTH_${count}_PROFILE_PROVEN_ZERO_READ`,d.status==='PAID'&&completeReads===0); }
// server existing tx blocks duplicate
window.__store.profiles['Nguyen A']={profileId:'p1',tuitionFee:100000,paidUntil:'2026-05',paidMonths:['2026-05']};window.__store.transactions=[];currentComplete=false;evidenceFail=false;evidenceRows=[{id:'server-pay',type:'Học phí',description:'Nguyen A',profileId:'p1',packageMonths:['2026-09'],txMonth:'2026-09',amount:100000}];atomic=0;d=await B.collectTuition({studentName:'Nguyen A',months:['2026-09'],branch:'CS1',amount:100000});ok('QUICKPAY_EXISTING_SERVER_TX_BLOCKS_DUPLICATE',d.alreadySettled===true&&atomic===0);
// failure zero write
window.__store.transactions=[];evidenceRows=[];evidenceFail=true;atomic=0;d=await B.collectTuition({studentName:'Nguyen A',months:['2026-10'],branch:'CS1',amount:100000});ok('SERVER_EVIDENCE_FAILURE_CAUSES_ZERO_WRITE',d.blocked===true&&atomic===0);
// Delete now verifies the exact receipt + all bounded profile receipt lanes before the
// destructive atomic reversal. An alternative receipt for the same month preserves payment.
window.__store.profiles['Nguyen A']={profileId:'p1',tuitionFee:100000,paidUntil:'2026-09',paidMonths:['2026-05','2026-09']};
evidenceFail=false;evidenceRows=[
 {id:'del1',amount:100000,type:'Học phí',description:'Nguyen A',profileId:'p1',packageMonths:['2026-09'],txMonth:'2026-09'},
 {id:'alt',amount:100000,type:'Học phí',description:'Nguyen A',profileId:'p1',packageMonths:['2026-09'],txMonth:'2026-09'}
];profileUpdates=0;legacyReconcile=0;deleted=0;d=await B.deleteTuitionTransaction({txId:'del1',transaction:{id:'del1',profileId:'p1',amount:100000,type:'Học phí',description:'Nguyen A',packageMonths:['2026-09'],txMonth:'2026-09'}});ok('ALTERNATIVE_PAYMENT_PRESERVES_PAIDMONTH_AND_PAIDUNTIL',d.ok===true&&profileUpdates===1&&deleted===1&&d.returnedDebtMonths.length===0&&window.__store.profiles['Nguyen A'].paidMonths.includes('2026-09')&&legacyReconcile===0);
// When the deleted receipt is the only evidence, one atomic writer removes the month.
window.__store.profiles['Nguyen A']={profileId:'p1',tuitionFee:100000,paidUntil:'2026-09',paidMonths:['2026-05','2026-09']};
evidenceRows=[{id:'del2',amount:100000,type:'Học phí',description:'Nguyen A',profileId:'p1',packageMonths:['2026-09'],txMonth:'2026-09'}];profileUpdates=0;deleted=0;d=await B.deleteTuitionTransaction({txId:'del2',transaction:{id:'del2',profileId:'p1',amount:100000,type:'Học phí',description:'Nguyen A',packageMonths:['2026-09'],txMonth:'2026-09'}});ok('TRUE_UNCOVERED_MONTH_REMOVED_WITH_SINGLE_WRITER',d.ok===true&&profileUpdates===1&&deleted===1&&d.returnedDebtMonths.includes('2026-09')&&legacyReconcile===0);
// Evidence failure is fail-closed before delete/profile mutation.
evidenceFail=true;evidenceRows=[{id:'del3',amount:100000,type:'Học phí',description:'Nguyen A',profileId:'p1',packageMonths:['2026-09'],txMonth:'2026-09'}];profileUpdates=0;deleted=0;let deleteEvidenceBlocked=false;try{await B.deleteTuitionTransaction({txId:'del3',transaction:{id:'del3',profileId:'p1',amount:100000,type:'Học phí',description:'Nguyen A',packageMonths:['2026-09'],txMonth:'2026-09'}})}catch(error){deleteEvidenceBlocked=error?.code==='tuition/delete-receipts-unverified'}ok('EVIDENCE_FAILURE_BLOCKS_BEFORE_DELETE_OR_PROFILE_LOWERING',deleteEvidenceBlocked&&deleted===0&&profileUpdates===0);
// exam resolver server existing, failure
window.FinanceService=FinanceService;window.__store.profiles={'Nguyen A':{profileId:'p1'}};window.getCanonicalStudentName=(x)=>x;window.buildCanonicalExamPaymentLedger=({month,transactions})=>{const found=(transactions||[]).find(t=>(t.type==='Lệ phí thi'||t.examAmount>0)&&t.txMonth===month);return{byName:found?{'Nguyen A':found}:{}}};
resetCoverage();sourcePages={byTxMonth:[{rows:[{id:'exam1',type:'Lệ phí thi',studentName:'Nguyen A',profileId:'p1',txMonth:'2026-09',amount:250000}],metadata:trusted}],byDate:[{rows:[],metadata:trusted}],byPackageMonth:[{rows:[],metadata:trusted}]};d=await FinanceService.resolveExamPaymentForWrite({profile:{profileId:'p1'},studentName:'Nguyen A',month:'2026-09'});if (usesTypedQuarterContract()) {
    ok('QUICKCOLLECT_MONTHLY_READ_IS_NOT_QUARTER_AUTHORITY',d.status==='UNKNOWN');
    window.__store.selectedMonth='2026-09';
    window.__store.currentUser={uid:'u1'};
    window.__store.profiles={'nguyen-a':{displayName:'Nguyen A',status:'active',branch:'CS1'}};
    window._fb_init.getDocFromServer=async ref => ref.args.includes('examObligations')
        ? typedQuarterSnapshot('2026-Q3') : serverSnapshot({});
    const isExamSource=q=>q.constraints.some(c=>c.field==='examPeriod');
    window._fb_init.getCountFromServer=async q=>({data:()=>({count:isExamSource(q)?1:0})});
    window._fb_init.getDocsFromServer=async query=>snap({metadata:trusted,path:query.path,rows:isExamSource(query) ? [
        {id:'exam1',type:'Lệ phí thi',profileId:'nguyen-a',studentName:'Nguyen A',txMonth:'2026-09',
            date:'2026-09-10',examPeriod:'2026-Q3',examWriteRevision:'fixture-r14',financialSchemaR14:'typed-payment-parts-v2',
            amount:250000,examAmount:250000,ordinaryAmountR14:0},
    ]:[]});
    const verified=await FinanceService.loadExamQuarterEvidence();
    d=await FinanceService.resolveExamPaymentForWrite({studentName:'nguyen-a',amount:250000});
    ok('QUICKCOLLECT_VERIFIED_QUARTER_POSITIVE_ZERO_WRITE_DECISION',
        verified?.verifiedComplete===true && verified.ledger.count===1 && d.status==='PAID' && d.period==='2026-Q3' && d.source==='quarter-positive-receipt',JSON.stringify({verifiedComplete:verified?.verifiedComplete,ledgerCount:verified?.ledger?.count,decision:d}));
    delete window.__store.currentUser;
    delete window._fb_init.getDocsFromServer;
    delete window._fb_init.getCountFromServer;
    delete window._fb_init.getDocFromServer;
} else if (usesQuarterReadOnlyContract()) {
    ok('QUICKCOLLECT_MONTHLY_READ_IS_NOT_QUARTER_AUTHORITY',d.status==='UNKNOWN');
    window.__store.selectedMonth='2026-09';
    window.__store.currentUser={uid:'u1'};
    window.__store.profiles={ 'nguyen-a':{profileId:'p1',displayName:'Nguyen A'} };
    window._fb_init.getDoc=async()=>({metadata:trusted,exists:()=>true,data:()=>({
        examQuarterSealV1:{phase:'sealed-read-only',revision:'verified-1',periods:{'2026-Q3':{documents:1,unresolved:0}}},
    })});
    window._fb_init.getDocsFromServer=async()=>snap({metadata:trusted,rows:[
        {id:'exam1',type:'Lệ phí thi',profileId:'p1',studentName:'Nguyen A',txMonth:'2026-09',
            date:'2026-09-10',examPeriod:'2026-Q3',examTitle:'Thi Quý 3/2026',amount:250000},
    ]});
    await FinanceService.loadExamQuarterEvidence();
    d=await FinanceService.resolveExamPaymentForWrite({studentName:'nguyen-a'});
    ok('QUICKCOLLECT_VERIFIED_QUARTER_POSITIVE_ZERO_WRITE_DECISION',d.status==='PAID'&&d.period==='2026-Q3');
    delete window.__store.currentUser;
    delete window._fb_init.getDocsFromServer;
    delete window._fb_init.getDoc;
} else {
    ok('QUICKCOLLECT_EXISTING_SERVER_PAYMENT_ZERO_WRITE_DECISION',d.status==='PAID');
}
resetCoverage();sourcePages={byTxMonth:[{rows:[],metadata:{fromCache:true,hasPendingWrites:false}}],byDate:[{rows:[],metadata:trusted}],byPackageMonth:[{rows:[],metadata:trusted}]};d=await FinanceService.resolveExamPaymentForWrite({profile:{profileId:'p1'},studentName:'Nguyen A',month:'2026-09'});ok('EXAM_EVIDENCE_FAILURE_ZERO_WRITE_DECISION',d.status==='UNKNOWN');
// Exam decision must also fail closed when the captured auth/session context becomes stale mid-read.
resetCoverage();sourcePages={byTxMonth:[{rows:[],metadata:trusted}],byDate:[{rows:[],metadata:trusted}],byPackageMonth:[{rows:[],metadata:trusted}]};delayMs=20;const examStaleP=FinanceService.resolveExamPaymentForWrite({profile:{profileId:'p1'},studentName:'Nguyen A',month:'2026-09'});await sleep(2);window.__verifiedAuthContextState={...window.__verifiedAuthContextState,generation:8};d=await examStaleP;ok('EXAM_CONTEXT_STALE_ZERO_WRITE',d.status==='UNKNOWN');window.__verifiedAuthContextState={...window.__verifiedAuthContextState,generation:7};delayMs=0;
// no new listener/write owner static: service adds getDocs only, no onSnapshot; writes unchanged owners
ok('NO_NEW_LISTENER_OWNER',!svc.includes('onSnapshot('));
const multiItemSnippet=app.slice(app.indexOf('window.processMultiItem = async'),app.indexOf('// ─── Setup currency inputs')); ok('NO_PARALLEL_FINANCE_READER_OWNER',!fm.includes('getDocs(')&&!multiItemSnippet.includes('getDocs(')&&!tb.includes('getDocs('));
console.log(`\nFINANCE-WRITE-EVIDENCE-R1.1: ${fail?'FAIL '+fail:'PASS'}`);if(fail)process.exit(1);
