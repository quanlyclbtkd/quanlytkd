import assert from 'node:assert/strict';
import { examReadFix, runtimeDeltaSHA256 } from './pin.mjs';
import { mobileProfileFix } from '../exam-mobile-profile-fix/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR6Runtime(root, overrides = {}) {
    const runtime = runtimeHash(root,overrides);
    assert.equal(runtime,examReadFix.runtimeSHA256);
    if (!Object.keys(overrides).length) assert.equal(verifySourceIdentity(root,runtime).id,examReadFix.id);
    return reversePinnedRuntime(root,mobileProfileFix,'tools/exam-quarter-evidence-fix/runtime-delta.json',runtimeDeltaSHA256,overrides);
}

