import assert from 'node:assert/strict';
import {commitExamCancellation} from '../../js/services/examCancellationTransaction.js';
import {encodeFinancialDocument} from '../../js/core/examFinancialDocument.js';
const clubId='C', profileId='P', receiptId='R', period='2026-Q4', revision='direct-payment-v1', amount=250000;
const receiptPath=`clubs/${clubId}/transactions/${receiptId}`;
const claimPath=`clubs/${clubId}/examObligations/${period}/participants/${profileId}`;
const auditPath=`clubs/${clubId}/examObligations/${period}/cancellations/${receiptId}`;
const checkpointPath=`clubs/${clubId}/settings/exam_export_checkpoint_r15`;
const at={seconds:1796850000,nanoseconds:0};
function ref(...parts){return {path:parts.slice(1).join('/'),id:String(parts.at(-1)),withConverter(){return this;}}}
function baseData(){return new Map([
 [receiptPath,encodeFinancialDocument({type:'Lệ phí thi',description:profileId,studentName:profileId,profileName:profileId,profileId,branch:'CS1',amount,examAmount:amount,date:'2026-12-08',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:[],examPeriod:period,examWriteRevision:revision,examTitle:'Thi 2026-Q4',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ'})],
 [claimPath,{receiptId,amount,origin:'payment',authorityRevision:revision}],
]);}
function snap(r,data){return {id:r.id,exists:()=>data.has(r.path),data:()=>structuredClone(data.get(r.path)),metadata:{fromCache:false,hasPendingWrites:false}}}
function harness({commitThenDeny=false,denyWithoutCommit=false}={}){
 const data=baseData();let commits=0, reads=0;
 const sdk={doc:ref,serverTimestamp:()=>at,getDocFromServer:async r=>{reads++;return snap(r,data)},writeBatch(){const ops=[];return {update:(r,v)=>ops.push(['update',r,v]),delete:r=>ops.push(['delete',r]),set:(r,v)=>ops.push(['set',r,v]),async commit(){commits++;if(denyWithoutCommit)throw Object.assign(new Error('denied'),{code:'permission-denied'});for(const [k,r,v] of ops){if(k==='delete')data.delete(r.path);else if(k==='update')data.set(r.path,{...data.get(r.path),...structuredClone(v)});else data.set(r.path,structuredClone(v));}if(commitThenDeny)throw Object.assign(new Error('retry denied after durable commit'),{code:'permission-denied'});}}}};
 return {data,sdk,get stats(){return{commits,reads}}};
}
const context={clubId,uid:'admin-1',role:'admin'};const id={receiptId,profileId,period,revision,amount,claimMode:'required'};
{
 const h=harness({commitThenDeny:true});const r=await commitExamCancellation({sdk:h.sdk,db:{},context,id,reason:'Synthetic ACK recovery',assertCurrent(){}});
 assert.equal(r.status,'ALREADY_CANCELLED');assert.equal(r.recoveredAck,true);assert.equal(r.recoveredFrom,'permission-denied');assert.equal(h.data.has(claimPath),false);assert(h.data.has(auditPath));assert(h.data.get(receiptPath).examCancellationR15);assert.equal(h.stats.reads,3);
 console.log('PASS permission-denied-after-durable-commit recovers exact ACK');
}
{
 const h=harness({denyWithoutCommit:true});await assert.rejects(commitExamCancellation({sdk:h.sdk,db:{},context,id,reason:'Synthetic real denial',assertCurrent(){}}),e=>e?.code==='permission-denied');assert.equal(h.data.has(claimPath),true);assert.equal(h.data.has(auditPath),false);assert.equal(h.data.get(receiptPath).examCancellationR15,undefined);assert.equal(h.stats.reads,3);
 console.log('PASS genuine permission-denied remains hard failure');
}
