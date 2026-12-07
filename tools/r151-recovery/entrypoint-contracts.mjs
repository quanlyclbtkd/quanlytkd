import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(p,'utf8');
const finance = read('js/modules/finance.js');
const app = read('app.js');
const tuition = read('js/core/tuitionCommandBoundary.js');
const service = read('js/services/finance.service.js');
const inventory = read('js/services/inventory.service.js');
const examUi = read('js/listeners/exam.listeners.js');
const rules = read('firestore.rules');

const cases = [];
const check = (name, fn) => { fn(); cases.push(name); console.log('PASS', name); };
check('debt-quickpay-atomic-tuition-guard',()=>{
  assert.match(tuition,/guardTuition:\s*\{\s*studentName:name,\s*targetMonths:paidMonths/);
  assert.match(tuition,/commitAtomicWritePlan\(\{/);
});
check('family-combo-atomic-tuition-guard',()=>{
  assert.match(finance,/guardTuition:\{studentName:row\.studentName,targetMonths:\[row\.month\]/);
  assert.match(finance,/commitAtomicWritePlan\(\{expectedContext,transactions,profileUpdates\}\)/);
});
check('transaction-form-atomic-tuition-guard',()=>{
  assert.match(finance,/guardTuition:\s*\{\s*studentName:name,\s*targetMonths:monthsToRecord/);
});
check('multiitem-single-transaction-guard',()=>{
  assert.match(app,/transactionGuard:\s*\(transaction\)\s*=>\s*window\.FinanceService\.guardAtomicPaymentTransaction/);
  assert.match(inventory,/const needsTransaction = needsStockRead \|\| typeof transactionGuard === 'function'/);
});
check('exam-direct-authority-no-quarter-certificate',()=>{
  assert.match(service,/const DIRECT_EXAM_REVISION = 'direct-payment-v1'/);
  const fn=service.slice(service.indexOf('async resolveExamPaymentForWrite'),service.indexOf('async requireExamUnpaidForWrite'));
  assert.doesNotMatch(fn,/examCollectionStatus\(/);
  assert.match(fn,/direct-claim-absence/);
});
check('exam-typed-wire-and-claim',()=>{
  assert.match(service,/encodeFinancialDocument\(rawPayload\)/);
  assert.match(service,/origin:\s*'payment',\s*authorityRevision:\s*intent\.revision/);
  assert.match(rules,/direct = data\.get\('examWriteRevision', ''\) == 'direct-payment-v1'/);
  assert.match(rules,/!exists\(obligation\) && getAfter\(obligation\)\.data\.origin == 'payment'/);
});
check('exam-ui-admin-owner-direct',()=>{
  assert.match(examUi,/!\['admin', 'owner'\]\.includes\(window\.userRole\)/);
  assert.match(examUi,/quickCollectExam\(profileId, profile\.branch\)/);
});
check('cancel-receipt-scoped-server-transaction',()=>{
  assert.match(service,/commitExamCancellation\(\{ sdk: _sdk\(\), db, context, id, reason:/);
  assert.doesNotMatch(service.slice(service.indexOf('async cancelExamPayment'), service.indexOf('async readFinancialMonthEvidence')),/isExamCancellationLoopback/);
  assert.match(rules,/cancellationReceiptScopeR15\(\)/);
  assert.match(rules,/cancellationCompanionsR15\(marker\)/);
});
console.log(JSON.stringify({status:'PASS',count:cases.length,cases},null,2));
