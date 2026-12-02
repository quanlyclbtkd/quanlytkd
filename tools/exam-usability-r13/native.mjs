import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { prepareExamQuarter } from '../../js/services/examQuarterAutoPrepare.js';

const output = process.argv[2];
const endpoint = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(output && endpoint);
const env = await initializeTestEnvironment({projectId:'demo-exam-usability-r13',
    firestore:{host:'127.0.0.1',port:Number(endpoint[1]),rules:fs.readFileSync('firestore.rules','utf8')}});
const club='scope', privateClub='opaque', oldClub='old-hold', q='2026-Q4';
const uid='exam-admin', privateUid='opaque-admin', oldUid='old-admin';
const db=env.authenticatedContext(uid).firestore(), opaque=env.authenticatedContext(privateUid).firestore(),
    previous=env.authenticatedContext(oldUid).firestore();
const coach=env.authenticatedContext('exam-coach').firestore();
const viewer=env.authenticatedContext('exam-viewer').firestore();
const profile=(use,clubId,id)=>sdk.doc(use,'clubs',clubId,'profiles',id);
const receipt=(use,clubId,id)=>sdk.doc(use,'clubs',clubId,'transactions',id);
const quarter=(use,clubId,period=q)=>sdk.doc(use,'clubs',clubId,'examObligations',period);
const claim=(use,clubId,id,period=q)=>sdk.doc(use,'clubs',clubId,'examObligations',period,'participants',id);
const prepare=(use,clubId,period=q)=>prepareExamQuarter({db:use,sdk,clubId,period,current:()=>true});
const get=ref=>sdk.getDocFromServer(ref);
const exam={type:'Lệ phí thi',amount:250000,examTitle:'Thi Quý 4/2026',date:'2026-11-12',txMonth:'2026-11',branch:'CS1'};
const tuition={type:'Học phí',amount:500000,txMonth:'2026-12'};
const invalidBundle={...tuition,paymentKind:'bundle',components:'unstructured-old-tuition'};
const cases=[];
const record=(test,fields={})=>cases.push({test,status:'PASS',...fields});

async function pay(use, clubId, rid, key, {review,period=q,tuitionMonth}={}) {
    const batch=sdk.writeBatch(use);
    batch.set(receipt(use,clubId,rid),{
        ...exam,amount:300000,examAmount:300000,examTitle:'Thi Quý '+period.at(-1)+'/'+period.slice(0,4),
        examPeriod:period,examWriteRevision:'automatic-quarter-v1',profileId:key,...(review ? {examHistoryReview:review} : {}),
    });
    batch.set(claim(use,clubId,key,period),{receiptId:rid,amount:300000,origin:'payment'});
    if (tuitionMonth) batch.update(profile(use,clubId,key),{paidUntil:tuitionMonth});
    await batch.commit();
}

