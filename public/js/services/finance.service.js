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

import { InventoryService } from "./inventory.service.js?v=a9r18-inventory-stock-authority-r1-20261108";
import { getLocalToday } from "../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h";

import { examPeriodLabel, examPeriodSearchTerms, quarterFromMonth, resolveExamPeriod } from "../core/examPeriod.js?v=a9r18-exam-usability-r13-20261202";
import { buildExamQuarterLedger, hasExamPayment } from "../core/examQuarterLedger.js?v=a9r18-exam-usability-r13-20261202";

import { AUTOMATIC_EXAM_SCHEMA, activeExamCoverage, examCollectionStatus, examLegacyReviewForProfile } from "../core/examCollectionAuthority.js?v=a9r18-exam-usability-r13-20261202";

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
function _evidenceContext(monthInput, expectedOperationContext = null) {
    const st = window.__store || {}, core = expectedOperationContext || _financialWriteContext(), month = _normalizeMonth(monthInput);
    const readMode = typeof window['getCanonicalTransactionReadMode'] === 'function'
        ? String(window.getCanonicalTransactionReadMode(core.clubId, month) || 'legacy') : String(st._activeTxReadMode || 'legacy');
    return Object.freeze({ ...core, month, readMode });
}
function _evidenceContextCurrent(ctx) {
    if (!ctx || !ctx.clubId || !ctx.month || !_financialWriteContextCurrent(ctx)) return false;
    const now = _evidenceContext(ctx.month);
    return now.clubId === ctx.clubId && now.month === ctx.month && now.readMode === ctx.readMode
        && now.uid === ctx.uid && now.generation === ctx.generation
        && now.sessionEpoch === ctx.sessionEpoch && now.authGeneration === ctx.authGeneration;
}
function _coverageCompleteForContext(ctx) {
    const st = window.__store || {}, coverage = st.transactionCoverage || {};
    return coverage.clubId === ctx.clubId && coverage.month === ctx.month
        && coverage.ready === true && coverage.complete === true && coverage.pageServerComplete === true
        && coverage.pageEvidence?.epoch === st._activeTxProjectionEpoch
        && String(coverage.readMode || '') === ctx.readMode
        && String(st._activeTxReadMode || coverage.readMode || '') === ctx.readMode
        && _evidenceContextCurrent(ctx);
}
function _runtimeTransactionRows() {
    const st = window.__store || {}, out = [], seen = new Set();
    const sources = [st.allTransactions, window.allTransactions, st.transactions];
    for (const rows of sources) for (const tx of (Array.isArray(rows) ? rows : [])) {
        if (!tx) continue;
        const id = String(tx.id || tx.txId || '');
        const key = id || JSON.stringify([tx.type, tx.description, tx.amount, tx.date, tx.txMonth, tx.timestamp]);
        if (seen.has(key)) continue;
        seen.add(key); out.push(tx);
    }
    return out;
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
        const meta = snap && snap.metadata;
        const confirmed = meta?.fromCache === false && meta.hasPendingWrites === false;
        if (!confirmed) allPagesServerConfirmed = false;
        if (quarterRead && !confirmed) {
            failure = 'snapshot-not-confirmed';
            break;
        }
        if (quarterRead && !quarterRead.current()) break;
        for (const d of (snap?.docs || [])) {
            rows.push(quarterRead ? { ...d.data(), id: d.id } : { id: d.id, ...d.data() });
        }
        if ((snap?.docs?.length || 0) < pageSize) { paginationComplete = true; break; }
        cursor = snap.docs[snap.docs.length - 1];
        if (!cursor) break;
    }
    if (quarterRead && !paginationComplete && !failure && pageCount === maxPages) failure = 'page-limit';
    return { source, rows, pageCount, documentCount: rows.length, paginationComplete, allPagesServerConfirmed, failure };
}
const EXAM_READ_ONLY_MESSAGE = 'Chưa xác minh được quyền thu lệ phí của quý này từ máy chủ.';
const EXAM_STATUS_UNVERIFIED = Object.freeze({ code: 'exam/authority-unverified', message: EXAM_READ_ONLY_MESSAGE });
const EXAM_CANCEL_MESSAGE = 'Hủy lệ phí thi đang khóa. Phiếu thu được giữ để đối soát.';
const EXAM_ALREADY_PAID = 'Võ sinh đã có phiếu lệ phí thi trong quý này. Vui lòng kiểm tra phiếu đã lưu.';
const EXAM_CACHE_AGE_MS = 60_000;
const EXAM_ROLES = new Set(['admin', 'owner', 'viewer', 'super_admin']);
const LEGACY_EXAM_TYPES = ['Lệ phí thi', 'Học phí + Lệ phí thi', 'Thu gộp', 'Thu nhập học', 'Chi phí kỳ thi'];
let examQuarterSlot = null;
let examQuarterRead = null;
const examPreparation = new Map();

