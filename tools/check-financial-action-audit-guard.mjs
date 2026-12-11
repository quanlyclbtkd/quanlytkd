#!/usr/bin/env node
import { usesQuarterReadOnlyContract, restoreR3Runtime } from './exam-quarter-r4/scope.mjs';
import fs from 'node:fs';
import { usesTypedQuarterContract, verifyExamCancellationHeld } from './exam-financial-schema-r14/protected-contract.mjs';

function read(path) {
  return fs.readFileSync(path, 'utf8');
}
function pass(msg) { console.log('✅', msg); }
function fail(msg) { console.error('❌', msg); process.exitCode = 1; }
function must(cond, msg) { cond ? pass(msg) : fail(msg); }

const app = read('app.js');
const finance = read('js/modules/finance.js');
const inventory = read('js/modules/inventory.js');
const tuitionBoundary = read('js/core/tuitionCommandBoundary.js');
const main = read('js/main.js');
const index = read('index.html');
const pkg = JSON.parse(read('package.json'));
const modPath = 'js/core/financialActionAuditGuard.js';
const mod = fs.existsSync(modPath) ? read(modPath) : '';

console.log('🔎 Phase 4K-6N — Financial Action Audit Trail + Write Intent Guard check');

must(fs.existsSync(modPath), 'Có js/core/financialActionAuditGuard.js');
must(mod.includes('guardFinancialWriteIntent'), 'Module có guardFinancialWriteIntent');
must(mod.includes('recordFinancialActionAudit'), 'Module có recordFinancialActionAudit');
must(mod.includes('withFinancialWriteIntent'), 'Module có withFinancialWriteIntent');
must(mod.includes('financial_audit'), 'Audit trail ghi best-effort vào collection financial_audit');
must(mod.includes('debugFinancialActionAuditGuard'), 'Có debugFinancialActionAuditGuard');
must(mod.includes('debugFinancialActionAuditTrail'), 'Có debugFinancialActionAuditTrail');
must(mod.includes("'tuition.quickPay'") && mod.includes("'multiitem.pay'") && mod.includes("'transaction.delete'") && mod.includes("'inventory.markPaid'") && mod.includes("'exam.cancelPayment'"), 'Danh sách action tài chính trọng yếu có trong allow-list');

must(main.includes("import { initFinancialActionAuditGuard }"), 'main.js import initFinancialActionAuditGuard');
must(main.includes('initFinancialActionAuditGuard()'), 'main.js khởi tạo FinancialActionAuditGuard');
must(main.includes("APP_BUILD_VERSION = '4K-6N-financial-action-audit-trail-write-intent-20260608'"), 'APP_BUILD_VERSION đã cập nhật 4K-6N');
must(main.includes('debugFinancialActionAuditGuard') && main.includes('debugFinancialActionAuditTrail'), 'debugRuntimeSmokeTest include FinancialActionAudit debug');
must(index.includes('financial-action-audit-trail-write-intent-20260608'), 'index.html cache bust 4K-6N');

