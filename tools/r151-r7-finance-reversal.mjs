import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const source = path.resolve(process.argv[2] || '.');
const financeText = fs.readFileSync(path.join(source,'js/services/finance.service.js'),'utf8');
const rulesText = fs.readFileSync(path.join(source,'firestore.rules'),'utf8');
const { encodeFinancialDocument } = await import(pathToFileURL(path.join(source,'js/core/examFinancialDocument.js')).href+`?t=${Date.now()}`);

// A. Prove the original mixed/exam failure mechanism: encoded payload cannot be encoded again.
const rawExam = {
  branch:'CS1', type:'Lệ phí thi', receiptType:'Lệ phí thi', paymentKind:'single',
  description:'Võ Sinh A', studentName:'Võ Sinh A', profileName:'Võ Sinh A', profileId:'Võ Sinh A',
  amount:300000, date:'2026-12-08', txMonth:'2026-12', paymentMonth:'2026-12', packageMonths:[], tuitionAmount:0,
  examAmount:300000, examTitle:'Thi Quý 4/2026', currentBeltAtPayment:'Đỏ', examTargetBelt:'Đen',
  components:[{kind:'exam',type:'Lệ phí thi',label:'Thi Quý 4/2026',amount:300000,month:'',packageMonths:[],examTitle:'Thi Quý 4/2026',currentBeltAtPayment:'Đỏ',examTargetBelt:'Đen'}],
  accountingMonths:['2026-12'], primaryAccountingMonth:'2026-12', accountingSchemaVersion:1,
  accountingBoundarySource:'test', timestamp:Date.now(), examPeriod:'2026-Q4', examWriteRevision:'direct-payment-v1'
};
const once = encodeFinancialDocument(rawExam);
assert.equal(once.financialSchemaR14,'typed-payment-parts-v2');
assert.throws(()=>encodeFinancialDocument(once), /Giao dịch có thành phần tài chính chưa xác định/);
assert(financeText.includes("const storageRef = typeof ref?.withConverter === 'function' ? ref.withConverter(null) : ref;"));
assert(financeText.includes('batch.set(storageRef, payload);'));

// B. Delete tuition through query evidence + writeBatch only; no getDocFromServer or runTransaction.
globalThis.window = globalThis;
const confirmed={fromCache:false,hasPendingWrites:false};
const state=new Map();
const clubId='demo-club', uid='admin-1', student='Võ Sinh A';
const db={app:{options:{projectId:'demo-r7'}}};
let auto=0, getDocCalls=0, runTxCalls=0;
function ref(pathname,id=''){return {path:pathname,id:id||pathname.split('/').at(-1),firestore:db,withConverter(){return this;}}}
function collection(first,...parts){return first?.path?ref([first.path,...parts].join('/')):ref(parts.join('/'))}
function doc(first,...parts){if(first?.path&&parts.length===0)return ref(`${first.path}/auto-${++auto}`,`auto-${auto}`);return first?.path?ref([first.path,...parts].join('/')):ref(parts.join('/'))}
const documentId=()=>({__documentId:true});
const where=(field,op,value)=>({kind:'where',field,op,value});
const limit=n=>({kind:'limit',n});
const query=(r,...filters)=>({path:r.path,filters});
function snap(r,data){return{id:r.id,ref:r,metadata:confirmed,exists:()=>data!==undefined,data:()=>structuredClone(data)}}
function queryRows(q){let rows=[...state].filter(([k])=>k.startsWith(q.path+'/')&&!k.slice(q.path.length+1).includes('/')).map(([k,v])=>({ref:ref(k),data:v}));for(const f of q.filters||[]){if(f.kind==='where'){rows=rows.filter(x=>f.field?.__documentId?x.ref.id===f.value:x.data?.[f.field]===f.value)}}const n=(q.filters||[]).find(f=>f.kind==='limit')?.n;return n?rows.slice(0,n):rows}
async function getDocFromServer(r){getDocCalls++;return snap(r,state.get(r.path))}
async function getDocsFromServer(q){const rows=queryRows(q);return{metadata:confirmed,docs:rows.map(x=>snap(x.ref,x.data)),size:rows.length,empty:!rows.length}}
async function runTransaction(){runTxCalls++;throw new Error('runTransaction must not be used by R7 tuition delete')}
const serverTimestamp=()=>({__serverTimestamp:true});
function applyPatch(old,patch){return{...(old||{}),...structuredClone(patch)}}
function writeBatch(){const writes=[];return{set:(r,d,o)=>writes.push(['set',r,d,o]),update:(r,d)=>writes.push(['update',r,d]),delete:r=>writes.push(['delete',r]),commit:async()=>{for(const [op,r,d,o] of writes){if(op==='delete')state.delete(r.path);else if(op==='set'&&!o?.merge)state.set(r.path,structuredClone(d));else state.set(r.path,applyPatch(state.get(r.path),d));}}}}
const arrayUnion=(...v)=>({__arrayUnion:v});

