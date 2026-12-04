import assert from 'node:assert/strict';
import { examParticipantIdentityPin, runtimeDeltaSHA256 } from './pin.mjs';
import { examUsability } from '../exam-usability-r13/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR13Runtime(root) {
    const runtime = runtimeHash(root);
    assert.equal(runtime, examParticipantIdentityPin.runtimeSHA256);
    assert.equal(verifySourceIdentity(root, runtime).id, examParticipantIdentityPin.id);
    return reversePinnedRuntime(root, examUsability, 'tools/exam-participant-identity-r14/runtime-delta.json', runtimeDeltaSHA256,
        { 'js/core/examParticipantIdentity.js': null });
}
