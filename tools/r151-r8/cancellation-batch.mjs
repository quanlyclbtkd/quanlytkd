import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]||'.');
globalThis.window=globalThis;
const {commitExamCancellation}=await import(pathToFileURL(path.join(root,'js/services/examCancellationTransaction.js')).href+`?r8=${Date.now()}`);
const db={app:{options:{projectId:'demo-r8'}}};
function ref(...parts){return{path:parts.filter(x=>typeof x==='string').join('/'),id:String(parts.at(-1)||''),withConverter(){return this;}}}
function harness({denyDelete=false}={}){
  const attempts=[];
  const sdk={
    doc(_db,...parts){return ref(...parts)},
    serverTimestamp(){return{seconds:1,nanoseconds:0}},
    writeBatch(){
      const writes=[];
      return{
        update:(r,d)=>writes.push(['update',r.path,d]),
        delete:r=>writes.push(['delete',r.path]),
        set:(r,d)=>writes.push(['set',r.path,d]),
        async commit(){attempts.push(writes); if(denyDelete && writes.some(x=>x[0]==='delete')) throw Object.assign(new Error('denied'),{code:'permission-denied'});}
      };
    }
  };
  return {sdk,attempts};
}
const context={clubId:'demo-club',uid:'admin-1',role:'admin'};
const reason='Sửa phiếu nhập sai';
const base={receiptId:'tx-1',profileId:'Võ Sinh A',period:'2026-Q4',amount:300000};
{
  const h=harness();
  const result=await commitExamCancellation({sdk:h.sdk,db,context,id:{...base,revision:'direct-payment-v1',claimMode:'required'},reason,assertCurrent(){}});
  assert.equal(result.status,'CANCELLED'); assert.equal(h.attempts.length,1); assert(h.attempts[0].some(x=>x[0]==='delete'&&x[1].includes('/participants/')));
}
{
  const h=harness({denyDelete:true});
  const result=await commitExamCancellation({sdk:h.sdk,db,context,id:{...base,receiptId:'tx-old',revision:'legacy-receipt-v1',claimMode:'auto'},reason,assertCurrent(){}});
  assert.equal(result.status,'CANCELLED'); assert.equal(h.attempts.length,2); assert(h.attempts[0].some(x=>x[0]==='delete')); assert(!h.attempts[1].some(x=>x[0]==='delete'));
}
{
  const h=harness();
  const result=await commitExamCancellation({sdk:h.sdk,db,context,id:{...base,receiptId:'tx-history',revision:'legacy-receipt-v1',claimMode:'auto'},reason,assertCurrent(){}});
  assert.equal(result.status,'CANCELLED'); assert.equal(h.attempts.length,1); assert(h.attempts[0].some(x=>x[0]==='delete'));
}
console.log(JSON.stringify({status:'PASS',cases:['direct-claim-required','legacy-no-claim-permission-fallback','legacy-existing-claim-deleted']},null,2));
