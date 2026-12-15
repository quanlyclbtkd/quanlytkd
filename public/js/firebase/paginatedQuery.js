/**
 * js/firebase/paginatedQuery.js — Phase 3.8D
 * ──────────────────────────────────────────────────────────────────────────────
 * Paginated Firestore fetch utility cho calculation/export queries.
 *
 * MỤC ĐÍCH:
 *   - Load ĐỦ dữ liệu vượt quá giới hạn limit(500/2000) của realtime listener.
 *   - Dùng cho: export báo cáo, tính doanh thu tháng đủ dữ liệu, future reporting.
 *   - KHÔNG dùng cho: realtime listener, UI display list.
 *
 * EXPORTS (Phase 3.8C):
 *   fetchAllMatchingDocs(options)           — paginated getDocs cho calc/export
 *   loadTransactionsForPeriod(options)      — load đủ giao dịch theo kỳ tháng
 *   createPaginationCursorState()          — cursor state factory
 *   warnUnsafeLimit(queryName, reason)     — ghi nhận unsafe limit warning
 *   printQueryScaleMetrics()               — in metrics ra console
 *
 * EXPORTS MỚI (Phase 3.8D):
 *   loadTransactionsForDateRange(options)  — paginated tx by date range (export)
 *   loadTransactionsForTxMonthRange(opts)  — paginated tx by txMonth range (export)
 *   loadInventoryForDateRange(options)     — paginated inventory by date range (export)
 *   dedupeDocsById(items)                 — dedup array of docs by id
 *
 * PATTERN:
 *   Dùng window._fb_init để lấy getDocs, query, where, orderBy, startAfter.
 *   Nhất quán với finance.service.js — không import Firebase SDK trực tiếp.
 *
 * METRICS:
 *   window.__queryScaleMetrics — track warnings + paginated fetches
 *   window.printQueryScaleMetrics() — in ra console
 *
 * NGUYÊN TẮC:
 *   - Không gọi renderApp, không phụ thuộc UI.
 *   - Nếu Firestore cần composite index, warn rõ với [FirestoreIndexRequired].
 *   - Không crash app khi lỗi — always fallback.
 *   - Không log dữ liệu cá nhân (tên, SĐT, CCCD).
 *
 * /// Phase 3.8C — Remove Unsafe 500-Limit Bottlenecks & Paginated Query Scale
 * /// Phase 3.8D — Export/Report Full-Period Pagination & Financial Correctness
 */

// ── Query Scale Metrics (singleton) ─────────────────────────────────────────

import { quarterFromMonth, validDateMonth } from '../core/examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { accountingComponents, getDashboardDisplayAccountingProjection, getFinancialBookingMonth, getFinancialReceiptMonths } from "../core/examFinancialDocument.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";

if (typeof window !== 'undefined') {
    window.__queryScaleMetrics = window.__queryScaleMetrics || {
        // Phase 3.8C fields
        unsafeLimitWarnings:              {},   // { queryName: warnCount }
        paginatedFetches:                 {},   // { metricsKey: { pages, docs, durationMs, lastAt } }
        unpaidInventoryDebtDocs:          0,
        unpaidInventoryDebtPages:         0,
        transactionPeriodDocs:            {},   // { 'YYYY-MM': docCount }
        transactionPeriodPages:           {},   // { 'YYYY-MM': pageCount }
        fallbackToRecentInventoryCount:   0,
        fallbackToLimitedTransactionsCount: 0,
        lastQueryScaleReason:             '',
        lastUpdatedAt:                    null,

        // Phase 3.8D export metrics
        exportDateRangeDocs:              0,
        exportTxMonthRangeDocs:           0,
        exportInventoryDocs:              0,
        exportDateRangePages:             0,
        exportTxMonthRangePages:          0,
        exportInventoryPages:             0,
        taxExportDocs:                    0,
        taxExportPages:                   0,
        exportPaginationFallbackCount:    0,
        lastExportReason:                 '',
        lastExportDurationMs:             0,
    };
}

// Merge new Phase 3.8D fields nếu __queryScaleMetrics đã tồn tại từ 3.8C
if (typeof window !== 'undefined' && window.__queryScaleMetrics) {
    const _qs = window.__queryScaleMetrics;
    if (_qs.exportDateRangeDocs    === undefined) _qs.exportDateRangeDocs    = 0;
    if (_qs.exportTxMonthRangeDocs === undefined) _qs.exportTxMonthRangeDocs = 0;
    if (_qs.exportInventoryDocs    === undefined) _qs.exportInventoryDocs    = 0;
    if (_qs.exportDateRangePages   === undefined) _qs.exportDateRangePages   = 0;
    if (_qs.exportTxMonthRangePages === undefined) _qs.exportTxMonthRangePages = 0;
    if (_qs.exportInventoryPages   === undefined) _qs.exportInventoryPages   = 0;
    if (_qs.taxExportDocs          === undefined) _qs.taxExportDocs          = 0;
    if (_qs.taxExportPages         === undefined) _qs.taxExportPages         = 0;
    if (_qs.exportPaginationFallbackCount === undefined) _qs.exportPaginationFallbackCount = 0;
    if (_qs.lastExportReason       === undefined) _qs.lastExportReason       = '';
    if (_qs.lastExportDurationMs   === undefined) _qs.lastExportDurationMs   = 0;
}

function _qs() {
    if (typeof window === 'undefined') return null;
    return window.__queryScaleMetrics || null;
}

// ── Internal helpers ─────────────────────────────────────────────────────────

function _getSDK() {
    const sdk = (typeof window !== 'undefined') ? window._fb_init : null;
    if (!sdk) throw new Error('[paginatedQuery] window._fb_init chưa sẵn sàng.');
    return sdk;
}

function _recordWarn(queryName, reason, options) {
    const qs = _qs();
    if (!qs) return;
    const count = (qs.unsafeLimitWarnings[queryName] || 0) + 1;
    qs.unsafeLimitWarnings[queryName] = count;
    qs.lastQueryScaleReason = reason || queryName;
    qs.lastUpdatedAt        = Date.now();
    // Chỉ warn lần đầu — tránh spam console
    if (count === 1) {
        const _uiOnly = options && options.uiOnly;
        if (_uiOnly) {
            // UI-display-only: dùng console.info thay vì console.warn để phân biệt.
            // Dữ liệu này CHỈ hiển thị danh sách giao dịch — KHÔNG tính toán dashboard.
            console.info(
                `[UnsafeLimitInfo] "${queryName}" — UI preview only, không dùng cho tính toán nghiệp vụ.\n` +
                `  → Reason: ${reason || 'unknown'}\n` +
                `  → Dashboard/tổng doanh thu dùng Phase 4K stats docs riêng.\n` +
                `  → Gọi window.printQueryScaleMetrics() để xem chi tiết.`
            );
        } else {
            console.warn(
                `[UnsafeLimitWarning] "${queryName}" dùng dữ liệu bị giới hạn để tính toán.\n` +
                `  → Reason: ${reason || 'unknown'}\n` +
                `  → Gọi window.printQueryScaleMetrics() để xem chi tiết.`
            );
        }
    }
}

// ── createPaginationCursorState ──────────────────────────────────────────────

/**
 * Tạo cursor state cho paginated fetch.
 * @returns {{ lastVisible: null, hasMore: boolean, pages: number, totalDocs: number, durationMs: number }}
 */
