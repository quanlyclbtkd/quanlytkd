import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { digest, runtimeHash } from '../v11r2/cutover.mjs';
import * as parent from '../exam-financial-authority-r14-r8/test-authority.mjs';
import { graphShape } from '../exam-financial-architecture-r14-r4/test-authority.mjs';
import { expectedManifestSHA256 } from './test-pin.mjs';

export const manifestPath = 'tools/exam-financial-authority-r14-r8-1/TEST_AUTHORITY.json';
const r81Requested = () => process.env.A9R18_R14_R8_1_TEST_AUTHORITY === 'exact-loopback';
export const trialRequested = () => r81Requested() || parent.trialRequested();
const sha = (root, file) => createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');

export function verifyR8_1TestAuthority(root) {
    assert(r81Requested(), 'R8_1_EXPLICIT_TEST_INVOCATION_REQUIRED');
    for (const key of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
        assert(!process.env[key] || /^127\.0\.0\.1:[0-9]{1,5}$/u.test(process.env[key]), 'R8_1_NON_LOOPBACK_EMULATOR_REJECTED');
    }
    for (const key of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
        assert(!process.env[key] || /^demo-[a-z0-9-]+$/u.test(process.env[key]), 'R8_1_NON_SYNTHETIC_PROJECT_REJECTED');
    }
    assert(process.env.A9R18_R14_R8_1_R8_ROOT, 'R8_1_EXACT_R8_PARENT_REQUIRED');
    const r8 = path.resolve(process.env.A9R18_R14_R8_1_R8_ROOT);
    const base = parent.verifyR8TestAuthority(r8);
    const raw = fs.readFileSync(path.join(root, manifestPath));
    assert.equal(digest(raw.toString('utf8')), expectedManifestSHA256, 'R8_1_EXACT_MANIFEST_REQUIRED');
    const manifest = JSON.parse(raw);
    assert.equal(manifest.id, 'A9R18_R14_R8_1_CLOSURE_TEST_ONLY');
    assert.equal(manifest.testOnly, true);
    assert.equal(manifest.path, 'E');
    assert.equal(manifest.authorizationScope, 'R14_SCOPED_EXAM_AUTHORITY');
    assert.equal(manifest.semanticContract, 'canonical-financial-allocation-r14-r8-1-v1');
    assert.equal(manifest.authorizationSHA256, sha(root, 'tools/exam-financial-authority-r14-r8-1/PATH_E_USER_AUTHORIZATION.md'));
    assert.equal(manifest.releaseAuthorized, false);
    assert.equal(manifest.allocationContractSHA256, sha(root, 'tools/exam-financial-authority-r14-r8-1/FINANCIAL_ALLOCATION_CONTRACT.md'));
    assert.equal(manifest.parentRuntimeSHA256, base.manifest.runtimeSHA256, 'R8_1_EXACT_R8_PARENT_REQUIRED');
    assert.equal(runtimeHash(root), manifest.runtimeSHA256, 'R8_1_RUNTIME_UNVERIFIED');
    assert.equal(runtimeHash(path.join(root, 'public')), manifest.runtimeSHA256, 'R8_1_PUBLIC_RUNTIME_UNVERIFIED');

    for (const [file, expected] of Object.entries(manifest.canonicalRuntimeFiles)) {
        assert.equal(sha(root, file), expected, 'R8_1_CANONICAL_FILE: ' + file);
        assert.equal(sha(root, 'public/' + file), expected, 'R8_1_PUBLIC_CANONICAL_FILE: ' + file);
    }
    for (const [file, expected] of Object.entries(manifest.nonRuntimeFiles)) {
        assert.equal(sha(root, file), expected, 'R8_1_NON_RUNTIME_FILE: ' + file);
    }
    for (const [file, expected] of Object.entries({ 'firestore.rules': manifest.rulesSHA256, 'firestore.indexes.json': manifest.indexesSHA256 })) {
        assert.equal(sha(root, file), expected, 'R8_1_CURRENT_FILE: ' + file);
        assert.equal(sha(r8, file), expected, 'R8_1_PARENT_RULES_OR_INDEXES_DRIFT: ' + file);
    }
    const graph = buildImportGraph(root);
    for (const tree of [graph, buildImportGraph(path.join(root, 'public'))]) {
        assert.equal(digest(graphShape(tree)), manifest.cacheGraphSHA256, 'R8_1_ACTUAL_CACHE_GRAPH_UNVERIFIED');
    }
    assert.equal(buildTag(fs.readFileSync(path.join(root, 'js/main.js'), 'utf8')).tag, manifest.buildTag);
    const lineage = new Map();
    for (const edge of graph.edges) {
        const token = cacheToken(edge.url);
        if (!edge.to || !token) continue;
        if (!lineage.has(token)) lineage.set(token, new Map());
        lineage.get(token).set(edge.from + '->' + edge.to, [edge.from, edge.to]);
    }
    const cacheLineageScopes = Array.from(lineage, ([token, edges]) => ({ token, edges: Array.from(edges.values()) }));
    return { ...base, r8, manifest, graph, identity: { ...base.identity, id: manifest.id, buildTag: manifest.buildTag,
        cacheLineageScopes, manifestSHA256: expectedManifestSHA256 } };
}

export function verifyExperimentalAuthority(root) {
    return r81Requested() ? verifyR8_1TestAuthority(root) : parent.verifyExperimentalAuthority(root);
}
export function checkerRuntimeProfile(root) {
    return r81Requested() ? verifyR8_1TestAuthority(root) : parent.checkerRuntimeProfile(root);
}
export function checkerSourceIdentity(root) {
    return r81Requested() ? verifyR8_1TestAuthority(root).identity : parent.checkerSourceIdentity(root);
}
export function checkerFinancialAuthority(root) {
    if (!r81Requested()) return parent.checkerFinancialAuthority(root);
    const profile = verifyR8_1TestAuthority(root);
    return { identity: profile.identity, currentManifest: profile.manifest };
}
export function reconstructG1File(root, file, profile) {
    return parent.reconstructG1File(profile.r8 || root, file, profile);
}
export const rerunHistoricalGate = parent.rerunHistoricalGate;
