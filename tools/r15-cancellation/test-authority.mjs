import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { digest, fileDigest, runtimeHash } from '../v11r2/cutover.mjs';
import { graphShape } from '../exam-financial-architecture-r14-r4/test-authority.mjs';
import * as parent from '../r824-report-closure/test-authority.mjs';
import { expectedManifestSHA256 } from './test-pin.mjs';

export const r15Trial = () => process.env.A9R18_R15_LOCAL_TRIAL === 'exact-loopback';
const matchesCandidate = root => r15Trial() && fs.existsSync(path.join(root, 'tools/r15-cancellation/TEST_AUTHORITY.json'));
export const trialRequested = () => r15Trial() || parent.trialRequested();

export function verifyR15Authority(root) {
    assert(r15Trial(), 'R15_EXPLICIT_TEST_ONLY_REQUIRED');
    for (const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']) {
        assert(!process.env[key] || /^127\.0\.0\.1:\d{1,5}$/u.test(process.env[key]), 'R15_LOOPBACK_REQUIRED');
    }
    for (const key of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT']) {
        assert(!process.env[key] || /^demo-[a-z0-9-]+$/u.test(process.env[key]), 'R15_DEMO_REQUIRED');
    }
    assert(process.env.A9R18_R15_BASE_ROOT, 'R15_EXACT_R14_BASE_REQUIRED');
    const input = path.resolve(process.env.A9R18_R15_BASE_ROOT);
    const base = parent.verifyR8_2ReportClosureTestAuthority(input);
    assert.equal(base.manifest.runtimeSHA256, '4d5b965039e5bb478621c45f9c92cf06eb41e4e9586f94a0030bf7052fa4473d');
    const id = 'A9R18_R15_1_R14_COMPAT_EXAM_EXPORT_TEST_ONLY';
    const read = file => fs.readFileSync(path.join(root, file), 'utf8');
    const sha = file => fileDigest(path.join(root, file));
    const raw = read('tools/r15-cancellation/TEST_AUTHORITY.json');
    assert.equal(digest(raw), expectedManifestSHA256, 'R15_MANIFEST_DRIFT');
    const manifest = JSON.parse(raw);
    assert.equal(manifest.id, id);
    assert.equal(manifest.testOnly, true);
    assert.equal(manifest.releaseAuthorized, false);
    assert.equal(manifest.productionRelease, 'HOLD');
    assert.equal(manifest.parentRuntimeSHA256, base.manifest.runtimeSHA256);
    assert.equal(manifest.parentRulesSHA256, base.manifest.rulesSHA256);
    assert(process.env.A9R18_R15_1_BASE_ROOT, 'R15_1_EXACT_R15_BASE_REQUIRED');
    const r15 = path.resolve(process.env.A9R18_R15_1_BASE_ROOT);
    assert.equal(manifest.parentR15RuntimeSHA256, '9b45cd25a677c09af11fce50bc8d8426a94d9e298ddcc90f883adb66c3d1d1c6');
    assert.equal(runtimeHash(r15), manifest.parentR15RuntimeSHA256);
    assert.equal(runtimeHash(path.join(r15,'public')), manifest.parentR15RuntimeSHA256);
    const beforeCheckpointRules = manifest.checkpointParentRulesSHA256 ?? manifest.rulesSHA256;
    assert.equal(fileDigest(path.join(r15,'firestore.rules')), beforeCheckpointRules);
    assert.equal(fileDigest(path.join(r15,'firestore.indexes.json')), manifest.indexesSHA256);
    assert(process.env.A9R18_R15_1_HOLD_ROOT, 'R15_1_EXACT_HOLD_BASE_REQUIRED');
    const hold = path.resolve(process.env.A9R18_R15_1_HOLD_ROOT);
    assert.equal(manifest.parentR15_1HoldRuntimeSHA256, 'ba3160af2cfe14c527411f96b87b9ccb6af494bbdaa0ad161fc760319c5e3c26');
    for (const dir of [hold,path.join(hold,'public')]) assert.equal(runtimeHash(dir),manifest.parentR15_1HoldRuntimeSHA256);
    assert.equal(fileDigest(path.join(hold,'firestore.rules')),beforeCheckpointRules);
    assert.equal(fileDigest(path.join(hold,'firestore.indexes.json')),manifest.indexesSHA256);
    assert.equal(manifest.publicationGuardParentRuntimeSHA256, '6aa3af834e592aa1ea1b2bb5155854081bc4f1c8595afa269a5b6ccaf084abd2');
    assert.equal(manifest.compatibilityParentRuntimeSHA256, '2d925933fc046331bd7a2d84011ce9f1722184116bfa3cbecd416b02a003afbc');
    assert.equal(manifest.runtimeSHA256, runtimeHash(root));
    assert.equal(manifest.runtimeSHA256, runtimeHash(path.join(root,'public')));
    assert.equal(manifest.rulesSHA256, sha('firestore.rules'));
    for (const [file,pin] of Object.entries(manifest.canonicalRuntimeFiles)) {
        assert.equal(sha(file),pin,file);
        assert.equal(sha('public/'+file),pin,'public/'+file);
    }
    for (const [file,pin] of Object.entries(manifest.pinnedConfig)) {
        assert.equal(sha(file),pin,file);
        assert.equal(fileDigest(path.join(input,file)),pin,file);
    }
    const graph = buildImportGraph(root);
    for (const tree of [graph,buildImportGraph(path.join(root,'public'))]) {
        assert.equal(digest(graphShape(tree)),manifest.cacheGraphSHA256);
    }
    assert.equal(manifest.qrXmlParentRuntimeSHA256, 'c08ede274dbeaa14ace8e8006e3f51e58dd200f240d744dacac7e17c446acb41');
    assert.equal(buildTag(read('js/main.js')).tag,manifest.buildTag);
    const tokens=new Map();
    for (const edge of graph.edges) {
        const token=cacheToken(edge.url);
        if (edge.to && token) {
            if (!tokens.has(token)) tokens.set(token,new Map());
            tokens.get(token).set(edge.from+'->'+edge.to,[edge.from,edge.to]);
        }
    }
    const cacheLineageScopes=Array.from(tokens,([token,edges])=>({token,edges:Array.from(edges.values())}));
    return { ...base, input, manifest, graph, identity: { ...base.identity, id, cacheLineageScopes,
        runtimeSHA256:manifest.runtimeSHA256, rulesSHA256:manifest.rulesSHA256, indexesSHA256:manifest.indexesSHA256,
        manifestSHA256:expectedManifestSHA256, testOwnerBudget:manifest.testOwnerBudget } };
}

export const verifyR8_2ReportClosureTestAuthority = root => matchesCandidate(root) ? verifyR15Authority(root) : parent.verifyR8_2ReportClosureTestAuthority(root);
export const verifyExperimentalAuthority = root => matchesCandidate(root) ? verifyR15Authority(root) : parent.verifyExperimentalAuthority(root);
export const checkerRuntimeProfile = root => matchesCandidate(root) ? verifyR15Authority(root) : parent.checkerRuntimeProfile(root);
export const checkerSourceIdentity = root => matchesCandidate(root) ? verifyR15Authority(root).identity : parent.checkerSourceIdentity(root);
export function checkerFinancialAuthority(root) {
    if (!matchesCandidate(root)) return parent.checkerFinancialAuthority(root);
    const {identity, manifest}=verifyR15Authority(root);
    return {identity, currentManifest:manifest};
}
export const reconstructG1File = parent.reconstructG1File;
export const rerunHistoricalGate = parent.rerunHistoricalGate;
