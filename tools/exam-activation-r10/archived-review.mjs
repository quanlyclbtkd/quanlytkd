import { isExamPeriod } from '../../js/core/examPeriod.js?v=a9r18-exam-auto-collection-r11-20261202';
import { EXAM_COLLECTION_SCHEMA, examCollectionStatus } from '../../js/core/examCollectionAuthority.js?v=a9r18-exam-auto-collection-r11-20261202';
import { buildInventoryBody, captureProfile, encodeFirestore, reviewInventoryQuarters, transactionInventoryFields }
    from '../../js/core/examHistoryInventory.js?v=a9r18-exam-auto-collection-r11-20261202';

const batchSize = 5;
const pageSize = 300;
const digest = async value => {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const result = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
};
const failure = (code, message) => Object.assign(new Error(message), { code });
function verified(snapshot) {
    if (snapshot?.metadata?.fromCache !== false || snapshot.metadata.hasPendingWrites !== false) {
        throw failure('exam/server-unverified', 'Chưa xác minh được dữ liệu kỳ thi từ máy chủ.');
    }
    return snapshot;
}

export function createExamActivation({ db, sdk, clubId, scope, current, onProgress = () => {} }) {
    const club = sdk.doc(db, 'clubs', clubId);
    const same = (a, b) => JSON.stringify(encodeFirestore(a, sdk)) === JSON.stringify(encodeFirestore(b, sdk));
    const authorityOf = snap => verified(snap).data()?.examQuarterSealV1 ?? null;
    const assertCurrent = () => {
        if (!current()) throw failure('exam/session-changed', 'Phiên SuperAdmin đã thay đổi. Hãy mở lại cửa sổ đối soát.');
    };
    const reviewChanged = () => failure('exam/history-changed', 'Dữ liệu đã thay đổi trong lúc đối soát. Hãy bấm Kiểm tra dữ liệu để lấy kết quả mới.');
    const claimRef = period => sdk.collection(db, 'clubs', clubId, 'examObligations', period, 'participants');
    const historyTx = sdk.collection(db, 'clubs', clubId, 'transactions');

    async function readClub() {
        assertCurrent();
        const snap = verified(await sdk.getDocFromServer(club));
        assertCurrent();
        if (!snap.exists()) throw failure('exam/club-missing', 'CLB này không còn trong dự án Firebase.');
        return snap;
    }

    async function readAll(ref, filters, select) {
        const rows = [];
        let cursor;
        for (;;) {
            assertCurrent();
            const range = [sdk.orderBy(sdk.documentId()), ...(cursor ? [sdk.startAfter(cursor)] : []), sdk.limit(pageSize)];
            const page = verified(await sdk.getDocsFromServer(sdk.query(ref, ...filters, ...range)));
            assertCurrent();
            rows.push(...await Promise.all(page.docs.map(select)));
            if (page.size < pageSize) return rows;
            cursor = page.docs.at(-1);
        }
    }

    async function captureTransaction(snap) {
        const data = snap.data();
        const invariant = Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'examPeriod'));
        const [fullDigest, invariantDigest] = await Promise.all([digest(encodeFirestore(data, sdk)), digest(encodeFirestore(invariant, sdk))]);
        return { docId: snap.id, fields: transactionInventoryFields(snap, true), fullDigest, invariantDigest };
    }

    function readProfiles() {
        return readAll(sdk.collection(db, 'clubs', clubId, 'profiles'), [], captureProfile);
    }

    async function readHistory(period) {
        onProgress('Đang kiểm tra định danh hồ sơ…');
        const profiles = await readProfiles();
        onProgress('Đang kiểm tra phiếu thu và chi kỳ thi…');
        const receipts = await readAll(historyTx, [], captureTransaction);
        const inventory = buildInventoryBody({ clubId, period }, profiles, receipts);
        const detail = reviewInventoryQuarters(inventory, [period]).periods[period];
        const sourceDigest = await digest([profiles, receipts.map(row => [row.docId, row.invariantDigest]), detail]);
        const updates = inventory.plan.filter(row => row.examPeriod === period);
        return { detail, sourceDigest, profiles, updates };
    }

    async function checkRules(period) {
        try {
            verified(await sdk.getDocsFromServer(sdk.query(claimRef(period), sdk.limit(1))));
        } catch (error) {
            if (error?.code === 'permission-denied') {
                throw failure('exam/rules-required', 'Firebase chưa cho đọc khóa lệ phí thi. Kiểm tra Rules thu lệ phí trên đúng dự án của CLB.');
            }
            throw error;
        }
        assertCurrent();
    }

    function pendingFor(authority, period) {
        const pending = authority?.browserReview;
        if (authority?.phase !== 'normalizing') return null;
        if (pending?.period === period && pending.uid === scope.uid) return pending;
        const guidance = pending?.period
            ? 'Đang có lượt đối soát ' + pending.period + '. Tài khoản đã bắt đầu lượt đó có thể tiếp tục.'
            : 'Đang có lượt đối soát bằng công cụ R9. Cần kết thúc lượt đó bằng checkpoint đã lưu.';
        throw failure('exam/review-in-progress', guidance);
    }

    async function review(period) {
        if (!isExamPeriod(period)) throw failure('exam/invalid-quarter', 'Chọn quý và năm hợp lệ.');
        const first = await readClub();
        const status = examCollectionStatus(first.data(), period);
        if (status.code === 'exam/feature-disabled') throw failure(status.code, status.message);
        const before = authorityOf(first);
        const pending = pendingFor(before, period);
        await checkRules(period);
        if (status.coverage) return { state: 'OPEN', period };
        const { detail, sourceDigest } = await readHistory(period);
        if (!same(authorityOf(await readClub()), before)) throw reviewChanged();
        if (pending && pending.sourceDigest !== sourceDigest) {
            return { state: 'RECOVERY_REQUIRED', period, detail, before, sourceDigest };
        }
        return { state: detail.issues.length ? 'ISSUES' : 'REVIEWED', period, detail, before, sourceDigest, resume: !!pending };
    }

    async function readClaims(period) {
        return new Map(await readAll(claimRef(period), [], snap => [snap.id, snap.data()]));
    }

    async function saveClaims(period, obligations, requireFence) {
        const existing = await readClaims(period);
        const expected = new Map(obligations.map(({ profileId, receiptId, amount }) =>
            [profileId, { receiptId, amount, origin: 'history' }]));
        const matches = (id, data) => expected.has(id) && same(expected.get(id), data);
        if ([...existing].some(([id, data]) => !matches(id, data))) {
            throw failure('exam/claim-conflict', 'Có khóa lệ phí lịch sử không khớp chứng từ. Hãy đối chiếu hồ sơ của kỳ này.');
        }
        const missing = [...expected].filter(([id]) => !existing.has(id));
        for (let offset = 0; offset < missing.length; offset += batchSize) {
            const subset = missing.slice(offset, offset + batchSize);
            await sdk.runTransaction(db, async tx => {
                requireFence(await tx.get(club));
                const refs = subset.map(([id, data]) => ({ ref: sdk.doc(claimRef(period), id), data }));
                for (const entry of refs) {
                    const state = verified(await tx.get(entry.ref));
                    if (state.exists() && !same(state.data(), entry.data)) throw reviewChanged();
                    entry.exists = state.exists();
                }
                assertCurrent();
                for (const { ref, data, exists } of refs) if (!exists) tx.set(ref, data);
            });
        }
        const saved = await readClaims(period);
        if (saved.size !== expected.size || [...saved].some(([id, data]) => !matches(id, data))) throw reviewChanged();
    }

    async function activate(plan) {
        if (plan?.state !== 'REVIEWED' || plan.detail?.issues.length) throw reviewChanged();
        const { period, before, sourceDigest } = plan;
        const previous = before?.phase === 'normalizing' ? pendingFor(before, period).previous : before;
        const attempt = 'exam-r10-' + crypto.randomUUID();
        const revision = before?.phase === 'normalizing' ? before.revision : attempt;
        const audit = { uid: scope.uid, period, sourceDigest, previous, attempt };
        const fence = { phase: 'normalizing', revision, browserReview: audit };
        const holdsFence = snap => {
            const observed = authorityOf(snap);
            return observed?.phase === 'normalizing' && observed.revision === revision && observed.browserReview?.attempt === attempt;
        };
        function requireFence(snap) {
            assertCurrent();
            if (!holdsFence(snap)) throw reviewChanged();
        }

        await sdk.runTransaction(db, async tx => {
            assertCurrent();
            const snap = await tx.get(club);
            if (!same(authorityOf(snap), before) || snap.data()?.examEnabled === false) throw reviewChanged();
            assertCurrent();
            tx.update(club, { examQuarterSealV1: fence });
        });

        try {
            const fresh = await readHistory(period);
            if (fresh.detail.issues.length || fresh.sourceDigest !== sourceDigest) throw reviewChanged();
            onProgress('Đang liên kết phiếu lịch sử với quý thi…');
            for (const row of fresh.updates) {
                await sdk.runTransaction(db, async tx => {
                    requireFence(await tx.get(club));
                    const ref = sdk.doc(historyTx, row.docId);
                    const snap = verified(await tx.get(ref));
                    if (!snap.exists()) throw reviewChanged();
                    const observed = await captureTransaction(snap);
                    if (observed.fullDigest !== row.expectedDigest) throw reviewChanged();
                    assertCurrent();
                    tx.update(ref, { examPeriod: period });
                });
            }
            const ids = await readAll(historyTx, [sdk.where('examPeriod', '==', period)], snap => snap.id);
            if (!same(ids.sort(), fresh.detail.verifiedReceiptIds)) throw reviewChanged();
            onProgress('Đang lưu khóa chống thu trùng…');
            await saveClaims(period, fresh.detail.obligations, requireFence);
            if (!same(await readProfiles(), fresh.profiles)) throw reviewChanged();
            const coverage = { unresolved: 0, historyDigest: await digest(fresh.detail) };
            const seal = { phase: 'active', schema: EXAM_COLLECTION_SCHEMA, revision, activatedReview: sourceDigest,
                periods: { ...(previous?.phase === 'active' ? previous.periods : {}), [period]: coverage } };
            await sdk.runTransaction(db, async tx => {
                const snap = await tx.get(club);
                requireFence(snap);
                if (snap.data()?.examEnabled === false) throw reviewChanged();
                tx.update(club, { examQuarterSealV1: seal });
            });
            const committed = authorityOf(await readClub());
            if (committed?.phase !== 'active' || committed.revision !== revision) throw reviewChanged();
            return { state: 'OPEN', period, retained: fresh.detail.obligations.length };
        } catch (error) {
            if (current()) {
                try {
                    await sdk.runTransaction(db, async tx => {
                        const snap = await tx.get(club);
                        if (current() && holdsFence(snap)) tx.update(club, { examQuarterSealV1: previous ?? sdk.deleteField() });
                    });
                } catch (_) { /* Keep the acknowledged fence available for a later resume. */ }
            }
            throw error;
        }
    }

    async function restorePrevious(plan) {
        if (plan?.state !== 'RECOVERY_REQUIRED') throw reviewChanged();
        const pending = pendingFor(plan.before, plan.period);
        await sdk.runTransaction(db, async tx => {
            assertCurrent();
            const snap = await tx.get(club);
            if (!same(authorityOf(snap), plan.before)) throw reviewChanged();
            assertCurrent();
            tx.update(club, { examQuarterSealV1: pending.previous ?? sdk.deleteField() });
        });
    }

    return { review, activate, restorePrevious };
}
