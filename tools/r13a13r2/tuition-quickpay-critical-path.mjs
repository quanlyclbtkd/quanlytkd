#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root=path.resolve(process.argv[2]||'.');
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
const {FinanceService:F}=await import(pathToFileURL(path.join(root,'js/services/finance.service.js')).href+'?r13a13r2=1');
const {TuitionCommandBoundary:B}=await import(pathToFileURL(path.join(root,'js/core/tuitionCommandBoundary.js')).href+'?r13a13r2=1');
await import(pathToFileURL(path.join(root,'js/core/tuitionDebtCanonical.js')).href+'?r13a13r2=1');
const month='2027-01', name='Fixture', stable='p-fixture';
const ctx={ready:true,uid:'fixture-admin',clubId:'demo-club',role:'admin',sessionEpoch:1,authGeneration:1,generation:1};
window.__verifiedAuthContextState=ctx;window.userRole='admin';window.currentClubId='demo-club';window.currentUserEmail='fixture@example.invalid';
window.__store={clubId:'demo-club',db:{},profiles:{},transactions:[],allTransactions:[],currentUser:{uid:ctx.uid},auth:{currentUser:{uid:ctx.uid}}};
window.FinanceService=F;window.guardFinancialWriteIntent=()=>true;window.isFinancialWriteAllowed=()=>true;window.recordFinancialActionAudit=()=>{};window.invalidateLists=()=>{};window.invalidateList=()=>{};window.refreshListsComputation=()=>{};window.invalidateDashboard=()=>{};
window.studentProfileStore={getAllProfilesCompat:()=>window.__store.profiles,mergeProfile:(n,d)=>Object.assign(window.__store.profiles[n],d)};
window.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true});window.mergeTransactionIntoRuntimeStore=()=>{};window.canonicalizeTransactionForWrite=x=>x;
const base={profileId:stable,branch:'CS1',tuitionFee:100000,paidMonths:[],paidUntil:'2026-12',status:'active'};
const trusted={fromCache:false,hasPendingWrites:false};let calls=[],batches=[],receiptRows=[],serverProfile={},provider,active=0,peak=0,nextId=0,pass=0,fail=0;
const docRow=(id,data)=>({id,data:()=>({...data})});const snap=(rows=[],metadata=trusted)=>({metadata,docs:rows,empty:!rows.length});
const receipt=(over={})=>({type:'Học phí',description:name,amount:100000,txMonth:month,packageMonths:[month],...over});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}};const tick=()=>new Promise(setImmediate);
const nativeTimer=globalThis.setTimeout;const ref=(...p)=>({path:p.join('/'),id:p.at(-1)});
const sdk={collection:(_db,...p)=>ref(...p),doc:(first,...p)=>p.length?ref(...p):ref(first.path,`tx${++nextId}`),query:(col,...constraints)=>({col,constraints}),where:(field,op,value)=>({field,op,value}),or:(...filters)=>({filters}),limit:n=>({limit:n}),documentId:()=> '__name__',arrayUnion:(...v)=>({union:v}),addDoc:async()=>({id:'fee-audit'}),
 async getDocFromServer(r){const kind='profile';calls.push({kind,r});active++;peak=Math.max(active,peak);try{const result=await provider(kind,r);return {id:r.id,metadata:result.metadata,exists:()=>result.docs.length===1,data:()=>result.docs[0]?.data()};}finally{active--}},
 async getDocsFromServer(q){const kind=q.col.path.endsWith('/profiles')?'profile':'receipts';calls.push({kind,q});active++;peak=Math.max(active,peak);try{return await provider(kind,q)}finally{active--}},
 writeBatch(){const ops=[];return{set:(r,d)=>ops.push({op:'set',path:r.path,data:d}),update:(r,d)=>ops.push({op:'update',path:r.path,data:d}),delete:r=>ops.push({op:'delete',path:r.path}),commit:async()=>{batches.push(ops)}}}
};window._fb_init=sdk;
const defaultProvider=async(kind,q)=>kind==='profile'?snap([docRow(name,serverProfile)]):snap(receiptRows.filter(row=>(q.constraints[0].filters || [q.constraints[0]]).some(f=>row.data()[f.field]===f.value)).slice(0,q.constraints.at(-1).limit));
function reset(over={}){ctx.ready=true;ctx.clubId='demo-club';window.__store.clubId='demo-club';ctx.sessionEpoch++;ctx.authGeneration++;ctx.generation++;window.__store.profiles={[name]:{...base,paidMonths:[]}};window.allProfiles=window.__store.profiles;serverProfile={...base,...over};receiptRows=[];calls=[];batches=[];active=0;peak=0;provider=defaultProvider;}
const context=()=>F.captureFinancialWriteContext();
const preflight=extra=>F.prepareTuitionReceiptEvidence({studentName:name,profileId:stable,branch:'CS1',expectedContext:context(),...extra});
const collect=(extra={})=>B.collectTuition({studentName:name,months:[month],branch:'CS1',amount:100000,tuitionFeeSnapshot:100000,intentProfileId:stable,expectedContext:context(),...extra});
async function test(label,fn){try{await fn();pass++;console.log('PASS',label)}catch(e){fail++;console.error('FAIL',label,e.stack||e)}}
const kinds=()=>calls.map(c=>c.kind);
const realDelayArg=process.argv.find(x=>x.startsWith('--real-delay='));
if(realDelayArg){
  const delayMs=Number(realDelayArg.split('=')[1]);reset();const gate=deferred();provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);
  const started=Date.now();const pf=preflight();nativeTimer(()=>gate.resolve(snap()),delayMs);const result=await collect();await Promise.resolve(pf).catch(()=>{});await tick();
  const elapsed=Date.now()-started;const ok=delayMs<30000?result.ok===true:result.ok===false;
  console.log(JSON.stringify({delayMs,elapsedMs:elapsed,ok,operationOk:result.ok===true,reason:result.reason||'',calls:kinds(),peakRawRequests:peak,writes:batches.length,duplicateRequests:Math.max(0,calls.length-2)}));
  if(!ok||peak!==1||(delayMs<30000?batches.length!==1:batches.length!==0))process.exitCode=1;process.exit();
}
const scaledClock=()=>{const native=globalThis.setTimeout,realPerf=globalThis.performance,start=realPerf.now();Object.defineProperty(globalThis,'performance',{value:{now:()=> (realPerf.now()-start)*1000},configurable:true});globalThis.setTimeout=(fn,ms,...a)=>native(fn,ms>1000?ms/1000:ms,...a);return()=>{globalThis.setTimeout=native;Object.defineProperty(globalThis,'performance',{value:realPerf,configurable:true})}};
await test('01 modal contract starts receipt preflight',async()=>{const src=fs.readFileSync(path.join(root,'js/modules/finance.js'),'utf8');assert.match(src,/openQuickPayModal[\s\S]*prepareTuitionReceiptEvidence/)});
await test('02 preflight does not require profile read',async()=>{reset();const gate=deferred();provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);const p=preflight();await tick();assert.deepEqual(kinds(),['receipts']);gate.resolve(snap());await p});
await test('03 preflight one receipt query',async()=>{reset();await preflight();assert.deepEqual(kinds(),['receipts']);assert.equal(calls[0].q.constraints.at(-1).limit,401)});
await test('04 no profile preflight',async()=>{reset();await preflight();assert.equal(calls.some(x=>x.kind==='profile'),false)});
await test('05 click always fresh server profile read',async()=>{reset();await preflight();calls=[];const d=await collect();assert.equal(d.ok,true);assert.equal(kinds()[0],'profile')});
await test('06 server profile paid stops',async()=>{reset({paidMonths:[month],paidUntil:month});await preflight();calls=[];const d=await collect();assert.equal(d.alreadySettled,true);assert.deepEqual(kinds(),['profile']);assert.equal(batches.length,0)});
await test('07 server feeExempt stops',async()=>{reset({feeExempt:true});await preflight();calls=[];const d=await collect();assert.equal(d.ok,false);assert.equal(batches.length,0);assert.deepEqual(kinds(),['profile'])});
await test('08 server skipped month stops',async()=>{reset({skippedMonths:[month]});await preflight();calls=[];const d=await collect();assert.equal(d.ok,false);assert.equal(batches.length,0);assert.deepEqual(kinds(),['profile'])});
await test('09 branch stale stops',async()=>{reset({branch:'CS2'});await preflight();calls=[];const d=await collect();assert.equal(d.reason,'tuition/intent-branch-stale');assert.equal(batches.length,0)});
await test('10 fee stale stops',async()=>{reset({tuitionFee:200000});await preflight();calls=[];const d=await collect();assert.equal(d.reason,'tuition/intent-fee-stale');assert.equal(batches.length,0)});
await test('11 valid receipt preflight reused',async()=>{reset();await preflight();const before=calls.length;const d=await collect();assert.equal(d.ok,true);assert.equal(calls.length,before+1);assert.deepEqual(kinds().slice(before),['profile']);assert.equal(d.tuitionLatency.receiptPreflightReused,true)});
await test('12 expired preflight rereads',async()=>{reset();await preflight();const realPerf=globalThis.performance;let now=realPerf.now();Object.defineProperty(globalThis,'performance',{value:{now:()=>now},configurable:true});try{now+=10001;const d=await collect();assert.equal(d.ok,true);assert.deepEqual(kinds(),['receipts','profile','receipts'])}finally{Object.defineProperty(globalThis,'performance',{value:realPerf,configurable:true})}});
await test('13 context changed preflight rejected',async()=>{reset();await preflight();ctx.generation++;const d=await collect();assert.equal(d.ok,true);assert.deepEqual(kinds(),['receipts','profile','receipts'])});
await test('14 pending preflight joined',async()=>{reset();const gate=deferred();provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);preflight();await tick();const p=collect();await tick();assert.deepEqual(kinds(),['receipts']);gate.resolve(snap());const d=await p;assert.equal(d.ok,true);assert.deepEqual(kinds(),['receipts','profile']);assert.equal(d.tuitionLatency.receiptPreflightReused,true)});
await test('15 peak raw request remains one',async()=>{reset();const gate=deferred();provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);preflight();await tick();const p=collect();await tick();assert.equal(peak,1);gate.resolve(snap());await p;assert.equal(peak,1)});
await test('16 normal unpaid total reads unchanged',async()=>{reset();await preflight();await collect();assert.equal(calls.length,2);assert.deepEqual(kinds(),['receipts','profile'])});
await test('17 21-second-equivalent raw settles before hard deadline',async()=>{reset();const gate=deferred();const restore=scaledClock();try{provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);preflight();nativeTimer(()=>gate.resolve(snap()),21);const d=await collect();assert.equal(d.ok,true);assert.equal(batches.length,1);assert.equal(peak,1)}finally{restore();gate.resolve(snap())}});
await test('18 hard deadline zero write',async()=>{reset();const gate=deferred();const restore=scaledClock();try{provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);preflight();const d=await collect();assert.equal(d.ok,false);assert.equal(batches.length,0);assert.equal(peak,1)}finally{restore();gate.resolve(snap());await tick()}});
await test('19 joined caller shares absolute owner deadline',async()=>{reset();const gate=deferred();const restore=scaledClock();try{provider=async(k,q)=>k==='receipts'?gate.promise:defaultProvider(k,q);preflight();await new Promise(r=>nativeTimer(r,20));const started=Date.now();const d=await collect();const elapsed=Date.now()-started;assert.equal(d.ok,false);assert(elapsed<20);assert.deepEqual(kinds(),['receipts']);assert.equal(batches.length,0)}finally{restore();gate.resolve(snap());await tick()}});
await test('20 double click one commit',async()=>{reset();await preflight();const a=collect(),b=collect();const [x,y]=await Promise.all([a,b]);assert.equal(x.ok,true);assert.equal(y.txId,x.txId);assert.equal(batches.length,1)});
await test('21 legacy paid receipt zero write',async()=>{reset();receiptRows=[docRow('legacy',receipt())];await preflight();const d=await collect();assert.equal(d.alreadySettled,true);assert.equal(batches.length,0)});
await test('22 ambiguous receipt zero write',async()=>{reset();receiptRows=[docRow('legacy',receipt())];window.__store.profiles.Other={...base,profileId:'other',displayName:name};await preflight();const d=await collect();assert.equal(d.ok,false);assert.equal(d.reason,'TUITION_PARTICIPANT_UNVERIFIED');assert.equal(batches.length,0);delete window.__store.profiles.Other});
await test('23 deterministic claim plan unchanged',async()=>{reset();await preflight();await collect();const claim=batches[0].find(x=>x.path.endsWith('/tuitionClaims/'+name+'__'+month));assert.equal(claim.data.schema,'tuition-claim-v1');assert.equal(claim.data.profileId,stable)});
await test('24 paidMonths/paidUntil semantics unchanged',async()=>{reset();await preflight();const d=await collect({months:['2027-01','2027-02'],amount:200000});const update=batches[0].find(x=>x.op==='update');assert.deepEqual(update.data.paidMonths.union,['2027-01','2027-02']);assert.equal(update.data.paidUntil,d.paidUntil)});
await test('25 receipt remains detached after ACK',async()=>{const src=fs.readFileSync(path.join(root,'js/modules/finance.js'),'utf8');assert.match(src,/_queueTuitionReceipt\([\s\S]*recordQuickPayLatency/);assert.match(src,/primaryCommitted/)});
await test('26 audit remains detached after ACK',async()=>{const src=fs.readFileSync(path.join(root,'js/modules/finance.js'),'utf8');assert.match(src,/function _detachFeeAudit/);assert.match(src,/void Promise\.resolve\(FinanceService\.addFeeAuditSilent/)});
console.log(`R13-A13R2 QUICKPAY CRITICAL PATH ${fail?'FAIL':'PASS'} ${pass}/${pass+fail}`);if(fail)process.exitCode=1;
