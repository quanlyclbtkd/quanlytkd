import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import { examGuardedCollection } from './pin.mjs';
import { examQuarterRecovery } from '../exam-quarter-recovery-r8/pin.mjs';
import { restoreR8Runtime } from './scope.mjs';

const section = (source, start, end) => {
    const a = source.indexOf(start), b = source.indexOf(end, a);
    assert(a >= 0 && b > a, start);
    return source.slice(a, b);
};

export function verifyExamGuardedCollection(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id, examGuardedCollection.id);
    assert(identity.testOnly);
    assert.equal(identity.indexesSHA256, examQuarterRecovery.indexesSHA256);
    const previous = restoreR8Runtime(root);
    const read = name => fs.readFileSync(path.join(root, name), 'utf8');
    const rules = read('firestore.rules'), app = read('app.js'), service = read('js/services/finance.service.js');
    const before = '      // The new club field is outside clubAdminRootUpdateFieldsOnly.';
    const after = '      match /inventory/{inventoryId} {';
    assert.equal(rules.slice(0, rules.indexOf('      // Only the existing SuperAdmin authority')),
        previous['firestore.rules'].slice(0, previous['firestore.rules'].indexOf(before)));
    assert.equal(rules.slice(rules.indexOf(after)), previous['firestore.rules'].slice(previous['firestore.rules'].indexOf(after)));
    for (const [start, end] of [
        ['window.processBatchUpgrade =', 'window.renderExamList ='],
        ['window.finishExamSession =', 'window.updateNextBeltPreview ='],
        ["            if (window.processMultiItem.__atomicInFlight) {", "            const today = getLocalToday();"],
    ]) assert.equal(section(app, start, end), section(previous['app.js'], start, end), start);
    assert(rules.includes('!exists(obligation) && getAfter(obligation).data.receiptId == transactionId'));
    assert(rules.includes('!exists(receipt) && validGuardedExam(after)'));
    assert(!service.includes('onSnapshot(') && service.includes('stageExamReceipt(batch'));
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin === identity.id && qr.pixelValidatorUnchanged, JSON.stringify(qr));
    return { status:'PASS', id:identity.id, runtimeSHA256:identity.runtimeSHA256, rulesSHA256:identity.rulesSHA256, qr };
}
