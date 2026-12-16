#!/usr/bin/env node
import {trialRequested,verifyExperimentalAuthority,reconstructG1File,rerunHistoricalGate} from './r15-cancellation/test-authority.mjs';
import { restoreR13Runtime } from './exam-participant-identity-r14/scope.mjs';
import { examParticipantIdentityPin } from './exam-participant-identity-r14/pin.mjs';
import { restoreR12Runtime } from './exam-usability-r13/scope.mjs';
import { examUsability } from './exam-usability-r13/pin.mjs';
import { restoreR11Runtime } from './exam-legacy-scope-r12/scope.mjs';
import { examLegacyScope } from './exam-legacy-scope-r12/pin.mjs';
import { restoreR10Runtime } from './exam-auto-collection-r11/scope.mjs';
import { examAutoCollection } from './exam-auto-collection-r11/pin.mjs';
import {examActivation} from './exam-activation-r10/pin.mjs';
import {restoreR9Runtime} from './exam-activation-r10/scope.mjs';
import { examQuarterR4 } from './exam-quarter-r4/pin.mjs';
import { usesQuarterReadOnlyContract, restoreR3Runtime } from './exam-quarter-r4/scope.mjs';
import { examGuardedCollection } from './exam-collection-r9/pin.mjs';
import { restoreR8Runtime } from './exam-collection-r9/scope.mjs';
import { runtimeHash } from './v11r2/cutover.mjs';
import { R13A2D_RUNTIME_SHA256, R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,verifyR13ACurrentCandidateTest } from './r13a-current-test/r13a2c-candidate-authority.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';

const root = process.cwd();
const currentA2D = [R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256].includes(runtimeHash(root));
let pass = 0, fail = 0;
const ok = (name, cond, detail='') => { if (cond) { pass++; console.log('✅ '+name); } else { fail++; console.error('❌ '+name+(detail?' — '+detail:'')); } };
const run = (label, rel) => {
  console.log(`\n=== ${label} ===`);
  const r = spawnSync(process.execPath, [path.resolve(root, rel), root], { cwd: root, stdio: 'inherit' });
  ok(label+' behavioral group exits 0', r.status === 0, `rc=${r.status}`);
};
run('A-G Delete Context / Reconcile', currentA2D ? 'tools/r1_2a1/check-delete-context-current.mjs' : 'tools/r1_2a1/check-delete-context.mjs');
run('H-K Post-ACK Final Tail', 'tools/r1_2a1/check-post-ack-tail.mjs');
run('L-N Financial Audit Original Intent', 'tools/r1_2a1/check-audit-context.mjs');

