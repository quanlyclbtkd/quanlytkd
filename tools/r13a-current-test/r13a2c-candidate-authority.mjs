// R13-A2C exact read-only test authority for the Attendance Excel runtime candidate.
// Never imported by release/cutover/staging/write authorities.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {buildImportGraph,affectedModules,buildTag,cacheToken} from '../v11r2/import-graph.mjs';
import {trialRequested} from '../r15-cancellation/test-authority.mjs';
import {R13A2D_RUNTIME_SHA256,verifyR13A2DCandidateTest} from './r13a2d-candidate-authority.mjs';
export {R13A2D_RUNTIME_SHA256};
import {R13A3_RUNTIME_SHA256,verifyR13A3CandidateTest} from './r13a3-candidate-authority.mjs';
export {R13A3_RUNTIME_SHA256};
import {R13A4_RUNTIME_SHA256,verifyR13A4CandidateTest} from './r13a4-candidate-authority.mjs';
export {R13A4_RUNTIME_SHA256};
import {R13A5_RUNTIME_SHA256,verifyR13A5CandidateTest} from './r13a5-candidate-authority.mjs';
export {R13A5_RUNTIME_SHA256,R13A5_CACHE_TOKEN,R13A5_MANIFEST} from './r13a5-candidate-authority.mjs';
import {R13A6_RUNTIME_SHA256,verifyR13A6CandidateTest} from './r13a6-candidate-authority.mjs';
export {R13A6_RUNTIME_SHA256,R13A6_CACHE_TOKEN,R13A6_MANIFEST} from './r13a6-candidate-authority.mjs';
import {R13A7_RUNTIME_SHA256,verifyR13A7CandidateTest} from './r13a7-candidate-authority.mjs';
export {R13A7_RUNTIME_SHA256,R13A7_CACHE_TOKEN,R13A7_MANIFEST} from './r13a7-candidate-authority.mjs';
import {R13A8_RUNTIME_SHA256,verifyR13A8CandidateTest} from './r13a8-candidate-authority.mjs';
export {R13A8_RUNTIME_SHA256,R13A8_CACHE_TOKEN,R13A8_MANIFEST} from './r13a8-candidate-authority.mjs';
import {R13A9R2_RUNTIME_SHA256,verifyR13A9R2CandidateTest} from './r13a9r2-candidate-authority.mjs';
export {R13A9R2_RUNTIME_SHA256,R13A9R2_CACHE_TOKEN,R13A9R2_MANIFEST} from './r13a9r2-candidate-authority.mjs';
import {R13A10_RUNTIME_SHA256,verifyR13A10CandidateTest} from './r13a10-candidate-authority.mjs';
export {R13A10_RUNTIME_SHA256,R13A10_CACHE_TOKEN,R13A10_MANIFEST} from './r13a10-candidate-authority.mjs';
import {R13A11_RUNTIME_SHA256,verifyR13A11CandidateTest} from './r13a11-candidate-authority.mjs';
export {R13A11_RUNTIME_SHA256,R13A11_CACHE_TOKEN,R13A11_MANIFEST} from './r13a11-candidate-authority.mjs';
import {R13A12_RUNTIME_SHA256,verifyR13A12CandidateTest} from './r13a12-candidate-authority.mjs';
export {R13A12_RUNTIME_SHA256,R13A12_CACHE_TOKEN,R13A12_MANIFEST} from './r13a12-candidate-authority.mjs';
import {R13A13R2_RUNTIME_SHA256,verifyR13A13R2CandidateTest} from './r13a13r2-candidate-authority.mjs';
export {R13A13R2_RUNTIME_SHA256,R13A13R2_CACHE_TOKEN,R13A13R2_MANIFEST} from './r13a13r2-candidate-authority.mjs';
import {R13A14R2_RUNTIME_SHA256,verifyR13A14R2CandidateTest} from './r13a14r2-candidate-authority.mjs';
export {R13A14R2_RUNTIME_SHA256,R13A14R2_CACHE_TOKEN,R13A14R2_MANIFEST} from './r13a14r2-candidate-authority.mjs';
import {R13A14R3_RUNTIME_SHA256,verifyR13A14R3CandidateTest} from './r13a14r3-candidate-authority.mjs';
import {R13A15_RUNTIME_SHA256,verifyR13A15CandidateTest} from './r13a15-candidate-authority.mjs';
export {R13A14R3_RUNTIME_SHA256,R13A14R3_CACHE_TOKEN,R13A14R3_MANIFEST} from './r13a14r3-candidate-authority.mjs';
export {R13A15_RUNTIME_SHA256,R13A15_CACHE_TOKEN,R13A15_MANIFEST} from './r13a15-candidate-authority.mjs';
import {R13A16_RUNTIME_SHA256,verifyR13A16CandidateTest} from './r13a16-candidate-authority.mjs';
export {R13A16_RUNTIME_SHA256,R13A16_CACHE_TOKEN,R13A16_MANIFEST} from './r13a16-candidate-authority.mjs';
export const R13A2C_RUNTIME_SHA256='6744cca2a5df51d498112aa653724838ab91f46c4ed9c5c64fad45bdbe9a5cc9';
const MANIFEST='tools/r13a-current-test/R13A2C_ATTENDANCE_RUNTIME_CANDIDATE_MANIFEST.json';
const MANIFEST_SHA256='4412e60d675dbfe8e70ed888579443b347fc3ea3629e6bc96fe4d30ad0f42e2d';
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function verifyR13A2CCandidateTest(root,callerURL){
 root=path.resolve(root); const caller=path.relative(root,fileURLToPath(callerURL)).split(path.sep).join('/');
 const p=path.join(root,MANIFEST); need(fs.existsSync(p)&&fs.lstatSync(p).isFile()&&sha(fs.readFileSync(p))===MANIFEST_SHA256,'R13A2C_MANIFEST_PIN_MISMATCH');
 const m=JSON.parse(fs.readFileSync(p,'utf8'));
 need(m.schema===1&&m.id==='R13A2C_ATTENDANCE_EXCEL_RUNTIME_CANDIDATE_STATIC_TEST_ONLY','R13A2C_ID_MISMATCH');
 need(m.testOnly===true&&m.releaseAuthorized===false&&m.productionDeployAuthorized===false&&m.stagingPromotionAuthorized===false&&m.cutoverAuthorized===false&&m.writeAuthorized===false,'R13A2C_SCOPE_DENIED');
 need(Array.isArray(m.allowedCallers)&&m.allowedCallers.includes(caller)&&path.resolve(process.argv[1]||'')===path.resolve(fileURLToPath(callerURL)),'R13A2C_CALLER_DENIED');
 need(!trialRequested()&&!fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A2C_TRIAL_OR_STAGING_DENIED');
 for(const k of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID'])need(!process.env[k]||/^demo-[a-z0-9-]+$/.test(process.env[k]),'R13A2C_DEMO_REQUIRED');
 for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST'])need(!process.env[k]||/^127\.0\.0\.1:[0-9]{1,5}$/.test(process.env[k]),'R13A2C_LOOPBACK_REQUIRED');
 need(!process.env.FIREBASE_CONFIG&&!process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A2C_CREDENTIAL_ENV_DENIED');
 const seen=new Set(),actual={};
 function walk(rel){need(!rel.split('/').some(x=>!x||x==='.'||x==='..'||x.includes('\\')||x.includes(':')),'R13A2C_UNSAFE_PATH');const f=path.join(root,rel),st=fs.lstatSync(f);need(!st.isSymbolicLink(),'R13A2C_SYMLINK_DENIED');need(!seen.has(rel.toLowerCase()),'R13A2C_DUPLICATE_PATH');seen.add(rel.toLowerCase());if(st.isDirectory())for(const n of fs.readdirSync(f))walk(rel+'/'+n);else{need(st.isFile(),'R13A2C_SPECIAL_FILE');actual[rel]=sha(fs.readFileSync(f));}}
 for(const rel of m.roots)if(fs.existsSync(path.join(root,rel)))walk(rel);
 for(const n of fs.readdirSync(root))if(/^(firebase|firestore)/.test(n))need(m.roots.includes(n),'R13A2C_ROOT_CONFIG_ADDED');
 need(Object.keys(actual).length===m.fileCount&&Object.keys(m.files).length===m.fileCount,'R13A2C_IMMUTABLE_FILE_COUNT');
 for(const [rel,digest] of Object.entries(m.files))need(actual[rel]===digest,'R13A2C_IMMUTABLE_BYTE_MISMATCH:'+rel);
 need(runtimeHash(root)===m.runtimeSHA256&&runtimeHash(path.join(root,'public'))===m.publicRuntimeSHA256&&m.runtimeSHA256===R13A2C_RUNTIME_SHA256,'R13A2C_RUNTIME_MISMATCH');
 need(actual['firestore.rules']===m.rulesSHA256&&actual['firestore.indexes.json']===m.indexesSHA256,'R13A2C_RULES_INDEXES_MISMATCH');
 for(const tree of [root,path.join(root,'public')]){need(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag===m.buildTag,'R13A2C_BUILD_TAG_MISMATCH');const g=buildImportGraph(tree);assert.deepEqual(g,m.graph,'R13A2C_GRAPH_MISMATCH');assert.deepEqual(affectedModules(g),m.affected,'R13A2C_GRAPH_SCOPE_MISMATCH');need(!g.files.some(f=>f.startsWith('tools/')),'R13A2C_TEST_REACHABLE');}
 for(const edge of m.cacheLineage){const actualEdge=m.graph.edges.find(e=>e.from===edge.from&&e.to===edge.to);need(actualEdge&&actualEdge.url===edge.url&&cacheToken(actualEdge.url)===m.cacheToken,'R13A2C_CACHE_LINEAGE_MISMATCH');}
 return Object.freeze({identity:Object.freeze({id:m.id,buildTag:m.buildTag,runtimeSHA256:m.runtimeSHA256,rulesSHA256:m.rulesSHA256,indexesSHA256:m.indexesSHA256,coachAssignmentContract:m.coachAssignmentContract,testOnly:true,releaseAuthorized:false,productionDeployAuthorized:false,stagingPromotionAuthorized:false,cutoverAuthorized:false,writeAuthorized:false}),scope:'r13a2c-attendance-runtime-static-test-only'});
}

export function isR13ACurrentCandidateRuntime(hash){
 return hash===R13A2C_RUNTIME_SHA256||hash===R13A2D_RUNTIME_SHA256||hash===R13A3_RUNTIME_SHA256||hash===R13A4_RUNTIME_SHA256||hash===R13A5_RUNTIME_SHA256||hash===R13A6_RUNTIME_SHA256||hash===R13A7_RUNTIME_SHA256||hash===R13A8_RUNTIME_SHA256||hash===R13A9R2_RUNTIME_SHA256||hash===R13A10_RUNTIME_SHA256||hash===R13A11_RUNTIME_SHA256||hash===R13A12_RUNTIME_SHA256||hash===R13A13R2_RUNTIME_SHA256||hash===R13A14R2_RUNTIME_SHA256||hash===R13A14R3_RUNTIME_SHA256||hash===R13A15_RUNTIME_SHA256||hash===R13A16_RUNTIME_SHA256;
}
export function verifyR13ACurrentCandidateTest(root,callerURL){
 const hash=runtimeHash(path.resolve(root));
 if(hash===R13A2C_RUNTIME_SHA256)return verifyR13A2CCandidateTest(root,callerURL);
 if(hash===R13A2D_RUNTIME_SHA256)return verifyR13A2DCandidateTest(root,callerURL);
 if(hash===R13A3_RUNTIME_SHA256)return verifyR13A3CandidateTest(root,callerURL);
 if(hash===R13A4_RUNTIME_SHA256)return verifyR13A4CandidateTest(root,callerURL);
 if(hash===R13A5_RUNTIME_SHA256)return verifyR13A5CandidateTest(root,callerURL);
 if(hash===R13A6_RUNTIME_SHA256)return verifyR13A6CandidateTest(root,callerURL);
 if(hash===R13A7_RUNTIME_SHA256)return verifyR13A7CandidateTest(root,callerURL);
 if(hash===R13A8_RUNTIME_SHA256)return verifyR13A8CandidateTest(root,callerURL);
 if(hash===R13A9R2_RUNTIME_SHA256)return verifyR13A9R2CandidateTest(root,callerURL);
 if(hash===R13A10_RUNTIME_SHA256)return verifyR13A10CandidateTest(root,callerURL);
 if(hash===R13A11_RUNTIME_SHA256)return verifyR13A11CandidateTest(root,callerURL);
 if(hash===R13A12_RUNTIME_SHA256)return verifyR13A12CandidateTest(root,callerURL);
 if(hash===R13A13R2_RUNTIME_SHA256)return verifyR13A13R2CandidateTest(root,callerURL);
 if(hash===R13A14R2_RUNTIME_SHA256)return verifyR13A14R2CandidateTest(root,callerURL);
 if(hash===R13A16_RUNTIME_SHA256)return verifyR13A16CandidateTest(root,callerURL);
 if(hash===R13A15_RUNTIME_SHA256)return verifyR13A15CandidateTest(root,callerURL);
 if(hash===R13A14R3_RUNTIME_SHA256)return verifyR13A14R3CandidateTest(root,callerURL);
 throw Object.assign(new Error('R13A_CURRENT_CANDIDATE_RUNTIME_NOT_ACCEPTED'),{code:'R13A_CURRENT_CANDIDATE_RUNTIME_NOT_ACCEPTED'});
}