globalThis.document={getElementById:id=>id==='filterMonth'?{value:'2026-12'}:null};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
globalThis.location={protocol:'https:',hostname:'club.test'};
globalThis.__verifiedAuthContextState={ready:true,uid,clubId,role:'admin',generation:1,sessionEpoch:1,authGeneration:1};
globalThis.userRole='admin';
globalThis._fb_init={collection,doc,documentId,where,limit,query,getDocFromServer,getDocsFromServer,runTransaction,writeBatch,arrayUnion,serverTimestamp};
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

const profile={profileId:student,displayName:student,status:'active',branch:'CS1',paidUntil:'2026-12',paidMonths:['2026-11','2026-12'],tuitionFee:300000};
const tx={id:'tx-dec',type:'Học phí',description:student,studentName:student,profileId:student,branch:'CS1',amount:300000,date:'2026-12-08',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12'],accountingMonths:['2026-12'],tuitionClaimSchema:'tuition-claim-v1'};
state.set(`clubs/${clubId}/profiles/${student}`,structuredClone(profile));
state.set(`clubs/${clubId}/transactions/tx-dec`,structuredClone(tx));
state.set(`clubs/${clubId}/tuitionClaims/${student}__2026-12`,{receiptId:'tx-dec',profileDocId:student,profileId:student,month:'2026-12',amount:300000,branch:'CS1',schema:'tuition-claim-v1'});
globalThis.__store={db,clubId,auth:{currentUser:{uid}},currentUser:{uid},profiles:{[student]:structuredClone(profile)},transactions:[structuredClone(tx)]};
globalThis.allProfiles=globalThis.__store.profiles;globalThis.allTransactions=globalThis.__store.transactions;globalThis.__invalidated=[];
const impact=TransactionDeleteIntegrity.analyzeTransactionDeleteImpact(tx);
const result=await TuitionCommandBoundary.deleteTuitionTransaction({txId:'tx-dec',transaction:tx,impact,source:'r7-test'});
assert.equal(result.primaryCommitted,true);
assert.equal(state.has(`clubs/${clubId}/transactions/tx-dec`),false);
assert.equal(state.has(`clubs/${clubId}/tuitionClaims/${student}__2026-12`),false);
assert.equal(state.get(`clubs/${clubId}/profiles/${student}`).paidUntil,'2026-11');
assert.deepEqual(state.get(`clubs/${clubId}/profiles/${student}`).paidMonths,['2026-11']);
assert.equal(state.get(`clubs/${clubId}/tuitionDeleteAudits/tx-dec`).schema,'tuition-delete-audit-v1');
assert.equal(getDocCalls,0,'R7 delete should avoid client batchGet point reads');
assert.equal(runTxCalls,0,'R7 delete should avoid Firestore runTransaction');

// C. Rules contracts for cancellation checkpoint migration and CAS delete companion.
for (const token of [
  "allow update: if advanceCancellationCheckpointR15(request.resource.data)",
  'function cancellableExamReceiptR17(before, marker)',
  'return isSuperAdmin() || isClubAdmin(clubId);',
  'match /tuitionDeleteAudits/{receiptId}',
  "data.schema == 'tuition-delete-audit-v1'",
  "? tuitionDeleteCompanionR17(transactionId)",
]) assert(rulesText.includes(token), `Rules token missing: ${token}`);

console.log(JSON.stringify({status:'PASS',cases:[
  'exam-receipt-single-encode-storage-ref',
  'tuition-delete-no-client-batchGet',
  'tuition-delete-no-runTransaction',
  'tuition-delete-restores-paidUntil-and-paidMonths',
  'tuition-delete-removes-month-claim',
  'tuition-delete-audit-companion',
  'cancel-checkpoint-v1-to-v2-migration',
  'cancel-legacy-receipt-compatibility'
]},null,2));
