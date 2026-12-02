import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import { examLegacyScope } from '../exam-legacy-scope-r12/pin.mjs';
import { examUsability } from './pin.mjs';
import { restoreR12Runtime } from './scope.mjs';

export function verifyExamUsability(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id, examUsability.id);
    assert.equal(identity.indexesSHA256, examLegacyScope.indexesSHA256);
    assert.equal(identity.testOnly, true);
    const before = restoreR12Runtime(root);
    const read = filename => fs.readFileSync(path.join(root, filename), 'utf8');
    const reviewStart = '      function acceptsLegacyReview(';
    const nextRuleStart = '      function ';
    function outsideReview(rules) {
        const start = rules.indexOf(reviewStart);
        const end = rules.indexOf(nextRuleStart, start + reviewStart.length);
        assert(start > 0 && end > start);
        return rules.slice(0, start) + rules.slice(end);
    }
    const rules = read('firestore.rules');
    assert.equal(outsideReview(rules), outsideReview(before['firestore.rules']));
    assert(rules.includes('(!linkedReview && confirmation == null)'));
    assert(rules.includes("confirmation.get('uid', '') == request.auth.uid"));
    assert(rules.includes("confirmation.get('digest', '') == coverage.historyDigest"));

    const app = read('app.js');
    const scopedApp = app
        .replace("                : window.FinanceService?.examUnpaidLabel?.(id, view) || 'Chưa ghi nhận đóng phí');",
            "                : complete ? 'Chưa nộp — đã xác minh'\n                : view?.state === 'LOADING' ? 'Đang xác minh' : 'Chưa xác minh trạng thái');")
        .replace("expectedContext: _miExpectedContext, reviewModal: 'multiItemModal',", 'expectedContext: _miExpectedContext,')
        .replace("err?.code==='exam/review-required'", "err?.code==='exam/review-declined'");
    assert.equal(scopedApp, before['app.js']);
    assert(!read('js/services/finance.service.js').includes('window.confirm'));
    assert(!read('js/modules/superadmin.js').includes('data-sa-exam-activate'));
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin === identity.id && qr.pixelValidatorUnchanged);
    return { status: 'PASS', id: identity.id, runtimeSHA256: identity.runtimeSHA256, rulesSHA256: identity.rulesSHA256, qr };
}
