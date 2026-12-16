// Read-only, direct static checker profile. Not a shared source, trial, or release authority.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {buildImportGraph,affectedModules,buildTag} from '../v11r2/import-graph.mjs';
import {trialRequested} from '../r15-cancellation/test-authority.mjs';
import {R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256,isR13ACurrentCandidateRuntime,verifyR13ACurrentCandidateTest} from './r13a2c-candidate-authority.mjs';
const REPORT_MANIFEST_SHA256='71e5f36045085e6fd5c07d244a38fa6234c452f0034216171fd62c30ded4f0f5';
const sha=b=>createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export {R13A2C_RUNTIME_SHA256,R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A13R2_RUNTIME_SHA256,R13A14R2_RUNTIME_SHA256,R13A14R3_RUNTIME_SHA256,R13A15_RUNTIME_SHA256,R13A16_RUNTIME_SHA256};
export function verifyCurrentReportExportTest(root,callerURL){
 root=path.resolve(root);
 if(isR13ACurrentCandidateRuntime(runtimeHash(root)))return verifyR13ACurrentCandidateTest(root,callerURL);
 const caller=path.relative(root,fileURLToPath(callerURL)).split(path.sep).join('/');
 // This is an accidental-misuse guard, not a sandbox against arbitrary Node code.
 const allowed=['tools/check-report-export-lazy-isolation.mjs'];
 need(allowed.includes(caller)&&path.resolve(process.argv[1]||'')===path.resolve(fileURLToPath(callerURL)),'R13A_CALLER_DENIED');
 need(!trialRequested()&&!fs.existsSync(path.join(root,'STAGING_SOURCE_ONLY.json')),'R13A_TRIAL_OR_STAGING_DENIED');
 for(const k of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID']) need(!process.env[k]||/^demo-[a-z0-9-]+$/.test(process.env[k]),'R13A_DEMO_REQUIRED');
 for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']) need(!process.env[k]||/^127\.0\.0\.1:[0-9]{1,5}$/.test(process.env[k]),'R13A_LOOPBACK_REQUIRED');
 need(!process.env.FIREBASE_CONFIG&&!process.env.GOOGLE_APPLICATION_CREDENTIALS,'R13A_CREDENTIAL_ENV_DENIED');
 const p=path.join(root,'tools/r13a-current-test/R13A2B_REPORT_EXPORT_AUTHORITY_MANIFEST.json');
 need(fs.existsSync(p)&&fs.lstatSync(p).isFile()&&sha(fs.readFileSync(p))===REPORT_MANIFEST_SHA256,'R13A_MANIFEST_PIN_MISMATCH');
 const m=JSON.parse(fs.readFileSync(p,'utf8'));
 need(m.schema===1&&m.id==='R121G_R13A2B_REPORT_EXPORT_STATIC_TEST_ONLY'&&m.testOnly===true&&m.releaseAuthorized===false&&m.productionDeployAuthorized===false,'R13A_SCOPE_DENIED');
 need(m.baselineZipSHA256==='e9b6f38355f56fbf09915f8bc703c6c3527cdec891e3e966bf0180df3bf98137'&&m.parentRcSHA256==='99a66150f74b29bd39d98ffee92b0bbe459e65264c547d4e0d9b00ee512450d7','R13A_PROVENANCE_MISMATCH');
 assert.deepEqual(m.allowedCallers,allowed);
 const seen=new Set(),actual={};
 function walk(rel){
  need(!rel.split('/').some(x=>!x||x==='.'||x==='..'||x.includes('\\')||x.includes(':')),'R13A_UNSAFE_PATH');
  const f=path.join(root,rel),st=fs.lstatSync(f); need(!st.isSymbolicLink(),'R13A_SYMLINK_DENIED');
  need(!seen.has(rel.toLowerCase()),'R13A_DUPLICATE_PATH'); seen.add(rel.toLowerCase());
  if(st.isDirectory()){for(const n of fs.readdirSync(f))walk(rel+'/'+n);}else{need(st.isFile(),'R13A_SPECIAL_FILE');actual[rel]=sha(fs.readFileSync(f));}
 }
 for(const rel of m.roots)if(fs.existsSync(path.join(root,rel)))walk(rel);
 // Reject newly introduced root configs as well as additions within public/runtime dirs.
 for(const n of fs.readdirSync(root))if(/^(firebase|firestore)/.test(n))need(m.roots.includes(n),'R13A_ROOT_CONFIG_ADDED');
 need(Object.keys(actual).length===m.fileCount&&Object.keys(m.files).length===m.fileCount,'R13A_IMMUTABLE_FILE_COUNT');
 for(const [rel,hash] of Object.entries(m.files))need(actual[rel]===hash,'R13A_IMMUTABLE_BYTE_MISMATCH:'+rel);
 need(runtimeHash(root)===m.runtimeSHA256&&runtimeHash(path.join(root,'public'))===m.publicRuntimeSHA256,'R13A_RUNTIME_MISMATCH');
 need(actual['firestore.rules']===m.rulesSHA256&&actual['firestore.indexes.json']===m.indexesSHA256,'R13A_RULES_INDEXES_MISMATCH');
 for(const tree of [root,path.join(root,'public')]){
  need(buildTag(fs.readFileSync(path.join(tree,'js/main.js'),'utf8')).tag===m.buildTag,'R13A_BUILD_TAG_MISMATCH');
  const g=buildImportGraph(tree); assert.deepEqual(g,m.graph,'R13A_GRAPH_MISMATCH'); assert.deepEqual(affectedModules(g),m.affected,'R13A_GRAPH_SCOPE_MISMATCH');
  need(!g.files.some(f=>f.startsWith('tools/')),'R13A_TEST_REACHABLE');
 }
 const contract=fs.readFileSync(path.join(root,'js/core/attendanceContract.js'),'utf8');
 const rules=fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
 const enabled=/export const HISTORY_COACH_ACCESS = (true|false);/.exec(contract);
 const server=/function coachAttendanceCutoverOpen\(\)\s*\{\s*return (true|false);\s*\}/.exec(rules);
 const authority=/export const HISTORY_AUTHORITY = '([^']+)'/.exec(contract)?.[1];
 need(enabled&&server&&authority&&enabled[1]===server[1]&&rules.includes("data.get('historyAuthority', '') == '"+authority+"'"),'R13A_ATTENDANCE_ALIGNMENT');
 return Object.freeze({identity:Object.freeze({id:m.id,buildTag:m.buildTag,runtimeSHA256:m.runtimeSHA256,testOnly:true,releaseAuthorized:false}),authority,coachAccess:enabled[1]==='true',scope:'report-export-static-test-only'});
}
