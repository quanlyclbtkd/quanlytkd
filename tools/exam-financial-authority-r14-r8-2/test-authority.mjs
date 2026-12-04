import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { digest, runtimeHash } from '../v11r2/cutover.mjs';
import { graphShape } from '../exam-financial-architecture-r14-r4/test-authority.mjs';
import * as parent from '../exam-financial-authority-r14-r8-1/test-authority.mjs';
import { expectedManifestSHA256 } from './test-pin.mjs';

const invoked = () => process.env.A9R18_R14_R8_2_TEST_AUTHORITY === 'exact-loopback';
export const trialRequested = () => invoked() || parent.trialRequested();
export const manifestPath = 'tools/exam-financial-authority-r14-r8-2/TEST_AUTHORITY.json';
const sha = (root, file) => createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');

export function verifyR8_2TestAuthority(root) {
    assert(invoked(), 'R8_2_EXPLICIT_TEST_INVOCATION_REQUIRED');
    for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
        assert(!process.env[name] || /^127\.0\.0\.1:[0-9]{1,5}$/u.test(process.env[name]), 'R8_2_LOOPBACK_REQUIRED');
    }
    for (const name of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
        assert(!process.env[name] || /^demo-[a-z0-9-]+$/u.test(process.env[name]), 'R8_2_DEMO_PROJECT_REQUIRED');
    }
    assert(process.env.A9R18_R14_R8_2_R8_1_ROOT, 'R8_2_EXACT_R8_1_PARENT_REQUIRED');
    const r81 = path.resolve(process.env.A9R18_R14_R8_2_R8_1_ROOT);
    const base = parent.verifyR8_1TestAuthority(r81);
    const raw = fs.readFileSync(path.join(root, manifestPath), 'utf8');
    assert.equal(digest(raw), expectedManifestSHA256, 'R8_2_EXACT_MANIFEST_REQUIRED');
    const manifest = JSON.parse(raw);
    assert.equal(manifest.id, 'A9R18_R14_R8_2_REPORT_INTEGRITY_TEST_ONLY');
    assert.equal(manifest.parentRuntimeSHA256, base.manifest.runtimeSHA256);
    assert.equal(manifest.testOnly, true);
    assert.equal(manifest.releaseAuthorized, false);
    assert.equal(manifest.cancellation, 'HELD_R15');
    assert.equal(runtimeHash(root), manifest.runtimeSHA256);
    assert.equal(runtimeHash(path.join(root, 'public')), manifest.runtimeSHA256);
    for (const [file, checksum] of Object.entries(manifest.canonicalRuntimeFiles)) {
        assert.equal(sha(root, file), checksum, file);
        assert.equal(sha(root, 'public/' + file), checksum, file);
    }
    for (const [file, checksum] of Object.entries(manifest.nonRuntimeFiles)) {
        assert.equal(sha(root, file), checksum, file);
    }
    for (const [file, checksum] of Object.entries({
        'firestore.rules': manifest.rulesSHA256, 'firestore.indexes.json': manifest.indexesSHA256,
        'firebase.json': manifest.firebaseConfigSHA256,
    })) {
        assert.equal(sha(root, file), checksum, file);
        assert.equal(sha(r81, file), checksum, file);
    }
    for (const file of manifest.unchangedAuthority) {
        assert.equal(sha(root, file), sha(r81, file), file);
    }
    const graph = buildImportGraph(root);
    for (const tree of [graph, buildImportGraph(path.join(root,'public'))]) {
        assert.equal(digest(graphShape(tree)), manifest.cacheGraphSHA256);
    }
    const byToken = new Map();
    for (const edge of graph.edges) {
        const token = cacheToken(edge.url);
        if (!edge.to || !token) continue;
        if (!byToken.has(token)) byToken.set(token, new Map());
        byToken.get(token).set(edge.from + '->' + edge.to, [edge.from, edge.to]);
    }
    const cacheLineageScopes = Array.from(byToken, ([token, edges]) => ({ token, edges: Array.from(edges.values()) }));
    const build = buildTag(fs.readFileSync(path.join(root,'js/main.js'),'utf8')).tag;
    assert.equal(build, base.manifest.buildTag);
    return { ...base, r81, manifest, graph, identity: { ...base.identity, id: manifest.id,
        testOwnerBudget: manifest.testOwnerBudget, cacheLineageScopes, manifestSHA256: expectedManifestSHA256 } };
}

export function verifyExperimentalAuthority(root) {
    return invoked() ? verifyR8_2TestAuthority(root) : parent.verifyExperimentalAuthority(root);
}
export function checkerRuntimeProfile(root) {
    return invoked() ? verifyR8_2TestAuthority(root) : parent.checkerRuntimeProfile(root);
}
export function checkerSourceIdentity(root) {
    return invoked() ? verifyR8_2TestAuthority(root).identity : parent.checkerSourceIdentity(root);
}
export function checkerFinancialAuthority(root) {
    if (!invoked()) return parent.checkerFinancialAuthority(root);
    const { identity, manifest } = verifyR8_2TestAuthority(root);
    return { identity, currentManifest: manifest };
}
export const reconstructG1File = parent.reconstructG1File;
export const rerunHistoricalGate = parent.rerunHistoricalGate;
