import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const cases = [];
const check = (name, cond) => { assert(cond, name); cases.push({name,status:'PASS'}); console.log('PASS', name); };

check('Cancellation deletes matching claim or proves it absent', /function\s+cancellationCompanionsR18\([\s\S]*?!existsAfter\(claim\)/m.test(rules));
check('Cancellation claim delete helper exists', /function\s+deleteCancelledClaimR15\s*\(/.test(rules));
check('Participant claim delete is explicitly allowed through cancellation helper', /match\s+\/examObligations\/\{period\}\/participants\/\{profileId\}[\s\S]*?allow\s+delete:\s*if\s+deleteCancelledClaimR15\(period,\s*profileId\)/m.test(rules));
check('Legacy retained-cancelled-claim helper is absent', !/retainCancelledClaimR15\s*\(/.test(rules));
check('Cancellation still requires admin-or-owner operator', /function\s+cancellationOperatorR15\s*\([\s\S]*?isClubAdmin\(clubId\)/m.test(rules));
check('Cancellation still requires matching cancellation audit create', /!exists\(record\)\s*&&\s*getAfter\(record\)\.data\s*==\s*marker/.test(rules));
check('Legacy Q4 2026 receipt bridge is scoped', /legacyQ42026ReceiptPeriodR18[\s\S]*marker\.period == '2026-Q4'/m.test(rules));

fs.writeFileSync(process.argv[2] || 'rules-delete-reversal-contract.json', JSON.stringify({status:'PASS', layer:'static Firestore Rules contract; not emulator execution', cases}, null, 2)+'\n');
