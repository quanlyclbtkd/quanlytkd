import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const source=path.resolve(process.argv[2]||'.');
globalThis.window=globalThis;
const confirmed={fromCache:false,hasPendingWrites:false};
const clubId='demo-club',uid='admin-1',profileId='p-a',period='2026-Q4',receiptId='tx-exam-1';
const db={app:{options:{projectId:'demo-reopen'}}};
const state=new Map(); let auto=0;
function ref(pathname,id=''){return{path:pathname,id:id||pathname.split('/').at(-1),firestore:db,withConverter(){return this;}}}
function collection(first,...parts){return first?.path?ref([first.path,...parts].join('/')):ref(parts.join('/'))}
function doc(first,...parts){if(first?.path&&parts.length===0)return ref(`${first.path}/auto-${++auto}`,`auto-${auto}`);return first?.path?ref([first.path,...parts].join('/')):ref(parts.join('/'))}
const where=(field,op,value)=>({kind:'where',field,op,value}); const limit=n=>({kind:'limit',n}); const query=(r,...filters)=>({path:r.path,filters});
function snap(r,data){return{id:r.id,ref:r,metadata:confirmed,exists:()=>data!==undefined,data:()=>structuredClone(data)}}
function rows(q){let a=[...state].filter(([k])=>k.startsWith(q.path+'/')&&!k.slice(q.path.length+1).includes('/')).map(([k,v])=>({ref:ref(k),data:v}));for(const f of q.filters||[])if(f.kind==='where')a=a.filter(x=>x.data?.[f.field]===f.value);const n=(q.filters||[]).find(f=>f.kind==='limit')?.n;return n?a.slice(0,n):a}
async function getDocFromServer(r){return snap(r,state.get(r.path))}
async function getDocsFromServer(q){const a=rows(q);return{metadata:confirmed,docs:a.map(x=>snap(x.ref,x.data)),size:a.length,empty:!a.length}}
const serverTimestamp=()=>({seconds:1796680000,nanoseconds:123});
const arrayUnion=(...v)=>({__arrayUnion:v});
function patch(old,v){const next={...(old||{})};for(const[k,x]of Object.entries(v||{})){if(x?.__arrayUnion)next[k]=[...new Set([...(next[k]||[]),...x.__arrayUnion])];else next[k]=structuredClone(x)}return next}
async function runTransaction(_db,fn){const ops=[];const tx={get:async r=>snap(r,state.get(r.path)),set:(r,d,o)=>ops.push(['set',r,d,o]),update:(r,d)=>ops.push(['update',r,d]),delete:r=>ops.push(['delete',r])};const out=await fn(tx);for(const[op,r,d,o]of ops){if(op==='delete')state.delete(r.path);else if(op==='set'&&!o?.merge)state.set(r.path,structuredClone(d));else state.set(r.path,patch(state.get(r.path),d))}return out}
function writeBatch(){const ops=[];return{set:(r,d,o)=>ops.push(['set',r,d,o]),update:(r,d)=>ops.push(['update',r,d]),delete:r=>ops.push(['delete',r]),async commit(){for(const[op,r,d,o]of ops){if(op==='delete')state.delete(r.path);else if(op==='set'&&!o?.merge)state.set(r.path,structuredClone(d));else state.set(r.path,patch(state.get(r.path),d))}}}}

globalThis.document={getElementById:id=>id==='filterMonth'?{value:'2026-12'}:null};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
globalThis.location={protocol:'https:',hostname:'club.test'};
globalThis.__verifiedAuthContextState={ready:true,uid,clubId,role:'admin',generation:1,sessionEpoch:1,authGeneration:1};
globalThis.userRole='admin';
globalThis._fb_init={collection,doc,where,limit,query,getDocFromServer,getDocsFromServer,runTransaction,writeBatch,serverTimestamp,arrayUnion};
globalThis.guardFinancialWriteIntent=()=>({ok:true}); globalThis.isFinancialWriteAllowed=()=>true;
globalThis.classifyProfileStatus=p=>p?.status; globalThis.requestExamQuarterRefresh=()=>{};

const {encodeFinancialDocument,decodeFinancialDocument}=await import(pathToFileURL(path.join(source,'js/core/examFinancialDocument.js')).href+`?t=${Date.now()}`);
const {buildExamQuarterLedger}=await import(pathToFileURL(path.join(source,'js/core/examQuarterLedger.js')).href+`?t=${Date.now()}`);
const {commitExamCancellation}=await import(pathToFileURL(path.join(source,'js/services/examCancellationTransaction.js')).href+`?t=${Date.now()}`);
const {FinanceService}=await import(pathToFileURL(path.join(source,'js/services/finance.service.js')).href+`?t=${Date.now()}`);
globalThis.FinanceService=FinanceService;

