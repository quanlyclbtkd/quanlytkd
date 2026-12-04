import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { accountingComponents, decodeFinancialDocument, encodeFinancialDocument } from '../../js/core/examFinancialDocument.js';
import { EXAM_FINANCIAL_DOCUMENT_SCHEMA } from '../../js/core/examPeriod.js';
import { performance } from 'node:perf_hooks';
import { captureLegacyProfile } from '../../js/core/examLegacyScope.js';
import { classifyFinancialHistory, VERIFIED_NON_EXAM, VERIFIED_EXAM,
    AMBIGUOUS_FINANCIAL_DOCUMENT, UNSUPPORTED_LEGACY_FORMAT } from '../../js/core/examHistoryClassification.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';

const app = fs.readFileSync(new URL('../../app.js', import.meta.url), 'utf8');
const start = app.indexOf('window.expandTransactionComponentsForAccounting = function(');
const end = app.indexOf('// Phase 4K-5E: getAccountingComponents', start);
assert(start > -1 && end > start);
const sandbox = { window: { _fb_init: { accountingComponents } } };
vm.runInNewContext(app.slice(start, end), sandbox);
const expand = sandbox.window.expandTransactionComponentsForAccounting;
const schema = EXAM_FINANCIAL_DOCUMENT_SCHEMA;
const q = '2026-Q4';
const groups = (amount, index = 0) => ({ tuition: [{ index, amount, type: 'Học phí', details: { month: '2026-11' } }] });
const ordinary = { amount: 100000, ordinaryAmountR14: 100000, examAmount: 0, financialSchemaR14: schema, type: 'Học phí' };
const issue = (wire, reason) => {
    const row = decodeFinancialDocument(wire, 'physical-receipt');
    assert.equal(row.financialIntegrityR14?.code, reason);
    assert.equal(row.id, 'physical-receipt');
    assert.equal(Object.hasOwn(row, 'amount'), false);
    assert.equal(expand(row).length, 0);
    return row;
};

const a = issue({ ...ordinary, paymentPartsR14: groups(900000) }, 'FINANCIAL_PART_TOTAL_MISMATCH');
assert.equal(a.financialIntegrityR14.recordedAmount, 100000);
issue({ ...ordinary, ordinaryAmountR14: 900000 }, 'FINANCIAL_AMOUNT_MISMATCH');

const b = { amount: 800000, examAmount: 250000, ordinaryAmountR14: 550000, paymentPartsR14: groups(550000),
    type: 'Học phí + Lệ phí thi', profileId: 'p', examPeriod: q, examWriteRevision: 'demo-r2', financialSchemaR14: schema };
const decoded = decodeFinancialDocument(b, 'physical-mixed');
assert.equal(expand(decoded).reduce((sum, row) => sum + row.amount, 0), 800000);
assert.equal(expand(decoded).find(row => row.kind === 'exam').amount, 250000);
assert.equal(buildExamQuarterLedger(q, [{ ...decoded, id: 'physical-mixed' }], { profiles: { p: {} } }).revenue, 250000);
assert.equal(decodeFinancialDocument({ ...b, paymentPartsR14: groups(550000, 1) }).components[0].kind, 'exam');

for (const [parts, code] of [
    [{ tuition: [null] }, 'INVALID_FINANCIAL_PART'],
    [{ tuition: { index: 0 } }, 'INVALID_FINANCIAL_GROUP'],
    [{ exam: [] }, 'INVALID_FINANCIAL_GROUPS'],
    [groups(Number.MAX_SAFE_INTEGER + 1), 'INVALID_FINANCIAL_PART'],
    [groups(100000, -1), 'INVALID_FINANCIAL_PART_ORDER'],
    [groups(100000, 2), 'INVALID_FINANCIAL_PART_ORDER'],
    [{ tuition: [...groups(50000).tuition, ...groups(50000).tuition] }, 'INVALID_FINANCIAL_PART_ORDER'],
    [{ tuition: [{ ...groups(100000).tuition[0], type: 'Lệ phí thi' }] }, 'INVALID_FINANCIAL_PART'],
]) issue({ ...ordinary, paymentPartsR14: parts }, code);
issue({ ...ordinary, components: [] }, 'COMPETING_FINANCIAL_REPRESENTATION');
issue({ ...ordinary, financialSchemaR14: 'unknown' }, 'UNSUPPORTED_FINANCIAL_SCHEMA');

