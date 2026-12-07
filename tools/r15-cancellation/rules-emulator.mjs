import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { EXAM_CANCELLATION_FIELD, EXAM_EXPORT_CHECKPOINT_ID, EXAM_EXPORT_CHECKPOINT_SCHEMA,
    matchingExamCancellation } from '../../js/core/examCancellation.js';
import { encodeFinancialDocument } from '../../js/core/examFinancialDocument.js';
import { commitExamCancellation } from '../../js/services/examCancellationTransaction.js';
import { runtimeHash, fileDigest } from '../v11r2/cutover.mjs';

const projectId='demo-a9r18-r15-rules';
assert.equal(process.env.GCLOUD_PROJECT,projectId);
const firestorePort = Number(/^127\.0\.0\.1:(\d{1,5})$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1]);
assert(Number.isSafeInteger(firestorePort) && firestorePort > 0 && firestorePort <= 65535);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '', /^127\.0\.0\.1:\d{1,5}$/u);
const output=process.argv[2];
assert(output);
const rules=fs.readFileSync('firestore.rules','utf8');
const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:firestorePort,rules}});
const clubId='demo-r15';
const period='2026-Q4';
const revision='demo-current-r14-revision';
const amount=250000;
const field=EXAM_CANCELLATION_FIELD;
const proof={projectId,status:'RUNNING',runtimeSHA256:runtimeHash(process.cwd()),rulesSHA256:fileDigest('firestore.rules'),
    sdk:'12.15.0',emulator:process.env.FIRESTORE_EMULATOR_HOST,cases:[]};
const roles={first:['admin',clubId,'active'],second:['admin',clubId,'active'],owner:['owner',clubId,'active'],
    coach:['coach',clubId,'active'],viewer:['viewer',clubId,'active'],other:['admin','demo-other','active'],
    disabled:['admin',clubId,'disabled'],platform:['super_admin','','active']};
const idFor=profileId=>({receiptId:`txn-${profileId}`,profileId,period,revision,amount});
const certificate={period,revision,schema:'trusted-exam-quarter-v2',financialSchema:'typed-payment-parts-v2',
    historyDigest:'a'.repeat(64),phase:'ACTIVE',blockedProfiles:{},unresolved:0};
const rootState={clubName:'Demo',examCancellationR15:'test-only',examEnabled:true};
const docs=(db,id)=>({ receipt:sdk.doc(db,'clubs',clubId,'transactions',id.receiptId),
    claim:sdk.doc(db,'clubs',clubId,'examObligations',id.period,'participants',id.profileId),
    audit:sdk.doc(db,'clubs',clubId,'examObligations',id.period,'cancellations',id.receiptId) });
const paidRow=id=>encodeFinancialDocument({type:'Học phí + Lệ phí thi',date:'2026-10-07',txMonth:'2026-10',branch:'CS1',
    tuitionAmount:300000,packageMonths:['2026-10','2026-11','2026-12'],paymentMonth:'2026-10',
    amount:550000,examAmount:amount,examPeriod:id.period,examWriteRevision:revision,profileId:id.profileId,examTitle:'Thi Quý 4/2026'});
const unchanged=({[field]: removed,...rest})=>rest;
const checkpoint=(db,cid=clubId)=>sdk.doc(db,'clubs',cid,'settings',EXAM_EXPORT_CHECKPOINT_ID);
const baseline=()=>({schema:EXAM_EXPORT_CHECKPOINT_SCHEMA,period:'',receiptId:'',at:sdk.serverTimestamp()});
async function writeFixture(fn) {
    let result;
    await env.withSecurityRulesDisabled(async ctx=>{result=await fn(ctx.firestore());});
    return result;
}
async function state(id) {
    return writeFixture(async db=>{
        const refs=docs(db,id);
        return Object.fromEntries(await Promise.all(Object.entries(refs).map(async ([key,doc])=>[key,(await sdk.getDocFromServer(doc)).data()])));
    });
}
const checkpointState=(cid=clubId)=>writeFixture(async db=>(await sdk.getDocFromServer(checkpoint(db,cid))).data());
async function seed() {
    await writeFixture(async db=>{
        const batch=sdk.writeBatch(db);
        for (const [uid,[role,clubId,status]] of Object.entries(roles)) batch.set(sdk.doc(db,'users',uid),{role,clubId,status,branch:'CS1'});
        batch.set(sdk.doc(db,'clubs',clubId),rootState);
        batch.set(sdk.doc(db,'clubs',clubId,'examObligations',period),certificate);
        for (const profileId of ['admin-case','owner-case','race-case','denials','receipt-mismatch','lost-ack','scope-case','partial-rule-case']) {
            const id=idFor(profileId);
            batch.set(sdk.doc(db,'clubs',clubId,'profiles',profileId),{displayName:'Demo',status:'active',branch:'CS1',paidUntil:'2026-12'});
            const {receipt,claim}=docs(db,id);
            batch.set(receipt,paidRow(id));
            batch.set(claim,{receiptId:id.receiptId,amount:profileId==='receipt-mismatch'?200000:amount,
                origin:'payment',authorityRevision:revision});
        }
        await batch.commit();
    });
}