const root=`clubs/${clubId}`; const ppath=`${root}/profiles/${profileId}`; const txpath=`${root}/transactions/${receiptId}`; const claim=`${root}/examObligations/${period}/participants/${profileId}`; const audit=`${root}/examObligations/${period}/cancellations/${receiptId}`;
const original=encodeFinancialDocument({type:'Lệ phí thi',description:'Võ Sinh A (Thi Quý 4/2026)',studentName:'Võ Sinh A',profileName:'Võ Sinh A',profileId,branch:'CS1',amount:250000,examAmount:250000,examPeriod:period,examWriteRevision:'direct-payment-v1',date:'2026-12-08',txMonth:'2026-12',examTitle:'Thi Quý 4/2026',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ'});
state.set(root,{examEnabled:true}); state.set(ppath,{displayName:'Võ Sinh A',status:'active',branch:'CS1',belt:'Đai xanh'}); state.set(txpath,structuredClone(original)); state.set(claim,{receiptId,amount:250000,origin:'payment',authorityRevision:'direct-payment-v1'});
globalThis.__store={db,clubId,auth:{currentUser:{uid}},currentUser:{uid},profiles:{[profileId]:state.get(ppath)},transactions:[{...decodeFinancialDocument(original,receiptId),id:receiptId}],selectedMonth:'2026-12'};

const context={clubId,uid,role:'admin'};
const cancel=await commitExamCancellation({sdk:globalThis._fb_init,db,context,id:{receiptId,profileId,period,revision:'direct-payment-v1',amount:250000},reason:'Hủy để thu lại',assertCurrent:()=>{}});
assert.equal(cancel.status,'CANCELLED');
assert.equal(state.has(claim),false,'active claim must be deleted');
assert(state.get(txpath).examCancellationR15,'receipt must retain cancellation history');
assert(state.has(audit),'audit must exist');

// Cancelled receipt is historical only: ledger has no active payment and no reconciliation issue.
let ledger=buildExamQuarterLedger(period,[{...decodeFinancialDocument(state.get(txpath),receiptId),id:receiptId}],{profiles:{[profileId]:state.get(ppath)},verifiedSeal:true});
assert.equal(ledger.byProfile[profileId],undefined);
assert(ledger.cancelledByProfile[profileId]);
assert.equal(ledger.issues.some(x=>x.reason==='ACTIVE_RECEIPT_AFTER_EXAM_CANCELLATION'),false);

// Direct authority must treat cancelled history + absent active claim as unpaid.
globalThis.__store.transactions=[{...decodeFinancialDocument(state.get(txpath),receiptId),id:receiptId}];
const ctx=FinanceService.captureFinancialWriteContext();
const decision=await FinanceService.resolveExamPaymentForWrite({studentName:profileId,examTitle:'Thi Quý 4/2026',month:'2026-12',amount:250000,expectedContext:ctx});
assert.equal(decision.status,'VERIFIED_UNPAID');

// Re-collect creates a fresh active receipt + fresh claim.
const commit=await FinanceService.commitAtomicWritePlan({expectedContext:ctx,transactions:[{examIntent:decision.intent,data:{branch:'CS1',type:'Lệ phí thi',description:'Võ Sinh A (Thi Quý 4/2026)',studentName:'Võ Sinh A',profileName:'Võ Sinh A',profileId,amount:250000,date:'2026-12-08',txMonth:'2026-12',examTitle:'Thi Quý 4/2026',currentBeltAtPayment:'Đai xanh',examTargetBelt:'Đai đỏ',timestamp:Date.now()}}]});
assert(state.has(claim));
assert.notEqual(state.get(claim).receiptId,receiptId);
const newId=commit.txIds[0];
ledger=buildExamQuarterLedger(period,[{...decodeFinancialDocument(state.get(txpath),receiptId),id:receiptId},{...decodeFinancialDocument(state.get(`${root}/transactions/${newId}`),newId),id:newId}],{profiles:{[profileId]:state.get(ppath)},verifiedSeal:true});
assert.equal(ledger.byProfile[profileId].id,newId);
assert.equal(ledger.issues.some(x=>x.reason==='ACTIVE_RECEIPT_AFTER_EXAM_CANCELLATION'),false);

console.log(JSON.stringify({status:'PASS',cases:['cancel-deletes-active-claim','cancelled-history-reopens-unpaid','recollect-after-cancel-creates-new-claim','active-after-cancel-is-valid']},null,2));
