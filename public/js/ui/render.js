// H8R1 compatibility: studentsRenderer.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h
// V5U3 quit compatibility: studentsRenderer.js?v=profile-display-name-safe-edit-20260916-v5u6h8r1
/**
 * ui/render.js — Phase 3.5B (Render Invalidation & Lifecycle Stabilization)
 *
 * THAY ĐỔI SO VỚI PHASE 3.5A:
 *  [1] cacheDashboardData() — sau mỗi renderApp() cycle lưu dashboard data
 *      vào dashboardRenderer module-local cache để islands đọc từ đây.
 *  [2] Dashboard render guard — renderDashboardCharts(), renderBranchStats(),
 *      renderExamBranchFees(), updateSummaryNumbers() chỉ gọi trực tiếp nếu
 *      dashboard tab đang ACTIVE. Nếu hidden → mark dirty → flush khi activate.
 *  [3] _ISLAND_KEYS.dashboard cập nhật thêm 'dashboard.summary' và
 *      'dashboard.examBranchFees' (islands mới từ Phase 3.5B).
 *  [4] Lưu _bStats, _bExamStats, inc_exam vào window.__store cho island fallbacks.
 *
 * Phase 3.5A changes vẫn giữ nguyên:
 *  [5] 3 vòng lặp tính toán delegate sang isolated computation renderers.
 *  [6] tabHtmlCache vẫn được set (backward compat) nhưng đọc từ renderer caches.
 *
 * window.* CÒN GIỮ (có lý do, chưa xóa được):
 *   window.__store / window.allProfiles/etc  — bridge pattern (app.js sync)
 *   window._renderHomeBirthdayBanner         — cross-module (attendance.js)
 *   window.renderAttendanceList              — cross-module (attendance.js)
 *   window._liveInvMap = liveInvMap          — backward compat (app.js đọc)
 *   window._activePage / _debtPage / _quitPage — pagination (tabs.js set)
 *   window.__store.tabHtmlCache              — bridge sync (backward compat)
 *   window._moduleRenderApp                  — public API (main.js đọc)
 *   window.getBranchNameDisplay              — app.js owns (chưa extract)
 *   window.userRole                          — 1× trong _role() fallback
 */

import {
    renderDashboardCharts,
    renderBranchStats,
    renderExamBranchFees,
    updateSummaryNumbers,
    getDashboardCanonicalStatsSnapshot,
    getDashboardFinanceDisplay,
} from "../modules/dashboard.js?v=a9r18-r13a14r3-admission-history-completion-20261216";

import { store } from "../store.js?v=a9r18-r13a15-tuition-recorded-accounting-month-20261216";
import { escapeHtml } from '../utils/helpers.js';
import {
    formatDate,
    formatMonth,
    formatMonthCompact,
    normalizeYYYYMM,
    addMonthsToYYYYMM,
    getBeltBadge,
} from "../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h";

// Phase 3.4: Render island scheduler + registry
import { runRender } from './render/renderRegistry.js';

// Phase 3.5A: Isolated computation renderers
import {
    computeAndCacheFinance,
    getFinanceSummary,
    getFinanceCachedHtml,
} from "./render/computation/financeRenderer.js?v=a9r18-r13a15-tuition-recorded-accounting-month-20261216";
import {
    computeAndCacheStudents,
    getStudentsSummary,
    getStudentsCachedHtml,
} from "./render/computation/studentsRenderer.js?v=a9r18-r15-1-session-ready-20261207";
import {
    computeAndCacheInventory,
    getCachedLiveInvMap,
    getInventoryCachedHtml,
    getCachedUnpaidInvCount,
} from "./render/computation/inventoryRenderer.js?v=a9r18-r13a16-tuition-delete-stock-rules-20261216";

// Phase 3.5B: Dashboard computation cache
import { cacheDashboardData, composeDashboardBranchStats } from './render/computation/dashboardRenderer.js?v=a9r18-bstats-r1-1-20261031';

