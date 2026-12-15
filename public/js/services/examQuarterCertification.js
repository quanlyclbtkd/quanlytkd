import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isExamPeriod } from '../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { examParticipantKey } from '../core/examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { captureLegacyProfile } from '../core/examLegacyScope.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { encodeFirestore } from '../core/examHistoryInventory.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { classifyFinancialHistory, VERIFIED_NON_EXAM, VERIFIED_EXAM } from "../core/examHistoryClassification.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";
import { TRUSTED_EXAM_CERTIFICATION_SCHEMA } from "../core/examCollectionAuthority.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";
import { captureExamHistorySegments, historyDigest as digest, requireVerifiedHistorySnapshot as verified, sameHistorySegment } from './examHistorySegments.js?v=a9r18-exam-history-r14-r4-20261203';
const PAGE_SIZE = 250;
const MAX_PAGES = 32;
const WRITE_BATCH_SIZE = 6;
const LEASE_MS = 20 * 60 * 1000;
const failure = (code, message, details = {}) => Object.assign(new Error(message), { code, ...details });
const stale = () => failure('exam/history-fence-stale', 'Phiên khóa dữ liệu đối soát đã thay đổi hoặc hết hạn.');
const coverageIdentity = lease => ({
    period: lease.period, revision: lease.revision, operatorUid: lease.ownerUid,
    schema: TRUSTED_EXAM_CERTIFICATION_SCHEMA, financialSchema: EXAM_FINANCIAL_DOCUMENT_SCHEMA,
});

function sameFence(value, lease) {
    return value?.state === 'NORMALIZING' && value.revision === lease.revision && value.period === lease.period
        && value.ownerUid === lease.ownerUid && value.expiresAt?.isEqual(lease.expiresAt);
}

/** Read the actual configured corpus cap. An exact full final page needs a one-document lookahead. */
export async function readExamHistoryCollection({ sdk, ref, guard, onPage }) {
    const rows = [];
    let cursor;
    let queries = 0;
    for (let i = 0; i <= MAX_PAGES; i++) {
        guard();
        const lookahead = i === MAX_PAGES;
        const page = verified(await sdk.getDocsFromServer(sdk.query(ref, sdk.orderBy(sdk.documentId()),
            ...(cursor ? [sdk.startAfter(cursor)] : []), sdk.limit(lookahead ? 1 : PAGE_SIZE))));
        queries++;
        await onPage({ collection: ref.path, queries, returned: page.size, lookahead });
        guard();
        if (lookahead) {
            if (page.empty) return rows;
            throw failure('exam/history-inventory-limit', 'Hồ sơ vượt giới hạn kiểm kê. Quý tiếp tục chờ đối soát.',
                { inventory: { collection: ref.path, queries, verifiedDocuments: rows.length, additionalDocumentsObserved: page.size } });
        }
        rows.push(...page.docs);
        if (page.size < PAGE_SIZE) return rows;
        cursor = page.docs.at(-1);
    }
}

/** Keep the quarter on hold and explicitly release the corpus for ordinary writes. */
export async function pauseExamQuarterCertification({ db, sdk, clubId, period, operatorUid, expectedRevision,
    pauseReason = 'OPERATOR_PAUSED' }) {
    if (![clubId, operatorUid, expectedRevision].every(examParticipantKey) || !isExamPeriod(period)
        || !['OPERATOR_PAUSED', 'INVENTORY_LIMIT'].includes(pauseReason)) {
        throw failure('exam/invalid-history-context', 'Phạm vi tạm dừng đối soát chưa hợp lệ.');
    }
    const club = sdk.doc(db, 'clubs', clubId);
    const quarter = sdk.doc(club, 'examObligations', period);
    return sdk.runTransaction(db, async tx => {
        const root = verified(await tx.get(club));
        const record = verified(await tx.get(quarter)).data();
        const lease = root.data()?.examHistoryFenceR14;
        if (lease?.state !== 'NORMALIZING' || lease.period !== period || lease.revision !== expectedRevision
            || record?.phase !== 'PREPARING' || record.revision !== expectedRevision) throw stale();
        const paused = { ...coverageIdentity(lease), phase: 'PAUSED', pausedBy: operatorUid, pauseReason };
        tx.update(club, { examHistoryFenceR14: { ...lease, state: 'RELEASED' } });
        tx.set(quarter, paused);
        return paused;
    });
}

