import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';
import { verifyExperimentalAuthority } from './test-authority.mjs';

const root = process.cwd();
const authority = verifyExperimentalAuthority(root);
const results = [];
const run = (name, fn) => { fn(); results.push({ name, status: 'PASS' }); };
const changedEnv = (name, value, test) => {
    const old = process.env[name];
    if (value == null) delete process.env[name];
    else process.env[name] = value;
    try { test(); } finally {
        if (old == null) delete process.env[name];
        else process.env[name] = old;
    }
};
run('Separate accepted-source registry rejects the exact experiment', () =>
    assert.throws(() => verifySourceIdentity(root, runtimeHash(root)), /SOURCE_RUNTIME_NOT_ACCEPTED/u));
run('Explicit invocation is mandatory', () => changedEnv('A9R18_R14_R4_TEST_AUTHORITY', null, () =>
    assert.throws(() => verifyExperimentalAuthority(root), /EXPLICIT_TEST_INVOCATION/u)));
run('Non-loopback emulator is refused', () => changedEnv('FIRESTORE_EMULATOR_HOST', '192.0.2.2:8180', () =>
    assert.throws(() => verifyExperimentalAuthority(root), /NON_LOOPBACK/u)));
run('Non-synthetic project is refused', () => changedEnv('GCLOUD_PROJECT', 'fixture-non-demo-project', () =>
    assert.throws(() => verifyExperimentalAuthority(root), /NON_SYNTHETIC/u)));
run('Incorrect parent source is refused', () => changedEnv('A9R18_R14_R4_G1_ROOT', root, () =>
    assert.throws(() => verifyExperimentalAuthority(root), /SOURCE_RUNTIME_NOT_ACCEPTED/u)));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'r14-test-identity-'));
try {
    const selected = [...Object.keys(authority.manifest.canonicalRuntimeFiles).flatMap(file => [file, 'public/' + file]),
        ...Object.keys(authority.manifest.nonRuntimeFiles), 'firestore.rules', 'firestore.indexes.json',
        'tools/exam-financial-architecture-r14-r4/TEST_AUTHORITY.json'];
    for (const file of selected) {
        const dest = path.join(temp, file);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(root, file), dest);
    }
    assert.equal(verifyExperimentalAuthority(temp).identity.id, authority.identity.id);
    function edit(file, fn) {
        const dest = path.join(temp, file);
        const old = fs.readFileSync(dest);
        try { fs.appendFileSync(dest, '\n'); fn(); }
        finally { fs.writeFileSync(dest, old); }
    }
    for (const [name, file, message] of [
        ['Manifest drift', 'tools/exam-financial-architecture-r14-r4/TEST_AUTHORITY.json', /EXACT_MANIFEST/u],
        ['Rules drift', 'firestore.rules', /CURRENT_FILE/u],
        ['Indexes drift', 'firestore.indexes.json', /CURRENT_FILE/u],
        ['Cache child drift', 'js/modules/examReconciliation.js', /RUNTIME_UNVERIFIED/u],
        ['Public drift', 'public/js/main.js', /PUBLIC_RUNTIME_UNVERIFIED/u],
    ]) run(name, () => edit(file, () => assert.throws(() => verifyExperimentalAuthority(temp), message)));
} finally {
    fs.rmSync(temp, { recursive: true, force: true });
}
console.log(JSON.stringify({ status: 'PASS', releaseAuthorized: false, count: results.length, results }, null, 2));