const read = f => fs.readFileSync(path.resolve(root,f),'utf8');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.resolve(root,f))).digest('hex');
const tcb=read('js/core/tuitionCommandBoundary.js'), svc=read('js/services/finance.service.js'), fin=read('js/modules/finance.js'), app=read('app.js'), audit=read('js/core/financialActionAuditGuard.js'), pkg=JSON.parse(read('package.json'));
ok('P1 R1.2 month authority remains selected/canonical months',/const paidMonths = monthsList\.slice\(\)/.test(tcb)&&!/Math\.(floor|round|ceil)\s*\([^)]*numericAmount\s*\//.test(tcb));
ok('P2 delete captures financial operation context before deferred _run',tcb.indexOf('captureFinancialWriteContext?.()')<tcb.indexOf("_run('tuition.deleteTransaction'"));
ok('P3 delete single-flight identity includes financial context token',tcb.includes('financialWriteContextToken?.(operationContext)')&&tcb.includes('const deleteIdentity = `${operationToken}|${id}`'));
ok('P4 delete evidence derives multi-month proof from the original operation context', currentA2D ? (tcb.includes('getTuitionProfileForDelete?.({ studentName, expectedContext: operationContext })') && tcb.includes('getTuitionReceiptEvidenceForWrite?.({') && tcb.includes('targetMonths: deletedMonths, expectedContext: operationContext') && tcb.includes('deleteTuitionReceiptAtomic?.({')) : (tcb.includes('captureWriteEvidenceContext?.(month, operationContext)')&&tcb.includes('expectedContext:evidenceContext') && tcb.includes('months:deletedMonths')));
ok('P5 delete/profile service APIs remain backward compatible with optional expectedContext',svc.includes('async deleteTransaction(txId, { expectedContext = null } = {})')&&svc.includes('async updateProfileAfterTxDelete(studentName, newPaidUntil, deletedMonths, { expectedContext = null } = {})'));
ok('P6 context-bound delete/profile refs use original club',svc.includes("const clubId = expectedContext?.clubId || _clubId()")&&svc.includes("doc(_db(), 'clubs', clubId, 'transactions', id)")&&svc.includes("doc(_db(), 'clubs', clubId, 'profiles', studentName)"));
ok('P7 QuickPay/Form/Combo final tail recheck original context',fin.includes('!_finCtxCurrent(intent.financialContext)')&&fin.includes('!_finCtxCurrent(expectedContext)'));
ok('P8 MultiItem pay final tail rechecks original context',app.includes("if(action==='pay'&&!_miContextCurrent())"));
ok('P9 trusted explicit audit intent controls original club/user snapshot',audit.includes('trustedExplicitIntent ? trustedExplicitIntent.clubId : _getClubId()')&&audit.includes('trustedExplicitIntent ? trustedExplicitIntent.user : _getUserInfo()'));
ok('P10 untrusted explicit audit intent is not persisted',audit.includes('if (!explicitIntent || trustedExplicitIntent)')&&audit.includes('audit-untrusted-intent'));
ok('P11 Tuition collect/delete and MultiItem pass same audit intent through stages',tcb.includes("_audit('tuition.quickPay', 'before', auditPayload, auditIntent)")&&tcb.includes("_audit('transaction.delete', 'before', auditPayload, auditIntent)")&&app.includes("{ intent: _miAuditIntent }"));
ok('P12 Debt canonical helper matches exact protected contract for this runtime',sha('js/core/tuitionDebtCanonical.js')===(currentA2D?'5c8a783af1348601fbcfeacf3c226a9d0d5ce006a4498c2956ae4089ed3471f8':'3755b877d8e0be7cc72aa986eca3b3e723d493717fa6631de4fe1d367327e92e'));
const protectedRulesSHA = '1aa7fd38544142dcb82dbd8809f9ea65d6c77dc6427f60934e3333005062e6b3';
const r4Rules = usesQuarterReadOnlyContract(root);
const rulesBeforeQuarterSeal = r4Rules
    ? crypto.createHash('sha256').update(restoreR3Runtime(root).restored['firestore.rules']).digest('hex')
    : sha('firestore.rules');
const r13 = runtimeHash(root) === examParticipantIdentityPin.runtimeSHA256 ? restoreR13Runtime(root) : {};
const r12 = runtimeHash(root, r13) === examUsability.runtimeSHA256 ? restoreR12Runtime(root, r13) : r13;
const r11 = runtimeHash(root, r12) === examLegacyScope.runtimeSHA256 ? restoreR11Runtime(root, r12) : {};
const r10 = runtimeHash(root, r11) === examAutoCollection.runtimeSHA256 ? restoreR10Runtime(root, r11) : {};
const r9 = runtimeHash(root, r10) === examActivation.runtimeSHA256 ? restoreR9Runtime(root, r10) : {};
const readOnlyRulesHash = runtimeHash(root, r9) === examGuardedCollection.runtimeSHA256
    ? crypto.createHash('sha256').update(restoreR8Runtime(root, r9)['firestore.rules']).digest('hex') : sha('firestore.rules');
const exactTrialRules = trialRequested() && (() => {
    const profile = verifyExperimentalAuthority(root);
    reconstructG1File(root, 'firestore.rules', profile);
    return rerunHistoricalGate(profile, 'tools/check-finance-delete-context-tail-r1-2a1.mjs');
})();
const currentRulesSHA = runtimeHash(root) === R13A16_RUNTIME_SHA256
    ? verifyR13ACurrentCandidateTest(root, import.meta.url).identity.rulesSHA256
    : '8b558facb817ebd5328d2727c69a7910150fbea148f23f1c872a11e70ec38afd';
ok('P13 Rules match exact protected contract for this runtime', currentA2D ? sha('firestore.rules')===currentRulesSHA : (exactTrialRules || (rulesBeforeQuarterSeal === protectedRulesSHA
    && (!r4Rules || readOnlyRulesHash === examQuarterR4.rulesSHA256))));
ok('P14 Indexes unchanged from protected R1.2A hash',sha('firestore.indexes.json')==='72ac0a7baf139b2ad52934be5efaf62c81dab8345be3d91ddf35700c949914f2');
ok('P15 new phase gate is included in default check',String(pkg.scripts?.check||'').includes('check:finance-delete-context-tail-r1-2a1'));
ok('P16 new phase gate is included in check:all',String(pkg.scripts?.['check:all']||'').includes('check:finance-delete-context-tail-r1-2a1'));
console.log(`\nFINANCE-DELETE-CONTEXT-TAIL-R1.2A1: ${fail?`FAIL ${fail}`:`PASS ${pass}/${pass}`}`);
if(fail)process.exit(1);