export function createPaginationCursorState() {
    return {
        lastVisible: null,
        hasMore:     true,
        pages:       0,
        totalDocs:   0,
        durationMs:  0,
    };
}

// ── warnUnsafeLimit ──────────────────────────────────────────────────────────

/**
 * Ghi nhận cảnh báo khi một query bị limit nhưng dùng cho tính toán/báo cáo.
 * Gọi từ app.js hoặc bất kỳ nơi nào phát hiện unsafe limit.
 *
 * @param {string} queryName          — tên định danh query ('transactions:byDate:2026-05')
 * @param {string} [reason]           — lý do/context ('listenToData:init')
 * @param {Object} [options]          — tùy chọn bổ sung
 * @param {boolean} [options.uiOnly]  — true nếu dữ liệu CHỈ dùng cho UI preview (không tính toán)
 */
export function warnUnsafeLimit(queryName, reason, options) {
    _recordWarn(queryName, reason, options);
}

// ── fetchAllMatchingDocs ─────────────────────────────────────────────────────

/**
 * Fetch TẤT CẢ documents khớp query, vượt qua giới hạn limit(500) của listener.
 * Dùng cursor pagination (startAfter) để lấy nhiều trang.
 * Dùng cho calculation/export — KHÔNG dùng cho realtime listener.
 *
 * @param {Object} options
 * @param {function(cursor: DocumentSnapshot|null): Query} options.baseQueryBuilder
 *        Nhận cursor (null cho trang đầu, DocumentSnapshot cho trang tiếp).
 *        Builder phải include: orderBy, limit(pageSize), startAfter(cursor) khi cursor != null.
 * @param {number}   [options.pageSize=500]    — số docs mỗi trang
 * @param {number}   [options.maxPages=20]     — giới hạn tổng số trang (tránh đọc vô hạn)
 * @param {string}   [options.reason]          — lý do fetch (cho metrics/log)
 * @param {string}   [options.metricsKey]      — key trong paginatedFetches
 * @param {function} [options.onPage]          — callback(pageItems, pageNum) sau mỗi trang
 * @param {function} [options.stopWhen]        — stopWhen(accumulatedItems) → boolean
 * @param {function} [options.endQueryBuilder] — Optional limit(1) witness after a full budget.
 * @returns {Promise<Array<{id: string, [key: string]: any}>>}
 */
export function isServerConfirmedSnapshot(snapshot) {
    return snapshot?.metadata?.fromCache === false && snapshot.metadata.hasPendingWrites === false;
}

export async function readWithDeadline(read, ref, assertCurrent, {
    onRequest, timeoutMs = 20000, timeoutCode = 'finance/read-timeout',
} = {}) {
    assertCurrent();
    const request = Promise.resolve().then(() => { assertCurrent(); return read(ref); });
    onRequest?.(request);
    let timer;
    try {
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error('Quá thời gian xác minh dữ liệu máy chủ.'),
                { code: timeoutCode })), timeoutMs);
        });
        const snap = await Promise.race([request, timeout]);
        assertCurrent();
        return snap;
    } finally {
        clearTimeout(timer);
    }
}

export async function readConfirmedServerSnapshot(read, ref, assertCurrent = () => {}, options) {
    const snapshot = await readWithDeadline(read, ref, assertCurrent, options);
    if (isServerConfirmedSnapshot(snapshot)) return snapshot;
    throw Object.assign(new Error('Dữ liệu chưa được máy chủ xác nhận hoặc còn giao dịch đang đồng bộ.'),
        {code:'finance/snapshot-unverified'});
}

export function financialReadDiagnostic(error, source, step) {
    const code = typeof error?.code === 'string' && /^[A-Za-z0-9/_-]{1,80}$/u.test(error.code)
        ? error.code : 'read-failed';
    const indexRequired = code.split('/').at(-1) === 'failed-precondition'
        && /\brequires (?:an? )?index\b|\bindex (?:is|must be) (?:required|created)\b/iu.test(error?.message || '');
    return { source, step, sdkCode: code, ...(indexRequired ? { indexRequired } : {}) };
}

export async function fetchAllMatchingDocs({
    baseQueryBuilder,
    pageSize   = 500,
    maxPages   = 20,
    reason     = '',
    metricsKey = '',
    onPage,
    stopWhen,
    endQueryBuilder,
    expectedCount,
    requireComplete = typeof stopWhen !== 'function',
    requireServer = requireComplete,
    assertCurrent = () => {},
    onServerRequest,
    documentCollection,
} = {}) {
    const qs      = _qs();
    const t0      = Date.now();
    const results = [];
    let cursor    = null;
    let pages     = 0;

    let complete = false;
    let allPagesServerConfirmed = true;
    let failure = null;
    try {
        const sdk       = _getSDK();
        const _getDocs  = requireServer ? (sdk.getDocsFromServer || sdk.getDocs) : sdk.getDocs;

        if (!_getDocs || !baseQueryBuilder) {
            if (requireComplete) throw new Error('Không thể đọc đủ dữ liệu: thiếu getDocs hoặc query builder.');
            return [];
        }

        while (pages < maxPages) {
            assertCurrent();
            const pageQuery = baseQueryBuilder(cursor);
            pages++;
            const snap = requireServer
                ? await readConfirmedServerSnapshot(_getDocs, pageQuery, assertCurrent, { onRequest: onServerRequest })
                : await _getDocs(pageQuery);
            assertCurrent();
            allPagesServerConfirmed &&= isServerConfirmedSnapshot(snap);

            if (expectedCount !== undefined && (!Array.isArray(snap?.docs)
                || snap.docs.length > pageSize || snap.empty !== (snap.docs.length === 0))) {
                throw Object.assign(new Error('Trang giao dịch máy chủ không hợp lệ.'), {code:'finance/page-invalid'});
            }
            if (!snap || snap.empty) {
                if (typeof onPage === 'function') { try { onPage([], pages); } catch (_) {} }
                complete = true;
                break;
            }

            const rawDocs  = snap.docs;
            if (documentCollection && rawDocs.some(d => d.ref?.path !== `${documentCollection}/${d.id}`)) {
                throw Object.assign(new Error('Trang giao dịch có phiếu ngoài nguồn đã yêu cầu.'), {code:'finance/source-scope-mismatch'});
            }
            const pageDocs = rawDocs.slice(0, pageSize).map(d => ({ ...d.data(), id: d.id }));
            results.push(...pageDocs);

            if (typeof onPage === 'function') {
                try { onPage(pageDocs, pages); } catch (_e) {}
            }

            // Điều kiện dừng
            if (rawDocs.length < pageSize || results.length >= (expectedCount ?? Infinity)) { complete = true; break; }
            if (typeof stopWhen === 'function' && stopWhen(results)) break;

            // Cursor cho trang tiếp theo — lấy document thực từ snap (không phải từ mapped object)
            cursor = rawDocs[rawDocs.length - 1];
        }

        if (!complete && requireComplete && requireServer && !stopWhen && cursor && endQueryBuilder) {
            pages++;
            const final = await readConfirmedServerSnapshot(_getDocs, endQueryBuilder(cursor), assertCurrent);
            if (!Array.isArray(final.docs) || final.docs.length > 1) {
                throw Object.assign(new Error('Không xác minh được điểm kết thúc nguồn giao dịch.'), {code:'finance/page-invalid'});
            }
            if (typeof onPage === 'function') { try { onPage(final.docs, pages); } catch (_) {} }
            complete = final.docs.length === 0;
        }
        if (!complete && requireComplete) {
            throw Object.assign(new Error(`Chưa chứng minh đã đọc hết dữ liệu (maxPages=${maxPages}; ${metricsKey || reason}).`),
                { code: 'finance/page-limit' });
        }
    } catch (err) {
        failure = err;
        console.warn('[paginatedQuery]', financialReadDiagnostic(err, metricsKey || 'transaction-query', 'page'));
    }

    const durationMs = Date.now() - t0;
    if (qs) {
        qs.lastUpdatedAt        = Date.now();
        qs.lastQueryScaleReason = reason;
        if (metricsKey) {
            qs.paginatedFetches[metricsKey] = {
                pages,
                docs:      results.length,
                complete,
                allPagesServerConfirmed: allPagesServerConfirmed && !failure && pages > 0,
                failure: failure?.code || (failure ? 'read-failed' : null),
                durationMs,
                reason,
                lastAt:    Date.now(),
            };
        }
    }

    if (failure && (requireComplete || requireServer)) throw failure;
    if (!complete) Object.defineProperty(results, 'complete', { value: false });
    Object.defineProperty(results, 'serverConfirmed', { value: allPagesServerConfirmed && !failure && pages > 0 });
    return results;
}

