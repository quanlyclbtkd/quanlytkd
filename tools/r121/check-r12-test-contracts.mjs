import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=f=>fs.readFileSync(f,'utf8');
const app=read('app.js');
const helperStart=app.indexOf('// Phase 4K-6V5U6B — ONE clubs/{clubId} authority');
const helperEnd=app.indexOf('async function initSaaSDatabase(clubId)',helperStart);
const helper=app.slice(helperStart,helperEnd);
const bootstrapTest=read('tools/check-club-bootstrap-single-read-authority.mjs');
const listenerTest=read('tools/check-club-listener-bootstrap-readiness.mjs');
const parallel=read('tools/r12/check-parallel-read-authority-r12.mjs');
const tuition=read('tools/r12/tuition-delete-matrix-r12.mjs');
const results=[];
const check=(name,fn)=>{try{fn();results.push({name,status:'PASS'});console.log('PASS',name);}catch(e){results.push({name,status:'FAIL',error:e.message});console.error('FAIL',name,e.message);}};
check('Club bootstrap revised assertion accepts current onSnapshot options overload',()=>{
  assert.match(helper,/onSnapshot\(clubRef,\s*(?:\{[\s\S]*?\},\s*)?handleSnapshot,\s*handleError\)/);
  assert.match(bootstrapTest,/\(\?:\\\{\[\\s\\S\]\*\?\\\},\\s\*\)\?handleSnapshot/);
});
check('Club bootstrap negative control would fail if error callback disappeared',()=>{
  const mutated=helper.replace(/,\s*handleError\s*\)/,')');
  assert.doesNotMatch(mutated,/onSnapshot\(clubRef,\s*(?:\{[\s\S]*?\},\s*)?handleSnapshot,\s*handleError\)/);
});
check('Listener readiness mock supports both 3-arg and options overload without weakening callback capture',()=>{
  assert.match(listenerTest,/typeof arg2 === 'function' \? arg2 : arg3/);
  assert.match(listenerTest,/typeof arg2 === 'function' \? arg3 : arg4/);
});
check('Parallel authority includes explicit behavioral negative controls',()=>{
  const negatives=(parallel.match(/Negative control:/g)||[]).length;
  assert.equal(negatives,3);
  assert.match(parallel,/proof\?\.complete === true/);
  assert.match(parallel,/readConfirmedServerSnapshot/);
});
check('Tuition delete R12 matrix contains multi-month, legacy, overlap and atomic failure behavior',()=>{
  for(const token of ["[1,2,3,6,9,12]","legacy-${field}",'overlapping-coverage-preserves-paid-month','atomic-failure-no-partial-state']) assert.ok(tuition.includes(token),token);
});
const failed=results.filter(r=>r.status==='FAIL').length;
console.log(JSON.stringify({status:failed?'FAIL':'PASS',results},null,2));
if(failed)process.exit(1);
