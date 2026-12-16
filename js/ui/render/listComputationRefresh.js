// H8R1 compatibility: studentsRenderer.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h
// V5U3 compatibility marker: studentsRenderer.js?v=profile-display-name-safe-edit-20260916-v5u6h8r1
/**
 * listComputationRefresh.js — Phase 3.5E List-Level Computation Refresh
 *
 * Vấn đề Phase 3.5D giới thiệu:
 *   invalidateList(key) gọi runRender(key) để schedule island render.
 *   Island render (renderActiveIsland, v.v.) chỉ ĐỌC từ computation cache
 *   (getStudentsCachedHtml, getFinanceCachedHtml, ...).
 *   Cache này chỉ được refresh khi computeAndCacheXxx() được gọi — tức là
 *   trong renderApp() cycle đầy đủ.
 *
 *   Nếu invalidateList() được gọi SAU _loadMore() (activePage tăng,
 *   _dataVersion tăng), cache cũ vẫn có HTML của trang cũ → island render
 *   sẽ hiển thị HTML cũ (stale).
 *
 * Giải pháp Phase 3.5E:
 *   Trước khi runRender(key), gọi refreshListComputation(key) để:
 *   1. Xác định computation domain của key (finance / students / inventory / ...)
 *   2. Gọi computeAndCacheXxx() với params hiện tại từ DOM / window.__store
 *   3. Cache miss tự nhiên (paramsKey + _dataVersion mismatch) → recompute ✅
 *   4. Island render sau đó đọc cache mới → hiển thị đúng
 *
 * Thiết kế:
 *   - Đọc params tại call-time (không stale closure)
 *   - Cache bust dựa vào paramsKey + _dataVersion mismatch (không force-invalidate sections)
 *   - refreshListsComputation() dedupe theo domain: nhiều keys cùng domain → compute 1 lần
 *   - Dashboard + attendance không có computation cache riêng → trả false (fallback)
 *   - Không circular import: không import renderInvalidation.js hay render.js
 *   - Metrics ghi vào window.__renderLegacyMetrics (khởi tạo lazy)
 *
 * KHÔNG:
 *   - Rewrite renderApp() hay computation renderers
 *   - Duplicate business logic
 *   - Thay đổi kết quả tính toán
 *   - Gây circular dependency
 *
 * @module listComputationRefresh
 * @phase 3.5E
 */

import {
    computeAndCacheFinance,
    getFinanceSummary,
    isFinanceSemanticSourceFresh,
} from "./computation/financeRenderer.js?v=a9r18-r13a15-tuition-recorded-accounting-month-20261216";
import {
    computeAndCacheStudents,
    getStudentsSummary,
    getStudentsCacheMetrics,
    isStudentsSemanticSourceFresh,
} from "./computation/studentsRenderer.js?v=a9r18-r15-1-session-ready-20261207";
import {
    computeAndCacheInventory,
    getCachedUnpaidInvCount,
    getCachedLiveInvMap,
} from "./computation/inventoryRenderer.js?v=a9r18-r13a16-tuition-delete-stock-rules-20261216";
import {
    invalidateDashboardCache,
    cacheDashboardData,
    composeDashboardBranchStats,
    markDashboardCacheFresh,
} from './computation/dashboardRenderer.js?v=a9r18-bstats-r1-1-20261031';
import { formatMonth } from "../../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h";

// ── List key → computation domain mapping ─────────────────────────────────────
//
// Map list key sang computation domain để biết cache nào cần refresh.
// Domain invalidation (invalidateFinance, v.v.) vẫn dùng cho data change lớn.
// Mapping này chỉ dùng cho list-level refresh (pagination, loadMore, v.v.).
//
export const LIST_TO_COMPUTATION_DOMAIN = {
    // Finance domain
    'tx.txList':               'finance',
    'finance.expenseList':     'finance',
    'finance.examExpenseList': 'finance',
    // Students domain
    'students.activeList':     'students',
    'students.debtList':       'students',
    'students.quitList':       'students',
    // Inventory domain
    'inventory.inventoryList': 'inventory',
    'inventory.uniformTxList': 'inventory',
    // Attendance — không có computation cache riêng → fallback
    'attendance.list':         'attendance',
    'attendance.monthly':      'attendance',
    // Dashboard — phụ thuộc finance + students → partial recompute không an toàn → fallback
    'dashboard.reportList':    'dashboard',
    'dashboard.summary':       'dashboard',
    'dashboard.charts':        'dashboard',
    'dashboard.branchStats':   'dashboard',
};

// ── Slow render threshold ─────────────────────────────────────────────────────
// Phase 4K-6V4B12: 638+ profiles can legitimately take ~20–45ms on mobile/low-end CPUs.
// 16ms was useful during development but too noisy in production. Keep a severe
// threshold and combine it with refresh coalescing below.
const _SLOW_MS = 64;

// ── Throttled slow-render warning ─────────────────────────────────────────────
const _slowThrottle = {}; // { [domain]: lastWarnTimestamp }
const _SLOW_THROTTLE_MS = 3000;


