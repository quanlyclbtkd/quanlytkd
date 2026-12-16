/**
 * computation/financeRenderer.js — Phase 3.5A Render Computation Isolation
 *
 * Isolated finance render computation.
 * Extracted from renderApp() in render.js.
 *
 * Owns:
 *   - Transaction HTML generation (txRows, expenseRows, examExpRows)
 *   - Finance summary statistics (incTuition, incExam, bStats …)
 *   - Module-local render cache (NOT window.__store.tabHtmlCache)
 *   - Explicit cache invalidation API
 *   - Lightweight render metrics
 *
 * KHÔNG:
 *   - Mutate DOM trực tiếp
 *   - Query Firestore
 *   - Gọi renderApp()
 *   - Implement virtualization
 *
 * Legacy bridge:
 *   render.js reads getFinanceSummary() / getFinanceCachedHtml() and still
 *   mirrors the results into window.__store.tabHtmlCache for backward compat.
 *
 * Row identity:
 *   Every <tr> carries a stable data-*-id attribute so future virtualization
 *   can key on it without re-scanning table structure.
 */

import { formatDate, formatMonth } from "../../../utils/format.js?v=production-security-trust-boundary-release-assurance-20260816-v5u6h";
import { rankStudentNameSearchResults } from '../../../core/studentSearchIndex.js?v=profile-display-name-safe-edit-20260916-v5u6h8r1';
import { accountingComponents, getFinancialComponentAmountForMonth, getFinancialBookingMonth } from "../../../core/examFinancialDocument.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";
import { hasExamPayment } from "../../../core/examQuarterLedger.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";

// ── Phase 4K-4D: Fallback classify (nếu window.classifyInventoryFinanceTx chưa load) ──
function _fallbackClassifyInvTx(tx, invCats) {
    const type   = String(tx && tx.type || '').trim();
    const amount = Number(tx && tx.amount || 0);
    const cats   = Array.isArray(invCats) ? invCats : ['Võ phục', 'Áo thun', 'Bảo hộ'];
    for (const cat of cats) {
        if (type === 'Thu ' + cat)   return { isInventory: true, direction: 'income',  category: cat, amount };
        if (type === 'Chi ' + cat)   return { isInventory: true, direction: 'expense', category: cat, amount };
        if (type === 'Tặng ' + cat)  return { isInventory: true, direction: 'gift',    category: cat, amount: 0 };
    }
    if (type === 'Võ phục')          return { isInventory: true, direction: 'income',  category: 'Võ phục', amount };
    const hasRelated = !!(tx && tx.relatedInvId);
    if (hasRelated) {
        if (type.startsWith('Thu '))  return { isInventory: true, direction: 'income',  category: '', amount };
        if (type.startsWith('Chi '))  return { isInventory: true, direction: 'expense', category: '', amount };
        if (type.startsWith('Tặng ')) return { isInventory: true, direction: 'gift',    category: '', amount: 0 };
    }
    return { isInventory: false, direction: '', category: '', amount: 0 };
}