function dbFor(uid) { return uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore(); }
function adapter(uid,{lost=false, afterRead, stats={reads:0,attempts:0,readback:0,staged:0}}={}) {
    return { db:dbFor(uid),stats, sdk:{...sdk, async runTransaction(db,callback,opts) {
        stats.maxAttempts=opts.maxAttempts;
        const value=await sdk.runTransaction(db,async tx=>{
            stats.attempts++;
            let readCount=0;
            return callback({get:async ref=>{ stats.reads++; const value=await tx.get(ref); if (++readCount===5) await afterRead?.(); return value; },
                update:(...args)=>{stats.staged++;return tx.update(...args);},
                set:(...args)=>{stats.staged++;return tx.set(...args);}});
        },opts);
        if (lost && value.status==='CANCELLED') throw Object.assign(Error('Demo transport ACK lost'),{code:'unavailable'});
        return value;
    }, getDocFromServer(ref) { stats.readback++; return sdk.getDocFromServer(ref); }} };
}
function request(uid,id,opts={}) {
    const transport=adapter(uid,opts);
    const started=performance.now();
    const result=commitExamCancellation({...transport, context:{clubId,uid},id,
        assertCurrent:opts.assertCurrent||(()=>{}),reason:'Demo: xác minh đăng ký'}).finally(()=>{
        transport.stats.elapsedMs=Math.round(performance.now()-started);
    });
    return {stats:transport.stats,result};
}
function record(label, data={}) {
    proof.cases.push({label,status:'PASS',...data});
    console.log('PASS',label);
}
async function deny(label,uid,id,code) {
    const before=await state(id);
    const prior=await checkpointState();
    const operation=request(uid,id);
    await assert.rejects(operation.result,{code});
    assert.deepEqual(await state(id),before);
    assert.deepEqual(await checkpointState(),prior);
    record(label,{code,transport:operation.stats,noWrites:true});
}
async function valid(label,uid,id,options={}) {
    const before=await state(id);
    const {result,stats}=request(uid,id,options);
    const ended=await result;
    assert.equal(ended.status,options.lost?'ALREADY_CANCELLED':'CANCELLED');
    const after=await state(id);
    assert.deepEqual(unchanged(after.receipt),before.receipt);
    assert.deepEqual(unchanged(after.claim),before.claim);
    assert(matchingExamCancellation(after.receipt[field],after.claim[field]));
    assert(matchingExamCancellation(after.receipt[field],after.audit));
    assert.equal(after.audit.actorUid,uid);
    assert.equal(after.audit.amount,amount);
    assert.deepEqual(await checkpointState(),{
        schema:EXAM_EXPORT_CHECKPOINT_SCHEMA,period:id.period,receiptId:id.receiptId,at:after.audit.at,
    });
    assert.equal(stats.reads,5);
    assert.equal(stats.readback,options.lost?3:0);
    assert.equal(stats.staged,4);
    record(label,{ended,transport:stats,verifiedFromSeparateSession:true});
}

