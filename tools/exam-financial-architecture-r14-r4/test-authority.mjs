import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { digest, runtimeHash } from '../v11r2/cutover.mjs';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';
import { verifyExamParticipantIdentityCheckpoint } from '../exam-participant-identity-r14/check-governance.mjs';
import { resolveCheckerAuthority } from '../current-lineage-governance-r1-1/checker-authority.mjs';
import { expectedManifestSHA256 } from './test-pin.mjs';

const folder = 'tools/exam-financial-architecture-r14-r4';
const manifestFile = folder + '/TEST_AUTHORITY.json';
const g1Runtime = 'ca2d0a1d9701376cec239958f9c8f629217d2741282ae3953157315bce48a13f';
const loopback = /^127\.0\.0\.1:[0-9]{1,5}$/u;
const sha = (root, file) => digest(fs.readFileSync(path.join(root, file), 'utf8'));
export const trialRequested = () => process.env.A9R18_R14_R4_TEST_AUTHORITY === 'exact-loopback';

export function graphShape(graph) {
    return { files: graph.files, edges: graph.edges.map(({ from, to, url, kind }) => ({ from, to, url, kind })) };
}

export function verifyExperimentalAuthority(root) {
    assert(trialRequested(), 'R4_EXPLICIT_TEST_INVOCATION_REQUIRED');
    for (const key of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
        assert(!process.env[key] || loopback.test(process.env[key]), 'R4_NON_LOOPBACK_EMULATOR_REJECTED');
    }
    for (const key of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
        assert(!process.env[key] || /^demo-[a-z0-9-]+$/u.test(process.env[key]), 'R4_NON_SYNTHETIC_PROJECT_REJECTED');
    }
    const raw = fs.readFileSync(path.join(root, manifestFile), 'utf8');
    assert.equal(digest(raw), expectedManifestSHA256, 'R4_EXACT_MANIFEST_REQUIRED');
    const manifest = JSON.parse(raw);
    assert.equal(manifest.status, 'UNACCEPTED_TEST_ONLY');
    assert.equal(manifest.releaseAuthorized, false);
    assert.equal(manifest.g1Runtime, g1Runtime);
    assert.equal(runtimeHash(root), manifest.runtimeSHA256, 'R4_RUNTIME_UNVERIFIED');
    assert.equal(runtimeHash(path.join(root, 'public')), manifest.runtimeSHA256, 'R4_PUBLIC_RUNTIME_UNVERIFIED');
    for (const [file, expected] of Object.entries(manifest.canonicalRuntimeFiles)) {
        assert.equal(sha(root, file), expected, 'R4_CANONICAL_FILE: ' + file);
        assert.equal(sha(root, 'public/' + file), expected, 'R4_PUBLIC_CANONICAL_FILE: ' + file);
    }
    for (const [file, expected] of Object.entries(manifest.nonRuntimeFiles)) {
        assert.equal(sha(root, file), expected, 'R4_NON_RUNTIME_FILE: ' + file);
    }
    for (const [file, expected] of Object.entries({ 'firestore.rules': manifest.rulesSHA256, 'firestore.indexes.json': manifest.indexesSHA256 })) {
        assert.equal(sha(root, file), expected, 'R4_CURRENT_FILE: ' + file);
    }
    const graph = buildImportGraph(root);
    assert.equal(digest(graphShape(graph)), manifest.cacheGraphSHA256, 'R4_ACTUAL_CACHE_GRAPH_UNVERIFIED');
    assert.equal(digest(graphShape(buildImportGraph(path.join(root, 'public')))), manifest.cacheGraphSHA256, 'R4_PUBLIC_CACHE_GRAPH_UNVERIFIED');
    assert.equal(buildTag(fs.readFileSync(path.join(root, 'js/main.js'), 'utf8')).tag, manifest.buildTag);
    const contract = fs.readFileSync(path.join(root, 'js/core/attendanceContract.js'), 'utf8');
    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    const coach = contract.match(/export const HISTORY_COACH_ACCESS = (true|false);/)?.[1];
    const authority = contract.match(/export const HISTORY_AUTHORITY = '([^']+)';/)?.[1];
    assert(coach && authority);
    assert.equal(coach, rules.match(/function coachAttendanceCutoverOpen\(\)\s*\{\s*return (true|false);\s*\}/)?.[1]);
    assert(rules.includes("data.get('historyAuthority', '') == '" + authority + "'"));
    assert(process.env.A9R18_R14_R4_G1_ROOT && process.env.A9R18_R14_R4_CHAIN_ROOT, 'R4_PARENT_LOCATIONS_REQUIRED');
    const g1 = path.resolve(process.env.A9R18_R14_R4_G1_ROOT);
    const chain = path.resolve(process.env.A9R18_R14_R4_CHAIN_ROOT);
    assert.equal(verifyExamParticipantIdentityCheckpoint(g1).runtimeSHA256, g1Runtime, 'R4_G1_PARENT_UNVERIFIED');
    for (const [name, expected] of Object.entries(manifest.parentArtifacts)) {
        assert.equal(sha(chain, name), expected, 'R4_PARENT_ARTIFACT: ' + name);
    }
    const r2 = JSON.parse(fs.readFileSync(path.join(chain, 'R2_EXPERIMENT_IDENTITY.json'), 'utf8'));
    const r3 = JSON.parse(fs.readFileSync(path.join(chain, 'R3_EXPERIMENT_IDENTITY.json'), 'utf8'));
    assert.equal(r2.requiredBaseRuntimeSHA256, g1Runtime);
    assert.equal(r3.g1RuntimeSHA256, g1Runtime);
    assert.equal(r3.r2RuntimeSHA256, r2.trialRuntimeRootSHA256);
    assert.equal(r3.r3RuntimeSHA256, manifest.r3Runtime);
    assert.equal(r3.r3RulesSHA256, manifest.parentRulesSHA256);

    const lineage = new Map();
    for (const edge of graph.edges) {
        const token = cacheToken(edge.url);
        if (!edge.to || !token) continue;
        if (!lineage.has(token)) lineage.set(token, new Map());
        lineage.get(token).set(edge.from + '->' + edge.to, [edge.from, edge.to]);
    }
    const cacheLineageScopes = Array.from(lineage, ([token, edges]) => ({ token, edges: Array.from(edges.values()) }));
    assert.equal(graph.edges.filter(edge => edge.from === 'index.html' && ['app.js', 'js/main.js'].includes(edge.to)).length,
        2, 'R4_ENTRY_CACHE_IDENTITY');
    const identity = {
        id: 'A9R18_R14_R4_EXACT_TEST_ONLY', testOnly: true, releaseAuthorized: false,
        buildTag: manifest.buildTag, cacheLineageScopes, manifestSHA256: expectedManifestSHA256,
        rulesSHA256: manifest.rulesSHA256, indexesSHA256: manifest.indexesSHA256,
        coachAssignmentContract: 'server-verified-multi-branch-v1',
        testOwnerBudget: '25/42/16',
    };
    return { identity, manifest, g1, chain, authority, coachAccess: coach === 'true', graph };
}

