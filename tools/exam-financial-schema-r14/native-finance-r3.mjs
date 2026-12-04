import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { decodeFinancialDocument, financialTransactionReferences } from '../../js/core/examFinancialDocument.js';
import { certifyExamQuarter } from '../../js/services/examQuarterCertification.js';
import { FinanceService } from '../../js/services/finance.service.js';
import { InventoryService } from '../../js/services/inventory.service.js';

const port = /^127\.0\.0\.1:(\d+)$/u.exec(process.env.FIRESTORE_EMULATOR_HOST || '')?.[1];
const output=process.argv[2];
assert(port && output);
const projectId='demo-exam-finance-r14-r3', clubId='r3-finance', period='2026-Q4', uid='demo-admin', supervisor='demo-superadmin';
const env = await initializeTestEnvironment({projectId,
    firestore:{host:'127.0.0.1',port:Number(port),rules:fs.readFileSync('firestore.rules','utf8')}});
const admin=env.authenticatedContext(uid).firestore();
const operator=env.authenticatedContext(supervisor,{role:'super_admin'}).firestore();
const storedProfile={status:'active',branch:'CS1',belt:'Đai vàng',displayName:'Demo',paidMonths:[],paidUntil:'2026-11'};
const root=(db)=>sdk.doc(db,'clubs',clubId);
const ref=(db,sub,id)=>sdk.doc(root(db),sub,id);
const refs=financialTransactionReferences(sdk);
const raw=(id)=>ref(admin,'transactions',id);
const read=async doc=>(await sdk.getDocFromServer(doc)).data();
const claim=(profile)=>sdk.doc(root(admin),'examObligations',period,'participants',profile);
const cert=()=>certifyExamQuarter({db:operator,sdk,clubId,period,operatorUid:supervisor});
const denied={code:'permission-denied'};
const proof={status:'PASS',projectId,cases:[]};
const result=(name,measurements={})=>{proof.cases.push({name,status:'PASS',...measurements});console.log(name);};

const app=fs.readFileSync('app.js','utf8');
const left=app.indexOf('window.buildPaymentBundleTransaction = function'), right=app.indexOf('// Phase 4K-5E: getAccountingComponents',left);
assert(left>=0 && right>left);
const realm={window:{}};
vm.runInNewContext(fs.readFileSync('js/core/transactionCanonicalBoundary.js','utf8'),realm);
realm._canonicalTxPayload=realm.window.canonicalizeTransactionForWrite;
vm.runInNewContext(app.slice(left,right),realm);
const bundle=(parts,profileId='p1')=>structuredClone(realm.window.buildPaymentBundleTransaction({
    studentName:'Demo',profileId,branch:'CS1',date:'2026-12-03',refMonth:'2026-12',components:parts,
}));
let pointReads=0,queryReads=0;
const profileKeys=['p1','p2','p3','p4'];
globalThis.document={getElementById:key=>key==='filterMonth'?{value:'2026-12'}:null};
globalThis.window={userRole:'admin',__verifiedAuthContextState:{clubId,uid,role:'admin',generation:1,sessionEpoch:1,authGeneration:1,ready:true},
    __store:{clubId,db:admin,auth:{currentUser:{uid}},selectedMonth:'2026-12',
        profiles:Object.fromEntries(profileKeys.map(id=>[id,storedProfile])),
        colRef:refs.collection(root(admin),'transactions'),transactions:[],allTransactions:[],
    }, _fb_init:{...sdk,...refs,
        async getDocFromServer(...args){pointReads++;return sdk.getDocFromServer(...args);},
        async getDocsFromServer(...args){queryReads++;return sdk.getDocsFromServer(...args);},
    },
    canonicalizeTransactionForWrite:(...args)=>structuredClone(realm.window.canonicalizeTransactionForWrite(...args)),
    canonicalizeTransactionPatch:(...args)=>structuredClone(realm.window.canonicalizeTransactionPatch(...args)),
};

