import assert from 'node:assert/strict';
import { quarterFromMonth, resolveExamPeriod } from '../../js/core/examPeriod.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';

const q = '2026-Q4';
for (const m of ['2026-10', '2026-11', '2026-12']) assert.equal(quarterFromMonth(m).periodKey, q);
assert.equal(quarterFromMonth('2027-01').periodKey, '2027-Q1');
assert.equal(quarterFromMonth('2026-13').status, 'UNKNOWN');
const date = '2027-01-05', examTitle = 'Thi Quý  4 2026';
const first = { id: 'receipt-first', profileId: 'red-1', examPeriod: q, examTitle, txMonth: '2026-09',
    date, accountingMonths: ['2026-09','2027-01'], type: 'Học phí + Lệ phí thi', examAmount: 250000, amount: 950000,
    branch: 'CS1', components: [{ kind: 'tuition', amount: 700000 },{ kind: 'exam', amount: 250000 }] };
const second = { id: 'receipt-second', profileId: 'yellow-2', examTitle: 'Quý IV/2026', date, type: 'Lệ phí thi', amount: 180000, branch:'CS2' };
const third = { ...second, id: 'receipt-distinct-cash' };
const archived = { ...second, id: 'receipt-canceled', examPaidCancelled: true };
const next = { ...second, id: 'receipt-next-quarter', examTitle: 'Thi Quý 1/2027' };
const uncertain = { ...second, id: 'receipt-unverified', examTitle: '', examPeriod: q };
const expense = { id: 'expense', type: 'Chi phí kỳ thi', amount: 30000, examTitle: 'Thi Quý 4/2026', branch: 'CS2', date };
const alias = { ...second, id: 'receipt-alias', profileId: undefined, memberId: 'MEM-3' };
const profiles = { 'red-1': { name: 'Cùng Tên', status: 'quit' },
    'yellow-2': { name: 'Cùng Tên' }, 'green-3': { memberId: 'MEM-3' } };
const data = [first, first, second, third, archived, next, uncertain, expense, alias];
const original = JSON.stringify(data);

assert.equal(resolveExamPeriod(first, 'PAYMENT').periodKey, q, 'Accounting and payment dates cannot govern Exam period');
assert.equal(resolveExamPeriod(uncertain, 'PAYMENT').status, 'UNKNOWN');
assert.equal(resolveExamPeriod(uncertain, 'PAYMENT', q).source, 'SEALED_PERIOD');
assert.equal(resolveExamPeriod({ ...uncertain, examTitle: 'Thi Quý 1/2027' }, 'PAYMENT', q).status, 'UNKNOWN');
const ledger = buildExamQuarterLedger(q, data, { profiles });
assert.deepEqual(ledger.records.map(r => r.profileId), ['red-1', 'yellow-2', 'green-3']);
assert.equal(ledger.paymentDocumentCount, 4);
assert.equal(ledger.count, 3);
assert.equal(ledger.revenue, 790000);
assert.equal(ledger.expenseTotal, 30000);
assert.equal(ledger.profit, 760000);
assert.equal(ledger.duplicates.length, 1);
assert.equal(ledger.branchMap.CS2.revenue, 540000);
assert.equal(ledger.byProfile['red-1'].id, 'receipt-first');
assert.equal(ledger.issues.length, 1);
assert.equal(JSON.stringify(data), original);
assert.equal(buildExamQuarterLedger('2027-Q1', data, { profiles }).byProfile['yellow-2'].id, 'receipt-next-quarter');
assert.equal(buildExamQuarterLedger(q, [alias], { profiles: { ...profiles, 'conflicting-4': { memberId:'MEM-3' } } }).issues[0].reason,
    'PARTICIPANT_RECONCILIATION_REQUIRED');
console.log(JSON.stringify({ status:'PASS', purpose:'quarter aliases, positive receipts, accounting independence, duplicate cash and branch totals',
    checkedCash: ledger.revenue, checkedRegistrations: ledger.count, physicalReceipts: ledger.paymentDocumentCount }));
