import assert from 'node:assert/strict';
import { examActivation, addedRuntime, runtimeDeltaSHA256 } from './pin.mjs';
import { examGuardedCollection } from '../exam-collection-r9/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR9Runtime(root, overrides = {}) {
    const runtime = runtimeHash(root, overrides);
    assert.equal(runtime, examActivation.runtimeSHA256);
    if (!Object.keys(overrides).length) assert.equal(verifySourceIdentity(root, runtime).id, examActivation.id);
    const excluded = Object.fromEntries(addedRuntime.map(name => [name, null]));
    return reversePinnedRuntime(root, examGuardedCollection, 'tools/exam-activation-r10/runtime-delta.json', runtimeDeltaSHA256, { ...overrides, ...excluded });
}
