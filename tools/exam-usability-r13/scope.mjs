import assert from 'node:assert/strict';
import { examUsability, runtimeDeltaSHA256 } from './pin.mjs';
import { examLegacyScope } from '../exam-legacy-scope-r12/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR12Runtime(root, overrides = {}) {
    const runtime = runtimeHash(root, overrides);
    assert.equal(runtime, examUsability.runtimeSHA256);
    if (!Object.keys(overrides).length) assert.equal(verifySourceIdentity(root, runtime).id, examUsability.id);
    return reversePinnedRuntime(root, examLegacyScope, 'tools/exam-usability-r13/runtime-delta.json', runtimeDeltaSHA256, overrides);
}
