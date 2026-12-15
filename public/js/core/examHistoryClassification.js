import { decodeFinancialDocument, isZeroValueInventoryGift, legacyFinancialIssue } from "./examFinancialDocument.js?v=a9r18-r13a10-exam-auto-refresh-dashboard-source-recovery-20261215";
import { buildInventoryBody, transactionInventoryFields } from './examHistoryInventory.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { hasLegacyExamEvidence } from './examLegacyScope.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { examParticipantKey } from './examParticipantIdentity.js?v=a9r18-exam-financial-authority-r14-r3-20261203';
import { isExamComponent, isExamPeriod, isTypedFinancialDocument, resolveExamPeriod } from './examPeriod.js?v=a9r18-exam-financial-authority-r14-r3-20261203';

export const VERIFIED_NON_EXAM = 'VERIFIED_NON_EXAM';
export const VERIFIED_EXAM = 'VERIFIED_EXAM';
export const AMBIGUOUS_FINANCIAL_DOCUMENT = 'AMBIGUOUS_FINANCIAL_DOCUMENT';
export const UNSUPPORTED_LEGACY_FORMAT = 'UNSUPPORTED_LEGACY_FORMAT';

const has = (value, key) => Object.hasOwn(value, key);
const legacyArrays = ['components', 'paymentComponents'];
const unsupportedComponents = new Set(['INVALID_LEGACY_COMPONENTS', 'INVALID_LEGACY_COMPONENT',
    'INVALID_LEGACY_COMPONENT_AMOUNT', 'UNRECOGNIZED_LEGACY_COMPONENT_KIND']);
const vnd = value => {
    const number = typeof value === 'string' && /^\d+$/u.test(value.trim()) ? Number(value) : value;
    return Number.isSafeInteger(number) && number > 0 ? number : null;
};

/** Determine what a privileged inventory can prove, keeping canonical IDs separate from aliases. */
export function classifyFinancialHistory(receiptId, raw, profiles) {
    if (!examParticipantKey(receiptId) || !raw || typeof raw.type !== 'string' || (!vnd(raw.amount) && !isZeroValueInventoryGift(raw))) {
        return { status: UNSUPPORTED_LEGACY_FORMAT, reason: 'INVALID_LEGACY_RECEIPT' };
    }
    const ambiguous = (reason, period = null) => ({ status: AMBIGUOUS_FINANCIAL_DOCUMENT, reason, period });
    if (has(raw, 'financialSchemaR14')) {
        const row = decodeFinancialDocument(raw, receiptId);
        if (!isTypedFinancialDocument(raw) || row.financialIntegrityR14) {
            return ambiguous(row.financialIntegrityR14?.code || 'TYPED_FINANCIAL_REVIEW_REQUIRED',
                isExamPeriod(raw.examPeriod) ? raw.examPeriod : null);
        }
        if (row.examAmount > 0) return { status: VERIFIED_EXAM, typed: true, period: row.examPeriod, profileId: row.profileId, amount: row.examAmount };
        return { status: VERIFIED_NON_EXAM, typed: true };
    }

    const accountingIssue = legacyFinancialIssue(raw);
    if (unsupportedComponents.has(accountingIssue)) return { status: UNSUPPORTED_LEGACY_FORMAT, reason: accountingIssue };
    if (Array.isArray(raw.paymentComponents) && raw.paymentComponents.some(isExamComponent)) {
        const components = Array.isArray(raw.components) ? raw.components : [];
        const possible = resolveExamPeriod({ ...raw, components: [...components, ...raw.paymentComponents] }, 'PAYMENT');
        return ambiguous('ALTERNATE_EXAM_REPRESENTATION_REQUIRES_REVIEW', possible.periodKey || null);
    }
    if (accountingIssue) return ambiguous(accountingIssue, isExamPeriod(raw.examPeriod) ? raw.examPeriod : null);
    const sourceArrays = legacyArrays.map(key => raw[key]).filter(Array.isArray);
    if (raw.type === 'Chi phí kỳ thi' && !sourceArrays.some(parts => parts.some(isExamComponent))) return { status: VERIFIED_NON_EXAM, expense: true };
    if (!hasLegacyExamEvidence(raw) && raw.examPaidCancelled !== true) {
        if (raw.currentBeltAtPayment || has(raw, 'examHistoryReview') || has(raw, 'examEventId') || has(raw, 'examWriteRevision')) {
            const possible = resolveExamPeriod(raw, 'PAYMENT');
            return ambiguous('LEGACY_EXAM_METADATA_REQUIRES_REVIEW', possible.periodKey || null);
        }
        return { status: VERIFIED_NON_EXAM, needsStamp: sourceArrays.length > 0 };
    }
    const fields = transactionInventoryFields({ data: () => raw }, true);
    const row = buildInventoryBody({}, profiles, [{ docId: receiptId, fields }], { scopeLegacy: true }).rows[0];
    if (row.status === 'CANCELLED' && row.period) return { status: VERIFIED_EXAM, period: row.period, cancelled: true };
    if (row.status !== 'RESOLVED' || row.kind !== 'PAYMENT') return ambiguous(row.reason || 'UNVERIFIED_EXAM_RECEIPT', row.period || null);
    // The normal legacy roster still uses G1's aliases. Certification requires a physical owner.
    if (!examParticipantKey(raw.profileId) || raw.profileId !== row.profileDocId || !profiles.some(p => p.docId === raw.profileId)) {
        return ambiguous('LEGACY_OWNER_NOT_CERTIFIABLE', row.period);
    }
    return { status: VERIFIED_EXAM, period: row.period, profileId: row.profileDocId, amount: row.examAmount };
}
