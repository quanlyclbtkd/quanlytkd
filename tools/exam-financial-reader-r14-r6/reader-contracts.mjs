import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { decodeFinancialDocument, accountingComponents } from '../../js/core/examFinancialDocument.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';

const id = 'legacy-diagnostic';
const tx = { type:'Thu gộp', amount:42000, date:'2026-12-03', txMonth:'2026-12', branch:'CS1' };
const tuition = { kind:'tuition', amount:24000, type:'Học phí', packageMonths:['2026-12'] };
const exam = { kind:'exam', amount:18000, type:'Lệ phí thi', examTitle:'Thi Quý 4/2026' };
const app = fs.readFileSync('app.js', 'utf8');
const start = app.indexOf('window.expandTransactionComponentsForAccounting =');
const browser = { window: { _fb_init: { accountingComponents } } };
vm.runInNewContext(app.slice(start, app.indexOf('\n};', start) + 3), browser);
const split = browser.window.expandTransactionComponentsForAccounting;
const results = [];
const pass = (control, detail) => results.push({ control, detail, status: 'PASS' });

for (const [control, components, diagnostic] of [
    ['D01', [null], 'INVALID_LEGACY_COMPONENT'],
    ['D02 sparse', Array(1), 'INVALID_LEGACY_COMPONENT'],
    ['D02 undefined', [undefined], 'INVALID_LEGACY_COMPONENT'],
    ['D03', ['Học phí'], 'INVALID_LEGACY_COMPONENT'],
    ['D04', [{ ...tuition, amount:'chưa ghi' }], 'INVALID_LEGACY_COMPONENT_AMOUNT'],
    ['D05 Infinity', [{ ...tuition, amount:Infinity }], 'INVALID_LEGACY_COMPONENT_AMOUNT'],
    ['D05 NaN', [{ ...tuition, amount:NaN }], 'INVALID_LEGACY_COMPONENT_AMOUNT'],
    ['D06', [{ ...tuition, amount:Number.MAX_SAFE_INTEGER + 1 }], 'INVALID_LEGACY_COMPONENT_AMOUNT'],
    ['D07', [{ ...tuition, amount:-1000 }], 'INVALID_LEGACY_COMPONENT_AMOUNT'],
    ['D08', [{ ...tuition, packageMonths:['2026-13'] }, exam], 'INVALID_LEGACY_PACKAGE_MONTHS'],
    ['D09', [tuition, { ...exam, amount:17999 }], 'LEGACY_FINANCIAL_AMOUNT_MISMATCH'],
]) {
    const raw = { ...tx, components, id:'invalid-embedded-id' };
    const marked = decodeFinancialDocument(raw, id);
    assert.equal(marked.id, id);
    assert.equal(marked.financialIntegrityR14.code, diagnostic);
    assert.equal(marked.financialIntegrityR14.recordedAmount, 42000);
    assert.equal(raw.components, components);
    assert.equal(Object.hasOwn(marked,'amount'),false);
    assert.equal(split(raw).length, 0);
    assert.equal(split(marked).length, 0);
    pass(control, diagnostic);
}
const conflict = { ...tx, components:[tuition,exam], examAmount:10000 };
assert.equal(decodeFinancialDocument(conflict,id).financialIntegrityR14.code,'LEGACY_FINANCIAL_AMOUNT_MISMATCH');
assert.equal(decodeFinancialDocument({...tx, paymentComponents:[tuition,exam]},id).financialIntegrityR14.code,'UNSUPPORTED_LEGACY_PAYMENT_COMPONENTS');
assert.equal(decodeFinancialDocument({...tx, components:[tuition], paymentComponents:[tuition]},id).financialIntegrityR14.code,'CONFLICTING_LEGACY_COMPONENT_ARRAYS');
const validExam = { ...tx, type:'Lệ phí thi', amount:'18000', studentName:'A', profileId:'p1', examTitle:'Thi Quý 4/2026' };
for (const [control, row, amounts] of [
    ['D10', { ...tx, type:'Tặng Võ phục', amount:0, relatedInvId:'inventory-01' }, [0]],
    ['D11', { ...tx, type:'Học phí', amount:'24000', packageMonths:['2026-12'] }, [24000]],
    ['D12', validExam, [18000]],
    ['D13 bundle', { ...tx, components:[tuition,exam], tuitionAmount:24000, examAmount:18000 }, [24000,18000]],
    ['D13 scalars', { ...tx, type:'Học phí + Lệ phí thi', tuitionAmount:24000, examAmount:18000 }, [24000,18000]],
    ['D13 ordinary alternate', { ...tx, paymentComponents:[tuition,{kind:'other', type:'Thu khác',amount:18000}] }, [24000,18000]],
    ['D14', { ...tx, type:'Chi phí', amount:10000 }, [10000]],
]) {
    const decoded = decodeFinancialDocument(row,id);
    assert.equal(decoded.id,id);
    assert.equal(decoded.financialIntegrityR14,undefined);
    assert.deepEqual(Array.from(split(decoded), part => part.amount), amounts);
    pass(control, amounts);
}
const valid = decodeFinancialDocument(validExam,'verified-payment');
const invalid = decodeFinancialDocument({ ...tx, components:[null], profileId:'p2' },id);
const ledger = buildExamQuarterLedger('2026-Q4',[valid, invalid, valid, invalid],{ profiles:{p1:{displayName:'A'},p2:{displayName:'B'}} });
assert.equal(ledger.revenue,18000);
assert.equal(ledger.receipts.length,1);
assert.equal(ledger.issues.length,1);
assert.equal(ledger.issues[0].id,id);
assert.equal(ledger.issues[0].possibleExamPayment,true);
assert.equal(ledger.byProfile.p2,undefined);
pass('D15', { revenue:ledger.revenue, invalid:ledger.issues.length });
pass('D16', { physicalRows:ledger.receipts.length + ledger.issues.length });
pass('D17', { canEstablishComplete:false, noWrongParticipant:!ledger.byProfile.p2 });
console.log(JSON.stringify({ status:'PASS', results },null,2));
