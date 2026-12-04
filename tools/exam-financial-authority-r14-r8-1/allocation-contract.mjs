import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { accountingComponents, decodeFinancialDocument, encodeFinancialDocument, legacyFinancialIssue }
    from '../../js/core/examFinancialDocument.js';
import { classifyFinancialHistory } from '../../js/core/examHistoryClassification.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';
import { computeMonthlyFinanceHistory, getTxAllocatedAmountForMonth } from '../../js/utils/monthlyHelpers.js';
import { computeAndCacheFinance, getFinanceSummary, invalidateFinanceRender } from '../../js/ui/render/computation/financeRenderer.js';
import { initDashboard } from '../../js/modules/dashboard.js';

const output = process.argv[2];
const months = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02'];
const period = '2026-Q4';
const subject = 'synthetic-profile';
const profiles = { [subject]: { status: 'active', branch: 'CS1', displayName: 'Synthetic learner' } };
const manifestProfiles = [{ docId: subject, fields: profiles[subject] }];
const base = { type: 'Học phí', amount: 50000, txMonth: '2026-12', date: '2026-12-01',
    paymentMonth: '2026-11', branch: 'CS1' };
const exam = { profileId: subject, examPeriod: period, examTitle: 'Thi Quý 4/2026', examWriteRevision: 'test-only-revision' };
const multiply = (amount, es) => es.reduce((a, b) => a + b, 0) - amount;
const rows = [];
const main = fs.readFileSync('js/main.js', 'utf8');
const start = main.indexOf('window.txMatchesSelectedMonth = function');
assert(start >= 0);
globalThis.window = { __store: {}, loadTransactionsForMonthsInclusive() { throw Error('Accounting must reuse stored evidence'); } };
globalThis.document = { getElementById: () => null };
vm.runInThisContext(main.slice(start, main.indexOf('\n};', start) + 3));
vm.runInThisContext(fs.readFileSync('js/core/transactionCanonicalBoundary.js', 'utf8'));
initDashboard();

async function project(docs, month) {
    window.__store.selectedMonth = month;
    window.__store.allTransactions = docs;
    invalidateFinanceRender();
    computeAndCacheFinance(docs, { curTabId: 'dashboard' });
    const report = getFinanceSummary();
    const dashboard = await window.refreshDashboardBranchStatsFullMonth(month);
    return {
        income: report.incTuition + report.incExam + report.incOther + report.incUniform,
        expense: report.exp + report.expExamTotal + report.expUniform,
        tuition: report.incTuition,
        branch: report.bStats.CS1.income,
        dashboard: dashboard?.financeRejected ? null : window.__store._lastBStats.CS1.income,
        complete: report.financialIntegrityComplete,
    };
}

async function valid(code, label, input, allocations, { expense = false, examFee = 0, examExpense = 0 } = {}) {
    const raw = window.canonicalizeTransactionForWrite(input, 'r81-allocation-test');
    const wire = encodeFinancialDocument(raw);
    assert.equal(wire.amount, input.amount);
    assert.equal(wire.financialSchemaR14, 'typed-payment-parts-v2');
    const projections = [];
    for (const [index, recorded] of [raw, wire].entries()) {
        const id = `${code}-physical-${index}`;
        const decoded = { ...decodeFinancialDocument(recorded, id), id };
        assert.equal(decoded.amount, input.amount);
        assert.equal(decoded.financialIntegrityR14, undefined);
        const classification = classifyFinancialHistory(id, recorded, manifestProfiles);
        assert.equal(classification.status, examFee ? 'VERIFIED_EXAM' : 'VERIFIED_NON_EXAM', code);
        const history = computeMonthlyFinanceHistory([decoded], months);
        const allocated = months.map(month => getTxAllocatedAmountForMonth(decoded, month));
        assert.deepEqual(allocated, allocations, `${code} allocation`);
        assert(Math.abs(multiply(input.amount, allocated)) < 0.00001, `${code} conservation`);
        for (const [i, month] of months.entries()) {
            const amount = allocations[i];
            const view = await project([decoded], month);
            assert.equal(view.complete, true, code);
            assert.equal(history[month].income, expense ? 0 : amount, `${code}: history income at ${month}`);
            assert.equal(history[month].expense, expense ? amount : 0, `${code}: history expense`);
            assert.deepEqual([view.income, view.expense, view.branch, view.dashboard],
                expense ? [0, amount, 0, 0] : [amount, 0, amount, amount], `${code} finance and branch at ${month}`);
        }
        const ledger = buildExamQuarterLedger(period, [decoded], { profiles });
        assert.equal(ledger.revenue, examFee, `${code}: exam revenue`);
        assert.equal(ledger.expenseTotal, examExpense, `${code}: exam expense`);
        projections.push(allocated);
    }
    assert.deepEqual(projections[0], projections[1], code);
    rows.push({ code, label, allocations, recorded: input.amount, examFee, examExpense, status: 'PASS' });
}

