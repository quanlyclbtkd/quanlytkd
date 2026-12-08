import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const source = path.resolve(process.argv[2] || '.');
globalThis.window = globalThis;
const confirmed = { fromCache:false, hasPendingWrites:false };
const state = new Map();
let autoId = 0;
const db = { app:{ options:{ projectId:'demo-recovery' } } };
const clubId='demo-club', uid='demo-admin', student='Demo Student';
const profilePath=`clubs/${clubId}/profiles/${student}`;
const transactionsPath=`clubs/${clubId}/transactions`;
const claimPath=`clubs/${clubId}/examObligations/2026-Q4/participants/${student}`;
const rootPath=`clubs/${clubId}`;
state.set(rootPath,{examEnabled:true});
state.set(profilePath,{displayName:student,status:'active',branch:'CS1',belt:'Đai xanh',paidUntil:'2026-11',paidMonths:['2026-11'],tuitionFee:300000});

function makeRef(pathname,id='') { return { path:pathname, id:id || pathname.split('/').at(-1), firestore:db, withConverter(){ return this; } }; }
function collection(first,...parts){
  if (first?.path) return makeRef([first.path,...parts].join('/'));
  return makeRef(parts.join('/'));
}
function doc(first,...parts){
  if (first?.path && parts.length===0) return makeRef(`${first.path}/auto-${++autoId}`,`auto-${autoId}`);
  if (first?.path) return makeRef([first.path,...parts].join('/'));
  return makeRef(parts.join('/'));
}
const where=(field,op,value)=>({kind:'where',field,op,value});
const limit=n=>({kind:'limit',n});
const query=(ref,...filters)=>({path:ref.path,filters});
function snap(ref,data){ return { id:ref.id, ref, metadata:confirmed, exists:()=>data!==undefined, data:()=>data }; }
function queryRows(q){
  const prefix=q.path+'/';
  let rows=[...state.entries()].filter(([k])=>k.startsWith(prefix)&&!k.slice(prefix.length).includes('/'))
    .map(([k,v])=>({ref:makeRef(k),data:v}));
  for(const f of q.filters||[]){
    if(f.kind==='where') rows=rows.filter(r=>f.op==='=='?r.data?.[f.field]===f.value:true);
  }
  const lim=(q.filters||[]).find(f=>f.kind==='limit')?.n;
  if(lim) rows=rows.slice(0,lim);
  return rows;
}
async function getDocFromServer(ref){ return snap(ref,state.get(ref.path)); }
async function getDocsFromServer(q){
  const rows=queryRows(q); return {metadata:confirmed,size:rows.length,empty:!rows.length,docs:rows.map(r=>snap(r.ref,r.data))};
}
const arrayUnion=(...values)=>({__arrayUnion:values});
const serverTimestamp=()=>({seconds:Math.floor(Date.now()/1000),nanoseconds:0});
function applyUpdate(oldData,patch){
  const next={...(oldData||{})};
  for(const [k,v] of Object.entries(patch||{})){
    if(v&&Array.isArray(v.__arrayUnion)) next[k]=[...new Set([...(Array.isArray(next[k])?next[k]:[]),...v.__arrayUnion])];
    else next[k]=v;
  }
  return next;
}
async function runTransaction(_db,handler){
  const writes=[];
  const tx={
    get: async ref=>snap(ref,state.get(ref.path)),
    set:(ref,data,opt)=>writes.push(['set',ref,data,opt]),
    update:(ref,data)=>writes.push(['update',ref,data]),
  };
  const result=await handler(tx);
  for(const [op,ref,data,opt] of writes){
    if(op==='set') state.set(ref.path,opt?.merge?applyUpdate(state.get(ref.path),data):data);
    else state.set(ref.path,applyUpdate(state.get(ref.path),data));
  }
  return result;
}
function writeBatch(){
  const writes=[]; return {set:(r,d,o)=>writes.push(['set',r,d,o]),update:(r,d)=>writes.push(['update',r,d]),delete:r=>writes.push(['delete',r]),async commit(){
    // Minimal Rules/CAS simulation for R6 deterministic tuition claims and exam participant claims.
    for(const [op,r] of writes){
      if(op==='set' && (r.path.includes('/tuitionClaims/') || r.path.includes('/participants/')) && state.has(r.path)){
        const e=new Error('permission-denied'); e.code='permission-denied'; throw e;
      }
    }
    for(const [op,r,d,o] of writes){
      if(op==='delete') state.delete(r.path);
      else state.set(r.path,op==='set'&&!o?.merge?d:applyUpdate(state.get(r.path),d));
    }
  }};
}

globalThis.document={getElementById:id=>id==='filterMonth'?{value:'2026-12'}:null};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
globalThis.location={protocol:'https:',hostname:'club.example.test'};
globalThis.__verifiedAuthContextState={ready:true,uid,clubId,role:'admin',generation:1,sessionEpoch:1,authGeneration:1};
globalThis.userRole='admin';
globalThis.__store={db,clubId,auth:{currentUser:{uid}},currentUser:{uid},profiles:{[student]:state.get(profilePath)},transactions:[]};
globalThis._fb_init={collection,doc,where,limit,query,getDocFromServer,getDocsFromServer,runTransaction,writeBatch,arrayUnion,serverTimestamp};
globalThis.getProfilesListenerMetrics=()=>({fullAuthorityComplete:true,authorityServerConfirmed:true});
globalThis.guardFinancialWriteIntent=()=>true;
globalThis.classifyProfileStatus=p=>p?.status;
globalThis.requestExamQuarterRefresh=()=>{};

