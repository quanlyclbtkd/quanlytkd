import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {buildImportGraph} from '../v11r2/import-graph.mjs';

const output = process.argv[2];
assert(output && process.env.R14_R4_CACHE_PREDECESSOR && ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']
    .every(key=>/^127\.0\.0\.1:\d+$/u.test(process.env[key] || '')), 'Synthetic loopback and cache predecessor required');
const file = 'tools/exam-financial-schema-r14/browser-r2.mjs';
const original = fs.readFileSync(file, 'utf8');
assert.equal(createHash('sha256').update(original).digest('hex'), '9a6a19351b91b103afd17267121bc80bfb4a4f43a7479c35c19b4276ae8171e6');
const pinned = "assert(facadePath?.includes('a9r18-exam-history-r14-r4-20261203'), 'new facade URL fetched from the same HTTP origin');";
assert.equal(original.split(pinned).length,2);
const graph = buildImportGraph(process.cwd());
const edge = graph.edges.find(edge=>edge.from==='js/main.js' && edge.to==='js/modules/reports/reportExportFacade.js');
assert(edge);
const url = new URL(edge.url,'http://127.0.0.1/js/main.js');
const current = url.pathname + url.search;
assert.equal(url.searchParams.get('v'), 'a9r18-exam-financial-readers-r14-r6-20261204');
const oldGraph=buildImportGraph(process.env.R14_R4_CACHE_PREDECESSOR);
const oldEdge=oldGraph.edges.find(edge=>edge.from==='js/main.js' && edge.to==='js/modules/reports/reportExportFacade.js');
assert(oldEdge);
const oldUrl=new URL(oldEdge.url,'http://127.0.0.1/js/main.js');
const reusedFacade=oldUrl.pathname + oldUrl.search===current;
const trialAssertion=reusedFacade
    ? 'assert.equal(facadePath || served.find(entry => !entry.trial && entry.url === ' + JSON.stringify(current) +
        ')?.url,' + JSON.stringify(current) + ');'
    : 'assert.equal(facadePath,' + JSON.stringify(current) + ');';
const runner = path.join(path.dirname(file), '.r7-business-' + randomUUID() + '.mjs');
try {
    fs.writeFileSync(runner, original.replace(pinned,trialAssertion), {flag:'wx'});
    const executed = spawnSync(process.execPath, [runner, 'tools/a9r13/vendor/firebase-10.7.1', output,
        'tools/exam-participant-identity-r14/fixtures/xlsx.bundle.js'],
        {stdio:'inherit',env:{...process.env,R14_R4_BROWSER_OPERATIONS:'1'}});
    if (executed.error) throw executed.error;
    process.exitCode=executed.status ?? 1;
} finally {
    fs.rmSync(runner,{force:true});
}
