import { examParticipantIdentityPin } from '../exam-participant-identity-r14/pin.mjs';
import { restoreR13Runtime } from '../exam-participant-identity-r14/scope.mjs';
import { restoreR12Runtime } from '../exam-usability-r13/scope.mjs';
import { examUsability } from '../exam-usability-r13/pin.mjs';
import { restoreR11Runtime } from '../exam-legacy-scope-r12/scope.mjs';
import { examLegacyScope } from '../exam-legacy-scope-r12/pin.mjs';
import { restoreR10Runtime } from '../exam-auto-collection-r11/scope.mjs';
import { examAutoCollection } from '../exam-auto-collection-r11/pin.mjs';
import {examActivation} from '../exam-activation-r10/pin.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { examQuarterR4, runtimeDeltaSHA256 } from './pin.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { mobileProfileFix } from '../exam-mobile-profile-fix/pin.mjs';
import { restoreR4Runtime } from '../exam-mobile-profile-fix/scope.mjs';
import { examReadFix } from '../exam-quarter-evidence-fix/pin.mjs';
import {examQuarterRecovery} from '../exam-quarter-recovery-r8/pin.mjs';
import {examGuardedCollection} from '../exam-collection-r9/pin.mjs';
import { restoreR6Runtime } from '../exam-quarter-evidence-fix/scope.mjs';
import { restoreR7Runtime } from '../exam-quarter-recovery-r8/scope.mjs';
import { restoreR9Runtime } from "../exam-activation-r10/scope.mjs";
import { restoreR8Runtime } from '../exam-collection-r9/scope.mjs';
import { examFeeOrderingCheckpoint as ancestor } from '../exam-fee-ordering-r3/pin.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const read = (root, name) => fs.readFileSync(path.join(root, name));

export function isExactR4(root = process.cwd()) {
    return runtimeHash(root) === examQuarterR4.runtimeSHA256;
}

export function usesQuarterReadOnlyContract(root = process.cwd()) {
    const runtime = runtimeHash(root);
    return [examQuarterR4.runtimeSHA256,mobileProfileFix.runtimeSHA256,examReadFix.runtimeSHA256,examQuarterRecovery.runtimeSHA256,examGuardedCollection.runtimeSHA256,examActivation.runtimeSHA256,examAutoCollection.runtimeSHA256,examLegacyScope.runtimeSHA256,examUsability.runtimeSHA256,examParticipantIdentityPin.runtimeSHA256].includes(runtime);
}

export function restoreR3Runtime(root) {
    const r13 = runtimeHash(root) === examParticipantIdentityPin.runtimeSHA256 ? restoreR13Runtime(root) : {};
    const r12 = runtimeHash(root, r13) === examUsability.runtimeSHA256 ? restoreR12Runtime(root, r13) : r13;
    const r11 = runtimeHash(root, r12) === examLegacyScope.runtimeSHA256 ? restoreR11Runtime(root,r12) : {};
    const r10 = runtimeHash(root, r11) === examAutoCollection.runtimeSHA256 ? restoreR10Runtime(root,r11) : {};
    const r9 = runtimeHash(root, r10) === examActivation.runtimeSHA256 ? restoreR9Runtime(root,r10) : {};
    const runtime = runtimeHash(root, r9);
    const r8 = runtime === examGuardedCollection.runtimeSHA256 ? restoreR8Runtime(root,r9) : {};
    const r7 = [examQuarterRecovery.runtimeSHA256,examGuardedCollection.runtimeSHA256].includes(runtime) ? restoreR7Runtime(root,r8) : {};
    const r4 = [examReadFix.runtimeSHA256,examQuarterRecovery.runtimeSHA256,examGuardedCollection.runtimeSHA256].includes(runtime)
        ? restoreR4Runtime(root,restoreR6Runtime(root,r7))
        : runtime === mobileProfileFix.runtimeSHA256 ? restoreR4Runtime(root) : {};
    const r4Bytes = name => Object.hasOwn(r4,name) ? Buffer.from(r4[name]) : read(root,name);
    const delta = read(root,'tools/exam-quarter-r4/runtime-delta.json');
    const manifest = read(root,ancestor.manifest);
    assert.equal(sha(delta),runtimeDeltaSHA256);
    assert.equal(sha(manifest),ancestor.manifestSHA256);
    const {changes,newRuntime} = JSON.parse(delta);
    const parent = JSON.parse(manifest);
    const restored = {};
    for (const [name,hunks] of Object.entries(changes)) {
        const data = r4Bytes(name), parts = [];
        let cursor = 0;
        for (const {offset,length,sha256,previousHex} of hunks) {
            assert(Number.isSafeInteger(offset) && Number.isSafeInteger(length) && offset>=cursor && length>=0 && offset+length<=data.length);
            const current = data.subarray(offset,offset+length);
            assert.equal(sha(current),sha256,'R4 byte range: '+name);
            parts.push(data.subarray(cursor,offset),Buffer.from(previousHex,'hex'));
            cursor=offset+length;
        }
        const original=Buffer.concat([...parts,data.subarray(cursor)]);
        assert.equal(sha(original),name==='firestore.rules'?ancestor.rulesSHA256:parent.canonicalRuntimeFiles[name],'R3 source: '+name);
        restored[name]=original.toString('utf8');
    }
    for (const [name,hash] of Object.entries(newRuntime)) assert.equal(sha(r4Bytes(name)),hash);
    return {restored, parent, newRuntime};
}
