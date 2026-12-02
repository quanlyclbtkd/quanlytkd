import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { activateExamCollection, planExamActivation } from './activation.mjs';

const endpoint = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(endpoint || '', /^127\.0\.0\.1:\d+$/u);
const port = +endpoint.split(':')[1], projectId = 'demo-exam-collection-r9';
const rulePath = process.argv[2] || 'firestore.rules';
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port, rules: fs.readFileSync(rulePath, 'utf8') } });
const club = 'exam-native-r9', quarter = '2026-Q4', nextQuarter = '2027-Q1';
const profile = { status: 'active', belt: 'Đai vàng - Cấp 7', branch: 'CS1', tuitionFee: 500000 };
const base = { type: 'Lệ phí thi', amount: 300000, examAmount: 300000, examTitle: 'Thi Quý 4/2026',
    date: '2026-10-20', txMonth: '2026-10', timestamp: Date.UTC(2026, 9, 20), branch: 'CS1' };
const tx = (db, id, tenant = club) => sdk.doc(db, 'clubs', tenant, 'transactions', id);
const claim = (db, id, period = quarter, tenant = club) => sdk.doc(db, 'clubs', tenant, 'examObligations', period, 'participants', id);
const member = (db, id) => sdk.doc(db, 'clubs', club, 'profiles', id);
const cases = [];
const passed = (test, metrics = {}) => cases.push({ test, status: 'PASS', ...metrics });
const sdkDb = uid => env.authenticatedContext(uid, uid === 'r9-operator' ? { role: 'super_admin' } : {}).firestore();
const admin = sdkDb('r9-admin'), second = sdkDb('r9-admin-b'), operator = sdkDb('r9-operator');
const scope = { projectId, clubId: club, uid: 'r9-operator', fenceRevision: 'verified-r9-test' };

