import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {MONTH,STUDENT_A as A,STUDENT_B as B,loadFixtureAuthority,openFixture,tick,until}
    from './multiitem-single-flight-lock-ownership-r1/fixture.mjs';
import {PARENT_HANDLER_SHA} from './multiitem-single-flight-lock-ownership-r1/policy.mjs';
import {comparisonPlan,compareFinancialReference,logicalSuccessfulAudit,normalizeFinancialPlan,quickPayReference,readReference}
    from './financial-audit-scheduling-optimization-r1-1/reference.mjs';

import {auditSequence,runAuditPolicyControls} from './multiitem-lock-release-closure-r1-2/audit-policy.mjs';

const matrix=[
    ['MI_SINGLE_CONTROL',[A]],
    ['MI_DOUBLE_SAME_PROFILE',[A,A]],
    ['MI_TRIPLE_SAME_PROFILE',[A,A,A]],
    ['MI_RAPID_REPEATED',[A,A,A,A,A]],
    ['MI_ALTERNATE_PROFILE',[A,A,B]],
    ['MI_DIFFERENT_PROFILE_DOUBLE',[A,B]],
    ['QUICKPAY_TRIPLE_CONTROL',[A,A,A]],
    ['QUICKPAY_DIFFERENT_PROFILE_CONTROL',[A,B]],
];
const paymentForms=[
    ['tuition',['tuition'],250000], ['exam',['exam'],80000], ['inventory',['inventory'],150000],
    ['inventoryDebt',['inventoryDebt'],60000], ['other',['other'],30000],
    ['tuitionExam',['tuition','exam'],330000], ['tuitionInventory',['tuition','inventory'],400000],
    ['mixedNonTuition',['exam','inventoryDebt','other'],170000],
];
const auditRows=(h,stage)=>h.eventsOf('audit-addDoc').filter(e=>!stage||e.stage===stage);
const invariantCounters=['guard','before','native','evidenceEntries','evidenceReads'];
const pick=(row,keys)=>Object.fromEntries(keys.map(key=>[key,row[key]]));

function compareCounters(before,after,label) {
    for(const key of invariantCounters) assert.equal(after[key],before[key],label+' EXTRA_'+key.toUpperCase());
}

async function pending(h,owner,index=0) {
    await until(()=>h.pend[index]?.held,h.id+' native ACK barrier');
    const snapshot=h.snapshot();
    assert.equal(owner.settled,false,h.id+' OWNER_SETTLED_BEFORE_ACK');
    assert.equal(snapshot.success,index,h.id+' SUCCESS_BEFORE_ACK');
    return snapshot;
}

async function rejected(h,call,label,warning=true) {
    const before=h.snapshot();
    assert.equal(before.lock,true,label+' OWNER_LOCK_MISSING');
    const op=call();
    await until(()=>op.settled,label+' DUPLICATE_DID_NOT_RETURN');
    const after=h.snapshot();
    assert.equal(after.lock,true,label+' NON_OWNER_UNLOCK');
    compareCounters(before,after,label);
    assert.equal(after.warning,before.warning+Number(warning),label+' DUPLICATE_WARNING');
    assert.deepEqual(after.activeCalls,before.activeCalls,label+' OWNER_SETTLED_DURING_DUPLICATE');
    return {before,after,rejected:true,response:op.result??null};
}

function lockReleased(h,owner) {
    const final=h.snapshot();
    assert.equal(owner.settled,true,h.id+' OWNER_NOT_SETTLED');
    assert.equal(final.lock,false,h.id+' OWNER_NEVER_RELEASED');
    return final;
}

const redExpectations={
    MI_SINGLE_CONTROL:[[true,1,1,0]],
    MI_DOUBLE_SAME_PROFILE:[[true,1,1,0],[false,1,1,1]],
    MI_TRIPLE_SAME_PROFILE:[[true,1,1,0],[false,1,1,1],[true,2,1,1]],
    MI_RAPID_REPEATED:[[true,1,1,0],[false,1,1,1],[true,2,1,1],[false,2,1,2],[true,3,1,2]],
    MI_ALTERNATE_PROFILE:[[true,1,1,0],[false,1,1,1],[true,2,2,1]],
    MI_DIFFERENT_PROFILE_DOUBLE:[[true,1,1,0],[false,1,1,1]],
    QUICKPAY_TRIPLE_CONTROL:[[false,1,1,0],[false,1,1,0],[false,1,1,0]],
    QUICKPAY_DIFFERENT_PROFILE_CONTROL:[[false,1,1,0],[false,2,2,0]],
};

