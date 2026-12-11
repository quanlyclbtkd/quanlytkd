import assert from 'node:assert/strict';
import {classifyResult} from './structured-test-result.mjs';
const cases=[
  ['exit 0 remains PASS even if log text could contain FAIL', {exitCode:0, log:'FAIL appears in description'}, 'PASS'],
  ['exit 1 remains FAIL even if log text could contain PASS', {exitCode:1, log:'PASS appears in description'}, 'FAIL'],
  ['timeout is BLOCKED', {exitCode:null,timedOut:true}, 'BLOCKED'],
  ['spawn error is BLOCKED', {exitCode:null,spawnError:new Error('spawn')}, 'BLOCKED'],
  ['skipped explicit state retained', {explicitStatus:'NOT_RUN'}, 'NOT_RUN'],
  ['superseded explicit state retained', {explicitStatus:'SUPERSEDED_WITH_EVIDENCE'}, 'SUPERSEDED_WITH_EVIDENCE'],
];
let passed=0;
for(const [name,input,expected] of cases){assert.equal(classifyResult(input),expected);passed++;console.log('PASS',name);}
console.log(JSON.stringify({status:'PASS',assertionsTotal:cases.length,assertionsPassed:passed,assertionsFailed:0},null,2));