function indexReviewRequests(requests) {
    if (!Array.isArray(requests)) throw failure('exam/invalid-review', 'Danh sách quyết định đối soát không hợp lệ.');
    const indexed = new Map();
    for (const request of requests) {
        if (!examParticipantKey(request?.receiptId) || indexed.has(request.receiptId)
            || (request.profileId !== '' && !examParticipantKey(request.profileId))
            || typeof request.evidenceRef !== 'string' || !request.evidenceRef.trim() || request.evidenceRef.length > 160
            || !['CONFIRM_VERIFIED_EXAM', 'CONFIRM_UNRELATED_PERIOD', 'KEEP_UNRESOLVED'].includes(request.decision)) {
            throw failure('exam/invalid-review', 'Kiểm tra mã phiếu, hồ sơ, loại quyết định và mã chứng cứ.');
        }
        indexed.set(request.receiptId, request);
    }
    return indexed;
}

function verifiedReview(request, disposition, sourceDigest, lease) {
    const paid = disposition.status === VERIFIED_EXAM && !disposition.cancelled;
    const sourcePeriod = disposition.period || '';
    const profileId = paid ? disposition.profileId : '';
    const matchesScope = request.profileId === profileId
        && (request.decision === 'CONFIRM_VERIFIED_EXAM' ? paid && sourcePeriod === lease.period
            : request.decision === 'CONFIRM_UNRELATED_PERIOD' ? paid && sourcePeriod && sourcePeriod !== lease.period
            : !paid && disposition.status !== VERIFIED_NON_EXAM && (!sourcePeriod || sourcePeriod === lease.period));
    if (!matchesScope) {
        throw failure('exam/review-evidence-mismatch', 'Quyết định chưa khớp chứng cứ máy chủ và phạm vi đối soát.', { receiptId: request.receiptId });
    }
    return { receiptId: request.receiptId, profileId, sourcePeriod, period: lease.period, revision: lease.revision,
        operatorUid: lease.ownerUid, decision: request.decision, evidenceRef: request.evidenceRef.trim(), sourceDigest };
}