// ── Phase 4K-3: Local escape helpers (no external dep) ──────────────────────
function _escAttr(v) {
    return String(v ?? '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function _escHtml(v) {
    return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function _actionToken(v) {
    return _escAttr(encodeURIComponent(String(v ?? '')).replace(/'/g, '%27'));
}

// ── Phase 4K-2B: Fallback tx blob builder (used when getTransactionSearchBlob unavailable) ──
function _fallbackTxBlob(t, cleanName) {
    const _nvFn = window.normalizeVNForSearch || (v => String(v || '').toLowerCase().trim());
    return [
        cleanName || (t && t.description) || '',
        t && t.examTitle   || '',
        t && t.studentName || '',
        t && t.note        || '',
        t && t.description || '',
        t && t.type        || '',
    ].map(v => _nvFn(String(v))).join(' ');
}

// ── Module-local branch-name helper (mirrors render.js _getBrN) ──────────────
const _getBrN = (br) =>
    (window.getBranchNameDisplay && window.getBranchNameDisplay(br))
        ? window.getBranchNameDisplay(br)
        : br;

// ── Module-local render cache ─────────────────────────────────────────────────
// Owned exclusively by this module. NOT shared via window.__store.tabHtmlCache.
const _cache = {
    txRows:       null,   // <tr data-tx-id>… string | null
    expenseRows:  null,   // <tr data-expense-id>… string | null
    examExpRows:  null,   // <tr data-exam-exp-id>… string | null
    /** @type {{ incTuition:number, incExam:number, incOther:number,
     *           incUniform:number, exp:number, expExamTotal:number,
     *           expUniform:number, txCount:number,
     *           bStats:Object, bExamStats:Object } | null} */
    summary:      null,
    paramsKey:    null,   // serialised presentation context
    sourceKey:    null,   // R2R5 semantic source vector (not global _dataVersion)
    dataVersion:  -1,     // diagnostic-only legacy snapshot; NOT freshness authority
    _version:     0,      // increments on every invalidate()
};

// ── Metrics ───────────────────────────────────────────────────────────────────
const _metrics = {
    computations:        0,
    cacheHits:           0,
    duplicatePrevented:  0,
    skippedHiddenTab:    0,
    lastComputeMs:       0,
};

// ── Explicit invalidation ─────────────────────────────────────────────────────

/**
 * Invalidate a section of the finance render cache.
 * Call when underlying data changes (Firestore listener fire).
 *
 * @param {'txTable'|'expenseTable'|'examExpTable'|'summary'|'all'} section
 */
export function invalidateFinanceRender(section) {
    if (section === 'txTable'      || section === 'all') _cache.txRows      = null;
    if (section === 'expenseTable' || section === 'all') _cache.expenseRows = null;
    if (section === 'examExpTable' || section === 'all') _cache.examExpRows = null;
    if (section === 'summary'      || section === 'all') _cache.summary     = null;
    if (section === 'all') {
        _cache.paramsKey   = null;
        _cache.sourceKey   = null;
        _cache.dataVersion = -1;
    }
    _cache._version++;
}

// ── Row renderers — stable data-*-id, reusable DOM boundary ──────────────────

/**
 * Render a single income/tuition transaction row.
 * Stable identity: data-tx-id="${tx.id}"
 *
 * @param {Object} tx       — transaction document from Firestore
 * @param {Object} opts
 * @param {boolean} opts.isSingleBranch
 * @param {boolean} opts.isAdmin
 * @param {string}  opts.branchTdHTML   — pre-built branch <td> or ''
 * @param {string}  opts.btnDel         — pre-built delete button or ''
 * @returns {string}
 */
function _examPeriodFromTransaction(tx) {
    const explicit = String(tx?.examPeriod || '').trim();
    if (/^\d{4}-Q[1-4]$/.test(explicit)) return explicit;
    const month = String(tx?.txMonth || tx?.paymentMonth || (Array.isArray(tx?.accountingMonths) ? tx.accountingMonths[0] : '')
        || (Array.isArray(tx?.packageMonths) ? tx.packageMonths[0] : '') || String(tx?.date || '').slice(0, 7)).trim();
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
    if (!match) return '';
    return `${match[1]}-Q${Math.floor((Number(match[2]) - 1) / 3) + 1}`;
}

function _examProfileIdFromTransaction(tx) {
    const profiles = window.__store?.profiles || {};
    const names = [tx?.studentName, tx?.profileName, tx?.description].filter(Boolean).map(v => String(v).trim());
    for (const name of names) if (name && Object.hasOwn(profiles, name)) return name;
    const ids = [tx?.profileId, tx?.studentId, tx?.memberId, tx?.memberID].filter(Boolean).map(v => String(v).trim());
    for (const id of ids) {
        if (!id) continue;
        if (Object.hasOwn(profiles, id)) return id;
        const canonical = window.ProfileCanonicalStore?.findById?.(id) || window.ProfileCanonicalStore?.findByName?.(id);
        if (canonical?.rawId) return String(canonical.rawId).trim();
    }
    for (const name of names) {
        const canonical = window.ProfileCanonicalStore?.findByName?.(name);
        if (canonical?.rawId) return String(canonical.rawId).trim();
    }
    return String(names[0] || ids[0] || '').trim();
}

function _transactionMutationAction(tx, canMutate, fallbackButton) {
    if (!hasExamPayment(tx)) return fallbackButton;
    if (tx?.examPaidCancelled === true || tx?.examCancellationR15) return '';
    if (!canMutate) return '';
    const receiptId = String(tx?.id || tx?.txId || '').trim();
    const profileId = _examProfileIdFromTransaction(tx);
    const period = _examPeriodFromTransaction(tx);
    const revision = String(tx?.examWriteRevision || tx?.paymentRevision || '').trim();
    const examAmount = Number(tx?.examAmount || (tx?.type === 'Lệ phí thi' ? tx?.amount : 0) || 0);
    if (!receiptId || !profileId || !period) {
        return '<button type="button" class="btn-sm bg-rose-50 text-rose-400 ml-1" disabled title="Phiếu Thi đai chưa đủ định danh để Hủy">🗑 Hủy</button>';
    }
    return `<button type="button" class="btn-sm bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white ml-1" onclick="cancelExamReceiptFromFinance(decodeURIComponent('${_actionToken(receiptId)}'), decodeURIComponent('${_actionToken(profileId)}'), decodeURIComponent('${_actionToken(period)}'), this, decodeURIComponent('${_actionToken(revision)}'), ${Number.isSafeInteger(examAmount) ? examAmount : 0})">🗑 Hủy</button>`;
}

export function renderTxRow(tx, opts = {}) {
    const { isSingleBranch = true, isAdmin = false, branchTdHTML = '', btnDel = '' } = opts;
    const action = _transactionMutationAction(tx, isAdmin, btnDel);
    const recordedDate = String(tx?.recordedDate || tx?.date || '');
    const recordedMonth = String(tx?.recordedMonth || '').trim();
    const accountingMonths = Array.isArray(tx?.accountingMonths) && tx.accountingMonths.length
        ? tx.accountingMonths : (Array.isArray(tx?.packageMonths) && tx.packageMonths.length
            ? tx.packageMonths : [tx?.txMonth || tx?.paymentMonth || String(tx?.date || '').slice(0, 7)].filter(Boolean));
    const primaryAccountingMonth = String(tx?.primaryAccountingMonth || accountingMonths[0] || '').trim();
    const backdatedBadge = recordedMonth && primaryAccountingMonth && recordedMonth !== primaryAccountingMonth
        ? `<div class="text-[0.65rem] text-amber-700 font-bold whitespace-nowrap" title="Giao dịch được ghi nhận ${_escAttr(recordedMonth)} nhưng hạch toán ${_escAttr(primaryAccountingMonth)}">Thu bù kỳ ${_escHtml(formatMonth(primaryAccountingMonth))}</div>` : '';

    // Phase 4K-5F: Bundle transactions — 1 hàng, không lặp tên võ sinh
    const isBundle = tx.paymentKind === 'bundle' || (Array.isArray(tx.components) && tx.components.length > 1);
    if (isBundle) {
        const _cleanName = tx.description ? tx.description.trim() : (tx.studentName || '');
        const _amount    = Number(tx.amount || 0);
        const _txId      = tx.id || tx.txId || '';
        const _monthBadge = tx.txMonth
            ? `<span class="badge bg-violet-50 text-violet-700 border border-violet-200">${_escHtml(formatMonth(tx.txMonth))}</span>${backdatedBadge}`
            : `<span class="badge bg-slate-100 text-slate-400">-</span>`;

        // Detail line — dùng getBundleDetailSummary (không có tên võ sinh)
        const _bundleDetail = typeof window.getBundleDetailSummary === 'function'
            ? window.getBundleDetailSummary(tx)
            : (tx.bundleDetailSummary || tx.componentSummary || tx.bundleSummaryLine || tx.type || '');

        // Full line cho tooltip/print
        const _bundleFullLine = typeof window.getBundleSummaryLine === 'function'
            ? window.getBundleSummaryLine(tx)
            : ((_cleanName ? _cleanName + ' — ' : '') + _bundleDetail);

        const _bundleType = typeof window.getFinanceTransactionDisplayType === 'function'
            ? window.getFinanceTransactionDisplayType(tx)
            : (typeof window.getBundleTypeLabel === 'function'
                ? window.getBundleTypeLabel(tx)
                : (tx.bundleTypeLabel || tx.type || 'Khoản thu'));

        const _typeBadge = `<span class="badge bg-violet-50 text-violet-700 border border-violet-200" title="${_escAttr(_bundleFullLine)}">${_escHtml(_bundleType)}</span>`;
        const _amtCell   = `<td class="tx-amount-cell text-emerald-600 font-bold">+${_amount.toLocaleString()} ₫</td>`;
        const _txMonthsStr = tx.packageMonths ? tx.packageMonths.join(',') : (tx.txMonth || '');
        const _printBtn  = `<button type="button" class="btn-sm bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white js-print-tuition-receipt" data-action="print-tuition-receipt" data-tx-id="${_escAttr(_txId)}" data-student-name="${_escAttr(_cleanName)}" data-tx-months="${_escAttr(_txMonthsStr)}" data-tx-type="${_escAttr(tx.type || '')}" data-tx-date="${_escAttr(recordedDate)}" data-tx-branch="${_escAttr(tx.branch || 'CS1')}" data-tx-amount="${_amount}" data-exam-title="${_escAttr(tx.examTitle || '')}">🧾 In</button>`;

        // Phase 4K-5F: Tên võ sinh + dòng phụ DETAIL (không phải full summary) → không lặp tên
        const _nameTdBundle = `<td class="tx-name-cell name-link text-[0.95rem]">
          <button type="button" class="link-like js-open-student-profile tx-student-name" data-action="open-student-profile" data-student-name="${_escAttr(_cleanName)}" title="${_escAttr(_cleanName)}">${_escHtml(_cleanName)}</button>
          <div class="tx-bundle-detail text-[0.7rem] text-slate-400" title="${_escAttr(_bundleFullLine)}">${_escHtml(_bundleDetail)}</div>
        </td>`;

        function _formatDateCompactB(date) {
            return formatDate(date);
        }

        return `<tr data-tx-id="${_escAttr(_txId)}">`
            + `<td class="tx-date-cell text-slate-500 text-[0.8rem]" title="${_escAttr(formatDate(recordedDate))}">${_escHtml(_formatDateCompactB(recordedDate))}</td>`
            + branchTdHTML.replace('class="', 'class="tx-branch-cell ')
            + `<td class="tx-month-cell">${_monthBadge}</td>`
            + _nameTdBundle
            + `<td class="tx-type-cell">${_typeBadge}</td>`
            + _amtCell
            + `<td class="tx-actions-cell action-btns">${_printBtn}${action}</td>`
            + `</tr>`;
    }

    const normalizedTxType = typeof window.normalizeFinanceTransactionType === 'function'
        ? window.normalizeFinanceTransactionType(tx)
        : (tx.type || '');
    const displayTxType = typeof window.getFinanceTransactionDisplayType === 'function'
        ? window.getFinanceTransactionDisplayType(tx)
        : normalizedTxType;
    const isTuition  = normalizedTxType === 'Học phí' || normalizedTxType === 'Học phí + Lệ phí thi';
    const isExamType = normalizedTxType === 'Lệ phí thi';

    // ── Phase 4K-3: Student name (safe for attributes and HTML) ──
    const cleanName  = tx.description ? tx.description.trim() : '';

    // ── Phase 4K-3: Month badge (mirrors app.js displayTxMonth logic) ──
    // Phase 4K-4F: show package date range for multi-month packages
    const displayTxMonth = tx.packageMonths && tx.packageMonths.length > 1
        ? `${tx.packageMonths.length} Tháng`
        : (tx.txMonth ? formatMonth(tx.txMonth) : '-');
    let _packageRangeLabel = '';
    if (tx.packageMonths && tx.packageMonths.length > 1) {
        const _first = tx.packageMonths[0] || '';
        const _last  = tx.packageMonths[tx.packageMonths.length - 1] || '';
        if (_first && _last) {
            // Format: "06/2026 - 08/2026"
            const _fmt = m => {
                const p = String(m).split('-');
                return p.length >= 2 ? p[1] + '/' + p[0] : m;
            };
            _packageRangeLabel = _fmt(_first) + ' – ' + _fmt(_last);
        }
    }
    const monthBadgeTd = tx.packageMonths && tx.packageMonths.length > 1
        ? `<td><span class="badge bg-emerald-50 text-emerald-700 border border-emerald-200" title="${_escAttr(_packageRangeLabel)}">${_escHtml(displayTxMonth)}</span>${_packageRangeLabel ? `<br><span class="text-[0.65rem] text-slate-400 whitespace-nowrap">${_escHtml(_packageRangeLabel)}</span>` : ''}${backdatedBadge}</td>`
        : `<td><span class="badge bg-emerald-50 text-emerald-700 border border-emerald-200">${_escHtml(displayTxMonth)}</span>${backdatedBadge}</td>`;

    // ── Phase 4K-3: Clickable student name with event delegation data attrs ──
    const nameTd = `<td class="name-link text-[0.95rem]"><button type="button" class="link-like js-open-student-profile" data-action="open-student-profile" data-student-name="${_escAttr(cleanName)}">${_escHtml(cleanName)}</button></td>`;

    const typeBadge  = isTuition
        ? `<span class="badge bg-emerald-50 text-emerald-700 border border-emerald-200">Học phí</span>`
        : isExamType
            ? `<span class="badge bg-amber-50 text-amber-700 border border-amber-200">Thi đai</span>`
            : `<span class="badge bg-slate-50 text-slate-600 border border-slate-200">${_escHtml(displayTxType || 'Khác')}</span>`;

    // ── Phase 4K-3: Amount cell (mirrors app.js amountHTML multi-month logic) ──
    let amtCell;
    if (tx.packageMonths && tx.packageMonths.length > 1) {
        const totalAllo = isTuition && tx.type === 'Học phí + Lệ phí thi'
            ? (Number(tx.tuitionAmount) || 0) + (Number(tx.examAmount) || 0)
            : Number(tx.amount) || 0;
        amtCell = `<td class="tx-amount-cell"><div class="text-emerald-600 font-black text-base">+${totalAllo.toLocaleString()}</div><div class="text-[0.65rem] text-slate-500 font-bold whitespace-nowrap">Tổng: ${(Number(tx.amount)||0).toLocaleString()}</div></td>`;
    } else {
        amtCell = `<td class="tx-amount-cell text-emerald-600 font-bold">+${(Number(tx.amount) || 0).toLocaleString()} ₫</td>`;
    }

    // ── Phase 4K-3: Print button with stable data attrs (event delegation target) ──
    const txMonthsStr  = tx.packageMonths ? tx.packageMonths.join(',') : (tx.txMonth || '');
    const printBtn = `<button type="button" class="btn-sm bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white js-print-tuition-receipt" data-action="print-tuition-receipt" data-tx-id="${_escAttr(tx.id || tx.txId || '')}" data-student-name="${_escAttr(cleanName)}" data-tx-months="${_escAttr(txMonthsStr)}" data-tx-type="${_escAttr(tx.type || '')}" data-tx-date="${_escAttr(recordedDate)}" data-tx-branch="${_escAttr(tx.branch || 'CS1')}" data-tx-amount="${Number(tx.amount) || 0}" data-exam-title="${_escAttr(tx.examTitle || '')}">🧾 In</button>`;

        function _formatDateCompact(date) {
        return formatDate(date);
    }
    return `<tr data-tx-id="${_escAttr(tx.id || tx.txId || '')}">`
        + `<td class="tx-date-cell text-slate-500 text-[0.8rem]" title="${_escAttr(formatDate(recordedDate))}">${_escHtml(_formatDateCompact(recordedDate))}</td>`
        + branchTdHTML.replace('class="', 'class="tx-branch-cell ')
        + monthBadgeTd.replace('<td>', '<td class="tx-month-cell">')
        + nameTd.replace('class="name-link', 'class="tx-name-cell name-link')
        + `<td class="tx-type-cell">${typeBadge}</td>`
        + amtCell
        + `<td class="tx-actions-cell action-btns">${printBtn}${action}</td>`
        + `</tr>`;
}

/**
 * Render a single expense row.
 * Stable identity: data-expense-id="${tx.id}"
 *
 * @param {Object} tx
 * @param {Object} opts
 * @param {boolean} opts.isSingleBranch
 * @param {boolean} opts.isAdmin
 * @param {string}  opts.branchTdHTML
 * @param {string}  opts.btnDel
 * @param {string}  opts.btnEditExp
 * @returns {string}
 */
export function renderExpenseRow(tx, opts = {}) {
    const { branchTdHTML = '', btnDel = '', btnEditExp = '' } = opts;
    return `<tr data-expense-id="${_escAttr(tx.id || '')}"><td>${_escHtml(formatDate(tx.date))}</td>${branchTdHTML}<td class="font-bold text-slate-800">${_escHtml(tx.description)}</td><td class="text-rose-600 font-bold">-${(Number(tx.amount) || 0).toLocaleString()}</td><td class="action-btns">${btnEditExp}${btnDel}</td></tr>`;
}

/**
 * Render a single exam-expense row.
 * Stable identity: data-exam-exp-id="${tx.id}"
 *
 * @param {Object} tx
 * @param {Object} opts
 * @param {string}  opts.btnDel
 * @param {string}  opts.btnEditExp
 * @returns {string}
 */
export function renderExamExpRow(tx, opts = {}) {
    const { btnDel = '', btnEditExp = '' } = opts;
    return `<tr data-exam-exp-id="${_escAttr(tx.id || '')}"><td>${_escHtml(formatDate(tx.date))}</td><td class="font-bold text-slate-800">${_escHtml(tx.description)}</td><td class="text-rose-600 font-bold">-${(Number(tx.amount) || 0).toLocaleString()}</td><td class="action-btns">${btnEditExp}${btnDel}</td></tr>`;
}

// ── Core computation ──────────────────────────────────────────────────────────

/**
 * Single-pass finance computation.
 * Computes summary statistics AND (only for the current tab) builds row HTML.
 *
 * Called by renderApp() instead of the inline transaction forEach loop.
 *
 * @param {Array}  transactions — allTransactions from store
 * @param {Object} params
 * @param {string}   params.curTabId       — active tab ('tx'|'expense'|'exam'|…)
 * @param {string}   params.selBranch      — branch filter value
 * @param {string}   params.search         — search text (lower-cased)
 * @param {boolean}  params.isSingleBranch
 * @param {boolean}  params.isAdmin
 * @param {string[]} params.invCats        — inventory category names
 * @param {number}   params.bCount         — number of branches
 */
function _currentFinanceSourceKey() {
    const st = window.__store || {};
    const coverage = st.transactionCoverage || {};
    return [
        'tx:' + Number(st._transactionsVersion || 0),
        'settings:' + Number(st._settingsVersion || 0),
        'invcat:' + Number(st._inventoryCategoryVersion || 0),
        'coverage:' + String(coverage.complete === true) + ':' + String(coverage.pageServerComplete === true),
        'club:' + String(st.clubId || st.currentClubId || ''),
    ].join('|');
}

export function isFinanceSemanticSourceFresh() {
    return _cache.summary !== null && _cache.sourceKey === _currentFinanceSourceKey();
}

export function computeAndCacheFinance(transactions, params, options = {}) {
    const {
        curTabId      = 'tx',
        selBranch     = 'all',
        search        = '',
        isSingleBranch = true,
        isAdmin       = false,
        invCats       = [],
        bCount        = 1,
    } = params;

    // ── R2R5 cache identity: semantic source vector + presentation context ──
    const _st = window.__store || {};
    const _selectedMonth =
        (document.getElementById('filterMonth') && document.getElementById('filterMonth').value) ||
        _st.selectedMonth || '';
    const displayTransactions = Array.isArray(options.displayTransactions) ? options.displayTransactions : transactions;
    const displayVersion = Number(_st._transactionDisplayVersion || 0);
    const sourceKey = _currentFinanceSourceKey() + (curTabId === 'tx' ? `|display:${displayVersion}` : '');
    const paramsKey = `${curTabId}|${_selectedMonth}|${selBranch}|${search}|admin:${isAdmin ? 1 : 0}|single:${isSingleBranch ? 1 : 0}|bc:${bCount}`;
    const dataVersion = Number(_st._dataVersion || 0); // diagnostics only
    if (
        _cache.summary !== null &&
        _cache.paramsKey === paramsKey &&
        _cache.sourceKey === sourceKey
    ) {
        _metrics.cacheHits++;
        window.PerformanceMonitor?.record('render:finance.cacheHit', 0, { tab: curTabId });
        return;
    }

    const t0 = performance.now();
    _metrics.computations++;

    // ── Init summary accumulators ──
    let incTuition = 0, incExam = 0, incOther = 0, incUniform = 0;
    let exp = 0, expExamTotal = 0, expUniform = 0;
    let txCount = 0;

    const bStats = {}, bExamStats = {};
    for (let bi = 1; bi <= bCount; bi++) {
        bStats['CS' + bi]     = { income: 0, active: 0, debt: 0, tuitionMap: {}, examFeeMap: {} };
        bExamStats['CS' + bi] = 0;
    }

    // ── Decide which row HTML sections to build (hidden-tab skip) ──
    const buildTxRows      = curTabId === 'tx';
    const buildTxRowsInAccountingPass = buildTxRows && displayTransactions === transactions;
    const buildExpRows     = curTabId === 'expense';
    const buildExamExpRows = curTabId === 'exam';

    if (!buildTxRows && !buildExpRows && !buildExamExpRows) {
        _metrics.skippedHiddenTab++;
    }

    let txRows = buildTxRows      ? '' : null;
    let expenseRows = buildExpRows ? '' : null;
    let examExpRows = buildExamExpRows ? '' : null;

    // Phase 4K-6V5U3: when the existing global search is active, rank only
    // already-matched transaction rows for presentation. Summary/accounting
    // still runs over the original transactions array in its original order.
    const _txSearchCandidates = buildTxRows && String(search || '').trim() ? [] : null;

    // ── Single pass — mirrors renderApp() lines 249-324 exactly ──
    // Phase 4K-4F: _selectedMonth is part of the R2R5 presentation context above.

    let financialIntegrityIssueCount = 0;
    transactions.forEach(t => {
        // Phase 4K-4F: skip transactions not belonging to selected month
        // (still counts packageMonths — txMatchesSelectedMonth covers that)
        if (_selectedMonth && typeof window.txMatchesSelectedMonth === 'function') {
            if (!window.txMatchesSelectedMonth(t, _selectedMonth)) return;
        }
        const parts = accountingComponents(t);
        if (!parts.length) {
            financialIntegrityIssueCount++;
            return;
        }
        const partAmount = part => _selectedMonth ? getFinancialComponentAmountForMonth(part, _selectedMonth) : part.amount;
        if (_selectedMonth && getFinancialBookingMonth(t) !== _selectedMonth && !parts.some(part=>partAmount(part)>0)) return;

        const cleanName    = t.description ? t.description.trim() : '';
        // Phase 4K-4D: classifyInventoryFinanceTx hỗ trợ custom categories + dữ liệu cũ
        const _invClass    = typeof window.classifyInventoryFinanceTx === 'function'
            ? window.classifyInventoryFinanceTx(t)
            : _fallbackClassifyInvTx(t, invCats);
        const isUniformTx  = _invClass.isInventory;

        let isBranchMatch = true;
        if (!isSingleBranch && selBranch !== 'all' && t.branch !== selBranch && t.branch !== 'Chung') {
            isBranchMatch = false;
        }
        let isSearchMatch = true;
        if (search) {
            // Phase 4K-2B: Dùng getTransactionSearchBlob() — pre-normalized cache, không build lại mỗi lần
            const q = window.normalizeVNForSearch
                ? window.normalizeVNForSearch(search)
                : String(search || '').toLowerCase().trim();
            const txBlob = typeof window.getTransactionSearchBlob === 'function'
                ? window.getTransactionSearchBlob(t)
                : _fallbackTxBlob(t, cleanName);
            if (q && !txBlob.includes(q)) isSearchMatch = false;
        }

        const safeBranch   = t.branch || 'CS1';
        const safeNameEsc  = cleanName.replace(/'/g, "\\'");
        const branchTdHTML = isSingleBranch
            ? ''
            : `<td class="col-branch"><span class="badge bg-slate-100 text-slate-600 border border-slate-200">${_escHtml(_getBrN(safeBranch))}</span></td>`;
        const btnDel = isAdmin
            ? `<button type="button" class="btn-sm bg-rose-50 text-rose-600 hover:bg-rose-500 hover:text-white ml-1" onclick="deleteTx(decodeURIComponent('${_actionToken(t.id)}'), decodeURIComponent('${_actionToken(t.relatedInvId || '')}'))">🗑</button>`
            : '';

        if (isUniformTx) {
            const inventoryAllocated = parts.reduce((sum, part) => sum + Math.max(0, Number(partAmount(part)) || 0), 0);
            if (_invClass.direction === 'income') {
                incUniform += inventoryAllocated;
                // R13-A8: branch revenue is a component-accounting total. Inventory sales
                // belong to the same branch income as tuition/exam while still returning
                // here so the generic component loop cannot double-count them.
                if (isBranchMatch && isSearchMatch && inventoryAllocated > 0) {
                    const branch = window.normalizeBranchCodeForStats?.(t.branch, bCount, { strict: true }) || safeBranch;
                    const totals = bStats[branch] ??= { income: 0, active: 0, debt: 0, tuitionMap: {}, examFeeMap: {} };
                    totals.income += inventoryAllocated;
                }
            } else if (_invClass.direction === 'expense') expUniform += inventoryAllocated;
            // direction === 'gift' → không cộng doanh thu / chi
            return;
        }
        if (!isBranchMatch || !isSearchMatch) return;

        const btnEditExp = isAdmin
            ? `<button type="button" class="btn-sm bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white" onclick="openEditExpense(decodeURIComponent('${_actionToken(t.id)}'))">✏️</button>`
            : '';

        if (t.type === 'Chi phí') {
            exp += partAmount(parts[0]);
            if (buildExpRows) {
                expenseRows += renderExpenseRow(t, { branchTdHTML, btnDel, btnEditExp });
            }
        } else if (t.type === 'Chi phí kỳ thi') {
            expExamTotal += partAmount(parts[0]);
            if (buildExamExpRows) {
                examExpRows += renderExamExpRow(t, { btnDel, btnEditExp });
            }
        } else {
            txCount++;

            // Receipt rows retain the charged amount. Both monthly summaries use the component allocation.
            const branch = window.normalizeBranchCodeForStats?.(t.branch, bCount, { strict: true }) || safeBranch;
            const totals = bStats[branch] ??= { income: 0, active: 0, debt: 0, tuitionMap: {}, examFeeMap: {} };
            bExamStats[branch] ??= 0;
            for (const part of parts) {
                const allocated = partAmount(part);
                if (allocated <= 0) continue;
                totals.income += allocated;
                if (part.kind === 'tuition') {
                    incTuition += allocated;
                    const fee = Math.round(part.amount / (part.packageMonths?.length || 1));
                    if (fee > 0) totals.tuitionMap[fee] = (totals.tuitionMap[fee] || 0) + 1;
                } else if (part.kind === 'exam') {
                    incExam += allocated;
                    const fee = Math.round(part.amount);
                    totals.examFeeMap[fee] = (totals.examFeeMap[fee] || 0) + 1;
                    bExamStats[branch] += allocated;
                } else if (part.kind === 'inventory' || part.kind === 'inventoryDebt') {
                    incUniform += allocated;
                } else {
                    incOther += allocated;
                }
            }

            // Build tx row (current tab only). Search ranking is presentation-only.
            const cancelledExamReceipt = t?.examPaidCancelled === true || !!t?.examCancellationR15
                || window.FinanceService?.isExamCancellationObserved?.(t?.id || t?.txId);
            if (buildTxRowsInAccountingPass && isBranchMatch && !cancelledExamReceipt) {
                const rowHtml = renderTxRow(t, { isSingleBranch, isAdmin, branchTdHTML, btnDel });
                if (_txSearchCandidates) {
                    _txSearchCandidates.push({
                        html: rowHtml,
                        studentName: String(t.studentName || t.profileName || t.name || cleanName || '')
                    });
                } else {
                    txRows += rowHtml;
                }
            }
        }
    });

    if (buildTxRows && displayTransactions !== transactions) {
        for (const t of displayTransactions) {
            if (!t) continue;
            const normalizedTxType = typeof window.normalizeFinanceTransactionType === 'function'
                ? window.normalizeFinanceTransactionType(t) : (t.type || '');
            if (normalizedTxType === 'Chi phí' || normalizedTxType === 'Chi phí kỳ thi') continue;
            const invClass = typeof window.classifyInventoryFinanceTx === 'function'
                ? window.classifyInventoryFinanceTx(t) : _fallbackClassifyInvTx(t, invCats);
            if (invClass.isInventory) continue;
            if (t?.examPaidCancelled === true || t?.examCancellationR15 || window.FinanceService?.isExamCancellationObserved?.(t?.id || t?.txId)) continue;
            if (!isSingleBranch && selBranch !== 'all' && t.branch !== selBranch && t.branch !== 'Chung') continue;
            const cleanName = t.description ? t.description.trim() : '';
            if (search) {
                const q = window.normalizeVNForSearch ? window.normalizeVNForSearch(search) : String(search || '').toLowerCase().trim();
                const txBlob = typeof window.getTransactionSearchBlob === 'function'
                    ? window.getTransactionSearchBlob(t) : _fallbackTxBlob(t, cleanName);
                if (q && !txBlob.includes(q)) continue;
            }
            const safeBranch = t.branch || 'CS1';
            const branchTdHTML = isSingleBranch ? ''
                : `<td class="col-branch"><span class="badge bg-slate-100 text-slate-600 border border-slate-200">${_escHtml(_getBrN(safeBranch))}</span></td>`;
            const btnDel = isAdmin
                ? `<button type="button" class="btn-sm bg-rose-50 text-rose-600 hover:bg-rose-500 hover:text-white ml-1" onclick="deleteTx(decodeURIComponent('${_actionToken(t.id)}'), decodeURIComponent('${_actionToken(t.relatedInvId || '')}'))">🗑</button>` : '';
            const rowHtml = renderTxRow(t, { isSingleBranch, isAdmin, branchTdHTML, btnDel });
            if (_txSearchCandidates) _txSearchCandidates.push({ html:rowHtml, studentName:String(t.studentName || t.profileName || t.name || cleanName || '') });
            else txRows += rowHtml;
        }
    }

    if (_txSearchCandidates) {
        txRows = rankStudentNameSearchResults(
            _txSearchCandidates,
            search,
            row => row.studentName
        ).map(row => row.html).join('');
    }

    // ── Phase 4K-5P: Override exam branch stats with canonical ledger ────────
    const examBranchLedger = typeof window.buildCanonicalExamBranchLedger === 'function'
        ? window.buildCanonicalExamBranchLedger({
            month: _selectedMonth,
            transactions
        })
        : null;

    if (examBranchLedger && examBranchLedger.branchMap) {
        Object.keys(bStats).forEach(branch => {
            bStats[branch].examFeeMap = {};
            bStats[branch].examRegisteredCount = 0;
            bStats[branch].examRegisteredNames = [];
            bExamStats[branch] = 0;
        });

        Object.entries(examBranchLedger.branchMap).forEach(([branch, info]) => {
            if (!bStats[branch]) {
                bStats[branch] = {
                    income: 0,
                    active: 0,
                    debt: 0,
                    tuitionMap: {},
                    examFeeMap: {}
                };
            }
            bStats[branch].examFeeMap = { ...(info.feeMap || {}) };
            bStats[branch].examRegisteredCount = info.registeredCount || 0;
            bStats[branch].examRegisteredNames = info.names || [];
            bExamStats[branch] = info.totalAmount || 0;
        });
    }

    // ── Store results in module-local cache ──
    if (buildTxRows) {
        const reconciliation = financialIntegrityIssueCount
            ? `<tr><td colspan="12" role="status">Dữ liệu chưa đầy đủ. Có ${financialIntegrityIssueCount} phiếu cần đối chiếu.</td></tr>` : '';
        _cache.txRows = reconciliation + txRows;
    }
    if (buildExpRows)     _cache.expenseRows = expenseRows;
    if (buildExamExpRows) _cache.examExpRows = examExpRows;

    _cache.summary = {
        incTuition, incExam, incOther, incUniform,
        exp, expExamTotal, expUniform, txCount,
        bStats, bExamStats,
        financialIntegrityComplete: financialIntegrityIssueCount === 0,
    };
    _cache.paramsKey   = paramsKey;
    _cache.sourceKey   = sourceKey;
    _cache.dataVersion = dataVersion;

    // ── Metrics ──
    const ms = performance.now() - t0;
    _metrics.lastComputeMs = ms;
    if (ms > 16) {
        console.warn(`[financeRenderer] 🐢 Slow computation: ${ms.toFixed(1)}ms (${transactions.length} transactions)`);
    }
    // Phase 4K-6A: record render performance
    window.PerformanceMonitor?.record('render:finance.compute', ms, {
        tab:           curTabId,
        txCount:       txCount,
        displayTxCount: buildTxRows ? displayTransactions.length : 0,
        selectedMonth: _selectedMonth,
        cacheHit:      false
    });

    // ── [Phase 3.8A] Large list safety — track tx.txList row count ────────────
    // Virtualization-ready boundary: tx.txList là isolated render boundary.
    // Khi txCount > 500 → console.warn để chuẩn bị virtual rendering.
    // KHÔNG block render, KHÔNG thay đổi output.
    //   START: tx.txList  → vị trí bắt đầu render transaction rows
    //   END:   tx.txList  → cuối txRows HTML (hoặc load-more button)
    if (typeof window.trackLargeListRender === 'function') {
        if (buildTxRows) {
            window.trackLargeListRender('tx.txList', txCount, { reason: 'render-tx-list' });
        }
    }
}

// ── Public read API ───────────────────────────────────────────────────────────

/**
 * Return cached HTML for a finance list section.
 *
 * @param {'txRows'|'expenseRows'|'examExpRows'} section
 * @returns {string}
 */
export function getFinanceCachedHtml(section) {
    return _cache[section] || '';
}

/**
 * Return the cached finance summary (stats for current month/filter).
 * Returns null before first computation.
 *
 * @returns {{ incTuition:number, incExam:number, incOther:number,
 *             incUniform:number, exp:number, expExamTotal:number,
 *             expUniform:number, txCount:number,
 *             bStats:Object, bExamStats:Object } | null}
 */
export function getFinanceSummary() {
    return _cache.summary;
}

/**
 * Return lightweight render performance metrics for dev diagnostics.
 *
 * @returns {{ computations:number, cacheHits:number, duplicatePrevented:number,
 *             skippedHiddenTab:number, lastComputeMs:number }}
 */
export function getFinanceMetrics() {
    return { ..._metrics };
}
