// R13-A3 exact read-only test authority for the Coach mobile logout runtime candidate.
// Never imported by release/cutover/staging/write authorities.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {buildImportGraph,affectedModules,buildTag} from '../v11r2/import-graph.mjs';
import {trialRequested} from '../r15-cancellation/test-authority.mjs';
export const R13A3_RUNTIME_SHA256='ce729b53ced2d7ffb746c6df4adee1baea0cea9ff398c08251159c09ebd35682';
const MANIFEST='tools/r13a-current-test/R13A3_COACH_MOBILE_LOGOUT_CANDIDATE_MANIFEST.json';
const MANIFEST_SHA256='a5d210bd28c9f31d5e418d500383ae3502939944d07512071643eb6cf9e4555e';
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function verifyR13A3CandidateTest(root,callerURL){
 root=path.resolve(root); const caller=path.relative(root,fileURLToPath(callerURL)).split(path.sep).join('/');
 const p=path.join(root,MANIFEST); need(fs.existsSync(p)&&fs.lstatSync(p).isFile()&&sha(fs.readFileSync(p))===MANIFEST_SHA256,'R13A3_MANIFEST_PIN_MISMATCH');
 const m=JSON.parse(fs.readFileSync(p,'utf8'));
 need(m.schema===1&&m.id==='R13A3_COACH_MOBILE_LOGOUT_STATIC_TEST_ONLY','R13A3_ID_MISMATCH');
 need(m.testOnly===true&&m.releaseAuthorized===false&&m.productionDeployAuthorized===false&&m.stagingPromotionAuthorized===false&&m.cutoverAuthorized===false&&m.writeAuthorized===false,'R13A3_SCOPE_DENIED');
 need(Array.isArray(m.allowedCallers)&&m.allowedCallers.includes(caller)&&path.resolve(process.argv[1]||'')===path.resolve(fileURLToPath(callerURL)),'R13A3_CALLER_DENIED');
 need(!trialRequested()&&!fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A3_TRIAL_OR_STAGING_DENIED');
 for(const k of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID'])need(!process.env[k]||/^demo-[a-z0-9-]+$/.test(process.env[k]),'R13A3_DEMO_REQUIRED');
 for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'])need(!process.env[k]||/^127\.0\.0\.1:[0-9]{1,5}$/.test(process.env[k]),'R13A3_LOOPBACK_REQUIRED');
 need(!process.env.FIREBASE_CONFIG&&!process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A3_CREDENTIAL_ENV_DENIED');
 const seen=new Set(),actual={};
 function walk(rel){need(!rel.split('/').some(x=>!x||x==='.'||x==='..'||x.includes('\\')||x.includes(':')),'R13A3_UNSAFE_PATH');const f=path.join(root,rel),st=fs.lstatSync(f);need(!st.isSymbolicLink(),'R13A3_SYMLINK_DENIED');need(!seen.has(rel.toLowerCase()),'R13A3_DUPLICATE_PATH');seen.add(rel.toLowerCase());if(st.isDirectory())for(const n of fs.readdirSync(f))walk(rel+'/'+n);else{need(st.isFile(),'R13A3_SPECIAL_FILE');actual[rel]=sha(fs.readFileSync(f));}}
 for(const rel of m.roots)if(fs.existsSync(path.join(root,rel)))walk(rel);
 for(const n of fs.readdirSync(root))if(/^(firebase|firestore)/.test(n))need(m.roots.includes(n),'R13A3_ROOT_CONFIG_ADDED');
 need(Object.keys(actual).length===m.fileCount&&Object.keys(m.files).length===m.fileCount,'R13A3_IMMUTABLE_FILE_COUNT');
 for(const [rel,digest] of Object.entries(m.files))need(actual[rel]===digest,'R13A3_IMMUTABLE_BYTE_MISMATCH:'+rel);
 need(runtimeHash(root)===m.runtimeSHA256&&runtimeHash(path.join(root,'public'))===m.publicRuntimeSHA256&&m.runtimeSHA256===R13A3_RUNTIME_SHA256,'R13A3_RUNTIME_MISMATCH');
 need(actual['firestore.rules']===m.rulesSHA256&&actual['firestore.indexes.json']===m.indexesSHA256&&actual['package-lock.json']===m.packageLockSHA256,'R13A3_RULES_INDEXES_LOCK_MISMATCH');
 for(const tree of [root,path.join(root,'public')]){need(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag===m.buildTag,'R13A3_BUILD_TAG_MISMATCH');const g=buildImportGraph(tree);assert.deepEqual(g,m.graph,'R13A3_GRAPH_MISMATCH');assert.deepEqual(affectedModules(g),m.affected,'R13A3_GRAPH_SCOPE_MISMATCH');need(!g.files.some(f=>f.startsWith('tools/')),'R13A3_TEST_REACHABLE');}
 for(const edge of m.cacheLineage){const actualEdge=m.graph.edges.find(e=>e.from===edge.from&&e.to===edge.to);need(actualEdge&&actualEdge.url===edge.url,'R13A3_CACHE_LINEAGE_MISMATCH:'+edge.from+'>'+edge.to);}
 return Object.freeze({identity:Object.freeze({id:m.id,buildTag:m.buildTag,runtimeSHA256:m.runtimeSHA256,rulesSHA256:m.rulesSHA256,indexesSHA256:m.indexesSHA256,coachAssignmentContract:m.coachAssignmentContract,testOnly:true,releaseAuthorized:false,productionDeployAuthorized:false,stagingPromotionAuthorized:false,cutoverAuthorized:false,writeAuthorized:false}),scope:'r13a3-coach-mobile-logout-static-test-only'});
}
