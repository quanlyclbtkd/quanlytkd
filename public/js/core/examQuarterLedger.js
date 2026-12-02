import { isExamComponent, isExamPeriod, resolveExamPeriod } from "./examPeriod.js?v=a9r18-exam-guarded-collection-r9-20261202";

const FEE = 'Lệ phí thi';
const EXPENSE = 'Chi phí kỳ thi';
const MIXED = 'Học phí + Lệ phí thi';

function participantKey(value) {
    return typeof value === 'string' && value === value.trim() && value
        && value !== '.' && value !== '..' && !value.includes('/') ? value : '';
}

function amount(value) {
    const n = typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function hasExamPayment(row) {
    return row?.type === FEE || row?.type === MIXED || amount(row?.examAmount) > 0
        || (Array.isArray(row?.components) && row.components.some(isExamComponent));
}

function receiptAmount(row, parts, isExpense) {
    if (parts.length > 1 || (Object.hasOwn(row, 'components')
        && (!Array.isArray(row.components) || row.components.some(p => !p || typeof p !== 'object')))) return null;
    const total = amount(row.amount);
    const field = amount(row.examAmount);
    const component = parts.length === 1 ? amount(parts[0].amount) : null;
    if (Object.hasOwn(row, 'examAmount') && field === null) return null;
    const fee = isExpense || row.type === FEE ? total : (component ?? field);
    if (!fee || !total || fee > total) return null;
    if (parts.length && (component !== fee || (field !== null && field !== component))) return null;
    if (row.type === FEE && field !== null && field !== total) return null;
    return fee;
}

const PROFILE_KEYS = ['profileId', 'studentId', 'memberId', 'memberID'];
function claimIndex(profiles) {
    const index = new Map();
    for (const [id, profile] of Object.entries(profiles || {})) {
        for (const value of [id, ...[...PROFILE_KEYS, 'id', 'uid'].map(key => profile?.[key])]) {
            const token = participantKey(value);
            if (!token) continue;
            if (!index.has(token)) index.set(token, id);
            else if (index.get(token) !== id) index.set(token, '');
        }
    }
    return index;
}
function recordIdentity(row, part, claims) {
    const ids = new Set();
    for (const item of [row, part]) {
        for (const key of PROFILE_KEYS) {
            const value = item?.[key], token = participantKey(value);
            if (value == null || value === '') continue;
            if (!token) return '';
            const id = claims.has(token) ? claims.get(token) : key === 'profileId' ? token : null;
            if (id === '') return '';
            if (id) ids.add(id);
        }
    }
    return ids.size === 1 ? Array.from(ids)[0] : '';
}

/** Build from server-confirmed rows carrying their physical Firestore document IDs. */
export function buildExamQuarterLedger(period, rows, { profiles = {}, verifiedSeal = false } = {}) {
    const receipts = [], expenses = [], issues = [], duplicates = [], registered = new Map(), seen = new Set();
    const byProfile = Object.create(null), branchMap = Object.create(null);
    let revenue = 0, expenseTotal = 0;
    if (!isExamPeriod(period)) return { period: '', receipts, expenses, records: [], issues, duplicates, byProfile, branchMap,
        count: 0, revenue, expenseTotal, profit: 0, paymentDocumentCount: 0 };

    const claims = claimIndex(profiles);
    for (const row of rows) {
        if (!row || seen.has(row.id)) continue;
        seen.add(row.id);
        if (row.examPaidCancelled === true) continue;
        const isExpense = row.type === EXPENSE;
        if (!isExpense && !hasExamPayment(row)) {
            if (row.examPeriod === period) issues.push({ id: row.id, reason: 'UNSUPPORTED_EXAM_RECORD' });
            continue;
        }

        const periodDecision = resolveExamPeriod(row, isExpense ? 'EXPENSE' : 'PAYMENT', verifiedSeal ? period : '');
        if (periodDecision.status !== 'RESOLVED') {
            issues.push({ id: row.id, reason: periodDecision.reason });
            continue;
        }
        if (periodDecision.periodKey !== period) continue;
        const parts = Array.isArray(row.components) ? row.components.filter(isExamComponent) : [];
        const fee = receiptAmount(row, parts, isExpense);
        if (!row.id || !fee) {
            issues.push({ id: row.id, reason: 'INCONSISTENT_EXAM_AMOUNT' });
            continue;
        }
        const branch = typeof row.branch === 'string' && row.branch.trim() ? row.branch.trim() : 'Chưa rõ cơ sở';
        const totals = branchMap[branch] ??= { branch, revenue: 0, expenseTotal: 0, registeredCount: 0 };
        if (isExpense) {
            expenseTotal += fee;
            totals.expenseTotal += fee;
            expenses.push({ id: row.id, branch, amount: fee, date: row.date, description: row.description || '' });
            continue;
        }

        const profileId = recordIdentity(row, parts[0], claims);
        const profile = Object.hasOwn(profiles || {}, profileId) ? profiles[profileId] : null;
        const record = {
            id: row.id, profileId, branch, amount: fee, date: row.date,
            displayName: row.studentName || row.profileName || profile?.displayName || profile?.name
                || profile?.fullName || profileId || 'Chưa xác minh danh tính',
            targetBelt: parts[0]?.examTargetBelt || row.examTargetBelt || '',
            beltAtPayment: parts[0]?.currentBeltAtPayment || row.currentBeltAtPayment || '',
            source: periodDecision.source,
        };
        revenue += fee;
        totals.revenue += fee;
        receipts.push(record);
        if (!profileId || row.examEventId || parts[0]?.examEventId) {
            issues.push({ id: row.id, reason: profileId ? 'EXAM_EVENT_RECONCILIATION_REQUIRED' : 'PARTICIPANT_RECONCILIATION_REQUIRED' });
            continue;
        }
        const first = registered.get(profileId);
        if (first) {
            duplicates.push({ profileId, firstReceiptId: first.id, receiptId: row.id });
            continue;
        }
        registered.set(profileId, record);
        byProfile[profileId] = record;
        totals.registeredCount++;
    }
    const records = Array.from(registered.values());
    return { period, receipts, expenses, records, issues, duplicates, byProfile, branchMap,
        count: records.length, revenue, expenseTotal, profit: revenue - expenseTotal, paymentDocumentCount: receipts.length };
}
