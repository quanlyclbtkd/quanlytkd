import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {buildImportGraph, cacheToken} from '../v11r2/import-graph.mjs';
import {verifyRuntimeProfile} from '../v11r2/runtime-profile.mjs';
import {MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1_SOURCE as parent, verifySourceIdentity} from '../v11r2/source-identity.mjs';
import {parse} from '../v11r2/vendor/acorn.mjs';
import {resolveCheckerAuthority} from '../current-lineage-governance-r1-1/checker-authority.mjs';
import {verifyAdjudicationCoverage} from '../current-release-contract-adjudication-r1/coverage.mjs';
import {verifyQrMultiitemMemoR1_2DAppWaiver} from '../check-qr-multiitem-memo-r1-2d-app-guard.mjs';
import {history} from '../multiitem-single-flight-lock-ownership-r1/history.mjs';
import {appToken, debtFilterPin, mainToken, studentsToken} from './pin.mjs';

export const sha = value => createHash('sha256').update(value).digest('hex');
export const OLD_CACHE = 'a9r18-inventory-stock-authority-r1-20261108';
const INDEX = 'index.html';
const MAIN = 'js/main.js';
const STUDENTS = 'js/modules/students.js';
const BARREL = 'js/modules/students/index.js';
const SOURCE_IDENTITY = 'tools/v11r2/source-identity.mjs';
const staticLabel = '<label for="debtOverdueFilter" class="text-[0.65rem] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">🔍 Bộ lọc nợ';
const fallbackLabel = '<label for="debtOverdueFilter" style="font-size:0.65rem;font-weight:700;color:#64748b;text-transform:uppercase;white-space:nowrap;">🔍 Bộ lọc nợ';
const exactEdges = [[INDEX, MAIN, mainToken], [MAIN, STUDENTS, studentsToken], [STUDENTS, STUDENTS, studentsToken]];
const changedNames = [INDEX, MAIN, STUDENTS];
const protectedFiles = Object.freeze({
    'app.js': debtFilterPin.appSHA256,
    'js/core/financialActionAuditGuard.js': '8546419e8304df2c1a4433952316c446409084fec53c60533de7dc8a52c53ddc',
    'js/core/tuitionCommandBoundary.js': 'd0721d2d772797760b7c139b226c9b982d40c8bdd659b047d369d4da16752277',
    'js/services/finance.service.js': 'a4e671e9ced4c4ab94c668530d334634f8beab7426d55afe38c6aeb0dc2fc6fc',
    [BARREL]: '11fffcc2cfc877d6186898cc555d379945ba1223b248aa06e6709eeacc73efe1',
    'tools/financial-audit-scheduling-optimization-r1-1/financial-reference-v1.json':
        '793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12',
    'tools/v11r2/release-gate.mjs': '09da8ee3397e58267f992f6401571316a6e19a422e846bed0cbc7c8c01c747c5',
});
const historicalCheckers = Object.freeze({
    'tools/multiitem-single-flight-lock-ownership-r1/check-governance.mjs':
        '96deccb43dfc7758dc45c8731a0c77c805573b67531e92976c0811a2e2190e9a',
    'tools/multiitem-single-flight-lock-ownership-r1/history.mjs':
        '86de0245008abc328ee8c66d24b611be7ff43ef7961b183a8f89ed1bb7fd7460',
    'tools/qr-report-release-closure-r1-1/check-governance.mjs':
        '9f3bf3279b3b38b520ac4231063d8b775ca02fb980762c4835d5dd95eabd7adb',
});

const requireExact = (condition, code) => {
    if (!condition) throw Object.assign(Error(code), {code});
};
const read = (root, name) => fs.readFileSync(path.join(root, name), 'utf8');

function replaceOnce(source, before, after, code) {
    requireExact(source.split(before).length === 2, code);
    return source.replace(before, after);
}

export function verifyProtected(readBytes) {
    for (const [name, expected] of Object.entries(protectedFiles)) {
        requireExact(sha(readBytes(name)) === expected, `PROTECTED_BYTE_DRIFT:${name}`);
    }
}

