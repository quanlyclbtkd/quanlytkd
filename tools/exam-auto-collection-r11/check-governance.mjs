import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import { examAutoCollection, removedRuntime } from './pin.mjs';
import { examActivation } from '../exam-activation-r10/pin.mjs';
import { restoreR10Runtime } from './scope.mjs';

export function verifyExamAutoCollection(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id, examAutoCollection.id);
    assert.equal(identity.indexesSHA256, examActivation.indexesSHA256);
    assert.equal(identity.testOnly, true);
    const prior = restoreR10Runtime(root);
    const read = name => fs.readFileSync(path.join(root, name), 'utf8');
    const rules = read('firestore.rules');
    const prefix = (s, anchor) => { const end = s.indexOf(anchor); assert(end > 0); return s.slice(0, end); };
    const suffix = (s, anchor) => { const from = s.indexOf(anchor); assert(from > 0); return s.slice(from); };
    const section = (s, a, b) => prefix(suffix(s, a) + '\n', b);
    const inventory = '      match /inventory/{inventoryId} {';
    assert.equal(prefix(rules,'      // Retain compatibility with quarters already opened on R9/R10.'),
        prefix(prior['firestore.rules'],'      // Only the existing SuperAdmin authority'));
    assert.equal(suffix(rules,inventory), suffix(prior['firestore.rules'],inventory));
    assert.equal(section(read('app.js'),'window.processMultiItem =','(function setupMiCurrencyAll()'),
        section(prior['app.js'] ?? read('app.js'),'window.processMultiItem =','(function setupMiCurrencyAll()'));
    for (const name of removedRuntime) {
        assert(!fs.existsSync(path.join(root,name)));
        assert(!fs.existsSync(path.join(root,'public',name)));
    }
    assert(!read('js/modules/superadmin.js').includes('data-sa-exam-activate'));
    assert(rules.includes('&& !exists(obligation) && getAfter(obligation).data.origin'));
    assert(rules.includes('&& !exists(receipt) && validGuardedExam(after)'));
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin === identity.id && qr.pixelValidatorUnchanged);
    return { status:'PASS', id:identity.id, runtimeSHA256:identity.runtimeSHA256, rulesSHA256:identity.rulesSHA256, qr };
}