export { getFinancialBookingMonth as getTransactionBookingMonth };

export const FINANCIAL_MONTH_COVERAGE_SCHEMA = 'r14-financial-month-coverage-v1';
const LEGACY_EVIDENCE_CAP = 200;
const CERTIFIED_PAGE_SIZE = 500;
const MAX_REPORT_PAGES = 36;
const coverageError = (message, code) => Object.assign(new Error(message), { code });
const validMonth = month => !!quarterFromMonth(month).periodKey;
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);

function financialMonthReadiness(config, clubId, month) {
    if (!validMonth(month) || !clubId) return { reason: 'invalid-scope' };
    if (!config) return { reason: 'settings-missing' };
    if (config.canonicalTransactionReadVersion !== 1) return { reason: 'canonical-version-unverified' };
    if (!Array.isArray(config.canonicalTransactionReadMonths) || !config.canonicalTransactionReadMonths.includes(month)) {
        return { reason: 'canonical-month-not-enabled' };
    }
    const proof = config?.financialMonthCoverage;
    if (!proof) return { reason: 'coverage-marker-missing' };
    if (proof.schema !== FINANCIAL_MONTH_COVERAGE_SCHEMA) return { reason: 'coverage-schema-invalid' };
    if (proof.clubId !== clubId) return { reason: 'coverage-club-mismatch' };
    if (typeof proof.revision !== 'string' || !proof.revision.trim()) return { reason: 'coverage-revision-invalid' };
    const record = proof?.months?.[month];
    if (!record) return { reason: 'coverage-month-missing' };
    if (!Number.isSafeInteger(record.receipts) || record.receipts < 0) return { reason: 'coverage-receipt-count-invalid' };
    if (!Number.isSafeInteger(record.unresolved) || record.unresolved < 0) return { reason: 'coverage-unresolved-invalid' };
    if (record.unresolved > 0) return { reason: 'coverage-unresolved-receipts' };
    if (!digest(record.idDigest)) return { reason: 'coverage-id-digest-invalid' };
    if (!digest(record.totalsDigest)) return { reason: 'coverage-totals-digest-invalid' };
    return { stamp: JSON.stringify([proof.revision, record.receipts, record.idDigest, record.totalsDigest]) };
}

/** The existing canonical listener switch is separate from the reconciliation marker. */
export function getVerifiedFinancialMonthStamp(config, clubId, month) {
    return financialMonthReadiness(config, clubId, month).stamp || '';
}

export { getFinancialReceiptMonths };

export function projectMonthEvidence(rows, months, indexed, { dashboardDisplayRecovery = false } = {}) {
    const scoped = new Set(months);
    const badMonths = new Set(), transactions = [], cashTransactions = [], unsafeRows = [];
    for (const sourceTx of rows) {
        const display = dashboardDisplayRecovery ? getDashboardDisplayAccountingProjection(sourceTx) : null;
        if (dashboardDisplayRecovery && !display?.displaySafe) {
            const affected = (display?.affectedMonths || []).filter(month => scoped.has(month));
            const blocked = affected.length ? affected : months;
            for (const month of blocked) badMonths.add(month);
            unsafeRows.push({ id:sourceTx?.id || '', issueCode:display?.issueCode || '', affectedMonths:[...blocked],
                reason:affected.length ? display?.reason || 'display-unsafe' : 'unscoped-financial-row' });
            continue;
        }
        const tx = display?.row || sourceTx;
        const parts = display?.components || accountingComponents(tx);
        const cashMonth = getFinancialBookingMonth(tx);
        const recorded = validDateMonth(tx.date);
        const hints = [tx.paymentMonth, tx.month, recorded,
            ...(Array.isArray(tx.packageMonths) ? tx.packageMonths : []),
            ...(Array.isArray(tx.accountingMonths) ? tx.accountingMonths : [])];
        const obligations = getFinancialReceiptMonths(tx, parts);
        const impacted = months.filter(month => month === cashMonth || obligations?.includes(month) || hints.includes(month));
        if (!obligations) {
            const blocked = dashboardDisplayRecovery && impacted.length ? impacted : (!cashMonth ? months : impacted);
            for (const month of blocked) badMonths.add(month);
            unsafeRows.push({ id:sourceTx?.id || '', issueCode:display?.issueCode || '', affectedMonths:[...blocked],
                reason:blocked.length ? 'accounting-month-unresolved' : 'unscoped-financial-row' });
            continue;
        }
        if (indexed) {
            for (const month of months) {
                if (obligations.includes(month) && !sourceTx.accountingMonths?.includes(month)) badMonths.add(month);
            }
        }
        if (months.some(month => obligations.includes(month))) transactions.push(tx);
        if (scoped.has(cashMonth)) cashTransactions.push(tx);
    }
    return { transactions, cashTransactions, badMonths, unsafeRows };
}

