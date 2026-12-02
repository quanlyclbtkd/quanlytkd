import assert from 'node:assert/strict';
import { examGuardedCollection, runtimeDeltaSHA256 } from './pin.mjs';
import { examQuarterRecovery } from '../exam-quarter-recovery-r8/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR8Runtime(root, overrides = {}) {
    const runtime = runtimeHash(root, overrides);
    assert.equal(runtime, examGuardedCollection.runtimeSHA256);
    if (!Object.keys(overrides).length) assert.equal(verifySourceIdentity(root, runtime).id, examGuardedCollection.id);
    return reversePinnedRuntime(root, examQuarterRecovery, 'tools/exam-collection-r9/runtime-delta.json', runtimeDeltaSHA256, overrides);
}