const d = decodeFinancialDocument({ ...b, id: 'recorded-receipt', amount: 250000, ordinaryAmountR14: 0,
    type: 'Lệ phí thi', paymentPartsR14: undefined });
const ledger = buildExamQuarterLedger(q, [d], { profiles: { q: { memberId: 'p' } } });
assert.equal(ledger.revenue, 250000);
assert.equal(ledger.receipts[0].profileId, 'p');
assert.equal(ledger.records.length, 0);
assert.equal(ledger.byProfile.q, undefined);
assert.deepEqual(ledger.issues, [{ id: 'recorded-receipt', reason: 'CANONICAL_EXAM_PROFILE_UNAVAILABLE' }]);

const roundTrip = encodeFinancialDocument({ amount: 100000, type: 'Học phí', components: [{ kind: 'tuition', type: 'Học phí', amount: 100000, month: '2026-11' }] });
assert.deepEqual(decodeFinancialDocument(roundTrip).components, [{ kind: 'tuition', type: 'Học phí', amount: 100000, month: '2026-11' }]);
assert.throws(() => encodeFinancialDocument({ ...a }));
assert.throws(() => encodeFinancialDocument({ amount: 100000, type: 'Học phí', components: [{ kind: 'tuition', type: 'Học phí', amount: 900000 }] }));
const gift={amount:0,type:'Tặng Võ phục',relatedInvId:'inv-gift'};
assert.equal(decodeFinancialDocument(encodeFinancialDocument(gift)).amount,0);
assert.throws(()=>encodeFinancialDocument({amount:0,type:'Học phí'}));

const legacyProfile = [captureLegacyProfile({ id: 'p', data:()=>({displayName:'Demo',memberId:'retired-member-id'}) })];
const legacyOrdinary = { type:'Thu gộp', amount:100000, components:[{ kind:'inventoryDebt', type:'Thu nợ kho', amount:100000 }] };
const legacyExam = { id:'historical', type:'Lệ phí thi', examPeriod:q, profileId:'p', amount:250000, examTitle:'Thi Quý 4/2026' };
assert.equal(classifyFinancialHistory('plain',legacyOrdinary,legacyProfile).status,VERIFIED_NON_EXAM);
assert.equal(classifyFinancialHistory('historical',legacyExam,legacyProfile).status,VERIFIED_EXAM);
assert.equal(classifyFinancialHistory('retired',{...legacyExam,profileId:'retired-member-id'},legacyProfile).status,AMBIGUOUS_FINANCIAL_DOCUMENT);
assert.equal(classifyFinancialHistory('unsupported',{...legacyOrdinary,components:[null]},legacyProfile).status,UNSUPPORTED_LEGACY_FORMAT);
assert.equal(classifyFinancialHistory('competing',{...legacyOrdinary,paymentComponents:[{kind:'exam',amount:100000,examTitle:'Thi Quý 4/2026'}]},
    legacyProfile).status,AMBIGUOUS_FINANCIAL_DOCUMENT);
const oldReceipt = {...legacyExam, financialClassificationR14:{status:'VERIFIED_EXAM',receiptId:legacyExam.id,period:q,profileId:'p',amount:250000}};
const stampedLedger=buildExamQuarterLedger(q,[oldReceipt],{verifiedSeal:true,profiles:{q:{memberId:'p'}}});
assert.equal(stampedLedger.receipts[0].profileId,'p');
assert.equal(stampedLedger.revenue,250000);
assert.equal(stampedLedger.count,0);

function elapsed(operation) {
    const operations=1000, start=performance.now();
    for(let i=0;i<operations;i++) operation();
    return {operations,milliseconds:Number((performance.now()-start).toFixed(3))};
}
const time = {
    encode: elapsed(()=>encodeFinancialDocument({ ...legacyOrdinary })),
    decode: elapsed(()=>decodeFinancialDocument(b)),
    classify: elapsed(()=>classifyFinancialHistory('historical',legacyExam,legacyProfile)),
};
console.log(JSON.stringify({ status:'PASS', amountContract:'PASS',examReconstructionWithoutDisplay:250000,
    malformedCases:10, classificationCases:5, canonicalOwner:'p',aliasWasRegistered:false, cpuMicrobenchmark:time }));