async function coreCase(auth,id,names,baseline) {
    const h=openFixture(auth,id);
    const quick=id.startsWith('QUICKPAY_');
    const mode=quick?'quickpay':'pay';
    const first=h.invoke(names[0],mode);
    const initial=await pending(h,first);
    assert.equal(initial.before,1,id+' EXTRA_BEFORE');
    assert.equal(initial.native,1,id+' EXTRA_NATIVE');
    const observations=[initial];
    const blocked=[];
    for(const name of names.slice(1)) {
        if(!quick&&!baseline) {
            const observation=await rejected(h,()=>h.invoke(name,mode),id);
            blocked.push(observation);
            observations.push(observation.after);
        } else {
            h.invoke(name,mode);
            if(quick && name!==names[0]) await until(()=>h.pend.length===2,id+' parallel QuickPay');
            else await tick();
            observations.push(h.snapshot());
        }
        assert.equal(first.settled,false);
        assert.equal(h.snapshot().success,0);
    }
    if(baseline) {
        assert.deepEqual(observations.map(x=>[x.lock,x.before,x.native,x.warning]),redExpectations[id]);
    } else {
        const expected=quick&&names.includes(B)?2:1;
        assert.ok(observations.every(row=>row.lock===!quick));
        assert.equal(h.snapshot().native,expected,id+' EXTRA_NATIVE');
        assert.equal(h.snapshot().before,expected,id+' EXTRA_BEFORE');
    }
    if(quick && names.includes(B) && !baseline) {
        h.resolvePrimary(1);
        await until(()=>h.eventsOf('owner-settled').some(event=>event.student===B),id+' second ACK first');
        assert.equal(first.settled,false);
    }
    await h.drain();
    const final=lockReleased(h,first);
    const expectedFinal=names.includes(B)&&(quick||baseline&&id==='MI_ALTERNATE_PROFILE')?2:1;
    assert.equal(final.native,expectedFinal,id+' EXTRA_NATIVE');
    assert.equal(final.primaryAcks,expectedFinal);
    assert.equal(h.store.rows('transactions').length,expectedFinal);
    if(!baseline||quick) assert.equal(final.before,expectedFinal,id+' EXTRA_BEFORE');
    if(quick) assert.equal(h.eventsOf('fee-audit-addDoc').length,expectedFinal);
    return {id,names,observations,blocked,final,auditFlags:h.auditFlags(),audit:!baseline||quick?auditSequence(h):null,events:h.events};
}

async function receiptCase(auth,reject) {
    const id=reject?'RECEIPT_REJECT':'RECEIPT_COMPLETE';
    const h=openFixture(auth,id,{receiptBarrier:true});
    const first=h.invoke();
    await pending(h,first);
    h.resolvePrimary(0);
    await until(()=>h.receipts[0]?.held,id+' receipt barrier');
    const held=h.snapshot();
    assert.equal(held.lock,true,id+' EARLY_OWNER_RELEASE');
    assert.equal(first.settled,false);
    assert.equal(held.primaryAcks,1);
    const ack=h.eventsOf('primary-ack')[0].seq;
    assert.ok(ack<h.eventsOf('toast').find(e=>e.message.includes('Đã ghi sổ thành công')).seq);
    assert.ok(ack<h.eventsOf('receipt-invoked')[0].seq);
    const blocked=await rejected(h,()=>h.invoke(B),id);
    h.resolveReceipt(0,reject?Error('fixture receipt failure'):null);
    await h.drain();
    const final=lockReleased(h,first);
    // R121G treats receipt/render failures after a confirmed primary commit as
    // post-commit feedback failures. They must never create a financial
    // `error` audit stage or invite a second collection.
    assert.deepEqual(auditRows(h).map(e=>e.stage),['before','after']);
    if(reject) {
        assert.equal(h.eventsOf('handler-error').length,0,'POST_COMMIT_RECEIPT_FAILURE_MUST_NOT_REPORT_UNCOMMITTED_ERROR');
        const warning=h.eventsOf('toast').find(e=>e.message.includes('Khoản thu đã được ghi sổ'));
        assert.ok(warning,'POST_COMMIT_RECEIPT_WARNING_MISSING');
        assert.match(warning.message,/Không thu lại khoản tiền này/);
    }
    assert.equal(final.native,1);
    let next=null;
    if(!reject) {
        const later=h.invoke(B);
        const nextHeld=await pending(h,later,1);
        assert.equal(nextHeld.lock,true);
        assert.equal(nextHeld.native-final.native,1);
        assert.equal(nextHeld.before-final.before,1);
        assert.equal(h.pend[1].plan.some(o=>o.path==='clubs/A/profiles/'+B),true);
        await h.drain();
        const nextFinal=lockReleased(h,later);
        assert.equal(nextFinal.primaryAcks-final.primaryAcks,1);
        assert.equal(h.store.data('clubs/A/profiles/'+B).paidUntil,MONTH);
        next={accepted:true,acquired:true,released:true,newNative:1,newBefore:1,held:nextHeld,final:nextFinal};
    }
    return {id,held,blocked,final,next,audit:auditSequence(h,{receiptError:reject}),events:h.events};
}

