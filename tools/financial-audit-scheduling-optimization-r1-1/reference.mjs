import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

export const FIXTURE_USER_AGENT = 'A9R18-Financial-Fixture/1';
export const REFERENCE_URL = new URL('./financial-reference-v1.json', import.meta.url);
export const SCHEMA = 'A9R18-financial-reference-v1';
export const PROVENANCE = Object.freeze({
    sourceIdentity: 'V11R6_A9R18_QR_REPORT_RELEASE_CLOSURE_R1_1',
    runtimeSHA256: '047c67276f6f87036f7cbae54c73b2ef5fd84a8694163c76d00b5fdda55406ed',
    handlerSHA256: 'a336babb43e78bdae156a2e2e63fbb2304c076ecaaa3ea9de198922fae861feb',
    authenticatedContainingZipSHA256: '90b90fc9593ff0fde3f8282c453a69912be3d7d98fc5f19c2d80500a40d2f0ed',
    historicalFixture: 'multiitem-single-flight-lock-ownership-r1',
    comparatorFixture: 'financial-audit-scheduling-optimization-r1-1/v1',
    paymentPlansRawSHA256: '7e4fb7ad9324c47074500f53806f19970cbd190667f7dcd5201e750109ff2e71',
    quickPayRawSHA256: 'c1c48ba402739c1897cd0d40adb7041320dfda15089fb2039ebd7e8c4af8ff2e',
});
export const NORMALIZATION = Object.freeze({
    generatedNumericFields: ['timestamp', 'paidAt'],
    logicalAuditFields: ['timestamp','clientTime','intentId'],
    historicalUserAgent: 'Node.js/24',
    fixtureUserAgent: FIXTURE_USER_AGENT,
    auditGrouping: 'Exact student/operation and stage with strict multiplicity and original intent correlation',
});
export const PAYMENT_KINDS = Object.freeze([
    'tuition','exam','inventory','inventoryDebt','other','tuitionExam','tuitionInventory','mixedNonTuition',
]);
const QUICKPAY_CASES = ['QUICKPAY_TRIPLE_CONTROL','QUICKPAY_DIFFERENT_PROFILE_CONTROL'];
const REFERENCE_SHA = '793759591cf4864d07f5181af72c701f902eb14b5a6e2e070ce3143f4b50ec12';
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stamp = value => Number.isSafeInteger(value) && value >= 1_700_000_000_000 && value < 4_102_444_800_000;
const expectedDay = '2026-11-26';
const generatedValue = '<fixture-generated>';
function generatedTimestamp(value) {
    assert.ok(stamp(value), 'FINANCIAL_REFERENCE_TIMESTAMP_INVALID');
    return generatedValue;
}
export function normalizeFinancialPlan(value) {
    if (Array.isArray(value)) return value.map(normalizeFinancialPlan);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,
        NORMALIZATION.generatedNumericFields.includes(key) ? generatedTimestamp(item) : normalizeFinancialPlan(item)]));
}
function normalizeRecord(record, historic) {
    assert.equal(record.userAgent, historic ? NORMALIZATION.historicalUserAgent : FIXTURE_USER_AGENT,
        'FINANCIAL_REFERENCE_USER_AGENT_INVALID');
    assert.ok(stamp(record.timestamp), 'FINANCIAL_REFERENCE_AUDIT_TIMESTAMP_INVALID');
    const iso = Date.parse(record.clientTime);
    assert.ok(stamp(iso) && new Date(iso).toISOString()===record.clientTime &&
        record.clientTime.startsWith(expectedDay+'T') && record.timestamp>=iso && record.timestamp-iso<=1000,
        'FINANCIAL_REFERENCE_AUDIT_TIME_CORRELATION_INVALID');
    const id = record.intentId?.split('-') ?? [];
    assert.ok(id.length===5 && id[0]==='4K' && id[1]==='6N' && id[2]===record.action &&
        stamp(Number(id[3])) && Number(id[3])<=record.timestamp && /^[a-z0-9]{1,6}$/.test(id[4]),
        'FINANCIAL_REFERENCE_INTENT_FORMAT_INVALID');
    return {...record,timestamp:generatedValue,clientTime:generatedValue,intentId:generatedValue,userAgent:FIXTURE_USER_AGENT};
}
export function logicalSuccessfulAudit(events, historic=false) {
    const source=events.filter(e=>e.kind==='audit-addDoc');
    const fee=events.filter(e=>e.kind==='fee-audit-addDoc');
    const before=source.filter(e=>e.stage==='before');
    const after=source.filter(e=>e.stage==='after');
    assert.ok(before.length>0 && before.length===after.length && source.length===before.length+after.length,
        'FINANCIAL_REFERENCE_AUDIT_MULTIPLICITY_INVALID');
    assert.equal(new Set(before.map(row=>row.intentId)).size,before.length,'FINANCIAL_REFERENCE_INTENT_DUPLICATE');
    assert.equal(new Set(after.map(row=>row.intentId)).size,after.length,'FINANCIAL_REFERENCE_INTENT_DUPLICATE');
    const byIdentity = [];
    for(const row of before) {
        const student=row.record.payload.studentName;
        const finish=after.find(other=>other.intentId===row.intentId);
        assert.ok(finish && finish.record.payload.studentName===student && finish.record.action===row.record.action &&
            finish.record.clubId===row.record.clubId && finish.record.timestamp>=row.record.timestamp,
            'FINANCIAL_REFERENCE_AUDIT_CORRELATION_INVALID');
        assert.deepEqual(finish.record.user,row.record.user,'FINANCIAL_REFERENCE_AUDIT_ACTOR_CORRELATION_INVALID');
        const stageRows=[row,finish].map(e=>{
            assert.ok(e.wasInMemory && e.record.stage===e.stage && e.record.intentId===e.intentId &&
                e.path==='clubs/'+e.record.clubId+'/financial_audit','FINANCIAL_REFERENCE_AUDIT_ORIGIN_INVALID');
            return {path:e.path,record:normalizeRecord(e.record,historic)};
        });
        const feeRows=fee.filter(e=>e.record.studentId===student);
        assert.equal(feeRows.length,Number(row.record.action==='tuition.quickPay'),'FINANCIAL_REFERENCE_FEE_AUDIT_COUNT_INVALID');
        byIdentity.push({student,stages:stageRows,feeAudit:feeRows.map(e=>({path:e.path,record:normalizeFinancialPlan(e.record)}))});
    }
    assert.equal(byIdentity.reduce((n,row)=>n+row.feeAudit.length,0),fee.length);
    assert.equal(new Set(byIdentity.map(e=>e.student)).size,byIdentity.length,'FINANCIAL_REFERENCE_OPERATION_DUPLICATE');
    return byIdentity.sort((left,right)=>left.student.localeCompare(right.student,'en'));
}

