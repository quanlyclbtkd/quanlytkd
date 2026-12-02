import assert from 'node:assert/strict';
import { examAutoCollection, addedRuntime, removedRuntime, runtimeDeltaSHA256 } from './pin.mjs';
import { examActivation } from '../exam-activation-r10/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR10Runtime(root, earlier = {}) {
    const runtime = runtimeHash(root, earlier);
    assert.equal(runtime, examAutoCollection.runtimeSHA256);
    if (!Object.keys(earlier).length) assert.equal(verifySourceIdentity(root, runtime).id, examAutoCollection.id);
    const overrides = Object.fromEntries([...addedRuntime.map(name => [name, null]), ...removedRuntime.map(name => [name, ''])]);
    return reversePinnedRuntime(root, examActivation, 'tools/exam-auto-collection-r11/runtime-delta.json', runtimeDeltaSHA256, { ...earlier, ...overrides });
}
