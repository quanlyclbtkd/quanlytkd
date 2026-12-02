import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import { examGuardedCollection } from '../exam-collection-r9/pin.mjs';
import { examActivation } from './pin.mjs';
import { restoreR9Runtime } from './scope.mjs';

export function verifyExamActivation(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id, examActivation.id);
    assert.equal(identity.rulesSHA256, examGuardedCollection.rulesSHA256);
    assert.equal(identity.indexesSHA256, examGuardedCollection.indexesSHA256);
    assert(identity.testOnly);
    const previous = restoreR9Runtime(root);
    const read = name => fs.readFileSync(path.join(root,name),'utf8');
    const finance = read('js/services/finance.service.js');
    const oldFinance = previous['js/services/finance.service.js'];
    const fraction = (source, begin, end) => {
        const start = source.indexOf(begin), finish = source.indexOf(end,start);
        assert(start >= 0 && finish > start);
        return source.slice(start,finish);
    };
    assert.equal(fraction(finance,'    stageExamReceipt','    async examCommitError').split('        const fee = ')[1],
        fraction(oldFinance,'    stageExamReceipt','    async examCommitError').split('        const fee = ')[1]);
    assert.equal(fraction(read('app.js'), 'window.processMultiItem =', '(function setupMiCurrencyAll()'),
        fraction(previous['app.js'], 'window.processMultiItem =', '(function setupMiCurrencyAll()'));
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin === identity.id && qr.pixelValidatorUnchanged);
    return { status:'PASS', id:identity.id, runtimeSHA256:identity.runtimeSHA256, rulesSHA256:identity.rulesSHA256, qr };
}
