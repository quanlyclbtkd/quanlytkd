import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { prepareExamQuarter } from '../../js/services/examQuarterAutoPrepare.js';

const output = process.argv[2];
const endpoint = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '');
assert(output && endpoint);
const env = await initializeTestEnvironment({ projectId: 'demo-exam-auto-r11',
    firestore: { host:'127.0.0.1', port:Number(endpoint[1]), rules:fs.readFileSync('firestore.rules','utf8') } });
const q='2026-Q4', next='2027-Q1', protocol='automatic-quarter-v1';
const before = { type:'Lệ phí thi', amount:250000, studentId:'OLD-ID', examTitle:'Thi Quý IV/2026',
    date:'2026-10-21', txMonth:'2026-10', timestamp:Date.UTC(2026,9,21), savedAt:sdk.Timestamp.fromMillis(Date.UTC(2026,9,21)),
    branch:'CS1', profileName:'Demo Old' };
const validClub = { clubName:'Demo', examEnabled:true, accountStatus:'active', expiryDate:'2030-12-31' };
const tuition = {type:'Học phí',amount:500000,txMonth:'2026-12',date:'2026-12-02'};
const cases=[];
const result = (test, details = {}) => cases.push({ test, status:'PASS', ...details });
const doc = (db, id, ...path) => sdk.doc(db, 'clubs', id, ...path);
const quarter = (db, id, period=q) => doc(db,id,'examObligations',period);
const claim = (db, id, profile, period=q) => doc(db,id,'examObligations',period,'participants',profile);
const receipt = (db,id,key) => doc(db,id,'transactions',key);
const admin = id => env.authenticatedContext('admin-'+id).firestore();
const get = ref => sdk.getDocFromServer(ref);
const prepare = (db,id,period=q,current=()=>true) => prepareExamQuarter({db,sdk,clubId:id,period,current});
const newFee = (profile,period,revision=protocol) => ({
    type:'Lệ phí thi',amount:300000,examAmount:300000,examPeriod:period,examWriteRevision:revision,profileId:profile,
    date:'2026-12-02',txMonth:'2026-12',examTitle:'demo',branch:'CS1',
});

async function pay(db, id, receiptId, profile, period=q, revision=protocol, withTuition=false) {
    const batch=sdk.writeBatch(db);
    batch.set(receipt(db,id,receiptId),newFee(profile,period,revision));
    batch.set(claim(db,id,profile,period),{receiptId,amount:300000,origin:'payment'});
    if (withTuition) batch.update(doc(db,id,'profiles',profile),{paidUntil:'2027-01'});
    return batch.commit();
}

