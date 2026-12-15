/**
 * js/utils/monthlyHelpers.js — Phase 4K-4G
 * ─────────────────────────────────────────────────────────────────
 * Helper tháng dùng chung: tính lịch sử doanh thu 6 tháng,
 * phân bổ học phí gói nhiều tháng, load transactions inclusive,
 * sort võ sinh mới lên trên, debug helpers.
 *
 * Expose toàn bộ lên window.* để app.js legacy và module runtime cùng dùng.
 * ─────────────────────────────────────────────────────────────────
 */
import { accountingComponents, getFinancialComponentAmountForMonth } from "../core/examFinancialDocument.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";

// ── 1. getRecentMonths ───────────────────────────────────────────────────────

/**
 * Lấy danh sách N tháng liên tiếp kết thúc tại endMonth.
 * @param {string} endMonth - Tháng cuối dạng YYYY-MM (mặc định tháng hiện tại)
 * @param {number} count    - Số tháng cần lấy (mặc định 6)
 * @returns {string[]}      - Mảng YYYY-MM từ cũ đến mới
 */
export function getRecentMonths(endMonth, count = 6) {
    const raw = String(endMonth || '').trim();
    const base = /^\d{4}-\d{2}$/.test(raw)
        ? raw
        : (
            (typeof document !== 'undefined' && document.getElementById('filterMonth')?.value) ||
            new Date().toISOString().slice(0, 7)
        );

    let [y, m] = base.split('-').map(Number);
    const months = [];

    for (let i = count - 1; i >= 0; i--) {
        let mm = m - i;
        let yy = y;
        while (mm <= 0) { mm += 12; yy -= 1; }
        months.push(`${yy}-${String(mm).padStart(2, '0')}`);
    }

    return months;
}

// ── 2. formatMonthLabel ──────────────────────────────────────────────────────

/**
 * Format 'YYYY-MM' → 'MM/YYYY' (ví dụ '2026-05' → '05/2026').
 * @param {string} month
 * @returns {string}
 */
export function formatMonthLabel(month) {
    const parts = String(month || '').split('-');
    if (parts.length < 2 || !parts[0] || !parts[1]) return month || '';
    return `${parts[1]}/${parts[0]}`;
}


// ── Phase 4K-6K-G: normalize admission tuition type for monthly history ─────
function _normFinanceType(txOrType) {
    if (typeof window !== 'undefined' && typeof window.normalizeFinanceTransactionType === 'function') {
        return window.normalizeFinanceTransactionType(txOrType);
    }
    const raw = String(txOrType && typeof txOrType === 'object' ? txOrType.type || '' : txOrType || '').trim();
    return raw === 'Thu nhập học' ? 'Học phí' : raw;
}

function _hasAccountingParts(tx) {
    return tx.type === 'Học phí + Lệ phí thi' || (Array.isArray(tx.components) && tx.components.length > 0)
        || (Array.isArray(tx.paymentComponents) && tx.paymentComponents.length > 0)
        || Object.hasOwn(tx, 'paymentPartsR14') || Object.hasOwn(tx, 'examDisplayR14');
}

// ── 3. getTxAllocatedAmountForMonth ─────────────────────────────────────────

/**
 * Tính số tiền phân bổ của transaction cho tháng month.
 * Dùng cùng khoản và tháng phân bổ với báo cáo cơ sở. Phạm vi truy vấn có thể
 * bao gồm cả tháng thu tiền và tháng hưởng học phí.
 * @param {Object} tx    - Transaction object
 * @param {string} month - Tháng cần kiểm tra dạng YYYY-MM
 * @returns {number}     - Số tiền phân bổ (>= 0)
 */
export function getTxAllocatedAmountForMonth(tx, month) {
    const selectedMonth = String(month || '').trim();
    return accountingComponents(tx).reduce((sum, part) => sum + getFinancialComponentAmountForMonth(part, selectedMonth), 0);
}

// ── 4. loadTransactionsForMonthsInclusive ───────────────────────────────────

/**
 * Load transactions cho nhiều tháng với 3 query: txMonth, date range, packageMonths.
 * Merge bằng id để không duplicate.
 * @param {string[]} months - Mảng YYYY-MM
 * @param {string}   reason - Lý do để log
 * @returns {Promise<Object[]>}
 */
