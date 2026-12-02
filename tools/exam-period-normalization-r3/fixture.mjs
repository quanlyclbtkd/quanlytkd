import assert from 'node:assert/strict';
import { buildInventory } from './inventory.mjs';
import { isExamPeriod, quarterFromMonth, resolveExamPeriod, validDateMonth } from './period.mjs';

const title = 'Thi Quý 4/2026', quarter = '2026-Q4';
for (const examTitle of [title, 'Thi Quý 4 2026', 'Thi Quý  4 2026', 'Quý IV/2026', title.normalize('NFD')]) {
    assert.equal(resolveExamPeriod({ examTitle, date: '2027-01-05', txMonth: '2026-09' }, 'PAYMENT').periodKey, quarter);
}
for (const month of ['2026-10', '2026-11', '2026-12']) assert.equal(quarterFromMonth(month).periodKey, quarter);
assert.equal(quarterFromMonth('2027-01').periodKey, '2027-Q1');
assert.equal(quarterFromMonth('2026-13').periodKey, null);
assert.equal(isExamPeriod('0000-Q4'), false);
assert.equal(isExamPeriod('2026-Q4\n'), false);
assert.equal(validDateMonth('2000-02-29'), '2000-02');
assert.equal(validDateMonth('1900-02-29'), null);
assert.equal(validDateMonth('2026-09-31'), null);
assert.equal(resolveExamPeriod({ examTitle: title, examPeriod: '2027-Q1' }, 'PAYMENT').status, 'UNKNOWN');
assert.equal(resolveExamPeriod({ examPeriod: quarter, packageMonths: ['2026-12'] }, 'PAYMENT').status, 'UNKNOWN');
const tx = (docId, profileId, extra = {}) => ({
    docId, fullDigest: 'fixture-shape:' + docId, invariantDigest: 'fixture-financials:' + docId,
    fields: { id: 'irrelevant-in-data-id', type: 'Lệ phí thi', amount: 250000, examTitle: title, profileId, ...extra },
});
const profiles = [
    { docId: 'alpha', fields: { memberID: 'M-1' } },
    { docId: 'bravo', fields: { memberID: 'M-2' } },
    { docId: 'charlie', fields: {} },
];
const records = [
    tx('row-1', 'alpha'), tx('row-2', 'bravo'), tx('row-3', 'charlie'), tx('row-4', 'charlie'),
    tx('row-5', 'deleted'), tx('row-6', 'alpha', { examTitle: 'kỳ thi nội bộ' }),
    tx('row-7', 'alpha', { examPaidCancelled: true, examAmount: 0, type: 'Học phí' }),
    tx('row-8', 'alpha', { type: 'Thu khác', examTitle: undefined }),
];
const scope = { projectId: 'demo-test', clubId: 'fixture', uid: 'operator' };
const report = buildInventory(scope, profiles, records);
assert.deepEqual(report.plan.map(row => row.docId), ['row-1','row-2','row-7']);
assert.deepEqual(report.rows.map(row => row.status), [
    'RESOLVED', 'RESOLVED', 'DUPLICATE_PAYMENT', 'DUPLICATE_PAYMENT', 'ORPHAN_PROFILE',
    'AMBIGUOUS_PERIOD', 'CANCELLED', 'NON_EXAM',
]);
assert.equal(buildInventory(scope, profiles, records.toReversed()).digest, report.digest);
console.log(JSON.stringify({ status: 'PASS', fixture: 'legacy period and deterministic field-only plan', rows: report.rows.length }));