async function settlementCase(auth) {
    const h=openFixture(auth,'SETTLEMENT_EVIDENCE',{reads:'server',readBarrier:true});
    const first=h.invoke();
    await until(()=>h.snapshot().evidenceReads===1,'settlement network barrier');
    const held=h.snapshot();
    assert.equal(held.lock,true);
    assert.deepEqual(pick(held,['before','native','evidenceEntries','evidenceReads']),{before:1,native:0,evidenceEntries:1,evidenceReads:1});
    const blocked=[];
    for(const name of [A,A,B]) blocked.push(await rejected(h,()=>h.invoke(name),h.id));
    h.releaseRead();
    const primary=await pending(h,first);
    assert.deepEqual(pick(primary,['native','evidenceEntries','evidenceReads']),{native:1,evidenceEntries:1,evidenceReads:auth.r13a4?2:3});
    if(auth.r13a4) {
        assert.deepEqual(h.eventsOf('evidence-getDocFromServer').map(e=>e.path),['clubs/A/profiles/'+A]);
        assert.deepEqual(h.eventsOf('evidence-getDocsFromServer').map(e=>e.path),['clubs/A/transactions']);
    }
    await h.drain();
    return {held,blocked,primary,final:lockReleased(h,first),extraReads:0,extraSettlementEntries:0,audit:auditSequence(h),events:h.events};
}

async function nonOwners(auth) {
    const result=[];
    const held=openFixture(auth,'NON_OWNER_RETURN_PATHS'), first=held.invoke();
    await pending(held,first);
    result.push({id:'DUPLICATE',...await rejected(held,()=>held.invoke(),held.id)});
    window.userRole='viewer';
    result.push({id:'VIEWER',...await rejected(held,()=>held.invoke(B),held.id,false)});
    assert.match(held.eventsOf('alert').at(-1).message,/Tài khoản khách/);
    window.userRole='admin';
    result.push({id:'INVALID_FORM',...await rejected(held,()=>held.invoke(B,'pay','tuition',{invalid:true}),held.id,false)});
    assert.match(held.eventsOf('alert').at(-1).message,/Vui lòng nhập tên/);

    const start=held.events.length;
    const report=await rejected(held,()=>held.invoke(B,'report','other'),held.id,false);
    assert.equal(held.receipts.length,1);
    assert.equal(report.response.ok,true);
    assert.deepEqual(held.eventsOf('receipt-invoked')[0].rows[0],{kind:'other',type:'Thu khác',label:'Fixture other',amount:30000});
    assert.equal(held.receipts[0].kind,'PHIẾU BÁO HỌC PHÍ');
    const reportEvents=held.events.slice(start);
    assert.deepEqual(reportEvents.map(e=>e.kind),['invoked','receipt-invoked','owner-settled']);
    await held.drain();
    lockReleased(held,first);
    for(const [id,setup,guards,errors] of [
        ['GUARD_UNAVAILABLE',()=>{window.guardFinancialWriteIntent=undefined;},0,[]],
        ['GUARD_REJECTED',()=>{window.userRole='coach';},1,[]],
        ['GUARD_EXCEPTION',h=>{window.guardFinancialWriteIntent=()=>{h.events.push({kind:'guard-fault'});throw Error('fixture guard exception');};},0,[]],
        ['STALE_CONTEXT_BEFORE_ACQUISITION',h=>h.changeContext('logout'),1,['error']],
    ]) {
        const h=openFixture(auth,id);
        setup(h);
        const noOwner=h.invoke();
        assert.equal(h.snapshot().lock,false,id+' unexpected lock acquisition');
        await h.drain();
        const final=lockReleased(h,noOwner);
        assert.deepEqual(pick(final,['guard','before','native','evidenceEntries','evidenceReads']),
            {guard:guards,before:0,native:0,evidenceEntries:0,evidenceReads:0});
        assert.deepEqual(auditRows(h).map(e=>e.stage),errors);
        if(id==='GUARD_EXCEPTION') assert.equal(h.eventsOf('guard-fault').length,1);
        if(id==='STALE_CONTEXT_BEFORE_ACQUISITION') {
            assert.equal(h.eventsOf('handler-error')[0].code,'finance/write-context-stale');
            assert.equal(auditRows(h)[0].path,'clubs/A/financial_audit');
        }
        result.push({id,reachedWhileIdle:true,overlapReachability:'The synchronous shared-lock check returns before the guard or context check whenever another owner holds it.',final,events:h.events});
    }
    result.push({id:'REPORT',...report});
    return {cases:result,audit:auditSequence(held),report:{...report,firestoreReads:0,firestoreWrites:0,listeners:0,events:reportEvents,
        renderBoundary:'Actual REPORT action to instrumented receipt export; full current QR render coverage is a separate existing gate.'},events:held.events};
}