/** Complete source proof with bounded legacy verification and independent canonical months. */
export async function readFinancialMonthEvidence({ colRef, months, assertCurrent = () => {}, maxPages = 10, reason, onServerRequest, dashboardDisplayRecovery = false }) {
    const period = [...new Set(months)].sort();
    if (!colRef?.parent?.id || !period.length || period.length > 12 || period.some(m => !validMonth(m))) {
        throw new Error('Thiếu nguồn giao dịch hoặc kỳ báo cáo hợp lệ.');
    }
    if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_REPORT_PAGES) {
        throw coverageError('Ngân sách đọc báo cáo không hợp lệ.', 'finance/page-budget-invalid');
    }
    const sdk = _getSDK();
    const clubId = colRef.parent.id;
    const settingsRef = sdk.doc(colRef.parent, 'settings', 'main_config');
    const checked = async (source, step, operation) => {
        try {
            return await operation();
        } catch (error) {
            const failure = error instanceof Error ? error : coverageError('Lượt đọc không thành công.', error?.code);
            failure.diagnostic = financialReadDiagnostic(error, source, step);
            throw failure;
        }
    };
    let pointReadCount = 0, countQueryCount = 0;
    const configFromServer = async (step) => {
        pointReadCount++;
        return checked('main_config', step, async () =>
            (await readConfirmedServerSnapshot(sdk.getDocFromServer || sdk.getDoc, settingsRef, assertCurrent,
                { onRequest: onServerRequest })).data());
    };
    const countFromServer = (source, filters, cap) => checked(source, 'count', async () => {
        if (typeof sdk.getCountFromServer !== 'function') {
            throw coverageError('Lượt đếm phiếu từ máy chủ chưa sẵn sàng.', 'finance/source-count-unverified');
        }
        countQueryCount++;
        const snap = await readWithDeadline(sdk.getCountFromServer, sdk.query(colRef, ...filters, sdk.limit(cap + 1)),
            assertCurrent, { onRequest: onServerRequest });
        const count = snap?.data()?.count;
        if (!Number.isSafeInteger(count) || count < 0 || count > cap + 1) {
            throw coverageError('Máy chủ chưa trả số phiếu hợp lệ.', 'finance/source-count-unverified');
        }
        return count;
    });
    const config = await configFromServer('settings');
    const readiness = new Map(period.map(month => [month, financialMonthReadiness(config, clubId, month)]));
    const stamps = new Map(period.map(month => [month, readiness.get(month).stamp || '']));
    const certified = period.filter(m => stamps.get(m));
    const unverified = period.filter(m => !stamps.get(m));
    const sources = [], blocked = {};
    let coverageDiagnostic;
    let rows = [], proven = [];
    const load = async (source, pageSize, pageLimit, filters, expectedCount) => {
        const events = {source, expectedCount, pageCount:0, documentCount:0, pageSizes:[],
            paginationComplete:false, allPagesServerConfirmed:false};
        sources.push(events);
        const after = (cursor, size) => sdk.query(colRef, ...filters,
            ...(cursor ? [sdk.startAfter(cursor)] : []), sdk.limit(size));
        const result = await checked(source, 'page', () => fetchAllMatchingDocs({
            baseQueryBuilder: cursor => after(cursor, pageSize),
            expectedCount, assertCurrent, onServerRequest, documentCollection: colRef.path,
            pageSize, maxPages: pageLimit, metricsKey: 'report-transactions:' + source, reason,
            onPage(items, pageNumber) {
                events.pageCount = pageNumber;
                events.documentCount += items.length;
                events.pageSizes.push(items.length);
            },
        }));
        const ids = new Set(result.map(row => row.id));
        if (result.length !== expectedCount || ids.size !== result.length
            || [...ids].some(id => typeof id !== 'string' || !id)) {
            const error = coverageError('Số mã phiếu nhận được khác lượt đếm từ máy chủ.', 'finance/source-count-mismatch');
            error.diagnostic = { ...financialReadDiagnostic(error, source, 'page-count'), expectedCount, distinctDocs: ids.size };
            throw error;
        }
        Object.assign(events,{paginationComplete:true,allPagesServerConfirmed:true});
        return result;
    };
    // R13-A11 Dashboard-only recovery: each month follows its actual read mode.
    // Strict report/certification behavior below remains unchanged when dashboardDisplayRecovery=false.
    if (dashboardDisplayRecovery) {
        const readModeFor = month => {
            const mode = typeof window.getCanonicalTransactionReadMode === 'function'
                ? String(window.getCanonicalTransactionReadMode(clubId, month) || 'legacy')
                : 'legacy';
            return mode === 'canonical' ? 'canonical' : 'legacy';
        };
        const readModes = Object.fromEntries(period.map(month => [month, readModeFor(month)]));
        const canonicalMonths = period.filter(month => readModes[month] === 'canonical');
        const legacyMonths = period.filter(month => readModes[month] === 'legacy');
        const blockedDisplay = {};
        const verifiedDisplay = new Set();
        const transactionById = new Map();
        const cashById = new Map();
        const sourceRowsById = new Map();
        const unsafeRows = [];
        const recovery = {
            readModes,
            canonicalMonths:[...canonicalMonths],
            legacyMonths:[...legacyMonths],
            canonicalRecoveryQueryGroups:0,
            legacyRecoveryQueryGroups:0,
            legacyCountQueries:0,
            legacyDocumentsRead:0,
            legacySourceConflicts:0,
            legacyMonthsBlocked:[],
            boundedLegacyCount:null,
            boundedLegacyUsed:false,
            targetedLegacyUsed:false,
        };
        const rememberRows = (items, month) => {
            for (const row of items || []) {
                if (!row?.id) continue;
                const signature = typeof window.transactionEvidenceSignature === 'function'
                    ? window.transactionEvidenceSignature(row)
                    : JSON.stringify(row);
                const existing = sourceRowsById.get(row.id);
                if (existing && existing.signature !== signature) {
                    for (const affected of existing.months) blockedDisplay[affected] = 'finance/source-conflict';
                    blockedDisplay[month] = 'finance/source-conflict';
                    recovery.legacySourceConflicts++;
                    continue;
                }
                if (existing) existing.months.add(month);
                else sourceRowsById.set(row.id, { row, signature, months:new Set([month]) });
            }
        };
        const applyProjection = (items, monthsForProjection, indexed) => {
            const projected = projectMonthEvidence(items, monthsForProjection, indexed, { dashboardDisplayRecovery:true });
            unsafeRows.push(...(projected.unsafeRows || []));
            for (const month of projected.badMonths) blockedDisplay[month] = 'finance/report-reconciliation-required';
            for (const month of monthsForProjection) if (!blockedDisplay[month]) verifiedDisplay.add(month);
            for (const row of projected.transactions || []) if (row?.id && !transactionById.has(row.id)) transactionById.set(row.id, row);
            for (const row of projected.cashTransactions || []) if (row?.id && !cashById.has(row.id)) cashById.set(row.id, row);
        };

        if (canonicalMonths.length) {
            const filters = [canonicalMonths.length === 1
                ? sdk.where('accountingMonths','array-contains',canonicalMonths[0])
                : sdk.where('accountingMonths','array-contains-any',canonicalMonths)];
            const source = 'dashboard-accounting-months', cap = CERTIFIED_PAGE_SIZE * maxPages;
            try {
                const count = await countFromServer(source, filters, cap);
                recovery.canonicalRecoveryQueryGroups += 1;
                if (count > cap) {
                    for (const month of canonicalMonths) blockedDisplay[month] = 'finance/page-limit';
                } else {
                    const canonicalRows = await load(source, CERTIFIED_PAGE_SIZE, maxPages, filters, count);
                    recovery.canonicalRecoveryQueryGroups += 1;
                    await checked(source, 'page-scope', () => {
                        if (canonicalRows.some(row => !Array.isArray(row.accountingMonths)
                            || !canonicalMonths.some(month => row.accountingMonths.includes(month)))) {
                            throw coverageError('Trang giao dịch Dashboard có phiếu ngoài kỳ đã yêu cầu.', 'finance/source-scope-mismatch');
                        }
                        if (canonicalMonths.some(month => readModeFor(month) !== 'canonical')) {
                            throw coverageError('Nguồn giao dịch Dashboard đã đổi chế độ trong lúc đọc.', 'finance/coverage-changed');
                        }
                    });
                    rememberRows(canonicalRows, canonicalMonths[0]);
                    applyProjection(canonicalRows, canonicalMonths, true);
                }
            } catch (error) {
                for (const month of canonicalMonths) blockedDisplay[month] = error?.code || 'finance/report-coverage-unverified';
            }
        }

        if (legacyMonths.length) {
            let boundedRows = null;
            try {
                const count = await countFromServer('bounded-legacy', [], LEGACY_EVIDENCE_CAP);
                recovery.legacyCountQueries += 1;
                recovery.boundedLegacyCount = count;
                if (count <= LEGACY_EVIDENCE_CAP) {
                    boundedRows = await load('bounded-legacy', LEGACY_EVIDENCE_CAP + 1, 1, [], count);
                    recovery.boundedLegacyUsed = true;
                    recovery.legacyDocumentsRead += boundedRows.length;
                    rememberRows(boundedRows, legacyMonths[0]);
                    applyProjection(boundedRows, legacyMonths, false);
                }
            } catch (error) {
                // Whole-collection bounded verification is only a fast path for Dashboard.
                // Targeted month reads below remain available unless context itself is stale.
                if (error?.code === 'reports/stale-context' || error?.code === 'permission-denied') throw error;
            }

            if (!boundedRows) {
                recovery.targetedLegacyUsed = true;
                const cap = CERTIFIED_PAGE_SIZE * maxPages;
                const legacySourceFilters = month => ({
                    byDate: [sdk.where('date','>=',month + '-01'), sdk.where('date','<=',month + '-31'), sdk.orderBy('date','desc')],
                    byTxMonth: [sdk.or(
                        sdk.where('txMonth','==',month),
                        sdk.where('paymentMonth','==',month),
                        sdk.where('month','==',month)
                    )],
                    byPackageMonth: [sdk.or(
                        sdk.where('packageMonths','array-contains',month),
                        sdk.where('accountingMonths','array-contains',month)
                    )],
                });
                for (const month of legacyMonths) {
                    assertCurrent();
                    if (readModeFor(month) !== 'legacy') {
                        blockedDisplay[month] = 'finance/coverage-changed';
                        continue;
                    }
                    const sourceArrays = { byDate:[], byTxMonth:[], byPackageMonth:[] };
                    let monthFailure = '';
                    for (const sourceName of ['byDate','byTxMonth','byPackageMonth']) {
                        const source = `dashboard-legacy-${month}-${sourceName}`;
                        const filters = legacySourceFilters(month)[sourceName];
                        try {
                            const count = await countFromServer(source, filters, cap);
                            recovery.legacyCountQueries += 1;
                            recovery.legacyRecoveryQueryGroups += 1;
                            if (count > cap) {
                                monthFailure = 'finance/page-limit';
                                break;
                            }
                            const loaded = await load(source, CERTIFIED_PAGE_SIZE, maxPages, filters, count);
                            recovery.legacyRecoveryQueryGroups += 1;
                            recovery.legacyDocumentsRead += loaded.length;
                            sourceArrays[sourceName] = loaded;
                        } catch (error) {
                            monthFailure = error?.code || 'finance/report-coverage-unverified';
                            break;
                        }
                    }
                    if (monthFailure) {
                        blockedDisplay[month] = monthFailure;
                        continue;
                    }
                    if (typeof window.mergeLegacyTransactionEvidenceForMonth !== 'function') {
                        blockedDisplay[month] = 'finance/legacy-merge-unavailable';
                        continue;
                    }
                    const merged = window.mergeLegacyTransactionEvidenceForMonth({ ...sourceArrays, month });
                    if (merged.invalidRows?.length) {
                        blockedDisplay[month] = 'finance/source-identity-invalid';
                        continue;
                    }
                    if (merged.conflicts?.length) {
                        blockedDisplay[month] = 'finance/source-conflict';
                        recovery.legacySourceConflicts += merged.conflicts.length;
                        continue;
                    }
                    rememberRows(merged.rows, month);
                    if (blockedDisplay[month] === 'finance/source-conflict') continue;
                    applyProjection([...merged.rows], [month], false);
                }
            }
        }

        for (const month of period) {
            if (!verifiedDisplay.has(month) && !blockedDisplay[month]) blockedDisplay[month] = 'finance/report-coverage-unverified';
        }
        recovery.legacyMonthsBlocked = legacyMonths.filter(month => !!blockedDisplay[month]);
        const verifiedMonths = period.filter(month => verifiedDisplay.has(month) && !blockedDisplay[month]);
        const allSourceRows = Array.from(sourceRowsById.values()).map(item => item.row);
        return {
            transactions:Array.from(transactionById.values()),
            cashTransactions:Array.from(cashById.values()),
            sourceRows:allSourceRows,
            monthStamps:Object.fromEntries(stamps),
            verifiedMonths,
            blocked:blockedDisplay,
            unsafeRows,
            source:'dashboard-mixed-mode-recovery',
            sources,
            recovery,
            rawDocsRead:sources.reduce((sum, item)=>sum+item.documentCount,0),
            distinctDocs:sourceRowsById.size,
            pageCount:sources.reduce((sum,item)=>sum+item.pageCount,0),
            pointReadCount,
            countQueryCount,
            serverComplete:verifiedMonths.length === period.length,
        };
    }

    const markerlessCanonical = dashboardDisplayRecovery && period.every(month =>
        typeof window.getCanonicalTransactionReadMode === 'function'
        && window.getCanonicalTransactionReadMode(clubId, month) === 'canonical');
    if (unverified.length && markerlessCanonical) {
        const filters = [period.length === 1
            ? sdk.where('accountingMonths','array-contains',period[0])
            : sdk.where('accountingMonths','array-contains-any',period)];
        const source = 'dashboard-accounting-months', cap = CERTIFIED_PAGE_SIZE * maxPages;
        const count = await countFromServer(source, filters, cap);
        if (count > cap) throw coverageError('Nguồn giao dịch vượt ngân sách đọc Dashboard.', 'finance/page-limit');
        rows = await load(source, CERTIFIED_PAGE_SIZE, maxPages, filters, count);
        await checked(source, 'page-scope', () => {
            if (rows.some(row => !Array.isArray(row.accountingMonths)
                || !period.some(month => row.accountingMonths.includes(month)))) {
                throw coverageError('Trang giao dịch Dashboard có phiếu ngoài kỳ đã yêu cầu.', 'finance/source-scope-mismatch');
            }
            if (period.some(month => window.getCanonicalTransactionReadMode(clubId, month) !== 'canonical')) {
                throw coverageError('Nguồn giao dịch Dashboard đã đổi chế độ trong lúc đọc.', 'finance/coverage-changed');
            }
        });
        proven = period;
    } else if (unverified.length) {
        const count = await countFromServer('bounded-legacy', [], LEGACY_EVIDENCE_CAP);
        if (count <= LEGACY_EVIDENCE_CAP) {
            rows = await load('bounded-legacy', LEGACY_EVIDENCE_CAP + 1, 1, [], count);
            proven = period;
        }
        if (!proven.length) {
            for (const month of unverified) blocked[month] = 'finance/report-coverage-unverified';
            coverageDiagnostic = {
                legacyCap: LEGACY_EVIDENCE_CAP,
                legacyCountAtLeast: count,
                reasonsByMonth: Object.fromEntries(unverified.map(month => [month, readiness.get(month).reason])),
            };
        }
    }
    if (!proven.length && certified.length) {
        const filters = [certified.length === 1
            ? sdk.where('accountingMonths','array-contains',certified[0])
            : sdk.where('accountingMonths','array-contains-any',certified)];
        const source = 'certified-accounting-months', cap = CERTIFIED_PAGE_SIZE * maxPages;
        const count = await countFromServer(source, filters, cap);
        if (count > cap) throw coverageError('Nguồn giao dịch vượt ngân sách đọc kỳ đã chọn.', 'finance/page-limit');
        rows = await load(source, CERTIFIED_PAGE_SIZE, maxPages, filters, count);
        await checked(source, 'page-scope', () => {
            if (rows.some(row => !Array.isArray(row.accountingMonths)
                || !certified.some(month => row.accountingMonths.includes(month)))) {
                throw coverageError('Trang giao dịch có phiếu ngoài kỳ đã yêu cầu.', 'finance/source-scope-mismatch');
            }
        });
        const latest = await configFromServer('settings-recheck');
        await checked(source, 'settings-recheck', () => {
            if (period.some(month => getVerifiedFinancialMonthStamp(latest, clubId, month) !== stamps.get(month))) {
                throw coverageError('Độ phủ tài chính đã thay đổi trong lúc đọc.', 'finance/coverage-changed');
            }
        });
        proven = certified;
    }
    assertCurrent();
    const source = sources.at(-1)?.source || 'coverage-unverified';
    const byId = new Map(rows.map(row => [row.id,row]));
    const projected = projectMonthEvidence([...byId.values()], proven, ['certified-accounting-months','dashboard-accounting-months'].includes(source), { dashboardDisplayRecovery });
    for (const month of projected.badMonths) blocked[month] = 'finance/report-reconciliation-required';
    const verifiedMonths = proven.filter(month => !blocked[month]);
    const final = projected.badMonths.size ? projectMonthEvidence(rows, verifiedMonths, false, { dashboardDisplayRecovery }) : projected;
    return { transactions:final.transactions, cashTransactions:final.cashTransactions, sourceRows:rows,
        monthStamps:Object.fromEntries(stamps), verifiedMonths, blocked, unsafeRows:projected.unsafeRows || [],
        source, sources, ...(coverageDiagnostic ? { coverageDiagnostic } : {}),
        rawDocsRead:sources.reduce((sum, item)=>sum+item.documentCount,0), distinctDocs:byId.size,
        pageCount:sources.reduce((sum,item)=>sum+item.pageCount,0), pointReadCount, countQueryCount,
        serverComplete:verifiedMonths.length === period.length };
}

