import assert from 'node:assert/strict';
import fs from 'node:fs';
import { accountingComponents, decodeFinancialDocument, encodeFinancialDocument, hasExamAndOrdinaryCharges } from '../../js/core/examFinancialDocument.js';
import { buildExamQuarterLedger } from '../../js/core/examQuarterLedger.js';
import { claimExamCancellation, isExamCancellationLoopback, matchingExamCancellation, receiptExamCancellation,
    validExamCancellationReason } from '../../js/core/examCancellation.js';
import { runtimeHash } from '../v11r2/cutover.mjs';

const period='2026-Q4';
const revision='demo-current';
const profileId='same-name-a';
const receiptId='source-id';
const amount=250000;
const at={seconds:1796457600,nanoseconds:9000};
const profiles={[profileId]:{displayName:'Demo Tên trùng'},'same-name-b':{displayName:'Demo Tên trùng'}};
const paid={type:'Thu gộp',paymentKind:'bundle',amount:650000,examAmount:amount,examWriteRevision:revision,examPeriod:period,
    profileId,date:'2026-10-05',txMonth:'2026-10',branch:'CS1',components:[
        {kind:'tuition',amount:300000,month:'2026-10',packageMonths:['2026-10','2026-11','2026-12']},
        {kind:'exam',type:'Lệ phí thi',amount,month:'2026-10',profileId,examPeriod:period},
        {kind:'inventory',amount:100000,month:'2026-10',relatedInvId:'inventory-fixture'}
    ]};
const raw=encodeFinancialDocument(paid);
const decode=(data,id)=>({...decodeFinancialDocument(data,id),id});
const payment=decode(raw,receiptId);
const second=decode(encodeFinancialDocument({type:'Lệ phí thi',amount,examAmount:amount,examPeriod:period,
    examWriteRevision:revision,profileId:'same-name-b',date:'2026-10-05',branch:'CS2'}),'second-id');
const marker={receiptId,profileId,period,revision,amount,reason:'Demo có đối soát',actorUid:'demo-admin',at};
const cancelled=decode({...raw,examCancellationR15:marker},receiptId);
const expense={id:'expense-fixture',type:'Chi phí kỳ thi',date:'2026-12-01',txMonth:'2026-12',examPeriod:period,amount:45000,branch:'CS1'};
const legacy={id:'old-cancelled',type:'Lệ phí thi',amount,examPeriod:period,profileId, date:'2026-10-01',examPaidCancelled:true};
const ledger=rows=>buildExamQuarterLedger(period,rows,{profiles,verifiedSeal:true});
const cases=[];
function check(test,fn) { fn(); cases.push({test,status:'PASS'}); console.log('PASS',test); }

check('Typed marker retains cash, tuition, inventory and period allocation',()=>{
    assert(hasExamAndOrdinaryCharges(payment));
    assert(hasExamAndOrdinaryCharges(cancelled));
    assert.equal(cancelled.amount,650000);
    assert.deepEqual(accountingComponents(cancelled),accountingComponents(payment));
    assert.deepEqual(receiptExamCancellation(cancelled),marker);
});
check('Ledger subtracts only active fee and uses one physical id',()=>{
    const before=ledger([payment,second,expense]);
    const after=ledger([cancelled,cancelled,second,expense]);
    assert.equal(before.revenue,500000);
    assert.equal(after.revenue,250000);
    assert.equal(after.recordedRevenue,500000);
    assert.equal(after.cancelledAmount,250000);
    assert.equal(after.expenseTotal,45000);
    assert.equal(after.count,1);
    assert.equal(after.cancellations.length,1);
    assert.equal(after.byProfile['same-name-b'].id,'second-id');
    assert.equal(after.branchMap.CS1.cancelledAmount,250000);
    assert.equal(after.branchMap.CS2.revenue,250000);
});
check('Last outstanding receipt reaches zero without changing booked exam amount',()=>{
    const after=ledger([cancelled,expense]);
    assert.deepEqual([after.count,after.revenue,after.recordedRevenue,after.expenseTotal],[0,0,250000,45000]);
});
check('Legacy flag still suppresses old registration',()=>assert.deepEqual(ledger([legacy]).records,[]));
check('Marker mismatch quarantines quarter evidence rather than supplying a positive payment',()=>{
    const bad={...cancelled,examCancellationR15:{...marker,receiptId:'other-id'}};
    const result=ledger([bad]);
    assert.equal(result.count,0);
    assert.equal(result.issues[0].reason,'EXAM_CANCELLATION_RECONCILIATION_REQUIRED');
});
check('A later active receipt after cancellation is valid recollection',()=>{
    const result=ledger([cancelled,{...payment,id:'unmatched-active-id'}]);
    assert.equal(result.issues.some(issue=>issue.reason==='ACTIVE_RECEIPT_AFTER_EXAM_CANCELLATION'),false);
    assert.equal(result.count,1);
    assert.equal(result.revenue,amount);
});
check('Claim status is bound to receipt ID, revision and profile',()=>{
    const claim={origin:'payment',receiptId,authorityRevision:revision,amount,examCancellationR15:marker};
    assert(matchingExamCancellation(claimExamCancellation(claim,period,profileId),marker));
    assert.equal(claimExamCancellation(claim,period,'same-name-b'),null);
    assert.equal(claimExamCancellation({...claim,authorityRevision:'changed'},period,profileId),null);
    assert.equal(claimExamCancellation({...claim,origin:'history'},period,profileId),null);
    assert(!matchingExamCancellation(marker,{...marker,at:{...at,nanoseconds:2000}}));
});
check('Usable reason, demo project and local browser origin are required',()=>{
    assert(!validExamCancellationReason('    '));
    assert(!validExamCancellationReason('a'.repeat(241)));
    assert(!validExamCancellationReason('a\nb'));
    assert(validExamCancellationReason('Lý do hợp lệ'));
    const db={app:{options:{projectId:'demo-bounded'}}};
    assert(isExamCancellationLoopback(db,{protocol:'http:',hostname:'127.0.0.1'}));
    assert(!isExamCancellationLoopback(db,{protocol:'https:',hostname:'production.example.invalid'}));
    assert(!isExamCancellationLoopback({app:{options:{projectId:'normal-club'}}},{protocol:'http:',hostname:'127.0.0.1'}));
});
check('New financial receipt creation refuses a reserved cancellation marker',()=>{
    assert.throws(()=>encodeFinancialDocument({...paid,examCancellationR15:marker}));
});
const proof={status:'PASS',runtimeSHA256:runtimeHash(process.cwd()),cases};
fs.writeFileSync(process.argv[2],JSON.stringify(proof,null,2)+'\n');