export function checkerRuntimeProfile(root) {
    return trialRequested() ? verifyExperimentalAuthority(root) : verifyRuntimeProfile(root);
}
export function checkerSourceIdentity(root) {
    return trialRequested() ? verifyExperimentalAuthority(root).identity : verifySourceIdentity(root, runtimeHash(root));
}
export function checkerFinancialAuthority(root) {
    if (!trialRequested()) return resolveCheckerAuthority(root);
    const profile = verifyExperimentalAuthority(root);
    return { identity: profile.identity, currentManifest: profile.manifest };
}

export function reconstructG1File(root, file, profile) {
    assert(['app.js', 'firestore.rules'].includes(file));
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'r14-g1-'));
    try {
        fs.copyFileSync(path.join(root, file), path.join(directory, file));
        const steps = file === 'firestore.rules'
            ? [path.join(root, folder, 'r4-rules-parent.patch'), path.join(profile.chain, 'R14_R3_CONTINUATION.patch'),
                path.join(profile.chain, 'R14_R2_CONTINUATION.patch')]
            : [path.join(profile.chain, 'R14_R3_CONTINUATION.patch'), path.join(profile.chain, 'R14_R2_CONTINUATION.patch')];
        for (const patch of steps) {
            const args = ['apply', '--reverse', '--include=' + file];
            for (const option of ['--check', '']) {
                const result = spawnSync('git', [...args, ...(option ? [option] : []), patch],
                    { cwd: directory, encoding: 'utf8' });
                assert.equal(result.status, 0, result.stderr || result.error?.message);
            }
        }
        const source = fs.readFileSync(path.join(directory, file));
        assert(source.equals(fs.readFileSync(path.join(profile.g1, file))), 'R4_G1_BYTE_EXACT_RECONSTRUCTION');
        return source;
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
}

export function rerunHistoricalGate(profile, script) {
    const env = { ...process.env };
    delete env.A9R18_R14_R4_TEST_AUTHORITY;
    const result = spawnSync(process.execPath, [script], { cwd: profile.g1, env, stdio: 'inherit' });
    assert.equal(result.status, 0, 'R4_AUTHENTICATED_G1_GATE_FAILED');
    return true;
}
