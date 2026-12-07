import { EXAM_CANCELLATION_FIELD, EXAM_CANCELLATION_TRIAL, EXAM_EXPORT_CHECKPOINT_ID,
    claimExamCancellation, matchingExamCancellation, receiptExamCancellation } from "../core/examCancellation.js?v=a9r18-r15-1-payment-incident-20261207";
import { examCollectionStatus } from "../core/examCollectionAuthority.js?v=a9r18-r15-1-payment-incident-20261207";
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
    const root = doc(db, 'clubs', context.clubId);
    const quarter = doc(db, 'clubs', context.clubId, 'examObligations', id.period);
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
            const [clubSnap, quarterSnap, receiptSnap, claimSnap, auditSnap] = await Promise.all(
                [root, quarter, receipt, claim, audit].map(ref => tx.get(ref)));
            assertCurrent();
            const club = value(clubSnap) || {};
            const authority = examCollectionStatus(club, id.period, value(quarterSnap));
            if (authority.code !== 'exam/open') throw failure(authority.code, authority.message);
            if (club.examCancellationR15 !== EXAM_CANCELLATION_TRIAL) {
                throw failure('exam/cancel-held', 'CLB chưa được bật thử nghiệm Hủy ghi nhận lệ phí.');
            }
            if (id.revision !== authority.coverage.revision || Object.hasOwn(authority.coverage.blockedProfiles, id.profileId)) {
                throw failure('exam/cancel-coverage-changed', 'Chứng nhận quý hoặc trạng thái đối soát vừa thay đổi.');
            }
            const stored = decode(receiptSnap);
            const obligation = value(claimSnap);
            if (auditSnap.exists() || Object.hasOwn(stored || {}, field) || Object.hasOwn(obligation || {}, field)) {
                const confirmed = confirmations(stored, obligation, value(auditSnap), id);
                if (confirmed) return confirmed;
                throw failure('exam/cancel-reconciliation-required', 'Dấu vết Hủy cần đối soát.');
            }
            if (!stored || stored.financialIntegrityR14 || stored.examPaidCancelled === true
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
            // Activation and the checkpoint schema belong to the cutover operator.
            tx.update(checkpoint, { period: id.period, receiptId: id.receiptId, at: marker.at });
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
