export const EXAM_EXPORT_RELEASE = 'a9r18-r15-1-finance-context-cancel-ui-r4-20261208';
import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isExamPeriod } from './examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { examParticipantKey } from './examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';

export const EXAM_CANCELLATION_FIELD = 'examCancellationR15';
export const EXAM_CANCELLATION_TRIAL = 'test-only';
export const EXAM_EXPORT_CHECKPOINT_ID = 'exam_export_checkpoint_r15';
export const EXAM_EXPORT_CHECKPOINT_SCHEMA = 'exam-cancellation-checkpoint-v2';
export const EXAM_CANCELLED_MESSAGE = 'Lệ phí đã hủy ghi nhận. Võ sinh đã trở lại trạng thái chưa đóng phí.';
export const MAX_CANCELLATION_REASON = 240;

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

export function receiptExamCancellation(receipt) {
    const marker = readMarker(receipt?.[EXAM_CANCELLATION_FIELD]);
    return marker && receipt.financialSchemaR14 === EXAM_FINANCIAL_DOCUMENT_SCHEMA && receipt.examPaidCancelled !== true
        && marker.receiptId === receipt.id && marker.profileId === receipt.profileId && marker.period === receipt.examPeriod
        && marker.revision === receipt.examWriteRevision && marker.amount === receipt.examAmount ? marker : null;
}

export function claimExamCancellation(claim, period, profileId) {
    const marker = readMarker(claim?.[EXAM_CANCELLATION_FIELD]);
    return marker && claim.origin === 'payment' && marker.period === period && marker.profileId === profileId
        && marker.receiptId === claim.receiptId && marker.revision === claim.authorityRevision && marker.amount === claim.amount
        ? marker : null;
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