function malformed(code, input, expected, wireMetadata = {}) {
    assert.equal(legacyFinancialIssue(input), expected.replace('INVALID_', 'INVALID_LEGACY_'));
    assert.throws(() => encodeFinancialDocument(input));
    // Historic evidence is supplied directly to the decoder in memory.
    const { components, ...scalar } = input;
    const wire = { ...scalar, financialSchemaR14: 'typed-payment-parts-v2', ordinaryAmountR14: input.amount,
        examAmount: 0, ...wireMetadata };
    for (const [record, diagnostic] of [[input, legacyFinancialIssue(input)], [wire, expected]]) {
        const marked = decodeFinancialDocument(record, `${code}-physical`);
        assert.equal(marked.id, `${code}-physical`);
        assert.equal(marked.financialIntegrityR14.code, diagnostic);
        assert.equal(marked.financialIntegrityR14.recordedAmount, input.amount);
        assert.equal(marked.financialIntegrityR14.recordedPaymentMonth, input.paymentMonth);
        assert.equal(marked.financialIntegrityR14.recordedTxMonth, input.txMonth);
        assert.equal(marked.financialIntegrityR14.recordedDate, input.date);
        assert.equal(Object.hasOwn(marked, 'amount'), false);
        assert.deepEqual(accountingComponents(marked), []);
        assert.equal(classifyFinancialHistory(marked.id, record, manifestProfiles).status, 'AMBIGUOUS_FINANCIAL_DOCUMENT');
    }
    return decodeFinancialDocument(wire, `${code}-physical`);
}

await valid('A01', 'Cùng tháng ghi sổ và tháng học phí', { ...base, paymentMonth: '2026-12' }, [0, 0, 50000, 0, 0]);
await valid('A02', 'Tháng ghi sổ sau tháng học phí', base, [0, 50000, 0, 0, 0]);
await valid('A03', 'Tháng ghi sổ trước tháng học phí', { ...base, paymentMonth: '2027-01' }, [0, 0, 0, 50000, 0]);
await valid('A04', 'Thiếu danh sách tháng, vẫn dùng tháng học phí chỉ định', { ...base, packageMonths: [] }, [0, 50000, 0, 0, 0]);
await valid('A05', 'Gói một tháng thắng tháng mặc định', { ...base, packageMonths: ['2026-10'] }, [50000, 0, 0, 0, 0]);
const third = 50000 / 3;
await valid('A06', 'Gói nhiều tháng giữ cách chia đều', { ...base, packageMonths: ['2026-10', '2026-11', '2026-12'] }, [third, third, third, 0, 0]);
await valid('A07', 'Gói qua năm', { ...base, packageMonths: ['2026-12', '2027-01'] }, [0, 0, 25000, 25000, 0]);
const badPayment = malformed('A08', { ...base, paymentMonth: '2026-13' }, 'INVALID_RECEIPT_PAYMENT_MONTH');
rows.push({ code: 'A08', label: 'Tháng học phí trên phiếu sai', reason: badPayment.financialIntegrityR14.code, status: 'PASS' });
const badMonth = malformed('A09', { ...base, txMonth: '2026-00' }, 'INVALID_RECEIPT_TX_MONTH');
rows.push({ code: 'A09', label: 'Tháng ghi sổ trên phiếu sai', reason: badMonth.financialIntegrityR14.code, status: 'PASS' });
await valid('A10', 'Trống tháng học phí tùy chọn, kế thừa tháng ghi sổ', { ...base, paymentMonth: '' }, [0, 0, 50000, 0, 0]);
const { txMonth, paymentMonth, ...dated } = base;
await valid('A11', 'Ngày lịch đúng cho phiếu cũ thiếu tháng', dated, [0, 0, 50000, 0, 0]);
malformed('A11-date', { ...dated, date: '2026-02-29' }, 'INVALID_RECEIPT_DATE');
const tuitionBundle = { ...base, type: 'Thu gộp', paymentKind: 'bundle', components: [{ kind: 'tuition', type: 'Học phí', amount: 50000 }] };
await valid('A12', 'Khoản gộp kế thừa tháng học phí của phiếu', tuitionBundle, [0, 50000, 0, 0, 0]);
const badBundle = malformed('A12-inheritance', { ...tuitionBundle, paymentMonth: '2026-13' }, 'INVALID_RECEIPT_PAYMENT_MONTH', {
    paymentPartsR14: { tuition: [{ index: 0, amount: 50000, type: 'Học phí', details: { month: '' } }] },
});
assert.equal(badBundle.financialIntegrityR14.rawTypedParts.tuition[0].amount, 50000);
await valid('A13', 'Tháng riêng của khoản gộp thắng tháng kế thừa', { ...tuitionBundle,
    components: [{ ...tuitionBundle.components[0], month: '2026-10-04' }] }, [50000, 0, 0, 0, 0]);
