import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createExamActivation } from '../../js/services/examQuarterActivation.js';

const [output, olderRules] = process.argv.slice(2);
assert(output && /^127\.0\.0\.1:\d+$/u.test(process.env.FIRESTORE_EMULATOR_HOST || ''));
const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
const env = await initializeTestEnvironment({
    projectId: 'demo-exam-activation-r10',
    firestore: { host, port: Number(port), rules: fs.readFileSync('firestore.rules', 'utf8') },
});
const uid = 'verified-super-admin';
const db = env.authenticatedContext(uid, { role: 'super_admin' }).firestore();
const admin = env.authenticatedContext('exam-admin').firestore();
const q = '2026-Q4';
const cases = [];
const record = (test, fields = {}) => cases.push({ test, status: 'PASS', ...fields });
const club = (id, use = db) => sdk.doc(use, 'clubs', id);
const receipt = (id, receiptId = 'exam', use = db) => sdk.doc(use, 'clubs', id, 'transactions', receiptId);
const claim = (id, profile = 'p-1', use = db) => sdk.doc(use, 'clubs', id, 'examObligations', q, 'participants', profile);
const historical = { type:'Lệ phí thi', amount:250000, studentId:'OLD-ID', examTitle:'Thi Quý 4/2026',
    date:'2026-10-25', txMonth:'2026-10', timestamp:Date.UTC(2026,9,25), memoSavedAt:sdk.Timestamp.fromMillis(Date.UTC(2026,9,25)),
    studentName:'Demo Profile', branch:'CS1', currentBeltAtPayment:'Đai vàng - Cấp 7', examTargetBelt:'Đai xanh lá - Cấp 6' };
const activation = (id, options = {}) => createExamActivation({
    db, sdk, current: () => true, clubId:id, scope:{uid}, ...options,
});
async function seed(id, rows = {exam:historical}, authority = null, context = env) {
    return context.withSecurityRulesDisabled(async test => {
        const root = test.firestore();
        const batch = sdk.writeBatch(root);
        batch.set(club(id, root), {
            clubName:'Synthetic ' + id, accountStatus:'active', expiryDate:'2030-12-31',
            ...(authority ? {examQuarterSealV1:authority} : {}),
        });
        batch.set(sdk.doc(root, 'clubs', id, 'profiles', 'p-1'), {profileId:'p-1',memberId:'OLD-ID',displayName:'Demo Profile',status:'active'});
        for (const [rid, row] of Object.entries(rows)) batch.set(receipt(id, rid, root), row);
        await batch.commit();
    });
}

