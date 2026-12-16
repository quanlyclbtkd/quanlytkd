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

import { InventoryService } from "./inventory.service.js?v=a9r18-r13a16-tuition-delete-stock-rules-20261216";
import { getLocalToday } from "../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h";

import { examPeriodLabel, examPeriodSearchTerms, isExamPeriod, quarterFromMonth, resolveExamPeriod } from "../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { buildExamQuarterLedger, hasExamPayment } from "../core/examQuarterLedger.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";
import { accountingComponents, decodeFinancialDocument, encodeFinancialDocument, getDashboardDisplayAccountingProjection, getFinancialComponentAmountForMonth, ordinaryFinancialAmountPatch } from "../core/examFinancialDocument.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";
import { computeMonthlyFinanceHistory } from "../utils/monthlyHelpers.js?v=a9r18-r13a14r3-admission-history-completion-20261216";
import { examParticipantKey } from '../core/examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';

import { fetchAllMatchingDocs, isServerConfirmedSnapshot, getVerifiedFinancialMonthStamp, getFinancialReceiptMonths, readConfirmedServerSnapshot,
    readFinancialMonthEvidence, financialReadDiagnostic, readWithDeadline } from "../firebase/paginatedQuery.js?v=a9r18-r13a11-dashboard-legacy-mixed-recovery-20261215";
import { examCollectionStatus, examLegacyReviewForProfile } from "../core/examCollectionAuthority.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";
import { EXAM_CANCELLED_MESSAGE, EXAM_CANCELLATION_FIELD, EXAM_CANCELLATION_TRIAL, EXAM_EXPORT_RELEASE,
    EXAM_EXPORT_CHECKPOINT_ID, EXAM_EXPORT_CHECKPOINT_SCHEMA, EXAM_LEGACY_CANCELLATION_REVISION, claimExamCancellation,
    matchingExamCancellation, receiptExamCancellation, validExamCancellationReason } from "../core/examCancellation.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";
import { commitExamCancellation } from "./examCancellationTransaction.js?v=a9r18-r13a11-dashboard-legacy-mixed-recovery-20261215";

function _sdk()    { return window._fb_init || {}; }
function _db()     { const db = (window.__store || {}).db; if (!db) throw new Error('[FinanceService] db chưa sẵn sàng'); return db; }
function _clubId() { const id = (window.__store || {}).clubId; if (!id) throw new Error('[FinanceService] clubId chưa sẵn sàng'); return id; }
function _colRef() { return (window.__store || {}).colRef; }
function _projectionScope() {
    const st = window.__store || {};
    return [st.clubId || '', st.auth?.currentUser?.uid || st.currentUser?.uid || '', window.userRole || st.userRole || '', Number(window.__verifiedAuthContextState?.generation || 0)].join('|');
}
const _pendingReceiptEdits = new Map();
const _receiptEditKey = id => JSON.stringify([_projectionScope(), id]);
function _trackReceiptEdit(id) {
    const key = _receiptEditKey(id);
    _pendingReceiptEdits.set(key, (_pendingReceiptEdits.get(key) || 0) + 1);
    return committed => {
        const remaining = _pendingReceiptEdits.get(key) - 1;
        if (remaining) _pendingReceiptEdits.set(key, remaining);
        else {
            _pendingReceiptEdits.delete(key);
            if (committed && _receiptEditKey(id) === key) window.syncClubStatsCache?.notifyReceiptEditAcknowledged?.();
        }
    };
}
function _financialWriteContext() {
    const st = window.__store || {}, auth = window.__verifiedAuthContextState || {};
    return Object.freeze({
        clubId: String(st.clubId || window.currentClubId || '').trim(),
        uid: String(auth.uid || st.auth?.currentUser?.uid || st.currentUser?.uid || window.currentUser?.uid || '').trim(),
        role: String(auth.role || window.userRole || st.userRole || '').trim().toLowerCase(),
        // generation is diagnostic only. It changes on same-principal revalidation and
        // must not invalidate an in-flight financial action by itself.
        generation: Number(auth.generation || 0), sessionEpoch: Number(auth.sessionEpoch || 0), authGeneration: Number(auth.authGeneration || 0),
    });
}
function _financialWriteContextCurrent(ctx) {
    if (!ctx || !ctx.clubId || !ctx.uid) return false;
    const now = _financialWriteContext(), auth = window.__verifiedAuthContextState || {};
    const firebaseUid = String(window.__store?.auth?.currentUser?.uid || window.__store?.currentUser?.uid || auth.uid || '').trim();
    // Financial authority follows the verified principal, not auth.generation. The latter
    // increments during harmless same-user/server revalidation and previously caused
    // FINANCE_EVIDENCE_CONTEXT_STALE in QuickPay and Thu gộp while nothing actually changed.
    return auth.ready === true && firebaseUid === ctx.uid
        && now.clubId === ctx.clubId && now.uid === ctx.uid
        && (!ctx.role || now.role === ctx.role);
}
function _financialWriteContextToken(ctx) {
    const c = ctx || _financialWriteContext();
    return [c.clubId || '', c.uid || '', c.role || ''].join('|');
}
// An SDK request stays owned until it settles, even if a caller's deadline expires.
const _directTuitionReadFlights = new WeakMap();
const _tuitionReadDiagnostics = [];
const _receiptLaneLimit = 201;
const _receiptUnionLimit = 401;
const TUITION_DIRECT_SOFT_SLOW_MS = 8000;
const TUITION_DIRECT_HARD_DEADLINE_MS = 30000;
const TUITION_RECEIPT_PREFLIGHT_TTL_MS = 10000;
const _tuitionReceiptPreflights = new Map();
const _tuitionReceiptPreflightMetrics = { started:0, used:0, cancelledModal:0, expired:0, contextRejected:0, slowEvents:0, hardTimeouts:0 };
const _tuitionReceiptObservations = new Map();
const _tuitionNow = () => Number(globalThis.performance?.now?.() ?? Date.now());
function _emitTuitionDirectStatus(payload = {}) {
    try { window.onTuitionDirectReadStatus?.(Object.freeze({ ...payload })); } catch (_) {}
}
function _tuitionPreflightKey(context, { studentName = '', profileId = '', branch = '' } = {}) {
    const c = context || _financialWriteContext();
    return JSON.stringify([c.clubId || '', c.uid || '', c.sessionEpoch || 0, c.authGeneration || 0,
        c.generation || 0, String(studentName || '').trim(), String(profileId || '').trim(), String(branch || '').trim(), _financialWriteContextToken(c)]);
}
function _tuitionObservationKey(context, { studentName = '', profileId = '' } = {}) {
    const c = context || _financialWriteContext();
    return JSON.stringify([c.clubId || '', c.uid || '', String(studentName || '').trim(), String(profileId || '').trim()]);
}
function _tuitionReceiptObservationFor(context, identity = {}) {
    return Number(_tuitionReceiptObservations.get(_tuitionObservationKey(context, identity)) || 0);
}
function _invalidateTuitionReceiptPreflights(predicate = () => true, reason = 'invalidated') {
    for (const [key, entry] of _tuitionReceiptPreflights) {
        if (!predicate(entry)) continue;
        _tuitionReceiptPreflights.delete(key);
        entry.invalidated = reason;
    }
}

function _directTuitionError(code, diagnostic) {
    return Object.assign(new Error('Chưa xác minh được dữ liệu học phí từ máy chủ.'), {
        code, diagnostic: { ...diagnostic, sdkCode: code },
    });
}

function _directTuitionScope(context, name) {
    const db = window.__store?.db;
    const { sessionEpoch, authGeneration, role } = _financialWriteContext();
    const key = JSON.stringify([context.clubId, context.uid, role, sessionEpoch, authGeneration, name]);
    const assertCurrent = () => {
        const current = _financialWriteContext();
        if (!name || !db || window.__store?.db !== db || (context.db && context.db !== db)
            || !_financialWriteContextCurrent(context)
            || current.role !== role || current.sessionEpoch !== sessionEpoch
            || current.authGeneration !== authGeneration
            || (context.sessionEpoch !== undefined && context.sessionEpoch !== sessionEpoch)
            || (context.authGeneration !== undefined && context.authGeneration !== authGeneration)) {
            throw Object.assign(new Error('Phiên học phí đã thay đổi.'), { code: 'finance/write-context-stale' });
        }
    };
    assertCurrent();
    return { db, key, assertCurrent };
}

function _waitDirectTuitionOwner(promise, entry, assertCurrent, diagnostic, { timeoutCode = 'finance/read-timeout', emitSlow = true } = {}) {
    const now = _tuitionNow();
    if (entry.hardTimedOut && entry.rawSettled !== true) {
        const code = timeoutCode === 'finance/read-timeout' ? 'finance/previous-read-pending' : timeoutCode;
        throw _directTuitionError(code, { ...diagnostic, hardDeadlineAt:entry.hardDeadlineAt, ownerStartedAt:entry.startedAt });
    }
    return new Promise((resolve, reject) => {
        let done = false, slowTimer = null, hardTimer = null;
        const finish = (fn, value) => {
            if (done) return;
            done = true;
            if (slowTimer) clearTimeout(slowTimer);
            if (hardTimer) clearTimeout(hardTimer);
            try { assertCurrent(); } catch (error) { reject(error); return; }
            fn(value);
        };
        const emitSlowState = () => {
            if (done || entry.rawSettled === true) return;
            diagnostic.softSlow = true;
            if (!entry.slowEmitted) {
                entry.slowEmitted = true;
                _tuitionReceiptPreflightMetrics.slowEvents++;
            }
            if (emitSlow) _emitTuitionDirectStatus({ stage:entry.step, state:'slow', startedAt:entry.startedAt,
                hardDeadlineAt:entry.hardDeadlineAt, message:'Máy chủ đang phản hồi chậm. Hệ thống vẫn đang xác minh; không cần bấm Thu lại.' });
        };
        const slowDelay = entry.slowAt - now;
        if (slowDelay <= 0) emitSlowState();
        else slowTimer = setTimeout(emitSlowState, slowDelay);
        const hardDelay = entry.hardDeadlineAt - now;
        if (hardDelay <= 0) {
            entry.hardTimedOut = true;
            _tuitionReceiptPreflightMetrics.hardTimeouts++;
            reject(_directTuitionError(timeoutCode, { ...diagnostic, ownerStartedAt:entry.startedAt,
                hardDeadlineAt:entry.hardDeadlineAt, hardDeadlineMs:TUITION_DIRECT_HARD_DEADLINE_MS }));
            return;
        }
        hardTimer = setTimeout(() => {
            if (done || entry.rawSettled === true) return;
            done = true;
            entry.hardTimedOut = true;
            _tuitionReceiptPreflightMetrics.hardTimeouts++;
            if (slowTimer) clearTimeout(slowTimer);
            _emitTuitionDirectStatus({ stage:entry.step, state:'hard-timeout', startedAt:entry.startedAt,
                hardDeadlineAt:entry.hardDeadlineAt, message:'Máy chủ chưa hoàn tất xác minh học phí. Không có khoản thu nào được ghi.' });
            reject(_directTuitionError(timeoutCode, { ...diagnostic, ownerStartedAt:entry.startedAt,
                hardDeadlineAt:entry.hardDeadlineAt, hardDeadlineMs:TUITION_DIRECT_HARD_DEADLINE_MS }));
        }, hardDelay);
        Promise.resolve(promise).then(value => finish(resolve, value), error => finish(reject, error));
    });
}

async function _readDirectTuitionEvidence(scope, { step, transport, queryKey, read, requireDocs = false }) {
    const startedAt = _tuitionNow();
    const { db, key, assertCurrent } = scope;
    const diagnostic = { source: 'tuition-direct', step, transport, newSdkRequest: 0, reusedPendingFlight: false,
        softSlowMs:TUITION_DIRECT_SOFT_SLOW_MS, hardDeadlineMs:TUITION_DIRECT_HARD_DEADLINE_MS };
    try {
        assertCurrent();
        let flights = _directTuitionReadFlights.get(db);
        if (!flights) {
            flights = new Map();
            _directTuitionReadFlights.set(db, flights);
        }
        let entry = flights.get(key);
        while (entry && entry.queryKey !== queryKey) {
            diagnostic.reusedPendingFlight = true;
            diagnostic.waitingForPreviousStage = entry.step;
            await _waitDirectTuitionOwner(entry.settled, entry, assertCurrent, diagnostic, {
                timeoutCode:'finance/previous-read-pending', emitSlow:true,
            });
            delete diagnostic.waitingForPreviousStage;
            entry = flights.get(key);
        }
        const joinedMatchingRead = Boolean(entry);
        if (!entry) {
            const ownerStartedAt = _tuitionNow();
            const raw = Promise.resolve().then(() => {
                assertCurrent();
                diagnostic.newSdkRequest = 1;
                _emitTuitionDirectStatus({ stage:step, state:'reading', startedAt:ownerStartedAt });
                return read();
            });
            const owner = { queryKey, step, raw, startedAt:ownerStartedAt,
                slowAt:ownerStartedAt + TUITION_DIRECT_SOFT_SLOW_MS,
                hardDeadlineAt:ownerStartedAt + TUITION_DIRECT_HARD_DEADLINE_MS,
                slowEmitted:false, hardTimedOut:false, rawSettled:false };
            flights.set(key, owner);
            const clear = () => {
                owner.rawSettled = true;
                if (flights.get(key) === owner) flights.delete(key);
            };
            owner.settled = raw.then(value => { clear(); return value; }, error => { clear(); return undefined; });
            entry = owner;
        } else {
            diagnostic.reusedPendingFlight = true;
        }
        const snapshot = await _waitDirectTuitionOwner(entry.raw, entry, assertCurrent, diagnostic, {
            timeoutCode: joinedMatchingRead ? 'finance/previous-read-pending' : 'finance/read-timeout', emitSlow:true,
        });
        if (!isServerConfirmedSnapshot(snapshot) || (requireDocs && !Array.isArray(snapshot.docs))) {
            throw _directTuitionError('finance/snapshot-unverified', diagnostic);
        }
        diagnostic.sdkCode = 'ok';
        diagnostic.ownerStartedAt = entry.startedAt;
        diagnostic.ownerHardDeadlineAt = entry.hardDeadlineAt;
        _emitTuitionDirectStatus({ stage:step, state:'complete', startedAt:entry.startedAt });
        return { snapshot, diagnostic };
    } catch (error) {
        Object.assign(diagnostic, financialReadDiagnostic(error, 'tuition-direct',
            diagnostic.waitingForPreviousStage || step));
        throw _directTuitionError(diagnostic.sdkCode, { ...diagnostic, readMs: _tuitionNow() - startedAt });
    } finally {
        diagnostic.readMs = _tuitionNow() - startedAt;
        _tuitionReadDiagnostics.push(Object.freeze(diagnostic));
        if (_tuitionReadDiagnostics.length > 80) _tuitionReadDiagnostics.shift();
    }
}

function _accountingMonthsForRows(rows) {
    const out = new Set();
    for (const row of Array.isArray(rows) ? rows : []) {
        if (!row) continue;
        const derived = window.CanonicalTransactionBoundary?.deriveAccountingMonths?.(row) || [];
        for (const month of derived) if (/^\d{4}-\d{2}$/.test(String(month || ''))) out.add(String(month));
    }
    return [...out].sort();
}

function _invalidateAccountingMonths(months, reason = 'finance-accounting-mutation') {
    const affected = [...new Set((Array.isArray(months) ? months : []).map(_normalizeMonth).filter(Boolean))];
    if (!affected.length) return affected;
    const current = _evidenceContext().month;
    if (current && affected.includes(current)) {
        _monthProjectionMutation++;
        _verifiedMonthProjection = null;
        _dashboardMonthProjection = null;
    }
    if (typeof window._moduleDashboard?.markStatsDirty === 'function') {
        affected.forEach(month => window._moduleDashboard.markStatsDirty(month, reason, 'finance'));
    }
    return affected;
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
        if (Array.isArray(st.transactionDisplayRows)) st.transactionDisplayRows = st.transactionDisplayRows.filter(tx => !removed.has(String(tx.id)));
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

const _completeEvidenceFlights = new Set();
let _activeMonthReader = null;
let _verifiedMonthProjection = null;
let _dashboardMonthProjection = null;
let _dashboardMonthProjectionRevision = 0;
let _dashboardMonthProjectionFlight = null;
const _dashboardMonthProjectionMetrics = { triggerCount:0, active:0, peak:0, lastReason:'', lastResult:null };
let _monthProjectionMutation = 0;
const _evidenceMetrics = { requests: [], singleFlightHits: 0, reads: 0, activeSdk: 0, peakSdk: 0 };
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
        evidenceOwner: core.evidenceOwner ?? _monthEvidenceOwner(), evidenceDb: core.evidenceDb ?? st.db,
        evidenceEpoch: core.evidenceEpoch === undefined ? st._activeTxProjectionEpoch ?? null : core.evidenceEpoch });
}

function _evidenceContextCurrent(ctx) {
    if (!ctx?.month || !_financialWriteContextCurrent(ctx)) return false;
    const now = _evidenceContext(ctx.month);
    return ctx.readMode === now.readMode && ctx.evidenceOwner === now.evidenceOwner && ctx.evidenceDb === now.evidenceDb
        && ctx.evidenceEpoch === now.evidenceEpoch;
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
    // The canonical query is scoped by accounting month. A settings-only revision
    // can precede or follow its snapshot. Manual verification compares the exact
    // rows against an independent read pinned to the current server settings.
    return _verifiedMonthlySettingsStamp(ctx);
}

function _receiptSignature(value) {
    return JSON.stringify(value, (_key, item) => {
        if (!item || Object.getPrototypeOf(item) !== Object.prototype) return item;
        return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
    });
}

function _receiptSignatures(rows) {
    const byId = new Map();
    for (const row of rows) {
        if (typeof row?.id !== 'string' || !row.id || byId.has(row.id) || row.financialIntegrityR14) return null;
        byId.set(row.id, _receiptSignature(row));
    }
    return byId;
}

function _sameReceiptSet(listenerRows, serverRows) {
    if (listenerRows.length !== serverRows.length) return false;
    const byId = new Map(serverRows.map(row => [row.id, _receiptSignature(row)]));
    if (byId.size !== serverRows.length) return false;
    return listenerRows.every(row => row?.id && !row.financialIntegrityR14
        && byId.get(row.id) === _receiptSignature(row) && byId.delete(row.id));
}

