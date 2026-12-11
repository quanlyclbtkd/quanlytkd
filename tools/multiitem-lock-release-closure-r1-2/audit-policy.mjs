import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const auditPath = club => 'clubs/' + club + '/financial_audit';
const occurrences = (events, kind) => events.filter(event => event.kind === kind);

function exactlyOne(list, code, detail) {
    assert.equal(list.length, 1, code + ' ' + detail);
    return list[0];
}

export function verifyOriginalAuditOrder(events, flags, options = {}) {
    assert.equal(flags.guardEnabled, true, 'AUDIT_GUARD_DISABLED');
    assert.equal(flags.persistEnabled, true, 'AUDIT_PERSISTENCE_DISABLED');
    assert.ok(events.every((event,index) => event.seq === index + 1), 'AUDIT_SEQUENCE_INVALID');
    const submits = occurrences(events,'native-submit');
    const allPlans = occurrences(events,'primary-plan-ready');
    const allAcks = occurrences(events,'primary-ack');
    const allAudit = occurrences(events,'audit-addDoc');
    assert.ok(submits.length > 0 && new Set(submits.map(event => event.operation)).size === submits.length,
        'AUDIT_PRIMARY_OPERATION_COUNT');
    assert.equal(allPlans.length,submits.length,'AUDIT_PLAN_COUNT');
    assert.equal(allAcks.length,submits.length,'AUDIT_ACK_COUNT');
    const byOperation = (operation, kind) => occurrences(events,kind).filter(event => event.operation === operation);
    const records = submits.map(native => {
        const op = native.operation;
        const invocation = exactlyOne(byOperation(op,'invoked'),'AUDIT_INVOCATION_CORRELATION',op);
        const plan = exactlyOne(byOperation(op,'primary-plan-ready'),'AUDIT_PLAN_CORRELATION',op);
        const ack = exactlyOne(byOperation(op,'primary-ack'),'AUDIT_ACK_CORRELATION',op);
        const request = byOperation(op,'audit-stage-request');
        const logical = byOperation(op,'logical-audit');
        const remote = byOperation(op,'audit-addDoc');
        const stage = label => {
            const requestedStage = exactlyOne(request.filter(e=>e.stage===label),'AUDIT_REQUEST_STAGE',op+' '+label);
            const logicalStage = exactlyOne(logical.filter(e=>e.stage===label),'AUDIT_LOGICAL_STAGE',op+' '+label);
            const remoteStage = exactlyOne(remote.filter(e=>e.stage===label),
                label==='before'?'AUDIT_REMOTE_BEFORE_COUNT':'AUDIT_REMOTE_AFTER_COUNT',op+' '+label);
            assert.ok(requestedStage.trusted && requestedStage.intentId &&
                requestedStage.intentId===logicalStage.record.intentId &&
                requestedStage.intentId===remoteStage.intentId &&
                requestedStage.intentId===remoteStage.record.intentId, 'AUDIT_INTENT_CORRELATION '+op);
            const guard = exactlyOne(byOperation(op,'guard-result').filter(e=>e.intentId===requestedStage.intentId && e.accepted),
                'AUDIT_TRUSTED_GUARD_CORRELATION',op);
            const action = invocation.mode==='quickpay' ? 'tuition.quickPay' : 'multiitem.pay';
            const written = remoteStage.record;
            assert.equal(written.stage,label,'AUDIT_STAGE_CORRELATION '+op);
            assert.ok([guard.action,requestedStage.action,logicalStage.action,written.action].every(value=>value===action),
                'AUDIT_ACTION_CORRELATION '+op);
            assert.ok([guard.student,requestedStage.student,written.payload.studentName].every(value=>value===invocation.student),
                'AUDIT_PARTICIPANT_CORRELATION '+op);
            assert.equal(guard.club,invocation.club,'AUDIT_TENANT_CORRELATION '+op);
            assert.equal(written.clubId,invocation.club,'AUDIT_TENANT_CORRELATION '+op);
            assert.equal(remoteStage.path,auditPath(invocation.club),'AUDIT_TENANT_CORRELATION '+op);
            assert.deepEqual(guard.user,invocation.actor,'AUDIT_ACTOR_CORRELATION '+op);
            assert.deepEqual(written.user,invocation.actor,'AUDIT_ACTOR_CORRELATION '+op);
            assert.equal(remoteStage.activeUid,invocation.actor.uid,'AUDIT_ACTOR_CORRELATION '+op);
            assert.ok(remoteStage.sdkClubs.every(value=>value===invocation.club),'AUDIT_TENANT_CORRELATION '+op);
            assert.deepEqual(written,logicalStage.record,'AUDIT_PAYLOAD_CORRELATION '+op);
            assert.ok(remoteStage.wasInMemory && guard.seq<requestedStage.seq &&
                requestedStage.seq<logicalStage.seq && logicalStage.seq<remoteStage.seq,'AUDIT_LOGICAL_BEFORE_REMOTE '+op);
            return {remote:remoteStage,logical:logicalStage,guard};
        };
        const before = stage('before');
        const paths = plan.plan.map(e=>e.path);
        const tx = exactlyOne(plan.plan.filter(e=>e.path.startsWith('clubs/'+invocation.club+'/transactions/')),
            'AUDIT_PRIMARY_TRANSACTION_CORRELATION',op);
        assert.ok(paths.every(value=>value.startsWith('clubs/'+invocation.club+'/')), 'AUDIT_PRIMARY_TENANT_CORRELATION '+op);
        assert.equal(tx.data.studentName || tx.data.description,invocation.student,'AUDIT_PRIMARY_PARTICIPANT_CORRELATION '+op);
        assert.equal(tx.data.amount,before.remote.record.payload.amount ?? before.remote.record.payload.total,
            'AUDIT_PRIMARY_AMOUNT_CORRELATION '+op);
        assert.ok(before.remote.seq<native.seq,'AUDIT_ORIGINAL_SUBMIT_ORDER '+op);
        assert.ok(native.seq<plan.seq && plan.seq<ack.seq,'AUDIT_PRIMARY_ACK_ORDER '+op);
        let after = null;
        if (options.staleAfter === true) {
            assert.equal(submits.length,1,'AUDIT_STALE_SCOPE_UNEXPECTED');
            const transition = exactlyOne(occurrences(events,'context-transition'),'AUDIT_STALE_SCOPE_UNPROVEN',op);
            assert.ok(native.seq<transition.seq && transition.seq<ack.seq,'AUDIT_STALE_SCOPE_UNPROVEN '+op);
            assert.equal(remote.length,1,'AUDIT_STALE_POST_ACK_STAGE '+op);
        } else {
            after = stage('after');
            assert.ok(after.remote.intentId===before.remote.intentId && ack.seq<after.logical.seq,
                'AUDIT_AFTER_ACK_ORDER '+op);
            const errors = remote.filter(e=>e.stage==='error');
            // R121G's post-commit receipt failure is not a failed financial
            // transaction. A committed operation therefore remains exactly
            // BEFORE -> AFTER; the warning proves the feedback failure was
            // handled without reclassifying or retrying the payment.
            assert.equal(errors.length,0,'AUDIT_ERROR_STAGE_COUNT '+op);
            assert.equal(remote.length,2,'AUDIT_UNEXPECTED_REMOTE_STAGE '+op);
            if (options.receiptError===true) {
                const warning = exactlyOne(
                    occurrences(events,'toast').filter(e=>String(e.message||'').includes('Khoản thu đã được ghi sổ')),
                    'AUDIT_POST_COMMIT_WARNING_COUNT',op);
                assert.match(String(warning.message||''),/Không thu lại khoản tiền này/,
                    'AUDIT_POST_COMMIT_WARNING_SAFETY '+op);
                assert.ok(after.remote.seq<warning.seq,'AUDIT_POST_COMMIT_WARNING_ORDER '+op);
                assert.equal(occurrences(events,'handler-error').length,0,'AUDIT_POST_COMMIT_HANDLER_ERROR '+op);
            }
        }
        const fee = byOperation(op,'fee-audit-addDoc');
        const expectedFee = invocation.mode==='quickpay' ? 1 : 0;
        assert.equal(fee.length,expectedFee,'AUDIT_FEE_MULTIPLICITY '+op);
        if (expectedFee) {
            assert.equal(fee[0].record.studentId,invocation.student,'AUDIT_FEE_PARTICIPANT '+op);
            assert.equal(fee[0].path,'clubs/'+invocation.club+'/fee_audit','AUDIT_FEE_TENANT '+op);
            assert.ok(ack.seq<fee[0].seq,'AUDIT_FEE_ACK_ORDER '+op);
        }
        return {operation:op,student:invocation.student,club:invocation.club,actor:invocation.actor.uid,
            originalProfile:invocation.profileIdentity,action:before.remote.record.action,
            intentId:before.remote.intentId,transactionPath:tx.path,transport:native.transport,
            logicalBefore:before.logical.seq,remoteBefore:before.remote.seq,native:native.seq,plan:plan.seq,
            ack:ack.seq,logicalAfter:after?.logical.seq??null,after:after?.remote.seq??null,fee:fee.length};
    });
    const matched = new Set(records.map(record => record.operation));
    assert.ok(allAudit.every(event=>matched.has(event.operation)), 'AUDIT_UNBOUND_REMOTE_RECORD');
    assert.ok(occurrences(events,'fee-audit-addDoc').every(event=>matched.has(event.operation)), 'AUDIT_UNBOUND_FEE_RECORD');
    return {status:'PASS',records,feeAuditCount:records.reduce((total,x)=>total+x.fee,0)};
}

