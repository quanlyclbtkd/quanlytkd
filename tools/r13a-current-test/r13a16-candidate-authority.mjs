import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runtimeHash } from '../v11r2/cutover.mjs';
import { buildImportGraph, cacheToken } from '../v11r2/import-graph.mjs';
import { trialRequested } from '../r15-cancellation/test-authority.mjs';
import { CACHE_TOKEN, MANIFEST, PARENT_MANIFEST, inventorySourceFiles, scope, sha256 } from '../r13a16/candidate-source.mjs';

export { CACHE_TOKEN as R13A16_CACHE_TOKEN, MANIFEST as R13A16_MANIFEST };
export const R13A16_RUNTIME_SHA256 = '0083003f1907dadc10f48bb1a20e969db8aa72696bcf6d93b2957def0f360446';
const MANIFEST_SHA256 = 'e8c336bf1facd72a46beb196bc005c15597cac432bac85a26f03de4539829500';
const FLAGS = { testOnly: true, releaseAuthorized: false, productionDeployAuthorized: false,
  stagingPromotionAuthorized: false, cutoverAuthorized: false, writeAuthorized: false };

export function verifyR13A16CandidateTest(root, callerURL) {
  const entry = fileURLToPath(callerURL);
  const caller = path.relative(root, entry).split(path.sep).join('/');
  const bytes = fs.readFileSync(path.join(root, MANIFEST));
  assert.equal(sha256(bytes), MANIFEST_SHA256, 'R13A16_MANIFEST_PIN_MISMATCH');
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.id, 'R13A16_TUITION_DELETE_INVENTORY_NO_BATCHGET_TEST_ONLY');
  assert(manifest.allowedCallers.includes(caller) && path.resolve(process.argv[1] || '') === entry, 'R13A16_CALLER_DENIED');
  assert(!trialRequested() && !fs.existsSync(path.join(root, 'STAGING_SOURCE_ONLY.json')), 'R13A16_STAGING_DENIED');
  assert(!process.env.FIREBASE_CONFIG && !process.env.GOOGLE_APPLICATION_CREDENTIALS, 'R13A16_CREDENTIAL_ENV_DENIED');
  for (const [key, value] of Object.entries(FLAGS)) assert.equal(manifest[key], value);
  for (const key of ['GCLOUD_PROJECT','GOOGLE_CLOUD_PROJECT','FIREBASE_PROJECT','FIREBASE_PROJECT_ID']) {
    assert(!process.env[key] || /^demo-[a-z0-9-]+$/u.test(process.env[key]), 'R13A16_DEMO_REQUIRED');
  }
  for (const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST']) {
    assert(!process.env[key] || /^127\.0\.0\.1:\d{1,5}$/u.test(process.env[key]), 'R13A16_LOOPBACK_REQUIRED');
  }
  assert.equal(sha256(fs.readFileSync(path.join(root, PARENT_MANIFEST))), manifest.parentManifestSHA256);
  assert.deepEqual(inventorySourceFiles(root, manifest.roots), manifest.files, 'R13A16_SOURCE_BYTES');
  assert.equal(runtimeHash(root), R13A16_RUNTIME_SHA256, 'R13A16_RUNTIME_PIN_MISMATCH');
  assert.equal(runtimeHash(path.join(root, 'public')), manifest.publicRuntimeSHA256);
  for (const tree of [root, path.join(root, 'public')]) {
    const graph = buildImportGraph(tree);
    assert.deepEqual(graph, manifest.graph);
    assert.deepEqual(scope(graph), manifest.affected);
    const edges = graph.edges.filter(edge => manifest.affected.includes(edge.to));
    assert(edges.every(edge => cacheToken(edge.url) === CACHE_TOKEN));
    assert.deepEqual(edges, manifest.cacheLineage);
  }
  return Object.freeze({ identity: Object.freeze({
    id: manifest.id, runtimeSHA256: manifest.runtimeSHA256, buildTag: manifest.buildTag,
    appSHA256: manifest.files['app.js'], rulesSHA256: manifest.rulesSHA256,
    indexesSHA256: manifest.indexesSHA256, coachAssignmentContract: manifest.coachAssignmentContract,
    manifestSHA256: MANIFEST_SHA256, ...FLAGS,
  }), scope: 'r13a16-static-and-loopback-test' });
}
