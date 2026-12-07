// Explicit loopback-only test for the NEW receipt-scoped cancellation contract.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {commitExamCancellation} from '../../js/services/examCancellationTransaction.js';
import {encodeFinancialDocument} from '../../js/core/examFinancialDocument.js';
const projectId='demo-a9r18-receipt-cancel';
assert.equal(process.env.GCLOUD_PROJECT,projectId);
const port=Number(/^127\.0\.0\.1:(\d{1,5})$/u.exec(process.env.FIRESTORE_EMULATOR_HOST||'')?.[1]);
assert(Number.isInteger(port)&&port>0&&port<=65535);
assert(process.argv[2]);
const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port,rules:fs.readFileSync('firestore.rules','utf8')}});
const clubId='demo-club',period='2026-Q4',revision='old-revision',amount=250000, field='examCancellationR15';
const uidRoles={admin:'admin',owner:'owner',coach:'coach',viewer:'viewer',other:'admin',disabled:'admin'};
const idFor=p=>({period,revision,amount,profileId:p,receiptId:'tx-'+p});
const club=db=>sdk.doc(db,'clubs',clubId);
const refs=(db,id)=>({receipt:sdk.doc(db,'clubs',clubId,'transactions',id.receiptId),claim:sdk.doc(db,'clubs',clubId,'examObligations',period,'participants',id.profileId),audit:sdk.doc(db,'clubs',clubId,'examObligations',period,'cancellations',id.receiptId),checkpoint:sdk.doc(db,'clubs',clubId,'settings','exam_export_checkpoint_r15')});
const ids=['first','second','denied','history','mismatch','partial','fence','v1','race','lost'].map(idFor);
const raw=id=>encodeFinancialDocument({type:'Học phí + Lệ phí thi',date:'2026-10-07',txMonth:'2026-10',branch:'CS1',tuitionAmount:300000,packageMonths:['2026-10','2026-11','2026-12'],paymentMonth:'2026-10',amount:550000,examAmount:amount,examPeriod:period,examWriteRevision:revision,profileId:id.profileId,examTitle:'Thi Quý 4/2026'});
const cases=[];const withOwner=fn=>env.withSecurityRulesDisabled(ctx=>fn(ctx.firestore()));
const dbFor=uid=>env.authenticatedContext(uid).firestore();
const readState=id=>withOwner(async db=>Object.fromEntries(await Promise.all(Object.entries(refs(db,id)).map(async ([key,ref])=>[key,(await sdk.getDocFromServer(ref)).data()]))));
const run=(uid,id,transport=sdk)=>commitExamCancellation({sdk:transport,db:dbFor(uid),context:{clubId,uid,role:uidRoles[uid]},id,reason:'Synthetic test',assertCurrent:()=>{}});
async function pass(name,fn){await fn();cases.push({name,status:'PASS'});console.log('PASS',name)}
async function reject(uid,id){const before=await readState(id);await assert.rejects(run(uid,id));assert.deepEqual(await readState(id),before);}
const withoutMarker=row=>{const {[field]:_,...rest}=row;return rest};
try {
await withOwner(async db=>{const batch=sdk.writeBatch(db);for(const [uid,role] of Object.entries(uidRoles))batch.set(sdk.doc(db,'users',uid),{role,clubId:uid==='other'?'other-club':clubId,status:uid==='disabled'?'disabled':'active',branch:'CS1'});batch.set(club(db),{examEnabled:true});for(const id of ids){const r=refs(db,id);batch.set(r.receipt,raw(id));batch.set(r.claim,{receiptId:id.receiptId,origin:id.profileId==='history'?'history':'payment',authorityRevision:revision,amount:id.profileId==='mismatch'?1:amount});batch.set(sdk.doc(db,'clubs',clubId,'profiles',id.profileId),{status:'active',branch:'CS1',paidUntil:'2026-12'});}await batch.commit();});
await pass('First cancellation creates checkpoint atomically without quarter certificate or trial flag',async()=>{const id=ids[0];assert.equal((await run('admin',id)).status,'CANCELLED');const s=await readState(id);assert.deepEqual(withoutMarker(s.receipt),raw(id));assert.deepEqual(s.receipt[field],s.claim[field]);assert.deepEqual(s.audit,s.receipt[field]);assert.equal(s.checkpoint.receiptId,id.receiptId);});
await pass('Owner advances existing checkpoint',async()=>{assert.equal((await run('owner',ids[1])).status,'CANCELLED');});
await pass('Idempotent repeat',async()=>{const before=await readState(ids[0]);assert.equal((await run('admin',ids[0])).status,'ALREADY_CANCELLED');assert.deepEqual(await readState(ids[0]),before);});
for(const uid of ['coach','viewer','other','disabled']) await pass('Deny '+uid,()=>reject(uid,ids[2]));
await pass('Deny historical claim',()=>reject('admin',ids[3]));await pass('Deny mismatched claim',()=>reject('admin',ids[4]));
await pass('Deny partial marker and standalone checkpoint advance',async()=>{const db=dbFor('admin'),id=ids[5],r=refs(db,id),before=await readState(id);const mark={...id,actorUid:'admin',reason:'Partial',at:sdk.serverTimestamp()};await assert.rejects(sdk.updateDoc(r.receipt,{[field]:mark}));await assert.rejects(sdk.setDoc(r.checkpoint,{schema:'exam-cancellation-checkpoint-v2',period,receiptId:id.receiptId,at:sdk.serverTimestamp()}));assert.deepEqual(await readState(id),before);});
await pass('Deny normalization fence',async()=>{await withOwner(db=>sdk.updateDoc(club(db),{examHistoryFenceR14:{state:'NORMALIZING'}}));await reject('admin',ids[6]);await withOwner(db=>sdk.updateDoc(club(db),{examHistoryFenceR14:sdk.deleteField()}));});
await pass('Concurrent two-admin cancellation does not double write',async()=>{const id=ids[8],r=await Promise.all([run('admin',id),run('owner',id)]);assert.equal(r.filter(x=>x.status==='CANCELLED').length,1);assert.equal(r.filter(x=>x.status==='ALREADY_CANCELLED').length,1);});
await pass('Recover ACK loss',async()=>{const transport={...sdk,runTransaction:async(...args)=>{await sdk.runTransaction(...args);throw Object.assign(Error('Synthetic ACK lost'),{code:'unavailable'});}};assert.equal((await run('admin',ids[9],transport)).status,'ALREADY_CANCELLED');});
await pass('Deny incompatible v1 checkpoint',async()=>{const r=refs(dbFor('admin'),ids[7]);await withOwner(db=>sdk.setDoc(refs(db,ids[7]).checkpoint,{schema:'exam-cancellation-checkpoint-v1'}));await reject('admin',ids[7]);});
fs.writeFileSync(process.argv[2],JSON.stringify({status:'PASS',cases},null,2));
} catch(error){fs.writeFileSync(process.argv[2],JSON.stringify({status:'FAIL',cases,error:String(error.stack||error)},null,2));throw error;}finally{await env.cleanup();}