function _dashboardDisplayCoverage(ctx) {
    const st = window.__store || {}, coverage = st.transactionCoverage || {}, evidence = coverage.pageEvidence;
    if (!_evidenceContextCurrent(ctx)) return { ok:false, reason:'context-stale' };
    const sourceServerComplete = coverage.sourceServerComplete === true
        || (coverage.sourceServerComplete == null && coverage.pageServerComplete === true);
    if (coverage.clubId !== ctx.clubId || coverage.month !== ctx.month || coverage.ready !== true
        || sourceServerComplete !== true || coverage.hitLimit === true || coverage.readMode !== ctx.readMode
        || st._activeTxReadMode !== ctx.readMode || evidence?.epoch !== st._activeTxProjectionEpoch) {
        return { ok:false, reason:'transaction-source-incomplete' };
    }

    if (ctx.readMode === 'canonical') {
        if (evidence?.meta?.canonical?.trusted !== true || !Array.isArray(evidence?.rows?.canonical)) {
            return { ok:false, reason:'transaction-source-incomplete' };
        }
        const rows = evidence.rows.canonical;
        if (Number(coverage.sourceCounts?.canonical ?? rows.length) !== rows.length
            || Number(coverage.mergedCount ?? rows.length) !== rows.length) {
            return { ok:false, reason:'transaction-source-mismatch' };
        }
        return { ok:true, coverage, evidence, rows, readMode:'canonical' };
    }

    if (ctx.readMode !== 'legacy') return { ok:false, reason:'context-stale' };
    const keys = ['byDate','byTxMonth','byPackageMonth'];
    if (keys.some(key => evidence?.meta?.[key]?.trusted !== true || !Array.isArray(evidence?.rows?.[key]))) {
        return { ok:false, reason:'transaction-source-incomplete' };
    }
    if (keys.some(key => Number(coverage.sourceCounts?.[key] ?? -1) !== evidence.rows[key].length)) {
        return { ok:false, reason:'source-count-mismatch' };
    }
    if (typeof window.mergeLegacyTransactionEvidenceForMonth !== 'function') {
        return { ok:false, reason:'legacy-merge-unavailable' };
    }
    const merged = window.mergeLegacyTransactionEvidenceForMonth({
        byDate:evidence.rows.byDate,
        byTxMonth:evidence.rows.byTxMonth,
        byPackageMonth:evidence.rows.byPackageMonth,
        month:ctx.month,
    });
    if (merged.invalidRows?.length) return { ok:false, reason:'source-identity-invalid', detail:merged };
    if (merged.conflicts?.length) return { ok:false, reason:'source-conflict', detail:merged };
    if (Number(coverage.mergedCount ?? -1) !== merged.rows.length) {
        return { ok:false, reason:'projection-source-mismatch', detail:merged };
    }
    const liveRows = Array.isArray(st.transactions) ? st.transactions : [];
    const signature = typeof window.transactionEvidenceSignature === 'function'
        ? window.transactionEvidenceSignature
        : _receiptSignature;
    const live = new Map(liveRows.filter(row => row?.id).map(row => [row.id, signature(row)]));
    const recovered = new Map(merged.rows.filter(row => row?.id).map(row => [row.id, signature(row)]));
    if (live.size !== recovered.size || [...recovered].some(([id, sig]) => live.get(id) !== sig)) {
        return { ok:false, reason:'projection-source-mismatch', detail:merged };
    }
    return { ok:true, coverage, evidence, rows:[...merged.rows], readMode:'legacy', legacyMerge:merged };
}

function _dashboardDisplayRows(rows, month) {
    const safeRows = [], unsafe = [], seen = new Set();
    for (const sourceRow of rows || []) {
        if (!sourceRow?.id || seen.has(sourceRow.id)) {
            unsafe.push({ id:sourceRow?.id || 'unknown', issueCode:'DUPLICATE_OR_MISSING_ID', affectedMonths:[month], reason:'source-identity-invalid' });
            continue;
        }
        seen.add(sourceRow.id);
        const projection = getDashboardDisplayAccountingProjection(sourceRow);
        const affected = Array.isArray(projection?.affectedMonths) ? projection.affectedMonths : [];
        if (!projection?.displaySafe || !projection.row) {
            unsafe.push({ id:sourceRow.id, issueCode:projection?.issueCode || '', affectedMonths:affected, reason:projection?.reason || 'display-unsafe' });
            continue;
        }
        const parts = projection.components || accountingComponents(projection.row);
        const relevant = parts.some(part => getFinancialComponentAmountForMonth(part, month) > 0);
        if (!relevant && (affected.includes(month) || sourceRow.accountingMonths?.includes?.(month))) {
            unsafe.push({ id:sourceRow.id, issueCode:projection.issueCode || '', affectedMonths:affected, reason:'month-allocation-unresolved' });
            continue;
        }
        safeRows.push(projection.row);
    }
    return { safeRows, unsafe };
}

function _buildDashboardMonthProjection(ctx, reason) {
    const source = _dashboardDisplayCoverage(ctx);
    if (!source.ok) return { complete:false, code:'dashboard/' + source.reason, month:ctx.month, reason };
    const projected = _dashboardDisplayRows(source.rows, ctx.month);
    const unsafeForMonth = projected.unsafe.filter(item => !item.affectedMonths?.length || item.affectedMonths.includes(ctx.month));
    if (unsafeForMonth.length) return { complete:false, code:'dashboard/unsafe-financial-rows', month:ctx.month, reason,
        unsafeFinancialRows:unsafeForMonth.length, unsafeFinancialIssues:Object.freeze(unsafeForMonth.map(item => Object.freeze({ ...item }))),
        listenerEvidence:source.evidence };
    const totals = computeMonthlyFinanceHistory(projected.safeRows, [ctx.month])[ctx.month];
    if (!totals || !Number.isFinite(totals.income) || !Number.isFinite(totals.expense)) {
        return { complete:false, code:'dashboard/accounting-unresolved', month:ctx.month, reason, listenerEvidence:source.evidence };
    }
    const signatures = _receiptSignatures(projected.safeRows);
    if (!signatures) return { complete:false, code:'dashboard/source-signature-invalid', month:ctx.month, reason };
    const rows = Object.freeze(projected.safeRows.map(row => Object.freeze({ ...row })));
    return Object.freeze({ complete:true, code:'dashboard/verified-display-proof', source:'server-complete-listener',
        context:ctx, month:ctx.month, listenerEvidence:source.evidence, mutation:_monthProjectionMutation,
        revision:++_dashboardMonthProjectionRevision, checkedAt:Date.now(), reason, unsafeFinancialRows:0,
        displaySafeIssueCount:source.rows.filter(row => row?.financialIntegrityR14).length, rows, totals:Object.freeze({ ...totals }) });
}

function _monthReadGuard(contexts, stamps) {
    if (!contexts.every(_evidenceContextCurrent)) {
        throw Object.assign(Error('Phạm vi giao dịch đã thay đổi.'), {code:'FINANCE_EVIDENCE_CONTEXT_STALE'});
    }
    if (contexts.some((context, index) => _verifiedMonthlySettingsStamp(context) !== stamps[index])) {
        throw Object.assign(Error('Chứng nhận tháng đã thay đổi trong lúc đọc.'), {code:'finance/coverage-changed'});
    }
}

async function _runMonthReader(entry, assertCurrent, read) {
    const queuedAt = Date.now();
    while (_activeMonthReader) {
        const previous = _activeMonthReader;
        try {
            await readWithDeadline(() => previous.settled, undefined, assertCurrent, {
                timeoutMs: Math.max(0, 20000 - (Date.now() - queuedAt)), timeoutCode:'finance/previous-read-pending',
            });
        } catch (error) {
            error.diagnostic ||= financialReadDiagnostic(error, 'financial-month', 'queue');
            throw error;
        }
    }
    assertCurrent();
    let pending, release;
    entry.settled = new Promise(resolve => { release = resolve; });
    _activeMonthReader = entry;
    const track = request => {
        _evidenceMetrics.activeSdk++;
        _evidenceMetrics.peakSdk = Math.max(_evidenceMetrics.peakSdk, _evidenceMetrics.activeSdk);
        const settled = () => { _evidenceMetrics.activeSdk--; };
        pending = request.then(settled, settled);
    };
    try {
        return await read(track);
    } finally {
        // A UI timeout releases the caller. The raw SDK promise still owns the lane.
        void Promise.resolve(pending).then(() => {
            _activeMonthReader = null;
            release();
        });
    }
}
function _recordEvidenceAudit(row) {
    const metrics = _evidenceMetrics;
    metrics.requests.push({ ...row, at: Date.now() });
    if (metrics.requests.length > 100) metrics.requests.shift();
}
const EXAM_PAGE_SIZE = 200;
const EXAM_MAX_PAGES = 12;
const EXAM_READ_TIMEOUT_MS = 20_000;
const examIdEncoder = new TextEncoder();

function _examIdAdvances(previous, next) {
    if (!previous) return true;
    const a = examIdEncoder.encode(previous), b = examIdEncoder.encode(next);
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] !== b[i]) return a[i] < b[i];
    }
    return a.length < b.length;
}

function _examReadError(code, step) {
    return Object.assign(new Error(code), { code, step });
}

async function _readCompleteQuerySource({ col, source, constraints, matches, read, current, sealedCount = null, allowRewind }) {
    const sdk = _sdk();
    const baseQuery = sdk.query(col, ...constraints, sdk.orderBy(sdk.documentId()));
    const rows = new Map();
    const counts = [];
    let cursor = null, pageCount = 0, countCalls = 0, tailChecks = 0, documentCount = 0;
    let expected = sealedCount, rewinds = 0, suspect = null, complete = false, failure = null, failureStep = null;

    for (let i = 0; i < EXAM_MAX_PAGES && current(); i++) {
        try {
            const snap = await read(`${source}/page`, () => {
                pageCount++;
                if (rewinds) tailChecks++;
                const after = cursor ? [sdk.startAfter(cursor)] : [];
                return sdk.getDocsFromServer(sdk.query(baseQuery, ...after, sdk.limit(EXAM_PAGE_SIZE)));
            });
            if (!isServerConfirmedSnapshot(snap)) throw _examReadError('snapshot-not-confirmed', `${source}/page`);
            if (!current()) break;
            const docs = snap.docs;
            if (!Array.isArray(docs) || docs.length > EXAM_PAGE_SIZE || docs.length !== snap.size) {
                throw _examReadError('invalid-page', `${source}/page`);
            }
            documentCount += docs.length;
            const page = new Map();
            let lastId = cursor?.id;
            for (const doc of docs) {
                const data = doc.data();
                if (!doc.id || doc.ref?.path !== `${col.path}/${doc.id}` || !matches(data)) {
                    throw _examReadError('out-of-scope-row', `${source}/page`);
                }
                if (rows.has(doc.id) || page.has(doc.id)) throw _examReadError('duplicate-page-row', `${source}/page`);
                if (!_examIdAdvances(lastId, doc.id)) throw _examReadError('cursor-not-advancing', `${source}/page`);
                page.set(doc.id, { ...data, id: doc.id });
                lastId = doc.id;
            }
            if (suspect) {
                for (const [id, item] of suspect) {
                    if (!page.has(id) || _receiptSignature(page.get(id)) !== _receiptSignature(item)) {
                        throw _examReadError('rewind-page-changed', `${source}/page`);
                    }
                }
                suspect = null;
            }
            const unique = rows.size + page.size;
            if (docs.length < EXAM_PAGE_SIZE) {
                if (sealedCount === null) {
                    // A server-confirmed short page can still omit documents. Count the
                    // same physical source before publishing a complete quarter.
                    const aggregate = await read(`${source}/count`, () => {
                        countCalls++;
                        return sdk.getCountFromServer(baseQuery);
                    });
                    if (!current()) break;
                    const count = aggregate?.data()?.count;
                    if (!Number.isSafeInteger(count) || count < 0) throw _examReadError('invalid-source-count', `${source}/count`);
                    counts.push(count);
                    if (expected !== null && expected !== count) throw _examReadError('source-count-changed', `${source}/count`);
                    expected = count;
                }
                if (expected !== null) {
                    if (unique < expected && allowRewind && !rewinds && pageCount < EXAM_MAX_PAGES) {
                        suspect = page;
                        rewinds++;
                        continue;
                    }
                    if (unique !== expected) throw _examReadError('source-count-mismatch', `${source}/end`);
                }
                for (const [id, data] of page) rows.set(id, data);
                complete = true;
            } else {
                if (expected !== null && unique > expected) throw _examReadError('source-count-mismatch', `${source}/page`);
                for (const [id, data] of page) rows.set(id, data);
            }
            if (complete) break;
            cursor = docs.at(-1);
        } catch (error) {
            failure = _examReadFailure(error);
            failureStep = error?.step || `${source}/read`;
            break;
        }
    }
    if (!complete && !failure && pageCount === EXAM_MAX_PAGES) {
        failure = 'page-limit';
        failureStep = `${source}/page`;
    }
    return { source, rows: Array.from(rows.values()), pageCount, documentCount, countCalls, counts, sealedCount, tailChecks, rewinds,
        complete, failure, failureStep };
}
const EXAM_READ_ONLY_MESSAGE = 'Chưa xác minh được trạng thái lệ phí thi của võ sinh từ máy chủ.';
const DIRECT_EXAM_REVISION = 'direct-payment-v1';
const EXAM_STATUS_UNVERIFIED = Object.freeze({ code: 'exam/authority-unverified', message: EXAM_READ_ONLY_MESSAGE });
const EXAM_CANCEL_MESSAGE = 'Hủy lệ phí thi đang khóa. Phiếu thu được giữ để đối soát.';
const EXAM_ALREADY_PAID = 'Võ sinh đã có phiếu lệ phí thi trong quý này. Vui lòng kiểm tra phiếu đã lưu.';
const EXAM_CACHE_AGE_MS = 60_000;
const EXAM_TRANSIENT_READ_ERRORS = new Set(['aborted', 'unavailable', 'deadline-exceeded', 'snapshot-not-confirmed', 'observed-receipt-change']);
const EXAM_ROLES = new Set(['admin', 'owner', 'viewer', 'super_admin']);
const LEGACY_EXAM_TYPES = ['Lệ phí thi', 'Học phí + Lệ phí thi', 'Thu gộp', 'Thu nhập học', 'Chi phí kỳ thi'];
let examQuarterSlot = null;
let examQuarterRead = null;
let examAutoSelectRevision = 0;
let examProfilePaymentRevision = 0;
const examExportEvidence = new WeakMap();

const examCancellationFlights = new Map();
let examCancellationCheckpoint = null;
let examCancellationObservation = { owner: '', version: 0, receipts: new Set() };
let examReceiptObservation = { owner: '', periods: new Map() };
let examPaymentObservation = { owner: '', periods: new Map() };

function _examObservation(context) {
    const receipts = examReceiptObservation.owner === context.scopeKey ? examReceiptObservation.periods.get(context.period.periodKey) : 0;
    const cancellations = examCancellationObservation.owner === context.scopeKey ? examCancellationObservation.version : 0;
    return `${receipts || 0}:${cancellations}`;
}

function _examPaymentObservation(context) {
    return examPaymentObservation.owner === context.scopeKey
        ? (examPaymentObservation.periods.get(context.period.periodKey) || 0) : 0;
}

function _bumpExamPaymentObservation(context, period = context?.period?.periodKey) {
    if (!context?.scopeKey || !period) return 0;
    if (examPaymentObservation.owner !== context.scopeKey) {
        examPaymentObservation = { owner: context.scopeKey, periods: new Map() };
    }
    const next = (examPaymentObservation.periods.get(period) || 0) + 1;
    examPaymentObservation.periods.set(period, next);
    return next;
}

async function _awaitExamRead(promise, code, step) {
    let timer;
    try {
        const expires = new Promise((_, reject) => {
            timer = setTimeout(() => reject(_examReadError(code, step)), EXAM_READ_TIMEOUT_MS);
        });
        return await Promise.race([promise, expires]);
    } finally {
        clearTimeout(timer);
    }
}

function _startExamQuarterRead(current, load) {
    if (examQuarterRead?.expired) return Promise.reject(_examReadError('previous-read-pending', 'quarter/queue'));
    const previous = examQuarterRead?.settled;
    const owner = { expired: null, pending: null };
    const guardedRead = async (step, operation) => {
        if (!current()) throw _examReadError('context-stale', step);
        if (owner.expired) throw owner.expired;
        if (globalThis.navigator?.onLine === false) throw _examReadError('offline', step);
        const request = Promise.resolve().then(operation);
        owner.pending = request.then(() => {}, () => {});
        try {
            return await _awaitExamRead(request, 'read-timeout', step);
        } catch (error) {
            if (error?.code === 'read-timeout') owner.expired = error;
            if (!error?.step) throw _examReadError(_examReadFailure(error), step);
            throw error;
        }
    };
    const flight = Promise.resolve().then(async () => {
        if (previous) await _awaitExamRead(previous, 'previous-read-pending', 'quarter/queue');
        return current() ? load(guardedRead) : null;
    });
    // A UI deadline cannot cancel an SDK request. Hold the single reader until it settles.
    owner.settled = flight.then(() => {}, () => {}).then(() => owner.pending).then(() => previous).finally(() => {
        if (examQuarterRead === owner) examQuarterRead = null;
    });
    examQuarterRead = owner;
    return flight;
}

function _examPeriodContext(periodKey) {
    if (!isExamPeriod(periodKey)) return null;
    const year = Number(periodKey.slice(0, 4));
    const quarter = Number(periodKey.at(-1));
    return quarterFromMonth(`${String(year).padStart(4,'0')}-${String(quarter * 3 - 2).padStart(2,'0')}`);
}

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
    const scopeKey = JSON.stringify([context, _monthEvidenceOwner()]);
    return { ...context, role: auth.role, period, db: st.db, scopeKey, key: JSON.stringify([scopeKey, period.periodKey]) };
}

function _quarterSlotCurrent(slot) {
    const context = _examContext();
    return examQuarterSlot === slot && context?.key === slot.context.key && context.db === slot.context.db;
}

function _rememberExamExportEvidence(view, context, observation, checkedAt) {
    if (view.verifiedComplete && view.strictCompleteness === true && !view.retainedEvidence && !view.accessDenied) {
        examExportEvidence.set(view, { context, observation, checkedAt });
    }
}

function _verifiedSnapshot(snapshot) {
    return isServerConfirmedSnapshot(snapshot);
}

