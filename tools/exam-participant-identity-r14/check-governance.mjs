import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { examParticipantIdentityPin } from './pin.mjs';
import { restoreR13Runtime } from './scope.mjs';
import { examUsability } from '../exam-usability-r13/pin.mjs';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';

const allowedBehaviorFiles = new Set([
    'js/core/examHistoryInventory.js', 'js/core/examLegacyScope.js',
    'js/core/examQuarterLedger.js', 'js/services/finance.service.js',
]);

export function verifyExamParticipantIdentityCheckpoint(root) {
    const { identity } = verifyRuntimeProfile(root);
    assert.equal(identity.id, examParticipantIdentityPin.id);
    assert.equal(identity.testOnly, true);
    assert.equal(identity.rulesSHA256, examUsability.rulesSHA256);
    assert.equal(identity.indexesSHA256, examUsability.indexesSHA256);
    assert.equal(identity.examWriteContract, examUsability.examWriteContract);
    assert.equal(identity.examCoverageContract, examUsability.examCoverageContract);
    const parent = restoreR13Runtime(root);
    for (const [filename, original] of Object.entries(parent)) {
        if (original === null || allowedBehaviorFiles.has(filename)) continue;
        const current = fs.readFileSync(path.join(root, filename), 'utf8');
        assert.equal(current.replaceAll('a9r18-exam-financial-authority-r14-r1-20261203', 'a9r18-exam-usability-r13-20261202'), original, filename);
    }
    return { status: 'PASS', id: identity.id, runtimeSHA256: identity.runtimeSHA256, scope: 'G1_PARTICIPANT_IDENTITY', testOnly: true };
}
