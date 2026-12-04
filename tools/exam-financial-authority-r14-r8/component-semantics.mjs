import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { accountingComponents, decodeFinancialDocument, encodeFinancialDocument,
    legacyFinancialIssue } from '../../js/core/examFinancialDocument.js';
import { classifyFinancialHistory } from '../../js/core/examHistoryClassification.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';
import { initDashboard } from '../../js/modules/dashboard.js';
import { computeAndCacheFinance, getFinanceSummary, invalidateFinanceRender } from '../../js/ui/render/computation/financeRenderer.js';
import { computeMonthlyFinanceHistory, getTxAllocatedAmountForMonth } from '../../js/utils/monthlyHelpers.js';

globalThis.window = { __store: {} };
globalThis.document = { getElementById: () => null };
initDashboard();
const allocateBranch = window.getComponentAmountForSelectedMonth;
const cashMonth = '2026-12';
const period = '2026-Q4';
const amount = 50000;
const profileId = 'synthetic-profile';
const root = { amount, type: 'Thu gộp', paymentKind: 'bundle', date: '2026-12-01',
    txMonth: cashMonth, profileId, branch: 'CS1' };
const legacy = component => ({ ...root, components: [{ amount, ...component }] });
// Simulate pre-existing typed data for read-time validation without performing SDK writes.
const storedTyped = ({ kind, type, ...details }) => ({ ...root, financialSchemaR14: 'typed-payment-parts-v2',
    examAmount: 0, ordinaryAmountR14: amount, paymentPartsR14: { [kind]: [{ amount, index: 0, type, details }] } });
const results = [];

function blocked(code, component, reasons) {
    const raw = legacy(component);
    const wire = storedTyped(component);
    assert.equal(legacyFinancialIssue(raw), reasons[0]);
    assert.throws(() => encodeFinancialDocument(raw));
    for (const [index, fixture] of [raw, wire].entries()) {
        const id = code + '-physical-' + index;
        const row = decodeFinancialDocument(fixture, id);
        assert.equal(row.id, id);
        assert.equal(row.financialIntegrityR14.code, reasons[index]);
        assert.equal(row.financialIntegrityR14.recordedAmount, amount);
        assert.ok(row.financialIntegrityR14.rawComponents || row.financialIntegrityR14.rawTypedParts);
        assert.equal(Object.hasOwn(row, 'amount'), false);
        assert.deepEqual(accountingComponents(row), []);
        assert.equal(classifyFinancialHistory(id, fixture, []).status, 'AMBIGUOUS_FINANCIAL_DOCUMENT');
        const ledger = buildExamQuarterLedger(period, [row]);
        assert.equal(ledger.issues[0].id, id);
        assert.equal(ledger.issues[0].possibleExamPayment, true);
        assert.equal(ledger.records.length, 0);
        invalidateFinanceRender();
        computeAndCacheFinance([row], { curTabId: 'dashboard' });
        assert.equal(getFinanceSummary().financialIntegrityComplete, false);
    }
    results.push({ code, result: 'REVIEW_REQUIRED', reasons });
}

function allowed(code, component, expectedType) {
    const raw = legacy(component);
    const wire = encodeFinancialDocument(raw);
    const rows = [decodeFinancialDocument(raw, code + '-legacy'), decodeFinancialDocument(wire, code + '-typed')];
    rows.forEach((row, index) => {
        const accounting = accountingComponents(row)[0];
        assert.equal(row.financialIntegrityR14, undefined);
        assert.equal(accounting.kind, component.kind);
        assert.equal(accounting.type, expectedType);
        assert.equal(row.components[0].label, component.label);
        assert.equal(getTxAllocatedAmountForMonth(row, cashMonth), amount);
        assert.equal(allocateBranch(accounting, cashMonth), amount);
        assert.equal(classifyFinancialHistory(code + '-physical-' + index, index === 0 ? raw : wire, []).status, 'VERIFIED_NON_EXAM');
    });
    assert.equal(getTxAllocatedAmountForMonth(wire, cashMonth), amount);
    results.push({ code, result: 'VERIFIED_NON_EXAM', amount });
}

