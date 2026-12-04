import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';
import { prepareExamQuarter } from '../../js/services/examQuarterAutoPrepare.js';

const port = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1];
const output = process.argv[2];
assert(port && output, 'Use the local Firestore Emulator and supply a proof file path');
const projectId = 'demo-exam-participant-r14';
const env = await initializeTestEnvironment({ projectId, firestore: {
    host: '127.0.0.1', port: Number(port), rules: fs.readFileSync('firestore.rules', 'utf8'),
} });
const tenant = 'identity-demo';
const uid = 'identity-demo-admin';
const q = '2026-Q4';
const db = env.authenticatedContext(uid).firestore();
const club = client => sdk.doc(client, 'clubs', tenant);
const profiles = client => sdk.collection(club(client), 'profiles');
const receipts = client => sdk.collection(club(client), 'transactions');
const claim = id => sdk.doc(club(db), 'examObligations', q, 'participants', id);
const part = { displayName: 'Võ sinh thử nghiệm', memberId: 'shared-code', status: 'active' };
const legacy = { type: 'Lệ phí thi', amount: 250000, examTitle: 'Thi Quý 4/2026',
    date: '2026-11-10', txMonth: '2026-11', branch: 'CS1' };

try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context => {
        const local = context.firestore();
        const batch = sdk.writeBatch(local);
        batch.set(club(local), { clubName: 'Demo Identity', examEnabled: true, accountStatus: 'active' });
        batch.set(sdk.doc(local, 'users', uid), { role: 'admin', clubId: tenant, status: 'active' });
        batch.set(sdk.doc(profiles(local), 'actual-profile'), part);
        batch.set(sdk.doc(profiles(local), 'shared-profile'), part);
        batch.set(sdk.doc(receipts(local), 'physical-receipt'), { ...legacy, id: 'payload-receipt', profileId: 'actual-profile', memberId: part.memberId });
        batch.set(sdk.doc(receipts(local), 'name-only-receipt'), { ...legacy, amount: 180000, studentName: part.displayName });
        await batch.commit();
    });

    await prepareExamQuarter({ db, sdk, clubId: tenant, period: q, current: () => true });
    const raw = await sdk.getDocFromServer(sdk.doc(receipts(db), 'physical-receipt'));
    assert.equal(raw.data().amount, 250000);
    assert.equal(raw.data().id, 'payload-receipt');
    assert.equal(raw.data().examPeriod, q);
    const confirmed = (await sdk.getDocFromServer(claim('actual-profile'))).data();
    assert.deepEqual(confirmed, { receiptId: raw.id, amount: 250000, origin: 'history' });
    assert.equal((await sdk.getDocFromServer(claim('shared-profile'))).exists(), false);

    const profileRows = await sdk.getDocsFromServer(profiles(db));
    const txRows = await sdk.getDocsFromServer(sdk.query(receipts(db), sdk.where('examPeriod', '==', q)));
    const ledger = buildExamQuarterLedger(q, txRows.docs.map(doc => ({ ...doc.data(), id: doc.id })), {
        profiles: Object.fromEntries(profileRows.docs.map(doc => [doc.id, doc.data()])),
    });
    assert.equal(ledger.byProfile['actual-profile'].id, confirmed.receiptId);
    assert.equal(ledger.byProfile['shared-profile'], undefined);
    assert.equal(ledger.count, 1);
    assert.equal(ledger.revenue, 430000);
    assert(ledger.issues.some(row => row.id === 'name-only-receipt'));

    const result = { status: 'PASS', projectId, contract: 'R13 rules / R14-R1 G1 participant identity',
        actualClaim: confirmed, rosterCount: ledger.count, cashTotal: ledger.revenue,
        unassignedCash: 180000, profileWithOnlySharedAliasMarkedPaid: false };
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result));
} finally {
    await env.cleanup();
}