// ── Phase 3.4: Island key map ── maps tabId → island keys owned by that tab ──
// Phase 3.5B: dashboard islands mở rộng thêm summary + examBranchFees
const _ISLAND_KEYS = {
    tx:         ['tx.txList'],
    expense:    ['finance.expenseList'],
    exam:       ['finance.examExpenseList'],
    debt:       ['students.debtList'],
    active:     ['students.activeList'],
    quit:       ['students.quitList'],
    inventory:  ['inventory.inventoryList', 'inventory.uniformTxList'],
    dashboard:  [
        'dashboard.reportList',
        'dashboard.charts',
        'dashboard.branchStats',
        'dashboard.summary',        // Phase 3.5B
        'dashboard.examBranchFees', // Phase 3.5B
    ],
    attendance: ['attendance.list'],
};

/**
 * Request island renders for the currently active tab.
 * Islands read from their own module-local caches (Phase 3.5A)
 * and apply HTML via <template> + replaceChildren (one DOM mutation, no reflow loop).
 * Hidden-tab islands are automatically skipped by renderRegistry.
 * @param {string} tabId — the active tab id
 */
function _requestCurrentTabIslands(tabId) {
    (_ISLAND_KEYS[tabId] || []).forEach(key => runRender(key));
}

// Bridge helpers — đọc tại call-time từ window.__store hoặc fallback legacy
function _profiles()     { return (window.__store || {}).profiles     || window.allProfiles     || {}; }

// Phase 4K-6V4D1A: read-only canonical audit must not starve legacy UI sections.
// Some small global widgets (birthday banner / active skipped-month header / quit
// direct fallback) live outside the heavy list cache. They must be refreshed even
// when renderApp correctly skips heavy recomputation because dataVersion is unchanged.
function _profilesForSmallUi() {
    const merged = {};
    try {
        const compat = window.studentProfileStore && typeof window.studentProfileStore.getAllProfilesCompat === 'function'
            ? (window.studentProfileStore.getAllProfilesCompat() || {})
            : {};
        Object.assign(merged, compat);
    } catch (_) {}
    try { Object.assign(merged, window.allProfiles || {}); } catch (_) {}
    try { Object.assign(merged, (window.__store || {}).profiles || {}); } catch (_) {}
    return Object.keys(merged).length ? merged : _profiles();
}

function _refreshSmallStudentUi(tabId, reason) {
    try {
        if (typeof window._renderHomeBirthdayBanner === 'function') window._renderHomeBirthdayBanner();
    } catch (_) {}
    try {
        if (tabId === 'active') {
            const fmEl = document.getElementById('filterMonth');
            _renderSkippedMonthSection(_profilesForSmallUi(), fmEl ? fmEl.value : '');
        }
    } catch (_) {}
    try {
        if (tabId === 'quit' && typeof window.renderQuitList === 'function') {
            window.renderQuitList({ reason: reason || 'small-ui-refresh' });
        }
    } catch (_) {}
}
function _transactions() { return (window.__store || {}).transactions || window.allTransactions || []; }
function _inventory()    { return (window.__store || {}).inventory    || window.allInventory    || []; }
function _config()       { return (window.__store || {}).clubConfig   || window.clubConfig      || {}; }

// Role helper: store.userRole (Phase 3+) với fallback window.userRole (legacy)
function _role() { return store.userRole || window.userRole || 'viewer'; }

// Branch name: app.js chưa extract ra module nên vẫn gọi qua window
function _getBrN(br) {
    return (typeof window.getBranchNameDisplay === 'function')
        ? window.getBranchNameDisplay(br) : br;
}

// Inventory categories: đọc từ store thay vì gọi window.getInvCategories()
function _getInvCats() {
    const custom = store.invCustomCategories || [];
    return ['Võ phục', 'Áo thun', 'Bảo hộ', ...custom.map(c => c.name)];
}

