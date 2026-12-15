import { EXAM_CANCELLATION_FIELD, EXAM_EXPORT_CHECKPOINT_ID, EXAM_EXPORT_CHECKPOINT_SCHEMA,
    matchingExamCancellation, receiptExamCancellation, validExamCancellationReason } from "../core/examCancellation.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";
import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isExamPeriod } from "../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { examParticipantKey } from "../core/examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { decodeFinancialDocument } from "../core/examFinancialDocument.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";
import { readConfirmedServerSnapshot } from "../firebase/paginatedQuery.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";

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
    const { doc, writeBatch, getDocFromServer, serverTimestamp } = sdk;
    if (![doc, writeBatch, serverTimestamp].every(fn => typeof fn === 'function')) {
        throw failure('exam/cancel-sdk-unavailable', 'Chưa tải được chức năng Hủy. Vui lòng tải lại trang.');
    }
    const scope = {
        receiptId: String(id?.receiptId || '').trim(),
        profileId: String(id?.profileId || '').trim(),
        period: String(id?.period || '').trim(),
        revision: String(id?.revision || '').trim(),
        amount: Number(id?.amount || 0),
    };
    if (!validExamCancellationReason(reason) || !isExamPeriod(scope.period)
        || ![scope.receiptId, scope.profileId, scope.revision].every(key => key && examParticipantKey(key) === key)
        || !Number.isSafeInteger(scope.amount) || scope.amount <= 0
        || !['admin','owner'].includes(context?.role)) {
        throw failure('exam/cancel-invalid', 'Thông tin hoặc quyền Hủy không hợp lệ.');
    }
    const receipt = doc(db, 'clubs', context.clubId, 'transactions', scope.receiptId).withConverter(null);
    const claim = doc(db, 'clubs', context.clubId, 'examObligations', scope.period, 'participants', scope.profileId);
    const audit = doc(db, 'clubs', context.clubId, 'examObligations', scope.period, 'cancellations', scope.receiptId);
    const checkpoint = doc(db, 'clubs', context.clubId, 'settings', EXAM_EXPORT_CHECKPOINT_ID);
    const marker = {
        receiptId: scope.receiptId,
        profileId: scope.profileId,
        period: scope.period,
        revision: scope.revision,
        amount: scope.amount,
        actorUid: context.uid,
        reason,
        at: serverTimestamp(),
    };
    const commitBatch = async deleteClaim => {
        assertCurrent();
        const batch = writeBatch(db);
        batch.update(receipt, { [field]: marker });
        if (deleteClaim) batch.delete(claim);
        batch.set(audit, marker);
        batch.set(checkpoint, { schema: EXAM_EXPORT_CHECKPOINT_SCHEMA, period: scope.period, receiptId: scope.receiptId, at: marker.at });
        await batch.commit();
        assertCurrent();
    };
    try {
        // New direct-payment receipts own an active participant claim and must delete
        // it. Legacy receipts may predate the claim collection; Rules distinguish
        // "claim existed and was deleted" from "claim never existed" atomically.
        const claimMode = String(id?.claimMode || 'required');
        try {
            await commitBatch(claimMode !== 'absent');
        } catch (firstError) {
            // Historical typed receipts can carry a revision but no participant claim.
            // One permission-denied fallback without the delete is safe: Rules accept it
            // only when the claim truly does not exist. Direct-payment claims never use
            // this fallback. No reads/batchGet are introduced.
            if (claimMode !== 'auto' || firstError?.code !== 'permission-denied') throw firstError;
            await commitBatch(false);
        }
        return {
            status: 'CANCELLED', receiptId: scope.receiptId, profileId: scope.profileId,
            period: scope.period, revision: scope.revision, amount: scope.amount, marker,
        };
    } catch (error) {
        // A successful commit can become ACK-ambiguous if the SDK retries the same batch
        // and the retry is rejected because the receipt is already cancelled / claim is
        // already gone. In that case the final client error can be permission-denied even
        // though the first commit is already durable. Never convert permission-denied into
        // success blindly: recover only when a server-confirmed receipt marker + immutable
        // audit match the exact scope AND the participant claim is absent.
        const ackAmbiguous = unconfirmedCodes.has(error?.code) || error?.code === 'permission-denied';
        if (!ackAmbiguous || typeof getDocFromServer !== 'function') throw error;
        assertCurrent();
        try {
            const read = ref => readConfirmedServerSnapshot(getDocFromServer, ref, assertCurrent);
            const [receiptSnap, auditSnap, claimSnap] = await Promise.all([receipt, audit, claim].map(read));
            const rawReceipt = receiptSnap?.data?.();
            const receiptData = rawReceipt && { ...decodeFinancialDocument(rawReceipt, receiptSnap.id), id: receiptSnap.id };
            const confirmed = confirmedCancellation(receiptData, auditSnap?.data?.(), scope);
            if (confirmed && claimSnap?.exists?.() === false) {
                return { ...confirmed, recoveredAck: true, recoveredFrom: String(error?.code || 'unknown') };
            }
        } catch (readError) {
            if (readError?.code === 'finance/write-context-stale') throw readError;
        }
        // Preserve a genuine Rules denial when the server does not prove that the exact
        // cancellation already committed. Transport ambiguity keeps the existing generic
        // unconfirmed result.
        if (error?.code === 'permission-denied') throw error;
        throw failure('exam/cancel-unconfirmed', 'Chưa xác nhận được thao tác Hủy. Kết nối lại và kiểm tra trạng thái của phiếu gốc.');
    }
}
