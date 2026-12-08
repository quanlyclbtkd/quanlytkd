import { EXAM_FINANCIAL_DOCUMENT_SCHEMA, isTypedFinancialDocument, isExamComponent, isExamPeriod, resolveExamPeriod } from "./examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203";
import { createExamParticipantResolver, examParticipantKey } from './examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { EXAM_CANCELLATION_FIELD, EXAM_LEGACY_CANCELLATION_REVISION, receiptExamCancellation } from "./examCancellation.js?v=a9r18-r15-1-finance-delete-rules-r11-20261208";

const FEE = 'Lệ phí thi';
const EXPENSE = 'Chi phí kỳ thi';
const MIXED = 'Học phí + Lệ phí thi';

function amount(value) {
    const n = typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

export function hasExamPayment(row) {
    if (isTypedFinancialDocument(row)) return Number.isSafeInteger(row.examAmount) && row.examAmount > 0;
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

/** Build from server-confirmed rows carrying their physical Firestore document IDs. */
export function buildExamQuarterLedger(period, rows, { profiles = {}, verifiedSeal = false, sealedHistorical = false } = {}) {
    const receipts = [], expenses = [], issues = [], duplicates = [], registered = new Map(), seen = new Set();
    const cancellations = [], cancelledByProfile = Object.create(null);
    const byProfile = Object.create(null), branchMap = Object.create(null);
    let revenue = 0, expenseTotal = 0, cancelledAmount = 0;
    if (!isExamPeriod(period)) return { period: '', receipts, expenses, records: [], issues, duplicates, byProfile, branchMap,
        cancellations, cancelledByProfile, cancelledAmount, recordedRevenue: 0,
        count: 0, revenue, expenseTotal, profit: 0, paymentDocumentCount: 0 };

    const resolveParticipant = createExamParticipantResolver(Object.entries(profiles || {}).map(([docId, fields]) => ({ docId, fields })));
    for (const row of rows) {
        if (!row || seen.has(row.id)) continue;
        seen.add(row.id);
        if (row.financialIntegrityR14) {
            if (!isExamPeriod(row.examPeriod) || row.examPeriod === period) {
                issues.push({ id: row.id, reason: row.financialIntegrityR14.code,
                    possibleExamPayment: row.financialIntegrityR14.possibleExamPayment === true });
            }
            continue;
        }
        const cancellation = receiptExamCancellation(row);
        if (Object.hasOwn(row, EXAM_CANCELLATION_FIELD) && !cancellation) {
            if (!isExamPeriod(row.examPeriod) || row.examPeriod === period) {
                issues.push({ id: row.id, reason: 'EXAM_CANCELLATION_RECONCILIATION_REQUIRED', possibleExamPayment: true });
            }
            continue;
        }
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

        const typed = isTypedFinancialDocument(row);
        const stamp = row.financialClassificationR14;
        const classified = verifiedSeal && stamp?.status === 'VERIFIED_EXAM' && stamp.receiptId === row.id
            && stamp.period === period && stamp.profileId === row.profileId && stamp.amount === fee;
        const canonical = typed || classified;
        const cancellationProfileId = cancellation ? examParticipantKey(cancellation.profileId) : '';
        const cancellationProfileTrusted = cancellationProfileId && (Object.hasOwn(profiles || {}, cancellationProfileId)
            || (verifiedSeal && sealedHistorical));
        const exactLegacyProfileId = !canonical && !cancellationProfileTrusted
            ? [row.studentName, row.profileName, row.description].map(examParticipantKey)
                .find(key => key && Object.hasOwn(profiles || {}, key)) || ''
            : '';
        const profileId = cancellationProfileTrusted ? cancellationProfileId
            : canonical ? examParticipantKey(row.profileId)
            : exactLegacyProfileId || resolveParticipant(row, parts, { sealedHistorical: verifiedSeal && sealedHistorical }).canonicalProfileId || '';
        const profile = Object.hasOwn(profiles || {}, profileId) ? profiles[profileId] : null;
        const storedRevision = String(row.examWriteRevision || row.paymentRevision || '').trim();
        const cancellationRevision = storedRevision || (row.financialSchemaR14 === EXAM_FINANCIAL_DOCUMENT_SCHEMA
            ? '' : EXAM_LEGACY_CANCELLATION_REVISION);
        const record = {
            id: row.id, profileId, branch, amount: fee, date: row.date,
            displayName: row.studentName || row.profileName || profile?.displayName || profile?.name
                || profile?.fullName || profileId || 'Chưa xác minh danh tính',
            targetBelt: parts[0]?.examTargetBelt || row.examTargetBelt || '',
            beltAtPayment: parts[0]?.currentBeltAtPayment || row.currentBeltAtPayment || '',
            source: periodDecision.source,
            ...(cancellationRevision ? { paymentRevision: cancellationRevision } : {}),
        };
        if (cancellation && profileId && fee === cancellation.amount) {
            const cancelled = { ...record, cancellation };
            if (cancelledByProfile[profileId]) {
                issues.push({ id: row.id, reason: 'DUPLICATE_EXAM_CANCELLATION', possibleExamPayment: true });
            }
            cancelledByProfile[profileId] = cancelled;
            cancellations.push(cancelled);
            cancelledAmount += fee;
            totals.cancelledAmount = (totals.cancelledAmount || 0) + fee;
            continue;
        }
        revenue += fee;
        totals.revenue += fee;
        receipts.push(record);
        if (!profileId || (canonical && !profile) || row.examEventId || parts[0]?.examEventId) {
            const reason = canonical && !profile ? 'CANONICAL_EXAM_PROFILE_UNAVAILABLE'
                : profileId ? 'EXAM_EVENT_RECONCILIATION_REQUIRED' : 'PARTICIPANT_RECONCILIATION_REQUIRED';
            issues.push({ id: row.id, reason });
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
    // A later active receipt after a historical cancellation is valid: cancellation
    // re-opens the obligation. Keep cancellation history for reporting, but do not
    // classify the new active receipt as a reconciliation error.
    const records = Array.from(registered.values());
    return { period, receipts, expenses, records, issues, duplicates, byProfile, branchMap,
        cancellations, cancelledByProfile, cancelledAmount, recordedRevenue: revenue + cancelledAmount,
        count: records.length, revenue, expenseTotal, profit: revenue - expenseTotal, paymentDocumentCount: receipts.length };
}
