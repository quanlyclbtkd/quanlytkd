// Exact source identity for local tests of R13-A8. Test-only; never a deploy/cutover authority.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { affectedModules, buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { trialRequested } from '../r15-cancellation/test-authority.mjs';
import { R13A7_RUNTIME_SHA256 } from './r13a7-candidate-authority.mjs';

export const R13A8_RUNTIME_SHA256='ba7248346b6619b21671620d2060358e0b44a80451be22b16ab46298c7133143';
export const R13A8_CACHE_TOKEN='a9r18-r13a8-runtime-integration-20261215';
export const R13A8_MANIFEST='tools/r13a-current-test/R13A8_RUNTIME_INTEGRATION_CANDIDATE_MANIFEST.json';
const MANIFEST_SHA256='dca9b7194294ea04a5516a37917faeb5be745875ec437fff6d9264eb2ab9c17b';
const PARENT_MANIFEST='tools/r13a-current-test/R13A7_EXAM_POSITIVE_PAYMENT_AUTO_SELECT_CANDIDATE_MANIFEST.json';
const PARENT_MANIFEST_SHA256='a2d742c7076d8ab7ba13607633fb546d998901853ebe54919c9cadc0544cb578';
const ID='R13A8_RUNTIME_INTEGRATION_STATIC_TEST_ONLY';
const FLAGS={testOnly:true,releaseAuthorized:false,productionDeployAuthorized:false,stagingPromotionAuthorized:false,cutoverAuthorized:false,writeAuthorized:false};
const sha=b=>createHash('sha256').update(b).digest('hex');
function immutableFiles(root,entries){const actual={},seen=new Set();function visit(rel){assert(!rel.split('/').some(x=>!x||x==='.'||x==='..'||/[\\:]/u.test(x)),'R13A8_UNSAFE_PATH');const f=path.join(root,rel),st=fs.lstatSync(f),key=rel.toLowerCase();assert(!seen.has(key)&&!st.isSymbolicLink(),'R13A8_UNSAFE_FILE');seen.add(key);if(st.isDirectory())for(const n of fs.readdirSync(f))visit(rel+'/'+n);else{assert(st.isFile(),'R13A8_SPECIAL_FILE');actual[rel]=sha(fs.readFileSync(f));}}for(const rel of entries)visit(rel);for(const n of fs.readdirSync(root))if(/^(firebase|firestore)/u.test(n))assert(entries.includes(n),'R13A8_ROOT_CONFIG_ADDED');return actual;}
export function verifyR13A8CandidateTest(root,callerURL){
 root=path.resolve(root);const callerPath=fileURLToPath(callerURL);const caller=path.relative(root,callerPath).split(path.sep).join('/');
 const mf=path.join(root,R13A8_MANIFEST);assert(fs.existsSync(mf)&&fs.lstatSync(mf).isFile(),'R13A8_MANIFEST_FILE_REQUIRED');const bytes=fs.readFileSync(mf);assert.equal(sha(bytes),MANIFEST_SHA256,'R13A8_MANIFEST_PIN_MISMATCH');const m=JSON.parse(bytes);
 assert.equal(m.id,ID,'R13A8_ID_MISMATCH');for(const [k,v] of Object.entries(FLAGS))assert.equal(m[k],v,'R13A8_SCOPE_DENIED');
 assert(m.allowedCallers.includes(caller)&&path.resolve(process.argv[1]||'')===callerPath,'R13A8_CALLER_DENIED');assert(!trialRequested()&&!fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A8_TRIAL_OR_STAGING_DENIED');
 assert(!process.env.FIREBASE_CONFIG&&!process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A8_CREDENTIAL_ENV_DENIED');for(const k of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID'])assert(!process.env[k]||/^demo-[a-z0-9-]+$/u.test(process.env[k]),'R13A8_DEMO_REQUIRED');for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'])assert(!process.env[k]||/^127\.0\.0\.1:[0-9]{1,5}$/u.test(process.env[k]),'R13A8_LOOPBACK_REQUIRED');
 const parent=fs.readFileSync(path.join(root,PARENT_MANIFEST));assert.equal(sha(parent),PARENT_MANIFEST_SHA256,'R13A8_PARENT_MANIFEST_PIN_MISMATCH');assert.equal(m.parentRuntimeSHA256,R13A7_RUNTIME_SHA256,'R13A8_PARENT_RUNTIME_MISMATCH');
 const actual=immutableFiles(root,m.roots);assert.equal(Object.keys(actual).length,m.fileCount,'R13A8_FILE_COUNT_MISMATCH');assert.deepEqual(actual,m.files,'R13A8_PINNED_FILE_MISMATCH');for(const [f,d] of Object.entries(m.protectedParentFiles))assert.equal(actual[f],d,'R13A8_PROTECTED_PARENT_FILE:'+f);
 assert.equal(actual['firestore.rules'],m.rulesSHA256,'R13A8_RULES_MISMATCH');assert.equal(actual['firestore.indexes.json'],m.indexesSHA256,'R13A8_INDEXES_MISMATCH');assert.equal(runtimeHash(root),R13A8_RUNTIME_SHA256,'R13A8_RUNTIME_MISMATCH');assert.equal(runtimeHash(path.join(root,'public')),m.publicRuntimeSHA256,'R13A8_PUBLIC_RUNTIME_MISMATCH');
 for(const tree of [root,path.join(root,'public')]){assert.equal(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag,m.buildTag,'R13A8_BUILD_TAG_MISMATCH');const g=buildImportGraph(tree);assert.deepEqual(g,m.graph,'R13A8_GRAPH_MISMATCH');assert.deepEqual(affectedModules(g),m.affected,'R13A8_GRAPH_SCOPE_MISMATCH');assert(!g.files.some(f=>f.startsWith('tools/')),'R13A8_TEST_REACHABLE');const edges=g.edges.filter(e=>m.cacheScope.includes(e.to));assert(edges.every(e=>cacheToken(e.url)===R13A8_CACHE_TOKEN),'R13A8_STALE_CACHE_TOKEN');assert.deepEqual(edges,m.cacheLineage,'R13A8_CACHE_LINEAGE_MISMATCH');}
 return Object.freeze({identity:Object.freeze({id:ID,buildTag:m.buildTag,runtimeSHA256:m.runtimeSHA256,appSHA256:actual['app.js'],rulesSHA256:m.rulesSHA256,indexesSHA256:m.indexesSHA256,coachAssignmentContract:m.coachAssignmentContract,manifestSHA256:MANIFEST_SHA256,...FLAGS}),scope:'r13a8-runtime-integration-static-test-only'});
}