await valid('A14', 'Thu hỗn hợp Học phí, Thi đai và nợ Kho', { ...tuitionBundle, ...exam,
    amount: 350000, tuitionAmount: 80000, examAmount: 250000, packageMonths: ['2026-10', '2026-11'],
    components: [{ kind: 'tuition', type: 'Học phí', amount: 80000, packageMonths: ['2026-10', '2026-11'] },
        { kind: 'exam', type: 'Lệ phí thi', amount: 250000 }, { kind: 'inventoryDebt', type: 'Thu nợ kho', amount: 20000 }],
}, [40000, 40000, 270000, 0, 0], { examFee: 250000 });
await valid('A15', 'Thi đai riêng, ghi tháng và ghi quý theo đúng phạm vi', { ...dated, ...exam,
    type: 'Lệ phí thi', amount: 250000, examAmount: 250000, txMonth: '2026-12' }, [0, 0, 250000, 0, 0], { examFee: 250000 });
await valid('A16', 'Thu khác phạm vi tháng ghi sổ', { ...base, type: 'Thu khác' }, [0, 0, 50000, 0, 0]);
await valid('A17', 'Chi phí vẫn vào chi', { ...base, type: 'Chi phí' }, [0, 0, 50000, 0, 0], { expense: true });
await valid('A18', 'Chi phí kỳ thi thuộc chi và sổ quý', { ...base,
    type: 'Chi phí kỳ thi', examPeriod: period, description: 'Thi Quý 4/2026' }, [0, 0, 50000, 0, 0], { expense: true, examExpense: 50000 });
await valid('A19', 'Thu nợ Kho trong phiếu gộp', { ...base, type: 'Thu gộp', paymentKind: 'bundle',
    components: [{ kind: 'inventoryDebt', type: 'Thu nợ kho', amount: 50000 }] }, [0, 0, 50000, 0, 0]);
await valid('A20', 'Quà Kho 0 đồng không phát sinh tiền', { ...base, type: 'Tặng Võ phục', relatedInvId: 'fixed-gift', amount: 0 }, [0, 0, 0, 0, 0]);
const observation = await project([badPayment, { ...base, id: 'valid-receipt', paymentMonth: '2026-12' }], '2026-12');
assert.deepEqual(observation, { income: 50000, expense: 0, tuition: 50000, branch: 50000, dashboard: null, complete: false });
rows.push({ code: 'A21', label: 'Phiếu lỗi giữ review, phiếu hợp lệ vẫn đóng góp', observation, status: 'PASS' });
assert.deepEqual(rows.map(row => row.code), Array.from({ length: 21 }, (_, i) => `A${String(i + 1).padStart(2, '0')}`));
assert.deepEqual(rows.find(row => row.code === 'A02').allocations, rows.find(row => row.code === 'A12').allocations);
const evidence = { status: 'PASS', cases: rows, scalarComponentEquivalent: true, legacyTypedEquivalent: true,
    amountConservation: true, falseCompleteFinancialTotal: false };
if (output) fs.writeFileSync(output, JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence));
