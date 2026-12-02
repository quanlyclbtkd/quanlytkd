import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import { examLegacyScope } from './pin.mjs';
import { examAutoCollection } from '../exam-auto-collection-r11/pin.mjs';
import { restoreR11Runtime } from './scope.mjs';

export function verifyExamLegacyScope(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id, examLegacyScope.id);
    assert.equal(identity.indexesSHA256, examAutoCollection.indexesSHA256);
    assert.equal(identity.testOnly, true);
    const prior = restoreR11Runtime(root);
    const read = name => fs.readFileSync(path.join(root,name),'utf8');
    const rules = read('firestore.rules');
    const before = '      function validExamPeriod(period) {';
    const after = '      match /inventory/{inventoryId} {';
    for (const source of [rules,prior['firestore.rules']]) {
        assert(source.indexOf(before) > 0 && source.indexOf(after) > source.indexOf(before));
    }
    assert.equal(rules.slice(0,rules.indexOf(before)),prior['firestore.rules'].slice(0,prior['firestore.rules'].indexOf(before)));
    assert.equal(rules.slice(rules.indexOf(after)),prior['firestore.rules'].slice(prior['firestore.rules'].indexOf(after)));
    const decline = "        if(err?.code==='exam/review-declined')return;\n";
    const currentApp = read('app.js');
    assert.equal(currentApp.split(decline).length, 2);
    assert.equal(currentApp.replace(decline,''),prior['app.js']);
    assert(rules.includes('&& !exists(obligation) && getAfter(obligation).data.origin'));
    assert(rules.includes("confirmation.get('uid', '') == request.auth.uid"));
    assert(!read('js/modules/superadmin.js').includes('data-sa-exam-activate'));
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin === identity.id && qr.pixelValidatorUnchanged);
    return {status:'PASS',id:identity.id,runtimeSHA256:identity.runtimeSHA256,rulesSHA256:identity.rulesSHA256,qr};
}
