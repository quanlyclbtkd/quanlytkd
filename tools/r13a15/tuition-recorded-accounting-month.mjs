import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root=path.resolve(process.argv[2]||'.');
const {verifyR13A15CandidateTest}=await import('../r13a-current-test/r13a15-candidate-authority.mjs');
const {runtimeHash}=await import('../v11r2/cutover.mjs');
const {R13A16_RUNTIME_SHA256,verifyR13A16CandidateTest}=await import('../r13a-current-test/r13a16-candidate-authority.mjs');
if(runtimeHash(root)===R13A16_RUNTIME_SHA256) verifyR13A16CandidateTest(root, import.meta.url);
else verifyR13A15CandidateTest(root, import.meta.url);
globalThis.window=globalThis;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
const els=new Map();
function el(id){if(!els.has(id))els.set(id,{id,value:id==='filterMonth'?'2026-12':'',innerHTML:'',textContent:'',dataset:{},querySelector:()=>null,querySelectorAll:()=>[]});return els.get(id)}
globalThis.document={getElementById:el,querySelector:()=>null,querySelectorAll:()=>[]};
globalThis.performance=globalThis.performance||{now:()=>Date.now()};
window.__store={selectedMonth:'2026-12',clubId:'club',currentClubId:'club',_transactionsVersion:1,_transactionDisplayVersion:1,_settingsVersion:1,_inventoryCategoryVersion:1,transactionCoverage:{complete:true,pageServerComplete:true}};
window.PerformanceMonitor={record:()=>{}};
window.normalizeBranchCodeForStats=(x)=>x||'CS1';
window.getBranchName=x=>x;
window.normalizeFinanceTransactionType=tx=>tx?.type||'';
window.getFinanceTransactionDisplayType=tx=>tx?.type||'';
window.classifyInventoryFinanceTx=()=>({isInventory:false,direction:'',category:'',amount:0});
window.normalizeVNForSearch=v=>String(v||'').toLowerCase().trim();
window.getTransactionSearchBlob=tx=>JSON.stringify(tx).toLowerCase();
window.buildCanonicalExamBranchLedger=()=>null;
window.trackLargeListRender=()=>{};
window.FinanceService={isExamCancellationObserved:()=>false};

await import(pathToFileURL(path.join(root,'js/core/transactionCanonicalBoundary.js')).href+'?r13a15=1');
const finDoc=await import(pathToFileURL(path.join(root,'js/core/examFinancialDocument.js')).href+'?r13a15=1');
const renderer=await import(pathToFileURL(path.join(root,'js/ui/render/computation/financeRenderer.js')).href+'?r13a15=1');

