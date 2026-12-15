// Exact source identity for local tests of R13-A13R2. Test-only; never a deploy/cutover/write authority.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { affectedModules, buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { trialRequested } from '../r15-cancellation/test-authority.mjs';
import { R13A12_RUNTIME_SHA256 } from './r13a12-candidate-authority.mjs';

export const R13A13R2_RUNTIME_SHA256='58cecaa99cfc6bcd01f687deb9d0aa3e7cb81a50745b6901f68d94d26bab8f9c';
export const R13A13R2_CACHE_TOKEN='a9r18-r13a13r2-dashboard-new-member-quickpay-critical-path-20261215';
export const R13A13R2_MANIFEST='tools/r13a-current-test/R13A13R2_DASHBOARD_NEW_MEMBER_QUICKPAY_CRITICAL_PATH_CANDIDATE_MANIFEST.json';
const MANIFEST_SHA256='c5d65b386575846ef5e795731fdee78824777b5e1e5a7c8366de71a1ed86c90c';
const PARENT_MANIFEST='tools/r13a-current-test/R13A12_DASHBOARD_HISTORY_MEMBER_RECOVERY_CANDIDATE_MANIFEST.json';
const PARENT_MANIFEST_SHA256='60e8ac3b90ccda7265feac1613609f6f56124c1bd6bfd475ab16619b40b4e0e4';
const ID='R13A13R2_DASHBOARD_NEW_MEMBER_QUICKPAY_CRITICAL_PATH_STATIC_TEST_ONLY';
const FLAGS={testOnly:true,releaseAuthorized:false,productionDeployAuthorized:false,stagingPromotionAuthorized:false,cutoverAuthorized:false,writeAuthorized:false};
const sha=b=>createHash('sha256').update(b).digest('hex');
function immutableFiles(root,entries){const actual={},seen=new Set();function visit(rel){assert(!rel.split('/').some(x=>!x||x==='.'||x==='..'||/[\\:]/u.test(x)),'R13A13R2_UNSAFE_PATH');const f=path.join(root,rel),st=fs.lstatSync(f),key=rel.toLowerCase();assert(!seen.has(key)&&!st.isSymbolicLink(),'R13A13R2_UNSAFE_FILE');seen.add(key);if(st.isDirectory())for(const n of fs.readdirSync(f))visit(rel+'/'+n);else{assert(st.isFile(),'R13A13R2_SPECIAL_FILE');actual[rel]=sha(fs.readFileSync(f));}}for(const rel of entries)visit(rel);for(const n of fs.readdirSync(root))if(/^(firebase|firestore)/u.test(n))assert(entries.includes(n),'R13A13R2_ROOT_CONFIG_ADDED');return actual;}
export function verifyR13A13R2CandidateTest(root,callerURL){
 root=path.resolve(root);const callerPath=fileURLToPath(callerURL);const caller=path.relative(root,callerPath).split(path.sep).join('/');
 const mf=path.join(root,R13A13R2_MANIFEST);assert(fs.existsSync(mf)&&fs.lstatSync(mf).isFile(),'R13A13R2_MANIFEST_FILE_REQUIRED');const bytes=fs.readFileSync(mf);assert.equal(sha(bytes),MANIFEST_SHA256,'R13A13R2_MANIFEST_PIN_MISMATCH');const m=JSON.parse(bytes);
 assert.equal(m.id,ID,'R13A13R2_ID_MISMATCH');for(const [k,v] of Object.entries(FLAGS))assert.equal(m[k],v,'R13A13R2_SCOPE_DENIED');
 assert(m.allowedCallers.includes(caller)&&path.resolve(process.argv[1]||'')===callerPath,'R13A13R2_CALLER_DENIED');assert(!trialRequested()&&!fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A13R2_TRIAL_OR_STAGING_DENIED');
 assert(!process.env.FIREBASE_CONFIG&&!process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A13R2_CREDENTIAL_ENV_DENIED');for(const k of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID'])assert(!process.env[k]||/^demo-[a-z0-9-]+$/u.test(process.env[k]),'R13A13R2_DEMO_REQUIRED');for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'])assert(!process.env[k]||/^127\.0\.0\.1:[0-9]{1,5}$/u.test(process.env[k]),'R13A13R2_LOOPBACK_REQUIRED');
 const parent=fs.readFileSync(path.join(root,PARENT_MANIFEST));assert.equal(sha(parent),PARENT_MANIFEST_SHA256,'R13A13R2_PARENT_MANIFEST_PIN_MISMATCH');assert.equal(m.parentRuntimeSHA256,R13A12_RUNTIME_SHA256,'R13A13R2_PARENT_RUNTIME_MISMATCH');
 const actual=immutableFiles(root,m.roots);assert.equal(Object.keys(actual).length,m.fileCount,'R13A13R2_FILE_COUNT_MISMATCH');assert.deepEqual(actual,m.files,'R13A13R2_PINNED_FILE_MISMATCH');for(const [f,d] of Object.entries(m.protectedParentFiles))assert.equal(actual[f],d,'R13A13R2_PROTECTED_PARENT_FILE:'+f);
 assert.equal(actual['firestore.rules'],m.rulesSHA256,'R13A13R2_RULES_MISMATCH');assert.equal(actual['firestore.indexes.json'],m.indexesSHA256,'R13A13R2_INDEXES_MISMATCH');assert.equal(actual['package-lock.json'],m.packageLockSHA256,'R13A13R2_PACKAGE_LOCK_MISMATCH');assert.equal(runtimeHash(root),R13A13R2_RUNTIME_SHA256,'R13A13R2_RUNTIME_MISMATCH');assert.equal(runtimeHash(path.join(root,'public')),m.publicRuntimeSHA256,'R13A13R2_PUBLIC_RUNTIME_MISMATCH');
 for(const tree of [root,path.join(root,'public')]){assert.equal(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag,m.buildTag,'R13A13R2_BUILD_TAG_MISMATCH');const g=buildImportGraph(tree);assert.deepEqual(g,m.graph,'R13A13R2_GRAPH_MISMATCH');assert.deepEqual(affectedModules(g,m.semanticFiles),m.affected,'R13A13R2_GRAPH_SCOPE_MISMATCH');assert(!g.files.some(f=>f.startsWith('tools/')),'R13A13R2_TEST_REACHABLE');const edges=g.edges.filter(e=>m.cacheScope.includes(e.to));assert(edges.every(e=>cacheToken(e.url)===R13A13R2_CACHE_TOKEN),'R13A13R2_STALE_CACHE_TOKEN');assert.deepEqual(edges,m.cacheLineage,'R13A13R2_CACHE_LINEAGE_MISMATCH');}
 return Object.freeze({identity:Object.freeze({id:ID,buildTag:m.buildTag,runtimeSHA256:m.runtimeSHA256,appSHA256:actual['app.js'],rulesSHA256:m.rulesSHA256,indexesSHA256:m.indexesSHA256,coachAssignmentContract:m.coachAssignmentContract,manifestSHA256:MANIFEST_SHA256,...FLAGS}),scope:'r13a13r2-dashboard-new-member-quickpay-critical-path-static-test-only'});
}