export function verifyAllowedDiff(root, overrides = {}) {
    const get = name => overrides[name] ?? read(root, name);
    const parentText = read(root, parent.manifest);
    requireExact(sha(parentText) === parent.manifestSHA256, 'PARENT_MANIFEST_DRIFT');
    const doc = JSON.parse(parentText);
    const withoutLabel = (name, fragment) => replaceOnce(get(name), fragment,
        fragment.replace(' for="debtOverdueFilter"', ''), `LABEL_SCOPE_DRIFT:${name}`);
    const reverse = {
        [INDEX]: replaceOnce(withoutLabel(INDEX, staticLabel),
            `./js/main.js?v=${mainToken}`, `./js/main.js?v=${OLD_CACHE}`, 'MAIN_LOADER_SCOPE_DRIFT'),
        [MAIN]: replaceOnce(get(MAIN),
            `./modules/students.js?v=${studentsToken}`, `./modules/students.js?v=${OLD_CACHE}`, 'STUDENTS_IMPORT_SCOPE_DRIFT'),
        [STUDENTS]: replaceOnce(withoutLabel(STUDENTS, fallbackLabel),
            `./students.js?v=${studentsToken}`, `./students.js?v=${OLD_CACHE}`, 'STUDENTS_SELF_IMPORT_SCOPE_DRIFT'),
    };
    for (const [name, expected] of Object.entries(doc.canonicalRuntimeFiles)) {
        requireExact(sha(reverse[name] ?? get(name)) === expected, `PARENT_REVERSE_DIFF_MISMATCH:${name}`);
    }
    requireExact(runtimeHash(root, reverse) === parent.runtimeSHA256, 'REVERSE_PARENT_RUNTIME_MISMATCH');
    return {reverse, parentHash: parent.runtimeSHA256, filesCompared: Object.keys(doc.canonicalRuntimeFiles).length};
}

export function verifyCacheGraph(root, overrides = {}, reverse = null) {
    const graph = buildImportGraph(root, overrides);
    const incoming = graph.edges.filter(edge => edge.to === STUDENTS);
    requireExact(incoming.length === 2 && new Set(incoming.map(edge => edge.url.split('?')[1])).size === 1,
        'CONFLICTING_REACHABLE_STUDENTS_URL');
    requireExact(!graph.files.includes(BARREL) && !graph.edges.some(edge => edge.to === BARREL), 'STUDENTS_BARREL_REACHABLE');
    for (const [from, to, token] of exactEdges) {
        const edges = graph.edges.filter(edge => edge.to === to && edge.from === from);
        requireExact(edges.length === 1 && cacheToken(edges[0].url) === token, `ACTIVE_CACHE_EDGE_MISMATCH:${from}->${to}`);
    }
    const activeApp = graph.edges.filter(edge => edge.to === 'app.js' && edge.kind === 'html-script');
    requireExact(activeApp.length === 1 && cacheToken(activeApp[0].url) === appToken, 'APP_ACTIVE_CACHE_TOKEN_DRIFT');
    requireExact(mainToken.endsWith(sha(overrides[MAIN] ?? read(root, MAIN)).slice(0,12)), 'MAIN_LOADER_DIGEST_TOKEN_DRIFT');
    if (reverse) {
        const before = buildImportGraph(root, reverse);
        assert.deepEqual(graph.files, before.files, 'Reachable module files changed');
        assert.equal(graph.edges.length, before.edges.length, 'Import edge count changed');
        const key = edge => [edge.from, edge.to, edge.kind, edge.url];
        const moved = (a, b) => exactEdges.some(([from,to]) => a.from === from && a.to === to && a.from === b.from && a.to === b.to);
        graph.edges.forEach((edge,index) => {
            if (!moved(edge,before.edges[index])) assert.deepEqual(key(edge), key(before.edges[index]), 'Unrelated import edge drift');
        });
    }
    return {reachableFiles: graph.files.length, edges: graph.edges.length, moved: exactEdges, barrel: 'UNREACHABLE',
        studentsNamespace: studentsToken, activeAppToken: appToken};
}

