import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const source = path.resolve(process.argv[2] || '.');
globalThis.window = globalThis;
const confirmed = {fromCache:false,hasPendingWrites:false};
const state = new Map();
const clubId='demo-club', uid='admin-1', student='Võ Sinh A', profileId='p-a';
const db={app:{options:{projectId:'demo-reversal'}}};
const ppath=`clubs/${clubId}/profiles/${student}`;
const tbase=`clubs/${clubId}/transactions`;
let auto=0, failAtomic=false;
function ref(pathname,id=''){return {path:pathname,id:id||pathname.split('/').at(-1),firestore:db,withConverter(){return this;}}}
function collection(first,...parts){return first?.path?ref([first.path,...parts].join('/')):ref(parts.join('/'))}
function doc(first,...parts){if(first?.path&&parts.length===0)return ref(`${first.path}/auto-${++auto}`,`auto-${auto}`);return first?.path?ref([first.path,...parts].join('/')):ref(parts.join('/'))}
const where=(field,op,value)=>({kind:'where',field,op,value});
const limit=n=>({kind:'limit',n});
const query=(r,...filters)=>({path:r.path,filters});
function snap(r,data){return{id:r.id,ref:r,metadata:confirmed,exists:()=>data!==undefined,data:()=>structuredClone(data)}}
function queryRows(q){let rows=[...state].filter(([k])=>k.startsWith(q.path+'/')&&!k.slice(q.path.length+1).includes('/')).map(([k,v])=>({ref:ref(k),data:v}));for(const f of q.filters||[]){if(f.kind==='where')rows=rows.filter(x=>x.data?.[f.field]===f.value)}const n=(q.filters||[]).find(f=>f.kind==='limit')?.n;return n?rows.slice(0,n):rows}
async function getDocFromServer(r){return snap(r,state.get(r.path))}
async function getDocsFromServer(q){const rows=queryRows(q);return{metadata:confirmed,docs:rows.map(x=>snap(x.ref,x.data)),size:rows.length,empty:!rows.length}}
function applyPatch(old,patch){return{...(old||{}),...structuredClone(patch)}}
async function runTransaction(_db,handler){
  const writes=[];
  const tx={
    get:async r=>snap(r,state.get(r.path)),
    set:(r,d,o)=>writes.push(['set',r,d,o]),
    update:(r,d)=>writes.push(['update',r,d]),
    delete:r=>writes.push(['delete',r]),
  };
  const result=await handler(tx);
  if(failAtomic)throw Object.assign(new Error('mock atomic denied'),{code:'permission-denied'});
  for(const [op,r,d,o] of writes){if(op==='delete')state.delete(r.path);else if(op==='set'&&!o?.merge)state.set(r.path,structuredClone(d));else state.set(r.path,applyPatch(state.get(r.path),d));}
  return result;
}
function writeBatch(){
  const writes=[];
  return {
    set:(r,d,o)=>writes.push(['set',r,d,o]),
    update:(r,d)=>writes.push(['update',r,d]),
    delete:r=>writes.push(['delete',r]),
    async commit(){
      if(failAtomic) throw Object.assign(new Error('mock atomic denied'),{code:'permission-denied'});
      for(const [op,r,d,o] of writes){
        if(op==='delete') state.delete(r.path);
        else if(op==='set'&&!o?.merge) state.set(r.path,structuredClone(d));
        else state.set(r.path,applyPatch(state.get(r.path),d));
      }
    }
  };
}
const arrayUnion=(...v)=>({__arrayUnion:v});
const serverTimestamp=()=>({seconds:1,nanoseconds:0});

globalThis.document={getElementById:id=>id==='filterMonth'?{value:'2026-12'}:null};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
globalThis.location={protocol:'https:',hostname:'club.test'};
globalThis.__verifiedAuthContextState={ready:true,uid,clubId,role:'admin',generation:1,sessionEpoch:1,authGeneration:1};
globalThis.userRole='admin';
globalThis._fb_init={collection,doc,where,limit,query,getDocFromServer,getDocsFromServer,runTransaction,writeBatch,arrayUnion,serverTimestamp};
globalThis.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true});
globalThis.guardFinancialWriteIntent=()=>({ok:true});
globalThis.isFinancialWriteAllowed=()=>true;
globalThis.recordFinancialActionAudit=()=>{};
globalThis.invalidateLists=(keys)=>{globalThis.__invalidated=keys};
globalThis.refreshListsComputation=()=>{};
globalThis.invalidateDashboard=()=>{};
globalThis.classifyProfileStatus=p=>p?.status;
globalThis.showToast=()=>{};

await import(pathToFileURL(path.join(source,'js/core/tuitionDebtCanonical.js')).href+`?t=${Date.now()}`);
const {TransactionDeleteIntegrity}=await import(pathToFileURL(path.join(source,'js/core/transactionDeleteIntegrity.js')).href+`?t=${Date.now()}`);
globalThis.TransactionDeleteIntegrity=TransactionDeleteIntegrity;
const {FinanceService}=await import(pathToFileURL(path.join(source,'js/services/finance.service.js')).href+`?t=${Date.now()}`);
globalThis.FinanceService=FinanceService;
const {TuitionCommandBoundary}=await import(pathToFileURL(path.join(source,'js/core/tuitionCommandBoundary.js')).href+`?t=${Date.now()}`);
globalThis.TuitionCommandBoundary=TuitionCommandBoundary;