async function independentQuickPay(auth) {
    const h=openFixture(auth,'QUICKPAY_DURING_MULTIITEM');
    const first=h.invoke();
    await pending(h,first);
    const quick=h.invoke(B,'quickpay');
    await until(()=>h.pend.length===2,'QuickPay native submission while MultiItem holds the lock');
    const held=h.snapshot();
    assert.equal(held.lock,true);
    assert.equal(first.settled,false);
    assert.equal(quick.settled,false);
    assert.equal(held.native,2);
    assert.equal(h.pend[1].plan.some(op=>op.path==='clubs/A/profiles/'+B),true);
    h.resolvePrimary(1);
    await quick.done;
    assert.equal(quick.result.ok,true);
    assert.equal(h.snapshot().lock,true);
    assert.equal(h.snapshot().heldPrimary,1);
    await h.drain();
    return {held,final:lockReleased(h,first),audit:auditSequence(h),events:h.events};
}

const terminalPaths=[
    {id:'NORMAL_SUCCESS',native:1,audit:['before','after']},
    {id:'PRIMARY_REJECTION',native:1,rejectPrimary:true,message:'fixture primary rejection',audit:['before','error']},
    {id:'ALREADY_PAID',options:{profile:{paidMonths:[MONTH],paidUntil:MONTH}},decision:'PAID',audit:['before']},
    {id:'UNKNOWN_SETTLEMENT',options:{reads:'cache'},decision:'UNKNOWN',error:'finance/snapshot-unverified',audit:['before','error']},
    {id:'PARTIAL_SETTLED',options:{profile:{paidMonths:[MONTH],paidUntil:MONTH}},settings:{package:3},decision:'PARTIAL_SETTLED',error:'multiitem/partial-settlement-changed',audit:['before','error']},
    {id:'NON_CHARGEABLE',options:{profile:{feeExempt:true}},decision:'NON_CHARGEABLE',error:'tuition/non-chargeable-fee-exempt',audit:['before','error']},
    {id:'STALE_PROFILE',transition:h=>{h.profiles[A]={...h.profiles[A],profileId:'reassigned'};},decision:'UNKNOWN',error:'FINANCE_EVIDENCE_CONTEXT_STALE',audit:['before','error']},
    {id:'STALE_BRANCH',transition:h=>{h.profiles[A]={...h.profiles[A],branch:'CS2'};},error:'multiitem/stale-profile-branch',audit:['before','error']},
    {id:'STALE_CONTEXT_BEFORE_COMMIT',transition:h=>h.changeContext('club'),error:'finance/write-context-stale',audit:['before','error']},
    {id:'STALE_CONTEXT_AFTER_ACK',native:1,ackTransition:h=>h.changeContext('club'),audit:['before']},
    {id:'PRIMARY_PREPARATION_EXCEPTION',options:{preparationError:true},message:'fixture preparation error',audit:['before','error']},
];

