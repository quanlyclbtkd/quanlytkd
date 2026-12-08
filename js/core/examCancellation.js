export const EXAM_EXPORT_RELEASE = 'a9r18-r15-1-finance-delete-rules-r11-20261208';
import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isExamPeriod } from './examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { examParticipantKey } from './examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';

export const EXAM_CANCELLATION_FIELD = 'examCancellationR15';
export const EXAM_CANCELLATION_TRIAL = 'test-only';
export const EXAM_EXPORT_CHECKPOINT_ID = 'exam_export_checkpoint_r15';
export const EXAM_EXPORT_CHECKPOINT_SCHEMA = 'exam-cancellation-checkpoint-v2';
export const EXAM_CANCELLED_MESSAGE = 'Lệ phí đã hủy ghi nhận. Võ sinh đã trở lại trạng thái chưa đóng phí.';
export const MAX_CANCELLATION_REASON = 240;
export const EXAM_LEGACY_CANCELLATION_REVISION = 'legacy-receipt-v1';

const fields = ['receiptId', 'profileId', 'period', 'revision', 'amount', 'actorUid', 'reason', 'at'];
const isKey = value => typeof value === 'string' && examParticipantKey(value) === value && value !== '';
export function validExamCancellationReason(reason) {
    return typeof reason === 'string' && reason.trim().length > 0 && reason.length <= MAX_CANCELLATION_REASON
        && !/[\r\n]/u.test(reason);
}

function readMarker(marker) {
    if (!marker || Object.keys(marker).length !== fields.length || fields.some(name => !Object.hasOwn(marker, name))) return null;
    const at = marker.at;
    return isKey(marker.receiptId) && isKey(marker.profileId) && isExamPeriod(marker.period) && isKey(marker.revision)
        && Number.isSafeInteger(marker.amount) && marker.amount > 0 && isKey(marker.actorUid)
        && validExamCancellationReason(marker.reason) && Number.isInteger(at?.seconds)
        && Number.isInteger(at?.nanoseconds) && at.nanoseconds >= 0 && at.nanoseconds < 1_000_000_000
        ? marker : null;
}

function receiptProfileAliases(receipt) {
    return new Set([receipt?.profileId, receipt?.studentId, receipt?.memberId, receipt?.memberID,
        receipt?.studentName, receipt?.profileName, receipt?.description]
        .filter(Boolean).map(value => String(value).trim()).filter(Boolean));
}

function receiptExamAmount(receipt) {
    const direct = Number(receipt?.examAmount || 0);
    if (Number.isSafeInteger(direct) && direct > 0) return direct;
    if (receipt?.type === 'Lệ phí thi') {
        const total = Number(receipt?.amount || 0);
        return Number.isSafeInteger(total) && total > 0 ? total : 0;
    }
    return 0;
}

function receiptCancellationRevision(receipt) {
    const stored = String(receipt?.examWriteRevision || receipt?.paymentRevision || '').trim();
    if (stored) return stored;
    // Legacy receipts may predate examWriteRevision. They are cancellable only when
    // the receipt still carries an exact examPeriod/profile/amount identity; the
    // service + Rules use this deterministic sentinel rather than inventing a digest.
    return receipt?.financialSchemaR14 === EXAM_FINANCIAL_DOCUMENT_SCHEMA ? '' : EXAM_LEGACY_CANCELLATION_REVISION;
}

export function receiptExamCancellation(receipt) {
    const marker = readMarker(receipt?.[EXAM_CANCELLATION_FIELD]);
    if (!marker || receipt?.examPaidCancelled === true || marker.receiptId !== receipt?.id) return null;
    const schema = String(receipt?.financialSchemaR14 || '');
    const supported = schema === EXAM_FINANCIAL_DOCUMENT_SCHEMA || schema === 'typed-payment-parts-v1' || schema === '';
    const aliases = receiptProfileAliases(receipt);
    const revision = receiptCancellationRevision(receipt);
    const amount = receiptExamAmount(receipt);
    return supported && aliases.has(marker.profileId) && marker.period === String(receipt?.examPeriod || '')
        && revision && marker.revision === revision && marker.amount === amount ? marker : null;
}

export function claimExamCancellation(claim, period, profileId) {
    const marker = readMarker(claim?.[EXAM_CANCELLATION_FIELD]);
    if (!marker || marker.period !== period || marker.profileId !== profileId
        || marker.receiptId !== claim?.receiptId || marker.amount !== claim?.amount) return null;
    if (claim?.origin === 'payment') return marker.revision === claim?.authorityRevision ? marker : null;
    // Historical claims never authorize a write by themselves, but accepting their
    // matching cancellation marker keeps old audit/report projections coherent.
    return claim?.origin === 'history' ? marker : null;
}

export function matchingExamCancellation(left, right) {
    return !!readMarker(left) && !!readMarker(right)
        && fields.filter(field => field !== 'at').every(field => left[field] === right[field])
        && left.at.seconds === right.at.seconds && left.at.nanoseconds === right.at.nanoseconds;
}

export function isExamCancellationLoopback(db, location = globalThis.location) {
    return /^demo-[a-z0-9-]+$/u.test(db?.app?.options?.projectId || '') && location?.protocol === 'http:'
        && ['127.0.0.1', 'localhost', '[::1]'].includes(location?.hostname);
}
