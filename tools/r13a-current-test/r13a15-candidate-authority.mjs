// Exact source identity for local tests of R13-A15. Test-only; never a deploy/cutover/write authority.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { trialRequested } from '../r15-cancellation/test-authority.mjs';
import { R13A14R3_RUNTIME_SHA256 } from './r13a14r3-candidate-authority.mjs';

export const R13A15_RUNTIME_SHA256='6515f110d7109c298fce23a968e35262a2ae83453292d6636ee4ee42dd556c08';
export const R13A15_CACHE_TOKEN='a9r18-r13a15-tuition-recorded-accounting-month-20261216';
export const R13A15_MANIFEST='tools/r13a-current-test/R13A15_TUITION_RECORDED_ACCOUNTING_MONTH_CANDIDATE_MANIFEST.json';
const MANIFEST_SHA256='0f9181374aefaa90fd0f677f3596b1ca61f4610320670e8645ea93b1042f0787';
const PARENT_MANIFEST='tools/r13a-current-test/R13A14R3_ADMISSION_HISTORY_COMPLETION_CANDIDATE_MANIFEST.json';
const PARENT_MANIFEST_SHA256='c0a23742f95abd4053ea65483725023acb60fb22f2556f960f52b14447892ac6';
const ID='R13A15_TUITION_RECORDED_ACCOUNTING_MONTH_STATIC_TEST_ONLY';
const FLAGS={testOnly:true,releaseAuthorized:false,productionDeployAuthorized:false,stagingPromotionAuthorized:false,cutoverAuthorized:false,writeAuthorized:false};
const sha=b=>createHash('sha256').update(b).digest('hex');
function immutableFiles(root,entries){const actual={},seen=new Set();function visit(rel){assert(!rel.split('/').some(x=>!x||x==='.'||x==='..'||/[\\:]/u.test(x)),'R13A15_UNSAFE_PATH');const f=path.join(root,rel),st=fs.lstatSync(f),key=rel.toLowerCase();assert(!seen.has(key)&&!st.isSymbolicLink(),'R13A15_UNSAFE_FILE');seen.add(key);if(st.isDirectory())for(const n of fs.readdirSync(f))visit(rel+'/'+n);else{assert(st.isFile(),'R13A15_SPECIAL_FILE');actual[rel]=sha(fs.readFileSync(f));}}for(const rel of entries)visit(rel);for(const n of fs.readdirSync(root))if(/^(firebase|firestore)/u.test(n))assert(entries.includes(n),'R13A15_ROOT_CONFIG_ADDED');return actual;}
function dependencyClosure(graph,seeds){const scope=new Set(seeds);let changed=true;while(changed){changed=false;for(const edge of graph.edges)if(edge.to&&scope.has(edge.to)&&!scope.has(edge.from)){scope.add(edge.from);changed=true;}}return [...scope].sort();}
export function verifyR13A15CandidateTest(root,callerURL){
 root=path.resolve(root);const callerPath=fileURLToPath(callerURL);const caller=path.relative(root,callerPath).split(path.sep).join('/');
 const mf=path.join(root,R13A15_MANIFEST);assert(fs.existsSync(mf)&&fs.lstatSync(mf).isFile(),'R13A15_MANIFEST_FILE_REQUIRED');const bytes=fs.readFileSync(mf);assert.equal(sha(bytes),MANIFEST_SHA256,'R13A15_MANIFEST_PIN_MISMATCH');const m=JSON.parse(bytes);
 assert.equal(m.id,ID,'R13A15_ID_MISMATCH');for(const [k,v] of Object.entries(FLAGS))assert.equal(m[k],v,'R13A15_SCOPE_DENIED');
 assert(m.allowedCallers.includes(caller)&&path.resolve(process.argv[1]||'')===callerPath,'R13A15_CALLER_DENIED');assert(!trialRequested()&&!fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A15_TRIAL_OR_STAGING_DENIED');
 assert(!process.env.FIREBASE_CONFIG&&!process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A15_CREDENTIAL_ENV_DENIED');for(const k of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID'])assert(!process.env[k]||/^demo-[a-z0-9-]+$/u.test(process.env[k]),'R13A15_DEMO_REQUIRED');for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'])assert(!process.env[k]||/^127\.0\.0\.1:[0-9]{1,5}$/u.test(process.env[k]),'R13A15_LOOPBACK_REQUIRED');
 const parent=fs.readFileSync(path.join(root,PARENT_MANIFEST));assert.equal(sha(parent),PARENT_MANIFEST_SHA256,'R13A15_PARENT_MANIFEST_PIN_MISMATCH');assert.equal(m.parentRuntimeSHA256,R13A14R3_RUNTIME_SHA256,'R13A15_PARENT_RUNTIME_MISMATCH');
 const actual=immutableFiles(root,m.roots);assert.equal(Object.keys(actual).length,m.fileCount,'R13A15_FILE_COUNT_MISMATCH');assert.deepEqual(actual,m.files,'R13A15_PINNED_FILE_MISMATCH');for(const [f,d] of Object.entries(m.protectedParentFiles))assert.equal(actual[f],d,'R13A15_PROTECTED_PARENT_FILE:'+f);
 assert.equal(actual['firestore.rules'],m.rulesSHA256,'R13A15_RULES_MISMATCH');assert.equal(actual['firestore.indexes.json'],m.indexesSHA256,'R13A15_INDEXES_MISMATCH');assert.equal(actual['package-lock.json'],m.packageLockSHA256,'R13A15_PACKAGE_LOCK_MISMATCH');assert.equal(runtimeHash(root),R13A15_RUNTIME_SHA256,'R13A15_RUNTIME_MISMATCH');assert.equal(runtimeHash(path.join(root,'public')),m.publicRuntimeSHA256,'R13A15_PUBLIC_RUNTIME_MISMATCH');
 for(const tree of [root,path.join(root,'public')]){assert.equal(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag,m.buildTag,'R13A15_BUILD_TAG_MISMATCH');const g=buildImportGraph(tree);assert.deepEqual(g,m.graph,'R13A15_GRAPH_MISMATCH');assert.deepEqual(dependencyClosure(g,m.semanticFiles),m.affected,'R13A15_GRAPH_SCOPE_MISMATCH');assert(!g.files.some(f=>f.startsWith('tools/')),'R13A15_TEST_REACHABLE');const edges=g.edges.filter(e=>m.cacheScope.includes(e.to));assert(edges.every(e=>cacheToken(e.url)===R13A15_CACHE_TOKEN),'R13A15_STALE_CACHE_TOKEN');assert.deepEqual(edges,m.cacheLineage,'R13A15_CACHE_LINEAGE_MISMATCH');}
 return Object.freeze({identity:Object.freeze({id:ID,buildTag:m.buildTag,runtimeSHA256:m.runtimeSHA256,appSHA256:actual['app.js'],rulesSHA256:m.rulesSHA256,indexesSHA256:m.indexesSHA256,coachAssignmentContract:m.coachAssignmentContract,manifestSHA256:MANIFEST_SHA256,...FLAGS}),scope:'r13a15-tuition-recorded-accounting-month-static-test-only'});
}
