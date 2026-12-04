// Compatibility marker: inventory.service.js?v=inventory-ledger-reconciliation-20260616-v2c
/**
 * js/services/finance.service.js — Phase 3.2A
 * ────────────────────────────────────────────────────────────────
 * Service Layer: Tất cả Firestore operations cho:
 *   - transactions collection (addDoc, deleteDoc, getDocs)
 *   - profiles collection (updateDoc cho paidUntil/paidMonths)
 *   - fee_audit collection (addDoc)
 *   - inventory collection (deleteDoc cho relatedInvId)
 *
 * Phase 3.2A ADDITIONS:
 *   - getTransactionsPage() — server-side cursor pagination (PAGE_SIZE = 50)
 *     Ordered by timestamp desc (mới nhất trước)
 *     Supports: month filter, search filter, next/previous/refresh
 *
 * Modules finance.js KHÔNG gọi Firebase trực tiếp nữa.
 * ────────────────────────────────────────────────────────────────
 */

import { InventoryService } from "./inventory.service.js?v=a9r18-r15-exam-cancellation-20261205";
import { getLocalToday } from "../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h";

import { examPeriodLabel, examPeriodSearchTerms, quarterFromMonth, resolveExamPeriod } from "../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { buildExamQuarterLedger, hasExamPayment } from "../core/examQuarterLedger.js?v=a9r18-r15-exam-cancellation-20261205";
import { ordinaryFinancialAmountPatch } from "../core/examFinancialDocument.js?v=a9r18-r15-exam-cancellation-20261205";
import { examParticipantKey } from '../core/examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';

import { fetchAllMatchingDocs, isServerConfirmedSnapshot, getVerifiedFinancialMonthStamp, getFinancialReceiptMonths, readFinancialMonthEvidence } from "../firebase/paginatedQuery.js?v=a9r18-r15-exam-cancellation-20261205";
import { examCollectionStatus, examLegacyReviewForProfile } from "../core/examCollectionAuthority.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { EXAM_CANCELLED_MESSAGE, EXAM_CANCELLATION_FIELD, EXAM_CANCELLATION_TRIAL, claimExamCancellation,
    isExamCancellationLoopback, receiptExamCancellation, validExamCancellationReason } from "../core/examCancellation.js?v=a9r18-r15-exam-cancellation-20261205";
import { commitExamCancellation } from "./examCancellationTransaction.js?v=a9r18-r15-exam-cancellation-20261205";