export function verifyHistorical(root) {
    const record = history(root);
    const earlier = Object.entries(record.manifests).filter(([name]) => name !== debtFilterPin.manifest);
    requireExact(record.pinCount === 67 && record.manifestCount === 74 && record.successorCount === 1 &&
        record.pinDigest === '50a19e36bbd92694c1fe0b9eb03a963bf8067dc36707866bc6d22043fa8aee1f' &&
        sha(JSON.stringify(earlier)) === '19e392a09fd0e143e5105a5e109f0e967d092bd4794bb8cc71d02f7fd70fb23a',
        'HISTORICAL_AUTHORITY_DRIFT');
    const source = read(root, SOURCE_IDENTITY);
    const tree = parse(source, {ecmaVersion:'latest', sourceType:'module'});
    const prior = tree.body.flatMap(item => (item.declaration ?? item).declarations ?? [])
        .find(entry => entry.id.name === 'MULTIITEM_SINGLE_FLIGHT_LOCK_OWNERSHIP_R1_SOURCE');
    requireExact(prior && sha(source.slice(prior.start, prior.end)) === 'bfac84eb8880ad8b263c05e7e4bbd7c2718e2e729d33097a0a68cdec220ab422',
        'PARENT_PIN_DRIFT');
    requireExact(sha(read(root, parent.manifest)) === parent.manifestSHA256, 'PARENT_MANIFEST_DRIFT');
    for (const [name, hash] of Object.entries(historicalCheckers)) {
        requireExact(sha(read(root, name)) === hash, `HISTORICAL_CHECKER_DRIFT:${name}`);
    }
    return {earlierPins: record.pinCount + 1, earlierManifests: earlier.length + 1,
        historicalPinDigest: record.pinDigest, parentManifestSHA256: parent.manifestSHA256};
}

function matchManifest(doc) {
    requireExact(doc.kind === 'DEBT_FILTER_ACCESSIBLE_NAME_EXACT_TEST_SOURCE_IDENTITY' &&
        doc.pinId === debtFilterPin.id && doc.inputZIP_SHA256 === debtFilterPin.inputZIP_SHA256 &&
        doc.parentSourceIdentity === parent.id && doc.parentRuntimeSHA256 === parent.runtimeSHA256,
        'SUCCESSOR_INPUT_AUTHORITY_DRIFT');
    requireExact(doc.coachAssignmentContract === debtFilterPin.coachAssignmentContract, 'SUCCESSOR_COACH_CONTRACT_MISSING');
    requireExact(doc.testOnly === true, 'DEBT_FILTER_TEST_ONLY_REQUIRED');
    assert.deepEqual(doc.cacheLineageScopes, debtFilterPin.cacheLineageScopes, 'Exact manifest cache scopes');
}

export function verifyCandidate(root) {
    const runtime = runtimeHash(root);
    const identity = verifySourceIdentity(root, runtime);
    requireExact(identity.id === debtFilterPin.id && identity.testOnly && !identity.derivedFrom, 'DEBT_FILTER_EXACT_TEST_IDENTITY_REQUIRED');
    const {currentManifest} = resolveCheckerAuthority(root);
    matchManifest(currentManifest);
    requireExact(runtimeHash(path.join(root, 'public')) === runtime, 'DEBT_FILTER_ROOT_PUBLIC_MISMATCH');
    const {reverse, ...scope} = verifyAllowedDiff(root);
    verifyProtected(name => read(root, name));
    const cache = verifyCacheGraph(root, {}, reverse);
    assert.deepEqual(verifyRuntimeProfile(root).identity, identity);
    const historyRecord = verifyHistorical(root);
    verifyAdjudicationCoverage(root);
    const scripts = JSON.parse(read(root, 'package.json')).scripts;
    requireExact(scripts['check:h8r2-1c1e-ui'] === 'node tools/check-h8r2-1c1e-ui-precision.mjs',
        'MANDATORY_ACCESSIBILITY_DEFINITION_CHANGED');
    requireExact(scripts['check:qr-report-release-governance-r1-1'] === 'node tools/debt-filter-accessible-name-r1/dispatch-governance.mjs',
        'MANDATORY_SUCCESSOR_GOVERNANCE_DEFINITION_CHANGED');
    const qr = verifyQrMultiitemMemoR1_2DAppWaiver(root);
    requireExact(qr.ok && qr.pin === identity.id && qr.testOnly && qr.tuitionHelperUnchanged && qr.pixelValidatorUnchanged,
        'DEBT_FILTER_PROTECTED_QR_GUARD_FAILURE');
    return {status:'PASS', identity, scope, cache, historical:historyRecord, qr,
        rootPublicPairs: Object.keys(currentManifest.canonicalRuntimeFiles).length};
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
    const root = path.resolve(process.argv[2] ?? process.cwd());
    console.log(JSON.stringify(verifyCandidate(root), null, 2));
}