try {
    await env.clearFirestore();
    const debts=Array.from({length:398},(_,index)=>({id:'debt-'+String(index).padStart(3,'0'),amount:50000+index}));
    await env.withSecurityRulesDisabled(async test=>{
        const db=test.firestore(), batch=sdk.writeBatch(db);
        batch.set(root(db),{accountStatus:'active',examEnabled:true,clubName:'Demo R3'});
        batch.set(sdk.doc(db,'users',uid),{clubId,status:'active',role:'admin'});
        for(const id of profileKeys) batch.set(ref(db,'profiles',id),storedProfile);
        await batch.commit();
        const stock=sdk.writeBatch(db);
        for(const {id,amount} of debts) stock.set(ref(db,'inventory',id),{
            type:'Xuất bán',category:'Võ phục',size:'170',qty:1,unpaid:true,inventoryDebtStatus:'pending',amount,
        });
        await stock.commit();
    });
    const coverage=await cert();
    assert.equal(coverage.certificate.phase,'ACTIVE');
    const receiptFields={type:'Thu khác',amount:250000,date:'2026-12-03',branch:'CS1'};
    await assert.rejects(sdk.setDoc(raw('stale-client-receipt'),receiptFields),denied);
    assert.equal((await sdk.getDocFromServer(raw('stale-client-receipt'))).exists(),false);
    const ordinary=await FinanceService.addTransaction(receiptFields);
    assert.equal((await read(raw(ordinary))).ordinaryAmountR14,250000);
    const expenseId=await FinanceService.createExpense({type:'Chi phí',amount:10000,date:'2026-12-03',description:'Chi thử',branch:'CS1'});
    const expense={id:expenseId,...(await read(raw(expenseId)))};
    await FinanceService.updateExpenseTransaction(expense,{amount:11000});
    const fixed=await read(raw(expenseId));
    assert.equal(fixed.amount,11000);
    assert.equal(fixed.ordinaryAmountR14,11000);
    const examExpenseId=await FinanceService.createExpense({
        type:'Chi phí kỳ thi',amount:15000,date:'2026-12-03',txMonth:'2026-12',description:'Chi kỳ thi demo',branch:'Chung',
    });
    assert.equal((await read(raw(examExpenseId))).amount,15000);
    result('Current ordinary create, Expense correction and Exam expense preserve scalars; stale client create denied');

    const profileId='p1', examAmount=250000;
    const fees=[
        {kind:'exam',type:'Lệ phí thi',amount:examAmount,examTitle:'Thi Quý 4/2026'},
        ...debts.map(d=>({kind:'inventoryDebt',type:'Thu nợ kho',amount:d.amount,relatedInvId:d.id,qty:1})),
        {kind:'other',type:'Thu khác',label:'Tài liệu demo',amount:17000},
    ];
    pointReads=0;queryReads=0;
    const decision=await FinanceService.requireExamUnpaidForWrite({studentName:profileId,amount:examAmount});
    assert.equal(decision.status,'VERIFIED_UNPAID');
    assert.deepEqual({pointReads,queryReads},{pointReads:3,queryReads:0});
    const beforeCommitReads={pointReads,queryReads};

    const large=refs.doc(window.__store.colRef), batch=sdk.writeBatch(admin);
    FinanceService.stageExamReceipt(batch,large,bundle(fees),decision.intent);
    const stockPatch=InventoryService.prepareMarkPaidPatch({txId:large.id,paymentBundleId:large.id,paidDate:'2026-12-03',paidAt:Date.now()});
    for(const d of debts) batch.update(ref(admin,'inventory',d.id),stockPatch);
    const started=performance.now();
    await batch.commit();
    const ackMs=performance.now()-started;
    const wire=await read(raw(large.id));
    const decoded=decodeFinancialDocument(wire,large.id);
    assert.equal(decoded.components.length,400);
    assert.equal(decoded.amount,fees.reduce((total,item)=>total+item.amount,0));
    assert.equal(decoded.components.reduce((total,item)=>total+item.amount,0),decoded.amount);
    assert.equal((await read(claim(profileId))).receiptId,large.id);
    const receipts=await sdk.getDocsFromServer(sdk.query(sdk.collection(root(admin),'inventory'),sdk.where('paidTxId','==',large.id)));
    assert.equal(receipts.size,398);
    assert(receipts.docs.every(d=>d.data().unpaid===false));
    result('400 components and 400 actual atomic writes preserve every linked Inventory debt and the Exam claim',{
        components:400, writes:400, debtsSettled:398, beforeCommitReads, observedPrimaryAckMs:ackMs,
        amount:wire.amount, documentJsonBytes:Buffer.byteLength(JSON.stringify(wire)),
    });

    await assert.rejects(FinanceService.deleteTransaction(large.id),denied);
    await assert.rejects(sdk.updateDoc(raw(large.id),{description:'All-purpose correction'}),denied);
    assert.equal((await read(claim(profileId))).receiptId,large.id);
    assert.equal((await read(raw(large.id))).amount,wire.amount);
    result('Generic Exam edit and delete leave receipt and claim unchanged');

    const old=await FinanceService.requireExamUnpaidForWrite({studentName:'p2',amount:examAmount});
    const refreshed=await cert();
    assert.notEqual(refreshed.certificate.revision,old.intent.revision);
    const before=(await sdk.getDocsFromServer(sdk.collection(root(admin),'transactions'))).size;
    await assert.rejects(FinanceService.commitAtomicWritePlan({transactions:[
        {data:bundle([{kind:'exam',type:'Lệ phí thi',amount:examAmount,examTitle:'Thi Quý 4/2026'}],'p2'),examIntent:old.intent},
    ],profileUpdates:[{studentName:'p2',data:{paidUntil:'2026-12'}}]}),denied);
    assert.equal((await sdk.getDocsFromServer(sdk.collection(root(admin),'transactions'))).size,before);
    assert.equal((await read(ref(admin,'profiles','p2'))).paidUntil,'2026-11');
    assert.equal((await sdk.getDocFromServer(claim('p2'))).exists(),false);
    result('Revision change rejects the whole original financial plan with no payment, partial profile change or orphan claim');

    // Seed damaged historical data with the fixture owner. Only the read and eligibility paths are under test.
    const badId='stored-damaged-receipt';
    await env.withSecurityRulesDisabled(async test=>{
        await sdk.setDoc(ref(test.firestore(),'transactions',badId),{
            type:'Học phí',amount:100000,ordinaryAmountR14:100000,examAmount:0,date:'2026-12-03',txMonth:'2026-12',
            financialSchemaR14:'typed-payment-parts-v2',paymentPartsR14:{tuition:[null]},accountingMonths:['2026-12'],
        });
    });
    const month=await FinanceService.getCompleteMonthEvidence({month:'2026-12'});
    assert.equal(month.serverComplete,false);
    const invalid=month.rows.find(row=>row.id===badId);
    assert.equal(invalid.financialIntegrityR14.code,'INVALID_FINANCIAL_PART');
    assert.equal(invalid.financialIntegrityR14.recordedAmount,100000);
    assert.equal(Object.hasOwn(invalid,'amount'),false);
    assert(month.rows.some(row=>row.id===large.id && row.amount===wire.amount));
    const isolated=await cert();
    assert.equal(isolated.certificate.phase,'REVIEW_REQUIRED');
    assert(isolated.unresolvedReceipts.some(row=>row.receiptId===badId));
    assert.equal((await FinanceService.resolveExamPaymentForWrite({studentName:'p3',amount:examAmount})).status,'REVIEW_REQUIRED');
    result('Historical malformed document is quarantined, preserves physical cash evidence and cannot prove a negative balance');
} catch(error) {
    proof.status='FAIL';
    proof.error=String(error);
    console.error(error);
    process.exitCode=1;
} finally {
    fs.writeFileSync(output,JSON.stringify(proof,null,2)+'\n');
    await env.cleanup();
}
