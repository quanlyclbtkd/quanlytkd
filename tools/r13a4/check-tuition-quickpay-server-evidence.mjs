#!/usr/bin/env node
// Real service, command boundary, canonical debt and atomic writer. Only Firestore SDK is simulated.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,verifyR13ACurrentCandidateTest} from '../r13a-current-test/r13a2c-candidate-authority.mjs';
const {identity} = verifyR13ACurrentCandidateTest(process.cwd(),import.meta.url);
assert([R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256].includes(identity.runtimeSHA256));
const {FinanceService:F}=await import('../../js/services/finance.service.js');
const {TuitionCommandBoundary:B}=await import('../../js/core/tuitionCommandBoundary.js');
globalThis.window=globalThis;
await import('../../js/core/tuitionDebtCanonical.js');
const month='2027-01', name='Fixture', stable='p-fixture';
const ctx={ready:true,uid:'fixture-admin',clubId:'demo-club',role:'admin',sessionEpoch:1,authGeneration:1,generation:1};
window.__verifiedAuthContextState=ctx;window.userRole='admin';window.currentClubId='demo-club';window.currentUserEmail='fixture@example.invalid';
window.__store={clubId:'demo-club',db:{},profiles:{},transactions:[],allTransactions:[],currentUser:{uid:ctx.uid},auth:{currentUser:{uid:ctx.uid}}};
window.FinanceService=F;window.guardFinancialWriteIntent=()=>true;window.isFinancialWriteAllowed=()=>true;window.recordFinancialActionAudit=()=>{};window.invalidateLists=()=>{};window.invalidateList=()=>{};window.refreshListsComputation=()=>{};window.invalidateDashboard=()=>{};
window.studentProfileStore={getAllProfilesCompat:()=>window.__store.profiles,mergeProfile:(n,d)=>Object.assign(window.__store.profiles[n],d)};
window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true});window.mergeTransactionIntoRuntimeStore=()=>{};window.canonicalizeTransactionForWrite=x=>x;
const base={profileId:stable,branch:'CS1',tuitionFee:100000,paidMonths:[],paidUntil:'2026-12',status:'active'};
const trusted={fromCache:false,hasPendingWrites:false};let calls=[],batches=[],receiptRows=[],serverProfile={},provider,active=0,peak=0,nextId=0,pass=0,fail=0;
const docRow=(id,data)=>({id,data:()=>({...data})});
const snap=(rows=[],metadata=trusted)=>({metadata,docs:rows,empty:!rows.length});
const receipt=(over={})=>({type:'Học phí',description:name,amount:100000,txMonth:month,packageMonths:[month],...over});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}};
const tick=()=>new Promise(setImmediate);
const nativeTimer=globalThis.setTimeout;const delay=ms=>new Promise(r=>nativeTimer(r,ms));
const ref=(...p)=>({path:p.join('/'),id:p.at(-1)});
const sdk={collection:(_db,...p)=>ref(...p),doc:(first,...p)=>p.length?ref(...p):ref(first.path,`tx${++nextId}`),query:(col,...constraints)=>({col,constraints}),where:(field,op,value)=>({field,op,value}),or:(...filters)=>({filters}),limit:n=>({limit:n}),documentId:()=> '__name__',arrayUnion:(...v)=>({union:v}),addDoc:async()=>({id:'fee-audit'}),
 async getDocFromServer(r){const kind='profile';calls.push({kind,r});active++;peak=Math.max(active,peak);try{const result=await provider(kind,r);return {id:r.id,metadata:result.metadata,exists:()=>result.docs.length===1,data:()=>result.docs[0]?.data()};}finally{active--}},
 async getDocsFromServer(q){const kind=q.col.path.endsWith('/profiles')?'profile':'receipts';calls.push({kind,q});active++;peak=Math.max(active,peak);try{return await provider(kind,q)}finally{active--}},
 writeBatch(){const ops=[];return{set:(r,d)=>ops.push({op:'set',path:r.path,data:d}),update:(r,d)=>ops.push({op:'update',path:r.path,data:d}),commit:async()=>{batches.push(ops)}}}
};window._fb_init=sdk;
const defaultProvider=async(kind,q)=>kind==='profile'?snap([docRow(name,serverProfile)]):snap(receiptRows.filter(row=>(q.constraints[0].filters || [q.constraints[0]]).some(f=>row.data()[f.field]===f.value)).slice(0,q.constraints.at(-1).limit));
function reset(over={}){ctx.ready=true;ctx.clubId='demo-club';window.__store.clubId='demo-club';ctx.sessionEpoch++;ctx.authGeneration++;window.__store.profiles={[name]:{...base,paidMonths:[]}};window.allProfiles=window.__store.profiles;serverProfile={...base,...over};receiptRows=[];calls=[];batches=[];peak=0;provider=defaultProvider;}
const opts=(extra={})=>({studentName:name,targetMonths:[month],expectedContext:F.captureFinancialWriteContext(),...extra});
const resolve=extra=>B.resolveTuitionSettlementForWrite(opts(extra));
const collect=(extra={})=>B.collectTuition({studentName:name,months:[month],branch:'CS1',amount:100000,tuitionFeeSnapshot:100000,intentProfileId:stable,expectedContext:F.captureFinancialWriteContext(),...extra});
async function test(label,fn){try{await fn();pass++;console.log('PASS',label)}catch(e){fail++;console.error('FAIL',label,e.stack)}}
const kinds=()=>calls.map(c=>c.kind);
// Optional real-clock hard-deadline probe. R13-A13R2 moved the direct Tuition
// UX from a 20s hard failure to 8s soft-slow + 30s hard fail-closed.
if (process.argv.includes('--real-deadline')) {
 const stage=process.argv.at(-1);assert(['profile','receipts'].includes(stage));reset();const gate=deferred();let released=false;
 provider=async(k,q)=>k===stage&&!released?gate.promise:defaultProvider(k,q);
 const started=performance.now();nativeTimer(()=>{released=true;gate.resolve(stage==='profile'?snap([docRow(name,serverProfile)]):snap())},31000);
 const first=await collect();assert.equal(first.reason,'finance/read-timeout');assert.equal(first.primaryWritePerformed,false);assert.equal(batches.length,0);assert.equal(active,1);
 const count=calls.length,atTimeout=performance.now()-started;const retry=collect();await delay(100);assert.equal(calls.length,count);assert.equal(batches.length,0);assert.equal(active,1);
 const result=await retry;assert.equal(result.ok,true);assert.equal(batches.length,1);assert.equal(peak,1);assert.equal(active,0);
 console.log(JSON.stringify({stage,atTimeoutMs:atTimeout,rawDelayMs:31000,retryDuplicateCallsWhilePending:0,firstWrites:0,retryWrites:1,peakRawRequests:peak,status:'PASS'}));process.exit(0);
}
await test('01 PROFILE_LOCAL_PAID_ZERO_SERVER_READ',async()=>{reset();window.__store.profiles[name].paidMonths=[month];window.__store.profiles[name].paidUntil=month;const d=await collect();assert.equal(d.alreadySettled,true);assert.equal(calls.length,0);assert.equal(batches.length,0)});
await test('02 SERVER_PROFILE_PAID_ONE_SERVER_READ',async()=>{reset({paidMonths:[month],paidUntil:month});const d=await collect();assert.equal(d.alreadySettled,true);assert.deepEqual(kinds(),['profile']);assert.equal(batches.length,0)});
await test('03 UNPAID_NORMAL_TWO_SERVER_READS',async()=>{reset();const d=await resolve();assert.equal(d.status,'VERIFIED_UNPAID');assert.deepEqual(kinds(),['profile','receipts']);assert.equal(peak,1);const q=calls[1].q;assert.deepEqual(q.constraints,[{filters:[{field:'profileId',op:'==',value:stable},{field:'description',op:'==',value:name}]},{limit:401}])});
await test('04 LEGACY_DESCRIPTION_RECEIPT_DETECTED',async()=>{reset();receiptRows=[docRow('legacy',receipt())];assert.equal((await resolve()).status,'PAID')});
await test('05 PROFILE_ID_RECEIPT_DETECTED',async()=>{reset();receiptRows=[docRow('current',receipt({profileId:stable,description:''}))];assert.equal((await resolve()).status,'PAID')});
await test('06 COMBINED_QUERY_DEDUPES_SAME_RECEIPT',async()=>{reset();const row=docRow('same',receipt({profileId:stable}));provider=async()=>snap([row,row]);const r=await F.getTuitionReceiptEvidenceForWrite(opts({profileId:stable}));assert.equal(r.rows.length,1);assert.equal(r.readCount,1)});
const oldRow=(i,fields)=>docRow('old'+i,{type:'Khác',txMonth:'2025-01',...fields});
const laneRows=(p,d,both=0)=>[
 ...Array.from({length:p-both},(_,i)=>oldRow('p'+i,{profileId:stable})),
 ...Array.from({length:d-both},(_,i)=>oldRow('d'+i,{description:name})),
 ...Array.from({length:both},(_,i)=>oldRow('both'+i,{profileId:stable,description:name})),
];
for(const [label,p,d,both,complete] of [
 ['07 400_UNION_AND_BOTH_LANES_COMPLETE',200,200,0,true],
 ['08 401_UNION_FAIL_CLOSED',201,200,0,false],
 ['09A 201_PROFILE_ID_ONLY_FAIL_CLOSED',201,0,0,false],
 ['09B 201_DESCRIPTION_ONLY_FAIL_CLOSED',0,201,0,false],
 ['09C COUNT_INTERSECTION_IN_BOTH_LANES',201,2,2,false],
 ['09D IGNORE_NONMATCHING_DOCUMENTS',200,200,0,true],
]) await test(label,async()=>{
 reset();receiptRows=laneRows(p,d,both);
 if (label.startsWith('09D')) receiptRows.unshift(oldRow('neither',{profileId:'other',description:'other'}));
 const decision=await resolve();assert.equal(decision.status,complete?'VERIFIED_UNPAID':'UNKNOWN');
 if (!complete) {
  assert.equal(decision.code,'tuition/profile-receipt-limit');
  const result=await collect();assert.equal(result.primaryWritePerformed,false);
 }
 assert.equal(batches.length,0);
});
for(const [label,meta] of [['09 CACHE_SNAPSHOT_REJECTED',{fromCache:true,hasPendingWrites:false}],['10 PENDING_WRITES_SNAPSHOT_REJECTED',{fromCache:false,hasPendingWrites:true}]])await test(label,async()=>{for(const stage of ['profile','receipts']){reset();provider=async(k,q)=>k===stage?snap([],meta):defaultProvider(k,q);const d=await collect();assert.equal(d.ok,false);assert.equal(d.primaryWritePerformed,false);assert.equal(batches.length,0)}});
// Accelerate only the production deadline timer for deterministic tests; keep the
// SDK raw promise pending until explicitly settled. Soft-slow never rejects; the
// accelerated 30s owner deadline is the only failure boundary in these cases.
for(const [stage,first,second] of [['profile','11 PROFILE_TIMEOUT_ZERO_WRITE','13 PROFILE_TIMEOUT_RETRY_NO_DUPLICATE_RAW_REQUEST'],['receipts','12 RECEIPT_TIMEOUT_ZERO_WRITE','14 RECEIPT_TIMEOUT_RETRY_NO_DUPLICATE_RAW_REQUEST']]){
 reset();const pending=deferred();provider=async(k,q)=>k===stage?pending.promise:defaultProvider(k,q);
 globalThis.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms>=7000&&ms<=9000?5:ms>=29000?25:ms,...args);
 try{await test(first,async()=>{const d=await collect();assert.equal(d.reason,'finance/read-timeout');assert.equal(d.primaryWritePerformed,false);assert.equal(batches.length,0);assert.equal(active,1)});
 await test(second,async()=>{const count=calls.length;const d=await collect();assert.equal(d.reason,'finance/previous-read-pending');assert.equal(calls.length,count);assert.equal(active,1);assert.equal(batches.length,0);const last=F.getDirectTuitionReadDiagnostics().at(-1);assert.equal(last.reusedPendingFlight,true);assert.equal(last.newSdkRequest,0);assert.equal(last.step,stage)});
 pending.resolve(stage==='profile'?snap([docRow(name,serverProfile)]):snap());await tick();
 await test('15/16 '+stage+' RAW_REQUEST_SETTLEMENT_CLEARS_OWNER_AND_NEW_OPERATION_FRESH',async()=>{assert.equal(active,0);const old=calls.length;provider=defaultProvider;assert.equal((await resolve()).status,'VERIFIED_UNPAID');assert.deepEqual(kinds().slice(old),['profile','receipts']);assert.equal(peak,1)});
 }finally{globalThis.setTimeout=nativeTimer;pending.resolve(snap());await tick()}
}
await test('17 DOUBLE_CLICK_SINGLE_FLIGHT',async()=>{reset();const gate=deferred();provider=async(k,q)=>{if(k==='profile')await gate.promise;return defaultProvider(k,q)};const a=collect(),b=collect();await tick();gate.resolve();const [x,y]=await Promise.all([a,b]);assert.equal(x.ok,true);assert.equal(x.txId,y.txId);assert.equal(batches.length,1);assert.deepEqual(kinds(),['profile','receipts'])});
await test('18 LEGACY_PAID_ZERO_NEW_WRITE',async()=>{reset();receiptRows=[docRow('legacy',receipt())];const d=await collect();assert.equal(d.alreadySettled,true);assert.equal(batches.length,0)});
await test('19 VERIFIED_UNPAID_ONE_ATOMIC_COMMIT',async()=>{reset();const d=await collect();assert.equal(d.ok,true);assert.equal(batches.length,1);assert.equal(batches[0].length,3);assert.equal(d.tuitionLatency.profileTransport,'get-doc');assert.equal(calls[0].r.path,'clubs/demo-club/profiles/'+name)});
await test('20 CLAIM_PLAN_PRESERVED',async()=>{reset();await collect();const claim=batches[0].find(x=>x.path.endsWith('/tuitionClaims/'+name+'__'+month));assert.equal(claim.data.schema,'tuition-claim-v1');assert.equal(claim.data.profileId,stable);assert.equal(claim.data.receiptId,batches[0][0].path.split('/').at(-1))});
await test('21 PAIDMONTHS_PRESERVED',async()=>{reset();const months=['2027-01','2027-02','2027-03'];await collect({months,amount:300000});assert.deepEqual(batches[0].find(x=>x.op==='update').data.paidMonths.union,months);assert.equal(batches[0].filter(x=>x.path.includes('/tuitionClaims/')).length,3)});
await test('22 PAIDUNTIL_MONOTONIC',async()=>{reset({paidMonths:['2026-12'],paidUntil:'2026-12'});const d=await collect();assert(d.paidUntil>='2026-12');assert.equal(batches[0].find(x=>x.op==='update').data.paidUntil,d.paidUntil)});
await test('23 BRANCH_INTENT_PRESERVED',async()=>{reset({branch:'CS2'});const d=await collect();assert.equal(d.reason,'tuition/intent-branch-stale');assert.equal(batches.length,0)});
await test('24 FEE_INTENT_PRESERVED',async()=>{reset({tuitionFee:200000});const d=await collect();assert.equal(d.reason,'tuition/intent-fee-stale');assert.equal(batches.length,0)});
await test('25 CONTEXT_STALE_FAIL_CLOSED',async()=>{reset();const pending=deferred();provider=async()=>pending.promise;const p=collect();await tick();ctx.ready=false;pending.resolve(snap([docRow(name,serverProfile)]));const d=await p;assert.equal(d.ok,false);assert.equal(batches.length,0);ctx.ready=true});
await test('26 REVERSAL_PROFILE_KEEPS_EXISTING_TRANSPORT',async()=>{
 reset();
 const a=await F.getTuitionProfileForWrite(opts());const b=await F.getTuitionProfileForDelete(opts());
 assert.equal(a.transport,'get-doc');assert.equal(b.transport,'run-query');
 assert.deepEqual(kinds(),['profile','profile']);assert.ok(calls[0].r);assert.ok(calls[1].q);
 const previous=await F.getTuitionReceiptEvidenceForWrite(opts({profileId:stable,forReversal:true}));
 assert.equal(previous.readCount,2);
 assert.deepEqual(calls.slice(2).map(c=>c.q.constraints[0].field),['profileId','description']);
});
await test('27 REJECTED_RAW_OWNER_CLEARS',async()=>{reset();provider=async()=>{throw Object.assign(new Error('denied'),{code:'permission-denied'})};assert.equal((await resolve()).status,'UNKNOWN');assert.equal(calls.length,1);provider=defaultProvider;assert.equal((await resolve()).status,'VERIFIED_UNPAID');assert.equal(calls.length,3)});
await test('28 MISSING_OR_KEEP_BOUNDED_LEGACY_LANES',async()=>{
 reset();const or=sdk.or;delete sdk.or;
 try{
  receiptRows=[docRow('legacy',receipt())];
  const decision=await resolve();
  assert.equal(decision.status,'PAID');assert.equal(decision.evidenceReadCount,3);
  assert.deepEqual(kinds(),['profile','receipts','receipts']);
  assert.deepEqual(calls.slice(1).map(c=>c.q.constraints[0].field),['profileId','description']);
  assert.equal(batches.length,0);
 } finally{sdk.or=or;}
});
await test('29 SDK_QUERY_REJECTION_NO_TRANSPORT_RETRY',async()=>{reset();provider=async()=>{throw Object.assign(new Error('denied'),{code:'permission-denied'})};assert.equal((await collect()).ok,false);assert.deepEqual(kinds(),['profile']);assert.equal(batches.length,0)});
await test('30 TRANSIENT_AND_INDEX_ERRORS_AFTER_OR_NEVER_RETRY_LANES',async()=>{
 for(const code of ['unavailable','permission-denied','failed-precondition']){
  reset();
  provider=async(k,q)=>{
   if(k==='receipts') throw Object.assign(new Error('The query requires an index.'),{code});
   return defaultProvider(k,q);
  };
  const d=await collect();
  assert.equal(d.reason,code);assert.equal(d.primaryWritePerformed,false);
  assert.deepEqual(kinds(),['profile','receipts']);assert.equal(batches.length,0);
  assert.equal(F.getDirectTuitionReadDiagnostics().at(-1).indexRequired,code==='failed-precondition'?true:undefined);
 }
});
for(const contextChange of ['club','uid','role','db','session'])await test('31 NEW_'+contextChange.toUpperCase()+'_ISOLATES_PENDING_RAW_READ',async()=>{
 reset();const previous={...ctx},db=window.__store.db,user=window.__store.auth.currentUser;
 const gate=deferred();
 let previousRead=true;
 provider=async(k,q)=>{if(previousRead){previousRead=false;return gate.promise}return defaultProvider(k,q)};
 const first=F.getTuitionProfileForWrite(opts());const handled=first.catch(e=>e);
 await tick();assert.equal(calls.length,1);
 if(contextChange==='club'){ctx.clubId='another-club';window.__store.clubId=ctx.clubId;}
 if(contextChange==='uid'){ctx.uid='other-fixture-admin';window.__store.auth.currentUser={uid:ctx.uid};}
 if(contextChange==='role')ctx.role='another-role';
 if(contextChange==='db')window.__store.db={};
 if(contextChange==='session')ctx.sessionEpoch++;
 try{
  const next=await F.getTuitionProfileForWrite(opts());assert.equal(next.profile.profileId,stable);
  assert.equal(calls.length,2);
  gate.resolve(snap([docRow(name,serverProfile)]));
  assert.equal((await handled).code,'finance/write-context-stale');
 }finally{
  gate.resolve(snap());await handled;Object.assign(ctx,previous);window.__store.clubId=ctx.clubId;
  window.__store.db=db;window.__store.auth.currentUser=user;
 }
});
await test('32 RAW_REJECTION_AFTER_TIMEOUT_CLEARS_OWNER',async()=>{
 reset();const gate=deferred();
 provider=()=>gate.promise;
 globalThis.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms>=7000&&ms<=9000?5:ms>=29000?25:ms,...args);
 try{
  assert.equal((await collect()).reason,'finance/read-timeout');
  assert.equal(active,1);
  gate.reject(Object.assign(new Error('offline'),{code:'unavailable'}));
  await tick();assert.equal(active,0);
  provider=defaultProvider;
  assert.equal((await collect()).ok,true);assert.deepEqual(kinds(),['profile','profile','receipts']);
  assert.equal(batches.length,1);
 }finally{globalThis.setTimeout=nativeTimer;}
});
await test('33 AMBIGUOUS_PARTICIPANT_CANNOT_AUTHORIZE_WRITE',async()=>{
 reset();receiptRows=[docRow('ambiguous',receipt())];
 window.__store.profiles.Other={...base,profileId:'other-profile',displayName:name};
 const decision=await resolve();assert.equal(decision.code,'TUITION_PARTICIPANT_UNVERIFIED');
 assert.equal((await collect()).primaryWritePerformed,false);assert.equal(batches.length,0);
});
await test('34 PROFILE_MISSING_STOPS_BEFORE_RECEIPTS',async()=>{
 reset();provider=async()=>snap();
 const decision=await resolve();
 assert.equal(decision.code,'tuition/profile-missing');assert.deepEqual(kinds(),['profile']);
 assert.equal(batches.length,0);
});
await test('35 RECEIPT_WAIT_RETRY_STAYS_CLOSED_UNTIL_SETTLEMENT_THEN_FRESH_PROFILE',async()=>{
 reset();const gate=deferred();
 provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);
 globalThis.setTimeout=(fn,ms,...args)=>nativeTimer(fn,ms>=7000&&ms<=9000?5:ms>=29000?30:ms,...args);
 try{
  assert.equal((await collect()).reason,'finance/read-timeout');
  const count=calls.length;
  const pendingRetry=await collect();
  assert.equal(pendingRetry.reason,'finance/previous-read-pending');
  assert.equal(calls.length,count);assert.equal(batches.length,0);
  serverProfile={...serverProfile,paidMonths:[month],paidUntil:month};gate.resolve(snap());await tick();
  provider=defaultProvider;
  const result=await collect();
  assert.equal(result.alreadySettled,true);assert.equal(batches.length,0);
  assert.deepEqual(kinds(),['profile','receipts','profile']);
 }finally{globalThis.setTimeout=nativeTimer;gate.resolve(snap());}
});
await test('35B COUNT_RAW_DESCRIPTION_BEFORE_FINANCIAL_DECODING',async()=>{
 reset();
 const collection=sdk.collection;
 sdk.collection=(...args)=>({...collection(...args),withConverter(converter){
  assert.equal(converter,null);
  return {...this,raw:true};
 }});
 try {
  receiptRows=laneRows(0,201,0); // Invalid legacy amount, but all raw query matches count.
  const evidence=await F.getTuitionReceiptEvidenceForWrite(opts({profileId:stable}));
  assert.equal(calls[0].q.col.raw,true);assert.equal(evidence.serverComplete,false);
  assert.equal(evidence.rows.every(row=>row.financialIntegrityR14 && row.description===undefined),true);
  const result=await collect();assert.equal(result.reason,'tuition/profile-receipt-limit');
  assert.equal(result.primaryWritePerformed,false);assert.equal(batches.length,0);
 }finally{sdk.collection=collection;}
});
await test('36 PROFILES_IN_SAME_CLUB_DO_NOT_SHARE_READ_LOCK',async()=>{
 reset();const gate=deferred();
 provider=(k,r)=>r.id===name?gate.promise:Promise.resolve(snap([docRow(r.id,serverProfile)]));
 const owner=F.getTuitionProfileForWrite(opts());
 await tick();
 try{
  const other=await F.getTuitionProfileForWrite(opts({studentName:'Other fixture'}));
  assert.equal(other.profile.id,'Other fixture');assert.equal(calls.length,2);
 }finally{gate.resolve(snap([docRow(name,serverProfile)]));await owner;}
});
console.log(`R13A4_FOCUSED=${fail?'FAIL':'PASS'} ${pass}/${pass+fail}`);if(fail)process.exitCode=1;
