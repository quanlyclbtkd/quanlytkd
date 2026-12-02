import assert from 'node:assert/strict';
import { examLegacyScope, addedRuntime, runtimeDeltaSHA256 } from './pin.mjs';
import { examAutoCollection } from '../exam-auto-collection-r11/pin.mjs';
import { reversePinnedRuntime } from '../exam-mobile-profile-fix/scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

export function restoreR11Runtime(root, earlier = {}) {
    const runtime = runtimeHash(root, earlier);
    assert.equal(runtime, examLegacyScope.runtimeSHA256);
    if (!Object.keys(earlier).length) assert.equal(verifySourceIdentity(root, runtime).id, examLegacyScope.id);
    const overrides = Object.fromEntries(addedRuntime.map(name => [name, null]));
    return reversePinnedRuntime(root, examAutoCollection, 'tools/exam-legacy-scope-r12/runtime-delta.json', runtimeDeltaSHA256, { ...earlier, ...overrides });
}