export async function loadTransactionsForMonthsInclusive(months, reason = 'monthly-history') {
    const st      = (typeof window !== 'undefined' && window.__store) || {};
    const db      = st.db || (typeof window !== 'undefined' && window.db);
    const clubId  = st.clubId || st.currentClubId || (typeof window !== 'undefined' && window.currentClubId);

    if (!db || !clubId || !Array.isArray(months) || !months.length) {
        console.warn(`[${reason}] missing db/clubId/months`);
        return [];
    }

    const sdk = (typeof window !== 'undefined' && window._fb_init) || {};
    const { collection, query, where, getDocs, limit } = sdk;

    if (!collection || !query || !where || !getDocs) {
        console.warn(`[${reason}] Firebase query helpers missing`);
        return [];
    }

    const colRef = collection(db, 'clubs', clubId, 'transactions');
    const map    = new Map();

    for (const month of months) {
        const start = month + '-01';
        const end   = month + '-31';

        const queries = [
            query(colRef, where('txMonth', '==', month),                              limit(2000)),
            query(colRef, where('date', '>=', start), where('date', '<=', end),       limit(2000)),
            query(colRef, where('packageMonths', 'array-contains', month),             limit(2000)),
        ];

        const snaps = await Promise.allSettled(queries.map(q => getDocs(q)));

        snaps.forEach(res => {
            if (res.status !== 'fulfilled') {
                console.warn(`[${reason}] query failed for`, month, res.reason);
                return;
            }
            res.value.forEach(d => {
                map.set(d.id, { id: d.id, ...d.data() });
            });
        });
    }

    return Array.from(map.values());
}

// ── 5. computeMonthlyFinanceHistory ─────────────────────────────────────────

/**
 * Tính income/expense/profit theo từng tháng từ danh sách transactions.
 * Phân bổ gói học phí nhiều tháng đúng vào từng tháng.
 * @param {Object[]} transactions - Danh sách transactions
 * @param {string[]} months       - Danh sách tháng YYYY-MM cần tính
 * @returns {Object}              - { [month]: { income, expense, profit, tuition, ... } }
 */
export function computeMonthlyFinanceHistory(transactions, months) {
    const result = {};

    months.forEach(m => {
        result[m] = {
            month: m,
            income: 0, expense: 0, profit: 0,
            tuition: 0, exam: 0,
            inventoryIncome: 0, inventoryExpense: 0,
            otherIncome: 0, otherExpense: 0,
            txCount: 0,
        };
    });

    (transactions || []).forEach(tx => {
        if (!tx || tx.financialIntegrityR14) return;
        const parts = accountingComponents(tx);
        if (!parts.length) return;
        const split = _hasAccountingParts(tx);
        months.forEach(month => {
            const row  = result[month];

            // Phase 4K-6K-G: components là nguồn kế toán chính cho Thu nhập học / Thu gộp.
            if (split) {
                let used = false;
                parts.forEach(c => {
                    const ca = getFinancialComponentAmountForMonth(c, month);
                    if (!ca || ca <= 0) return;
                    used = true;
                    const kind = c.kind || '';
                    if (kind === 'tuition') { row.tuition += ca; row.income += ca; }
                    else if (kind === 'exam') { row.exam += ca; row.income += ca; }
                    else if (kind === 'inventory' || kind === 'inventoryDebt') { row.inventoryIncome += ca; row.income += ca; }
                    else { row.otherIncome += ca; row.income += ca; }
                });
                if (used) row.txCount++;
                return;
            }

            const allocated = getFinancialComponentAmountForMonth(parts[0], month);

            if (!allocated || allocated <= 0) return;

            const type = _normFinanceType(tx);
            row.txCount++;

            const invClass = typeof window !== 'undefined' && typeof window.classifyInventoryFinanceTx === 'function'
                ? window.classifyInventoryFinanceTx(tx)
                : { isInventory: false };

            if (type === 'Học phí') {
                row.tuition += allocated;
                row.income  += allocated;
            } else if (type === 'Lệ phí thi' || type === 'Học phí + Lệ phí thi') {
                row.exam   += allocated;
                row.income += allocated;
            } else if (invClass.isInventory && invClass.direction === 'income') {
                row.inventoryIncome += allocated;
                row.income          += allocated;
            } else if (invClass.isInventory && invClass.direction === 'expense') {
                row.inventoryExpense += allocated;
                row.expense          += allocated;
            } else if (type === 'Chi phí' || type === 'Chi phí kỳ thi' || type.startsWith('Chi')) {
                row.otherExpense += allocated;
                row.expense      += allocated;
            } else {
                row.otherIncome += allocated;
                row.income      += allocated;
            }
        });
    });

    Object.values(result).forEach(row => {
        row.profit = row.income - row.expense;
    });

    return result;
}