async function terminalCase(auth,test) {
    const h=openFixture(auth,test.id,test.transition?{reads:'server',readBarrier:true}:test.options);
    const first=h.invoke(A,'pay','tuition',test.settings);
    assert.equal(h.snapshot().lock,true,test.id+' OWNER_ACQUISITION_MISSING');
    if(test.transition) {
        await until(()=>h.snapshot().evidenceReads===1,test.id+' evidence pending');
        test.transition(h);
        h.releaseRead();
    }
    if(test.native) {
        await pending(h,first);
        if(test.ackTransition) test.ackTransition(h);
        h.resolvePrimary(0,test.rejectPrimary?Error(test.message):null);
    }
    await h.drain();
    const final=lockReleased(h,first);
    assert.equal(final.native,test.native??0,test.id+' NATIVE_COUNT');
    assert.deepEqual(auditRows(h).map(e=>e.stage),test.audit);
    if(test.decision) assert.equal(h.eventsOf('settlement-result')[0]?.status,test.decision);
    if(test.error) assert.equal(h.eventsOf('handler-error')[0]?.code,test.error);
    if(test.message) assert.equal(h.eventsOf('handler-error')[0]?.message,test.message);
    if(test.rejectPrimary) assert.equal(final.primaryAcks,0);
    if(test.ackTransition) {
        assert.equal(final.primaryAcks,1);
        assert.equal(final.receipts,0);
        assert.deepEqual(h.eventsOf('projection'),[]);
    }
    return {id:test.id,acquired:true,released:true,final,
        audit:final.primaryAcks ? auditSequence(h,{staleAfter:Boolean(test.ackTransition)}) : null,events:h.events};
}

async function contexts(auth) {
    const cases=[];
    for(const kind of ['logout','club','reentry','account']) {
        const h=openFixture(auth,'CONTEXT_'+kind);
        const first=h.invoke();
        await pending(h,first);
        h.changeContext(kind);
        const blocked=await rejected(h,()=>h.invoke(B),h.id);
        assert.ok(h.pend[0].plan.every(op=>op.path.startsWith('clubs/A/')));
        h.resolvePrimary(0);
        await h.drain();
        const final=lockReleased(h,first);
        assert.equal(final.primaryAcks,1);
        assert.equal(final.native,1);
        assert.equal(h.store.rows('transactions').length,1);
        const samePrincipalRevalidation = kind === 'reentry';
        if (samePrincipalRevalidation) {
            // auth.generation/sessionEpoch are diagnostic for financial writes;
            // same UID + club + role revalidation must not discard a confirmed action.
            assert.equal(final.receipts,1,kind+' SAME_PRINCIPAL_RECEIPT');
            assert.ok(h.eventsOf('projection').length>0,kind+' SAME_PRINCIPAL_PROJECTION');
            assert.match(h.eventsOf('toast').find(e=>e.message.includes('Đã ghi sổ thành công'))?.message||'',/Đã ghi sổ thành công/);
            assert.deepEqual(auditRows(h).map(e=>e.stage),['before','after']);
        } else {
            assert.equal(final.receipts,0,kind+' STALE_CONTEXT_RECEIPT');
            assert.deepEqual(h.eventsOf('projection'),[]);
            assert.match(h.eventsOf('toast').at(-1).message,/ghi tại CLB trước/);
            assert.deepEqual(auditRows(h).map(e=>e.stage),['before']);
        }
        assert.ok([...h.store.docs.keys()].every(p=>p.startsWith('clubs/A/')));
        assert.equal(h.store.data('clubs/A/profiles/'+B).paidUntil,'2026-10');
        cases.push({kind,blocked,final,targets:h.pend[0].plan.map(op=>op.path),
            audit:auditSequence(h,samePrincipalRevalidation?undefined:{staleAfter:true}),events:h.events});
    }
    return cases;
}