blocked('C01', { kind: 'other', type: 'Học phí' }, ['CONFLICTING_LEGACY_COMPONENT_TYPE', 'CONFLICTING_COMPONENT_TYPE']);
allowed('C02', { kind: 'other', label: 'Học phí' }, 'Thu khác');
blocked('C03', { kind: 'tuition', type: 'Thu khác' }, ['CONFLICTING_LEGACY_COMPONENT_TYPE', 'CONFLICTING_COMPONENT_TYPE']);
blocked('C04', { kind: 'tuition', type: 'Học phí', month: '2026-13' }, ['INVALID_LEGACY_COMPONENT_MONTH', 'INVALID_COMPONENT_MONTH']);
allowed('C05', { kind: 'tuition', month: cashMonth }, 'Học phí');
allowed('C06', { kind: 'inventory', type: 'Thu dụng cụ tự chọn', category: 'dụng cụ tự chọn' }, 'Thu dụng cụ tự chọn');
allowed('C07', { kind: 'tuition', type: 'Học phí', month: '' }, 'Học phí');
allowed('C08', { kind: 'tuition', type: 'Học phí', month: '2026-12-02' }, 'Học phí');
blocked('C09', { kind: 'other', type: 'Lệ phí thi' }, ['CONFLICTING_LEGACY_EXAM_COMPONENTS', 'INVALID_FINANCIAL_PART']);
allowed('C10', { kind: 'inventoryDebt', type: 'Nợ kho', label: 'Hàng từ kỳ trước' }, 'Nợ kho');
allowed('C11', { kind: 'inventory', type: 'Thu khác', category: 'khác' }, 'Thu khác');
blocked('C12', { kind: 'tuition', type: 'Học phí', month: '2026-02-29' }, ['INVALID_LEGACY_COMPONENT_MONTH', 'INVALID_COMPONENT_MONTH']);
blocked('C13', { kind: 'tuition', type: 'Học phí', packageMonths: ['2026-12', '2026-12'] }, ['INVALID_LEGACY_PACKAGE_MONTHS', 'INVALID_PACKAGE_MONTHS']);

const mixed = { ...root, amount: 350000, examAmount: 250000, tuitionAmount: 80000, paymentMonth: '2026-11',
    examPeriod: period, examTitle: 'Thi Quý 4/2026', examWriteRevision: 'test-revision',
    components: [
        { kind: 'tuition', type: 'Học phí', amount: 80000, packageMonths: ['2026-10', '2026-11'] },
        { kind: 'exam', type: 'Lệ phí thi', amount: 250000, examTitle: 'Thi Quý 4/2026' },
        { kind: 'inventoryDebt', type: 'Thu nợ kho', amount: 20000 },
    ] };
for (const receipt of [mixed, encodeFinancialDocument(mixed)]) {
    const row = decodeFinancialDocument(receipt, 'mixed-physical');
    const months = ['2026-10', '2026-11', '2026-12'];
    const history = computeMonthlyFinanceHistory([row], months);
    const expected = [40000, 40000, 270000];
    for (const [index, month] of months.entries()) {
        const branch = accountingComponents(row).reduce((sum, part) => sum + allocateBranch(part, month), 0);
        assert.deepEqual([getTxAllocatedAmountForMonth(row, month), branch, history[month].income], Array(3).fill(expected[index]));
        window.__store.selectedMonth = month;
        invalidateFinanceRender();
        computeAndCacheFinance([row], { curTabId: 'dashboard' });
        const summary = getFinanceSummary();
        assert.equal(summary.financialIntegrityComplete, true);
        assert.equal(summary.incTuition + summary.incExam + summary.incUniform, expected[index]);
        assert.equal(summary.bStats.CS1.income, expected[index]);
    }
    assert.equal(row.amount, 350000);
    assert.equal(buildExamQuarterLedger(period, [{ ...row, id: 'mixed-physical' }], { profiles: { [profileId]: {} } }).revenue, 250000);
}
results.push({ code: 'C14', result: 'SAME_MONTH_AND_BRANCH_SCOPES', amounts: [40000, 40000, 270000], quarterFee: 250000 });

const output = { status: 'PASS', cases: results };
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(output, null, 2) + '\n');
console.log(JSON.stringify(output));
