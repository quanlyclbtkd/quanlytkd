import assert from 'node:assert/strict';
import fs from 'node:fs';
import {commitExamCancellation} from '../js/services/examCancellationTransaction.js';
import {encodeFinancialDocument,decodeFinancialDocument} from '../js/core/examFinancialDocument.js';
import {matchingExamCancellation,EXAM_EXPORT_CHECKPOINT_SCHEMA} from '../js/core/examCancellation.js';
import {buildExamQuarterLedger} from '../js/core/examQuarterLedger.js';
const period='2026-Q4', clubId='demo-direct', profileId='p-1', receiptId='tx-1', revision='original-revision', amount=250000;
const id={period,profileId,receiptId,revision,amount};
const root=`clubs/${clubId}`, receipt=`${root}/transactions/${receiptId}`, claim=`${root}/examObligations/${period}/participants/${profileId}`, audit=`${root}/examObligations/${period}/cancellations/${receiptId}`, checkpoint=`${root}/settings/exam_export_checkpoint_r15`;
const original=encodeFinancialDocument({type:'Học phí + Lệ phí thi',date:'2026-10-07',txMonth:'2026-10',branch:'CS1',tuitionAmount:300000,packageMonths:['2026-10','2026-11','2026-12'],paymentMonth:'2026-10',amount:550000,examAmount:amount,examPeriod:period,examWriteRevision:revision,profileId,examTitle:'Thi Quý 4/2026'});
const at={seconds:1796457600,nanoseconds:9000}, baseline={schema:EXAM_EXPORT_CHECKPOINT_SCHEMA,period:'',receiptId:'',at};
const clone=structuredClone;
function fixture(){const data=new Map([[root,{examEnabled:true}],[receipt,clone(original)],[claim,{origin:'payment',receiptId,authorityRevision:revision,amount}],[`${root}/profiles/${profileId}`,{paidUntil:'2026-12'}]]);const stats={gets:[],writes:[],readsAfter:0};const snap=(ref)=>({id:ref.path.split('/').at(-1),exists:()=>data.has(ref.path),data:()=>clone(data.get(ref.path)),metadata:{fromCache:false,hasPendingWrites:false}});const ref=(_,...parts)=>({path:parts.join('/'),withConverter(){return this;}});let lost=false,deny=false;
const sdk={doc:ref,serverTimestamp:()=>at,getDocFromServer:async r=>{stats.readsAfter++;return snap(r)},runTransaction:async(_db,fn,opts)=>{assert.equal(opts.maxAttempts,1);const ops=[];const result=await fn({get:async r=>{stats.gets.push(r.path);return snap(r);},update:(r,v)=>{assert(data.has(r.path));ops.push(['write',r.path,{...data.get(r.path),...clone(v)}]);},set:(r,v)=>ops.push(['write',r.path,clone(v)]),delete:r=>ops.push(['delete',r.path])});if(deny)throw Object.assign(Error('mock denied'),{code:'permission-denied'});for(const [kind,key,v] of ops){if(kind==='delete')data.delete(key);else data.set(key,v);stats.writes.push(key);}if(lost){lost=false;throw Object.assign(Error('mock lost ACK'),{code:'unavailable'});}return result;}};
return {data,stats,run:(over={})=>commitExamCancellation({sdk,db:{},context:{clubId,uid:'admin-a',role:'admin'},id,reason:'Test cancellation',assertCurrent:()=>{},...over}),lose:()=>lost=true,deny:()=>deny=true};}
const rows=[];async function test(name,fn){await fn();rows.push({name,status:'PASS'});console.log('PASS',name)}
function checkPreserved(f){const after=clone(f.data.get(receipt));delete after.examCancellationR15;assert.deepEqual(after,original);assert.deepEqual(f.data.get(`${root}/profiles/${profileId}`),{paidUntil:'2026-12'});assert.equal(f.data.has(claim),false);assert(matchingExamCancellation(f.data.get(receipt).examCancellationR15,f.data.get(audit)));assert.equal(f.data.get(checkpoint).receiptId,receiptId);}
async function rejected(name,mutate,expected,over={}){await test(name,async()=>{const f=fixture();mutate(f);const before=clone(f.data);await assert.rejects(f.run(over),{code:expected});assert.deepEqual(f.data,before);assert.equal(f.stats.writes.length,0);});}
await test('No quarter record, no trial flag, no checkpoint: exact receipt cancels with four atomic staged documents',async()=>{const f=fixture();assert.equal((await f.run()).status,'CANCELLED');assert.equal(f.stats.gets.length,5);assert(!f.stats.gets.includes(`${root}/examObligations/${period}`));assert.equal(f.stats.writes.length,4);checkPreserved(f);assert.equal(f.data.get(checkpoint).schema,EXAM_EXPORT_CHECKPOINT_SCHEMA);const ledger=buildExamQuarterLedger(period,[{...decodeFinancialDocument(f.data.get(receipt),receiptId),id:receiptId}],{profiles:{[profileId]:{}}});assert.equal(ledger.revenue,0);assert.equal(ledger.recordedRevenue,amount);assert.equal(ledger.count,0);});
await test('Existing v2 checkpoint advances without quarter revision',async()=>{const f=fixture();f.data.set(checkpoint,baseline);assert.equal((await f.run()).status,'CANCELLED');checkPreserved(f);});
await test('Owner can cancel exact receipt',async()=>{const f=fixture();assert.equal((await f.run({context:{clubId,uid:'owner-a',role:'owner'}})).status,'CANCELLED');checkPreserved(f);});
await test('Repeat is idempotent with no further writes',async()=>{const f=fixture();await f.run();const after=clone(f.data);assert.equal((await f.run()).status,'ALREADY_CANCELLED');assert.equal(f.stats.writes.length,4);assert.deepEqual(f.data,after);});
await test('Lost acknowledgement recovers from receipt and audit',async()=>{const f=fixture();f.lose();const result=await f.run();assert.equal(result.status,'ALREADY_CANCELLED');assert(result.recoveredAck);assert.equal(f.stats.readsAfter,2);checkPreserved(f);});
await rejected('Historical claim is not silently accepted',f=>f.data.get(claim).origin='history','exam/cancel-claim-mismatch');
await rejected('Missing claim',f=>f.data.delete(claim),'exam/cancel-claim-mismatch');
await rejected('Mismatched claim amount',f=>f.data.get(claim).amount=200000,'exam/cancel-claim-mismatch');
await rejected('Mismatched claim revision',f=>f.data.get(claim).authorityRevision='different','exam/cancel-claim-mismatch');
await rejected('Mismatched profile',f=>f.data.get(receipt).profileId='other','exam/cancel-claim-mismatch');
await rejected('Mismatched period',f=>f.data.get(receipt).examPeriod='2027-Q1','exam/cancel-claim-mismatch');
await rejected('Mismatched receipt ID',f=>f.data.get(claim).receiptId='other','exam/cancel-claim-mismatch');
await rejected('Old raw receipt',f=>f.data.delete(receipt)||null,'exam/cancel-claim-mismatch');
await rejected('Active normalization fence',f=>f.data.get(root).examHistoryFenceR14={state:'NORMALIZING'},'exam/cancel-held');
await rejected('Disabled exam feature',f=>f.data.get(root).examEnabled=false,'exam/cancel-held');
await rejected('Old v1 checkpoint',f=>f.data.set(checkpoint,{...baseline,schema:'exam-cancellation-checkpoint-v1'}),'exam/cancel-checkpoint-invalid');
await rejected('Mismatched partial audit',f=>f.data.set(audit,{receiptId:'other'}),'exam/cancel-reconciliation-required');
await rejected('Coach not eligible',()=>{},'exam/cancel-invalid',{context:{clubId,uid:'coach',role:'coach'}});
await rejected('Empty reason',()=>{},'exam/cancel-invalid',{reason:' '});
await rejected('Stale session',()=>{},'finance/write-context-stale',{assertCurrent(){throw Object.assign(Error('stale'),{code:'finance/write-context-stale'})}});
await rejected('Permission denied: no staged writes persisted',f=>f.deny(),'permission-denied');
fs.writeFileSync(process.argv[2],JSON.stringify({layer:'mock transaction, not Firestore Rules or UI',cases:rows,status:'PASS'},null,2));
