import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { examFeeOrderingCheckpoint as pin, cacheDeltaSHA256 } from './pin.mjs';
import { restoreR2Runtime, sha } from './scope.mjs';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { verifySourceIdentity } from '../v11r2/source-identity.mjs';
import { verifyRuntimeProfile } from '../v11r2/runtime-profile.mjs';
import { verifyModuleUrls } from '../debt-filter-render-cache-key-r1/check-governance.mjs';
import { verifyQrMultiitemMemoR1_2DAppWaiver } from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import { verifyAdjudicationCoverage } from '../current-release-contract-adjudication-r1/coverage.mjs';
import { resolveCheckerAuthority } from '../current-lineage-governance-r1-1/checker-authority.mjs';
import { history } from '../multiitem-single-flight-lock-ownership-r1/history.mjs';
import { debtFilterPin } from '../debt-filter-accessible-name-r1/pin.mjs';
import { debtRenderCheckpoint } from '../debt-filter-render-cache-key-r1/pin.mjs';
import { examFeeCheckpoint } from '../exam-fee-setting-context-r2/pin.mjs';

const read = (root, name) => fs.readFileSync(path.join(root, name));

export function verifyExamFeeOrderingCheckpoint(root) {
    const runtime = runtimeHash(root);
    const identity = verifySourceIdentity(root, runtime);
    assert.equal(identity.id, pin.id);
    assert.equal(identity.testOnly, true);
    assert.equal(runtimeHash(path.join(root, 'public')), runtime);
    const { restored, parent } = restoreR2Runtime(root);
    const { currentManifest } = resolveCheckerAuthority(root);
    assert.equal(currentManifest.parentRuntimeSHA256, examFeeCheckpoint.runtimeSHA256);
    assert.equal(currentManifest.parentManifestSHA256, examFeeCheckpoint.manifestSHA256);
    assert.equal(currentManifest.inputZIP_SHA256, pin.inputZIP_SHA256);
    assert.equal(runtimeHash(root, restored), parent.runtimeSHA256);
    const pairs = Object.entries(parent.canonicalRuntimeFiles);
    for (const [name, expected] of pairs) {
        const live = read(root, name);
        assert.equal(sha(restored[name] ?? live), expected, 'Unrelated Exam fee runtime change: ' + name);
        assert.equal(sha(read(root, 'public/' + name)), sha(live), 'Root and public differ: ' + name);
    }

    const cacheBytes = read(root, 'tools/exam-fee-ordering-r3/cache-delta.json');
    assert.equal(sha(cacheBytes), cacheDeltaSHA256);
    const edges = JSON.parse(cacheBytes);
    const live = verifyModuleUrls(root), old = verifyModuleUrls(root, restored);
    assert.deepEqual(live.counts, old.counts);
    assert.equal(live.graph.edges.length,old.graph.edges.length);
    const keys = new Map(edges.map(edge => [JSON.stringify([edge.from, edge.to, edge.kind, edge.before]), edge]));
    for (const [index, previous] of old.graph.edges.entries()) {
        const actual = live.graph.edges[index];
        assert.deepEqual([actual.from, actual.to, actual.kind], [previous.from, previous.to, previous.kind]);
        const replacement = keys.get(JSON.stringify([previous.from, previous.to, previous.kind, previous.url]));
        assert.equal(actual.url, replacement?.after ?? previous.url);
        if (replacement) assert(replacement.token.endsWith(sha(read(root, actual.to)).slice(0,12)));
    }
    const appEdges = live.graph.edges.filter(edge => edge.to === 'app.js');
    assert.equal(new Set(appEdges.map(edge => edge.url)).size, 1);
    assert(appEdges.some(edge => edge.from === 'index.html' && edge.kind === 'html-script'));
    assert.equal(sha(read(root, 'tools/v11r2/release-gate.mjs')), '09da8ee3397e58267f992f6401571316a6e19a422e846bed0cbc7c8c01c747c5');
    assert.equal(sha(read(root, 'tools/financial-audit-scheduling-optimization-r1-1/financial-reference-v1.json')),
        '793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12');
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    assert(qr.ok && qr.pin === pin.id && qr.testOnly && qr.pixelValidatorUnchanged, qr.reason);
    const hist = history(root);
    assert.equal(hist.pinCount, 67);
    assert.equal(hist.pinDigest,'50a19e36bbd92694c1fe0b9eb03a963bf8067dc36707866bc6d22043fa8aee1f');
    const manifests = Object.entries(hist.manifests).filter(([name]) => ![
        pin.manifest, examFeeCheckpoint.manifest, debtRenderCheckpoint.manifest, debtFilterPin.manifest,
    ].includes(name));
    assert.equal(manifests.length, 73);
    assert.equal(sha(JSON.stringify(manifests)), '19e392a09fd0e143e5105a5e109f0e967d092bd4794bb8cc71d02f7fd70fb23a');
    assert.equal(verifyRuntimeProfile(root).identity.id, pin.id);
    verifyAdjudicationCoverage(root);
    const scripts = JSON.parse(read(root, 'package.json')).scripts;
    assert.equal(scripts['check:qr-report-release-governance-r1-1'], 'node tools/debt-filter-accessible-name-r1/dispatch-governance.mjs');
    assert.equal(scripts['check:exam-fee-setting-context-r2'], 'node tools/exam-fee-setting-context-r2/fixture.mjs');
    return { status: 'PASS', runtime, identity: pin.id, rootPublicPairs: pairs.length, parentRuntime: parent.runtimeSHA256,
        changedEdges: edges, activeModuleUrls: live.counts, qr, historicalPins: hist.pinCount, inheritedManifests: manifests.length };
}
if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
    console.log(JSON.stringify(verifyExamFeeOrderingCheckpoint(path.resolve(process.argv[2] ?? process.cwd())), null, 2));
}
