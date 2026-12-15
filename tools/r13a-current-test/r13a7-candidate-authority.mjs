// Exact source identity for local tests of R13-A7.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { affectedModules, buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { trialRequested } from '../r15-cancellation/test-authority.mjs';
import { R13A6_RUNTIME_SHA256 } from './r13a6-candidate-authority.mjs';

export const R13A7_RUNTIME_SHA256 = 'acbd58c86378314b2de0f00af1a71ec51b4250ffc1bf6f32758c80e379f3a40b';
export const R13A7_CACHE_TOKEN = 'a9r18-r13a7-exam-payment-reconciliation-20261215';
export const R13A7_MANIFEST = 'tools/r13a-current-test/R13A7_EXAM_PAYMENT_RECONCILIATION_AUTO_SELECT_CANDIDATE_MANIFEST.json';
const manifestHash = 'd353f7896a379fcf5feb9c9610bb04b4cf73c88f26b52d8252d9ce6ced40cf4d';
const parentManifest = 'tools/r13a-current-test/R13A6_EXAM_QUARTER_COMPLETENESS_CANDIDATE_MANIFEST.json';
const parentManifestHash = 'ba3f69be06ed9992688a56048a846aa5e8efff79a143739f5493226cdc8ebb53';
const id = 'R13A7_EXAM_PAYMENT_RECONCILIATION_AUTO_SELECT_STATIC_TEST_ONLY';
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
            'R13A7_UNSAFE_PATH');
        const filename=path.join(root,relative);
        const stat=fs.lstatSync(filename);
        const key=relative.toLowerCase();
        assert(!seen.has(key) && !stat.isSymbolicLink(),'R13A7_UNSAFE_FILE');
        seen.add(key);
        if (stat.isDirectory()) {
            for (const child of fs.readdirSync(filename)) visit(relative+'/'+child);
        } else {
            assert(stat.isFile(),'R13A7_SPECIAL_FILE');
            actual[relative]=sha(fs.readFileSync(filename));
        }
    }
    for (const entry of entries) visit(entry);
    for (const n of fs.readdirSync(root)) {
        if (/^(firebase|firestore)/.test(n)) assert(entries.includes(n),'R13A7_ROOT_CONFIG_ADDED');
    }
    return actual;
}

export function verifyR13A7CandidateTest(root, callerURL) {
    root=path.resolve(root);
    const callerPath=fileURLToPath(callerURL);
    const caller=path.relative(root,callerPath).split(path.sep).join('/');
    const filename=path.join(root,R13A7_MANIFEST);
    assert(fs.lstatSync(filename).isFile(),'R13A7_MANIFEST_FILE_REQUIRED');
    const bytes=fs.readFileSync(filename);
    assert.equal(sha(bytes),manifestHash,'R13A7_MANIFEST_PIN_MISMATCH');
    const m=JSON.parse(bytes);
    assert(m.schema===1 && m.id===id,'R13A7_ID_MISMATCH');
    for (const [flag,value] of Object.entries(flags)) assert.equal(m[flag],value,'R13A7_SCOPE_DENIED');
    assert(m.allowedCallers.includes(caller) && path.resolve(process.argv[1]||'')===callerPath,'R13A7_CALLER_DENIED');
    assert(!trialRequested() && !fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A7_TRIAL_OR_STAGING_DENIED');
    assert(!process.env.FIREBASE_CONFIG && !process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A7_CREDENTIAL_ENV_DENIED');
    for (const key of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID']) {
        assert(!process.env[key] || /^demo-[a-z0-9-]+$/u.test(process.env[key]),'R13A7_DEMO_REQUIRED');
    }
    for (const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']) {
        assert(!process.env[key] || /^127\.0\.0\.1:[0-9]{1,5}$/u.test(process.env[key]),'R13A7_LOOPBACK_REQUIRED');
    }

    const parent=fs.readFileSync(path.join(root,parentManifest));
    assert(m.parentRuntimeSHA256===R13A6_RUNTIME_SHA256 && sha(parent)===parentManifestHash,'R13A7_PARENT_PIN_MISMATCH');
    const actual=immutableFiles(root,m.roots);
    assert.equal(Object.keys(actual).length,m.fileCount,'R13A7_FILE_COUNT_MISMATCH');
    assert.deepEqual(actual,m.files,'R13A7_PINNED_FILE_MISMATCH');
    for (const [file,digest] of Object.entries(m.protectedParentFiles)) {
        assert.equal(actual[file],digest,'R13A7_PROTECTED_PARENT_FILE:'+file);
    }
    assert.equal(actual['firestore.rules'],m.rulesSHA256,'R13A7_RULES_MISMATCH');
    assert.equal(actual['firestore.indexes.json'],m.indexesSHA256,'R13A7_INDEXES_MISMATCH');
    assert.equal(m.runtimeSHA256,R13A7_RUNTIME_SHA256,'R13A7_RUNTIME_PIN_MISMATCH');
    assert.equal(runtimeHash(root),m.runtimeSHA256,'R13A7_RUNTIME_MISMATCH');
    assert.equal(runtimeHash(path.join(root,'public')),m.publicRuntimeSHA256,'R13A7_PUBLIC_RUNTIME_MISMATCH');
    for (const tree of [root,path.join(root,'public')]) {
        assert.equal(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag,m.buildTag);
        const graph=buildImportGraph(tree);
        assert.deepEqual(graph,m.graph,'R13A7_GRAPH_MISMATCH');
        assert.deepEqual(affectedModules(graph),m.affected,'R13A7_GRAPH_SCOPE_MISMATCH');
        assert(!graph.files.some(f=>f.startsWith('tools/')),'R13A7_TEST_REACHABLE');
        const edges=graph.edges.filter(edge=>m.cacheScope.includes(edge.to));
        assert(edges.every(edge=>cacheToken(edge.url)===R13A7_CACHE_TOKEN),'R13A7_STALE_CACHE_TOKEN');
        assert.deepEqual(edges,m.cacheLineage,'R13A7_CACHE_LINEAGE_MISMATCH');
    }
    return Object.freeze({
        identity:Object.freeze({
            id, buildTag:m.buildTag, runtimeSHA256:m.runtimeSHA256, rulesSHA256:m.rulesSHA256,
            manifestSHA256:manifestHash, appSHA256:actual['app.js'],
            indexesSHA256:m.indexesSHA256, coachAssignmentContract:m.coachAssignmentContract, ...flags,
        }),
        scope:'r13a7-exam-payment-reconciliation-static-test-only',
    });
}