export function auditSequence(fixture,options) {
    return verifyOriginalAuditOrder(fixture.events,fixture.auditFlags(),options);
}

export function runAuditPolicyControls(events,flags,root) {
    verifyOriginalAuditOrder(events,flags);
    function find(list,kind,stage) {
        return list.find(event=>event.kind===kind && (!stage || event.stage===stage));
    }
    function primaryFirstSequence(list,diagnostic) {
        const native = find(list,'native-submit');
        list.splice(list.indexOf(native),1);
        const remote = find(list,'audit-addDoc','before');
        const where = list.indexOf(remote);
        list.splice(where,0,native);
        if(diagnostic) list.splice(where+1,0,{
            kind:'audit-disposition',operation:native.operation,action:remote.record.action,
            disposition:'PRIMARY_FIRST_DISPATCHED',
        });
    }
    const cases=[
        ['A01','native before remote BEFORE','AUDIT_ORIGINAL_SUBMIT_ORDER',list=>primaryFirstSequence(list,false)],
        ['A02','forged disposition alongside primary-first','AUDIT_ORIGINAL_SUBMIT_ORDER',list=>primaryFirstSequence(list,true)],
        ['A03','other intent','AUDIT_INTENT_CORRELATION',list=>{
            const event=find(list,'audit-addDoc','before');
            event.intentId=event.record.intentId='different-fixture-intent';
        }],
        ['A04','other participant','AUDIT_PARTICIPANT_CORRELATION',list=>{find(list,'audit-addDoc','before').record.payload.studentName='Fixture Z';}],
        ['A05','other actor','AUDIT_ACTOR_CORRELATION',list=>{find(list,'audit-addDoc','before').record.user.uid='different-fixture-actor';}],
        ['A06','duplicate BEFORE','AUDIT_REMOTE_BEFORE_COUNT',list=>{const first=find(list,'audit-addDoc','before');list.splice(list.indexOf(first),0,structuredClone(first));}],
        ['A07','missing BEFORE','AUDIT_REMOTE_BEFORE_COUNT',list=>{const first=find(list,'audit-addDoc','before');list.splice(list.indexOf(first),1);}],
        ['A08','incorrect stage in audit document','AUDIT_STAGE_CORRELATION',list=>{find(list,'audit-addDoc','before').record.stage='after';}],
    ];
    const outcomes=cases.map(([id,mutation,expected,amend])=>{
        const disposable=structuredClone(events);
        amend(disposable);
        disposable.forEach((event,index)=>{event.seq=index+1;});
        let observed;
        try {verifyOriginalAuditOrder(disposable,flags);}
        catch(error){observed=error.message.split(/\s/)[0];}
        assert.equal(observed,expected,id);
        return {id,mutation,expected,observed,status:'PASS'};
    });
    const child=spawnSync(process.execPath,[
        path.join(root,'tools/check-multiitem-single-flight-lock-ownership-r1.mjs'),'--case','core',
    ],{cwd:root,env:{...process.env,npm_lifecycle_event:'check:multiitem-single-flight-lock-ownership-r1'},
        encoding:'utf8',maxBuffer:2*1024*1024});
    if(child.error) throw child.error;
    assert.equal(child.status,1,'A09');
    assert.match(child.stderr,/FINANCIAL_REFERENCE_BYPASS_DENIED/);
    outcomes.push({id:'A09',mutation:'skip comparison in a mandatory invocation using --case',
        expected:'FINANCIAL_REFERENCE_BYPASS_DENIED',observed:'FINANCIAL_REFERENCE_BYPASS_DENIED',status:'PASS'});
    assert.throws(()=>verifyOriginalAuditOrder(events,{...flags,persistEnabled:false}),/AUDIT_PERSISTENCE_DISABLED/);
    outcomes.push({id:'A10',mutation:'disabled persistence in disposable fixture evidence',expected:'AUDIT_PERSISTENCE_DISABLED',
        observed:'AUDIT_PERSISTENCE_DISABLED',status:'PASS'});
    return {status:'PASS',total:outcomes.length,passed:outcomes.length,results:outcomes};
}
