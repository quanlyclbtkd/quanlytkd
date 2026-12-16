import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { checkerFinancialAuthority } from './r15-cancellation/test-authority.mjs';
import { runtimeHash } from './v11r2/cutover.mjs';
import { R13A2D_RUNTIME_SHA256, R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,R13A5_MANIFEST,R13A6_MANIFEST,R13A7_MANIFEST,R13A8_MANIFEST,R13A9R2_MANIFEST,R13A10_MANIFEST,R13A11_MANIFEST,R13A12_MANIFEST,R13A13R2_MANIFEST,R13A14R2_MANIFEST,R13A14R3_MANIFEST,R13A15_MANIFEST,R13A16_MANIFEST, verifyR13ACurrentCandidateTest } from './r13a-current-test/r13a2c-candidate-authority.mjs';
const ROOT = process.cwd();
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT,p))).digest('hex');
let pass=0, fail=0;
const check=(n,ok,d='')=>{console.log(`${ok?'PASS':'FAIL'} ${n}${d?` :: ${d}`:''}`);ok?pass++:fail++;};
const manifests = {
  [R13A2D_RUNTIME_SHA256]: 'tools/r13a-current-test/R13A2D_FINANCE_RUNTIME_CANDIDATE_MANIFEST.json',
  [R13A3_RUNTIME_SHA256]: 'tools/r13a-current-test/R13A3_COACH_MOBILE_LOGOUT_CANDIDATE_MANIFEST.json',
  [R13A4_RUNTIME_SHA256]: 'tools/r13a-current-test/R13A4_TUITION_QUICKPAY_TIMEOUT_LATENCY_CANDIDATE_MANIFEST.json',
  [R13A5_RUNTIME_SHA256]: R13A5_MANIFEST,
  [R13A6_RUNTIME_SHA256]: R13A6_MANIFEST,
  [R13A7_RUNTIME_SHA256]: R13A7_MANIFEST,
    [R13A8_RUNTIME_SHA256]: R13A8_MANIFEST,
    [R13A9R2_RUNTIME_SHA256]: R13A9R2_MANIFEST,
    [R13A10_RUNTIME_SHA256]: R13A10_MANIFEST,
    [R13A11_RUNTIME_SHA256]: R13A11_MANIFEST,
    [R13A12_RUNTIME_SHA256]: R13A12_MANIFEST,
    [R13A13R2_RUNTIME_SHA256]: R13A13R2_MANIFEST,
    [R13A14R2_RUNTIME_SHA256]: R13A14R2_MANIFEST,
    [R13A14R3_RUNTIME_SHA256]: R13A14R3_MANIFEST,
    [R13A15_RUNTIME_SHA256]: R13A15_MANIFEST,
    [R13A16_RUNTIME_SHA256]: R13A16_MANIFEST,
};
const manifest = manifests[runtimeHash(ROOT)];
const authority = manifest ? (() => {
  const verified = verifyR13ACurrentCandidateTest(ROOT, import.meta.url);
  const bytes = fs.readFileSync(path.join(ROOT, manifest));
  const m = JSON.parse(bytes);
  return {identity:{...verified.identity, manifestSHA256:crypto.createHash('sha256').update(bytes).digest('hex'),
    testOwnerBudget:m.testOwnerBudget || '22/38/16'}, currentManifest:{...m, canonicalRuntimeFiles:m.files}};
})() : checkerFinancialAuthority(ROOT);
const { identity, currentManifest } = authority;
const sourceManifest = currentManifest ?? JSON.parse(fs.readFileSync(path.join(ROOT,'tools/v11r2/manifests/V11R6_A9R18_QR_MULTIITEM_MONTH_AUTHORITY_R1_2D1.json'),'utf8'));
const isQuarterReadScope = ['quarter-read-only-v1','quarter-guarded-receipt-v1'].includes(identity.examWriteContract);
const expectedOwnerBudget = identity.testOwnerBudget ?? (isQuarterReadScope ? '25/42/16' : currentManifest ? '24/43/16' : '26/43/16');
console.log(`SYSTEM_SYNC_SOURCE_IDENTITY=${identity.id}`);
if (currentManifest) console.log(`SYSTEM_SYNC_CURRENT_MANIFEST_SHA256=${identity.manifestSHA256}`);
const frozen = [
  'js/core/debtProfileReadBoundary.js','js/services/finance.service.js','js/services/inventory.service.js','js/services/students.service.js',
  'js/core/tuitionCommandBoundary.js','js/core/tuitionDebtCanonical.js','js/ui/render/renderFinance.js','js/modules/finance/finance.pagination.js',
  'js/modules/dashboard.js','js/modules/attendance.js','js/services/attendance.service.js','js/core/studentSearchIndex.js','js/listeners/profiles.listeners.js'
];
const historicalPresentationOnly = currentManifest ? {} : Object.freeze({
  // R1.4B changes only branch display text encoding in Dashboard; bStats/authority remains covered by Dashboard ownership/cache/hydration gates.
  'js/modules/dashboard.js': new Set([sourceManifest.canonicalRuntimeFiles['js/modules/dashboard.js'], '37901bd51ef587cba033e6020b1391f746b9ad1cf41b35f3537bfebf82dba9df'])
});
for (const file of frozen) {
  const accepted = historicalPresentationOnly[file]
    ? historicalPresentationOnly[file].has(sha(file))
    : sourceManifest.canonicalRuntimeFiles[file] === sha(file);
  check(`Frozen authority unchanged: ${file}`, accepted);
}
check('Firestore rules unchanged', sourceManifest.rulesSHA256 === sha('firestore.rules'));
check('Firestore indexes unchanged', sourceManifest.indexesSHA256 === sha('firestore.indexes.json'));
const students=fs.readFileSync(path.join(ROOT,'js/modules/students.js'),'utf8');
const add=students.slice(students.indexOf('window.addNewStudent = async'), students.indexOf('// ════════════════════════════════════════════════════════════════\n    // XEM / SỬA HỒ SƠ'));
check('Admission retains one canonical batch', (add.match(/writeBatch\(_db\(\)\)/g)||[]).length===1 && (add.match(/await batch\.commit\(\)/g)||[]).length===1);
check('Admission adds no Firestore read/listener owner', !/getDoc\(|getDocs\(|onSnapshot\(/.test(add));
check('Admission retains Debt profile-ACK ownership branch', add.includes('isProfileAckOwnedOperation?.(syncOperationId)'));
check('Admission retains context-safe stale exit', add.includes('FinanceService.isFinancialWriteContextCurrent(admissionContext)'));
const sec=spawnSync(process.execPath,['tools/check-production-security-trust-boundary.mjs'],{cwd:ROOT,encoding:'utf8',maxBuffer:20*1024*1024});
process.stdout.write(sec.stdout||''); process.stderr.write(sec.stderr||'');
const counts=(sec.stdout||'').match(/Hard static counts:\s*\{\s*getDoc:\s*(\d+),\s*getDocs:\s*(\d+),\s*onSnapshot:\s*(\d+)\s*\}/);
check('Official Firestore ownership gate passes', sec.status===0, `rc=${sec.status}`);
check(`Firestore owner counts remain ${expectedOwnerBudget}`, counts?.slice(1).join('/') === expectedOwnerBudget, counts ? counts[0] : 'counts missing');
console.log(`\nR1.3 SYSTEM SYNC STABILITY: ${pass} PASS / ${fail} FAIL`);
if (currentManifest) console.log(`SYSTEM_SYNC_CURRENT_LINEAGE_RESULT=${fail ? 'FAIL' : 'PASS'}`);
if(fail) process.exitCode=1;
