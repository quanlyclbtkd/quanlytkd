// Exact source identity for local tests of R13-A5.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { affectedModules, buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { trialRequested } from '../r15-cancellation/test-authority.mjs';
import { R13A4_RUNTIME_SHA256 } from './r13a4-candidate-authority.mjs';

export const R13A5_RUNTIME_SHA256 = '438f79ab118901beedef8ae8bd8fd536d2459f711c03383f5d862db374dece87';
export const R13A5_CACHE_TOKEN = 'a9r18-r13a5-exam-auto-select-20261214';
export const R13A5_MANIFEST = 'tools/r13a-current-test/R13A5_EXAM_AUTO_SELECT_ACTION_STATE_CANDIDATE_MANIFEST.json';
const manifestHash = '907d3560ee8e67c0467ce4eb752e2e10fc3259e63a25ec275b4708c2358127e4';
const parentManifest = 'tools/r13a-current-test/R13A4_TUITION_QUICKPAY_TIMEOUT_LATENCY_CANDIDATE_MANIFEST.json';
const parentManifestHash = 'ba79b4204e7cf1c819b88423118c4184ffb2bd7c4763cdcfd9e47e3d87d6d3ad';
const id = 'R13A5_EXAM_AUTO_SELECT_ACTION_STATE_STATIC_TEST_ONLY';
const flags = {
    testOnly:true, releaseAuthorized:false, productionDeployAuthorized:false,
    stagingPromotionAuthorized:false, cutoverAuthorized:false, writeAuthorized:false,
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function immutableFiles(root, entries) {
    const actual = {};
    const seen = new Set();
    function visit(relative) {
        assert(!relative.split('/').some(part=>!part || ['.','..'].includes(part) || /[\\:]/u.test(part)),
            'R13A5_UNSAFE_PATH');
        const filename=path.join(root,relative);
        const stat=fs.lstatSync(filename);
        const key=relative.toLowerCase();
        assert(!seen.has(key) && !stat.isSymbolicLink(),'R13A5_UNSAFE_FILE');
        seen.add(key);
        if (stat.isDirectory()) {
            for (const child of fs.readdirSync(filename)) visit(relative+'/'+child);
        } else {
            assert(stat.isFile(),'R13A5_SPECIAL_FILE');
            actual[relative]=sha(fs.readFileSync(filename));
        }
    }
    for (const entry of entries) visit(entry);
    for (const n of fs.readdirSync(root)) {
        if (/^(firebase|firestore)/.test(n)) assert(entries.includes(n),'R13A5_ROOT_CONFIG_ADDED');
    }
    return actual;
}

export function verifyR13A5CandidateTest(root, callerURL) {
    root=path.resolve(root);
    const callerPath=fileURLToPath(callerURL);
    const caller=path.relative(root,callerPath).split(path.sep).join('/');
    const filename=path.join(root,R13A5_MANIFEST);
    assert(fs.lstatSync(filename).isFile(),'R13A5_MANIFEST_FILE_REQUIRED');
    const bytes=fs.readFileSync(filename);
    assert.equal(sha(bytes),manifestHash,'R13A5_MANIFEST_PIN_MISMATCH');
    const m=JSON.parse(bytes);
    assert(m.schema===1 && m.id===id,'R13A5_ID_MISMATCH');
    for (const [flag,value] of Object.entries(flags)) assert.equal(m[flag],value,'R13A5_SCOPE_DENIED');
    assert(m.allowedCallers.includes(caller) && path.resolve(process.argv[1]||'')===callerPath,'R13A5_CALLER_DENIED');
    assert(!trialRequested() && !fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A5_TRIAL_OR_STAGING_DENIED');
    assert(!process.env.FIREBASE_CONFIG && !process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A5_CREDENTIAL_ENV_DENIED');
    for (const key of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID']) {
        assert(!process.env[key] || /^demo-[a-z0-9-]+$/u.test(process.env[key]),'R13A5_DEMO_REQUIRED');
    }
    for (const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']) {
        assert(!process.env[key] || /^127\.0\.0\.1:[0-9]{1,5}$/u.test(process.env[key]),'R13A5_LOOPBACK_REQUIRED');
    }

    const parent=fs.readFileSync(path.join(root,parentManifest));
    assert(m.parentRuntimeSHA256===R13A4_RUNTIME_SHA256 && sha(parent)===parentManifestHash,'R13A5_PARENT_PIN_MISMATCH');
    const actual=immutableFiles(root,m.roots);
    assert.equal(Object.keys(actual).length,m.fileCount,'R13A5_FILE_COUNT_MISMATCH');
    assert.deepEqual(actual,m.files,'R13A5_PINNED_FILE_MISMATCH');
    for (const [file,digest] of Object.entries(m.protectedParentFiles)) {
        assert.equal(actual[file],digest,'R13A5_PROTECTED_PARENT_FILE:'+file);
    }
    assert.equal(m.runtimeSHA256,R13A5_RUNTIME_SHA256,'R13A5_RUNTIME_PIN_MISMATCH');
    assert.equal(runtimeHash(root),m.runtimeSHA256,'R13A5_RUNTIME_MISMATCH');
    assert.equal(runtimeHash(path.join(root,'public')),m.publicRuntimeSHA256,'R13A5_PUBLIC_RUNTIME_MISMATCH');
    for (const tree of [root,path.join(root,'public')]) {
        assert.equal(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag,m.buildTag);
        const graph=buildImportGraph(tree);
        assert.deepEqual(graph,m.graph,'R13A5_GRAPH_MISMATCH');
        assert.deepEqual(affectedModules(graph),m.affected,'R13A5_GRAPH_SCOPE_MISMATCH');
        assert(!graph.files.some(f=>f.startsWith('tools/')),'R13A5_TEST_REACHABLE');
        const edges=graph.edges.filter(edge=>cacheToken(edge.url)===R13A5_CACHE_TOKEN);
        assert.deepEqual(edges,m.cacheLineage,'R13A5_CACHE_LINEAGE_MISMATCH');
    }
    return Object.freeze({
        identity:Object.freeze({
            id, buildTag:m.buildTag, runtimeSHA256:m.runtimeSHA256, rulesSHA256:m.rulesSHA256,
            manifestSHA256:manifestHash, appSHA256:actual['app.js'],
            indexesSHA256:m.indexesSHA256, coachAssignmentContract:m.coachAssignmentContract, ...flags,
        }),
        scope:'r13a5-exam-auto-select-static-test-only',
    });
}

