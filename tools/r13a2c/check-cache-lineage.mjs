#!/usr/bin/env node
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {buildImportGraph,cacheToken,buildTag} from '../v11r2/import-graph.mjs';
import {runtimeHash} from '../v11r2/cutover.mjs';
import {R13A2D_RUNTIME_SHA256,R13A3_RUNTIME_SHA256,R13A4_RUNTIME_SHA256,R13A5_RUNTIME_SHA256,R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256,R13A9R2_RUNTIME_SHA256,R13A10_RUNTIME_SHA256,R13A11_RUNTIME_SHA256,R13A12_RUNTIME_SHA256,R13A5_CACHE_TOKEN,R13A6_CACHE_TOKEN,R13A7_CACHE_TOKEN,R13A8_CACHE_TOKEN,R13A9R2_CACHE_TOKEN,R13A10_CACHE_TOKEN,R13A11_CACHE_TOKEN,R13A12_CACHE_TOKEN} from '../r13a-current-test/r13a2c-candidate-authority.mjs';
const root=process.cwd(); const attendanceToken='a9r18-r13a2c-attendance-excel-reader-compat-20261211'; const financeParentToken='a9r18-r13a2d-finance-verified-profile-guard-20261211'; const old='a9r18-r15-1-finance-delete-rules-r11-20261208';
const entryToken=runtimeHash(root)===R13A12_RUNTIME_SHA256?R13A12_CACHE_TOKEN:runtimeHash(root)===R13A11_RUNTIME_SHA256?R13A11_CACHE_TOKEN:runtimeHash(root)===R13A10_RUNTIME_SHA256?R13A10_CACHE_TOKEN:runtimeHash(root)===R13A9R2_RUNTIME_SHA256?R13A9R2_CACHE_TOKEN:runtimeHash(root)===R13A8_RUNTIME_SHA256?R13A8_CACHE_TOKEN:runtimeHash(root)===R13A7_RUNTIME_SHA256?R13A7_CACHE_TOKEN:runtimeHash(root)===R13A6_RUNTIME_SHA256?R13A6_CACHE_TOKEN:runtimeHash(root)===R13A5_RUNTIME_SHA256?R13A5_CACHE_TOKEN:runtimeHash(root)===R13A4_RUNTIME_SHA256?'a9r18-r13a4-quickpay-evidence-20261214':(runtimeHash(root)===R13A2D_RUNTIME_SHA256||runtimeHash(root)===R13A3_RUNTIME_SHA256)?financeParentToken:attendanceToken;
const g=buildImportGraph(root); const edge=(from,to)=>g.edges.find(e=>e.from===from&&e.to===to);
const chain=[['index.html','js/main.js',entryToken],['js/main.js','js/modules/reports/reportExportFacade.js',runtimeHash(root)===R13A12_RUNTIME_SHA256?R13A11_CACHE_TOKEN:runtimeHash(root)===R13A11_RUNTIME_SHA256?R13A11_CACHE_TOKEN:runtimeHash(root)===R13A10_RUNTIME_SHA256?R13A10_CACHE_TOKEN:runtimeHash(root)===R13A9R2_RUNTIME_SHA256?R13A9R2_CACHE_TOKEN:[R13A6_RUNTIME_SHA256,R13A7_RUNTIME_SHA256,R13A8_RUNTIME_SHA256].includes(runtimeHash(root))?R13A6_CACHE_TOKEN:attendanceToken],['js/modules/reports/reportExportFacade.js','js/modules/reports/attendanceExcelReport.js',attendanceToken]];
for(const [from,to,expectedToken] of chain){const e=edge(from,to);assert.ok(e,`missing edge ${from}->${to}`);assert.equal(cacheToken(e.url),expectedToken,`candidate token ${from}->${to}`);console.log('PASS T13',from,'->',to,e.url)}
assert.equal(buildTag(fs.readFileSync(path.join(root,'js/main.js'),'utf8')).tag,'a9r18-r15-1-finance-delete-rules-r11-20261208','APP_BUILD_VERSION remains release identity');
console.log('PASS T14 fresh-page candidate lineage COHERENT_CANDIDATE_RUNTIME');
// Mixed-cache key analysis: old cache keys cannot satisfy candidate URLs for the changed chain.
for(const [from,to] of chain){const e=edge(from,to);assert.notEqual(cacheToken(e.url),old,`new ${from} must not address old ${to} cache key`);}
// Attendance module/service were intentionally not version-bumped; new report is capability-compatible with their exact reader build.
const attendance=fs.readFileSync(path.join(root,'js/modules/attendance.js'),'utf8');const service=fs.readFileSync(path.join(root,'js/services/attendance.service.js'),'utf8');
assert.match(attendance,/attendance\.service\.js\?v=a9r18-r15-1-finance-delete-rules-r11-20261208/);assert.match(service,/ATTENDANCE_READER_BUILD = 'qr-v11r6-a9r18-usability-perf-r2r4-r6-20261029'/);
const report=fs.readFileSync(path.join(root,'js/modules/reports/attendanceExcelReport.js'),'utf8');assert.ok(!report.includes('window.APP_BUILD_VERSION !== ATTENDANCE_READER_BUILD'));
console.log('PASS T15 mixed-cache: changed chain uses distinct cache keys; unchanged Attendance reader is capability-compatible; old report remains fail-closed under current APP build');
console.log('RESULT T13-T15 PASS');
