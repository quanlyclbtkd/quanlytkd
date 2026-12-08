import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const cases=[]; const pass=name=>{cases.push({name,status:'PASS'});console.log('PASS',name)};
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
globalThis.window=globalThis;
window.userRole='admin'; window.currentClubId='club-A';
window.__verifiedAuthContextState={ready:true,uid:'u1',clubId:'club-A',role:'admin',generation:10};
window.__store={clubId:'club-A',db:{name:'db'},profiles:{'Nguyen A':{profileId:'Nguyen A',branch:'CS1'}},currentUser:{uid:'u1'},auth:{currentUser:{uid:'u1'}}};
window.allProfiles=window.__store.profiles;
const confirmed={fromCache:false,hasPendingWrites:false};
const snap=(exists,data)=>({exists:()=>exists,data:()=>data,metadata:confirmed});
let profileReads=0,queryReads=0;
window._fb_init={
  doc:(...p)=>({path:p.join('/')}), collection:(...p)=>({path:p.join('/')}),
  query:(col,...x)=>({col,x}),where:(...x)=>x,limit:n=>['limit',n],
  async getDocFromServer(){profileReads++; window.__verifiedAuthContextState.generation++; return snap(true,{profileId:'Nguyen A',branch:'CS1'});},
  async getDocsFromServer(){queryReads++; return {docs:[],metadata:confirmed};}
};
await import(pathToFileURL(new URL('../../js/core/tuitionDebtCanonical.js',import.meta.url).pathname).href+'?r3='+Date.now());
const {FinanceService}=await import(pathToFileURL(new URL('../../js/services/finance.service.js',import.meta.url).pathname).href+'?r3='+Date.now());
window.FinanceService=FinanceService;
const context=FinanceService.captureFinancialWriteContext();
window.__verifiedAuthContextState.generation++;
assert.equal(FinanceService.isFinancialWriteContextCurrent(context),true); pass('same principal generation revalidation stays valid');
window.__verifiedAuthContextState.role='owner'; window.userRole='owner';
assert.equal(FinanceService.isFinancialWriteContextCurrent(context),false); pass('role change invalidates financial context');
window.__verifiedAuthContextState.role='admin'; window.userRole='admin';
window.__verifiedAuthContextState.ready=false;
assert.equal(FinanceService.isFinancialWriteContextCurrent(context),false); pass('logout/not-ready invalidates financial context');
window.__verifiedAuthContextState.ready=true;
window.__verifiedAuthContextState.generation=20;
const fresh=FinanceService.captureFinancialWriteContext();
const {TuitionCommandBoundary}=await import(pathToFileURL(new URL('../../js/core/tuitionCommandBoundary.js',import.meta.url).pathname).href+'?r3='+Date.now());
window.TuitionCommandBoundary=TuitionCommandBoundary;
const d=await TuitionCommandBoundary.resolveTuitionSettlementForWrite({profile:window.__store.profiles['Nguyen A'],studentName:'Nguyen A',targetMonths:['2026-12'],expectedContext:fresh});
assert.equal(d.status,'VERIFIED_UNPAID'); assert.equal(profileReads,1); assert.equal(queryReads,2); pass('tuition direct proof survives same-principal generation bump');

// Regression: local cache may identify an athlete by memberId while the server profile
// snapshot is addressed by the Firestore document key (studentName). Both aliases are
// the same athlete and must not be misclassified as FINANCE_EVIDENCE_CONTEXT_STALE.
window.__store.profiles['Nguyen A']={memberId:'M001',branch:'CS1'};
window.allProfiles=window.__store.profiles;
profileReads=0; queryReads=0;
window._fb_init.getDocFromServer=async()=>{profileReads++; return snap(true,{memberId:'M001',branch:'CS1'});};
const memberContext=FinanceService.captureFinancialWriteContext();
const memberDecision=await TuitionCommandBoundary.resolveTuitionSettlementForWrite({profile:window.__store.profiles['Nguyen A'],studentName:'Nguyen A',targetMonths:['2026-12'],expectedContext:memberContext});
assert.equal(memberDecision.status,'VERIFIED_UNPAID'); assert.equal(profileReads,1); assert.equal(queryReads,2); pass('tuition memberId/server-doc-key aliases stay in same athlete context');

const app=fs.readFileSync('app.js','utf8'), html=fs.readFileSync('index.html','utf8'), roster=fs.readFileSync('js/ui/examRoster.js','utf8'), listeners=fs.readFileSync('js/listeners/exam.listeners.js','utf8'), service=fs.readFileSync('js/services/finance.service.js','utf8');
assert(html.includes('id="examQuarterPaidSection" hidden')); pass('paid receipts panel hidden in Thi đai');
assert(app.includes('cancelExamReceiptFromFinance') && app.includes('🗑 Hủy')); pass('Học phí transaction list exposes exam cancel action');
assert(listeners.includes("if (record?.id !== receiptId) return false;") && !listeners.includes("record?.id !== receiptId || !record.paymentRevision")); pass('Thi đai Hủy button no longer hidden by presentation revision');
assert(listeners.includes('confirmExamCancellationDirect') && service.includes('_examContext(requestedPeriod || undefined)')); pass('finance-tab cancellation targets receipt period directly');

const out=process.argv[2]; if(out) fs.writeFileSync(out,JSON.stringify({status:'PASS',cases,profileReads,queryReads},null,2));
console.log(JSON.stringify({status:'PASS',count:cases.length}));