try {
    await env.withSecurityRulesDisabled(async test => {
        await sdk.setDoc(sdk.doc(test.firestore(),'users','exam-admin'), { role:'admin',clubId:'standard',status:'active' });
    });
    const tuition = { type:'Học phí', amount:500000, date:'2026-10-25', txMonth:'2026-10' };
    await seed('standard',{exam:historical, tuition});
    await assert.rejects(activation('standard',{db:admin,scope:{uid:'exam-admin'}}).review(q), {code:'exam/rules-required'});
    const standard = activation('standard');
    const plan = await standard.review(q);
    assert.equal(plan.state,'REVIEWED');
    assert.deepEqual(plan.detail.obligations,[{profileId:'p-1',receiptId:'exam',amount:250000}]);
    assert.equal((await sdk.getDocFromServer(club('standard'))).data().examQuarterSealV1,undefined);
    assert.equal((await sdk.getDocFromServer(claim('standard'))).exists(),false);
    assert.equal((await standard.activate(plan)).state,'OPEN');
    assert.deepEqual((await sdk.getDocFromServer(receipt('standard'))).data(), {...historical, examPeriod:q});
    assert.deepEqual((await sdk.getDocFromServer(receipt('standard','tuition'))).data(),tuition);
    assert.deepEqual((await sdk.getDocFromServer(claim('standard'))).data(),{receiptId:'exam',amount:250000,origin:'history'});
    assert.deepEqual(await standard.review(q),{state:'OPEN', period:q});
    const other = await standard.review('2027-Q1');
    assert.equal((await standard.activate(other)).state,'OPEN');
    const after = await sdk.getDocFromServer(club('standard'));
    assert.deepEqual(Object.keys(after.data().examQuarterSealV1.periods).sort(),[q,'2027-Q1']);
    record('Role scope, read-only inventory, explicit activation, old IDs and additional quarter');

    await seed('ambiguous',{unknown:{...historical,studentId:'',studentName:'Name without ID'}});
    const ambiguous = await activation('ambiguous').review(q);
    assert.equal(ambiguous.state,'ISSUES');
    assert.deepEqual(ambiguous.detail.issues.map(({docId,status})=>[docId,status]),[['unknown','AMBIGUOUS_PARTICIPANT']]);
    await assert.rejects(activation('ambiguous').activate(ambiguous),{code:'exam/history-changed'});
    assert.equal((await sdk.getDocFromServer(club('ambiguous'))).data().examQuarterSealV1,undefined);
    record('Unidentified history is displayed and prevents activation without writes');

    await seed('changed');
    const pending = await activation('changed').review(q);
    await sdk.setDoc(receipt('changed','ordinary'),tuition);
    await assert.rejects(activation('changed').activate(pending),{code:'exam/history-changed'});
    assert.equal((await sdk.getDocFromServer(club('changed'))).data().examQuarterSealV1,undefined);
    assert.equal((await sdk.getDocFromServer(receipt('changed'))).data().examPeriod,undefined);
    record('Changed ledger after review restores the previous state without marking receipts as reviewed');

    await seed('interrupted');
    const interrupted = await activation('interrupted').review(q);
    let activeSession = true;
    const stop = activation('interrupted',{
        current:()=>activeSession,
        onProgress:text=>{if (text==='Đang lưu khóa chống thu trùng…') activeSession=false;},
    });
    await assert.rejects(stop.activate(interrupted),{code:'exam/session-changed'});
    assert.equal((await sdk.getDocFromServer(club('interrupted'))).data().examQuarterSealV1.phase,'normalizing');
    assert.equal((await sdk.getDocFromServer(receipt('interrupted'))).data().examPeriod,q);
    const reopened = activation('interrupted');
    const resume = await reopened.review(q);
    assert.equal(resume.resume,true);
    assert.equal(resume.sourceDigest,interrupted.sourceDigest);
    assert.equal((await reopened.activate(resume)).state,'OPEN');
    assert.equal((await sdk.getDocFromServer(claim('interrupted'))).data().amount,250000);
    record('Interrupted metadata reconciliation resumes from the browser under the same identity');

    const principal = 'principal-super-admin';
    await seed('multi-claim', {});
    await env.withSecurityRulesDisabled(async test => {
        const privileged = test.firestore();
        const batch = sdk.writeBatch(privileged);
        batch.set(sdk.doc(privileged,'super_admins',principal),{enabled:true});
        for (let index=1; index<=12; index++) {
            batch.set(sdk.doc(privileged,'clubs','multi-claim','profiles','profile-'+index), {displayName:'Demo '+index});
            batch.set(receipt('multi-claim','history-'+index,privileged), {...historical,studentId:'profile-'+index});
        }
        await batch.commit();
    });
    const bulk = activation('multi-claim',{db:env.authenticatedContext(principal).firestore(), scope:{uid:principal}});
    const many = await bulk.review(q);
    assert.equal(many.detail.obligations.length,12);
    assert.equal((await bulk.activate(many)).state,'OPEN');
    for (let index=1; index<=12; index++) {
        const saved = await sdk.getDocFromServer(claim('multi-claim','profile-'+index));
        assert.equal(saved.data().receiptId,'history-'+index);
    }
    record('Twelve historical claims use bounded batches with a canonical SuperAdmin principal');

    if (olderRules) {
        const older = await initializeTestEnvironment({ projectId: 'demo-exam-activation-old-rules',
            firestore: { host, port:Number(port), rules:fs.readFileSync(olderRules,'utf8') } });
        try {
            await seed('old-rules', {exam:historical}, null, older);
            const oldDb = older.authenticatedContext(uid, { role:'super_admin' }).firestore();
            await assert.rejects(activation('old-rules',{db:oldDb}).review(q),{code:'exam/rules-required'});
            assert.equal((await sdk.getDocFromServer(club('old-rules',oldDb))).data().examQuarterSealV1,undefined);
            record('An older incompatible Rules release is detected before updating the club');
        } finally { await older.cleanup(); }
    }
    const proof={status:'PASS',cases};
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    console.log(JSON.stringify(proof));
} finally {
    await env.cleanup();
}