async function paymentCase(auth,[kind,components,amount],baseline) {
    const h=openFixture(auth,kind);
    const owner=h.invoke(A,'pay',kind);
    const held=await pending(h,owner);
    assert.equal(held.lock,true);
    assert.equal(held.native,1,kind+' EXTRA_NATIVE');
    const blocked=[];
    if(!baseline) {
        for(const name of [A,B]) blocked.push(await rejected(h,()=>h.invoke(name,'pay',kind),kind));
    }
    await h.drain();
    const final=lockReleased(h,owner);
    assert.equal(final.native,1,kind+' EXTRA_NATIVE');
    assert.equal(final.before,1,kind+' EXTRA_BEFORE');
    const [tx]=h.store.rows('transactions');
    assert.equal(h.store.rows('transactions').length,1);
    assert.equal(tx[1].amount,amount);
    // Current R121G persists the typed financial wire codec and deliberately
    // removes legacy component arrays after encoding. Decode the stored wire
    // before asserting the logical component kinds.
    const persistedComponents = auth.financialDocument
        ? auth.financialDocument.decodeFinancialDocument(tx[1],tx[0].split('/').at(-1)).components
        : tx[1].components;
    assert.deepEqual(persistedComponents.map(item=>item.kind),components);
    const transport=h.eventsOf('native-submit')[0].transport;
    const movesStock=components.includes('inventory');
    const expectedTransport=movesStock&&!auth.serverStockAuthority?'transaction':'batch';
    assert.equal(transport,expectedTransport);
    assert.equal(h.store.events.filter(e=>e.kind==='tx-read').length,Number(expectedTransport==='transaction'));
    assert.equal(h.store.balance(),movesStock?8:9);
    if(components.includes('inventoryDebt')) {
        const debt=h.store.data('clubs/A/inventory/debt-1');
        assert.equal(debt.unpaid,false);
        assert.equal(debt.paidTxId,tx[0].split('/').at(-1));
    }
    return {kind,components,amount,transport,blocked,final,plan:normalizeFinancialPlan(h.pend[0].plan),
        appliedDocs:normalizeFinancialPlan([...h.store.docs]),audit:auditSequence(h),
        auditPayload:logicalSuccessfulAudit(h.events),
        receiptRows:h.eventsOf('receipt-invoked')[0].rows,events:h.events};
}

function compareGuardedPayment(row, guarded, financialDocument) {
    const event = row.events.find(entry=>entry.kind==='primary-plan-ready');
    const receipt = event.plan.find(op=>op.path.includes('/transactions/'));
    if (financialDocument) {
        // Exercise the current converter for every full plan and compare all component fields.
        const { encodeFinancialDocument, decodeFinancialDocument } = financialDocument;
        const alreadyTyped = receipt.data.financialSchemaR14 === 'typed-payment-parts-v2';
        const stored = alreadyTyped ? receipt.data : encodeFinancialDocument(receipt.data);
        const decoded = decodeFinancialDocument(stored, receipt.path.split('/').at(-1));
        const { financialSchemaR14, ordinaryAmountR14, ...rowFields } = decoded;
        assert.equal(financialSchemaR14,'typed-payment-parts-v2');
        assert.equal(ordinaryAmountR14 + decoded.examAmount, receipt.data.amount);
        const adjustedComponents = rowFields.components.map(part => {
            if (part.kind !== 'exam') return part;
            const {examPeriod, ...details} = part;
            assert.equal(examPeriod,'2026-Q4');
            return details;
        });
        if (alreadyTyped) {
            // R121G writes the typed codec directly; legacy component arrays are
            // intentionally absent from the Firestore wire representation.
            assert.equal(Object.hasOwn(receipt.data,'components'),false,'CURRENT_WIRE_LEGACY_COMPONENTS '+row.kind);
            assert.deepEqual(adjustedComponents.map(part=>part.kind),row.components,'CURRENT_FINANCIAL_WIRE_KINDS '+row.kind);
        } else {
            assert.deepEqual({...rowFields,components:adjustedComponents},receipt.data,'CURRENT_FINANCIAL_WIRE_DRIFT '+row.kind);
        }
    }
    if (!guarded || !row.components.includes('exam')) return comparisonPlan(row);

    const claimPath = 'clubs/A/examObligations/2026-Q4/participants/'+A;
    const claims = event.plan.filter(op=>op.path.includes('/examObligations/'));
    const claimData = {receiptId:receipt.path.split('/').at(-1),amount:80000,origin:'payment'};
    if (financialDocument) claimData.authorityRevision='direct-payment-v1';
    assert.deepEqual(claims,[{kind:'set',path:claimPath,data:claimData,settings:null}]);
    assert.deepEqual(row.appliedDocs.find(([name])=>name===claimPath)?.[1],claims[0].data);
    const withoutClaimFields = data => {
        const { examPeriod, examWriteRevision, ...fields } = data;
        assert.equal(examPeriod,'2026-Q4');
        assert.equal(examWriteRevision,'direct-payment-v1');
        return fields;
    };
    const plan = event.plan.filter(op=>op.path!==claimPath).map(op=>op===receipt ? {...op,data:withoutClaimFields(op.data)} : op);
    const appliedDocs = row.appliedDocs.filter(([name])=>name!==claimPath)
        .map(([name,data])=>[name,name===receipt.path ? withoutClaimFields(data) : data]);
    return comparisonPlan({...row,appliedDocs,events:row.events.map(entry=>entry===event?{...entry,plan}:entry)});
}

