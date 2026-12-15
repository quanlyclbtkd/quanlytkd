/**
 * R13-A8 — Dashboard branch component accounting gate.
 * Recognizes the canonical imported component architecture and runs a behavioral
 * fixture so stale regex assumptions cannot force legacy globals back into runtime.
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
const __dirname=dirname(fileURLToPath(import.meta.url)); const root=resolve(__dirname,'..');
const read=rel=>{const p=resolve(root,rel);return existsSync(p)?readFileSync(p,'utf8'):null};
const fin=read('js/ui/render/computation/financeRenderer.js'), dash=read('js/modules/dashboard.js'), main=read('js/main.js');
let passed=0; const ok=(label,cond)=>{assert.ok(cond,label);passed++;console.log('PASS',label)};
ok('01 dashboard.js readable',!!dash); ok('02 financeRenderer.js readable',!!fin); ok('03 js/main.js readable',!!main);
ok('04 canonical accountingComponents import',/import \{[^}]*accountingComponents[^}]*getFinancialComponentAmountForMonth/.test(fin));
ok('05 canonical component loop',/const parts = accountingComponents\(t\);[\s\S]*for \(const part of parts\)/.test(fin));
ok('06 branch normalized by canonical helper',/normalizeBranchCodeForStats\?\.\(t\.branch, bCount/.test(fin));
ok('07 tuition component allocation',/part\.kind === 'tuition'[\s\S]*incTuition \+= allocated/.test(fin));
ok('08 exam component updates branch exam stats',/part\.kind === 'exam'[\s\S]*bExamStats\[branch\] \+= allocated/.test(fin));
ok('09 no legacy getAccountingComponents dependency',!fin.includes('window.getAccountingComponents(') && !fin.includes('window.expandTransactionComponentsForAccounting('));
ok('10 dashboard branch debug remains available',dash.includes('window.debugDashboardBranchRevenue'));
ok('11 runtime smoke references branch debug',main.includes('debugDashboardBranchRevenue'));

// Behavioral fixture: tuition-only, exam-only, combined tuition+exam, inventory; two branches.
globalThis.window=globalThis;
globalThis.document={getElementById(id){return id==='filterMonth'?{value:'2026-12'}:null;}};
globalThis.performance ??= {now:()=>Date.now()};
window.PerformanceMonitor={record(){},markStart(){return 0},markEnd(){}};
window.normalizeBranchCodeForStats=(branch,bCount)=>/^CS[1-9]\d*$/.test(String(branch)) && Number(String(branch).slice(2))<=bCount?String(branch):'CS1';
window.__store={clubId:'club-r13a8',selectedMonth:'2026-12',_transactionsVersion:1,_settingsVersion:1,_inventoryCategoryVersion:1,transactionCoverage:{complete:true,pageServerComplete:true}};
const mod=await import(pathToFileURL(resolve(root,'js/ui/render/computation/financeRenderer.js')).href+`?r13a8=${Date.now()}`);
const txs=[
 {id:'t1',type:'Học phí',amount:100000,txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12'],date:'2026-12-01',branch:'CS1',description:'A'},
 {id:'e1',type:'Lệ phí thi',amount:250000,txMonth:'2026-12',date:'2026-12-02',branch:'CS2',description:'B'},
 {id:'c1',type:'Học phí + Lệ phí thi',amount:300000,tuitionAmount:100000,examAmount:200000,txMonth:'2026-12',paymentMonth:'2026-12',packageMonths:['2026-12'],date:'2026-12-03',branch:'CS1',description:'C'},
 {id:'i1',type:'Thu Võ phục',amount:50000,txMonth:'2026-12',date:'2026-12-04',branch:'CS2',description:'D',components:[{kind:'inventory',type:'Thu Võ phục',amount:50000,month:'2026-12'}]},
];
mod.invalidateFinanceRender('all');
mod.computeAndCacheFinance(txs,{curTabId:'dashboard',selBranch:'all',search:'',isSingleBranch:false,isAdmin:true,invCats:['Võ phục'],bCount:2});
const s=mod.getFinanceSummary();
assert.equal(s.incTuition,200000); assert.equal(s.incExam,450000); assert.equal(s.incUniform,50000);
assert.equal(s.bStats.CS1.income,400000); assert.equal(s.bStats.CS2.income,300000);
assert.equal(s.bExamStats.CS1,200000); assert.equal(s.bExamStats.CS2,250000);
assert.equal(s.bStats.CS1.income+s.bStats.CS2.income,700000);
ok('12 behavioral branch accounting has no double count',true);
console.log(`DASHBOARD BRANCH COMPONENTS PASS ${passed}/12`);
