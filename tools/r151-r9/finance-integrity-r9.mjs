import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2] || '.');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const rules = read('firestore.rules');
const service = read('js/services/finance.service.js');
const boundary = read('js/core/tuitionCommandBoundary.js');
const canonicalSource = read('js/core/tuitionDebtCanonical.js');
const cases=[];
const ok=(name,cond)=>{assert.ok(cond,name);cases.push(name);};

ok('delete audit v3 keeps raw CAS state',
  service.includes("schema:'tuition-delete-audit-v3'") &&
  service.includes('expectedPaidUntilRaw') && service.includes('expectedPaidMonthsRaw') && service.includes('receiptMonthsRaw'));
ok('boundary passes raw server profile state',
  boundary.includes('expectedPaidUntilRaw: latestProfile.paidUntil') &&
  boundary.includes('expectedPaidMonthsRaw: Array.isArray(latestProfile.paidMonths)') &&
  boundary.includes('expectedReceiptMonthsRaw: rawReceiptMonths'));
ok('rules compare exact raw before state',
  rules.includes("data.schema == 'tuition-delete-audit-v3'") &&
  rules.includes("beforeProfile.get('paidUntil', '') == data.expectedPaidUntilRaw") &&
  rules.includes("beforeProfile.get('paidMonths', []) == data.expectedPaidMonthsRaw"));
ok('all tuition-only deletes require CAS companion',
  rules.includes('pureTuitionReceiptR18(resource.data)') && rules.includes('? tuitionDeleteCompanionR18(transactionId)'));
ok('tuition claim cleanup is mandatory for claimed receipts',
  rules.includes('allTuitionClaimsGoneR19(data)') && rules.includes("data.claimSchema != 'tuition-claim-v1'") && rules.includes('tuitionClaimGoneR19(data, 11)'));
ok('legacy tuition shape allowed without Exam fields',
  rules.includes("|| (months is list && months.size() > 0)") && rules.includes('ordinaryFinance(receipt) && !examPaymentFields(receipt)'));
ok('typed mixed Inventory/Other receipts cannot enter tuition-only delete path',
  rules.includes('typedTuitionOnlyPartsR19(receipt)') && rules.includes("parts.get('inventory', []).size() == 0") && rules.includes("parts.get('other', []).size() == 0"));
ok('debt canonical ignores future paidMonths by default',
  canonicalSource.includes('paidMonths-after-paidUntil-ignored-for-debt') && canonicalSource.includes('!trustFuturePaidMonths'));
ok('settlement does not trust future paidMonths by default',
  canonicalSource.includes('paidMonths.includes(target) && (!paidUntil || target <= paidUntil || trustFuturePaidMonths)'));

// Runtime proof for debt projection after a stale/deleted receipt.
globalThis.window = globalThis;
await import(pathToFileURL(path.join(root,'js/core/tuitionDebtCanonical.js')).href + `?r9=${Date.now()}`);
const profile = {
  status:'active', paidUntil:'2026-11', paidMonths:['2026-11','2026-12'], skippedMonths:[], tuitionFee:300000,
  admissionDate:'2026-01-01'
};
const debt = globalThis.computeTuitionDebtCanonical(profile,'2026-12',{name:'Bùi Long Huy',transactions:[]});
assert.deepEqual(debt.chargeableMonths,['2026-12']);
assert.deepEqual(debt.ignoredFuturePaidMonthsAfterPaidUntil,['2026-12']);
cases.push('manual paidUntil rollback reopens December debt despite stale paidMonths');
const settle = globalThis.getTuitionMonthSettlement(profile,'2026-12',{name:'Bùi Long Huy',transactions:[],allowTransactionFallback:false});
assert.equal(settle.paid,false);
cases.push('settlement boundary reopens month after paidUntil');
const trusted = globalThis.getTuitionMonthSettlement(profile,'2026-12',{trustFuturePaidMonths:true,allowTransactionFallback:false});
assert.equal(trusted.paid,true);
cases.push('explicit trustFuturePaidMonths remains available');

console.log(JSON.stringify({status:'PASS',cases},null,2));
