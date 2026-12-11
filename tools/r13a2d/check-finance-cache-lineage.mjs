#!/usr/bin/env node
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';
import {buildImportGraph,cacheToken} from '../v11r2/import-graph.mjs';
const root=process.cwd(), pub=path.join(root,'public');
let pass=0,fail=0;const ok=(name,c,d='')=>{if(c){pass++;console.log('✅ '+name)}else{fail++;console.error('❌ '+name+(d?' — '+d:''))}};
const token='a9r18-r13a2d-finance-verified-profile-guard-20261211';
const gr=buildImportGraph(root),gp=buildImportGraph(pub);
const edge=(g,a,b)=>g.edges.find(e=>e.from===a&&e.to===b);
const rootMain=edge(gr,'index.html','js/main.js'),rootFinance=edge(gr,'js/main.js','js/modules/finance.js');
const pubMain=edge(gp,'index.html','js/main.js'),pubFinance=edge(gp,'js/main.js','js/modules/finance.js');
ok('C1 coherent Finance candidate lineage',!!rootMain&&!!rootFinance&&cacheToken(rootMain.url)===token&&cacheToken(rootFinance.url)===token,JSON.stringify({rootMain,rootFinance}));
ok('C2 no stale active Finance parent',!gr.edges.some(e=>e.from==='js/main.js'&&e.to==='js/modules/finance.js'&&cacheToken(e.url)!==token),JSON.stringify(gr.edges.filter(e=>e.to==='js/modules/finance.js')));
ok('C3 Root/Public executable Finance graph equal',rootMain?.url===pubMain?.url&&rootFinance?.url===pubFinance?.url,JSON.stringify({rootMain:rootMain?.url,pubMain:pubMain?.url,rootFinance:rootFinance?.url,pubFinance:pubFinance?.url}));
const barrelRefs=gr.edges.filter(e=>e.to==='js/modules/finance/index.js'||e.from==='js/modules/finance/index.js');
ok('C4 finance/index.js is dormant from active entrypoint',barrelRefs.length===0,JSON.stringify(barrelRefs));
const attendance=edge(gr,'js/main.js','js/modules/reports/reportExportFacade.js');
ok('C5 Attendance R13-A2C report edge preserved',cacheToken(attendance?.url||'')==='a9r18-r13a2c-attendance-excel-reader-compat-20261211',attendance?.url||'missing');
console.log(`FINANCE-CACHE-LINEAGE: ${fail?'FAIL '+fail:`PASS ${pass}/${pass}`}`);if(fail)process.exit(1);