await import(pathToFileURL(path.join(source,'js/core/tuitionDebtCanonical.js')).href+`?t=${Date.now()}`);
const {FinanceService}=await import(pathToFileURL(path.join(source,'js/services/finance.service.js')).href+`?t=${Date.now()}`);
const {TuitionCommandBoundary}=await import(pathToFileURL(path.join(source,'js/core/tuitionCommandBoundary.js')).href+`?t=${Date.now()}`);
globalThis.FinanceService=FinanceService;

const ctx=FinanceService.captureFinancialWriteContext();
const profile=globalThis.__store.profiles[student];

// 1. Direct tuition can authorize one unpaid month without month-wide certificate.
let d=await TuitionCommandBoundary.resolveTuitionSettlementForWrite({profile,studentName:student,targetMonths:['2026-12'],expectedContext:ctx});
assert.equal(d.status,'VERIFIED_UNPAID');
assert.equal(d.source,'direct-profile-receipts');

// 2. Legacy positive receipt must still block a duplicate even if profile paid fields were stale.
state.set(`${transactionsPath}/legacy-paid`,{type:'Học phí',description:student,amount:300000,date:'2026-12-01',txMonth:'2026-12',packageMonths:['2026-12'],accountingMonths:['2026-12']});
d=await TuitionCommandBoundary.resolveTuitionSettlementForWrite({profile,studentName:student,targetMonths:['2026-12'],expectedContext:ctx});
assert.equal(d.status,'PAID');
state.delete(`${transactionsPath}/legacy-paid`);

// 3. Final tuition transaction guard closes the cross-device race.
await FinanceService.commitAtomicWritePlan({expectedContext:ctx,
  transactions:[{data:{type:'Học phí',description:student,studentName:student,profileId:student,branch:'CS1',amount:300000,date:'2026-12-08',txMonth:'2026-12',packageMonths:['2026-12']}}],
  profileUpdates:[{studentName:student,guardTuition:{studentName:student,targetMonths:['2026-12'],branch:'CS1',profileId:student},data:{paidUntil:'2026-12',paidMonths:arrayUnion('2026-12')}}]});
globalThis.__store.profiles[student]=state.get(profilePath);
await assert.rejects(()=>FinanceService.commitAtomicWritePlan({expectedContext:ctx,
  transactions:[{data:{type:'Học phí',description:student,studentName:student,profileId:student,branch:'CS1',amount:300000,date:'2026-12-08',txMonth:'2026-12',packageMonths:['2026-12']}}],
  profileUpdates:[{studentName:student,guardTuition:{studentName:student,targetMonths:['2026-12'],branch:'CS1',profileId:student},data:{paidUntil:'2026-12',paidMonths:arrayUnion('2026-12')}}]}),e=>e?.code==='permission-denied');

// Reset tuition fields for independent exam test.
state.set(profilePath,{...state.get(profilePath),paidUntil:'2026-11',paidMonths:['2026-11']});
globalThis.__store.profiles[student]=state.get(profilePath);

// 4. A historical exam receipt without profileId still blocks a duplicate by direct athlete identity.
state.set(`${transactionsPath}/legacy-exam`,{type:'Lệ phí thi',description:`${student} (Thi Quý 4/2026)`,studentName:student,amount:250000,examAmount:250000,examPeriod:'2026-Q4',date:'2026-11-01',txMonth:'2026-11'});
let exam=await FinanceService.resolveExamPaymentForWrite({studentName:student,examTitle:'Thi Quý 4/2026',month:'2026-12',amount:250000,expectedContext:ctx});
assert.equal(exam.status,'PAID');
state.delete(`${transactionsPath}/legacy-exam`);

// 5. Exam direct authority does not require a quarter certificate when no prior receipt/claim exists.
exam=await FinanceService.resolveExamPaymentForWrite({studentName:student,examTitle:'Thi Quý 4/2026',month:'2026-12',amount:250000,expectedContext:ctx});
assert.equal(exam.status,'VERIFIED_UNPAID');
assert.equal(exam.intent.revision,'direct-payment-v1');

// 6. Exam receipt is encoded to typed-payment-parts-v2 and deterministic claim is created atomically.
const commit=await FinanceService.commitAtomicWritePlan({expectedContext:ctx,transactions:[{examIntent:exam.intent,data:{
  branch:'CS1',type:'Lệ phí thi',description:`${student} (Thi Quý 4/2026)`,studentName:student,profileName:student,profileId:student,
  amount:250000,date:'2026-12-08',txMonth:'2026-12',examTitle:'Thi Quý 4/2026',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ',timestamp:Date.now()
}}]});
const stored=state.get(`${transactionsPath}/${commit.txIds[0]}`);
assert.equal(stored.financialSchemaR14,'typed-payment-parts-v2');
assert.equal(stored.examWriteRevision,'direct-payment-v1');
assert.equal(stored.examPeriod,'2026-Q4');
assert.equal(state.get(claimPath).receiptId,commit.txIds[0]);

// 7. A second device/read sees the claim and refuses another exam payment.
const examAgain=await FinanceService.resolveExamPaymentForWrite({studentName:student,examTitle:'Thi Quý 4/2026',month:'2026-12',amount:250000,expectedContext:ctx});
assert.equal(examAgain.status,'PAID');

console.log(JSON.stringify({status:'PASS',cases:[
  'tuition-direct-unpaid','tuition-legacy-positive-block','tuition-transaction-race-block',
  'exam-legacy-positive-block','exam-direct-no-certificate','exam-typed-receipt-and-claim','exam-second-payment-block'
]},null,2));
