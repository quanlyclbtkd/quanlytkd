import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { mobileProfileFix, runtimeDeltaSHA256 } from './pin.mjs';
import { examQuarterR4 } from '../exam-quarter-r4/pin.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const read = (root, file) => fs.readFileSync(path.join(root,file));

export function restoreR4Runtime(root, overrides = {}) {
    const liveRuntime = runtimeHash(root,overrides);
    assert.equal(liveRuntime,mobileProfileFix.runtimeSHA256);
    if (!Object.keys(overrides).length) assert.equal(verifySourceIdentity(root,liveRuntime).id,mobileProfileFix.id);
    return reversePinnedRuntime(root,examQuarterR4,'tools/exam-mobile-profile-fix/runtime-delta.json',runtimeDeltaSHA256,overrides);
}

export function reversePinnedRuntime(root, pin, deltaFile, deltaSHA, overrides = {}) {
    const delta = read(root,deltaFile);
    const parentBytes = read(root,pin.manifest);
    assert.equal(sha(delta),deltaSHA);
    assert.equal(sha(parentBytes),pin.manifestSHA256);
    const parent = JSON.parse(parentBytes);
    const restored = {...overrides};
    for (const [file,hunks] of Object.entries(JSON.parse(delta))) {
        const live = Object.hasOwn(overrides,file) ? Buffer.from(overrides[file]) : read(root,file);
        const parts = [];
        let cursor = 0;
        for (const { offset, length, sha256, previousHex } of hunks) {
            assert(Number.isSafeInteger(offset) && Number.isSafeInteger(length) &&
                offset >= cursor && length >= 0 && offset+length <= live.length);
            assert.equal(sha(live.subarray(offset,offset+length)),sha256,file);
            parts.push(live.subarray(cursor,offset),Buffer.from(previousHex,'hex'));
            cursor = offset+length;
        }
        const bytes = Buffer.concat([...parts,live.subarray(cursor)]);
        assert.equal(sha(bytes),file==='firestore.rules'?pin.rulesSHA256:parent.canonicalRuntimeFiles[file],file);
        restored[file] = bytes.toString('utf8');
    }
    assert.equal(runtimeHash(root,restored),pin.runtimeSHA256);
    return restored;
}

