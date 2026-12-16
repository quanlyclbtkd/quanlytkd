import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { buildImportGraph, buildTag, cacheToken } from '../v11r2/import-graph.mjs';
import { CACHE_TOKEN, MANIFEST, PARENT_MANIFEST, SEMANTIC_FILES, inventorySourceFiles, scope, sha256, updateCacheLineage } from './candidate-source.mjs';

const root = process.cwd();
if (process.argv.includes('--cache')) updateCacheLineage(root);
const parentBytes = fs.readFileSync(path.join(root, PARENT_MANIFEST));
assert.equal(sha256(parentBytes), '0f9181374aefaa90fd0f677f3596b1ca61f4610320670e8645ea93b1042f0787');
const parent = JSON.parse(parentBytes);
const files = inventorySourceFiles(root, parent.roots);
assert.deepEqual(Object.keys(files).sort(), Object.keys(parent.files).sort());
const graph = buildImportGraph(root);
assert.deepEqual(graph, buildImportGraph(path.join(root, 'public')));
const affected = scope(graph);
const allowedChanges = new Set([...affected, ...SEMANTIC_FILES, 'firestore.rules', 'package.json']);
const changed = [];
for (const [file, checksum] of Object.entries(files)) {
  if (checksum === parent.files[file]) continue;
  assert(allowedChanges.has(file.replace(/^public\//, '')), 'Unexpected source change ' + file);
  changed.push(file);
}
const cacheLineage = graph.edges.filter(edge => affected.includes(edge.to));
assert(cacheLineage.every(edge => cacheToken(edge.url) === CACHE_TOKEN));
const manifest = {
  schema: 'r13a16-candidate-test-v1',
  id: 'R13A16_TUITION_DELETE_INVENTORY_NO_BATCHGET_TEST_ONLY',
  testOnly: true,
  releaseAuthorized: false, productionDeployAuthorized: false, stagingPromotionAuthorized: false,
  cutoverAuthorized: false, writeAuthorized: false,
  parentRuntimeSHA256: parent.runtimeSHA256, parentManifestSHA256: sha256(parentBytes),
  runtimeSHA256: runtimeHash(root), publicRuntimeSHA256: runtimeHash(path.join(root,'public')),
  rulesSHA256: files['firestore.rules'], indexesSHA256: files['firestore.indexes.json'],
  packageLockSHA256: files['package-lock.json'],
  buildTag: buildTag(fs.readFileSync('js/main.js', 'utf8')).tag,
  coachAssignmentContract: parent.coachAssignmentContract,
  testOwnerBudget: '22/38/16',
  roots: parent.roots, fileCount: Object.keys(files).length, files, graph, affected,
  semanticFiles: SEMANTIC_FILES, cacheScope: affected, cacheToken: CACHE_TOKEN, cacheLineage,
  allowedCallers: [...new Set([...parent.allowedCallers, 'tools/check-inventory-stock-emulator-r1-1.mjs',
    'tools/check-finance-delete-context-tail-r1-2a1.mjs'])].sort(),
  changedRuntimeFiles: changed.filter(file => !file.startsWith('public/')).sort(),
};
const bytes = JSON.stringify(manifest, null, 2) + '\n';
fs.writeFileSync(MANIFEST, bytes);
console.log(JSON.stringify({ runtime: manifest.runtimeSHA256, manifest: sha256(bytes), changed: manifest.changedRuntimeFiles }));
