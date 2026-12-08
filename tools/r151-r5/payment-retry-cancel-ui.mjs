import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

globalThis.window = globalThis;
window.getBranchNameDisplay = x => x;
window.normalizeVNForSearch = x => String(x || '').toLowerCase();

const read = p => fs.readFileSync(p, 'utf8');
const finance = read('js/services/finance.service.js');
const inventory = read('js/services/inventory.service.js');
const cancel = read('js/services/examCancellationTransaction.js');
const renderer = read('js/ui/render/computation/financeRenderer.js');
const html = read('index.html');
const main = read('js/main.js');

assert(finance.includes('}, { maxAttempts: 1 });'), 'payment transaction must fail fast on server throttling');
assert(inventory.includes('run(db, callback, { maxAttempts: 1 })'), 'multi-item transaction must not amplify 429 with SDK retries');
assert(cancel.includes('}, { maxAttempts: 1 });'), 'exam cancellation must not amplify 429 with retries');
assert(finance.includes('record?.examWriteRevision || record?.paymentRevision'), 'exam cancellation candidate must accept stored examWriteRevision');
assert(renderer.includes('cancelExamReceiptFromFinance'), 'finance row must expose direct exam cancel action');
assert(!renderer.includes("onclick=\"switchTab('exam')\">Thi đai</button>"), 'finance renderer must not replace cancel with navigation button');
assert(html.includes('id="examQuarterPaidSection" hidden style="display:none!important"'), 'paid receipts section must stay hidden');
assert(main.includes('a9r18-r15-1-transaction-retry-cancel-r5-20261208'), 'build version must be R5');

const mod = await import(pathToFileURL(path.resolve('js/ui/render/computation/financeRenderer.js')).href + '?r5=' + Date.now());
const exam = {
  id: 'tx-exam-1', type: 'Lệ phí thi', description: 'Nguyen A', studentName: 'Nguyen A', profileId: 'Nguyen A',
  amount: 300000, examAmount: 300000, txMonth: '2026-12', date: '2026-12-07', examPeriod: '2026-Q4',
  financialSchemaR14: 'typed-payment-parts-v2', examWriteRevision: 'rev-1'
};
const row = mod.renderTxRow(exam, { isAdmin: true, btnDel: '<button>legacy-delete</button>' });
assert(row.includes('🗑 Hủy'), 'exam finance row should show Hủy');
assert(row.includes('cancelExamReceiptFromFinance'), 'exam finance row should call direct cancellation');
assert(!row.includes('>Thi đai</button>'), 'exam finance row should not show navigation-only action');

const tuition = { id:'tx-tuition-1', type:'Học phí', description:'Nguyen B', amount:400000, txMonth:'2026-12', date:'2026-12-07' };
const tuitionRow = mod.renderTxRow(tuition, { isAdmin:true, btnDel:'<button id="legacy-delete">Xóa</button>' });
assert(tuitionRow.includes('legacy-delete'), 'ordinary tuition delete action must remain intact');

console.log(JSON.stringify({status:'PASS', cases:[
  'payment-transaction-maxAttempts-1',
  'multiitem-transaction-maxAttempts-1',
  'cancel-transaction-maxAttempts-1',
  'finance-exam-row-direct-cancel',
  'ordinary-tuition-delete-preserved',
  'paid-receipt-section-hard-hidden',
  'r5-cache-version'
]}, null, 2));