function _examContext() {
    const st = window.__store || {};
    const auth = window.__verifiedAuthContextState || {};
    const actor = st.auth?.currentUser || st.currentUser;
    const context = _financialWriteContext();
    const selected = globalThis.document?.getElementById('filterMonth')?.value || st.selectedMonth || getLocalToday().slice(0, 7);
    const period = quarterFromMonth(selected);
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
    return snapshot?.metadata?.fromCache === false && snapshot.metadata.hasPendingWrites === false;
}

function _examCollector(context) {
    return context && ['admin', 'owner'].includes(context.role);
}

function _sealedQuarterCoverage(snapshot, periodKey) {
    if (!_verifiedSnapshot(snapshot) || !snapshot.exists()) return null;
    const authority = snapshot.data()?.examQuarterSealV1;
    const active = activeExamCoverage(authority, periodKey);
    if (active) return active;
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
    if (!_verifiedSnapshot(snap) || !snap.exists()) return { coverage: null, writeStatus: EXAM_STATUS_UNVERIFIED };
    const root = snap.data();
    const compatible = _sealedQuarterCoverage(snap, period);
    const status = examCollectionStatus(root, period);
    if (status.coverage || status.code === 'exam/feature-disabled') return { coverage: compatible, writeStatus: status };
    try {
        const point = await sdk.getDocFromServer(sdk.doc(_db(), 'clubs', context.clubId, 'examObligations', period));
        if (!_verifiedSnapshot(point)) return { coverage: compatible, writeStatus: EXAM_STATUS_UNVERIFIED };
        const writeStatus = examCollectionStatus(root, period, point.data());
        return { coverage: writeStatus.coverage || compatible, writeStatus };
    } catch (error) {
        const writeStatus = error?.code === 'permission-denied'
            ? { code: 'exam/rules-required', message: 'Cần cập nhật Firebase Rules của bản mới để tự động thu lệ phí thi.' }
            : EXAM_STATUS_UNVERIFIED;
        return { coverage: compatible, writeStatus };
    }
}

function _prepareExamQuarter(context, period) {
    const key = JSON.stringify([context.scopeKey, period]);
    const existing = examPreparation.get(key);
    if (existing) return existing;
    const previous = Array.from(examPreparation.values()).at(-1);
    const current = () => _examContext()?.key === context.key;
    const run = async () => {
        if (!current()) throw _examError('finance/write-context-stale', 'Phiên đã thay đổi. Vui lòng mở lại khoản thu.');
        window.showToast?.('Đang kiểm tra phiếu lệ phí thi cũ cho lần thu đầu tiên của quý…', 4500);
        const { prepareExamQuarter } = await import('./examQuarterAutoPrepare.js?v=a9r18-exam-usability-r13-20261202');
        if (!current()) throw _examError('finance/write-context-stale', 'Phiên đã thay đổi. Vui lòng mở lại khoản thu.');
        return prepareExamQuarter({ db: _db(), sdk: _sdk(), clubId: context.clubId, period, current });
    };
    const flight = Promise.resolve(previous).catch(() => {}).then(run).finally(() => {
        examPreparation.delete(key);
    });
    examPreparation.set(key, flight);
    return flight;
}