try {
    await env.withSecurityRulesDisabled(async test=>{
        const app=test.firestore(), batch=sdk.writeBatch(app);
        for (const [tenant,admin] of [[club,uid],[privateClub,privateUid],[oldClub,oldUid]]) {
            batch.set(sdk.doc(app,'clubs',tenant),{clubName:'Demo '+tenant,examEnabled:true,accountStatus:'active'});
            batch.set(sdk.doc(app,'users',admin),{role:'admin',clubId:tenant,status:'active'});
            batch.set(profile(app,tenant,'regular'),{displayName:'Võ Sinh Mới',status:'active',paidUntil:'2026-11'});
        }
        batch.set(sdk.doc(app,'users','exam-coach'),{role:'coach',clubId:club,status:'active',coachBranch:'CS1'});
        batch.set(sdk.doc(app,'users','exam-viewer'),{role:'viewer',clubId:club,status:'active'});
        batch.set(profile(app,club,'paid'),{displayName:'Demo Paid',memberId:'current-code',status:'active'});
        batch.set(profile(app,club,'twin-a'),{displayName:'Nguyễn Minh An',status:'active'});
        batch.set(profile(app,club,'twin-b'),{displayName:'Nguyễn Minh An',status:'active'});
        batch.set(receipt(app,club,'legacy-a-malformed'),invalidBundle);
        batch.set(receipt(app,club,'legacy-b-orphan'),{...exam,studentId:'removed-student',studentName:'Archived Profile'});
        batch.set(receipt(app,club,'legacy-c-name'),{...exam,description:'Nguyễn Minh An (Thi lên cấp mới)'});
        batch.set(receipt(app,club,'legacy-stable'),{...exam,profileId:'paid',memberId:'retired-alias',examPeriod:'',
            examTitle:'Lệ phí thi thăng đai quý IV năm 2026'});
        batch.set(receipt(app,club,'legacy-explicit-other-quarter'),{...exam,amount:'broken-import',examTitle:'Thi Quý 3/2026'});
        for (const [position,date] of ['2026-05-30','2026-05-31','2026-06-03'].entries()) {
            batch.set(receipt(app,privateClub,'missing-owner-'+position),{type:'Lệ phí thi',amount:300000,date,txMonth:date.slice(0,7)});
        }
        batch.set(quarter(app,oldClub),{schema:'automatic-quarter-v1',historyDigest:'f'.repeat(64),
            blockedProfiles:['regular'],incomplete:true});
        await batch.commit();
    });

    const ready=await prepare(db,club);
    assert.equal(ready.incomplete,true);
    assert.deepEqual(ready.blockedProfiles,[]);
    assert.deepEqual(ready.legacyReview,{byProfile:{'twin-a':['legacy-c-name'],'twin-b':['legacy-c-name']},
        orphanCount:1,unassigned:[],unassignedCount:0});
    assert.deepEqual((await get(receipt(db,club,'legacy-a-malformed'))).data(),invalidBundle);
    assert.equal((await get(receipt(db,club,'legacy-explicit-other-quarter'))).data().examPeriod,undefined);
    assert.deepEqual((await get(claim(db,club,'paid'))).data(),{receiptId:'legacy-stable',amount:250000,origin:'history'});
    await assert.rejects(pay(db,club,'paid-repeat','paid'),{code:'permission-denied'});
    await sdk.setDoc(receipt(db,club,'ordinary-write'),tuition);
    await pay(db,club,'regular-paid','regular',{tuitionMonth:'2026-12'});
    assert.equal((await get(profile(db,club,'regular'))).data().paidUntil,'2026-12');
    assert.equal((await get(receipt(db,club,'legacy-b-orphan'))).data().amount,250000);
    assert.equal((await get(receipt(db,club,'legacy-c-name'))).data().amount,250000);
    record('Ordinary malformed bundles and orphan references no longer stop the quarter, and explicitly different quarter stays outside');

    await assert.rejects(pay(db,club,'same-name-no-review','twin-a'),{code:'permission-denied'});
    await assert.rejects(pay(db,club,'same-name-bad-digest','twin-a',
        {review:{uid,digest:'a'.repeat(64)}}),{code:'permission-denied'});
    await assert.rejects(pay(db,club,'same-name-bad-user','twin-a',
        {review:{uid:privateUid,digest:ready.historyDigest}}),{code:'permission-denied'});
    assert.equal((await get(claim(db,club,'twin-a'))).exists(),false);
    assert.equal((await get(claim(db,club,'twin-b'))).exists(),false);
    assert.equal((await get(receipt(db,club,'same-name-no-review'))).exists(),false);
    await pay(db,club,'same-name-reviewed','twin-a',{review:{uid,digest:ready.historyDigest}});
    assert((await get(claim(db,club,'twin-a'))).exists());
    record('Individual linked history still requires the correct authenticated review and confirmed receipts reject a second charge');

    const unclear=await prepare(opaque,privateClub);
    assert.deepEqual(unclear.legacyReview.unassigned,['missing-owner-0','missing-owner-1','missing-owner-2']);
    assert.equal(unclear.incomplete,true);
    const race=await Promise.allSettled([
        pay(opaque,privateClub,'verified-a','regular',{tuitionMonth:'2027-01'}),
        pay(env.authenticatedContext(privateUid).firestore(),privateClub,'verified-b','regular',{tuitionMonth:'2027-01'}),
    ]);
    assert.equal(race.filter(item=>item.status==='fulfilled').length,1);
    const saved=(await get(claim(opaque,privateClub,'regular'))).data();
    assert.equal(Object.hasOwn((await get(receipt(opaque,privateClub,saved.receiptId))).data(),'examHistoryReview'),false);
    assert.equal((await get(profile(opaque,privateClub,'regular'))).data().paidUntil,'2027-01');
    for (const [i,date] of ['2026-05-30','2026-05-31','2026-06-03'].entries()) {
        assert.deepEqual((await get(receipt(opaque,privateClub,'missing-owner-'+i))).data(),
            {type:'Lệ phí thi',amount:300000,date,txMonth:date.slice(0,7)});
    }
    record('Three historical unassigned receipts stay intact and two normal charges produce only one atomic payment');

    for (const [use,original] of [[coach,'exam-coach'],[viewer,'exam-viewer'],[db,uid]]) {
        await assert.rejects(pay(use,privateClub,'role-'+original,'regular'),{code:'permission-denied'});
    }
    await assert.rejects(pay(previous,oldClub,'previous-no-review','regular'),{code:'permission-denied'});
    await pay(previous,oldClub,'previous-reviewed','regular',{review:{uid:oldUid,digest:'f'.repeat(64)}});
    assert((await get(claim(previous,oldClub,'regular'))).exists());
    record('The review stays tenant-scoped and also handles existing R11 per-profile holds');

    const noLedgerScan={...sdk,getDocsFromServer(){throw new Error('Verified quarter re-scan');}};
    const cached=await prepareExamQuarter({db,sdk:noLedgerScan,clubId:club,period:q,current:()=>true});
    assert.equal(cached.historyDigest,ready.historyDigest);
    const upcoming=await prepare(db,club,'2027-Q1');
    assert.deepEqual(upcoming.blockedProfiles,[]);
    assert.equal(upcoming.legacyReview,undefined);
    await pay(db,club,'new-quarter','regular',{period:'2027-Q1'});
    record('Readiness is reused without rescanning, and the next quarter collects independently');

    const proof={status:'PASS',cases};
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify(proof));
} finally {
    await env.cleanup();
}
