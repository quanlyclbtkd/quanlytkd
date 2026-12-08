import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2]||'.');
globalThis.window=globalThis;
const writes=[];
const db={app:{options:{projectId:'demo-r10'}}};
function ref(pathname){return {path:pathname,id:pathname.split('/').at(-1),firestore:db,withConverter(){return this;}}}
function doc(first,...parts){return ref(parts.join('/'))}
function writeBatch(){return{
  delete:r=>writes.push(['delete',r.path]),
  update:(r,d)=>writes.push(['update',r.path,structuredClone(d)]),
  set:(r,d)=>writes.push(['set',r.path,structuredClone(d)]),
  commit:async()=>{}
}}
const serverTimestamp=()=>({__serverTimestamp:true});
globalThis._fb_init={doc,writeBatch,serverTimestamp};
globalThis.__verifiedAuthContextState={ready:true,uid:'admin-1',clubId:'club-a',role:'admin'};
globalThis.__store={db,clubId:'club-a',auth:{currentUser:{uid:'admin-1'}},currentUser:{uid:'admin-1'}};
globalThis.userRole='admin';
const {FinanceService}=await import(pathToFileURL(path.join(root,'js/services/finance.service.js')).href+`?r10=${Date.now()}`);

const result=await FinanceService.deleteTuitionReceiptAtomic({
  txId:'tx-legacy-2m', studentName:'Nguyễn Văn Minh Đăng', profileId:'VS-001',
  expectedReceiptMonths:['2026-11','2026-12'], expectedReceiptMonthsRaw:['11/2026','12/2026'],
  monthsToRemove:['2026-11','2026-12'],
  expectedPaidUntil:'2026-12', expectedPaidUntilPresent:true, expectedPaidUntilRaw:202612,
  expectedPaidMonths:['2026-11','2026-12'], expectedPaidMonthsPresent:true, expectedPaidMonthsRaw:'11/2026,12/2026',
  expectedMutationRevision:'', nextPaidUntil:'2026-10', nextPaidMonths:[], claimSchema:'tuition-claim-v1',
  expectedContext:{clubId:'club-a',uid:'admin-1',role:'admin'}
});
assert.equal(result.primaryCommitted,true);
const audit=writes.find(x=>x[0]==='set'&&x[1].includes('/tuitionDeleteAudits/'))?.[2];
assert(audit);
assert.equal(audit.schema,'tuition-delete-audit-v4');
assert.equal(audit.expectedPaidUntilPresent,true);
assert.equal(audit.expectedPaidUntilRaw,202612);
assert.equal(audit.expectedPaidMonthsPresent,true);
assert.equal(audit.expectedPaidMonthsRaw,'11/2026,12/2026');
assert.deepEqual(audit.receiptMonthsRaw,['11/2026','12/2026']);
assert.equal(audit.nextPaidUntil,'2026-10');
assert.deepEqual(audit.nextPaidMonths,[]);
const claimDeletes=writes.filter(x=>x[0]==='delete'&&x[1].includes('/tuitionClaims/'));
assert.equal(claimDeletes.length,2);
console.log(JSON.stringify({status:'PASS',audit,claimDeletes:claimDeletes.map(x=>x[1])},null,2));