/**
 * Check whether the dashboard tab is currently visible.
 * Dùng để guard direct dashboard calls — chỉ gọi nếu user đang nhìn vào dashboard.
 */
function _isDashboardActive() {
    const el = document.getElementById('tab_dashboard');
    return el ? el.classList.contains('active') : false;
}


// Phase 4K-6V4C2: Active-tab skipped-month section must use the same
// canonical month/status rules as Báo nợ. Raw checks like
// pr.status === 'active' and skippedMonths.includes(selMonth) hide legacy
// records such as status='trial' or skippedMonths=['Tháng Sáu 2026'].
function _normalizeSkippedMonthValue(value) {
    const fn = (typeof window !== 'undefined' && typeof window.normalizeTuitionMonth === 'function')
        ? window.normalizeTuitionMonth
        : ((typeof window !== 'undefined' && window._fmt && typeof window._fmt.normalizeYYYYMM === 'function')
            ? window._fmt.normalizeYYYYMM
            : normalizeYYYYMM);
    try { return fn(value) || ''; } catch (_) { return normalizeYYYYMM(value) || ''; }
}

function _isActiveProfileForSkippedSection(profile) {
    const p = profile || {};
    try {
        if (typeof window !== 'undefined' && typeof window.deriveProfileCanonicalState === 'function') {
            const canonical = window.deriveProfileCanonicalState(p) || {};
            if (canonical.statusCanonical) return canonical.statusCanonical === 'active';
        }
    } catch (_) {}
    try {
        const kind = (typeof window !== 'undefined' && typeof window.classifyProfileStatus === 'function')
            ? window.classifyProfileStatus(p)
            : String(p.status || 'active');
        return String(kind || '').toLowerCase() !== 'quit';
    } catch (_) {
        return String(p.status || 'active').toLowerCase() !== 'quit';
    }
}

function _hasSkippedMonthForSelectedMonth(profile, selectedMonth) {
    const target = _normalizeSkippedMonthValue(selectedMonth);
    if (!target) return false;
    const arr = Array.isArray(profile && profile.skippedMonths) ? profile.skippedMonths : [];
    return arr.some(m => _normalizeSkippedMonthValue(m) === target);
}

function _getSkippedMonthNames(allProfiles, selectedMonth) {
    return Object.keys(allProfiles || {}).filter(name => {
        const profile = allProfiles[name] || {};
        return _isActiveProfileForSkippedSection(profile) && _hasSkippedMonthForSelectedMonth(profile, selectedMonth);
    });
}

