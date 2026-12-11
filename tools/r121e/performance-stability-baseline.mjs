import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root=path.resolve(import.meta.dirname,'../..');
const read=rel=>fs.readFileSync(path.join(root,rel),'utf8');
const exists=rel=>fs.existsSync(path.join(root,rel));

const app=read('app.js');
const main=read('js/main.js');
const profiles=read('js/listeners/profiles.listeners.js');
const ownership=read('js/core/listenerOwnershipBoundary.js');

const checks=[
  ['app.js exposes login performance metrics',app.includes('__loginPerfMetrics')],
  ['app.js exposes local read-scale metrics',app.includes('__readScaleMetrics')],
  ['club bootstrap readiness exists',app.includes('__clubAccessBootstrapState')],
  ['verified auth context exists',app.includes('__verifiedAuthContextState')],
  ['listener ownership boundary file exists',exists('js/core/listenerOwnershipBoundary.js')],
  ['listener ownership boundary is initialized',main.includes('initListenerOwnershipBoundary')],
  ['listener ownership diagnostics remain available',ownership.includes('debugListenerOwnershipBoundary')||main.includes('debugListenerOwnershipBoundary')],
  ['profiles listener metrics exported',profiles.includes('getProfilesListenerMetrics')],
  ['profiles full authority completion tracked',profiles.includes('fullAuthorityComplete')],
  ['Debt profile read boundary exists',exists('js/core/debtProfileReadBoundary.js')],
  ['root/public main.js parity',read('js/main.js')===read('public/js/main.js')],
  ['root/public profiles listener parity',read('js/listeners/profiles.listeners.js')===read('public/js/listeners/profiles.listeners.js')]
];

let pass=0;
console.log('R12.1-E PERFORMANCE STABILITY BASELINE STATIC GATE');
console.log('Legacy Phase 4K-6A PerformanceMonitor/ActionGuard gate: NOT_APPLICABLE_TO_FROZEN_R121CD');
for(const [label,ok] of checks){
  console.log(`${ok?'PASS':'FAIL'} ${label}`);
  if(ok)pass++;
}
console.log(`TOTAL ${pass}/${checks.length} PASS`);
assert.equal(pass,checks.length,'R12.1-E baseline stability static invariants failed');
