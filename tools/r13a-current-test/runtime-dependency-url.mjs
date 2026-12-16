import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildImportGraph } from '../v11r2/import-graph.mjs';

const graphs = new Map();
export function runtimeDependencyUrl(root, importer, dependency) {
  if (!graphs.has(root)) graphs.set(root, buildImportGraph(root));
  const edge = graphs.get(root).edges.find(candidate => candidate.from === importer && candidate.to === dependency);
  assert(edge, 'Missing runtime import ' + importer + ' -> ' + dependency);
  return new URL(edge.url, pathToFileURL(path.join(root, importer))).href;
}