// R2R5 — pre-compute request owner. Compatible requests arriving in the same
// JavaScript turn are merged BEFORE heavyweight computation begins. No time window
// is a freshness authority; the renderer cache itself validates semantic source +
// presentation context at flush time.
const _pendingRefreshKeys = new Set();
const _pendingRefreshReasons = new Set();
let _pendingRefreshScheduled = false;
let _pendingRefreshWaiters = [];
let _pendingRefreshStamp = '';
let _refreshFlushRunning = false;

// Legacy V4B12-compatible micro reuse remains only as an OPTIONAL second layer
// after semantic source/context identity proof. Time alone is never freshness.
const _RECENT_REFRESH_REUSE_MS = 250;
const _recentRefreshByDomain = Object.create(null);

function _isDebugPerfEnabled() {
    try {
        const h = window.location && window.location.hostname || '';
        return !!window.__ENABLE_PERF_WARNINGS || h === 'localhost' || h === '127.0.0.1' || h.endsWith('.replit.dev');
    } catch (_) { return false; }
}

function _arrayLen(v) { return Array.isArray(v) ? v.length : 0; }
function _objLen(v) { try { return v && typeof v === 'object' ? Object.keys(v).length : 0; } catch (_) { return 0; } }

function _domainSignature(domain) {
    const st  = window.__store || {};
    const cfg = _getConfig() || {};
    const auth = window.__verifiedAuthContextState || {};
    const txCoverage = st.transactionCoverage || {};
    const semanticSource = domain === 'finance'
        ? `tx:${st._transactionsVersion || 0}|display:${st._transactionDisplayVersion || 0}|settings:${st._settingsVersion || 0}|invcat:${st._inventoryCategoryVersion || 0}|coverage:${txCoverage.complete === true}:${txCoverage.pageServerComplete === true}`
        : domain === 'students'
            ? `profiles:${window.studentProfileStore?.version ?? st._profileDataVersion ?? 0}|tuition:${st._tuitionEvidenceVersion || 0}|settings:${st._settingsVersion || 0}|coverage:${txCoverage.complete === true}:${txCoverage.pageServerComplete === true}`
            : domain === 'inventory'
                ? `inventory:${window.__inventoryStore?.version ?? st._inventoryDataVersion ?? 0}|inventoryTx:${st._inventoryTxVersion || 0}|invcat:${st._inventoryCategoryVersion || 0}|settings:${st._settingsVersion || 0}`
                : `settings:${st._settingsVersion || 0}`;
    const _now = new Date();
    const effectiveDay = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}-${String(_now.getDate()).padStart(2, '0')}`;
    const base = [
        domain,
        semanticSource,
        effectiveDay,
        _getCurTabId(),
        _getSelMonth(),
        _getSelBranch(),
        _getSearch(),
        _getRole(),
        cfg.branchCount || 1,
        JSON.stringify([auth.uid, auth.role, auth.clubId, auth.ready, auth.generation,
            auth.branchGeneration, auth.assignmentVersion, auth.allowedBranches, auth.activeBranch,
            auth.coachBranch, auth.branchSelectionPending, auth.sessionEpoch, auth.authGeneration,
            st.currentUser?.uid, st.clubId, window.APP_BUILD_VERSION]),
    ];
    if (domain === 'students') {
        const pg = (st.pagination && st.pagination.students) || {};
        base.push(
            'profiles:' + _objLen(_getProfiles()),
            'pgv:' + (st._studentsPaginationVersion || 0),
            'pgc:' + _arrayLen(pg.currentItems),
            'pgp:' + (pg.currentPage || 0),
            'searchActive:' + (pg.searchActive ? 1 : 0),
            'searchQuery:' + (pg.searchQuery || ''),
            'arl:' + (window.__activeRenderLimit || 50),
            'drl:' + (window.__debtRenderLimit || 50),
            'qrl:' + (window.__quitRenderLimit || 50),
            'ap:' + (window._activePage || 1),
            'dp:' + (window._debtPage || 1),
            'qp:' + (window._quitPage || 1),
            'debtFilter:' + (st._debtOverdueFilter || ''),
            'activeNew:' + (typeof window.getActiveStudentNewFilter === 'function' ? window.getActiveStudentNewFilter() : (window.__activeStudentNewFilter || 'all'))
        );
    } else if (domain === 'finance') {
        base.push('tx:' + _arrayLen(_getTxs()), 'txpv:' + (st._transactionsPaginationVersion || 0));
    } else if (domain === 'inventory') {
        base.push('inv:' + _arrayLen(_getInv()), 'tx:' + _arrayLen(_getTxs()), 'invv:' + (st._inventoryPaginationVersion || 0));
    } else if (domain === 'dashboard') {
        base.push('profiles:' + _objLen(_getProfiles()), 'tx:' + _arrayLen(_getTxs()), 'inv:' + _arrayLen(_getInv()));
    }
    return base.join('|');
}


function _requestContextStamp() {
    const st = window.__store || {};
    const auth = window.__verifiedAuthContextState || {};
    return JSON.stringify([
        String(st.clubId || st.currentClubId || auth.clubId || ''),
        String(auth.uid || st.currentUser?.uid || ''),
        Number(auth.generation || 0),
        Number(auth.sessionEpoch || 0),
        Number(auth.authGeneration || 0),
        _getCurTabId(), _getSelMonth(), _getSelBranch(), _getSearch(),
        String(st._debtOverdueFilter || ''),
        typeof window.getActiveStudentNewFilter === 'function'
            ? window.getActiveStudentNewFilter() : String(window.__activeStudentNewFilter || 'all'),
        Number(window.studentProfileStore?.version ?? st._profileDataVersion ?? 0),
        Number(st._transactionsVersion || 0), Number(st._tuitionEvidenceVersion || 0),
        Number(window.__inventoryStore?.version ?? st._inventoryDataVersion ?? 0),
        Number(st._inventoryTxVersion || 0), Number(st._settingsVersion || 0),
        Number(st._inventoryCategoryVersion || 0),
    ]);
}

function _retirePendingRefreshAsStale(nextStamp) {
    if (!_pendingRefreshWaiters.length || !_pendingRefreshStamp || _pendingRefreshStamp === nextStamp) return;
    const waiters = _pendingRefreshWaiters;
    _pendingRefreshKeys.clear();
    _pendingRefreshReasons.clear();
    _pendingRefreshWaiters = [];
    const previousStamp = _pendingRefreshStamp;
    waiters.forEach(resolve => {
        try { resolve({ refreshed: [], fallback: [], stale: true, dropReason: 'context-changed-before-flush', previousStamp, nextStamp }); } catch (_) {}
    });
}

function _canReuseRecentRefresh(domain, signature) {
    try {
        if (!domain || !signature) return false;
        const prev = _recentRefreshByDomain[domain];
        if (!prev || prev.signature !== signature) return false;
        // Identity proof first: the underlying renderer cache must still exist.
        if (domain === 'students' && !getStudentsCacheMetrics().paramsKey) return false;
        if (domain === 'finance' && !getFinanceSummary()) return false;
        if (domain === 'inventory' && !getCachedLiveInvMap()) return false;
        return (Date.now() - prev.at) <= _RECENT_REFRESH_REUSE_MS;
    } catch (_) { return false; }
}

function _markRecentRefresh(domain, signature, reason) {
    try {
        if (domain && signature) _recentRefreshByDomain[domain] = { signature, at: Date.now(), reason: reason || '' };
    } catch (_) {}
}

function _warnSlow(domain, ms) {
    try {
        if (!_isDebugPerfEnabled()) return;
        const now = Date.now();
        if (!_slowThrottle[domain] || now - _slowThrottle[domain] > _SLOW_THROTTLE_MS) {
            _slowThrottle[domain] = now;
            console.warn(
                `[ListComputationSlow] domain="${domain}" took ${ms.toFixed(1)}ms ` +
                `(budget: ${_SLOW_MS}ms @ 60fps). ` +
                `Xem xét debounce hoặc tối ưu computation.`
            );
        }
    } catch (_) {}
}

// ── Runtime DOM / store readers ───────────────────────────────────────────────
// Đọc tại call-time — không dùng closure để tránh stale values.

function _getCurTabId() {
    try {
        const el = document.querySelector('.tab-content.active');
        return el ? el.id.replace('tab_', '') : 'tx';
    } catch (_) { return 'tx'; }
}
function _getSelMonth()  {
    try { return document.getElementById('filterMonth')?.value  || ''; }
    catch (_) { return ''; }
}
function _getSelBranch() {
    try { return document.getElementById('filterBranch')?.value || 'all'; }
    catch (_) { return 'all'; }
}
// [PART 5 FIX] Giữ raw search — studentMatchesSearch/normalizeVNForSearch sẽ tự normalize
function _getSearch() {
    try { return (document.getElementById('searchInput')?.value || '').trim(); }
    catch (_) { return ''; }
}
function _getProfiles()  { return (window.__store || {}).profiles     || window.allProfiles     || {}; }
function _getTxs()       { return (window.__store || {}).transactions || window.allTransactions || []; }
function _getInv()       { return (window.__store || {}).inventory    || window.allInventory    || []; }
function _getConfig()    { return (window.__store || {}).clubConfig   || window.clubConfig      || {}; }
function _getRole()      { return (window.__store || {}).userRole     || window.userRole        || 'viewer'; }
function _getInvCats() {
    const custom = (window.__store || {}).invCustomCategories || [];
    return ['Võ phục', 'Áo thun', 'Bảo hộ', ...custom.map(c => c.name)];
}
function _getCatOrder() {
    const cats = _getInvCats();
    const order = { 'Võ phục': 0, 'Áo thun': 1, 'Bảo hộ': 2 };
    cats.slice(3).forEach((n, i) => { order[n] = 3 + i; });
    return order;
}

// ── Metrics helper ────────────────────────────────────────────────────────────
// Đọc + đảm bảo các field Phase 3.5E tồn tại trong metrics object.
// window.__renderLegacyMetrics được khởi tạo bởi renderInvalidation.js trước.
function _metrics() {
    const m = window.__renderLegacyMetrics;
    if (!m) return null;
    // Lazy-init Phase 3.5E fields
    if (m.listComputationRefreshCalls     === undefined) m.listComputationRefreshCalls     = 0;
    if (!m.listComputationRefreshByDomain)               m.listComputationRefreshByDomain  = {};
    if (m.listComputationRefreshFallbacks === undefined) m.listComputationRefreshFallbacks = 0;
    if (m.listComputationRefreshFailures  === undefined) m.listComputationRefreshFailures  = 0;
    if (!m.listComputationRefreshDuration)               m.listComputationRefreshDuration  = {};
    if (!m.listRenderVersions)                           m.listRenderVersions              = {};
    return m;
}

// ── Per-domain computation helpers ────────────────────────────────────────────
//
// Mỗi hàm _refreshXxx() gọi computeAndCacheXxx() với params đọc tại call-time.
// Cache miss tự nhiên khi paramsKey hoặc _dataVersion thay đổi (ví dụ sau
// _loadMore: _activePage tăng → paramsKey khác → cache miss → recompute).
//
// Nếu paramsKey + _dataVersion KHÔNG thay đổi (data và UI giống hệt):
//   → cache hit → không recompute → trả về HTML từ cache cũ (vẫn đúng vì data chưa đổi)

function _refreshFinance() {
    const bCount = _getConfig().branchCount || 1;
    computeAndCacheFinance(_getTxs(), {
        curTabId:      _getCurTabId(),
        selBranch:     _getSelBranch(),
        search:        _getSearch(),
        isSingleBranch: bCount <= 1,
        isAdmin:       ['admin','owner'].includes(String(_getRole() || '').toLowerCase()),
        invCats:       _getInvCats(),
        bCount,
    }, { displayTransactions: (window.__store || {}).transactionDisplayRows || _getTxs() });
}

function _refreshStudents() {
    // Students refresh is independent from Finance branch objects. Member branch
    // counts are derived into the existing Students cache and composed later.
    const pg       = (window.__store?.pagination?.students) || null;
    const pgActive = !!(pg?.enabled && Array.isArray(pg.currentItems) && pg.currentItems.length > 0);
    const bCount   = _getConfig().branchCount || 1;

    computeAndCacheStudents(_getProfiles(), {
        curTabId:       _getCurTabId(),
        selMonth:       _getSelMonth(),
        selBranch:      _getSelBranch(),
        search:         _getSearch(),
        isSingleBranch: bCount <= 1,
        isAdmin:        _getRole() === 'admin',
        pgStudents:       pg,
        pgStudentsActive: pgActive,
        activePage: window._activePage || 1,
        debtPage:   window._debtPage   || 1,
        quitPage:   window._quitPage   || 1,
    });
}

function _refreshInventory() {
    computeAndCacheInventory(_getInv(), _getTxs(), {
        curTabId: _getCurTabId(),
        search:   _getSearch(),
        isAdmin:  _getRole() === 'admin',
        invCats:  _getInvCats(),
        catOrder: _getCatOrder(),
    });
}

// ── Phase 4K-GITHUB-SUMMARY-BADGE-FIX ────────────────────────────────────────
// Domain invalidation refreshes finance/students caches but used to leave
// dashboard summary cache empty/dirty. This helper derives the lightweight
// summary from current computation caches and applies it globally, because
// tab badges (HỌC PHÍ/BÁO NỢ/ĐANG TẬP) are outside the dashboard tab.
export function cacheDashboardSummaryFields({ bStats, bExamStats, summaryNumbers } = {}) {
    cacheDashboardData({ bStats, bExamStats, summaryNumbers });
    return true;
}

function _cacheAndApplyDashboardSummary(reason) {
    const fin = getFinanceSummary();
    const std = getStudentsSummary();
    const st = window.__store || {};
    const summaryContextKey = JSON.stringify([
        String(st.clubId || st.currentClubId || ''),
        String(_getSelMonth() || ''),
        String(_getSelBranch() || 'all'),
        String(_getSearch() || ''),
        String(st._debtOverdueFilter || ''),
    ]);
    const prev = st._lastSummaryNumbers || {};
    const prevContextKey = String(st._lastSummaryContextKey || '');
    const sameSummaryContext = !!prevContextKey && prevContextKey === summaryContextKey;
    const prevForContext = sameSummaryContext ? prev : {};

    const _num = (v, fallback = 0) => Number(v ?? fallback) || 0;

    const incTuition    = fin ? _num(fin.incTuition)   : _num(prevForContext.incTuition);
    const incExam       = fin ? _num(fin.incExam)      : _num(prevForContext.incExam);
    const incOther      = fin ? _num(fin.incOther)     : _num(prevForContext.incOther);
    const incUniform    = fin ? _num(fin.incUniform)   : _num(prevForContext.incUniform);
    const expTotal      = fin ? _num(fin.exp)          : _num(prevForContext.expTotal);
    const expExamTotal  = fin ? _num(fin.expExamTotal) : _num(prevForContext.expExamTotal);
    const expUniform    = fin ? _num(fin.expUniform)   : _num(prevForContext.expUniform);
    const txCount       = fin ? _num(fin.txCount)      : prevForContext.txCount;

    const activeCount   = std ? _num(std.activeCount)    : _num(prevForContext.activeCount);
    const debtSummaryPending = std?.debtSummaryPending !== false;
    const debtCount     = debtSummaryPending ? null : _num(std.debtCount);
    const totalDebtEst  = debtSummaryPending ? null : _num(std.totalDebtEst);
    const mActiveTheo   = std ? _num(std.m_active_theo)  : _num(prevForContext.activeCount);
    const mNew          = std ? _num(std.m_new)          : 0;
    const mQuit         = std ? _num(std.m_quit)         : 0;
    const mSkipped      = std ? _num(std.m_skipped)      : 0;
    const unpaidInvCount = typeof getCachedUnpaidInvCount === 'function'
        ? _num(getCachedUnpaidInvCount())
        : _num(prevForContext.unpaidInvCount);

    const selMonth = _getSelMonth() || prevForContext.selMonth || '';
    const txCoverage = st.transactionCoverage || {};
    const financeNeedsReview = fin?.financialIntegrityComplete === false
        || (txCoverage.month === selMonth && txCoverage.reason === 'financial-integrity-review');
    const tInc = incTuition + incOther + incExam + incUniform;
    const tExp = expTotal + expExamTotal + expUniform;
    const presentation = window._moduleDashboard?.getFinanceDisplay;
    const verified = presentation ? presentation(selMonth) : { income:tInc, expense:tExp };
    const mActual = mActiveTheo - mSkipped;

    const summaryNumbers = {
        incTuition, incExam, incOther, incUniform,
        expTotal, expExamTotal, expUniform,
        activeCount, debtCount, totalDebtEst, debtSummaryPending, financeNeedsReview, txCount,
        selMonth, unpaidInvCount,
    };

    let reportHtml = '';
    if (selMonth) {
        reportHtml = financeNeedsReview
            ? `<tr><td class="font-black text-primary">${formatMonth(selMonth)}</td><td colspan="6">Phiếu tài chính cần đối soát</td></tr>`
            : `<tr><td class="font-black text-primary">${formatMonth(selMonth)}</td>` +
            `<td class="text-slate-800 font-bold text-base">${mActual}</td>` +
            `<td class="text-emerald-600 font-medium">+${mNew}</td>` +
            `<td class="text-rose-600 font-medium">-${mQuit}</td>` +
            (verified ? `<td class="text-emerald-600 font-bold">${verified.income.toLocaleString()} ₫</td>` +
                `<td class="text-rose-600 font-bold">${verified.expense.toLocaleString()} ₫</td>` +
                `<td class="font-black text-base bg-slate-50">${(verified.income - verified.expense).toLocaleString()} ₫</td>`
                : '<td colspan="3">Chưa xác minh đủ dữ liệu tài chính.</td>') + '</tr>';
    }

    const chartData = { labels: [], income: [], expense: [], active: [] };
    if (selMonth) {
        const [sy, sm] = selMonth.split('-').map(Number);
        const months = [];
        for (let i = 0; i < 6; i++) {
            let m = sm - i, y = sy;
            if (m <= 0) { m += 12; y -= 1; }
            months.push(`${y}-${String(m).padStart(2, '0')}`);
        }
        months.reverse().forEach((m, idx) => {
            chartData.labels[idx]  = formatMonth(m);
            chartData.income[idx]  = m === selMonth ? verified?.income ?? null : 0;
            chartData.expense[idx] = m === selMonth ? verified?.expense ?? null : 0;
            chartData.active[idx]  = m === selMonth ? mActual : 0;
        });
        if (financeNeedsReview) {
            chartData.income[months.length - 1] = null;
            chartData.expense[months.length - 1] = null;
        }
    }

    const bStats = composeDashboardBranchStats((fin && fin.bStats) || {}, std || null);
    const bExamStats = (fin && fin.bExamStats) || (window.__store && window.__store._lastBExamStats) || {};

    // [Part 3 FIX] Guard uses `prev` (captured at TOP of this function, BEFORE any write).
    // Previously the guard read window.__store._lastSummaryNumbers AFTER writing summaryNumbers,
    // making prevSummary === summaryNumbers and the guard always a no-op.
    const incomingLooksEmpty =
        summaryNumbers.activeCount === 0 &&
        summaryNumbers.debtCount   === 0 &&
        summaryNumbers.txCount     === 0 &&
        summaryNumbers.incTuition  === 0 &&
        summaryNumbers.incExam     === 0 &&
        summaryNumbers.incOther    === 0 &&
        summaryNumbers.incUniform  === 0;

    const prevLooksNonEmpty =
        Number(prevForContext.activeCount  || 0) > 0 ||
        Number(prevForContext.debtCount    || 0) > 0 ||
        Number(prevForContext.txCount      || 0) > 0 ||
        Number(prevForContext.incTuition   || 0) > 0 ||
        Number(prevForContext.incExam      || 0) > 0 ||
        Number(prevForContext.incOther     || 0) > 0 ||
        Number(prevForContext.incUniform   || 0) > 0;

    let debtCoverage = null;
    try { debtCoverage = window.getDebtProfileCoverageStatus?.() || null; } catch (_) {}
    const financeAuthorityComplete = !!verified && !verified.previous && isFinanceSemanticSourceFresh();
    const studentsAuthorityComplete = (debtCoverage?.presentationState === 'FRESH' || debtCoverage?.ready === true)
        && isStudentsSemanticSourceFresh();
    const authoritativeCurrentContext = financeAuthorityComplete && studentsAuthorityComplete;

    if (!financeNeedsReview && incomingLooksEmpty && prevLooksNonEmpty && reason !== 'logout' && reason !== 'reset' &&
        sameSummaryContext && !authoritativeCurrentContext) {
        console.warn('[DashboardSummary] Incomplete all-zero ignored for same context. reason:', reason);
        return /** @type {any} */ (prevForContext);
    }
    // Verified true-zero is authoritative data. A previous context never authorizes
    // or suppresses the current one, and cross-context fallback is forbidden above.

    // R13-A12 ownership: the six-month historical pipeline is the sole owner
    // of reportHtml/chartData. A lightweight current-summary refresh may update
    // current cards/branch stats, but it must never downgrade a proven 6-month
    // presentation into a one-month cache.
    cacheDashboardSummaryFields({ bStats, bExamStats, summaryNumbers });

    if (window.__store) {
        window.__store._lastSummaryNumbers = summaryNumbers;
        window.__store._lastSummaryContextKey = summaryContextKey;
        window.__store._lastBStats = bStats;
        window.__store._lastBExamStats = bExamStats;
        window.__store._lastIncExam = incExam;
    }

    if (typeof window.updateSummaryNumbers === 'function') {
        try { window.updateSummaryNumbers(summaryNumbers); } catch (e) {
            console.warn('[listComputationRefresh] updateSummaryNumbers failed:', e);
        }
    }

    const dashActive = document.getElementById('tab_dashboard')?.classList.contains('active');
    if (dashActive) {
        if (typeof window.renderBranchStats === 'function') {
            try { window.renderBranchStats(bStats); } catch (_) {}
        }
        // Charts are historical-presentation state. Do not repaint them from
        // this current-month-only computation path; the canonical history owner
        // will patch/re-render the six-point chart when its evidence changes.
    }

    return summaryNumbers;
}

// ── refreshListComputation ────────────────────────────────────────────────────

/**
 * Refresh computation cache cho một list key trước khi render island.
 *
 * Đảm bảo island không đọc HTML cũ từ cache khi params đã thay đổi.
 * Được gọi bởi invalidateList() trong renderInvalidation.js TRƯỚC runRender(key).
 *
 * Cache bust tự nhiên:
 *   _loadMore(tab) tăng _activePage (hoặc _debtPage / _quitPage) và _dataVersion
 *   → paramsKey + dataVersion đều khác → cache miss trong computeAndCacheXxx()
 *   → recompute với activePage mới → island hiển thị đúng số row ✅
 *
 * Domain coverage:
 *   ✅ finance   — tx, expense, examExpense (computeAndCacheFinance)
 *   ✅ students  — active, debt, quit       (computeAndCacheStudents)
 *   ✅ inventory — invList, uniformTx       (computeAndCacheInventory)
 *   ⬇️ attendance — không có computation cache → return false (fallback)
 *   ⬇️ dashboard  — phụ thuộc finance+students phức tạp → invalidate section + return false
 *
 * @param {string}  key    — list key (e.g. 'students.activeList', 'tx.txList')
 * @param {string} [reason]
 * @returns {boolean} true nếu computation refresh thành công, false nếu cần fallback
 */
export function refreshListComputation(key, reason = 'list-refresh') {
    const m = _metrics();
    if (m) m.listComputationRefreshCalls++;

    const domain = LIST_TO_COMPUTATION_DOMAIN[key];
    if (!domain) {
        if (m) m.listComputationRefreshFallbacks++;
        return false;
    }

    const signature = _domainSignature(domain);
    if (domain !== 'attendance' && _canReuseRecentRefresh(domain, signature)) {
        if (m) {
            m.listComputationRefreshByDomain[domain] = (m.listComputationRefreshByDomain[domain] || 0) + 1;
            m.listRenderVersions[key] = { domain, version: Date.now(), reason, reused: true };
        }
        return true;
    }

    const t0  = performance.now();
    let   ok  = false;

    try {
        switch (domain) {
            case 'finance':
                _refreshFinance();
                _cacheAndApplyDashboardSummary(reason);
                ok = true;
                break;

            case 'students':
                _refreshStudents();
                _cacheAndApplyDashboardSummary(reason);
                ok = true;
                break;

            case 'inventory':
                _refreshInventory();
                _cacheAndApplyDashboardSummary(reason);
                ok = true;
                break;

            case 'attendance':
                // Attendance island render trực tiếp từ window.renderAttendanceList
                // không đi qua computation cache module → không cần refresh ở đây.
                // Return false để invalidateList() dùng fallback an toàn.
                ok = false;
                break;

            case 'dashboard':
                // [Part 2 FIX] Dashboard keys now trigger refreshDashboardComputation (not ok=false)
                refreshDashboardComputation(reason || 'dashboard-list-refresh');
                ok = true;
                break;

            default:
                ok = false;
        }
    } catch (err) {
        if (m) m.listComputationRefreshFailures++;
        console.warn(
            `[listComputationRefresh] Lỗi refresh key="${key}" domain="${domain}":`, err
        );
        ok = false;
    }

    const ms = performance.now() - t0;
    if (ok) _markRecentRefresh(domain, signature, reason);

    // ── Metrics update ────────────────────────────────────────────────────────
    if (m) {
        m.listComputationRefreshByDomain[domain] =
            (m.listComputationRefreshByDomain[domain] || 0) + 1;

        // Max duration per domain
        const prevMs = m.listComputationRefreshDuration[domain] || 0;
        if (ms > prevMs) {
            m.listComputationRefreshDuration[domain] = parseFloat(ms.toFixed(2));
        }

        // Track render version per key (dùng để detect staleness)
        if (ok) {
            m.listRenderVersions[key] = { domain, version: Date.now(), reason };
        } else {
            m.listComputationRefreshFallbacks++;
        }
    }

    if (ms > _SLOW_MS) _warnSlow(domain, ms);

    return ok;
}

/**
 * Refresh computation cho nhiều list keys — dedupe theo domain.
 *
 * Nếu nhiều keys cùng domain (e.g. students.activeList + students.debtList),
 * chỉ gọi computeAndCacheXxx() MỘT LẦN cho domain đó.
 * Tránh double computation khi invalidateLists() được gọi với nhiều keys.
 *
 * @param {string[]} keys
 * @param {string}  [reason]
 * @returns {{ refreshed: string[], fallback: string[] }}
 *   refreshed — keys đã được computation refresh thành công
 *   fallback  — keys không có computation cache (cần fallback: attendance, dashboard, unknown)
 */
export function refreshListsComputation(keys, reason = 'list-refresh') {
    if (!Array.isArray(keys) || keys.length === 0) {
        return { refreshed: [], fallback: [] };
    }

    // Group keys by domain để dedupe computation calls
    const domainGroups = {}; // { [domain]: string[] }
    const fallback     = [];

    for (const key of keys) {
        const domain = LIST_TO_COMPUTATION_DOMAIN[key];
        if (!domain) {
            fallback.push(key);
            continue;
        }
        if (!domainGroups[domain]) domainGroups[domain] = [];
        domainGroups[domain].push(key);
    }

    const refreshed = [];
    const t0        = performance.now();

    for (const [domain, domainKeys] of Object.entries(domainGroups)) {
        let ok = false;
        const signature = _domainSignature(domain);
        if (domain !== 'attendance' && _canReuseRecentRefresh(domain, signature)) {
            ok = true;
        } else try {
            switch (domain) {
                case 'finance':
                    _refreshFinance();  // compute ONCE cho tất cả finance keys
                    ok = true;
                    break;
                case 'students':
                    _refreshStudents(); // compute ONCE cho tất cả student keys
                    ok = true;
                    break;
                case 'inventory':
                    _refreshInventory(); // compute ONCE cho tất cả inventory keys
                    ok = true;
                    break;
                case 'attendance':
                    ok = false;
                    break;
                case 'dashboard':
                    // [Part 2 FIX] Dashboard batch refresh triggers real recompute
                    refreshDashboardComputation(reason || 'dashboard-batch-refresh');
                    ok = true;
                    break;
                default:
                    ok = false;
            }
        } catch (err) {
            console.warn(
                `[listComputationRefresh] Lỗi refreshListsComputation domain="${domain}":`, err
            );
            ok = false;
        }

        if (ok) {
            _markRecentRefresh(domain, signature, reason);
            domainKeys.forEach(k => refreshed.push(k));
            // Metrics per key
            const m = _metrics();
            if (m) {
                m.listComputationRefreshByDomain[domain] =
                    (m.listComputationRefreshByDomain[domain] || 0) + 1;
                domainKeys.forEach(k => {
                    m.listRenderVersions[k] = { domain, version: Date.now(), reason };
                });
            }
        } else {
            domainKeys.forEach(k => fallback.push(k));
        }
    }

    // Sau batch refresh, cập nhật summary/badges đúng 1 lần.
    if (refreshed.some(k => {
        const d = LIST_TO_COMPUTATION_DOMAIN[k];
        return d === 'finance' || d === 'students' || d === 'inventory';
    })) {
        _cacheAndApplyDashboardSummary(reason);
    }

    const ms = performance.now() - t0;
    if (ms > _SLOW_MS * Math.max(keys.length, 1) && _isDebugPerfEnabled()) {
        console.warn(
            `[ListComputationSlow] refreshListsComputation ${keys.length} keys ` +
            `took ${ms.toFixed(1)}ms (budget: ${(_SLOW_MS * keys.length).toFixed(0)}ms)`
        );
    }

    return { refreshed, fallback };
}

// ─────────────────────────────────────────────────────────────────────────────
// R2R5 pre-compute coalescing owner
// ─────────────────────────────────────────────────────────────────────────────

function _schedulePendingRefreshFlush() {
    if (_pendingRefreshScheduled) return;
    _pendingRefreshScheduled = true;
    queueMicrotask(_flushPendingRefreshRequests);
}

function _flushPendingRefreshRequests() {
    _pendingRefreshScheduled = false;
    if (_refreshFlushRunning) {
        _schedulePendingRefreshFlush();
        return;
    }
    if (_pendingRefreshKeys.size === 0) return;
    _refreshFlushRunning = true;
    const keys = Array.from(_pendingRefreshKeys);
    const reasons = Array.from(_pendingRefreshReasons);
    const waiters = _pendingRefreshWaiters;
    _pendingRefreshKeys.clear();
    _pendingRefreshReasons.clear();
    _pendingRefreshWaiters = [];
    _pendingRefreshStamp = '';
    let result;
    try {
        // IMPORTANT: all source/context readers run now, at flush time. No stale
        // arrays or branch/month/search values are captured by request callers.
        result = refreshListsComputation(keys, reasons.join('+') || 'r2r5-coalesced-refresh');
    } catch (error) {
        result = { refreshed: [], fallback: keys.slice(), error };
    } finally {
        _refreshFlushRunning = false;
    }
    waiters.forEach(resolve => { try { resolve(result); } catch (_) {} });
    // If a nested notification arrived while synchronous computation was running,
    // schedule at most one latest follow-up flush.
    if (_pendingRefreshKeys.size > 0) _schedulePendingRefreshFlush();
}

/**
 * Merge compatible list/domain refresh requests before compute. Requests from a
 * later browser task naturally form a new batch, so branch/month/search context
 * cannot be incorrectly merged across user interactions.
 */
export function requestListsComputation(keys, reason = 'r2r5-request') {
    const list = Array.isArray(keys) ? keys.filter(Boolean) : [];
    if (!list.length) return Promise.resolve({ refreshed: [], fallback: [] });
    const stamp = _requestContextStamp();
    // R2R5.2 B3: requests from different source/presentation contexts are never
    // merged into one pre-compute batch. The obsolete pending request is retired
    // before heavy computation; the latest request owns the next flush.
    _retirePendingRefreshAsStale(stamp);
    _pendingRefreshStamp = stamp;
    list.forEach(key => _pendingRefreshKeys.add(key));
    if (reason) _pendingRefreshReasons.add(String(reason));
    const promise = new Promise(resolve => _pendingRefreshWaiters.push(resolve));
    _schedulePendingRefreshFlush();
    return promise;
}

export function requestListComputation(key, reason = 'r2r5-request') {
    return requestListsComputation(key ? [key] : [], reason);
}

// ─────────────────────────────────────────────────────────────────────────────
// refreshDashboardComputation — Part 2 FIX
// Recompute ALL dashboard data (finance + students + inventory → summary/charts)
// before rendering dashboard islands.  Always call this instead of rendering
// from an empty/stale cache.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Full dashboard recompute: finance → students → inventory → summary → chartData.
 *
 * Exposed on window so renderInvalidation.js can call it without a circular import.
 *
 * @param {string} [reason]
 * @returns {object|null} summaryNumbers or null on failure
 */
export function refreshDashboardComputation(reason = 'dashboard-refresh') {
    try {
        try { _refreshFinance();   } catch (_) {}
        try { _refreshStudents();  } catch (_) {}
        try { _refreshInventory(); } catch (_) {}

        const summary = _cacheAndApplyDashboardSummary(reason);
        markDashboardCacheFresh(reason);

        if (window.__store) {
            window.__store._lastDashboardRefreshReason = reason;
            window.__store._lastDashboardRefreshAt     = Date.now();
        }

        // Phase 4K-6V1 Spark Read Cost Hardening:
        // Never issue historical Firestore reads on every cross-domain invalidation.
        // Only the visible Dashboard may schedule a cached/single-flight history fetch.
        const _selMonth = (window.__store && window.__store.selectedMonth) ||
            (document.getElementById('monthPicker') ? document.getElementById('monthPicker').value : '');
        if (_selMonth && typeof window.scheduleDashboardHistoryFetch === 'function') {
            window.scheduleDashboardHistoryFetch(_selMonth, reason).catch(function(e) {
                console.warn('[refreshDashboardComputation] scheduled historical fetch failed:', e);
            });
        } else if (_selMonth && typeof window.fetchHistoricalDashboardFallback === 'function') {
            // Legacy safety fallback: still gated by visible Dashboard.
            const _active = document.querySelector('.tab-content.active');
            if (_active && _active.id === 'tab_dashboard') {
                window.fetchHistoricalDashboardFallback(_selMonth, reason).catch(function(e) {
                    console.warn('[refreshDashboardComputation] historical fetch failed:', e);
                });
            }
        }

        return summary;
    } catch (e) {
        console.warn('[refreshDashboardComputation] failed:', e);
        return null;
    }
}

// Expose immediately so renderInvalidation.js can call it on first paint
if (typeof window !== 'undefined') {
    window.refreshDashboardComputation = refreshDashboardComputation;
    window.requestListsComputation = requestListsComputation;
    window.requestListComputation = requestListComputation;
}

/**
 * Lấy computation domain cho list key.
 *
 * Debug helper — không dùng trong critical path.
 *
 * @param {string} key
 * @returns {string|null}
 */
export function getComputationDomainForList(key) {
    return LIST_TO_COMPUTATION_DOMAIN[key] || null;
}