export function comparisonPlan(row,historic=false) {
    const {kind,components,amount,transport,receiptRows,events}=row;
    const plan=events.filter(e=>e.kind==='primary-plan-ready');
    assert.equal(plan.length,1,'FINANCIAL_REFERENCE_PRIMARY_COUNT_INVALID');
    assert.equal(row.final.native,1);
    assert.equal(row.final.primaryAcks,1);
    return {kind,components,amount,transport,receiptRows,plan:normalizeFinancialPlan(plan[0].plan),
        appliedDocs:row.appliedDocs,logicalAudit:logicalSuccessfulAudit(events,historic)};
}

export function quickPayReference(rows,historic=false) {
    return rows.filter(row=>QUICKPAY_CASES.includes(row.id)).map(row=>({
        id:row.id,
        operations:row.events.filter(e=>e.kind==='primary-plan-ready').map(({plan})=>normalizeFinancialPlan(plan)),
        audit:logicalSuccessfulAudit(row.events,historic),
        final:{before:row.final.before,native:row.final.native,primaryAcks:row.final.primaryAcks,lock:row.final.lock},
    }));
}

export function verifyReferenceSchema(reference) {
    assert.equal(reference.schema,SCHEMA,'FINANCIAL_REFERENCE_SCHEMA_INVALID');
    assert.deepEqual(reference.provenance,PROVENANCE,'FINANCIAL_REFERENCE_PROVENANCE_INVALID');
    assert.deepEqual(reference.normalization,NORMALIZATION,'FINANCIAL_REFERENCE_NORMALIZATION_INVALID');
    assert.deepEqual(reference.payments?.map(row=>row.kind),PAYMENT_KINDS,'FINANCIAL_REFERENCE_PAYMENT_SET_INVALID');
    assert.deepEqual(reference.quickPay?.map(row=>row.id),QUICKPAY_CASES,'FINANCIAL_REFERENCE_QUICKPAY_SET_INVALID');
    return reference;
}

export function readReference() {
    assert.ok(fs.existsSync(REFERENCE_URL),'FINANCIAL_REFERENCE_FILE_MISSING');
    const raw = fs.readFileSync(REFERENCE_URL);
    assert.equal(sha(raw),REFERENCE_SHA,'FINANCIAL_REFERENCE_FILE_SHA_MISMATCH');
    return verifyReferenceSchema(JSON.parse(raw));
}

export function compareFinancialReference(reference,payments,quickPay) {
    verifyReferenceSchema(reference);
    assert.deepEqual(payments.map(row=>row.kind),PAYMENT_KINDS,'FINANCIAL_REFERENCE_COMPARISON_INCOMPLETE');
    for (const [index,actual] of payments.entries()) {
        const projected = structuredClone(actual);
        for (const operation of projected.plan) {
            if (!/^clubs\/[^/]+\/settings\/inventory_stats$/.test(operation.path)
                || !Object.hasOwn(operation.data || {}, 'inventoryHistoryRevision')) continue;
            const persisted = projected.appliedDocs.find(([path]) => path === operation.path)?.[1];
            assert.equal(operation.settings?.merge,true);
            assert.ok(projected.plan.some(entry => /^clubs\/[^/]+\/inventory\/[^/]+$/.test(entry.path) && entry.kind === 'set'));
            assert.match(operation.data.inventoryHistoryRevision,/^[\w-]{8,36}$/u);
            assert.equal(persisted?.inventoryHistoryRevision,operation.data.inventoryHistoryRevision);
            delete operation.data.inventoryHistoryRevision;
            delete persisted.inventoryHistoryRevision;
        }
        assert.deepEqual(projected,reference.payments[index],'FINANCIAL_REFERENCE_PLAN_DRIFT '+actual.kind);
    }
    assert.deepEqual(quickPay,reference.quickPay,'FINANCIAL_REFERENCE_QUICKPAY_DRIFT');
    return {status:'PASS',required:true,payments:payments.length,quickPay:'PASS',referenceSHA256:REFERENCE_SHA,
        schema:reference.schema,provenance:reference.provenance,normalization:reference.normalization};
}
