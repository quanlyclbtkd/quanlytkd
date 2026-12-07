import { EXAM_CANCELLATION_FIELD, EXAM_EXPORT_CHECKPOINT_ID, EXAM_EXPORT_CHECKPOINT_SCHEMA,
    claimExamCancellation, matchingExamCancellation, receiptExamCancellation, validExamCancellationReason } from "../core/examCancellation.js?v=a9r18-r15-1-transaction-recovery-candidate-20261208";
import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isExamPeriod } from "../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { examParticipantKey } from "../core/examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { decodeFinancialDocument } from "../core/examFinancialDocument.js?v=a9r18-r15-exam-cancellation-20261205";
import { readConfirmedServerSnapshot } from "../firebase/paginatedQuery.js?v=a9r18-r15-1-payment-incident-20261207";

const field = EXAM_CANCELLATION_FIELD;
const unconfirmedCodes = new Set(['aborted', 'unavailable', 'deadline-exceeded', 'unknown', 'internal']);
const failure = (code, message) => Object.assign(new Error(message), { code });

function confirmations(receipt, claim, audit, id) {
    const receiptMarker = receiptExamCancellation(receipt);
    const claimMarker = claimExamCancellation(claim, id.period, id.profileId);
    if (!matchingExamCancellation(receiptMarker, claimMarker) || !matchingExamCancellation(receiptMarker, audit)
        || receiptMarker.revision !== id.revision || receiptMarker.amount !== id.amount
        || receiptMarker.receiptId !== id.receiptId) return null;
    return { status: 'ALREADY_CANCELLED', receiptId: id.receiptId, profileId: id.profileId, period: id.period, amount: id.amount };
}

export async function commitExamCancellation({ sdk, db, context, id, reason, assertCurrent }) {
    const { doc, runTransaction, getDocFromServer, serverTimestamp } = sdk;
    if (![doc, runTransaction, getDocFromServer, serverTimestamp].every(fn => typeof fn === 'function')) {
        throw failure('exam/cancel-sdk-unavailable', 'Chưa tải được chức năng Hủy. Vui lòng tải lại trang.');
    }
    if (!validExamCancellationReason(reason) || !isExamPeriod(id?.period)
        || ![id.receiptId, id.profileId, id.revision].every(key => typeof key === 'string' && key && examParticipantKey(key) === key)
        || !Number.isSafeInteger(id.amount) || id.amount <= 0 || !['admin','owner'].includes(context?.role)) {
        throw failure('exam/cancel-invalid', 'Thông tin hoặc quyền Hủy không hợp lệ.');
    }
    const root = doc(db, 'clubs', context.clubId);
    // A raw reference exposes the original financial fields inside the transaction.
    const receipt = doc(db, 'clubs', context.clubId, 'transactions', id.receiptId).withConverter(null);
    const claim = doc(db, 'clubs', context.clubId, 'examObligations', id.period, 'participants', id.profileId);
    const audit = doc(db, 'clubs', context.clubId, 'examObligations', id.period, 'cancellations', id.receiptId);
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
            // Cancellation is a positive, receipt-scoped operation. No assertion
            // of unpaid status or completeness of the whole quarter is made.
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
            if (auditSnap.exists() || Object.hasOwn(stored || {}, field) || Object.hasOwn(obligation || {}, field)) {
                const confirmed = confirmations(stored, obligation, value(auditSnap), id);
                if (confirmed && checkpointSnap.exists()) return confirmed;
                throw failure('exam/cancel-reconciliation-required', 'Dấu vết Hủy cần đối soát.');
            }
            if (!stored || stored.financialSchemaR14 !== EXAM_FINANCIAL_DOCUMENT_SCHEMA
                || stored.financialIntegrityR14 || stored.examPaidCancelled === true
                || stored.examWriteRevision !== id.revision || stored.examPeriod !== id.period
                || stored.profileId !== id.profileId || stored.examAmount !== id.amount
                || obligation?.origin !== 'payment' || obligation.authorityRevision !== id.revision
                || obligation.receiptId !== id.receiptId || obligation.amount !== id.amount) {
                throw failure('exam/cancel-claim-mismatch', 'Phiếu gốc hoặc claim không khớp chứng cứ đã xác minh.');
            }
            const marker = { ...id, actorUid: context.uid, reason, at: serverTimestamp() };
            tx.update(receipt, { [field]: marker });
            tx.update(claim, { [field]: marker });
            tx.set(audit, marker);
            // Bootstrap only with the real, atomic cancellation, never an empty proof.
            const checkpointData = { schema: EXAM_EXPORT_CHECKPOINT_SCHEMA, period: id.period, receiptId: id.receiptId, at: marker.at };
            if (checkpointSnap.exists()) tx.update(checkpoint, checkpointData);
            else tx.set(checkpoint, checkpointData);
            staged = true;
            return { status: 'CANCELLED', receiptId: id.receiptId, profileId: id.profileId, period: id.period, amount: id.amount };
        }, { maxAttempts: 2 });
    } catch (error) {
        const concurrentDenial = staged && error?.code === 'permission-denied';
        if (!unconfirmedCodes.has(error?.code) && !concurrentDenial) throw error;
        assertCurrent();
        try {
            const read = ref => readConfirmedServerSnapshot(getDocFromServer, ref, assertCurrent);
            const [receiptSnap, claimSnap, auditSnap] = await Promise.all([receipt, claim, audit].map(read));
            const confirmed = confirmations(decode(receiptSnap), value(claimSnap), value(auditSnap), id);
            if (confirmed) return { ...confirmed, recoveredAck: !concurrentDenial };
        } catch (readError) {
            if (readError?.code === 'finance/write-context-stale') throw readError;
        }
        if (concurrentDenial) throw error;
        throw failure('exam/cancel-unconfirmed', 'Chưa xác nhận được thao tác Hủy. Kết nối lại và kiểm tra trạng thái của phiếu gốc.');
    }
}