/** Privileged operation. The Rules lease is acquired before any certification-grade inventory. */
export async function certifyExamQuarter({ db, sdk, clubId, period, operatorUid, resumeRevision = '', takeoverRevision = '',
    reviewRequests = [], inspectOnly = false, recordOnly = false, current = () => true, onStage = () => {} }) {
    if (!examParticipantKey(clubId) || !examParticipantKey(operatorUid) || !isExamPeriod(period)
        || (resumeRevision && !examParticipantKey(resumeRevision)) || (takeoverRevision && !examParticipantKey(takeoverRevision))
        || (resumeRevision && takeoverRevision)) throw failure('exam/invalid-history-context', 'Phạm vi đối soát chưa hợp lệ.');
    const club = sdk.doc(db, 'clubs', clubId);
    const quarter = sdk.doc(club, 'examObligations', period);
    const requestedReviews = indexReviewRequests(reviewRequests);
    if ((inspectOnly && (recordOnly || requestedReviews.size)) || (recordOnly && !requestedReviews.size)) {
        throw failure('exam/invalid-review', 'Chọn thao tác đối soát và quyết định phù hợp.');
    }
    const receipts = sdk.collection(club, 'transactions').withConverter(null);
    const profiles = sdk.collection(club, 'profiles');
    const claims = sdk.collection(quarter, 'participants');
    const guard = lease => {
        if (!current() || (lease && lease.expiresAt.toMillis() <= Date.now())) throw stale();
    };
    const candidate = { state: 'NORMALIZING', period, revision: crypto.randomUUID(), ownerUid: operatorUid,
        expiresAt: sdk.Timestamp.fromMillis(Date.now() + LEASE_MS) };
    const acquisition = await sdk.runTransaction(db, async tx => {
        guard();
        const rootSnap = verified(await tx.get(club));
        if (!rootSnap.exists()) throw stale();
        const existing = rootSnap.data().examHistoryFenceR14;
        if (existing?.state === 'NORMALIZING') {
            if (existing.expiresAt?.toMillis() > Date.now()) {
                if (existing.revision === resumeRevision && existing.ownerUid === operatorUid && existing.period === period) {
                    return { lease: existing, started: false };
                }
                if (resumeRevision) throw stale();
                throw failure('exam/history-busy', 'Đang có phiên đối soát của CLB.');
            }
            if (resumeRevision || existing.period !== period || existing.revision !== takeoverRevision) {
                throw failure('exam/history-takeover-required', 'Kiểm tra revision của phiên đã hết hạn trước khi tiếp nhận.');
            }
        } else if (resumeRevision || takeoverRevision) {
            throw stale();
        }
        tx.update(club, { examHistoryFenceR14: candidate });
        tx.set(quarter, { ...coverageIdentity(candidate), phase: 'PREPARING', inventoryVersion: 1 });
        return { lease: candidate, started: true };
    });
    const { lease } = acquisition;
    await onStage('fence-acquired', { revision: lease.revision, period });

    let readPages = 0;
    let documentsReturned = 0;
    const inventories = [];
    const assertLease = async tx => {
        const root = verified(await tx.get(club));
        if (!sameFence(root.data()?.examHistoryFenceR14, lease)) throw stale();
    };
    const inventory = async (ref, options = {}) => {
        const source = sdk.doc(quarter, 'inventoryRuns', lease.revision, 'sources', ref.id);
        const captured = await captureExamHistorySegments({ db, sdk, ref, source,
            guard: () => guard(lease), verifyLease: assertLease,
            async onPage(details) {
                readPages++;
                documentsReturned += details.returned;
                await onStage('inventory-page', { ...details, queries: readPages, revision: lease.revision });
            },
            onCheckpoint: details => onStage('inventory-checkpoint', { ...details, revision: lease.revision }),
            ...options,
        });
        inventories.push(captured);
        return captured.rows;
    };
    const profileRows = (await inventory(profiles)).map(captureLegacyProfile);
    const receiptRows = await inventory(receipts, { evidence(snapshot) {
        const { financialClassificationR14, ...raw } = snapshot.data();
        const disposition = classifyFinancialHistory(snapshot.id, raw, profileRows);
        return disposition.status === VERIFIED_EXAM && !disposition.typed && !disposition.cancelled
            ? { ...raw, examPeriod: disposition.period } : raw;
    } });
    const claimRows = await inventory(claims, {
        visible: snap => snap.data().createdR14 !== lease.revision,
        evidence(snap) {
            const { verifiedR14, ...stable } = snap.data();
            return stable;
        },
    });
    await onStage('inventory-captured', { revision: lease.revision, receipts: receiptRows.length });
    guard(lease);

    const ledgerByProfile = new Map();
    const pendingWrites = [];
    const reviewDecisions = [];
    const historyEvidence = [];
    const unresolvedReceipts = [];
    const reviewCandidates = [];
    const blockedProfiles = new Map();

    for (const snapshot of receiptRows) {
        const raw = snapshot.data();
        const { financialClassificationR14: existing, ...unchanged } = raw;
        const classification = classifyFinancialHistory(snapshot.id, raw, profileRows);
        // Normalize just the canonical tag that this inventory may have already published.
        let source = unchanged;
        if (classification.status === VERIFIED_NON_EXAM) {
            source = Object.fromEntries(Object.entries(unchanged).filter(([key]) => key !== 'description'));
        } else if (classification.status === VERIFIED_EXAM && !classification.cancelled) {
            source = { ...unchanged, examPeriod: classification.period };
        }
        const proof = await digest(encodeFirestore(source, sdk));
        historyEvidence.push([snapshot.id, proof, classification]);
        if (inspectOnly && classification.status !== VERIFIED_NON_EXAM) {
            const receiptAmount = Number.isSafeInteger(raw.amount) && raw.amount >= 0 ? raw.amount : null;
            reviewCandidates.push({
                receiptId: snapshot.id, amount: classification.status === VERIFIED_EXAM ? classification.amount ?? null : null,
                receiptAmount, profileId: classification.profileId || '', period: classification.period || '',
                status: classification.status, cancelled: classification.cancelled === true,
                reason: classification.reason || (classification.cancelled ? 'CANCELLED' : 'VERIFIED_EXAM'),
                sourceDigest: proof,
            });
        }
        if (requestedReviews.has(snapshot.id)) {
            reviewDecisions.push(verifiedReview(requestedReviews.get(snapshot.id), classification, proof, lease));
        }
        if (classification.status === VERIFIED_NON_EXAM) {
            if (classification.needsStamp && !(existing?.status === VERIFIED_NON_EXAM && existing.receiptId === snapshot.id && existing.sourceDigest === proof)) {
                const stamp = { status: VERIFIED_NON_EXAM, receiptId: snapshot.id, sourceDigest: proof, revision: lease.revision };
                pendingWrites.push(batch => batch.update(snapshot.ref, { financialClassificationR14: stamp }));
            }
            continue;
        }
        if (classification.period && classification.period !== period) continue;
        if (classification.status !== VERIFIED_EXAM) {
            unresolvedReceipts.push({ receiptId: snapshot.id, reason: classification.reason });
            continue;
        }
        if (classification.cancelled) continue;
        const { profileId, amount } = classification;
        const list = ledgerByProfile.get(profileId) || [];
        list.push({ receiptId: snapshot.id, amount });
        ledgerByProfile.set(profileId, list);
        const alreadyStamped = existing?.status === VERIFIED_EXAM && existing.receiptId === snapshot.id
            && existing.revision === lease.revision && existing.sourceDigest === proof && raw.examPeriod === period;
        if (!classification.typed && !alreadyStamped) {
            const stamp = { status: VERIFIED_EXAM, receiptId: snapshot.id, period, profileId, amount, sourceDigest: proof, revision: lease.revision };
            pendingWrites.push(batch => batch.update(snapshot.ref, { financialClassificationR14: stamp, examPeriod: period }));
        }
    }

    if (reviewDecisions.length !== requestedReviews.size) {
        throw failure('exam/review-receipt-missing', 'Có quyết định không tìm thấy phiếu gốc trong lần kiểm kê.');
    }
    const inventoryEvidence = Object.fromEntries(inventories.map(({ head, headRef, stats }) => [
        headRef.parent.parent.id, { ...head, stats },
    ]));
    const checkpointWrites = inventories.reduce((sum, entry) => sum + entry.stats.writes, 0);
    const checkpointTransactions = inventories.reduce((sum, entry) => sum + entry.stats.transactions, 0);
    if (inspectOnly) {
        await sdk.runTransaction(db, async tx => { guard(lease); await assertLease(tx); });
        return { period, revision: lease.revision, reviewCandidates, inventoryEvidence, readPages, documentsReturned };
    }
    let writes = (acquisition.started ? 2 : 0) + checkpointWrites;
    let writeBatches = (acquisition.started ? 1 : 0) + checkpointTransactions;
    let reviewReads = 0;
    for (const decision of reviewDecisions) {
        guard(lease);
        const ref = sdk.doc(quarter, 'reviewRuns', lease.revision, 'receipts', decision.receiptId);
        const written = await sdk.runTransaction(db, async tx => {
            guard(lease);
            const prior = verified(await tx.get(ref));
            reviewReads++;
            if (prior.exists()) {
                const data = prior.data();
                if (Object.entries(decision).every(([key,value])=>data[key] === value)) return false;
                throw failure('exam/review-already-recorded', 'Quyết định đã được ghi và cần xác minh dưới revision khác.');
            }
            tx.set(ref, decision);
            return true;
        });
        if (written) {
            writes++;
            writeBatches++;
        }
    }
    if (recordOnly) {
        return { period, revision: lease.revision, reviewDecisions, inventoryEvidence, readPages, documentsReturned,
            reviewReads, writes, writeBatches };
    }
    async function writeGroups(actions, stage) {
        for (let i = 0; i < actions.length; i += WRITE_BATCH_SIZE) {
            guard(lease);
            const group = actions.slice(i, i + WRITE_BATCH_SIZE);
            await onStage(stage, { revision: lease.revision, offset: i, mutations: group.length });
            guard(lease);
            const batch = sdk.writeBatch(db);
            for (const write of group) write(batch);
            await batch.commit();
            writes += group.length;
            writeBatches++;
        }
    }
    await writeGroups(pendingWrites, 'before-stamp-batch');
    await onStage('legacy-stamped', { revision: lease.revision, stamped: pendingWrites.length });

    const existingClaims = new Map(claimRows.map(snap => [snap.id, snap.data()]));
    const claimsToWrite = [];
    const claimEvidence = [];
    for (const [profileId, stored] of existingClaims) {
        const protectedRows = ledgerByProfile.get(profileId) || [];
        if (!protectedRows.some(row => row.receiptId === stored.receiptId && row.amount === stored.amount)) {
            blockedProfiles.set(profileId, 'HISTORICAL_CLAIM_MISMATCH');
            continue;
        }
        claimEvidence.push([profileId, stored.receiptId, stored.amount]);
        if (stored.verifiedR14 !== lease.revision) {
            claimsToWrite.push(batch => batch.update(sdk.doc(claims, profileId), { verifiedR14: lease.revision }));
        }
    }
    for (const [profileId, paid] of ledgerByProfile) {
        if (existingClaims.has(profileId)) continue;
        const [receipt] = paid;
        claimEvidence.push([profileId, receipt.receiptId, receipt.amount]);
        const claim = { ...receipt, origin: 'history', verifiedR14: lease.revision, createdR14: lease.revision };
        claimsToWrite.push(batch => batch.set(sdk.doc(claims, profileId), claim));
    }
    await writeGroups(claimsToWrite, 'before-claim-batch');
    await onStage('claims-reconciled', { revision: lease.revision, writes });

    const duplicateReceipts = Array.from(ledgerByProfile).filter(([, rows]) => rows.length > 1)
        .map(([profileId, rows]) => ({ profileId, receipts: rows }));
    const proof = { profiles: profileRows.length, receipts: receiptRows.length, claims: claimEvidence.length, duplicateGroups: duplicateReceipts.length };
    const historyDigest = await digest([period, profileRows, historyEvidence, claimEvidence, [...blockedProfiles], unresolvedReceipts]);
    const certificate = { ...coverageIdentity(lease), phase: unresolvedReceipts.length ? 'REVIEW_REQUIRED' : 'ACTIVE',
        inventoryVersion: 1, historyDigest, proof, blockedProfiles: Object.fromEntries(blockedProfiles), unresolved: unresolvedReceipts.length };
    await onStage('before-certification', { revision: lease.revision, period });
    await sdk.runTransaction(db, async tx => {
        guard(lease);
        const rootSnap = verified(await tx.get(club));
        const quarterSnap = verified(await tx.get(quarter));
        if (!sameFence(rootSnap.data()?.examHistoryFenceR14, lease) || quarterSnap.data()?.phase !== 'PREPARING'
            || quarterSnap.data()?.revision !== lease.revision) throw stale();
        for (const { head, headRef } of inventories) {
            const currentHead = verified(await tx.get(headRef)).data();
            if (!head.terminal || !sameHistorySegment(currentHead, head)) throw stale();
        }
        tx.set(quarter, certificate);
        tx.update(club, { examHistoryFenceR14: { ...lease, state: 'RELEASED' } });
    });
    writes += 2;
    writeBatches++;
    return { certificate, duplicateReceipts, unresolvedReceipts, reviewDecisions, inventoryEvidence, readPages, documentsReturned, reviewReads, writes, writeBatches };
}
