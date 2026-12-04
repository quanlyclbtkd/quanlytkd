import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {verifySourceIdentity} from '../v11r2/source-identity.mjs';
import {manifestPath, verifyR8_2ReportClosureTestAuthority as verify} from './test-authority.mjs';

const root = process.cwd();
const profile = verify(root);
const results = [];
const test = (name, apply) => {
    apply();
    results.push({ name, status: 'PASS' });
};
const changedEnv = (key, value, action) => {
    const old = process.env[key];
    if (value === null) delete process.env[key];
    else process.env[key] = value;
    try { action(); }
    finally {
        if (old === undefined) delete process.env[key];
        else process.env[key] = old;
    }
};
test('Accepted source registry rejects experiment', () =>
    assert.throws(() => verifySourceIdentity(root, runtimeHash(root)), /SOURCE_RUNTIME_NOT_ACCEPTED/u));
test('Explicit invocation', () => changedEnv('A9R18_R14_R8_2_REPORT_CLOSURE_TEST_AUTHORITY', null, () =>
    assert.throws(() => verify(root), /EXPLICIT_TEST_INVOCATION/u)));
test('Loopback only', () => changedEnv('FIRESTORE_EMULATOR_HOST', '192.0.2.2:8180', () =>
    assert.throws(() => verify(root), /LOOPBACK_REQUIRED/u)));
test('Synthetic project only', () => changedEnv('GCLOUD_PROJECT', 'not-a-fixture', () =>
    assert.throws(() => verify(root), /DEMO_PROJECT_REQUIRED/u)));
test('Incorrect report closure parent denied', () => changedEnv('A9R18_R14_R8_2_REPORT_CLOSURE_PARENT_ROOT', root, () =>
    assert.throws(() => verify(root), /R8_2_RUNTIME_UNVERIFIED/u)));

const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'r14-r8-test-identity-'));
try {
    const manifest = profile.manifest;
    for (const file of [...Object.keys(manifest.canonicalRuntimeFiles).flatMap(file => [file, 'public/' + file]),
        ...Object.keys(manifest.nonRuntimeFiles), 'firestore.rules', 'firestore.indexes.json',
        'firebase.json', 'firebase.r14-local.json', manifestPath]) {
        const destination = path.join(copy, file);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.copyFileSync(path.join(root, file), destination);
    }
    assert.equal(verify(copy).identity.id, profile.identity.id);
    for (const [name, file, expected] of [
        ['Manifest drift', manifestPath, /EXACT_MANIFEST/u],
        ['Rules drift', 'firestore.rules', /firestore\.(?:rules|indexes\.json)/u],
        ['Indexes drift', 'firestore.indexes.json', /firestore\.(?:rules|indexes\.json)/u],
        ['Emulator configuration drift', 'firebase.r14-local.json', /firebase\.r14-local\.json/u],
        ['Cache owner drift', 'js/core/clubStatsAutoCache.js', /Expected values/u],
        ['Public drift', 'public/js/main.js', /Expected values/u],
    ]) test(name, () => {
        const target = path.join(copy, file);
        const original = fs.readFileSync(target);
        try {
            fs.appendFileSync(target, '\n');
            assert.throws(() => verify(copy), expected);
        } finally {
            fs.writeFileSync(target, original);
        }
    });
} finally {
    fs.rmSync(copy, { recursive: true, force: true });
}
console.log(JSON.stringify({ status: 'PASS', releaseAuthorized: false, count: results.length, results }, null, 2));