function _sdk()    { return window._fb_init || {}; }
function _db()     { const db = (window.__store || {}).db; if (!db) throw new Error('[FinanceService] db chưa sẵn sàng'); return db; }
function _clubId() { const id = (window.__store || {}).clubId; if (!id) throw new Error('[FinanceService] clubId chưa sẵn sàng'); return id; }
function _colRef() { return (window.__store || {}).colRef; }
function _projectionScope() {
    const st = window.__store || {};
    return [st.clubId || '', st.auth?.currentUser?.uid || st.currentUser?.uid || '', window.userRole || st.userRole || '', Number(window.__verifiedAuthContextState?.generation || 0)].join('|');
}
function _financialWriteContext() {
    const st = window.__store || {}, auth = window.__verifiedAuthContextState || {};
    return Object.freeze({
        clubId: String(st.clubId || window.currentClubId || '').trim(),
        uid: String(auth.uid || st.auth?.currentUser?.uid || st.currentUser?.uid || window.currentUser?.uid || '').trim(),
        generation: Number(auth.generation || 0), sessionEpoch: Number(auth.sessionEpoch || 0), authGeneration: Number(auth.authGeneration || 0),
    });
}
function _financialWriteContextCurrent(ctx) {
    if (!ctx || !ctx.clubId || !ctx.uid) return false;
    const now = _financialWriteContext(), auth = window.__verifiedAuthContextState || {};
    return auth.ready === true && now.clubId === ctx.clubId && now.uid === ctx.uid
        && now.generation === ctx.generation && now.sessionEpoch === ctx.sessionEpoch && now.authGeneration === ctx.authGeneration;
}
function _financialWriteContextToken(ctx) {
    const c = ctx || _financialWriteContext();
    return [c.clubId || '', c.uid || '', Number(c.generation || 0), Number(c.sessionEpoch || 0), Number(c.authGeneration || 0)].join('|');
}
function _projectCommitted(rows, removedIds, scope, reason) {
    if (scope !== _projectionScope()) return;
    // Projection failures are secondary to the already confirmed financial write.
    for (const tx of rows) {
        try { window.mergeTransactionIntoRuntimeStore?.(tx, reason); }
        catch (error) { console.warn('[FinanceService] committed transaction projection failed:', error); }
    }
    if (removedIds.length) {
        const st = window.__store || {};
        const removed = new Set(removedIds.map(String));
        if (Array.isArray(st.transactions)) st.transactions = st.transactions.filter(tx => !removed.has(String(tx.id)));
        try { st.pagination?.transactions?.reconcile?.({ removedIds }); }
        catch (error) { console.warn('[FinanceService] committed delete projection failed:', error); }
        window.invalidateList?.('tx.txList', reason);
    }
}
function _expenseDateValid(value) {
    const s = String(value || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function _expenseValid(data) {
    return ['Chi phí', 'Chi phí kỳ thi'].includes(data?.type)
        && String(data?.description || '').trim().length > 0
        && String(data?.branch || '').trim().length > 0
        && Number.isFinite(Number(data?.amount)) && Number(data.amount) > 0
        && _expenseDateValid(data?.date)
        && (data.type !== 'Chi phí kỳ thi' || data.txMonth === data.date.slice(0, 7));
}

const _completeEvidenceFlights = new Map();
const _evidenceMetrics = { requests: [], singleFlightHits: 0, reads: 0 };
function _normalizeMonth(value) {
    const m = String(value || '').trim().slice(0, 7);
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : '';
}
function _monthEvidenceOwner() {
    const auth = window.__verifiedAuthContextState || {};
    return JSON.stringify([auth.role, auth.clubId, auth.branchGeneration, auth.activeBranch,
        auth.coachBranch, auth.allowedBranches, auth.branchSelectionPending]);
}

function _evidenceContext(monthInput, expectedOperationContext = null) {
    const st = window.__store || {}, core = expectedOperationContext || _financialWriteContext(), month = _normalizeMonth(monthInput);
    const readMode = typeof window['getCanonicalTransactionReadMode'] === 'function'
        ? String(window.getCanonicalTransactionReadMode(core.clubId, month) || 'legacy') : String(st._activeTxReadMode || 'legacy');
    return Object.freeze({ ...core, month, readMode,
        evidenceOwner: core.evidenceOwner ?? _monthEvidenceOwner(), evidenceDb: core.evidenceDb ?? st.db });
}

function _evidenceContextCurrent(ctx) {
    if (!ctx?.month || !_financialWriteContextCurrent(ctx)) return false;
    const now = _evidenceContext(ctx.month);
    return ctx.readMode === now.readMode && ctx.evidenceOwner === now.evidenceOwner && ctx.evidenceDb === now.evidenceDb;
}

function _verifiedMonthlySettingsStamp(ctx) {
    const auth = window.__verifiedAuthContextState, witness = window.__receiptSettingsAuthority;
    const principal = auth && JSON.stringify([auth.uid, auth.clubId, auth.generation, auth.role, auth.coachBranch, auth.ready]);
    if (!witness?.ready || witness.clubId !== ctx.clubId || witness.principal !== principal) return '';
    return getVerifiedFinancialMonthStamp(witness.config, ctx.clubId, ctx.month);
}

function _coverageCompleteForContext(ctx) {
    if (!_evidenceContextCurrent(ctx) || ctx.readMode !== 'canonical') return '';
    const st = window.__store || {}, coverage = st.transactionCoverage || {}, evidence = coverage.pageEvidence;
    if (coverage.clubId !== ctx.clubId || coverage.month !== ctx.month || coverage.ready !== true
        || coverage.complete !== true || coverage.pageServerComplete !== true || coverage.readMode !== 'canonical'
        || st._activeTxReadMode !== 'canonical' || evidence?.epoch !== st._activeTxProjectionEpoch
        || evidence?.meta?.canonical?.trusted !== true || !Array.isArray(evidence?.rows?.canonical)) return '';
    const stamp = _verifiedMonthlySettingsStamp(ctx);
    return stamp && stamp === evidence.meta.canonical.financialMonthStamp ? stamp : '';
}
function _recordEvidenceAudit(row) {
    const metrics = _evidenceMetrics;
    metrics.requests.push({ ...row, at: Date.now() });
    if (metrics.requests.length > 100) metrics.requests.shift();
}
async function _readCompleteQuerySource({ ctx, source, buildQuery, pageSize = 500, maxPages = 100, quarterRead = null }) {
    const { getDocs, startAfter } = _sdk();
    let cursor = null, pageCount = 0, paginationComplete = false, allPagesServerConfirmed = true;
    let failure = null;
    const rows = [];
    for (let i = 0; i < maxPages; i++) {
        if (quarterRead && !quarterRead.current()) break;
        let snap;
        try {
            snap = await (quarterRead?.getPage || getDocs)(buildQuery(cursor, pageSize, startAfter));
        } catch (error) {
            if (!quarterRead) throw error;
            allPagesServerConfirmed = false;
            failure = String(error?.code || 'read-failed').split('/').at(-1);
            pageCount++;
            break;
        }
        pageCount++;
        const confirmed = isServerConfirmedSnapshot(snap);
        if (!confirmed) allPagesServerConfirmed = false;
        if (quarterRead && !confirmed) {
            failure = 'snapshot-not-confirmed';
            break;
        }
        if (quarterRead && !quarterRead.current()) break;
        for (const d of (snap?.docs || [])) {
            rows.push({ ...d.data(), id: d.id });
        }
        if ((snap?.docs?.length || 0) < pageSize) { paginationComplete = true; break; }
        cursor = snap.docs[snap.docs.length - 1];
        if (!cursor) break;
    }
    if (quarterRead && !paginationComplete && !failure && pageCount === maxPages) failure = 'page-limit';
    return { source, rows, pageCount, documentCount: rows.length, paginationComplete, allPagesServerConfirmed,
        financialIntegrityComplete: rows.every(row => !row.financialIntegrityR14), failure };
}
const EXAM_READ_ONLY_MESSAGE = 'Chưa xác minh được quyền thu lệ phí của quý này từ máy chủ.';
const EXAM_STATUS_UNVERIFIED = Object.freeze({ code: 'exam/authority-unverified', message: EXAM_READ_ONLY_MESSAGE });
const EXAM_CANCEL_MESSAGE = 'Hủy lệ phí thi đang khóa. Phiếu thu được giữ để đối soát.';
const EXAM_ALREADY_PAID = 'Võ sinh đã có phiếu lệ phí thi trong quý này. Vui lòng kiểm tra phiếu đã lưu.';
const EXAM_CACHE_AGE_MS = 60_000;
const EXAM_TRANSIENT_READ_ERRORS = new Set(['aborted', 'unavailable', 'deadline-exceeded', 'snapshot-not-confirmed']);
const EXAM_ROLES = new Set(['admin', 'owner', 'viewer', 'super_admin']);
const LEGACY_EXAM_TYPES = ['Lệ phí thi', 'Học phí + Lệ phí thi', 'Thu gộp', 'Thu nhập học', 'Chi phí kỳ thi'];
let examQuarterSlot = null;
let examQuarterRead = null;
const examCancellationFlights = new Map();
let examCancellationObservation = { owner: '', version: 0, receipts: new Set() };

function _examContext(requestedPeriod) {
    const st = window.__store || {};
    const auth = window.__verifiedAuthContextState || {};
    const actor = st.auth?.currentUser || st.currentUser;
    const context = _financialWriteContext();
    const selected = globalThis.document?.getElementById('filterMonth')?.value || st.selectedMonth || getLocalToday().slice(0, 7);
    const period = requestedPeriod || quarterFromMonth(selected);
    if (!_financialWriteContextCurrent(context) || actor?.uid !== context.uid
        || auth.branchSelectionPending === true || auth.clubId !== context.clubId || !EXAM_ROLES.has(auth.role) || auth.role !== window.userRole
        || !period.periodKey || !st.db) return null;
    const scopeKey = JSON.stringify([context, auth.role]);
    return { ...context, role: auth.role, period, scopeKey, key: JSON.stringify([scopeKey, period.periodKey]) };
}

function _quarterSlotCurrent(slot) {
    return examQuarterSlot === slot && _examContext()?.key === slot.context.key;
}

function _verifiedSnapshot(snapshot) {
    return isServerConfirmedSnapshot(snapshot);
}

function _examReadFailure(error) {
    return String(error?.code || 'read-failed').split('/').at(-1);
}

function _examCollector(context) {
    return context && ['admin', 'owner'].includes(context.role);
}

function _rememberExamCancellation(context, receiptId, period, invalidate = true) {
    if (examCancellationObservation.owner !== context.scopeKey) {
        examCancellationObservation = { owner: context.scopeKey, version: 0, receipts: new Set() };
    }
    if (examCancellationObservation.receipts.has(receiptId)) return false;
    examCancellationObservation.receipts.add(receiptId);
    examCancellationObservation.version++;
    if (invalidate && examQuarterSlot?.context.scopeKey === context.scopeKey && examQuarterSlot.context.period.periodKey === period) {
        examQuarterSlot.needsRefresh = true;
    }
    return true;
}

function _sealedQuarterCoverage(snapshot, periodKey) {
    if (!_verifiedSnapshot(snapshot) || !snapshot.exists()) return null;
    const authority = snapshot.data()?.examQuarterSealV1;
    const coverage = authority?.periods?.[periodKey];
    if (authority?.phase !== 'sealed-read-only' || typeof authority.revision !== 'string' || !authority.revision
        || !Number.isSafeInteger(coverage?.documents) || coverage.documents < 0
        || coverage.unresolved !== 0) return null;
    return { phase: authority.phase, revision: authority.revision, documents: coverage.documents };
}

async function _serverExamAuthority(context, period, snap) {
    const sdk = _sdk();
    if (!snap) snap = await sdk.getDocFromServer(sdk.doc(_db(), 'clubs', context.clubId));
    if (snap?.metadata?.fromCache === false && snap.metadata.hasPendingWrites && _financialWriteContextCurrent(context)) {
        // The local club stats publication can overlay the server root. Read the committed root before deciding exam authority.
        const db = _db();
        const rootRef = sdk.doc(db, 'clubs', context.clubId);
        snap = await sdk.runTransaction(db, tx => tx.get(rootRef), { maxAttempts: 2 });
    }
    if (!_verifiedSnapshot(snap)) return { coverage: null, writeStatus: EXAM_STATUS_UNVERIFIED, readFailure: 'snapshot-not-confirmed' };
    if (!snap.exists()) return { coverage: null, writeStatus: EXAM_STATUS_UNVERIFIED };
    const root = snap.data();
    const compatible = _sealedQuarterCoverage(snap, period);
    const status = examCollectionStatus(root, period);
    if (['exam/feature-disabled', 'exam/history-preparing'].includes(status.code)) return { coverage: compatible, writeStatus: status };
    try {
        const point = await sdk.getDocFromServer(sdk.doc(_db(), 'clubs', context.clubId, 'examObligations', period));
        if (!_verifiedSnapshot(point)) return { coverage: compatible, writeStatus: EXAM_STATUS_UNVERIFIED, readFailure: 'snapshot-not-confirmed' };
        const writeStatus = examCollectionStatus(root, period, point.data());
        return { coverage: writeStatus.coverage || compatible, writeStatus,
            cancellationTrial: root.examCancellationR15 === EXAM_CANCELLATION_TRIAL };
    } catch (error) {
        const writeStatus = error?.code === 'permission-denied'
            ? { code: 'exam/rules-required', message: 'Chưa có quyền xác minh chứng nhận quý trên máy chủ.' }
            : EXAM_STATUS_UNVERIFIED;
        return { coverage: compatible, writeStatus, readFailure: _examReadFailure(error) };
    }
}

async function _loadExamQuarterSlot(slot, current = () => _quarterSlotCurrent(slot)) {
    const sdk = _sdk(), db = _db(), { clubId, period } = slot.context;
    const col = sdk.collection(db, 'clubs', clubId, 'transactions');
    const root = sdk.doc(db, 'clubs', clubId);
    const getDoc = sdk.getDocFromServer || sdk.getDoc;
    const readAuthority = async () => {
        try {
            return await _serverExamAuthority(slot.context, period.periodKey, await getDoc(root));
        } catch (error) {
            // Positive receipt evidence can still be loaded independently.
            return { coverage: null, writeStatus: EXAM_STATUS_UNVERIFIED, readFailure: _examReadFailure(error) };
        }
    };
    const initial = await readAuthority();
    const coverage = initial.coverage;
    if (!current()) return null;
    const exact = (source, constraints) => _readCompleteQuerySource({
        ctx: slot.context,
        source,
        quarterRead: { current, getPage: sdk.getDocsFromServer },
        pageSize: 200,
        maxPages: 12,
        buildQuery: (cursor, size, startAfter) => sdk.query(col, ...constraints,
            ...(cursor ? [startAfter(cursor)] : []), sdk.limit(size)),
    });
    const canonical = await exact('exam-period', [sdk.where('examPeriod', '==', period.periodKey)]);
    if (!current()) return null;
    const checked = coverage ? await readAuthority() : initial;
    const checkedCoverage = checked.coverage;
    if (!current()) return null;
    const canonicalComplete = canonical.paginationComplete && canonical.allPagesServerConfirmed;
    const exactCount = new Set(canonical.rows.map(row => row.id)).size;
    const active = coverage?.phase === 'active' || checkedCoverage?.phase === 'active';
    const stableCoverage = !!checkedCoverage && JSON.stringify(checkedCoverage) === JSON.stringify(coverage);
    slot.verifiedSeal = stableCoverage && canonicalComplete && (active || coverage.documents === exactCount);
    const sources = [canonical];
    const middleMonth = `${period.year.toString().padStart(4, '0')}-${String(period.quarter * 3 - 1).padStart(2, '0')}`;
    const months = [period.startMonth, middleMonth, period.endMonth];
    if (active && canonical.failure !== 'permission-denied') {
        // Exam expenses still use their existing month writer after activation.
        sources.push(await exact('exam-expense-month', [sdk.where('txMonth', 'in', months),
            sdk.where('type', '==', 'Chi phí kỳ thi')]));
        if (!current()) return null;
    }
    // A failed or mismatched canonical read cannot certify coverage.
    if (!active && !slot.verifiedSeal && canonical.failure !== 'permission-denied' && !(coverage && canonical.failure === 'page-limit')) {
        sources.push(await exact('legacy-title', [sdk.where('examTitle', 'in', examPeriodSearchTerms(period.periodKey))]));
        if (!current()) return null;
        // Equality filters keep historical documents that lack timestamp.
        // Multi-item tuition receipts carry paymentKind=bundle even when type is Học phí.
        sources.push(await exact('legacy-month', [sdk.and(
            sdk.where('txMonth', 'in', months),
            sdk.or(sdk.where('type', 'in', LEGACY_EXAM_TYPES), sdk.where('paymentKind', '==', 'bundle')),
        )]));
        if (!current()) return null;
    }
    const sourceComplete = source => source.paginationComplete && source.allPagesServerConfirmed;
    const queryComplete = sources.every(sourceComplete);
    const accessDenied = sources.some(source => source.failure === 'permission-denied');
    const failures = [initial.readFailure, checked.readFailure, ...sources.map(source => source.failure)].filter(Boolean);
    const readFailure = failures.includes('permission-denied') ? 'permission-denied'
        : failures.find(code => EXAM_TRANSIENT_READ_ERRORS.has(code)) || failures[0] || null;
    const rows = new Map();
    if (!accessDenied) {
        for (const source of sources) for (const row of source.rows) rows.set(row.id, row);
    }
    // Keep a prior view for a total read failure only. Merging it into a partial
    // server response can resurrect receipts removed since the previous read.
    const lastVerified = slot.lastVerifiedEvidence;
    const retainedEvidence = !accessDenied && !rows.size && !sources.some(sourceComplete) && !!lastVerified?.ledger;
    slot.rows = retainedEvidence ? lastVerified.rows : Array.from(rows.values());
    const ledger = retainedEvidence ? lastVerified.ledger : buildExamQuarterLedger(period.periodKey, slot.rows, {
        profiles: window.__store?.profiles, verifiedSeal: slot.verifiedSeal,
        sealedHistorical: checkedCoverage?.phase === 'sealed-read-only',
    });
    const verifiedComplete = !readFailure && slot.verifiedSeal && checkedCoverage?.incomplete !== true && queryComplete && !ledger.issues.length && !ledger.duplicates.length;
    const writeStatus = checked.writeStatus.coverage && (!stableCoverage || accessDenied)
        ? EXAM_STATUS_UNVERIFIED : checked.writeStatus;
    const evidence = { period: period.periodKey, label: examPeriodLabel(period.periodKey), state: verifiedComplete ? 'COMPLETE' : 'PARTIAL',
        verifiedComplete, canCollect: !readFailure && !accessDenied && _examCollector(slot.context) && writeStatus.code === 'exam/open', ledger, writeStatus,
        cancellationTrial: verifiedComplete && initial.cancellationTrial === true && checked.cancellationTrial === true,
        coveragePhase: stableCoverage ? checkedCoverage.phase : '', coverageRevision: stableCoverage ? checkedCoverage.revision : null,
        queryComplete, retainedEvidence, accessDenied, readFailure,
        queries: sources.map(s => ({ source: s.source, pages: s.pageCount, documents: s.documentCount, failure: s.failure,
            complete: sourceComplete(s) })), coverageReads: checked === initial ? 1 : 2,
        contextKey: slot.context.key };
    return evidence;
}

async function _readExamWriteStatus(context, period, view) {
    if (view?.period === period && view.canCollect && !view.retainedEvidence && view.writeStatus?.coverage
        && view.freshnessState === 'CURRENT' && Date.now() - view.lastSuccessfulReadAt <= EXAM_CACHE_AGE_MS) return view.writeStatus;
    try {
        return (await _serverExamAuthority(context, period)).writeStatus;
    } catch (_) { /* Server evidence is required to collect. */ }
    return EXAM_STATUS_UNVERIFIED;
}

function _examError(code = 'EXAM_QUARTER_WRITE_PENDING_ACTIVATION', message = EXAM_READ_ONLY_MESSAGE) {
    return Object.assign(new Error(message), { code });
}

function _claimRef(context, period, profileId) {
    return _sdk().doc(_db(), 'clubs', context.clubId, 'examObligations', period, 'participants', profileId);
}

function _examProfile(profileId) {
    const profiles = window.__store?.profiles;
    if (!examParticipantKey(profileId) || !profiles || !Object.hasOwn(profiles, profileId)) return null;
    const profile = profiles[profileId];
    return (window.classifyProfileStatus?.(profile) ?? profile?.status) === 'active' ? profile : null;
}

function _currentExamIntent(intent) {
    const current = _examContext();
    if (!_examCollector(current) || current.key !== intent?.contextKey) return false;
    const profile = _examProfile(intent.profileId);
    return !!profile && profile.branch === intent.branch && profile.belt === intent.belt;
}

function _observedExamFinancialReview(period, view) {
    if (view?.period === period && view.ledger?.issues?.some(issue => issue.possibleExamPayment === true)) return true;
    const coverage = window.__store?.transactionCoverage;
    if (coverage?.clubId !== window.__store?.clubId || quarterFromMonth(coverage?.month).periodKey !== period) return false;
    return coverage?.financialIntegrityIssues?.some(issue => issue.possibleExamPayment === true) === true;
}

function _ledgerOrPaymentMonth({ or, where }, month) {
    return or(where('txMonth', '==', month), where('paymentMonth', '==', month), where('month', '==', month));
}

async function _readServerCompleteMonth(contexts, reason) {
    const ctx = contexts[0];
    const colRef = _sdk().collection(_db(), 'clubs', ctx.clubId, 'transactions');
    const current = () => contexts.every(_evidenceContextCurrent);
    const assertCurrent = () => {
        if (!current()) throw Object.assign(Error('Phạm vi giao dịch đã thay đổi.'), {code:'FINANCE_EVIDENCE_CONTEXT_STALE'});
    };
    const evidence = await readFinancialMonthEvidence({
        colRef, months:contexts.map(item=>item.month), reason, assertCurrent,
    });
    const result = {...evidence, ok:evidence.serverComplete, contextStillCurrent:current(), context:ctx,
        reason:String(reason || ''), rows:evidence.transactions, documentCount:evidence.transactions.length,
        code:evidence.serverComplete ? undefined : Object.values(evidence.blocked)[0] || 'SERVER_EVIDENCE_UNVERIFIED'};
    _evidenceMetrics.reads += result.pageCount + result.pointReadCount + result.countQueryCount;
    _recordEvidenceAudit({reason:result.reason,club:ctx.clubId,month:ctx.month,readMode:ctx.readMode,
        verifiedMonths:result.verifiedMonths,semanticSources:result.sources.map(s=>s.source),
        pageCount:result.pageCount,pointReadCount:result.pointReadCount,countQueryCount:result.countQueryCount,
        documentCount:result.documentCount,serverConfirmed:result.serverComplete,singleFlight:false});
    return result;
}

export const FinanceService = {

    // ── TRANSACTIONS ────────────────────────────────────────────

    /** Pure transaction plan for an existing caller's cross-domain batch. */
    prepareTransactionMutation(data, reason = 'finance-prepared-transaction', existingRef = null) {
        const { doc } = _sdk();
        const colRef = _colRef();
        if (!colRef || typeof doc !== 'function') throw new Error('[FinanceService] Transaction ref chưa sẵn sàng.');
        const ref = existingRef || doc(colRef);
        const payload = typeof window.canonicalizeTransactionForWrite === 'function'
            ? window.canonicalizeTransactionForWrite(data, reason) : { ...data };
        return { ref, payload, runtimeTx: { id: ref.id, ...payload } };
    },

    /**
     * Thêm một giao dịch mới.
     * @param {Object} data — transaction data (type, description, amount, date, ...)
     * @returns {string} ID của doc vừa tạo
     */
    async addTransaction(data, { examIntent, expectedContext } = {}) {
        if (hasExamPayment(data)) {
            const result = await this.commitAtomicWritePlan({ transactions: [{ data, examIntent }], expectedContext });
            return result.txIds[0];
        }
        const { addDoc } = _sdk();
        const colRef = _colRef();
        if (!colRef) throw new Error('[FinanceService] colRef chưa sẵn sàng');
        const payload = typeof window.canonicalizeTransactionForWrite === 'function'
            ? window.canonicalizeTransactionForWrite(data, 'finance-service-add')
            : data;
        const scope = _projectionScope();
        const docRef = await addDoc(colRef, payload);
        try { _projectCommitted([{ ...payload, id: docRef.id }], [], scope, 'finance-service-add'); }
        catch (error) { console.warn('[FinanceService] local transaction projection failed after commit:', error); try { window.recordRuntimeError?.('finance.local-projection-after-commit', error, { transactionId: docRef.id }); } catch (_) {} }
        return docRef.id;
    },

    async createExpense(data) {
        if (!_expenseValid(data)) throw new Error('[FinanceService] Chi phí không hợp lệ.');
        return this.addTransaction(data);
    },

    async updateExpenseTransaction(original, changes) {
        const id = String(original?.id || '').trim();
        if (!id || id === 'undefined' || id === 'null' || !_expenseValid(original)
            || !changes || !Object.keys(changes).every(k => ['branch', 'description', 'amount', 'date'].includes(k))) {
            throw new Error('[FinanceService] Không thể sửa giao dịch này.');
        }
        const next = { ...original, ...changes };
        if (!_expenseValid(next) || (original.type === 'Chi phí kỳ thi' && next.date.slice(0, 7) !== original.txMonth)) {
            throw new Error('[FinanceService] Nội dung chi phí không hợp lệ.');
        }
        const patch = typeof window.canonicalizeTransactionPatch === 'function'
            ? window.canonicalizeTransactionPatch(changes, original, 'finance-expense-edit') : { ...changes };
        const wirePatch = ordinaryFinancialAmountPatch(patch, original);
        const { doc, updateDoc } = _sdk();
        const scope = _projectionScope();
        await updateDoc(doc(_db(), 'clubs', _clubId(), 'transactions', id), wirePatch);
        try { _projectCommitted([{ ...original, ...wirePatch, id }], [], scope, 'finance-expense-edit'); }
        catch (error) { console.warn('[FinanceService] local expense projection failed after commit:', error); try { window.recordRuntimeError?.('finance.expense-local-projection-after-commit', error, { transactionId: id }); } catch (_) {} }
        return id;
    },

    /**
     * Xóa một giao dịch.
     * @param {string} txId — Firestore transaction doc ID
     */
    async deleteTransaction(txId, { expectedContext = null } = {}) {
        const id = String(txId || '').trim();
        if (!id || id === 'undefined' || id === 'null') throw new Error('[FinanceService] transaction id không hợp lệ');
        if (expectedContext && !_financialWriteContextCurrent(expectedContext)) {
            const error = new Error('[FinanceService] Financial write context stale.');
            error.code = 'finance/write-context-stale';
            throw error;
        }
        const { doc, deleteDoc } = _sdk();
        const clubId = expectedContext?.clubId || _clubId();
        const scope = _projectionScope();
        try {
            await deleteDoc(doc(_db(), 'clubs', clubId, 'transactions', id));
        } catch (error) {
            if (error && (error.code === 'permission-denied' || /insufficient permissions/i.test(error.message || ''))) {
                error.message = '[FinanceService] Tài khoản chưa được Firestore Rules cấp quyền xóa giao dịch: ' + (error.message || 'permission-denied');
            }
            throw error;
        }
        try { _projectCommitted([], [id], scope, 'finance-delete'); }
        catch (error) { console.warn('[FinanceService] committed delete projection failed:', error); }
    },

    async cancelExamPayment({ receiptId, profileId, period, reason } = {}) {
        const context = _examContext();
        const db = window.__store?.db;
        if (!_examCollector(context) || !isExamCancellationLoopback(db)) throw _examError('exam/cancel-held', EXAM_CANCEL_MESSAGE);
        if (!examParticipantKey(receiptId) || !examParticipantKey(profileId) || context.period.periodKey !== period) {
            throw _examError('exam/cancel-context', 'Phiếu hoặc quý thi đã thay đổi.');
        }
        if (!validExamCancellationReason(reason)) throw _examError('exam/cancel-reason', 'Nhập lý do Hủy từ 1 đến 240 ký tự.');
        const key = JSON.stringify([context.key, receiptId]);
        if (examCancellationFlights.has(key)) return examCancellationFlights.get(key);
        const view = this.getExamQuarterView();
        const paid = this.examCancellationCandidate(profileId, view);
        const prior = view?.ledger?.cancelledByProfile?.[profileId];
        const ambiguous = view?.ledger?.byProfile?.[profileId] && prior;
        const record = paid || (view?.cancellationTrial && !view?.retainedEvidence && !ambiguous ? prior : null);
        if (record?.id !== receiptId || record.paymentRevision !== view.coverageRevision) {
            throw _examError('exam/cancel-evidence-required', 'Cần xác minh đầy đủ quý, phiếu gốc và chứng nhận hiện hành.');
        }
        const scope = _monthEvidenceOwner();
        const assertCurrent = () => {
            if (_examContext()?.key !== context.key || window.__store?.db !== db || _monthEvidenceOwner() !== scope) {
                throw _examError('finance/write-context-stale', 'Tài khoản, CLB hoặc quý thi đã thay đổi.');
            }
        };
        const id = { receiptId, profileId, period, revision: record.paymentRevision, amount: record.amount };
        const flight = commitExamCancellation({ sdk: _sdk(), db, context, id, reason: reason.trim(), assertCurrent })
            .then(result => {
                assertCurrent();
                if (_rememberExamCancellation(context, receiptId, period)) {
                    window.requestExamQuarterRefresh?.('exam-cancellation-ack', { refresh: true, afterPending: true, afterCommit: true });
                }
                return result;
            }).finally(() => examCancellationFlights.delete(key));
        examCancellationFlights.set(key, flight);
        return flight;
    },

    /**
     * Tìm tất cả giao dịch học phí của một võ sinh (để tính lại paidUntil).
     * Query TOÀN BỘ lịch sử — không giới hạn tháng.
     *
     * @param {string} studentName — tên võ sinh
     * @returns {Array<{id, data}>}
     */
    async getStudentTuitionTxs(studentName) {
        const { getDocs, query, where, collection } = _sdk();
        const db     = _db();
        const clubId = _clubId();
        const snap   = await getDocs(
            query(
                collection(db, 'clubs', clubId, 'transactions'),
                where('description', '==', studentName)
            )
        );
        const results = [];
        snap.forEach(d => results.push({ id: d.id, data: d.data() }));
        return results;
    },


    /** The shared settings listener supplies a server-confirmed marker for RAM evidence. */
    getVerifiedFinancialMonthStamp(month) {
        const context = _evidenceContext(month);
        return _evidenceContextCurrent(context) ? _verifiedMonthlySettingsStamp(context) : '';
    },

    getCurrentMonthEvidenceForWrite({ month, expectedContext = null } = {}) {
        const ctx = _evidenceContext(month || expectedContext?.month, expectedContext);
        const coverageStamp = _coverageCompleteForContext(ctx);
        const rows = coverageStamp ? window.__store.transactionCoverage.pageEvidence.rows.canonical : [];
        const complete = !!coverageStamp && rows.every(row => !row.financialIntegrityR14);
        return { ok:complete, serverComplete:complete, strictCurrentCoverageComplete:complete,
            contextStillCurrent:_evidenceContextCurrent(ctx), context:ctx, rows:complete ? rows : [],
            verifiedMonths:complete ? [ctx.month] : [], coverageStamp, source:'current-coverage' };
    },

    /** Batched month proof for a single operation. No cross-operation legacy cache. */
    async getCompleteMonthEvidence({ month, months = [month], reason = 'financial-write-evidence',
        expectedContext = null, serverReviewRevision = '' } = {}) {
        const period = [...new Set(months.map(_normalizeMonth))].sort();
        const contexts = period.map(value => _evidenceContext(value, expectedContext));
        const ctx = contexts[0];
        const failure = (code, current, error) => ({ok:false,serverComplete:false,contextStillCurrent:current,
            rows:[],verifiedMonths:[],context:ctx,reason,code,error});
        if (!ctx?.clubId || !ctx.month || !period.length || period.length > 12) return failure('SERVER_EVIDENCE_UNVERIFIED',false);
        const current = () => contexts.every(_evidenceContextCurrent);
        if (!current()) return failure('FINANCE_EVIDENCE_CONTEXT_STALE',false);
        if (period.length === 1 && !serverReviewRevision) {
            const fast = this.getCurrentMonthEvidenceForWrite({month:ctx.month,expectedContext:ctx});
            if (fast.strictCurrentCoverageComplete) return {...fast,reason,source:'strict-current-coverage',pageCount:0};
        }
        const key = JSON.stringify([ctx.clubId,ctx.uid,ctx.generation,ctx.sessionEpoch,ctx.authGeneration,
            ctx.evidenceOwner,contexts.map(c=>[c.month,c.readMode]),serverReviewRevision]);
        const prior = _completeEvidenceFlights.get(key);
        if (prior && prior.db === ctx.evidenceDb) {
            _evidenceMetrics.singleFlightHits++;
            return prior.flight;
        }
        const flight = _readServerCompleteMonth(contexts,reason)
            .catch(err=>failure(current() ? err.code || 'SERVER_EVIDENCE_UNVERIFIED' : 'FINANCE_EVIDENCE_CONTEXT_STALE',current(),err));
        _completeEvidenceFlights.set(key,{db:ctx.evidenceDb,flight});
        try { return await flight; }
        finally { if (_completeEvidenceFlights.get(key)?.flight === flight) _completeEvidenceFlights.delete(key); }
    },

    captureFinancialWriteContext() { return _financialWriteContext(); },
    isFinancialWriteContextCurrent(ctx) { return _financialWriteContextCurrent(ctx); },
    financialWriteContextToken(ctx) { return _financialWriteContextToken(ctx); },
    captureWriteEvidenceContext(month, expectedOperationContext = null) { return _evidenceContext(month, expectedOperationContext); },
    isWriteEvidenceContextCurrent(ctx) { return _evidenceContextCurrent(ctx); },
    getWriteEvidenceMetrics() { return { requests: _evidenceMetrics.requests.map(x => ({ ...x })), singleFlightHits: _evidenceMetrics.singleFlightHits, reads: _evidenceMetrics.reads }; },

    /** Report freshness is separate from the guarded write decision. */
    getExamQuarterView() {
        const context = _examContext();
        if (!context) return null;
        const slot = examQuarterSlot;
        if (slot?.context.key !== context.key) return { period: context.period.periodKey,
            label: examPeriodLabel(context.period.periodKey), state: 'WAITING', canCollect: false };
        const view = slot.view;
        if (view.ledger && !view.accessDenied && view.freshnessState === 'CURRENT'
            && (slot.needsRefresh || Date.now() - view.lastSuccessfulReadAt > EXAM_CACHE_AGE_MS)) {
            return { ...view, state: 'PARTIAL', freshnessState: 'STALE', verifiedComplete: false, retainedEvidence: true };
        }
        return view;
    },

    async loadExamQuarterEvidence({ refresh = false, afterPending = false, afterCommit = false } = {}) {
        const context = _examContext();
        if (!context) {
            examQuarterSlot = null;
            return null;
        }
        const previous = examQuarterSlot?.context.key === context.key ? examQuarterSlot : null;
        if (previous?.flight) {
            // A commit or an invalidated hidden tab needs one pass after the read already in progress.
            if ((refresh && afterPending) || previous.needsRefresh) {
                previous.followupAfterCommit ||= afterCommit || previous.needsRefresh;
                previous.followup ||= previous.flight.then(() => _quarterSlotCurrent(previous)
                    ? this.loadExamQuarterEvidence({ refresh: true, afterCommit: previous.followupAfterCommit })
                    : null);
            }
            return previous.followup || previous.flight;
        }
        if (!refresh && !previous?.needsRefresh && previous?.view.freshnessState === 'CURRENT'
            && Date.now() - previous.view.lastSuccessfulReadAt <= EXAM_CACHE_AGE_MS) return previous.view;
        const slot = { context, view: { period: context.period.periodKey, label: examPeriodLabel(context.period.periodKey),
            contextKey: context.key, state: 'LOADING', freshnessState: 'LOADING', canCollect: false,
            lastSuccessfulReadAt: previous?.view.lastSuccessfulReadAt ?? null, lastAttemptAt: null,
            ledger: previous?.view.ledger || null }, flight: null, lastVerifiedEvidence: previous?.lastVerifiedEvidence, rows: [] };
        examQuarterSlot = slot;

        // Serialize quarter changes for one session. A newly authorized session
        // can load immediately, while the old one cannot publish or start another page.
        const previousRead = examQuarterRead?.scopeKey === context.scopeKey ? examQuarterRead.flight : null;
        const flight = (async () => {
            if (previousRead) await previousRead;
            slot.view.lastAttemptAt = Date.now();
            return _quarterSlotCurrent(slot) ? _loadExamQuarterSlot(slot) : null;
        })().then(evidence => {
            if (!_quarterSlotCurrent(slot) || !evidence) return null;
            const current = evidence.queryComplete && !evidence.readFailure;
            if (current) {
                const before = slot.lastVerifiedEvidence?.ledger?.byProfile;
                for (const row of evidence.ledger.cancellations) {
                    if (before?.[row.profileId]?.id === row.id) _rememberExamCancellation(context, row.id, evidence.period, false);
                }
            }
            if (current) slot.lastVerifiedEvidence = { rows: slot.rows, ledger: evidence.ledger };
            slot.view = { ...evidence, freshnessState: current ? 'CURRENT' : 'INCOMPLETE',
                lastAttemptAt: slot.view.lastAttemptAt,
                lastSuccessfulReadAt: current ? Date.now() : slot.view.lastSuccessfulReadAt };
            return slot.view;
        }).catch(error => {
            if (!_quarterSlotCurrent(slot)) return null;
            const lastVerified = slot.lastVerifiedEvidence;
            slot.rows = lastVerified?.rows || [];
            slot.verifiedSeal = false;
            slot.view = { ...slot.view, state: 'PARTIAL', freshnessState: 'INCOMPLETE', verifiedComplete: false,
                ledger: lastVerified?.ledger || null, retainedEvidence: !!lastVerified, queryComplete: false,
                readFailure: _examReadFailure(error) };
            return slot.view;
        }).finally(() => {
            slot.flight = null;
            if (examQuarterRead?.flight === flight) examQuarterRead = null;
        });
        slot.flight = flight;
        examQuarterRead = { scopeKey: context.scopeKey, flight };
        const retryAfterCommit = afterCommit || previous?.needsRefresh;
        if (!retryAfterCommit) return flight;
        return flight.then(evidence => {
            // An acknowledged payment can outlive a transient fetch failure. Retry once in this owner.
            if (_quarterSlotCurrent(slot) && !slot.followup && EXAM_TRANSIENT_READ_ERRORS.has(evidence?.readFailure)) {
                return this.loadExamQuarterEvidence({ refresh: true });
            }
            return slot.followup || evidence;
        });
    },

    // Read the quarter selected by the report using the same reader as Thi đai.
    // The report's selection never changes the live quarter or its write state.
    async loadExamQuarterForReport(period, assertCurrent) {
        const context = _examContext(period);
        if (!context) return null;
        const current = () => {
            assertCurrent();
            return _examContext(period)?.key === context.key;
        };
        const previous = examQuarterRead?.scopeKey === context.scopeKey ? examQuarterRead.flight : null;
        const live = examQuarterSlot?.context.key === context.key ? examQuarterSlot : null;
        if (live?.flight && previous === live.flight) {
            const view = await previous;
            return current() ? view : null;
        }
        const flight = (async () => {
            if (previous) await previous.catch(() => {});
            return current() ? _loadExamQuarterSlot({ context, rows: [] }, current) : null;
        })().finally(() => {
            if (examQuarterRead?.flight === flight) examQuarterRead = null;
        });
        examQuarterRead = { scopeKey: context.scopeKey, flight };
        return flight;
    },

    refreshExamQuarterProfileProjection() {
        const slot = examQuarterSlot;
        if (slot?.view.freshnessState !== 'CURRENT' || !_quarterSlotCurrent(slot) || !slot.rows.length || slot.needsRefresh) return;
        const fresh = Date.now() - slot.view.lastSuccessfulReadAt <= EXAM_CACHE_AGE_MS;
        const verifiedSeal = fresh && slot.verifiedSeal;
        const ledger = buildExamQuarterLedger(slot.view.period, slot.rows, {
            profiles: window.__store?.profiles, verifiedSeal,
            sealedHistorical: slot.view.coveragePhase === 'sealed-read-only',
        });
        const verifiedComplete = verifiedSeal && slot.view.writeStatus?.coverage?.incomplete !== true && slot.view.queryComplete && !ledger.issues.length && !ledger.duplicates.length;
        if (fresh) slot.lastVerifiedEvidence = { rows: slot.rows, ledger };
        slot.view = { ...slot.view, ledger, verifiedComplete, retainedEvidence: slot.view.retainedEvidence || !fresh,
            state: verifiedComplete ? 'COMPLETE' : 'PARTIAL' };
    },
    examEvidenceAffectedBy(previous, next) {
        const context = _examContext();
        if (!context) return false;
        let observedCancellation = false;
        for (const row of next) {
            const marker = receiptExamCancellation(row);
            if (marker && _rememberExamCancellation(context, row.id, marker.period)
                && marker.period === context.period.periodKey) observedCancellation = true;
        }
        const fingerprint = rows => JSON.stringify(rows.filter(row =>
            (hasExamPayment(row) || row.financialIntegrityR14 || row.examPaidCancelled === true || row.type === 'Chi phí kỳ thi')
            && (!row.examPeriod || row.examPeriod === context.period.periodKey))
            .map(row => [row.id, row.profileId, row.studentId, row.memberId, row.memberID, row.type, row.examAmount,
                row.amount, row.examPeriod, row.date, row.timestamp, row.txMonth, row.branch, row.description, row.studentName,
                row.profileName, row.examTitle, row.examTargetBelt, row.currentBeltAtPayment, row.examEventId,
                row.examPaidCancelled, row.components, row.financialIntegrityR14?.code])
            .sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
        return observedCancellation || fingerprint(previous) !== fingerprint(next);
    },
    getExamCancellationObservation() {
        const owner = _examContext()?.scopeKey;
        return examCancellationObservation.owner === owner ? examCancellationObservation.version : 0;
    },
    isExamCancellationPending(receiptId) {
        const context = _examContext();
        return !!context && examCancellationFlights.has(JSON.stringify([context.key, receiptId]));
    },
    examCancellationCandidate(profileId, view = this.getExamQuarterView()) {
        const context = _examContext();
        const record = view?.ledger?.byProfile?.[profileId];
        return _examCollector(context) && isExamCancellationLoopback(window.__store?.db) && view?.contextKey === context.key
            && view.verifiedComplete && view.cancellationTrial && !view.retainedEvidence && view.coveragePhase === 'active'
            && !view.ledger.cancelledByProfile[profileId] && !examLegacyReviewForProfile(view.writeStatus.coverage, profileId)
            && record?.paymentRevision && record.paymentRevision === view.coverageRevision ? record : null;
    },
    examQuarterForMonth(month) { return quarterFromMonth(month).periodKey; },
    isExamPaymentRecord(row) { return hasExamPayment(row); },
    isExamPaymentCancelled(row) { return row?.examPaidCancelled === true || !!receiptExamCancellation(row); },
    examWriteHoldMessage() { return this.getExamQuarterView()?.writeStatus?.message || EXAM_READ_ONLY_MESSAGE; },
    examUnpaidLabel(profileId, view) {
        if (view?.state === 'LOADING' || view?.state === 'WAITING') return 'Đang tải trạng thái phí';
        if (view?.ledger?.cancelledByProfile?.[profileId]) return 'Đã hủy ghi nhận';
        if (view?.period && _observedExamFinancialReview(view.period, view)) return 'Cần đối soát phiếu thu';
        if (examLegacyReviewForProfile(view?.writeStatus?.coverage, profileId)) return 'Cần đối chiếu phiếu cũ';
        if (view?.verifiedComplete) return 'Chưa đóng phí';
        return 'Chưa ghi nhận đóng phí';
    },
    examCollectionAvailableForProfile(profileId, view = this.getExamQuarterView()) {
        return view?.canCollect === true && !_observedExamFinancialReview(view.period, view)
            && !view.ledger?.cancelledByProfile?.[profileId]
            && !examLegacyReviewForProfile(view.writeStatus?.coverage, profileId);
    },
    examCancellationMessage() { return EXAM_CANCEL_MESSAGE; },

    async resolveExamPaymentForWrite({ studentName: profileId, examTitle, amount, expectedContext } = {}) {
        const context = _examContext();
        const titlePeriod = resolveExamPeriod({ examTitle }, 'PAYMENT');
        const period = titlePeriod.periodKey || context?.period.periodKey;
        const unknown = (code = 'EXAM_QUARTER_WRITE_PENDING_ACTIVATION', message = EXAM_READ_ONLY_MESSAGE) =>
            ({ status: 'UNKNOWN', period, code, message });
        if (!_examCollector(context) || (expectedContext && !_financialWriteContextCurrent(expectedContext))) {
            return unknown('finance/write-context-stale', 'Phiên chưa được xác minh để thu lệ phí thi.');
        }
        if (titlePeriod.reason === 'MALFORMED_EXAM_TITLE') return unknown('exam/invalid-quarter', 'Kiểm tra quý và năm trong nội dung kỳ thi.');
        const view = this.getExamQuarterView();
        const cancelled = () => ({ status: 'CANCELLED', period, code: 'exam/cancelled-claim', message: EXAM_CANCELLED_MESSAGE });
        if (view?.period === period && view.ledger?.cancelledByProfile?.[profileId]) return cancelled();
        if (view?.period === period && view.ledger?.byProfile?.[profileId] && !view.retainedEvidence && view.state !== 'LOADING'
            && !view.cancellationTrial) {
            return { status: 'PAID', period, source: 'verified-quarter-positive' };
        }
        const reviewRequired = () => ({ status: 'REVIEW_REQUIRED', period, code: 'exam/review-required',
            message: 'Có phiếu tài chính liên quan cần đối soát trước khi thu lệ phí thi.' });
        if (_observedExamFinancialReview(period, view)) return reviewRequired();
        const profile = _examProfile(profileId);
        if (!profile || !Number.isSafeInteger(amount) || amount <= 0) {
            return unknown('exam/invalid-payment', 'Kiểm tra hồ sơ đang tập và số tiền lệ phí thi.');
        }
        const intentContext = { ...context, contextKey: context.key, period, profileId, branch: profile.branch, belt: profile.belt, amount };
        const stillCurrent = () => _currentExamIntent(intentContext);
        const stale = () => unknown('finance/write-context-stale', 'Phiên hoặc hồ sơ đã thay đổi. Vui lòng mở lại khoản thu.');
        const authority = await _readExamWriteStatus(context, period, view);
        if (!stillCurrent()) return stale();
        const coverage = authority.coverage;
        if (authority.code === 'exam/review-required' || examLegacyReviewForProfile(coverage, profileId)) {
            return { status: 'REVIEW_REQUIRED', period, code: 'exam/review-required',
                message: authority.message || 'Phiếu cũ của hồ sơ cần được đối soát trước khi thu.' };
        }
        if (authority.code !== 'exam/open' || coverage?.phase !== 'active') return unknown(authority.code, authority.message);
        try {
            const claim = await _sdk().getDocFromServer(_claimRef(context, period, profileId));
            if (!stillCurrent()) return stale();
            if (!_verifiedSnapshot(claim)) return unknown('exam/claim-unverified', 'Chưa xác minh được phiếu lệ phí thi từ máy chủ.');
            if (claim.exists()) {
                const record = claim.data();
                if (Object.hasOwn(record, EXAM_CANCELLATION_FIELD)) {
                    return claimExamCancellation(record, period, profileId) ? cancelled() : reviewRequired();
                }
                const confirmed = record.verifiedR14 === coverage.revision || (record.origin === 'payment' && record.authorityRevision === coverage.revision);
                return confirmed ? { status: 'PAID', period, source: 'quarter-claim' }
                    : { status: 'REVIEW_REQUIRED', period, code: 'exam/review-required', message: 'Phiếu cũ của hồ sơ cần được đối soát trước khi thu.' };
            }
            if (_observedExamFinancialReview(period, this.getExamQuarterView())) return reviewRequired();
            const intent = Object.freeze({ ...intentContext, revision: coverage.revision });
            return { status: 'VERIFIED_UNPAID', period, intent };
        } catch (error) {
            if (!stillCurrent()) return stale();
            if (String(error?.code || '').startsWith('exam/')) return unknown(error.code, error.message);
            if (error?.code === 'permission-denied') return unknown('exam/rules-required', 'Firebase chưa cấp quyền xác minh phiếu lệ phí.');
            return unknown('exam/claim-unverified', 'Chưa xác minh được phiếu lệ phí thi từ máy chủ.');
        }
    },

    async requireExamUnpaidForWrite(args = {}) {
        const decision = await this.resolveExamPaymentForWrite(args);
        if (decision.status !== 'PAID' && decision.status !== 'VERIFIED_UNPAID') throw _examError(decision.code, decision.message);
        return decision;
    },

    stageExamReceipt(batch, ref, data, intent) {
        if (!intent) throw _examError();
        if (!_currentExamIntent(intent)) throw _examError('finance/write-context-stale', 'Phiên hoặc hồ sơ đã thay đổi. Vui lòng mở lại khoản thu.');
        // The intent used a confirmed server snapshot. Rules recheck its revision at commit.
        if (!intent.revision || data.profileId !== intent.profileId) throw _examError();
        const fee = data.type === 'Lệ phí thi' ? data.amount : data.examAmount;
        const payload = { ...data, examAmount: fee, examPeriod: intent.period, examWriteRevision: intent.revision };
        const ledger = buildExamQuarterLedger(intent.period, [{ ...payload, id: ref.id }], {
            profiles: window.__store?.profiles, verifiedSeal: true,
        });
        if (fee !== intent.amount || ledger.byProfile[intent.profileId]?.amount !== fee) {
            throw _examError('exam/payment-changed', 'Quý thi hoặc lệ phí đã thay đổi. Vui lòng kiểm tra lại khoản thu.');
        }
        batch.set(ref, payload);
        batch.set(_claimRef(intent, intent.period, intent.profileId), { receiptId: ref.id, amount: fee, origin: 'payment', authorityRevision: intent.revision });
        return payload;
    },

    async examCommitError(error, intent) {
        if (!intent || !_currentExamIntent(intent) || !['permission-denied', 'aborted', 'unavailable', 'deadline-exceeded'].includes(error?.code)) return error;
        try {
            const claim = await _sdk().getDocFromServer(_claimRef(intent, intent.period, intent.profileId));
            if (_currentExamIntent(intent) && _verifiedSnapshot(claim) && claim.exists()) {
                const data = claim.data();
                if (Object.hasOwn(data, EXAM_CANCELLATION_FIELD)) {
                    return claimExamCancellation(data, intent.period, intent.profileId)
                        ? _examError('exam/cancelled-claim', EXAM_CANCELLED_MESSAGE)
                        : _examError('exam/review-required', 'Dấu vết Hủy cần đối soát.');
                }
                return _examError('exam/already-paid', EXAM_ALREADY_PAID);
            }
        } catch (_) { /* Keep the original write failure. */ }
        return error;
    },

    refreshExamAfterCollection(intent) {
        if (!intent || !_financialWriteContextCurrent(intent)) return;
        if (examQuarterSlot?.context.scopeKey === intent.scopeKey && examQuarterSlot.context.period.periodKey === intent.period) {
            examQuarterSlot.needsRefresh = true;
        }
        if (_examContext()?.period.periodKey === intent.period) {
            window.requestExamQuarterRefresh?.('exam-collection-ack', { refresh: true, afterPending: true, afterCommit: true });
        }
    },

    // ── PAGINATION (Phase 3.2A) ─────────────────────────────────

    /**
     * Lấy một trang giao dịch theo cursor pagination.
     *
     * Strategy:
     *   - Order by timestamp desc (giao dịch mới nhất trước)
     *   - Filter by month (txMonth == monthStr) hoặc date range nếu cần
     *   - Fetch pageSize + 1 để detect hasNext
     *   - Cursor: startAfter(lastVisible) for next, startAt(cursor) for prev
     *
     * NOTE: Vì đã filter by txMonth (string), Firestore cần index:
     *   txMonth ASC + timestamp DESC (composite index — xem FIRESTORE_INDEXES.md)
     *   Nếu chưa có index, query fallback về getDocs không có orderBy.
     *
     * @param {Object} options
     * @param {number}                options.pageSize  — docs per page (default 50)
     * @param {DocumentSnapshot|null} options.cursor    — cursor doc snapshot
     * @param {'first'|'next'|'prev'} options.direction — navigation direction
     * @param {string}                options.monthStr  — YYYY-MM (filter by txMonth)
     * @param {string}                options.search    — filter by description (client-side after fetch)
     * @returns {QuerySnapshot} raw snapshot để processPage() xử lý
     */
    async getTransactionsPage({
        pageSize  = 50,
        cursor    = null,
        direction = 'first',
        monthStr  = '',
        search    = '',
        monthState = null,
    } = {}) {
        // Phase 4K-4F: First page with monthStr → use inclusive query (txMonth + date + packageMonths)
        // to capture gói nhiều tháng where selectedMonth is a middle month
        if (monthStr) {
            const result = await this.getTransactionsForMonthInclusive({
                pageSize, monthStr, search,
                state: direction === 'next' ? monthState : null,
            });
            return result;
        }

        const { getDocs, query, collection, orderBy, limit, startAfter, startAt, where } = _sdk();
        const db     = _db();
        const clubId = _clubId();
        const colRef = collection(db, 'clubs', clubId, 'transactions');

        const constraints = [];

        // Filter by month
        if (monthStr) {
            constraints.push(where('txMonth', '==', monthStr));
        }

        // Order by timestamp descending (mới nhất trước)
        constraints.push(orderBy('timestamp', 'desc'));

        // Cursor navigation
        if (cursor && direction === 'next') {
            constraints.push(startAfter(cursor));
        } else if (cursor && direction === 'prev') {
            constraints.push(startAt(cursor));
        }

        constraints.push(limit(pageSize + 1)); // +1 để detect hasNext

        return getDocs(query(colRef, ...constraints));
    },

    /**
     * Phase 4K-4F — Inclusive month query: merges txMonth + date range + packageMonths array-contains.
     * Dùng cho first page khi chọn tháng, để không bỏ sót giao dịch gói nhiều tháng ở tháng giữa.
     *
     * @param {Object} options
     * @param {number} options.pageSize
     * @param {string} options.monthStr — YYYY-MM
     * @param {string} options.search
     * @returns {{ docs, _mergedItems, _source }}
     */
    async getTransactionsForMonthInclusive({
        pageSize = 50,
        monthStr = '',
        search   = '',
        state    = null,
    } = {}) {
        const sdk = _sdk();
        const { getDocs, query, collection, where, limit, startAfter } = sdk;
        const db     = _db();
        const clubId = _clubId();
        const colRef = collection(db, 'clubs', clubId, 'transactions');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthStr) || !startAfter || !Number.isInteger(pageSize) || pageSize < 1) {
            throw new Error('[FinanceService] Không thể đọc đủ giao dịch tháng: query không hợp lệ.');
        }
        const start = monthStr + '-01';
        const end   = monthStr + '-31';
        const key = JSON.stringify([_projectionScope(), monthStr, search, pageSize]);
        const previous = state && state.key === key ? state : null;
        // Per-source cursors and fetched buffers belong to this FinanceService query.
        // Copy before I/O so a rejected branch never corrupts the last good page.
        const branches = previous ? previous.branches.map(b => ({ ...b }))
            : [{ cursor: null, done: false }, { cursor: null, done: false }, { cursor: null, done: false }];
        const builders = [
            c => query(colRef, _ledgerOrPaymentMonth(sdk, monthStr), ...(c ? [startAfter(c)] : []), limit(pageSize)),
            c => query(colRef, where('date', '>=', start), where('date', '<=', end), ...(c ? [startAfter(c)] : []), limit(pageSize)),
            c => query(colRef, sdk.or(where('packageMonths', 'array-contains', monthStr), where('accountingMonths', 'array-contains', monthStr)), ...(c ? [startAfter(c)] : []), limit(pageSize)),
        ];
        const snaps = await Promise.all(branches.map((b, i) => b.done ? null : getDocs(builders[i](b.cursor))));
        if (key !== JSON.stringify([_projectionScope(), monthStr, search, pageSize])) {
            throw Object.assign(new Error('Phiên đọc giao dịch đã thay đổi.'), { code: 'reports/stale-context' });
        }
        const confirmed = snaps.every(snap => !snap || isServerConfirmedSnapshot(snap));
        const map = new Map(previous ? previous.items.map(t => [t.id, t]) : []);
        snaps.forEach((snap, i) => {
            if (!snap) return;
            if (!Array.isArray(snap.docs)) throw new Error('[FinanceService] Trang giao dịch không hợp lệ.');
            snap.docs.forEach(d => map.set(d.id, { ...d.data(), id: d.id, _docSnap: d }));
            // Keep this page as a preview; an unverified response cannot
            // consume the cursor or certify that the source ended.
            if (!isServerConfirmedSnapshot(snap)) return;
            branches[i].done = snap.docs.length < pageSize;
            if (snap.docs.length) branches[i].cursor = snap.docs[snap.docs.length - 1];
        });

        let arr = Array.from(map.values())
            .filter(t => {
                const receiptMonths = getFinancialReceiptMonths(t);
                if (receiptMonths) return receiptMonths.includes(monthStr);
                return typeof window.txMatchesSelectedMonth !== 'function' || window.txMatchesSelectedMonth(t, monthStr);
            })
            .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0) || String(a.id).localeCompare(String(b.id)));

        if (search) {
            const q = typeof window.normalizeVNForSearch === 'function'
                ? window.normalizeVNForSearch(search)
                : String(search).toLowerCase();
            arr = arr.filter(t => {
                const blob = typeof window.getTransactionSearchBlob === 'function'
                    ? window.getTransactionSearchBlob(t)
                    : String([t.description, t.type, t.branch, t.txMonth, t.paymentMonth,
                               (t.packageMonths || []).join(',')].join(' ')).toLowerCase();
                return blob.includes(q);
            });
        }

        // Until all three streams end, rows are explicitly a preview. The
        // complete timestamp order is authoritative only after the last page.
        const _mergedItems = arr;
        const docs = arr.slice(0, pageSize + 1).map(t => t._docSnap || {
            id: t.id,
            data: () => t,
        });

        return {
            docs, _mergedItems, _source: 'inclusive-month',
            _hasMore: branches.some(b => !b.done),
            _complete: confirmed && branches.every(b => b.done),
            _serverConfirmed: confirmed,
            _monthState: confirmed ? { key, branches, items: Array.from(map.values()) } : previous,
        };
    },

    /**
     * Lấy trang giao dịch theo date range (dùng cho export hoặc fallback).
     * Đây là getTransactionsPage cho query "byDate" thay vì "byTxMonth".
     *
     * @param {Object} options
     * @param {number}  options.pageSize  — docs per page
     * @param {DocumentSnapshot|null} options.cursor
     * @param {'first'|'next'|'prev'} options.direction
     * @param {string}  options.startDate — YYYY-MM-DD
     * @param {string}  options.endDate   — YYYY-MM-DD
     * @returns {QuerySnapshot}
     */
    async getTransactionsByDatePage({
        pageSize  = 50,
        cursor    = null,
        direction = 'first',
        startDate = '',
        endDate   = '',
    } = {}) {
        const { getDocs, query, collection, orderBy, limit, startAfter, startAt, where } = _sdk();
        const db     = _db();
        const clubId = _clubId();
        const colRef = collection(db, 'clubs', clubId, 'transactions');

        const constraints = [];

        if (startDate && endDate) {
            constraints.push(where('date', '>=', startDate));
            constraints.push(where('date', '<=', endDate));
            constraints.push(orderBy('date', 'desc'));
        } else {
            constraints.push(orderBy('timestamp', 'desc'));
        }

        if (cursor && direction === 'next') {
            constraints.push(startAfter(cursor));
        } else if (cursor && direction === 'prev') {
            constraints.push(startAt(cursor));
        }

        constraints.push(limit(pageSize + 1));

        return getDocs(query(colRef, ...constraints));
    },

    /**
     * H8R2 — Commit one logical financial write plan atomically.
     * This is an extension of the EXISTING FinanceService writer authority,
     * not a second writer. Primary transaction/profile writes share one batch.
     * Secondary audit/telemetry stays outside this commit.
     *
     * plan.transactions: [{ id?, data }]
     * plan.profileUpdates: [{ studentName, data }]
     */
    async commitAtomicWritePlan(plan = {}) {
        const { writeBatch, doc, collection } = _sdk();
        const db = _db(), expectedContext = plan.expectedContext || null;
        if (expectedContext && !_financialWriteContextCurrent(expectedContext)) {
            const error = new Error('Financial write context đã thay đổi.'); error.code = 'finance/write-context-stale'; throw error;
        }
        const clubId = expectedContext ? expectedContext.clubId : _clubId();
        const scope = _projectionScope();
        if (typeof writeBatch !== 'function' || typeof doc !== 'function') {
            throw new Error('[FinanceService] Firestore atomic batch chưa sẵn sàng.');
        }
        const transactions = Array.isArray(plan.transactions) ? plan.transactions : [];
        const examEntries = transactions.filter(item => hasExamPayment(item.data));
        const profileUpdates = Array.isArray(plan.profileUpdates) ? plan.profileUpdates : [];
        const operationCount = transactions.length + profileUpdates.length + examEntries.length;
        const SAFE_LIMIT = 400;
        if (operationCount <= 0) return { committed: 0, txIds: [] };
        if (operationCount > SAFE_LIMIT) {
            const error = new Error('Thao tác vượt giới hạn an toàn, chưa có dữ liệu nào được ghi.');
            error.code = 'finance/atomic-plan-too-large';
            error.operationCount = operationCount;
            error.safeLimit = SAFE_LIMIT;
            throw error;
        }

        if (expectedContext && !_financialWriteContextCurrent(expectedContext)) {
            const error = new Error('Financial write context đã thay đổi.'); error.code = 'finance/write-context-stale'; throw error;
        }
        const batch = writeBatch(db);
        const txCol = collection(db, 'clubs', clubId, 'transactions');
        const txIds = [];
        const runtimeRows = [];
        transactions.forEach((entry) => {
            const input = entry && typeof entry === 'object' ? entry : {};
            const ref = input.id
                ? doc(db, 'clubs', clubId, 'transactions', String(input.id))
                : doc(txCol);
            let payload = typeof window.canonicalizeTransactionForWrite === 'function'
                ? window.canonicalizeTransactionForWrite(input.data || {}, input.reason || 'finance-service-atomic-plan')
                : (input.data || {});
            if (hasExamPayment(payload)) payload = this.stageExamReceipt(batch, ref, payload, input.examIntent);
            else batch.set(ref, payload);
            txIds.push(ref.id);
            runtimeRows.push({ ...payload, id: ref.id });
        });
        profileUpdates.forEach((entry) => {
            const name = String(entry?.studentName || '').trim();
            if (!name) throw new Error('[FinanceService] Atomic plan thiếu profileKey.');
            batch.update(doc(db, 'clubs', clubId, 'profiles', name), entry.data || {});
        });

        try { await batch.commit(); }
        catch (error) { throw examEntries.length === 1 ? await this.examCommitError(error, examEntries[0].examIntent) : error; }
        _projectCommitted(runtimeRows, [], scope, 'finance-service-atomic-plan');
        for (const entry of examEntries) this.refreshExamAfterCollection(entry.examIntent);
        return { committed: operationCount, txIds, primaryCommitted: true, commitClubId: clubId,
            postCommitContextCurrent: expectedContext ? _financialWriteContextCurrent(expectedContext) : true };
    },

    // ── PROFILES (payment fields only) ──────────────────────────

    /**
     * Cập nhật paidUntil + paidMonths sau khi thu học phí.
     * Chỉ ghi các fields thanh toán — KHÔNG ghi đè belt/branch/status.
     *
     * @param {string} studentName — doc ID
     * @param {Object} data        — { paidUntil, paidMonths: arrayUnion(...) }
     */
    async updateStudentPayment(studentName, data) {
        const { doc, updateDoc } = _sdk();
        await updateDoc(
            doc(_db(), 'clubs', _clubId(), 'profiles', studentName),
            data
        );
    },

    /**
     * updateDoc generic cho profile (dùng cho processCombo).
     * @param {string} studentName
     * @param {Object} data
     */
    async patchProfile(studentName, data) {
        const { doc, updateDoc } = _sdk();
        await updateDoc(
            doc(_db(), 'clubs', _clubId(), 'profiles', studentName),
            data
        );
    },

    // ── FEE AUDIT ───────────────────────────────────────────────

    /**
     * Ghi một bản ghi audit log thu tiền.
     * Không throw nếu lỗi — audit log không được chặn luồng chính.
     *
     * @param {Object} data — { studentId, amount, date, type, month, months, by }
     */
    async addFeeAudit(data) {
        const { addDoc, collection } = _sdk();
        const db     = _db();
        const clubId = _clubId();
        // Không await ở đây — caller quyết định
        return addDoc(collection(db, 'clubs', clubId, 'fee_audit'), data);
    },

    /**
     * Ghi audit log, swallow error (không chặn luồng chính).
     * Helper tiện lợi cho quickPay, processCombo, saveTx.
     */
    async addFeeAuditSilent(data) {
        try {
            const ref = await this.addFeeAudit(data);
            return { ok: true, id: String(ref?.id || '') };
        } catch (error) {
            const details = { classification: 'fee-audit-write-failed', secondaryWrite: true, reconciliationNeeded: true, canonicalPaymentPreserved: true };
            console.warn('[FinanceService]', details.classification, details, error || '');
            try { window.recordRuntimeError?.('secondary-consistency:' + details.classification, error || new Error(details.classification), details); } catch (_) {}
            return { ok: false, error };
        }
    },

    // ── REPORTING QUERIES (executeExcelExport) ──────────────────

    /**
     * Query transactions theo khoảng ngày thực tế (date field).
     * @param {string} startStr — YYYY-MM-DD
     * @param {string} endStr   — YYYY-MM-DD
     * @returns {Array<{id, data}>}
     */
    async queryTxByDateRange(startStr, endStr) {
        const { getDocs, query, where, limit } = _sdk(); // [3.3E]
        const colRef = _colRef();
        if (!colRef) return [];
        const snap = await getDocs(
            query(colRef, where('date', '>=', startStr), where('date', '<=', endStr), limit(2000)) // [3.3E] Excel/report export — high limit for full period
        );
        const results = [];
        snap.forEach(d => results.push({ id: d.id, ...d.data() }));
        return results;
    },

    /**
     * Query transactions theo txMonth range (bắt bù tháng cũ).
     * @param {string} startM — YYYY-MM
     * @param {string} endM   — YYYY-MM
     * @returns {Array<{id, data}>}
     */
    async queryTxByTxMonthRange(startM, endM) {
        const { getDocs, query, where, limit } = _sdk(); // [3.3E]
        const colRef = _colRef();
        if (!colRef) return [];
        const snap = await getDocs(
            query(colRef, where('txMonth', '>=', startM), where('txMonth', '<=', endM), limit(2000)) // [3.3E] Excel txMonth range
        );
        const results = [];
        snap.forEach(d => results.push({ id: d.id, ...d.data() }));
        return results;
    },

    /**
     * Phase 4K-4F — Query transactions có packageMonths chứa một trong các tháng.
     * Dùng cho export/report để không bỏ sót tháng giữa gói học phí.
     *
     * @param {string[]} months — array of YYYY-MM strings
     * @returns {Array<{id, ...data}>}
     */
    async queryTxByPackageMonths(months = [], { assertCurrent } = {}) {
        const { query, where, limit, startAfter } = _sdk();
        const colRef = _colRef();
        const scope = [...new Set(months)];
        if (!colRef || !scope.length || scope.length > 30 || !startAfter) {
            throw new Error('[FinanceService] Không thể đọc đủ packageMonths.');
        }
        return fetchAllMatchingDocs({
            baseQueryBuilder: cursor => query(colRef, where('packageMonths', 'array-contains-any', scope),
                ...(cursor ? [startAfter(cursor)] : []), limit(500)),
            metricsKey: 'report-transactions:package-months',
            assertCurrent,
            maxPages: 10,
        });
    },

    /**
     * Query inventory theo khoảng ngày.
     * @param {string} startStr — YYYY-MM-DD
     * @param {string} endStr   — YYYY-MM-DD
     * @returns {Array<{id, data}>}
     */
    async queryInvByDateRange(startStr, endStr) {
        const { getDocs, query, where, limit } = _sdk(); // [3.3E]
        const invRef = (window.__store || {}).invRef;
        if (!invRef) return [];
        const snap = await getDocs(
            query(invRef, where('date', '>=', startStr), where('date', '<=', endStr), limit(1000)) // [3.3E] inventory date range
        );
        const results = [];
        snap.forEach(d => results.push({ id: d.id, ...d.data() }));
        return results;
    },

    // ── INVENTORY (liên quan finance) ───────────────────────────

    /**
     * Xóa bản ghi kho liên kết khi xóa transaction.
     * @param {string} invId — inventory doc ID
     */
    async deleteRelatedInventory(invId) {
        return InventoryService.deleteItem(invId, { reason: 'finance-delete-related-inventory' });
    },

    /**
     * Cập nhật profile sau khi xóa transaction học phí:
     * ghi paidUntil mới + arrayRemove các tháng đã xóa.
     * @param {string}   studentName   — doc ID trong profiles
     * @param {string}   newPaidUntil  — YYYY-MM hoặc ''
     * @param {string[]} deletedMonths — mảng YYYY-MM cần xóa khỏi paidMonths
     */
    async updateProfileAfterTxDelete(studentName, newPaidUntil, deletedMonths, { expectedContext = null } = {}) {
        if (expectedContext && !_financialWriteContextCurrent(expectedContext)) {
            const error = new Error('[FinanceService] Financial write context stale.');
            error.code = 'finance/write-context-stale';
            throw error;
        }
        const { doc, updateDoc, arrayRemove } = _sdk();
        const clubId = expectedContext?.clubId || _clubId();
        const profileUpdate = { paidUntil: newPaidUntil };
        if (deletedMonths.length > 0) {
            profileUpdate.paidMonths = arrayRemove(...deletedMonths);
        }
        await updateDoc(
            doc(_db(), 'clubs', clubId, 'profiles', studentName),
            profileUpdate
        );
    },

    /**
     * Trả về Firebase arrayUnion FieldValue (dùng trong quickPay, processCombo, saveTx).
     * Cho phép module gọi FinanceService._arrayUnion(...months).
     * @param  {...string} items
     * @returns {FieldValue}
     */
    _arrayUnion(...items) { return (window._fb_init || {}).arrayUnion(...items); },
};
