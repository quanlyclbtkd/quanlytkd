import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {hasAdjudicatedAuthority} from './exact-lineage.mjs';

const inventoryFile=new URL('./required-gate-sequences.json',import.meta.url);
const requiredSHA256='4cc98880fceaf3b7545a02d18e9c7f96e8ffd690e9d8d3704e5539578badf0e8';
function reference() {
  const bytes=fs.readFileSync(inventoryFile);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),requiredSHA256,'Authenticated gate inventory changed');
  return JSON.parse(bytes);
}

export function requireCoverage(observed) {
  const required=reference();
  for(const [chain,expected] of Object.entries(required)){
    assert.deepEqual(observed[chain],expected,'MANDATORY_LOCAL_CHECK_SKIPPED_OR_REORDERED: '+chain);
  }
}

export function readCoverage(root) {
  const scripts=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts;
  const canonical=fs.readFileSync(path.join(root,'tools/check-release.mjs'),'utf8').split('const releaseChecks = [',2)[1]?.split('];',1)[0]??'';
  const revisions=Object.fromEntries(['precheck','check','check:release'].map(name=>[name,scripts[name].split('&&').map(cmd=>cmd.trim())]));
  return {...revisions,canonical:[...canonical.matchAll(/'(check:[\w:-]+)'/g)].map(row=>'npm run '+row[1])};
}
export function verifyAdjudicationCoverage(root) {
  if (hasAdjudicatedAuthority(root)) requireCoverage(readCoverage(root));
}

