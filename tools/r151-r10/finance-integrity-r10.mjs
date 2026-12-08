import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2]||'.');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const rules=read('firestore.rules');
const service=read('js/services/finance.service.js');
const boundary=read('js/core/tuitionCommandBoundary.js');
const canonical=read('js/core/tuitionDebtCanonical.js');
const cases=[];
const ok=(name,cond)=>{assert.ok(cond,name);cases.push(name)};

ok('audit v4 preserves raw type + presence',
  service.includes("schema:'tuition-delete-audit-v4'") &&
  service.includes('expectedPaidUntilPresent:expectedPaidUntilPresent === true') &&
  service.includes('expectedPaidMonthsPresent:expectedPaidMonthsPresent === true') &&
  service.includes('expectedPaidUntilRaw:rawExpectedUntil') && service.includes('expectedPaidMonthsRaw:rawExpectedMonths'));
ok('boundary passes exact raw server values without String/Array coercion',
  boundary.includes("const paidUntilPresent = Object.hasOwn(latestProfile, 'paidUntil')") &&
  boundary.includes("const paidMonthsPresent = Object.hasOwn(latestProfile, 'paidMonths')") &&
  boundary.includes('expectedPaidUntilRaw: paidUntilPresent ? latestProfile.paidUntil : null') &&
  boundary.includes('expectedPaidMonthsRaw: paidMonthsPresent ? latestProfile.paidMonths : null'));
ok('rules compare raw values using presence flags',
  rules.includes("data.schema == 'tuition-delete-audit-v4'") &&
  rules.includes('data.expectedPaidUntilPresent == paidUntilPresent') &&
  rules.includes("beforeProfile.get('paidUntil', null) == data.expectedPaidUntilRaw") &&
  rules.includes('data.expectedPaidMonthsPresent == paidMonthsPresent') &&
  rules.includes("beforeProfile.get('paidMonths', null) == data.expectedPaidMonthsRaw"));
const deleteCompanion = rules.slice(rules.indexOf('function tuitionDeleteCompanionR18'), rules.indexOf('function tuitionClaimDeleteCompanionR18'));
ok('receipt delete companion does not recursively re-run heavy CAS validator',
  deleteCompanion.includes("tuition-delete-audit-v4") && !/return[\s\S]*validTuitionDeleteAuditR18\(/.test(deleteCompanion));
const claimCompanion = rules.slice(rules.indexOf('function tuitionClaimDeleteCompanionR18'), rules.indexOf('match /tuitionDeleteAudits'));
ok('claim delete rule only joins validated audit and does not re-read receipt',
  claimCompanion.includes("tuition-delete-audit-v4") && !claimCompanion.includes('exists(receipt)'));
ok('heavy audit no longer loops all tuition claims',
  !rules.match(/function validTuitionDeleteAuditR18\(data, receiptId\)[\s\S]*?allTuitionClaimsGoneR19\(data\)/));

const auditFn = rules.slice(rules.indexOf('function validTuitionDeleteAuditR18'), rules.indexOf('function tuitionDeleteCompanionR18'));
const auditAccessCalls = (auditFn.match(/(?<![.A-Za-z0-9_])(?:get|getAfter|exists|existsAfter)\s*\(/g) || []).length;
const deleteCompanionAccessCalls = (deleteCompanion.match(/(?<![.A-Za-z0-9_])(?:get|getAfter|exists|existsAfter)\s*\(/g) || []).length;
const claimAccessCalls = (claimCompanion.match(/(?<![.A-Za-z0-9_])(?:get|getAfter|exists|existsAfter)\s*\(/g) || []).length;
ok('rules access budget is bounded for 12-month delete', auditAccessCalls <= 4 && deleteCompanionAccessCalls <= 1 && claimAccessCalls <= 1 && (auditAccessCalls + deleteCompanionAccessCalls + 12*claimAccessCalls) <= 17);
ok('multi-month runtime still deletes every deterministic tuition claim',
  service.includes("for (const month of receiptMonths)") && service.includes("'tuitionClaims', `${name}__${month}`"));
ok('debt owner still ignores paidMonths after paidUntil by default',
  canonical.includes('paidMonths-after-paidUntil-ignored-for-debt') && canonical.includes('!trustFuturePaidMonths'));
ok('build token is R10', read('js/main.js').includes('a9r18-r15-1-finance-integrity-r10-20261208'));

// Runtime proof: after paidUntil rollback, a stale future paidMonths marker cannot hide debt.
globalThis.window=globalThis;
await import(pathToFileURL(path.join(root,'js/core/tuitionDebtCanonical.js')).href+`?r10=${Date.now()}`);
const p={status:'active',paidUntil:'2026-11',paidMonths:['2026-11','2026-12'],skippedMonths:[],tuitionFee:300000,admissionDate:'2026-01-01'};
const debt=globalThis.computeTuitionDebtCanonical(p,'2026-12',{name:'Bùi Long Huy',transactions:[]});
assert.deepEqual(debt.chargeableMonths,['2026-12']); cases.push('paidUntil rollback reopens December debt');

console.log(JSON.stringify({status:'PASS',cases},null,2));
