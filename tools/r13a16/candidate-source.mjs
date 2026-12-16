import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildImportGraph } from '../v11r2/import-graph.mjs';

export const CACHE_TOKEN = 'a9r18-r13a16-tuition-delete-stock-rules-20261216';
export const PARENT_MANIFEST = 'tools/r13a-current-test/R13A15_TUITION_RECORDED_ACCOUNTING_MONTH_CANDIDATE_MANIFEST.json';
export const MANIFEST = 'tools/r13a-current-test/R13A16_TUITION_DELETE_INVENTORY_NO_BATCHGET_CANDIDATE_MANIFEST.json';
export const SEMANTIC_FILES = [
  'js/core/transactionDeleteIntegrity.js',
  'js/core/tuitionCommandBoundary.js',
  'js/modules/inventory.js',
  'js/services/inventory.service.js',
];
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export function scope(graph) {
  const affected = new Set(SEMANTIC_FILES);
  let changed;
  do {
    changed = false;
    for (const { from, to } of graph.edges) {
      if (!affected.has(to) || affected.has(from)) continue;
      affected.add(from);
      changed = true;
    }
  } while (changed);
  return [...affected].sort();
}

export function inventorySourceFiles(root, roots) {
  const files = {};
  const seen = new Set();
  function read(relative) {
    if (relative.split('/').some(part => !part || part === '.' || part === '..' || /[\\:]/u.test(part))) {
      throw Error('Invalid candidate path ' + relative);
    }
    const name = relative.toLowerCase();
    const status = fs.lstatSync(path.join(root, relative));
    if (status.isSymbolicLink() || seen.has(name)) throw Error('Invalid candidate file ' + relative);
    seen.add(name);
    if (status.isDirectory()) {
      for (const child of fs.readdirSync(path.join(root, relative)).sort()) read(relative + '/' + child);
    } else {
      if (!status.isFile()) throw Error('Invalid candidate type ' + relative);
      files[relative] = sha256(fs.readFileSync(path.join(root, relative)));
    }
  }
  for (const file of roots) read(file);
  for (const file of fs.readdirSync(root)) {
    if (/^(firebase|firestore)/u.test(file) && !roots.includes(file) && !['firebase-debug.log','firestore-debug.log'].includes(file)) {
      throw Error('Unpinned candidate configuration ' + file);
    }
  }
  return files;
}

export function updateCacheLineage(root) {
  const graph = buildImportGraph(root);
  const changed = new Set(scope(graph));
  for (const source of changed) {
    const file = path.join(root, source);
    let text = fs.readFileSync(file, 'utf8');
    const edges = graph.edges.filter(edge => edge.from === source && changed.has(edge.to));
    for (const edge of edges.sort((a,b) => b.start - a.start)) {
      const url = new URL(edge.url, 'https://candidate.invalid/');
      url.searchParams.set('v', CACHE_TOKEN);
      const query = url.search + url.hash;
      const value = edge.url.split(/[?#]/u, 1)[0] + query;
      const rendered = edge.quoted ? JSON.stringify(value) : value;
      text = text.slice(0, edge.start) + rendered + text.slice(edge.end);
    }
    fs.writeFileSync(file, text);
    fs.copyFileSync(file, path.join(root, 'public', source));
  }
  return [...changed].sort();
}