export async function loadTransactionsForReportPeriod(options) {
    // One indexed union returns a physical receipt once across overlapping months.
    // A year allows 1,500 receipts per month without raising the pre-payment read budget.
    const monthCount = new Set(options.months || []).size;
    const maxPages = options.maxPages ?? Math.min(MAX_REPORT_PAGES, Math.max(12, monthCount * 3));
    const evidence = await readFinancialMonthEvidence({...options, maxPages});
    if (evidence.serverComplete || options.allowPartial === true) return evidence;
    const code = Object.values(evidence.blocked).includes('finance/report-reconciliation-required')
        ? 'finance/report-reconciliation-required' : 'finance/report-coverage-unverified';
    throw coverageError(code === 'finance/report-reconciliation-required'
        ? 'Chưa thể xuất báo cáo vì có phiếu tài chính cần đối soát trong kỳ đã chọn.'
        : 'Chưa đối soát độ phủ tháng học phí. Dữ liệu lịch sử vượt giới hạn xác minh 200 phiếu.', code);
}

// ── loadTransactionsForPeriod ────────────────────────────────────────────────

/**
 * Load đủ giao dịch theo kỳ tháng cho export/báo cáo.
 * Không phụ thuộc limit(500) của realtime listener.
 * Dùng khi Export Excel cần đầy đủ giao dịch tháng.
 * KHÔNG dùng thay thế realtime listener hàng ngày — chỉ cho export/report.
 *
 * @param {Object} options
 * @param {Object}  options.colRef       — Firestore CollectionReference (transactions)
 * @param {string}  options.month        — 'YYYY-MM'
 * @param {string}  [options.reason]
 * @param {boolean} [options.forExport=false]
 * @param {number}  [options.pageSize=500]
 * @returns {Promise<Array>} mảng docs {id, ...data}
 */
