import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { financialTransactionReferences } from '../../js/core/examFinancialDocument.js';
import { computeClubStatsCache } from '../../js/core/clubStatsAutoCache.js';
import { FinanceService } from '../../js/services/finance.service.js';
import { getTxAllocatedAmountForMonth } from '../../js/utils/monthlyHelpers.js';

const port = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1];
const output = process.argv[2];
assert(port && output, 'Synthetic emulator and output are required');
const projectId = 'demo-exam-allocation-r14-r81';
const uid = 'allocation-admin';
const clubId = 'synthetic-allocation';
const months = ['2026-11', '2026-12'];
const env = await initializeTestEnvironment({ projectId,
    firestore: { host: '127.0.0.1', port: Number(port), rules: fs.readFileSync('firestore.rules', 'utf8') } });
const admin = env.authenticatedContext(uid).firestore();
const root = db => sdk.doc(db, 'clubs', clubId);
const receipt = (db, id) => sdk.doc(root(db), 'transactions', id);
const refs = financialTransactionReferences(sdk);
const scalar = { type: 'Học phí', amount: 50000, date: '2026-12-01', txMonth: '2026-12', paymentMonth: '2026-11', branch: 'CS1' };
globalThis.document = { getElementById: () => null };
globalThis.window = { userRole: 'admin', __verifiedAuthContextState: { clubId, uid, role: 'admin',
    generation: 1, sessionEpoch: 1, authGeneration: 1, ready: true },
    __store: { clubId, db: admin, auth: { currentUser: { uid } }, selectedMonth: '2026-12',
        colRef: refs.collection(root(admin), 'transactions'), clubConfig: { canonicalTransactionReadMonths: months },
        profiles: { synthetic: { status: 'active', branch: 'CS1' } }, transactions: [], allTransactions: [] },
    _fb_init: { ...sdk, ...refs },
};
vm.runInThisContext(fs.readFileSync('js/core/transactionCanonicalBoundary.js', 'utf8'));

try {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context => {
        const db = context.firestore();
        await sdk.setDoc(root(db), { accountStatus: 'active', clubName: 'Synthetic R81 club' });
        await sdk.setDoc(sdk.doc(db, 'users', uid), { clubId, role: 'admin', status: 'active' });
    });

    const id = await FinanceService.addTransaction(scalar);
    const wire = (await sdk.getDocFromServer(receipt(admin, id))).data();
    assert.equal(wire.financialSchemaR14, 'typed-payment-parts-v2');
    assert.equal(wire.amount, 50000);
    assert.equal(wire.paymentMonth, '2026-11');
    assert.equal(wire.txMonth, '2026-12');
    assert.deepEqual(wire.accountingMonths, months);
    assert.equal(Object.hasOwn(wire, 'packageMonths'), false);
    const observations = [];
    for (const month of months) {
        const source = await FinanceService.getCompleteMonthEvidence({ month, reason: 'synthetic-allocation-native' });
        assert.equal(source.serverComplete, true);
        assert.equal(source.context.readMode, 'canonical');
        const selected = source.rows.filter(row => row.id === id);
        assert.equal(selected.length, 1);
        window.__store.transactions = selected;
        observations.push({ month, income: getTxAllocatedAmountForMonth(selected[0], month),
            cashCache: computeClubStatsCache(month).monthlyIncome, pages: source.pageCount });
    }
    assert.deepEqual(observations, [
        { month: '2026-11', income: 50000, cashCache: 0, pages: 1 },
        { month: '2026-12', income: 0, cashCache: 50000, pages: 1 },
    ]);

    // Seed an existing bad historical document solely to exercise server-backed readers.
    const historical = 'synthetic-history-existing';
    await env.withSecurityRulesDisabled(async context => {
        await sdk.setDoc(receipt(context.firestore(), historical), { ...wire, paymentMonth: '2026-13' });
    });
    const review = await FinanceService.getCompleteMonthEvidence({ month: '2026-12', reason: 'synthetic-allocation-native-review' });
    assert.equal(review.serverComplete, false);
    const flagged = review.rows.find(row => row.id === historical);
    assert.equal(flagged.financialIntegrityR14.code, 'INVALID_RECEIPT_PAYMENT_MONTH');
    assert.equal(flagged.financialIntegrityR14.recordedAmount, 50000);
    assert.equal(flagged.financialIntegrityR14.recordedPaymentMonth, '2026-13');
    assert(review.rows.some(row => row.id === id && row.amount === 50000));
    window.__store.transactions = review.rows;
    const members = computeClubStatsCache('2026-12');
    assert.equal(members.activeCount, 1);
    assert.equal(members.monthlyIncome, 50000);
    fs.writeFileSync(output, JSON.stringify({ status: 'PASS', projectId, persistedAmount: wire.amount,
        scopes: observations, invalidHistory: { code: flagged.financialIntegrityR14.code, recordedAmount: 50000,
            serverComplete: review.serverComplete, activeMembers: members.activeCount }, syntheticHistoricalSeed: true }, null, 2) + '\n');
} finally {
    await env.cleanup();
}
