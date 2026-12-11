#!/usr/bin/env node
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
const root=process.cwd(), helper='tools/r13a2c/check-candidate-authority-negative-fixture.mjs';
const cases=[
 ['runtime-drift',d=>fs.appendFileSync(path.join(d,'app.js'),'\n// drift\n'),'R13A2C_IMMUTABLE_BYTE_MISMATCH:app.js',{}],
 ['public-runtime-drift',d=>fs.appendFileSync(path.join(d,'public/app.js'),'\n// drift\n'),'R13A2C_IMMUTABLE_BYTE_MISMATCH:public/app.js',{}],
 ['rules-drift',d=>fs.appendFileSync(path.join(d,'firestore.rules'),'\n// drift\n'),'R13A2C_IMMUTABLE_BYTE_MISMATCH:firestore.rules',{}],
 ['indexes-drift',d=>fs.appendFileSync(path.join(d,'firestore.indexes.json'),'\n'),'R13A2C_IMMUTABLE_BYTE_MISMATCH:firestore.indexes.json',{}],
 ['manifest-tamper',d=>fs.appendFileSync(path.join(d,'tools/r13a-current-test/R13A2C_ATTENDANCE_RUNTIME_CANDIDATE_MANIFEST.json'),'\n'),'R13A2C_MANIFEST_PIN_MISMATCH',{}],
 ['unknown-runtime',d=>fs.appendFileSync(path.join(d,'js/modules/reports/attendanceExcelReport.js'),'\n// unknown runtime\n'),'R13A2C_IMMUTABLE_BYTE_MISMATCH:js/modules/reports/attendanceExcelReport.js',{}],
 ['unregistered-build',d=>{const p=path.join(d,'js/main.js');fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('window.APP_BUILD_VERSION = "a9r18-r15-1-finance-delete-rules-r11-20261208"','window.APP_BUILD_VERSION = "unregistered-build"'));},'R13A2C_IMMUTABLE_BYTE_MISMATCH:js/main.js',{}],
 ['production-project',d=>{},'R13A2C_DEMO_REQUIRED',{GCLOUD_PROJECT:'quanly-tst'}],
 ['staging-promotion',d=>fs.writeFileSync(path.join(d,'STAGING_SOURCE_ONLY.json'),'{}\n'),'R13A2C_TRIAL_OR_STAGING_DENIED',{}],
];
const results=[];
function cp(src,dst){fs.cpSync(src,dst,{recursive:true,filter:s=>!s.includes(`${path.sep}node_modules${path.sep}`)&&!s.endsWith(`${path.sep}node_modules`)});}
for(const [name,mutate,expected,extraEnv] of cases){const base=fs.mkdtempSync(path.join(os.tmpdir(),'r13a2c-neg-')),d=path.join(base,'source');try{cp(root,d);mutate(d);const r=spawnSync(process.execPath,[helper],{cwd:d,encoding:'utf8',env:{...process.env,...extraEnv}});const out=(r.stdout||'')+(r.stderr||'');const ok=r.status!==0&&out.includes(expected);results.push({name,status:ok?'PASS':'FAIL',expected,exitCode:r.status,observed:out.trim().slice(-1200)});console.log(ok?'PASS':'FAIL',name,expected);}finally{fs.rmSync(base,{recursive:true,force:true});}}
// Positive privilege check.
{const r=spawnSync(process.execPath,[helper],{cwd:root,encoding:'utf8',env:{...process.env,GCLOUD_PROJECT:'demo-r13a2c'}});results.push({name:'no-release-cutover-write-privilege',status:r.status===0?'PASS':'FAIL',exitCode:r.status,observed:(r.stdout||r.stderr).trim().slice(-1200)});console.log(r.status===0?'PASS':'FAIL','no-release-cutover-write-privilege');}
// Exact parent R13A2B still routes its own authority when source is available.
const parent=process.env.R13A2C_PARENT_ROOT;
if(parent&&fs.existsSync(parent)){const r=spawnSync(process.execPath,['tools/debt-filter-accessible-name-r1/dispatch-governance.mjs'],{cwd:parent,encoding:'utf8'});results.push({name:'parent-r13a2b-exact-authority',status:r.status===0?'PASS':'FAIL',exitCode:r.status,observed:((r.stdout||'')+(r.stderr||'')).trim().slice(-1200)});console.log(r.status===0?'PASS':'FAIL','parent-r13a2b-exact-authority');}else{results.push({name:'parent-r13a2b-exact-authority',status:'NOT_RUN',reason:'parent source unavailable'});console.log('NOT_RUN parent-r13a2b-exact-authority');}
const fail=results.some(x=>x.status==='FAIL');console.log(JSON.stringify({results},null,2));if(fail)process.exit(1);
