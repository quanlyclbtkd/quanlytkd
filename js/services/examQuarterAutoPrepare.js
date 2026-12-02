import { AUTOMATIC_EXAM_SCHEMA, automaticExamCoverage } from '../core/examCollectionAuthority.js?v=a9r18-exam-auto-collection-r11-20261202';
import { isExamPeriod, examPeriodLabel, resolveExamPeriod } from '../core/examPeriod.js?v=a9r18-exam-auto-collection-r11-20261202';
import { buildInventoryBody, captureProfile, encodeFirestore, transactionInventoryFields }
    from '../core/examHistoryInventory.js?v=a9r18-exam-auto-collection-r11-20261202';

const pageSize = 300;
const batchSize = 4;
export const examPreparationError = (code, message) => Object.assign(new Error(message), { code });

export function examServerSnapshot(snapshot) {
    if (snapshot?.metadata?.fromCache === false && snapshot.metadata.hasPendingWrites === false) return snapshot;
    throw examPreparationError('exam/server-unverified', 'Chưa xác minh được dữ liệu lệ phí thi từ máy chủ.');
}

async function historyDigest(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Run after the member's claim and the quarter's published coverage have been checked. */
export async function prepareExamQuarter({ db, sdk, clubId, period, current }) {
    const quarter = sdk.doc(db, 'clubs', clubId, 'examObligations', period);
    const receipts = sdk.collection(db, 'clubs', clubId, 'transactions');
    const claims = sdk.collection(quarter, 'participants');
    const guard = () => {
        if (!current()) throw examPreparationError('finance/write-context-stale', 'Phiên đã thay đổi. Hãy mở lại khoản thu.');
    };
    const changed = () => examPreparationError('exam/history-changed', 'Phiếu lịch sử đã thay đổi. Hãy thử lại để hệ thống kiểm tra.');
    const same = (a, b) => JSON.stringify(encodeFirestore(a, sdk)) === JSON.stringify(encodeFirestore(b, sdk));
    const ready = snap => automaticExamCoverage(examServerSnapshot(snap).data());
    const readReady = async () => {
        guard();
        const result = ready(await sdk.getDocFromServer(quarter));
        guard();
        return result;
    };

    async function readPages(ref, select) {
        const result = [];
        let cursor;
        for (;;) {
            guard();
            const constraints = [sdk.orderBy(sdk.documentId()), ...(cursor ? [sdk.startAfter(cursor)] : []), sdk.limit(pageSize)];
            const page = examServerSnapshot(await sdk.getDocsFromServer(sdk.query(ref, ...constraints)));
            guard();
            for (const doc of page.docs) {
                const row = select(doc);
                if (row) result.push(row);
            }
            if (page.size < pageSize) return result;
            cursor = page.docs.at(-1);
        }
    }

    function legacy(snap) {
        const data = snap.data();
        // Guarded receipts already have a transactional participant claim.
        if (typeof data.examWriteRevision === 'string' && data.examWriteRevision && isExamPeriod(data.examPeriod)) return null;
        const fields = transactionInventoryFields(snap, true);
        if (fields.examPaidCancelled === true) return null;
        const expense = fields.type === 'Chi phí kỳ thi';
        const decision = resolveExamPeriod(fields, expense ? 'EXPENSE' : 'PAYMENT');
        if (decision.status === 'RESOLVED' && decision.periodKey !== period) return null;
        const hasExamPart = parts => Array.isArray(parts) && parts.some(part => part?.kind === 'exam' || part?.type === 'Lệ phí thi');
        if (!(fields.examAmount || fields.examTitle || fields.examEventId || fields.examPeriod
            || fields.examPaidCancelled || fields.legacyAlternateExam || hasExamPart(fields.components)
            || ['Lệ phí thi', 'Học phí + Lệ phí thi', 'Chi phí kỳ thi', 'Thu gộp', 'Thu nhập học'].includes(fields.type)
            || fields.paymentKind === 'bundle')) return null;
        return { docId: snap.id, fields, data };
    }

    function collectPlan(profiles, legacyRows) {
        const history = buildInventoryBody({ clubId, period }, profiles, legacyRows);
        const paid = new Map();
        const normalize = [];
        const blockedProfiles = new Set();
        const unclear = [];
        let incomplete = false;

        for (const row of history.rows) {
            if (['NON_EXAM', 'CANCELLED'].includes(row.status) || (row.period && row.period !== period)) continue;
            if (row.status === 'RESOLVED' || row.status === 'DUPLICATE_PAYMENT') {
                normalize.push(row.docId);
                if (row.kind !== 'PAYMENT') continue;
                const previous = paid.get(row.profileDocId) || [];
                previous.push({ receiptId: row.docId, amount: row.examAmount });
                paid.set(row.profileDocId, previous);
            } else {
                incomplete = true;
                if (row.type === 'Chi phí kỳ thi') continue;
                if (row.profileDocId) blockedProfiles.add(row.profileDocId);
                else unclear.push(row.docId);
            }
        }
        if (unclear.length) {
            throw examPreparationError('exam/history-unresolved', examPeriodLabel(period)
                + ' có phiếu cũ chưa xác định được võ sinh hoặc quý: ' + unclear.slice(0, 3).join(', ') + '.');
        }
        return { paid, normalize, blockedProfiles: [...blockedProfiles].sort(), incomplete };
    }

    async function writeGroups(items, stage) {
        for (let offset = 0; offset < items.length; offset += batchSize) {
            const group = items.slice(offset, offset + batchSize);
            const alreadyPrepared = await sdk.runTransaction(db, async tx => {
                guard();
                if (ready(await tx.get(quarter))) return true;
                await stage(tx, group);
                return false;
            });
            if (alreadyPrepared) return false;
        }
        return true;
    }

    try {
        // Another device may already have completed the preparation while this charge was started.
        const existing = await readReady();
        if (existing) return existing;
        const legacyRows = await readPages(receipts, legacy);
        const needsProfiles = legacyRows.some(row => row.fields.type !== 'Chi phí kỳ thi');
        const profiles = needsProfiles ? await readPages(sdk.collection(db, 'clubs', clubId, 'profiles'), captureProfile) : [];
        const plan = collectPlan(profiles, legacyRows);
        const rawById = new Map(legacyRows.map(row => [row.docId, row.data]));
        const needStamp = plan.normalize.filter(id => rawById.get(id).examPeriod !== period);
        const stamped = await writeGroups(needStamp, async (tx, ids) => {
            const updates = [];
            for (const id of ids) {
                const ref = sdk.doc(receipts, id), before = rawById.get(id);
                const doc = examServerSnapshot(await tx.get(ref));
                if (!doc.exists()) throw changed();
                const observed = doc.data();
                if (same(observed, { ...before, examPeriod: period })) continue;
                if (!same(observed, before)) throw changed();
                updates.push(ref);
            }
            guard();
            for (const ref of updates) tx.update(ref, { examPeriod: period });
        });
        if (!stamped) return await readReady();
        const linked = await writeGroups([...plan.paid], async (tx, pairs) => {
            const creates = [];
            for (const [profile, candidates] of pairs) {
                const ref = sdk.doc(claims, profile);
                const snap = examServerSnapshot(await tx.get(ref));
                if (snap.exists()) {
                    const claim = snap.data();
                    if (!candidates.some(item => item.amount === claim.amount && item.receiptId === claim.receiptId)) {
                        throw examPreparationError('exam/history-conflict', 'Khóa lệ phí lịch sử không khớp. Kiểm tra phiếu ' + claim.receiptId + '.');
                    }
                } else creates.push({ ref, value: { ...candidates[0], origin: 'history' } });
            }
            guard();
            for (const { ref, value } of creates) tx.set(ref, value);
        });
        if (!linked) return await readReady();
        const record = {
            schema: AUTOMATIC_EXAM_SCHEMA,
            historyDigest: await historyDigest([period, [...plan.paid], plan.normalize, plan.blockedProfiles, plan.incomplete]),
            blockedProfiles: plan.blockedProfiles,
            incomplete: plan.incomplete,
        };
        const published = await sdk.runTransaction(db, async tx => {
            guard();
            const prior = ready(await tx.get(quarter));
            if (prior) return prior;
            guard();
            tx.set(quarter, record);
            return automaticExamCoverage(record);
        });
        guard();
        return published;
    } catch (error) {
        // Accept a competing successful preparation only in the original verified session.
        guard();
        if (error?.code === 'permission-denied' || error?.code === 'aborted' || error?.code === 'exam/history-changed') {
            const prior = await readReady().catch(() => null);
            guard();
            if (prior) return prior;
        }
        throw error;
    }
}
