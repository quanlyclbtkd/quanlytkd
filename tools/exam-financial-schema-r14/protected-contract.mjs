import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';

export function usesTypedQuarterContract(root = process.cwd()) {
    const html = fs.readFileSync(path.join(root,'index.html'),'utf8');
    const implementation = path.join(root,'js/core/examCollectionAuthority.js');
    return /import \{[^}]*\bfinancialTransactionReferences\b[^}]*\} from ['"]\.\/js\/core\/examFinancialDocument\.js\?v=/u.test(html)
        && fs.existsSync(implementation)
        && fs.readFileSync(implementation,'utf8').includes("TRUSTED_EXAM_CERTIFICATION_SCHEMA = 'trusted-exam-quarter-v2'");
}

export function typedQuarterSnapshot(period, revision = 'fixture-r14', blockedProfiles = {}) {
    return serverSnapshot({
        schema:'trusted-exam-quarter-v2', financialSchema:'typed-payment-parts-v2', phase:'ACTIVE',
        period, revision, unresolved:0, blockedProfiles, historyDigest:'a'.repeat(64),
    });
}
export function serverSnapshot(row) {
    return {exists:()=>row!==undefined,data:()=>row,metadata:{fromCache:false,hasPendingWrites:false}};
}

/** Check the current hold at both actual entry points, including the Admin path. */
export async function verifyExamCancellationHeld(root = process.cwd()) {
    const app = fs.readFileSync(path.join(root,'app.js'),'utf8');
    const left = app.indexOf('window.cancelExamPayment = async');
    const right = app.indexOf('// ─── Phase 4K-4H: Debug helpers',left);
    assert(left >= 0 && right > left);
    const {FinanceService} = await import(pathToFileURL(path.join(root,'js/services/finance.service.js')).href);
    const toasts = [];
    const forbidden = () => assert.fail('CANCELLATION_IO_OR_AUDIT_BEFORE_R15');
    const page = { userRole:'admin', FinanceService, showToast:message=>toasts.push(message),
        recordFinancialActionAudit:forbidden, guardFinancialWriteIntent:forbidden, _fb_init:new Proxy({}, {get:forbidden}) };
    vm.runInNewContext(app.slice(left,right),{window:page,deleteDoc:forbidden,updateDoc:forbidden,writeBatch:forbidden});
    const original = globalThis.window;
    globalThis.window = page;
    try {
        if (app.includes('window.ExamCancellationView.confirm(')) {
            const {confirmExamCancellation} = await import(pathToFileURL(path.join(root,'js/listeners/exam.listeners.js')).href);
            page.ExamCancellationView = {confirm:confirmExamCancellation};
        }
        assert.equal(await page.cancelExamPayment('demo-receipt','demo-student'),false);
        // R121G's UI owner now rejects an under-identified receipt before it can
        // reach the held FinanceService cancellation path. This is stricter than
        // the historical hold message and must remain I/O/audit-free.
        assert.deepEqual(toasts,['Phiếu lệ phí chưa đủ định danh để Hủy.']);
        page.userRole='viewer';
        assert.equal(await page.cancelExamPayment('demo-receipt','demo-student'),false);
        assert.equal(toasts.length,1);
        await assert.rejects(FinanceService.cancelExamPayment('demo-receipt'),{code:'exam/cancel-held'});
    } finally {
        if (original === undefined) delete globalThis.window;
        else globalThis.window = original;
    }
}
