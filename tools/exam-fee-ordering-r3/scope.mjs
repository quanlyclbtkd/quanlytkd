import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runtimeDeltaSHA256 } from './pin.mjs';
import { examFeeCheckpoint } from '../exam-fee-setting-context-r2/pin.mjs';

export const sha = data => createHash('sha256').update(data).digest('hex');
const read = (root, name) => fs.readFileSync(path.join(root, name));
export const runtimeChanges = ['app.js', 'index.html', 'js/main.js', 'js/modules/finance.js'];

export function restoreR2Runtime(root, exactR3 = {}) {
    const bytes = read(root, 'tools/exam-fee-ordering-r3/runtime-delta.json');
    assert.equal(sha(bytes), runtimeDeltaSHA256);
    const changes = JSON.parse(bytes);
    assert.deepEqual(Object.keys(changes), runtimeChanges);
    const parentBytes = read(root, examFeeCheckpoint.manifest);
    assert.equal(sha(parentBytes), examFeeCheckpoint.manifestSHA256);
    const parent = JSON.parse(parentBytes);
    const restored = {};
    for (const name of runtimeChanges) {
        const data = Object.hasOwn(exactR3, name) ? Buffer.from(exactR3[name]) : read(root, name);
        let cursor = 0;
        const parts = [];
        for (const { offset, length, sha256, previousHex } of changes[name]) {
            assert(Number.isSafeInteger(offset) && Number.isSafeInteger(length)
                && offset >= cursor && length >= 0 && offset + length <= data.length);
            assert.equal(sha(data.subarray(offset, offset + length)), sha256, 'Exam fee scope mismatch: ' + name);
            parts.push(data.subarray(cursor, offset), Buffer.from(previousHex, 'hex'));
            cursor = offset + length;
        }
        const original = Buffer.concat([...parts, data.subarray(cursor)]);
        assert.equal(sha(original), parent.canonicalRuntimeFiles[name], 'R2 runtime back-reference mismatch: ' + name);
        restored[name] = original.toString('utf8');
    }
    return { restored, parent };
}