function _renderSkippedMonthSection(allProfiles, selectedMonth) {
    const skippedSection = document.getElementById('skippedSection');
    if (!skippedSection) return { ok: false, reason: 'missing-skipped-section' };
    const selMonth = _normalizeSkippedMonthValue(selectedMonth) || normalizeYYYYMM(selectedMonth || '');
    const skippedNames = _getSkippedMonthNames(allProfiles || {}, selMonth);
    if (skippedNames.length > 0) {
        skippedSection.classList.remove('hidden');
        const titleEl = document.getElementById('skippedSectionTitle');
        if (titleEl) titleEl.innerText = `⏸ Báo nghỉ tháng ${formatMonth(selMonth)} — ${skippedNames.length} võ sinh miễn học phí`;
        const listEl = document.getElementById('skippedThisMonthList');
        if (listEl) {
            listEl.innerHTML = skippedNames.sort().map(n => {
                const token = encodeURIComponent(String(n)).replace(/'/g, '%27');
                const safeText = String(n).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
                return `<span class="badge bg-amber-200 text-amber-900 border border-amber-400 shadow-sm cursor-pointer hover:bg-amber-300" onclick="openProfile(decodeURIComponent('${token}'))" title="Bấm để xem hồ sơ">${safeText}</span>`;
            }).join('');
        }
    } else {
        skippedSection.classList.add('hidden');
        const listEl = document.getElementById('skippedThisMonthList');
        if (listEl) listEl.innerHTML = '';
    }
    return { ok: true, month: selMonth, count: skippedNames.length, names: skippedNames };
}

// Module-level state
let _liveInvMap         = {};
let _lastSizeSelectHtml = '';
let _lastRendered       = -1;

// ════════════════════════════════════════════════════════════════
// renderApp — Phase 3.5B: orchestrator + dashboard lifecycle guard
// ════════════════════════════════════════════════════════════════
function renderApp() {
    if (_role() === 'super_admin') return;

    const _dv = (window.__store || {})._dataVersion || 0;
    if (_dv !== 0 && _dv === _lastRendered) {
        // Phase 4K-6V4D1A: tab/month-only render calls may happen without a data
        // version change. Keep small global UI regions in sync even when the heavy
        // list computation is correctly skipped.
        const earlyTabEl = document.querySelector('.tab-content.active');
        const earlyTabId = earlyTabEl ? earlyTabEl.id.replace('tab_', '') : '';
        _refreshSmallStudentUi(earlyTabId, 'renderApp-dataVersion-unchanged');
        return;
    }
    _lastRendered = _dv;

    if (typeof window._renderHomeBirthdayBanner === 'function') window._renderHomeBirthdayBanner();

    const _curTabEl = document.querySelector('.tab-content.active');
    const _curTabId = _curTabEl ? _curTabEl.id.replace('tab_', '') : 'tx';

    if (_curTabId === 'attendance') {
        if (typeof window.AttendanceModule?.renderDailyFromRam === 'function') {
            window.AttendanceModule.renderDailyFromRam('module-renderApp-profile-presentation');
        } else if (typeof window.renderAttendanceList === 'function') {
            window.renderAttendanceList('module-renderApp-profile-presentation', { presentationOnly: true, allowInitialLoad: true });
        }
    }

    const fmEl      = document.getElementById('filterMonth');
    const fbEl      = document.getElementById('filterBranch');
    const srEl      = document.getElementById('searchInput');
    const selMonth  = fmEl ? fmEl.value : '';
    const selBranch = fbEl ? fbEl.value : 'all';
    const search    = srEl ? srEl.value.toLowerCase().trim() : '';

    const allProfiles     = _profiles();
    const allTransactions = _transactions();
    const allInventory    = _inventory();
    const clubConfig      = _config();
    const bCount          = clubConfig.branchCount || 1;
    const isSingleBranch  = bCount === 1;
    const _isAdmin        = _role() === 'admin'; // cache once per render

    const invCats  = _getInvCats();
    const catOrder = { 'Võ phục': 0, 'Áo thun': 1, 'Bảo hộ': 2 };
    invCats.slice(3).forEach((name, i) => { catOrder[name] = 3 + i; });

    // ── Phase 3.5A: Inventory computation (isolated renderer) ───────────────
    computeAndCacheInventory(allInventory, allTransactions, {
        curTabId: _curTabId, search, isAdmin: _isAdmin, invCats, catOrder,
    });
    _liveInvMap = getCachedLiveInvMap() || {};
    window._liveInvMap = _liveInvMap; // backward compat: app.js (openProfile) reads this

    // Size select for uniform order form — small DOM update, kept inline (not list HTML)
    const vpSizes = ['Size 1m','Size 1m1','Size 1m2','Size 1m3','Size 1m4','Size 1m5','Size 1m6','Size 1m7','Size 1m8'];
    let sizeSelectHtml = '<option value="">-- Không mua / Trống --</option>';
    const _admissionStockRows = window.MultiItemInventorySafety?.buildInventoryCategorySizeOptions?.('Võ phục', {
        stockMap: _liveInvMap,
        defaultSizes: vpSizes,
        configuredSizes: []
    }) || vpSizes.map(size => {
        const entry = _liveInvMap['Võ phục|||' + size] || { in: 0, out: 0 };
        return { size, balance: (Number(entry.in) || 0) - (Number(entry.out) || 0) };
    });
    _admissionStockRows.forEach(row => {
        const size = row.size || row.value;
        const bal = Number(row.balance) || 0;
        const safeSize = escapeHtml(String(size || ''));
        sizeSelectHtml += bal > 0
            ? `<option value="${safeSize}">${safeSize} (Còn: ${bal} bộ)</option>`
            : `<option value="${safeSize}" disabled>${safeSize} (Hết hàng)</option>`;
    });
    const addSizeSelect = document.getElementById('add_uniform_size');
    if (addSizeSelect && sizeSelectHtml !== _lastSizeSelectHtml) {
        _lastSizeSelectHtml = sizeSelectHtml;
        addSizeSelect.innerHTML = sizeSelectHtml;
    }

    // ── Phase 3.5A: Finance computation (isolated renderer) ─────────────────
    // Single-pass over allTransactions: computes stats + builds tab-specific HTML.
    // bStats and bExamStats are created fresh inside financeRenderer.
    computeAndCacheFinance(allTransactions, {
        curTabId: _curTabId, selBranch, search, isSingleBranch,
        isAdmin: ['admin','owner'].includes(String(window.userRole || '').toLowerCase()), invCats, bCount,
    }, { displayTransactions: window.__store?.transactionDisplayRows || allTransactions });
    const _finSummary    = getFinanceSummary() || {};
    const txCoverage = window.__store?.transactionCoverage;
    const financeNeedsReview = _finSummary.financialIntegrityComplete === false
        || (txCoverage?.month === selMonth && txCoverage.reason === 'financial-integrity-review');
    const inc_tuition    = _finSummary.incTuition    || 0;
    const inc_exam       = _finSummary.incExam       || 0;
    const inc_other      = _finSummary.incOther      || 0;
    const inc_uniform    = _finSummary.incUniform    || 0;
    const exp            = _finSummary.exp           || 0;
    const exp_exam_total = _finSummary.expExamTotal  || 0;
    const exp_uniform    = _finSummary.expUniform    || 0;
    const txCountRender  = _finSummary.txCount       || 0;
    const _financeBStats = _finSummary.bStats        || {};
    const _bExamStats    = _finSummary.bExamStats    || {};

    // ── Phase 3.5A: Students computation (isolated renderer) ────────────────
    // Students owns member-derived branch counts; Finance cache is not passed/mutated.
    const _pgStudents = (window.__store && window.__store.pagination && window.__store.pagination.students) || null;
    const _pgStudentsActive = _pgStudents && _pgStudents.enabled &&
        Array.isArray(_pgStudents.currentItems) && _pgStudents.currentItems.length > 0;

    computeAndCacheStudents(allProfiles, {
        curTabId: _curTabId, selMonth, selBranch, search, isSingleBranch,
        isAdmin: _isAdmin,
        pgStudents: _pgStudents, pgStudentsActive: _pgStudentsActive,
        activePage: window._activePage || 1,
        debtPage:   window._debtPage   || 1,
        quitPage:   window._quitPage   || 1,
    });
    const _stdSummary     = getStudentsSummary() || {};
    const _bStats         = composeDashboardBranchStats(_financeBStats, _stdSummary);
    const activeCount     = _stdSummary.activeCount   || 0;
    const debtSummaryPending = _stdSummary.debtSummaryPending !== false;
    const debtCountRender = debtSummaryPending ? null : (_stdSummary.debtCount || 0);
    const totalDebtEst    = debtSummaryPending ? null : (_stdSummary.totalDebtEst || 0);
    const m_active_theo   = _stdSummary.m_active_theo || 0;
    const m_new           = _stdSummary.m_new         || 0;
    const m_quit          = _stdSummary.m_quit        || 0;
    const m_skipped       = _stdSummary.m_skipped     || 0;
    const unpaidInvCount  = getCachedUnpaidInvCount();

    // ── Report row ───────────────────────────────────────────────────────────
    const m_actual = m_active_theo - m_skipped;
    const verifiedMonth = getDashboardFinanceDisplay(selMonth);
    const tInc = verifiedMonth?.income ?? null;
    const tExp = verifiedMonth?.expense ?? null;
    const financialCells = verifiedMonth
        ? `<td class="text-emerald-600 font-bold">${tInc.toLocaleString()} ₫</td><td class="text-rose-600 font-bold">${tExp.toLocaleString()} ₫</td><td class="font-black text-base bg-slate-50">${(tInc-tExp).toLocaleString()} ₫</td>`
        : '<td colspan="3">Chưa xác minh đủ dữ liệu tài chính.</td>';
    const reportHtml = financeNeedsReview
        ? `<tr><td class="font-black text-primary">${formatMonth(selMonth)}</td><td colspan="6">Phiếu tài chính cần đối soát</td></tr>`
        : `<tr><td class="font-black text-primary">${formatMonth(selMonth)}</td><td class="text-slate-800 font-bold text-base">${m_actual}</td><td class="text-emerald-600 font-medium">+${m_new}</td><td class="text-rose-600 font-medium">-${m_quit}</td>${financialCells}</tr>`;

    // ── Chart data — 6 tháng gần nhất ───────────────────────────────────────
    // Phase 4K-6V5U6C: render.js is RAM-only. It may consume the accepted
    // canonical Dashboard snapshot, but it never starts a Firestore stats read.
    const _canonicalDashboard = selMonth
        ? getDashboardCanonicalStatsSnapshot(selMonth)
        : { ready: false, chartData: null, reportHtml: '' };

    const chartLabels = [], chartIncome = [], chartExpense = [], chartActive = [];
    const hasDashboardHistory = (_canonicalDashboard.ready || _canonicalDashboard.partial) && _canonicalDashboard.chartData;
    if (hasDashboardHistory) {
        const cd = _canonicalDashboard.chartData;
        chartLabels.push(...(Array.isArray(cd.labels) ? cd.labels : []));
        chartIncome.push(...(Array.isArray(cd.income) ? cd.income : []));
        chartExpense.push(...(Array.isArray(cd.expense) ? cd.expense : []));
        chartActive.push(...(Array.isArray(cd.active) ? cd.active : []));
        // A dirty month can render a current proof or a remembered verified value from its own scope.
        if (_canonicalDashboard.freshness && _canonicalDashboard.freshness.selectedMonthDirty
            && _canonicalDashboard.monthStats?.[selMonth]?.coverage?.income !== false) {
            const currentIdx = Array.isArray(_canonicalDashboard.months)
                ? _canonicalDashboard.months.indexOf(selMonth) : -1;
            if (currentIdx >= 0) {
                chartIncome[currentIdx] = tInc;
                chartExpense[currentIdx] = tExp;
                chartActive[currentIdx] = m_actual;
            }
        }
    } else if (selMonth) {
        const [sy, sm] = selMonth.split('-').map(Number);
        const months = [];
        for (let i = 0; i < 6; i++) {
            let m = sm - i, y = sy;
            if (m <= 0) { m += 12; y -= 1; }
            months.push(`${y}-${String(m).padStart(2, '0')}`);
        }
        months.reverse().forEach((m, idx) => {
            chartLabels[idx]  = formatMonth(m);
            chartIncome[idx]  = m === selMonth ? tInc : 0;
            chartExpense[idx] = m === selMonth ? tExp : 0;
            chartActive[idx]  = m === selMonth ? m_actual : 0;
        });
    }

    let _dashboardReportHtml = (
        hasDashboardHistory &&
        typeof _canonicalDashboard.reportHtml === 'string' &&
        _canonicalDashboard.reportHtml
    ) ? _canonicalDashboard.reportHtml : reportHtml;
    if (_canonicalDashboard.ready && (_canonicalDashboard.freshness?.selectedMonthDirty || financeNeedsReview)) {
        // Keep historical rows, replace only the selected row with fresh RAM finance/active
        // while preserving the canonical member-history semantics for new/quit counts.
        const historyStat = _canonicalDashboard.monthStats?.[selMonth] || null;
        const histNewCovered = historyStat?.coverage?.newMembers === true;
        const histQuitCovered = historyStat?.coverage?.quitMembers === true;
        const memberNewCell = histNewCovered
            ? `<td class="text-emerald-600 font-medium">+${Number(historyStat.newMembers || 0)}</td>`
            : '<td class="text-emerald-600 font-medium">—</td>';
        const memberQuitCell = histQuitCovered
            ? `<td class="text-rose-600 font-medium">-${Number(historyStat.quitMembers || 0)}</td>`
            : '<td class="text-rose-600 font-medium">—</td>';
        const historyAwareCurrentRow = financeNeedsReview
            ? `<tr><td class="font-black text-primary">${formatMonth(selMonth)}</td><td colspan="6">Phiếu tài chính cần đối soát</td></tr>`
            : `<tr><td class="font-black text-primary">${formatMonth(selMonth)}</td><td class="text-slate-800 font-bold text-base">${m_actual}</td>${memberNewCell}${memberQuitCell}${financialCells}</tr>`;
        const selectedRowPattern = /<tr><td class="font-black text-primary">[\s\S]*?<\/tr>/;
        _dashboardReportHtml = selectedRowPattern.test(_dashboardReportHtml)
            ? _dashboardReportHtml.replace(selectedRowPattern, historyAwareCurrentRow)
            : historyAwareCurrentRow;
    }

    if (financeNeedsReview && chartIncome.length) {
        chartIncome[chartIncome.length - 1] = null;
        chartExpense[chartExpense.length - 1] = null;
    }

    // ── Summary numbers object (Phase 3.5B: dùng cho dashboard island) ──────
    const _summaryNumbers = {
        incTuition: inc_tuition, incExam: inc_exam,
        incOther: inc_other,     incUniform: inc_uniform,
        expTotal: exp,           expExamTotal: exp_exam_total,
        expUniform: exp_uniform, activeCount,
        debtCount: debtCountRender,
        totalDebtEst, debtSummaryPending, financeNeedsReview, txCount: txCountRender,
        selMonth, unpaidInvCount,
    };

    // ── Chart data object ────────────────────────────────────────────────────
    const _chartData = {
        labels:  chartLabels,
        income:  chartIncome,
        expense: chartExpense,
        active:  chartActive,
    };

    // ── Tab HTML cache ───────────────────────────────────────────────────────
    // Phase 3.5A: list HTML sourced from isolated renderer caches.
    // Still mirrored to window.__store.tabHtmlCache for backward compat
    // (any legacy reader that hasn't been updated yet will still find it here).
    const tabHtmlCache = {
        txList:          getFinanceCachedHtml('txRows'),
        uniformTxList:   getInventoryCachedHtml('uniformTxRows'),
        expenseList:     getFinanceCachedHtml('expenseRows'),
        examExpenseList: getFinanceCachedHtml('examExpRows'),
        debtList:        getStudentsCachedHtml('debtRows'),
        activeList:      getStudentsCachedHtml('activeRows'),
        quitList:        getStudentsCachedHtml('quitRows'),
        inventoryList:   getInventoryCachedHtml('invListRows'),
        reportList:      _dashboardReportHtml,
        _chartData,
    };
    if (window.__store) window.__store.tabHtmlCache = tabHtmlCache;

    // Phase 3.5B: lưu dashboard data vào dashboardRenderer module-local cache
    // Islands (renderDashboard.js) đọc từ đây thay vì tabHtmlCache trực tiếp
    cacheDashboardData({
        reportHtml:     _dashboardReportHtml,
        chartData:      _chartData,
        bStats:         _bStats,
        bExamStats:     _bExamStats,
        summaryNumbers: _summaryNumbers,
    });

    // Phase 3.5B: Lưu thêm vào __store cho island fallbacks (backward compat)
    if (window.__store) {
        window.__store._lastBStats        = _bStats;
        window.__store._lastBExamStats    = _bExamStats;
        window.__store._lastIncExam       = inc_exam;
        window.__store._lastSummaryNumbers = _summaryNumbers;
    }

    // ── Phase 4K-GITHUB-SUMMARY-BADGE-FIX ──────────────────────────────────
    // Các số liệu như HỌC PHÍ (badge), BÁO NỢ, ĐANG TẬP và mobile header
    // nằm ngoài tab dashboard, nên phải cập nhật ở MỌI render cycle.
    // Trước đây updateSummaryNumbers() bị đặt sau dashboard guard → khi dashboard
    // đang hidden, badge vẫn giữ 0 dù computation cache đã có dữ liệu.
    try {
        updateSummaryNumbers(_summaryNumbers);
    } catch (e) {
        console.warn('[render.js] updateSummaryNumbers(global badges) failed:', e);
    }

    // Phase 3.4: delegate list DOM updates to render islands via RAF scheduler.
    // Islands read from their own module-local caches (Phase 3.5A) and apply
    // via replaceChildren() — one atomic DOM mutation, no innerHTML reflow loop.
    // Hidden-tab islands are automatically marked dirty and rendered on tab activate.
    _requestCurrentTabIslands(_curTabId);

    // ── Skipped section ──────────────────────────────────────────────────────
    _renderSkippedMonthSection(allProfiles, selMonth);

    // ── Phase 3.5B: Dashboard render guard ──────────────────────────────────
    //
    // Trước Phase 3.5B:
    //   renderDashboardCharts(), renderBranchStats(), renderExamBranchFees(),
    //   updateSummaryNumbers() luôn được gọi mỗi renderApp() cycle, kể cả khi
    //   user đang ở tab khác — gây unnecessary DOM work cho tab bị ẩn.
    //
    // Phase 3.5B FIX:
    //   Chỉ gọi trực tiếp nếu dashboard tab đang ACTIVE.
    //   Nếu hidden: data đã được cache vào dashboardRenderer, các islands đã
    //   được mark dirty bởi _requestCurrentTabIslands(). Khi user chuyển sang
    //   tab dashboard → flushDirtyRenders('dashboard') → islands tự render.
    //
    // Backward compat: nếu dashboard ĐANG active, hành vi y hệt Phase 3.5A.
    //
    if (_isDashboardActive()) {
        renderDashboardCharts(_chartData);
        renderBranchStats(_bStats);
        renderExamBranchFees(_bExamStats, inc_exam);
        updateSummaryNumbers(_summaryNumbers);
    } else if (_curTabId === 'dashboard') {
        // Trường hợp hiếm: _curTabId là dashboard nhưng DOM class chưa sync.
        // V5U6C vẫn chỉ render RAM/canonical snapshot, không tạo Firestore read.
        renderDashboardCharts(_chartData);
        renderBranchStats(_bStats);
        renderExamBranchFees(_bExamStats, inc_exam);
        updateSummaryNumbers(_summaryNumbers);
    }
    // Nếu dashboard không active: data đã cache, islands đã mark dirty → skip DOM work
}

export function initRender() {
    window._moduleRenderApp = renderApp;
    window.updateSkippedMonthSection = function(profiles, month) {
        const srcProfiles = profiles || _profiles();
        const sel = month || (document.getElementById('filterMonth') && document.getElementById('filterMonth').value) || '';
        return _renderSkippedMonthSection(srcProfiles, sel);
    };
    // Phase 3.5B: expose scheduleRender sơ bộ để các module gọi được trước khi
    // registerInvalidationLegacyGlobals() override với full invalidation layer
    if (!window.scheduleRender) {
        window.scheduleRender = renderApp;
    }
    console.info('[render.js] ✅ Phase 3.5B — Dashboard render guard active; computation isolation: finance/students/inventory + dashboard renderers');
}
