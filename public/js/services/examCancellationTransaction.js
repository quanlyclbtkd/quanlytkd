import { EXAM_CANCELLATION_FIELD, EXAM_EXPORT_CHECKPOINT_ID, EXAM_EXPORT_CHECKPOINT_SCHEMA,
    matchingExamCancellation, receiptExamCancellation, validExamCancellationReason } from "../core/examCancellation.js?v=a9r18-r15-1-finance-context-cancel-ui-r4-20261208";
import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isExamPeriod } from "../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { examParticipantKey } from "../core/examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { decodeFinancialDocument } from "../core/examFinancialDocument.js?v=a9r18-r15-exam-cancellation-20261205";
import { readConfirmedServerSnapshot } from "../firebase/paginatedQuery.js?v=a9r18-r15-1-payment-incident-20261207";

const field = EXAM_CANCELLATION_FIELD;
const unconfirmedCodes = new Set(['aborted', 'unavailable', 'deadline-exceeded', 'unknown', 'internal']);
const failure = (code, message) => Object.assign(new Error(message), { code });

function confirmedCancellation(receipt, audit, scope) {
    const marker = receiptExamCancellation(receipt);
    if (!marker || !matchingExamCancellation(marker, audit)) return null;
    if (marker.receiptId !== scope.receiptId || marker.profileId !== scope.profileId || marker.period !== scope.period) return null;
    return {
        status: 'ALREADY_CANCELLED',
        receiptId: marker.receiptId,
        profileId: marker.profileId,
        period: marker.period,
        revision: marker.revision,
        amount: marker.amount,
    };
}

/**
 * Hủy một ghi nhận lệ phí thi theo đúng phiếu gốc.
 *
 * Vòng đời mới:
 *   active receipt + active claim
 *     -> receipt được đánh dấu Hủy + audit + checkpoint, claim bị XÓA
 *     -> võ sinh trở lại trạng thái chưa nộp và có thể thu lại.
 *
 * Không xóa phiếu gốc và không đảo ngược phần học phí/tiền đã ghi sổ trên phiếu gộp.
 */