try {
    const clubs = Array.from({length:12}, (_,i)=>'club-'+(i+1));
    await env.withSecurityRulesDisabled(async context => {
        const db=context.firestore(), batch=sdk.writeBatch(db);
        for (const id of clubs) {
            batch.set(doc(db,id),validClub);
            batch.set(sdk.doc(db,'users','admin-'+id),{role:id==='club-12'?'owner':'admin',clubId:id,status:'active'});
            batch.set(doc(db,id,'profiles','legacy'),{memberId:'OLD-ID',displayName:'Demo Old',status:'active'});
            batch.set(doc(db,id,'profiles','new'),{displayName:'Demo New',status:'active',paidUntil:'2026-11'});
            batch.set(receipt(db,id,'old'),before);
            batch.set(receipt(db,id,'ordinary'),tuition);
        }
        for (const [uid,role] of [['viewer','viewer'],['coach','coach']]) {
            batch.set(sdk.doc(db,'users',uid),{role,clubId:'club-1',status:'active',coachBranch:'CS1'});
        }
        batch.set(doc(db,'club-11','profiles','other'),{memberId:'OTHER-ID',displayName:'Demo Other',status:'active'});
        batch.set(receipt(db,'club-11','uncertain'),{...before,studentId:'OTHER-ID',examTitle:'Thi thăng cấp cũ'});
        batch.set(doc(db,'club-10','profiles','other'),{memberId:'OTHER-ID',displayName:'Demo Other',status:'active'});
        batch.set(receipt(db,'club-10','dupe'),{...before,amount:260000});
        batch.update(doc(db,'club-12'),{examQuarterSealV1:{phase:'sealed-read-only',revision:'legacy-read',periods:{[q]:{documents:1,unresolved:0}}}});
        await batch.commit();
    });
    const db=admin('club-1');
    await assert.rejects(pay(db,'club-1','premature','new'),{code:'permission-denied'});
    await assert.rejects(sdk.setDoc(receipt(db,'club-1','unpaired'),newFee('new',q)),{code:'permission-denied'});
    assert.equal((await get(receipt(db,'club-1','premature'))).exists(),false);
    await sdk.setDoc(receipt(db,'club-1','tuition-during-first-use'),tuition);
    const ready=await prepare(db,'club-1');
    assert.equal(ready.revision,protocol);
    assert.deepEqual((await get(receipt(db,'club-1','old'))).data(),{...before,examPeriod:q});
    assert.deepEqual((await get(claim(db,'club-1','legacy'))).data(),{receiptId:'old',amount:250000,origin:'history'});
    await assert.rejects(pay(db,'club-1','repeat-old','legacy',q,protocol,true),{code:'permission-denied'});
    assert.equal((await get(receipt(db,'club-1','repeat-old'))).exists(),false);
    assert.deepEqual((await get(receipt(db,'club-1','ordinary'))).data(),tuition);
    result('An ordinary club Admin prepares automatically and protects a historical payment');

    for (const [use,club] of [[env.authenticatedContext('viewer').firestore(),'club-1'],
         [env.authenticatedContext('coach').firestore(),'club-1'],[db,'club-2']]) {
        await assert.rejects(sdk.setDoc(quarter(use,club,next),
            {schema:protocol,historyDigest:'a'.repeat(64),blockedProfiles:[],incomplete:false}),{code:'permission-denied'});
        await assert.rejects(pay(use,club,'forbidden','new'),{code:'permission-denied'});
    }
    await assert.rejects(sdk.updateDoc(doc(db,'club-1'),{examQuarterSealV1:{phase:'active'}}),{code:'permission-denied'});
    result('Viewer, Coach and other-club Admin cannot prepare or collect');

    const outcomes=await Promise.allSettled([pay(db,'club-1','same-1','new',q,protocol,true),
        pay(admin('club-1'),'club-1','same-2','new',q,protocol,true)]);
    assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);
    assert.equal((await get(doc(db,'club-1','profiles','new'))).data().paidUntil,'2027-01');
    await prepare(db,'club-1',next);
    await pay(db,'club-1','quarter-1','new',next);
    assert((await get(claim(db,'club-1','new',next))).exists());
    result('Two devices collect one payment in the same quarter and can collect in the next quarter');

    for (const id of clubs.slice(1,10)) {
        const sameClub = admin(id);
        if (id === 'club-2') {
            const dual = await Promise.all([prepare(sameClub,id),prepare(admin(id),id)]);
            assert.equal(dual[0].historyDigest,dual[1].historyDigest);
        }
        if (id === 'club-3') {
            let attempts = 0;
            const interrupted = {...sdk, runTransaction: (...args) => {
                if (++attempts === 2) throw Object.assign(new Error('Demo lost connection'),{code:'unavailable'});
                return sdk.runTransaction(...args);
            }};
            await assert.rejects(prepareExamQuarter({db:sameClub,sdk:interrupted,clubId:id,period:q,current:()=>true}),
                {code:'unavailable'});
            assert.equal((await get(quarter(sameClub,id))).exists(),false);
            assert.deepEqual((await get(receipt(sameClub,id,'old'))).data(),{...before,examPeriod:q});
            assert.equal((await get(claim(sameClub,id,'legacy'))).exists(),false);
        }
        const state = await prepare(sameClub,id);
        assert.equal(state.revision,protocol);
        await pay(sameClub,id,'paid','new');
    }
    const unresolved=admin('club-11');
    const partial=await prepare(unresolved,'club-11');
    assert.deepEqual(partial.blockedProfiles,['other']);
    await assert.rejects(pay(unresolved,'club-11','unsafe','other'),{code:'permission-denied'});
    await pay(unresolved,'club-11','good','new');
    const oldSeal=admin('club-12');
    await sdk.setDoc(receipt(oldSeal,'club-12','tuition'),tuition);
    await prepare(oldSeal,'club-12');
    await pay(oldSeal,'club-12','paid','new');
    result('Twelve independent clubs including Owner and old read-only seal collect without SuperAdmin',{clubs:12});
    result('Duplicate old receipts keep both amounts and an unverified participant does not block another student');

    await assert.rejects(sdk.updateDoc(quarter(db,'club-1'),{historyDigest:'b'.repeat(64)}),{code:'permission-denied'});
    await assert.rejects(sdk.updateDoc(receipt(db,'club-1','old'),{amount:1}),{code:'permission-denied'});
    await assert.rejects(sdk.deleteDoc(claim(db,'club-1','new')),{code:'permission-denied'});
    const noLedgerScan = {...sdk,getDocsFromServer() { throw new Error('Verified quarter must not scan again'); }};
    const reused = await prepareExamQuarter({db,sdk:noLedgerScan,clubId:'club-1',period:q,current:()=>true});
    assert.equal(reused.historyDigest,ready.historyDigest);
    await assert.rejects(prepare(db,'club-1','2027-Q2',()=>false),{code:'finance/write-context-stale'});
    result('Prepared quarters reuse coverage, concurrent preparation converges and interrupted history writes resume');

    const proof={status:'PASS',cases};
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify(proof));
} finally {
    await env.cleanup();
}
