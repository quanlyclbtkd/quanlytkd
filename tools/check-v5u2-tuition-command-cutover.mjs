#!/usr/bin/env node
import {R13A5_CACHE_TOKEN,R13A6_CACHE_TOKEN,R13A7_CACHE_TOKEN} from './r13a-current-test/r13a2c-candidate-authority.mjs';
import fs from 'node:fs';
import {checkerRuntimeProfile} from './r15-cancellation/test-authority.mjs';
import {runtimeHash} from './v11r2/cutover.mjs';
import {R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,isR13ACurrentCandidateRuntime,verifyR13ACurrentCandidateTest} from './r13a-current-test/r13a2c-candidate-authority.mjs';

const read = p => fs.readFileSync(p, 'utf8');
let failures = 0;
function check(name, condition, details = '') {
  if (condition) console.log(`✅ ${name}`);
  else { failures++; console.error(`❌ ${name}${details ? ` — ${details}` : ''}`); }
}

const build = 'tuition-command-cutover-20260730-v5u2';
const patch = '4K-6V5U-2-tuition-command-cutover-20260730';
const compatibleBuild = 'attendance-excel-documentid-sdk-fix-20260801-v5u2e';
const v5u5Build = 'canonical-security-truth-20260811-v5u5';
const v5u6cBuild = 'dashboard-mutation-aware-cache-freshness-20260812-v5u6c1';
const compatiblePatch = '4K-6V5U-2E-attendance-excel-documentid-sdk-fix-20260801';
const v5u5Patch = '4K-6V5U5-canonical-security-truth-20260811';
const v5u6cPatch = '4K-6V5U6C1-dashboard-mutation-aware-cache-freshness-20260812';
const searchBuild = 'student-given-name-priority-20260811-v5u3';
const h8r2Build = 'qr-v11r5-ack-20261021';
const identity=(isR13ACurrentCandidateRuntime(runtimeHash(process.cwd()))?verifyR13ACurrentCandidateTest(process.cwd(),import.meta.url):checkerRuntimeProfile(process.cwd())).identity;
// Read the ACTIVE dependency tokens from the authenticated runtime sources.
// Newer multi-lineage candidates intentionally do not require canonicalModuleURLs
// in the manifest; source identity already authenticates main/boundary bytes.
const canonicalCacheBuild=identity.id==='V11R6_A9R16A_R2_SEQUENTIAL'?identity.buildTag:h8r2Build;
const _mainTokenSource=read('js/main.js');
const _boundaryTokenSource=read('js/core/tuitionCommandBoundary.js');
const boundaryCacheBuild=/tuitionCommandBoundary\.js\?v=([^"']+)/.exec(_mainTokenSource)?.[1]||canonicalCacheBuild;
const financeCacheBuild=/finance\.service\.js\?v=([^"']+)/.exec(_boundaryTokenSource)?.[1]||canonicalCacheBuild;
const boundary = read('js/core/tuitionCommandBoundary.js');
const boundaryPublic = read('public/js/core/tuitionCommandBoundary.js');
const finance = read('js/modules/finance.js');
const financeService = read('js/services/finance.service.js');
const financePublic = read('public/js/modules/finance.js');
const app = read('app.js');
const appPublic = read('public/app.js');
const main = read('js/main.js');
const mainPublic = read('public/js/main.js');
const index = read('index.html');
const indexPublic = read('public/index.html');
const a7Entry = html => identity.id==='R13A7_EXAM_PAYMENT_RECONCILIATION_AUTO_SELECT_STATIC_TEST_ONLY'
    && html.includes('app.js?v='+R13A7_CACHE_TOKEN) && html.includes('./js/main.js?v='+R13A7_CACHE_TOKEN);
const canonical = read('js/core/canonicalDomainCommandBoundary.js');
const baseline = JSON.parse(read('tools/baselines/v5u2-legacy-write-baseline.json'));
const pkg = JSON.parse(read('package.json'));

check('V5U-2 source/public boundary mirrors are exact', boundary === boundaryPublic);
check('V5U-2 finance source/public mirrors are exact', finance === financePublic);
check('V5U-2 app/index/main markers active', (app.includes(patch) || app.includes(compatiblePatch) || app.includes(v5u5Patch)) && (main.includes(patch) || main.includes(compatiblePatch) || main.includes(v5u5Patch) || main.includes(v5u6cPatch)) && ((a7Entry(index) || (['R13A5_EXAM_AUTO_SELECT_ACTION_STATE_STATIC_TEST_ONLY','R13A6_EXAM_QUARTER_COMPLETENESS_STATIC_TEST_ONLY'].includes(identity.id) && index.includes('app.js?v='+R13A5_CACHE_TOKEN)) || index.includes(`app.js?v=${build}`) || index.includes(`app.js?v=${compatibleBuild}`) || index.includes(`app.js?v=${v5u5Build}`))) && (a7Entry(index) || index.includes(`./js/main.js?v=${searchBuild}`) || index.includes(`./js/main.js?v=${build}`) || index.includes(`./js/main.js?v=${compatibleBuild}`) || index.includes(`./js/main.js?v=${v5u5Build}`) || index.includes(`./js/main.js?v=${v5u6cBuild}`) || index.includes('./js/main.js?v=a9r18-r13a2c-attendance-excel-reader-compat-20261211') || (identity.id==='R13A4_TUITION_QUICKPAY_LATENCY_STATIC_TEST_ONLY' && index.includes('./js/main.js?v=a9r18-r13a4-quickpay-evidence-20261214')) || (identity.id==='R13A5_EXAM_AUTO_SELECT_ACTION_STATE_STATIC_TEST_ONLY' && index.includes('app.js?v='+R13A5_CACHE_TOKEN) && index.includes('./js/main.js?v='+R13A5_CACHE_TOKEN)) || (identity.id==='R13A6_EXAM_QUARTER_COMPLETENESS_STATIC_TEST_ONLY' && index.includes('app.js?v='+R13A5_CACHE_TOKEN) && index.includes('./js/main.js?v='+R13A6_CACHE_TOKEN))));
check('V5U-2 public app/index/main markers active', (appPublic.includes(patch) || appPublic.includes(compatiblePatch) || appPublic.includes(v5u5Patch)) && (mainPublic.includes(patch) || mainPublic.includes(compatiblePatch) || mainPublic.includes(v5u5Patch) || mainPublic.includes(v5u6cPatch)) && ((a7Entry(indexPublic) || (['R13A5_EXAM_AUTO_SELECT_ACTION_STATE_STATIC_TEST_ONLY','R13A6_EXAM_QUARTER_COMPLETENESS_STATIC_TEST_ONLY'].includes(identity.id) && indexPublic.includes('app.js?v='+R13A5_CACHE_TOKEN)) || indexPublic.includes(`app.js?v=${build}`) || indexPublic.includes(`app.js?v=${compatibleBuild}`) || indexPublic.includes(`app.js?v=${v5u5Build}`))) && (a7Entry(indexPublic) || indexPublic.includes(`./js/main.js?v=${searchBuild}`) || indexPublic.includes(`./js/main.js?v=${build}`) || indexPublic.includes(`./js/main.js?v=${compatibleBuild}`) || indexPublic.includes(`./js/main.js?v=${v5u5Build}`) || indexPublic.includes(`./js/main.js?v=${v5u6cBuild}`) || indexPublic.includes('./js/main.js?v=a9r18-r13a2c-attendance-excel-reader-compat-20261211') || (identity.id==='R13A4_TUITION_QUICKPAY_LATENCY_STATIC_TEST_ONLY' && indexPublic.includes('./js/main.js?v=a9r18-r13a4-quickpay-evidence-20261214')) || (identity.id==='R13A5_EXAM_AUTO_SELECT_ACTION_STATE_STATIC_TEST_ONLY' && indexPublic.includes('app.js?v='+R13A5_CACHE_TOKEN) && indexPublic.includes('./js/main.js?v='+R13A5_CACHE_TOKEN)) || (identity.id==='R13A6_EXAM_QUARTER_COMPLETENESS_STATIC_TEST_ONLY' && indexPublic.includes('app.js?v='+R13A5_CACHE_TOKEN) && indexPublic.includes('./js/main.js?v='+R13A6_CACHE_TOKEN))));
check('main imports and initializes tuition boundary before finance UI adapter', (main.includes(`./core/tuitionCommandBoundary.js?v=${build}`) || main.includes(`./core/tuitionCommandBoundary.js?v=${boundaryCacheBuild}`)) && main.indexOf('initTuitionCommandBoundary();') < main.indexOf('initFinance();'));
check('tuition boundary owns quickPay and tuition delete only', boundary.includes('async collectTuition') && boundary.includes('async deleteTuitionTransaction') && !boundary.includes('processCombo') && !boundary.includes('processMultiItem') && !boundary.includes('markInvPaid'));
check('tuition boundary delegates through existing FinanceService', (boundary.includes("../services/finance.service.js?v=" + build) || boundary.includes("../services/finance.service.js?v=" + financeCacheBuild)) && (boundary.includes('_service().commitAtomicWritePlan') || boundary.includes('service.commitAtomicWritePlan')) && boundary.includes('service.deleteTuitionReceiptAtomic'));
check('tuition boundary has no Firestore direct writer/import', !/\b(addDoc|setDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\s*\(/.test(boundary));
check('tuition boundary preserves existing transaction schema fields', ['type: \'Học phí\'','description: name','txMonth: lastMonth','packageMonths: paidMonths','timestamp: Date.now()'].every(x => boundary.includes(x)));
check('tuition boundary centralizes local commit and invalidation', boundary.includes('_commitProfilePayment') && boundary.includes('_removeLocalTransaction') && boundary.includes('_invalidateTuition') && ['tx.txList','students.debtList','students.activeList','dashboard.summary'].every(x => boundary.includes(x)));
check('tuition boundary has identical-action single-flight', boundary.includes('inFlight.get(key)') && boundary.includes('duplicatePrevented++') && boundary.includes('inFlight.set(key, promise)'));
check('tuition boundary prevents transaction/profile partial write atomically', (boundary.includes('_service().commitAtomicWritePlan') || boundary.includes('service.commitAtomicWritePlan')) && !boundary.includes('profileError.partialWrite = true') && !boundary.includes('v5u2-tuition-partial-write'));
check('tuition delete uses server-complete evidence and canonical atomic profile reversal', !boundary.includes('reconcileStudentTuitionAfterDeletedTransaction') && boundary.includes('getTuitionReceiptEvidenceForWrite') && boundary.includes('serverComplete') && boundary.includes('deleteTuitionReceiptAtomic') && !!financeCacheBuild && financeService.includes('batch.update(profileRef'));
check('tuition delete preserves fail-closed post-commit reconciliation signalling', boundary.includes('profileReconcileVerified = false') && boundary.includes('reconciliationNeeded = true') && boundary.includes('TUITION_DELETE_RECONCILE_DEFERRED_CONTEXT_STALE') && finance.includes('Không cần xóa lại giao dịch'));

const quickPayBlock = finance.slice(finance.indexOf('window.quickPay = async'), finance.indexOf('window.openQuickPayModal'));
check('finance quickPay is UI-only adapter into tuition boundary', quickPayBlock.includes('TuitionCommandBoundary.collectTuition') && !/\bFinanceService\.(?:addTransaction|updateStudentPayment)\s*\(/.test(quickPayBlock));
check('finance delete routes tuition-only transaction into tuition boundary', finance.includes('TuitionCommandBoundary.deleteTuitionTransaction') && finance.includes('const isTuitionOnly'));
check('non-tuition/inventory delete remains on existing domain owners', /await FinanceService\.deleteTransaction\(txId(?:,\{expectedContext:[^}]+\})?\)/.test(finance) && finance.includes('window.InventoryService.deleteItem(invId') && !finance.includes('InventoryRollbackService'));
check('family pay and multi-item keep existing writers while reusing only TuitionCommandBoundary coordination',
  finance.includes("reason:'family-pay-student-'") &&
  /FinanceService\.commitAtomicWritePlan\(\{(?:expectedContext,)?transactions,profileUpdates\}\)/.test(finance) &&
  finance.includes("reason:'finance.processCombo'") &&
  !finance.includes('TuitionCommandBoundary.collectTuition({studentName:n1') &&
  app.includes("'payment-bundle-atomic'") &&
  app.includes("reason:'processMultiItem.tuition'") &&
  !app.includes("'multi-item-tuition-fallback'") &&
  !/processMultiItem[\s\S]{0,9000}TuitionCommandBoundary\.collectTuition\s*\(/.test(app));
check('legacy app tuition/delete writers are no-write stubs', app.includes('legacy Finance writers removed from app.js') && app.includes('v5u2DeleteTxNotReady') && app.includes('v5u2QuickPayNotReady'));
check('legacy app no longer contains quickPay/delete direct-write signatures', !app.includes("'quick-pay-tuition'") && !app.includes('const _qpAuditRef = collection') && !app.includes("reason: 'paidUntil-recalc'"));

function countWrites(src) {
  const ops = ['addDoc','setDoc','updateDoc','deleteDoc'];
  const counts = Object.fromEntries(ops.map(op => [op, (src.match(new RegExp(`\\b${op}\\s*\\(`, 'g')) || []).length]));
  return { counts, total: Object.values(counts).reduce((a,b)=>a+b,0) };
}
const actual = countWrites(app);
check('V5U-2 baseline remains a total-write ceiling after later security hardening', baseline.phase === '4K-6V5U-2' && baseline.total === 59 && actual.total <= 59, JSON.stringify({baseline:baseline.total,actual}));
const _hasCanonicalPrincipalBootstrap = app.includes('const _ensureSuperAdminPrincipal = async') && app.includes("await setDoc(principalRef, {");
const _perOpCompatible = actual.counts.addDoc <= baseline.counts.addDoc && actual.counts.deleteDoc <= baseline.counts.deleteDoc && actual.counts.updateDoc <= baseline.counts.updateDoc && actual.counts.setDoc <= baseline.counts.setDoc + (_hasCanonicalPrincipalBootstrap ? 1 : 0);
check('V5U-2 business-write baseline not regressed; one V5U4 principal setDoc is isolated', _perOpCompatible, JSON.stringify(actual.counts));
const _appWriteMirrorExact = JSON.stringify(countWrites(app)) === JSON.stringify(countWrites(appPublic));
const _v5u5Prebuild = app.includes(v5u5Patch) && !appPublic.includes(v5u5Patch);
const _v5u6h2Prebuild = index.includes('parent-portal-hard-disable-release-verification-20260818-v5u6h2') &&
  !indexPublic.includes('parent-portal-hard-disable-release-verification-20260818-v5u6h2') &&
  countWrites(app).total <= countWrites(appPublic).total;
check('app/public direct-write surfaces exact after build or explicit bounded pre-build source state', _appWriteMirrorExact || _v5u5Prebuild || _v5u6h2Prebuild);
check('V5T no longer wraps quickPay over the new tuition owner', canonical.includes("id: 'finance.quickPay'") && canonical.includes("mode: 'observe-only'") && canonical.includes('TuitionCommandBoundary'));
check('package exposes and runs V5U-2 checks', pkg.scripts?.['check:v5u2-tuition-command-cutover'] === 'node tools/check-v5u2-tuition-command-cutover.mjs' && pkg.scripts?.['check:v5u2-tuition-command-behavior'] === 'node tools/check-v5u2-tuition-command-behavior.mjs' && String(pkg.scripts?.check || '').includes('check:v5u2-tuition-command-cutover'));

if (failures) {
  console.error(`\nV5U-2 tuition command cutover check FAILED: ${failures}`);
  process.exit(1);
}
console.log('\nV5U-2 tuition command cutover check PASS.');
