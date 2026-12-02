import assert from 'node:assert/strict';
import { examQuarterRecovery, runtimeDeltaSHA256 } from './pin.mjs';
import { examReadFix } from '../exam-quarter-evidence-fix/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR7Runtime(root, overrides = {}) {
    const runtime = runtimeHash(root, overrides);
    assert.equal(runtime, examQuarterRecovery.runtimeSHA256);
    if (!Object.keys(overrides).length) assert.equal(verifySourceIdentity(root, runtime).id, examQuarterRecovery.id);
    return reversePinnedRuntime(root, examReadFix, 'tools/exam-quarter-recovery-r8/runtime-delta.json', runtimeDeltaSHA256, overrides);
}