async function _loadExamQuarterSlot(slot) {
    const sdk = _sdk(), db = _db(), { clubId, period } = slot.context;
    const col = sdk.collection(db, 'clubs', clubId, 'transactions');
    const root = sdk.doc(db, 'clubs', clubId);
    const getDoc = sdk.getDocFromServer || sdk.getDoc;
    const current = () => _quarterSlotCurrent(slot);
    const readAuthority = async () => {
        try {
            return await _serverExamAuthority(slot.context, period.periodKey, await getDoc(root));
        } catch (_) { /* Positive receipt evidence can still be loaded. */ }
        return { coverage: null, writeStatus: EXAM_STATUS_UNVERIFIED };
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
    const checked = coverage && coverage.revision !== AUTOMATIC_EXAM_SCHEMA ? await readAuthority() : initial;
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
    const rows = new Map();
    if (!accessDenied) {
        for (const source of sources) for (const row of source.rows) rows.set(row.id, row);
    }
    // Keep a prior view for a total read failure only. Merging it into a partial
    // server response can resurrect receipts removed since the previous read.
    const retainedEvidence = !accessDenied && !rows.size && !sources.some(sourceComplete)
        && slot.previousRows.length > 0 && !!slot.view.ledger;
    slot.rows = retainedEvidence ? slot.previousRows : Array.from(rows.values());
    const ledger = retainedEvidence ? slot.view.ledger : buildExamQuarterLedger(period.periodKey, slot.rows, {
        profiles: window.__store?.profiles, verifiedSeal: slot.verifiedSeal,
    });
    const verifiedComplete = slot.verifiedSeal && checkedCoverage?.incomplete !== true && queryComplete && !ledger.issues.length && !ledger.duplicates.length;
    const writeStatus = checked.writeStatus.coverage && (!stableCoverage || accessDenied)
        ? EXAM_STATUS_UNVERIFIED : checked.writeStatus;
    const evidence = { period: period.periodKey, label: examPeriodLabel(period.periodKey), state: verifiedComplete ? 'COMPLETE' : 'PARTIAL',
        verifiedComplete, canCollect: !accessDenied && _examCollector(slot.context)
            && !['exam/feature-disabled', 'exam/rules-required'].includes(writeStatus.code), ledger, writeStatus,
        coveragePhase: stableCoverage ? checkedCoverage.phase : '', coverageRevision: stableCoverage ? checkedCoverage.revision : null,
        queryComplete, retainedEvidence, accessDenied,
        queries: sources.map(s => ({ source: s.source, pages: s.pageCount, documents: s.documentCount, failure: s.failure,
            complete: sourceComplete(s) })), coverageReads: checked === initial ? 1 : 2,
        contextKey: slot.context.key, loadedAt: Date.now() };
    return evidence;
}

async function _readExamWriteStatus(context, period, view) {
    if (view?.period === period && view.canCollect && !view.retainedEvidence && view.writeStatus?.coverage
        && Date.now() - view.loadedAt <= EXAM_CACHE_AGE_MS) return view.writeStatus;
    try {
        return (await _serverExamAuthority(context, period)).writeStatus;
    } catch (_) { /* Server evidence is required to collect. */ }
    return EXAM_STATUS_UNVERIFIED;
}

let examReviewApproval = null;
let examReviewNotice = null;

if (typeof window !== 'undefined') window.addEventListener?.('app:context-ready', () => {
    examReviewNotice?.remove();
    examReviewNotice = null;
    examReviewApproval = null;
});

function _examReviewKey(intent, review) {
    return JSON.stringify([intent.contextKey, intent.profileId, intent.period, intent.amount, review.digest]);
}

function _showExamLegacyReview(intent, review, host) {
    const doc = globalThis.document;
    const key = _examReviewKey(intent, review);
    examReviewNotice?.remove();
    if (!host || !doc?.createElement) {
        window.showToast?.('Hồ sơ có phiếu cũ cần đối chiếu.');
        return;
    }
    const notice = doc.createElement('div');
    notice.className = 'text-sm p-2 my-2 rounded border border-amber-200 bg-amber-50 text-amber-900';
    notice.setAttribute('role', 'group');
    notice.setAttribute('aria-label', 'Đối chiếu hồ sơ lệ phí thi');
    const profile = _examProfile(intent.profileId);
    const name = profile?.displayName || profile?.name || profile?.fullName || intent.profileId;
    const hint = doc.createElement('div');
    hint.textContent = name + ' · ' + examPeriodLabel(intent.period) + ' · Phiếu cũ cần đối chiếu'
        + (review.ids.length ? ' · ' + review.ids.join(', ') : '') + '.';
    const confirm = doc.createElement('button');
    confirm.type = 'button';
    confirm.className = 'btn-sm mt-1';
    confirm.textContent = 'Xác nhận võ sinh chưa đóng quý này';
    const dismiss = () => {
        notice.remove();
        if (examReviewNotice === notice) examReviewNotice = null;
    };
    confirm.addEventListener('click', () => {
        dismiss();
        if (!_currentExamIntent(intent)) return;
        examReviewApproval = key;
        window.showToast?.('Đã đối chiếu hồ sơ. Bấm thu lại để ghi lệ phí.');
    });
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'btn-sm mt-1 ml-2';
    close.textContent = 'Đóng';
    close.addEventListener('click', dismiss);
    notice.append(hint, confirm, close);
    host.prepend(notice);
    examReviewNotice = notice;
    notice.scrollIntoView?.({ block: 'nearest' });
}

function _examError(code = 'EXAM_QUARTER_WRITE_PENDING_ACTIVATION', message = EXAM_READ_ONLY_MESSAGE) {
    return Object.assign(new Error(message), { code });
}

function _claimRef(context, period, profileId) {
    return _sdk().doc(_db(), 'clubs', context.clubId, 'examObligations', period, 'participants', profileId);
}

function _examProfile(profileId) {
    const profiles = window.__store?.profiles;
    if (typeof profileId !== 'string' || !profileId || profileId.includes('/') || !profiles || !Object.hasOwn(profiles, profileId)) return null;
    const profile = profiles[profileId];
    return (window.classifyProfileStatus?.(profile) ?? profile?.status) === 'active' ? profile : null;
}

function _currentExamIntent(intent) {
    const current = _examContext();
    if (!_examCollector(current) || current.key !== intent?.contextKey) return false;
    const profile = _examProfile(intent.profileId);
    return !!profile && profile.branch === intent.branch && profile.belt === intent.belt;
}

async function _readServerCompleteMonth(ctx, reason) {
    const sdk = _sdk();
    const { query, collection, where, limit } = sdk;
    if (![query, collection, where, limit, sdk.getDocs].every(fn => typeof fn === 'function')) throw new Error('[FinanceService] Firestore evidence SDK chưa sẵn sàng.');
    const colRef = collection(_db(), 'clubs', ctx.clubId, 'transactions');
    const pageSize = 500;
    const sourceResults = [];
    if (ctx.readMode === 'canonical') {
        sourceResults.push(await _readCompleteQuerySource({ ctx, source: 'canonical', pageSize, buildQuery: (cursor, n, startAfter) =>
            query(colRef, where('accountingMonths', 'array-contains', ctx.month), ...(cursor && typeof startAfter === 'function' ? [startAfter(cursor)] : []), limit(n)) }));
    } else {
        const start = ctx.month + '-01', end = ctx.month + '-31';
        sourceResults.push(await _readCompleteQuerySource({ ctx, source: 'byTxMonth', pageSize, buildQuery: (cursor, n, startAfter) =>
            query(colRef, where('txMonth', '==', ctx.month), ...(cursor && typeof startAfter === 'function' ? [startAfter(cursor)] : []), limit(n)) }));
        sourceResults.push(await _readCompleteQuerySource({ ctx, source: 'byDate', pageSize, buildQuery: (cursor, n, startAfter) =>
            query(colRef, where('date', '>=', start), where('date', '<=', end), ...(cursor && typeof startAfter === 'function' ? [startAfter(cursor)] : []), limit(n)) }));
        sourceResults.push(await _readCompleteQuerySource({ ctx, source: 'byPackageMonth', pageSize, buildQuery: (cursor, n, startAfter) =>
            query(colRef, where('packageMonths', 'array-contains', ctx.month), ...(cursor && typeof startAfter === 'function' ? [startAfter(cursor)] : []), limit(n)) }));
    }
    const byId = new Map();
    for (const src of sourceResults) for (const tx of src.rows) byId.set(String(tx.id || ''), tx);
    const contextStillCurrent = _evidenceContextCurrent(ctx);
    const allRequiredSourcesComplete = sourceResults.every(r => r.paginationComplete === true);
    const allPagesServerConfirmed = sourceResults.every(r => r.allPagesServerConfirmed === true);
    const serverComplete = allRequiredSourcesComplete && allPagesServerConfirmed && contextStillCurrent;
    const result = { ok: serverComplete, serverComplete, contextStillCurrent, rows: Array.from(byId.values()), context: ctx, reason: String(reason || ''), sources: sourceResults,
        pageCount: sourceResults.reduce((n,r)=>n+r.pageCount,0), documentCount: Array.from(byId.values()).length };
    const metrics = _evidenceMetrics;
    metrics.reads += result.pageCount;
    _recordEvidenceAudit({ reason: result.reason, club: ctx.clubId, month: ctx.month, readMode: ctx.readMode,
        semanticSources: sourceResults.map(r=>r.source), pageCount: result.pageCount, documentCount: result.documentCount,
        serverConfirmed: serverComplete, singleFlight: false });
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
        const { doc, updateDoc } = _sdk();
        const scope = _projectionScope();
        await updateDoc(doc(_db(), 'clubs', _clubId(), 'transactions', id), patch);
        try { _projectCommitted([{ ...original, ...patch, id }], [], scope, 'finance-expense-edit'); }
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

    async cancelExamPayment() {
        throw _examError('exam/cancel-held', EXAM_CANCEL_MESSAGE);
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


    /** Current bounded RAM is negative-authoritative only under the exact current coverage contract. */
    getCurrentMonthEvidenceForWrite({ month, expectedContext = null } = {}) {
        const ctx = expectedContext || _evidenceContext(month);
        const complete = _coverageCompleteForContext(ctx);
        return { ok: complete, serverComplete: complete, strictCurrentCoverageComplete: complete,
            contextStillCurrent: _evidenceContextCurrent(ctx), context: ctx, rows: _runtimeTransactionRows(), source: 'current-coverage' };
    },

    /** Lazy, single-flight, server-confirmed complete month evidence for financial negative decisions. */
    async getCompleteMonthEvidence({ month, reason = 'financial-write-evidence', expectedContext = null } = {}) {
        const ctx = expectedContext || _evidenceContext(month);
        if (!ctx.clubId || !ctx.month) return { ok: false, serverComplete: false, contextStillCurrent: false, rows: [], context: ctx, reason, code: 'SERVER_EVIDENCE_UNVERIFIED' };
        if (!_evidenceContextCurrent(ctx)) return { ok: false, serverComplete: false, contextStillCurrent: false, rows: [], context: ctx, reason, code: 'FINANCE_EVIDENCE_CONTEXT_STALE' };
        const fast = this.getCurrentMonthEvidenceForWrite({ month: ctx.month, expectedContext: ctx });
        if (fast.strictCurrentCoverageComplete && fast.context?.readMode === ctx.readMode && fast.context?.clubId === ctx.clubId) {
            return { ...fast, reason, source: 'strict-current-coverage' };
        }
        const key = [ctx.clubId, ctx.month, ctx.readMode, ctx.uid, ctx.generation, ctx.sessionEpoch, ctx.authGeneration].join('|');
        if (_completeEvidenceFlights.has(key)) {
            const metrics = _evidenceMetrics;
            metrics.singleFlightHits++;
            return _completeEvidenceFlights.get(key);
        }
        const flight = _readServerCompleteMonth(ctx, reason).catch(error => ({ ok: false, serverComplete: false, contextStillCurrent: _evidenceContextCurrent(ctx), rows: [], context: ctx, reason, code: error?.code || 'SERVER_EVIDENCE_UNVERIFIED', error }));
        _completeEvidenceFlights.set(key, flight);
        try { return await flight; }
        finally { if (_completeEvidenceFlights.get(key) === flight) _completeEvidenceFlights.delete(key); }
    },

    captureFinancialWriteContext() { return _financialWriteContext(); },
    isFinancialWriteContextCurrent(ctx) { return _financialWriteContextCurrent(ctx); },
    financialWriteContextToken(ctx) { return _financialWriteContextToken(ctx); },
    captureWriteEvidenceContext(month, expectedOperationContext = null) { return _evidenceContext(month, expectedOperationContext); },
    isWriteEvidenceContextCurrent(ctx) { return _evidenceContextCurrent(ctx); },
    getRuntimeTransactionRowsForEvidence() { return _runtimeTransactionRows(); },
    getWriteEvidenceMetrics() { return { requests: _evidenceMetrics.requests.map(x => ({ ...x })), singleFlightHits: _evidenceMetrics.singleFlightHits, reads: _evidenceMetrics.reads }; },

    /** Report freshness is separate from the guarded write decision. */
    getExamQuarterView() {
        const context = _examContext();
        if (!context) return null;
        const slot = examQuarterSlot;
        if (slot?.context.key !== context.key) return { period: context.period.periodKey,
            label: examPeriodLabel(context.period.periodKey), state: 'WAITING', canCollect: false };
        if (slot.view?.ledger && !slot.view.accessDenied && (slot.needsRefresh || Date.now() - slot.view.loadedAt > EXAM_CACHE_AGE_MS)) {
            return { ...slot.view, state: 'PARTIAL', verifiedComplete: false, retainedEvidence: true };
        }
        return slot.view;
    },

    async loadExamQuarterEvidence({ refresh = false, afterPending = false } = {}) {
        const context = _examContext();
        if (!context) {
            examQuarterSlot = null;
            return null;
        }
        const previous = examQuarterSlot?.context.key === context.key ? examQuarterSlot : null;
        if (previous?.flight) {
            // A committed remote change needs one fresh pass after the current read.
            if (refresh && afterPending && !previous.followup) {
                previous.followup = previous.flight.then(() => _quarterSlotCurrent(previous)
                    ? this.loadExamQuarterEvidence({ refresh: true })
                    : null);
            }
            return previous.followup || previous.flight;
        }
        if (!refresh && !previous?.needsRefresh && previous?.view?.loadedAt && Date.now() - previous.view.loadedAt <= EXAM_CACHE_AGE_MS) return previous.view;
        const slot = { context, view: { period: context.period.periodKey, label: examPeriodLabel(context.period.periodKey), state: 'LOADING', canCollect: false,
            ledger: previous?.view?.ledger || null }, flight: null, previousRows: previous?.rows || [], rows: [] };
        examQuarterSlot = slot;

        // Serialize quarter changes for one session. A newly authorized session
        // can load immediately, while the old one cannot publish or start another page.
        const previousRead = examQuarterRead?.scopeKey === context.scopeKey ? examQuarterRead.flight : null;
        const flight = (async () => {
            if (previousRead) await previousRead;
            return _quarterSlotCurrent(slot) ? _loadExamQuarterSlot(slot) : null;
        })().then(evidence => {
            if (!_quarterSlotCurrent(slot) || !evidence) return null;
            slot.view = evidence;
            return evidence;
        }).catch(() => {
            if (!_quarterSlotCurrent(slot)) return null;
            slot.rows = slot.previousRows;
            slot.verifiedSeal = false;
            slot.view = { ...slot.view, state: 'PARTIAL', verifiedComplete: false,
                retainedEvidence: !!slot.view.ledger, queryComplete: false, loadedAt: Date.now() };
            return slot.view;
        }).finally(() => {
            slot.flight = null;
            if (examQuarterRead?.flight === flight) examQuarterRead = null;
        });
        slot.flight = flight;
        examQuarterRead = { scopeKey: context.scopeKey, flight };
        return flight;
    },

    refreshExamQuarterProfileProjection() {
        const slot = examQuarterSlot;
        if (!slot?.view?.loadedAt || !_quarterSlotCurrent(slot) || !slot.rows.length || slot.view.retainedEvidence) return;
        const fresh = Date.now() - slot.view.loadedAt <= EXAM_CACHE_AGE_MS;
        const verifiedSeal = fresh && slot.verifiedSeal;
        const ledger = buildExamQuarterLedger(slot.view.period, slot.rows, {
            profiles: window.__store?.profiles, verifiedSeal,
        });
        const verifiedComplete = verifiedSeal && slot.view.writeStatus?.coverage?.incomplete !== true && slot.view.queryComplete && !ledger.issues.length && !ledger.duplicates.length;
        slot.view = { ...slot.view, ledger, verifiedComplete, retainedEvidence: slot.view.retainedEvidence || !fresh,
            state: verifiedComplete ? 'COMPLETE' : 'PARTIAL' };
    },
    examEvidenceAffectedBy(previous, next) {
        const context = _examContext();
        if (!context) return false;
        const fingerprint = rows => JSON.stringify(rows.filter(row =>
            (hasExamPayment(row) || row.examPaidCancelled === true || row.type === 'Chi phí kỳ thi')
            && (!row.examPeriod || row.examPeriod === context.period.periodKey))
            .map(row => [row.id, row.profileId, row.studentId, row.memberId, row.memberID, row.type, row.examAmount,
                row.amount, row.examPeriod, row.date, row.timestamp, row.txMonth, row.branch, row.description, row.studentName,
                row.profileName, row.examTitle, row.examTargetBelt, row.currentBeltAtPayment, row.examEventId,
                row.examPaidCancelled, row.components])
            .sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
        return fingerprint(previous) !== fingerprint(next);
    },
    examQuarterForMonth(month) { return quarterFromMonth(month).periodKey; },
    isExamPaymentRecord(row) { return hasExamPayment(row); },
    examWriteHoldMessage() { return this.getExamQuarterView()?.writeStatus?.message || EXAM_READ_ONLY_MESSAGE; },
    examUnpaidLabel(profileId, view) {
        if (view?.state === 'LOADING' || view?.state === 'WAITING') return 'Đang tải trạng thái phí';
        if (examLegacyReviewForProfile(view?.writeStatus?.coverage, profileId)) return 'Cần đối chiếu phiếu cũ';
        if (view?.verifiedComplete) return 'Chưa đóng phí';
        return 'Chưa ghi nhận đóng phí';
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
        if (view?.period === period && view.ledger?.byProfile?.[profileId] && !view.retainedEvidence && view.state !== 'LOADING') {
            return { status: 'PAID', period, source: 'verified-quarter-positive' };
        }
        const profile = _examProfile(profileId);
        if (!profile || !Number.isSafeInteger(amount) || amount <= 0) {
            return unknown('exam/invalid-payment', 'Kiểm tra hồ sơ đang tập và số tiền lệ phí thi.');
        }
        const intentContext = { ...context, contextKey: context.key, period, profileId, branch: profile.branch, belt: profile.belt, amount };
        const stillCurrent = () => _currentExamIntent(intentContext);
        const stale = () => unknown('finance/write-context-stale', 'Phiên hoặc hồ sơ đã thay đổi. Vui lòng mở lại khoản thu.');
        const authority = await _readExamWriteStatus(context, period, view);
        if (!stillCurrent()) return stale();
        if (!authority.coverage && authority.code !== 'exam/auto-prepare') return unknown(authority.code, authority.message);
        const readClaim = () => _sdk().getDocFromServer(_claimRef(context, period, profileId));
        try {
            let claim = await readClaim();
            if (!stillCurrent()) return stale();
            if (!_verifiedSnapshot(claim)) return unknown('exam/claim-unverified', 'Chưa xác minh được phiếu lệ phí thi từ máy chủ.');
            let coverage = authority.coverage;
            if (!claim.exists() && !coverage) {
                coverage = await _prepareExamQuarter(context, period);
                if (!stillCurrent()) return stale();
                if (!coverage) return unknown();
                claim = await readClaim();
                if (!stillCurrent()) return stale();
                if (!_verifiedSnapshot(claim)) return unknown('exam/claim-unverified', 'Chưa xác minh được phiếu lệ phí thi từ máy chủ.');
            }
            if (claim.exists()) return { status: 'PAID', period, source: 'quarter-claim' };
            const intent = Object.freeze({ ...intentContext, revision: coverage.revision });
            const review = examLegacyReviewForProfile(coverage, profileId);
            if (review) return { status: 'REVIEW_REQUIRED', period, intent, review };
            return { status: 'UNPAID', period, intent };
        } catch (error) {
            if (!stillCurrent()) return stale();
            if (String(error?.code || '').startsWith('exam/')) return unknown(error.code, error.message);
            if (error?.code === 'permission-denied') return unknown('exam/rules-required',
                'Firebase chưa cho thu lệ phí tự động. Kiểm tra Rules của bản mới và quyền Admin CLB.');
            return unknown('exam/claim-unverified', 'Chưa xác minh được phiếu lệ phí thi từ máy chủ.');
        }
    },

    async requireExamUnpaidForWrite(args = {}) {
        const doc = globalThis.document;
        const modal = (args?.reviewModal && doc?.getElementById?.(args.reviewModal)) || doc?.activeElement?.closest?.('.modal');
        const host = modal?.querySelector?.('.modal-content') || doc?.getElementById?.('examQuarterWriteStatus')?.parentElement;
        const d = await this.resolveExamPaymentForWrite(args);
        if (d.status === 'UNKNOWN') throw _examError(d.code, d.message);
        if (d.status !== 'REVIEW_REQUIRED') {
            examReviewNotice?.remove();
            examReviewNotice = null;
            return d;
        }
        if (!_currentExamIntent(d.intent)) throw _examError('finance/write-context-stale', 'Phiên hoặc hồ sơ đã thay đổi. Vui lòng mở lại khoản thu.');
        const key = _examReviewKey(d.intent, d.review);
        if (examReviewApproval !== key) {
            _showExamLegacyReview(d.intent, d.review, host);
            throw _examError('exam/review-required', 'Hồ sơ có phiếu cũ cần đối chiếu.');
        }
        examReviewApproval = null;
        return { status: 'UNPAID', period: d.period, intent: Object.freeze({ ...d.intent,
            examHistoryReview: { uid: d.intent.uid, digest: d.review.digest } }) };
    },

    stageExamReceipt(batch, ref, data, intent) {
        if (!intent) throw _examError();
        if (!_currentExamIntent(intent)) throw _examError('finance/write-context-stale', 'Phiên hoặc hồ sơ đã thay đổi. Vui lòng mở lại khoản thu.');
        // The intent used a confirmed server snapshot. Rules recheck its revision at commit.
        if (!intent.revision || data.profileId !== intent.profileId) throw _examError();
        const fee = data.type === 'Lệ phí thi' ? data.amount : data.examAmount;
        const payload = { ...data, examAmount: fee, examPeriod: intent.period, examWriteRevision: intent.revision,
            ...(intent.examHistoryReview ? { examHistoryReview: intent.examHistoryReview } : {}) };
        const ledger = buildExamQuarterLedger(intent.period, [{ ...payload, id: ref.id }], {
            profiles: { [intent.profileId]: _examProfile(intent.profileId) }, verifiedSeal: true,
        });
        if (fee !== intent.amount || ledger.byProfile[intent.profileId]?.amount !== fee) {
            throw _examError('exam/payment-changed', 'Quý thi hoặc lệ phí đã thay đổi. Vui lòng kiểm tra lại khoản thu.');
        }
        batch.set(ref, payload);
        batch.set(_claimRef(intent, intent.period, intent.profileId), { receiptId: ref.id, amount: fee, origin: 'payment' });
        return payload;
    },

    async examCommitError(error, intent) {
        if (!intent || !_currentExamIntent(intent) || !['permission-denied', 'aborted', 'unavailable', 'deadline-exceeded'].includes(error?.code)) return error;
        try {
            const claim = await _sdk().getDocFromServer(_claimRef(intent, intent.period, intent.profileId));
            if (_currentExamIntent(intent) && _verifiedSnapshot(claim) && claim.exists()) return _examError('exam/already-paid', EXAM_ALREADY_PAID);
        } catch (_) { /* Keep the original write failure. */ }
        return error;
    },

    refreshExamAfterCollection(intent) {
        if (!intent || !_financialWriteContextCurrent(intent)) return;
        if (examQuarterSlot?.context.scopeKey === intent.scopeKey && examQuarterSlot.context.period.periodKey === intent.period) {
            examQuarterSlot.needsRefresh = true;
        }
        if (_examContext()?.period.periodKey === intent.period) {
            window.requestExamQuarterRefresh?.('exam-collection-ack', { refresh: true, afterPending: true });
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
        const { getDocs, query, collection, where, limit, startAfter } = _sdk();
        const db     = _db();
        const clubId = _clubId();
        const colRef = collection(db, 'clubs', clubId, 'transactions');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthStr) || !startAfter || !Number.isInteger(pageSize) || pageSize < 1) {
            throw new Error('[FinanceService] Không thể đọc đủ giao dịch tháng: query không hợp lệ.');
        }
        const start = monthStr + '-01';
        const end   = monthStr + '-31';
        const key = clubId + '|' + monthStr + '|' + search + '|' + pageSize;
        const previous = state && state.key === key ? state : null;
        // Per-source cursors and fetched buffers belong to this FinanceService query.
        // Copy before I/O so a rejected branch never corrupts the last good page.
        const branches = previous ? previous.branches.map(b => ({ ...b }))
            : [{ cursor: null, done: false }, { cursor: null, done: false }, { cursor: null, done: false }];
        const builders = [
            c => query(colRef, where('txMonth', '==', monthStr), ...(c ? [startAfter(c)] : []), limit(pageSize)),
            c => query(colRef, where('date', '>=', start), where('date', '<=', end), ...(c ? [startAfter(c)] : []), limit(pageSize)),
            c => query(colRef, where('packageMonths', 'array-contains', monthStr), ...(c ? [startAfter(c)] : []), limit(pageSize)),
        ];
        const snaps = await Promise.all(branches.map((b, i) => b.done ? null : getDocs(builders[i](b.cursor))));
        const map = new Map(previous ? previous.items.map(t => [t.id, t]) : []);
        snaps.forEach((snap, i) => {
            if (!snap) return;
            if (!Array.isArray(snap.docs)) throw new Error('[FinanceService] Trang giao dịch không hợp lệ.');
            snap.docs.forEach(d => map.set(d.id, { id: d.id, ...d.data(), _docSnap: d }));
            branches[i].done = snap.docs.length < pageSize;
            if (snap.docs.length) branches[i].cursor = snap.docs[snap.docs.length - 1];
        });

        let arr = Array.from(map.values())
            .filter(t => {
                if (typeof window.txMatchesSelectedMonth === 'function') {
                    return window.txMatchesSelectedMonth(t, monthStr);
                }
                return true;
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
            _complete: branches.every(b => b.done),
            _monthState: { key, branches, items: Array.from(map.values()) },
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
    async queryTxByPackageMonths(months = []) {
        const { getDocs, query, where, limit, startAfter } = _sdk();
        const colRef = _colRef();
        if (!colRef || !Array.isArray(months) || !months.length || !startAfter) {
            throw new Error('[FinanceService] Không thể đọc đủ packageMonths.');
        }

        const map = new Map();
        for (const m of months) {
            let cursor = null;
            let complete = false;
            for (let page = 0; page < 50; page++) {
                const snap = await getDocs(
                    query(colRef, where('packageMonths', 'array-contains', m), ...(cursor ? [startAfter(cursor)] : []), limit(500))
                );
                snap.forEach(d => map.set(d.id, { id: d.id, ...d.data() }));
                if (snap.docs.length < 500) { complete = true; break; }
                cursor = snap.docs[snap.docs.length - 1];
            }
            if (!complete) throw new Error('[FinanceService] packageMonths chưa đọc hết: ' + m);
        }
        return Array.from(map.values());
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