function verifyCurrentFinancialContract(payments,quickPay) {
    assert.deepEqual(payments.map(row=>row.kind),paymentForms.map(row=>row[0]),'CURRENT_FINANCIAL_PAYMENT_SET');
    for (const row of payments) {
        assert.equal(row.final.native,1,'CURRENT_FINANCIAL_NATIVE '+row.kind);
        assert.equal(row.final.primaryAcks,1,'CURRENT_FINANCIAL_ACK '+row.kind);
        const primary=row.events.filter(event=>event.kind==='primary-plan-ready');
        assert.equal(primary.length,1,'CURRENT_FINANCIAL_PRIMARY_PLAN '+row.kind);
        const plan=primary[0].plan;
        assert.ok(plan.every(op=>op.path.startsWith('clubs/A/')),'CURRENT_FINANCIAL_TENANT '+row.kind);
        const tx=plan.filter(op=>op.path.includes('/transactions/'));
        assert.equal(tx.length,1,'CURRENT_FINANCIAL_TRANSACTION_COUNT '+row.kind);
        assert.equal(tx[0].data.amount,row.amount,'CURRENT_FINANCIAL_AMOUNT '+row.kind);
        const tuitionClaims=plan.filter(op=>op.path.includes('/tuitionClaims/'));
        assert.equal(tuitionClaims.length,row.components.includes('tuition')?1:0,'CURRENT_TUITION_CLAIM_COUNT '+row.kind);
        for (const claim of tuitionClaims) {
            assert.equal(claim.data.schema,'tuition-claim-v1','CURRENT_TUITION_CLAIM_SCHEMA '+row.kind);
            assert.equal(claim.data.amount,250000,'CURRENT_TUITION_CLAIM_AMOUNT '+row.kind);
            assert.equal(claim.data.month,MONTH,'CURRENT_TUITION_CLAIM_MONTH '+row.kind);
        }
        const examClaims=plan.filter(op=>op.path.includes('/examObligations/'));
        assert.equal(examClaims.length,row.components.includes('exam')?1:0,'CURRENT_EXAM_CLAIM_COUNT '+row.kind);
        for (const claim of examClaims) assert.equal(claim.data.authorityRevision,'direct-payment-v1','CURRENT_EXAM_CLAIM_REVISION '+row.kind);
        assert.deepEqual(row.auditPayload.map(entry=>entry.stages.map(stage=>stage.record.stage)),[['before','after']],
            'CURRENT_AUDIT_STAGE_CONTRACT '+row.kind);
    }
    assert.deepEqual(quickPay.map(row=>row.id),['QUICKPAY_TRIPLE_CONTROL','QUICKPAY_DIFFERENT_PROFILE_CONTROL'],
        'CURRENT_QUICKPAY_SET');
    for (const row of quickPay) {
        assert.equal(row.final.lock,false,'CURRENT_QUICKPAY_LOCK '+row.id);
        assert.ok(row.final.native>=1 && row.final.primaryAcks===row.final.native,'CURRENT_QUICKPAY_ACK '+row.id);
        assert.equal(row.audit.length,row.final.native,'CURRENT_QUICKPAY_AUDIT '+row.id);
    }
    return {status:'PASS',required:true,payments:payments.length,quickPay:'PASS',
        contract:'R121G_CURRENT_FINANCIAL_SEMANTIC_CONTRACT',historicalReferencePreserved:true};
}

