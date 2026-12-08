import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2] || '.');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const rules = read('firestore.rules');
const service = read('js/services/finance.service.js');
const boundary = read('js/core/tuitionCommandBoundary.js');
const main = read('js/main.js');
const cases = [];
const ok = (name, cond) => { assert.ok(cond, name); cases.push(name); };

const profileBlock = rules.slice(rules.indexOf('match /profiles/{profileId}'), rules.indexOf('match /students/{studentId}'));
ok('R11 build identity is active', main.includes('a9r18-r15-1-finance-delete-rules-r11-20261208'));
ok('tuition-only profile rollback short-circuits before exam fence lookup',
  profileBlock.includes('(tuitionPaymentFieldsOnly() || examNormalWritesOpen())') &&
  !profileBlock.includes('(examNormalWritesOpen() || tuitionPaymentFieldsOnly())'));

const auditFn = rules.slice(rules.indexOf('function validTuitionDeleteAuditR18'), rules.indexOf('function tuitionDeleteCompanionR18'));
ok('normal Club Admin authority is checked before SuperAdmin fallback in delete audit',
  auditFn.includes('return (isClubAdmin(clubId) || isSuperAdmin())'));

const auditMatch = rules.slice(rules.indexOf('match /tuitionDeleteAudits/{receiptId}'), rules.indexOf('match /tuitionClaims/{claimId}'));
ok('audit create does not spend a redundant exists lookup',
  auditMatch.includes('allow create: if validTuitionDeleteAuditR18(request.resource.data, receiptId);') &&
  !auditMatch.includes('!exists(tuitionDeleteAuditPathR18(receiptId))'));

ok('Rules classify legacy one-month tuition receipt field month',
  rules.includes("validTuitionMonthR16(receipt.get('month', ''))") &&
  rules.includes("receipt.get('month', '') == data.receiptMonths[0]") &&
  rules.includes("receipt.get('month', null) == data.receiptMonthsRaw[0]"));
ok('client raw-CAS preserves legacy receipt month field for Rules',
  boundary.includes("Object.hasOwn(exactServerReceipt, 'month') ? exactServerReceipt.month"));

ok('atomic delete still removes receipt in the single batch', service.includes('batch.delete(rawReceiptRef);'));
ok('atomic delete still removes deterministic month claims in the single batch',
  service.includes("for (const month of receiptMonths)") &&
  service.includes("batch.delete(doc(db, 'clubs', context.clubId, 'tuitionClaims', `${name}__${month}`));"));
ok('atomic delete still rolls back paidUntil/paidMonths in the same batch',
  service.includes('batch.update(profileRef, {') && service.includes('paidUntil: resultUntil') && service.includes('paidMonths: finalMonths'));
ok('atomic delete still creates immutable v4 CAS audit in the same batch',
  service.includes("schema:'tuition-delete-audit-v4'") && service.includes('batch.set(auditRef, {'));
ok('there is exactly one batch commit in tuition delete owner',
  (service.slice(service.indexOf('async deleteTuitionReceiptAtomic'), service.indexOf('async updateProfileAfterTxDelete')).match(/batch\.commit\(\)/g) || []).length === 1);

const txDeleteRule = rules.slice(rules.indexOf('match /transactions/{transactionId}'), rules.indexOf('match /examObligations/{period}/cancellations'));
ok('pure tuition receipts cannot use generic transaction delete bypass',
  txDeleteRule.includes('pureTuitionReceiptR18(resource.data)') && txDeleteRule.includes('tuitionDeleteCompanionR18(transactionId)'));

// Regression proof: after paidUntil moves back from Dec to Nov, stale future paidMonths must not hide December debt.
globalThis.window = globalThis;
await import(pathToFileURL(path.join(root, 'js/core/tuitionDebtCanonical.js')).href + `?r11=${Date.now()}`);
const profile = {status:'active', paidUntil:'2026-11', paidMonths:['2026-11','2026-12'], skippedMonths:[], tuitionFee:300000, admissionDate:'2026-01-01'};
const debt = globalThis.computeTuitionDebtCanonical(profile, '2026-12', {name:'R11 test athlete', transactions:[]});
assert.deepEqual(debt.chargeableMonths, ['2026-12']);
cases.push('rollback reopens December debt even with stale future paidMonths');

console.log(JSON.stringify({status:'PASS', suite:'A9R18_R151_FINANCE_DELETE_RULES_R11', cases}, null, 2));