export async function loadTransactionsForPeriod({
    colRef,
    month,
    reason    = '',
    forExport = false,
    pageSize  = 500,
} = {}) {
    const qs = _qs();

    if (!colRef || !month) {
        console.warn('[paginatedQuery] loadTransactionsForPeriod: thiếu colRef hoặc month.');
        if (forExport) throw new Error('Thiếu nguồn giao dịch hoặc tháng để xuất báo cáo.');
        return [];
    }

    try {
        const sdk         = _getSDK();
        const _where      = sdk.where;
        const _orderBy    = sdk.orderBy;
        const _startAfter = sdk.startAfter;
        const _query      = sdk.query;
        const _limit      = sdk.limit;

        if (!_where || !_orderBy || !_query) {
            console.warn('[paginatedQuery] loadTransactionsForPeriod: Firebase SDK functions chưa sẵn sàng.');
            if (qs) qs.fallbackToLimitedTransactionsCount++;
            if (forExport) throw new Error('Không thể đọc đủ giao dịch: SDK chưa sẵn sàng.');
            return [];
        }

        const _builder = (cursor) => {
            const constraints = [
                _where('txMonth', '==', month),
                _orderBy('timestamp', 'desc'),
            ];
            if (_limit) constraints.push(_limit(pageSize));
            if (cursor && _startAfter) constraints.push(_startAfter(cursor));
            return _query(colRef, ...constraints);
        };

        const docs = await fetchAllMatchingDocs({
            baseQueryBuilder: _builder,
            pageSize,
            maxPages: forExport ? 20 : 4,
            reason:   reason || `loadTransactionsForPeriod:${month}`,
            metricsKey: `tx:${month}`,
            stopWhen: forExport ? null : (arr) => arr.length >= pageSize * 2,
        });

        if (qs) {
            qs.transactionPeriodDocs[month]  = docs.length;
            const fetch = qs.paginatedFetches[`tx:${month}`];
            qs.transactionPeriodPages[month] = fetch ? fetch.pages : 1;
            qs.lastUpdatedAt = Date.now();
        }

        return docs;
    } catch (err) {
        const msg = (err && err.message) || String(err);
        console.warn('[paginatedQuery] loadTransactionsForPeriod error:', msg);
        if (qs) {
            qs.fallbackToLimitedTransactionsCount++;
            _recordWarn(`transactions:${month}`, reason);
        }
        if (forExport) throw err;
        return [];
    }
}

// ── Phase 3.8D: New Export/Report Helpers ────────────────────────────────────

/**
 * dedupeDocsById — Loại bỏ doc trùng id trong mảng hợp nhất.
 * Dùng để merge txByDate + txByMonth mà không duplicate.
 *
 * @param {Array<{id: string, [key: string]: any}>} items
 * @returns {Array<{id: string, [key: string]: any}>}
 */
export function dedupeDocsById(items) {
    if (!Array.isArray(items)) return [];
    const seen   = new Set();
    const result = [];
    for (const doc of items) {
        if (doc && doc.id && !seen.has(doc.id)) {
            seen.add(doc.id);
            result.push(doc);
        }
    }
    return result;
}

/**
 * loadTransactionsForDateRange — Paginated fetch giao dịch theo date range.
 * Thay thế: getDocs(query(colRef, where("date",">=",..),where("date","<=",..),limit(2000)))
 *
 * Query dùng:
 *   where("date", ">=", startDate)
 *   where("date", "<=", endDate)
 *   orderBy("date", "asc")   ← cùng field với range filter → không cần composite index
 *   startAfter(cursor)
 *   limit(pageSize)
 *
 * @param {Object}  options
 * @param {Object}  options.colRef     — Firestore CollectionReference
 * @param {string}  options.startDate  — 'YYYY-MM-DD'
 * @param {string}  options.endDate    — 'YYYY-MM-DD'
 * @param {string}  [options.reason]
 * @param {number}  [options.pageSize=500]
 * @param {number}  [options.maxPages=50]
 * @returns {Promise<Array<{id:string, [key:string]:any}>>}
 */