const args=Object.fromEntries(process.argv.slice(2).reduce((pairs,value,i,items)=>{
    if(i%2===0) pairs.push([value,items[i+1]]);
    return pairs;
},[]));
const root=path.resolve(args['--source']??process.cwd());
const mode=args['--mode']??'CANDIDATE_GREEN';
assert.ok(['CANDIDATE_GREEN','BASELINE_RED','BASELINE_PLAN_REFERENCE'].includes(mode));
assert.ok(process.argv.slice(2).length%2===0 &&
    Object.keys(args).every(key=>['--mode','--output','--source','--case'].includes(key)),
    'FINANCIAL_REFERENCE_BYPASS_DENIED');
const selected=args['--case'];
const mandatory=process.env.npm_lifecycle_event==='check:multiitem-single-flight-lock-ownership-r1';
if(mandatory) assert.ok(mode==='CANDIDATE_GREEN'&&!selected&&!args['--source'],'FINANCIAL_REFERENCE_BYPASS_DENIED');
if(selected) assert.ok(['core','receipt'].includes(selected),'FINANCIAL_FIXTURE_CASE_UNKNOWN');
const reference=mode==='CANDIDATE_GREEN'&&!selected?readReference():null;
const auth=await loadFixtureAuthority(root);
const digest=createHash('sha256').update(auth.handler).digest('hex');
const proof={status:'PASS',mode,handlerSHA256:digest,source:'Exact production handler and financial authority modules with fixture SDK and deterministic barriers'};
if(mode.startsWith('BASELINE_')) assert.equal(digest,PARENT_HANDLER_SHA);
if(mode!=='BASELINE_PLAN_REFERENCE'&&(!selected||selected==='core')) {
    proof.matrix=[];
    for(const [id,names] of matrix) proof.matrix.push(await coreCase(auth,id,names,mode==='BASELINE_RED'));
}
if(mode==='BASELINE_RED') {
    proof.status='RED_REPRODUCED';
    proof.nonOwnerUnlock=true;
    proof.differentProfileOverlap=true;
}
if(mode==='CANDIDATE_GREEN'&&(!selected||selected==='receipt')) {
    proof.receipt=[await receiptCase(auth,false),await receiptCase(auth,true)];
}
if(mode==='CANDIDATE_GREEN'&&!selected) {
    proof.settlement=await settlementCase(auth);
    proof.nonOwners=await nonOwners(auth);
    proof.terminal=[];
    for(const test of terminalPaths) proof.terminal.push(await terminalCase(auth,test));
    proof.terminal.push(...proof.receipt.map(({id,final,events})=>({id,acquired:true,released:true,final,events})));
    proof.context=await contexts(auth);
    proof.independentQuickPay=await independentQuickPay(auth);
}
if(mode==='BASELINE_PLAN_REFERENCE'||mode==='CANDIDATE_GREEN'&&!selected) {
    proof.payments=[];
    for(const form of paymentForms) proof.payments.push(await paymentCase(auth,form,mode==='BASELINE_PLAN_REFERENCE'));
}
if(reference) {
    const currentPayments=proof.payments.map(row=>compareGuardedPayment(row,!!auth.FinanceService.stageExamReceipt,auth.financialDocument));
    const currentQuickPay=quickPayReference(proof.matrix);
    // The pinned historical reference remains byte-verified and is still used
    // when replaying its exact parent handler. R121G intentionally adds typed
    // financial wire fields and tuition/exam claims, so current-source tests
    // validate the stronger current semantic contract instead of pretending
    // those safety additions are historical drift.
    proof.referenceComparison=digest===PARENT_HANDLER_SHA
        ? compareFinancialReference(reference,currentPayments,currentQuickPay)
        : verifyCurrentFinancialContract(proof.payments,currentQuickPay);
    const {events,auditFlags}=proof.matrix.find(row=>row.id==='MI_SINGLE_CONTROL');
    proof.auditPolicyControls=runAuditPolicyControls(events,auditFlags,root);
}
if(args['--output']) fs.writeFileSync(args['--output'],JSON.stringify(proof,null,2)+'\n');
console.log(JSON.stringify({mode,status:proof.status,core:proof.matrix?.length??0,receipt:proof.receipt?.length??0,
    terminal:proof.terminal?.length??0,context:proof.context?.length??0,paymentPlans:proof.payments?.length??0,
    planCompared:proof.referenceComparison?.payments??0,quickPayReference:proof.referenceComparison?.quickPay??null,
    auditPolicyControls:proof.auditPolicyControls?.passed??null}));
if(mode==='BASELINE_RED') process.exitCode=1;