// ── 6. getStudentJoinTimestamp ───────────────────────────────────────────────

/**
 * Lấy timestamp gia nhập của võ sinh — thử nhiều field để tương thích dữ liệu cũ.
 * @param {string} name    - Tên võ sinh (key trong profiles)
 * @param {Object} profile - Profile data object
 * @returns {number}       - Timestamp ms hoặc 0 nếu không tìm thấy
 */
function _normalizeStudentJoinTimestamp(value) {
    if (value == null || value === '') return 0;
    try {
        if (typeof value === 'object' && typeof value.toMillis === 'function') {
            const ms = Number(value.toMillis());
            return Number.isFinite(ms) && ms > 0 ? ms : 0;
        }
    } catch (_) {}
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : 0;
    if (typeof value === 'number') {
        if (!Number.isFinite(value) || value <= 0) return 0;
        // Excel serial date range used by legacy imports.
        if (value >= 30000 && value <= 60000) return Math.round((value - 25569) * 86400 * 1000);
        // Firestore/Unix seconds. Keep this before millisecond handling so a 10-digit
        // timestamp does not silently become a 1970 date.
        if (value < 1e12) return Math.round(value * 1000);
        return Math.round(value);
    }
    const raw = String(value || '').trim();
    if (!raw) return 0;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
        const [dd, mm, yyyy] = raw.split('/');
        const parsed = Date.parse(`${yyyy}-${mm}-${dd}T00:00:00`);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function getStudentJoinDateEvidence(name, profile) {
    const p = profile || {};
    const fields = [
        ['admissionDate', p.admissionDate],
        ['joinDate', p.joinDate],
        ['joinedAt', p.joinedAt],
        ['createdAt', p.createdAt],
        ['dateJoin', p.dateJoin],
        ['enrollDate', p.enrollDate],
        ['createdTime', p.createdTime],
        ['timestamp', p.timestamp],
    ];
    for (const [source, value] of fields) {
        const timestamp = _normalizeStudentJoinTimestamp(value);
        if (!timestamp) continue;
        const d = new Date(timestamp);
        if (Number.isNaN(d.getTime())) continue;
        return { timestamp, month:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`, source };
    }
    const fallback = String(p.lastAdmissionTuitionStartMonth || '').trim();
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(fallback)) {
        return { timestamp:Date.parse(`${fallback}-01T00:00:00`), month:fallback, source:'lastAdmissionTuitionStartMonth' };
    }
    return { timestamp:0, month:'', source:'' };
}

export function getStudentJoinTimestamp(name, profile) {
    return getStudentJoinDateEvidence(name, profile).timestamp || 0;
}

// ── 7. isNewStudent ──────────────────────────────────────────────────────────

/**
 * Kiểm tra võ sinh có phải mới nhập (trong N ngày gần đây) hay không.
 * @param {string} name    - Tên võ sinh
 * @param {Object} profile - Profile data
 * @param {number} days    - Số ngày coi là "mới" (mặc định 30)
 * @returns {boolean}
 */
export function isNewStudent(name, profile, days = 30) {
    const ts = getStudentJoinTimestamp(name, profile);
    if (!ts) return false;
    return Date.now() - ts <= days * 24 * 60 * 60 * 1000;
}

// ── 8. debugMonthlyRevenueAllocation ────────────────────────────────────────

/**
 * Debug: kiểm tra phân bổ doanh thu 6 tháng.
 * Dùng từ Console: await debugMonthlyRevenueAllocation()
 */
export async function debugMonthlyRevenueAllocation(endMonth) {
    const selectedMonth =
        (typeof endMonth === 'string' && endMonth) ||
        (typeof document !== 'undefined' && document.getElementById('filterMonth')?.value) ||
        (typeof window !== 'undefined' && (window.__store || {}).selectedMonth) ||
        new Date().toISOString().slice(0, 7);

    const months = typeof window !== 'undefined' && typeof window.getRecentMonths === 'function'
        ? window.getRecentMonths(selectedMonth, 6)
        : getRecentMonths(selectedMonth, 6);

    const txs = typeof window !== 'undefined' && typeof window.loadTransactionsForMonthsInclusive === 'function'
        ? await window.loadTransactionsForMonthsInclusive(months, 'debug-monthly-allocation')
        : ((typeof window !== 'undefined' && (window.__store || {}).transactions) || []);

    const history = typeof window !== 'undefined' && typeof window.computeMonthlyFinanceHistory === 'function'
        ? window.computeMonthlyFinanceHistory(txs, months)
        : computeMonthlyFinanceHistory(txs, months);

    const result = {
        selectedMonth,
        months,
        txCount: txs.length,
        history,
        chartLabels: months.map(m => typeof window !== 'undefined' && typeof window.formatMonthLabel === 'function'
            ? window.formatMonthLabel(m)
            : formatMonthLabel(m)),
        reportRows: typeof document !== 'undefined'
            ? document.querySelectorAll('#reportList tr').length
            : 0,
        hasAllocationHelper:  typeof window !== 'undefined' && typeof window.getTxAllocatedAmountForMonth       === 'function',
        hasInclusiveLoader:   typeof window !== 'undefined' && typeof window.loadTransactionsForMonthsInclusive === 'function',
        hasHistoryComputer:   typeof window !== 'undefined' && typeof window.computeMonthlyFinanceHistory        === 'function',
    };

    console.table(months.map(m => ({
        month:   m,
        income:  history[m]?.income  || 0,
        expense: history[m]?.expense || 0,
        profit:  history[m]?.profit  || 0,
        tuition: history[m]?.tuition || 0,
        txCount: history[m]?.txCount || 0,
    })));

    return result;
}

// ── 9. debugActiveStudentSort ────────────────────────────────────────────────

/**
 * Debug: xem thứ tự sort võ sinh ĐANG TẬP (newest-first).
 * Dùng từ Console: debugActiveStudentSort()
 */
export function debugActiveStudentSort(limit = 20) {
    const profiles = (typeof window !== 'undefined' && (window.__store || {}).profiles) || {};
    const _getTs = typeof window !== 'undefined' && typeof window.getStudentJoinTimestamp === 'function'
        ? window.getStudentJoinTimestamp
        : getStudentJoinTimestamp;

    const rows = Object.entries(profiles)
        .map(([name, p]) => ({
            name,
            joinTs:   _getTs(name, p),
            joinDate: (p && (p.joinDate || p.joinedAt || p.createdAt || p.timestamp)) || '',
        }))
        .sort((a, b) => {
            if (b.joinTs !== a.joinTs) return b.joinTs - a.joinTs;
            return a.name.localeCompare(b.name, 'vi');
        })
        .slice(0, limit);

    console.table(rows);
    return rows;
}

// ── 10. getCurrentAdmissionMonth ─────────────────────────────────────────────

/**
 * Lấy tháng hiện tại dạng YYYY-MM dùng để xác định võ sinh mới tháng này.
 * Không phụ thuộc filterMonth — luôn dùng ngày thực tế.
 * @returns {string} YYYY-MM
 */
export function getCurrentAdmissionMonth() {
    if (typeof window !== 'undefined' && typeof window.getLocalToday === 'function') {
        return window.getLocalToday().slice(0, 7);
    }
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
}

// ── 11. getStudentJoinMonth ───────────────────────────────────────────────────

/**
 * Lấy tháng nhập học của võ sinh dạng YYYY-MM từ join timestamp.
 * @param {string} name    - Tên võ sinh
 * @param {Object} profile - Profile data
 * @returns {string}       - YYYY-MM hoặc '' nếu không có
 */
export function getStudentJoinMonth(name, profile) {
    return getStudentJoinDateEvidence(name, profile).month || '';
}

function _dashboardMemberDateMonth(value) {
    if (value == null || value === '') return '';
    try {
        if (typeof value === 'object' && typeof value.toMillis === 'function') {
            return _dashboardMemberDateMonth(value.toMillis());
        }
    } catch (_) {}
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return '';
        return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return '';
        // Firestore seconds and millisecond timestamps are both supported.
        const ms = value > 0 && value < 1e12 ? value * 1000 : value;
        const d = new Date(ms);
        if (Number.isNaN(d.getTime())) return '';
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (/^\d{4}-\d{2}$/.test(raw)) return raw;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
        const [dd, mm, yyyy] = raw.split('/');
        const d = new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
        if (!Number.isNaN(d.getTime())) return `${yyyy}-${mm}`;
        return '';
    }
    const parsed = Date.parse(raw);
    if (!Number.isFinite(parsed)) return '';
    const d = new Date(parsed);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Lấy tháng nghỉ của võ sinh dạng YYYY-MM từ các field canonical + legacy.
 * Không suy đoán nếu profile nghỉ nhưng không có ngày nghỉ.
 * @param {Object} profile
 * @returns {string}
 */
export function getStudentQuitMonth(profile) {
    const p = profile || {};
    const candidates = [
        p.quitDate,
        p.stoppedDate,
        p.leftDate,
        p.inactiveDate,
        p.nghiDate,
        p.ngayNghi,
        p.ngayNghiTap,
        p.ngayNghiHoc,
        p.nghiTapDate,
        p.nghiHocDate,
        p.quitAt,
        p.leftAt,
        p.stoppedAt,
    ];
    for (const value of candidates) {
        const month = _dashboardMemberDateMonth(value);
        if (month) return month;
    }
    return '';
}

function _dashboardProfileStatus(profile, classifier) {
    if (typeof classifier === 'function') {
        try { return String(classifier(profile) || '').toLowerCase(); } catch (_) {}
    }
    if (typeof window !== 'undefined' && typeof window.classifyProfileStatus === 'function') {
        try { return String(window.classifyProfileStatus(profile) || '').toLowerCase(); } catch (_) {}
    }
    const p = profile || {};
    const raw = String(p.status || p.studentStatus || '').trim().toLowerCase();
    if (raw === 'quit' || raw === 'nghi' || raw === 'nghỉ' || raw === 'inactive' || p.active === false || p.isActive === false) return 'quit';
    return raw || 'active';
}

/**
 * Pure Dashboard member-history projection from the already-loaded full profile map.
 * No DOM, Firestore read or write. One O(profileCount + monthCount) pass.
 */
export function buildDashboardMemberHistory({ profiles = {}, months = [], classifyStatus = null } = {}) {
    const requestedMonths = Array.from(new Set((months || []).map(m => String(m || '').slice(0, 7)).filter(m => /^\d{4}-\d{2}$/.test(m))));
    const requested = new Set(requestedMonths);
    const result = {};
    requestedMonths.forEach(month => {
        result[month] = { newMembers: 0, newMembersKnown: 0, quitMembers: 0, newComplete: true, quitComplete: true };
    });

    let undatedJoinProfiles = 0;
    let undatedQuitProfiles = 0;
    const joinSourceCounts = Object.create(null);
    for (const [name, profile] of Object.entries(profiles || {})) {
        const joinEvidence = getStudentJoinDateEvidence(name, profile);
        const joinMonth = joinEvidence.month;
        if (joinMonth) {
            joinSourceCounts[joinEvidence.source] = Number(joinSourceCounts[joinEvidence.source] || 0) + 1;
            if (requested.has(joinMonth)) {
                result[joinMonth].newMembers += 1;
                result[joinMonth].newMembersKnown += 1;
            }
        } else {
            undatedJoinProfiles += 1;
        }

        if (_dashboardProfileStatus(profile, classifyStatus) === 'quit') {
            const quitMonth = getStudentQuitMonth(profile);
            if (quitMonth) {
                if (requested.has(quitMonth)) result[quitMonth].quitMembers += 1;
            } else {
                undatedQuitProfiles += 1;
            }
        }
    }

    // Without a date an affected month cannot be proven. Preserve UNKNOWN rather
    // than silently converting it into a business zero.
    if (undatedJoinProfiles > 0) requestedMonths.forEach(month => { result[month].newComplete = false; });
    if (undatedQuitProfiles > 0) requestedMonths.forEach(month => { result[month].quitComplete = false; });

    return {
        months: result,
        fullProfileAuthority: true,
        undatedJoinProfiles,
        undatedQuitProfiles,
        joinSourceCounts: { ...joinSourceCounts },
    };
}

// ── 12. isCurrentMonthNewStudent ──────────────────────────────────────────────

/**
 * Kiểm tra võ sinh có phải mới nhập học trong tháng hiện tại (không phải filterMonth).
 * @param {string} name    - Tên võ sinh
 * @param {Object} profile - Profile data
 * @param {string} [month] - Tháng so sánh YYYY-MM (mặc định getCurrentAdmissionMonth())
 * @returns {boolean}
 */
export function isCurrentMonthNewStudent(name, profile, month) {
    const currentMonth = String(month || getCurrentAdmissionMonth()).slice(0, 7);
    if (!currentMonth) return false;
    const joinMonth = getStudentJoinMonth(name, profile);
    return !!joinMonth && joinMonth === currentMonth;
}

// ── 13. sortActiveStudentEntries ──────────────────────────────────────────────

/**
 * Sort danh sách võ sinh đang tập:
 *   1. Võ sinh mới tháng hiện tại lên đầu
 *   2. Sort theo timestamp gia nhập (mới nhất trước)
 *   3. Tie-break: tên theo locale vi
 * @param {Array<[string, Object]>} entries - Object.entries(profiles) style
 * @param {Object} [options]
 * @param {string} [options.currentMonth]  - Tháng hiện tại YYYY-MM
 * @returns {Array<[string, Object]>}
 */
export function sortActiveStudentEntries(entries, options = {}) {
    const currentMonth = String(options.currentMonth || getCurrentAdmissionMonth()).slice(0, 7);
    return (entries || []).slice().sort(([nameA, profileA], [nameB, profileB]) => {
        const aNew = isCurrentMonthNewStudent(nameA, profileA, currentMonth);
        const bNew = isCurrentMonthNewStudent(nameB, profileB, currentMonth);
        if (aNew !== bNew) return aNew ? -1 : 1;
        const ta = getStudentJoinTimestamp(nameA, profileA);
        const tb = getStudentJoinTimestamp(nameB, profileB);
        if (tb !== ta) return tb - ta;
        const branchA = String((profileA || {}).branch || '');
        const branchB = String((profileB || {}).branch || '');
        const branchCmp = branchA.localeCompare(branchB, 'vi');
        if (branchCmp !== 0) return branchCmp;
        return String(nameA).localeCompare(String(nameB), 'vi');
    });
}

// ── Init: Đăng ký tất cả helpers lên window ─────────────────────────────────

/**
 * Đăng ký tất cả helpers lên window.*.
 * Gọi từ main.js trong quá trình bootstrap.
 */
export function initMonthlyHelpers() {
    if (typeof window === 'undefined') return;

    window.getRecentMonths                    = getRecentMonths;
    window.formatMonthLabel                   = formatMonthLabel;
    window.getTxAllocatedAmountForMonth       = getTxAllocatedAmountForMonth;
    window.loadTransactionsForMonthsInclusive = loadTransactionsForMonthsInclusive;
    window.computeMonthlyFinanceHistory       = computeMonthlyFinanceHistory;
    window.getStudentJoinTimestamp            = getStudentJoinTimestamp;
    window.getStudentJoinDateEvidence         = getStudentJoinDateEvidence;
    window.isNewStudent                       = isNewStudent;
    window.debugMonthlyRevenueAllocation      = debugMonthlyRevenueAllocation;
    window.debugActiveStudentSort             = debugActiveStudentSort;
    // Phase 4K-6E-C: Active current-month new student helpers
    window.getCurrentAdmissionMonth          = getCurrentAdmissionMonth;
    window.getStudentJoinMonth               = getStudentJoinMonth;
    window.getStudentQuitMonth               = getStudentQuitMonth;
    window.buildDashboardMemberHistory       = buildDashboardMemberHistory;
    window.isCurrentMonthNewStudent          = isCurrentMonthNewStudent;
    window.sortActiveStudentEntries          = sortActiveStudentEntries;

    console.info('[monthlyHelpers] ✅ Phase 4K-4G monthly helpers registered');
}