export async function loadTransactionsForDateRange({
    colRef,
    startDate,
    endDate,
    reason   = '',
    pageSize = 500,
    maxPages = 50,
    assertCurrent,
} = {}) {
    const qs = _qs();
    const t0 = Date.now();

    if (!colRef || !startDate || !endDate) {
        throw new Error('loadTransactionsForDateRange: thiếu colRef / startDate / endDate.');
    }

    try {
        const sdk         = _getSDK();
        const _where      = sdk.where;
        const _orderBy    = sdk.orderBy;
        const _startAfter = sdk.startAfter;
        const _query      = sdk.query;
        const _limit      = sdk.limit;

        if (!_where || !_orderBy || !_query || !_limit) {
            throw new Error('loadTransactionsForDateRange: Firebase SDK chưa sẵn sàng.');
        }

        const _builder = (cursor) => {
            const constraints = [
                _where('date', '>=', startDate),
                _where('date', '<=', endDate),
                _orderBy('date', 'asc'),
                _limit(pageSize),
            ];
            if (cursor && _startAfter) constraints.push(_startAfter(cursor));
            return _query(colRef, ...constraints);
        };

        const metricsKey = `export-tx-date:${startDate}~${endDate}`;
        const docs = await fetchAllMatchingDocs({
            baseQueryBuilder: _builder,
            assertCurrent,
            pageSize,
            maxPages,
            reason:     reason || `loadTransactionsForDateRange:${startDate}~${endDate}`,
            metricsKey,
        });

        const durationMs = Date.now() - t0;
        const fetch      = qs && qs.paginatedFetches[metricsKey];
        if (qs) {
            qs.exportDateRangeDocs  = docs.length;
            qs.exportDateRangePages = fetch ? fetch.pages : 1;
            qs.lastExportReason     = reason || metricsKey;
            qs.lastExportDurationMs = durationMs;
            qs.lastUpdatedAt        = Date.now();
        }

        return docs;
    } catch (err) {
        const msg = (err && err.message) || String(err);
        if (msg.includes('index') || msg.includes('FAILED_PRECONDITION') || msg.includes('requires an index')) {
            console.warn(
                '[FirestoreIndexRequired] loadTransactionsForDateRange cần composite index.\n' +
                `  Fields: date (range), date (orderBy asc)\n` +
                `  Reason: ${reason}\n` +
                '  Tạo index trong Firebase Console → Firestore → Indexes.'
            );
        } else {
            console.warn('[paginatedQuery] loadTransactionsForDateRange error:', msg);
        }
        if (qs) _recordWarn(`loadTransactionsForDateRange:${startDate}~${endDate}`, reason);
        throw err;
    }
}

/**
 * loadTransactionsForTxMonthRange — Paginated fetch giao dịch theo txMonth range.
 * Thay thế: getDocs(query(colRef, where("txMonth",">=",..),where("txMonth","<=",..),limit(2000)))
 * Bắt cross-month transactions (VD: đóng học phí T1 vào ngày 1/2 → txMonth=T1 nhưng date=T2).
 *
 * Query dùng:
 *   where("txMonth", ">=", startMonth)
 *   where("txMonth", "<=", endMonth)
 *   orderBy("txMonth", "asc")   ← cùng field với range filter
 *   startAfter(cursor)
 *   limit(pageSize)
 *
 * NOTE: Nếu Firestore báo FAILED_PRECONDITION / requires index, warning:
 *   [FirestoreIndexRequired] — tạo index: txMonth ASC trong Firebase Console.
 *
 * @param {Object}  options
 * @param {Object}  options.colRef      — Firestore CollectionReference
 * @param {string}  options.startMonth  — 'YYYY-MM'
 * @param {string}  options.endMonth    — 'YYYY-MM'
 * @param {string}  [options.reason]
 * @param {number}  [options.pageSize=500]
 * @param {number}  [options.maxPages=50]
 * @returns {Promise<Array<{id:string, [key:string]:any}>>}
 */
export async function loadTransactionsForTxMonthRange({
    colRef,
    startMonth,
    endMonth,
    monthField = 'txMonth',
    reason   = '',
    pageSize = 500,
    maxPages = 50,
    assertCurrent,
} = {}) {
    const qs = _qs();
    const t0 = Date.now();

    if (!colRef || !startMonth || !endMonth) {
        throw new Error('loadTransactionsForTxMonthRange: thiếu colRef / startMonth / endMonth.');
    }
    if (!['txMonth', 'paymentMonth'].includes(monthField)) {
        throw new Error('loadTransactionsForTxMonthRange: trường tháng không hợp lệ.');
    }

    try {
        const sdk         = _getSDK();
        const _where      = sdk.where;
        const _orderBy    = sdk.orderBy;
        const _startAfter = sdk.startAfter;
        const _query      = sdk.query;
        const _limit      = sdk.limit;

        if (!_where || !_orderBy || !_query || !_limit) {
            throw new Error('loadTransactionsForTxMonthRange: Firebase SDK chưa sẵn sàng.');
        }

        const _builder = (cursor) => {
            const constraints = [
                _where(monthField, '>=', startMonth),
                _where(monthField, '<=', endMonth),
                _orderBy(monthField, 'asc'),
                _limit(pageSize),
            ];
            if (cursor && _startAfter) constraints.push(_startAfter(cursor));
            return _query(colRef, ...constraints);
        };

        const metricsKey = `${monthField === 'txMonth' ? 'export-tx-month' : 'export-payment-month'}:${startMonth}~${endMonth}`;
        const docs = await fetchAllMatchingDocs({
            baseQueryBuilder: _builder,
            assertCurrent,
            pageSize,
            maxPages,
            reason:     reason || `loadTransactionsForTxMonthRange:${startMonth}~${endMonth}`,
            metricsKey,
        });

        const durationMs = Date.now() - t0;
        const fetch      = qs && qs.paginatedFetches[metricsKey];
        if (qs && monthField === 'txMonth') {
            qs.exportTxMonthRangeDocs  = docs.length;
            qs.exportTxMonthRangePages = fetch ? fetch.pages : 1;
            qs.lastExportReason        = reason || metricsKey;
            qs.lastExportDurationMs    = durationMs;
            qs.lastUpdatedAt           = Date.now();
        }

        return docs;
    } catch (err) {
        const msg = (err && err.message) || String(err);
        if (msg.includes('index') || msg.includes('FAILED_PRECONDITION') || msg.includes('requires an index')) {
            console.warn(
                '[FirestoreIndexRequired] loadTransactionsForTxMonthRange cần composite index.\n' +
                `  Fields: ${monthField} (range), ${monthField} (orderBy asc)\n` +
                `  Reason: ${reason}\n` +
                '  Tạo index trong Firebase Console → Firestore → Indexes.'
            );
        } else {
            console.warn('[paginatedQuery] loadTransactionsForTxMonthRange error:', msg);
        }
        if (qs) _recordWarn(`loadTransactionsForTxMonthRange:${startMonth}~${endMonth}`, reason);
        throw err;
    }
}

