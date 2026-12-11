import assert from 'node:assert/strict';
import fs from 'node:fs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {encodeFinancialDocument} from '../../js/core/examFinancialDocument.js';
import {PROJECT_ID,CLUB_A,ensureLocalEnvironment,readJson,writeJson,now} from './common.mjs';

ensureLocalEnvironment();
const fixture=readJson(process.argv[2]);const output=process.argv[3];assert(output);
const rules=fs.readFileSync('firestore.rules','utf8');
const env=await initializeTestEnvironment({projectId:PROJECT_ID,firestore:{host:'127.0.0.1',port:8180,rules}});
const pid='RULES_EXAM_PROBE',rid='RULES_EXAM_TX',period='2026-Q4';
const uid=fixture.users.adminA.uid;
const admin=env.authenticatedContext(uid).firestore();
async function owner(fn){let out;await env.withSecurityRulesDisabled(async ctx=>{out=await fn(ctx.firestore());});return out;}
async function state(){return owner(async db=>{
 const receipt=await sdk.getDocFromServer(sdk.doc(db,'clubs',CLUB_A,'transactions',rid));
 const claim=await sdk.getDocFromServer(sdk.doc(db,'clubs',CLUB_A,'examObligations',period,'participants',pid));
 const audit=await sdk.getDocFromServer(sdk.doc(db,'clubs',CLUB_A,'examObligations',period,'cancellations',rid));
 const checkpoint=await sdk.getDocFromServer(sdk.doc(db,'clubs',CLUB_A,'settings','exam_export_checkpoint_r15'));
 return{receipt:receipt.exists()?receipt.data():null,claim:claim.exists()?claim.data():null,audit:audit.exists()?audit.data():null,checkpoint:checkpoint.exists()?checkpoint.data():null};
});}
try{
 await owner(async db=>{
  const b=sdk.writeBatch(db);
  b.set(sdk.doc(db,'clubs',CLUB_A,'profiles',pid),{profileId:pid,displayName:pid,status:'active',branch:'CS1'});
  b.set(sdk.doc(db,'clubs',CLUB_A,'transactions',rid),encodeFinancialDocument({type:'Lệ phí thi',description:pid,studentName:pid,profileName:pid,profileId:pid,branch:'CS1',amount:250000,examAmount:250000,date:'2026-12-08',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:[],examPeriod:period,examWriteRevision:'direct-payment-v1',examTitle:'Thi 2026-Q4',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ'}));
  b.set(sdk.doc(db,'clubs',CLUB_A,'examObligations',period,'participants',pid),{receiptId:rid,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});
  await b.commit();
 });
 const before=await state();
 const marker={receiptId:rid,profileId:pid,period,revision:'direct-payment-v1',amount:250000,actorUid:uid,reason:'R121B exact rules probe',at:sdk.serverTimestamp()};
 const b=sdk.writeBatch(admin);
 b.update(sdk.doc(admin,'clubs',CLUB_A,'transactions',rid),{examCancellationR15:marker});
 b.delete(sdk.doc(admin,'clubs',CLUB_A,'examObligations',period,'participants',pid));
 b.set(sdk.doc(admin,'clubs',CLUB_A,'examObligations',period,'cancellations',rid),marker);
 b.set(sdk.doc(admin,'clubs',CLUB_A,'settings','exam_export_checkpoint_r15'),{schema:'exam-cancellation-checkpoint-v2',period,receiptId:rid,at:marker.at});
 try{
  await b.commit();
 }catch(error){
  const report={status:'FAIL',phase:'authenticated-exact-batch',code:String(error?.code||''),message:String(error?.message||''),before,after:await state(),at:now()};
  writeJson(output,report);console.log(JSON.stringify(report,null,2));process.exitCode=1;await env.cleanup();process.exit();
 }
 const after=await state();
 assert(after.receipt?.examCancellationR15,'receipt marker missing');
 assert.equal(after.claim,null,'claim still active');
 assert(after.audit,'audit missing');
 assert.equal(after.checkpoint?.receiptId,rid,'checkpoint mismatch');
 const report={status:'PASS',phase:'authenticated-exact-batch',before:{claim:!!before.claim,audit:!!before.audit},after:{claim:!!after.claim,audit:!!after.audit,receiptMarked:!!after.receipt?.examCancellationR15,checkpointReceiptId:after.checkpoint?.receiptId||''},at:now()};
 writeJson(output,report);console.log(JSON.stringify(report,null,2));
}catch(error){
 const report={status:'FAIL',phase:'probe-harness',code:String(error?.code||''),message:String(error?.message||''),stack:String(error?.stack||''),at:now()};
 writeJson(output,report);console.log(JSON.stringify(report,null,2));process.exitCode=1;
}finally{await env.cleanup();}