try {
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore(), batch = sdk.writeBatch(db);
        for (const [uid, role, clubId] of [['r9-admin','admin',club], ['r9-admin-b','owner',club], ['r9-viewer','viewer',club],
            ['r9-coach','coach',club], ['r9-other','admin','other-club']]) {
            batch.set(sdk.doc(db, 'users', uid), { role, clubId, status: 'active' });
        }
        for (const id of [club, 'other-club', 'needs-review']) batch.set(sdk.doc(db, 'clubs', id), { clubName: id });
        for (const id of ['history', 'new', 'race', 'mixed', 'missing-half', 'rollback']) {
            batch.set(member(db, id), { ...profile, memberId: 'member-' + id, displayName: id });
        }
        batch.set(tx(db, 'previous-october'), { ...base, studentId: 'member-history' });
        batch.set(tx(db, 'old-expense'), { type:'Chi phí kỳ thi', amount:100000, branch:'Chung', description:'Thuê sân',
            date:base.date, txMonth:base.txMonth, timestamp:base.timestamp });
        batch.set(tx(db, 'needs-identity', 'needs-review'), { ...base, studentName: 'Võ sinh trùng tên' });
        await batch.commit();
    });
    const before = (await sdk.getDocFromServer(tx(admin, 'previous-october'))).data();
    await assertFails(sdk.setDoc(tx(admin, 'locked-receipt'), { ...base, profileId: 'new' }));
    await assertFails(sdk.updateDoc(sdk.doc(admin, 'clubs', club), { examQuarterSealV1: { phase: 'active' } }));
    passed('A club admin cannot open a quarter or write an unguarded fee');
    const excludedScope = { ...scope, clubId: 'needs-review', fenceRevision: 'r9-needs-review' };
    const blocked = await planExamActivation({ db: operator, sdk, scope: excludedScope, periods: [quarter] });
    assert.equal(blocked.review.periods[quarter].issues.length, 1);
    await assert.rejects(activateExamCollection({ db: operator, sdk, scope: excludedScope, plan: blocked, approvedDigest: blocked.digest }), /Resolve historical/);
    assert.equal((await sdk.getDocFromServer(sdk.doc(operator, 'clubs', excludedScope.clubId))).data().examQuarterSealV1, undefined);
    passed('Name-only history blocks opening the affected quarter without writes');

    const plan = await planExamActivation({ db: operator, sdk, scope, periods: [quarter, nextQuarter] });
    assert.equal(plan.review.periods[quarter].obligations[0].profileId, 'history');
    await assert.rejects(activateExamCollection({ db: operator, sdk, scope, plan, approvedDigest: 'wrong' }), /Review digest/);
    const activation = await activateExamCollection({ db: operator, sdk, scope, plan, approvedDigest: plan.digest });
    assert.equal(activation.status, 'ACTIVE');
    assert.equal(activation.obligations, 1);
    assert.deepEqual((await sdk.getDocFromServer(tx(admin, 'previous-october'))).data(), { ...before, examPeriod: quarter });
    assert.equal((await sdk.getDocFromServer(claim(admin, 'history'))).data().receiptId, 'previous-october');
    assert.equal((await activateExamCollection({ db: operator, sdk, scope, plan, approvedDigest: plan.digest })).status, 'ALREADY_ACTIVE');
    passed('Verified legacy alias was registered without changing financial fields', activation);

    const guarded = (id, period = quarter, extra = {}) => ({ ...base, profileId: id, examPeriod: period,
        examWriteRevision: scope.fenceRevision, ...extra });
    const prepare = (db, receiptId, profileId, period = quarter, extra = {}) => {
        const batch = sdk.writeBatch(db);
        batch.set(tx(db, receiptId), guarded(profileId, period, extra));
        batch.set(claim(db, profileId, period), { receiptId, amount: 300000, origin: 'payment' });
        return batch;
    };
    await assertFails(sdk.setDoc(tx(admin, 'receipt-alone'), guarded('missing-half')));
    await assertFails(sdk.setDoc(claim(admin, 'missing-half'), { receiptId: 'absent', amount: 300000, origin: 'payment' }));
    await assertFails(prepare(admin, 'wrong-revision', 'missing-half', quarter, { examWriteRevision: 'wrong' }).commit());
    await assertFails(prepare(admin, 'wrong-quarter', 'missing-half', '2027-Q2').commit());
    await assertFails(prepare(admin, 'legacy-duplicate', 'history').commit());
    await assertFails(sdk.deleteDoc(tx(admin, 'previous-october')));
    assert.equal((await sdk.getDocFromServer(claim(admin, 'missing-half'))).exists(), false);
    passed('Paired write, quarter revision and historical duplicate controls');

    for (const actor of ['r9-viewer', 'r9-coach', 'r9-other']) {
        const db = sdkDb(actor);
        await assertFails(prepare(db, 'denied-' + actor, 'missing-half').commit());
    }
    passed('Viewer, Coach and other club are denied');

    const attempts = await Promise.allSettled([
        prepare(admin, 'race-left', 'race').commit(), prepare(second, 'race-right', 'race').commit(),
    ]);
    assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
    const winning = (await sdk.getDocFromServer(claim(admin, 'race'))).data().receiptId;
    const losing = winning === 'race-left' ? 'race-right' : 'race-left';
    assert.equal((await sdk.getDocFromServer(tx(admin, losing))).exists(), false);
    await prepare(admin, 'race-next-quarter', 'race', nextQuarter, { examTitle: 'Thi Quý 1/2027' }).commit();
    assert.equal((await sdk.getDocFromServer(claim(admin, 'race', nextQuarter))).data().receiptId, 'race-next-quarter');
    passed('Two independent clients produced one fee in one quarter; next quarter accepts a new fee');

    const rejected = prepare(admin, 'with-failing-effect', 'rollback');
    rejected.update(member(admin, 'missing-profile'), { paidUntil: '2026-12' });
    await assert.rejects(rejected.commit());
    assert.equal((await sdk.getDocFromServer(tx(admin, 'with-failing-effect'))).exists(), false);
    assert.equal((await sdk.getDocFromServer(claim(admin, 'rollback'))).exists(), false);

    const mixed = prepare(admin, 'exam-mixed', 'mixed', quarter, { type: 'Học phí', amount: 850000, tuitionAmount: 500000,
        components: [{ kind: 'tuition', amount: 500000, month: '2026-12' }, { kind: 'exam', amount: 300000, examTitle: base.examTitle },
            { kind: 'other', amount: 50000 }] });
    mixed.update(member(admin, 'mixed'), { paidUntil: '2026-12', paidMonths: sdk.arrayUnion('2026-12') });
    await mixed.commit();
    const mixedReceipt = (await sdk.getDocFromServer(tx(admin, 'exam-mixed'))).data();
    assert.deepEqual(mixedReceipt.components.map(row => row.amount), [500000, 300000, 50000]);
    assert.deepEqual((await sdk.getDocFromServer(member(admin, 'mixed'))).data().paidMonths, ['2026-12']);
    passed('Mixed tuition posted atomically; a failing secondary effect left no fee or claim');

    const plain = [
        ['plain-tuition', { type: 'Học phí', amount: 200000 }],
        ['plain-bundle', { type: 'Học phí', examAmount: 0, examTitle: '', examTargetBelt:'', amount: 200000, components:[{kind:'tuition',amount:200000}] }],
        ['exam-expense-current', { type: 'Chi phí kỳ thi', amount: 35000, txMonth: '2026-12', branch: 'Chung' }],
        ['plain-inventory', { type: 'Thu Võ phục', amount: 200000 }],
    ];
    for (const [id, data] of plain) {
        await sdk.setDoc(tx(admin, id), data);
        await sdk.updateDoc(tx(admin, id), { description: id });
    }
    passed('Existing tuition, combined tuition, exam expense and inventory write compatibility');

    const proof = { status: 'PASS', cases };
    if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(proof, null, 2) + '\n');
    console.log(JSON.stringify(proof));
} finally { await env.cleanup(); }
