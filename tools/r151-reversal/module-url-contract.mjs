import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {buildImportGraph, buildTag} from '../v11r2/import-graph.mjs';

const root = path.resolve(process.argv[2] || '.');
const manifest = JSON.parse(fs.readFileSync(new URL('../a9r16/r151-measurement-manifest.json', import.meta.url),'utf8'));
const parent = manifest['cancel-partial-candidate'] || manifest['receipt-cancel-candidate'] || manifest['local-qr-candidate'];
assert(parent?.canonicalRuntimeFiles, 'PARENT_CANONICAL_RUNTIME_FILES_REQUIRED');
const canonicalJS = Object.keys(parent.canonicalRuntimeFiles).filter(f=>f.endsWith('.js'));
const graph = buildImportGraph(root, {}, canonicalJS);
const groups = new Map();
for (const e of graph.edges.filter(e=>e.to)) {
  const u = new URL(e.url, new URL(e.kind==='script-loader'?'index.html':e.from,'https://candidate.invalid/'));
  const effective = u.pathname + u.search + u.hash;
  const urls = groups.get(e.to) || new Set(); urls.add(effective); groups.set(e.to, urls);
}
const duplicates = [...groups].filter(([,urls])=>urls.size>1).map(([physicalPath,urls])=>({physicalPath,urls:[...urls]}));
assert.deepEqual(duplicates, []);
const tag = buildTag(fs.readFileSync(path.join(root,'js/main.js'),'utf8')).tag;
assert.equal(tag, 'a9r18-r15-1-finance-context-cancel-ui-r4-20261208');
console.log(JSON.stringify({status:'PASS', buildTag:tag, canonicalJS:canonicalJS.length, reachableEdges:graph.edges.length, duplicatePhysicalModuleURLs:0}, null, 2));