try {
    await seed();
    const admin=dbFor('first'),platform=dbFor('platform');
    const detached=dbFor('other');
    const firstId=idFor('admin-case');
    await deny('No checkpoint gates a new cancellation','first',firstId,'permission-denied');
    await assert.rejects(sdk.setDoc(checkpoint(admin),baseline()),{code:'permission-denied'});
    await assert.rejects(sdk.setDoc(checkpoint(detached),baseline()),{code:'permission-denied'});
    await sdk.setDoc(checkpoint(platform),baseline());
    const active=await checkpointState();
    assert.equal(active.schema,EXAM_EXPORT_CHECKPOINT_SCHEMA);
    assert.deepEqual([active.period,active.receiptId],['','']);
    await assert.rejects(sdk.setDoc(checkpoint(platform),baseline()),{code:'permission-denied'});
    await assert.rejects(sdk.deleteDoc(checkpoint(platform)),{code:'permission-denied'});
    await assert.rejects(sdk.updateDoc(checkpoint(admin),{
        period:firstId.period,receiptId:firstId.receiptId,at:sdk.serverTimestamp(),
    }),{code:'permission-denied'});
    assert.deepEqual(await checkpointState(),active);
    record('Only the cutover operator activates an opted-in club and the checkpoint cannot be reset',{active});

    const legacy='demo-r15-legacy-rules';
    await writeFixture(async db=>{
        await sdk.setDoc(sdk.doc(db,'clubs',legacy),{...rootState,examCancellationR15:''});
        await sdk.setDoc(checkpoint(db,legacy),{...baseline(),schema:'exam-cancellation-checkpoint-v1'});
    });
    await assert.rejects(sdk.setDoc(checkpoint(platform,legacy),baseline()),{code:'permission-denied'});
    await writeFixture(db=>sdk.updateDoc(sdk.doc(db,'clubs',legacy),{examCancellationR15:'test-only'}));
    await sdk.setDoc(checkpoint(platform,legacy),baseline());
    assert.equal((await checkpointState(legacy)).schema,EXAM_EXPORT_CHECKPOINT_SCHEMA);
    assert.deepEqual(await checkpointState(),active);
    record('Opt-in and activation are scoped per club and replace legacy v1 once',{legacy});

    await valid('Admin allowed and all four records agree','first',firstId);
    await valid('Owner allowed under exactly the same Rules','owner',idFor('owner-case'));
    const protectedId=idFor('admin-case');
    const saved=await state(protectedId);
    const savedCheckpoint=await checkpointState();
    const retry=request('second',protectedId);
    assert.equal((await retry.result).status,'ALREADY_CANCELLED');
    assert.deepEqual(await state(protectedId),saved);
    assert.deepEqual(await checkpointState(),savedCheckpoint);
    record('Retry by second Admin confirms original actor and marker',{transport:retry.stats});

    for (const uid of ['viewer','coach','other','disabled','platform','']) {
        await deny(`Role ${uid||'unsigned'} denied`,uid,idFor('denials'),'permission-denied');
    }
    await deny('Receipt and claim disagree','first',idFor('receipt-mismatch'),'exam/cancel-claim-mismatch');
    for (const [label,clubPatch,quarterPatch,code] of [
        ['Club trial opt-in removed',{examCancellationR15:''},{},'exam/cancel-held'],
        ['Exam disabled',{examEnabled:false},{},'exam/feature-disabled'],
        ['Inventory fence currently normalizing',{examHistoryFenceR14:{state:'NORMALIZING'}},{},'exam/history-preparing'],
        ['Certificate missing',{},null,'exam/coverage-required'],
        ['Certificate sealed',{}, {phase:'sealed-read-only'},'exam/review-required'],
        ['Certificate changed revision',{}, {revision:'demo-next-revision'},'exam/cancel-coverage-changed'],
        ['Profile on reconciliation hold',{}, {blockedProfiles:{denials:'HISTORICAL_CLAIM_MISMATCH'}},'exam/cancel-coverage-changed'],
    ]) {
        await writeFixture(async db=>{
            await sdk.setDoc(sdk.doc(db,'clubs',clubId),{...rootState,...clubPatch});
            const ref=sdk.doc(db,'clubs',clubId,'examObligations',period);
            if (quarterPatch===null) await sdk.deleteDoc(ref);
            else await sdk.setDoc(ref,{...certificate,...quarterPatch});
        });
        await deny(label,'first',idFor('denials'),code);
    }
    await writeFixture(async db=>{
        await sdk.setDoc(sdk.doc(db,'clubs',clubId),rootState);
        await sdk.setDoc(sdk.doc(db,'clubs',clubId,'examObligations',period),certificate);
    });
    await deny('Wrong quarter has no matching authority','first',{...idFor('denials'),period:'2027-Q1'},'exam/coverage-required');
    const conflicted=idFor('race-case');
    const racing=[request('first',conflicted),request('second',conflicted)];
    const results=await Promise.all(racing.map(op=>op.result));
    assert.deepEqual(results.map(result=>result.status).sort(),['ALREADY_CANCELLED','CANCELLED']);
    const raceState=await state(conflicted);
    assert(matchingExamCancellation(raceState.receipt[field],raceState.claim[field]));
    assert(matchingExamCancellation(raceState.receipt[field],raceState.audit));
    record('Two different Admins race for one cancellation',{results,transport:racing.map(x=>x.stats)});

    await valid('Post-commit ACK loss is recovered by three confirmed server reads','first',idFor('lost-ack'),{lost:true});
    let current=true;
    const scopeCase=idFor('scope-case');
    const beforeScope=await state(scopeCase);
    const stale=request('first',scopeCase,{afterRead:()=>{current=false;},assertCurrent(){
        if(!current) throw Object.assign(Error('demo context switched'),{code:'finance/write-context-stale'});
    }});
    await assert.rejects(stale.result,{code:'finance/write-context-stale'});
    assert.deepEqual(await state(scopeCase),beforeScope);
    record('Change after reading evidence, before transaction writes',{transport:stale.stats,noWrites:true});

    const after=docs(admin,protectedId);
    await assert.rejects(sdk.updateDoc(after.receipt,{description:'Demo edit'}),{code:'permission-denied'});
    await assert.rejects(sdk.deleteDoc(after.receipt),{code:'permission-denied'});
    await assert.rejects(sdk.deleteDoc(after.claim),{code:'permission-denied'});
    await assert.rejects(sdk.updateDoc(after.audit,{reason:'Demo attempted edit'}),{code:'permission-denied'});
    assert.deepEqual(await state(protectedId),saved);
    record('Ordinary financial edit, delete and cancellation record edits remain denied');

    const incomplete=idFor('partial-rule-case');
    const preserved=await state(incomplete);
    const preservedCheckpoint=await checkpointState();
    const partial=docs(admin,incomplete);
    const marker={...incomplete,actorUid:'first',reason:'Demo đối soát',at:sdk.serverTimestamp()};
    const writes={
        receipt:batch=>batch.update(partial.receipt,{[field]:marker}),
        claim:batch=>batch.update(partial.claim,{[field]:marker}),
        audit:batch=>batch.set(partial.audit,marker),
        checkpoint:batch=>batch.update(checkpoint(admin),{
            period:incomplete.period,receiptId:incomplete.receiptId,at:marker.at,
        }),
    };
    const keys=Object.keys(writes);
    const attempted=Array.from({length:14},(_,i)=>keys.filter((_,bit)=>(i+1)&(1<<bit)));
    for (const selection of attempted) {
        const batch=sdk.writeBatch(admin);
        for (const key of selection) writes[key](batch);
        await assert.rejects(batch.commit(),{code:'permission-denied'});
        assert.deepEqual(await state(incomplete),preserved);
        assert.deepEqual(await checkpointState(),preservedCheckpoint);
    }
    record('Every proper subset of four cancellation writes is denied, including legacy three-write cancellation',{attempted,noWrites:true});

    for(const damage of [{receiptId:'demo-other-receipt'},{period:'2026-Q3'},{schema:'exam-cancellation-checkpoint-v1'}]) {
        const batch=sdk.writeBatch(admin);
        for(const name of ['receipt','claim','audit']) writes[name](batch);
        batch.update(checkpoint(admin),{period:incomplete.period,receiptId:incomplete.receiptId,at:marker.at,...damage});
        await assert.rejects(batch.commit(),{code:'permission-denied'});
        assert.deepEqual(await checkpointState(),preservedCheckpoint);
        assert.deepEqual(await state(incomplete),preserved);
    }
    record('Wrong receipt, quarter or checkpoint schema prevents every write',{noWrites:true});

    const repeatReceipt=docs(admin,{...protectedId,receiptId:'txn-new-id'}).receipt;
    const duplicate=sdk.writeBatch(admin);
    duplicate.set(repeatReceipt,paidRow(protectedId));
    duplicate.set(after.claim,{receiptId:'txn-new-id',origin:'payment',authorityRevision:revision,amount});
    await assert.rejects(duplicate.commit(),{code:'permission-denied'});
    assert.equal((await sdk.getDocFromServer(repeatReceipt)).exists(),false);
    assert.deepEqual(await state(protectedId),saved);
    record('Retained R14 claim prevents another supported two-record collection commit');

    const metrics=await fetch('http://'+process.env.FIRESTORE_EMULATOR_HOST+'/emulator/v1/projects/'+projectId+':ruleCoverage');
    if (metrics.ok) fs.writeFileSync(path.join(path.dirname(output),'rule-coverage.json'),await metrics.text());
    proof.status='PASS';
} catch(error) {
    proof.status='FAIL';
    proof.failure=error.stack;
    process.exitCode=1;
    console.error(error);
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await env.cleanup();
}
