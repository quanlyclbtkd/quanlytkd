import assert from 'node:assert/strict';
import { hash } from '../exam-period-normalization-r3/inventory.mjs';
import { isExamPeriod } from '../exam-period-normalization-r3/period.mjs';

const terminal = entry => entry.status === 'NON_EXAM' || entry.status === 'RESOLVED'
    || (entry.status === 'CANCELLED' && !!entry.period && !entry.reason);

/** Create review records from stable IDs. An unresolved record without a quarter blocks every certified quarter. */
export function reviewExamHistory(report, requestedPeriods) {
    assert.equal(report.digest, hash(Object.fromEntries(Object.entries(report).filter(([name]) => name !== 'digest'))));
    const periods = [...new Set(requestedPeriods)].sort();
    assert(periods.length && periods.every(isExamPeriod), 'At least one exact period is required');
    const unresolved = report.rows.filter(entry => !terminal(entry));
    const decisions = Object.fromEntries(periods.map(period => {
        const issues = unresolved.filter(row => !row.period || row.period === period);
        const retained = report.rows.filter(row => row.period === period && terminal(row));
        const obligations = retained.filter(row => row.status === 'RESOLVED' && row.kind === 'PAYMENT')
            .map(row => ({ profileId: row.profileDocId, receiptId: row.docId, amount: row.examAmount }));
        return [period, { issues, obligations,
            verifiedReceiptIds: retained.map(row => row.docId).sort() }];
    }));
    return { inventoryDigest: report.digest, unresolved, periods: decisions };
}

/** Compare two inventories after applying a known metadata-only plan. */
export function verifyNormalizedHistory(before, plan, after) {
    assert(before.profiles.complete && before.transactions.complete && after.profiles.complete && after.transactions.complete);
    assert.deepEqual(after.scope, before.scope);
    assert.deepEqual(after.profiles.rows, before.profiles.rows, 'Profile identity changed during inventory');
    const planned = new Map(plan.plan.map(item => [item.docId, item]));
    const current = new Map(after.transactions.rows.map(entry => [entry.docId, entry]));
    assert.equal(current.size, before.transactions.rows.length, 'Transaction set changed during inventory');
    for (const original of before.transactions.rows) {
        const row = current.get(original.docId);
        assert(row && original.invariantDigest === row.invariantDigest, 'Financial source changed: ' + original.docId);
        if (planned.has(original.docId)) assert.equal(row.fields.examPeriod, planned.get(original.docId).examPeriod, original.docId);
        else assert.equal(row.fullDigest, original.fullDigest, 'Unexpected metadata change: ' + original.docId);
    }
    return { financialDelta: 0, normalized: planned.size, profileCount: after.profiles.rows.length, transactionCount: current.size };
}