function _examPointReadStatus(error, step) {
    const diagnostic = financialReadDiagnostic(error, 'exam-quarter', step);
    const code = diagnostic.sdkCode;
    if (code.split('/').at(-1) === 'permission-denied') {
        return { code: 'exam/rules-required', message: 'Tài khoản hiện tại chưa có quyền xác minh lệ phí thi.', diagnostic };
    }
    const claim = step === 'quarter/claim';
    const messages = {
        'unavailable': 'Hiện không kết nối được máy chủ để xác minh lệ phí thi.',
        'deadline-exceeded': 'Đọc chứng cứ lệ phí thi quá thời gian chờ.',
        'finance/read-timeout': 'Đọc chứng cứ lệ phí thi quá thời gian chờ.',
        'finance/snapshot-unverified': 'Chứng cứ lệ phí thi còn trong bộ nhớ đệm hoặc đang chờ đồng bộ.',
        'failed-precondition': diagnostic.indexRequired
            ? 'Truy vấn xác minh lệ phí thi cần chỉ mục Firestore.'
            : 'Máy chủ báo lượt đọc lệ phí thi chưa đủ điều kiện. Hãy kiểm tra bước đọc.',
    };
    const message = messages[code.startsWith('firestore/') ? code.slice('firestore/'.length) : code];
    return {
        code: message && code !== 'finance/snapshot-unverified' ? code
            : claim ? 'exam/claim-unverified' : EXAM_STATUS_UNVERIFIED.code,
        message: message || (claim ? 'Chưa xác minh được phiếu lệ phí thi từ máy chủ.' : EXAM_READ_ONLY_MESSAGE),
        diagnostic,
    };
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
    _bumpExamPaymentObservation(context, period);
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

async function _serverExamAuthority(context, period, read = (_step, operation) => operation()) {
    const sdk = _sdk(), db = context.db || _db();
    const rootRef = sdk.doc(db, 'clubs', context.clubId);
    let snap = await read('quarter/club', () => (sdk.getDocFromServer || sdk.getDoc)(rootRef));
    if (snap?.metadata?.fromCache === false && snap.metadata.hasPendingWrites && _financialWriteContextCurrent(context)) {
        // The local club stats publication can overlay the server root. Read the committed root before deciding exam authority.
        snap = await read('quarter/committed-club', () => sdk.runTransaction(db, tx => tx.get(rootRef), { maxAttempts: 2 }));
    }
    if (!_verifiedSnapshot(snap)) return { coverage: null, writeStatus: _examPointReadStatus({code:'finance/snapshot-unverified'}, 'quarter/club'),
        readFailure: 'snapshot-not-confirmed', readFailureStep: 'quarter/club' };
    if (!snap.exists()) return { coverage: null, writeStatus: { ...EXAM_STATUS_UNVERIFIED,
        diagnostic: {source:'exam-quarter', step:'quarter/club', reason:'club-missing'} } };
    const root = snap.data();
    const compatible = _sealedQuarterCoverage(snap, period);
    const status = examCollectionStatus(root, period);
    if (['exam/feature-disabled', 'exam/history-preparing'].includes(status.code)) return { coverage: compatible, writeStatus: status };
    try {
        const ref = sdk.doc(db, 'clubs', context.clubId, 'examObligations', period);
        const point = await read('quarter/certificate', () => sdk.getDocFromServer(ref));
        if (!_verifiedSnapshot(point)) return { coverage: compatible,
            writeStatus: _examPointReadStatus({code:'finance/snapshot-unverified'}, 'quarter/certificate'),
            readFailure: 'snapshot-not-confirmed', readFailureStep: 'quarter/certificate' };
        const writeStatus = examCollectionStatus(root, period, point.data());
        if (writeStatus.code === 'exam/coverage-required') {
            const present = point.exists();
            writeStatus.diagnostic = {source:'exam-quarter', step:'quarter/certificate',
                reason:present ? 'certificate-invalid' : 'certificate-missing',
                ...(present ? { certificateFields:writeStatus.certificateFields } : {})};
            writeStatus.message += present ? ' Chứng nhận quý cần kiểm tra lại định dạng.' : ' Chưa tìm thấy chứng nhận quý trên máy chủ.';
        }
        return { coverage: writeStatus.coverage || compatible, writeStatus,
            cancellationTrial: root.examCancellationR15 === EXAM_CANCELLATION_TRIAL };
    } catch (error) {
        const writeStatus = _examPointReadStatus(error, 'quarter/certificate');
        return { coverage: compatible, writeStatus, readFailure: _examReadFailure(error), readFailureStep: error?.step || 'quarter/certificate' };
    }
}

function _examPaymentRow(row) {
    return row?.type !== 'Chi phí kỳ thi' && (hasExamPayment(row)
        || row?.financialIntegrityR14?.possibleExamPayment === true
        || row?.examPaidCancelled === true || !!receiptExamCancellation(row)
        || Object.hasOwn(row || {}, EXAM_CANCELLATION_FIELD));
}

function _examPaymentSources(sources) {
    return sources.filter(source => ['exam-period', 'legacy-title', 'legacy-month'].includes(source.source));
}

function _examPaymentFailureReason(failure, slot) {
    if (!failure) return '';
    const reasons = {
        'permission-denied': 'quarter-access-denied',
        offline: 'quarter-offline',
        'read-timeout': slot?.view?.sdkDraining ? 'quarter-timeout-draining' : 'quarter-timeout',
        'previous-read-pending': 'quarter-timeout-draining',
        'source-count-mismatch': 'payment-source-count-mismatch',
        'source-count-changed': 'payment-source-count-changed',
        'rewind-page-changed': 'payment-rewind-page-changed',
        'invalid-page': 'payment-invalid-page',
        'invalid-source-count': 'payment-invalid-source-count',
        'cursor-not-advancing': 'payment-cursor-not-advancing',
        'duplicate-page-row': 'payment-duplicate-page-row',
        'out-of-scope-row': 'payment-out-of-scope-row',
        'page-limit': 'payment-page-limit',
        'observed-receipt-change': 'payment-changed',
        'coverage-changed': 'payment-coverage-changed',
    };
    return reasons[failure] || 'payment-source-incomplete';
}

function _profileAuthorityToken(metrics) {
    if (!metrics) return '';
    const clubId = String(metrics.authorityClubId || '');
    const uid = String(metrics.activeOwnerUid || '');
    const version = Number(metrics.authoritySnapshotVersion);
    if (!clubId || !uid || !Number.isFinite(version)) return '';
    return `${clubId}|${metrics.authoritySessionEpoch ?? ''}|${uid}|${version}`;
}

function _examProfilesReason(context, metrics) {
    if (!metrics) return 'profiles-loading';
    if (metrics.authorityClubId !== context.clubId || metrics.activeOwnerUid !== context.uid
        || Number(metrics.authoritySessionEpoch) !== Number(context.sessionEpoch)) return 'profiles-context-mismatch';
    if (metrics.authorityHasPendingWrites === true) return 'profiles-pending-write';
    if (metrics.authorityFreshness === 'stale') return 'profiles-stale';
    if (metrics.fullAuthorityComplete !== true || metrics.authorityServerConfirmed !== true
        || metrics.authorityFreshness !== 'fresh' || metrics.authorityHasPendingWrites !== false) return 'profiles-loading';
    return '';
}

function _paymentProofFromSources(slot, sources, { initial, checked, coverage, checkedCoverage, conflictsWithCancellation, checkedAt }) {
    const paymentSources = _examPaymentSources(sources);
    const paymentObservation = _examPaymentObservation(slot.context);
    const rows = new Map();
    let overlapChanged = false;
    for (const source of paymentSources) for (const row of source.rows) {
        if (!_examPaymentRow(row)) continue;
        if (conflictsWithCancellation(row)) {
            overlapChanged = true;
            continue;
        }
        const seen = rows.get(row.id);
        if (seen && _receiptSignature(seen) !== _receiptSignature(row)) overlapChanged = true;
        else rows.set(row.id, row);
    }
    const sourceFailure = paymentSources.map(source => source.failure).find(Boolean) || null;
    const systemicAuthorityFailure = [initial?.readFailure, checked?.readFailure]
        .find(code => ['permission-denied', 'offline', 'read-timeout', 'previous-read-pending'].includes(code)) || null;
    const coverageChanged = !!coverage && JSON.stringify(coverage) !== JSON.stringify(checkedCoverage);
    const observationChanged = paymentObservation !== slot.paymentObservation;
    const failure = sourceFailure || systemicAuthorityFailure || (coverageChanged ? 'coverage-changed' : null)
        || (overlapChanged || observationChanged ? 'observed-receipt-change' : null);
    const sourcesComplete = paymentSources.length > 0 && paymentSources.every(source => source.complete) && !failure;
    return {
        rows: [...rows.values()],
        sourceMetadata: paymentSources.map(source => ({ source:source.source, complete:source.complete === true,
            failure:source.failure || null, failureStep:source.failureStep || null, pages:source.pageCount,
            documents:source.documentCount, counts:source.counts, countCalls:source.countCalls,
            sealedCount:source.sealedCount, tailChecks:source.tailChecks, rewinds:source.rewinds })),
        sourceNames: paymentSources.map(source => source.source),
        sourcesComplete, failure, checkedAt, paymentObservation,
        paymentFreshness: sourcesComplete ? 'CURRENT' : 'INCOMPLETE',
        sealedHistorical: checkedCoverage?.phase === 'sealed-read-only',
        verifiedSeal: slot.verifiedSeal === true,
    };
}

function _clonePositiveReceipt(record) {
    return Object.freeze({ ...record, ...(record?.cancellation ? { cancellation:Object.freeze({...record.cancellation}) } : {}) });
}

function _positivePayments(ledger) {
    const result = Object.create(null);
    const add = record => {
        if (!record?.profileId || !record.id) return;
        const list = result[record.profileId] ||= [];
        if (!list.some(item => item.id === record.id)) list.push(_clonePositiveReceipt(record));
    };
    for (const record of Object.values(ledger.byProfile || {})) add(record);
    const receiptsById = new Map((ledger.receipts || []).map(record => [record.id, record]));
    for (const duplicate of ledger.duplicates || []) {
        for (const receiptId of [duplicate.firstReceiptId, duplicate.receiptId]) {
            const record = receiptsById.get(receiptId);
            if (record?.profileId === duplicate.profileId) add(record);
        }
    }
    for (const list of Object.values(result)) Object.freeze(list);
    return Object.freeze(result);
}

// R13-A8: row presentation and Auto-select are separate authorities, fed by the
// same quarter payment proof. This projection never reads Firestore. It may
// publish known positive receipts before the global Auto-select gate is ready;
// absence is trusted only after the payment sources themselves are complete.
function _publishExamProfilePaymentEvidence(slot) {
    const proof = slot?.paymentProof;
    if (!proof || proof.paymentObservation !== _examPaymentObservation(slot.context)
        || Date.now() - proof.checkedAt > EXAM_CACHE_AGE_MS) {
        if (slot) slot.profilePaymentEvidence = null;
        return null;
    }
    const profiles = window.__store?.profiles || {};
    const ledger = buildExamQuarterLedger(slot.context.period.periodKey, proof.rows || [], {
        profiles, verifiedSeal:proof.verifiedSeal, sealedHistorical:proof.sealedHistorical,
    });
    const positiveByProfile = _positivePayments(ledger);
    const ambiguousIssueCount = ledger.issues.filter(issue => issue?.possibleExamPayment === true).length;
    const duplicateCount = ledger.duplicates.length;
    const positiveProfileCount = Object.keys(positiveByProfile).length;
    const identity = JSON.stringify([
        slot.context.key, proof.paymentObservation, proof.checkedAt, proof.sourcesComplete === true, proof.failure || '',
        Object.entries(positiveByProfile).map(([profileId, receipts]) => [profileId,
            receipts.map(r => [r.id, r.amount, r.beltAtPayment, r.targetBelt, r.paymentRevision])]),
        ambiguousIssueCount, duplicateCount,
    ]);
    const previous = slot.profilePaymentEvidence;
    const revision = previous?.identity === identity ? previous.revision : ++examProfilePaymentRevision;
    slot.profilePaymentEvidence = Object.freeze({
        period:slot.context.period.periodKey, contextKey:slot.context.key,
        paymentObservation:proof.paymentObservation, paymentCheckedAt:proof.checkedAt,
        paymentSourcesComplete:proof.sourcesComplete === true, paymentFailure:proof.failure || null,
        paymentSourceNames:Object.freeze([...(proof.sourceNames || [])]),
        positiveByProfile, positiveProfileCount, ambiguousIssueCount, duplicateCount,
        revision, identity,
    });
    return slot.profilePaymentEvidence;
}

function _publishExamAutoSelectEvidence(slot) {
    const proof = slot.paymentProof;
    const profilePayment = _publishExamProfilePaymentEvidence(slot);
    if (!proof?.sourcesComplete || proof.paymentObservation !== _examPaymentObservation(slot.context)
        || Date.now() - proof.checkedAt > EXAM_CACHE_AGE_MS || globalThis.navigator?.onLine === false) return;
    const metrics = window.getProfilesListenerMetrics?.();
    const profileReason = _examProfilesReason(slot.context, metrics);
    if (profileReason) return;
    const profileAuthorityToken = _profileAuthorityToken(metrics);
    if (!profileAuthorityToken || !profilePayment) return;
    const positiveByProfile = profilePayment.positiveByProfile;
    const ambiguousIssueCount = profilePayment.ambiguousIssueCount;
    const duplicateCount = profilePayment.duplicateCount;
    const positiveProfileCount = profilePayment.positiveProfileCount;
    const identity = JSON.stringify([
        slot.context.key, proof.paymentObservation, profileAuthorityToken,
        Object.entries(positiveByProfile).map(([profileId, receipts]) => [profileId,
            receipts.map(r => [r.id, r.amount, r.beltAtPayment, r.targetBelt, r.paymentRevision])]),
        ambiguousIssueCount, duplicateCount,
    ]);
    const previous = slot.autoSelectEvidence;
    const evidenceRevision = previous?.identity === identity ? previous.evidenceRevision : ++examAutoSelectRevision;
    slot.autoSelectEvidence = Object.freeze({
        ready:true, reason:'ready', period:slot.context.period.periodKey, contextKey:slot.context.key,
        paymentObservation:proof.paymentObservation, paymentCheckedAt:proof.checkedAt,
        paymentFreshness:'CURRENT', paymentSourcesComplete:true,
        paymentSourceNames:Object.freeze([...proof.sourceNames]),
        paymentSourceMetadata:Object.freeze(proof.sourceMetadata.map(item => Object.freeze({...item}))),
        profileAuthorityToken, profileAuthorityComplete:true,
        positiveByProfile, positiveProfileCount, ambiguousIssueCount, duplicateCount,
        evidenceRevision, identity,
    });
}

function _blockedAutoSelect(slot, context, reason, evidence = slot?.autoSelectEvidence) {
    return Object.freeze({
        ready:false, reason, period:context?.period?.periodKey || evidence?.period || '',
        contextKey:context?.key || evidence?.contextKey || '',
        paymentObservation:evidence?.paymentObservation ?? slot?.paymentProof?.paymentObservation ?? null,
        paymentCheckedAt:evidence?.paymentCheckedAt ?? slot?.paymentProof?.checkedAt ?? null,
        paymentFreshness:evidence?.paymentFreshness || slot?.paymentProof?.paymentFreshness || 'INCOMPLETE',
        paymentSourcesComplete:slot?.paymentProof?.sourcesComplete === true || evidence?.paymentSourcesComplete === true,
        paymentSourceNames:evidence?.paymentSourceNames || Object.freeze([...(slot?.paymentProof?.sourceNames || [])]),
        profileAuthorityToken:evidence?.profileAuthorityToken || '', profileAuthorityComplete:false,
        positiveByProfile:null, positiveProfileCount:evidence?.positiveProfileCount ?? 0,
        ambiguousIssueCount:evidence?.ambiguousIssueCount ?? 0, duplicateCount:evidence?.duplicateCount ?? 0,
        evidenceRevision:evidence?.evidenceRevision ?? null,
    });
}

async function _loadExamQuarterSlot(slot, current, read) {
    const sdk = _sdk(), { clubId, period, db } = slot.context;
    const observation = _examObservation(slot.context);
    const paymentObservation = slot.paymentObservation ?? _examPaymentObservation(slot.context);
    slot.paymentObservation = paymentObservation;
    const col = sdk.collection(db, 'clubs', clubId, 'transactions');
    const assertObservation = step => {
        if (observation !== _examObservation(slot.context)) throw _examReadError('observed-receipt-change', step);
    };
    const readObserved = async (step, operation) => {
        assertObservation(step);
        const result = await read(step, operation);
        assertObservation(step);
        return result;
    };
    const readAuthority = async () => {
        try {
            return await _serverExamAuthority(slot.context, period.periodKey, readObserved);
        } catch (error) {
            // Positive receipt evidence can still be loaded independently.
            return { coverage: null, writeStatus: EXAM_STATUS_UNVERIFIED, readFailure: _examReadFailure(error), readFailureStep: error?.step };
        }
    };
    const initial = await readAuthority();
    const coverage = initial.coverage;
    const active = coverage?.phase === 'active';
    const sealedCount = coverage?.phase === 'sealed-read-only' ? coverage.documents : null;
    if (!current()) return null;
    const exact = (source, constraints, matches, count = null) => _readCompleteQuerySource({ col, source, constraints,
        matches, read:readObserved, current, sealedCount:count, allowRewind:active || count !== null });
    const canonical = await exact('exam-period', [sdk.where('examPeriod', '==', period.periodKey)],
        row => row.examPeriod === period.periodKey, sealedCount);
    if (!current()) return null;
    const sources = [canonical];
    const middleMonth = `${period.year.toString().padStart(4, '0')}-${String(period.quarter * 3 - 1).padStart(2, '0')}`;
    const months = [period.startMonth, middleMonth, period.endMonth];
    const stopped = failure => ['permission-denied', 'read-timeout', 'offline', 'resource-exhausted',
        'previous-read-pending', 'observed-receipt-change'].includes(failure);
    const canContinue = !stopped(canonical.failure);
    const live = examQuarterSlot === slot;
    // Close the proof of active payments before reading the independent expense
    // source. The same authority reads are used even if the expense SDK call stalls.
    let checked = live && active && canonical.complete ? await readAuthority() : null;
    const paymentCheckedAt = Date.now();
    if (!current()) return null;
    if (active && canContinue) {
        // Exam expenses still use their existing month writer after activation.
        sources.push(await exact('exam-expense-month', [sdk.where('txMonth', 'in', months),
            sdk.where('type', '==', 'Chi phí kỳ thi')], row => months.includes(row.txMonth) && row.type === 'Chi phí kỳ thi'));
        if (!current()) return null;
    }
    // A failed or mismatched canonical read cannot certify coverage.
    if (!active && !(sealedCount !== null && canonical.complete) && canContinue && !(coverage && canonical.failure === 'page-limit')) {
        const titles = examPeriodSearchTerms(period.periodKey);
        const legacy = await exact('legacy-title', [sdk.where('examTitle', 'in', titles)], row => titles.includes(row.examTitle));
        sources.push(legacy);
        if (!current()) return null;
        // Equality filters keep historical documents that lack timestamp.
        // Multi-item tuition receipts carry paymentKind=bundle even when type is Học phí.
        if (!stopped(legacy.failure)) {
            sources.push(await exact('legacy-month', [sdk.and(
                sdk.where('txMonth', 'in', months),
                sdk.or(sdk.where('type', 'in', LEGACY_EXAM_TYPES), sdk.where('paymentKind', '==', 'bundle')),
            )], row => months.includes(row.txMonth) && (LEGACY_EXAM_TYPES.includes(row.type) || row.paymentKind === 'bundle')));
            if (!current()) return null;
        }
    }
    checked ??= coverage ? await readAuthority() : initial;
    if (!current()) return null;
    const checkedCoverage = checked.coverage;
    const stableCoverage = !!checkedCoverage && JSON.stringify(checkedCoverage) === JSON.stringify(coverage);
    const changed = observation !== _examObservation(slot.context);
    slot.verifiedSeal = !changed && stableCoverage && canonical.complete && (active || sealedCount !== null);
    const cancelledHere = examCancellationObservation.owner === slot.context.scopeKey ? examCancellationObservation.receipts : null;
    const conflictsWithCancellation = row => cancelledHere?.has(row.id) && row.examPaidCancelled !== true && !receiptExamCancellation(row);
    if (live) {
        const proof = _paymentProofFromSources(slot, sources, {
            initial, checked, coverage, checkedCoverage, conflictsWithCancellation,
            checkedAt:active ? paymentCheckedAt : Date.now(),
        });
        proof.verifiedSeal = proof.paymentObservation === _examPaymentObservation(slot.context)
            && stableCoverage && canonical.complete && (active || sealedCount !== null);
        slot.paymentProof = proof;
        slot.paymentRows = proof.rows;
        slot.paymentSourceMetadata = proof.sourceMetadata;
        slot.paymentSourceNames = proof.sourceNames;
        _publishExamAutoSelectEvidence(slot);
    }
    const contradicted = sources.some(source => source.rows.some(conflictsWithCancellation));
    const accessDenied = [initial.readFailure, checked.readFailure, ...sources.map(s => s.failure)].includes('permission-denied');
    const rows = new Map();
    let overlapChanged = false;
    if (!accessDenied && !changed) {
        for (const source of sources) for (const row of source.rows) {
            if (conflictsWithCancellation(row)) continue;
            const seen = rows.get(row.id);
            if (seen && _receiptSignature(seen) !== _receiptSignature(row)) overlapChanged = true;
            rows.set(row.id, row);
        }
    }
    if (overlapChanged) rows.clear();
    const queryComplete = !changed && !contradicted && !overlapChanged && sources.every(source => source.complete);
    const failures = [initial, checked, ...sources.map(source => ({ readFailure: source.failure, readFailureStep: source.failureStep }))];
    const firstFailure = failures.find(item => item.readFailure === 'permission-denied')
        || failures.find(item => item.readFailure === 'read-timeout')
        || failures.find(item => EXAM_TRANSIENT_READ_ERRORS.has(item.readFailure))
        || failures.find(item => item.readFailure);
    const readFailure = firstFailure?.readFailure || (changed || contradicted || overlapChanged ? 'observed-receipt-change'
        : coverage && !stableCoverage ? 'coverage-changed' : null);
    // Keep a prior view only as display evidence. Do not merge it with partial pages.
    const lastVerified = slot.lastVerifiedEvidence;
    const retainedEvidence = !accessDenied && !contradicted && !overlapChanged && !!lastVerified?.ledger && !queryComplete
        && lastVerified.observation === _examObservation(slot.context);
    slot.rows = retainedEvidence ? lastVerified.rows : Array.from(rows.values());
    const ledger = retainedEvidence ? lastVerified.ledger : buildExamQuarterLedger(period.periodKey, slot.rows, {
        profiles: window.__store?.profiles, verifiedSeal: slot.verifiedSeal,
        sealedHistorical: checkedCoverage?.phase === 'sealed-read-only',
    });
    const verifiedComplete = !readFailure && slot.verifiedSeal && checkedCoverage?.incomplete !== true && queryComplete && !ledger.issues.length && !ledger.duplicates.length;
    slot.cancellationOptInVerified = queryComplete && !readFailure && slot.verifiedSeal && checkedCoverage?.phase === 'active'
        && initial.cancellationTrial === true && checked.cancellationTrial === true;
    const writeStatus = checked.writeStatus.coverage && (!stableCoverage || accessDenied)
        ? EXAM_STATUS_UNVERIFIED : checked.writeStatus;
    // A legacy-query index failure cannot turn a fresh, canonical positive
    // receipt into an unknown receipt. This lane authorizes only the UI to ask
    // for a receipt-scoped cancellation transaction; not collection/export.
    // The transaction and Rules still validate the physical receipt and claim.
    const partialCancelAllowed = !retainedEvidence && !accessDenied && !changed && !contradicted
        && canonical.complete && !canonical.failure && !initial.readFailure && !checked.readFailure
        && !['exam/feature-disabled','exam/history-preparing'].includes(writeStatus.code)
        && readFailure === 'failed-precondition'
        && sources.filter(source => !source.complete).every(source =>
            ['legacy-title','legacy-month','exam-expense-month'].includes(source.source)
            && source.failure === 'failed-precondition');
    slot.partialCancellationEvidence = partialCancelAllowed ? {
        ids: new Set(canonical.rows.map(row => row.id)), observation, checkedAt: Date.now(),
    } : null;
    const directCollectionReady = !accessDenied && _examCollector(slot.context) && globalThis.navigator?.onLine !== false
        && !['exam/feature-disabled','exam/history-preparing'].includes(writeStatus.code);
    const evidence = { period: period.periodKey, label: examPeriodLabel(period.periodKey), state: verifiedComplete ? 'COMPLETE' : 'PARTIAL',
        verifiedComplete, strictCompleteness: queryComplete,
        canCollect: directCollectionReady, directCollectionReady, ledger, writeStatus,
        cancellationTrial: verifiedComplete && slot.cancellationOptInVerified,
        coveragePhase: stableCoverage ? checkedCoverage.phase : '', coverageRevision: stableCoverage ? checkedCoverage.revision : null,
        queryComplete, retainedEvidence, accessDenied, readFailure, readFailureStep: firstFailure?.readFailureStep || null,
        queries: sources.map(s => ({ source: s.source, pages: s.pageCount, documents: s.documentCount, unique: s.rows.length,
            counts: s.counts, countCalls: s.countCalls, sealedCount: s.sealedCount, tailChecks: s.tailChecks, rewinds:s.rewinds,
            failure: s.failure, failureStep: s.failureStep, complete: s.complete })), coverageReads: checked === initial ? 1 : 2,
        contextKey: slot.context.key };
    _rememberExamExportEvidence(evidence, slot.context, observation, Date.now());
    return evidence;
}

async function _readExamWriteStatus(context, period, view, assertCurrent) {
    if (view?.period === period && view.canCollect && !view.retainedEvidence && view.writeStatus?.coverage
        && view.freshnessState === 'CURRENT' && Date.now() - view.lastSuccessfulReadAt <= EXAM_CACHE_AGE_MS) return view.writeStatus;
    let step = 'quarter/club';
    try {
        return (await _serverExamAuthority(context, period, (name, operation) => {
            step = name;
            return readWithDeadline(operation, undefined, assertCurrent);
        })).writeStatus;
    } catch (error) {
        return _examPointReadStatus(error, step);
    }
}

function _examError(code = 'EXAM_QUARTER_WRITE_PENDING_ACTIVATION', message = EXAM_READ_ONLY_MESSAGE) {
    return Object.assign(new Error(message), { code });
}

const EXAM_CHECKPOINT_STATUS = Object.freeze({
    unchecked: ['exam/cancel-checkpoint-unverified', 'Chưa xác minh được mốc đối soát Hủy.'],
    checking: ['exam/cancel-checkpoint-checking', 'Đang xác minh mốc đối soát Hủy…'],
    notOpen: ['exam/cancel-checkpoint-not-open', 'CLB chưa mở mốc đối soát Hủy'],
    unverified: ['exam/cancel-checkpoint-unverified', 'Mốc đối soát Hủy chưa được máy chủ xác nhận.'],
    denied: ['exam/cancel-checkpoint-permission', 'Tài khoản chưa có quyền đọc mốc đối soát Hủy.'],
    unavailable: ['exam/cancel-checkpoint-unavailable', 'Chưa kết nối được máy chủ để xác minh mốc đối soát Hủy.'],
    offline: ['exam/cancel-offline', 'Thiết bị đang ngoại tuyến. Kết nối lại để xác minh phiếu.'],
});

function _examCheckpointStatus(state) {
    const [code, message] = EXAM_CHECKPOINT_STATUS[state] || ['', ''];
    return { state, code, message };
}

function _examCheckpointContextMatches(previous, current) {
    return current?.scopeKey === previous?.scopeKey && current?.db === previous?.db;
}

async function _readExamCheckpoint(context, assertCurrent, options) {
    assertCurrent();
    const sdk = _sdk();
    const ref = sdk.doc(context.db, 'clubs', context.clubId, 'settings', EXAM_EXPORT_CHECKPOINT_ID);
    const snapshot = await readConfirmedServerSnapshot(sdk.getDocFromServer, ref, assertCurrent, options);
    const receivedAt = Date.now();
    if (!snapshot.exists()) throw _examError('reports/checkpoint-not-activated');
    const mark = snapshot.data();
    if (mark?.schema !== EXAM_EXPORT_CHECKPOINT_SCHEMA) throw _examError('reports/checkpoint-policy-unverified');
    const committedAt = typeof mark.at?.toMillis === 'function' ? mark.at.toMillis() : null;
    if (!Number.isFinite(committedAt)) throw _examError('reports/checkpoint-invalid');
    if (mark.period === '' && mark.receiptId === '') return {revision:'baseline', committedAt, receivedAt, documents:1};
    if (!isExamPeriod(mark.period) || !mark.receiptId || examParticipantKey(mark.receiptId) !== mark.receiptId)
        throw _examError('reports/checkpoint-invalid');
    return {revision:mark.period + '/' + mark.receiptId, committedAt, receivedAt, documents:1};
}

function _examCheckpointFailure(error) {
    switch (error?.code?.split('/').at(-1)) {
        case 'checkpoint-not-activated':
        case 'checkpoint-policy-unverified': return 'notOpen';
        case 'permission-denied': return 'denied';
        case 'checkpoint-invalid':
        case 'snapshot-unverified': return 'unverified';
        case 'cancel-offline': return 'offline';
        default: return 'unavailable';
    }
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
    if (!_examCollector(current) || current.key !== intent?.contextKey
        || (intent.evidenceOwner && intent.evidenceOwner !== _monthEvidenceOwner())) return false;
    const profile = _examProfile(intent.profileId);
    return !!profile && profile.branch === intent.branch && profile.belt === intent.belt;
}

async function _readDirectExamProfileEvidence(context, period, profileId, assertCurrent, { displayName = '', examTitle = '' } = {}) {
    const sdk = _sdk();
    if (typeof sdk.getDocsFromServer !== 'function' || typeof sdk.query !== 'function'
        || typeof sdk.where !== 'function' || typeof sdk.limit !== 'function') {
        throw _examError('exam/direct-evidence-sdk-unavailable', 'Chưa tải được chức năng xác minh lệ phí thi. Vui lòng tải lại trang.');
    }
    assertCurrent();
    const col = sdk.collection(context.db || _db(), 'clubs', context.clubId, 'transactions');
    const name = String(displayName || '').trim();
    const id = String(profileId || '').trim();
    const title = String(examTitle || '').trim();
    const laneKeys = new Set();
    const lanes = [];
    const addLane = (field, value) => {
        const v = String(value || '').trim();
        const key = field + '\u0000' + v;
        if (!v || laneKeys.has(key)) return;
        laneKeys.add(key); lanes.push([field, v]);
    };
    // New/current receipts use profileId. Historical receipts used several name fields.
    // These are bounded equality queries scoped to this one athlete; they replace the
    // old whole-quarter certificate dependency without turning absence into a blind guess.
    addLane('profileId', id);
    addLane('studentName', name);
    addLane('profileName', name);
    addLane('description', name);
    if (name && title) addLane('description', `${name} (${title})`);
    if (id !== name) addLane('description', id);

    const rows = new Map();
    let readCount = 0;
    for (const [field, value] of lanes) {
        assertCurrent();
        const queryRef = sdk.query(col, sdk.where(field, '==', value), sdk.limit(201));
        const snapshot = await readWithDeadline(() => sdk.getDocsFromServer(queryRef), undefined, assertCurrent);
        assertCurrent();
        if (!isServerConfirmedSnapshot(snapshot) || !Array.isArray(snapshot.docs)) {
            throw _examError('finance/snapshot-unverified', 'Chưa xác minh được phiếu lệ phí thi từ máy chủ.');
        }
        readCount++;
        if (snapshot.docs.length >= 201) {
            throw _examError('exam/profile-receipt-limit', 'Hồ sơ có quá nhiều phiếu để xác minh an toàn trong một thao tác.');
        }
        for (const item of snapshot.docs) {
            if (!item?.id || rows.has(item.id)) continue;
            rows.set(item.id, { ...item.data(), id:item.id });
        }
    }
    const allRows = [...rows.values()];
    const relevant = allRows.filter(row => {
        if (!hasExamPayment(row)) return false;
        const explicit = isExamPeriod(row.examPeriod) ? row.examPeriod : '';
        const parsed = explicit || resolveExamPeriod(row, 'PAYMENT').periodKey
            || (_normalizeMonth(row.txMonth) ? quarterFromMonth(row.txMonth).periodKey : '');
        return parsed === period;
    });
    const cancelled = relevant.filter(row => row.examPaidCancelled === true || receiptExamCancellation(row));
    const paid = relevant.filter(row => row.examPaidCancelled !== true && !receiptExamCancellation(row));
    return { rows:allRows, paid, cancelled, readCount };
}

function _ledgerOrPaymentMonth({ or, where }, month) {
    return or(where('txMonth', '==', month), where('paymentMonth', '==', month), where('month', '==', month));
}

async function _readServerCompleteMonth(contexts, reason, assertCurrent, onServerRequest) {
    const ctx = contexts[0];
    const colRef = _sdk().collection(_db(), 'clubs', ctx.clubId, 'transactions');
    const current = () => contexts.every(_evidenceContextCurrent);
    const evidence = await readFinancialMonthEvidence({
        colRef, months:contexts.map(item=>item.month), reason, assertCurrent, onServerRequest,
    });
    const result = {...evidence, ok:evidence.serverComplete, contextStillCurrent:current(), context:ctx, assertCurrent,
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
        this.invalidateMonthProjection();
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
        this.invalidateMonthProjection();
        const finishEdit = _trackReceiptEdit(id);
        let committed = false;
        try {
            await updateDoc(doc(_db(), 'clubs', _clubId(), 'transactions', id), wirePatch);
            committed = true;
        } finally { finishEdit(committed); }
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
        const localBefore = window.getLocalFinanceTransactionById?.(id) || null;
        const finishEdit = _trackReceiptEdit(id);
        let committed = false;
        try {
            await deleteDoc(doc(_db(), 'clubs', clubId, 'transactions', id));
            committed = true;
        } catch (error) {
            if (error && (error.code === 'permission-denied' || /insufficient permissions/i.test(error.message || ''))) {
                error.message = '[FinanceService] Tài khoản chưa được Firestore Rules cấp quyền xóa giao dịch: ' + (error.message || 'permission-denied');
            }
            throw error;
        } finally { finishEdit(committed); }
        _invalidateAccountingMonths(_accountingMonthsForRows([localBefore]), 'finance-delete');
        try { _projectCommitted([], [id], scope, 'finance-delete'); }
        catch (error) { console.warn('[FinanceService] committed delete projection failed:', error); }
    },

    async cancelExamPayment({ receiptId, profileId, period, reason, revision: suppliedRevision = '', amount: suppliedAmount = 0 } = {}) {
        const requestedPeriod = _examPeriodContext(period);
        const context = _examContext(requestedPeriod || undefined);
        const db = window.__store?.db;
        if (!_examCollector(context)) throw _examError('exam/cancel-held', EXAM_CANCEL_MESSAGE);
        if (globalThis.navigator?.onLine === false) {
            throw _examError('exam/cancel-offline', 'Thiết bị đang ngoại tuyến. Kết nối lại để xác minh phiếu.');
        }
        const receiptKey = examParticipantKey(receiptId), profileKey = examParticipantKey(profileId);
        if (!receiptKey || !profileKey || context.period.periodKey !== period) {
            throw _examError('exam/cancel-context', 'Phiếu hoặc quý thi đã thay đổi.');
        }
        if (!validExamCancellationReason(reason)) throw _examError('exam/cancel-reason', 'Nhập lý do Hủy từ 1 đến 240 ký tự.');
        const key = JSON.stringify([context.key, receiptKey]);
        if (examCancellationFlights.has(key)) return examCancellationFlights.get(key);
        const assertCurrent = () => {
            if (_examContext(requestedPeriod || undefined)?.key !== context.key || window.__store?.db !== db) {
                throw _examError('finance/write-context-stale', 'Tài khoản, CLB hoặc quý thi đã thay đổi.');
            }
        };
        // R6: Hủy no longer performs client transaction.get()/batchGet. Use the
        // exact receipt identity already rendered to the operator; Firestore Rules
        // re-check receipt + active claim atomically at batch commit time.
        const localTx = (window.__store?.transactions || []).find(row => String(row?.id || row?.txId || '') === receiptKey) || {};
        const candidate = this.examCancellationCandidate(profileKey) || {};
        const supplied = String(suppliedRevision || '').trim();
        const storedRevision = String(localTx.examWriteRevision || localTx.paymentRevision
            || candidate.examWriteRevision || candidate.paymentRevision || candidate.revision || '').trim();
        const aliasValues = new Set([localTx.profileId, localTx.studentId, localTx.memberId, localTx.memberID,
            localTx.studentName, localTx.profileName, localTx.description, candidate.profileId, candidate.displayName]
            .filter(Boolean).map(value => String(value).trim()));
        const exactLegacyCandidate = (candidate.id === receiptKey && candidate.profileId === profileKey && Number(candidate.amount || 0) > 0)
            || (String(localTx.id || localTx.txId || '') === receiptKey && String(localTx.examPeriod || '') === period
                && aliasValues.has(profileKey) && (Number(localTx.examAmount || 0) > 0 || localTx.type === 'Lệ phí thi'));
        const revision = supplied || storedRevision || (exactLegacyCandidate ? EXAM_LEGACY_CANCELLATION_REVISION : '');
        const amount = Number(suppliedAmount || localTx.examAmount || candidate.examAmount || candidate.amount
            || (localTx.type === 'Lệ phí thi' ? localTx.amount : 0) || 0);
        if (!revision || !Number.isSafeInteger(amount) || amount <= 0) {
            throw _examError('exam/cancel-evidence-missing', 'Phiếu Thi đai chưa đủ dữ liệu để Hủy. Hãy tải lại danh sách rồi thử lại.');
        }
        const claimMode = revision === DIRECT_EXAM_REVISION ? 'required' : 'auto';
        const id = { receiptId: receiptKey, profileId: profileKey, period, revision, amount, claimMode };
        const flight = Promise.resolve().then(() => {
            assertCurrent();
            if (globalThis.navigator?.onLine === false) throw _examError('exam/cancel-offline', _examCheckpointStatus('offline').message);
            this.invalidateMonthProjection();
            return commitExamCancellation({ sdk: _sdk(), db, context, id, reason: reason.trim(), assertCurrent });
        })
            .then(result => {
                assertCurrent();
                if (_rememberExamCancellation(context, receiptKey, period)) {
                    window.requestExamQuarterRefresh?.('exam-cancellation-ack', { refresh: true, afterPending: true, afterCommit: true });
                }
                // Hide the acknowledged receipt from the active Học phí table immediately.
                // The server document is retained for financial/audit history and the
                // listener will later project its cancellation marker authoritatively.
                window.invalidateList?.('tx.txList', 'exam-cancellation-ack');
                window.invalidateDashboard?.('exam-cancellation-ack');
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


    isReceiptEditPending(id) {
        return _pendingReceiptEdits.has(_receiptEditKey(id));
    },

    getReceiptSignatures(rows) {
        return _receiptSignatures(rows);
    },

    /** The shared settings listener supplies a server-confirmed marker for RAM evidence. */
    getVerifiedFinancialMonthStamp(month) {
        const context = _evidenceContext(month);
        return _evidenceContextCurrent(context) ? _verifiedMonthlySettingsStamp(context) : '';
    },

    /** Only an independently verified, still-current snapshot can certify the month's totals. */
    getCurrentMonthProjection({ month } = {}) {
        const ctx = _evidenceContext(month);
        const coverageStamp = _coverageCompleteForContext(ctx);
        const proof = _verifiedMonthProjection;
        const complete = !!coverageStamp && proof?.month === ctx.month && proof.stamp === coverageStamp
            && proof.listenerEvidence === window.__store.transactionCoverage.pageEvidence
            && proof.mutation === _monthProjectionMutation && _evidenceContextCurrent(proof.context);
        return { complete, context:ctx, rows:complete ? proof.rows : [], coverageStamp:complete ? coverageStamp : '',
            proof:complete ? proof : null };
    },

    invalidateMonthProjection() {
        _monthProjectionMutation++;
        _verifiedMonthProjection = null;
        _dashboardMonthProjection = null;
    },

    invalidateAccountingMonths(months, reason = 'finance-accounting-mutation') {
        return _invalidateAccountingMonths(months, reason);
    },

    getDashboardMonthProjection({ month } = {}) {
        const strict = this.getCurrentMonthProjection({ month });
        if (strict?.complete) {
            const totals = computeMonthlyFinanceHistory(strict.rows, [strict.context.month])[strict.context.month];
            return { ...strict, source:'strict-current-month-projection', totals, unsafeFinancialRows:0 };
        }
        const ctx = _evidenceContext(month);
        const proof = _dashboardMonthProjection;
        const current = proof?.complete === true && proof.month === ctx.month && proof.mutation === _monthProjectionMutation
            && proof.listenerEvidence === window.__store?.transactionCoverage?.pageEvidence
            && _evidenceContextCurrent(proof.context) && proof.context.clubId === ctx.clubId && proof.context.readMode === ctx.readMode
            && proof.context.evidenceEpoch === ctx.evidenceEpoch;
        if (current) return { ...proof };
        if (proof?.month === ctx.month && proof?.complete === false) return { ...proof };
        return { complete:false, code:'dashboard/display-proof-missing', month:ctx.month, context:ctx, rows:[], totals:null };
    },

    verifyDashboardMonthProjection({ month, reason = 'dashboard-display-recovery' } = {}) {
        const strict = this.getCurrentMonthProjection({ month });
        if (strict?.complete) return Promise.resolve(this.getDashboardMonthProjection({ month }));
        const ctx = _evidenceContext(month);
        const source = _dashboardDisplayCoverage(ctx);
        const canonicalRevision = source.ok ? Number(source.evidence?.meta?.canonical?.revision || 0) : 0;
        const key = JSON.stringify([ctx.clubId,ctx.uid,ctx.month,ctx.readMode,ctx.evidenceEpoch ? 1 : 0,canonicalRevision,_monthProjectionMutation]);
        if (_dashboardMonthProjectionFlight?.key === key) return _dashboardMonthProjectionFlight.promise;
        _dashboardMonthProjectionMetrics.triggerCount++;
        _dashboardMonthProjectionMetrics.lastReason = reason;
        _dashboardMonthProjectionMetrics.active++;
        _dashboardMonthProjectionMetrics.peak = Math.max(_dashboardMonthProjectionMetrics.peak,_dashboardMonthProjectionMetrics.active);
        const promise = Promise.resolve().then(() => {
            const proof = _buildDashboardMonthProjection(ctx, reason);
            if (proof.complete && _evidenceContextCurrent(ctx) && proof.listenerEvidence === window.__store?.transactionCoverage?.pageEvidence
                && proof.mutation === _monthProjectionMutation) _dashboardMonthProjection = proof;
            else if (!proof.complete) _dashboardMonthProjection = Object.freeze({ ...proof, context:ctx, mutation:_monthProjectionMutation });
            const result = this.getDashboardMonthProjection({ month });
            _dashboardMonthProjectionMetrics.lastResult = result;
            return result;
        }).finally(() => {
            _dashboardMonthProjectionMetrics.active = Math.max(0,_dashboardMonthProjectionMetrics.active - 1);
            if (_dashboardMonthProjectionFlight?.promise === promise) _dashboardMonthProjectionFlight = null;
        });
        _dashboardMonthProjectionFlight = { key, promise };
        return promise;
    },

    getDashboardMonthProjectionDiagnostics({ month } = {}) {
        const projection = this.getDashboardMonthProjection({ month });
        return Object.freeze({ month:projection.month || _normalizeMonth(month), complete:projection.complete === true,
            source:projection.source || '', code:projection.code || '', unsafeFinancialRows:projection.unsafeFinancialRows || 0,
            revision:projection.revision || null, triggerCount:_dashboardMonthProjectionMetrics.triggerCount,
            flightPeak:_dashboardMonthProjectionMetrics.peak, inFlight:!!_dashboardMonthProjectionFlight,
            lastReason:_dashboardMonthProjectionMetrics.lastReason });
    },

    async verifyCurrentMonthProjection({ month, serverReviewRevision = '', reason = '' } = {}) {
        _verifiedMonthProjection = null;
        const context = _evidenceContext(month);
        const stamp = _coverageCompleteForContext(context);
        if (!stamp || !['admin','owner'].includes(window.__verifiedAuthContextState?.role)) {
            return { complete:false, code:'finance/snapshot-unverified' };
        }
        const listenerEvidence = window.__store.transactionCoverage.pageEvidence;
        const mutation = _monthProjectionMutation;
        const evidence = await this.getCompleteMonthEvidence({ month, serverReviewRevision,
            reason:serverReviewRevision ? 'finance-cache-integrity-recovery'
                : reason === 'finance-server-complete-auto-verification' ? reason : 'finance-cache-manual-verification' });
        if (!evidence.serverComplete || evidence.source !== 'certified-accounting-months') {
            return { ...evidence, complete:false };
        }
        if (!_evidenceContextCurrent(context) || _coverageCompleteForContext(context) !== stamp
            || window.__store.transactionCoverage.pageEvidence !== listenerEvidence || mutation !== _monthProjectionMutation
            || evidence.monthStamps[context.month] !== stamp) {
            return { ...evidence, complete:false, code:'finance/coverage-changed' };
        }
        if (!_sameReceiptSet(listenerEvidence.rows.canonical, evidence.sourceRows)) {
            return { ...evidence, complete:false, code:'finance/projection-source-mismatch' };
        }
        _verifiedMonthProjection = Object.freeze({ context, month:context.month, stamp, listenerEvidence, mutation,
            rows:Object.freeze(evidence.sourceRows.map(row => Object.freeze(row))), serverReviewRevision });
        return { ...evidence, ...this.getCurrentMonthProjection({ month }) };
    },

    /** Batched month proof for a single operation. No cross-operation legacy cache. */
    async getCompleteMonthEvidence({ month, months = [month], reason = 'financial-write-evidence',
        expectedContext = null, serverReviewRevision = '' } = {}) {
        const period = [...new Set(months.map(_normalizeMonth))].sort();
        const contexts = period.map(value => _evidenceContext(value, expectedContext));
        const ctx = contexts[0];
        const failure = (code, current, error) => ({ok:false,serverComplete:false,contextStillCurrent:current,
            rows:[],verifiedMonths:[],context:ctx,reason,code,error,source:error?.diagnostic?.source,
            diagnostic:error?.diagnostic});
        if (!ctx?.clubId || !ctx.month || !period.length || period.length > 12) return failure('SERVER_EVIDENCE_UNVERIFIED',false);
        const current = () => contexts.every(_evidenceContextCurrent);
        if (!current()) return failure('FINANCE_EVIDENCE_CONTEXT_STALE',false);
        const stamps = contexts.map(_verifiedMonthlySettingsStamp);
        const key = JSON.stringify([ctx.clubId,ctx.uid,ctx.generation,ctx.sessionEpoch,ctx.authGeneration,
            ctx.evidenceOwner,contexts.map(c=>[c.month,c.readMode]),stamps,serverReviewRevision]);
        const prior = [..._completeEvidenceFlights].find(entry => entry.key === key
            && entry.db === ctx.evidenceDb && entry.epoch === ctx.evidenceEpoch);
        if (prior) {
            _evidenceMetrics.singleFlightHits++;
            return prior.flight;
        }
        const entry = { key, db:ctx.evidenceDb, epoch:ctx.evidenceEpoch };
        const assertCurrent = () => _monthReadGuard(contexts, stamps);
        const flight = _runMonthReader(entry, assertCurrent,
            onRequest => _readServerCompleteMonth(contexts, reason, assertCurrent, onRequest))
            .catch(err=>failure(current() ? err.code || 'SERVER_EVIDENCE_UNVERIFIED' : 'FINANCE_EVIDENCE_CONTEXT_STALE',current(),err));
        entry.flight = flight;
        _completeEvidenceFlights.add(entry);
        try { return await flight; }
        finally { _completeEvidenceFlights.delete(entry); }
    },

    getDirectTuitionReadDiagnostics() { return _tuitionReadDiagnostics.map(row => ({...row})); },
    captureFinancialWriteContext() { return _financialWriteContext(); },
    isFinancialWriteContextCurrent(ctx) { return _financialWriteContextCurrent(ctx); },
    financialWriteContextToken(ctx) { return _financialWriteContextToken(ctx); },

    prepareTuitionReceiptEvidence({ studentName, profileId = '', branch = '', expectedContext = null } = {}) {
        const name = String(studentName || '').trim();
        const stableId = String(profileId || name).trim();
        const context = expectedContext || _financialWriteContext();
        if (!name || !stableId || !_financialWriteContextCurrent(context)) return null;
        const key = _tuitionPreflightKey(context, { studentName:name, profileId:stableId, branch });
        const prior = _tuitionReceiptPreflights.get(key);
        const now = _tuitionNow();
        if (prior && !prior.invalidated && prior.observation === _tuitionReceiptObservationFor(context, { studentName:name, profileId:stableId })
            && (!prior.completedAt || now - prior.completedAt <= TUITION_RECEIPT_PREFLIGHT_TTL_MS)) return prior.flight;
        for (const [otherKey, entry] of _tuitionReceiptPreflights) {
            if (otherKey === key) continue;
            if (entry.context?.clubId === context.clubId && entry.context?.uid === context.uid && entry.studentName !== name) {
                _tuitionReceiptPreflightMetrics.cancelledModal++;
                _tuitionReceiptPreflights.delete(otherKey);
                entry.invalidated = 'modal-reopened-another-student';
            }
        }
        const entry = { key, context:{...context}, studentName:name, profileId:stableId, branch:String(branch || '').trim(),
            observation:_tuitionReceiptObservationFor(context, { studentName:name, profileId:stableId }), startedAt:now, completedAt:0, evidence:null, error:null, invalidated:'' };
        _tuitionReceiptPreflightMetrics.started++;
        entry.flight = this.getTuitionReceiptEvidenceForWrite({ studentName:name, profileId:stableId,
            targetMonths:[], expectedContext:context }).then(evidence => {
                entry.completedAt = _tuitionNow();
                entry.evidence = evidence;
                return evidence;
            }, error => {
                entry.completedAt = _tuitionNow();
                entry.error = error;
                throw error;
            });
        // Modal preflight is intentionally detached. Avoid an unhandled rejection;
        // the final click will independently use the stored result/error or reread.
        void entry.flight.catch(() => {});
        _tuitionReceiptPreflights.set(key, entry);
        return entry.flight;
    },

    async useTuitionReceiptPreflight({ studentName, profileId = '', branch = '', expectedContext = null } = {}) {
        const name = String(studentName || '').trim();
        const stableId = String(profileId || name).trim();
        const context = expectedContext || _financialWriteContext();
        const key = _tuitionPreflightKey(context, { studentName:name, profileId:stableId, branch });
        const entry = _tuitionReceiptPreflights.get(key);
        if (!entry || entry.invalidated || entry.observation !== _tuitionReceiptObservationFor(context, { studentName:name, profileId:stableId })) return { reused:false, evidence:null, reason:'missing' };
        const current = _financialWriteContext();
        if (!_financialWriteContextCurrent(context) || current.sessionEpoch !== entry.context.sessionEpoch
            || current.authGeneration !== entry.context.authGeneration || current.generation !== entry.context.generation) {
            _tuitionReceiptPreflightMetrics.contextRejected++;
            _tuitionReceiptPreflights.delete(key);
            entry.invalidated = 'context-changed';
            return { reused:false, evidence:null, reason:'context-changed' };
        }
        let evidence;
        try { evidence = entry.evidence || await entry.flight; }
        catch (_) { return { reused:false, evidence:null, reason:'preflight-failed' }; }
        const ageMs = _tuitionNow() - Number(entry.completedAt || 0);
        if (!entry.completedAt || ageMs > TUITION_RECEIPT_PREFLIGHT_TTL_MS) {
            _tuitionReceiptPreflightMetrics.expired++;
            _tuitionReceiptPreflights.delete(key);
            entry.invalidated = 'expired';
            return { reused:false, evidence:null, reason:'expired', ageMs };
        }
        _tuitionReceiptPreflightMetrics.used++;
        return { reused:true, evidence, ageMs, startedAt:entry.startedAt, completedAt:entry.completedAt };
    },

    invalidateTuitionReceiptPreflight({ studentName = '', profileId = '' } = {}) {
        const name = String(studentName || '').trim(), stableId = String(profileId || '').trim();
        const context = _financialWriteContext();
        const key = _tuitionObservationKey(context, { studentName:name, profileId:stableId || name });
        _tuitionReceiptObservations.set(key, Number(_tuitionReceiptObservations.get(key) || 0) + 1);
        _invalidateTuitionReceiptPreflights(entry => (!name || entry.studentName === name)
            && (!stableId || entry.profileId === stableId), 'payment-observation-changed');
    },

    getTuitionReceiptPreflightMetrics() { return { ..._tuitionReceiptPreflightMetrics, observationScopes:_tuitionReceiptObservations.size,
        active:_tuitionReceiptPreflights.size, ttlMs:TUITION_RECEIPT_PREFLIGHT_TTL_MS,
        softSlowMs:TUITION_DIRECT_SOFT_SLOW_MS, hardDeadlineMs:TUITION_DIRECT_HARD_DEADLINE_MS }; },

    emitTuitionWriteStatus(stage, state = 'active') { _emitTuitionDirectStatus({ stage, state }); },

    async getTuitionProfileForWrite({ studentName, expectedContext = null } = {}) {
        const name = String(studentName || '').trim();
        const context = expectedContext || _financialWriteContext();
        const scope = _directTuitionScope(context, name);
        const sdk = _sdk();
        const ref = sdk.doc(scope.db, 'clubs', context.clubId, 'profiles', name);
        const { snapshot, diagnostic } = await _readDirectTuitionEvidence(scope, {
            step: 'profile', transport: 'get-doc', queryKey: 'profile:get-doc',
            read: () => sdk.getDocFromServer(ref),
        });
        scope.assertCurrent();
        if (!snapshot.exists()) throw _directTuitionError('tuition/profile-missing', diagnostic);
        return { profile: { ...snapshot.data(), id: name }, assertCurrent: scope.assertCurrent,
            readCount: 1, transport: 'get-doc', diagnostic };
    },

    async getTuitionProfileForDelete({ studentName, expectedContext = null } = {}) {
        const name = String(studentName || '').trim();
        const context = expectedContext || _financialWriteContext();
        if (!name || !_financialWriteContextCurrent(context)) {
            throw Object.assign(new Error('Phiên học phí đã thay đổi.'), { code:'finance/write-context-stale' });
        }
        const assertCurrent = () => {
            if (!_financialWriteContextCurrent(context)) {
                throw Object.assign(new Error('Phiên học phí đã thay đổi.'), { code:'finance/write-context-stale' });
            }
        };
        const sdk = _sdk();
        if (typeof sdk.getDocsFromServer !== 'function' || typeof sdk.query !== 'function'
            || typeof sdk.where !== 'function' || typeof sdk.documentId !== 'function' || typeof sdk.limit !== 'function') {
            return this.getTuitionProfileForWrite({ studentName:name, expectedContext:context });
        }
        const col = sdk.collection(context.db || _db(), 'clubs', context.clubId, 'profiles');
        const q = sdk.query(col, sdk.where(sdk.documentId(), '==', name), sdk.limit(1));
        const snapshot = await readWithDeadline(() => sdk.getDocsFromServer(q), undefined, assertCurrent);
        assertCurrent();
        if (!isServerConfirmedSnapshot(snapshot) || !Array.isArray(snapshot.docs)) {
            throw Object.assign(new Error('Chưa xác minh được hồ sơ học phí từ máy chủ.'), { code:'finance/snapshot-unverified' });
        }
        if (snapshot.docs.length !== 1 || snapshot.docs[0].id !== name) {
            throw Object.assign(new Error('Không tìm thấy hồ sơ võ sinh trên máy chủ.'), { code:'tuition/profile-missing' });
        }
        return { profile:{ ...snapshot.docs[0].data(), id:name }, assertCurrent, readCount:1, transport:'run-query' };
    },

    async getTuitionReceiptEvidenceForWrite({
        studentName, profileId = '', targetMonths = [], expectedContext = null, forReversal = false,
    } = {}) {
        const name = String(studentName || '').trim();
        const stableId = String(profileId || name).trim();
        const months = [...new Set((Array.isArray(targetMonths) ? targetMonths : []).map(_normalizeMonth).filter(Boolean))].sort();
        const context = expectedContext || _financialWriteContext();
        const scope = _directTuitionScope(context, name);
        const sdk = _sdk();
        if (!['getDocsFromServer', 'query', 'collection', 'where', 'limit'].every(fn => typeof sdk[fn] === 'function')) {
            throw Object.assign(new Error('Chưa tải được chức năng xác minh phiếu học phí.'), {
                code: 'tuition/direct-evidence-sdk-unavailable',
            });
        }
        const col = sdk.collection(scope.db, 'clubs', context.clubId, 'transactions');
        const read = (q, strategy) => _readDirectTuitionEvidence(scope, {
            step: 'receipts', transport: strategy, requireDocs: true,
            queryKey: JSON.stringify(['receipts', strategy, stableId, name]),
            read: () => sdk.getDocsFromServer(q),
        });
        const rows = new Map();
        const mergeReceipts = docs => {
            for (const item of docs) {
                if (!item?.id || rows.has(item.id)) continue;
                rows.set(item.id, { ...item.data(), id: item.id });
            }
        };
        let readCount = 0, serverComplete = true, diagnostic;
        if (!forReversal && typeof sdk.or === 'function') {
            // The financial converter may omit fields from quarantined receipts.
            // Use stored values to count Firestore matches, then decode the same rows.
            const usesRawCollection = typeof col.withConverter === 'function';
            const rawCol = usesRawCollection ? col.withConverter(null) : col;
            const q = sdk.query(rawCol, sdk.or(sdk.where('profileId', '==', stableId),
                sdk.where('description', '==', name)), sdk.limit(_receiptUnionLimit));
            const result = await read(q, 'combined-or');
            readCount = 1;
            diagnostic = result.diagnostic;
            let profileIdLaneCount = 0, descriptionLaneCount = 0;
            for (const item of result.snapshot.docs) {
                if (!item?.id) throw _directTuitionError('finance/snapshot-unverified', diagnostic);
                if (rows.has(item.id)) continue;
                const stored = item.data();
                const matchesProfileId = stored?.profileId === stableId;
                const matchesDescription = stored?.description === name;
                if (!matchesProfileId && !matchesDescription) {
                    throw _directTuitionError('finance/snapshot-unverified', diagnostic);
                }
                if (matchesProfileId) profileIdLaneCount++;
                if (matchesDescription) descriptionLaneCount++;
                const row = usesRawCollection ? decodeFinancialDocument(stored, item.id) : stored;
                rows.set(item.id, { ...row, id: item.id });
            }
            // Each original lane has its own limit. A receipt matching both counts
            // against both limits, but supplies positive evidence only once.
            serverComplete = result.snapshot.docs.length < _receiptUnionLimit
                && profileIdLaneCount < _receiptLaneLimit
                && descriptionLaneCount < _receiptLaneLimit;
        } else {
            // Reversals and SDKs without OR use the original bounded queries.
            // An OR request error propagates to the caller.
            for (const [field, value] of [['profileId', stableId], ['description', name]]) {
                const q = sdk.query(col, sdk.where(field, '==', value), sdk.limit(_receiptLaneLimit));
                try {
                    const result = await read(q, field);
                    readCount++;
                    diagnostic = result.diagnostic;
                    if (result.snapshot.docs.length >= _receiptLaneLimit) serverComplete = false;
                    mergeReceipts(result.snapshot.docs);
                } catch (error) {
                    error.evidenceReadCount = readCount + Number(error.diagnostic?.newSdkRequest || 0);
                    throw error;
                }
            }
        }
        scope.assertCurrent();
        return { rows: [...rows.values()], serverComplete, readCount,
            targetMonths: months, assertCurrent: scope.assertCurrent, diagnostic };
    },

    async guardAtomicPaymentTransaction(transaction, { expectedContext = null, tuition = null, examIntent = null } = {}) {
        const context = expectedContext || _financialWriteContext();
        if (!_financialWriteContextCurrent(context)) throw Object.assign(new Error('Financial write context đã thay đổi.'), { code:'finance/write-context-stale' });
        const assertCurrent = () => {
            if (!_financialWriteContextCurrent(context)) throw Object.assign(new Error('Financial write context đã thay đổi.'), { code:'finance/write-context-stale' });
        };
        const sdk = _sdk(), db = _db();
        if (!transaction || typeof transaction.get !== 'function') throw Object.assign(new Error('Firestore transaction guard chưa sẵn sàng.'), { code:'finance/transaction-guard-unavailable' });
        const checks = [];
        if (tuition) {
            const name = String(tuition.studentName || '').trim();
            const months = [...new Set((Array.isArray(tuition.targetMonths) ? tuition.targetMonths : []).map(_normalizeMonth).filter(Boolean))].sort();
            if (!name || !months.length) throw Object.assign(new Error('Kỳ học phí không hợp lệ.'), { code:'tuition/invalid-guard' });
            const profileRef = sdk.doc(db, 'clubs', context.clubId, 'profiles', name);
            checks.push({ kind:'tuition', name, months, branch:String(tuition.branch || '').trim(), ref:profileRef, snap:await transaction.get(profileRef) });
            assertCurrent();
        }
        if (examIntent) {
            if (!_currentExamIntent(examIntent)) throw _examError('finance/write-context-stale', 'Phiên hoặc hồ sơ Thi đai đã thay đổi.');
            const claimRef = _claimRef(examIntent, examIntent.period, examIntent.profileId);
            checks.push({ kind:'exam', intent:examIntent, ref:claimRef, snap:await transaction.get(claimRef) });
            assertCurrent();
        }
        for (const check of checks) {
            if (check.kind === 'tuition') {
                if (!check.snap.exists()) throw Object.assign(new Error('Không tìm thấy hồ sơ võ sinh trên máy chủ.'), { code:'tuition/profile-missing' });
                const profile = check.snap.data() || {};
                if (check.branch && String(profile.branch || check.branch).trim() !== check.branch) {
                    throw Object.assign(new Error('Cơ sở của võ sinh vừa thay đổi.'), { code:'tuition/intent-branch-stale' });
                }
                if (profile.feeExempt === true) throw Object.assign(new Error('Võ sinh đang được miễn học phí.'), { code:'tuition/non-chargeable-fee-exempt' });
                const skipped = new Set((Array.isArray(profile.skippedMonths) ? profile.skippedMonths : []).map(_normalizeMonth).filter(Boolean));
                if (check.months.some(month => skipped.has(month))) throw Object.assign(new Error('Kỳ học phí có tháng được bỏ qua.'), { code:'tuition/non-chargeable-skipped-month' });
                const paid = new Set((Array.isArray(profile.paidMonths) ? profile.paidMonths : []).map(_normalizeMonth).filter(Boolean));
                const paidUntil = _normalizeMonth(profile.paidUntil);
                if (check.months.some(month => paid.has(month) || (paidUntil && month <= paidUntil))) {
                    throw Object.assign(new Error('Khoản học phí này đã được ghi nhận.'), { code:'tuition/already-paid', alreadySettled:true });
                }
            } else if (check.kind === 'exam') {
                if (!check.snap.exists()) continue;
                const claim = check.snap.data() || {};
                if (Object.hasOwn(claim, EXAM_CANCELLATION_FIELD) && claimExamCancellation(claim, check.intent.period, check.intent.profileId)) {
                    throw _examError('exam/cancelled-claim', EXAM_CANCELLED_MESSAGE);
                }
                throw _examError('exam/already-paid', EXAM_ALREADY_PAID);
            }
        }
        assertCurrent();
        return true;
    },
    captureWriteEvidenceContext(month, expectedOperationContext = null) { return _evidenceContext(month, expectedOperationContext); },
    isWriteEvidenceContextCurrent(ctx) { return _evidenceContextCurrent(ctx); },
    getWriteEvidenceMetrics() { return { ..._evidenceMetrics, requests: _evidenceMetrics.requests.map(x => ({ ...x })) }; },

    examExportRelease: EXAM_EXPORT_RELEASE,

    getExamCancellationCheckpoint() {
        if (globalThis.navigator?.onLine === false) return _examCheckpointStatus('offline');
        const slot = examCancellationCheckpoint;
        return _examCheckpointStatus(slot && _examCheckpointContextMatches(slot.context, _examContext()) ? slot.state : 'unchecked');
    },

    ensureExamCancellationCheckpoint({retry = false} = {}) {
        const context = _examContext();
        if (!_examCollector(context) || globalThis.navigator?.onLine === false)
            return Promise.resolve(this.getExamCancellationCheckpoint());
        let slot = examCancellationCheckpoint;
        if (!slot || !_examCheckpointContextMatches(slot.context, context)) {
            slot = {context, state:'unchecked', flight:null, pending:null};
            examCancellationCheckpoint = slot;
        }
        // Rules prohibit deletion or downgrade after activation. Failed checks can be retried at tab entry.
        if (slot.flight) return slot.flight;
        if (slot.pending || slot.state === 'ready' || (!retry && slot.state !== 'unchecked'))
            return Promise.resolve(_examCheckpointStatus(slot.state));
        const current = () => {
            if (examCancellationCheckpoint !== slot || !_examCheckpointContextMatches(context, _examContext()))
                throw _examError('finance/write-context-stale');
            if (globalThis.navigator?.onLine === false) throw _examError('exam/cancel-offline');
        };
        slot.state = 'checking';
        slot.flight = _readExamCheckpoint(context, current, {timeoutMs:8000, onRequest(request) {
            slot.pending = request;
            const settled = () => { slot.pending = null; };
            void request.then(settled, settled);
        }}).then(() => {
            slot.state = 'ready';
        }, error => {
            slot.state = _examCheckpointFailure(error);
        }).then(() => _examCheckpointStatus(slot.state)).finally(() => { slot.flight = null; });
        return slot.flight;
    },

    async readExamExportCheckpoint(assertCurrent) {
        const context = _examContext();
        const current = () => {
            assertCurrent();
            const next = _examContext();
            if (!context || next?.key !== context.key || next.db !== context.db)
                throw _examError('reports/stale-context', 'Phiên hoặc phạm vi báo cáo đã thay đổi.');
        };
        current();
        const unavailable = cause => Object.assign(
            _examError('reports/exam-checkpoint-unavailable', 'Chưa xác minh được mốc Hủy lệ phí thi. Vui lòng thử xuất lại.'),
            { cause },
        );
        try {
            return await _readExamCheckpoint(context, current);
        } catch (error) {
            current();
            throw unavailable(error);
        }
    },

    isExamExportEvidenceCurrent(view, period) {
        const saved = view && examExportEvidence.get(view);
        if (!saved || saved.context.period.periodKey !== period || view.period !== period
            || view.verifiedComplete !== true || view.retainedEvidence || !Array.isArray(view.ledger?.cancellations)
            || globalThis.navigator?.onLine === false || Date.now() - saved.checkedAt > EXAM_CACHE_AGE_MS) return false;
        const current = _examContext(saved.context.period);
        return current?.key === saved.context.key && current.db === saved.context.db
            && saved.observation === _examObservation(current);
    },

    async verifyExamExportCancellations(view, period, assertCurrent) {
        const current = () => {
            assertCurrent();
            if (!this.isExamExportEvidenceCurrent(view, period)) {
                throw _examError('reports/exam-evidence-changed', 'Dữ liệu kỳ thi đã thay đổi. Vui lòng xác minh lại quý trước khi xuất.');
            }
        };
        current();
        const { context, checkedAt } = examExportEvidence.get(view);
        const info = { period, evidenceAt:checkedAt, checkedAt:null, reads:0, documents:0 };
        const rows = view.ledger.cancellations;
        const markers = new Map(rows.map(row => [row.id, row.cancellation]));
        if (markers.size !== rows.length || markers.size > EXAM_PAGE_SIZE * EXAM_MAX_PAGES) {
            return { ...info, status:'unavailable', reason:'invalid-local-audit-set' };
        }
        const sdk = _sdk();
        let snapshot;
        try {
            const col = sdk.collection(context.db, 'clubs', context.clubId, 'examObligations', period, 'cancellations');
            // At least one extra physical ID proves that the report missed an audit.
            // An exact-size result still has to match all marker fields and IDs.
            const audit = sdk.query(col, sdk.limit(markers.size + 1));
            snapshot = await readWithDeadline(ref => {
                info.reads++;
                return sdk.getDocsFromServer(ref);
            }, audit, current);
        } catch (error) {
            current();
            return { ...info, status:'unavailable', reason:_examReadFailure(error) };
        }
        info.checkedAt = Date.now();
        if (!isServerConfirmedSnapshot(snapshot) || !Array.isArray(snapshot.docs) || snapshot.docs.length !== snapshot.size) {
            return { ...info, status:'unavailable', reason:'snapshot-not-confirmed' };
        }
        info.documents = snapshot.size;
        const changed = snapshot.size !== markers.size || snapshot.docs.some(doc => {
            const audit = doc.data();
            return audit?.receiptId !== doc.id || audit.period !== period || !matchingExamCancellation(markers.get(doc.id), audit);
        }) || new Set(snapshot.docs.map(doc => doc.id)).size !== snapshot.size;
        return { ...info, status:changed ? 'changed' : 'current' };
    },

    /** Report freshness is separate from the guarded write decision. */
    getExamQuarterView() {
        const context = _examContext();
        if (!context) return null;
        const slot = examQuarterSlot;
        if (slot?.context.key !== context.key || slot.context.db !== context.db) return { period: context.period.periodKey,
            label: examPeriodLabel(context.period.periodKey), state: 'WAITING', canCollect: false };
        const view = slot.view;
        if (view.retainedEvidence && slot.lastVerifiedEvidence?.observation !== _examObservation(context)) {
            return { ...view, ledger:null, retainedEvidence:false, verifiedComplete:false, canCollect:false, cancellationTrial:false };
        }
        if (view.ledger && !view.accessDenied && view.freshnessState === 'CURRENT'
            && (slot.needsRefresh || slot.observation !== _examObservation(context) || globalThis.navigator?.onLine === false
                || Date.now() - view.lastSuccessfulReadAt > EXAM_CACHE_AGE_MS)) {
            const safe = slot.lastVerifiedEvidence?.observation === _examObservation(context);
            return { ...view, state: 'PARTIAL', freshnessState: 'STALE', verifiedComplete: false, canCollect: false,
                ledger:safe ? view.ledger : null, cancellationTrial:false, retainedEvidence:safe };
        }
        return view;
    },

    /** R13-A8 row presentation snapshot. RAM-only; never authorizes Auto-select/write. */
    getExamProfilePaymentPresentation() {
        const context = _examContext();
        const slot = examQuarterSlot;
        if (!context || slot?.context.key !== context.key || slot.context.db !== context.db) return null;
        const proof = slot.paymentProof;
        if (!proof || proof.paymentObservation !== _examPaymentObservation(context)
            || Date.now() - proof.checkedAt > EXAM_CACHE_AGE_MS) return null;
        const evidence = slot.profilePaymentEvidence || _publishExamProfilePaymentEvidence(slot);
        return evidence?.contextKey === context.key && evidence.paymentObservation === proof.paymentObservation
            ? evidence : null;
    },

    getExamProfilePaymentState(profileId, presentation = this.getExamProfilePaymentPresentation()) {
        const id = String(profileId || '').trim();
        const receipts = id && Array.isArray(presentation?.positiveByProfile?.[id])
            ? presentation.positiveByProfile[id] : null;
        if (receipts?.length) return Object.freeze({ state:'PAID', label:'Đã nộp', receipts, receipt:receipts[0] });
        if (presentation?.paymentSourcesComplete === true && !presentation.paymentFailure) {
            return Object.freeze({ state:'UNPAID', label:'Chưa đóng phí', receipts:Object.freeze([]), receipt:null });
        }
        return Object.freeze({ state:'VERIFYING', label:'Đang xác minh trạng thái phí', receipts:Object.freeze([]), receipt:null });
    },

    getExamAutoSelectDiagnostics() {
        const context = _examContext();
        const slot = examQuarterSlot;
        const current = !!context && slot?.context.key === context.key && slot.context.db === context.db;
        const proof = current ? slot.paymentProof : null;
        const metrics = window.getProfilesListenerMetrics?.() || {};
        const evidence = current ? slot.autoSelectEvidence : null;
        const presentation = current ? slot.profilePaymentEvidence : null;
        const readiness = this.getExamAutoSelectReadiness();
        return Object.freeze({
            period:context?.period?.periodKey || proof?.period || '',
            contextCurrent:current,
            paymentProofExists:!!proof,
            paymentSourcesComplete:proof?.sourcesComplete === true,
            paymentSourceNames:Object.freeze([...(proof?.sourceNames || [])]),
            paymentFailure:proof?.failure || null,
            paymentCheckedAt:proof?.checkedAt || null,
            paymentObservation:proof?.paymentObservation ?? null,
            profilesFullAuthorityComplete:metrics.fullAuthorityComplete === true,
            profilesServerConfirmed:metrics.authorityServerConfirmed === true,
            profilesFreshness:metrics.authorityFreshness || '',
            profilesPendingWrites:metrics.authorityHasPendingWrites === true,
            profileAuthorityToken:_profileAuthorityToken(metrics),
            autoSelectEvidenceExists:!!evidence,
            autoSelectReady:readiness.ready === true,
            autoSelectReason:readiness.reason || '',
            positiveProfileCount:presentation?.positiveProfileCount ?? evidence?.positiveProfileCount ?? 0,
            ambiguousIssueCount:presentation?.ambiguousIssueCount ?? evidence?.ambiguousIssueCount ?? 0,
            duplicateCount:presentation?.duplicateCount ?? evidence?.duplicateCount ?? 0,
        });
    },

    getExamAutoSelectReadiness() {
        const context = _examContext();
        const slot = examQuarterSlot;
        if (!context) return _blockedAutoSelect(null, null, 'context-stale');
        if (slot?.context.key !== context.key || slot.context.db !== context.db) {
            return _blockedAutoSelect(slot, context, 'quarter-loading');
        }
        if (globalThis.navigator?.onLine === false) return _blockedAutoSelect(slot, context, 'quarter-offline');
        const proof = slot.paymentProof;
        if (!proof) {
            if (slot.view?.sdkDraining || slot.view?.readFailure === 'previous-read-pending') {
                return _blockedAutoSelect(slot, context, 'quarter-timeout-draining');
            }
            if (slot.view?.readFailure === 'permission-denied') return _blockedAutoSelect(slot, context, 'quarter-access-denied');
            if (slot.view?.readFailure === 'offline') return _blockedAutoSelect(slot, context, 'quarter-offline');
            if (slot.view?.readFailure === 'read-timeout') {
                return _blockedAutoSelect(slot, context, slot.view?.sdkDraining ? 'quarter-timeout-draining' : 'quarter-timeout');
            }
            return _blockedAutoSelect(slot, context, slot.view?.state === 'LOADING' ? 'quarter-loading' : 'payment-source-incomplete');
        }
        if (proof.paymentObservation !== _examPaymentObservation(context)) return _blockedAutoSelect(slot, context, 'payment-changed');
        if (Date.now() - proof.checkedAt > EXAM_CACHE_AGE_MS) return _blockedAutoSelect(slot, context, 'quarter-stale');
        if (proof.failure) return _blockedAutoSelect(slot, context, _examPaymentFailureReason(proof.failure, slot));
        if (proof.sourcesComplete !== true) return _blockedAutoSelect(slot, context, 'payment-source-incomplete');

        const metrics = window.getProfilesListenerMetrics?.();
        const profileReason = _examProfilesReason(context, metrics);
        if (profileReason) return _blockedAutoSelect(slot, context, profileReason);
        const profileAuthorityToken = _profileAuthorityToken(metrics);
        const evidence = slot.autoSelectEvidence;
        if (!evidence || evidence.contextKey !== context.key || evidence.paymentObservation !== proof.paymentObservation
            || evidence.profileAuthorityToken !== profileAuthorityToken || evidence.paymentCheckedAt !== proof.checkedAt) {
            return _blockedAutoSelect(slot, context, 'profiles-loading', evidence);
        }
        return evidence;
    },

    async loadExamQuarterEvidence({ refresh = false, afterPending = false, afterCommit = false, afterDrain = false, retry = false } = {}) {
        const context = _examContext();
        if (!context) {
            examQuarterSlot = null;
            return null;
        }
        const previous = examQuarterSlot?.context.key === context.key && examQuarterSlot.context.db === context.db ? examQuarterSlot : null;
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
        if (previous?.view.sdkDraining && examQuarterRead) {
            return { ...this.getExamQuarterView(), readFailure:'previous-read-pending', readFailureStep:'quarter/queue' };
        }
        if (!refresh && !previous?.needsRefresh && previous?.view.freshnessState === 'CURRENT'
            && previous.view.strictCompleteness === true && previous.observation === _examObservation(context)
            && Date.now() - previous.view.lastSuccessfulReadAt <= EXAM_CACHE_AGE_MS) {
            _publishExamAutoSelectEvidence(previous);
            return this.getExamQuarterView();
        }
        const retained = previous?.lastVerifiedEvidence?.observation === _examObservation(context)
            ? previous.lastVerifiedEvidence : null;
        const currentPaymentObservation = _examPaymentObservation(context);
        const carryPayment = previous?.paymentProof?.paymentObservation === currentPaymentObservation
            && Date.now() - previous.paymentProof.checkedAt <= EXAM_CACHE_AGE_MS;
        const retryAfterCommit = afterCommit || previous?.needsRefresh;
        const refreshingAfterCommit = !!(retryAfterCommit || previous?.view.refreshingAfterCommit);
        const slot = { context, view: { period: context.period.periodKey, label: examPeriodLabel(context.period.periodKey),
            refreshingAfterCommit,
            contextKey: context.key, state: 'LOADING', freshnessState: 'LOADING', canCollect: false, strictCompleteness: false,
            lastSuccessfulReadAt: previous?.view.lastSuccessfulReadAt ?? null, lastAttemptAt: null,
            ledger:retained?.ledger || null, retainedEvidence:!!retained }, flight:null, lastVerifiedEvidence:retained, rows:[],
            paymentObservation:currentPaymentObservation,
            paymentProof:carryPayment ? previous.paymentProof : null,
            paymentRows:carryPayment ? previous.paymentRows : [],
            paymentSourceMetadata:carryPayment ? previous.paymentSourceMetadata : [],
            paymentSourceNames:carryPayment ? previous.paymentSourceNames : [],
            autoSelectEvidence:carryPayment ? previous.autoSelectEvidence : null };
        examQuarterSlot = slot;

        const currentSlot = () => _quarterSlotCurrent(slot);
        const reading = _startExamQuarterRead(currentSlot, read => {
            slot.view.lastAttemptAt = Date.now();
            slot.observation = _examObservation(context);
            return _loadExamQuarterSlot(slot, currentSlot, read);
        });
        const reader = examQuarterRead;
        const flight = reading.then(evidence => {
            if (!_quarterSlotCurrent(slot) || !evidence) return null;
            const current = evidence.queryComplete && !evidence.readFailure;
            if (current) {
                if (slot.observation !== _examObservation(context)) {
                    throw _examReadError('observed-receipt-change', 'quarter/publish');
                }
                const before = slot.lastVerifiedEvidence?.ledger?.byProfile;
                for (const row of evidence.ledger.cancellations) {
                    if (before?.[row.profileId]?.id === row.id) _rememberExamCancellation(context, row.id, evidence.period, false);
                }
                slot.observation = _examObservation(context);
            }
            if (evidence.verifiedComplete) slot.lastVerifiedEvidence = {
                rows:slot.rows, ledger:evidence.ledger, observation:_examObservation(context),
            };
            slot.view = { ...evidence, refreshingAfterCommit:refreshingAfterCommit && !evidence.verifiedComplete,
                freshnessState: current ? 'CURRENT' : 'INCOMPLETE',
                lastAttemptAt: slot.view.lastAttemptAt,
                lastSuccessfulReadAt: current ? Date.now() : slot.view.lastSuccessfulReadAt };
            _publishExamAutoSelectEvidence(slot);
            const stamp = examExportEvidence.get(evidence);
            if (stamp) _rememberExamExportEvidence(slot.view, context, slot.observation, stamp.checkedAt);
            return slot.view;
        }).catch(error => {
            if (!_quarterSlotCurrent(slot)) return null;
            const lastVerified = slot.lastVerifiedEvidence?.observation === _examObservation(context)
                ? slot.lastVerifiedEvidence : null;
            slot.rows = lastVerified?.rows || [];
            slot.verifiedSeal = false;
            slot.cancellationOptInVerified = false;
            slot.view = { ...slot.view, state: 'PARTIAL', freshnessState: 'INCOMPLETE', verifiedComplete: false,
                ledger: lastVerified?.ledger || null, retainedEvidence: !!lastVerified, queryComplete: false,
                readFailure: _examReadFailure(error), readFailureStep: error?.step || null };
            return slot.view;
        }).finally(() => {
            slot.flight = null;
        });
        slot.flight = flight;
        return flight.then(evidence => {
            if (!_quarterSlotCurrent(slot)) return null;
            if (reader && ['read-timeout','previous-read-pending'].includes(evidence?.readFailure)) {
                if (examQuarterRead) slot.view = { ...slot.view, sdkDraining:true };
                void reader.settled.then(() => {
                    if (!_quarterSlotCurrent(slot)) return;
                    slot.view = { ...slot.view, sdkDraining:false };
                    if (!afterDrain && !retry) window.requestExamQuarterRefresh?.('exam-sdk-drained', { refresh:true, afterDrain:true });
                    else window.requestExamQuarterRefresh?.('exam-sdk-retry-finished', { renderOnly:true });
                });
                return slot.view;
            }
            // An acknowledged payment can outlive a transient fetch failure. Retry once in this owner.
            if (retryAfterCommit && !afterDrain && !retry && !slot.followup && EXAM_TRANSIENT_READ_ERRORS.has(evidence?.readFailure)) {
                return this.loadExamQuarterEvidence({ refresh:true, retry:true });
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
            const next = _examContext(period);
            return next?.key === context.key && next.db === context.db;
        };
        const live = examQuarterSlot?.context.key === context.key && examQuarterSlot.context.db === context.db ? examQuarterSlot : null;
        if (live?.flight) {
            const view = await live.flight;
            return current() ? view : null;
        }
        if (live?.view?.freshnessState === 'CURRENT' && live.view.strictCompleteness === true && !live.needsRefresh
            && live.observation === _examObservation(context)
            && Date.now() - live.view.lastSuccessfulReadAt <= EXAM_CACHE_AGE_MS && current()) {
            return live.view;
        }
        try {
            return await _startExamQuarterRead(current, read => _loadExamQuarterSlot({ context, rows: [] }, current, read));
        } catch (error) {
            // Preserve the other verified workbook sections if this quarter was queued behind a stuck SDK read.
            if (_examReadFailure(error) !== 'previous-read-pending') throw error;
            return current() ? { period: period.periodKey, state: 'PARTIAL', verifiedComplete: false,
                readFailure: _examReadFailure(error), readFailureStep: error.step } : null;
        }
    },

    refreshExamQuarterProfileProjection() {
        const slot = examQuarterSlot;
        if (!slot || !_quarterSlotCurrent(slot)) return;
        _publishExamAutoSelectEvidence(slot);
        if (slot.view.freshnessState !== 'CURRENT' || !slot.rows.length || slot.needsRefresh
            || !slot.view.strictCompleteness || !slot.view.queryComplete || slot.view.readFailure || slot.view.retainedEvidence
            || slot.observation !== _examObservation(slot.context) || globalThis.navigator?.onLine === false
            || Date.now() - slot.view.lastSuccessfulReadAt > EXAM_CACHE_AGE_MS) return;
        const ledger = buildExamQuarterLedger(slot.view.period, slot.rows, {
            profiles: window.__store?.profiles, verifiedSeal: slot.verifiedSeal,
            sealedHistorical: slot.view.coveragePhase === 'sealed-read-only',
        });
        const verifiedComplete = slot.verifiedSeal && slot.view.writeStatus?.coverage?.incomplete !== true && !ledger.issues.length && !ledger.duplicates.length;
        if (verifiedComplete) slot.lastVerifiedEvidence = { rows: slot.rows, ledger, observation:slot.observation };
        slot.view = { ...slot.view, ledger, verifiedComplete, cancellationTrial: verifiedComplete && slot.cancellationOptInVerified === true,
            state: verifiedComplete ? 'COMPLETE' : 'PARTIAL' };
        _rememberExamExportEvidence(slot.view, slot.context, slot.observation, slot.view.lastSuccessfulReadAt);
        return slot.view;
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
        const fields = row => [row.id, row.profileId, row.studentId, row.memberId, row.memberID, row.type, row.examAmount,
            row.amount, row.examPeriod, row.date, row.timestamp, row.txMonth, row.branch, row.description, row.studentName,
            row.profileName, row.examTitle, row.examTargetBelt, row.currentBeltAtPayment, row.examEventId,
            row.examPaidCancelled, row.components, row.financialIntegrityR14?.code, row.financialIntegrityR14?.possibleExamPayment,
            row[EXAM_CANCELLATION_FIELD]];
        const fullFingerprint = rows => JSON.stringify(rows.filter(row =>
            (hasExamPayment(row) || row.financialIntegrityR14 || row.examPaidCancelled === true || row.type === 'Chi phí kỳ thi')
            && (!row.examPeriod || row.examPeriod === context.period.periodKey))
            .map(fields).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
        const paymentFingerprint = rows => JSON.stringify(rows.filter(row =>
            (hasExamPayment(row) || row.financialIntegrityR14?.possibleExamPayment === true
                || row.examPaidCancelled === true || !!receiptExamCancellation(row))
            && row.type !== 'Chi phí kỳ thi'
            && (!row.examPeriod || row.examPeriod === context.period.periodKey))
            .map(fields).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
        const changed = observedCancellation || fullFingerprint(previous) !== fullFingerprint(next);
        const paymentChanged = observedCancellation || paymentFingerprint(previous) !== paymentFingerprint(next);
        if (paymentChanged && !observedCancellation) _bumpExamPaymentObservation(context);
        if (changed) {
            if (examReceiptObservation.owner !== context.scopeKey) examReceiptObservation = { owner: context.scopeKey, periods: new Map() };
            const period = context.period.periodKey;
            const periods = examReceiptObservation.periods;
            periods.set(period, (periods.get(period) || 0) + 1);
            if (examQuarterSlot?.context.key === context.key && examQuarterSlot.context.db === context.db) examQuarterSlot.needsRefresh = true;
        }
        return changed;
    },

    getExamCancellationObservation() {
        const owner = _examContext()?.scopeKey;
        return examCancellationObservation.owner === owner ? examCancellationObservation.version : 0;
    },
    isExamCancellationObserved(receiptId) {
        const context = _examContext();
        return !!context && examCancellationObservation.owner === context.scopeKey
            && examCancellationObservation.receipts.has(String(receiptId || ''));
    },
    isExamCancellationPending(receiptId) {
        const context = _examContext();
        return !!context && examCancellationFlights.has(JSON.stringify([context.key, receiptId]));
    },
    examCancellationReceipt(profileId, view = this.getExamQuarterView()) {
        const context = _examContext();
        const record = view?.ledger?.byProfile?.[profileId];
        const slot = examQuarterSlot;
        const positive = slot?.partialCancellationEvidence;
        const freshCurrent = view?.freshnessState === 'CURRENT'
            && Date.now() - view.lastSuccessfulReadAt <= EXAM_CACHE_AGE_MS;
        const freshPartial = context && view?.freshnessState === 'INCOMPLETE' && positive
            && positive.ids.has(record?.id) && positive.observation === _examObservation(context)
            && Date.now() - positive.checkedAt <= EXAM_CACHE_AGE_MS;
        const directReceiptCandidate = !!(record?.examWriteRevision || record?.paymentRevision) && view?.contextKey === context?.key
            && view === slot?.view;
        // A button candidate is only a pointer to a known receipt. It is not write authority.
        // commitExamCancellation re-reads the exact receipt + deterministic claim + checkpoint
        // in one server transaction. A stale/incomplete quarter report must therefore not hide
        // Hủy for a concrete typed receipt that is already visible to the operator.
        return _examCollector(context) && globalThis.navigator?.onLine !== false && directReceiptCandidate
            && (freshCurrent || freshPartial || view?.retainedEvidence === true
                || view?.freshnessState === 'INCOMPLETE' || view?.freshnessState === 'CURRENT')
            && !view.ledger?.cancelledByProfile?.[profileId]
            && !view.ledger?.duplicates?.some(item => item.profileId === profileId)
            ? record : null;
    },
    examCancellationCandidate(profileId, view = this.getExamQuarterView()) {
        return this.examCancellationReceipt(profileId, view);
    },
    examQuarterForMonth(month) { return quarterFromMonth(month).periodKey; },
    isExamPaymentRecord(row) { return hasExamPayment(row); },
    isExamPaymentCancelled(row) { return row?.examPaidCancelled === true || !!receiptExamCancellation(row); },
    examWriteHoldMessage() { return this.getExamQuarterView()?.writeStatus?.message || EXAM_READ_ONLY_MESSAGE; },
    examUnpaidLabel(profileId, _readiness = null) {
        return this.getExamProfilePaymentState(profileId).label;
    },
    examCollectionAvailableForProfile(profileId, view = this.getExamQuarterView()) {
        const context = _examContext();
        const held = ['exam/feature-disabled','exam/history-preparing'].includes(view?.writeStatus?.code);
        // UI availability no longer depends on whole-quarter certification/report completeness.
        // The actual click performs server claim + receipt checks and the commit rechecks the
        // deterministic claim inside the Firestore transaction.
        return _examCollector(context) && globalThis.navigator?.onLine !== false && view?.contextKey === context?.key
            && !held
            && !view.ledger?.byProfile?.[profileId]
            && !view.ledger?.duplicates?.some(item => item.profileId === profileId);
    },
    examCancellationHoldMessage(view = this.getExamQuarterView()) {
        if (globalThis.navigator?.onLine === false) return 'Thiết bị đang ngoại tuyến. Kết nối lại để xác minh phiếu.';
        if (!_examCollector(_examContext())) return EXAM_CANCEL_MESSAGE;
        if (view?.accessDenied) return 'Phiên chưa có quyền xác minh phiếu để Hủy.';
        if (view?.freshnessState === 'INCOMPLETE' && view.readFailure === 'failed-precondition'
            && examQuarterSlot?.view === view && examQuarterSlot.partialCancellationEvidence) {
            return 'Báo cáo quý chưa đầy đủ; chỉ có thể Hủy phiếu gốc đã xác minh trực tiếp.';
        }
        if (!view || view.freshnessState !== 'CURRENT' || view.retainedEvidence) return 'Đang xác minh phiếu để Hủy ghi nhận.';
        return '';
    },
    examCancellationMessage() {
        return this.examCancellationHoldMessage() || 'Phiếu này chưa đủ điều kiện Hủy ghi nhận.';
    },

    async resolveExamPaymentForWrite({ studentName: profileId, examTitle, month, amount, expectedContext } = {}) {
        const context = _examContext();
        const titlePeriod = resolveExamPeriod({ examTitle }, 'PAYMENT');
        const period = titlePeriod.periodKey || (month == null ? context?.period.periodKey : quarterFromMonth(month).periodKey);
        const unknown = (code = 'exam/authority-unverified', message = EXAM_READ_ONLY_MESSAGE, diagnostic) =>
            ({ status: 'UNKNOWN', period, code, message, diagnostic });
        if (!_financialWriteContextCurrent(expectedContext || _financialWriteContext())) {
            return unknown('finance/write-context-stale', 'Phiên chưa được xác minh để thu lệ phí thi.');
        }
        if (!_examCollector(context)) return unknown('exam/rules-required', 'Cần quyền Admin/Owner để thu lệ phí thi trong CLB đang thao tác.');
        if (!period || titlePeriod.reason === 'MALFORMED_EXAM_TITLE') return unknown('exam/invalid-quarter', 'Kiểm tra quý và năm của khoản thu lệ phí thi.');
        if (globalThis.navigator?.onLine === false) return unknown('unavailable', 'Thiết bị đang ngoại tuyến. Hãy kết nối để xác minh lệ phí thi.',
            {source:'exam-direct', step:'connectivity', sdkCode:'unavailable'});
        const profile = _examProfile(profileId);
        if (!profile || !Number.isSafeInteger(amount) || amount <= 0) {
            return unknown('exam/invalid-payment', 'Kiểm tra hồ sơ đang tập và số tiền lệ phí thi.');
        }
        const rootView = this.getExamQuarterView();
        if (rootView?.writeStatus?.code === 'exam/feature-disabled') {
            return unknown('exam/feature-disabled', rootView.writeStatus.message || 'CLB đang tắt chức năng Thi đai.');
        }
        if (rootView?.writeStatus?.code === 'exam/history-preparing') {
            return unknown('exam/history-preparing', rootView.writeStatus.message || 'CLB đang kiểm kê dữ liệu Thi đai.');
        }
        const cancelled = () => ({ status: 'CANCELLED', period, code: 'exam/cancelled-claim', message: EXAM_CANCELLED_MESSAGE });
        // A cancelled historical receipt is not an active payment. Active receipt wins;
        // otherwise continue to server claim/receipt verification so the athlete can pay again.
        if (rootView?.period === period && rootView.ledger?.byProfile?.[profileId] && !rootView.retainedEvidence) {
            return { status: 'PAID', period, source: 'quarter-positive-receipt' };
        }
        const intentContext = { ...context, contextKey: context.key, evidenceOwner: _monthEvidenceOwner(),
            period, profileId, branch: profile.branch, belt: profile.belt, amount };
        const stillCurrent = () => _currentExamIntent(intentContext);
        const stale = () => unknown('finance/write-context-stale', 'Phiên hoặc hồ sơ đã thay đổi. Vui lòng mở lại khoản thu.');
        const assertCurrent = () => {
            if (!stillCurrent()) throw _examError('finance/write-context-stale');
        };
        try {
            const claim = await readWithDeadline(_sdk().getDocFromServer, _claimRef(context, period, profileId), assertCurrent);
            if (!stillCurrent()) return stale();
            if (!_verifiedSnapshot(claim)) {
                const status = _examPointReadStatus({code:'finance/snapshot-unverified'}, 'direct/claim');
                return unknown(status.code, status.message, {source:'exam-direct', step:'direct/claim', ...status.diagnostic});
            }
            if (claim.exists()) {
                const record = claim.data();
                if (Object.hasOwn(record, EXAM_CANCELLATION_FIELD)) {
                    return claimExamCancellation(record, period, profileId) ? cancelled()
                        : { status: 'REVIEW_REQUIRED', period, code: 'exam/review-required', message: 'Dấu vết Hủy lệ phí thi không khớp.' };
                }
                if (record.origin === 'payment' || record.origin === 'history') {
                    return { status: 'PAID', period, source: 'direct-claim' };
                }
                return { status: 'REVIEW_REQUIRED', period, code: 'exam/review-required', message: 'Claim lệ phí thi có định dạng không hợp lệ.' };
            }
            const displayName = window.ProfileCanonicalStore?.resolveDisplayName?.(profileId, profile)
                || String(profile.displayName || profile.name || profile.fullName || profile.studentName || profileId).trim();
            const direct = await _readDirectExamProfileEvidence(context, period, profileId, assertCurrent, { displayName, examTitle });
            if (!stillCurrent()) return stale();
            if (direct.paid.length) return { status: 'PAID', period, source: 'direct-profile-receipt' };
            // Cancelled receipts are history only. With no active claim/receipt, the athlete
            // is VERIFIED_UNPAID and may be collected again.
            const intent = Object.freeze({ ...intentContext, revision: DIRECT_EXAM_REVISION, directAuthority: true });
            return { status: 'VERIFIED_UNPAID', period, intent, source: 'direct-claim-absence' };
        } catch (error) {
            if (!stillCurrent()) return stale();
            if (String(error?.code || '').startsWith('exam/')) return unknown(error.code, error.message,
                {source:'exam-direct', step:'direct/profile'});
            const status = _examPointReadStatus(error, 'direct/profile');
            return unknown(status.code, status.message, {source:'exam-direct', step:'direct/profile', ...status.diagnostic});
        }
    },

    async requireExamUnpaidForWrite(args = {}) {
        const decision = await this.resolveExamPaymentForWrite(args);
        if (decision.status !== 'PAID' && decision.status !== 'VERIFIED_UNPAID') {
            const label = decision.period && examPeriodLabel(decision.period);
            const error = _examError(decision.code, label && !decision.message.startsWith(label)
                ? label + '. ' + decision.message : decision.message);
            error.verification = {source:'exam-direct', step:'authority', ...decision.diagnostic,
                code:decision.code, period:decision.period};
            throw error;
        }
        return decision;
    },

    stageTuitionClaims(writer, receiptRef, guard, amount = 0) {
        const studentName = String(guard?.studentName || '').trim();
        const profileId = String(guard?.profileId || studentName).trim();
        const branch = String(guard?.branch || '').trim();
        const months = [...new Set((Array.isArray(guard?.targetMonths) ? guard.targetMonths : []).map(_normalizeMonth).filter(Boolean))].sort();
        const numericAmount = Number(amount || 0);
        if (!writer?.set || !receiptRef?.id || !studentName || !profileId || !months.length
            || !Number.isSafeInteger(numericAmount) || numericAmount <= 0) {
            throw Object.assign(new Error('Không thể tạo khóa chống thu trùng học phí.'), { code:'tuition/claim-plan-invalid' });
        }
        const db = _db(), clubId = _clubId(), sdk = _sdk();
        for (const month of months) {
            const claimId = `${studentName}__${month}`;
            writer.set(sdk.doc(db, 'clubs', clubId, 'tuitionClaims', claimId), {
                receiptId: receiptRef.id,
                profileDocId: studentName,
                profileId,
                month,
                amount: numericAmount,
                branch,
                schema: 'tuition-claim-v1',
            });
        }
        return months.length;
    },

    stageExamReceipt(batch, ref, data, intent) {
        if (!intent) throw _examError();
        if (!_currentExamIntent(intent)) throw _examError('finance/write-context-stale', 'Phiên hoặc hồ sơ đã thay đổi. Vui lòng mở lại khoản thu.');
        // The intent used a confirmed server snapshot. Rules recheck its revision at commit.
        if (!intent.revision || data.profileId !== intent.profileId) throw _examError();
        const fee = data.type === 'Lệ phí thi' ? data.amount : data.examAmount;
        const rawPayload = { ...data, examAmount: fee, examPeriod: intent.period, examWriteRevision: intent.revision };
        // Firestore Rules require every new exam-bearing receipt to use the typed
        // financial wire schema. The old path reached stageExamReceipt with a raw
        // legacy-shaped payload, so after the quarter gate was removed the commit
        // would still be rejected by typedFinancialDocumentR14(). Encode once here
        // so direct Exam, mixed Tuition+Exam and multi-item all share the same owner.
        const payload = rawPayload.financialSchemaR14 === 'typed-payment-parts-v2'
            ? rawPayload : encodeFinancialDocument(rawPayload);
        const ledger = buildExamQuarterLedger(intent.period, [{ ...payload, id: ref.id }], {
            profiles: window.__store?.profiles, verifiedSeal: true,
        });
        if (fee !== intent.amount || ledger.byProfile[intent.profileId]?.amount !== fee) {
            throw _examError('exam/payment-changed', 'Quý thi hoặc lệ phí đã thay đổi. Vui lòng kiểm tra lại khoản thu.');
        }
        // The transactions DocumentReference carries the financial converter.
        // `payload` above is already encoded for storage, so writing it through the
        // converter would encode it a second time and reject paymentPartsR14/examDisplayR14.
        // Write the already-encoded bytes through a raw reference exactly once.
        const storageRef = typeof ref?.withConverter === 'function' ? ref.withConverter(null) : ref;
        batch.set(storageRef, payload);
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

    async confirmReceiptAfterCommitError(error, ref, context) {
        const sdkCode = error?.code === 'INVENTORY_WRITE_UNCONFIRMED' ? error.cause?.code : error?.code;
        if (!['unavailable', 'deadline-exceeded', 'unknown', 'internal'].includes(sdkCode)) return false;
        const pending = Object.assign(new Error('Chưa xác nhận được kết quả ghi khoản thu. Hãy đối chiếu Sổ Thu Chi và biên lai trước khi thu lại.'), {
            code: error.code, commitUnconfirmed: true,
            verification: {code:error.code, sdkCode, source:'transactions', step:'commit-confirmation'},
        });
        const assertCurrent = () => {
            if (!_financialWriteContextCurrent(context) || !ref || (ref.firestore && ref.firestore !== _db())) throw pending;
        };
        try {
            const snapshot = await readWithDeadline(_sdk().getDocFromServer, ref, assertCurrent);
            if (_verifiedSnapshot(snapshot) && snapshot.exists()) return true;
        } catch (_) { /* Wait for server evidence before treating the write as acknowledged. */ }
        throw pending;
    },

    refreshExamAfterCollection(intent) {
        if (!intent || !_financialWriteContextCurrent(intent)) return;
        const context = _examContext();
        if (context?.scopeKey === intent.scopeKey && context.period.periodKey === intent.period) {
            _bumpExamPaymentObservation(context, intent.period);
        }
        if (examQuarterSlot?.context.scopeKey === intent.scopeKey && examQuarterSlot.context.period.periodKey === intent.period) {
            examQuarterSlot.needsRefresh = true;
        }
        if (context?.period.periodKey === intent.period) {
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
        const sdk = _sdk();
        const { writeBatch, runTransaction, doc, collection } = sdk;
        const db = _db(), expectedContext = plan.expectedContext || null;
        if (expectedContext && !_financialWriteContextCurrent(expectedContext)) {
            const error = new Error('Financial write context đã thay đổi.'); error.code = 'finance/write-context-stale'; throw error;
        }
        const clubId = expectedContext ? expectedContext.clubId : _clubId();
        const scope = _projectionScope();
        if (typeof doc !== 'function' || typeof collection !== 'function') {
            throw new Error('[FinanceService] Firestore atomic writer chưa sẵn sàng.');
        }
        const transactions = Array.isArray(plan.transactions) ? plan.transactions : [];
        const profileUpdates = Array.isArray(plan.profileUpdates) ? plan.profileUpdates : [];
        const tuitionClaimCount = profileUpdates.reduce((total, entry) => total + (entry?.guardTuition
            ? [...new Set((Array.isArray(entry.guardTuition.targetMonths) ? entry.guardTuition.targetMonths : []).map(_normalizeMonth).filter(Boolean))].length : 0), 0);
        const operationCount = transactions.length + profileUpdates.length + transactions.filter(item => hasExamPayment(item?.data)).length + tuitionClaimCount;
        const SAFE_LIMIT = 400;
        if (operationCount <= 0) return { committed: 0, txIds: [] };
        if (operationCount > SAFE_LIMIT) {
            const error = new Error('Thao tác vượt giới hạn an toàn, chưa có dữ liệu nào được ghi.');
            error.code = 'finance/atomic-plan-too-large'; error.operationCount = operationCount; error.safeLimit = SAFE_LIMIT; throw error;
        }
        if (expectedContext && !_financialWriteContextCurrent(expectedContext)) {
            const error = new Error('Financial write context đã thay đổi.'); error.code = 'finance/write-context-stale'; throw error;
        }

        const txCol = collection(db, 'clubs', clubId, 'transactions');
        const prepared = transactions.map(input0 => {
            const input = input0 && typeof input0 === 'object' ? input0 : {};
            const ref = input.id ? doc(db, 'clubs', clubId, 'transactions', String(input.id)) : doc(txCol);
            const payload = typeof window.canonicalizeTransactionForWrite === 'function'
                ? window.canonicalizeTransactionForWrite(input.data || {}, input.reason || 'finance-service-atomic-plan')
                : (input.data || {});
            return { input, ref, payload, finalPayload: payload, exam: hasExamPayment(payload) };
        });
        const txIds = prepared.map(entry => entry.ref.id);
        const newReceiptRef = prepared.length === 1 && !prepared[0].input.id ? prepared[0].ref : null;
        const tuitionGuards = profileUpdates.filter(entry => entry?.guardTuition).map(entry => entry.guardTuition);
        const examPrepared = prepared.filter(entry => entry.exam);
        const guarded = tuitionGuards.length > 0 || examPrepared.length > 0;
        const tuitionClaimPlans = tuitionGuards.map(guard => {
            const studentName = String(guard?.studentName || '').trim();
            const profileId = String(guard?.profileId || studentName).trim();
            const months = [...new Set((Array.isArray(guard?.targetMonths) ? guard.targetMonths : []).map(_normalizeMonth).filter(Boolean))].sort();
            const receiptEntry = prepared.find(entry => {
                const payload = entry.payload || {};
                const receiptName = String(payload.studentName || payload.description || '').trim();
                const receiptProfile = String(payload.profileId || receiptName).trim();
                const receiptMonths = [...new Set((Array.isArray(payload.packageMonths) ? payload.packageMonths : []).map(_normalizeMonth).filter(Boolean))];
                return (receiptName === studentName || receiptProfile === profileId) && months.every(month => receiptMonths.includes(month));
            });
            if (!studentName || !profileId || !months.length || !receiptEntry) {
                throw Object.assign(new Error('Không thể tạo khóa chống thu trùng cho học phí.'), { code:'tuition/claim-plan-invalid' });
            }
            receiptEntry.payload = { ...receiptEntry.payload, tuitionClaimSchema: 'tuition-claim-v1' };
            return { guard, receiptEntry };
        });


        const applyWrites = writer => {
            for (const entry of prepared) {
                entry.finalPayload = entry.exam
                    ? this.stageExamReceipt(writer, entry.ref, entry.payload, entry.input.examIntent)
                    : entry.payload;
                if (!entry.exam) writer.set(entry.ref, entry.finalPayload);
            }
            for (const entry of profileUpdates) {
                const name = String(entry?.studentName || '').trim();
                if (!name) throw new Error('[FinanceService] Atomic plan thiếu profileKey.');
                writer.update(doc(db, 'clubs', clubId, 'profiles', name), entry.data || {});
            }
            for (const plan of tuitionClaimPlans) this.stageTuitionClaims(writer, plan.receiptEntry.ref, plan.guard, Number(plan.receiptEntry.payload?.amount || 0));
        };

        try {
            // R6: payment commits intentionally avoid client-side Firestore transactions.
            // The previous transaction guard issued batchGet before every commit; on the
            // hosted tenant this endpoint is currently throttled (429), so Thu/Hủy failed
            // before any write. Duplicate protection now lives in deterministic tuition
            // claim creates and the existing exam participant claim + Firestore Rules.
            if (typeof writeBatch !== 'function') throw new Error('[FinanceService] Firestore atomic batch chưa sẵn sàng.');
            if (expectedContext && !_financialWriteContextCurrent(expectedContext)) {
                throw Object.assign(new Error('Financial write context đã thay đổi.'), { code:'finance/write-context-stale' });
            }
            const batch = writeBatch(db);
            applyWrites(batch);
            await batch.commit();
        } catch (error) {
            const recovered = expectedContext && newReceiptRef
                && await this.confirmReceiptAfterCommitError(error, newReceiptRef, expectedContext);
            if (!recovered) {
                if (examPrepared.length === 1) throw await this.examCommitError(error, examPrepared[0].input.examIntent);
                throw error;
            }
        }
        const runtimeRows = prepared.map(entry => ({ ...entry.finalPayload, id:entry.ref.id }));
        _invalidateAccountingMonths(_accountingMonthsForRows(runtimeRows), 'finance-service-atomic-plan');
        _projectCommitted(runtimeRows, [], scope, 'finance-service-atomic-plan');
        for (const entry of examPrepared) this.refreshExamAfterCollection(entry.input.examIntent);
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
     * Delete one pure tuition receipt and reverse paidMonths/paidUntil atomically.
     * The caller first obtains direct server evidence for this athlete. The commit
     * itself is one writeBatch with an immutable tuitionDeleteAudit companion; Rules
     * compare the pre-read profile state to the current server state via get/getAfter.
     * This removes client batchGet/transaction retry while preserving CAS semantics.
     */
    async deleteTuitionReceiptAtomic({ txId, studentName, profileId = '', expectedReceiptMonths = [], expectedReceiptMonthsRaw = [], monthsToRemove = [],
        expectedPaidUntil = '', expectedPaidUntilPresent = false, expectedPaidUntilRaw = null, expectedPaidMonths = [], expectedPaidMonthsPresent = false, expectedPaidMonthsRaw = null, expectedMutationRevision = '', nextPaidUntil = '', nextPaidMonths = [],
        claimSchema = '', expectedContext = null } = {}) {
        const id = String(txId || '').trim();
        const name = String(studentName || '').trim();
        const stableId = String(profileId || name).trim();
        const receiptMonths = [...new Set((Array.isArray(expectedReceiptMonths) ? expectedReceiptMonths : []).map(_normalizeMonth).filter(Boolean))].sort();
        const removeMonths = [...new Set((Array.isArray(monthsToRemove) ? monthsToRemove : []).map(_normalizeMonth).filter(Boolean))].sort();
        const rawReceiptMonths = Array.isArray(expectedReceiptMonthsRaw) ? expectedReceiptMonthsRaw.slice() : [];
        const expectedMonths = [...new Set((Array.isArray(expectedPaidMonths) ? expectedPaidMonths : []).map(_normalizeMonth).filter(Boolean))];
        const rawExpectedMonths = expectedPaidMonthsPresent ? expectedPaidMonthsRaw : null;
        const rawExpectedUntil = expectedPaidUntilPresent ? expectedPaidUntilRaw : null;
        const finalMonths = [...new Set((Array.isArray(nextPaidMonths) ? nextPaidMonths : []).map(_normalizeMonth).filter(Boolean))];
        const context = expectedContext || _financialWriteContext();
        if (!id || !name || !stableId || !receiptMonths.length || !_financialWriteContextCurrent(context)) {
            throw Object.assign(new Error('Không đủ dữ liệu để hoàn nguyên học phí.'), { code:'tuition/delete-invalid' });
        }
        const sdk = _sdk();
        const { doc, writeBatch, serverTimestamp } = sdk;
        if (typeof doc !== 'function' || typeof writeBatch !== 'function' || typeof serverTimestamp !== 'function') {
            throw Object.assign(new Error('Firestore atomic batch chưa sẵn sàng để xóa học phí.'), { code:'tuition/delete-batch-unavailable' });
        }
        const db = _db();
        const receiptRef = doc(db, 'clubs', context.clubId, 'transactions', id);
        const rawReceiptRef = typeof receiptRef?.withConverter === 'function' ? receiptRef.withConverter(null) : receiptRef;
        const profileRef = doc(db, 'clubs', context.clubId, 'profiles', name);
        const auditRef = doc(db, 'clubs', context.clubId, 'tuitionDeleteAudits', id);
        const expectedUntil = _normalizeMonth(expectedPaidUntil) || '';
        const resultUntil = _normalizeMonth(nextPaidUntil) || '';
        const expectedRevision = String(expectedMutationRevision || '');
        const mutationRevision = `delete:${id}:${Date.now().toString(36)}`;
        const assertCurrent = () => {
            if (!_financialWriteContextCurrent(context)) {
                throw Object.assign(new Error('Financial write context đã thay đổi.'), { code:'finance/write-context-stale' });
            }
        };
        assertCurrent();
        const batch = writeBatch(db);
        batch.delete(rawReceiptRef);
        if (claimSchema === 'tuition-claim-v1') {
            for (const month of receiptMonths) {
                batch.delete(doc(db, 'clubs', context.clubId, 'tuitionClaims', `${name}__${month}`));
            }
        }
        batch.update(profileRef, {
            paidUntil: resultUntil,
            paidMonths: finalMonths,
            tuitionMutationRevision: mutationRevision,
        });
        batch.set(auditRef, {
            schema:'tuition-delete-audit-v4',
            receiptId:id,
            profileDocId:name,
            profileId:stableId,
            receiptMonths,
            receiptMonthsRaw:rawReceiptMonths,
            removedMonths:removeMonths,
            expectedPaidUntil:expectedUntil,
            expectedPaidUntilPresent:expectedPaidUntilPresent === true,
            expectedPaidUntilRaw:rawExpectedUntil,
            expectedPaidMonths:expectedMonths,
            expectedPaidMonthsPresent:expectedPaidMonthsPresent === true,
            expectedPaidMonthsRaw:rawExpectedMonths,
            expectedMutationRevision:expectedRevision,
            nextPaidUntil:resultUntil,
            nextPaidMonths:finalMonths,
            mutationRevision,
            claimSchema:String(claimSchema || ''),
            actorUid:String(context.uid || ''),
            at:serverTimestamp(),
        });
        assertCurrent();
        await batch.commit();
        assertCurrent();
        _invalidateAccountingMonths(receiptMonths, 'tuition-delete-atomic-reversal');
        return {
            ok:true, transactionDeleted:true, primaryCommitted:true, txId:id,
            paidUntil:resultUntil, paidMonths:finalMonths, removedMonths:removeMonths,
            mutationRevision, transport:'write-batch',
        };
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