must(tuitionBoundary.includes("_guard('tuition.quickPay'"), 'quickPay có Write Intent Guard tại TuitionCommandBoundary');
must(tuitionBoundary.includes("_audit('tuition.quickPay', 'before'") && tuitionBoundary.includes("_audit('tuition.quickPay', 'after'") && tuitionBoundary.includes("_audit('tuition.quickPay', 'error'"), 'quickPay có audit before/after/error tại owner mới');
must(app.includes("guardFinancialWriteIntent('multiitem.pay'"), 'processMultiItem pay có Write Intent Guard');
must(app.includes("recordFinancialActionAudit('multiitem.pay', 'before'") && app.includes("recordFinancialActionAudit('multiitem.pay', 'after'") && app.includes("recordFinancialActionAudit('multiitem.pay', 'error'"), 'processMultiItem pay có audit before/after/error');
must((tuitionBoundary.includes("_guard('transaction.delete'") || tuitionBoundary.includes("_guardIntent('transaction.delete'")) && finance.includes("guardFinancialWriteIntent('transaction.delete'"), 'deleteTx có guard cho cả tuition và non-tuition path');
const financeDeleteAudit = stage => new RegExp(`recordFinancialActionAudit\\?\\.\\(\\s*['"]transaction\\.delete['"]\\s*,\\s*['"]${stage}['"]`).test(finance);
must(tuitionBoundary.includes("_audit('transaction.delete', 'before'") && tuitionBoundary.includes("_audit('transaction.delete', 'after'") && tuitionBoundary.includes("_audit('transaction.delete', 'error'") && ['before','after','error'].every(financeDeleteAudit), 'deleteTx có audit before/after/error ở đúng owner');
must((inventory.includes("guardFinancialWriteIntent('inventory.markPaid'") || inventory.includes("_financialIntent('inventory.markPaid'")) && inventory.includes('InventoryService.markPaid(invId)'), 'markInvPaid tại owner Kho có Write Intent Guard');
must((inventory.includes("recordFinancialActionAudit?.('inventory.markPaid', stage") || inventory.includes("_financialAudit('inventory.markPaid', stage")) && ["audit('before'", "audit('after'", "audit('error'"].every(x => inventory.includes(x)), 'markInvPaid tại owner Kho có audit before/after/error');
const r4 = usesQuarterReadOnlyContract();
const currentQuarter = usesTypedQuarterContract();
const cancellationAdapter = app.match(/window\.cancelExamPayment = async function\(([^)]*)\)/)?.[1];
if (r4) {
  const owner = app.slice(app.indexOf('window.cancelExamPayment = async'), app.indexOf('// ─── Phase 4K-4H: Debug helpers'));
  must(/exam(?:WriteHold|Cancellation)Message/.test(owner) && owner.includes('return false') &&
    !/(guardFinancialWriteIntent|recordFinancialActionAudit|\.cancelExamPayment\(|deleteDoc\()/.test(owner),
    'R4 Exam cancel holds before audit and writes');
}
if (currentQuarter) {
  await verifyExamCancellationHeld();
  pass('Giữ Hủy trước audit và mọi thao tác Firestore khi phiên chưa đủ điều kiện');
} else {
  const auditOwner = r4 ? restoreR3Runtime(process.cwd()).restored['app.js'] : app;
  must(auditOwner.includes("guardFinancialWriteIntent('exam.cancelPayment'"), 'cancelExamPayment có Write Intent Guard');
  must(auditOwner.includes("recordFinancialActionAudit('exam.cancelPayment', 'before'") && auditOwner.includes("recordFinancialActionAudit('exam.cancelPayment', 'after'") && auditOwner.includes("recordFinancialActionAudit('exam.cancelPayment', 'error'"), 'cancelExamPayment có audit before/after/error');
}

must(app.includes('window.processMultiItem = async (action) =>'), 'processMultiItem vẫn tồn tại');
must(app.includes("paidUntil: _resultPaidUntil") && app.includes("paidMonths: arrayUnion(...packageMonths)") && /_batch\.update\(doc\(db, 'clubs', (?:currentClubId|_miClubId), 'profiles', name\)/.test(app), 'processMultiItem giữ paidUntil monotonic/paidMonths trong cùng atomic batch và fail-closed nếu profile biến mất');
must(/window\.quickPay\s*=\s*async\s*\(name, monthsStr, branch, defaultFee, skipPrompt(?:, intentSnapshot = null)?\)/.test(finance), 'quickPay UI adapter vẫn tồn tại');
must(finance.includes('window.deleteTx = async (id, relatedInvId)'), 'deleteTx UI adapter vẫn tồn tại');
must(app.includes('window.markInvPaid = async (invId)'), 'markInvPaid vẫn tồn tại');
if (currentQuarter && cancellationAdapter === 'txId, profileId, button') {
  const exam = read('js/listeners/exam.listeners.js');
  must(app.includes('window.ExamCancellationView.confirm(txId, profileId, button)') &&
    /FinanceService\.cancelExamPayment\(\{\s*receiptId:\s*txId,\s*profileId,\s*period:\s*view\.period,\s*reason,\s*revision:[\s\S]{0,160}amount:\s*record\.amount\s*\}\)/.test(exam),
    'cancelExamPayment chuyển đúng ID phiếu, ID hồ sơ và quý cho FinanceService');
} else {
  must(cancellationAdapter === 'txId, studentName', 'cancelExamPayment vẫn tồn tại');
}

must(pkg.scripts['check:financial-action-audit-guard'] === 'node tools/check-financial-action-audit-guard.mjs', 'package.json có check:financial-action-audit-guard');
must(pkg.scripts['check:all'] && pkg.scripts['check:all'].includes('check:financial-action-audit-guard'), 'check:all include financial-action-audit-guard');
must(pkg.scripts['check:all:critical'] && pkg.scripts['check:all:critical'].includes('check:financial-action-audit-guard'), 'check:all:critical include financial-action-audit-guard');

if (process.exitCode) {
  console.error('\n❌ Financial Action Audit Guard check FAILED');
  process.exit(process.exitCode);
}
console.log('\n✅ Financial Action Audit Guard check PASSED');
