import assert from 'node:assert/strict';
import { encodeFinancialDocument, decodeFinancialDocument } from '../../js/core/examFinancialDocument.js';

const components = [
    { kind: 'exam', type: 'Lệ phí thi', amount: 250000 },
    ...Array.from({ length: 398 }, (_, index) => ({
        kind: 'inventoryDebt', type: 'Thu nợ kho', amount: 50000 + index,
        relatedInvId: 'debt-' + index, qty: 1,
    })),
    { kind: 'other', type: 'Thu khác', label: 'Tài liệu', amount: 17000 },
];
const input = {
    type: 'Thu gộp', profileId: 'synthetic-profile', examPeriod: '2026-Q4',
    examWriteRevision: 'synthetic-certified-revision', examAmount: 250000, components,
    amount: components.reduce((sum, item) => sum + item.amount, 0),
};
const wire = encodeFinancialDocument(input);
const decoded = decodeFinancialDocument(wire, 'synthetic-receipt');
assert.equal(decoded.components.length, components.length);
assert.equal(decoded.amount, input.amount);
const iterations = 1000;
function measure(operation) {
    for (let i = 0; i < 30; i++) operation();
    const before = performance.now();
    const cpu = process.cpuUsage();
    for (let i = 0; i < iterations; i++) operation();
    const used = process.cpuUsage(cpu);
    return { elapsedMs: performance.now() - before, cpuUserMs: used.user / 1000, cpuSystemMs: used.system / 1000 };
}
console.log(JSON.stringify({
    scope: 'Isolated Node CPU and elapsed time for in-memory encode/decode; no Firestore billing',
    components: components.length, iterations,
    encode: measure(() => encodeFinancialDocument(input)),
    decode: measure(() => decodeFinancialDocument(wire, 'synthetic-receipt')),
}, null, 2));
