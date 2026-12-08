import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(p, 'utf8');
const finance = read('js/services/finance.service.js');
const cancel = read('js/services/examCancellationTransaction.js');
const app = read('app.js');
const rules = read('firestore.rules');

assert(finance.includes("schema: 'tuition-claim-v1'"), 'tuition deterministic claim schema missing');
assert(finance.includes("'tuitionClaims', claimId"), 'tuition claim path missing');
assert(finance.includes('const batch = writeBatch(db);') && finance.includes('applyWrites(batch);') && finance.includes('await batch.commit();'), 'finance payment batch commit missing');
const commitStart = finance.indexOf('async commitAtomicWritePlan');
const commitEnd = finance.indexOf('// ── PROFILES', commitStart);
const commitBody = finance.slice(commitStart, commitEnd);
assert(!commitBody.includes('await this.guardAtomicPaymentTransaction(transaction'), 'payment commit still performs transaction.get guard');
assert(commitBody.includes('stageTuitionClaims'), 'payment commit must stage tuition anti-duplicate claims');

assert(cancel.includes('const { doc, writeBatch, getDocFromServer, serverTimestamp } = sdk;'), 'cancel must use writeBatch');
assert(!cancel.includes('runTransaction('), 'cancel must not call Firestore transaction/batchGet');
assert(cancel.includes('batch.update(receipt, { [field]: marker });'), 'cancel receipt update missing');
assert(cancel.includes('batch.delete(claim);'), 'cancel active claim delete missing');
assert(cancel.includes('batch.set(audit, marker);'), 'cancel audit missing');
assert(cancel.includes('batch.set(checkpoint'), 'cancel checkpoint missing');

const multiStart = app.indexOf("if (!window.InventoryService?.createStockMutationBatch");
const multiEnd = app.indexOf("if(hasTuition&&packageMonths.length>0)", multiStart);
const multiBody = app.slice(multiStart, multiEnd);
assert(!multiBody.includes('transactionGuard:'), 'multi-item still forces transaction guard/batchGet');
assert(app.includes('window.FinanceService.stageTuitionClaims(_batch, _bundleDocRef'), 'multi-item tuition claims missing');
assert(app.includes('profileId:name'), 'multi-item claim identity must match bundle receipt profileId');

for (const token of [
  'match /tuitionClaims/{claimId}',
  "data.schema == 'tuition-claim-v1'",
  "claimId == data.profileDocId + '__' + data.month",
  "!(data.month in before.get('paidMonths', []))",
  "data.month in after.get('paidMonths', [])",
  'allow update: if false;',
  'allow delete: if deleteTuitionClaimR16(resource.data);',
]) assert(rules.includes(token), `rules token missing: ${token}`);

assert(finance.includes("transaction.delete(doc(db, 'clubs', context.clubId, 'tuitionClaims'") || finance.includes("batch.delete(doc(db, 'clubs', context.clubId, 'tuitionClaims'"), 'tuition delete must release deterministic month claims');

assert(rules.includes("tuitionPaymentFieldsOnly()"), 'profile tuition payment update must be independent from exam fence');
assert(!rules.includes("function cancellationReceiptScopeR15() {\n        let club = get(clubPathR14()).data;\n        return club.get('examEnabled', true) != false\n          && !examFencePending"), 'exact cancellation must not depend on whole-quarter fence');
assert(!rules.includes("ordinaryFinance(request.resource.data) && !request.resource.data.keys().hasAny(['examPeriod']) && examNormalWritesOpen()"), 'ordinary tuition receipt must not be blocked by exam fence');

// Existing exam Rules remain the server-side CAS for batch writes.
for (const token of [
  '!exists(obligation) && getAfter(obligation).data.origin == \'payment\'',
  'cancellationCompanionsR15(marker)',
  'cancellationCheckpointMatchesR15(marker)',
  'allow delete: if deleteCancelledClaimR15(period, profileId);',
]) assert(rules.includes(token), `exam/cancel server guard missing: ${token}`);

console.log(JSON.stringify({status:'PASS', cases:[
  'tuition-batch-no-client-batchGet',
  'tuition-deterministic-month-claims',
  'multiitem-no-payment-transactionGuard',
  'exam-payment-existing-claim-CAS-retained',
  'cancel-batch-no-client-batchGet',
  'cancel-rules-CAS-retained',
  'tuition-delete-releases-month-claim'
]}, null, 2));
