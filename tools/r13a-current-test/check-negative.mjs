// Local filesystem-only test of the scoped adapter. No SDK or network calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {verifyCurrentAttendanceTest} from './authority.mjs';
import {verifySourceIdentity} from '../v11r2/source-identity.mjs';
import {runtimeHash,prepare} from '../v11r2/cutover.mjs';
import {verifyExperimentalAuthority} from '../r15-cancellation/test-authority.mjs';
const root=process.cwd(), self='tools/r13a-current-test/check-negative.mjs';
const manifest='tools/r13a-current-test/R13A_AUTHORITY_MANIFEST.json';
const mode=process.argv[2];
if(mode?.startsWith('--probe')){
 try {
  if(mode==='--probe-legacy')verifySourceIdentity(root,runtimeHash(root));
  else if(mode==='--probe-cutover')prepare(root,{projectId:'demo-r13a',clubIds:['synthetic']});
  else if(mode==='--probe-trial')verifyExperimentalAuthority(root);
  else if(mode==='--probe-caller')verifyCurrentAttendanceTest(root,new URL('./authority.mjs',import.meta.url).href);
  else { const x=verifyCurrentAttendanceTest(root,import.meta.url);assert.equal(x.scope,'attendance-static-test-only');assert.equal(x.identity.releaseAuthorized,false); }
  console.log(JSON.stringify({result:'ACCEPT'}));
 }catch(e){console.log(JSON.stringify({result:'DENY',code:e.code==='ERR_ASSERTION'?e.message:(e.code||e.message)}));process.exitCode=3;}
}else{
 const m=JSON.parse(fs.readFileSync(manifest));
 const asset='public/js/vendor/qrcode-arase-LICENSE.txt';
 const append=(p)=>d=>fs.appendFileSync(path.join(d,p),'\n');
 const remove=p=>d=>fs.unlinkSync(path.join(d,p));
 const add=p=>d=>fs.writeFileSync(path.join(d,p),'synthetic');
 const editManifest=fn=>d=>{const p=path.join(d,manifest);const m=JSON.parse(fs.readFileSync(p));fn(m);fs.writeFileSync(p,JSON.stringify(m));};
 const cases=[
  ['positive',null,null],['root byte',append('app.js'),'R13A_IMMUTABLE_BYTE_MISMATCH:app.js'],['public byte',append('public/app.js'),'R13A_IMMUTABLE_BYTE_MISMATCH:public/app.js'],
  ['runtime add',add('js/r13a-tamper.js'),'R13A_IMMUTABLE_FILE_COUNT'],['runtime remove',remove('js/main.js'),'R13A_IMMUTABLE_FILE_COUNT'],
  ['runtime rename',d=>fs.renameSync(path.join(d,'js/main.js'),path.join(d,'js/renamed-r13a.js')),'R13A_IMMUTABLE_BYTE_MISMATCH:js/main.js'],
  ['rules',append('firestore.rules'),'R13A_IMMUTABLE_BYTE_MISMATCH:firestore.rules'],['indexes',append('firestore.indexes.json'),'R13A_IMMUTABLE_BYTE_MISMATCH:firestore.indexes.json'],
  ['build tag',d=>{const p=path.join(d,'js/main.js');fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace(m.buildTag,'r13a-tamper-tag'));},'R13A_IMMUTABLE_BYTE_MISMATCH:js/main.js'],
  ['cache graph',d=>{const p=path.join(d,'js/main.js');const s=fs.readFileSync(p,'utf8');fs.writeFileSync(p,s.replace(/\.js\?v=[^'"\s]+/,'.js?v=r13a-tamper'));},'R13A_IMMUTABLE_BYTE_MISMATCH:js/main.js'],
  ['manifest byte',append(manifest),'R13A_MANIFEST_PIN_MISMATCH'],['pin byte',d=>{const p=path.join(d,'tools/r13a-current-test/pin.mjs');fs.writeFileSync(p,"export const manifestSHA256='"+'0'.repeat(64)+"';\n");},'R13A_MANIFEST_PIN_MISMATCH'],
  ['wrong parent',editManifest(x=>x.parentRcSHA256='0'.repeat(64)),'R13A_MANIFEST_PIN_MISMATCH'],['wrong outer zip',editManifest(x=>x.baselineZipSHA256='0'.repeat(64)),'R13A_MANIFEST_PIN_MISMATCH'],
  ['manifest traversal',editManifest(x=>x.files['../outside']='0'.repeat(64)),'R13A_MANIFEST_PIN_MISMATCH'],['manifest duplicate path',editManifest(x=>x.files['APP.JS']=x.files['app.js']),'R13A_MANIFEST_PIN_MISMATCH'],
  ['testOnly false',editManifest(x=>x.testOnly=false),'R13A_MANIFEST_PIN_MISMATCH'],['release flags',editManifest(x=>{x.releaseAuthorized=true;x.productionDeployAuthorized=true;}),'R13A_MANIFEST_PIN_MISMATCH'],
  ['public added asset',add('public/r13a-extra.txt'),'R13A_IMMUTABLE_FILE_COUNT'],['public asset byte',append(asset),'R13A_IMMUTABLE_BYTE_MISMATCH:'+asset],
  ['config',append('firebase.json'),'R13A_IMMUTABLE_BYTE_MISMATCH:firebase.json'],['different runtime',append('js/modules/attendance.js'),'R13A_IMMUTABLE_BYTE_MISMATCH:js/modules/attendance.js'],
  ['staging descriptor',add('STAGING_SOURCE_ONLY.json'),'R13A_TRIAL_OR_STAGING_DENIED'],
  ['outside caller',null,'R13A_CALLER_DENIED','--probe-caller'],['production project env',null,'R13A_DEMO_REQUIRED','--probe',{GCLOUD_PROJECT:'production-example'}],
  ['non-loopback env',null,'R13A_LOOPBACK_REQUIRED','--probe',{FIRESTORE_EMULATOR_HOST:'192.0.2.1:8180'}],
  ['trial request',null,'R13A_TRIAL_OR_STAGING_DENIED','--probe',{A9R18_R15_LOCAL_TRIAL:'exact-loopback'}],
  ['historical trial missing parent',null,'R15_EXACT_R14_BASE_REQUIRED','--probe-trial',{A9R18_R15_LOCAL_TRIAL:'exact-loopback'}],
  ['shared verifier unchanged',null,'SOURCE_RUNTIME_NOT_ACCEPTED','--probe-legacy'],['cutover unchanged',null,'SOURCE_RUNTIME_NOT_ACCEPTED','--probe-cutover']
 ];
 const results=[];
 for(const [id,mutate,expected,probe='--probe',extra={}] of cases){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'r13a-negative-'));
  try{
   fs.cpSync(root,d,{recursive:true,filter:p=>!['node_modules','.git','evidence'].includes(path.basename(p))});
   mutate?.(d);
   const env={...process.env};for(const k of Object.keys(env))if(/^(A9R18_|FIREBASE_|FIRESTORE_|GCLOUD_PROJECT$|GOOGLE_CLOUD_PROJECT$|GOOGLE_APPLICATION_CREDENTIALS$)/.test(k))delete env[k];
   const r=spawnSync(process.execPath,[self,probe],{cwd:d,env:{...env,...extra},encoding:'utf8',timeout:30000});
   let actual;try{actual=JSON.parse(r.stdout);}catch{actual={result:'ERROR',stderr:r.stderr,error:r.error?.message};}
   const ok=expected===null?r.status===0&&actual.result==='ACCEPT':r.status===3&&actual.result==='DENY'&&actual.code===expected;
   const row={id,expected:expected||'ACCEPT',actual,exitCode:r.status,status:ok?'PASS':'FAIL'};results.push(row);console.log(JSON.stringify(row));
  }finally{fs.rmSync(d,{recursive:true,force:true});}
 }
 console.log(JSON.stringify({total:results.length,pass:results.filter(x=>x.status==='PASS').length,fail:results.filter(x=>x.status==='FAIL').length}));
 if(results.some(x=>x.status!=='PASS'))process.exitCode=1;
}