export async function commitExamCancellation({ sdk, db, context, id, reason, assertCurrent }) {
    const { doc, runTransaction, getDocFromServer, serverTimestamp } = sdk;
    if (![doc, runTransaction, getDocFromServer, serverTimestamp].every(fn => typeof fn === 'function')) {
        throw failure('exam/cancel-sdk-unavailable', 'Chưa tải được chức năng Hủy. Vui lòng tải lại trang.');
    }
    const scope = {
        receiptId: String(id?.receiptId || '').trim(),
        profileId: String(id?.profileId || '').trim(),
        period: String(id?.period || '').trim(),
    };
    if (!validExamCancellationReason(reason) || !isExamPeriod(scope.period)
        || ![scope.receiptId, scope.profileId].every(key => key && examParticipantKey(key) === key)
        || !['admin','owner'].includes(context?.role)) {
        throw failure('exam/cancel-invalid', 'Thông tin hoặc quyền Hủy không hợp lệ.');
    }
    const root = doc(db, 'clubs', context.clubId);
    const receipt = doc(db, 'clubs', context.clubId, 'transactions', scope.receiptId).withConverter(null);
    const claim = doc(db, 'clubs', context.clubId, 'examObligations', scope.period, 'participants', scope.profileId);
    const audit = doc(db, 'clubs', context.clubId, 'examObligations', scope.period, 'cancellations', scope.receiptId);
    const checkpoint = doc(db, 'clubs', context.clubId, 'settings', EXAM_EXPORT_CHECKPOINT_ID);
    const value = snap => snap.data();
    const decode = snap => {
        const raw = value(snap);
        return raw && { ...decodeFinancialDocument(raw, snap.id), id: snap.id };
    };
    let staged = false;
    try {
        return await runTransaction(db, async tx => {
            assertCurrent();
            const [clubSnap, checkpointSnap, receiptSnap, claimSnap, auditSnap] = await Promise.all(
                [root, checkpoint, receipt, claim, audit].map(ref => tx.get(ref)));
            assertCurrent();
            const club = value(clubSnap) || {};
            if (!clubSnap.exists() || club.examEnabled === false || club.examHistoryFenceR14?.state === 'NORMALIZING') {
                throw failure('exam/cancel-held', 'CLB đang khóa chức năng Thi đai hoặc kiểm kê.');
            }
            if (checkpointSnap.exists()) {
                const mark = value(checkpointSnap);
                if (mark?.schema !== EXAM_EXPORT_CHECKPOINT_SCHEMA
                    || !Number.isInteger(mark.at?.seconds) || !Number.isInteger(mark.at?.nanoseconds)
                    || !((mark.period === '' && mark.receiptId === '')
                        || (isExamPeriod(mark.period) && typeof mark.receiptId === 'string' && mark.receiptId
                            && examParticipantKey(mark.receiptId) === mark.receiptId))) {
                    throw failure('exam/cancel-checkpoint-invalid', 'Mốc Hủy cũ không tương thích, chưa thể ghi an toàn.');
                }
            }
            const stored = decode(receiptSnap);
            const obligation = value(claimSnap);
            const existingAudit = value(auditSnap);
            if (Object.hasOwn(stored || {}, field) || auditSnap.exists()) {
                const confirmed = confirmedCancellation(stored, existingAudit, scope);
                if (confirmed) return confirmed;
                throw failure('exam/cancel-reconciliation-required', 'Dấu vết Hủy cần đối soát.');
            }
            if (!stored || stored.financialSchemaR14 !== EXAM_FINANCIAL_DOCUMENT_SCHEMA
                || stored.financialIntegrityR14 || stored.examPaidCancelled === true
                || stored.examPeriod !== scope.period || stored.profileId !== scope.profileId
                || !examParticipantKey(stored.examWriteRevision || '')
                || !Number.isSafeInteger(stored.examAmount) || stored.examAmount <= 0
                || obligation?.origin !== 'payment' || obligation.authorityRevision !== stored.examWriteRevision
                || obligation.receiptId !== scope.receiptId || obligation.amount !== stored.examAmount) {
                throw failure('exam/cancel-claim-mismatch', 'Phiếu gốc hoặc claim không khớp chứng cứ đã xác minh.');
            }
            const marker = {
                receiptId: scope.receiptId,
                profileId: scope.profileId,
                period: scope.period,
                revision: stored.examWriteRevision,
                amount: stored.examAmount,
                actorUid: context.uid,
                reason,
                at: serverTimestamp(),
            };
            tx.update(receipt, { [field]: marker });
            // Claim chỉ đại diện cho nghĩa vụ đang nộp. Khi Hủy, xóa claim để
            // võ sinh trở lại trạng thái chưa nộp và có thể thu lại bình thường.
            tx.delete(claim);
            tx.set(audit, marker);
            const checkpointData = { schema: EXAM_EXPORT_CHECKPOINT_SCHEMA, period: scope.period, receiptId: scope.receiptId, at: marker.at };
            if (checkpointSnap.exists()) tx.update(checkpoint, checkpointData);
            else tx.set(checkpoint, checkpointData);
            staged = true;
            return {
                status: 'CANCELLED', receiptId: scope.receiptId, profileId: scope.profileId,
                period: scope.period, revision: marker.revision, amount: marker.amount,
            };
        }, { maxAttempts: 2 });
    } catch (error) {
        const concurrentDenial = staged && error?.code === 'permission-denied';
        if (!unconfirmedCodes.has(error?.code) && !concurrentDenial) throw error;
        assertCurrent();
        try {
            const read = ref => readConfirmedServerSnapshot(getDocFromServer, ref, assertCurrent);
            const [receiptSnap, auditSnap] = await Promise.all([receipt, audit].map(read));
            const confirmed = confirmedCancellation(decode(receiptSnap), value(auditSnap), scope);
            if (confirmed) return { ...confirmed, recoveredAck: !concurrentDenial };
        } catch (readError) {
            if (readError?.code === 'finance/write-context-stale') throw readError;
        }
        if (concurrentDenial) throw error;
        throw failure('exam/cancel-unconfirmed', 'Chưa xác nhận được thao tác Hủy. Kết nối lại và kiểm tra trạng thái của phiếu gốc.');
    }
}