function reset({duplicate=false,legacyMemberOnly=false}={}){
  state.clear(); failAtomic=false;
  const profile=legacyMemberOnly
    ? {memberId:'VS-001',displayName:student,status:'active',branch:'CS1',paidUntil:'2026-12',paidMonths:['2026-11','2026-12'],tuitionFee:300000}
    : {profileId,displayName:student,status:'active',branch:'CS1',paidUntil:'2026-12',paidMonths:['2026-11','2026-12'],tuitionFee:300000};
  const tx=legacyMemberOnly
    ? {id:'tx-dec',type:'Học phí',description:student,studentName:student,memberId:'VS-001',branch:'CS1',amount:300000,date:'2026-12-08',txMonth:'2026-12',packageMonths:['2026-12'],accountingMonths:['2026-12']}
    : {id:'tx-dec',type:'Học phí',description:student,studentName:student,profileId,branch:'CS1',amount:300000,date:'2026-12-08',txMonth:'2026-12',packageMonths:['2026-12'],accountingMonths:['2026-12']};
  state.set(ppath,structuredClone(profile)); state.set(`${tbase}/tx-dec`,structuredClone(tx));
  if(duplicate) state.set(`${tbase}/tx-dec-2`,{...structuredClone(tx),id:'tx-dec-2'});
  globalThis.__store={db,clubId,auth:{currentUser:{uid}},currentUser:{uid},profiles:{[student]:structuredClone(profile)},transactions:[structuredClone(tx)]};
  globalThis.allProfiles=globalThis.__store.profiles; globalThis.allTransactions=globalThis.__store.transactions;
  globalThis.__invalidated=[];
  return tx;
}

// 1. Delete one tuition receipt: transaction and profile rollback must commit atomically.
let tx=reset();
let impact=TransactionDeleteIntegrity.analyzeTransactionDeleteImpact(tx);
let result=await TuitionCommandBoundary.deleteTuitionTransaction({txId:'tx-dec',transaction:tx,impact,source:'test'});
assert.equal(result.primaryCommitted,true);
assert.equal(state.has(`${tbase}/tx-dec`),false);
assert.equal(state.get(ppath).paidUntil,'2026-11');
assert.deepEqual(state.get(ppath).paidMonths,['2026-11']);
assert.equal(globalThis.__store.profiles[student].paidUntil,'2026-11');
assert.deepEqual(globalThis.__store.profiles[student].paidMonths,['2026-11']);
assert(globalThis.__invalidated.includes('students.debtList'));

// 2. If another receipt still covers the same month, deleting one receipt must NOT reopen debt.
tx=reset({duplicate:true}); impact=TransactionDeleteIntegrity.analyzeTransactionDeleteImpact(tx);
result=await TuitionCommandBoundary.deleteTuitionTransaction({txId:'tx-dec',transaction:tx,impact,source:'test'});
assert.equal(state.has(`${tbase}/tx-dec`),false);
assert.equal(state.has(`${tbase}/tx-dec-2`),true);
assert.equal(state.get(ppath).paidUntil,'2026-12');
assert.deepEqual(state.get(ppath).paidMonths,['2026-11','2026-12']);

// 3. Atomic write failure must leave BOTH receipt and profile untouched.
tx=reset(); impact=TransactionDeleteIntegrity.analyzeTransactionDeleteImpact(tx); failAtomic=true;
await assert.rejects(()=>TuitionCommandBoundary.deleteTuitionTransaction({txId:'tx-dec',transaction:tx,impact,source:'test'}));
assert.equal(state.has(`${tbase}/tx-dec`),true);
assert.equal(state.get(ppath).paidUntil,'2026-12');
assert.deepEqual(state.get(ppath).paidMonths,['2026-11','2026-12']);


// 4. Legacy profiles may have memberId but no profileId. memberId is not the Firestore document key.
tx=reset({legacyMemberOnly:true}); impact=TransactionDeleteIntegrity.analyzeTransactionDeleteImpact(tx);
result=await TuitionCommandBoundary.deleteTuitionTransaction({txId:'tx-dec',transaction:tx,impact,source:'test'});
assert.equal(result.primaryCommitted,true);
assert.equal(state.has(`${tbase}/tx-dec`),false);
assert.equal(state.get(ppath).paidUntil,'2026-11');
assert.deepEqual(state.get(ppath).paidMonths,['2026-11']);

console.log(JSON.stringify({status:'PASS',cases:[
  'delete-tuition-atomic-reopens-debt',
  'duplicate-receipt-keeps-month-paid',
  'atomic-failure-keeps-receipt-and-profile',
  'legacy-member-id-is-not-profile-document-key'
]},null,2));