/**
 * loadInventoryForDateRange — Paginated fetch inventory theo date range.
 * Thay thế: getDocs(query(invRef, where("date",">=",..),where("date","<=",..),limit(1000)))
 *
 * Query dùng:
 *   where("date", ">=", startDate)
 *   where("date", "<=", endDate)
 *   orderBy("date", "asc")
 *   startAfter(cursor)
 *   limit(pageSize)
 *
 * @param {Object}  options
 * @param {Object}  options.invRef     — Firestore CollectionReference (inventory)
 * @param {string}  options.startDate  — 'YYYY-MM-DD'
 * @param {string}  options.endDate    — 'YYYY-MM-DD'
 * @param {string}  [options.reason]
 * @param {number}  [options.pageSize=500]
 * @param {number}  [options.maxPages=50]
 * @returns {Promise<Array<{id:string, [key:string]:any}>>}
 */
export async function loadInventoryForDateRange({
    invRef,
    startDate,
    endDate,
    reason   = '',
    pageSize = 500,
    maxPages = 50,
    assertCurrent,
} = {}) {
    const qs = _qs();
    const t0 = Date.now();

    if (!invRef || !startDate || !endDate) {
        throw new Error('loadInventoryForDateRange: thiếu invRef / startDate / endDate.');
    }

    try {
        const sdk         = _getSDK();
        const _where      = sdk.where;
        const _orderBy    = sdk.orderBy;
        const _startAfter = sdk.startAfter;
        const _query      = sdk.query;
        const _limit      = sdk.limit;

        if (!_where || !_orderBy || !_query || !_limit) {
            throw new Error('loadInventoryForDateRange: Firebase SDK chưa sẵn sàng.');
        }

        const _builder = (cursor) => {
            const constraints = [
                _where('date', '>=', startDate),
                _where('date', '<=', endDate),
                _orderBy('date', 'asc'),
                _limit(pageSize),
            ];
            if (cursor && _startAfter) constraints.push(_startAfter(cursor));
            return _query(invRef, ...constraints);
        };

        const metricsKey = `export-inv-date:${startDate}~${endDate}`;
        const docs = await fetchAllMatchingDocs({
            baseQueryBuilder: _builder,
            assertCurrent,
            pageSize,
            maxPages,
            reason:     reason || `loadInventoryForDateRange:${startDate}~${endDate}`,
            metricsKey,
        });

        const durationMs = Date.now() - t0;
        const fetch      = qs && qs.paginatedFetches[metricsKey];
        if (qs) {
            qs.exportInventoryDocs  = docs.length;
            qs.exportInventoryPages = fetch ? fetch.pages : 1;
            qs.lastExportReason     = reason || metricsKey;
            qs.lastExportDurationMs = durationMs;
            qs.lastUpdatedAt        = Date.now();
        }

        return docs;
    } catch (err) {
        const msg = (err && err.message) || String(err);
        if (msg.includes('index') || msg.includes('FAILED_PRECONDITION') || msg.includes('requires an index')) {
            console.warn(
                '[FirestoreIndexRequired] loadInventoryForDateRange cần composite index.\n' +
                `  Fields: date (range), date (orderBy asc)\n` +
                `  Reason: ${reason}\n` +
                '  Tạo index trong Firebase Console → Firestore → Indexes.'
            );
        } else {
            console.warn('[paginatedQuery] loadInventoryForDateRange error:', msg);
        }
        if (qs) _recordWarn(`loadInventoryForDateRange:${startDate}~${endDate}`, reason);
        throw err;
    }
}

// ── printQueryScaleMetrics ───────────────────────────────────────────────────

/**
 * In toàn bộ query scale metrics ra console.
 * Gọi sau login: window.printQueryScaleMetrics()
 */
export function printQueryScaleMetrics() {
    const qs = _qs();
    if (!qs) { console.log('[QueryScale] __queryScaleMetrics chưa khởi tạo.'); return; }

    console.group('[QueryScale] Metrics — Phase 3.8D');

    // Phase 3.8C base metrics
    console.group('── Base Metrics (3.8C) ──');
    console.table({
        'unpaidInventoryDebtDocs':           { value: qs.unpaidInventoryDebtDocs },
        'unpaidInventoryDebtPages':          { value: qs.unpaidInventoryDebtPages },
        'fallbackToRecentInventory':         { value: qs.fallbackToRecentInventoryCount },
        'fallbackToLimitedTransactions':     { value: qs.fallbackToLimitedTransactionsCount },
        'lastReason':                        { value: qs.lastQueryScaleReason || '—' },
        'lastUpdatedAt':                     { value: qs.lastUpdatedAt ? new Date(qs.lastUpdatedAt).toLocaleTimeString() : '—' },
    });
    console.groupEnd();

    // Phase 3.8D export metrics
    console.group('── Export/Report Metrics (3.8D) ──');
    console.table({
        'exportDateRangeDocs':          { value: qs.exportDateRangeDocs,          pages: qs.exportDateRangePages },
        'exportTxMonthRangeDocs':       { value: qs.exportTxMonthRangeDocs,       pages: qs.exportTxMonthRangePages },
        'exportInventoryDocs':          { value: qs.exportInventoryDocs,          pages: qs.exportInventoryPages },
        'taxExportDocs':                { value: qs.taxExportDocs,                pages: qs.taxExportPages },
        'exportPaginationFallbacks':    { value: qs.exportPaginationFallbackCount, pages: '—' },
        'lastExportReason':             { value: qs.lastExportReason || '—',      pages: '—' },
        'lastExportDurationMs':         { value: qs.lastExportDurationMs + 'ms',  pages: '—' },
    });
    console.groupEnd();

    const warnKeys = Object.keys(qs.unsafeLimitWarnings);
    if (warnKeys.length > 0) {
        console.group('⚠ Unsafe Limit Warnings (chỉ warn lần đầu):');
        console.table(
            Object.fromEntries(warnKeys.map(k => [k, { warnCount: qs.unsafeLimitWarnings[k] }]))
        );
        console.groupEnd();
    }

    const fetchKeys = Object.keys(qs.paginatedFetches);
    if (fetchKeys.length > 0) {
        console.group('Paginated Fetches (all):');
        console.table(qs.paginatedFetches);
        console.groupEnd();
    }

    const txMonths = Object.keys(qs.transactionPeriodDocs);
    if (txMonths.length > 0) {
        console.group('Transaction Period Docs (per month):');
        console.table(
            Object.fromEntries(
                txMonths.map(m => [m, {
                    docs:  qs.transactionPeriodDocs[m],
                    pages: qs.transactionPeriodPages[m] || '?',
                }])
            )
        );
        console.groupEnd();
    }

    console.groupEnd();
    return qs;
}

// ── Window exposure (debug helpers) ─────────────────────────────────────────

if (typeof window !== 'undefined') {
    // Phase 3.8C
    window.fetchAllMatchingDocs      = fetchAllMatchingDocs;
    window.loadTransactionsForPeriod = loadTransactionsForPeriod;
    window.warnUnsafeLimit           = warnUnsafeLimit;
    window.printQueryScaleMetrics    = printQueryScaleMetrics;

    // Phase 3.8D (mới)
    window.loadTransactionsForDateRange   = loadTransactionsForDateRange;
    window.loadTransactionsForTxMonthRange = loadTransactionsForTxMonthRange;
    window.loadInventoryForDateRange      = loadInventoryForDateRange;
    window.dedupeDocsById                 = dedupeDocsById;
}