const backdated={id:'tx-backdated',type:'Học phí',description:'Student A',studentName:'Student A',amount:500000,branch:'CS1',date:'2026-11-01',txMonth:'2026-11',paymentMonth:'2026-11',packageMonths:['2026-11'],accountingMonths:['2026-11'],primaryAccountingMonth:'2026-11',recordedDate:'2026-12-16',recordedMonth:'2026-12',recordedAt:1765857600000,timestamp:1765857600000};
const current={...backdated,id:'tx-current',date:'2026-12-16',txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12'],accountingMonths:['2026-12'],primaryAccountingMonth:'2026-12',recordedMonth:'2026-12'};
const packageTx={...backdated,id:'tx-package',amount:800000,txMonth:'2026-11',paymentMonth:'2026-11',packageMonths:['2026-10','2026-11'],accountingMonths:['2026-10','2026-11'],primaryAccountingMonth:'2026-10'};

let pass=0,fail=0; async function test(name,fn){try{await fn();pass++;console.log('PASS',name)}catch(e){fail++;console.error('FAIL',name,e.stack||e.message)}}
const src=(p)=>fs.readFileSync(path.join(root,p),'utf8');

await test('01 accounting matcher current month',()=>assert.equal(window.txMatchesAccountingMonth(current,'2026-12'),true));
await test('02 backdated not accounting current',()=>assert.equal(window.txMatchesAccountingMonth(backdated,'2026-12'),false));
await test('03 backdated presentation current',()=>assert.equal(window.txMatchesTransactionListMonth(backdated,'2026-12'),true));
await test('04 backdated accounting old month',()=>assert.equal(window.txMatchesAccountingMonth(backdated,'2026-11'),true));
await test('05 presentation old month',()=>assert.equal(window.txMatchesTransactionListMonth(backdated,'2026-11'),true));
await test('06 recorded==accounting merge dedupes once',()=>{const m=window.mergeLegacyTransactionEvidenceForMonth({month:'2026-12',byDate:[current],byTxMonth:[current],byPackageMonth:[current]});assert.equal(m.displayRows.length,1);assert.equal(m.accountingRows.length,1)});
await test('07 old recorded current merge store split',()=>{const m=window.mergeLegacyTransactionEvidenceForMonth({month:'2026-12',byDate:[],byTxMonth:[backdated],byPackageMonth:[backdated]});assert.equal(m.accountingRows.length,0);assert.equal(m.displayRows.length,1)});
await test('08 multi-month accounting allocation October',()=>{const p=finDoc.accountingComponents(packageTx)[0];assert.equal(finDoc.getFinancialComponentAmountForMonth(p,'2026-10'),400000)});
await test('09 multi-month accounting allocation November',()=>{const p=finDoc.accountingComponents(packageTx)[0];assert.equal(finDoc.getFinancialComponentAmountForMonth(p,'2026-11'),400000)});
await test('10 multi-month recorded month allocation zero',()=>{const p=finDoc.accountingComponents(packageTx)[0];assert.equal(finDoc.getFinancialComponentAmountForMonth(p,'2026-12'),0)});
await test('11 report old month 500k',()=>{const p=finDoc.accountingComponents(backdated)[0];assert.equal(finDoc.getFinancialComponentAmountForMonth(p,'2026-11'),500000)});
await test('12 report recorded month zero',()=>{const p=finDoc.accountingComponents(backdated)[0];assert.equal(finDoc.getFinancialComponentAmountForMonth(p,'2026-12'),0)});
await test('13 recorded fields absent from accounting derivation',()=>{const ms=window.CanonicalTransactionBoundary.deriveAccountingMonths(backdated);assert(ms.includes('2026-11'));assert(!ms.includes('2026-12'))});
await test('14 row uses recorded date',()=>{const h=renderer.renderTxRow(backdated,{isSingleBranch:true,isAdmin:false});assert(h.includes('16/12/2026')||h.includes('16/12/26'));assert(h.includes('2026-12-16'))});
await test('15 row shows backdated period badge',()=>{const h=renderer.renderTxRow(backdated,{isSingleBranch:true,isAdmin:false});assert(h.includes('Thu bù kỳ'));assert(h.includes('11/2026')||h.includes('2026-11'))});
await test('16 print data date is recorded date',()=>{const h=renderer.renderTxRow(backdated,{isSingleBranch:true,isAdmin:false});assert(h.includes('data-tx-date="2026-12-16"'))});
await test('17 renderer December display but zero revenue',()=>{el('filterMonth').value='2026-12';window.__store._transactionsVersion++;window.__store._transactionDisplayVersion++;renderer.computeAndCacheFinance([],{curTabId:'tx',isSingleBranch:true,isAdmin:false,bCount:1},{displayTransactions:[backdated]});const s=renderer.getFinanceSummary();assert.equal(s.incTuition,0);assert(renderer.getFinanceCachedHtml('txRows').includes('tx-backdated'))});
await test('18 renderer November revenue includes receipt',()=>{el('filterMonth').value='2026-11';window.__store._transactionsVersion++;window.__store._transactionDisplayVersion++;renderer.computeAndCacheFinance([backdated],{curTabId:'tx',isSingleBranch:true,isAdmin:false,bCount:1},{displayTransactions:[backdated]});assert.equal(renderer.getFinanceSummary().incTuition,500000);assert(renderer.getFinanceCachedHtml('txRows').includes('tx-backdated'))});
await test('19 branch revenue old month only',()=>{const s=renderer.getFinanceSummary();assert.equal(s.bStats.CS1.income,500000)});
await test('20 QuickPay writer stamps recorded evidence',()=>{const s=src('js/core/tuitionCommandBoundary.js');assert.match(s,/recordedDate\s*=\s*today/);assert.match(s,/recordedMonth/);assert.match(s,/recordedAt/)});
await test('21 family combo stamps recorded evidence',()=>{const s=src('js/modules/finance.js');assert.match(s,/recordedDate/);assert.match(s,/recordedMonth/);assert.match(s,/recordedAt/)});
await test('22 transaction form stamps tuition interactive recorded evidence',()=>{const s=src('js/modules/finance.js');assert.match(s,/interactiveRecordedDate/);assert.match(s,/interactiveRecordedAt/)});
await test('23 legacy query includes recordedMonth without fourth listener',()=>{const s=src('app.js');const q=s.slice(s.indexOf('const qByTxMonth'),s.indexOf('const qByPackageMonth'));assert.match(q,/recordedMonth/);const attach=s.slice(s.indexOf('function _attachTxSnapshots'),s.indexOf('function _detachTxSnapshots'));assert(!/qRecordedMonth/.test(attach))});
await test('24 canonical query is single OR accounting+recorded',()=>{const s=src('app.js');const q=s.slice(s.indexOf('const qCanonical'),s.indexOf('let unsub'));assert.match(q,/accountingMonths/);assert.match(q,/recordedMonth/);assert.match(q,/\.or\(/)});
await test('25 accounting store and display store separated',()=>{const s=src('app.js');assert.match(s,/__store\.transactions\s*=\s*allTransactions/);assert.match(s,/__store\.transactionDisplayRows\s*=\s*_displayTransactions/)});
await test('26 coverage uses accounting rows and separate display evidence',()=>{const s=src('app.js');assert.match(s,/displayPageEvidence/);assert.match(s,/accountingRowCount/);assert.match(s,/displayRowCount/);assert.match(s,/financialIntegrityIssues/)});
await test('27 lookup prefers display store',()=>{const s=src('js/main.js');const a=s.slice(s.indexOf('function _findTransactionById'),s.indexOf('window.getLocalFinanceTransactionById'));assert.match(a,/transactionDisplayRows/);assert.match(a,/transactions/)});
await test('28 delete removes both local stores',()=>{const s=src('js/core/tuitionCommandBoundary.js');const a=s.slice(s.indexOf('function _removeLocalTransaction'),s.indexOf('\n}',s.indexOf('function _removeLocalTransaction'))+2);assert.match(a,/transactionDisplayRows/);assert.match(a,/transactions/)});
await test('29 finance invalidation derives accounting months',()=>{const s=src('js/services/finance.service.js');assert.match(s,/_accountingMonthsForRows/);assert.match(s,/_invalidateAccountingMonths/);assert.match(s,/markStatsDirty/)});
await test('30 reprint prioritizes recordedDate',()=>{const s=src('js/main.js');assert.match(s,/tx\.recordedDate\s*\|\|\s*tx\.date/)});
await test('31 search includes recorded fields',()=>{const s=src('js/modules/searchRuntime.js');assert.match(s,/recordedDate/);assert.match(s,/recordedMonth/)});
await test('32 no new transaction stream symbol',()=>{const s=src('app.js');assert.doesNotMatch(s,/recordedMonthUnsub|qRecordedMonth|recordedMonthListener/)});
await test('33 store has presentation version independent',()=>{const s=src('js/store.js');assert.match(s,/transactionDisplayRows/);assert.match(s,/_transactionDisplayVersion/)});
await test('34 pagination presentation matches recorded month',()=>{const s=src('js/modules/finance/finance.pagination.js');assert.match(s,/recordedMonth/)});
await test('35 receipt memo remains package/accounting month source',()=>{const s=src('js/modules/finance.js');assert.match(s,/packageMonths/);assert(!/recordedMonth[^\n]*memo/i.test(s))});
await test('36 current display mutation dirties accounting months from changed rows',()=>{const s=src('app.js');assert.match(s,/deriveAccountingMonths/);assert.match(s,/transactions-live-accounting-mutation/)});

console.log(`R13-A15 TUITION RECORDED/ACCOUNTING MONTH ${fail?'FAIL':'PASS'} ${pass}/${pass+fail}`);
if(fail)process.exitCode=1;
