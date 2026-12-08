import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

globalThis.window=globalThis;
window.getBranchNameDisplay=x=>x;
window.normalizeVNForSearch=x=>String(x||'').toLowerCase();
const read=p=>fs.readFileSync(p,'utf8');
const build='a9r18-r15-1-finance-reversal-r7-20261208';
const finance=read('js/services/finance.service.js');
const cancel=read('js/services/examCancellationTransaction.js');
const app=read('app.js');
const html=read('index.html');
const main=read('js/main.js');
const renderer=read('js/ui/render/computation/financeRenderer.js');

const commitStart=finance.indexOf('async commitAtomicWritePlan');
const commitEnd=finance.indexOf('// ── PROFILES',commitStart);
assert(!finance.slice(commitStart,commitEnd).includes('runTransaction(db'), 'QuickPay/finance commit must not use client transaction/batchGet');
assert(!cancel.includes('runTransaction('), 'Exam cancellation must not use client transaction/batchGet');
const multiStart=app.indexOf("if (!window.InventoryService?.createStockMutationBatch");
const multiEnd=app.indexOf("if(hasTuition&&packageMonths.length>0)",multiStart);
assert(!app.slice(multiStart,multiEnd).includes('transactionGuard:'), 'Thu gộp must not force client transaction guard');
assert(html.includes('id="examQuarterPaidSection" hidden style="display:none!important"'), 'Paid receipts section must stay hidden');
assert(main.includes(build) && html.includes(build), 'R6 build token missing');
assert(renderer.includes('cancelExamReceiptFromFinance'), 'Finance renderer direct Hủy missing');

const mod=await import(pathToFileURL(path.resolve('js/ui/render/computation/financeRenderer.js')).href+'?r6='+Date.now());
const exam={id:'tx-exam-1',type:'Lệ phí thi',description:'Nguyen A',studentName:'Nguyen A',profileId:'Nguyen A',amount:300000,examAmount:300000,txMonth:'2026-12',date:'2026-12-07',examPeriod:'2026-Q4',financialSchemaR14:'typed-payment-parts-v2',examWriteRevision:'direct-payment-v1'};
const row=mod.renderTxRow(exam,{isAdmin:true,btnDel:'<button>legacy-delete</button>'});
assert(row.includes('🗑 Hủy')&&row.includes('cancelExamReceiptFromFinance'),'Exam row must expose Hủy');
const tuition={id:'tx-tuition-1',type:'Học phí',description:'Nguyen B',amount:400000,txMonth:'2026-12',date:'2026-12-07'};
const trow=mod.renderTxRow(tuition,{isAdmin:true,btnDel:'<button id="legacy-delete">Xóa</button>'});
assert(trow.includes('legacy-delete'),'Ordinary tuition delete must remain');

console.log(JSON.stringify({status:'PASS',cases:[
 'quickpay-no-client-batchGet','multiitem-no-payment-batchGet','cancel-no-client-batchGet',
 'finance-exam-row-huy','ordinary-tuition-delete-preserved','paid-section-hidden','r7-build-token'
]},null,2));
